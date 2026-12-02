import type {
  DisplayDecorationPlan,
  HeadingNumberPillKind,
  StoredHeadingNumberPillKind,
} from "./display-plan";
import type { HeadingSection } from "./heading-sections";
import type { HeadingLevel } from "../core/types";

export interface StoredHeadingNumberPill {
  readonly label: string;
  readonly kind: StoredHeadingNumberPillKind;
}

export interface HeadingMapNode {
  readonly id: string;
  readonly line: number;
  readonly level: HeadingLevel;
  readonly title: string;
  readonly numberLabel: string | null;
  readonly numberKind?: HeadingNumberPillKind | null;
  readonly storedNumber?: StoredHeadingNumberPill | null;
  readonly parentLine: number | null;
  readonly siblingLines: { up: number | null; down: number | null };
  readonly children: HeadingMapNode[];
}

export const HEADING_MAP_DOCUMENT_ID = "document-root";

export interface HeadingMapDocumentNode {
  readonly id: typeof HEADING_MAP_DOCUMENT_ID;
  readonly line: 0;
  readonly level: 0;
  readonly title: string;
  readonly numberLabel: null;
  readonly parentLine: null;
  readonly siblingLines: { up: null; down: null };
  readonly numberKind?: null;
  readonly storedNumber?: null;
  readonly children: HeadingMapNode[];
}

export type HeadingMapTreeNode = HeadingMapNode | HeadingMapDocumentNode;

/** The document is a view-only root, including when it has no headings. */
export function createHeadingMapDocument(title: string, children: HeadingMapNode[]): HeadingMapDocumentNode {
  return { id: HEADING_MAP_DOCUMENT_ID, line: 0, level: 0, title, numberLabel: null, parentLine: null, siblingLines: { up: null, down: null }, children };
}

/** Initial overview follows structural depth, including notes that skip heading levels. */
export function headingMapOverview(roots: readonly HeadingMapNode[]): Set<string> {
  const collapsed = new Set<string>();
  const visit = (node: HeadingMapNode, depth: number): void => {
    if (depth >= 2 && node.children.length > 0) collapsed.add(node.id);
    for (const child of node.children) visit(child, depth + 1);
  };
  for (const root of roots) visit(root, 1);
  return collapsed;
}

export interface HeadingMapOptions {
  readonly nodeIds?: ReadonlyMap<number, string>;
  readonly headingDisplayPlan: readonly DisplayDecorationPlan[];
}

const TRAILING_BLOCK_ID = /(?:^|[ \t])\^[A-Za-z0-9-]{1,128}[ \t]*$/u;

function withoutBlockId(value: string): string {
  return value.replace(TRAILING_BLOCK_ID, "").trim();
}

/** Project actionable headings through their nearest displayed ancestor. */
export function createHeadingMap(
  sections: readonly HeadingSection[],
  options: HeadingMapOptions,
): HeadingMapNode[] {
  const planByLine = new Map<number, DisplayDecorationPlan[]>();
  for (const item of options.headingDisplayPlan) {
    const linePlan = planByLine.get(item.line) ?? [];
    linePlan.push(item);
    planByLine.set(item.line, linePlan);
  }

  const roots: HeadingMapNode[] = [];
  const displayed = new Map<HeadingSection, HeadingMapNode | null>();
  const previous = new Map<HeadingSection | null, HeadingMapNode | null>();
  let index = 0;
  for (const section of sections) {
    const heading = section.atx;
    const parent = section.parent === null ? null : displayed.get(section.parent);
    if (heading == null) {
      displayed.set(section, parent ?? null);
      // A one-step reorder cannot jump over an undisplayed Setext sibling.
      previous.set(section.parent, null);
      continue;
    }
    const linePlan = planByLine.get(heading.line) ?? [];
    const conceal = linePlan.find((item) => item.kind === "conceal");
    const virtual = linePlan.find((item) => item.kind === "virtual");
    const stored = linePlan.find((item) => item.kind === "stored");
    const prefix = conceal?.sourceText ?? stored?.sourceText ?? "";
    const visible = prefix.length > 0 && heading.content.startsWith(prefix)
      ? heading.content.slice(prefix.length).trimStart()
      : heading.content;
    const title = withoutBlockId(visible);
    index += 1;
    const node: HeadingMapNode = {
      id: options.nodeIds?.get(heading.line) ?? `heading-${index}`,
      line: heading.line,
      level: heading.level,
      title,
      numberLabel: virtual?.label ?? stored?.label ?? null,
      numberKind: virtual != null ? "virtual" : stored?.pillKind ?? null,
      storedNumber: virtual != null && stored != null ? { label: stored.label, kind: stored.pillKind } : null,
      parentLine: section.parent?.line ?? null,
      siblingLines: { up: null, down: null },
      children: [],
    };
    (parent?.children ?? roots).push(node);
    displayed.set(section, node);
    const sibling = previous.get(section.parent);
    if (sibling?.level === node.level) {
      sibling.siblingLines.down = node.line;
      node.siblingLines.up = sibling.line;
    }
    previous.set(section.parent, node);
  }
  return roots;
}

export function findHeadingMapNode(
  roots: readonly HeadingMapNode[],
  id: string,
): HeadingMapNode | null {
  for (const root of roots) {
    if (root.id === id) return root;
    const child = findHeadingMapNode(root.children, id);
    if (child != null) return child;
  }
  return null;
}
