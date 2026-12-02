import { getFrontMatterInfo, parseYaml, stringifyYaml, type FrontMatterInfo } from "obsidian";
import { CST, Parser } from "yaml";

import {
  LEGACY_NOTE_OVERRIDE_KEYS,
  NUMBER_SUITE_PROPERTY,
  parseNoteOverrides,
  withNotePropertyIssues,
  type NoteOverrides,
  type NotePropertyIssue,
} from "./frontmatter";

const KNOWN_KEYS: ReadonlySet<string> = new Set([NUMBER_SUITE_PROPERTY, ...LEGACY_NOTE_OVERRIDE_KEYS]);

export function notePropertySourceIssues(frontmatter: string): NotePropertyIssue[] {
  // Obsidian still owns the parsed values. Inspect source nodes only to
  // distinguish explicit top-level keys from nested keys and YAML merges.
  const document = [...new Parser().parse(frontmatter)].find((token) => token.type === "document");
  const root = document?.value;
  if (root?.type !== "block-map" && (root?.type !== "flow-collection" || root.start.type !== "flow-map-start")) return [];
  const counts = new Map<string, number>();
  const issues: NotePropertyIssue[] = [];
  for (const { key } of root.items) {
    const scalar = CST.resolveAsScalar(key);
    if (scalar == null || !KNOWN_KEYS.has(scalar.value)) continue;
    const name = scalar.value;
    counts.set(name, (counts.get(name) ?? 0) + 1);
    if (scalar.type === "QUOTE_DOUBLE" || scalar.type === "QUOTE_SINGLE") {
      issues.push({
        code: "source-ambiguous",
        field: "all",
        message: `Quoted Number Suite property key requires manual review: ${name}`,
        details: { kind: "source-quoted-key", key: name },
      });
    }
  }
  for (const [key, count] of counts) {
    if (count > 1) issues.push({
      code: "source-ambiguous",
      field: "all",
      message: `Duplicate Number Suite property key requires manual review: ${key}`,
      details: { kind: "source-duplicate-key", key },
    });
  }
  return issues;
}

function readProperties(source: string, bounds?: FrontMatterInfo): { record: Record<string, unknown>; issues: NotePropertyIssue[] } | null {
  try {
    const info = bounds ?? getFrontMatterInfo(source);
    if (!info.exists) return { record: {}, issues: [] };
    const value: unknown = parseYaml(info.frontmatter);
    if (value == null) {
      // Both an empty document and an explicit YAML null can parse to null.
      const empty = info.frontmatter.split(/\r\n|\r|\n/u).every((line) => /^\s*(?:#.*)?$/u.test(line));
      return empty ? { record: {}, issues: [] } : null;
    }
    if (Object.prototype.toString.call(value) !== "[object Object]") return null;
    const record = value as Record<string, unknown>;
    for (const key of KNOWN_KEYS) {
      if (Object.prototype.hasOwnProperty.call(record, key)) {
        return { record, issues: notePropertySourceIssues(info.frontmatter) };
      }
    }
    return { record, issues: [] };
  } catch {
    return null;
  }
}

export function parseNoteOverridesFromSource(source: string): NoteOverrides | null {
  const properties = readProperties(source);
  return properties == null ? null : withNotePropertyIssues(parseNoteOverrides(properties.record), properties.issues);
}

export function parseFrontmatterRecordFromSource(source: string): Record<string, unknown> | null {
  const properties = readProperties(source);
  return properties?.issues.length === 0 ? properties.record : null;
}

/** Use the host's YAML formatter, but check the source within the caller's atomic write. */
export function updateNotePropertySource(source: string, update: (record: Record<string, unknown>) => void): string {
  const info = getFrontMatterInfo(source);
  const properties = readProperties(source, info);
  if (properties == null || properties.issues.length > 0) {
    throw new Error("Number Suite note Properties are no longer safe to edit.");
  }
  update(properties.record);
  if (Object.keys(properties.record).length === 0) {
    return info.exists ? source.slice(info.contentStart) : source;
  }
  const frontmatter = stringifyYaml(properties.record);
  return info.exists
    ? source.slice(0, info.from) + frontmatter + source.slice(info.to)
    : `---\n${frontmatter}---\n${source}`;
}
