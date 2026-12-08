import { describe, expect, it } from "vitest";
import { createDisplayPlan } from "../../src/application/display-plan";
import { createSemanticDisplayPlan } from "../../src/application/semantic-display-plan";
import { parseAtxHeadings } from "../../src/core/heading-parser";
import { BUILT_IN_SCHEMES } from "../../src/core/schemes";
import type { NumberingOptions, CleanupTemplateSource } from "../../src/core/types";

const numbering: NumberingOptions = {
  scheme: BUILT_IN_SCHEMES.hierarchical,
  missingLevelStrategy: "fill-one",
  starts: {},
};
const templateSources: CleanupTemplateSource[] = [{
  schemeId: "hierarchical",
  schemeName: "Hierarchical",
  revision: 1,
  templates: BUILT_IN_SCHEMES.hierarchical.templates,
}];

function references(source: string, enabled: boolean, numbered = true, isSameFileWikiTarget?: (filePart: string) => boolean) {
  const headings = parseAtxHeadings(source);
  const headingDisplayPlan = createDisplayPlan(headings, {
    showVirtualNumbers: numbered,
    concealStoredNumbers: false,
    numbering,
    cleanupScope: "templates",
    templateSources,
    revealOnActiveLine: false,
    selections: [],
    composing: false,
  });
  return createSemanticDisplayPlan(source, headings, {
    showCaptionNumbers: true,
    centeredCaptionKinds: [],
    showCrossReferences: false,
    enhanceNativeWikiHeadingLinks: enabled,
    ...(isSameFileWikiTarget == null ? {} : { isSameFileWikiTarget }),
    showNoteNumbers: false,
    noteSelections: [],
    numbering,
    templateSources,
    headingDisplayPlan,
    composing: false,
  }).filter((item) => item.kind === "native-link-number");
}

describe("optional same-note Wiki heading link enhancement", () => {
  it("stays off until explicitly enabled and retains authored aliases", () => {
    const source = "# Heading\nSee [[#Heading]] and [[#Heading|chapter]].";
    expect(references(source, false)).toEqual([]);
    const enabled = references(source, true);
    expect(enabled.map((item) => item.label)).toEqual(["1", "1"]);
    expect(enabled.map((item) => item.targetLine)).toEqual([0, 0]);
    // The original link text and alias are owned by Obsidian; only numbers
    // are projected as non-interactive widgets before the native links.
    expect(enabled.every((item) => item.from === item.to)).toBe(true);
    expect(references(source, true, false)).toEqual([]);
  });

  it("never deduplicates a badge against a user-authored numeric alias", () => {
    const source = "# Heading\nSee [[#Heading|1 Heading]].";
    expect(references(source, true).map((item) => item.label)).toEqual(["1"]);
  });

  it("leaves other-file, embedded, block, caption and ambiguous links native", () => {
    const source = [
      "# Same", "# Same", "Figure: Diagram",
      "See [[#Same]] [[Other#Same]] ![[#Same]] [[#Figure: Diagram]] [[#^block]]",
    ].join("\n");
    expect(references(source, true)).toEqual([]);
  });

  it("authenticates file-qualified links with the host resolver and preserves aliases", () => {
    const source = "# Heading\n[[note#Heading|chapter]] [[folder/note.md#Heading|named]] [[Other#Heading]] ![[note#Heading]] [[note#^block]]";
    expect(references(source, true)).toEqual([]);
    const links = references(source, true, true, (path) => path === "note" || path === "folder/note.md");
    expect(links.map((item) => item.label)).toEqual(["1", "1"]);
    expect(links.map((item) => source.slice(item.from).split(" ")[0])).toEqual([
      "[[note#Heading|chapter]]", "[[folder/note.md#Heading|named]]",
    ]);
  });

  it("retains adjacent and nested eligible links while rejecting prefixed lookalikes", () => {
    const source = "# Heading\n@[[#Heading]] ![[#Heading]] [[[#Heading]] " +
      "😊[[#Heading|emoji]] [[#Heading]][[#Heading]] ![[bad [[#Heading|nested]]";
    const links = references(source, true);
    expect(links.map((item) => source.slice(item.from).split("]]")[0] + "]]"))
      .toEqual(["[[#Heading|emoji]]", "[[#Heading]]", "[[#Heading]]", "[[#Heading|nested]]"]);
    expect(links.map((item) => item.targetLine)).toEqual([0, 0, 0, 0]);
  });

  it("protects fenced and inline code as well as escaped Wiki lookalikes", () => {
    const source = "# Heading\n" + "\\[[#Heading]]" +
      " `[[#Heading]]`\n```md\n[[#Heading]]\n```";
    expect(references(source, true)).toEqual([]);
  });

  it.each(["!", "@"])("uses backslash parity for the %s prefix before a native Wiki link", (prefix) => {
    for (const slashes of [1, 2, 3, 4]) {
      const source = "# Heading\n" + "\\".repeat(slashes) + prefix + "[[#Heading|chapter]]";
      const links = references(source, true);
      expect(links.map((item) => ({ from: item.from, label: item.label })))
        .toEqual(slashes % 2 === 1 ? [{ from: source.indexOf("[[#"), label: "1" }] : []);
    }
  });

  it("uses backslash parity at the Wiki opener itself", () => {
    for (const slashes of [1, 2, 3, 4]) {
      const source = "# Heading\n" + "\\".repeat(slashes) + "[[#Heading]]";
      expect(references(source, true).map((item) => item.label)).toEqual(slashes % 2 === 0 ? ["1"] : []);
    }
  });
});
