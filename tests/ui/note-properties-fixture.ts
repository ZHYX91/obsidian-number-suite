import * as obsidian from "obsidian";
import { vi } from "vitest";
import { parse, stringify } from "yaml";

export function noteWithProperties(record: Record<string, unknown>, body = "# Original\n"): string {
  return Object.keys(record).length === 0 ? body : "---\n" + stringify(record) + "---\n" + body;
}

function frontmatterInfo(source: string): obsidian.FrontMatterInfo {
  const opening = /^---\r?\n/u.exec(source);
  const closing = opening == null ? null : /^---(?:\r?\n|$)/mu.exec(source.slice(opening[0].length));
  if (opening == null || closing == null) return { exists: false, frontmatter: "", from: 0, to: 0, contentStart: 0 };
  const from = opening[0].length;
  const to = from + closing.index;
  return { exists: true, frontmatter: source.slice(from, to), from, to, contentStart: to + closing[0].length };
}

export function fixtureProperties(source: string): Record<string, unknown> {
  return parse(frontmatterInfo(source).frontmatter) ?? {};
}

export function mockNoteYamlApi(): void {
  vi.spyOn(obsidian, "getFrontMatterInfo").mockImplementation(frontmatterInfo);
  vi.spyOn(obsidian, "parseYaml").mockImplementation((source) => parse(source));
  vi.spyOn(obsidian, "stringifyYaml").mockImplementation((record) => stringify(record));
}
