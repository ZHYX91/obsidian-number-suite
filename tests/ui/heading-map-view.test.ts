// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { MarkdownView, Modal, TFile, type EditorChange, type WorkspaceLeaf } from "obsidian";
import { EditorState } from "@codemirror/state";

vi.mock("obsidian", async (original) => ({
  ...await original<Record<string, unknown>>(),
  ItemView: class {
    // ItemView owns this undocumented header field and uses it before onOpen.
    readonly titleEl = document.createElement("div");
    readonly contentEl = document.createElement("div");

    getDisplayText(): string { return ""; }

    load(): void { this.titleEl.setText(this.getDisplayText()); }

    registerEvent(_event: unknown): void {}
    register(_cleanup: () => void): void {}
  },
}));

import * as movePlanner from "../../src/application/heading-map-reorder";
import { NumberSuiteHeadingMapView } from "../../src/ui/heading-map-view";
import { createTranslator } from "../../src/config/i18n";
import { DEFAULT_SETTINGS } from "../../src/config/settings";
import { findHeadingMapNode, HEADING_MAP_DOCUMENT_ID, type HeadingMapNode } from "../../src/application/heading-map";
import { installDomFixture } from "./dom-fixture";
import type { HeadingMapLayout } from "../../src/application/heading-map-layout";

type Subject = {
  roots: HeadingMapNode[];
  selectedId: string | null;
  scopeId: string | null;
  collapsed: Set<string>;
  scale: number;
  offsetX: number;
  offsetY: number;
  lastLayout: HeadingMapLayout;
  searchQuery: string;
  searchMatches: string[];
  searchIndex: number;
  layoutDirection: "left-to-right" | "top-to-bottom";
  sceneHost: HTMLElement;
  viewport: HTMLElement;
  needsInitialFit: boolean;
  rearranging: boolean;
  moveStatusEl: HTMLElement;
  rearrangeButton: HTMLButtonElement;
  reparentButton: HTMLButtonElement;
  buildToolbar(): void;
  navigate(node: HeadingMapNode): Promise<void>;
  moveStatusError: boolean;
  dragSource: unknown;
  applyMove: (...args: unknown[]) => void;
  onResize(): void;
  refreshMap(source?: string, path?: string): Promise<void>;
  scheduleRefresh(source?: string): void;
  onActiveLeafChange(leaf: WorkspaceLeaf): void;
  setScaleAt(scale: number, x: number, y: number): void;
  render(): void;
  fitToView(readable?: boolean): void;
  showDocument(): void;
  setExpandRange(range: 1 | 2 | 3 | "all"): void;
  cycleSearch(backward: boolean): void;
  onViewportKeyDown(event: KeyboardEvent): void;
  onWheel(event: WheelEvent): void;
  beginPan(event: PointerEvent): void;
  movePan(event: PointerEvent): void;
  endPan(event: PointerEvent): void;
  setFile(file: { path: string; extension: string }, refresh?: boolean): void;
  showFile(file: TFile | null, leaf?: WorkspaceLeaf | null, pin?: boolean): void;
  currentFile: { path: string; extension: string } | null;
};

function makeView(settings = DEFAULT_SETTINGS): Subject {
  const view = new NumberSuiteHeadingMapView({} as WorkspaceLeaf, {
    getSettings: () => settings,
    getTranslate: () => ((key: string) => key),
  });
  const contentEl = document.createElement("div");
  const viewport = contentEl.appendChild(document.createElement("div"));
  const sceneHost = viewport.appendChild(document.createElement("div"));
  Object.defineProperties(viewport, {
    clientWidth: { value: 800, configurable: true },
    clientHeight: { value: 600, configurable: true },
  });
  Object.assign(view, {
    contentEl, viewport, sceneHost,
    app: { workspace: { iterateAllLeaves: vi.fn(), getActiveViewOfType: () => null } },
    currentFile: { path: "Same.md", basename: "Same", extension: "md" },
    needsInitialFit: false,
  });
  return view as unknown as Subject;
}

async function openMap(source: string, settings = DEFAULT_SETTINGS): Promise<NumberSuiteHeadingMapView> {
  const file = Object.assign(Object.create(TFile.prototype) as TFile, {
    path: "Map.md", basename: "Map", extension: "md",
  });
  const view = new NumberSuiteHeadingMapView({} as WorkspaceLeaf, {
    getSettings: () => settings,
    getTranslate: () => ((key: string) => key),
  });
  Object.assign(view, {
    app: {
      workspace: {
        on: vi.fn(),
        getActiveFile: () => file,
        getActiveViewOfType: () => null,
        iterateAllLeaves: vi.fn(),
      },
      vault: { on: vi.fn(), cachedRead: async () => source },
    },
  });
  view.load();
  await view.onOpen();
  onTestFinished(() => view.onClose());
  return view;
}

beforeEach(installDomFixture);
afterEach(() => { vi.useRealTimers(); });

it.each([
  ["follow-body", "1"], ["scheme", "1.1"], ["current-only", "1"],
] as const)("uses the %s Outline preference for the heading map", async (format, label) => {
  const view = makeView({
    ...DEFAULT_SETTINGS, selectedSchemeId: "hierarchical", showVirtualNumbers: true,
    bodyHeadingNumberFormat: "current-only", outlineHeadingNumberFormat: format,
  });
  await view.refreshMap("# Chapter\n## Detail");
  expect(view.roots[0]?.children[0]?.numberLabel).toBe(label);
});

describe("heading map touch targets", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  async function openTouchMap(source: string, settings = DEFAULT_SETTINGS) {
    const opened = await openMap(source, settings);
    const view = opened as unknown as Subject;
    const viewport = view.viewport;
    const captured = new Set<number>();
    viewport.setPointerCapture = (id: number) => { captured.add(id); };
    viewport.hasPointerCapture = (id: number) => captured.has(id);
    viewport.releasePointerCapture = (id: number) => { captured.delete(id); };
    const touch = (type: string, target: HTMLElement, y: number, pointerId = 1, x = 100) => {
      const event = new PointerEvent(type, {
        bubbles: true, cancelable: true, pointerType: "touch", pointerId, button: 0, clientX: x, clientY: y,
      });
      target.dispatchEvent(event);
      return event;
    };
    return { opened, view, captured, touch };
  }

  it("zooms when one finger starts on a heading card", async () => {
    const { view, touch } = await openTouchMap("# Root\n## Child");
    const card = view.sceneHost.querySelector<HTMLButtonElement>(".number-suite-heading-map-body")!;
    touch("pointerdown", view.viewport, 100);
    touch("pointerdown", card, 100, 2, 300);
    touch("pointermove", view.viewport, 100, 2, 400);
    expect(view.scale).toBeGreaterThan(1);
  });

  it.each(["left-to-right", "top-to-bottom"] as const)("uses the touch card height for %s connectors", async (direction) => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const view = makeView();
    view.rearranging = true;
    view.layoutDirection = direction;
    await view.refreshMap("# A\n# B");
    const layout = view.lastLayout;
    expect(layout.cardHeight).toBeGreaterThanOrEqual(2 * 44 + 2);
    const root = layout.nodes[0]!;
    const edge = layout.edges[0]!;
    expect(edge.fromY).toBe(root.y + (direction === "left-to-right" ? layout.cardHeight / 2 : layout.cardHeight));
    expect(view.sceneHost.querySelector<HTMLElement>(".number-suite-heading-map-card")!.style.height).toBe(`${layout.cardHeight}px`);
  });
  it("keeps a single-finger card tap from starting a pan", async () => {
    const { view, touch } = await openTouchMap("# Root");
    const card = view.sceneHost.querySelector<HTMLButtonElement>(".number-suite-heading-map-body")!;
    touch("pointerdown", card, 100);
    expect(view.viewport.classList.contains("is-panning")).toBe(false);
    expect(view.scale).toBe(1);
  });

  async function reorderHarness(settings = DEFAULT_SETTINGS) {
    const { opened, view, captured, touch } = await openTouchMap("# Root\n## A\n### Child\n## B", settings);
    view.collapsed.clear();
    opened.contentEl.querySelector<HTMLButtonElement>(".number-suite-heading-map-rearrange")!.click();
    const [a, b] = view.roots[0]!.children;
    const card = (node: HeadingMapNode) => view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${node.id}"]`)!;
    const body = card(a!).querySelector<HTMLButtonElement>(".number-suite-heading-map-body")!;
    const child = card(a!.children[0]!);
    const target = card(b!);
    const hitTest = vi.spyOn(document, "elementFromPoint").mockReturnValue(target);
    const write = vi.spyOn(view, "applyMove").mockImplementation(() => undefined);
    return { view, a: a!, b: b!, body, child, target, hitTest, write, touch, captured };
  }

  it("shows the insertion target and commits the captured source to the hit sibling on touch release", async () => {
    const { view, a, b, body, target, write, touch, captured } = await reorderHarness();
    touch("pointerdown", body, 10);
    expect(touch("pointermove", body, 13).defaultPrevented).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(touch("pointermove", body, 30).defaultPrevented).toBe(true);
    expect(captured.has(1)).toBe(true);
    expect(target.classList.contains("is-drop-after")).toBe(true);
    touch("pointerup", view.viewport, 30);
    expect(write).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: a.id, line: a.line, source: "# Root\n## A\n### Child\n## B", path: "Map.md", file: view.currentFile, binding: null }),
      b.line, "after", true,
    );
    expect(target.classList.contains("is-drop-after")).toBe(false);
    expect(captured.size).toBe(0);
  });

  it("keeps the document card read-only when a heading is on line zero", async () => {
    const { view, body, hitTest, write, touch } = await reorderHarness({
      ...DEFAULT_SETTINGS, allowHeadingLevelDragReparenting: true,
    });
    const root = view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${HEADING_MAP_DOCUMENT_ID}"]`)!;
    root.getBoundingClientRect = () => ({ top: 0, height: 100 } as DOMRect);
    hitTest.mockReturnValue(root);
    touch("pointerdown", body, 10);
    touch("pointermove", body, 50);
    expect(root.classList.contains("is-drop-invalid")).toBe(true);
    touch("pointerup", view.viewport, 50);
    expect(write).not.toHaveBeenCalled();
  });

  it("clears touch feedback on an invalid drop, cancellation, or a second finger", async () => {
    const { view, body, child, target, hitTest, write, touch } = await reorderHarness();
    hitTest.mockReturnValue(child);
    touch("pointerdown", body, 10);
    touch("pointermove", body, 30);
    expect(child.classList.contains("is-drop-invalid")).toBe(true);
    touch("pointerup", view.viewport, 30);
    expect(view.moveStatusEl.textContent).toBe("headingMap.rearrange.invalid");

    hitTest.mockReturnValue(target);
    touch("pointerdown", body, 10);
    touch("pointermove", body, 30);
    touch("pointercancel", view.viewport, 30);
    expect(target.classList.contains("is-drop-after")).toBe(false);

    touch("pointerdown", body, 10);
    touch("pointermove", body, 30);
    touch("pointerdown", view.viewport, 100, 2);
    touch("pointerup", view.viewport, 30);
    touch("pointerup", view.viewport, 100, 2);
    expect(write).not.toHaveBeenCalled();
    expect(target.classList.contains("is-drop-after")).toBe(false);
  });
});

describe("heading map write identity", () => {
  const source = "# Root\n## A\nbody\n## B\n";
  function writeHarness(settings = DEFAULT_SETTINGS) {
    const view = makeView(settings);
    const file = Object.assign(Object.create(TFile.prototype) as TFile, {
      path: "Same.md", basename: "Same", extension: "md",
    });
    const replacement = Object.assign(Object.create(TFile.prototype) as TFile, {
      path: "Other.md", basename: "Other", extension: "md",
    });
    let state = EditorState.create({ doc: source });
    const transaction = vi.fn(({ changes }: { changes: EditorChange[] }) => {
      state = state.update({ changes: changes.map((change) => ({
        from: change.from.ch, to: change.to?.ch ?? change.from.ch, insert: change.text,
      })) }).state;
    });
    const markdown = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, {
      file, getMode: () => "source", editor: { getValue: () => state.doc.toString(), offsetToPos: (ch: number) => ({ line: 0, ch }), transaction },
    });
    const leaf = { view: markdown } as unknown as WorkspaceLeaf;
    const panes = [leaf];
    let registered = file;
    const app = {
      workspace: { iterateAllLeaves: (visit: (leaf: WorkspaceLeaf) => void) => panes.forEach(visit),
        getLeavesOfType: () => panes, getActiveViewOfType: () => markdown },
      vault: { getAbstractFileByPath: () => registered },
    };
    Object.assign(view, { app, currentFile: file, sourceLeaf: leaf, lastSource: source, rearranging: true });
    const drag = { id: "a", line: 1, source, path: file.path, file, binding: { leaf, view: markdown, editor: markdown.editor } };
    return { view, markdown, file, replacement, drag, transaction, panes, replace: () => { registered = Object.assign(Object.create(TFile.prototype) as TFile, { path: file.path, extension: "md", basename: "Same" }); } };
  }
  it("keeps focus on the moved heading when its move button becomes disabled", async () => {
    const { view, drag, transaction } = writeHarness();
    vi.spyOn(view, "scheduleRefresh").mockImplementation(() => undefined);
    document.body.append(view.viewport);
    onTestFinished(() => view.viewport.remove());
    await view.refreshMap(source);
    const moved = view.roots[0]!.children[0]!;
    const card = () => view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${moved.id}"]`)!;
    card().querySelector<HTMLButtonElement>("[data-map-action=down]")!.focus();
    view.applyMove({ ...drag, id: moved.id }, 3, "after");
    expect(transaction).toHaveBeenCalledOnce();
    await view.refreshMap("# Root\n## B\n## A\nbody\n");
    expect(view.roots[0]!.children[1]?.id).toBe(moved.id);
    expect(document.activeElement).toBe(card().querySelector("[data-map-action=body]"));
  });
  it("reports missing source editor separately without writing", () => {
    const h = writeHarness();
    h.view.moveStatusEl = document.createElement("div");
    Object.assign(h.markdown, { getMode: () => "preview" });
    h.view.applyMove(h.drag, 3, "after");
    expect(h.transaction).not.toHaveBeenCalled();
    expect(h.view.moveStatusEl.textContent).toBe("headingMap.rearrange.noEditor");
  });
  it("keeps a changed source refusal visible and performs no transaction", () => {
    const h = writeHarness();
    h.view.moveStatusEl = document.createElement("div");
    Object.assign(h.markdown.editor, { getValue: () => source + "edit" });
    h.view.applyMove(h.drag, 3, "after");
    expect(h.transaction).not.toHaveBeenCalled();
    expect(h.view.moveStatusEl.textContent).toBe("headingMap.rearrange.stale");
  });
  it("retains one bounded transaction for a valid move", () => {
    const h = writeHarness();
    vi.spyOn(h.view, "scheduleRefresh").mockImplementation(() => undefined);
    h.view.applyMove(h.drag, 3, "after");
    expect(h.transaction).toHaveBeenCalledTimes(1);
    expect(h.transaction.mock.calls[0]?.[0].changes).toHaveLength(1);
    expect(h.markdown.editor.getValue()).toBe("# Root\n## B\n## A\nbody\n");
    expect(h.view.scheduleRefresh).toHaveBeenCalledOnce();
  });
  it("keeps a refused transaction visible and does not advance heading identities", () => {
    const h = writeHarness();
    h.transaction.mockImplementationOnce(() => undefined);
    h.view.moveStatusEl = document.createElement("div");
    vi.spyOn(h.view, "scheduleRefresh").mockImplementation(() => undefined);

    h.view.applyMove(h.drag, 3, "after");

    expect(h.transaction).toHaveBeenCalledOnce();
    expect(h.markdown.editor.getValue()).toBe(source);
    expect(h.view.moveStatusEl.textContent).toBe("headingMap.rearrange.stale");
    expect(h.view.scheduleRefresh).not.toHaveBeenCalled();
  });
  it("commits the opted-in center drop as a single editor transaction", async () => {
    const settings = { ...DEFAULT_SETTINGS, allowHeadingLevelDragReparenting: true };
    const h = writeHarness(settings);
    vi.spyOn(h.view, "scheduleRefresh").mockImplementation(() => undefined);
    await h.view.refreshMap(source);
    h.view.collapsed.clear();
    h.view.render();
    const [sourceNode, targetNode] = h.view.roots[0]!.children;
    const card = (id: string) => h.view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
    const target = card(targetNode!.id);
    target.getBoundingClientRect = () => ({ top: 0, height: 100 } as DOMRect);
    card(sourceNode!.id).dispatchEvent(new Event("dragstart"));
    target.dispatchEvent(new MouseEvent("dragover", { clientY: 50, cancelable: true }));
    expect(target.classList.contains("is-drop-inside")).toBe(true);
    expect(h.transaction).not.toHaveBeenCalled();
    target.dispatchEvent(new MouseEvent("drop", { clientY: 50, cancelable: true }));
    await vi.waitFor(() => expect(h.transaction).toHaveBeenCalledExactlyOnceWith({ changes: [{
      from: { line: 0, ch: source.indexOf("## A") },
      to: { line: 0, ch: source.length },
      text: "## B\n### A\nbody\n",
    }] }));
  });

  it("reuses a repeated drop preview and validates the actual write once", async () => {
    const settings = { ...DEFAULT_SETTINGS, allowHeadingLevelDragReparenting: true };
    const h = writeHarness(settings);
    vi.spyOn(h.view, "scheduleRefresh").mockImplementation(() => undefined);
    await h.view.refreshMap(source);
    h.view.collapsed.clear();
    h.view.render();
    const [a, b] = h.view.roots[0]!.children;
    const card = (node: HeadingMapNode) => h.view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${node.id}"]`)!;
    const target = card(b!);
    target.getBoundingClientRect = () => ({ top: 0, height: 100 } as DOMRect);
    const plan = vi.spyOn(movePlanner, "assessHeadingMove");
    onTestFinished(() => plan.mockRestore());
    const over = (clientY: number) => target.dispatchEvent(new MouseEvent("dragover", { clientY, cancelable: true }));

    card(a!).dispatchEvent(new Event("dragstart"));
    for (let i = 0; i < 20; i++) over(50);
    expect(plan).toHaveBeenCalledTimes(1);
    expect(target.classList.contains("is-drop-inside")).toBe(true);
    over(95);
    expect(target.classList.contains("is-drop-after")).toBe(true);
    expect(plan).toHaveBeenCalledTimes(2);
    settings.allowHeadingLevelDragReparenting = false;
    over(95);
    expect(plan).toHaveBeenCalledTimes(3);
    expect(h.transaction).not.toHaveBeenCalled();

    target.dispatchEvent(new MouseEvent("drop", { clientY: 95, cancelable: true }));
    await vi.waitFor(() => expect(h.transaction).toHaveBeenCalledOnce());
    expect(plan).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["ATX siblings", source],
    ["a Setext parent between A and B", "# A\nbody\n\nOther chapter\n=============\n## B\n"],
  ])("offers the same mouse and picker destination with %s", async (_label, markdown) => {
    const settings = { ...DEFAULT_SETTINGS, allowHeadingLevelDragReparenting: true };
    const h = writeHarness(settings);
    Object.assign(h.markdown.editor, { getValue: () => markdown });
    h.view.buildToolbar();
    await h.view.refreshMap(markdown);
    h.view.collapsed.clear();
    h.view.render();
    const nodes = h.view.roots.flatMap((node) => [node, ...node.children]);
    const sourceNode = nodes.find((node) => node.title === "A")!;
    const targetNode = nodes.find((node) => node.title === "B")!;
    const card = (id: string) => h.view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
    const targetCard = card(targetNode.id);
    targetCard.getBoundingClientRect = () => ({ top: 0, height: 100 } as DOMRect);
    card(sourceNode.id).dispatchEvent(new Event("dragstart"));
    targetCard.dispatchEvent(new MouseEvent("dragover", { clientY: 50, cancelable: true }));
    expect(targetCard.classList.contains("is-drop-inside")).toBe(true);
    card(sourceNode.id).dispatchEvent(new Event("dragend"));
    h.view.sceneHost.querySelector<HTMLButtonElement>(`[data-node-id="${sourceNode.id}"] [data-map-action=body]`)!.click();
    const opened: Modal[] = [];
    const open = vi.spyOn(Modal.prototype, "open").mockImplementation(function (this: Modal) {
      Object.assign(this, { modalEl: this.contentEl });
      document.body.append(this.contentEl);
      opened.push(this);
      this.onOpen();
    });
    onTestFinished(() => { open.mockRestore(); for (const modal of opened) modal.contentEl.remove(); });
    expect(h.view.reparentButton.hidden).toBe(false);
    expect(h.view.reparentButton.disabled).toBe(false);
    h.view.reparentButton.click();
    const picker = opened[0]!.contentEl;
    const target = picker.querySelector("select")!;
    const search = picker.querySelector<HTMLInputElement>("input[type=search]")!;
    expect(document.activeElement).toBe(search);
    expect([...target.options].map((option) => option.value)).toContain(String(targetNode.line));
    search.value = "not found";
    search.dispatchEvent(new Event("input"));
    expect(target.disabled).toBe(true);
    expect(picker.querySelector("[role=status]")?.textContent).toBe("headingMap.searchEmpty");
    search.value = "b";
    search.dispatchEvent(new Event("input"));
    expect(target.value).toBe(String(targetNode.line));
    expect(picker.querySelector(".number-suite-heading-reparent-positions")?.textContent)
      .toContain("headingMap.rearrange.levelChange");
    expect(h.transaction).not.toHaveBeenCalled();
    const confirm = [...picker.querySelectorAll("button")].find((button) => button.textContent === "headingMap.rearrange.inside")!;
    expect(confirm.disabled).toBe(false);
    expect(document.getElementById(confirm.getAttribute("aria-describedby")!)?.textContent)
      .toBe("headingMap.rearrange.levelChange");
    confirm.click();
    await vi.waitFor(() => expect(h.transaction).toHaveBeenCalledOnce());
  });

  it("moves the selected section through the toolbar even at overview scale", async () => {
    const { view, transaction } = writeHarness();
    await view.refreshMap(source);
    view.buildToolbar();
    view.setScaleAt(0.38, 0, 0);
    const group = view.viewport.parentElement!.querySelector(".number-suite-heading-map-sibling-actions")!;
    const [up, down] = [...group.querySelectorAll("button")];
    expect(up?.disabled).toBe(true);
    expect(down?.disabled).toBe(true);
    const heading = view.roots[0]!.children[0]!;
    view.sceneHost.querySelector<HTMLButtonElement>(`[data-node-id="${heading.id}"] [data-map-action=body]`)!.click();
    expect(up?.disabled).toBe(true);
    expect(down?.disabled).toBe(false);
    down!.click();
    expect(transaction).toHaveBeenCalledOnce();
  });

  it.each([
    "matching", "unique unbound", "divergent", "divergent Reading pane", "closed", "replaced view",
    "replaced editor", "another file", "recreated file",
  ])("checks live edit ownership at the center drop (%s)", async (scenario) => {
    const h = writeHarness({ ...DEFAULT_SETTINGS, allowHeadingLevelDragReparenting: true });
    vi.spyOn(h.view, "scheduleRefresh").mockImplementation(() => undefined);
    h.view.moveStatusEl = document.createElement("div");
    await h.view.refreshMap(source);
    h.view.collapsed.clear();
    h.view.render();
    const [moving, destination] = h.view.roots[0]!.children;
    const card = (id: string) => h.view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
    const target = card(destination!.id);
    target.getBoundingClientRect = () => ({ top: 0, height: 100 } as DOMRect);
    if (scenario === "unique unbound") Object.assign(h.view, { sourceLeaf: null });
    card(moving!.id).dispatchEvent(new Event("dragstart"));
    target.dispatchEvent(new MouseEvent("dragover", { clientY: 50, cancelable: true }));

    const otherEditor = { ...h.markdown.editor, transaction: vi.fn(), getValue: () => scenario === "divergent" ? source + "edit" : source };
    const otherView = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, { file: h.file, editor: otherEditor });
    if (scenario === "divergent Reading pane") {
      Object.assign(otherView, { getMode: () => "preview", getViewData: () => source + "different displayed text" });
    }
    h.panes.push({ view: otherView } as unknown as WorkspaceLeaf);
    if (scenario === "closed") h.panes.shift();
    if (scenario === "replaced view") Object.assign(h.panes[0]!, { view: otherView });
    if (scenario === "replaced editor") Object.assign(h.markdown, { editor: otherEditor });
    if (scenario === "another file") h.markdown.file = h.replacement;
    if (scenario === "recreated file") h.replace();

    target.dispatchEvent(new MouseEvent("drop", { clientY: 50, cancelable: true }));
    await Promise.resolve();
    const allowed = scenario === "matching" || scenario === "unique unbound";
    expect(h.transaction).toHaveBeenCalledTimes(allowed ? 1 : 0);
    expect(otherEditor.transaction).not.toHaveBeenCalled();
    if (!allowed) expect(h.view.moveStatusEl.textContent).toBe("headingMap.rearrange.stale");
  });

  it("respects a preference disabled before confirming a captured inside move", () => {
    const settings = { ...DEFAULT_SETTINGS, allowHeadingLevelDragReparenting: true };
    const h = writeHarness(settings);
    settings.allowHeadingLevelDragReparenting = false;
    h.view.applyMove(h.drag, 3, "inside", true);
    expect(h.transaction).not.toHaveBeenCalled();
  });
});

describe("heading map interactions", () => {
  it("shows insertion targets, explains invalid drops, and clears cancelled drag feedback", async () => {
    const view = makeView();
    view.moveStatusEl = document.createElement("div");
    await view.refreshMap("# Root\n## A\n### Child\n## B\n## C");
    view.collapsed.clear();
    view.rearranging = true;
    view.render();
    const a = view.roots[0]!.children[0]!;
    const b = view.roots[0]!.children[1]!;
    const child = a.children[0]!;
    const card = (id: string) => view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${id}"]`)!;
    card(a.id).dispatchEvent(new Event("dragstart"));
    const over = new MouseEvent("dragover", { clientY: 30, cancelable: true });
    card(b.id).dispatchEvent(over);
    expect(over.defaultPrevented).toBe(true);
    expect(card(b.id).classList.contains("is-drop-after")).toBe(true);
    expect(view.moveStatusEl.textContent).toBe("headingMap.rearrange.after");
    card(child.id).dispatchEvent(new MouseEvent("dragover", { cancelable: true }));
    expect(card(child.id).classList.contains("is-drop-invalid")).toBe(true);
    expect(view.moveStatusEl.textContent).toBe("headingMap.rearrange.invalid");
    card(a.id).dispatchEvent(new Event("dragend"));
    expect(view.moveStatusEl.textContent).toBe("headingMap.rearrange.hint");
    expect(view.moveStatusError).toBe(false);
    expect(view.sceneHost.querySelector(".is-drop-invalid")).toBeNull();
    card(a.id).dispatchEvent(new Event("dragstart"));
    const transfer = { dropEffect: "none" };
    const invalid = new MouseEvent("dragover", { cancelable: true });
    Object.defineProperty(invalid, "dataTransfer", { value: transfer });
    card(child.id).dispatchEvent(invalid);
    expect(transfer.dropEffect).toBe("move");
    card(child.id).dispatchEvent(new MouseEvent("drop", { cancelable: true }));
    card(a.id).dispatchEvent(new Event("dragend"));
    expect(view.moveStatusEl.textContent).toBe("headingMap.rearrange.invalid");
    expect(view.moveStatusError).toBe(true);
  });

  it("announces a boundary-changing move from the button and drag handle, but keeps an adjacent no-op quiet", async () => {
    const view = makeView();
    view.moveStatusEl = document.createElement("div");
    await view.refreshMap("# Apples\nFirst section\n# Pears\n```");
    view.rearranging = true;
    view.render();
    const [a, b] = view.roots.map((node) => view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${node.id}"]`)!);
    const up = b!.querySelector<HTMLButtonElement>(".number-suite-heading-map-order-action")!;
    up.click();
    expect(view.moveStatusEl.textContent).toBe("headingMap.rearrange.boundary");
    b!.dispatchEvent(new Event("dragstart"));
    // A's before and after halves are a real move and an adjacent no-op, respectively.
    a!.dispatchEvent(new MouseEvent("dragover", { clientY: -1, cancelable: true }));
    expect(view.moveStatusEl.textContent).toBe("headingMap.rearrange.boundary");
    a!.dispatchEvent(new MouseEvent("drop", { clientY: -1, cancelable: true }));
    b!.dispatchEvent(new Event("dragend"));
    expect(view.moveStatusEl.textContent).toBe("headingMap.rearrange.boundary");
    b!.dispatchEvent(new Event("dragstart"));
    a!.dispatchEvent(new MouseEvent("dragover", { clientY: 1, cancelable: true }));
    expect(view.moveStatusEl.textContent).toBe("headingMap.rearrange.hint");
  });

  it("uses one level capsule with a level tooltip and no child control on heading leaves", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## Child");
    const child = view.roots[0]!.children[0]!;
    const card = view.sceneHost.querySelector(`[data-node-id="${child.id}"]`)!;
    const capsule = card.querySelector<HTMLButtonElement>(".number-suite-heading-map-number")!;
    expect(capsule.title).toBe("H2");
    expect(card.querySelectorAll(".number-suite-heading-map-number")).toHaveLength(1);
    expect(card.querySelector(".number-suite-heading-map-children")).toBeNull();
    expect(card.querySelector(".number-suite-heading-map-order-controls")).toBeNull();
  });

  it("offers keyboard and touch reorder buttons only in edit mode", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## A\n### A child\n## B\n## C");
    expect(view.sceneHost.querySelector(".number-suite-heading-map-order-controls")).toBeNull();
    view.rearranging = true;
    const apply = vi.spyOn(view, "applyMove").mockImplementation(() => undefined);
    view.render();
    const a = view.roots[0]?.children[0];
    const b = view.roots[0]?.children[1];
    const c = view.roots[0]?.children[2];
    expect(a && b && c).toBeTruthy();
    if (a == null || b == null || c == null) return;
    const aCard = view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${a.id}"]`)!;
    const bCard = view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${b.id}"]`)!;
    const cCard = view.sceneHost.querySelector<HTMLElement>(`[data-node-id="${c.id}"]`)!;
    const controls = (card: HTMLElement) =>
      card.querySelectorAll<HTMLButtonElement>(".number-suite-heading-map-order-action");
    expect(controls(aCard)[0]?.disabled).toBe(true);
    expect(controls(aCard)[1]?.disabled).toBe(false);
    expect(controls(bCard)[0]?.disabled).toBe(false);
    expect(controls(bCard)[1]?.disabled).toBe(false);
    expect(controls(cCard)[1]?.disabled).toBe(true);
    controls(aCard)[1]?.click();
    expect(apply).toHaveBeenCalledOnce();
    const args = apply.mock.calls[0]!;
    expect(args[0]).toMatchObject({ line: a.line, path: "Same.md" });
    expect(args[1]).toBe(b.line);
    expect(args[2]).toBe("after");
  });


  it("renders an empty file as a document card without an empty expand control", async () => {
    const view = makeView();
    await view.refreshMap("");
    const card = view.sceneHost.querySelector(".is-document")!;
    expect(card.querySelector(".number-suite-heading-map-body")?.textContent).toBe("Same");
    expect(card.querySelector(".number-suite-heading-map-number")?.getAttribute("aria-label")).toBe("Same.md");
    const handle = card.querySelector<HTMLButtonElement>(".number-suite-heading-map-children")!;
    expect(handle).toBeNull();
    expect(view.lastLayout.edges).toHaveLength(0);
  });

  it("preserves document collapse and selection through edits and returns from a subtree", async () => {
    const view = makeView();
    await view.refreshMap("## A\n#### B\n###### C\n# D");
    const documentControl = view.sceneHost.querySelector<HTMLButtonElement>(`[data-node-control="${HEADING_MAP_DOCUMENT_ID}"]`)!;
    expect(documentControl.textContent).toBe("2");
    documentControl.click();
    await view.refreshMap("## A\nbody\n#### B\n###### C\n# D");
    expect(view.selectedId).toBe(HEADING_MAP_DOCUMENT_ID);
    expect(view.lastLayout.nodes).toHaveLength(1);
    view.scopeId = view.roots[0]!.id;
    view.render();
    expect(view.sceneHost.querySelector(".is-document")).toBeNull();
    view.showDocument();
    expect(view.scopeId).toBeNull();
    expect(view.sceneHost.querySelector(".is-document")).not.toBeNull();
    expect(view.collapsed.has(HEADING_MAP_DOCUMENT_ID)).toBe(true);
  });

  it("opens a readable overview and does not reset user expansion on an edit", async () => {
    const view = makeView();
    await view.refreshMap("## A\n#### B\n###### C\n# D");
    expect(view.lastLayout.nodes.map(({ node }) => node.title)).toEqual(["Same", "A", "B", "D"]);
    view.fitToView(true);
    expect(view.scale).toBe(1);
    const root = view.lastLayout.nodes.find(({ node }) => node.id === HEADING_MAP_DOCUMENT_ID)!;
    expect(view.offsetX + root.x).toBe(24);
    const branch = view.roots[0]!.children[0]!;
    view.collapsed.delete(branch.id);
    await view.refreshMap("## A\ntext\n#### B\n###### C\n# D");
    expect(view.lastLayout.nodes.map(({ node }) => node.title)).toContain("C");
  });

  it("loads through the host lifecycle without overwriting the ItemView header", async () => {
    const view = await openMap("# Root\n## Child");
    const header = (view as unknown as { titleEl: HTMLElement }).titleEl;
    expect(header.textContent).toBe("headingMap.title");
    expect(view.contentEl.querySelector(".number-suite-heading-map-file")?.textContent).toBe("Map");
    expect(view.contentEl.querySelector(".number-suite-heading-map-search")).not.toBeNull();
    expect(view.contentEl.querySelectorAll(".number-suite-heading-map-card")).toHaveLength(3);
    const search = view.contentEl.querySelector<HTMLInputElement>(".number-suite-heading-map-search")!;
    const cycleSearch = vi.spyOn(view as unknown as Subject, "cycleSearch");
    search.value = "Root";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    for (const key of ["Enter", "Escape"]) {
      const composing = new KeyboardEvent("keydown", { key, isComposing: true, bubbles: true, cancelable: true });
      const legacy = new KeyboardEvent("keydown", { key, isComposing: false, bubbles: true, cancelable: true });
      Object.defineProperty(legacy, "keyCode", { value: 229 });
      expect(search.dispatchEvent(composing)).toBe(true);
      expect(search.dispatchEvent(legacy)).toBe(true);
    }
    expect(cycleSearch).not.toHaveBeenCalled();
    expect(search.value).toBe("Root");
    expect(search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))).toBe(false);
    expect(cycleSearch).toHaveBeenCalledOnce();
    expect(search.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))).toBe(false);
    expect(search.value).toBe("");
    const hostSwipe = vi.fn();
    const hostPointer = vi.fn();
    view.contentEl.addEventListener("touchstart", hostSwipe);
    view.contentEl.addEventListener("touchmove", hostSwipe);
    view.contentEl.addEventListener("touchend", hostSwipe);
    view.contentEl.addEventListener("pointerdown", hostPointer);
    const body = view.contentEl.querySelector<HTMLButtonElement>(".number-suite-heading-map-body")!;
    for (const type of ["touchstart", "touchmove", "touchend"]) {
      const event = new Event(type, { bubbles: true, cancelable: true });
      body.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    }
    body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" }));
    body.click();
    expect(body.parentElement?.classList.contains("is-selected")).toBe(true);
    expect(hostSwipe).not.toHaveBeenCalled();
    expect(hostPointer).not.toHaveBeenCalled();
  });

  it("defers an empty document's initial fit until a hidden tab is revealed without resetting later panning", async () => {
    vi.useFakeTimers();
    const view = makeView();
    Object.defineProperties(view.viewport, { clientWidth: { value: 0 }, clientHeight: { value: 0 } });
    view.needsInitialFit = true;
    await view.refreshMap("");
    vi.advanceTimersByTime(20);
    expect(view.needsInitialFit).toBe(true);
    expect([view.offsetX, view.offsetY]).toEqual([0, 0]);
    Object.defineProperties(view.viewport, { clientWidth: { value: 400 }, clientHeight: { value: 600 } });
    view.onResize();
    vi.advanceTimersByTime(20);
    expect(view.needsInitialFit).toBe(false);
    expect(view.offsetX + view.lastLayout.width / 2).toBe(200);
    expect(view.offsetY + view.lastLayout.height / 2).toBe(300);
    view.offsetX = -120;
    view.offsetY = 70;
    view.scale = 1.2;
    view.onResize();
    vi.advanceTimersByTime(20);
    expect([view.offsetX, view.offsetY, view.scale]).toEqual([-120, 70, 1.2]);
  });

  it("control: preserves selection, scope, and collapse for a body-only edit", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## Child");
    const id = view.roots[0]!.id;
    view.selectedId = id;
    view.scopeId = id;
    view.collapsed.add(id);
    await view.refreshMap("# Root\nbody edited\n## Child");
    expect(view.selectedId).toBe(id);
    expect(view.scopeId).toBe(id);
    expect(view.collapsed.has(view.roots[0]!.id)).toBe(true);
  });

  it("preserves selection, subtree scope, and collapse when the heading is renamed", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## Child");
    const id = view.roots[0]!.id;
    view.selectedId = id;
    view.scopeId = id;
    view.collapsed.add(id);
    await view.refreshMap("# Root renamed\n## Child");
    const renamedId = view.roots[0]!.id;
    expect.soft(view.selectedId).toBe(renamedId);
    expect.soft(view.scopeId).toBe(renamedId);
    expect.soft(view.collapsed.has(renamedId)).toBe(true);
  });

  it("keeps the selected duplicate heading in its original branch after an earlier insertion", async () => {
    const view = makeView();
    const source = "# A\n## Repeated\n### Child A\n# B\n## Repeated\n### Child B";
    await view.refreshMap(source);
    view.selectedId = view.roots[1]!.children[0]!.id;
    await view.refreshMap("# Inserted\n## Repeated\n### Child inserted\n" + source);
    const selected = findHeadingMapNode(view.roots, view.selectedId!);
    expect(selected?.children[0]?.title).toBe("Child B");
  });

  it("follows the displayed source when a Reading pane becomes active", () => {
    const view = makeView();
    const refreshMap = vi.fn().mockResolvedValue(undefined);
    Object.assign(view, { refreshMap });
    const markdown = Object.assign(Object.create(MarkdownView.prototype), {
      file: { path: "Same.md", extension: "md" }, getMode: () => "preview",
      getViewData: () => "# Displayed", editor: { getValue: () => "# Hidden" },
    });
    view.onActiveLeafChange({ view: markdown } as WorkspaceLeaf);
    expect(refreshMap).toHaveBeenCalledWith("# Displayed", "Same.md");
  });
  it("cancels an old buffer refresh when switching panes of the same file", () => {
    vi.useFakeTimers();
    const view = makeView();
    const refreshMap = vi.fn().mockResolvedValue(undefined);
    Object.assign(view, { refreshMap });
    view.scheduleRefresh("# Old pane");
    const markdown = Object.assign(Object.create(MarkdownView.prototype), {
      file: { path: "Same.md", extension: "md" },
      editor: { getValue: () => "# New pane" },
    });
    view.onActiveLeafChange({ view: markdown } as WorkspaceLeaf);
    vi.advanceTimersByTime(200);
    expect(refreshMap.mock.calls).toEqual([["# New pane", "Same.md"]]);
  });

  it("binds a reopened same-path replacement as a new document and leaves Adjust structure", () => {
    const view = makeView();
    Object.assign(view, { refreshMap: vi.fn().mockResolvedValue(undefined), rearranging: true });
    const replacement = Object.assign(Object.create(TFile.prototype) as TFile, {
      path: "Same.md", basename: "Same", extension: "md",
    });
    view.showFile(replacement, null, true);
    expect(view.currentFile).toBe(replacement);
    expect(view.rearranging).toBe(false);
  });

  it("reads and navigates external Markdown only in its live source pane", async () => {
    const view = makeView();
    const file = Object.assign(Object.create(TFile.prototype) as TFile, {
      path: "file:/external/Note.md", basename: "Note", extension: "md",
    });
    let source = "# External";
    const getViewData = () => source;
    const markdown = Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, {
      file, getState: () => ({ file: file.path }), getViewData, getMode: () => "preview",
    });
    const leaf = { view: markdown, setEphemeralState: vi.fn() };
    Object.assign(markdown, { leaf });
    let leaves = [leaf];
    const getLeaf = vi.fn();
    const cachedRead = vi.fn();
    const workspace = {
      getLeavesOfType: () => leaves,
      iterateAllLeaves: (visit: (item: typeof leaf) => void) => leaves.forEach(visit),
      getActiveViewOfType: () => null, getMostRecentLeaf: () => null, getLeaf, revealLeaf: vi.fn(),
    };
    Object.assign(view, { app: { workspace, vault: { cachedRead } }, rearrangeButton: document.createElement("button") });
    view.showFile(file, leaf as unknown as WorkspaceLeaf, true);
    await view.refreshMap();
    expect(view.roots[0]?.title).toBe("External");
    expect(view.rearrangeButton.hidden).toBe(true);
    await view.navigate(view.roots[0]!);
    expect(leaf.setEphemeralState).toHaveBeenCalledExactlyOnceWith({ line: 0 });
    source = "preface\n# Updated";
    await view.navigate(view.roots[0]!);
    expect(view.roots[0]?.title).toBe("Updated");
    expect(leaf.setEphemeralState).toHaveBeenCalledTimes(1);

    leaves = [];
    await view.navigate(view.roots[0]!);
    expect(view.roots).toEqual([]);
    expect(view.sceneHost.textContent).toContain("headingMap.readFailed");
    expect(getLeaf).not.toHaveBeenCalled();
    expect(cachedRead).not.toHaveBeenCalled();
  });

  it("keeps a map opened from another pane bound to that pane's document", () => {
    const view = makeView();
    const refresh = vi.fn().mockResolvedValue(undefined);
    Object.assign(view, { refreshMap: refresh });
    const pinnedFile = Object.assign(Object.create(TFile.prototype) as TFile, {
      path: "Same.md", basename: "Same", extension: "md",
    });
    const otherFile = Object.assign(Object.create(TFile.prototype) as TFile, {
      path: "Other.md", basename: "Other", extension: "md",
    });
    const otherEditor = Object.assign(Object.create(MarkdownView.prototype), {
      file: otherFile, editor: { getValue: () => "# Other" },
    });
    view.showFile(pinnedFile, null, true);
    view.onActiveLeafChange({ view: otherEditor } as WorkspaceLeaf);
    expect(view.currentFile?.path).toBe("Same.md");
    expect(refresh).toHaveBeenCalledTimes(1);

    // Command-palette use retains the original follow-active behavior.
    view.showFile(pinnedFile, null, false);
    view.onActiveLeafChange({ view: otherEditor } as WorkspaceLeaf);
    expect(view.currentFile?.path).toBe("Other.md");
    expect(refresh).toHaveBeenCalledTimes(3);
  });

  it("applies structural range expansion without changing the heading tree", async () => {
    const view = makeView();
    await view.refreshMap("# A\n## B\n### C\n#### D");
    view.setExpandRange(1);
    expect(view.lastLayout.nodes.map(({ node }) => node.title)).toEqual(["Same", "A"]);
    view.setExpandRange(3);
    expect(view.lastLayout.nodes.map(({ node }) => node.title)).toEqual(["Same", "A", "B", "C"]);
    view.setExpandRange("all");
    expect(view.lastLayout.nodes.map(({ node }) => node.title)).toEqual(["Same", "A", "B", "C", "D"]);
  });

  it("switches to top-to-bottom layout while preserving document order", async () => {
    const view = makeView();
    await view.refreshMap("# A\n## B");
    view.layoutDirection = "top-to-bottom";
    view.render();
    const root = view.lastLayout.nodes[0]!;
    const heading = view.lastLayout.nodes[1]!;
    expect(view.lastLayout.nodes.map(({ node }) => node.title)).toEqual(["Same", "A", "B"]);
    expect(heading.y).toBeGreaterThan(root.y);
  });

  it("cycles all search matches in document order and reverses with Shift semantics", async () => {
    const view = makeView();
    await view.refreshMap("# Alpha\n# Alpha two\n# Alpha three");
    view.searchQuery = "alpha";
    view.render();
    expect(view.searchMatches).toHaveLength(3);
    view.cycleSearch(false);
    const first = view.selectedId;
    view.cycleSearch(false);
    expect(view.selectedId).not.toBe(first);
    view.cycleSearch(true);
    expect(view.selectedId).toBe(first);
  });

  it("lets toolbar buttons wrap search matches without rebuilding the canvas", async () => {
    const view = await openMap("# Alpha\n# Beta\n# Alpha two");
    const subject = view as unknown as Subject;
    document.body.append(view.contentEl);
    onTestFinished(() => view.contentEl.remove());
    view.contentEl.querySelector<HTMLButtonElement>(".number-suite-heading-map-rearrange")!.click();
    const search = view.contentEl.querySelector<HTMLInputElement>(".number-suite-heading-map-search")!;
    const navigation = view.contentEl.querySelector<HTMLElement>(".number-suite-heading-map-search-navigation")!;
    const status = view.contentEl.querySelector<HTMLElement>(".number-suite-heading-map-search-status")!;
    const current = () => view.contentEl.querySelector('[aria-current="true"]');
    const [moveUp, moveDown] = view.contentEl.querySelectorAll(".number-suite-heading-map-sibling-actions button");
    const [previous, next] = [...navigation.querySelectorAll("button")];
    expect(navigation.hidden).toBe(true);
    expect(navigation.contains(status)).toBe(false);
    expect(status.getAttribute("aria-atomic")).toBe("true");
    search.value = "alpha";
    search.dispatchEvent(new Event("input"));
    expect(navigation.hidden).toBe(false);
    expect(previous?.getAttribute("aria-label")).toBe("headingMap.searchPrevious");
    const canvas = subject.sceneHost.firstElementChild;
    previous!.focus();
    previous!.click();
    expect(subject.selectedId).toBe(subject.searchMatches[subject.searchMatches.length - 1]);
    expect(current()?.textContent).toBe("Alpha two");
    expect(status.querySelector(".number-suite-heading-map-search-detail")?.textContent).toContain("Alpha two");
    expect(moveUp?.getAttribute("aria-label")).toContain("Alpha two");
    expect(document.activeElement).toBe(previous);
    next!.focus();
    next!.click();
    expect(subject.selectedId).toBe(subject.searchMatches[0]);
    expect(current()?.textContent).toBe("Alpha");
    expect(status.querySelector(".number-suite-heading-map-search-detail")?.textContent).toBe(". Alpha");
    expect(moveDown?.getAttribute("aria-label")).toBe("headingMap.rearrange.down. Alpha");
    expect(document.activeElement).toBe(next);
    expect(subject.sceneHost.firstElementChild).toBe(canvas);
    subject.render();
    expect(current()?.textContent).toBe("Alpha");
    subject.setScaleAt(0.5, 0, 0);
    const reset = view.contentEl.querySelector<HTMLButtonElement>(".number-suite-heading-map-scale")!;
    expect(reset.getAttribute("aria-label")).toBe("50%. headingMap.focusSelection");
    reset.click();
    expect(subject.scale).toBe(1);
    expect(reset.getAttribute("aria-label")).toBe("100%. headingMap.focusSelection");
    search.value = "missing";
    search.dispatchEvent(new Event("input"));
    expect(previous?.disabled).toBe(true);
    expect(next?.disabled).toBe(true);
  });

  it.each([0, 1])("returns focus to search if navigation button %i loses all results during refresh", async (index) => {
    const view = await openMap("# Alpha\n# Beta");
    const subject = view as unknown as Subject;
    document.body.append(view.contentEl);
    onTestFinished(() => view.contentEl.remove());
    const search = view.contentEl.querySelector<HTMLInputElement>(".number-suite-heading-map-search")!;
    const navigation = view.contentEl.querySelector<HTMLElement>(".number-suite-heading-map-search-navigation")!;
    const step = navigation.querySelectorAll("button")[index]!;
    search.value = "alpha";
    search.dispatchEvent(new Event("input"));
    step.focus();
    expect(document.activeElement).toBe(step);
    await subject.refreshMap("# Beta");
    expect(step.disabled).toBe(true);
    expect(document.activeElement).toBe(search);
  });

  it.each([
    { label: "offscreen to the right", rect: new DOMRect(388, 80, 100, 44), offsets: [-160, 0] },
    { label: "offscreen above", rect: new DOMRect(208, 10, 100, 44), offsets: [0, 22] },
    { label: "wider than the viewport", rect: new DOMRect(130, 80, 350, 44), offsets: [-137, 0] },
    { label: "already visible", rect: new DOMRect(208, 80, 100, 44), offsets: [0, 0] },
  ])("keeps the focused collapse control reachable when it is $label on a zoomed card", async ({ rect, offsets }) => {
    const view = await openMap("# Root\n## Child");
    document.body.append(view.contentEl);
    onTestFinished(() => view.contentEl.remove());
    const subject = view as unknown as Subject;
    subject.offsetX = 0;
    subject.offsetY = 0;
    subject.scale = 2.5;
    subject.viewport.getBoundingClientRect = () => new DOMRect(8, 32, 320, 128);
    const control = view.contentEl.querySelector<HTMLButtonElement>(".is-document [data-map-action=children]")!;
    control.getBoundingClientRect = () => rect;
    control.focus();
    expect(document.activeElement).toBe(control);
    expect([subject.offsetX, subject.offsetY]).toEqual(offsets);
    expect(subject.scale).toBe(2.5);
  });

  it("keeps a focused card control visible as the host resizes the pane", async () => {
    const view = await openMap("# Root\n## Child");
    vi.useFakeTimers();
    document.body.append(view.contentEl);
    onTestFinished(() => view.contentEl.remove());
    const subject = view as unknown as Subject;
    subject.offsetX = 0;
    subject.offsetY = 0;
    let visible = new DOMRect(8, 32, 700, 500);
    subject.viewport.getBoundingClientRect = () => visible;
    const control = view.contentEl.querySelector<HTMLButtonElement>(".is-document [data-map-action=children]")!;
    control.getBoundingClientRect = () => new DOMRect(484 + subject.offsetX, 473 + subject.offsetY, 44, 44);
    control.focus();
    expect([subject.offsetX, subject.offsetY]).toEqual([0, 0]);

    visible = new DOMRect(8, 151, 320, 117);
    subject.onResize();
    vi.advanceTimersByTime(20);

    expect(document.activeElement).toBe(control);
    expect(control.getBoundingClientRect().right).toBe(visible.right);
    expect(control.getBoundingClientRect().bottom).toBe(visible.bottom);
  });

  it("scrolls the toolbar to keep the already focused action visible after resize", async () => {
    const view = await openMap("# A\n# B", { ...DEFAULT_SETTINGS, allowHeadingLevelDragReparenting: true });
    vi.useFakeTimers();
    document.body.append(view.contentEl);
    onTestFinished(() => view.contentEl.remove());
    const subject = view as unknown as Subject;
    view.contentEl.querySelector<HTMLButtonElement>(".number-suite-heading-map-rearrange")!.click();
    view.contentEl.querySelector<HTMLButtonElement>(".number-suite-heading-map-card:not(.is-document) [data-map-action=body]")!.click();
    const move = subject.reparentButton;
    const toolbar = move.closest<HTMLElement>(".number-suite-heading-map-toolbar")!;
    move.focus();
    toolbar.getBoundingClientRect = () => new DOMRect(8, 8, 320, 82);
    move.getBoundingClientRect = () => new DOMRect(8, 250 - toolbar.scrollTop, 100, 44);

    subject.onResize();
    vi.advanceTimersByTime(20);

    expect(document.activeElement).toBe(move);
    expect(toolbar.scrollTop).toBe(204);
    expect(move.getBoundingClientRect().bottom).toBe(90);
  });

  it("retains the same card control across refreshes without stealing focus from the search field", async () => {
    const view = await openMap("# Root\n## A");
    document.body.append(view.contentEl);
    onTestFinished(() => view.contentEl.remove());
    const subject = view as unknown as Subject;
    const control = () => view.contentEl.querySelector<HTMLButtonElement>(".number-suite-heading-map-children")!;
    control().focus();
    await subject.refreshMap("# Root\n## A\nbody");
    expect(document.activeElement).toBe(control());
    const search = view.contentEl.querySelector("input")!;
    search.focus();
    await subject.refreshMap("# Root\n## A\nmore");
    expect(document.activeElement).toBe(search);
    control().focus();
    subject.setFile({ path: "Other.md", extension: "md" }, false);
    await subject.refreshMap("# Root");
    expect(document.activeElement).not.toBe(control());
  });

  it("searches either visible number and announces zero results", async () => {
    const settings = { ...DEFAULT_SETTINGS, showVirtualNumbers: true, selectedSchemeId: "hierarchical", storedHeadingNumberStyleScope: "common" as const };
    const view = makeView(settings);
    const status = document.createElement("span");
    Object.assign(view, { searchStatusEl: status, actions: { getSettings: () => settings, getTranslate: () => createTranslator("en") } });
    await view.refreshMap("# 2.1 Design");
    expect(view.roots[0]?.storedNumber?.label).toBe("2.1");
    for (const query of ["2.1", "1 Design", "2.1 Design"]) {
      view.searchQuery = query;
      view.render();
      expect(view.searchMatches).toEqual([view.roots[0]!.id]);
      view.cycleSearch(false);
      expect(status.textContent).toBe("1 / 1. 1 Design");
    }
    view.searchQuery = "absent";
    view.render();
    expect(status.textContent).toBe("No matches");
    view.searchQuery = "";
    view.render();
    expect(status.textContent).toBe("");
  });

  it("supports plus, minus, and zero keyboard viewport controls", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## Child");
    const key = (value: string): void => {
      const event = new KeyboardEvent("keydown", { key: value, cancelable: true });
      Object.defineProperty(event, "target", { value: view.viewport });
      view.onViewportKeyDown(event);
      expect(event.defaultPrevented).toBe(true);
    };
    key("+");
    expect(view.scale).toBeGreaterThan(1);
    key("-");
    expect(view.scale).toBeCloseTo(1);
    view.offsetX = -300;
    key("0");
    expect(view.scale).toBeLessThanOrEqual(1);
  });

  it("keeps the graph point beneath the pointer fixed when zooming out at the top-left boundary", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## Child\n### Deep\n#### Deeper");
    const pointer = { x: 400, y: 300 };
    const world = { x: pointer.x / view.scale, y: pointer.y / view.scale };
    view.setScaleAt(1 / 1.2, pointer.x, pointer.y);
    expect.soft(world.x * view.scale + view.offsetX).toBeCloseTo(pointer.x);
    expect.soft(world.y * view.scale + view.offsetY).toBeCloseTo(pointer.y);
    expect(view.sceneHost.querySelector<HTMLElement>(".number-suite-heading-map-canvas")?.style.transform)
      .toBe(`translate(${view.offsetX}px, ${view.offsetY}px) scale(${view.scale})`);
  });

  it("reports a search-revealed branch as expanded while preserving the saved collapse after clearing search", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## Search target");
    const root = view.roots[0]!;
    view.collapsed.add(root.id);
    view.searchQuery = "Search target";
    view.render();
    expect(view.sceneHost.querySelectorAll("[data-node-id]")).toHaveLength(3);
    const control = [...view.sceneHost.querySelectorAll<HTMLElement>("[data-node-control]")]
      .find((element) => element.dataset.nodeControl === root.id)!;
    expect.soft(control.getAttribute("aria-expanded")).toBe("true");
    view.searchQuery = "";
    view.render();
    expect(view.collapsed.has(root.id)).toBe(true);
    expect(view.sceneHost.querySelectorAll("[data-node-id]")).toHaveLength(2);
  });

  it("toggles a search-revealed branch without changing the saved collapse intent", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## Search target");
    const root = view.roots[0]!;
    view.searchQuery = "Search target";
    view.render();
    const rootControl = () => [...view.sceneHost.querySelectorAll<HTMLButtonElement>("[data-node-control]")]
      .find((element) => element.dataset.nodeControl === root.id)!;
    rootControl().click();
    expect(rootControl().getAttribute("aria-expanded")).toBe("false");
    expect(view.sceneHost.querySelectorAll("[data-node-id]")).toHaveLength(2);
    expect(view.collapsed.has(root.id)).toBe(false);
    rootControl().click();
    expect(rootControl().getAttribute("aria-expanded")).toBe("true");
    expect(view.sceneHost.querySelectorAll("[data-node-id]")).toHaveLength(3);
    view.searchQuery = "";
    view.render();
    expect(view.sceneHost.querySelectorAll("[data-node-id]")).toHaveLength(3);
  });

  it("keeps the nearest visible ancestor on screen after clearing a centered hidden match", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## Branch\n### Target");
    const branch = view.roots[0]!.children[0]!;
    const target = branch.children[0]!;
    view.searchQuery = "Target";
    view.selectedId = target.id;
    view.render();
    const before = view.lastLayout.nodes.find(({ node }) => node.id === target.id)!;
    view.offsetX = 400 - (before.x + 132);
    view.offsetY = 300 - (before.y + 24);
    view.searchQuery = "";
    view.render();
    const after = view.lastLayout.nodes.find(({ node }) => node.id === branch.id)!;
    expect(view.selectedId).toBe(branch.id);
    expect(view.collapsed.has(branch.id)).toBe(true);
    expect(after.x + 132 + view.offsetX).toBe(400);
    expect(after.y + 24 + view.offsetY).toBe(300);
  });

  it("pins the clicked parent to the same screen position while collapsing and expanding", async () => {
    const view = makeView();
    await view.refreshMap("# Root\n## A\n## B\n## C\n# Other");
    const root = view.roots[0]!;
    const screenY = () => view.lastLayout.nodes.find(({ node }) => node.id === root.id)!.y
      * view.scale + view.offsetY;
    const before = screenY();
    const control = () => [...view.sceneHost.querySelectorAll<HTMLButtonElement>("[data-node-control]")]
      .find((element) => element.dataset.nodeControl === root.id)!;
    control().click();
    expect(screenY()).toBe(before);
    expect(control().textContent).toBe("3");
    control().click();
    expect(screenY()).toBe(before);
  });

  it.each([[0, 0], [-900, -700], [250, 170]])("keeps zoom anchors and round trips at offset %s, %s", async (x, y) => {
    const view = makeView();
    await view.refreshMap("# Root");
    view.offsetX = x;
    view.offsetY = y;
    const point = { x: (700 - x) / view.scale, y: (500 - y) / view.scale };
    view.setScaleAt(0.5, 700, 500);
    expect(point.x * view.scale + view.offsetX).toBeCloseTo(700);
    expect(point.y * view.scale + view.offsetY).toBeCloseTo(500);
    view.setScaleAt(1, 700, 500);
    expect(view.offsetX).toBeCloseTo(x);
    expect(view.offsetY).toBeCloseTo(y);
  });

  it("centers small trees on Fit and pans with ordinary or Shift-wheel input", async () => {
    const view = makeView();
    await view.refreshMap("# Root");
    view.fitToView();
    expect(view.offsetX + view.lastLayout.width / 2).toBe(400);
    expect(view.offsetY + view.lastLayout.height / 2).toBe(300);
    const before = { x: view.offsetX, y: view.offsetY };
    const event = new WheelEvent("wheel", { deltaY: 40, cancelable: true });
    view.onWheel(event);
    expect(event.defaultPrevented).toBe(true);
    expect(view.offsetY).toBe(before.y - 40);
    // happy-dom does not yet initialize WheelEvent modifier keys from its constructor options.
    const horizontal = new WheelEvent("wheel", { deltaY: 2, deltaMode: 1 });
    Object.defineProperty(horizontal, "shiftKey", { value: true });
    view.onWheel(horizontal);
    expect(view.offsetX).toBe(before.x - 32);
    expect(view.scale).toBe(1);
  });

  it("uses two touch pointers for anchored pinch zoom and returns to one-finger pan", async () => {
    const view = makeView();
    await view.refreshMap("# Root");
    const captured = new Set<number>();
    Object.assign(view.viewport, {
      setPointerCapture: (id: number) => captured.add(id),
      hasPointerCapture: (id: number) => captured.has(id),
      releasePointerCapture: (id: number) => captured.delete(id),
      getBoundingClientRect: () => ({ left: 0, top: 0 }),
    });
    const pointer = (id: number, x: number, y: number) => new PointerEvent("pointerdown", {
      pointerId: id, pointerType: "touch", button: 0, clientX: x, clientY: y,
    });
    view.beginPan(pointer(1, 100, 100));
    view.beginPan(pointer(2, 300, 100));
    view.movePan(pointer(2, 400, 100));
    expect(view.scale).toBeGreaterThan(1);
    const afterPinch = [view.offsetX, view.offsetY];
    view.endPan(pointer(2, 400, 100));
    view.movePan(pointer(1, 140, 130));
    expect([view.offsetX, view.offsetY]).not.toEqual(afterPinch);
    view.endPan(pointer(1, 140, 130));
    expect(captured.size).toBe(0);
    expect(view.viewport.classList.contains("is-panning")).toBe(false);
  });

  it("invalidates a pending read as soon as a new edit is queued", async () => {
    vi.useFakeTimers();
    const view = makeView();
    let finishRead: (source: string) => void = () => undefined;
    Object.assign(view, { sourceForFile: () => new Promise<string>((resolve) => { finishRead = resolve; }) });
    const reading = view.refreshMap();
    view.scheduleRefresh("# Current buffer");
    finishRead("# Old disk");
    await reading;
    expect(view.roots).toHaveLength(0);
    vi.advanceTimersByTime(200);
    expect(view.roots[0]?.title).toBe("Current buffer");
  });

  it("cancels delayed old-file buffers and clears document session state on a file switch", async () => {
    vi.useFakeTimers();
    const view = makeView();
    await view.refreshMap("# Root\n## Child");
    view.selectedId = view.roots[0]!.id;
    view.collapsed.add(view.selectedId);
    view.scheduleRefresh("# Old file");
    view.setFile({ path: "Other.md", extension: "md" }, false);
    vi.advanceTimersByTime(200);
    expect(view.roots).toHaveLength(0);
    expect(view.selectedId).toBeNull();
    expect(view.collapsed.size).toBe(0);
  });
});
