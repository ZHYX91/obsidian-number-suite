import * as obsidian from "obsidian";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as yaml from "yaml";

import { notePropertySourceIssues, parseFrontmatterRecordFromSource } from "../../src/config/frontmatter-source";

afterEach(() => vi.restoreAllMocks());

function frontmatterRecord(frontmatter: string, parse = (source: string): unknown =>
  yaml.parse(source, { merge: true, uniqueKeys: false }) as unknown) {
  vi.spyOn(obsidian, "getFrontMatterInfo").mockReturnValue({ exists: true, frontmatter, from: 0, to: 0, contentStart: 0 });
  vi.spyOn(obsidian, "parseYaml").mockImplementation(parse);
  return parseFrontmatterRecordFromSource(`---\n${frontmatter}\n---\n# A`);
}

describe("Number Suite frontmatter source checks", () => {
  it("rejects duplicate top-level Number Suite property keys", () => {
    expect(notePropertySourceIssues([
      "number-suite:",
      "  - heading.virtual=true",
      "number-suite:",
      "  - heading.virtual=false",
    ].join("\n"))).toEqual([{
      code: "source-ambiguous",
      field: "all",
      message: "Duplicate Number Suite property key requires manual review: number-suite",
      details: { kind: "source-duplicate-key", key: "number-suite" },
    }]);
  });

  it("requires quoted plugin property keys to be reviewed manually", () => {
    expect(notePropertySourceIssues("'number-suite': [disabled=true]")[0]).toMatchObject({
      code: "source-ambiguous",
      field: "all",
    });
  });

  it("treats colons inside plain keys and Unicode edge spaces as part of their names", () => {
    expect(notePropertySourceIssues([
      "number-suite:owner: Ana",
      "number-suite:stage: review",
      "number-suite\u00a0: retained",
      "number-suite:\u3000suffix: retained",
      "number-suite: [heading.virtual=true]",
    ].join("\n"))).toEqual([]);
  });

  it("does not mistake indented list items for top-level properties", () => {
    expect(notePropertySourceIssues("number-suite:\n  - heading.scheme=legal")).toEqual([]);
  });

  it.each([
    "  'number-suite': [disabled=true]",
    String.raw`"number\u002dsuite": [disabled=true]`,
    "{ 'number-suite': [disabled=true] }",
    "{ owner: Ana, 'number-suite': [disabled=true] }",
  ])("requires manual review of a quoted top-level spelling %s", (source) => {
    expect(frontmatterRecord(source)).toBeNull();
  });

  it("flags equivalent spellings of the same explicit root key", () => {
    const source = String.raw`{ "number\u002dsuite": [disabled=true], number-suite: [disabled=false] }`;
    expect(notePropertySourceIssues(source).map(({ details }) => details)).toEqual([
      { kind: "source-quoted-key", key: "number-suite" },
      { kind: "source-duplicate-key", key: "number-suite" },
    ]);
  });

  it("accepts an indented root mapping and preserves nested properties", () => {
    const parsed = { "number-suite": ["disabled=true"], other: { "number-suite": "Keep" } };
    expect(frontmatterRecord("  number-suite: [disabled=true]\n  other:\n    'number-suite': Keep")).toEqual(parsed);
    expect(frontmatterRecord("{ number-suite: [disabled=true], other: { 'number-suite': Keep } }")).toEqual(parsed);
  });

  it("keeps merge-derived values as supplied by Obsidian", () => {
    expect(frontmatterRecord("base: &base { 'number-suite': [disabled=true] }\n<<: *base"))
      .toEqual({ base: { "number-suite": ["disabled=true"] }, "number-suite": ["disabled=true"] });
  });

  it("does not inspect unrelated note source with the second parser", () => {
    const inspect = vi.spyOn(yaml.Parser.prototype, "parse");
    const parsed = { owner: { "number-suite": "Keep" } };
    expect(frontmatterRecord("owner: { 'number-suite': Keep }", () => parsed)).toBe(parsed);
    expect(inspect).not.toHaveBeenCalled();
  });

  it("inspects a relevant host result once without resupplying its values", () => {
    const inspect = vi.spyOn(yaml.Parser.prototype, "parse");
    const parsed = { "number-suite": ["disabled=true"] };
    expect(frontmatterRecord("number-suite: [disabled=false]", () => parsed)).toBe(parsed);
    expect(inspect).toHaveBeenCalledOnce();
  });
});
