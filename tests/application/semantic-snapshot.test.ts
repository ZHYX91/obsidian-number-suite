import { describe, expect, it, vi } from "vitest";
import { RecentSemanticSnapshots, SemanticSnapshotCache } from "../../src/application/semantic-snapshot";
import { imageTooltipContentAtOffset } from "../../src/application/semantic-display-plan";
import { parseHeadingSections } from "../../src/application/heading-sections";
import { DEFAULT_SETTINGS, toNumberingOptions } from "../../src/config/settings";
import { parseNoteOverrides, resolveNoteSettings } from "../../src/config/frontmatter";

describe("semantic snapshots", () => {
  it("reuses source facts across selections and changes presentation without stale settings", () => {
    const cache = new SemanticSnapshotCache();
    const document = {};
    const source = "![Alt](image.png)\nFigure: Example";
    const read = vi.fn(() => source);
    const snapshot = cache.get(document, read);
    expect(cache.get(document, read)).toBe(snapshot);
    expect(read).toHaveBeenCalledTimes(1);
    expect(imageTooltipContentAtOffset(source, 4, true, snapshot)?.title).toBe("Figure 1: Example");
    expect(imageTooltipContentAtOffset(source, 4, false, snapshot)?.title).toBe("Figure: Example");
    const next = cache.get({}, () => source.replace("Example", "Changed"));
    expect(next).not.toBe(snapshot);
    expect(imageTooltipContentAtOffset(next.source, 4, true, next)?.title).toBe("Figure 1: Changed");
  });

  it("looks up inline images with original offsets without scanning the source again", () => {
    const source = "Text ![Inside](a.png) text\r\n\r\n# Next";
    const snapshot = new SemanticSnapshotCache().get({}, () => source);
    expect(imageTooltipContentAtOffset(source, 12, true, snapshot)).toEqual({ title: "", body: "Inside" });
    expect(imageTooltipContentAtOffset(source, -1, true, snapshot)).toBeNull();
    expect(imageTooltipContentAtOffset(source, source.length + 1, true, snapshot)).toBeNull();
  });

  it("shares source facts between editor documents and text consumers for the exact revision", () => {
    const recent = new RecentSemanticSnapshots();
    const editor = new SemanticSnapshotCache((source) => recent.get(source));
    const source = "# Before ^id\r\n\r\nSetext\r\n======\r\n\r\n## Child\r\nFigure: Example";
    const snapshot = editor.get({}, () => source);
    expect(recent.get(source)).toBe(snapshot);
    expect(snapshot.sections).toEqual(parseHeadingSections(source).sections);
    expect(snapshot.sections[2]?.atx).toBe(snapshot.headings[1]);
    const changed = recent.get(source.replace("Before", "Later"));
    expect(changed).not.toBe(snapshot);
    expect(changed.headings[0]?.content).toBe("Later ^id");
    for (let index = 0; index < 7; index += 1) recent.get(`# Revision ${index}`);
    expect(recent.get(source)).not.toBe(snapshot);
  });

  it("reuses computed heading numbering for equivalent options only", () => {
    const recent = new RecentSemanticSnapshots();
    const settings = { ...DEFAULT_SETTINGS, selectedSchemeId: "hierarchical", showVirtualNumbers: true };
    const snapshot = recent.get("# First\n## Child");
    const numbering = (frontmatter: unknown) => toNumberingOptions(settings, resolveNoteSettings(settings, parseNoteOverrides(frontmatter)));
    const original = snapshot.numberedHeadings(numbering(null));
    expect(snapshot.numberedHeadings(numbering(null))).toBe(original);
    const laterStart = snapshot.numberedHeadings(numbering({ "number-suite": ["heading.first-number.h1=8"] }));
    expect(laterStart.map((heading) => heading.label)).toEqual(["8", "8.1"]);
    expect(snapshot.numberedHeadings(numbering(null)).map((heading) => heading.label)).toEqual(["1", "1.1"]);
  });
});
