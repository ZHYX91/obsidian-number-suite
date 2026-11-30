import { describe, expect, it, vi } from "vitest";

import type { App, PluginManifest } from "obsidian";

import { RecoveryStore } from "../../src/adapters/obsidian/recovery-store";
import type { LastBatchSnapshot } from "../../src/config/settings";

function harness(initial: Readonly<Record<string, string>> = {}) {
  const files = new Map(Object.entries(initial));
  const adapter = {
    exists: async (path: string) => files.has(path),
    read: async (path: string) => {
      const value = files.get(path);
      if (value == null) throw new Error("missing");
      return value;
    },
    write: async (path: string, value: string) => { files.set(path, value); },
    remove: async (path: string) => { files.delete(path); },
    rename: async (from: string, to: string) => {
      const value = files.get(from);
      if (value == null) throw new Error("missing");
      files.delete(from);
      files.set(to, value);
    },
  };
  const app = { vault: { adapter } } as unknown as App;
  const manifest = { dir: ".obsidian/plugins/number-suite" } as PluginManifest;
  return { adapter, files, store: new RecoveryStore(app, manifest), reload: () => new RecoveryStore(app, manifest) };
}

const snapshot: LastBatchSnapshot = {
  createdAt: "2026-08-08T00:00:00.000Z",
  operation: "write",
  status: "applied",
  files: [{ path: "note.md", before: "# A", afterHash: "sha256:" + "a".repeat(64) }],
};

async function interruptedPromotion(olderRecordRemains: boolean) {
  const test = harness();
  const pending: LastBatchSnapshot = { ...snapshot,
    createdAt: "2026-08-09T00:00:00.000Z",
    status: "pending",
    files: [{ path: "later.md", before: "# Later", afterHash: "sha256:" + "b".repeat(64) }],
  };
  await test.store.save(snapshot);
  const failPromotion = vi.spyOn(test.adapter, olderRecordRemains ? "remove" : "rename");
  failPromotion.mockRejectedValueOnce(new Error("Interrupted promotion"));
  await expect(test.store.save(pending)).rejects.toThrow("Interrupted promotion");
  expect(test.files.has(".obsidian/plugins/number-suite/recovery.json")).toBe(olderRecordRemains);
  await expect(test.reload().load()).resolves.toEqual(pending);
  return { ...test, pending, failPromotion };
}

describe("RecoveryStore", () => {
  it.each([{ files: [] }, { files: [snapshot.files[0], snapshot.files[0]] },
    { files: [{ ...snapshot.files[0], afterHash: "sha256:invalid" }] },
    { operation: ["write"] }, { status: ["pending"] }])(
    "falls back to durable recovery for records the writer cannot produce", async (invalidFields) => {
      const durable = ".obsidian/plugins/number-suite/recovery.json";
      const pending = ".obsidian/plugins/number-suite/recovery.pending.json";
      const storage = harness({ [durable]: JSON.stringify(snapshot), [pending]: JSON.stringify({ ...snapshot, ...invalidFields }) });
      await expect(storage.store.load()).resolves.toEqual(snapshot);
      expect(storage.files.size).toBe(2);
    },
  );

  it("preserves corruption evidence when neither file is usable", async () => {
    const durable = ".obsidian/plugins/number-suite/recovery.json";
    const storage = harness({ [durable]: "null" });
    await expect(storage.store.load()).rejects.toThrow("recovery snapshot");
    expect(storage.files.get(durable)).toBe("null");
  });

  it("promotes the pending file and removes both paths when cleared", async () => {
    const { files, store } = harness();
    await store.save(snapshot);
    expect(files.has(".obsidian/plugins/number-suite/recovery.json")).toBe(true);
    expect(files.has(".obsidian/plugins/number-suite/recovery.pending.json")).toBe(false);
    await expect(store.load()).resolves.toEqual(snapshot);
    await store.save(null);
    expect(files.size).toBe(0);
  });

  it("recovers a valid pending snapshot left by an interrupted promotion", async () => {
    const path = ".obsidian/plugins/number-suite/recovery.pending.json";
    const { store } = harness({ [path]: JSON.stringify(snapshot) });
    await expect(store.load()).resolves.toEqual(snapshot);
  });

  it.each([true, false])("retains the latest snapshot after a partial retry write (older record remains: %s)", async (olderRecordRemains) => {
    const test = await interruptedPromotion(olderRecordRemains);
    vi.spyOn(test.adapter, "write").mockImplementationOnce(async (path, source) => {
      test.files.set(path, source.slice(0, 12));
      throw new Error("Interrupted write");
    });
    await expect(test.store.save({ ...test.pending, createdAt: "2026-08-10T00:00:00.000Z" })).rejects.toThrow("Interrupted write");
    await expect(test.reload().load()).resolves.toEqual(test.pending);
  });

  it.each([true, false])("stops before overwriting if promotion still fails (older record remains: %s)", async (olderRecordRemains) => {
    const test = await interruptedPromotion(olderRecordRemains);
    const write = vi.spyOn(test.adapter, "write");
    test.failPromotion.mockRejectedValueOnce(new Error("Still cannot promote"));
    await expect(test.store.save({ ...test.pending, createdAt: "2026-08-10T00:00:00.000Z" })).rejects.toThrow("Still cannot promote");
    expect(write).not.toHaveBeenCalled();
    await expect(test.reload().load()).resolves.toEqual(test.pending);
  });

  it("keeps the latest temp recoverable if clearing is interrupted", async () => {
    const test = await interruptedPromotion(true);
    test.failPromotion.mockRejectedValueOnce(new Error("Cannot clear recovery"));
    await expect(test.store.save(null)).rejects.toThrow("Cannot clear recovery");
    await expect(test.reload().load()).resolves.toEqual(test.pending);
  });

  it("writes independently readable recovery copies that survive clearing the active record", async () => {
    const { files, store } = harness();
    const pending: LastBatchSnapshot = { ...snapshot, status: "pending" };
    await store.save(pending);
    const first = await store.archive(pending);
    const second = await store.archive(pending);
    expect(first).toMatch(/^\.obsidian\/plugins\/number-suite\/recovery-discarded-[\da-f-]+\.json$/u);
    expect(second).not.toBe(first);
    await expect(store.load()).resolves.toEqual(pending);
    await store.save(null);
    await expect(store.load()).resolves.toBeNull();
    expect(JSON.parse(files.get(first)!)).toEqual(pending);
    expect(JSON.parse(files.get(second)!)).toEqual(pending);
  });

  it("prefers the newer pending snapshot when an interrupted promotion leaves both files", async () => {
    const permanentPath = ".obsidian/plugins/number-suite/recovery.json";
    const pendingPath = ".obsidian/plugins/number-suite/recovery.pending.json";
    const older = { ...snapshot, createdAt: "2026-08-07T00:00:00.000Z" };
    const { store } = harness({
      [permanentPath]: JSON.stringify(older),
      [pendingPath]: JSON.stringify(snapshot),
    });
    await expect(store.load()).resolves.toEqual(snapshot);
  });

  it("falls back to the permanent snapshot when the pending file is invalid", async () => {
    const permanentPath = ".obsidian/plugins/number-suite/recovery.json";
    const pendingPath = ".obsidian/plugins/number-suite/recovery.pending.json";
    const { store } = harness({
      [permanentPath]: JSON.stringify(snapshot),
      [pendingPath]: "not json",
    });
    await expect(store.load()).resolves.toEqual(snapshot);
  });
});
