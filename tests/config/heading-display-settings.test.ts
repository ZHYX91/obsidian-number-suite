import { describe, expect, it } from "vitest";

import { applySettingsControlValue } from "../../src/app/settings-control-contract";
import { settingsImpact } from "../../src/app/settings-impact";
import { cloneSettings, DEFAULT_SETTINGS, normalizePluginData, sanitizeSettings } from "../../src/config/settings";

describe("stored heading number recognition", () => {
  it("retains the previous default and existing settings", () => {
    expect(sanitizeSettings({}).concealScope).toBe("templates");
    expect(sanitizeSettings({ concealScope: "plugin" }).concealScope).toBe("plugin");
    expect(sanitizeSettings({ concealScope: "templates" }).concealScope).toBe("templates");
    expect(sanitizeSettings({ concealScope: "unknown" }).concealScope).toBe("templates");
  });

  it("accepts and reloads common concealment independently of write and cleanup settings", () => {
    const initial = { ...DEFAULT_SETTINGS, cleanupScope: "plugin" as const };
    const next = cloneSettings(initial);
    applySettingsControlValue(next, "general.concealScope", "common");
    expect(settingsImpact(initial, next)).toEqual(new Set(["editor", "reading", "outline", "map"]));
    expect(next.concealScope).toBe("common");
    expect(next.cleanupScope).toBe("plugin");
    expect(normalizePluginData({ schemaVersion: 1, settings: next })).toMatchObject({
      state: "writable",
      data: { settings: { concealScope: "common", cleanupScope: "plugin" } },
    });
  });

  it("refreshes Outline and the map only when their effective number format changes", () => {
    const initial = cloneSettings(DEFAULT_SETTINGS);
    const explicit = cloneSettings(initial);
    applySettingsControlValue(explicit, "views.outlineHeadingNumberFormat", "scheme");
    expect(settingsImpact(initial, explicit).size).toBe(0);

    const revised = cloneSettings(explicit);
    applySettingsControlValue(revised, "views.bodyHeadingNumberFormat", "current-only");
    expect(settingsImpact(explicit, revised)).toEqual(new Set(["editor", "reading"]));
    applySettingsControlValue(revised, "views.outlineHeadingNumberFormat", "follow-body");
    expect(settingsImpact(explicit, revised)).toEqual(new Set(["editor", "reading", "outline", "map"]));

    const outlineOnly = cloneSettings(initial);
    applySettingsControlValue(outlineOnly, "views.outlineHeadingNumberFormat", "current-only");
    expect(settingsImpact(initial, outlineOnly)).toEqual(new Set(["outline", "map"]));
  });
});
