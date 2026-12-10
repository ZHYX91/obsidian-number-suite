import { parser } from "@lezer/markdown";
import { scanTableBlocks } from "./markdown-table-blocks";
import {
  parseDocumentSemantics,
  scanSemanticSourceLines,
  type CaptionKind,
  type ParsedCaption,
  type SemanticSourceLine,
} from "./document-semantics";

export type CaptionSourcePlacement = "above" | "below";

export interface CaptionObject {
  readonly kind: CaptionKind;
  readonly firstLine: number;
  readonly lastLine: number;
  readonly from: number;
  readonly to: number;
  readonly visualFirstLine: number;
  readonly visualLastLine: number;
  readonly visualFrom: number;
  readonly visualTo: number;
  readonly suggestedTitle: string;
  readonly replacementText: string;
  readonly sourceTableIndex: number | null;
}

export interface BoundCaptionObject {
  readonly caption: ParsedCaption;
  readonly object: CaptionObject;
  readonly sourcePlacement: CaptionSourcePlacement;
}

export interface ImageText {
  readonly suggestedTitle: string;
  readonly replacementText: string;
}

const BLOCK_ID_SUFFIX = /[ \t]+\^[A-Za-z0-9-]+[ \t]*$/u;
const STANDALONE_BLOCK_ID = /^ {0,3}\^[A-Za-z0-9-]+[ \t]*$/u;
const WIKI_EMBED = /!\[\[([^\]\r\n]+)\]\]/gu;
const IMAGE_EXTENSIONS = new Set([
  "apng", "avif", "bmp", "gif", "jpeg", "jpg", "png", "svg", "webp",
]);

function withoutBlockId(text: string): string {
  return text.replace(BLOCK_ID_SUFFIX, "");
}

function basenameWithoutExtension(path: string): string {
  const normalized = path.replace(/\\/gu, "/").split("#", 1)[0] ?? "";
  const basename = normalized.slice(normalized.lastIndexOf("/") + 1);
  const dot = basename.lastIndexOf(".");
  return (dot > 0 ? basename.slice(0, dot) : basename).trim();
}

function imageExtension(path: string): string {
  const clean = (path.split("#", 1)[0] ?? "").split("?", 1)[0] ?? "";
  return clean.slice(clean.lastIndexOf(".") + 1).toLowerCase();
}

export function meaningfulImageReplacementText(value: string): string {
  const text = value.trim();
  if (text.length === 0 || /^\d+(?:x\d+)?$/u.test(text)) return "";
  if (/^[^/\\]+\.(?:apng|avif|bmp|gif|jpe?g|png|svg|webp)$/iu.test(text)) return "";
  return text;
}

function wikiImageText(body: string): ImageText | null {
  const parts = body.split("|");
  const target = parts[0]?.trim() ?? "";
  if (!IMAGE_EXTENSIONS.has(imageExtension(target))) return null;
  const alias = parts.length > 1 ? parts[parts.length - 1]?.trim() ?? "" : "";
  const aliasIsSize = /^\d+(?:x\d+)?$/u.test(alias);
  const replacementText = alias.length > 0 && !aliasIsSize ? alias : "";
  return {
    suggestedTitle: replacementText || basenameWithoutExtension(target),
    replacementText,
  };
}

function markdownImageAt(text: string, offset: number, standalone = false): ImageText | null {
  if (!text.includes("![")) return null;
  const tree = parser.parse(text);
  for (const side of [-1, 1] as const) {
    for (let node = tree.resolveInner(offset, side); node.parent != null; node = node.parent) {
      if (node.name !== "Image") continue;
      if (standalone && (node.from !== 0 || node.to !== text.length)) return null;
      const destination = node.getChild("URL");
      const closeAlt = node.getChildren("LinkMark")[1];
      if (destination == null || closeAlt == null) continue;
      const target = text.slice(destination.from, destination.to).replace(/^<|>$/gu, "");
      if (!IMAGE_EXTENSIONS.has(imageExtension(target))) return null;
      const replacementText = text.slice(node.from + 2, closeAlt.from).trim();
      return { suggestedTitle: replacementText || basenameWithoutExtension(target), replacementText };
    }
  }
  return null;
}

export function standaloneImageText(text: string): ImageText | null {
  const line = withoutBlockId(text);
  const wiki = /^ {0,3}!\[\[([^\]\r\n]+)\]\][ \t]*$/u.exec(line);
  if (wiki?.[1] != null) return wikiImageText(wiki[1]);
  const prefix = /^ {0,3}(?=!\[)/u.exec(line);
  if (prefix == null) return null;
  const body = line.slice(prefix[0].length).replace(/[ \t]+$/u, "");
  return markdownImageAt(body, 1, true);
}

export function imageTextAtLineOffset(text: string, offset: number): ImageText | null {
  if (!Number.isInteger(offset) || offset < 0 || offset > text.length) return null;
  for (const match of text.matchAll(WIKI_EMBED)) {
    if (match.index == null || match[1] == null) continue;
    if (offset >= match.index && offset <= match.index + match[0].length) {
      return wikiImageText(match[1]);
    }
  }
  return markdownImageAt(text, offset);
}

function includeFollowingBlockId(
  lines: readonly SemanticSourceLine[],
  lastLine: number,
): number {
  if (STANDALONE_BLOCK_ID.test(lines[lastLine + 1]?.text ?? "")) return lastLine + 1;
  return (lines[lastLine + 1]?.text.trim().length === 0
    && STANDALONE_BLOCK_ID.test(lines[lastLine + 2]?.text ?? ""))
    ? lastLine + 2
    : lastLine;
}

function imageObjects(lines: readonly SemanticSourceLine[]): CaptionObject[] {
  const output: CaptionObject[] = [];
  for (const line of lines) {
    if (!line.available || !line.topLevel || line.captionAvailable === false) continue;
    const image = standaloneImageText(line.text);
    if (image == null) continue;
    const lastLine = includeFollowingBlockId(lines, line.number);
    output.push({
      kind: "Figure",
      firstLine: line.number,
      lastLine,
      from: line.from,
      to: lines[lastLine]?.to ?? line.to,
      visualFirstLine: line.number,
      visualLastLine: line.number,
      visualFrom: line.from,
      visualTo: line.to,
      suggestedTitle: image.suggestedTitle,
      replacementText: image.replacementText,
      sourceTableIndex: null,
    });
  }
  return output;
}

function tableObjects(lines: readonly SemanticSourceLine[]): CaptionObject[] {
  const output: CaptionObject[] = [];
  let sourceTableIndex = 0;
  for (const { first, last, delimiter, captionSupported } of scanTableBlocks(lines)) {
    if (!captionSupported) continue;
    const delimiterLine = lines[delimiter]!;
    const lastWithId = includeFollowingBlockId(lines, last);
    output.push({
      kind: "Table",
      firstLine: first,
      lastLine: lastWithId,
      from: lines[first]?.from ?? 0,
      to: lines[lastWithId]?.to ?? delimiterLine.to,
      visualFirstLine: first,
      visualLastLine: last,
      visualFrom: lines[first]?.from ?? 0,
      visualTo: lines[last]?.to ?? delimiterLine.to,
      suggestedTitle: "",
      replacementText: "",
      sourceTableIndex,
    });
    sourceTableIndex += 1;
  }
  return output;
}

function equationObjects(lines: readonly SemanticSourceLine[]): CaptionObject[] {
  const output: CaptionObject[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const opening = lines[index];
    if (opening?.equationLastLine == null || !opening.topLevel) continue;
    const last = opening.equationLastLine;
    const lastWithId = includeFollowingBlockId(lines, last);
    output.push({
      kind: "Equation",
      firstLine: index,
      lastLine: lastWithId,
      from: opening.from,
      to: lines[lastWithId]?.to ?? opening.to,
      visualFirstLine: index,
      visualLastLine: last,
      visualFrom: opening.from,
      visualTo: lines[last]?.to ?? opening.to,
      suggestedTitle: "",
      replacementText: "",
      sourceTableIndex: null,
    });
    index = lastWithId;
  }
  return output;
}

function codeObjects(lines: readonly SemanticSourceLine[]): CaptionObject[] {
  const output: CaptionObject[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const opening = lines[index];
    // Availability alone does not identify a code fence: frontmatter, HTML,
    // comments and closing fences are all unavailable too.
    if (opening?.fenceOpening !== true || !opening.topLevel) continue;
    const match = /^ {0,3}(`{3,}|~{3,})[^\r\n]*$/u.exec(opening.text);
    const run = match?.[1];
    if (run == null) continue;
    const character = run[0] ?? "`";
    const closingPattern = new RegExp(`^ {0,3}${character === "`" ? "`" : "~"}{${run.length},}[ \\t]*$`, "u");
    let last = index + 1;
    while (last < lines.length && !closingPattern.test(lines[last]?.text ?? "")) last += 1;
    if (last >= lines.length) continue;
    const lastWithId = includeFollowingBlockId(lines, last);
    output.push({
      kind: "Code",
      firstLine: index,
      lastLine: lastWithId,
      from: opening.from,
      to: lines[lastWithId]?.to ?? opening.to,
      visualFirstLine: index,
      visualLastLine: last,
      visualFrom: opening.from,
      visualTo: lines[last]?.to ?? opening.to,
      suggestedTitle: "",
      replacementText: "",
      sourceTableIndex: null,
    });
    index = lastWithId;
  }
  return output;
}

export function scanCaptionObjects(source: string, lines: readonly SemanticSourceLine[] = scanSemanticSourceLines(source)): CaptionObject[] {
  return [
    ...imageObjects(lines),
    ...tableObjects(lines),
    ...equationObjects(lines),
    ...codeObjects(lines),
  ].sort((left, right) => left.from - right.from || left.to - right.to);
}

export function adjacentCaptionSourceLine(
  object: CaptionObject,
  lines: readonly SemanticSourceLine[],
  placement: CaptionSourcePlacement,
): SemanticSourceLine | null {
  const start = placement === "above" ? object.firstLine - 1 : object.lastLine + 1;
  const direction = placement === "above" ? -1 : 1;
  let blanks = 0;
  let standaloneBlockIds = 0;
  for (let index = start; index >= 0 && index < lines.length; index += direction) {
    const line = lines[index];
    if (line == null || !line.available) return null;
    if (line.text.trim().length === 0) {
      blanks += 1;
      if (blanks > 1) return null;
      continue;
    }
    if (STANDALONE_BLOCK_ID.test(line.text)) {
      standaloneBlockIds += 1;
      if (standaloneBlockIds > 1) return null;
      continue;
    }
    return line;
  }
  return null;
}

interface CaptionBindingCandidate {
  readonly caption: ParsedCaption;
  readonly object: CaptionObject;
  readonly sourcePlacement: CaptionSourcePlacement;
}

export function bindCaptionObjects(
  source: string,
  lines: readonly SemanticSourceLine[] = scanSemanticSourceLines(source),
  captions = parseDocumentSemantics(source, lines).captions,
  objects: readonly CaptionObject[] = scanCaptionObjects(source, lines),
): BoundCaptionObject[] {
  const captionsByLine = new Map(captions.map((caption) => [caption.line, caption]));
  const candidates: CaptionBindingCandidate[] = [];
  for (const object of objects) {
    for (const sourcePlacement of ["above", "below"] as const) {
      const line = adjacentCaptionSourceLine(object, lines, sourcePlacement);
      const caption = line == null ? null : captionsByLine.get(line.number);
      if (caption != null) candidates.push({ caption, object, sourcePlacement });
    }
  }
  const captionDegrees = new Map<number, number>();
  const objectDegrees = new Map<CaptionObject, number>();
  for (const candidate of candidates) {
    captionDegrees.set(candidate.caption.line, (captionDegrees.get(candidate.caption.line) ?? 0) + 1);
    objectDegrees.set(candidate.object, (objectDegrees.get(candidate.object) ?? 0) + 1);
  }
  return candidates
    .filter((candidate) => (
      captionDegrees.get(candidate.caption.line) === 1
      && objectDegrees.get(candidate.object) === 1
    ))
    .sort((left, right) => left.caption.line - right.caption.line);
}

export function captionObjectAtOffset(source: string, offset: number): CaptionObject | null {
  if (!Number.isInteger(offset) || offset < 0 || offset > source.length) return null;
  return scanCaptionObjects(source).find((object) => offset >= object.from && offset <= object.to) ?? null;
}

export function imageTextAtOffset(source: string, offset: number): ImageText | null {
  if (!Number.isInteger(offset) || offset < 0 || offset > source.length) return null;
  const line = scanSemanticSourceLines(source).find((candidate) => (
    candidate.available && offset >= candidate.from && offset <= candidate.to
  ));
  return line == null ? null : imageTextAtLineOffset(line.text, offset - line.from);
}
