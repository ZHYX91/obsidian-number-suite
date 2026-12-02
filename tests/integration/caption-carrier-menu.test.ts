// @vitest-environment happy-dom

import { EditorView } from "@codemirror/view";
import {
  MarkdownView,
  Menu,
  TFile,
  type App,
  Component,
  type Editor,
} from "obsidian";
import { afterEach, describe, expect, it, vi } from "vitest";

import { addCaptionContextMenuItem } from "../../src/commands/caption-insertion";
import type { Translate } from "../../src/config/i18n";
import sourceContract from "../fixtures/structural-table-source-contract.json";
import {
  CaptionCarrierMenuBridge,
  uniqueCaptionCarrierOffset,
} from "../../src/integration/structural-table-caption-menu";

const translate = ((key: string) => key) as Translate;
const cleanups: (() => void)[] = [];

function menuItems(menu: Menu): ReadonlyArray<Readonly<{ title: string; disabled: boolean }>> {
  return (menu as unknown as { items: Array<{ title: string; disabled: boolean }> }).items;
}

interface CarrierCase {
  readonly label: string;
  readonly source: string;
  readonly markup: string;
  readonly targetSelector: string;
  readonly expectedTitle: string;
  readonly sourceOffset: number;
}

const CARRIER_CASES: readonly CarrierCase[] = [
  {
    label: "wiki SVG image",
    source: "![[sample.svg|Ready-made image title]]",
    markup: '<span class="image-embed"><img src="sample.svg"></span>',
    targetSelector: "img",
    expectedTitle: "caption.menu.figure.insert",
    sourceOffset: 3,
  },
  {
    label: "wiki raster image",
    source: "![[sample.png]]",
    markup: '<span class="image-embed"><img src="sample.png"></span>',
    targetSelector: "img",
    expectedTitle: "caption.menu.figure.insert",
    sourceOffset: 3,
  },
  {
    label: "Markdown image",
    source: "![Ready-made image title](sample.png)",
    markup: '<span class="image-embed"><img src="sample.png"></span>',
    targetSelector: "img",
    expectedTitle: "caption.menu.figure.insert",
    sourceOffset: 4,
  },
  {
    label: "native table cell",
    source: "| A |\n| --- |\n| 1 |",
    markup: '<div class="cm-table-widget"><table><tbody><tr><td>1</td></tr></tbody></table></div>',
    targetSelector: "td",
    expectedTitle: "caption.menu.table.insert",
    sourceOffset: 17,
  },
  {
    label: "display equation",
    source: "$$ a=b $$",
    markup: '<div class="math-block"><span>a=b</span></div>',
    targetSelector: ".math-block span",
    expectedTitle: "caption.menu.equation.insert",
    sourceOffset: 4,
  },
  {
    label: "fenced code",
    source: "```ts\nconst a = 1;\n```",
    markup: "<pre><code>const a = 1;</code></pre>",
    targetSelector: "code",
    expectedTitle: "caption.menu.code.insert",
    sourceOffset: 8,
  },
];

function component(): Component {
  const owner = new Component();
  owner.load();
  cleanups.push(() => owner.unload());
  return owner;
}

function fixture(testCase: CarrierCase, ownerDocument = document): {
  readonly app: App;
  readonly editor: Editor;
  readonly markdownView: MarkdownView;
  readonly target: HTMLElement;
  readonly content: HTMLElement;
} {
  ownerDocument.body.innerHTML = `<div class="markdown-view"><div class="cm-content">${testCase.markup}</div></div>`;
  const container = ownerDocument.querySelector<HTMLElement>(".markdown-view")!;
  const content = container.querySelector<HTMLElement>(".cm-content")!;
  const target = container.querySelector<HTMLElement>(testCase.targetSelector)!;
  const editor = {
    getValue: () => testCase.source,
    getCursor: () => ({ line: 0, ch: 0 }),
    posToOffset: () => 0,
  } as unknown as Editor;
  const FileConstructor = TFile as unknown as new (path: string) => TFile;
  const markdownView = Object.assign(new (MarkdownView as unknown as new () => MarkdownView)(), {
    containerEl: container,
    editor,
    file: new FileConstructor("note.md"),
    getMode: () => "source",
  });
  const file = markdownView.file;
  const app = {
    vault: { getAbstractFileByPath: (path: string) => path === "note.md" ? file : null },
    workspace: { containerEl: document.body,
      iterateAllLeaves: (callback: (leaf: { view: MarkdownView }) => void) => {
        callback({ view: markdownView });
      },
      on: () => ({}),
    },
  } as unknown as App;
  return { app, editor, markdownView, target, content };
}

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("caption carrier menu bridge", () => {
  it("attaches the caption action when a note was already in another window at startup", () => {
    const popout = document.implementation.createHTMLDocument("Detached workspace");
    const { app, target, content } = fixture(CARRIER_CASES[0]!, popout);
    vi.spyOn(EditorView, "findFromDOM").mockReturnValue({
      contentDOM: content, posAtCoords: () => 3, posAtDOM: () => 3,
    } as unknown as EditorView);
    new CaptionCarrierMenuBridge(app, () => translate, () => undefined).register(component());
    const event = new MouseEvent("contextmenu", { bubbles: true, button: 2 });
    target.dispatchEvent(event);
    expect(menuItems(Menu.forEvent(event)).map((item) => item.title)).toEqual(["caption.menu.figure.insert"]);
  });

  it("releases removed render targets before plugin unload and can bind a reinserted node", async () => {
    const { app, target, content, markdownView } = fixture(CARRIER_CASES[0]!);
    vi.spyOn(EditorView, "findFromDOM").mockReturnValue({
      contentDOM: content, posAtCoords: () => 3, posAtDOM: () => 3,
    } as unknown as EditorView);
    target.addEventListener("contextmenu", (event) => event.stopPropagation());
    const remove = vi.spyOn(target, "removeEventListener");
    const owner = component();
    new CaptionCarrierMenuBridge(app, () => translate, () => {}).register(owner);
    let event = new MouseEvent("contextmenu", { bubbles: true, button: 2 });
    target.dispatchEvent(event);
    expect(menuItems(Menu.forEvent(event))).toHaveLength(1);
    const parent = target.parentElement!;
    target.remove();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(remove).toHaveBeenCalledWith("contextmenu", expect.any(Function), undefined);
    parent.appendChild(target);
    await new Promise((resolve) => setTimeout(resolve, 0));
    event = new MouseEvent("contextmenu", { bubbles: true, button: 2 });
    target.dispatchEvent(event);
    expect(menuItems(Menu.forEvent(event))).toHaveLength(1);
    markdownView.unload();
    event = new MouseEvent("contextmenu", { bubbles: true, button: 2 });
    target.dispatchEvent(event);
    expect(menuItems(Menu.forEvent(event))).toHaveLength(0);
  });

  it("releases a closed document and ignores queued observer additions", async () => {
    const { app, target, content } = fixture(CARRIER_CASES[0]!);
    const events = new Map<string, (...args: unknown[]) => void>();
    app.workspace.on = ((name: string, callback: (...args: unknown[]) => void) => {
      events.set(name, callback); return {};
    }) as typeof app.workspace.on;
    const remove = vi.spyOn(document, "removeEventListener");
    new CaptionCarrierMenuBridge(app, () => translate, () => {}).register(component());
    content.appendChild(target.cloneNode(true));
    events.get("window-close")?.({}, window);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(remove).toHaveBeenCalledWith("contextmenu", expect.any(Function), { capture: true });
    const late = target.cloneNode(true) as HTMLElement;
    const add = vi.spyOn(late, "addEventListener");
    content.appendChild(late);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(add).not.toHaveBeenCalled();
  });
  it.each(CARRIER_CASES)("does not contribute an old $label action after owner abort", (testCase) => {
    const { app, target, content } = fixture(testCase);
    vi.spyOn(EditorView, "findFromDOM").mockReturnValue({
      contentDOM: content, posAtCoords: () => testCase.sourceOffset, posAtDOM: () => testCase.sourceOffset,
    } as unknown as EditorView);
    const owner = new AbortController();
    new CaptionCarrierMenuBridge(app, () => translate, () => undefined, owner.signal).register(component());
    owner.abort();
    const event = new MouseEvent("contextmenu", { bubbles: true, button: 2, cancelable: true });
    target.dispatchEvent(event);
    expect(menuItems(Menu.forEvent(event))).toEqual([]);
  });

  it.each(CARRIER_CASES)(
    "uses the current $label pointer target and contributes exactly once",
    (testCase) => {
      const { app, editor, markdownView, target, content } = fixture(testCase);
      const records: Array<readonly [Editor, number | null, string | null]> = [];
      vi.spyOn(EditorView, "findFromDOM").mockReturnValue({
        contentDOM: content,
        posAtCoords: () => testCase.sourceOffset,
        posAtDOM: () => testCase.sourceOffset,
      } as unknown as EditorView);
      target.addEventListener("contextmenu", (event) => {
        Menu.forEvent(event).addItem((item) => item.setTitle("Native action"));
      });
      new CaptionCarrierMenuBridge(
        app,
        () => translate,
        (recordEditor, offset, filePath) => records.push([recordEditor, offset, filePath]),
      ).register(component());

      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        button: 2,
        cancelable: true,
        clientX: 20,
        clientY: 30,
      });
      target.dispatchEvent(event);
      const menu = Menu.forEvent(event);

      expect(menuItems(menu).map((item) => item.title)).toEqual([
        "Native action",
        testCase.expectedTitle,
      ]);
      expect(records).toEqual([[editor, expect.any(Number), "note.md"]]);

      addCaptionContextMenuItem(
        app,
        menu,
        editor,
        markdownView,
        translate,
        testCase.sourceOffset,
      );
      expect(menuItems(menu).filter((item) => item.title === testCase.expectedTitle)).toHaveLength(1);
    },
  );

  it("keeps verified Structural Tables source identity and the native menu idempotent", () => {
    const testCase: CarrierCase = {
      label: "Structural Tables cell",
      source: "| A |\n| --- |\n| 1 |",
      markup: [
        '<div class="structural-tables-live-preview" data-structural-source-table-index="0">',
        "<table><tbody><tr><td>1</td></tr></tbody></table></div>",
      ].join(""),
      targetSelector: "td",
      expectedTitle: "caption.menu.table.insert",
      sourceOffset: 17,
    };
    const { app, target } = fixture(testCase);
    Object.assign(target.closest<HTMLElement>(".structural-tables-live-preview")!.dataset, {
      structuralSourceVersion: "1",
      structuralSourceFrom: "0",
      structuralSourceTo: String(testCase.source.length),
      structuralSourcePath: "note.md",
      structuralSource: testCase.source,
    });
    target.addEventListener("contextmenu", (event) => {
      Menu.forEvent(event).addItem((item) => item.setTitle("Structural action"));
    });
    new CaptionCarrierMenuBridge(app, () => translate, () => {}).register(component());

    const event = new MouseEvent("contextmenu", { bubbles: true, button: 2, cancelable: true });
    target.dispatchEvent(event);

    expect(menuItems(Menu.forEvent(event)).map((item) => item.title)).toEqual([
      "Structural action",
      "caption.menu.table.insert",
    ]);
  });

  it("does not claim a verified table is unavailable when its caption already needs no change", () => {
    const source = "Table: Results\n\n| A |\n| --- |\n| 1 |";
    const { app, target } = fixture({
      label: "already captioned", source,
      markup: '<div class="structural-tables-live-preview"><table><tr><td>1</td></tr></table></div>',
      targetSelector: "td", expectedTitle: "", sourceOffset: source.indexOf("| A"),
    });
    Object.assign(target.closest<HTMLElement>(".structural-tables-live-preview")!.dataset, {
      structuralSourceVersion: "1", structuralSourceFrom: String(source.indexOf("| A")),
      structuralSourceTo: String(source.length), structuralSourcePath: "note.md",
      structuralSource: source.slice(source.indexOf("| A")),
    });
    new CaptionCarrierMenuBridge(app, () => translate, () => {}).register(component());
    const event = new MouseEvent("contextmenu", { bubbles: true, button: 2 });
    target.dispatchEvent(event);
    expect(menuItems(Menu.forEvent(event))).toEqual([]);
  });

  for (const sample of sourceContract.cases) {
    for (const [index, table] of sample.tables.entries()) {
      it(`keeps the shared source contract target: ${sample.id}, table ${index}`, () => {
        expect(sourceContract.schema).toBe("structural-tables.source-snapshot.v1");
        const testCase: CarrierCase = {
          label: sample.id,
          source: sample.source,
          markup: `<div class="structural-tables-live-preview" data-structural-source-table-index="${index}"><table><tr><td>Cell</td></tr></table></div>`,
          targetSelector: "td",
          expectedTitle: "caption.menu.table.insert",
          sourceOffset: table.from,
        };
        const { app, target, markdownView } = fixture(testCase);
        markdownView.file!.path = sample.sourcePath;
        Object.assign(target.closest<HTMLElement>(".structural-tables-live-preview")!.dataset, {
          structuralSourceVersion: "1",
          structuralSourceFrom: String(table.from),
          structuralSourceTo: String(table.to),
          structuralSourcePath: sample.sourcePath,
          structuralSource: table.source,
        });
        const offsets: Array<number | null> = [];
        new CaptionCarrierMenuBridge(app, () => translate, (_editor, offset) => offsets.push(offset))
          .register(component());
        const event = new MouseEvent("contextmenu", { bubbles: true, button: 2 });
        target.dispatchEvent(event);
        expect(offsets).toEqual([table.numberSuiteCaptionSupported ? table.from : null]);
        expect(menuItems(Menu.forEvent(event)).map(({ title, disabled }) => ({ title, disabled })))
          .toEqual([{
            title: table.numberSuiteCaptionSupported ? "caption.menu.table.insert" : "caption.menu.table.unavailable",
            disabled: !table.numberSuiteCaptionSupported,
          }]);
      });
    }
  }

  it.each([
    "structuralSourceVersion", "structuralSourceFrom", "structuralSourceTo",
    "structuralSourcePath", "structuralSource", "unknown-version", "wrong-path",
    "stale-source", "invalid-range", "legacy-index-only",
  ])("rejects %s without using the legacy ordinal or cursor", (problem) => {
    const source = "| A |\n| --- |\n| 1 |";
    const { app, target } = fixture({
      label: problem, source,
      markup: '<div class="structural-tables-live-preview" data-structural-source-table-index="0"><table><tr><td>1</td></tr></table></div>',
      targetSelector: "td", expectedTitle: "caption.menu.table.unavailable", sourceOffset: 0,
    });
    const data = target.closest<HTMLElement>(".structural-tables-live-preview")!.dataset;
    Object.assign(data, {
      structuralSourceVersion: "1", structuralSourceFrom: "0",
      structuralSourceTo: String(source.length), structuralSourcePath: "note.md",
      structuralSource: source,
    });
    if (problem.startsWith("structuralSource")) delete data[problem];
    else if (problem === "unknown-version") data.structuralSourceVersion = "2";
    else if (problem === "wrong-path") data.structuralSourcePath = "another.md";
    else if (problem === "stale-source") data.structuralSource = source.replace("1", "2");
    else if (problem === "invalid-range") data.structuralSourceFrom = "-1";
    else for (const key of Object.keys(data)) if (key !== "structuralSourceTableIndex") delete data[key];
    const offsets: Array<number | null> = [];
    new CaptionCarrierMenuBridge(app, () => translate, (_editor, offset) => offsets.push(offset))
      .register(component());
    const event = new MouseEvent("contextmenu", { bubbles: true, button: 2 });
    target.dispatchEvent(event);
    expect(offsets).toEqual([null]);
    expect(menuItems(Menu.forEvent(event)).map(({ title, disabled }) => ({ title, disabled })))
      .toEqual([{ title: "caption.menu.table.unavailable", disabled: true }]);
  });

  it("blocks cursor fallback when the current pointer carrier cannot be mapped uniquely", () => {
    const source = "![[first.png]]\n\n![[second.png]]";
    const testCase: CarrierCase = {
      label: "ambiguous rendered image",
      source,
      markup: '<span class="image-embed"><img src="first.png"></span>',
      targetSelector: "img",
      expectedTitle: "caption.menu.figure.insert",
      sourceOffset: 3,
    };
    const { app, target, content } = fixture(testCase);
    const records: Array<number | null> = [];
    vi.spyOn(EditorView, "findFromDOM").mockReturnValue({
      contentDOM: content,
      posAtCoords: () => source.indexOf("second"),
      posAtDOM: () => source.indexOf("first"),
    } as unknown as EditorView);
    target.addEventListener("contextmenu", (event) => {
      Menu.forEvent(event).addItem((item) => item.setTitle("Native action"));
    });
    new CaptionCarrierMenuBridge(
      app,
      () => translate,
      (_editor, offset) => records.push(offset),
    ).register(component());

    const event = new MouseEvent("contextmenu", { bubbles: true, button: 2, cancelable: true });
    target.dispatchEvent(event);

    expect(records).toEqual([null]);
    expect(menuItems(Menu.forEvent(event)).map((item) => item.title)).toEqual(["Native action"]);
  });

  it("fails closed when DOM and pointer offsets resolve to different carriers", () => {
    const source = "![[first.png]]\n\n![[second.png]]";
    expect(uniqueCaptionCarrierOffset(source, "Figure", [3, source.indexOf("second")])).toBeNull();
    expect(uniqueCaptionCarrierOffset(source, "Figure", [3, 4])).toBe(0);
    expect(uniqueCaptionCarrierOffset(source, "Table", [3, 4])).toBeNull();
  });
});
