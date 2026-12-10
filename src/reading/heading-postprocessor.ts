import { captionOrigins, sharedCaptionOrigins, captionLayoutCleanup, captionTargetLayoutCleanup,
  referenceOriginalNodes, readingDescendants, headingElements, cleanupNumberSuiteReadingDom } from "./reading-dom-lifecycle";
export { cleanupNumberSuiteReadingDom } from "./reading-dom-lifecycle";

import { navigateToLine } from "../adapters/navigate-to-line";
import { parser as markdownParser } from "@lezer/markdown";
import {
  App,
  MarkdownView,
  type WorkspaceLeaf,
  normalizePath,
  TFile,
  type MarkdownPostProcessorContext,
} from "obsidian";

import { resolveNoteSettings } from "../config/frontmatter";
import { parseNoteOverridesFromSource } from "../config/frontmatter-source";
import { meaningfulImageReplacementText } from "../core/caption-objects";
import { createTranslator, type Translate } from "../config/i18n";
import {
  captionLevelForDisplay,
  centeredCaptionKinds,
  captionPlacements,
  displayTemplateSources,
  toNumberingOptions,
  type NumberSuiteSettings,
} from "../config/settings";
import { isMarkdownSourceEscaped, maskInlineProtectedSyntax } from "../core/markdown-protection";
import { WORD_JOINER } from "../core/markers";
import { projectHeadingDisplay } from "../application/display-plan";
import { createSemanticSnapshot, type SemanticSnapshot, type SemanticSnapshotProvider } from "../application/semantic-snapshot";
import {
  createSemanticDisplayPlan,
  type SemanticDisplayDecoration,
} from "../application/semantic-display-plan";
import type { DisplayDecorationPlan, StoredHeadingNumberPillKind } from "../application/display-plan";
import type { ParsedHeading } from "../core/types";
import {
  createVirtualNumeralElement,
  headingNumberHint,
  identifyHeadingNumberPill,
  createVirtualSemanticElement,
} from "../ui/virtual-numeral";
import { applySemanticTooltip } from "../ui/semantic-tooltip";
import { hideNativeWikiHeadingPrefix } from "../ui/native-wiki-prefix";

interface ReadingReferenceCandidate {
  readonly from: number;
  readonly line: number;
  readonly target: string;
  readonly originalLabels: readonly string[];
  readonly href: string;
}

interface CachedReadingPlan {
  readonly headings: readonly ParsedHeading[];
  readonly displayPlan: readonly DisplayDecorationPlan[];
  readonly semanticPlan: readonly SemanticDisplayDecoration[];
  readonly referenceCandidates: readonly ReadingReferenceCandidate[];
  readonly unverifiedReferenceLines: ReadonlySet<number>;
}

interface ReadingPlanCacheEntry extends CachedReadingPlan {
  readonly source: string;
  readonly fingerprint: string;
}

interface RenderedHeading {
  readonly element: HTMLElement;
  readonly level: number;
  readonly extendedMarker: string | null;
}

function leadingExtendedMarker(element: HTMLElement): string | null {
  const text = leadingTextNodes(element).map((node) => node.data).join("");
  return /^(?: {0,3})(#{7,9})[ \t]+/u.exec(text)?.[0] ?? null;
}

function renderedHeadingElements(container: HTMLElement): RenderedHeading[] {
  const native = headingElements(container).map((element) => ({
    element,
    level: Number(element.tagName.slice(1)),
    extendedMarker: null,
  }));
  const paragraphs: HTMLElement[] = [];
  if (container.matches("p")) paragraphs.push(container);
  paragraphs.push(...readingDescendants<HTMLElement>(container, "p"));
  const extended = paragraphs.flatMap((element): RenderedHeading[] => {
    const marker = leadingExtendedMarker(element);
    if (marker == null) return [];
    return [{
      element,
      level: marker.trimStart().match(/^#+/u)?.[0].length ?? 0,
      extendedMarker: marker,
    }];
  });
  return [...native, ...extended].sort((left, right) => {
    if (left.element === right.element) return 0;
    return left.element.compareDocumentPosition(right.element) & 4 ? -1 : 1;
  });
}

function captionRoots(container: HTMLElement): HTMLElement[] {
  const roots: HTMLElement[] = [];
  if (container.matches("p")) roots.push(container);
  roots.push(...readingDescendants<HTMLElement>(container, "p"));
  return roots.filter((root) => root.querySelector(".markdown-embed") == null);
}

function enhanceCaption(element: HTMLElement, kind: string, label: string): boolean {
  const view = element.ownerDocument.defaultView;
  const walker = element.ownerDocument.createTreeWalker(element, view?.NodeFilter.SHOW_TEXT ?? 4);
  let leading = "";
  let node = walker.nextNode() as Text | null;
  while (node != null && leading.length <= kind.length + 4) {
    const combined = leading + node.data;
    const trimmed = combined.trimStart();
    if (trimmed.startsWith(`${kind}:`)) {
      element.classList.add("number-suite-caption-pill");
      element.dataset.numberSuiteCaptionKind = kind;
      if (label.length === 0) return true;
      const absoluteColon = combined.indexOf(`${kind}:`) + kind.length;
      const localOffset = absoluteColon - leading.length;
      if (localOffset >= 0 && localOffset <= node.data.length) {
        const span = createVirtualSemanticElement(element.ownerDocument, label, "caption");
        const suffix = node.splitText(localOffset);
        suffix.parentNode?.insertBefore(span, suffix);
        return true;
      }
    }
    leading = combined;
    node = walker.nextNode() as Text | null;
  }
  return false;
}

interface RenderedCaptionObject {
  readonly root: HTMLElement;
  readonly alignmentTarget: HTMLElement;
  readonly hoverTarget: HTMLElement | null;
  readonly placementTarget?: HTMLElement;
  readonly sectionScoped?: boolean;
}

function captionObjectSelector(kind: string): string {
  if (kind === "Figure") return ".image-embed, .internal-embed.image-embed, img";
  if (kind === "Table") return "table";
  if (kind === "Equation") return ".math-block, mjx-container[display='true']";
  return kind === "Code" ? "pre" : ":not(*)";
}

function renderedCaptionObject(
  caption: HTMLElement,
  objectKind: string,
  captionKind: string,
  sourcePlacement: "above" | "below",
): RenderedCaptionObject | null {
  const selector = captionObjectSelector(objectKind);
  let sibling = sourcePlacement === "above"
    ? caption.nextElementSibling as HTMLElement | null
    : caption.previousElementSibling as HTMLElement | null;
  for (let distance = 0; sibling != null && distance < 5; distance += 1) {
    if (sibling.matches("[data-number-suite-caption-kind], .markdown-embed")
      || sibling.querySelector(".markdown-embed") != null) return null;
    const target = sibling.matches(selector)
      ? sibling
      : sibling.querySelector<HTMLElement>(selector);
    if (target != null) {
      const hoverTarget = captionKind === "Figure" && objectKind === "Figure"
        ? (target.matches("img") ? target : target.querySelector<HTMLElement>("img"))
        : captionKind === "Figure" ? target : null;
      const alignmentTarget = target.matches(".image-embed, .internal-embed.image-embed")
        ? target.querySelector<HTMLElement>("img") ?? target
        : target;
      return { root: sibling, alignmentTarget, hoverTarget };
    }
    sibling = sourcePlacement === "above"
      ? sibling.nextElementSibling as HTMLElement | null
      : sibling.previousElementSibling as HTMLElement | null;
  }
  return null;
}

function captionSharesCarrierRoot(caption: HTMLElement, objectKind: string): boolean {
  const selector = captionObjectSelector(objectKind);
  return caption.matches(selector) || caption.querySelector(selector) != null;
}

function renderedSectionObject(
  caption: HTMLElement,
  item: SemanticDisplayDecoration,
  context: MarkdownPostProcessorContext,
): RenderedCaptionObject | null {
  if (item.objectKind == null || item.sourcePlacement == null
    || item.objectFirstLine == null || item.objectLastLine == null) return null;
  const section = caption.parentElement;
  if (!section?.matches(".el-p") || !section.parentElement?.matches(".markdown-preview-section")) return null;
  const sibling = item.sourcePlacement === "above" ? section.nextElementSibling : section.previousElementSibling;
  const sectionSelector = item.objectKind === "Figure" ? ".el-p"
    : item.objectKind === "Table" ? ".el-table"
      : item.objectKind === "Equation" ? ".el-div" : ".el-pre";
  if (!(sibling instanceof caption.ownerDocument.defaultView!.HTMLElement)
    || !sibling.matches(sectionSelector) || sibling.querySelector(".markdown-embed") != null) return null;
  const renderedSection = context.getSectionInfo(sibling);
  if (renderedSection == null || renderedSection.lineStart !== item.objectFirstLine) return null;
  // Native image paragraphs include their immediately following block-ID line.
  const imageIdTail = item.objectKind === "Figure"
    && renderedSection.lineEnd === item.objectLastLine + 1
    && /^ {0,3}\^[A-Za-z0-9-]+[ \t]*$/u.test(
      renderedSection.text.replace(/\r\n?/gu, "\n").split("\n")[renderedSection.lineEnd] ?? "",
    );
  if (renderedSection.lineEnd !== item.objectLastLine && !imageIdTail) return null;
  // Certify the actual carrier, not all nested wrapper matches for that carrier.
  const selector = item.objectKind === "Figure" ? "img"
    : item.objectKind === "Equation" && sibling.querySelector("mjx-container[display='true']") != null
      ? "mjx-container[display='true']" : captionObjectSelector(item.objectKind);
  const targets = readingDescendants<HTMLElement>(sibling, selector);
  if (targets.length !== 1) return null;
  const target = targets[0]!;
  let placementTarget = target;
  while (placementTarget.parentElement !== sibling) {
    if (placementTarget.parentElement == null) return null;
    placementTarget = placementTarget.parentElement;
  }
  // Native table sections own horizontal scrolling. Translate that certified
  // section with its contents so the table cannot escape its clipping boundary.
  // Section order and source ownership stay unchanged.
  if (item.objectKind === "Table") placementTarget = sibling;
  return {
    root: sibling,
    alignmentTarget: target,
    placementTarget,
    hoverTarget: item.captionKind === "Figure" ? target : null,
    sectionScoped: true,
  };
}

interface SharedCaptionCandidate {
  readonly captionNodes: readonly ChildNode[];
  readonly carrierNodes: readonly ChildNode[];
  readonly separators: readonly ChildNode[];
}

function isLineBreak(node: ChildNode): boolean {
  return node.nodeType === 1 && (node as Element).tagName === "BR";
}

function nodeContainsSelector(node: ChildNode, selector: string): boolean {
  if (node.nodeType !== 1) return false;
  const element = node as Element;
  return element.matches(selector) || element.querySelector(selector) != null;
}

function sharedCaptionCandidate(
  root: HTMLElement,
  objectKind: string,
  captionKind: string,
  sourcePlacement: "above" | "below",
): SharedCaptionCandidate | null {
  if (objectKind !== "Figure" || !root.matches("p")) return null;
  const selector = captionObjectSelector(objectKind);
  const nodes = [...root.childNodes];
  const nodeIndexes = new Map(nodes.map((node, index) => [node, index]));
  const candidates = new Map<string, SharedCaptionCandidate>();
  for (let split = 1; split < nodes.length; split += 1) {
    let captionNodes = sourcePlacement === "above"
      ? nodes.slice(0, split)
      : nodes.slice(split);
    let carrierNodes = sourcePlacement === "above"
      ? nodes.slice(split)
      : nodes.slice(0, split);
    const separators: ChildNode[] = [];
    while (captionNodes.length > 0 && isLineBreak(
      sourcePlacement === "above" ? captionNodes[captionNodes.length - 1]! : captionNodes[0]!,
    )) {
      const separator = sourcePlacement === "above"
        ? captionNodes[captionNodes.length - 1]!
        : captionNodes[0]!;
      captionNodes = sourcePlacement === "above" ? captionNodes.slice(0, -1) : captionNodes.slice(1);
      separators.push(separator);
    }
    while (carrierNodes.length > 0 && isLineBreak(
      sourcePlacement === "above" ? carrierNodes[0]! : carrierNodes[carrierNodes.length - 1]!,
    )) {
      const separator = sourcePlacement === "above"
        ? carrierNodes[0]!
        : carrierNodes[carrierNodes.length - 1]!;
      carrierNodes = sourcePlacement === "above" ? carrierNodes.slice(1) : carrierNodes.slice(0, -1);
      separators.push(separator);
    }
    if (separators.length > 1) continue;
    if (captionNodes.some(isLineBreak) || carrierNodes.some(isLineBreak)) continue;
    if (captionNodes.some((node) => nodeContainsSelector(node, selector))) continue;
    const captionText = captionNodes.map((node) => node.textContent ?? "").join("");
    if (!new RegExp(`^\\s*${captionKind}:[^\\r\\n]*\\s*$`, "u").test(captionText)) continue;
    const carrierObjectNodes = carrierNodes.filter((node) => nodeContainsSelector(node, selector));
    if (carrierObjectNodes.length !== 1) continue;
    if (carrierNodes.some((node) => (
      !nodeContainsSelector(node, selector) && (node.textContent ?? "").trim().length > 0
    ))) {
      continue;
    }
    const orderedSeparators = [...separators].sort((left, right) => (
      (nodeIndexes.get(left) ?? 0) - (nodeIndexes.get(right) ?? 0)
    ));
    const key = [captionNodes, carrierNodes, orderedSeparators]
      .map((group) => group.map((node) => nodeIndexes.get(node)).join(","))
      .join("|");
    candidates.set(key, { captionNodes, carrierNodes, separators: orderedSeparators });
  }
  return candidates.size === 1 ? [...candidates.values()][0] ?? null : null;
}

function splitSharedCaptionRoot(
  root: HTMLElement,
  objectKind: string,
  captionKind: string,
  sourcePlacement: "above" | "below",
): HTMLElement | null {
  const candidate = sharedCaptionCandidate(root, objectKind, captionKind, sourcePlacement);
  if (candidate == null || root.parentNode == null) return null;
  const removed = new Set([...candidate.captionNodes, ...candidate.separators]);
  const firstRemoved = [...root.childNodes].find((node) => removed.has(node));
  if (firstRemoved == null) return null;
  const anchor = root.ownerDocument.createComment("number-suite-shared-caption-origin");
  root.insertBefore(anchor, firstRemoved);
  for (const separator of candidate.separators) separator.remove();
  const caption = root.ownerDocument.createElement("p");
  caption.append(...candidate.captionNodes);
  if (sourcePlacement === "above") root.before(caption);
  else root.after(caption);
  sharedCaptionOrigins.set(caption, {
    carrier: root,
    anchor,
    separators: candidate.separators,
    sourcePlacement,
  });
  return caption;
}

function alignRenderedCaption(
  caption: HTMLElement,
  target: HTMLElement,
  sectionPlacement?: "above" | "below",
  placementTarget = target,
): void {
  captionLayoutCleanup.get(caption)?.();
  // A native section may survive while Obsidian replaces its caption paragraph.
  // Retire the former binding before reading the section's original translation.
  captionTargetLayoutCleanup.get(placementTarget)?.();
  const view = caption.ownerDocument.defaultView;
  if (view == null) return;
  let active = true;
  let frame: number | null = null;
  const captionTranslate = caption.style.getPropertyValue("translate");
  const targetTranslate = placementTarget.style.getPropertyValue("translate");
  let captionOffset = 0;
  let targetBlockOffset = 0;
  const update = (): void => {
    frame = null;
    if (!active) return;
    if (!caption.isConnected || !target.isConnected || caption.parentElement == null) return;
    const parentRect = caption.parentElement.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const captionRect = caption.getBoundingClientRect();
    if (targetRect.width <= 0 || captionRect.width <= 0) return;
    const rtl = view.getComputedStyle(caption).direction === "rtl";
    const parentStyle = view.getComputedStyle(caption.parentElement);
    const inset = (edge: "Left" | "Right"): number =>
      (Number.parseFloat(parentStyle[`padding${edge}`]) || 0) + (Number.parseFloat(parentStyle[`border${edge}Width`]) || 0);
    const left = parentRect.left + inset("Left");
    const right = parentRect.right - inset("Right");
    const targetOffset = rtl ? right - targetRect.right : targetRect.left - left;
    const centered = caption.classList.contains("number-suite-caption-centered");
    const requestedOffset = targetOffset + (centered ? (targetRect.width - captionRect.width) / 2 : 0);
    const offset = Math.max(0, Math.min(requestedOffset, right - left - captionRect.width));
    caption.classList.add("number-suite-caption-object-aligned");
    caption.style.setProperty("--number-suite-caption-inline-offset", `${offset}px`);
    if (sectionPlacement != null && captionTranslate.length === 0 && targetTranslate.length === 0) {
      // Native Reading View caches each section's position. Keep its section
      // ownership/order intact and offset only the two certified visible blocks.
      const captionTop = captionRect.top - captionOffset;
      const targetTop = targetRect.top - targetBlockOffset;
      const top = Math.min(captionTop, targetTop);
      const gap = Number.parseFloat(view.getComputedStyle(caption).fontSize) * 0.25 || 4;
      captionOffset = sectionPlacement === "above" ? top - captionTop : top + targetRect.height + gap - captionTop;
      targetBlockOffset = sectionPlacement === "above" ? top + captionRect.height + gap - targetTop : top - targetTop;
      caption.style.setProperty("translate", `0 ${captionOffset}px`);
      placementTarget.style.setProperty("translate", `0 ${targetBlockOffset}px`);
    }
  };
  const schedule = (): void => {
    if (active && frame == null) frame = view.requestAnimationFrame(update);
  };
  const Observer = view.ResizeObserver;
  const observer = Observer == null ? null : new Observer(schedule);
  observer?.observe(target);
  if (placementTarget !== target) observer?.observe(placementTarget);
  observer?.observe(caption);
  if (caption.parentElement != null) observer?.observe(caption.parentElement);
  const cleanup = (): void => {
    if (!active) return;
    active = false;
    observer?.disconnect();
    if (frame != null) view.cancelAnimationFrame(frame);
    frame = null;
    if (sectionPlacement != null) {
      if (captionTranslate.length === 0) caption.style.removeProperty("translate");
      if (targetTranslate.length === 0) placementTarget.style.removeProperty("translate");
    }
    if (captionTargetLayoutCleanup.get(placementTarget) === cleanup) {
      captionTargetLayoutCleanup.delete(placementTarget);
    }
    if (captionLayoutCleanup.get(caption) === cleanup) captionLayoutCleanup.delete(caption);
  };
  captionLayoutCleanup.set(caption, cleanup);
  captionTargetLayoutCleanup.set(placementTarget, cleanup);
  schedule();
}

function placeRenderedCaption(
  caption: HTMLElement,
  object: RenderedCaptionObject,
  displayPlacement: "above" | "below",
): void {
  caption.dataset.numberSuiteCaptionPlacement = displayPlacement;
  if (caption.parentNode == null) return;
  const node = caption;
  if (!captionOrigins.has(caption)) {
    const anchor = caption.ownerDocument.createComment("number-suite-caption-origin");
    node.before(anchor);
    captionOrigins.set(caption, { parent: node.parentNode!, anchor, node, objectRoot: object.root });
  }
  object.root.classList.add("number-suite-caption-object");
  object.root.dataset.numberSuiteCaptionPlacement = displayPlacement;
  if (!object.sectionScoped) {
    if (displayPlacement === "above") object.root.before(node);
    else object.root.after(node);
  }
  alignRenderedCaption(caption, object.alignmentTarget, object.sectionScoped ? displayPlacement : undefined, object.placementTarget);
}

function annotateUnboundImages(container: HTMLElement): void {
  const images: HTMLImageElement[] = [];
  if (container.matches("img")) {
    const rootImage = container.closest<HTMLImageElement>("img");
    if (rootImage != null) images.push(rootImage);
  }
  images.push(...readingDescendants<HTMLImageElement>(container, "img"));
  for (const image of images) {
    if (image.dataset.numberSuiteTooltip === "true") continue;
    const alt = meaningfulImageReplacementText(image.alt);
    if (alt.length > 0) applySemanticTooltip(image, "", alt);
  }
}

function alignCaption(element: HTMLElement, kind: string): boolean {
  if (!(element.textContent ?? "").trimStart().startsWith(`${kind}:`)) return false;
  element.dataset.numberSuiteCaptionKind = kind;
  element.classList.add("number-suite-caption-centered");
  return true;
}

function precedingAtText(anchor: HTMLElement): Text | null {
  let node: Node | null = anchor.previousSibling;
  while (node != null) {
    if (node.nodeType === 3 && (node as Text).data.endsWith("@")) return node as Text;
    if ((node.textContent ?? "").length > 0) return null;
    node = node.previousSibling;
  }
  return null;
}

/** Ordinary wiki links also occupy source order, including an entity-encoded or escaped @ prefix. */
function readingReferenceSource(snapshot: SemanticSnapshot): Readonly<{
  referenceCandidates: readonly ReadingReferenceCandidate[];
  unverifiedReferenceLines: ReadonlySet<number>;
}> {
  const { lines } = snapshot;
  // Keep native HTML and fence boundaries even when they are unavailable to the
  // semantic scanner; blanking both would hide HTML blocks from this safety gate.
  const parserLines = snapshot.protectedLines.map((line) => (
    line.frontmatter ? "" : lines[line.number]?.commentMaskedText ?? line.text
  ));
  const htmlRanges: Array<{ from: number; to: number }> = [];
  markdownParser.parse(parserLines.join("\n")).iterate({
    enter(node) {
      if (node.name !== "HTMLTag" && node.name !== "HTMLBlock") return undefined;
      htmlRanges.push({ from: node.from, to: node.to });
      return false;
    },
  });
  const candidates: ReadingReferenceCandidate[] = [];
  const unverifiedLines = new Set<number>();
  let parserOffset = 0;
  let htmlIndex = 0;
  for (const line of lines) {
    const parserEnd = parserOffset + (parserLines[line.number]?.length ?? 0);
    while ((htmlRanges[htmlIndex]?.to ?? Infinity) <= parserOffset) htmlIndex += 1;
    if ((htmlRanges[htmlIndex]?.from ?? Infinity) < parserEnd) unverifiedLines.add(line.number);
    parserOffset = parserEnd + 1;
    if (!line.available) continue;
    const masked = maskInlineProtectedSyntax(line.inlineMaskedText ?? line.commentMaskedText);
    for (const match of masked.matchAll(/\[\[([^#\]|\r\n]*)#(\^?[^\]|\r\n]+)(?:\|([^\]\r\n]+))?\]\]/gu)) {
      const target = match[2]?.trim();
      if (target == null || target.length === 0) continue;
      const prefix = match.index - 1;
      if ((line.text[prefix] === "!" && !isMarkdownSourceEscaped(line.text, prefix))
        || isMarkdownSourceEscaped(line.text, match.index)) {
        unverifiedLines.add(line.number);
      }
      candidates.push({
        from: line.from + match.index,
        line: line.number,
        target,
        originalLabels: match[3] != null ? [match[3]]
          : match[1] ? [target, `${match[1]} > ${target}`, `${match[1]}#${target}`] : [target],
        href: `${match[1] ?? ""}#${target}`,
      });
    }
  }
  return { referenceCandidates: candidates, unverifiedReferenceLines: unverifiedLines };
}

function bindRenderedReferences(
  container: HTMLElement,
  candidates: readonly ReadingReferenceCandidate[],
  plan: readonly SemanticDisplayDecoration[],
): ReadonlyArray<Readonly<{ anchor: HTMLElement; item: SemanticDisplayDecoration }>> {
  const planByFrom = new Map(plan.filter((item) => item.kind === "reference" || item.kind === "native-link-number")
    .map((item) => [item.from, item]));
  const candidatesByTarget = new Map<string, ReadingReferenceCandidate[]>();
  for (const candidate of candidates) {
    const group = candidatesByTarget.get(candidate.href) ?? [];
    group.push(candidate);
    candidatesByTarget.set(candidate.href, group);
  }
  const anchors = [...readingDescendants<HTMLElement>(container, "a.internal-link")]
    .filter((anchor) => anchor.closest("pre, code") == null);
  const bindings: Array<{ anchor: HTMLElement; item: SemanticDisplayDecoration }> = [];
  for (const [target, group] of candidatesByTarget) {
    if (!group.some((candidate) => (planByFrom.has(candidate.from - 1) || planByFrom.has(candidate.from)))) continue;
    const expected = target;
    const rendered = anchors.filter((anchor) => (
      (anchor.getAttribute("data-href") ?? anchor.getAttribute("href")) === expected
    ));
    // Validate the fixed source order; text can reject a pairing, never select another link.
    // Bind ordinary links as well, before moving caption DOM, so literal @ cannot steal a pill.
    if (rendered.length !== group.length || rendered.some((anchor, index) => (
      !group[index]?.originalLabels.includes(anchor.textContent ?? "")
    ))) continue;
    for (let index = 0; index < group.length; index += 1) {
      const candidate = group[index];
      const anchor = rendered[index];
      const item = candidate == null ? null : planByFrom.get(candidate.from - 1) ?? planByFrom.get(candidate.from);
      if (anchor != null && item != null && item.target === candidate?.target) bindings.push({ anchor, item });
    }
  }
  return bindings;
}

function enhanceReference(
  anchor: HTMLElement,
  label: string,
  targetLine: number,
  targetKind: "heading" | "caption",
): boolean {
  const text = precedingAtText(anchor);
  if (text == null || anchor.dataset.numberSuiteReference === "true") return false;
  text.deleteData(text.length - 1, 1);
  referenceOriginalNodes.set(anchor, [...anchor.childNodes]);
  anchor.dataset.numberSuiteReferenceOriginal = anchor.textContent ?? "";
  anchor.dataset.numberSuiteReferenceAriaPresent = String(anchor.hasAttribute("aria-label"));
  anchor.dataset.numberSuiteReferenceAriaOriginal = anchor.getAttribute("aria-label") ?? "";
  anchor.dataset.numberSuiteReferenceAtRemoved = "true";
  anchor.dataset.numberSuiteReferenceLine = String(targetLine);
  anchor.dataset.numberSuiteReferenceKind = targetKind;
  anchor.textContent = label;
  anchor.classList.add("number-suite-reference-pill");
  anchor.setAttribute("aria-label", label);
  anchor.dataset.numberSuiteReference = "true";
  return true;
}

function noteReferenceRoots(container: HTMLElement): HTMLElement[] {
  const roots: HTMLElement[] = [];
  if (container.matches("sup.footnote-ref")) roots.push(container);
  roots.push(...readingDescendants<HTMLElement>(container, "sup.footnote-ref"));
  return roots;
}

function displayNoteLabel(original: string, label: string): string {
  const trimmed = original.trim();
  return trimmed.startsWith("[") && trimmed.endsWith("]") ? `[${label}]` : label;
}

function enhanceNoteReferences(
  container: HTMLElement,
  notes: readonly SemanticDisplayDecoration[],
  t: Translate,
): boolean {
  const roots = noteReferenceRoots(container);
  if (roots.length !== notes.length) return false;
  const targets = roots.map((root) => root.querySelector<HTMLElement>("a") ?? root);
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    const note = notes[index];
    if (target == null || note?.noteKind == null) return false;
  }
  for (let index = 0; index < targets.length; index += 1) {
    const target = targets[index];
    const note = notes[index];
    if (target == null || note?.noteKind == null) continue;
    const original = target.textContent ?? "";
    target.dataset.numberSuiteNoteOriginal = original;
    target.dataset.numberSuiteNoteKind = note.noteKind;
    target.dataset.numberSuiteNoteAriaPresent = String(target.hasAttribute("aria-label"));
    target.dataset.numberSuiteNoteAriaOriginal = target.getAttribute("aria-label") ?? "";
    target.textContent = displayNoteLabel(original, note.label);
    target.setAttribute("aria-label", note.noteKind === "endnote"
      ? t("display.note.endnote", { number: note.label })
      : t("display.note.footnote", { number: note.label }));
  }
  return true;
}

function orderedNoteDefinitions(
  plan: readonly SemanticDisplayDecoration[],
): SemanticDisplayDecoration[] {
  const definitions = new Map<string, SemanticDisplayDecoration>();
  for (const item of plan) {
    if (item.kind !== "note-definition" || item.noteKind == null || item.noteId == null) continue;
    definitions.set(`${item.noteKind}:${item.noteId.normalize("NFC").toLowerCase()}`, item);
  }
  const output: SemanticDisplayDecoration[] = [];
  const seen = new Set<string>();
  for (const item of plan) {
    if (item.kind !== "note-reference" || item.noteKind == null || item.noteId == null) continue;
    const key = `${item.noteKind}:${item.noteId.normalize("NFC").toLowerCase()}`;
    if (seen.has(key)) continue;
    const definition = definitions.get(key);
    if (definition == null) continue;
    seen.add(key);
    output.push(definition);
  }
  return output;
}

function enhanceNoteDefinitions(
  container: HTMLElement,
  plan: readonly SemanticDisplayDecoration[],
): boolean {
  const items = [...readingDescendants<HTMLElement>(container, "li.footnote-item, section.footnotes > ol > li")];
  if (items.length === 0) return false;
  const definitions = orderedNoteDefinitions(plan);
  if (items.length !== definitions.length) return false;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const definition = definitions[index];
    if (item == null || definition?.noteKind == null) return false;
  }
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const definition = definitions[index];
    if (item == null || definition?.noteKind == null || definition.noteNumber == null) continue;
    item.dataset.numberSuiteNoteValue = item.getAttribute("value") ?? "";
    item.dataset.numberSuiteNoteKind = definition.noteKind;
    item.dataset.numberSuiteNoteLabel = definition.label;
    item.setAttribute("value", String(definition.noteNumber));
  }
  return true;
}

function prependVirtualNumber(element: HTMLElement, label: string, hint: string): void {
  const number = createVirtualNumeralElement(element.ownerDocument, label, hint);
  // The native control uses its static inline position even when absolutely
  // positioned. Keep it before the numeral so its gutter stays at the heading start.
  const collapseIndicator = element.querySelector(":scope > .heading-collapse-indicator");
  if (collapseIndicator != null) collapseIndicator.after(number);
  else element.prepend(number);
}

function leadingTextNodes(element: HTMLElement): Text[] {
  const view = element.ownerDocument.defaultView;
  const showText = view?.NodeFilter.SHOW_TEXT ?? 4;
  const walker = element.ownerDocument.createTreeWalker(element, showText);
  const nodes: Text[] = [];
  let current = walker.nextNode();
  while (current != null) {
    const parent = current.parentElement;
    if (
      parent != null && parent.closest(".markdown-embed") === element.closest(".markdown-embed")
      && !parent.classList.contains("number-suite-virtual")
      && !parent.classList.contains("number-suite-concealed")
    ) {
      nodes.push(current as Text);
    }
    current = walker.nextNode();
  }
  return nodes;
}

/** Wrap only a verified source number in-place; original text remains available to cleanup. */
function markStoredNumber(
  element: HTMLElement,
  core: string,
  outlineText: string,
  kind: StoredHeadingNumberPillKind,
  hint: string,
): boolean {
  if (!core) return false;
  const nodes = leadingTextNodes(element);
  const text = nodes.map((node) => node.data).join("");
  let remaining = text.startsWith(outlineText) ? outlineText.length : text.startsWith(core) ? core.length : 0;
  if (remaining === 0) return false;
  const parts: HTMLElement[] = [];
  for (const node of nodes) {
    if (remaining <= 0) break;
    if (!node.data) continue;
    const take = Math.min(remaining, node.data.length);
    if (take < node.data.length) node.splitText(take);
    const parent = node.parentElement;
    if (parent == null) return false;
    let span = parts[parts.length - 1];
    let previous = node.previousSibling;
    while (previous?.nodeType === Node.COMMENT_NODE) previous = previous.previousSibling;
    if (span == null || previous !== span) {
      // Keep host formatting, links and their event handlers in their original parent.
      span = parent.createSpan({ cls: `number-suite-stored-heading-number is-${kind}` });
      parent.insertBefore(span, node);
      parts.push(span);
    } else {
      while (span.nextSibling != null && span.nextSibling !== node) span.appendChild(span.nextSibling);
    }
    span.appendChild(node);
    remaining -= take;
  }
  parts.forEach((part, index) => {
    if (index === 0) identifyHeadingNumberPill(part, core.replace(/\u2060/gu, ""), hint);
    else part.setAttribute("aria-hidden", "true");
    if (parts.length > 1) {
      part.classList.toggle("number-suite-pill-continues", index < parts.length - 1);
      part.classList.toggle("number-suite-pill-continuation", index > 0);
    }
  });
  return remaining === 0;
}

function concealPrefix(element: HTMLElement, sourcePrefix: string): boolean {
  const nodes = leadingTextNodes(element);
  const fullText = nodes.map((node) => node.data).join("");
  const withoutMarkers = sourcePrefix.replace(new RegExp(WORD_JOINER, "gu"), "");
  const expected = fullText.startsWith(sourcePrefix)
    ? sourcePrefix
    : fullText.startsWith(withoutMarkers) ? withoutMarkers : null;
  if (expected == null || expected.length === 0) {
    return false;
  }
  let remaining = expected.length;
  for (const node of nodes) {
    if (remaining <= 0) {
      break;
    }
    if (node.data.length === 0) {
      continue;
    }
    const take = Math.min(remaining, node.data.length);
    if (take < node.data.length) {
      node.splitText(take);
    }
    const parent = node.parentElement;
    if (parent == null) {
      return false;
    }
    const span = parent.createSpan({ cls: "number-suite-concealed" });
    span.setAttribute("aria-hidden", "true");
    parent.insertBefore(span, node);
    span.appendChild(node);
    remaining -= take;
  }
  return remaining === 0;
}

const MAX_READING_PLANS = 32;

export class HeadingReadingProcessor {
  private readonly cache = new Map<string, ReadingPlanCacheEntry>();
  private readonly containerRequests = new WeakMap<HTMLElement, number>();
  private generation = 0;
  private disposed = false;
  private readonly containers = new Set<WeakRef<HTMLElement>>();
  private readonly containerRefs = new WeakMap<HTMLElement, WeakRef<HTMLElement>>();
  private readonly collectedContainers = new FinalizationRegistry<WeakRef<HTMLElement>>((reference) => {
    this.containers.delete(reference);
  });
  private readonly navigationHandlers = new WeakMap<HTMLElement, EventListener>();

  constructor(
    private readonly app: App,
    private readonly getSettings: () => NumberSuiteSettings,
    private readonly getSnapshot: SemanticSnapshotProvider = createSemanticSnapshot,
  ) {}

  forget(path: string): void {
    this.cache.delete(path);
  }

  invalidate(): void {
    this.cache.clear();
    this.generation += 1;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.invalidate();
    for (const reference of this.containers) {
      const container = reference.deref();
      if (container != null) {
        cleanupNumberSuiteReadingDom(container);
        this.removeReferenceNavigation(container);
      }
      this.collectedContainers.unregister(reference);
    }
    this.containers.clear();
  }

  async process(container: HTMLElement, context: MarkdownPostProcessorContext): Promise<void> {
    if (this.disposed) return;
    if (!this.containerRefs.has(container)) {
      const reference = new WeakRef(container);
      this.containerRefs.set(container, reference);
      this.containers.add(reference);
      this.collectedContainers.register(container, reference, reference);
    }
    this.removeReferenceNavigation(container);
    const request = (this.containerRequests.get(container) ?? 0) + 1;
    const generation = this.generation;
    this.containerRequests.set(container, request);
    cleanupNumberSuiteReadingDom(container);
    const settings = this.getSettings();
    if (!settings.enableReadingView) {
      return;
    }
    const file = this.app.vault.getAbstractFileByPath(normalizePath(context.sourcePath));
    if (!(file instanceof TFile) || file.extension.toLowerCase() !== "md") {
      return;
    }
    const path = file.path;
    const source = await this.app.vault.cachedRead(file);
    if (
      file.path !== path || this.app.vault.getAbstractFileByPath(path) !== file
      || this.generation !== generation
      || this.containerRequests.get(container) !== request
    ) {
      return;
    }
    const overrides = parseNoteOverridesFromSource(source);
    if (overrides == null) return;
    const effective = resolveNoteSettings(settings, overrides);
    const captionCentering = centeredCaptionKinds(settings);
    if (effective.disabled || !effective.valid) return;
    // Reading View virtualizes long documents by temporarily detaching sections while
    // asynchronous post-processors are running. A detached container is still current and
    // must be decorated before Obsidian reattaches it; request and generation checks above
    // reject genuinely stale work without confusing virtualization with disposal.
    const fingerprint = JSON.stringify({ settings, effective });
    let cached = this.cache.get(file.path);
    if (cached == null || cached.fingerprint !== fingerprint || cached.source !== source) {
      cached = {
        source,
        fingerprint,
        ...this.buildPlan(source, settings, effective, file),
      };
    }
    this.cache.delete(path);
    this.cache.set(path, cached);
    if (this.cache.size > MAX_READING_PLANS) {
      const oldest = this.cache.keys().next();
      if (!oldest.done) this.cache.delete(oldest.value);
    }
    const { headings, displayPlan, semanticPlan, referenceCandidates, unverifiedReferenceLines } = cached;
    const section = context.getSectionInfo(container);
    if (section == null) {
      return;
    }
    const sectionHeadings = headings.filter((heading) => (
      heading.line >= section.lineStart && heading.line <= section.lineEnd
    ));
    const rendered = renderedHeadingElements(container);
    const hasExtendedHeadings = sectionHeadings.some((heading) => heading.level >= 7);
    const hasSectionCaption = semanticPlan.some((item) => (
      item.kind === "caption"
      && item.line >= section.lineStart
      && item.line <= section.lineEnd
    ));
    if (
      !hasExtendedHeadings
      && !hasSectionCaption
      && !effective.showVirtualNumbers
      && !effective.concealStoredNumbers
      && settings.storedHeadingNumberStyleScope === "off"
      && !settings.showCaptionNumbers
      && captionCentering.length === 0
      && !settings.showCrossReferences
      && !settings.enhanceNativeWikiHeadingLinks
      && !settings.showNoteNumbers
      && !settings.showImageCaptionTooltips
    ) {
      return;
    }
    if (
      rendered.length > 0
      && (
      rendered.length !== sectionHeadings.length
      || rendered.some((item, index) => {
        const sourceHeading = sectionHeadings[index];
        return sourceHeading == null || item.level !== sourceHeading.level;
      })
      )
    ) {
      return;
    }
    const planByLine = new Map<number, DisplayDecorationPlan[]>();
    for (const item of displayPlan) {
      const items = planByLine.get(item.line) ?? [];
      items.push(item);
      planByLine.set(item.line, items);
    }
    const t = createTranslator(settings.language);
    for (let index = 0; index < rendered.length; index += 1) {
      const renderedHeading = rendered[index];
      const sourceHeading = sectionHeadings[index];
      if (renderedHeading == null || sourceHeading == null) {
        continue;
      }
      const element = renderedHeading.element;
      if (renderedHeading.extendedMarker != null) {
        if (!concealPrefix(element, renderedHeading.extendedMarker)) continue;
        element.classList.add(
          "number-suite-extended-heading",
          `number-suite-extended-heading-h${sourceHeading.level}`,
        );
        element.dataset.numberSuiteHeadingLevel = String(sourceHeading.level);
      }
      const items = planByLine.get(sourceHeading.line) ?? [];
      const conceal = items.find((item) => item.kind === "conceal");
      const virtual = items.find((item) => item.kind === "virtual");
      const stored = items.find((item) => item.kind === "stored");
      let concealed = false;
      if (conceal != null) {
        const prefix = conceal.sourceText ?? source.slice(conceal.from, conceal.to);
        if (concealPrefix(element, prefix)) {
          concealed = true;
        }
      }
      if (stored != null) {
        markStoredNumber(element, stored.label, stored.outlineText, stored.pillKind, headingNumberHint(stored.pillKind, t));
      }
      if (virtual != null) {
        prependVirtualNumber(element, virtual.label, headingNumberHint("virtual", t));
      }
      if (virtual != null && concealed) {
        element.setAttribute("data-number-suite-mode", "show-conceal");
      } else if (virtual != null) {
        element.setAttribute("data-number-suite-mode", "show");
      } else if (concealed) {
        element.setAttribute("data-number-suite-mode", "conceal");
      }
    }
    const sectionSemantic = semanticPlan.filter((item) => (
      item.line >= section.lineStart && item.line <= section.lineEnd
    ));
    // Native HTML may hide, create or reparent links. Preserve this section's native links
    // rather than treating a matching total or matching aliases as source identity.
    const referenceSourceVerified = ![...unverifiedReferenceLines].some((line) => (
      line >= section.lineStart && line <= section.lineEnd
    ));
    const referenceBindings = referenceSourceVerified ? bindRenderedReferences(container, referenceCandidates.filter((candidate) => (
      candidate.line >= section.lineStart && candidate.line <= section.lineEnd
    )), sectionSemantic) : [];
    const roots = captionRoots(container);
    let alignmentRootIndex = 0;
    for (const item of sectionSemantic) {
      if (item.kind !== "caption-alignment" || item.captionKind == null) continue;
      for (; alignmentRootIndex < roots.length; alignmentRootIndex += 1) {
        const root = roots[alignmentRootIndex];
        if (root != null && alignCaption(root, item.captionKind)) {
          alignmentRootIndex += 1;
          break;
        }
      }
    }
    let rootIndex = 0;
    for (const item of sectionSemantic) {
      if (item.kind !== "caption" || item.captionKind == null) continue;
      for (; rootIndex < roots.length; rootIndex += 1) {
        let root = roots[rootIndex];
        if (root != null && item.objectKind != null && captionSharesCarrierRoot(root, item.objectKind)) {
          const centered = root.classList.contains("number-suite-caption-centered");
          const splitCaption = item.sourcePlacement == null
            ? null
            : splitSharedCaptionRoot(
                root,
                item.objectKind,
                item.captionKind,
                item.sourcePlacement,
              );
          if (splitCaption == null) {
            root.classList.remove("number-suite-caption-centered");
            delete root.dataset.numberSuiteCaptionKind;
            if (item.sourcePlacement === "below") continue;
            rootIndex += 1;
            break;
          }
          root.classList.remove("number-suite-caption-centered");
          delete root.dataset.numberSuiteCaptionKind;
          if (centered) splitCaption.classList.add("number-suite-caption-centered");
          if (item.sourcePlacement === "below") {
            roots.splice(rootIndex + 1, 0, splitCaption);
            continue;
          }
          roots.splice(rootIndex, 1, splitCaption, root);
          root = splitCaption;
        }
        if (root != null && enhanceCaption(root, item.captionKind, item.label)) {
          if (item.displayPlacement != null) {
            root.dataset.numberSuiteCaptionPlacement = item.displayPlacement;
          }
          if (settings.showImageCaptionTooltips && (item.tooltipTitle != null || item.tooltipBody != null)) {
            applySemanticTooltip(root, item.tooltipTitle ?? "", item.tooltipBody ?? "");
          }
          if (item.sourcePlacement != null && item.displayPlacement != null && item.objectKind != null) {
            const object = renderedCaptionObject(
              root,
              item.objectKind,
              item.captionKind,
              item.sourcePlacement,
            ) ?? renderedSectionObject(root, item, context);
            if (object != null) {
              placeRenderedCaption(root, object, item.displayPlacement);
              if (settings.showImageCaptionTooltips && object.hoverTarget != null) {
                applySemanticTooltip(
                  object.hoverTarget,
                  item.tooltipTitle ?? "",
                  item.tooltipBody ?? meaningfulImageReplacementText(
                    (object.hoverTarget as HTMLImageElement).alt ?? "",
                  ),
                );
              }
            }
          }
          rootIndex += 1;
          break;
        }
      }
    }
    for (const { anchor, item } of referenceBindings) {
      if (
        item.targetLine != null
        && item.targetKind != null
      ) {
        if (item.kind === "native-link-number") {
          if (item.nativeHiddenPrefix) hideNativeWikiHeadingPrefix(anchor, item.nativeHiddenPrefix);
          if (item.label) {
            const number = anchor.ownerDocument.createElement("span");
            number.className = "number-suite-native-wiki-number";
            // Keep the existing readable spacing while the grey badge
            // remains part of the native anchor (not an independent link).
            number.textContent = `${item.label} `;
            number.setAttribute("aria-hidden", "true");
            anchor.prepend(number);
          }
        } else {
          enhanceReference(anchor, item.label, item.targetLine, item.targetKind);
        }
      }
    }
    this.ensureReferenceNavigation(container, file);
    if (settings.showNoteNumbers) {
      const t = createTranslator(settings.language);
      enhanceNoteReferences(
        container,
        sectionSemantic.filter((item) => item.kind === "note-reference"),
        t,
      );
      enhanceNoteDefinitions(container, semanticPlan);
    }
    if (settings.showImageCaptionTooltips) annotateUnboundImages(container);
  }

  private ensureReferenceNavigation(container: HTMLElement, file: TFile): void {
    const handler: EventListener = (event) => {
      const target = event.target;
      if (target == null || !("nodeType" in target) || target.nodeType !== 1) return;
      const anchor = (target as Element).closest<HTMLElement>(
        "a.number-suite-reference-pill[data-number-suite-reference-line]",
      );
      if (event.defaultPrevented || anchor == null || !container.contains(anchor)
        || anchor.closest(".markdown-embed") !== container.closest(".markdown-embed")) return;
      const line = Number(anchor.dataset.numberSuiteReferenceLine);
      if (!Number.isSafeInteger(line) || line < 0) return;
      event.preventDefault();
      let origin: WorkspaceLeaf | null = null;
      this.app.workspace.iterateAllLeaves((leaf) => {
        if (leaf.view instanceof MarkdownView && leaf.view.containerEl?.contains(container)) origin = leaf;
      });
      void navigateToLine(this.app, file, line, origin);
    };
    container.addEventListener("click", handler);
    this.navigationHandlers.set(container, handler);
  }

  private removeReferenceNavigation(container: HTMLElement): void {
    const handler = this.navigationHandlers.get(container);
    if (handler != null) container.removeEventListener("click", handler);
    this.navigationHandlers.delete(container);
  }

  private buildPlan(
    source: string,
    settings: NumberSuiteSettings,
    effective: ReturnType<typeof resolveNoteSettings>,
    file: TFile,
  ): CachedReadingPlan {
    const snapshot = this.getSnapshot(source);
    const { headings } = snapshot;
    const templateSources = displayTemplateSources(settings);
    const numbering = toNumberingOptions(settings, effective);
    const displayPlan = projectHeadingDisplay(() => snapshot.numberedHeadings(numbering), {
      showVirtualNumbers: effective.showVirtualNumbers,
      virtualNumberFormat: settings.bodyHeadingNumberFormat,
      referenceNumberFormat: settings.referenceHeadingNumberFormat,
      concealStoredNumbers: effective.concealStoredNumbers,
      storedHeadingNumberStyleScope: settings.storedHeadingNumberStyleScope,
      numbering,
      cleanupScope: effective.concealScope,
      templateSources,
      revealOnActiveLine: false,
      selections: [],
      composing: false,
    });
    return {
      headings,
      displayPlan,
      ...readingReferenceSource(snapshot),
      semanticPlan: createSemanticDisplayPlan(source, headings, {
        showCaptionNumbers: settings.showCaptionNumbers,
        captionSectionLevel: captionLevelForDisplay(settings),
        centeredCaptionKinds: centeredCaptionKinds(settings),
        captionPlacements: captionPlacements(settings),
        showImageCaptionTooltips: settings.showImageCaptionTooltips,
        showCrossReferences: settings.showCrossReferences,
        enhanceNativeWikiHeadingLinks: settings.enhanceNativeWikiHeadingLinks,
        isSameFileWikiTarget: (filePart) => this.app.metadataCache.getFirstLinkpathDest(filePart, file.path) === file,
        showNoteNumbers: settings.showNoteNumbers,
        noteSelections: [],
        numbering,
        templateSources,
        headingDisplayPlan: displayPlan,
        composing: false,
      }, snapshot),
    };
  }
}
