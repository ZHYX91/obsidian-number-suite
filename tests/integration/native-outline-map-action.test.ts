// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { installDomFixture } from "../ui/dom-fixture";

const menus = vi.hoisted(() => [] as Array<{ items: Array<{ title: string; checked: boolean; callback: () => void }> }>);

vi.mock("obsidian", async (original) => {
  const host = await original<typeof import("../mocks/obsidian")>();
  return {
    ...host,
    Plugin: class extends host.Component {
      readonly commands: Command[] = [];
      constructor(readonly app: App, readonly manifest: PluginManifest) { super(); }
      async loadData(): Promise<null> { return null; }
      async saveData(_data: unknown): Promise<void> {}
      registerEditorExtension(): void {}
      registerMarkdownPostProcessor(): void {}
      registerView(): void {}
      addSettingTab(): void {}
      addCommand(command: Command): Command {
        this.commands.push(command);
        return command;
      }
      addRibbonIcon(): HTMLElement { return document.createElement("button"); }
    },
    Menu: class {
      readonly items: Array<{ title: string; checked: boolean; callback: () => void }> = [];
      constructor() { menus.push(this); }
      addItem(configure: (item: unknown) => void): this {
        const data = { title: "", checked: false, callback: () => undefined };
        const item = {
          setTitle: (title: string) => { data.title = title; return item; },
          setChecked: (checked: boolean) => { data.checked = checked; return item; },
          onClick: (callback: () => undefined) => { data.callback = callback; return item; },
        };
        configure(item); this.items.push(data); return this;
      }
      showAtPosition(): void {}
    },
    ItemView: class {
      readonly contentEl = document.createElement("div");
      readonly containerEl = document.createElement("div");
      readonly actions = document.createElement("div");
      constructor() {
        this.actions.className = "nav-buttons-container";
        const header = document.createElement("div"); header.className = "nav-header";
        header.append(this.actions); this.containerEl.append(header);
      }
      getState(): Record<string, string> { return { file: "Pinned.md" }; }
      addAction(_icon: string, label: string, callback: () => void): HTMLElement {
        const button = document.createElement("button");
        button.setAttribute("aria-label", label);
        button.title = label;
        button.addEventListener("click", callback);
        this.actions.append(button);
        return button;
      }
    },
  };
});

import { ItemView, Notice, type App, type Command, type PluginManifest } from "obsidian";
import NumberSuitePlugin from "../../src/app/plugin";
import { NumberSuiteSettingTab } from "../../src/app/settings-tab";
import { createTranslator } from "../../src/config/i18n";
import { DEFAULT_SETTINGS, type PersistedPluginData } from "../../src/config/settings";
import { HeadingDisplayController } from "../../src/editor/heading-display-extension";
import { NativeOutlineEnhancer } from "../../src/integration/native-outline";
import { HeadingReadingProcessor } from "../../src/reading/heading-postprocessor";
import { NUMBER_SUITE_HEADING_MAP_VIEW, NumberSuiteHeadingMapView } from "../../src/ui/heading-map-view";

beforeEach(() => {
  menus.length = 0;
  (Notice as unknown as { messages: string[] }).messages.length = 0;
  installDomFixture();
  document.body.replaceChildren();
});

describe("native Outline mind-map entry", () => {
  it("works without a private getHeadings method and cleans up on unload", () => {
    const view = new (ItemView as unknown as new () => ItemView)();
    const actions = (view as unknown as { actions: HTMLElement }).actions;
    document.body.append(view.containerEl);
    const opened: string[] = [];
    const plugin = {
      app: {
        workspace: { getLeavesOfType: () => [{ view }] },
        vault: { getAbstractFileByPath: () => null },
      },
    };
    const enhancer = new NativeOutlineEnhancer(
      plugin as never, () => DEFAULT_SETTINGS,
      (path) => { opened.push(path); }, () => "Open heading mind map",
    );
    enhancer.refresh();
    const button = actions.querySelector<HTMLButtonElement>(".number-suite-outline-map-action");
    expect(button).not.toBeNull();
    expect(button?.getAttribute("aria-label")).toBe("Number Suite · Open heading mind map");
    button?.click();
    expect(opened).toEqual(["Pinned.md"]);
    enhancer.stop();
    expect(actions.querySelector(".number-suite-outline-map-action")).toBeNull();
  });

  it("removes both toolbar enhancements while disabled and restores saved preferences", () => {
    const view = new (ItemView as unknown as new () => ItemView)();
    const actions = (view as unknown as { actions: HTMLElement }).actions;
    document.body.append(view.containerEl);
    let settings = { ...DEFAULT_SETTINGS, showOutlineNumbers: false };
    const enhancer = new NativeOutlineEnhancer({ app: {
      workspace: { getLeavesOfType: () => [{ view }] }, vault: { getAbstractFileByPath: () => null },
    } } as never, () => settings);
    enhancer.refresh();
    expect(actions.querySelectorAll("button")).toHaveLength(2);
    settings = { ...settings, enhanceNativeOutline: false };
    enhancer.refresh();
    expect(actions.querySelectorAll("button")).toHaveLength(0);
    settings = { ...settings, enhanceNativeOutline: true };
    enhancer.refresh();
    expect(actions.querySelectorAll("button")).toHaveLength(2);
    expect(settings.showOutlineNumbers).toBe(false);
    enhancer.stop();
  });

  it("merges settings, Outline, and command actions across an in-flight save failure", async () => {
    const view = new (ItemView as unknown as new () => ItemView)();
    document.body.append(view.containerEl);
    const mapRefresh = vi.fn();
    const map = Object.assign(Object.create(NumberSuiteHeadingMapView.prototype) as NumberSuiteHeadingMapView, { refresh: mapRefresh });
    const app = {
      vault: { on: vi.fn(), getAbstractFileByPath: () => null },
      metadataCache: { on: vi.fn() },
      workspace: {
        on: vi.fn(), onLayoutReady: (ready: () => void) => ready(),
        containerEl: document.body, iterateAllLeaves: vi.fn(),
        getLeavesOfType: (type: string) => type === "outline" ? [{ view }]
          : type === NUMBER_SUITE_HEADING_MAP_VIEW ? [{ view: map }] : [],
      },
    } as unknown as App;
    const plugin = new NumberSuitePlugin(app, {
      id: "number-suite", name: "Number Suite", dir: ".obsidian/plugins/number-suite",
    } as PluginManifest);
    const tab = new NumberSuiteSettingTab(app, plugin);
    let failSave: (() => void) | undefined;
    const save = vi.spyOn(plugin, "saveData").mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
      failSave = () => reject(new Error("disk unavailable"));
    }));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const editorRefresh = vi.spyOn(HeadingDisplayController.prototype, "refreshAll");
    const readingRefresh = vi.spyOn(HeadingReadingProcessor.prototype, "invalidate");
    const outlineRefresh = vi.spyOn(NativeOutlineEnhancer.prototype, "refresh");
    try {
      await plugin.onload();
      outlineRefresh.mockClear();
      view.containerEl.querySelector<HTMLButtonElement>(".number-suite-outline-options-action")?.click();
      expect(menus[0]?.items).toHaveLength(4);
      expect(menus[0]?.items.every((item) => item.checked)).toBe(true);
      menus[0]?.items[0]?.callback();
      expect(plugin.settings.showOutlineNumbers).toBe(false);
      expect(outlineRefresh).toHaveBeenCalledTimes(1);
      expect(editorRefresh).not.toHaveBeenCalled();
      expect(readingRefresh).not.toHaveBeenCalled();
      expect(mapRefresh).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));

      await tab.setControlValue("views.virtualOpacity", 0.5);
      const mapSetting = tab.setControlValue("views.allowHeadingLevelDragReparenting", true);
      expect(plugin.settings.allowHeadingLevelDragReparenting).toBe(true);
      expect(outlineRefresh).toHaveBeenCalledTimes(1);
      expect(editorRefresh).not.toHaveBeenCalled();
      expect(readingRefresh).not.toHaveBeenCalled();
      expect(mapRefresh).toHaveBeenCalledTimes(1);

      const { commands } = plugin as unknown as { commands: Command[] };
      commands.find(({ id }) => id === "set-view-mode-show")?.callback?.();
      const notices = (Notice as unknown as { messages: string[] }).messages;
      expect(notices).toEqual([]);
      expect(plugin.settings.showVirtualNumbers).toBe(true);
      failSave?.();
      await mapSetting;
      await vi.waitFor(() => expect(notices).toContain(createTranslator("en")("notice.display.showOn")));
      expect(notices).toContain(createTranslator("en")("settings.save.pending"));
      expect(plugin.settingsSaveStatus().state).toBe("saved");
      expect(save).toHaveBeenCalledTimes(2);
      expect(save.mock.calls[0]?.[0] as PersistedPluginData).toMatchObject({
        schemaVersion: 1, settings: { showOutlineNumbers: false, showVirtualNumbers: false },
      });
      expect(save.mock.calls[1]?.[0] as PersistedPluginData).toMatchObject({
        schemaVersion: 1, settings: { showOutlineNumbers: false, showVirtualNumbers: true,
          allowHeadingLevelDragReparenting: true, virtualOpacity: 0.5 },
      });
    } finally {
      failSave?.();
      plugin.onunload();
      plugin.unload();
      outlineRefresh.mockRestore(); readingRefresh.mockRestore(); editorRefresh.mockRestore(); error.mockRestore();
    }
  });

  it("keeps only the Obsidian tooltip on both toolbar actions when the language changes", () => {
    const view = new (ItemView as unknown as new () => ItemView)();
    const actions = (view as unknown as { actions: HTMLElement }).actions;
    document.body.append(view.containerEl);
    let translate = createTranslator("en");
    const enhancer = new NativeOutlineEnhancer({
      app: {
        workspace: { getLeavesOfType: () => [{ view }] },
        vault: { getAbstractFileByPath: () => null },
      },
    } as never, () => DEFAULT_SETTINGS, () => undefined, () => translate("command.headingMap.open"), (key) => translate(key));
    enhancer.refresh();
    const map = actions.querySelector<HTMLButtonElement>(".number-suite-outline-map-action");
    const options = actions.querySelector<HTMLButtonElement>(".number-suite-outline-options-action");
    expect(map?.getAttribute("aria-label")).toBe("Number Suite · Open heading mind map");
    expect(options?.getAttribute("aria-label")).toBe("Number Suite · Display options");
    expect(map?.hasAttribute("title")).toBe(false);
    expect(options?.hasAttribute("title")).toBe(false);
    map?.setAttribute("title", "Previous map tooltip");
    options?.setAttribute("title", "Previous options tooltip");
    translate = createTranslator("zh");
    enhancer.refresh();
    expect(actions.querySelectorAll("button")).toHaveLength(2);
    expect(map?.getAttribute("aria-label")).toBe("Number Suite · 打开标题思维导图");
    expect(options?.getAttribute("aria-label")).toBe("Number Suite · 显示选项");
    expect(map?.hasAttribute("title")).toBe(false);
    expect(options?.hasAttribute("title")).toBe(false);
    enhancer.stop();
  });
});
