import { headingNumberAccessibleLabel, headingNumberHint, identifyHeadingNumberPill } from "./virtual-numeral";
import {
  ItemView,
  MarkdownView,
  Modal,
  TFile,
  setIcon,
  type WorkspaceLeaf,
} from "obsidian";

import { HeadingMoveModal } from "./heading-move-modal";
import { navigateToLine } from "../adapters/navigate-to-line";
import {
  bindSectionEditor, commitSectionMove, displayedMarkdown, externalMarkdownView, isExternalMarkdownPath,
  markdownSourceLeaf, readBoundMarkdownSource, type SectionEditorBinding,
} from "../adapters/markdown-source-binding";
import { projectHeadingDisplay } from "../application/display-plan";
import { createSemanticSnapshot, type SemanticSnapshotProvider } from "../application/semantic-snapshot";
import { HeadingMapIdentity } from "../application/heading-map-identity";
import { assessHeadingMove, type HeadingMovePlacement } from "../application/heading-map-reorder";
import { headingMapCollapsedForRange, type HeadingMapExpandRange } from "../application/heading-map-state";
import { zoomHeadingMapViewport } from "../application/heading-map-viewport";
import {
  findHeadingMapNode,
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

export const NUMBER_SUITE_HEADING_MAP_VIEW = "number-suite-heading-map";

export interface HeadingMapViewActions {
  readonly getSettings: () => NumberSuiteSettings;
  readonly getTranslate: () => Translate;
  readonly getSnapshot?: SemanticSnapshotProvider;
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

type DropAssessment = "ready" | "unchanged" | "invalid" | "boundary";
type SiblingDirection = "up" | "down";

interface SectionDrag {
  readonly binding: SectionEditorBinding | null;
  preview?: {
    readonly target: HeadingMapTreeNode;
    readonly placement: HeadingMovePlacement;
    readonly allowReparenting: boolean;
    readonly assessment: DropAssessment;
  };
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

function revealOffset(start: number, end: number, visibleStart: number, visibleEnd: number): number {
  if (end - start > visibleEnd - visibleStart) return (visibleStart + visibleEnd - start - end) / 2;
  if (start < visibleStart) return visibleStart - start;
  return Math.min(0, visibleEnd - end);
}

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
  private searchIndex = -1;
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
  private dropMarker: HTMLElement | null = null;
  private readonly cardNodes = new WeakMap<HTMLElement, HeadingMapTreeNode>();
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
  private searchNavigation: HTMLElement | null = null;
  private previousMatchButton: HTMLButtonElement | null = null;
  private nextMatchButton: HTMLButtonElement | null = null;
  private siblingActions: HTMLElement | null = null;
  private moveUpButton: HTMLButtonElement | null = null;
  private moveDownButton: HTMLButtonElement | null = null;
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
    this.clearDropIndicators();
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
    this.searchNavigation = null;
    this.previousMatchButton = null;
    this.nextMatchButton = null;
    this.siblingActions = null;
    this.moveUpButton = null;
    this.moveDownButton = null;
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
    const active = this.contentEl.ownerDocument.activeElement?.closest<HTMLElement>("button, input, summary, select");
    const focusedControl = active != null && this.contentEl.contains(active) ? active : null;
    if (!this.needsInitialFit && focusedControl == null) return;
    this.requestFrame(() => {
      this.fitInitialView();
      if (focusedControl == null || !this.contentEl.contains(focusedControl)
        || focusedControl.ownerDocument.activeElement !== focusedControl) return;
      if (this.canvas?.contains(focusedControl)) {
        this.revealControl(focusedControl);
        return;
      }
      const toolbar = focusedControl.closest<HTMLElement>(".number-suite-heading-map-toolbar");
      if (toolbar == null) return;
      const visible = toolbar.getBoundingClientRect();
      if (visible.height === 0) return;
      const bounds = focusedControl.getBoundingClientRect();
      toolbar.scrollTop -= revealOffset(bounds.top, bounds.bottom, visible.top, visible.bottom);
    });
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
      [this.previousMatchButton, "headingMap.searchPrevious"],
      [this.nextMatchButton, "headingMap.searchNext"],
      [this.moveUpButton, "headingMap.rearrange.up"],
      [this.moveDownButton, "headingMap.rearrange.down"],
      [this.zoomOutButton, "headingMap.zoomOut"],
      [this.zoomInButton, "headingMap.zoomIn"],
      [this.fitButton, "headingMap.fit"],
    ] as const) {
      if (button == null) continue;
      button.title = t(key);
      button.setAttribute("aria-label", button.title);
    }
  }

  private buildToolbar(): void {
    const controls = this.contentEl.createDiv({ cls: "number-suite-heading-map-controls" });
    const toolbar = controls.createDiv({ cls: "number-suite-heading-map-toolbar" });
    const primary = toolbar.createDiv({ cls: "number-suite-heading-map-toolbar-primary" });
    const fileButton = primary.createEl("button", { cls: "number-suite-heading-map-file" });
    fileButton.type = "button";
    fileButton.addEventListener("click", () => this.showDocument());
    this.fileLabelEl = fileButton;
    const searchGroup = primary.createDiv({ cls: "number-suite-heading-map-search-group" });
    const search = searchGroup.createEl("input", {
      cls: "number-suite-heading-map-search",
      type: "search",
    });
    search.addEventListener("input", () => {
      this.searchQuery = search.value.trim();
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
        this.searchCollapsed.clear();
        this.render();
        return;
      }
      if (event.key !== "Enter") return;
      event.preventDefault();
      this.cycleSearch(event.shiftKey);
    });
    this.searchInput = search;
    this.searchStatusEl = searchGroup.createSpan({
      cls: "number-suite-heading-map-search-status", attr: { role: "status", "aria-atomic": "true" },
    });
    const navigation = searchGroup.createDiv({ cls: "number-suite-heading-map-search-navigation" });
    this.searchNavigation = navigation;
    const previous = navigation.createEl("button", { type: "button" });
    this.previousMatchButton = previous;
    setIcon(previous, "chevron-up");
    previous.addEventListener("click", () => this.cycleSearch(true));
    const next = navigation.createEl("button", { type: "button" });
    this.nextMatchButton = next;
    setIcon(next, "chevron-down");
    next.addEventListener("click", () => this.cycleSearch(false));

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
    const siblingActions = secondary.createDiv({ cls: "number-suite-heading-map-sibling-actions" });
    this.siblingActions = siblingActions;
    for (const direction of ["up", "down"] as const) {
      const button = siblingActions.createEl("button", { type: "button" });
      if (direction === "up") this.moveUpButton = button;
      else this.moveDownButton = button;
      setIcon(button, direction === "up" ? "arrow-up" : "arrow-down");
      button.addEventListener("click", () => {
        const node = this.selectedHeading();
        if (node != null) this.moveAmongSiblings(node, direction);
      });
    }
    this.reparentButton = secondary.createEl("button", { attr: { type: "button", "aria-haspopup": "dialog" } });
    this.reparentButton.addEventListener("click", () => this.openReparentPicker());
    this.moveStatusEl = controls.createDiv({ cls: "number-suite-heading-map-move-status", attr: { role: "status", "aria-live": "polite" } });
    this.setMoveStatus();
    const scope = primary.createDiv({ cls: "number-suite-heading-map-scope" });
    this.documentButton = scope.createEl("button", { attr: { "data-map-scope": "document" } });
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

    primary.insertBefore(scope, searchGroup);
    const zoom = primary.createDiv({ cls: "number-suite-heading-map-zoom" });
    const zoomOut = zoom.createEl("button");
    zoomOut.type = "button";
    setIcon(zoomOut, "minus");
    this.zoomOutButton = zoomOut;
    zoomOut.addEventListener("click", () => this.setScaleAt(this.scale / ZOOM_STEP));
    const reset = zoom.createEl("button", { cls: "number-suite-heading-map-scale" });
    reset.type = "button";
    reset.addEventListener("click", () => {
      this.setScaleAt(1);
      if (this.selectedId != null) this.centerNode(this.selectedId);
    });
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
    const t = this.actions.getTranslate();
    const adjusting = !external && this.rearranging;
    const selected = adjusting ? this.selectedHeading() : null;
    if (this.rearrangeButton != null) this.rearrangeButton.hidden = external;
    if (this.reparentButton != null) {
      this.reparentButton.hidden = !adjusting || !this.actions.getSettings().allowHeadingLevelDragReparenting;
      this.reparentButton.disabled = selected == null || this.lastSource == null || this.moving;
    }
    if (this.siblingActions != null) this.siblingActions.hidden = !adjusting;
    if (this.moveUpButton != null && this.moveDownButton != null) {
      const focused = this.contentEl.ownerDocument.activeElement;
      const canMove = selected != null && this.lastSource != null && !this.moving;
      this.moveUpButton.disabled = !canMove || selected.siblingLines.up == null;
      this.moveDownButton.disabled = !canMove || selected.siblingLines.down == null;
      const target = selected == null ? "" : `. ${this.selectionLabel(selected)}`;
      for (const button of [this.moveUpButton, this.moveDownButton]) {
        button.setAttribute("aria-label", button.title + target);
      }
      if (focused === this.moveUpButton && this.moveUpButton.disabled) {
        (this.moveDownButton.disabled ? this.rearrangeButton : this.moveDownButton)?.focus();
      } else if (focused === this.moveDownButton && this.moveDownButton.disabled) {
        (this.moveUpButton.disabled ? this.rearrangeButton : this.moveUpButton)?.focus();
      }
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
    this.updateScaleControl();
    const searching = this.searchQuery.length > 0;
    const hasMatches = this.searchMatches.length > 0;
    if (this.searchNavigation != null) {
      if ((!searching || !hasMatches) && this.searchNavigation.contains(this.contentEl.ownerDocument.activeElement)) {
        this.searchInput?.focus();
      }
      this.searchNavigation.hidden = !searching;
    }
    if (this.previousMatchButton != null) this.previousMatchButton.disabled = !hasMatches;
    if (this.nextMatchButton != null) this.nextMatchButton.disabled = !hasMatches;
    if (this.searchStatusEl != null) {
      const total = this.searchMatches.length;
      const result = !searching ? "" : !hasMatches ? t("headingMap.searchEmpty")
        : this.searchIndex < 0 ? t("headingMap.searchMatches", { total })
          : t("headingMap.searchResult", { current: this.searchIndex + 1, total });
      const match = this.searchIndex < 0 ? null : this.lastLayout?.nodes.find(({ node }) => node.id === this.selectedId)?.node;
      const detail = match == null ? "" : `. ${this.selectionLabel(match)}`;
      if (this.searchStatusEl.textContent !== result + detail) {
        this.searchStatusEl.setText(result);
        if (detail) this.searchStatusEl.createSpan({ cls: "number-suite-heading-map-search-detail", text: detail });
      }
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

  private updateScaleControl(): void {
    if (this.scaleLabel == null) return;
    const value = `${Math.round(this.scale * 100)}%`;
    if (this.scaleLabel.textContent !== value) this.scaleLabel.setText(value);
    const label = this.actions.getTranslate()(this.selectedId == null ? "headingMap.actualSize" : "headingMap.focusSelection");
    if (this.scaleLabel.title !== label) this.scaleLabel.title = label;
    const accessibleLabel = `${value}. ${label}`;
    if (this.scaleLabel.getAttribute("aria-label") !== accessibleLabel) this.scaleLabel.setAttribute("aria-label", accessibleLabel);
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
    this.searchIndex = -1;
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
      const snapshot = (this.actions.getSnapshot ?? createSemanticSnapshot)(source);
      const displayPlan = effective.disabled ? [] : projectHeadingDisplay(() => snapshot.numberedHeadings(numbering), {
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
      this.roots = createHeadingMap(snapshot.sections, {
        nodeIds: this.identities.update(source, snapshot.headings),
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
    this.clearDropIndicators();
    this.roots = [];
    this.selectedId = null;
    this.scopeId = null;
    this.searchMatches = [];
    this.searchIndex = -1;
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
    this.clearDropIndicators();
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
    this.searchIndex = this.selectedId == null ? -1 : ordered.indexOf(this.selectedId);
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
      this.cardNodes.set(card, node);
      card.style.left = `${item.x}px`;
      card.style.top = `${item.y}px`;
      card.style.width = `${HEADING_MAP_CARD_WIDTH}px`;
      card.style.height = `${layout.cardHeight}px`;
      const selected = node.id === this.selectedId;
      card.classList.toggle("is-selected", selected);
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
          this.dragSource = this.captureMove(node, this.lastSource, this.currentFile);
          event.dataTransfer?.setData("text/plain", "number-suite-heading");
          if (event.dataTransfer != null) event.dataTransfer.effectAllowed = "move";
        });
        card.addEventListener("dragover", (event) => this.previewMove(event, node, card));
        card.addEventListener("dragleave", (event) => {
          const related = event.relatedTarget as Node | null;
          if (this.dropMarker === card && (related == null || !card.contains(related))) this.clearDropIndicators();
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
          this.applyMove(drag, node.line, placement, true);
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
      number.addEventListener("focus", () => this.revealControl(number));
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
      body.setAttribute("aria-current", String(selected));
      body.setText(node.title || this.actions.getTranslate()("headingMap.untitled"));
      body.title = node.title || this.actions.getTranslate()("headingMap.untitled");
      body.addEventListener("click", () => this.setSelection(node.id));
      body.addEventListener("focus", () => this.revealControl(body));
      body.addEventListener("dblclick", () => void this.navigate(node));
      body.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.repeat) return;
        event.preventDefault();
        void this.navigate(node);
      });

      if (this.rearranging && node.level !== 0) {
        const controls = card.createDiv({ cls: "number-suite-heading-map-order-controls" });
        for (const direction of ["up", "down"] as const) {
          const siblingLine = node.siblingLines[direction];
          const label = this.actions.getTranslate()(direction === "up"
            ? "headingMap.rearrange.up" : "headingMap.rearrange.down");
          const button = controls.createEl("button", {
            cls: "number-suite-heading-map-order-action",
            attr: { type: "button", "data-map-action": direction, "aria-label": label, title: label },
          });
          setIcon(button, direction === "up" ? "chevron-up" : "chevron-down");
          button.disabled = siblingLine == null || this.lastSource == null || this.moving;
          button.addEventListener("focus", () => this.revealControl(button));
          button.addEventListener("click", (event) => {
            event.stopPropagation();
            this.moveAmongSiblings(node, direction);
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
      handle.addEventListener("focus", () => this.revealControl(handle));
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

  private selectedHeading(): HeadingMapNode | null {
    if (this.selectedId == null || this.selectedId === HEADING_MAP_DOCUMENT_ID) return null;
    return findHeadingMapNode(this.roots, this.selectedId) ?? null;
  }

  private selectionLabel(node: HeadingMapTreeNode): string {
    const title = node.title || this.actions.getTranslate()("headingMap.untitled");
    return node.numberLabel == null ? title : `${node.numberLabel} ${title}`;
  }

  private moveAmongSiblings(node: HeadingMapNode, direction: SiblingDirection): void {
    const source = this.lastSource;
    const file = this.currentFile;
    const siblingLine = node.siblingLines[direction];
    if (!this.rearranging || this.moving || source == null || file == null || siblingLine == null
      || findHeadingMapNode(this.roots, node.id) !== node) return;
    this.setSelection(node.id);
    this.applyMove(this.captureMove(node, source, file), siblingLine, direction === "up" ? "before" : "after");
  }

  private openReparentPicker(): void {
    const file = this.currentFile;
    const source = this.lastSource;
    const selected = this.selectedHeading();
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
    const drag = this.captureMove(selected, source, file);
    this.reparentModal?.close();
    this.reparentModal = new HeadingMoveModal(this.app, this.actions.getTranslate(), selected, targets,
      (target, placement) => assessHeadingMove(source, selected.line, target.line, placement, true),
      (target, placement) => { this.applyMove(drag, target.line, placement, true); });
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
    this.dropMarker?.classList.remove("is-drop-before", "is-drop-after", "is-drop-inside", "is-drop-invalid");
    this.dropMarker = null;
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
    if (target.id === HEADING_MAP_DOCUMENT_ID || target.id === drag.id) {
      this.setMoveStatus("headingMap.rearrange.invalid", true);
      return false;
    }
    const allowReparenting = this.actions.getSettings().allowHeadingLevelDragReparenting;
    const previous = drag.preview;
    if (previous?.target === target && previous.placement === placement && previous.allowReparenting === allowReparenting) {
      return this.reportDropAssessment(previous.assessment);
    }

    const source = allowReparenting ? null : findHeadingMapNode(this.roots, drag.id);
    const invalidSibling = !allowReparenting && (source == null || source.level !== target.level
      || source.parentLine !== target.parentLine);
    const assessment = invalidSibling ? "invalid"
      : assessDrop(drag.source, drag.line, target.line, placement, allowReparenting);
    drag.preview = { target, placement, allowReparenting, assessment };
    return this.reportDropAssessment(assessment);
  }

  private reportDropAssessment(assessment: DropAssessment): boolean {
    if (assessment === "ready") return true;
    if (assessment === "unchanged") this.setMoveStatus();
    else this.setMoveStatus(`headingMap.rearrange.${assessment}`, true);
    return false;
  }

  private previewMove(event: DragEvent, target: HeadingMapTreeNode, card: HTMLElement): void {
    const drag = this.dragSource;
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
    const valid = this.validateDrop(drag, target, placement);
    const markerClass = valid ? `is-drop-${placement}` : "is-drop-invalid";
    if (!valid && !this.moveStatusError) {
      this.clearDropIndicators();
      return;
    }
    if (this.dropMarker !== card || !card.classList.contains(markerClass)) {
      this.clearDropIndicators();
      this.dropMarker = card;
      card.classList.add(markerClass);
    }
    if (valid) {
      card.dataset.dropAxis = this.layoutDirection === "top-to-bottom" ? "horizontal" : "vertical";
      this.setMoveStatus(`headingMap.rearrange.${placement}`, false, { title: target.title });
    }
  }

  private captureMove(node: Pick<HeadingMapNode, "id" | "line">, source: string, file: TFile): SectionDrag {
    const leaf = this.sourceLeaf ?? markdownSourceLeaf(this.app, file, null);
    return { id: node.id, line: node.line, source, path: file.path, file, binding: bindSectionEditor(leaf) };
  }

  private applyMove(
    drag: SectionDrag,
    targetLine: number,
    placement: HeadingMovePlacement,
    mayReparent = false,
  ): void {
    if (this.moving || !this.rearranging || isExternalMarkdownPath(drag.path)) return;
    if (this.currentFile !== drag.file || this.lastSource !== drag.source
      || (drag.binding != null && this.sourceLeaf != null && this.sourceLeaf !== drag.binding.leaf)) {
      this.setMoveStatus("headingMap.rearrange.stale", true);
      return;
    }
    this.moving = true;
    try {
      const allowReparenting = mayReparent && this.actions.getSettings().allowHeadingLevelDragReparenting;
      const plan = assessHeadingMove(drag.source, drag.line, targetLine, placement, allowReparenting);
      if (plan == null || plan === "unchanged") {
        this.reportDropAssessment(plan == null ? "boundary" : "unchanged");
        return;
      }
      const result = commitSectionMove(this.app, drag.file, drag.path, drag.binding, plan);
      if (typeof result === "string") {
        this.setMoveStatus(result === "no-editor" ? "headingMap.rearrange.noEditor" : "headingMap.rearrange.stale", true);
        return;
      }
      this.identities.applyMove(plan.resultSource, plan.nextHeadingLines);
      this.setMoveStatus();
      this.sourceLeaf = result.leaf;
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
    if (this.searchCollapsed.size > 0) {
      this.searchCollapsed.clear();
      this.render();
    }
    if (this.searchMatches.length === 0) return;
    const current = this.selectedId == null ? -1 : this.searchMatches.indexOf(this.selectedId);
    const next = current < 0
      ? backward ? this.searchMatches.length - 1 : 0
      : (current + (backward ? -1 : 1) + this.searchMatches.length) % this.searchMatches.length;
    const id = this.searchMatches[next];
    if (id == null) return;
    this.setSelection(id);
    this.centerNode(id);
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
    const previousId = this.selectedId;
    this.selectedId = id;
    this.searchIndex = this.searchMatches.indexOf(id);
    for (const nodeId of new Set([previousId, id])) {
      if (nodeId == null) continue;
      const card = this.sceneHost?.querySelector(`[data-node-id="${CSS.escape(nodeId)}"]`);
      const selected = nodeId === id;
      card?.classList.toggle("is-selected", selected);
      card?.querySelector(".number-suite-heading-map-body")?.setAttribute("aria-current", String(selected));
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

  private revealControl(control: HTMLElement): void {
    const viewport = this.viewport;
    if (viewport == null) return;
    const visible = viewport.getBoundingClientRect();
    if (visible.width === 0 || visible.height === 0) return;
    const bounds = control.getBoundingClientRect();
    const x = revealOffset(bounds.left, bounds.right, visible.left, visible.right);
    const y = revealOffset(bounds.top, bounds.bottom, visible.top, visible.bottom);
    if (x === 0 && y === 0) return;
    this.offsetX += x;
    this.offsetY += y;
    this.applyScale();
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
    this.updateScaleControl();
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
      drag: this.captureMove(node, source, file),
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
    const hit = this.touchMoveTarget(event);
    if (hit == null) {
      this.clearDropIndicators();
      this.setMoveStatus();
    } else this.showMoveTarget(touch.drag, hit.node, hit.card, hit.placement);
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
      this.applyMove(touch.drag, hit.node.line, hit.placement, true);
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
    const node = this.cardNodes.get(card);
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

function assessDrop(
  source: string, sourceLine: number, targetLine: number, placement: HeadingMovePlacement, allowReparenting: boolean,
): DropAssessment {
  const move = assessHeadingMove(source, sourceLine, targetLine, placement, allowReparenting);
  if (move === null) return "boundary";
  return move === "unchanged" ? "unchanged" : "ready";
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
