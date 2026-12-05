import { EditorState, type Extension } from "@codemirror/state";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownView, Notice, TFile, type App, type Editor, type EditorPosition, type Menu, type MenuItem } from "obsidian";

import { DEFAULT_SETTINGS } from "../../src/config/settings";
import type { PreviewModalOptions } from "../../src/ui/preview-modal";
import type { CaptionInsertionModalOptions } from "../../src/ui/caption-insertion-modal";
import type { StableReferenceModalOptions } from "../../src/ui/stable-reference-modal";

const previews = vi.hoisted(() => ({
  current: null as PreviewModalOptions | null,
  caption: null as CaptionInsertionModalOptions | null,
  reference: null as StableReferenceModalOptions | null,
}));
vi.mock("../../src/ui/preview-modal", () => ({
  ChangePreviewModal: class { constructor(options: PreviewModalOptions) { previews.current = options; } open(): void {} },
}));
vi.mock("../../src/ui/caption-insertion-modal", () => ({
  CaptionInsertionModal: class { constructor(options: CaptionInsertionModalOptions) { previews.caption = options; } open(): void {} },
}));
vi.mock("../../src/ui/stable-reference-modal", () => ({
  StableReferenceModal: class { constructor(options: StableReferenceModalOptions) { previews.reference = options; } open(): void {} },
}));

import { runCurrentNoteOperation } from "../../src/commands/current-note";
import { addCaptionContextMenuItem } from "../../src/commands/caption-insertion";
import { addStableReferenceContextMenuItem } from "../../src/commands/stable-reference";
import { bindSectionEditor, commitSectionMove } from "../../src/adapters/markdown-source-binding";
import { commitConfirmedEditorPlan } from "../../src/adapters/obsidian/editor-write";
import { planSameParentHeadingMove } from "../../src/application/heading-map-reorder";

const clipboard = vi.fn(async (_text: string): Promise<void> => {});
const notices = (): string[] => (Notice as unknown as { messages: string[] }).messages;

function harness(source: string, extensions: Extension[] = []) {
  let state = EditorState.create({ doc: source, extensions });
  const offset = (position: EditorPosition): number => state.doc.line(position.line + 1).from + position.ch;
  const editor = {
    getValue: () => state.doc.toString(),
    getCursor: () => ({ line: 0, ch: 0 }),
    posToOffset: offset,
    offsetToPos: (at: number) => {
      const line = state.doc.lineAt(at);
      return { line: line.number - 1, ch: at - line.from };
    },
    transaction: vi.fn((transaction: Parameters<Editor["transaction"]>[0]) => {
      const changes = Array.isArray(transaction.changes) ? transaction.changes : [transaction.changes];
      state = state.update({ changes: changes.filter((change) => change !== undefined).map((change) => ({
        from: offset(change.from), to: offset(change.to ?? change.from), insert: change.text,
      })) }).state;
    }),
    focus: vi.fn(),
  } as unknown as Editor;
  const file = new (TFile as unknown as new (path: string) => TFile)("note.md");
  const view = Object.assign(new MarkdownView(null as never), {
    file, editor, getMode: () => "source", getViewData: () => editor.getValue(),
    containerEl: { isConnected: true, ownerDocument: { defaultView: null } },
  });
  const leaf = { view };
  const app = {
    vault: { getAbstractFileByPath: () => file },
    workspace: {
      getActiveViewOfType: () => view,
      getLeavesOfType: () => [leaf],
      iterateAllLeaves: (callback: (leaf: { view: MarkdownView }) => void) => callback(leaf),
    },
  } as unknown as App;
  let click: (() => void) | undefined;
  const menu = {
    addItem: (callback: (item: MenuItem) => unknown) => {
      const item = {
        setTitle() { return item; }, setIcon() { return item; },
        onClick(handler: () => void) { click = handler; return item; },
      } as unknown as MenuItem;
      callback(item);
    },
  } as unknown as Menu;
  return { app, editor, view, leaf, menu, click: () => click?.() };
}

type Entry = "numbering" | "caption" | "reference";
const sourceFor = (entry: Entry): string => entry === "caption" ? "![[figure.png]]" : "# Heading";

function open(entry: Entry, test: ReturnType<typeof harness>, signal?: AbortSignal): () => Promise<unknown> {
  if (entry === "numbering") {
    runCurrentNoteOperation(test.app, { ...DEFAULT_SETTINGS, selectedSchemeId: "hierarchical" }, "write", (key) => key,
      undefined, signal);
    expect(previews.current).not.toBeNull();
    return () => previews.current!.onConfirm(previews.current!.documents);
  }
  if (entry === "caption") {
    addCaptionContextMenuItem(test.app, test.menu, test.editor, test.view, (key) => key, 0, signal);
    test.click();
    expect(previews.caption).not.toBeNull();
    return () => previews.caption!.onConfirm("Figure title");
  }
  addStableReferenceContextMenuItem(test.app, test.menu, test.editor, test.view, (key) => key, 0, signal);
  test.click();
  expect(previews.reference).not.toBeNull();
  return () => previews.reference!.onConfirm(null);
}

beforeEach(() => {
  previews.current = null;
  previews.caption = null;
  previews.reference = null;
  notices().length = 0;
  clipboard.mockClear();
  vi.stubGlobal("navigator", { clipboard: { writeText: clipboard } });
});
afterEach(() => vi.unstubAllGlobals());

describe.each<Entry>(["numbering", "caption", "reference"])("confirmed %s write readback", (entry) => {
  it("reports failure when the real CodeMirror transaction filter rejects the edit", async () => {
    const source = sourceFor(entry);
    const test = harness(source, [EditorState.transactionFilter.of(() => [])]);
    const confirm = open(entry, test);

    await expect(confirm()).rejects.toThrow();

    expect(test.editor.getValue()).toBe(source);
    expect(test.editor.transaction).toHaveBeenCalledOnce();
    expect(notices()).toEqual([]);
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("preserves a filter's different result without claiming or copying the confirmed result", async () => {
    const test = harness(sourceFor(entry), [EditorState.transactionFilter.of((transaction) => ({
      changes: { from: 0, to: transaction.startState.doc.length, insert: "Concurrent content" },
    }))]);
    const confirm = open(entry, test);

    await expect(confirm()).rejects.toThrow();

    expect(test.editor.getValue()).toBe("Concurrent content");
    expect(test.editor.transaction).toHaveBeenCalledOnce();
    expect(notices()).toEqual([]);
    expect(clipboard).not.toHaveBeenCalled();
  });

  it("reports success only after one exact accepted edit", async () => {
    const test = harness(sourceFor(entry));
    const confirm = open(entry, test);

    await confirm();

    expect(test.editor.transaction).toHaveBeenCalledOnce();
    if (entry === "numbering") expect(test.editor.getValue()).toBe("# 1 Heading");
    if (entry === "caption") expect(test.editor.getValue()).toBe("Figure: Figure title\n\n![[figure.png]]");
    if (entry === "reference") {
      expect(test.editor.getValue()).toBe("# Heading\n^ns-h-heading");
      expect(clipboard).toHaveBeenCalledExactlyOnceWith("@[[#^ns-h-heading|Heading]]");
    }
    expect(notices()).toHaveLength(1);
  });

  it("suppresses completion side effects after the accepted transaction unloads the plugin", async () => {
    const controller = new AbortController();
    const test = harness(sourceFor(entry), [EditorState.transactionFilter.of((transaction) => {
      controller.abort();
      return transaction;
    })]);
    const confirm = open(entry, test, controller.signal);

    await confirm();

    expect(test.editor.getValue()).not.toBe(sourceFor(entry));
    expect(test.editor.transaction).toHaveBeenCalledOnce();
    expect(notices()).toEqual([]);
    expect(clipboard).not.toHaveBeenCalled();
  });
});

describe("section move result", () => {
  it.each([false, true])("advances the section move only after CodeMirror accepts it: %s", (accepted) => {
    const source = "# Root\n## A\nbody\n## B\n";
    const test = harness(source, accepted ? [] : [EditorState.transactionFilter.of(() => [])]);
    const plan = planSameParentHeadingMove(source, 1, 3, "after")!;
    const binding = bindSectionEditor(test.leaf as never)!;

    const result = commitSectionMove(test.app, test.view.file!, "note.md", binding, plan);

    expect(result).toBe(accepted ? binding : "stale");
    expect(test.editor.getValue()).toBe(accepted ? "# Root\n## B\n## A\nbody\n" : source);
    expect(test.editor.transaction).toHaveBeenCalledOnce();
  });
});

describe("confirmed edit source guard", () => {
  it("refuses a different buffer before dispatching a transaction", () => {
    const test = harness("New content");
    expect(commitConfirmedEditorPlan(test.editor, {
      source: "Old content", result: "Replacement", changes: [{ from: 0, to: 11, insert: "Replacement" }],
    })).toBe(false);
    expect(test.editor.getValue()).toBe("New content");
    expect(test.editor.transaction).not.toHaveBeenCalled();
  });
});
