import { externalMarkdownView, isExternalMarkdownPath } from "../adapters/markdown-source-binding";
import {
  MarkdownView,
  Notice,
  Plugin,
  TFile,
  type Command,
  type WorkspaceLeaf,
} from "obsidian";

import { openObsidianPluginSettings } from "../adapters/obsidian/plugin-settings";
import { RecoveryStore } from "../adapters/obsidian/recovery-store";
import { workspaceDocuments } from "../adapters/obsidian/workspace-documents";
import { RecoverySession } from "../application/recovery-session";
import {
  updateDisplayPreferences,
  type DisplayPreferenceAction,
} from "../application/display-preferences";
import { BatchController } from "../commands/batch";
import { runCurrentNoteOperation } from "../commands/current-note";
import { addCaptionContextMenuItem } from "../commands/caption-insertion";
import { addStableReferenceContextMenuItem } from "../commands/stable-reference";
import { createTranslator, type Translate } from "../config/i18n";
import {
  DEFAULT_SETTINGS,
  PERSISTENCE_SCHEMA_VERSION,
  cloneSettings,
  normalizePluginData,
  sanitizeSettings,
  type NumberSuiteSettings,
} from "../config/settings";
import {
  type SettingsSaveStatus,
} from "../config/settings-save-coordinator";
import { SettingsPersistenceSession } from "../config/settings-persistence-session";
import { settingsStoreScheduler } from "../config/settings-store-queue";
import { type TransformOperation } from "../core/types";
import { HeadingDisplayController } from "../editor/heading-display-extension";
import {
  cleanupNumberSuiteReadingDom,
  HeadingReadingProcessor,
} from "../reading/heading-postprocessor";
import {
  NUMBER_SUITE_HEADING_MAP_VIEW,
  NumberSuiteHeadingMapView,
} from "../ui/heading-map-view";
import {
  NUMBER_SUITE_SIDEBAR_VIEW,
  NumberSuiteSidebarView,
} from "../ui/sidebar-view";
import { NumberSuiteSettingTab } from "./settings-tab";
import { settingsImpact } from "./settings-impact";
import {
  createNumberSuiteInteropApiV2,
  type NumberSuiteInteropApiV2,
} from "../integration/semantic-export";
import { CaptionCarrierMenuBridge } from "../integration/structural-table-caption-menu";
import { SemanticTooltipController } from "../ui/semantic-tooltip";
import { NativeOutlineEnhancer } from "../integration/native-outline";
import { clearNoteControlSessions } from "../ui/note-control-modal";
import { registerReadingViewRefresh } from "../reading/refresh-reading-views";
import { RecentSemanticSnapshots } from "../application/semantic-snapshot";

export default class NumberSuitePlugin extends Plugin {
  override settings: NumberSuiteSettings = cloneSettings(DEFAULT_SETTINGS);
  private readonly commandLifecycle = new AbortController();
  private displayController: HeadingDisplayController | null = null;
  private batchController: BatchController | null = null;
  private recoverySession: RecoverySession | null = null;
  private settingsPersistence: SettingsPersistenceSession | null = null;
  private readingProcessor: HeadingReadingProcessor | null = null;
  private tooltipController: SemanticTooltipController | null = null;
  private nativeOutline: NativeOutlineEnhancer | null = null;
  private readonly localizedCommands: Array<Readonly<{
    command: Command;
    key: Parameters<Translate>[0];
  }>> = [];
  private ribbonEl: HTMLElement | null = null;
  private readonly snapshots = new RecentSemanticSnapshots();
  private readonly getSnapshot = (source: string) => this.snapshots.get(source);
  private readonly interopApi = createNumberSuiteInteropApiV2(() => this.settings, this.getSnapshot);

  getInteropApi(): NumberSuiteInteropApiV2 {
    return this.interopApi;
  }

  override async onload(): Promise<void> {
    const schedule = settingsStoreScheduler(this.app);
    const data = normalizePluginData(await schedule(() => this.loadData()));
    if (this.commandLifecycle.signal.aborted) return;
    this.settingsPersistence = new SettingsPersistenceSession(data, async (snapshot) => {
      await this.saveData({ schemaVersion: PERSISTENCE_SCHEMA_VERSION, settings: snapshot });
    }, schedule);
    this.settings = this.settingsPersistence.initialSettings();
    const recoveryStore = new RecoveryStore(this.app, this.manifest);
    this.recoverySession = new RecoverySession(recoveryStore);

    this.displayController = new HeadingDisplayController(
      () => this.settings,
      (link, path) => this.app.metadataCache.getFirstLinkpathDest(link, path)?.path === path,
      this.getSnapshot,
    );
    this.registerEditorExtension(this.displayController.createExtension());
    this.readingProcessor = new HeadingReadingProcessor(this.app, () => this.settings, this.getSnapshot);
    this.registerMarkdownPostProcessor((element, context) => this.readingProcessor?.process(element, context));
    registerReadingViewRefresh(this);
    this.registerEvent(this.app.vault.on("delete", (file) => this.readingProcessor?.forget(file.path)));
    this.registerEvent(this.app.vault.on("rename", (_file, oldPath) => this.readingProcessor?.forget(oldPath)));

    this.batchController = new BatchController(
      this.app,
      () => this.settings,
      {
        ensureLoaded: async () => {
          if (this.recoverySession == null) throw new Error("Recovery session is unavailable.");
          await this.recoverySession.ensureLoaded();
        },
        getLastBatch: () => this.recoverySession?.get() ?? null,
        setLastBatch: async (snapshot) => {
          if (this.recoverySession == null) throw new Error("Recovery session is unavailable.");
          await this.recoverySession.save(snapshot);
        },
        archiveLastBatch: (snapshot) => recoveryStore.archive(snapshot),
      },
    );

    this.registerView(NUMBER_SUITE_SIDEBAR_VIEW, (leaf) => new NumberSuiteSidebarView(leaf, {
      getSettings: () => this.settings,
      getTranslate: () => this.translate(),
      refreshDisplay: () => this.refreshDisplay(),
      runCurrent: (operation, path) => this.runCurrent(operation, path),
      openBatch: () => this.batchController?.open(this.translate()),
      openGlobalSettings: () => this.openGlobalSettings(),
      openHeadingMap: (path, sourceLeaf) => void this.openHeadingMap(path, sourceLeaf, true),
    }));
    this.registerView(NUMBER_SUITE_HEADING_MAP_VIEW, (leaf) => new NumberSuiteHeadingMapView(leaf, {
      getSettings: () => this.settings,
      getTranslate: () => this.translate(),
      getSnapshot: this.getSnapshot,
    }));
    this.addSettingTab(new NumberSuiteSettingTab(this.app, this));
    this.nativeOutline = new NativeOutlineEnhancer(
      this, () => this.settings,
      (path) => void this.openHeadingMap(path, null, true),
      () => this.translate()("command.headingMap.open"),
      (key: string) => this.translate()(key as Parameters<Translate>[0]),
      (property) => this.updateSettings((next) => { next[property] = !next[property]; }),
      this.getSnapshot,
    );
    this.nativeOutline.start();
    this.registerEvent(this.app.workspace.on("editor-menu", (menu, editor, info) => {
      const contextOffset = this.displayController
        ?.consumeContextMenuOffset(editor, info.file?.path ?? null);
      if (contextOffset === null) return;
      addCaptionContextMenuItem(this.app, menu, editor, info, this.translate(), contextOffset, this.commandLifecycle.signal);
      addStableReferenceContextMenuItem(this.app, menu, editor, info, this.translate(), contextOffset, this.commandLifecycle.signal);
    }));
    new CaptionCarrierMenuBridge(
      this.app,
      () => this.translate(),
      (editor, offset, filePath, timerWindow) => this.displayController
        ?.recordContextMenuOffset(editor, offset, filePath, timerWindow),
      this.commandLifecycle.signal,
    ).register(this);
    this.tooltipController = new SemanticTooltipController(this.app, () => this.settings);
    this.tooltipController.register(this);
    this.registerCommands();
    this.addRibbon();
    this.registerEvent(this.app.workspace.on("window-open", (_workspaceWindow, window) => {
      this.applyAppearanceToDocument(window.document);
    }));
    this.applyAppearance();
  }

  override onunload(): void {
    this.commandLifecycle.abort();
    this.localizedCommands.length = 0;
    this.ribbonEl = null;
    this.batchController?.dispose();
    void this.settingsPersistence?.close().catch((error: unknown) => {
      console.error("Number Suite: failed to flush settings", error);
    });
    this.readingProcessor?.dispose();
    this.snapshots.clear();
    this.cleanupReadingDom();
    this.clearAppearance();
    clearNoteControlSessions(this.app);
    this.tooltipController = null;
  }

  async updateSettings<T>(
    update: (draft: NumberSuiteSettings) => T,
    persistence: "immediate" | "scheduled" = "immediate",
  ): Promise<T> {
    const session = this.settingsPersistence;
    if (session == null) throw new Error("Settings persistence is unavailable.");
    session.assertWritable();
    const previous = this.settings;
    const draft = cloneSettings(previous);
    const result = update(draft);
    const next = sanitizeSettings(draft);
    const impact = settingsImpact(previous, next);
    this.settings = next;

    let saving: Promise<void> | undefined;
    if (persistence === "scheduled") session.schedule(next);
    else saving = session.save(next);
    try {
      this.applySettingsImpact(impact);
    } finally {
      await saving;
    }
    return result;
  }

  settingsSaveStatus(): SettingsSaveStatus {
    return this.settingsPersistence?.status() ?? { state: "saved", error: null };
  }

  subscribeSettingsSaveStatus(listener: (status: SettingsSaveStatus) => void): () => void {
    return this.settingsPersistence?.subscribe(listener) ?? (() => undefined);
  }

  retrySettingsSave(): Promise<void> {
    return this.settingsPersistence?.retry() ?? Promise.resolve();
  }

  private translate(): Translate {
    return createTranslator(this.settings.language);
  }

  private addLocalizedCommand(
    key: Parameters<Translate>[0],
    command: Omit<Command, "name">,
  ): Command {
    const registered = this.addCommand({
      ...command,
      name: this.translate()(key),
    });
    this.localizedCommands.push({ command: registered, key });
    return registered;
  }

  private refreshLocalizedChrome(): void {
    const t = this.translate();
    const prefix = `${this.manifest.name}: `;
    for (const { command, key } of this.localizedCommands) {
      command.name = command.name.startsWith(prefix) ? `${prefix}${t(key)}` : t(key);
    }
    this.ribbonEl?.setAttribute("aria-label", t("panel.ribbon"));
    this.ribbonEl?.setAttribute("title", t("panel.ribbon"));
  }

  private registerCommands(): void {
    const commandNames: ReadonlyArray<readonly [
      DisplayPreferenceAction,
      Parameters<Translate>[0],
    ]> = [
      ["normal", "command.mode.normal"],
      ["show", "command.mode.show"],
      ["conceal", "command.mode.conceal"],
    ];
    for (const [mode, key] of commandNames) {
      this.addLocalizedCommand(key, {
        id: `set-view-mode-${mode}`,
        callback: () => void this.updateDisplayPreference(mode).catch((error: unknown) => {
          console.error("Number Suite: failed to save view mode", error);
        }),
      });
    }

    const operations: ReadonlyArray<readonly [TransformOperation, Parameters<Translate>[0], string]> = [
      ["write", "command.write.current", "write-numbers-current-note"],
      ["remove", "command.remove.current", "remove-numbers-current-note"],
      ["renumber", "command.renumber.current", "renumber-current-note"],
      ["strip-markers", "command.strip.current", "strip-source-markers-current-note"],
    ];
    for (const [operation, key, id] of operations) {
      this.addLocalizedCommand(key, {
        id,
        checkCallback: (checking) => {
          const view = this.app.workspace.getActiveViewOfType(MarkdownView);
          const available = view?.file != null && view.getMode() === "source";
          if (!checking && available) {
            this.runCurrent(operation);
          }
          return available;
        },
      });
    }

    this.addLocalizedCommand("command.batch.folder", {
      id: "process-folder-or-vault",
      callback: () => this.batchController?.open(this.translate()),
    });
    this.addLocalizedCommand("command.batch.undo", {
      id: "undo-last-batch",
      checkCallback: (checking) => {
        const recovery = this.recoverySession;
        const available = recovery == null || recovery.status() !== "loaded" || recovery.get() != null;
        if (!checking && available) {
          void this.batchController?.undo(this.translate());
        }
        return available;
      },
    });
    this.addLocalizedCommand("command.batch.discardRecovery", {
      id: "discard-pending-batch-recovery",
      checkCallback: (checking) => {
        const recovery = this.recoverySession;
        const available = recovery == null || recovery.status() !== "loaded" || recovery.get()?.status === "pending";
        if (!checking && available) void this.batchController?.discardPendingRecovery(this.translate());
        return available;
      },
    });
    this.addLocalizedCommand("command.note.controls", {
      id: "open-current-note-controls",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available = file?.extension.toLowerCase() === "md";
        if (!checking && available) void this.openSidebar();
        return available;
      },
    });
    this.addLocalizedCommand("command.sidebar.outline", {
      id: "open-outline",
      callback: () => void this.openNativeOutline(),
    });
    this.addLocalizedCommand("command.headingMap.open", {
      id: "open-heading-mind-map",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        const available = file?.extension.toLowerCase() === "md";
        if (!checking && available) {
          const view = this.app.workspace.getActiveViewOfType(MarkdownView);
          void this.openHeadingMap(file.path, view?.file === file ? view.leaf : null);
        }
        return available;
      },
    });
  }

  private addRibbon(): void {
    this.ribbonEl = this.addRibbonIcon("list-tree", this.translate()("panel.ribbon"), () => {
      void this.openSidebar();
    });
  }

  private async openSidebar(): Promise<void> {
    const leaf = await this.app.workspace.ensureSideLeaf(
      NUMBER_SUITE_SIDEBAR_VIEW,
      "right",
      { active: true, reveal: true },
    );
    await this.app.workspace.revealLeaf(leaf);
  }

  private async openNativeOutline(): Promise<void> {
    const core = (this.app as unknown as {
      internalPlugins?: { getPluginById?(id: string): { enabled?: boolean } | null };
    }).internalPlugins?.getPluginById?.("outline");
    const existing = this.app.workspace.getLeavesOfType("outline")[0];
    if (core?.enabled !== true && existing == null) {
      new Notice(this.translate()("notice.nativeOutlineDisabled"));
      return;
    }
    const leaf = existing ?? await this.app.workspace.ensureSideLeaf(
      "outline", "right", { active: true, reveal: true },
    );
    await this.app.workspace.revealLeaf(leaf);
  }
  private async openHeadingMap(
    path?: string,
    sourceLeaf: WorkspaceLeaf | null = null,
    pinToEntry = false,
  ): Promise<void> {
    let origin = sourceLeaf;
    let file: TFile | null = null;
    if (path != null && isExternalMarkdownPath(path)) {
      const view = externalMarkdownView(this.app, path, sourceLeaf);
      file = view?.file ?? null;
      origin = view?.leaf ?? null;
    } else if (path != null) {
      const candidate = this.app.vault.getAbstractFileByPath(path);
      if (candidate instanceof TFile && candidate.extension.toLowerCase() === "md") file = candidate;
      origin ??= this.app.workspace.getLeavesOfType("markdown").find((leaf) => (
        leaf.view instanceof MarkdownView && leaf.view.file === file
      )) ?? null;
    } else {
      const active = this.app.workspace.getActiveFile();
      if (active?.extension.toLowerCase() === "md") file = active;
      origin ??= this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf ?? null;
    }
    const existing = this.app.workspace.getLeavesOfType(NUMBER_SUITE_HEADING_MAP_VIEW)[0] ?? null;
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    if (existing == null) {
      await leaf.setViewState({ type: NUMBER_SUITE_HEADING_MAP_VIEW, active: true });
    }
    await this.app.workspace.revealLeaf(leaf);
    if (leaf.view instanceof NumberSuiteHeadingMapView) leaf.view.showFile(file, origin, pinToEntry);
  }

  private openGlobalSettings(): void {
    const t = this.translate();
    if (!openObsidianPluginSettings(this.app, this.manifest.id)) {
      new Notice(t("panel.settingsUnavailable"));
    }
  }

  private refreshDisplay(): void {
    this.applySettingsImpact(new Set(["tooltip", "outline", "reading", "editor", "currentNote", "map"]));
  }

  private runCurrent(operation: TransformOperation, path?: string): void {
    runCurrentNoteOperation(this.app, this.settings, operation, this.translate(), path, this.commandLifecycle.signal,
      (options) => { void this.presentCurrentPreview(options); });
  }

  private async presentCurrentPreview(options: import("../ui/preview-modal").PreviewModalOptions): Promise<void> {
    await this.openSidebar();
    if (this.commandLifecycle.signal.aborted) return;
    const view = this.app.workspace.getLeavesOfType(NUMBER_SUITE_SIDEBAR_VIEW)[0]?.view;
    if (view instanceof NumberSuiteSidebarView) view.showPreview(options);
  }

  private async updateDisplayPreference(mode: DisplayPreferenceAction): Promise<void> {
    const noticeKey = await this.updateSettings((next) => {
      const update = updateDisplayPreferences(next, mode);
      next.showVirtualNumbers = update.showVirtualNumbers;
      next.concealStoredNumbers = update.concealStoredNumbers;
      return update.noticeKey;
    });
    new Notice(this.translate()(noticeKey));
  }

  private rerenderReadingViews(): void {
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView) {
        leaf.view.previewMode.rerender(true);
      }
    });
  }

  private applySettingsImpact(impact: ReturnType<typeof settingsImpact>): void {
    if (impact.has("chrome")) this.refreshLocalizedChrome();
    if (impact.has("appearance")) this.applyAppearance();
    if (impact.has("tooltip") || impact.has("reading")) this.tooltipController?.refresh();
    if (impact.has("outline")) this.nativeOutline?.refresh();
    if (impact.has("reading")) this.readingProcessor?.invalidate();
    if (impact.has("editor")) this.displayController?.refreshAll();
    if (impact.has("reading")) this.rerenderReadingViews();
    if (impact.has("currentNote")) {
      for (const leaf of this.app.workspace.getLeavesOfType(NUMBER_SUITE_SIDEBAR_VIEW)) {
        if (leaf.view instanceof NumberSuiteSidebarView) leaf.view.refresh();
      }
    }
    if (impact.has("map")) {
      for (const leaf of this.app.workspace.getLeavesOfType(NUMBER_SUITE_HEADING_MAP_VIEW)) {
        if (leaf.view instanceof NumberSuiteHeadingMapView) leaf.view.refresh();
      }
    }
  }

  private applyAppearanceToDocument(ownerDocument: Document): void {
    ownerDocument.body.style.setProperty(
      "--number-suite-virtual-opacity",
      String(this.settings.virtualOpacity),
    );
    ownerDocument.body.style.setProperty(
      "--number-suite-virtual-gap",
      `${this.settings.virtualGapEm}em`,
    );
  }

  private applyAppearance(): void {
    for (const ownerDocument of workspaceDocuments(this.app.workspace)) this.applyAppearanceToDocument(ownerDocument);
  }

  private clearAppearance(): void {
    for (const ownerDocument of workspaceDocuments(this.app.workspace)) {
      ownerDocument.body.style.removeProperty("--number-suite-virtual-opacity");
      ownerDocument.body.style.removeProperty("--number-suite-virtual-gap");
    }
  }

  private cleanupReadingDom(): void {
    for (const ownerDocument of workspaceDocuments(this.app.workspace)) {
      for (const readingView of ownerDocument.querySelectorAll<HTMLElement>(".markdown-reading-view")) {
        cleanupNumberSuiteReadingDom(readingView);
      }
    }
  }
}
