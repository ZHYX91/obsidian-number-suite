// @vitest-environment happy-dom

import { describe, expect, it, vi } from "vitest";

import { App, Setting, type DropdownComponent } from "obsidian";

import { NumberSuiteSettingTab } from "../../src/app/settings-tab";
import { createTranslator } from "../../src/config/i18n";
import type { SettingsSaveStatus } from "../../src/config/settings-save-coordinator";
import { cloneSettings, DEFAULT_SETTINGS, sanitizeSettings, type NumberSuiteSettings } from "../../src/config/settings";
import { installDomFixture } from "./dom-fixture";

function createHost(
  status: SettingsSaveStatus = { state: "saved", error: null },
) {
  const host = {
    settings: cloneSettings(DEFAULT_SETTINGS),
    updateSettings: vi.fn(async (update: (draft: NumberSuiteSettings) => unknown, _persistence: string) => {
      const draft = cloneSettings(host.settings);
      const result = update(draft);
      host.settings = sanitizeSettings(draft);
      return result;
    }),
    settingsSaveStatus: () => status,
    subscribeSettingsSaveStatus: vi.fn((listener: (next: SettingsSaveStatus) => void) => {
      listener(status);
      return () => undefined;
    }),
    retrySettingsSave: vi.fn(async () => undefined),
  };
  return host;
}

describe("Number Suite settings controls", () => {
  it("returns focus to the language dropdown after switching direction", async () => {
    installDomFixture();
    const dropdowns = vi.spyOn(Setting.prototype, "addDropdown").mockImplementation(function (this: Setting, configure) {
      const selectEl = this.controlEl.appendChild(document.createElement("select"));
      configure({
        selectEl,
        addOptions() { return this; },
        setValue() { return this; },
        onChange() { return this; },
      } as unknown as DropdownComponent);
      return this;
    });
    const host = createHost();
    const tab = new NumberSuiteSettingTab(new App(), host as never);
    document.body.append(tab.containerEl);
    try {
      tab.display();
      const original = tab.containerEl.querySelector("select")!;
      original.focus();
      tab.containerEl.scrollTop = 120;
      await tab.setControlValue("general.language", "ar");
      expect(original.isConnected).toBe(false);
      expect(tab.containerEl.dir).toBe("rtl");
      expect(document.activeElement).toBe(tab.containerEl.querySelector("select"));
      expect(tab.containerEl.scrollTop).toBe(120);
    } finally {
      tab.hide();
      tab.containerEl.remove();
      dropdowns.mockRestore();
    }
  });

  it("marks the settings language independently of the host and removes it on close", () => {
    installDomFixture();
    const host = createHost();
    const tab = new NumberSuiteSettingTab(new App(), host as never);
    const owner = document.createElement("div");
    owner.lang = "en";
    owner.append(tab.containerEl);
    for (const [language, tag, direction] of [
      ["ar", "ar", "rtl"], ["zh", "zh-CN", "ltr"], ["auto", "en", "ltr"],
    ] as const) {
      host.settings = { ...host.settings, language };
      tab.display();
      expect(tab.containerEl.lang).toBe(tag);
      expect(tab.containerEl.dir).toBe(direction);
      expect(tab.containerEl.querySelector('[role="tab"][aria-selected="true"]')?.textContent)
        .toBe(createTranslator(language)("settings.tab.general"));
      expect(owner.lang).toBe("en");
    }
    tab.hide();
    expect(tab.containerEl.hasAttribute("lang")).toBe(false);
    expect(tab.containerEl.hasAttribute("dir")).toBe(false);
  });

  it("renders seven plugin tabs through the host settings entry", () => {
    installDomFixture();
    const host = createHost();
    const tab = new NumberSuiteSettingTab(new App(), host as never);
    tab.display();
    try {
      expect(tab.getSettingDefinitions()).toEqual([]);
      expect([...tab.containerEl.querySelectorAll('[role="tab"]')].map(({ id }) => id)).toEqual(
        ["general", "headings", "captions", "references", "notes", "cleanup", "views"]
          .map((id) => `number-suite-settings-tab-${id}`),
      );
      expect(tab.containerEl.querySelector('[role="tab"][aria-selected="true"]')?.id)
        .toBe("number-suite-settings-tab-general");
    } finally {
      tab.hide();
    }
  });

  it("loads previous preferences and persists virtual number formats through display controls", async () => {
    const legacy = sanitizeSettings({ showVirtualNumbers: true });
    expect(legacy).toMatchObject({
      bodyHeadingNumberFormat: "scheme", outlineHeadingNumberFormat: "follow-body", referenceHeadingNumberFormat: "scheme",
    });
    const host = createHost();
    const tab = new NumberSuiteSettingTab(new App(), host as never);
    for (const key of ["bodyHeadingNumberFormat", "outlineHeadingNumberFormat", "referenceHeadingNumberFormat"] as const) {
      const control = `views.${key}`;
      await tab.setControlValue(control, "current-only");
      expect(host.updateSettings).toHaveBeenLastCalledWith(expect.any(Function), "immediate");
      expect(sanitizeSettings(host.settings)[key]).toBe("current-only");
      expect(tab.getControlValue(control)).toBe("current-only");
      await expect(tab.setControlValue(control, "invalid")).rejects.toThrow();
    }
    await tab.setControlValue("views.outlineHeadingNumberFormat", "follow-body");
    await expect(tab.setControlValue("views.bodyHeadingNumberFormat", "follow-body")).rejects.toThrow();
  });

  it("round-trips the independent heading reparenting switch", async () => {
    const host = createHost();
    const tab = new NumberSuiteSettingTab(new App(), host as never);
    const control = "views.allowHeadingLevelDragReparenting";
    expect(tab.getControlValue(control)).toBe(false);
    await tab.setControlValue(control, true);
    expect(host.updateSettings).toHaveBeenCalled();
    expect(sanitizeSettings(host.settings).allowHeadingLevelDragReparenting).toBe(true);
    expect(tab.getControlValue(control)).toBe(true);
    await expect(tab.setControlValue(control, "true")).rejects.toThrow();
    await tab.setControlValue(control, false);
    expect(sanitizeSettings(host.settings).allowHeadingLevelDragReparenting).toBe(false);
  });

  it("retains the selected section level when switching back to note-wide caption counts", async () => {
    const host = createHost();
    const tab = new NumberSuiteSettingTab(new App(), host as never);
    expect(tab.getControlValue("captions.countScope")).toBe("note");
    expect(tab.getControlValue("captions.sectionLevel")).toBe("1");
    await tab.setControlValue("captions.countScope", "section");
    await tab.setControlValue("captions.sectionLevel", "9");
    await tab.setControlValue("captions.countScope", "note");
    expect(host.settings.captionSectionLevel).toBe(9);
    await expect(tab.setControlValue("captions.sectionLevel", "10")).rejects.toThrow();
    await expect(tab.setControlValue("captions.countScope", "unknown")).rejects.toThrow();
  });

  it("persists native control changes through the plugin host", async () => {
    const host = createHost();
    const tab = new NumberSuiteSettingTab(new App(), host as never);

    expect(tab.getControlValue("general.language")).toBe("auto");
    expect(tab.getControlValue("general.showVirtualNumbers")).toBe(false);
    await tab.setControlValue("general.language", "zh");
    await tab.setControlValue("general.showVirtualNumbers", true);
    await tab.setControlValue("general.concealStoredNumbers", true);
    await tab.setControlValue("captions.showCaptionNumbers", false);
    await tab.setControlValue("captions.centerFigure", false);
    await tab.setControlValue("captions.centerTable", true);
    await tab.setControlValue("captions.centerEquation", false);
    await tab.setControlValue("captions.centerCode", true);
    await tab.setControlValue("captions.figurePlacement", "below");
    await tab.setControlValue("captions.tablePlacement", "below");
    await tab.setControlValue("captions.equationPlacement", "below");
    await tab.setControlValue("captions.codePlacement", "below");
    await tab.setControlValue("captions.showImageCaptionTooltips", false);
    await tab.setControlValue("references.showCrossReferences", false);
    await tab.setControlValue("notes.showNoteNumbers", false);
    await tab.setControlValue("notes.displayMode", "source");
    await tab.setControlValue("views.excludedFolders", "Private\n/Archive/\nPrivate\nDrafts, final");

    expect(host.settings.language).toBe("zh");
    expect(host.settings.showVirtualNumbers).toBe(true);
    expect(host.settings.concealStoredNumbers).toBe(true);
    expect(host.settings.showCaptionNumbers).toBe(false);
    expect(host.settings.centerFigureCaptions).toBe(false);
    expect(host.settings.centerTableCaptions).toBe(true);
    expect(host.settings.centerEquationCaptions).toBe(false);
    expect(host.settings.centerCodeCaptions).toBe(true);
    expect(host.settings.figureCaptionPlacement).toBe("below");
    expect(host.settings.tableCaptionPlacement).toBe("below");
    expect(host.settings.equationCaptionPlacement).toBe("below");
    expect(host.settings.codeCaptionPlacement).toBe("below");
    expect(host.settings.showImageCaptionTooltips).toBe(false);
    expect(host.settings.showCrossReferences).toBe(false);
    expect(host.settings.showNoteNumbers).toBe(false);
    expect(host.settings.noteDisplayMode).toBe("source");
    expect(host.settings.excludedFolders).toEqual(["Private", "Archive", "Drafts, final"]);
    expect(host.updateSettings.mock.calls.map(([, persistence]) => persistence))
      .toEqual([...Array<string>(16).fill("immediate"), "scheduled"]);
  });

  it("rejects invalid values instead of silently persisting them", async () => {
    const host = createHost();
    const tab = new NumberSuiteSettingTab(new App(), host as never);

    await expect(tab.setControlValue("general.language", "automatic")).rejects.toThrow(
      "Invalid value",
    );
    await expect(tab.setControlValue("views.virtualOpacity", 2)).rejects.toThrow("Invalid value");
    await expect(tab.setControlValue("notes.displayMode", "numbers")).rejects.toThrow("Invalid value");
    await expect(tab.setControlValue("captions.figurePlacement", "sideways"))
      .rejects.toThrow("Invalid value");
    expect(host.settings).toEqual(DEFAULT_SETTINGS);
  });

  it("shows a future-schema warning and disables imperative setting controls", () => {
    const host = createHost({ state: "incompatible", error: null, schemaVersion: 2 });
    const tab = new NumberSuiteSettingTab(new App(), host as never);
    const container = document.createElement("div");
    installDomHelpers(container);
    const surface = tab as unknown as {
      renderSaveStatus: (target: HTMLElement, t: ReturnType<typeof createTranslator>) => () => void;
      applyReadOnlyState: (target: HTMLElement) => void;
    };

    const cleanup = surface.renderSaveStatus(container, createTranslator("en"));
    const row = container.querySelector<HTMLElement>(".number-suite-settings-save-status");
    const editable = container.createEl("input");
    surface.applyReadOnlyState(container);

    expect(row?.hidden).toBe(false);
    expect(row?.getAttribute("role")).toBe("alert");
    expect(row?.textContent).toContain("newer Number Suite data version (2)");
    expect(row?.querySelector("button")?.hidden).toBe(true);
    expect(editable.disabled).toBe(true);
    expect(container.classList.contains("number-suite-settings-read-only")).toBe(true);
    cleanup();
  });
});

function installDomHelpers(element: HTMLElement): void {
  const append = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    options?: string | DomElementInfo,
  ): HTMLElementTagNameMap[K] => {
    const child = document.createElement(tag);
    installDomHelpers(child);
    if (typeof options === "string") child.className = options;
    else if (options != null) {
      if (options.cls != null) {
        child.className = Array.isArray(options.cls) ? options.cls.join(" ") : options.cls;
      }
      if (typeof options.text === "string") child.textContent = options.text;
      else if (options.text != null) child.append(options.text);
    }
    element.append(child);
    return child;
  };
  element.createDiv = (options) => append("div", options);
  element.createSpan = (options) => append("span", options);
  element.createEl = ((tag, options) => append(tag, options)) as HTMLElement["createEl"];
  element.addClass = (...classes) => element.classList.add(...classes);
}
