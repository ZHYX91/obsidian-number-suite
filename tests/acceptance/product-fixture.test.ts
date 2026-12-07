import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";

import { describe, expect, it, vi } from "vitest";

import { createSourcePlan } from "../../src/commands/transform-options";
import { DEFAULT_SETTINGS, sanitizeLastBatch } from "../../src/config/settings";
import { parseDocumentSemantics } from "../../src/core/document-semantics";
import { planChangesSource } from "../../src/core/transform";

const fixturePath = fileURLToPath(
  new URL("../../acceptance/fixtures/Number Suite.md", import.meta.url),
);
const providerSource = readFileSync(new URL(
  "../../acceptance/fixtures/.obsidian/plugins/number-suite-acceptance-provider/main.js", import.meta.url,
), "utf8");

describe("authoritative acceptance fixture", () => {
  it("contains two explicit same-line references for selective Live Preview reveal", () => {
    const source = readFileSync(fixturePath, "utf8");
    const references = parseDocumentSemantics(source).references;

    expect(references.map(({ kind, target, alias }) => ({ kind, target, alias }))).toEqual([
      { kind: "title", target: "Figure: Square edge", alias: null },
      { kind: "title", target: "Figure: Square edge", alias: "the square edge" },
    ]);
    expect(new Set(references.map((reference) => reference.line)).size).toBe(1);
    expect(references.map((reference) => source.slice(reference.from, reference.to))).toEqual([
      "@[[#Figure: Square edge]]",
      "@[[#Figure: Square edge|the square edge]]",
    ]);
  });
});

const markerPath = ".obsidian-acceptance/marker.json";

it("refuses one confirmed Number Suite write in the exact release fixture editor", async () => {
  const transaction = vi.fn<(edit: { changes: unknown[] }, origin: string) => void>();
  class FixtureView {
    file = { path: "Release editor write.md" };
    editor = { transaction, getValue: () => "## Release Alpha\n" };
    getMode() { return "source"; }
  }
  const view = new FixtureView();
  const marker = { kind: "obsidian-plugin-acceptance-vault", schemaVersion: 3, pluginId: "number-suite",
    state: "runtime-ready", runtimeReadiness: { expectedPlugins: [{ id: "number-suite" }] } };
  const app = {
    vault: { configDir: ".obsidian", adapter: { read: async () => JSON.stringify(marker) } },
    workspace: { getActiveViewOfType: () => view },
  };
  const module = { exports: undefined as unknown };
  runInNewContext(providerSource, {
    module,
    require: () => ({ Plugin: class {}, Notice: class { hide() {} }, MarkdownView: FixtureView }),
  });
  const Provider = module.exports as new () => {
    app: typeof app;
    armReleaseWriteRefusal(): Promise<void>;
    onunload(): void;
  };
  const provider = new Provider();
  provider.app = app;
  await provider.armReleaseWriteRefusal();
  const edit = { changes: [{}] };
  view.editor.transaction(edit, "native");
  view.editor.transaction(edit, "number-suite");
  expect(transaction.mock.calls).toEqual([[edit, "native"]]);
  expect(view.editor.transaction).toBe(transaction);
  view.editor.transaction(edit, "number-suite");
  expect(transaction).toHaveBeenCalledTimes(2);
  await provider.armReleaseWriteRefusal();
  provider.onunload();
  expect(view.editor.transaction).toBe(transaction);
});
const enabledPath = ".obsidian/community-plugins.json";
const recoveryPath = ".obsidian/plugins/number-suite/recovery.json";
const pendingPath = ".obsidian/plugins/number-suite/recovery.pending.json";
const fixtureRoot = "Pending Recovery Fixture";
const providerId = "number-suite-acceptance-provider";

function recoveryFixture() {
  const files = new Map<string, string>([
    [markerPath, JSON.stringify({ kind: "obsidian-plugin-acceptance-vault", schemaVersion: 3, pluginId: "number-suite",
      state: "runtime-ready", runtimeReadiness: { expectedPlugins: [{ id: "number-suite" }] } })],
    [enabledPath, JSON.stringify([providerId])],
    [".obsidian/plugins/number-suite/manifest.json", '{"id":"number-suite"}'],
    ["Existing.md", "# Unrelated note\n"],
  ]);
  const folders = new Set<string>();
  const write = vi.fn(async (name: string, source: string) => { files.set(name, source); });
  const adapter = {
    read: async (name: string) => files.get(name),
    exists: async (name: string) => files.has(name) || folders.has(name),
    write,
  };
  const vault = {
    configDir: ".obsidian", adapter,
    createFolder: vi.fn(async (name: string) => { folders.add(name); }),
    create: vi.fn(async (name: string, source: string) => { files.set(name, source); }),
  };
  const module = { exports: undefined as unknown };
  runInNewContext(providerSource, {
    module, TextEncoder, crypto: webcrypto,
    require: () => ({ Plugin: class {}, Notice: class {} }),
  });
  const Provider = module.exports as new () => {
    app: { vault: typeof vault };
    prepareLegacyPendingRecovery(): Promise<void>;
  };
  const provider = new Provider();
  provider.app = { vault };
  return { provider, vault, files, folders, write };
}

it("seeds only the durable recovery path and exact synthetic note states", async () => {
  const { provider, files, write, folders } = recoveryFixture();
  const original = new Map(files);
  await provider.prepareLegacyPendingRecovery();
  const seed = files.get(recoveryPath)!;
  const snapshot = sanitizeLastBatch(JSON.parse(seed));
  const a = `${fixtureRoot}/Recovery A.md`;
  const b = `${fixtureRoot}/Recovery B.md`;
  expect(snapshot).toMatchObject({ operation: "write", status: "pending", files: [
    { path: a, before: "# Recovery A\n\nKeep fixture A body.\n" },
    { path: b, before: "# Recovery B\n\nKeep fixture B body.\n" },
  ] });
  const hash = (contents: string) => `sha256:${createHash("sha256").update(contents).digest("hex")}`;
  expect(snapshot?.files.map(({ afterHash }) => afterHash)).toEqual([
    hash(files.get(a)!), hash("# 1. Recovery B\n\nKeep fixture B body.\n"),
  ]);
  expect(files.get(b)).toBe(snapshot?.files[1]?.before);
  expect(seed).toBe(JSON.stringify(snapshot, null, 2) + "\n");
  expect(write.mock.calls).toEqual([[recoveryPath, seed]]);
  expect(folders).toEqual(new Set([fixtureRoot, `${fixtureRoot}/Unrelated`]));
  const control = files.get(`${fixtureRoot}/Unrelated/Control.md`)!;
  const controlWrite = createSourcePlan(control, "write", DEFAULT_SETTINGS);
  expect(controlWrite.status).toBe("ready");
  expect(controlWrite.plan).not.toBeNull();
  expect(planChangesSource(controlWrite.plan!)).toBe(true);
  expect(new Map([...files].filter(([name]) => original.has(name)))).toEqual(original);
  await expect(provider.prepareLegacyPendingRecovery()).rejects.toThrow("no active recovery");
  expect(write).toHaveBeenCalledTimes(1);
});

it.each([
  [markerPath, "{}", "isolated Number Suite acceptance Vault"],
  [enabledPath, JSON.stringify([providerId, "number-suite"]), "Disable Number Suite"],
  [recoveryPath, "prior durable recovery", "no active recovery"],
  [pendingPath, "prior temporary recovery", "no active recovery"],
])("keeps the Vault unchanged when the preparation guard rejects %s", async (path, value, error) => {
  const { provider, files, folders, write, vault } = recoveryFixture();
  files.set(path, value);
  const original = new Map(files);
  await expect(provider.prepareLegacyPendingRecovery()).rejects.toThrow(error);
  expect(files).toEqual(original);
  expect(folders.size).toBe(0);
  expect(vault.create).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

type FixtureFile = { path: string };
type ProcessFixture = (file: FixtureFile, transform: (source: string) => string, options?: object) => Promise<string>;
const h1Start = "heading.first-number.h1=";

function noteSaveFixture() {
  const controls = { path: "Controls.md" };
  const other = { path: "Other.md" };
  const original = { "number-suite": [h1Start + "2", "heading.skip-first.h2=4"], owner: "unchanged" };
  const files = new Map([[controls, JSON.stringify(original)], [other, "unrelated bytes"]]);
  let active = controls;
  let registered = controls;
  const process = vi.fn<ProcessFixture>(async (file, transform) => {
    const next = transform(files.get(file)!);
    files.set(file, next);
    return next;
  });
  const vault = {
    process,
    getAbstractFileByPath: (path: string) => path === "Controls.md" ? registered : null,
  };
  const processFrontMatter = vi.fn(async (file: FixtureFile, update: (value: Record<string, unknown>) => void) => {
    expect(vault.process).toBe(process);
    await vault.process(file, (source) => {
      const properties = JSON.parse(source) as Record<string, unknown>;
      update(properties);
      return JSON.stringify(properties);
    });
  });
  const commands = new Map<string, () => void>();
  const notices: Array<{ message: string; duration?: number; hide: () => void }> = [];
  const module = { exports: undefined as unknown };
  runInNewContext(providerSource, {
    module,
    require: () => ({
      Plugin: class {
        addCommand(command: { id: string; callback: () => void }): void {
          commands.set(command.id, command.callback);
        }
      },
      Notice: class {
        readonly hide = vi.fn();

        constructor(message: string, duration?: number) {
          notices.push({ message, ...(duration === undefined ? {} : { duration }), hide: this.hide });
        }
      },
    }),
  });
  const app = { vault, fileManager: { processFrontMatter }, workspace: { getActiveFile: () => active } };
  const Provider = module.exports as new () => { app: typeof app; onload(): void; onunload(): void };
  const provider = new Provider();
  provider.app = app;
  provider.onload();
  return {
    controls, other, original, files, process, vault, processFrontMatter, notices, provider,
    arm: commands.get("conflict-next-note-save")!,
    setTarget: (next: FixtureFile) => { active = next; },
    replaceRegisteredFile: () => { registered = { path: controls.path }; },
  };
}

it("injects a real saved value before the next Controls Vault.process callback only", async () => {
  const h = noteSaveFixture();
  h.arm();
  const armed = h.notices.slice(-1)[0];
  const passThrough = vi.fn((source: string) => source + " after");
  const options = { mtime: 121 };
  await h.vault.process(h.other, passThrough, options);
  expect(h.process).toHaveBeenLastCalledWith(h.other, passThrough, options);
  expect(h.process.mock.contexts.slice(-1)[0]).toBe(h.vault);
  expect(h.processFrontMatter).not.toHaveBeenCalled();
  expect(h.files.get(h.other)).toBe("unrelated bytes after");
  expect(armed?.hide).not.toHaveBeenCalled();

  const external = { ...h.original, "number-suite": ["heading.skip-first.h2=4", h1Start + "7"] };
  const conflict = new Error("Number Suite note Properties changed");
  const save = vi.fn((source: string) => {
    if (source !== JSON.stringify(h.original)) throw conflict;
    return JSON.stringify({ ...h.original, "number-suite": [h1Start + "3", "heading.skip-first.h2=4"] });
  });
  await expect(h.vault.process(h.controls, save, options)).rejects.toBe(conflict);
  expect(save).toHaveBeenCalledExactlyOnceWith(JSON.stringify(external));
  expect(h.process).toHaveBeenLastCalledWith(h.controls, save, options);
  expect(h.process.mock.contexts.slice(-1)[0]).toBe(h.vault);
  expect(h.files.get(h.controls)).toBe(JSON.stringify(external));
  expect(h.vault.process).toBe(h.process);
  expect(armed).toMatchObject({ message: expect.stringContaining("armed"), duration: 0 });
  expect(armed?.hide).toHaveBeenCalledOnce();
  expect(h.notices.slice(-1)[0]).toMatchObject({ message: expect.stringContaining("wrote H1 value 7"), duration: 0 });

  await h.vault.process(h.controls, (source) => source);
  expect(h.processFrontMatter).toHaveBeenCalledOnce();
});

it("requires an active registered Controls file and leaves other files alone", async () => {
  const h = noteSaveFixture();
  h.setTarget(h.other);
  h.arm();
  expect(h.vault.process).toBe(h.process);
  expect(h.notices.slice(-1)[0]?.message).toContain("Open Controls");
  h.setTarget(h.controls);
  h.arm();
  h.replaceRegisteredFile();
  const bytes = h.files.get(h.controls);
  await h.vault.process(h.controls, (source) => source);
  expect(h.vault.process).toBe(h.process);
  expect(h.processFrontMatter).not.toHaveBeenCalled();
  expect(h.files.get(h.controls)).toBe(bytes);
  expect(h.notices.slice(-1)[0]?.message).toContain("Controls changed");
  h.arm();
  expect(h.vault.process).toBe(h.process);
  expect(h.notices.slice(-1)[0]?.message).toContain("Open Controls");
});

it("re-arms without stacking hooks and restores an unconsumed hook on unload", async () => {
  const h = noteSaveFixture();
  h.arm();
  const first = h.notices.slice(-1)[0];
  h.arm();
  const second = h.notices.slice(-1)[0];
  expect(first?.hide).toHaveBeenCalledOnce();
  h.provider.onunload();
  expect(second?.hide).toHaveBeenCalledOnce();
  expect(h.vault.process).toBe(h.process);
  await h.vault.process(h.controls, (source) => source);
  expect(h.processFrontMatter).not.toHaveBeenCalled();
});

it("reports a failed external write without marking the fixture consumed", async () => {
  const h = noteSaveFixture();
  h.arm();
  const failure = new Error("Fixture disk unavailable");
  h.processFrontMatter.mockRejectedValueOnce(failure);
  const save = vi.fn((source: string) => source);
  await expect(h.vault.process(h.controls, save)).rejects.toBe(failure);
  expect(save).not.toHaveBeenCalled();
  expect(h.vault.process).toBe(h.process);
  expect(h.notices.slice(-1)[0]).toMatchObject({
    message: expect.stringContaining("could not write H1 value 7"), duration: 0,
  });
});
