import { headingNumberAccessibleLabel, headingNumberHint, identifyHeadingNumberPill } from "./virtual-numeral";
import {
  ItemView,
  MarkdownView,
  Modal,
  type App,
  TFile,
  setIcon,
  type WorkspaceLeaf,
} from "obsidian";

import { applyModalDirection } from "./modal-direction";
import { navigateToLine } from "../adapters/navigate-to-line";
import { displayedMarkdown, externalMarkdownView, isExternalMarkdownPath, readBoundMarkdownSource } from "../adapters/markdown-source-binding";
import { createDisplayPlan } from "../application/display-plan";
import { HeadingMapIdentity } from "../application/heading-map-identity";
import { assessHeadingMove, type HeadingMovePlacement } from "../application/heading-map-reorder";
import { headingMapCollapsedForRange, type HeadingMapExpandRange } from "../application/heading-map-state";
import { zoomHeadingMapViewport } from "../application/heading-map-viewport";
import {
  findHeadingMapNode,
  adjacentHeadingMapSibling,
  createHeadingMap,
  createHeadingMapDocument,
  headingMapOverview,
  HEADING_MAP_DOCUMENT_ID,
  type HeadingMapNode,
  type HeadingMapTreeNode,
} from "../application/heading-map";
import {
  HEADING_MAP_CARD_HEIGHT,
  HEADING_MAP_CARD_WIDTH,
  layoutHeadingMap,
  type HeadingMapLayout,
  type HeadingMapLayoutDirection,
} from "../application/heading-map-layout";
import { parseNoteOverridesFromSource } from "../config/frontmatter-source";
import { resolveNoteSettings } from "../config/frontmatter";
import { uiLocaleAttributes, type Translate } from "../config/i18n";
import {
  displayTemplateSources,
  outlineHeadingFormat,
  toNumberingOptions,
  type NumberSuiteSettings,
} from "../config/settings";
import { parseAtxHeadings } from "../core/heading-parser";

export const NUMBER_SUITE_HEADING_MAP_VIEW = "number-suite-heading-map";

export interface HeadingMapViewActions {
  readonly getSettings: () => NumberSuiteSettings;
  readonly getTranslate: () => Translate;
}

interface PanState {
  readonly pointerId: number;
  readonly x: number;
  readonly y: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

interface TouchPoint {
  x: number;
  y: number;
}

interface SectionDrag {
  readonly id: string;
  readonly line: number;
  readonly source: string;
  readonly path: string;
  readonly file: TFile;
}

interface TouchReorder {
  readonly pointerId: number;
  readonly start: TouchPoint;
  readonly drag: SectionDrag;
  active: boolean;
}

const MIN_SCALE = 0.38;
const MAX_SCALE = 2.5;
const ZOOM_STEP = 1.2;
// Two 44px targets plus the card borders.
const TOUCH_REORDER_CARD_HEIGHT = 90;
const TOUCH_INPUT_QUERY = "(any-pointer: coarse)";
const TOUCH_REORDER_THRESHOLD = 8;
const SVG_NS = "http://www.w3.org/2000/svg";

export class NumberSuiteHeadingMapView extends ItemView {
  private currentFile: TFile | null = null;
  private pinnedToEntry = false;
  private sourceLeaf: WorkspaceLeaf | null = null;
  private roots: readonly HeadingMapNode[] = [];
  private identities = new HeadingMapIdentity();
  private readonly collapsed = new Set<string>();
  private readonly searchCollapsed = new Set<string>();
  private selectedId: string | null = null;
  private scopeId: string | null = null;
  private searchQuery = "";
  private searchMatches: string[] = [];
  private searchIndex = 0;
  private layoutDirection: HeadingMapLayoutDirection = "left-to-right";
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  private request = 0;
  private refreshTimer: number | null = null;
  private needsInitialFit = true;
  private overviewInitialized = false;
  private pan: PanState | null = null;
  private readonly touchPointers = new Map<number, TouchPoint>();
  private touchReorder: TouchReorder | null = null;
  private lastSource: string | null = null;
  private rearranging = false;
  private moving = false;
  private dragSource: SectionDrag | null = null;
  private rearrangeButton: HTMLButtonElement | null = null;
  private reparentButton: HTMLButtonElement | null = null;
  private reparentModal: Modal | null = null;
  private moveStatusEl: HTMLElement | null = null;
  private moveStatusError = false;
  private viewport: HTMLElement | null = null;
  private sceneHost: HTMLElement | null = null;
  private canvas: HTMLElement | null = null;
  private fileLabelEl: HTMLElement | null = null;
  private searchInput: HTMLInputElement | null = null;
  private searchStatusEl: HTMLElement | null = null;
  private directionButton: HTMLButtonElement | null = null;
  private documentButton: HTMLButtonElement | null = null;
  private subtreeButton: HTMLButtonElement | null = null;
  private scaleLabel: HTMLElement | null = null;
  private rangeSelect: HTMLSelectElement | null = null;
  private viewOptionsSummary: HTMLElement | null = null;
  private zoomOutButton: HTMLButtonElement | null = null;
  private zoomInButton: HTMLButtonElement | null = null;
  private fitButton: HTMLButtonElement | null = null;
  private lastLayout: HeadingMapLayout | null = null;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly actions: HeadingMapViewActions,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return NUMBER_SUITE_HEADING_MAP_VIEW;
  }

  getDisplayText(): string {
    return this.actions.getTranslate()("headingMap.title");
  }

  override getIcon(): string {
    return "git-fork";
  }

  override async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("number-suite-heading-map-view");
    Object.assign(this.contentEl, uiLocaleAttributes(this.actions.getSettings().language));
    this.buildToolbar();
    const touch = this.contentEl.ownerDocument.defaultView?.matchMedia?.(TOUCH_INPUT_QUERY);
    if (touch != null) {
      const onPointerChange = (): void => { if (this.rearranging) this.render(); };
      touch.addEventListener("change", onPointerChange);
      this.register(() => touch.removeEventListener("change", onPointerChange));
    }
    this.viewport = this.contentEl.createDiv({ cls: "number-suite-heading-map-viewport" });
    this.viewport.tabIndex = 0;
    this.viewport.setAttribute("aria-label", this.actions.getTranslate()("headingMap.canvas"));
    this.sceneHost = this.viewport.createDiv({ cls: "number-suite-heading-map-scene" });

    this.viewport.addEventListener("wheel", (event) => this.onWheel(event), { passive: false });
    this.viewport.addEventListener("keydown", (event) => this.onViewportKeyDown(event));
    // The host's mobile sidebar listens for bubbling touch gestures. Own gestures inside
    // the canvas without cancelling tap/click synthesis on card buttons.
    for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const) {
      this.viewport.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
    }
    this.viewport.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
      this.beginPan(event);
    });
    this.viewport.addEventListener("pointermove", (event) => this.movePan(event));
    this.viewport.addEventListener("pointerup", (event) => this.endPan(event));
    this.viewport.addEventListener("pointercancel", (event) => this.endPan(event));
    this.viewport.addEventListener("lostpointercapture", (event) => {
      if (event.target === this.viewport) this.endPan(event);
    });
    this.viewport.addEventListener("contextmenu", (event) => {
      if (this.touchReorder != null) event.preventDefault();
    });

    this.registerEvent(this.app.workspace.on("file-open", (file) => {
      if (!this.pinnedToEntry) this.setFile(file);
    }));
    this.registerEvent(this.app.workspace.on("active-leaf-change", (leaf) => this.onActiveLeafChange(leaf)));
    this.registerEvent(this.app.workspace.on("layout-change", () => {
      if (isExternalMarkdownPath(this.currentFile?.path)) this.scheduleRefresh();
    }));
    this.registerEvent(this.app.workspace.on("editor-change", (_editor, info) => {
      if (info.file != null && info.file === this.currentFile) {
        // Resolve the currently bound pane when the debounce fires, not an arbitrary pane's buffer.
        this.scheduleRefresh();
      }
    }));
    this.registerEvent(this.app.vault.on("modify", (file) => {
      if (file.path === this.currentFile?.path) this.scheduleRefresh();
    }));
    this.registerEvent(this.app.vault.on("rename", (file) => {
      if (file === this.currentFile) this.scheduleRefresh();
    }));
    this.setFile(this.app.workspace.getActiveFile(), false);
    await this.refreshMap();
  }

  override async onClose(): Promise<void> {
    this.request += 1;
    this.clearRefreshTimer();
    this.dragSource = null;
    this.cancelTouchReorder();
    this.touchPointers.clear();
    this.pan = null;
    this.lastSource = null;
    this.contentEl.empty();
    this.contentEl.removeAttribute("dir");
    this.contentEl.removeAttribute("lang");
    this.viewport = null;
    this.sceneHost = null;
    this.canvas = null;
    this.lastLayout = null;
    this.fileLabelEl = null;
    this.searchInput = null;
    this.searchStatusEl = null;
    this.directionButton = null;
    this.documentButton = null;
    this.subtreeButton = null;
    this.scaleLabel = null;
    this.rangeSelect = null;
    this.viewOptionsSummary = null;
    this.zoomOutButton = null;
    this.zoomInButton = null;
    this.fitButton = null;
    this.rearrangeButton = null;
    this.reparentButton = null;
    this.reparentModal?.close();
    this.reparentModal = null;
    this.moveStatusEl = null;
  }

  override onResize(): void {
    if (this.needsInitialFit) this.requestFrame(() => this.fitInitialView());
  }

  showFile(
    file: TFile | null,
    sourceLeaf: WorkspaceLeaf | null = null,
    pinToEntry = false,
  ): void {
    // A map opened from a pinned Outline/Current note must not silently
    // switch to another file merely because an unrelated editor gets focus.
    this.pinnedToEntry = pinToEntry;
    this.clearRefreshTimer();
    this.setFile(file, false);
    if (sourceLeaf?.view instanceof MarkdownView && sourceLeaf.view.file === file) {
      this.sourceLeaf = sourceLeaf;
    }
    void this.refreshMap();
  }

  refresh(): void {
    Object.assign(this.contentEl, uiLocaleAttributes(this.actions.getSettings().language));
    // Relabel existing controls before any asynchronous source read. Do not rebuild
    // the toolbar: that would discard focus, input selection, and pending input.
    this.updateToolbarLabels();
    this.updateToolbarState();
    this.clearRefreshTimer();
    void this.refreshMap();
  }

  private updateToolbarLabels(): void {
    const t = this.actions.getTranslate();
    if (this.searchInput != null) {
      this.searchInput.placeholder = t("headingMap.search");
      this.searchInput.setAttribute("aria-label", t("headingMap.search"));
    }
    this.viewport?.setAttribute("aria-label", t("headingMap.canvas"));
    this.viewOptionsSummary?.setText(t("headingMap.viewOptions"));
    this.documentButton?.setText(t("headingMap.scope.document"));
    if (this.rangeSelect != null) {
      this.rangeSelect.setAttribute("aria-label", t("headingMap.expandRange"));
      for (const option of Array.from(this.rangeSelect.options)) {
        const value = option.value;
        if (value === "") option.textContent = t("headingMap.expandRange");
        else if (value === "1" || value === "2" || value === "3" || value === "all") {
          option.textContent = t(`headingMap.expandRange.${value}`);
        }
      }
    }
    this.contentEl.classList.toggle("is-adjusting-structure", this.rearranging);
    if (!this.rearranging || (this.moveStatusEl != null && !this.moveStatusError && this.dragSource == null)) this.setMoveStatus();
    this.reparentButton?.setText(t("headingMap.rearrange.chooseParent"));
    if (this.rearrangeButton != null) {
      this.rearrangeButton.setText(t(this.rearranging
        ? "headingMap.rearrange.active" : "headingMap.rearrange.enable"));
      this.rearrangeButton.title = t("headingMap.rearrange.description");
      if (this.actions.getSettings().allowHeadingLevelDragReparenting) {
        this.rearrangeButton.title = t("headingMap.rearrange.reparent");
      }
      this.rearrangeButton.setAttribute("aria-pressed", String(this.rearranging));
    }
    for (const [button, key] of [
      [this.zoomOutButton, "headingMap.zoomOut"],
      [this.scaleLabel, "headingMap.actualSize"],
      [this.zoomInButton, "headingMap.zoomIn"],
      [this.fitButton, "headingMap.fit"],
    ] as const) {
      if (button == null) continue;
      button.title = t(key);
      button.setAttribute("aria-label", button.title);
    }
  }

  private buildToolbar(): void {
    const toolbar = this.contentEl.createDiv({ cls: "number-suite-heading-map-toolbar" });
    const primary = toolbar.createDiv({ cls: "number-suite-heading-map-toolbar-primary" });
    const fileButton = primary.createEl("button", { cls: "number-suite-heading-map-file" });
    fileButton.type = "button";
    fileButton.addEventListener("click", () => this.showDocument());
    this.fileLabelEl = fileButton;
    const search = primary.createEl("input", {
      cls: "number-suite-heading-map-search",
      type: "search",
    });
    search.addEventListener("input", () => {
      this.searchQuery = search.value.trim();
      this.searchIndex = 0;
      this.searchCollapsed.clear();
      this.render();
    });
    search.addEventListener("keydown", (event) => {
      // Some input methods clear isComposing before the final keydown and report only 229.
      if (event.isComposing || Reflect.get(event, "keyCode") === 229) return;
      if (event.key === "Escape" && this.searchQuery.length > 0) {
        event.preventDefault();
        search.value = "";
        this.searchQuery = "";
        this.searchIndex = 0;
        this.searchCollapsed.clear();
        this.render();
        return;
      }
      if (event.key !== "Enter") return;
      event.preventDefault();
      this.cycleSearch(event.shiftKey);
    });
    this.searchInput = search;
    this.searchStatusEl = primary.createSpan({
      cls: "number-suite-heading-map-search-status", attr: { role: "status" },
    });

    const secondary = toolbar.createDiv({ cls: "number-suite-heading-map-toolbar-secondary" });
    this.rearrangeButton = secondary.createEl("button", { cls: "number-suite-heading-map-rearrange" });
    this.rearrangeButton.type = "button";
    this.rearrangeButton.addEventListener("click", () => {
      if (this.moving || isExternalMarkdownPath(this.currentFile?.path)) return;
      this.rearranging = !this.rearranging;
      this.dragSource = null;
      this.setMoveStatus();
      this.updateToolbarLabels();
      this.render();
    });
    this.reparentButton = secondary.createEl("button", { attr: { type: "button", "aria-haspopup": "dialog" } });
    this.reparentButton.addEventListener("click", () => this.openReparentPicker());
    this.moveStatusEl = toolbar.createDiv({ cls: "number-suite-heading-map-move-status", attr: { role: "status", "aria-live": "polite" } });
    this.setMoveStatus();
    const scope = primary.createDiv({ cls: "number-suite-heading-map-scope" });
    this.documentButton = scope.createEl("button");
    this.documentButton.type = "button";
    this.documentButton.addEventListener("click", () => {
      this.showDocument();
    });
    this.subtreeButton = scope.createEl("button");
    this.subtreeButton.type = "button";
    this.subtreeButton.addEventListener("click", () => {
      if (this.selectedId == null || this.selectedId === HEADING_MAP_DOCUMENT_ID) return;
      this.scopeId = this.selectedId;
      this.needsInitialFit = true;
      this.render();
    });

    const options = secondary.createEl("details", { cls: "number-suite-heading-map-options" });
    this.viewOptionsSummary = options.createEl("summary");
    const optionsBody = options.createDiv({ cls: "number-suite-heading-map-options-body" });
    const range = optionsBody.createEl("select", { cls: "number-suite-heading-map-range" });
    this.rangeSelect = range;
    const rangePrompt = range.createEl("option");
    rangePrompt.value = "";
    for (const value of ["1", "2", "3", "all"] as const) {
      const option = range.createEl("option");
      option.value = value;
    }
    range.value = "";
    range.addEventListener("change", () => {
      const value = range.value;
      range.value = "";
      if (value === "1" || value === "2" || value === "3") this.setExpandRange(Number(value) as 1 | 2 | 3);
      else if (value === "all") this.setExpandRange("all");
    });

    this.directionButton = optionsBody.createEl("button", { cls: "number-suite-heading-map-direction" });
    this.directionButton.type = "button";
    this.directionButton.addEventListener("click", () => {
      this.layoutDirection = this.layoutDirection === "left-to-right" ? "top-to-bottom" : "left-to-right";
      this.render();
    });

    primary.insertBefore(scope, search);
    const zoom = primary.createDiv({ cls: "number-suite-heading-map-zoom" });
    const zoomOut = zoom.createEl("button");
    zoomOut.type = "button";
    setIcon(zoomOut, "minus");
    this.zoomOutButton = zoomOut;
    zoomOut.addEventListener("click", () => this.setScaleAt(this.scale / ZOOM_STEP));
    const reset = zoom.createEl("button", { cls: "number-suite-heading-map-scale" });
    reset.type = "button";
    reset.addEventListener("click", () => this.setScaleAt(1));
    this.scaleLabel = reset;
    const zoomIn = zoom.createEl("button");
    zoomIn.type = "button";
    setIcon(zoomIn, "plus");
    this.zoomInButton = zoomIn;
    zoomIn.addEventListener("click", () => this.setScaleAt(this.scale * ZOOM_STEP));
    const fit = zoom.createEl("button");
    fit.type = "button";
    setIcon(fit, "maximize-2");
    this.fitButton = fit;
    fit.addEventListener("click", () => this.fitToView());
    this.updateToolbarLabels();
    this.updateToolbarState();
  }

  private updateToolbarState(): void {
    const external = isExternalMarkdownPath(this.currentFile?.path);
    if (this.rearrangeButton != null) this.rearrangeButton.hidden = external;
    if (this.reparentButton != null) {
      this.reparentButton.hidden = external || !this.rearranging || !this.actions.getSettings().allowHeadingLevelDragReparenting;
      this.reparentButton.disabled = this.selectedId == null || this.selectedId === HEADING_MAP_DOCUMENT_ID || this.lastSource == null;
    }
    if (this.fileLabelEl != null) {
      this.fileLabelEl.setText(this.currentFile?.basename ?? this.actions.getTranslate()("headingMap.title"));
      this.fileLabelEl.title = this.currentFile?.path ?? "";
      this.fileLabelEl.setAttribute("aria-label", this.actions.getTranslate()("headingMap.backToDocument", {
        title: this.currentFile?.basename ?? "",
      }));
    }
    this.documentButton?.classList.toggle("is-active", this.scopeId == null);
    this.subtreeButton?.classList.toggle("is-active", this.scopeId != null);
    if (this.subtreeButton != null) {
      this.subtreeButton.disabled = this.selectedId == null || this.selectedId === HEADING_MAP_DOCUMENT_ID;
      const scoped = this.scopeId == null ? null : findHeadingMapNode(this.roots, this.scopeId);
      this.subtreeButton.setText(scoped?.title ?? this.actions.getTranslate()("headingMap.scope.subtree"));
      this.subtreeButton.title = scoped?.title ?? "";
    }
    if (this.scaleLabel != null) this.scaleLabel.setText(`${Math.round(this.scale * 100)}%`);
    if (this.searchStatusEl != null) {
      const result = this.searchQuery.length === 0
        ? ""
        : this.actions.getTranslate()("headingMap.searchResult", {
          current: Math.min(this.searchIndex + 1, this.searchMatches.length),
          total: this.searchMatches.length,
        });
      if (this.searchStatusEl.textContent !== result) this.searchStatusEl.setText(result);
    }
    if (this.directionButton != null) {
      const vertical = this.layoutDirection === "top-to-bottom";
      this.directionButton.empty();
      setIcon(this.directionButton, vertical ? "arrow-down" : "arrow-right");
      const label = this.actions.getTranslate()(vertical
        ? "headingMap.direction.horizontal"
        : "headingMap.direction.vertical");
      this.directionButton.setAttribute("aria-label", label);
      this.directionButton.title = label;
    }
  }

  private showDocument(): void {
    this.scopeId = null;
    this.selectedId = HEADING_MAP_DOCUMENT_ID;
    this.needsInitialFit = true;
    this.render();
  }

  private setFile(file: TFile | null, refresh = true): void {
    const markdown = file?.extension.toLowerCase() === "md" ? file : null;
    if (this.currentFile === markdown) return;
    this.clearRefreshTimer();
    this.request += 1;
    this.currentFile = markdown;
    this.sourceLeaf = null;
    this.rearranging = false;
    this.dragSource = null;
    this.cancelTouchReorder();
    this.updateToolbarLabels();
    this.identities = new HeadingMapIdentity();
    this.roots = [];
    this.lastLayout = null;
    this.collapsed.clear();
    this.searchCollapsed.clear();
    this.selectedId = null;
    this.scopeId = null;
    this.searchQuery = "";
    this.searchMatches = [];
    this.searchIndex = 0;
    this.lastSource = null;
    this.dragSource = null;
    if (this.searchInput != null) this.searchInput.value = "";
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.needsInitialFit = true;
    this.overviewInitialized = false;
    this.updateToolbarState();
    if (refresh) void this.refreshMap();
  }

  private onActiveLeafChange(leaf: WorkspaceLeaf | null): void {
    if (this.pinnedToEntry || !(leaf?.view instanceof MarkdownView)) return;
    this.clearRefreshTimer();
    this.request += 1;
    const path = leaf.view.file?.path ?? null;
    this.setFile(leaf.view.file, false);
    this.sourceLeaf = leaf;
    void this.refreshMap(isExternalMarkdownPath(path) ? undefined : displayedMarkdown(leaf.view), path);
  }

  private clearRefreshTimer(): void {
    if (this.refreshTimer == null) return;
    this.contentEl.ownerDocument.defaultView?.clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
  }

  private scheduleRefresh(source?: string): void {
    this.clearRefreshTimer();
    const request = ++this.request;
    const expectedPath = this.currentFile?.path ?? null;
    const expectedLeaf = this.sourceLeaf;
    const run = (): void => {
      this.refreshTimer = null;
      if (request !== this.request || expectedLeaf !== this.sourceLeaf
        || expectedPath !== (this.currentFile?.path ?? null)) return;
      void this.refreshMap(source, expectedPath);
    };
    const timerWindow = this.contentEl.ownerDocument.defaultView;
    if (timerWindow == null) {
      run();
      return;
    }
    this.refreshTimer = timerWindow.setTimeout(run, 120);
  }

  private async sourceForFile(file: TFile): Promise<string | null> {
    if (isExternalMarkdownPath(file.path)) {
      const view = externalMarkdownView(this.app, file.path, this.sourceLeaf);
      if (view?.file !== file) return null;
      this.sourceLeaf = view.leaf;
      return view.getViewData();
    }
    const request = this.request;
    const bound = await readBoundMarkdownSource(this.app, file, this.sourceLeaf);
    if (request === this.request && this.currentFile === file && bound.leaf != null) this.sourceLeaf = bound.leaf;
    return bound.source;
  }

  private async refreshMap(
    sourceOverride?: string,
    expectedPath: string | null = this.currentFile?.path ?? null,
  ): Promise<void> {
    if (expectedPath !== (this.currentFile?.path ?? null)) return;
    const file = this.currentFile;
    const request = this.request + 1;
    this.request = request;
    if (file == null) {
      this.renderStatus(this.actions.getTranslate()("notice.noActiveNote"));
      return;
    }
    this.contentEl.addClass("is-loading");
    try {
      const source = sourceOverride ?? await this.sourceForFile(file);
      if (request !== this.request || expectedPath !== this.currentFile?.path) return;
      if (source == null) {
        this.lastSource = null;
        this.renderStatus(this.actions.getTranslate()("headingMap.readFailed"));
        return;
      }
      this.lastSource = source;
      const overrides = parseNoteOverridesFromSource(source);
      if (overrides == null) {
        this.renderStatus(this.actions.getTranslate()("notice.invalidFrontmatter"));
        return;
      }
      const settings = this.actions.getSettings();
      const effective = resolveNoteSettings(settings, overrides);
      if (!effective.valid) {
        this.renderStatus(this.actions.getTranslate()("notice.invalidProperties"));
        return;
      }
      const numbering = toNumberingOptions(settings, effective);
      const templateSources = displayTemplateSources(settings);
      const headings = parseAtxHeadings(source);
      const displayPlan = effective.disabled ? [] : createDisplayPlan(headings, {
        showVirtualNumbers: effective.showVirtualNumbers,
        virtualNumberFormat: outlineHeadingFormat(settings),
        concealStoredNumbers: effective.concealStoredNumbers,
        storedHeadingNumberStyleScope: settings.storedHeadingNumberStyleScope,
        numbering,
        cleanupScope: effective.concealScope,
        templateSources,
        revealOnActiveLine: false,
        selections: [],
        composing: false,
      });
      this.roots = createHeadingMap(source, {
        nodeIds: this.identities.update(source, headings),
        headingDisplayPlan: displayPlan,
      });
      if (!this.overviewInitialized) {
        for (const id of headingMapOverview(this.roots)) this.collapsed.add(id);
        this.overviewInitialized = true;
      }
      const liveIds = new Set<string>([HEADING_MAP_DOCUMENT_ID]);
      const collectIds = (nodes: readonly HeadingMapNode[]): void => {
        for (const node of nodes) {
          liveIds.add(node.id);
          collectIds(node.children);
        }
      };
      collectIds(this.roots);
      for (const collection of [this.collapsed, this.searchCollapsed]) {
        for (const id of collection) if (!liveIds.has(id)) collection.delete(id);
      }
      if (this.selectedId != null && !liveIds.has(this.selectedId)) {
        this.selectedId = null;
      }
      if (this.scopeId != null && findHeadingMapNode(this.roots, this.scopeId) == null) {
        this.scopeId = null;
      }
      this.render();
    } catch (error: unknown) {
      console.error("Number Suite: failed to build heading mind map", error);
      if (request === this.request) {
        this.renderStatus(this.actions.getTranslate()("headingMap.readFailed"));
      }
    } finally {
      if (request === this.request) this.contentEl.removeClass("is-loading");
    }
  }

  private renderStatus(message: string): void {
    this.cancelTouchReorder();
    this.roots = [];
    this.selectedId = null;
    this.scopeId = null;
    this.searchMatches = [];
    this.searchIndex = 0;
    this.lastLayout = null;
    this.canvas = null;
    this.sceneHost?.empty();
    this.sceneHost?.createDiv({ cls: "number-suite-heading-map-status", text: message });
    this.updateToolbarState();
  }

  private render(): void {
    const host = this.sceneHost;
    if (host == null) return;
    this.cancelTouchReorder();
    const previousAnchor = this.lastLayout?.nodes.find(({ node }) => node.id === this.selectedId);
    const active = host.ownerDocument.activeElement;
    const focused = this.lastLayout != null && host.contains(active) ? active : null;
    const focusedId = focused?.closest<HTMLElement>("[data-node-id]")?.dataset.nodeId;
    const focusedAction = focused?.getAttribute("data-map-action");
    host.empty();
    if (this.currentFile == null) {
      host.createDiv({
        cls: "number-suite-heading-map-status",
        text: this.actions.getTranslate()("headingMap.empty"),
      });
      this.lastLayout = null;
      this.canvas = null;
      this.updateToolbarState();
      return;
    }

    const scoped = this.scopeId == null ? null : findHeadingMapNode(this.roots, this.scopeId);
    const visibleRoots: readonly HeadingMapTreeNode[] = scoped == null
      ? [createHeadingMapDocument(this.currentFile.basename, [...this.roots])] : [scoped];
    const { matches, ancestors, ordered } = this.searchState(visibleRoots);
    this.searchMatches = ordered;
    const selectedSearchIndex = this.selectedId == null ? -1 : ordered.indexOf(this.selectedId);
    if (selectedSearchIndex >= 0) this.searchIndex = selectedSearchIndex;
    else if (this.searchIndex >= ordered.length) this.searchIndex = 0;
    const effectiveCollapsed = new Set(
      [...this.collapsed].filter((id) => !ancestors.has(id)),
    );
    if (this.searchQuery.length > 0) {
      for (const id of this.searchCollapsed) effectiveCollapsed.add(id);
    }
    const touchEditing = this.rearranging && host.ownerDocument.defaultView?.matchMedia?.(TOUCH_INPUT_QUERY).matches;
    const layout = layoutHeadingMap(visibleRoots, effectiveCollapsed, this.layoutDirection,
      touchEditing ? TOUCH_REORDER_CARD_HEIGHT : HEADING_MAP_CARD_HEIGHT);
    if (this.selectedId != null && !layout.nodes.some(({ node }) => node.id === this.selectedId)) {
      // Clearing search can hide the selected match again. Keep its nearest visible ancestor
      // at the match's screen position instead of leaving the user over an empty canvas.
      const visibleIds = new Set(layout.nodes.map(({ node }) => node.id));
      const visibleAncestor = (node: HeadingMapTreeNode, ancestor: string | null): string | null => {
        const nearest = visibleIds.has(node.id) ? node.id : ancestor;
        if (node.id === this.selectedId) return nearest;
        for (const child of node.children) {
          const found = visibleAncestor(child, nearest);
          if (found != null) return found;
        }
        return null;
      };
      for (const root of visibleRoots) {
        const ancestor = visibleAncestor(root, null);
        if (ancestor != null) {
          this.selectedId = ancestor;
          break;
        }
      }
    }
    const nextAnchor = layout.nodes.find(({ node }) => node.id === this.selectedId);
    if (!this.needsInitialFit && previousAnchor != null && nextAnchor != null) {
      this.offsetX += (previousAnchor.x - nextAnchor.x) * this.scale;
      this.offsetY += (previousAnchor.y - nextAnchor.y) * this.scale;
    }
    this.lastLayout = layout;

    const canvas = host.createDiv({ cls: "number-suite-heading-map-canvas" });
    this.canvas = canvas;
    canvas.style.width = `${layout.width}px`;
    canvas.style.height = `${layout.height}px`;

    const svg = canvas.ownerDocument.createElementNS(SVG_NS, "svg");
    svg.classList.add("number-suite-heading-map-edges");
    svg.setAttribute("viewBox", `0 0 ${layout.width} ${layout.height}`);
    svg.setAttribute("width", String(layout.width));
    svg.setAttribute("height", String(layout.height));
    for (const edge of layout.edges) {
      const path = canvas.ownerDocument.createElementNS(SVG_NS, "path");
      if (this.layoutDirection === "top-to-bottom") {
        const delta = Math.max(24, (edge.toY - edge.fromY) * 0.45);
        path.setAttribute(
          "d",
          `M ${edge.fromX} ${edge.fromY} C ${edge.fromX} ${edge.fromY + delta}, ${edge.toX} ${edge.toY - delta}, ${edge.toX} ${edge.toY}`,
        );
      } else {
        const delta = Math.max(32, (edge.toX - edge.fromX) * 0.45);
        path.setAttribute(
          "d",
          `M ${edge.fromX} ${edge.fromY} C ${edge.fromX + delta} ${edge.fromY}, ${edge.toX - delta} ${edge.toY}, ${edge.toX} ${edge.toY}`,
        );
      }
      svg.appendChild(path);
    }
    canvas.appendChild(svg);

    for (const item of layout.nodes) {
      const { node } = item;
      const card = canvas.createDiv({
        cls: "number-suite-heading-map-card",
        attr: { "data-node-id": node.id },
      });
      card.style.left = `${item.x}px`;
      card.style.top = `${item.y}px`;
      card.style.width = `${HEADING_MAP_CARD_WIDTH}px`;
      card.style.height = `${layout.cardHeight}px`;
      card.classList.toggle("is-selected", node.id === this.selectedId);
      card.classList.toggle("is-match", matches.has(node.id));
      const documentRoot = node.id === HEADING_MAP_DOCUMENT_ID;
      card.classList.toggle("is-document", documentRoot);
      if (this.rearranging && !documentRoot) {
        card.draggable = true;
        card.classList.add("is-rearrangeable");
        card.addEventListener("dragstart", (event) => {
          if (this.touchReorder != null || this.moving || this.lastSource == null || this.currentFile == null) {
            event.preventDefault();
            return;
          }
          this.moveStatusError = false;
          this.setMoveStatus();
          this.dragSource = { id: node.id, line: node.line, source: this.lastSource,
            path: this.currentFile.path, file: this.currentFile };
          event.dataTransfer?.setData("text/plain", "number-suite-heading");
          if (event.dataTransfer != null) event.dataTransfer.effectAllowed = "move";
        });
        card.addEventListener("dragover", (event) => this.previewMove(event, node, card));
        card.addEventListener("dragleave", (event) => {
          const related = event.relatedTarget as Node | null;
          if (related != null && card.contains(related)) return;
          this.clearDropIndicators();
        });
        card.addEventListener("drop", (event) => {
          const drag = this.dragSource;
          const placement = this.dropPlacement(event, card);
          this.clearDropIndicators();
          if (drag == null) return;
          event.preventDefault();
          event.stopPropagation();
          const valid = this.validateDrop(drag, node, placement);
          this.dragSource = null;
          if (!valid) return;
          void this.applyMove(drag, node.line, placement, true);
        });
        card.addEventListener("dragend", () => {
          const cancelled = this.dragSource != null;
          this.dragSource = null;
          this.clearDropIndicators();
          if (cancelled || !this.moveStatusError) this.setMoveStatus();
        });
      }

      if (this.rearranging && documentRoot) {
        card.addEventListener("dragover", (event) => this.previewMove(event, node, card));
        card.addEventListener("drop", (event) => {
          if (this.dragSource == null) return;
          event.preventDefault();
          event.stopPropagation();
          this.dragSource = null;
          this.clearDropIndicators();
          this.setMoveStatus("headingMap.rearrange.invalid", true);
        });
      }
      const number = card.createEl("button", { cls: "number-suite-heading-map-number" });
      number.type = "button";
      number.dataset.mapAction = "number";
      if (documentRoot) setIcon(number, "file-text");
      else number.setText(node.numberLabel ?? `H${node.level}`);
      number.classList.toggle("is-level", !documentRoot && node.numberLabel == null);
      const t = this.actions.getTranslate();
      if (node.numberKind != null && node.numberLabel != null) {
        number.classList.add(`is-${node.numberKind}`);
        const hint = headingNumberHint(node.numberKind, t);
        number.title = hint;
        number.setAttribute("aria-label", headingNumberAccessibleLabel(node.numberLabel, hint));
      } else {
        number.title = documentRoot ? this.currentFile.path : `H${node.level}`;
        number.setAttribute("aria-label", number.title);
      }
      number.addEventListener("click", () => this.setSelection(node.id));
      number.addEventListener("focus", () => this.revealNode(node.id));
      if (node.storedNumber != null) {
        const { label, kind } = node.storedNumber;
        const saved = card.createSpan({
          cls: `number-suite-heading-map-stored-number is-${kind}`,
          text: label,
        });
        identifyHeadingNumberPill(saved, label, headingNumberHint(kind, t));
      }

      const body = card.createEl("button", { cls: "number-suite-heading-map-body" });
      body.type = "button";
      body.dataset.mapAction = "body";
      body.setText(node.title || this.actions.getTranslate()("headingMap.untitled"));
      body.title = node.title || this.actions.getTranslate()("headingMap.untitled");
      body.addEventListener("click", () => this.setSelection(node.id));
      body.addEventListener("focus", () => this.revealNode(node.id));
      body.addEventListener("dblclick", () => void this.navigate(node));
      body.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.repeat) return;
        event.preventDefault();
        void this.navigate(node);
      });

      if (this.rearranging && !documentRoot) {
        const controls = card.createDiv({ cls: "number-suite-heading-map-order-controls" });
        for (const direction of ["up", "down"] as const) {
          const neighbor = adjacentHeadingMapSibling(this.roots, node.id, direction);
          const label = this.actions.getTranslate()(direction === "up"
            ? "headingMap.rearrange.up" : "headingMap.rearrange.down");
          const button = controls.createEl("button", {
            cls: "number-suite-heading-map-order-action",
            attr: { type: "button", "data-map-action": direction, "aria-label": label, title: label },
          });
          setIcon(button, direction === "up" ? "chevron-up" : "chevron-down");
          button.disabled = neighbor == null || this.lastSource == null || this.moving;
          button.addEventListener("focus", () => this.revealNode(node.id));
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            const source = this.lastSource;
            const file = this.currentFile;
            const path = file?.path;
            const sibling = adjacentHeadingMapSibling(this.roots, node.id, direction);
            if (!this.rearranging || this.moving || source == null || file == null || path == null || sibling == null) return;
            const placement = direction === "up" ? "before" : "after";
            if (!this.checkMove(source, node.line, sibling.line, placement)) return;
            this.setSelection(node.id);
            void this.applyMove({ id: node.id, line: node.line, source, path, file }, sibling.line, placement);
          });
        }
      }

      const childCount = node.children.length;
      if (childCount === 0) continue;
      const handle = card.createEl("button", {
        cls: "number-suite-heading-map-children",
        text: String(childCount),
        attr: { "data-node-control": node.id, "data-map-action": "children" },
      });
      handle.type = "button";
      handle.addEventListener("focus", () => this.revealNode(node.id));
      handle.disabled = childCount === 0;
      if (childCount > 0) {
        const collapsed = effectiveCollapsed.has(node.id);
        setIcon(handle.createSpan({ cls: "number-suite-heading-map-expand-icon" }), collapsed ? "chevron-right" : "chevron-down");
        handle.classList.toggle("is-collapsed", collapsed);
        handle.setAttribute("aria-expanded", String(!collapsed));
        handle.setAttribute("aria-label", this.actions.getTranslate()(
          collapsed ? "headingMap.expand" : "headingMap.collapse",
          { count: childCount },
        ));
        handle.title = handle.getAttribute("aria-label") ?? "";
        handle.addEventListener("click", () => {
          this.setSelection(node.id);
          const collection = this.searchQuery.length > 0 && ancestors.has(node.id)
            ? this.searchCollapsed : this.collapsed;
          if (collapsed) collection.delete(node.id);
          else collection.add(node.id);
          this.render();
        });
      }
    }

    this.applyScale();
    if (focusedId != null && focusedAction != null) {
      const card = canvas.querySelector<HTMLElement>(`[data-node-id="${CSS.escape(focusedId)}"]`);
      const control = card?.querySelector<HTMLButtonElement>(`[data-map-action="${CSS.escape(focusedAction)}"]`);
      const target = control != null && !control.disabled
        ? control : card?.querySelector<HTMLButtonElement>("[data-map-action=body]") ?? this.viewport;
      target?.focus({ preventScroll: true });
    }
    this.updateToolbarState();
    if (this.needsInitialFit) {
      this.requestFrame(() => this.fitInitialView());
    }
  }

  private openReparentPicker(): void {
    const file = this.currentFile;
    const source = this.lastSource;
    const selected = this.selectedId == null ? null : findHeadingMapNode(this.roots, this.selectedId);
    if (!this.rearranging || !this.actions.getSettings().allowHeadingLevelDragReparenting
      || this.moving || file == null || source == null || selected == null || isExternalMarkdownPath(file.path)) return;
    const targets: HeadingMapNode[] = [];
    const collect = (nodes: readonly HeadingMapNode[]): void => {
      for (const node of nodes) {
        if (node.id === selected.id) continue;
        targets.push(node);
        collect(node.children);
      }
    };
    collect(this.roots);
    const drag = { id: selected.id, line: selected.line, source, path: file.path, file };
    const canMove = (target: HeadingMapNode, placement: HeadingMovePlacement): boolean => {
      const preview = assessHeadingMove(source, selected.line, target.line, placement, true);
      return preview !== null && preview !== "unchanged";
    };
    this.reparentModal?.close();
    this.reparentModal = new HeadingReparentModal(this.app, this.actions.getTranslate(), selected, targets, canMove,
      (target, placement) => { void this.applyMove(drag, target.line, placement, true); });
    this.reparentModal.open();
  }

  private dropPlacement(event: MouseEvent, card: HTMLElement): HeadingMovePlacement {
    const bounds = card.getBoundingClientRect();
    const ratio = this.layoutDirection === "top-to-bottom"
      ? (event.clientX - bounds.left) / bounds.width
      : (event.clientY - bounds.top) / bounds.height;
    if (this.actions.getSettings().allowHeadingLevelDragReparenting && ratio > 0.3 && ratio < 0.7) return "inside";
    return ratio < 0.5 ? "before" : "after";
  }

  private setMoveStatus(key?: Parameters<Translate>[0], error = false, values?: Readonly<Record<string, string | number>>): void {
    this.moveStatusError = error;
    const hint = this.actions.getSettings().allowHeadingLevelDragReparenting
      ? "headingMap.rearrange.reparent" : "headingMap.rearrange.hint";
    const text = !this.rearranging ? "" : this.actions.getTranslate()(key ?? hint, values);
    if (this.moveStatusEl?.textContent !== text) this.moveStatusEl?.setText(text);
    this.moveStatusEl?.classList.toggle("is-error", error);
    if (this.moveStatusEl != null) this.moveStatusEl.hidden = !this.rearranging;
  }

  private clearDropIndicators(): void {
    this.canvas?.querySelectorAll(".is-drop-before, .is-drop-after, .is-drop-inside, .is-drop-invalid").forEach((element) => {
      element.classList.remove("is-drop-before", "is-drop-after", "is-drop-inside", "is-drop-invalid");
    });
  }

  private validateDrop(
    drag: SectionDrag,
    target: HeadingMapTreeNode,
    placement: HeadingMovePlacement,
  ): boolean {
    if (this.lastSource !== drag.source || this.currentFile !== drag.file || this.currentFile.path !== drag.path) {
      this.setMoveStatus("headingMap.rearrange.stale", true);
      return false;
    }
    if (target.line < 0 || target.id === drag.id) {
      this.setMoveStatus("headingMap.rearrange.invalid", true);
      return false;
    }
    const allowReparenting = this.actions.getSettings().allowHeadingLevelDragReparenting;
    if (!allowReparenting) {
      const source = findHeadingMapNode(this.roots, drag.id);
      const parentOf = (id: string, nodes: readonly HeadingMapNode[], parent = ""): string | null => {
        for (const node of nodes) {
          if (node.id === id) return parent;
          const found = parentOf(id, node.children, node.id);
          if (found != null) return found;
        }
        return null;
      };
      if (source == null || source.level !== target.level
        || parentOf(source.id, this.roots) !== parentOf(target.id, this.roots)) {
        this.setMoveStatus("headingMap.rearrange.invalid", true);
        return false;
      }
    }
    return this.checkMove(drag.source, drag.line, target.line, placement, allowReparenting);
  }

  private checkMove(
    source: string, line: number, target: number, placement: HeadingMovePlacement, allowReparenting = false,
  ): boolean {
    const move = assessHeadingMove(source, line, target, placement, allowReparenting);
    if (move === null) this.setMoveStatus("headingMap.rearrange.boundary", true);
    else if (move === "unchanged") this.setMoveStatus();
    return move !== null && move !== "unchanged";
  }

  private previewMove(event: DragEvent, target: HeadingMapTreeNode, card: HTMLElement): void {
    const drag = this.dragSource;
    this.clearDropIndicators();
    if (drag == null || this.moving) return;
    event.preventDefault(); // Receive invalid drops too, to explain the refusal locally.
    if (event.dataTransfer != null) event.dataTransfer.dropEffect = "move";
    this.showMoveTarget(drag, target, card, this.dropPlacement(event, card));
  }

  private showMoveTarget(
    drag: SectionDrag,
    target: HeadingMapTreeNode,
    card: HTMLElement,
    placement: HeadingMovePlacement,
  ): void {
    if (!this.validateDrop(drag, target, placement)) {
      if (this.moveStatusError) card.classList.add("is-drop-invalid");
      return;
    }
    card.classList.add(`is-drop-${placement}`);
    card.dataset.dropAxis = this.layoutDirection === "top-to-bottom" ? "horizontal" : "vertical";
    this.setMoveStatus(`headingMap.rearrange.${placement}`, false, { title: target.title });
  }

  private async applyMove(
    drag: SectionDrag,
    targetLine: number,
    placement: HeadingMovePlacement,
    mayReparent = false,
  ): Promise<void> {
    if (this.moving || !this.rearranging || isExternalMarkdownPath(drag.path)) return;
    if (this.lastSource !== drag.source
      || this.currentFile !== drag.file || this.currentFile.path !== drag.path
      || this.app.vault.getAbstractFileByPath(drag.path) !== drag.file) {
      this.setMoveStatus("headingMap.rearrange.stale", true);
      return;
    }
    this.moving = true;
    try {
      const file = this.currentFile;
      if (file == null) return;
      const bound = await readBoundMarkdownSource(this.app, file, this.sourceLeaf);
      if (!(bound.leaf?.view instanceof MarkdownView) || bound.leaf.view.getMode() !== "source") {
        this.setMoveStatus("headingMap.rearrange.noEditor", true);
        return;
      }
      if (this.currentFile !== file || file !== drag.file || file.path !== drag.path
        || this.app.vault.getAbstractFileByPath(drag.path) !== file
        || this.lastSource !== drag.source || bound.source !== drag.source
        || !(bound.leaf?.view instanceof MarkdownView) || bound.leaf.view.file !== file) {
        this.setMoveStatus("headingMap.rearrange.stale", true);
        return;
      }
      const editor = bound.leaf.view.editor;
      const current = editor.getValue();
      if (current !== drag.source || bound.leaf.view.file !== file
        || this.currentFile !== file || this.app.vault.getAbstractFileByPath(drag.path) !== file) {
        this.setMoveStatus("headingMap.rearrange.stale", true);
        return;
      }
      if (!this.rearranging) return;
      const allowReparenting = mayReparent && this.actions.getSettings().allowHeadingLevelDragReparenting;
      if (placement === "inside" && !allowReparenting) return;
      const plan = assessHeadingMove(current, drag.line, targetLine, placement, allowReparenting);
      if (plan == null || plan === "unchanged" || plan.expectedSource !== current
        || current.slice(plan.from, plan.to) !== plan.original) return;
      // Single bounded Obsidian editor transaction = one native undo step.
      editor.transaction({ changes: [{
        from: editor.offsetToPos(plan.from),
        to: editor.offsetToPos(plan.to),
        text: plan.replacement,
      }] });
      this.identities.applyMove(plan.resultSource, plan.nextHeadingLines);
      this.setMoveStatus();
      this.sourceLeaf = bound.leaf;
      this.scheduleRefresh();
    } catch (error: unknown) {
      console.error("Number Suite: could not move mind-map section", error);
      this.setMoveStatus("headingMap.rearrange.stale", true);
    } finally {
      this.moving = false;
    }
  }

  private searchState(roots: readonly HeadingMapTreeNode[]): {
    matches: Set<string>;
    ancestors: Set<string>;
    ordered: string[];
  } {
    const matches = new Set<string>();
    const ancestors = new Set<string>();
    const ordered: string[] = [];
    const query = this.searchQuery.toLocaleLowerCase();
    if (query.length === 0) return { matches, ancestors, ordered };

    const visit = (node: HeadingMapTreeNode, path: readonly string[]): void => {
      const searchable = `${node.numberLabel ?? ""} ${node.title}`.toLocaleLowerCase();
      const stored = node.storedNumber;
      if (searchable.includes(query)
        || (stored != null && `${stored.label} ${node.title}`.toLocaleLowerCase().includes(query))) {
        matches.add(node.id);
        ordered.push(node.id);
        for (const id of path) ancestors.add(id);
      }
      for (const child of node.children) visit(child, [...path, node.id]);
    };
    for (const root of roots) visit(root, []);
    return { matches, ancestors, ordered };
  }

  private cycleSearch(backward: boolean): void {
    this.searchCollapsed.clear();
    this.render();
    if (this.searchMatches.length === 0) return;
    const current = this.selectedId == null ? -1 : this.searchMatches.indexOf(this.selectedId);
    const next = current < 0
      ? backward ? this.searchMatches.length - 1 : 0
      : (current + (backward ? -1 : 1) + this.searchMatches.length) % this.searchMatches.length;
    this.searchIndex = next;
    const id = this.searchMatches[next];
    if (id == null) return;
    this.setSelection(id);
    this.centerNode(id);
    this.updateToolbarState();
  }

  private setExpandRange(range: HeadingMapExpandRange): void {
    const scoped = this.scopeId == null ? null : findHeadingMapNode(this.roots, this.scopeId);
    const roots = scoped == null ? this.roots : [scoped];
    const next = headingMapCollapsedForRange(roots, range);
    this.collapsed.clear();
    for (const id of next) this.collapsed.add(id);
    this.searchCollapsed.clear();
    this.render();
  }

  private setSelection(id: string): void {
    this.selectedId = id;
    const cards = this.sceneHost?.querySelectorAll<HTMLElement>("[data-node-id]") ?? [];
    for (const card of cards) {
      card.classList.toggle("is-selected", card.dataset.nodeId === id);
    }
    this.updateToolbarState();
  }

  private centerNode(id: string): void {
    const viewport = this.viewport;
    const layout = this.lastLayout;
    if (viewport == null || layout == null) return;
    const item = layout.nodes.find(({ node }) => node.id === id);
    if (item == null) return;
    const centerX = (item.x + HEADING_MAP_CARD_WIDTH / 2) * this.scale;
    const centerY = (item.y + layout.cardHeight / 2) * this.scale;
    this.offsetX = viewport.clientWidth / 2 - centerX;
    this.offsetY = viewport.clientHeight / 2 - centerY;
    this.applyScale();
  }

  private revealNode(id: string): void {
    const viewport = this.viewport;
    const layout = this.lastLayout;
    const item = layout?.nodes.find(({ node }) => node.id === id);
    if (viewport == null || layout == null || item == null) return;
    const left = item.x * this.scale + this.offsetX;
    const top = item.y * this.scale + this.offsetY;
    if (left < 0 || top < 0 || left + HEADING_MAP_CARD_WIDTH * this.scale > viewport.clientWidth
      || top + layout.cardHeight * this.scale > viewport.clientHeight) this.centerNode(id);
  }

  private async navigate(node: HeadingMapTreeNode): Promise<void> {
    const file = this.currentFile;
    if (file == null) return;
    const external = isExternalMarkdownPath(file.path);
    if (external) {
      const view = externalMarkdownView(this.app, file.path, this.sourceLeaf);
      if (view?.file !== file || view.getViewData() !== this.lastSource) {
        await this.refreshMap();
        return;
      }
    }
    await navigateToLine(this.app, file, node.line, this.sourceLeaf, { existingOnly: external });
  }

  private setScaleAt(next: number, pointerX?: number, pointerY?: number): void {
    const viewport = this.viewport;
    if (viewport == null || this.lastLayout == null) return;
    const x = pointerX ?? viewport.clientWidth / 2;
    const y = pointerY ?? viewport.clientHeight / 2;
    const state = zoomHeadingMapViewport(
      { scale: this.scale, offsetX: this.offsetX, offsetY: this.offsetY },
      next,
      x,
      y,
      MIN_SCALE,
      MAX_SCALE,
    );
    this.scale = state.scale;
    this.offsetX = state.offsetX;
    this.offsetY = state.offsetY;
    this.applyScale();
  }

  private applyScale(): void {
    const host = this.sceneHost;
    const canvas = this.canvas;
    const layout = this.lastLayout;
    if (host == null || canvas == null || layout == null) return;
    canvas.style.transform = `translate(${this.offsetX}px, ${this.offsetY}px) scale(${this.scale})`;
    this.updateToolbarState();
  }

  private fitInitialView(): void {
    if (this.needsInitialFit && this.fitToView(true)) this.needsInitialFit = false;
  }

  private fitToView(readable = false): boolean {
    const viewport = this.viewport;
    const layout = this.lastLayout;
    // A background tab can render a new file before it has measurable dimensions.
    // Keep the initial fit pending until the host reveals/resizes the view.
    if (viewport == null || layout == null || layout.width === 0 || layout.height === 0
      || viewport.clientWidth <= 0 || viewport.clientHeight <= 0) return false;
    const availableWidth = Math.max(1, viewport.clientWidth - 32);
    const availableHeight = Math.max(1, viewport.clientHeight - 32);
    this.scale = Math.min(
      1,
      MAX_SCALE,
      Math.max(readable ? 1 : MIN_SCALE, Math.min(availableWidth / layout.width, availableHeight / layout.height)),
    );
    this.offsetX = (viewport.clientWidth - layout.width * this.scale) / 2;
    this.offsetY = (viewport.clientHeight - layout.height * this.scale) / 2;
    if (readable && (layout.width * this.scale > availableWidth || layout.height * this.scale > availableHeight)) {
      const root = layout.nodes.find(({ node }) => node.id === (this.scopeId ?? HEADING_MAP_DOCUMENT_ID));
      if (root != null) {
        this.offsetX = 24 - root.x * this.scale;
        this.offsetY = viewport.clientHeight / 2 - (root.y + layout.cardHeight / 2) * this.scale;
      }
    }
    this.applyScale();
    return true;
  }

  private onViewportKeyDown(event: KeyboardEvent): void {
    if (event.target !== this.viewport || event.repeat) return;
    if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      this.setScaleAt(this.scale * ZOOM_STEP);
    } else if (event.key === "-") {
      event.preventDefault();
      this.setScaleAt(this.scale / ZOOM_STEP);
    } else if (event.key === "0") {
      event.preventDefault();
      this.fitToView();
    }
  }

  private onWheel(event: WheelEvent): void {
    const viewport = this.viewport;
    if (viewport == null) return;
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) {
      if (event.deltaY === 0) return;
      const bounds = viewport.getBoundingClientRect();
      this.setScaleAt(this.scale * (event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP),
        event.clientX - bounds.left, event.clientY - bounds.top);
    } else {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
      this.offsetX -= (event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX) * unit;
      this.offsetY -= (event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY) * unit;
      this.applyScale();
    }
  }

  private beginPan(event: PointerEvent): void {
    const viewport = this.viewport;
    const ElementType = this.contentEl.ownerDocument.defaultView?.Element;
    const target = ElementType != null && event.target instanceof ElementType ? event.target : null;
    if (viewport == null || event.button !== 0) return;
    const card = target?.closest<HTMLElement>(".number-suite-heading-map-card");
    if (event.pointerType === "touch") {
      this.touchPointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (this.touchPointers.size > 1) {
        this.cancelTouchReorder();
        this.pan = null;
        viewport.addClass("is-panning");
        return;
      }
      if (card != null) {
        this.beginTouchReorder(event, card, target?.closest("button"));
        return;
      }
    } else if (this.pan != null) {
      return;
    }
    if (card != null || target?.closest(".number-suite-heading-map-toolbar") != null) return;
    this.pan = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      offsetX: this.offsetX,
      offsetY: this.offsetY,
    };
    viewport.setPointerCapture(event.pointerId);
    viewport.addClass("is-panning");
  }

  private movePan(event: PointerEvent): void {
    const viewport = this.viewport;
    if (viewport == null) return;
    const touch = this.touchPointers.get(event.pointerId);
    if (touch != null) {
      const before = touchGesture(this.touchPointers.values());
      touch.x = event.clientX;
      touch.y = event.clientY;
      const after = touchGesture(this.touchPointers.values());
      if (before != null && after != null && before.distance > 0) {
        this.offsetX += after.centerX - before.centerX;
        this.offsetY += after.centerY - before.centerY;
        const bounds = viewport.getBoundingClientRect();
        this.setScaleAt(
          this.scale * after.distance / before.distance,
          after.centerX - bounds.left,
          after.centerY - bounds.top,
        );
        return;
      }
      if (this.moveTouchReorder(event, viewport)) return;
    }
    const pan = this.pan;
    if (pan == null || pan.pointerId !== event.pointerId) return;
    this.offsetX = pan.offsetX + event.clientX - pan.x;
    this.offsetY = pan.offsetY + event.clientY - pan.y;
    this.applyScale();
  }

  private endPan(event: PointerEvent): void {
    const viewport = this.viewport;
    if (viewport == null) return;
    this.finishTouchReorder(event);
    this.touchPointers.delete(event.pointerId);
    if (this.pan?.pointerId === event.pointerId) this.pan = null;
    if (viewport.hasPointerCapture(event.pointerId)) viewport.releasePointerCapture(event.pointerId);
    const remaining = this.touchPointers.entries().next().value;
    if (remaining != null && this.touchPointers.size === 1) {
      this.pan = {
        pointerId: remaining[0],
        x: remaining[1].x,
        y: remaining[1].y,
        offsetX: this.offsetX,
        offsetY: this.offsetY,
      };
    }
    if (this.pan == null && this.touchPointers.size === 0) viewport.removeClass("is-panning");
  }

  private beginTouchReorder(event: PointerEvent, card: HTMLElement, control: Element | null | undefined): void {
    const source = this.lastSource;
    const file = this.currentFile;
    if (!this.rearranging || this.moving || source == null || file == null
      || !card.classList.contains("is-rearrangeable")
      || control?.matches(".number-suite-heading-map-order-action, .number-suite-heading-map-children")) return;
    const node = findHeadingMapNode(this.roots, card.dataset.nodeId ?? "");
    if (node == null) return;
    this.touchReorder = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      drag: { id: node.id, line: node.line, source, path: file.path, file },
      active: false,
    };
  }

  private moveTouchReorder(event: PointerEvent, viewport: HTMLElement): boolean {
    const touch = this.touchReorder;
    if (touch?.pointerId !== event.pointerId) return false;
    if (!touch.active) {
      if (Math.hypot(event.clientX - touch.start.x, event.clientY - touch.start.y) < TOUCH_REORDER_THRESHOLD) return false;
      touch.active = true;
      // Keep the drag inside this viewport and route the completed gesture away
      // from the card's ordinary click actions.
      viewport.setPointerCapture(event.pointerId);
    }
    event.preventDefault();
    this.clearDropIndicators();
    const hit = this.touchMoveTarget(event);
    if (hit == null) this.setMoveStatus();
    else this.showMoveTarget(touch.drag, hit.node, hit.card, hit.placement);
    return true;
  }

  private finishTouchReorder(event: PointerEvent): void {
    const touch = this.touchReorder;
    if (touch?.pointerId !== event.pointerId) return;
    this.cancelTouchReorder();
    if (!touch.active || event.type !== "pointerup") return;
    event.preventDefault();
    const hit = this.touchMoveTarget(event);
    if (hit != null && this.validateDrop(touch.drag, hit.node, hit.placement)) {
      void this.applyMove(touch.drag, hit.node.line, hit.placement, true);
    }
  }

  private touchMoveTarget(event: PointerEvent): {
    card: HTMLElement;
    node: HeadingMapTreeNode;
    placement: HeadingMovePlacement;
  } | null {
    const card = this.contentEl.ownerDocument.elementFromPoint(event.clientX, event.clientY)
      ?.closest<HTMLElement>(".number-suite-heading-map-card");
    if (card == null || !this.canvas?.contains(card)) return null;
    const node = this.lastLayout?.nodes.find((item) => item.node.id === card.dataset.nodeId)?.node;
    return node == null ? null : { card, node, placement: this.dropPlacement(event, card) };
  }

  private cancelTouchReorder(): void {
    const active = this.touchReorder?.active;
    this.touchReorder = null;
    if (active) {
      this.clearDropIndicators();
      this.setMoveStatus();
    }
  }

  private requestFrame(callback: () => void): void {
    const view = this.contentEl.ownerDocument.defaultView;
    if (view == null) callback();
    else view.requestAnimationFrame(callback);
  }
}

function touchGesture(points: Iterable<TouchPoint>): {
  readonly centerX: number;
  readonly centerY: number;
  readonly distance: number;
} | null {
  const [first, second] = [...points];
  if (first == null || second == null) return null;
  return {
    centerX: (first.x + second.x) / 2,
    centerY: (first.y + second.y) / 2,
    distance: Math.hypot(second.x - first.x, second.y - first.y),
  };
}


class HeadingReparentModal extends Modal {
  constructor(
    app: App,
    private readonly t: Translate,
    private readonly source: HeadingMapNode,
    private readonly targets: readonly HeadingMapNode[],
    private readonly canMove: (target: HeadingMapNode, placement: HeadingMovePlacement) => boolean,
    private readonly move: (target: HeadingMapNode, placement: HeadingMovePlacement) => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    const t = this.t;
    applyModalDirection(this.modalEl, t);
    this.setTitle(t("headingMap.rearrange.chooseParent"));
    this.contentEl.createEl("p", { text: t("headingMap.rearrange.movingSection", { title: this.headingTitle(this.source) }) });
    const label = this.contentEl.createEl("label", { cls: "number-suite-heading-reparent-target", text: t("headingMap.rearrange.targetHeading") });
    const select = label.createEl("select");
    select.createEl("option", { text: "—", attr: { value: "" } });
    for (const target of this.targets) {
      const location = t("preview.line", { line: target.line + 1, level: target.level });
      select.createEl("option", { text: `${this.headingTitle(target)} · ${location}`, attr: { value: String(target.line) } });
    }
    const actions = this.contentEl.createDiv({ cls: "modal-button-container number-suite-heading-reparent-actions" });
    const cancel = actions.createEl("button", { type: "button", text: t("preview.cancel") });
    cancel.addEventListener("click", () => this.close());
    const selectedTarget = () => this.targets.find((target) => String(target.line) === select.value);
    for (const placement of ["before", "inside", "after"] as const) {
      const button = actions.createEl("button", { type: "button" });
      const update = () => {
        const target = selectedTarget();
        button.hidden = target == null;
        button.disabled = target == null || !this.canMove(target, placement);
        if (target != null) button.setText(t(`headingMap.rearrange.${placement}`, { title: this.headingTitle(target) }));
      };
      select.addEventListener("change", update);
      update();
      button.addEventListener("click", () => {
        const target = selectedTarget();
        if (target == null || button.disabled) return;
        this.close();
        this.move(target, placement);
      });
    }
    select.focus();
  }

  override onClose(): void { this.contentEl.empty(); }

  private headingTitle(node: HeadingMapNode): string {
    return node.title || this.t("headingMap.untitled");
  }
}
