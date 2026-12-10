import type { DisplayDecorationPlan, HeadingNumberPillKind } from "./display-plan";
import { createHeadingPresentation, type StoredHeadingNumberPill } from "./heading-presentation";
import type { HeadingSection } from "./heading-sections";
import type { HeadingLevel } from "../core/types";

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

/** Project actionable headings through their nearest displayed ancestor. */
export function createHeadingMap(
  sections: readonly HeadingSection[],
  options: HeadingMapOptions,
): HeadingMapNode[] {
  const present = createHeadingPresentation(options.headingDisplayPlan);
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
    index += 1;
    const node: HeadingMapNode = {
      id: options.nodeIds?.get(heading.line) ?? `heading-${index}`,
      line: heading.line,
      level: heading.level,
      ...present(heading),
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
