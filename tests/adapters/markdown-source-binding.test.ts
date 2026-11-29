import { describe, expect, it } from "vitest";
import { MarkdownView, TFile, type App, type WorkspaceLeaf } from "obsidian";

import { readBoundMarkdownSource } from "../../src/adapters/markdown-source-binding";

function view(file: TFile, source: string): MarkdownView {
  return Object.assign(Object.create(MarkdownView.prototype) as MarkdownView, {
    editor: { getValue: () => source },
    file,
  });
}

describe("Markdown source binding", () => {
  it.each(["preferred", "active", "only"])("reads the displayed Markdown of the %s Reading pane", async (binding) => {
    const file = new (TFile as unknown as new (path: string) => TFile)("Note.md");
    const reading = Object.assign(view(file, "# Hidden editor"), {
      getMode: () => "preview", getViewData: () => "# Displayed",
    });
    const leaf = { view: reading } as unknown as WorkspaceLeaf;
    Object.assign(reading, { leaf });
    const app = { workspace: {
      iterateAllLeaves: (visit: (item: WorkspaceLeaf) => void) => visit(leaf),
      getActiveViewOfType: () => binding === "active" ? reading : null,
    } } as unknown as App;
    await expect(readBoundMarkdownSource(app, file, binding === "preferred" ? leaf : null))
      .resolves.toEqual({ leaf, source: "# Displayed" });
  });

  it("keeps an existing preferred same-file pane ahead of another active pane", async () => {
    const FileConstructor = TFile as unknown as new (path: string) => TFile;
    const file = new FileConstructor("Same.md");
    const preferredView = view(file, "# Preferred");
    const activeView = view(file, "# Active");
    const preferred = { view: preferredView } as unknown as WorkspaceLeaf;
    const active = { view: activeView } as unknown as WorkspaceLeaf;
    Object.assign(preferredView, { leaf: preferred });
    Object.assign(activeView, { leaf: active });
    const app = {
      workspace: {
        iterateAllLeaves: (callback: (leaf: WorkspaceLeaf) => void) => {
          callback(preferred);
          callback(active);
        },
        getActiveViewOfType: () => activeView,
      },
      vault: { cachedRead: async () => "# Disk" },
    } as unknown as App;

    await expect(readBoundMarkdownSource(app, file, preferred)).resolves.toEqual({
      leaf: preferred,
      source: "# Preferred",
    });
  });

  it("reads the current file's buffer when a preferred pane still holds a retired same-path file", async () => {
    const FileConstructor = TFile as unknown as new (path: string) => TFile;
    const file = new FileConstructor("Same.md");
    const retired = { view: view(new FileConstructor("Same.md"), "# Deleted note") } as unknown as WorkspaceLeaf;
    const current = { view: view(file, "# Recreated note") } as unknown as WorkspaceLeaf;
    const app = { workspace: {
      iterateAllLeaves: (visit: (leaf: WorkspaceLeaf) => void) => [retired, current].forEach(visit),
      getActiveViewOfType: () => null,
    } } as unknown as App;
    await expect(readBoundMarkdownSource(app, file, retired)).resolves.toEqual({ leaf: current, source: "# Recreated note" });
  });

  it("uses the active same-file pane when no preferred pane remains", async () => {
    const FileConstructor = TFile as unknown as new (path: string) => TFile;
    const file = new FileConstructor("Same.md");
    const activeView = view(file, "# Active");
    const active = { view: activeView } as unknown as WorkspaceLeaf;
    Object.assign(activeView, { leaf: active });
    const app = {
      workspace: {
        iterateAllLeaves: (callback: (leaf: WorkspaceLeaf) => void) => callback(active),
        getActiveViewOfType: () => activeView,
      },
      vault: { cachedRead: async () => "# Disk" },
    } as unknown as App;

    await expect(readBoundMarkdownSource(app, file, null)).resolves.toEqual({
      leaf: active,
      source: "# Active",
    });
  });

  it("uses the unique same-file pane when it is not active", async () => {
    const FileConstructor = TFile as unknown as new (path: string) => TFile;
    const file = new FileConstructor("Same.md");
    const onlyView = view(file, "# Only");
    const only = { view: onlyView } as unknown as WorkspaceLeaf;
    Object.assign(onlyView, { leaf: only });
    const app = {
      workspace: {
        iterateAllLeaves: (callback: (leaf: WorkspaceLeaf) => void) => callback(only),
        getActiveViewOfType: () => null,
      },
      vault: { cachedRead: async () => "# Disk" },
    } as unknown as App;

    await expect(readBoundMarkdownSource(app, file, null)).resolves.toEqual({
      leaf: only,
      source: "# Only",
    });
  });

  it("falls back to disk when multiple panes exist and none is bound or active", async () => {
    const FileConstructor = TFile as unknown as new (path: string) => TFile;
    const file = new FileConstructor("Same.md");
    const first = { view: view(file, "# First") } as unknown as WorkspaceLeaf;
    const second = { view: view(file, "# Second") } as unknown as WorkspaceLeaf;
    const app = {
      workspace: {
        iterateAllLeaves: (callback: (leaf: WorkspaceLeaf) => void) => {
          callback(first);
          callback(second);
        },
        getActiveViewOfType: () => null,
      },
      vault: { cachedRead: async () => "# Disk" },
    } as unknown as App;

    await expect(readBoundMarkdownSource(app, file, null)).resolves.toEqual({
      leaf: null,
      source: "# Disk",
    });
  });
});
