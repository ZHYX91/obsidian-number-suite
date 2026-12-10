import { describe, expect, it } from "vitest";
import {
  cloneSettings,
  DEFAULT_SETTINGS,
  normalizePluginData,
  sanitizeSettings,
} from "../../src/config/settings";
import {
  applySettingsControlValue,
  getSettingsControlValue,
} from "../../src/app/settings-control-contract";
import { settingsImpact } from "../../src/app/settings-impact";

describe("native Wiki link enhancement setting", () => {
  it("is off by default, including for existing saved settings without the new field", () => {
    expect(DEFAULT_SETTINGS.enhanceNativeWikiHeadingLinks).toBe(false);
    const data = normalizePluginData({
      schemaVersion: 1,
      settings: { showCrossReferences: true },
    });
    expect(data.state).toBe("writable");
    if (data.state === "writable") {
      expect(data.data.settings.enhanceNativeWikiHeadingLinks).toBe(false);
    }
  });

  it("preserves both explicit true and explicit false across sanitization", () => {
    expect(sanitizeSettings({ enhanceNativeWikiHeadingLinks: true }).enhanceNativeWikiHeadingLinks).toBe(true);
    expect(sanitizeSettings({ enhanceNativeWikiHeadingLinks: false }).enhanceNativeWikiHeadingLinks).toBe(false);
    expect(sanitizeSettings({ enhanceNativeWikiHeadingLinks: "yes" }).enhanceNativeWikiHeadingLinks).toBe(false);
  });

  it("has an independent UI control and refreshes only display consumers", () => {
    const key = "references.enhanceNativeWikiHeadingLinks";
    const settings = cloneSettings(DEFAULT_SETTINGS);
    applySettingsControlValue(settings, key, true);
    expect(settings.enhanceNativeWikiHeadingLinks).toBe(true);
    expect(settings.showCrossReferences).toBe(DEFAULT_SETTINGS.showCrossReferences);
    expect(settingsImpact(DEFAULT_SETTINGS, settings)).toEqual(new Set(["editor", "reading", "tooltip"]));
    expect(getSettingsControlValue(settings, key)).toBe(true);
    applySettingsControlValue(settings, key, false);
    expect(settings.enhanceNativeWikiHeadingLinks).toBe(false);
  });
});
