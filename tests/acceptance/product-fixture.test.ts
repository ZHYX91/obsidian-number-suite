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
  const source = readFileSync(new URL(
    "../../acceptance/fixtures/.obsidian/plugins/number-suite-acceptance-provider/main.js", import.meta.url,
  ), "utf8");
  runInNewContext(source, {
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
