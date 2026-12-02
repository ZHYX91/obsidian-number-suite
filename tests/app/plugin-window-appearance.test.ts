// @vitest-environment happy-dom

import type { App, Command, PluginManifest } from "obsidian";
import { expect, it, vi } from "vitest";

vi.mock("obsidian", async (importOriginal) => {
  const host = await importOriginal<typeof import("../mocks/obsidian")>();
  return {
    ...host,
    ItemView: class {},
    Plugin: class extends host.Component {
      constructor(public app: App, public manifest: PluginManifest) { super(); }
      loadData() { return { schemaVersion: 1, settings: { virtualOpacity: 0.45, virtualGapEm: 0.6 } }; }
      registerEditorExtension() {}
      registerMarkdownPostProcessor() {}
      registerView() {}
      addSettingTab() {}
      addCommand(command: Command) { return command; }
      addRibbonIcon() { return document.createElement("button"); }
    },
  };
});

import NumberSuitePlugin from "../../src/app/plugin";

it("applies the saved appearance to existing and newly opened windows and clears it on unload", async () => {
  const opened = new EventTarget();
  const windows: Document[] = [];
  const app = {
    vault: { on: vi.fn() },
    metadataCache: { on: vi.fn() },
    workspace: {
      containerEl: document.body,
      onLayoutReady: vi.fn(),
      getLeavesOfType: () => [],
      iterateAllLeaves: (visit: (leaf: { view: { containerEl: HTMLElement } }) => void) => {
        for (const owner of windows) visit({ view: { containerEl: owner.body } });
      },
      on: (name: string, callback: (leaf: unknown, owner: { document: Document }) => void) => {
        if (name === "window-open") opened.addEventListener(name, (event) => callback(null, (event as CustomEvent<{ document: Document }>).detail));
      },
    },
  } as unknown as App;
  const plugin = new NumberSuitePlugin(app, { id: "number-suite", dir: ".obsidian/plugins/number-suite" } as PluginManifest);
  const before = document.implementation.createHTMLDocument("already open");
  const after = document.implementation.createHTMLDocument("newly opened");
  const appearance = (owner: Document) => ["--number-suite-virtual-opacity", "--number-suite-virtual-gap"]
    .map((property) => owner.body.style.getPropertyValue(property));
  windows.push(before);
  try {
    await plugin.onload();
    expect(appearance(document)).toEqual(["0.45", "0.6em"]);
    expect(appearance(before)).toEqual(["0.45", "0.6em"]);
    expect(appearance(after)).toEqual(["", ""]);
    windows.push(after);
    opened.dispatchEvent(new CustomEvent("window-open", { detail: { document: after } }));
    expect(appearance(after)).toEqual(["0.45", "0.6em"]);
  } finally {
    plugin.onunload();
    plugin.unload();
  }
  for (const owner of [document, before, after]) expect(appearance(owner)).toEqual(["", ""]);
});
