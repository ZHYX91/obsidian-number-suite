import { describe, expect, it } from "vitest";

import { createDisplayPlan } from "../../src/application/display-plan";
import { createHeadingMap, createHeadingMapDocument, headingMapOverview } from "../../src/application/heading-map";
import { layoutHeadingMap } from "../../src/application/heading-map-layout";
import { parseHeadingSections } from "../../src/application/heading-sections";
import { BUILT_IN_SCHEMES } from "../../src/core/schemes";
import type { CleanupTemplateSource, NumberingOptions } from "../../src/core/types";

const numbering: NumberingOptions = {
  scheme: BUILT_IN_SCHEMES.hierarchical,
  missingLevelStrategy: "fill-one",
  starts: {},
};

const templates: readonly CleanupTemplateSource[] = [{
  schemeId: "hierarchical",
  schemeName: "Hierarchical",
  revision: 1,
  templates: BUILT_IN_SCHEMES.hierarchical.templates,
}];

function mapFor(
  source: string,
  showVirtualNumbers = true,
  concealStoredNumbers = false,
  recognizeStoredNumbers = true,
) {
  const { atx, sections } = parseHeadingSections(source);
  const plan = createDisplayPlan(atx, {
    showVirtualNumbers,
    concealStoredNumbers,
    storedHeadingNumberStyleScope: recognizeStoredNumbers ? "templates" : "off",
    numbering,
    cleanupScope: "templates",
    templateSources: templates,
    revealOnActiveLine: false,
    selections: [],
    composing: false,
  });
  return createHeadingMap(sections, { headingDisplayPlan: plan });
}

describe("heading mind map", () => {
  it("finds actual same-parent, same-level siblings regardless of visual filtering", () => {
    const roots = mapFor("# Root\n## A\n### A1\n## B\n## C\n# Other\n## D");
    const [root, other] = roots;
    const a = root?.children[0], a1 = a?.children[0];
    const b = root?.children[1], c = root?.children[2], d = other?.children[0];
    expect(a?.siblingLines.up).toBeNull();
    expect(a?.siblingLines.down).toBe(b?.line);
    expect(b?.siblingLines.down).toBe(c?.line);
    expect(c?.siblingLines.down).toBeNull();
    expect(a1?.siblingLines.up).toBeNull();
    expect(d?.siblingLines.up).toBeNull();

    // Two children under the same parent can still have different actual levels.
    const skipped = mapFor("# Root\n### High\n## Low");
    expect(skipped[0]!.children[0]!.siblingLines.down).toBeNull();
  });

  it("projects through hidden Setext headings without claiming unrelated children", () => {
    const roots = mapFor("# A\nBody A\n\nB\n===\n## C\n## D\n\nE\n===\n## F");
    expect(roots.map((node) => node.title)).toEqual(["A", "C", "D", "F"]);
    expect(roots[0]!.children).toEqual([]);
    expect(roots.map((node) => node.parentLine)).toEqual([null, 3, 3, 8]);
    expect(roots[1]!.siblingLines.down).toBe(roots[2]!.line);
    expect(roots[2]!.siblingLines.down).toBeNull();
  });

  it("projects a Setext subsection onto its visible ancestor while retaining its true parent", () => {
    const [root] = mapFor("# Root\n\nInvisible\n---\n### A\n### B\n## Visible");
    expect(root!.children.map((node) => node.title)).toEqual(["A", "B", "Visible"]);
    expect(root!.children.map((node) => node.parentLine)).toEqual([2, 2, 0]);
    expect(root!.children[0]!.siblingLines.down).toBe(5);
    expect(root!.children[1]!.siblingLines.down).toBeNull();
  });

  it("does not jump across an invisible sibling even if it has no visible children", () => {
    const roots = mapFor("# A\n\nB\n===\n# C");
    expect(roots.map((node) => node.title)).toEqual(["A", "C"]);
    expect(roots[0]!.siblingLines.down).toBeNull();
  });

  it("connects every parentless heading to the document without merging its namesake H1", () => {
    const roots = mapFor("## Before\n#### Child\n# Note\n## Section\n# Last");
    const document = createHeadingMapDocument("Note", roots);
    expect(document).toMatchObject({ title: "Note", level: 0, numberLabel: null, line: 0 });
    expect(document.children.map((node) => node.title)).toEqual(["Before", "Note", "Last"]);
    expect(layoutHeadingMap([document], new Set()).edges).toHaveLength(5);
  });

  it("keeps the document root for an empty note", () => {
    const document = createHeadingMapDocument("Empty", mapFor(""));
    const layout = layoutHeadingMap([document], new Set());
    expect(layout.nodes).toHaveLength(1);
    expect(layout.nodes[0]?.node.children).toEqual([]);
    expect(layout.edges).toEqual([]);
  });

  it("limits the initial overview by structural depth instead of heading level", () => {
    const roots = mapFor("## Start\n#### Jump\n###### Deep\n#### Sibling\n# Last");
    const collapsed = headingMapOverview(roots);
    const layout = layoutHeadingMap([createHeadingMapDocument("Note", roots)], collapsed);
    expect(layout.nodes.map(({ node }) => node.title)).toEqual(["Note", "Start", "Jump", "Sibling", "Last"]);
    expect(collapsed.has(roots[0]!.children[0]!.id)).toBe(true);
  });

  it("builds a heading-only hierarchy and treats skipped levels as direct children", () => {
    const roots = mapFor([
      "# Root",
      "### Jump",
      "#### Deep",
      "## Sibling",
      "# Other",
    ].join("\n"));

    expect(roots).toHaveLength(2);
    expect(roots[0]).toMatchObject({ title: "Root", numberLabel: "1", level: 1 });
    expect(roots[0]?.children).toHaveLength(2);
    expect(roots[0]?.children[0]).toMatchObject({ title: "Jump", level: 3 });
    expect(roots[0]?.children[0]?.children[0]).toMatchObject({ title: "Deep", level: 4 });
    expect(roots[0]?.children[1]).toMatchObject({ title: "Sibling", level: 2 });
    expect(roots[1]).toMatchObject({ title: "Other", numberLabel: "2" });
  });

  it("moves a reliably recognized visible stored number into the left handle", () => {
    const roots = mapFor("# 7 Stored\n## 7.2 Child", false, false);

    expect(roots[0]).toMatchObject({ title: "Stored", numberLabel: "7" });
    expect(roots[0]?.children[0]).toMatchObject({ title: "Child", numberLabel: "7.2" });
  });

  it("shows independently sourced virtual and stored numbers with distinct kinds", () => {
    const source = "# 2.1 Experiment";
    const { atx, sections } = parseHeadingSections(source);
    const headingDisplayPlan = createDisplayPlan(atx, {
      showVirtualNumbers: true, concealStoredNumbers: false, storedHeadingNumberStyleScope: "common",
      numbering, cleanupScope: "templates", templateSources: templates,
      revealOnActiveLine: false, selections: [], composing: false,
    });
    const result = createHeadingMap(sections, { headingDisplayPlan });
    expect(result[0]).toMatchObject({
      title: "Experiment", numberKind: "virtual", numberLabel: "1",
      storedNumber: { label: "2.1", kind: "stored" },
    });
    const suspicious = mapFor("# 2026.11 Release", false);
    expect(suspicious[0]).toMatchObject({
      title: "2026.11 Release", numberLabel: null, storedNumber: null,
    });
  });

  it("uses the virtual replacement label when a stored prefix is concealed", () => {
    const roots = mapFor("# 7 Stored", true, true);

    expect(roots[0]).toMatchObject({ title: "Stored", numberLabel: "1" });
  });

  it("does not interpret stored numbering when the note has opted out", () => {
    const roots = mapFor("# 7 Stored", false, false, false);

    expect(roots[0]).toMatchObject({ title: "7 Stored", numberLabel: null });
  });

  it("supports top-to-bottom structure anchors without changing document order", () => {
    const roots = mapFor("# Root\n## A\n## B");
    const layout = layoutHeadingMap(roots, new Set(), "top-to-bottom");
    expect(layout.nodes.map(({ node }) => node.title)).toEqual(["Root", "A", "B"]);
    const root = layout.nodes[0]!;
    const child = layout.nodes[1]!;
    expect(child.y).toBeGreaterThan(root.y);
    expect(layout.edges[0]).toMatchObject({
      fromX: root.x + 132,
      fromY: root.y + 48,
      toX: child.x + 132,
      toY: child.y,
    });
  });

  it("lays out only visible descendants when a branch is collapsed", () => {
    const roots = mapFor("# Root\n## A\n### A1\n## B");
    const root = roots[0];
    expect(root).toBeDefined();
    if (root == null) return;

    const expanded = layoutHeadingMap(roots, new Set());
    expect(expanded.nodes).toHaveLength(4);
    const collapsed = layoutHeadingMap(roots, new Set([root.id]));
    expect(collapsed.nodes).toHaveLength(1);
    expect(collapsed.edges).toHaveLength(0);
  });
});
