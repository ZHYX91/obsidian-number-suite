import { scanMarkdownProtectedLines } from "../core/markdown-protection";
import { bindCaptionObjects, scanCaptionObjects } from "../core/caption-objects";
import { createSemanticTitleIndex, numberCaptions, parseDocumentSemantics, scanSemanticSourceLines } from "../core/document-semantics";
import type { HeadingLevel, NumberedHeading, NumberingOptions } from "../core/types";
import { numberHeadings } from "../core/numbering-engine";
import { parseAtxHeadings } from "../core/heading-parser";
import { noteContainerLines, numberDocumentNotes, parseDocumentNotes } from "../core/note-semantics";
import { buildHeadingSections } from "./heading-sections";

/** Source facts only: settings, selection and composition are projected by each view. */
export function createSemanticSnapshot(source: string) {
  const protectedLines = scanMarkdownProtectedLines(source);
  const noteLines = noteContainerLines(source, protectedLines);
  const headings = Object.freeze(parseAtxHeadings(source, protectedLines, noteLines));
  let lines: ReturnType<typeof scanSemanticSourceLines> | undefined;
  let semantics: ReturnType<typeof parseDocumentSemantics> | undefined;
  let sections: readonly ReturnType<typeof buildHeadingSections>[number][] | undefined;
  let objects: ReturnType<typeof scanCaptionObjects> | undefined;
  let bindings: ReturnType<typeof bindCaptionObjects> | undefined;
  let captions: ReturnType<typeof numberCaptions> | undefined;
  let notes: ReturnType<typeof numberDocumentNotes> | undefined;
  let titleTargets: ReturnType<typeof createSemanticTitleIndex> | undefined;
  let headingOrCaptionLines: Set<number> | undefined;
  let numbering: Readonly<{ key: string; headings: readonly NumberedHeading[] }> | undefined;
  const snapshot = {
    source,
    headings,
    protectedLines: Object.freeze(protectedLines),
    get lines(): Readonly<ReturnType<typeof scanSemanticSourceLines>> {
      return lines ??= scanSemanticSourceLines(source, protectedLines, noteLines);
    },
    get semantics(): ReturnType<typeof parseDocumentSemantics> {
      return semantics ??= parseDocumentSemantics(source, this.lines);
    },
    get sections(): readonly ReturnType<typeof buildHeadingSections>[number][] {
      return sections ??= Object.freeze(buildHeadingSections(protectedLines, headings));
    },
    get objects(): Readonly<ReturnType<typeof scanCaptionObjects>> {
      return objects ??= scanCaptionObjects(source, this.lines);
    },
    get bindings(): Readonly<ReturnType<typeof bindCaptionObjects>> {
      return bindings ??= bindCaptionObjects(source, this.lines, this.semantics.captions, this.objects);
    },
    get numberedCaptions(): Readonly<ReturnType<typeof numberCaptions>> {
      return captions ??= numberCaptions(this.semantics.captions);
    },
    numberedHeadings(options: NumberingOptions): readonly NumberedHeading[] {
      // Each consumer creates effective options from the settings and its own Properties.
      const key = JSON.stringify(options);
      if (numbering?.key !== key) numbering = { key, headings: Object.freeze(numberHeadings(headings, options)) };
      return numbering.headings;
    },
    get headingOrCaptionLines(): ReadonlySet<number> {
      if (headingOrCaptionLines == null) {
        headingOrCaptionLines = new Set(headings.map((heading) => heading.line));
        for (const caption of this.semantics.captions) headingOrCaptionLines.add(caption.line);
      }
      return headingOrCaptionLines;
    },
    get titleTargets(): Readonly<ReturnType<typeof createSemanticTitleIndex>> {
      return titleTargets ??= createSemanticTitleIndex(headings, this.semantics.captions);
    },
    get notes(): ReturnType<typeof numberDocumentNotes> {
      return notes ??= numberDocumentNotes(parseDocumentNotes(source, protectedLines));
    },
  };
  return Object.freeze(snapshot);
}

export type SemanticSnapshot = ReturnType<typeof createSemanticSnapshot>;
export type SemanticSnapshotProvider = (source: string) => SemanticSnapshot;

export function displayCaptionNumbers(
  snapshot: SemanticSnapshot, sectionLevel: HeadingLevel | null | undefined, numbering: NumberingOptions,
) {
  return sectionLevel == null || snapshot.semantics.captions.length === 0 ? snapshot.numberedCaptions
    : numberCaptions(snapshot.semantics.captions, { level: sectionLevel, headings: snapshot.numberedHeadings(numbering) });
}

/** Share recent exact source revisions across views without keying by the file path. */
export class RecentSemanticSnapshots {
  private readonly entries = new Map<string, SemanticSnapshot>();

  get(source: string): SemanticSnapshot {
    if (source.length > 256 * 1024) return createSemanticSnapshot(source);
    const snapshot = this.entries.get(source) ?? createSemanticSnapshot(source);
    this.entries.delete(source);
    this.entries.set(source, snapshot);
    if (this.entries.size > 6) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) this.entries.delete(oldest.value);
    }
    return snapshot;
  }

  clear(): void { this.entries.clear(); }
}

export class SemanticSnapshotCache {
  private readonly documents = new WeakMap<object, SemanticSnapshot>();
  constructor(private readonly createSnapshot: SemanticSnapshotProvider = createSemanticSnapshot) {}

  peek(document: object): SemanticSnapshot | undefined {
    return this.documents.get(document);
  }

  get(document: object, source: () => string): SemanticSnapshot {
    let snapshot = this.documents.get(document);
    if (snapshot == null) {
      snapshot = this.createSnapshot(source());
      this.documents.set(document, snapshot);
    }
    return snapshot;
  }
}
