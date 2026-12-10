import { beforeEach, describe, expect, it, vi } from "vitest";

import { MarkdownView, Notice, TFile, TFolder, type App } from "obsidian";

import type { BatchPersistence } from "../../src/adapters/obsidian/batch-execution";
import { BatchController } from "../../src/commands/batch";
import { DEFAULT_SETTINGS, type LastBatchSnapshot } from "../../src/config/settings";
import { createTranslator, type Translate } from "../../src/config/i18n";
import { digestText } from "../../src/core/text-digest";
import type { PreviewDocument, PreviewModalOptions } from "../../src/ui/preview-modal";
import type { BatchModal, BatchPreview, BatchScope } from "../../src/ui/batch-modals";

type PreparePreview = ConstructorParameters<typeof BatchModal>[3];
const modal = vi.hoisted(() => ({
  prepare: null as PreparePreview | null,
  options: null as BatchPreview | null,
  discard: null as (() => Promise<void>) | null,
}));

vi.mock("../../src/ui/batch-modals", () => ({
  BatchModal: class {
    constructor(_app: App, _translate: Translate, _owner: AbortSignal, prepare: PreparePreview) { modal.prepare = prepare; }
    open(): void {}
  },
  confirmDiscardBatchRecovery(_app: App, _translate: Translate, _signal: AbortSignal, discard: () => Promise<void>) {
    modal.discard = discard;
  },
}));

async function snapshot(contents: Readonly<Record<string, string>>): Promise<LastBatchSnapshot> {
  return {
    createdAt: "2026-08-08T00:00:00.000Z",
    operation: "write",
    status: "applied",
    files: await Promise.all(Object.entries(contents).map(async ([path, after]) => ({
      path,
      before: `before:${path}`,
      afterHash: await digestText(after),
    }))),
  };
}

function harness(
  initial: Readonly<Record<string, string>>,
  initialSnapshot: LastBatchSnapshot | null = null,
  excludedFolders: string[] = [],
) {
  const contents = new Map(Object.entries(initial));
  const FileConstructor = TFile as unknown as new (path: string) => TFile;
  const files = new Map([...contents.keys()].map((path) => [path, new FileConstructor(path)]));
  const folders = new Map<string, TFolder>();
  let stored: LastBatchSnapshot | null = initialSnapshot;
  let processHook: ((path: string, call: number) => void | Promise<void>) | null = null;
  let processBeforeCommitHook: ((path: string, call: number) => void | Promise<void>) | null = null;
  let processAfterHook: ((path: string, call: number) => void | Promise<void>) | null = null;
  let persistenceHook: ((next: LastBatchSnapshot | null, call: number) => void | Promise<void>) | null = null;
  let readHook: ((file: TFile) => void | Promise<void>) | null = null;
  let processCalls = 0;
  let persistenceCalls = 0;
  const persistedSnapshots: Array<LastBatchSnapshot | null> = [];
  const leaves: Array<{ view: MarkdownView }> = [];
  const cachedSources = new Map<string, string>();
  const vault = {
    getAbstractFileByPath: (path: string) => files.get(path) ?? folders.get(path) ?? null,
    getMarkdownFiles: vi.fn(() => [...files.values()]),
    cachedRead: async (file: TFile) => {
      const source = contents.get(file.path) ?? "";
      await readHook?.(file);
      return cachedSources.get(file.path) ?? source;
    },
    read: async (file: TFile) => {
      const source = contents.get(file.path) ?? "";
      await readHook?.(file);
      return source;
    },
    process: async (file: TFile, transform: (current: string) => string) => {
      processCalls += 1;
      await processHook?.(file.path, processCalls);
      const current = contents.get(file.path);
      if (current == null) throw new Error(`Missing ${file.path}`);
      const next = transform(current);
      await processBeforeCommitHook?.(file.path, processCalls);
      contents.set(file.path, next);
      await processAfterHook?.(file.path, processCalls);
      return next;
    },
  };
  const app = {
    vault,
    workspace: {
      iterateAllLeaves: (callback: (leaf: { view: MarkdownView }) => void) => leaves.forEach(callback),
    },
  } as unknown as App;
  const archiveLastBatch = vi.fn(async (_snapshot: LastBatchSnapshot) => "recovery-discarded-fixture.json");
  const persistence: BatchPersistence = {
    ensureLoaded: async () => undefined,
    getLastBatch: () => stored,
    archiveLastBatch,
    setLastBatch: async (next) => {
      persistenceCalls += 1;
      stored = next;
      persistedSnapshots.push(next);
      await persistenceHook?.(next, persistenceCalls);
    },
  };
  return {
    contents,
    cachedSources,
    archiveLastBatch,
    controller: new BatchController(app, () => ({ ...DEFAULT_SETTINGS, excludedFolders, selectedSchemeId: "hierarchical" }), persistence),
    getMarkdownFiles: vault.getMarkdownFiles,
    addFolder: (path: string, children: Array<TFile | TFolder> = []) => {
      const folder = Object.assign(Object.create(TFolder.prototype) as TFolder, { path, children });
      folders.set(path, folder);
      return { folder, label: path };
    },
    reloadController: (ensureLoaded = persistence.ensureLoaded) => new BatchController(app, () => DEFAULT_SETTINGS,
      { ...persistence, ensureLoaded }),
    addView: (path: string, initialValue: string) => {
      const view = new MarkdownView({} as never);
      view.file = files.get(path) ?? null;
      let buffer = initialValue;
      const save = vi.fn(async () => {
        const currentPath = view.file?.path;
        if (currentPath != null) contents.set(currentPath, buffer);
      });
      Object.assign(view, { editor: { getValue: () => buffer }, save });
      leaves.push({ view });
      return { view, save, setBuffer: (next: string) => { buffer = next; } };
    },
    getFile: (path: string) => files.get(path) ?? null,
    getStored: () => stored,
    persistedSnapshots,
    processCalls: () => processCalls,
    renameFile: (path: string, nextPath: string) => {
      const file = files.get(path);
      if (file == null) throw new Error(`Missing ${path}`);
      const content = contents.get(path);
      files.delete(path);
      contents.delete(path);
      file.path = nextPath;
      files.set(nextPath, file);
      if (content != null) contents.set(nextPath, content);
    },
    replaceFile: (path: string) => {
      const replacement = new FileConstructor(path);
      files.set(path, replacement);
      return replacement;
    },
    setPersistenceHook: (hook: typeof persistenceHook) => { persistenceHook = hook; },
    setReadHook: (hook: typeof readHook) => { readHook = hook; },
    setProcessHook: (hook: typeof processHook) => { processHook = hook; },
    setProcessBeforeCommitHook: (hook: typeof processBeforeCommitHook) => { processBeforeCommitHook = hook; },
    setProcessAfterHook: (hook: typeof processAfterHook) => { processAfterHook = hook; },
  };
}

function applyHarness(diskSource: string, bufferSource: string) {
  const contents = new Map([["a.md", diskSource]]);
  const FileConstructor = TFile as unknown as new (path: string) => TFile;
  const file = new FileConstructor("a.md");
  const view = new MarkdownView({} as never);
  view.file = file;
  const leaves: Array<{ view: MarkdownView }> = [{ view }];
  let afterRead: (() => void) | null = null;
  const save = vi.fn(async () => { contents.set(file.path, bufferSource); });
  Object.assign(view, {
    editor: { getValue: () => bufferSource },
    save,
  });
  let stored: LastBatchSnapshot | null = null;
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) => path === file.path ? file : null,
      read: async (target: TFile) => { afterRead?.(); return contents.get(target.path) ?? ""; },
      process: async (target: TFile, transform: (current: string) => string) => {
        const current = contents.get(target.path) ?? "";
        const next = transform(current);
        contents.set(target.path, next);
        return next;
      },
    },
    workspace: {
      iterateAllLeaves: (callback: (leaf: { view: MarkdownView }) => void) => {
        leaves.forEach(callback);
      },
    },
  } as unknown as App;
  const persistence: BatchPersistence = {
    ensureLoaded: async () => undefined,
    getLastBatch: () => stored,
    setLastBatch: async (next) => { stored = next; },
    archiveLastBatch: async () => { throw new Error("Unexpected recovery archive"); },
  };
  return {
    contents,
    controller: new BatchController(app, () => DEFAULT_SETTINGS, persistence),
    getStored: () => stored,
    file,
    leaves,
    save,
    setAfterRead: (hook: typeof afterRead) => { afterRead = hook; },
    view,
  };
}

function previewDocument(source: string, result: string, path = "a.md"): PreviewDocument {
  return {
    path,
    plan: { operation: "write", source, result, changes: [], warnings: [] },
  };
}

async function applyPreview(controller: BatchController, document: PreviewDocument): Promise<void> {
  await applyPreviews(controller, [document]);
}

async function applyPreviews(
  controller: BatchController,
  documents: readonly PreviewDocument[],
  translate: Translate = (key) => key,
): Promise<void> {
  const apply = Reflect.get(controller, "apply") as (
    nextDocuments: readonly PreviewDocument[],
    operation: "write",
    translate: Translate,
    bindings: ReadonlyMap<string, TFile>,
  ) => Promise<void>;
  const app = Reflect.get(controller, "app") as App;
  const bindings = new Map(documents.map((document) => [
    document.path, app.vault.getAbstractFileByPath(document.path) as TFile,
  ]));
  await apply.call(controller, documents, "write", translate, bindings);
}

beforeEach(() => {
  modal.prepare = null;
  modal.options = null;
  modal.discard = null;
  (Notice as unknown as { readonly messages: string[] }).messages.length = 0;
});

describe("BatchController preview", () => {
  async function preview(controller: BatchController, operation: "write" | "remove" = "write",
    signal = new AbortController().signal, scope: BatchScope = { folder: null, label: "vault" }): Promise<void> {
    controller.open((key) => key);
    if (!modal.prepare) throw new Error("Expected a batch setup");
    modal.options = await modal.prepare(scope, operation, signal);
  }

  function currentPreview(): PreviewModalOptions {
    if (modal.options == null) throw new Error("Expected a batch preview");
    return modal.options;
  }

  async function leavePendingRecovery() {
    const test = harness({ "work/a.md": "# A", "work/b.md": "# B", "other/c.md": "# C" });
    const scope = test.addFolder("work", [test.getFile("work/a.md")!, test.getFile("work/b.md")!]);
    test.setProcessHook((path, call) => {
      if (path === "work/b.md" && call === 2) test.contents.set(path, "# External edit");
      if (path === "work/a.md" && call === 3) throw new Error("Controlled rollback failure");
    });
    await preview(test.controller, "write", new AbortController().signal, scope);
    const first = currentPreview();
    const after = first.documents.find(({ path }) => path === "work/a.md")?.plan.result;
    expect(after).toBeDefined();
    await first.onConfirm(first.documents);
    expect(test.contents.get("work/a.md")).toBe(after);
    expect(test.contents.get("work/b.md")).toBe("# External edit");
    expect(test.getStored()?.status).toBe("pending");
    expect(test.processCalls()).toBe(3);
    return test;
  }

  it("retains unresolved recovery when a new folder preview is confirmed", async () => {
    const test = await leavePendingRecovery();
    const recovery = test.getStored();
    const other = test.addFolder("other", [test.getFile("other/c.md")!]);
    await preview(test.controller, "write", new AbortController().signal, other);
    const second = currentPreview();
    await second.onConfirm(second.documents);
    expect(test.processCalls()).toBe(3);
    expect(test.contents.get("other/c.md")).toBe("# C");
    expect(test.getStored()).toBe(recovery);
  });

  it("restores an unresolved write without touching an unwritten note that changed", async () => {
    const test = await leavePendingRecovery();
    await test.controller.undo((key) => key);
    expect(test.contents.get("work/a.md")).toBe("# A");
    expect(test.contents.get("work/b.md")).toBe("# External edit");
    expect(test.getStored()).toBeNull();
  });

  it("does not undo into a same-path replacement with the batch output as its contents", async () => {
    const test = harness({ "a.md": "# A" });
    await preview(test.controller);
    const offered = currentPreview();
    await offered.onConfirm(offered.documents);
    const after = test.contents.get("a.md");
    expect(after).toBeDefined();
    test.renameFile("a.md", "archived.md");
    test.replaceFile("a.md");
    test.contents.set("a.md", after!);
    const recovery = test.getStored();
    await test.controller.undo((key) => key);
    expect(test.contents.get("a.md")).toBe(after);
    expect(test.contents.get("archived.md")).toBe(after);
    expect(test.processCalls()).toBe(1);
    expect(test.getStored()).toBe(recovery);
  });

  it("archives confirmed recovery before clearing it and does not write notes", async () => {
    const test = await leavePendingRecovery();
    const recovery = test.getStored();
    const before = [...test.contents];
    await test.controller.discardPendingRecovery((key) => key);
    expect(test.archiveLastBatch).not.toHaveBeenCalled();
    expect(test.getStored()).toBe(recovery);

    test.archiveLastBatch.mockRejectedValueOnce(new Error("Archive storage unavailable"));
    await modal.discard!();
    expect(test.getStored()).toBe(recovery);

    await test.controller.discardPendingRecovery((key) => key);
    test.archiveLastBatch.mockImplementationOnce(async () => {
      expect(test.getStored()).toBe(recovery);
      return "recovery-discarded-fixture.json";
    });
    await modal.discard!();
    expect(test.archiveLastBatch).toHaveBeenLastCalledWith(recovery);
    expect(test.getStored()).toBeNull();
    expect([...test.contents]).toEqual(before);
    expect(test.processCalls()).toBe(3);
  });

  it("reports the recovery archive before clearing settles and stays silent after unload", async () => {
    const test = await leavePendingRecovery();
    await test.controller.discardPendingRecovery((key) => key);
    const messages = (Notice as unknown as { readonly messages: string[] }).messages;
    messages.length = 0;
    let finishClear!: () => void;
    const clearing = new Promise<void>((resolve) => { finishClear = resolve; });
    const clearEntered = vi.fn(() => clearing);
    test.setPersistenceHook(async (next) => {
      if (next == null) await clearEntered();
    });

    const discard = modal.discard!();
    try {
      await vi.waitFor(() => expect(clearEntered).toHaveBeenCalledOnce());
      expect(messages).toEqual(["notice.batchRecoveryArchived"]);
      test.controller.dispose();
    } finally {
      finishClear();
      await discard;
    }
    expect(messages).toEqual(["notice.batchRecoveryArchived"]);
    expect(test.getStored()).toBeNull();
  });

  it("keeps newer recovery if an old discard prompt is confirmed", async () => {
    const test = await leavePendingRecovery();
    await test.controller.discardPendingRecovery((key) => key);
    const confirm = modal.discard!;
    await test.controller.undo((key) => key);
    const scope = test.addFolder("other", [test.getFile("other/c.md")!]);
    await preview(test.controller, "write", new AbortController().signal, scope);
    const second = currentPreview();
    await second.onConfirm(second.documents);
    const recovery = test.getStored();
    expect(recovery?.status).toBe("applied");
    await confirm();
    expect(test.getStored()).toBe(recovery);
    expect(test.archiveLastBatch).not.toHaveBeenCalled();
  });

  it("counts every inspected source and keeps warning-only files outside recovery", async () => {
    const test = harness({ "a.md": "# Alpha", "b.md": "#", "c.md": "Plain text" });
    await preview(test.controller);
    const shown = currentPreview();
    expect(modal.options?.checkedCount).toBe(3);
    expect(shown.documents.map(({ path }) => path)).toEqual(["a.md", "b.md"]);
    await shown.onConfirm(shown.documents);
    expect(test.getStored()?.files.map(({ path }) => path)).toEqual(["a.md"]);
  });

  it("returns an empty review and stops scanning a cancelled request", async () => {
    const test = harness({ "a.md": "Plain text", "b.md": "More text" });
    await preview(test.controller);
    expect(modal.options).toMatchObject({ checkedCount: 2, documents: [] });
    const abort = new AbortController();
    const read = vi.fn(() => abort.abort());
    test.setReadHook(read);
    await preview(test.controller, "write", abort.signal);
    expect(modal.options).toBeNull();
    expect(read).toHaveBeenCalledOnce();
    expect(test.processCalls()).toBe(0);
  });

  it("counts only Markdown sources inside the selected folder after exclusions", async () => {
    const test = harness({ "work/a.MD": "# A", "work/nested/b.Md": "Plain text",
      "work/image.png": "image", "work/private/c.md": "# Private", "workspace/d.md": "# Different folder" }, null, ["work/private"]);
    const nested = test.addFolder("work/nested", [test.getFile("work/nested/b.Md")!]);
    const excluded = test.addFolder("work/private");
    Object.defineProperty(excluded.folder, "children", { get() { throw new Error("traversed an excluded folder"); } });
    const selected = test.addFolder("work", [nested.folder, excluded.folder, test.getFile("work/a.MD")!,
      test.getFile("work/image.png")!, test.getFile("workspace/d.md")!]);
    const read = vi.fn<(file: TFile) => void>();
    test.setReadHook(read);
    await preview(test.controller, "write", new AbortController().signal, selected);
    expect(test.getMarkdownFiles).not.toHaveBeenCalled();
    expect(modal.options?.checkedCount).toBe(2);
    expect(read.mock.calls.map(([file]) => file.path)).toEqual(["work/a.MD", "work/nested/b.Md"]);
    test.addFolder("work");
    await preview(test.controller, "write", new AbortController().signal, selected);
    expect(modal.options).toBeNull();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("refuses a folder preview after its target folder is excluded", async () => {
    const excluded: string[] = [];
    const test = harness({ "work/a.md": "# A" }, null, excluded);
    const scope = test.addFolder("work", [test.getFile("work/a.md")!]);
    await preview(test.controller, "write", new AbortController().signal, scope);
    const shown = currentPreview();
    expect(shown.documents.map(({ path }) => path)).toEqual(["work/a.md"]);
    excluded.push("work");
    expect(await shown.onConfirm(shown.documents)).toBe(false);
    expect(test.processCalls()).toBe(0);
    expect(test.persistedSnapshots).toEqual([]);
    expect(test.contents.get("work/a.md")).toBe("# A");
  });

  it("rolls back earlier writes if a target becomes excluded while waiting for Vault.process", async () => {
    const excluded: string[] = [];
    const original = { "a.md": "# A", "work/b.md": "# B" };
    const test = harness(original, null, excluded);
    await preview(test.controller);
    test.setProcessHook((path) => {
      if (path === "work/b.md") excluded.push("work");
    });
    const shown = currentPreview();
    expect(await shown.onConfirm(shown.documents)).toEqual({ message: "notice.batchChanged", stale: true });
    expect(Object.fromEntries(test.contents)).toEqual(original);
    expect(test.getStored()).toBeNull();
  });

  it("reports a stale disk revision to the open preview without applying", async () => {
    const test = harness({ "a.md": "# Alpha" });
    await preview(test.controller);
    const shown = currentPreview();
    test.contents.set("a.md", "# New revision");
    expect(await shown.onConfirm(shown.documents)).toBe(false);
    expect(test.processCalls()).toBe(0);
    expect(test.getStored()).toBeNull();
  });

  it("retains a retryable failure when recovery storage cannot be written", async () => {
    const test = harness({ "a.md": "# Alpha" });
    await preview(test.controller);
    const shown = currentPreview();
    test.setPersistenceHook((snapshot) => {
      if (snapshot?.status === "pending") throw new Error("Storage temporarily unavailable");
    });
    expect(await shown.onConfirm(shown.documents)).toEqual({ message: "notice.batchFailed", stale: false });
    expect(test.processCalls()).toBe(0);
    test.setPersistenceHook(null);
    await shown.onConfirm(shown.documents);
    expect(test.getStored()?.status).toBe("applied");
  });

  it("applies the production plan to the original file after preview", async () => {
    const test = harness({ "a.md": "# Alpha" });
    await preview(test.controller);
    const shown = currentPreview();
    expect(shown.documents[0]?.plan.result).not.toBe("# Alpha");

    await shown.onConfirm(shown.documents);

    expect(test.contents.get("a.md")).toBe(shown.documents[0]?.plan.result);
    expect(test.processCalls()).toBe(1);
    expect(test.getStored()?.status).toBe("applied");
  });

  it("rejects a same-path same-content replacement made after preview", async () => {
    const test = harness({ "a.md": "# Alpha", "b.md": "# Beta" });
    await preview(test.controller);
    const shown = currentPreview();
    const original = test.getFile("a.md");
    expect(test.replaceFile("a.md")).not.toBe(original);

    await shown.onConfirm(shown.documents);

    expect(test.processCalls()).toBe(0);
    expect(test.contents).toEqual(new Map([["a.md", "# Alpha"], ["b.md", "# Beta"]]));
    expect(test.persistedSnapshots).toEqual([]);
    expect((Notice as unknown as { messages: string[] }).messages).toContain("notice.batchChanged");
  });

  it("rejects a renamed original even when its old path has an identical replacement", async () => {
    const test = harness({ "a.md": "# Alpha" });
    await preview(test.controller);
    const shown = currentPreview();
    test.renameFile("a.md", "moved.md");
    test.replaceFile("a.md");
    test.contents.set("a.md", "# Alpha");

    await shown.onConfirm(shown.documents);

    expect(test.processCalls()).toBe(0);
    expect(test.contents).toEqual(new Map([["moved.md", "# Alpha"], ["a.md", "# Alpha"]]));
    expect(test.persistedSnapshots).toEqual([]);
    expect((Notice as unknown as { messages: string[] }).messages).toContain("notice.batchChanged");
  });

  it.each(["replace", "rename"] as const)("rejects %s during the original preview read", async (change) => {
    const test = harness({ "a.md": "# Alpha" });
    test.setReadHook(() => {
      if (change === "replace") test.replaceFile("a.md");
      else test.renameFile("a.md", "moved.md");
    });

    await preview(test.controller);

    expect(modal.options).toBeNull();
    expect(test.processCalls()).toBe(0);
    expect((Notice as unknown as { messages: string[] }).messages).toContain("notice.batchChanged");
  });

  it("rechecks earlier file bindings before opening a multi-file preview", async () => {
    const test = harness({ "a.md": "# Alpha", "b.md": "# Beta" });
    test.setReadHook((file) => { if (file.path === "b.md") test.replaceFile("a.md"); });

    await preview(test.controller);

    expect(modal.options).toBeNull();
    expect(test.processCalls()).toBe(0);
    expect((Notice as unknown as { messages: string[] }).messages).toContain("notice.batchChanged");
  });

  it("does not follow a later selected file outside its original path during earlier reads", async () => {
    const test = harness({ "a.md": "# Alpha", "b.md": "# Beta" });
    test.setReadHook((file) => { if (file.path === "a.md") test.renameFile("b.md", "moved.md"); });

    await preview(test.controller);

    expect(modal.options).toBeNull();
    expect(test.processCalls()).toBe(0);
    expect(test.contents.get("moved.md")).toBe("# Beta");
    expect((Notice as unknown as { messages: string[] }).messages).toContain("notice.batchChanged");
  });

  it("keeps the original binding when cleanup scope introduces a new changed document", async () => {
    const test = harness({ "a.md": "# 1. Alpha" });
    await preview(test.controller, "remove");
    const shown = currentPreview();
    expect(shown.documents.every((document) => document.plan.result === document.plan.source)).toBe(true);
    const replanned = await shown.onCleanupScopeChange?.("common");
    expect(replanned?.[0]?.plan.result).toBe("# Alpha");
    test.replaceFile("a.md");

    await shown.onConfirm(replanned ?? []);

    expect(test.processCalls()).toBe(0);
    expect(test.contents.get("a.md")).toBe("# 1. Alpha");
    expect(test.persistedSnapshots).toEqual([]);
    expect((Notice as unknown as { messages: string[] }).messages).toContain("notice.batchChanged");
  });

  it("refuses to replan a stale cleanup preview", async () => {
    const test = harness({ "a.md": "# 1. Alpha" });
    await preview(test.controller, "remove");
    const shown = currentPreview();
    test.replaceFile("a.md");

    expect(await shown.onCleanupScopeChange?.("common")).toEqual([]);
    await shown.onConfirm(shown.documents);

    expect(test.processCalls()).toBe(0);
    expect((Notice as unknown as { messages: string[] }).messages).toContain("notice.batchChanged");
  });

  it("reads open target buffers without saving target or unrelated editors", async () => {
    const test = harness({ "a.md": "# Disk A", "b.md": "# Disk B" });
    const target = test.addView("a.md", "# Buffer A");
    const unrelated = test.addView("b.md", "# Buffer B");

    await preview(test.controller);

    expect(target.save).not.toHaveBeenCalled();
    expect(unrelated.save).not.toHaveBeenCalled();
    expect(test.contents.get("a.md")).toBe("# Disk A");
    expect(test.contents.get("b.md")).toBe("# Disk B");
  });

  it("preserves an external disk revision delivered after preview of a dirty editor", async () => {
    const test = harness({ "a.md": "# Initial" });
    const open = test.addView("a.md", "# Local draft");
    await preview(test.controller);
    const shown = currentPreview();
    test.contents.set("a.md", "# External revision");
    await shown.onConfirm(shown.documents);
    expect(test.contents.get("a.md")).toBe("# External revision");
    expect(open.save).not.toHaveBeenCalled();
    expect(test.persistedSnapshots).toEqual([]);
    expect(test.processCalls()).toBe(0);
  });

  it("accepts the same preview once the host has saved its dirty buffer", async () => {
    const test = harness({ "a.md": "# Initial" });
    const open = test.addView("a.md", "# Local draft");
    await preview(test.controller);
    const shown = currentPreview();
    test.contents.set("a.md", "# Local draft");
    await shown.onConfirm(shown.documents);
    expect(open.save).not.toHaveBeenCalled();
    expect(test.contents.get("a.md")).toBe("# 1 Local draft");
  });

  it("fails closed when two panes of one target disagree", async () => {
    const test = harness({ "a.md": "# Disk A" });
    const first = test.addView("a.md", "# Pane A");
    const second = test.addView("a.md", "# Pane B");

    await preview(test.controller);

    expect(first.save).not.toHaveBeenCalled();
    expect(second.save).not.toHaveBeenCalled();
    expect(test.contents.get("a.md")).toBe("# Disk A");
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchChanged");
  });
});

describe("BatchController recovery loading", () => {
  it("loads persisted recovery before reading undo state", async () => {
    const recovery = await snapshot({ "a.md": "after-a" });
    let loaded = false;
    const contents = new Map([["a.md", "after-a"]]);
    const FileConstructor = TFile as unknown as new (path: string) => TFile;
    const file = new FileConstructor("a.md");
    const app = {
      vault: {
        getAbstractFileByPath: () => file,
        read: async () => contents.get("a.md") ?? "",
        process: async (_file: TFile, transform: (current: string) => string) => {
          const next = transform(contents.get("a.md") ?? "");
          contents.set("a.md", next);
          return next;
        },
      },
      workspace: { iterateAllLeaves: () => undefined },
    } as unknown as App;
    const persistence: BatchPersistence = {
      ensureLoaded: async () => { loaded = true; },
      getLastBatch: () => loaded ? recovery : null,
      setLastBatch: async () => undefined,
      archiveLastBatch: async () => { throw new Error("Unexpected recovery archive"); },
    };
    const controller = new BatchController(app, () => DEFAULT_SETTINGS, persistence);

    await controller.undo((key) => key);

    expect(loaded).toBe(true);
    expect(contents.get("a.md")).toBe("before:a.md");
  });
});

describe("BatchController undo", () => {
  it("restores an applied batch and clears its recovery snapshot", async () => {
    const applied = { "a.md": "after-a", "b.md": "after-b" };
    const recovery = await snapshot(applied);
    const test = harness(applied, recovery);

    await test.controller.undo((key) => key);

    expect(test.contents.get("a.md")).toBe("before:a.md");
    expect(test.contents.get("b.md")).toBe("before:b.md");
    expect(test.getStored()).toBeNull();
  });

  it("restores disk even when the read cache still contains the pre-batch text", async () => {
    const applied = { "a.md": "after-a" };
    const test = harness(applied, await snapshot(applied));
    test.cachedSources.set("a.md", "before:a.md");

    await test.controller.undo((key) => key);

    expect(test.contents.get("a.md")).toBe("before:a.md");
    expect(test.getStored()).toBeNull();
  });

  it("keeps recovery when stale cached pre-batch text hides an external edit", async () => {
    const recovery = await snapshot({ "a.md": "after-a" });
    const test = harness({ "a.md": "external edit" }, recovery);
    test.cachedSources.set("a.md", "before:a.md");

    await test.controller.undo((key) => key);

    expect(test.contents.get("a.md")).toBe("external edit");
    expect(test.getStored()).toBe(recovery);
  });

  it("preserves a concurrent edit and retains recovery when a rollback conflicts", async () => {
    const applied = { "a.md": "after-a", "b.md": "after-b" };
    const recovery = await snapshot(applied);
    const test = harness(applied, recovery);
    test.setProcessHook((path, call) => {
      if (path === "b.md" && call === 2) {
        test.contents.set("a.md", "user-edit");
        throw new Error("injected failure");
      }
    });

    await test.controller.undo((key) => key);

    expect(test.contents.get("a.md")).toBe("user-edit");
    expect(test.contents.get("b.md")).toBe("after-b");
    expect(test.getStored()).toEqual({ ...recovery, status: "pending" });
  });

  it("aborts when an open editor cannot be synchronized and leaves disk and recovery untouched", async () => {
    const recovery = await snapshot({ "a.md": "after-a" });
    const test = harness({ "a.md": "after-a" }, recovery);
    const open = test.addView("a.md", "unsaved edit");

    await test.controller.undo((key) => key);

    expect(test.contents.get("a.md")).toBe("after-a");
    expect(open.save).not.toHaveBeenCalled();
    expect(test.getStored()).toBe(recovery);
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.undoConflict");
  });
});

describe("BatchController apply", () => {
  it("rejects a preview when an open editor buffer changed before confirmation", async () => {
    const test = applyHarness("before", "unsaved edit");

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("a.md")).toBe("before");
    expect(test.save).not.toHaveBeenCalled();
    expect(test.getStored()).toBeNull();
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain("notice.batchChanged");
  });

  it.each([true, false])("compares a Reading pane's displayed text during batch apply (matching: %s)", async (matching) => {
    const test = applyHarness("before", matching ? "retired" : "before");
    Object.assign(test.view, { getMode: () => "preview", getViewData: () => matching ? "before" : "unsaved reading text" });

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("a.md")).toBe(matching ? "after" : "before");
    expect(test.save).not.toHaveBeenCalled();
    if (!matching) expect(test.getStored()).toBeNull();
  });

  it("uses a matching saved buffer without dispatching an unguarded editor save", async () => {
    const test = applyHarness("before", "before");

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.save).not.toHaveBeenCalled();
    expect(test.contents.get("a.md")).toBe("after");
    expect(test.getStored()?.status).toBe("applied");
  });

  it("rejects the preview when its bound view closes during disk validation", async () => {
    const test = applyHarness("before", "before");
    test.setAfterRead(() => test.leaves.splice(0));

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("a.md")).toBe("before");
    expect(test.getStored()).toBeNull();
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchChanged");
  });

  it("rejects the preview when its bound view changes files during disk validation", async () => {
    const test = applyHarness("before", "before");
    const FileConstructor = TFile as unknown as new (path: string) => TFile;
    test.setAfterRead(() => { test.view.file = new FileConstructor("other.md"); });

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("a.md")).toBe("before");
    expect(test.getStored()).toBeNull();
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchChanged");
  });

  it("rejects a new stale view of the same file opened during disk validation", async () => {
    const test = applyHarness("before", "before");
    test.setAfterRead(() => {
      const lateView = new MarkdownView({} as never);
      lateView.file = test.file;
      Object.assign(lateView, {
        editor: { getValue: () => "late unsaved edit" },
        save: vi.fn(),
      });
      test.leaves.push({ view: lateView });
    });

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("a.md")).toBe("before");
    expect(test.getStored()).toBeNull();
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchChanged");
  });

  it("keeps pending and applied recovery snapshots immutable", async () => {
    const test = harness({ "a.md": "before" });

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.persistedSnapshots).toHaveLength(2);
    expect(test.persistedSnapshots[0]?.status).toBe("pending");
    expect(test.persistedSnapshots[1]?.status).toBe("applied");
    expect(test.persistedSnapshots[0]).not.toBe(test.persistedSnapshots[1]);
  });

  it("detects a file change while saving the applied recovery record", async () => {
    const test = harness({ "a.md": "before-a" });
    test.setPersistenceHook((next) => {
      if (next?.status === "applied") test.contents.set("a.md", "user edit");
    });
    await applyPreview(test.controller, previewDocument("before-a", "after-a"));

    expect(test.contents.get("a.md")).toBe("user edit");
    expect(test.getStored()).toMatchObject({ status: "pending", files: [{ path: "a.md", before: "before-a" }] });
    expect((Notice as unknown as { readonly messages: string[] }).messages).not.toContain("notice.batchApplied");
  });

  it("restores the previous recovery snapshot after a failed batch rolls back cleanly", async () => {
    const previous = await snapshot({ "old.md": "old-after" });
    const test = harness({ "a.md": "before-a", "b.md": "before-b" }, previous);
    test.setProcessHook((_path, call) => {
      if (call === 2) throw new Error("injected write failure");
    });

    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
    ]);

    expect(test.contents).toEqual(new Map([
      ["a.md", "before-a"],
      ["b.md", "before-b"],
    ]));
    expect(test.getStored()).toBe(previous);
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain("notice.batchRolledBack");
  });

  it.each(["before", "after", "external"] as const)(
    "compensates an uncertain forward write when the current content is %s",
    async (current) => {
      const previous = await snapshot({ "old.md": "old-after" });
      const test = harness({ "a.md": "before-a" }, previous);
      test.setProcessBeforeCommitHook((_path, call) => {
        if (call !== 1 || current === "after") return;
        if (current === "external") test.contents.set("a.md", "external edit");
        throw new Error("write rejected before commit");
      });
      test.setProcessAfterHook((_path, call) => {
        if (call === 1) throw new Error("write acknowledgement lost");
      });

      await applyPreviews(test.controller, [previewDocument("before-a", "after-a")], createTranslator("en"));

      expect(test.processCalls()).toBe(2);
      expect(test.contents.get("a.md")).toBe(current === "external" ? "external edit" : "before-a");
      if (current === "external") {
        expect(test.getStored()).toMatchObject({ status: "pending" });
        expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
          createTranslator("en")("notice.batchRollbackIncomplete", { restored: 0, failed: 1, uncertain: 0, files: "a.md" }),
        );
      } else {
        expect(test.getStored()).toBe(previous);
        expect((Notice as unknown as { readonly messages: string[] }).messages).toEqual([
          createTranslator("en")("notice.batchRolledBack", { count: 1 }),
        ]);
      }
    },
  );

  it("confirms an unchanged file after an Undo write is rejected before commit", async () => {
    const recovery = await snapshot({ "a.md": "after-a" });
    const test = harness({ "a.md": "after-a" }, recovery);
    test.setProcessBeforeCommitHook((_path, call) => {
      if (call === 1) throw new Error("Undo write rejected before commit");
    });

    await test.controller.undo(createTranslator("en"));

    expect(test.processCalls()).toBe(2);
    expect(test.contents.get("a.md")).toBe("after-a");
    expect(test.getStored()).toBe(recovery);
    expect((Notice as unknown as { readonly messages: string[] }).messages).toEqual([
      createTranslator("en")("notice.batchRolledBack", { count: 1 }),
    ]);
  });

  it.each(["binding", "editor"] as const)(
    "still rejects a changed %s when compensation finds the original text",
    async (change) => {
      const test = harness({ "a.md": "before-a" });
      const open = test.addView("a.md", "before-a");
      test.setProcessBeforeCommitHook((_path, call) => {
        if (call === 1) throw new Error("write rejected before commit");
      });
      test.setProcessHook((_path, call) => {
        if (call !== 2) return;
        if (change === "binding") test.replaceFile("a.md");
        else open.setBuffer("new unsaved edit");
      });

      await applyPreviews(test.controller, [previewDocument("before-a", "after-a")], createTranslator("en"));

      expect(test.processCalls()).toBe(2);
      expect(test.contents.get("a.md")).toBe("before-a");
      expect(test.getStored()).toMatchObject({ status: "pending" });
      expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
        createTranslator("en")("notice.batchRollbackIncomplete", { restored: 0, failed: 1, uncertain: 0, files: "a.md" }),
      );
    },
  );

  it("reports the affected file when only part of a failed batch can be rolled back", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b", "c.md": "before-c" });
    test.setProcessHook((_path, call) => {
      if (call === 3 || call === 4) throw new Error("controlled write or rollback failure");
    });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
      previewDocument("before-c", "after-c", "c.md"),
    ], createTranslator("en"));
    expect([...test.contents]).toEqual([["a.md", "before-a"], ["b.md", "after-b"], ["c.md", "before-c"]]);
    expect(test.getStored()).toMatchObject({ status: "pending" });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
      createTranslator("en")("notice.batchRollbackIncomplete", { restored: 1, failed: 1, uncertain: 0, files: "b.md" }),
    );
  });

  it("reports an uncertain rollback even if the host changed the file before rejecting", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b" });
    test.setProcessHook((_path, call) => { if (call === 2) throw new Error("forward failure"); });
    test.setProcessAfterHook((_path, call) => { if (call === 3) throw new Error("rollback acknowledgement lost"); });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
    ], createTranslator("en"));
    expect(test.contents.get("a.md")).toBe("before-a");
    expect(test.getStored()).toMatchObject({ status: "pending" });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
      createTranslator("en")("notice.batchRollbackIncomplete", { restored: 0, failed: 0, uncertain: 1, files: "a.md" }),
    );
  });

  it("keeps recovery if a successful rollback response does not match the file readback", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b" });
    test.setProcessHook((_path, call) => { if (call === 2) throw new Error("forward failure"); });
    test.setProcessAfterHook((path, call) => { if (call === 3) test.contents.set(path, "after-a"); });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
    ], createTranslator("en"));

    expect(test.contents.get("a.md")).toBe("after-a");
    expect(test.getStored()).toMatchObject({ status: "pending", files: [{ path: "a.md", before: "before-a" }] });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
      createTranslator("en")("notice.batchRollbackIncomplete", { restored: 0, failed: 0, uncertain: 1, files: "a.md" }),
    );
    await test.controller.undo(createTranslator("en"));
    expect(test.contents.get("a.md")).toBe("before-a");
    expect(test.getStored()).toBeNull();
  });

  it("keeps recovery when an earlier restoration changes during a later rollback write", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b", "c.md": "before-c" });
    test.setProcessHook((_path, call) => { if (call === 3) throw new Error("forward failure"); });
    test.setProcessAfterHook((_path, call) => { if (call === 5) test.contents.set("b.md", "after-b"); });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
      previewDocument("before-c", "after-c", "c.md"),
    ], createTranslator("en"));

    expect([...test.contents]).toEqual([["a.md", "before-a"], ["b.md", "after-b"], ["c.md", "before-c"]]);
    expect(test.getStored()).toMatchObject({ status: "pending", files: [{ path: "b.md", before: "before-b" }] });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
      createTranslator("en")("notice.batchRollbackIncomplete", { restored: 1, failed: 0, uncertain: 1, files: "b.md" }),
    );
    await test.controller.undo(createTranslator("en"));
    expect(test.contents.get("b.md")).toBe("before-b");
    expect(test.getStored()).toBeNull();
  });

  it("reopens recovery if a later rollback read misses a change to an earlier verified file", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b", "c.md": "before-c" });
    test.setProcessHook((_path, call) => { if (call === 3) throw new Error("forward failure"); });
    test.setReadHook((file) => {
      if (test.processCalls() === 5 && file.path === "b.md") test.contents.set("a.md", "after-a");
    });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
      previewDocument("before-c", "after-c", "c.md"),
    ], createTranslator("en"));

    expect([...test.contents]).toEqual([["a.md", "after-a"], ["b.md", "before-b"], ["c.md", "before-c"]]);
    expect(test.getStored()).toMatchObject({ status: "pending",
      files: [{ path: "a.md", before: "before-a" }, { path: "b.md", before: "before-b" }] });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
      createTranslator("en")("notice.batchRollbackIncomplete", { restored: 1, failed: 0, uncertain: 1, files: "a.md" }),
    );
    test.setReadHook(null);
    await test.controller.undo(createTranslator("en"));
    expect(test.contents.get("a.md")).toBe("before-a");
    expect(test.getStored()).toBeNull();
  });

  it("retains Undo when the numbered bytes return while clearing recovery", async () => {
    const recovery = await snapshot({ "a.md": "after-a", "b.md": "after-b" });
    const test = harness({ "a.md": "after-a", "b.md": "after-b" }, recovery);
    test.setPersistenceHook((next) => { if (next === null) test.contents.set("b.md", "after-b"); });
    await test.controller.undo(createTranslator("en"));

    expect([...test.contents]).toEqual([["a.md", "before:a.md"], ["b.md", "after-b"]]);
    expect(test.getStored()).toEqual({ ...recovery, status: "pending" });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
      createTranslator("en")("notice.batchRollbackIncomplete", { restored: 1, failed: 0, uncertain: 1, files: "b.md" }),
    );
    test.setPersistenceHook(null);
    await test.controller.undo((key) => key);
    expect(test.contents.get("a.md")).toBe("before:a.md");
    expect(test.contents.get("b.md")).toBe("before:b.md");
    expect(test.getStored()).toBeNull();
  });

  it("keeps verified Undo bytes and restores recovery if final verification fails after clearing it", async () => {
    const recovery = await snapshot({ "a.md": "after-a" });
    const test = harness({ "a.md": "after-a" }, recovery);
    const { view, setBuffer } = test.addView("a.md", "after-a");
    const mode = vi.spyOn(view, "getMode");
    test.setPersistenceHook((next) => {
      if (next === null) mode.mockImplementation(() => { throw new Error("editor closed during final readback"); });
    });
    test.setProcessAfterHook((path) => setBuffer(test.contents.get(path)!));
    await test.controller.undo(createTranslator("en"));

    expect(test.processCalls()).toBe(1);
    expect(test.contents.get("a.md")).toBe("before:a.md");
    expect(test.getStored()).toEqual({ ...recovery, status: "pending" });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
      createTranslator("en")("notice.batchRollbackIncomplete", { restored: 0, failed: 0, uncertain: 1, files: "a.md" }),
    );
    mode.mockRestore();
    test.setPersistenceHook(null);
    await test.controller.undo((key) => key);
    expect(test.processCalls()).toBe(1);
    expect(test.getStored()).toBeNull();
  });

  it("keeps recovery when a compensated file has an unreadable editor during verification", async () => {
    const recovery = await snapshot({ "a.md": "after-a", "b.md": "after-b" });
    const test = harness({ "a.md": "after-a", "b.md": "after-b" }, recovery);
    const { view, setBuffer } = test.addView("a.md", "after-a");
    const mode = vi.spyOn(view, "getMode");
    test.setProcessAfterHook((path) => { if (path === "a.md") setBuffer(test.contents.get(path)!); });
    test.setProcessHook((_path, call) => { if (call === 2) throw new Error("second file failed"); });
    test.setReadHook(() => {
      if (test.processCalls() === 3) mode.mockImplementation(() => { throw new Error("editor closed during readback"); });
    });
    await test.controller.undo(createTranslator("en"));

    expect([...test.contents]).toEqual([["a.md", "after-a"], ["b.md", "after-b"]]);
    expect(test.getStored()).toEqual({ ...recovery, status: "pending" });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
      createTranslator("en")("notice.batchRollbackIncomplete", { restored: 0, failed: 0, uncertain: 1, files: "a.md" }),
    );
    mode.mockRestore();
    test.setReadHook(null);
    await test.controller.undo((key) => key);
    expect([...test.contents]).toEqual([["a.md", "before:a.md"], ["b.md", "before:b.md"]]);
    expect(test.getStored()).toBeNull();
  });

  it("reports incomplete compensation of a failed Undo and retains its original snapshot", async () => {
    const recovery = await snapshot({ "a.md": "after-a", "b.md": "after-b" });
    const test = harness({ "a.md": "after-a", "b.md": "after-b" }, recovery);
    test.setProcessHook((_path, call) => { if (call === 2 || call === 3) throw new Error("controlled failure"); });
    await test.controller.undo(createTranslator("en"));
    expect([...test.contents]).toEqual([["a.md", "before:a.md"], ["b.md", "after-b"]]);
    const pending = test.getStored();
    expect(pending).toEqual({ ...recovery, status: "pending" });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain(
      createTranslator("en")("notice.batchRollbackIncomplete", { restored: 0, failed: 1, uncertain: 0, files: "a.md" }),
    );
    await applyPreview(test.controller, previewDocument("before:a.md", "another change"));
    expect(test.getStored()).toBe(pending);
    expect(test.processCalls()).toBe(3);
    await test.controller.undo((key) => key);
    expect(test.contents.get("b.md")).toBe("before:b.md");
    expect(test.getStored()).toBeNull();
  });

  it("does not claim recovery when preflight fails or recovery persistence is unconfirmed", async () => {
    const test = harness({ "a.md": "before" });
    const preflight = test.reloadController(async () => { throw new Error("cannot load recovery"); });
    await preflight.undo(createTranslator("en"));
    expect(test.processCalls()).toBe(0);
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain(createTranslator("en")("notice.batchFailed"));
    test.setPersistenceHook((_snapshot, call) => { if (call >= 2) throw new Error("cannot save recovery"); });
    await applyPreviews(test.controller, [previewDocument("before", "after")], createTranslator("en"));
    expect(test.contents.get("a.md")).toBe("before");
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain(createTranslator("en")("notice.batchRecoveryUncertain"));
  });

  it("rejects a same-path TFile replacement after preflight without writing the replacement", async () => {
    const previous = await snapshot({ "old.md": "old-after" });
    const test = harness({ "a.md": "before" }, previous);
    test.setPersistenceHook((next) => {
      if (next?.status === "pending") test.replaceFile("a.md");
    });

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("a.md")).toBe("before");
    expect(test.processCalls()).toBe(0);
    expect(test.getStored()).toBe(previous);
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchChanged");
  });

  it.each(["apply", "undo"] as const)("retains recovery if an earlier file is replaced during the last %s write", async (mode) => {
    const recovery = mode === "undo" ? await snapshot({ "a.md": "after-a", "b.md": "after-b" }) : null;
    const test = harness(mode === "undo"
      ? { "a.md": "after-a", "b.md": "after-b" }
      : { "a.md": "before-a", "b.md": "before-b" }, recovery);
    test.setProcessAfterHook((_path, call) => {
      if (call !== 2) return;
      test.replaceFile("a.md");
      test.contents.set("a.md", "replacement content");
    });

    if (mode === "undo") await test.controller.undo((key) => key);
    else await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"), previewDocument("before-b", "after-b", "b.md"),
    ]);

    expect(test.contents.get("a.md")).toBe("replacement content");
    expect(test.contents.get("b.md")).toBe(mode === "undo" ? "after-b" : "before-b");
    expect(test.getStored()?.status).toBe("pending");
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain("notice.batchRollbackIncomplete");
  });

  it("rejects a rename after preflight and never records or writes the renamed target", async () => {
    const previous = await snapshot({ "old.md": "old-after" });
    const test = harness({ "a.md": "before" }, previous);
    test.setPersistenceHook((next) => {
      if (next?.status === "pending") test.renameFile("a.md", "renamed.md");
    });

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("renamed.md")).toBe("before");
    expect(test.processCalls()).toBe(0);
    expect(test.getStored()).toBe(previous);
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchChanged");
  });

  it("rejects an editor change that arrives after preflight but before the process callback", async () => {
    const previous = await snapshot({ "old.md": "old-after" });
    const test = harness({ "a.md": "before" }, previous);
    const open = test.addView("a.md", "before");
    test.setProcessHook((_path, call) => {
      if (call === 1) open.setBuffer("unsaved during process");
    });

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("a.md")).toBe("before");
    expect(test.getStored()).toBe(previous);
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchChanged");
  });

  it("keeps pending recovery when an editor changes after a guarded write", async () => {
    const previous = await snapshot({ "old.md": "old-after" });
    const test = harness({ "a.md": "before" }, previous);
    const open = test.addView("a.md", "before");
    test.setProcessAfterHook((_path, call) => {
      if (call === 1) open.setBuffer("unsaved after process");
    });

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("a.md")).toBe("after");
    expect(test.getStored()).toMatchObject({ status: "pending" });
    expect(test.getStored()).not.toBe(previous);
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchRollbackIncomplete");
  });

  it("retains the pending recovery snapshot when a file is renamed as its write completes", async () => {
    const previous = await snapshot({ "old.md": "old-after" });
    const test = harness({ "a.md": "before" }, previous);
    test.setProcessAfterHook((_path, call) => {
      if (call === 1) test.renameFile("a.md", "renamed.md");
    });

    await applyPreview(test.controller, previewDocument("before", "after"));

    expect(test.contents.get("renamed.md")).toBe("after");
    expect(test.getStored()).toMatchObject({ status: "pending" });
    expect(test.getStored()).not.toBe(previous);
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchRollbackIncomplete");
  });

  it("rechecks remaining open editors before every file write", async () => {
    const previous = await snapshot({ "old.md": "old-after" });
    const test = harness({ "a.md": "before-a", "b.md": "before-b" }, previous);
    const second = test.addView("b.md", "before-b");
    test.setProcessAfterHook((_path, call) => {
      if (call === 1) second.setBuffer("unsaved second-file edit");
    });

    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
    ]);

    expect(test.contents.get("a.md")).toBe("before-a");
    expect(test.contents.get("b.md")).toBe("before-b");
    expect(test.getStored()).toBe(previous);
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchChanged");
  });

  it("serializes apply and undo so a second operation cannot overlap", async () => {
    const test = harness({ "a.md": "before" });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    test.setProcessHook(async (_path, call) => {
      if (call === 1) await gate;
    });

    const first = applyPreview(test.controller, previewDocument("before", "after"));
    await vi.waitFor(() => expect(test.processCalls()).toBe(1));
    await test.controller.undo((key) => key);
    expect((Notice as unknown as { readonly messages: string[] }).messages)
      .toContain("notice.batchBusy");
    release();
    await first;

    expect(test.contents.get("a.md")).toBe("after");
    expect(test.processCalls()).toBe(1);
  });
});

describe("batch write boundary recovery", () => {
  it.each(["apply", "undo"] as const)("preserves a previously written file changed while the final %s write settles", async (mode) => {
    const recovery = await snapshot({ "a.md": "after-a", "b.md": "after-b" });
    const test = harness(mode === "apply"
      ? { "a.md": "before-a", "b.md": "before-b" }
      : { "a.md": "after-a", "b.md": "after-b" }, mode === "undo" ? recovery : null);
    test.setProcessAfterHook((path, call) => {
      if (path === "b.md" && call === 2) test.contents.set("a.md", "new external edit");
    });

    if (mode === "undo") await test.controller.undo((key) => key);
    else await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
    ]);

    expect(test.contents.get("a.md")).toBe("new external edit");
    expect(test.contents.get("b.md")).toBe(mode === "apply" ? "before-b" : "after-b");
    expect(test.getStored()?.status).toBe("pending");
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain("notice.batchRollbackIncomplete");
  });

  it("stops before the first write when unloaded during pending recovery persistence", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b" });
    test.setPersistenceHook((_next, call) => { if (call === 1) test.controller.dispose(); });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"), previewDocument("before-b", "after-b", "b.md"),
    ]);
    expect(test.processCalls()).toBe(0);
    expect([...test.contents.values()]).toEqual(["before-a", "before-b"]);
    expect(test.getStored()).toBeNull();
    expect((Notice as unknown as { readonly messages: string[] }).messages).toEqual([]);
  });

  it("checks ownership again inside a dispatched process callback", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b" });
    test.setProcessHook(() => test.controller.dispose());
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"), previewDocument("before-b", "after-b", "b.md"),
    ]);
    expect(test.processCalls()).toBe(1);
    expect([...test.contents.values()]).toEqual(["before-a", "before-b"]);
    expect(test.getStored()).toBeNull();
  });

  it("settles an accepted write after unload without dispatching the next forward write", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b" });
    const paths: string[] = [];
    test.setProcessHook((path) => { paths.push(path); });
    test.setProcessAfterHook((_path, call) => { if (call === 1) test.controller.dispose(); });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"), previewDocument("before-b", "after-b", "b.md"),
    ]);
    expect(paths).toEqual(["a.md", "a.md"]); // Accepted commit, then exact compensation.
    expect([...test.contents.values()]).toEqual(["before-a", "before-b"]);
    expect(test.getStored()).toBeNull();
    expect((Notice as unknown as { readonly messages: string[] }).messages).toEqual([]);
  });

  it("retains pending recovery if an unloaded owner's compensation conflicts with user input", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b" });
    const open = test.addView("a.md", "before-a");
    test.setProcessAfterHook((_path, call) => {
      if (call === 1) {
        open.setBuffer("new user input");
        test.controller.dispose();
      }
    });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"), previewDocument("before-b", "after-b", "b.md"),
    ]);
    expect(test.contents.get("a.md")).toBe("after-a");
    expect(test.contents.get("b.md")).toBe("before-b");
    expect(open.view.editor.getValue()).toBe("new user input");
    expect(test.getStored()?.status).toBe("pending");
    expect(test.getStored()?.files.map(({ path }) => path)).toEqual(["a.md"]);
  });

  it("settles an interrupted Undo and keeps its recovery rather than restoring later files", async () => {
    const recovery = await snapshot({ "a.md": "after-a", "b.md": "after-b" });
    const test = harness({ "a.md": "after-a", "b.md": "after-b" }, recovery);
    const paths: string[] = [];
    test.setProcessHook((path) => { paths.push(path); });
    test.setProcessAfterHook((_path, call) => { if (call === 1) test.controller.dispose(); });
    await test.controller.undo((key) => key);
    expect(paths).toEqual(["a.md", "a.md"]);
    expect([...test.contents.values()]).toEqual(["after-a", "after-b"]);
    expect(test.getStored()).toBe(recovery);
    expect((Notice as unknown as { readonly messages: string[] }).messages).toEqual([]);
  });

  it("lets final recovery persistence settle without an unloaded success notice", async () => {
    const test = harness({ "a.md": "before-a" });
    test.setPersistenceHook((next) => { if (next?.status === "applied") test.controller.dispose(); });
    await applyPreview(test.controller, previewDocument("before-a", "after-a"));
    expect(test.contents.get("a.md")).toBe("after-a");
    expect(test.getStored()?.status).toBe("applied");
    expect((Notice as unknown as { readonly messages: string[] }).messages).toEqual([]);
  });

  it("waits for the old owner's settlement before a reloaded instance reads or replaces recovery", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b" });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    test.setProcessAfterHook(async (_path, call) => {
      if (call === 1) { test.controller.dispose(); await gate; }
    });
    const oldOperation = applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"), previewDocument("before-b", "after-b", "b.md"),
    ]);
    await vi.waitFor(() => expect(test.contents.get("a.md")).toBe("after-a"));
    const ensureLoaded = vi.fn(async () => { expect(test.getStored()).toBeNull(); });
    const reloaded = test.reloadController(ensureLoaded);
    const newOperation = applyPreview(reloaded, previewDocument("before-a", "new-owner"));
    expect(ensureLoaded).not.toHaveBeenCalled();
    release();
    await Promise.all([oldOperation, newOperation]);
    expect(ensureLoaded).toHaveBeenCalledOnce();
    expect(test.contents.get("a.md")).toBe("new-owner");
    expect(test.contents.get("b.md")).toBe("before-b");
    expect(test.getStored()?.status).toBe("applied");
    expect(test.getStored()?.files[0]?.afterHash).toBe(await digestText("new-owner"));
  });

  it("preserves an editor edit arriving before the undo callback", async () => {
    const recovery = await snapshot({ "a.md": "after-a" });
    const test = harness({ "a.md": "after-a" }, recovery);
    const open = test.addView("a.md", "after-a");
    test.setProcessHook(() => open.setBuffer("typing during restore"));
    await test.controller.undo((key) => key);
    expect(test.contents.get("a.md")).toBe("after-a");
    expect(open.view.editor.getValue()).toBe("typing during restore");
    expect(test.getStored()).toBe(recovery);
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain("notice.undoConflict");
  });

  it("retains recovery and a new editor edit after the undo write", async () => {
    const recovery = await snapshot({ "a.md": "after-a" });
    const test = harness({ "a.md": "after-a" }, recovery);
    const open = test.addView("a.md", "after-a");
    test.setProcessAfterHook(() => open.setBuffer("typing after restore"));
    await test.controller.undo((key) => key);
    expect(test.contents.get("a.md")).toBe("before:a.md");
    expect(open.view.editor.getValue()).toBe("typing after restore");
    expect(test.getStored()).toEqual({ ...recovery, status: "pending" });
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain("notice.batchRollbackIncomplete");
  });

  it("does not roll back an open buffer edited while a later file fails", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b" });
    const open = test.addView("a.md", "before-a");
    test.setProcessHook((path) => {
      if (path === "b.md") {
        open.setBuffer("typing into already-written file");
        throw new Error("later file failed");
      }
    });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
    ]);
    expect(test.contents.get("a.md")).toBe("after-a");
    expect(test.contents.get("b.md")).toBe("before-b");
    expect(open.view.editor.getValue()).toBe("typing into already-written file");
    expect(test.getStored()?.status).toBe("pending");
  });

  it("accepts host propagation where two panes see old and new content", async () => {
    const test = harness({ "a.md": "before" });
    test.addView("a.md", "before");
    const second = test.addView("a.md", "before");
    test.setProcessAfterHook(() => second.setBuffer("after"));
    await applyPreview(test.controller, previewDocument("before", "after"));
    expect(test.contents.get("a.md")).toBe("after");
    expect(test.getStored()?.status).toBe("applied");
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain("notice.batchApplied");
  });

  it("rejects a newly opened stale pane before the callback writes", async () => {
    const test = harness({ "a.md": "before" });
    test.setProcessHook(() => { test.addView("a.md", "new pane unsaved text"); });
    await applyPreview(test.controller, previewDocument("before", "after"));
    expect(test.contents.get("a.md")).toBe("before");
    expect(test.getStored()).toBeNull();
    expect((Notice as unknown as { readonly messages: string[] }).messages).toContain("notice.batchChanged");
  });

  it("preserves an editor change arriving inside the rollback callback", async () => {
    const test = harness({ "a.md": "before-a", "b.md": "before-b" });
    const open = test.addView("a.md", "before-a");
    test.setProcessHook((path, call) => {
      if (path === "b.md") throw new Error("later file failed");
      if (call === 3) open.setBuffer("typing during rollback");
    });
    await applyPreviews(test.controller, [
      previewDocument("before-a", "after-a", "a.md"),
      previewDocument("before-b", "after-b", "b.md"),
    ]);
    expect(test.processCalls()).toBe(3);
    expect(test.contents.get("a.md")).toBe("after-a");
    expect(open.view.editor.getValue()).toBe("typing during rollback");
    expect(test.getStored()?.status).toBe("pending");
  });
});
