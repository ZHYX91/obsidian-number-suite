import { parseHeadingSections } from "./heading-sections";

export type HeadingMovePlacement = "before" | "after" | "inside";

/** A single bounded editor change; the caller must compare expectedSource again before committing. */
export interface HeadingMovePlan {
  readonly expectedSource: string;
  readonly from: number;
  readonly to: number;
  readonly original: string;
  readonly replacement: string;
  readonly resultSource: string;
  readonly headingLevel: number;
  readonly nextHeadingLines: ReadonlyMap<number, number>;
}

/**
 * Relocate a complete heading section among siblings under the same parent.
 * This never promotes/demotes headings or regenerates Markdown. A single
 * contiguous change keeps the entire move as one editor undo transaction.
 */
export function planSameParentHeadingMove(
  source: string,
  movingLine: number,
  targetLine: number,
  placement: "before" | "after",
): HeadingMovePlan | null {
  const move = assessHeadingMove(source, movingLine, targetLine, placement, false);
  return move === "unchanged" ? null : move;
}

export function assessHeadingMove(
  source: string,
  movingLine: number,
  targetLine: number,
  placement: HeadingMovePlacement,
  allowReparenting: boolean,
): HeadingMovePlan | "unchanged" | null {
  if (placement === "inside" && !allowReparenting) return null;
  if (movingLine === targetLine) return "unchanged";
  const { atx, sections } = parseHeadingSections(source);
  const movingIndex = sections.findIndex((section) => section.line === movingLine);
  const targetIndex = sections.findIndex((section) => section.line === targetLine);
  const moving = sections[movingIndex];
  const target = sections[targetIndex];
  if (moving?.atx == null || target?.atx == null) return null;
  const destinationParent = placement === "inside" ? target : target.parent;
  const changesParent = moving.parent !== destinationParent;
  if (changesParent && !allowReparenting) return null;
  const level = placement === "inside" ? target.level + 1 : target.level;
  if (!changesParent && placement !== "inside" && moving.level !== level) return null;
  const levelDelta = changesParent ? level - moving.level : 0;

  const sectionEnd = (index: number): number => {
    const level = sections[index]!.level;
    for (let next = index + 1; next < sections.length; next += 1) {
      if (sections[next]!.level <= level) return sections[next]!.sectionFrom;
    }
    return source.length;
  };
  const movingFrom = moving.sectionFrom;
  const movingTo = sectionEnd(movingIndex);
  const targetAt = placement === "before"
    ? target.sectionFrom
    : sectionEnd(targetIndex);
  if (target.headingFrom > movingFrom && target.headingFrom < movingTo) return null;
  if (targetAt > movingFrom && targetAt < movingTo) return null;
  if (levelDelta !== 0 && sections.some((section) => section.atx == null && section.headingFrom >= movingFrom && section.headingFrom < movingTo)) return null;
  const edits = atx.flatMap((heading) => {
    if (levelDelta === 0 || heading.lineFrom < movingFrom || heading.lineFrom >= movingTo) return [];
    return [{ from: heading.markerFrom, length: heading.level, level: heading.level + levelDelta }];
  });
  if (edits.some((edit) => edit.level < 1 || edit.level > 9)) return null;
  if (!changesParent && (targetAt === movingFrom || targetAt === movingTo)) return "unchanged";

  const from = Math.min(movingFrom, targetAt);
  const to = Math.max(movingTo, targetAt);
  // Rotate two whole contiguous source intervals without touching surrounding text.
  const pivot = movingFrom < targetAt ? movingTo : movingFrom;
  const before = source.slice(from, pivot);
  const after = source.slice(pivot, to);
  const rotates = targetAt !== movingFrom && targetAt !== movingTo;
  // Interior blocks keep their own terminators (for example the blank line
  // that closes a raw HTML block). At EOF the file suffix belongs to the
  // document: keep it there and retain the entire gap between the two blocks.
  let replacement = rotates ? after + before : source.slice(from, to);
  let beforeShift = after.length;
  if (rotates && to === source.length) {
    const leftEnd = separatorStart(before);
    const rightEnd = separatorStart(after);
    const gap = before.slice(leftEnd);
    if (gap.length === 0) return null;
    replacement = after.slice(0, rightEnd) + gap + before.slice(0, leftEnd) + after.slice(rightEnd);
    beforeShift = rightEnd + gap.length;
  }
  const rotatedOffset = (offset: number): number => {
    if (!rotates || offset < from || offset >= to) return offset;
    return offset >= pivot ? offset - before.length : offset + beforeShift;
  };
  // All marker edits belong to one moved interval and keep their relative order.
  const updatedMarkers = edits.map((edit) => ({ ...edit, from: rotatedOffset(edit.from) }));
  if (updatedMarkers.length > 0) {
    const chunks: string[] = [];
    let cursor = 0;
    for (const marker of updatedMarkers) {
      const offset = marker.from - from;
      chunks.push(replacement.slice(cursor, offset), "#".repeat(marker.level));
      cursor = offset + marker.length;
    }
    chunks.push(replacement.slice(cursor));
    replacement = chunks.join("");
  }
  const original = source.slice(from, to);
  if (replacement === original) return "unchanged";
  // Reparse both joins and verify identity, heading levels, and parentage.
  const result = source.slice(0, from) + replacement + source.slice(to);
  const resultSections = parseHeadingSections(result).sections;
  if (resultSections.length !== sections.length) return null;
  const resultAt = new Map(resultSections.map((section) => [section.headingFrom, section]));
  const firstMarker = updatedMarkers[0]?.from ?? Infinity;
  const lastMarker = updatedMarkers[updatedMarkers.length - 1]?.from ?? Infinity;
  const relocatedOffset = (offset: number): number => {
    const rotated = rotatedOffset(offset);
    if (rotated <= firstMarker) return rotated;
    if (rotated > lastMarker) return rotated + updatedMarkers.length * levelDelta;
    // Count preceding marker starts in O(log n), including documents with large subtrees.
    let low = 0;
    let high = updatedMarkers.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (updatedMarkers[middle]!.from < rotated) low = middle + 1;
      else high = middle;
    }
    return rotated + low * levelDelta;
  };
  const nextHeadingLines = new Map<number, number>();
  for (const section of sections) {
    const current = resultAt.get(relocatedOffset(section.headingFrom));
    const parent = section === moving ? destinationParent : section.parent;
    const expectedParent = parent == null ? null : resultAt.get(relocatedOffset(parent.headingFrom));
    const delta = section.headingFrom >= movingFrom && section.headingFrom < movingTo ? levelDelta : 0;
    if (current?.level !== section.level + delta || current.parent !== expectedParent
      || current.atx?.content !== section.atx?.content) return null;
    if (section.atx != null) nextHeadingLines.set(section.line, current.line);
  }
  return Object.freeze({
    expectedSource: source, from, to, original, replacement, resultSource: result, headingLevel: moving.level + levelDelta, nextHeadingLines,
  });
}

/** Keep trailing spaces of nonblank lines (including hard breaks) with their section. */
function separatorStart(text: string): number {
  let start = text.length;
  for (;;) {
    let previous = start;
    while (previous > 0 && (text[previous - 1] === " " || text[previous - 1] === "\t")) previous -= 1;
    if (text[previous - 1] === "\n") {
      previous -= 1;
      if (text[previous - 1] === "\r") previous -= 1;
    } else if (text[previous - 1] === "\r") {
      previous -= 1;
    } else {
      return start;
    }
    start = previous;
  }
}
