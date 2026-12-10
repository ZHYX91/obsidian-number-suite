import type { ParsedHeading } from "../core/types";
import type { DisplayDecorationPlan, HeadingNumberPillKind, StoredHeadingNumberPillKind } from "./display-plan";

export interface StoredHeadingNumberPill {
  readonly label: string;
  readonly kind: StoredHeadingNumberPillKind;
}

export interface HeadingPresentation {
  readonly title: string;
  readonly numberLabel: string | null;
  readonly numberKind: HeadingNumberPillKind | null;
  readonly storedNumber: StoredHeadingNumberPill | null;
}

const TRAILING_BLOCK_ID = /(?:^|[ \t])\^[A-Za-z0-9-]{1,128}[ \t]*$/u;

/** Use the same title and pill rules in Outline and the heading map. */
export function createHeadingPresentation(displayPlan: readonly DisplayDecorationPlan[]) {
  const byLine = new Map<number, DisplayDecorationPlan[]>();
  for (const item of displayPlan) {
    const line = byLine.get(item.line);
    if (line == null) byLine.set(item.line, [item]);
    else line.push(item);
  }
  return (heading: ParsedHeading): HeadingPresentation => {
    const line = byLine.get(heading.line) ?? [];
    const conceal = line.find((item) => item.kind === "conceal");
    const virtual = line.find((item) => item.kind === "virtual");
    const stored = line.find((item) => item.kind === "stored");
    const prefix = conceal?.sourceText ?? stored?.sourceText ?? "";
    const visible = prefix.length > 0 && heading.content.startsWith(prefix)
      ? heading.content.slice(prefix.length).trimStart() : heading.content;
    return {
      title: visible.replace(TRAILING_BLOCK_ID, "").trim(),
      numberLabel: virtual?.label ?? stored?.label ?? null,
      numberKind: virtual != null ? "virtual" : stored?.pillKind ?? null,
      storedNumber: virtual != null && stored != null ? { label: stored.label, kind: stored.pillKind } : null,
    };
  };
}
