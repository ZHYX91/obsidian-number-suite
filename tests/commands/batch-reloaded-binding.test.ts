import { TFile, type App, type PluginManifest } from "obsidian";
import { describe, expect, it, vi } from "vitest";

import { RecoveryStore } from "../../src/adapters/obsidian/recovery-store";
import { RecoverySession } from "../../src/application/recovery-session";
import { BatchController } from "../../src/commands/batch";
import type { Translate } from "../../src/config/i18n";
import { DEFAULT_SETTINGS } from "../../src/config/settings";
import type { BatchModal } from "../../src/ui/batch-modals";

type PreparePreview = ConstructorParameters<typeof BatchModal>[3];
const modal = vi.hoisted(() => ({ prepare: null as PreparePreview | null }));

vi.mock("../../src/ui/batch-modals", () => ({
  BatchModal: class {
    constructor(_app: App, _translate: Translate, _owner: AbortSignal, prepare: PreparePreview) {
      modal.prepare = prepare;
    }
    open(): void {}
  },
  confirmDiscardBatchRecovery: vi.fn(),
}));

async function applyToOriginalFile() {
  const File = TFile as unknown as new (path: string) => TFile;
  const original = new File("a.md");
  const files = new Map([["a.md", original]]);
  const notes = new Map([["a.md", "# A"]]);
  const storage = new Map<string, string>();
  let failClear = false;
  let failResave = false;
  const writes: TFile[] = [];
  const app = {
    vault: {
      getAbstractFileByPath: (path: string) => files.get(path) ?? null,
      getMarkdownFiles: () => [...files.values()],
      cachedRead: async (file: TFile) => notes.get(file.path),
      read: async (file: TFile) => notes.get(file.path),
      process: async (file: TFile, transform: (current: string) => string) => {
        const next = transform(notes.get(file.path)!);
        notes.set(file.path, next);
        writes.push(file);
        return next;
      },
      adapter: {
        exists: async (path: string) => storage.has(path),
        read: async (path: string) => storage.get(path),
        write: async (path: string, text: string) => {
          if (failResave) {
            failResave = false;
            throw new Error("Transient recovery write failure");
          }
          storage.set(path, text);
        },
        remove: async (path: string) => {
          if (path.endsWith("/recovery.json") && failClear) {
            failClear = false;
            failResave = true;
            throw new Error("Transient recovery removal failure");
          }
          storage.delete(path);
        },
        rename: async (from: string, to: string) => {
          storage.set(to, storage.get(from)!);
          storage.delete(from);
        },
      },
    },
    workspace: { iterateAllLeaves: () => undefined },
  } as unknown as App;
  const store = new RecoveryStore(app, { dir: ".obsidian/plugins/number-suite" } as PluginManifest);
  const session = new RecoverySession(store);
  const controller = new BatchController(app, () => ({ ...DEFAULT_SETTINGS, selectedSchemeId: "hierarchical" }), {
    ensureLoaded: () => session.ensureLoaded(),
    getLastBatch: () => session.get(),
    setLastBatch: (snapshot) => session.save(snapshot),
    archiveLastBatch: (snapshot) => store.archive(snapshot),
  });
  controller.open((key) => key);
  if (modal.prepare == null) throw new Error("Expected the batch setup");
  const preview = await modal.prepare({ folder: null, label: "vault" }, "write", new AbortController().signal);
  if (preview == null || preview.documents.length !== 1) throw new Error("Expected one previewed write");
  await preview.onConfirm(preview.documents);
  const after = preview.documents[0]!.plan.result;
  expect(notes.get("a.md")).toBe(after);
  expect(session.get()?.status).toBe("applied");
  return {
    after, controller, notes, session, writes,
    failSettlement: () => { failClear = true; },
    replaceAtSamePath: () => {
      original.path = "archived.md";
      files.set("archived.md", original);
      notes.set("archived.md", after);
      const replacement = new File("a.md");
      files.set("a.md", replacement);
      notes.set("a.md", after);
      return replacement;
    },
  };
}

describe("same-session batch identity with durable recovery", () => {
  it.each(["cached", "reloaded"] as const)("rejects an identical-text replacement with a %s snapshot", async (state) => {
    const test = await applyToOriginalFile();
    if (state === "reloaded") {
      test.failSettlement();
      await test.controller.undo((key) => key);
      expect(test.session.status()).toBe("unloaded");
      expect(test.writes).toHaveLength(2);
    }
    const replacement = test.replaceAtSamePath();
    await test.controller.undo((key) => key);
    expect(test.writes).not.toContain(replacement);
    expect(test.notes.get("a.md")).toBe(test.after);
    expect(test.notes.get("archived.md")).toBe(test.after);
  });
});
