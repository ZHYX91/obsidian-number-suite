import { parseAtxHeadings } from "../core/heading-parser";
import { scanMarkdownProtectedLines } from "../core/markdown-protection";
import type { HeadingLevel, ParsedHeading } from "../core/types";

export interface HeadingSection {
  readonly level: HeadingLevel;
  readonly line: number;
  readonly headingFrom: number;
  readonly sectionFrom: number;
  readonly atx: ParsedHeading | null;
  readonly parent: HeadingSection | null;
}

/** Setext headings own sections even though only ATX headings are actionable cards. */
export function parseHeadingSections(source: string, lines = scanMarkdownProtectedLines(source)) {
  const atx = parseAtxHeadings(source, lines);
  return { atx, sections: buildHeadingSections(lines, atx) };
}

export function buildHeadingSections(
  lines: readonly ReturnType<typeof scanMarkdownProtectedLines>[number][],
  atx: readonly ParsedHeading[],
): HeadingSection[] {
  const sections: HeadingSection[] = [];
  const stack: HeadingSection[] = [];
  let nextAtx = 0;
  for (const line of lines) {
    const candidate = atx[nextAtx];
    const heading = candidate?.line === line.number ? candidate : null;
    if (heading != null) nextAtx += 1;
    const level = heading?.level ?? line.setextLevel;
    if (level == null) continue;
    let first = line.number;
    // Moving a preceding paragraph must not absorb a Setext title at the next join.
    if (heading == null) {
      while (first > 0 && /^[ \t]*$/u.test(lines[first - 1]!.text)) first -= 1;
    }
    while (stack.length > 0 && stack[stack.length - 1]!.level >= level) stack.pop();
    const section = {
      level, line: line.number, headingFrom: line.from, sectionFrom: lines[first]!.from,
      atx: heading, parent: stack[stack.length - 1] ?? null,
    };
    sections.push(section);
    stack.push(section);
  }
  return sections;
}
