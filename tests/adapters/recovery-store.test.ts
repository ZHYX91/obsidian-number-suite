import { describe, expect, it, vi } from "vitest";

import type { App, PluginManifest } from "obsidian";

import { RecoveryStore, recoverySnapshotByteLimit } from "../../src/adapters/obsidian/recovery-store";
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

const pending: LastBatchSnapshot = { ...snapshot,
  createdAt: "2026-08-09T00:00:00.000Z",
  status: "pending",
  files: [{ path: "later.md", before: "# Later", afterHash: "sha256:" + "b".repeat(64) }],
};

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
    await expect(storage.store.save(pending)).rejects.toThrow("recovery snapshot");
    expect([...storage.files]).toEqual([[durable, "null"]]);
  });

  it.each([true, false])("can retry a truncated first save after reopening (adapter throws: %s)", async (throws) => {
    const test = harness();
    vi.spyOn(test.adapter, "write").mockImplementationOnce(async (path, source) => {
      test.files.set(path, source.slice(0, 12));
      if (throws) throw new Error("Interrupted write");
    });

    await expect(test.store.save(pending)).rejects.toThrow(throws ? "Interrupted write" : "Could not verify");
    expect([...test.files.keys()]).toEqual([".obsidian/plugins/number-suite/recovery.initial.json"]);
    const reopened = test.reload();
    await expect(reopened.load()).resolves.toBeNull();
    await reopened.save(pending);
    await expect(reopened.load()).resolves.toEqual(pending);
    expect(test.files.size).toBe(1);
  });

  it("ignores an unactivated staging file left by an interrupted first save", async () => {
    const staged = ".obsidian/plugins/number-suite/recovery-staging-00000000-0000-4000-8000-000000000000.tmp";
    const bytes = JSON.stringify({ revision: 2, snapshot: pending });
    const test = harness({ [staged]: bytes });
    await expect(test.store.load()).resolves.toBeNull();
    await test.store.save(snapshot);
    await expect(test.reload().load()).resolves.toEqual(snapshot);
    expect(test.files.get(staged)).toBe(bytes);
  });

  it.each([true, false])("verifies a rejected promotion of the first save (write completed: %s)", async (written) => {
    const test = harness();
    const write = test.adapter.write;
    vi.spyOn(test.adapter, "write").mockImplementation(async (path, source) => {
      if (!path.endsWith("/recovery.json") || written) await write(path, source);
      if (path.endsWith("/recovery.json")) throw new Error("Promotion refused");
    });

    if (written) {
      await test.store.save(pending);
      await expect(test.reload().load()).resolves.toEqual(pending);
      expect(test.files.size).toBe(1);
    } else {
      await expect(test.store.save(pending)).rejects.toThrow("Promotion refused");
      await expect(test.reload().load()).resolves.toEqual(pending);
      expect(test.files.size).toBe(1);
    }
  });

  it("uses alternating slots and removes both when cleared", async () => {
    const { files, store } = harness();
    await store.save(snapshot);
    expect(files.has(".obsidian/plugins/number-suite/recovery.json")).toBe(true);
    expect(files.has(".obsidian/plugins/number-suite/recovery.pending.json")).toBe(false);
    await expect(store.load()).resolves.toEqual(snapshot);
    await store.save(pending);
    expect(files.size).toBe(2);
    await expect(store.load()).resolves.toEqual(pending);
    await store.save(null);
    expect(files.size).toBe(0);
  });

  it.each([0, 1, 12].flatMap((length) => [true, false].map((throws) => ({ length, throws }))))(
    "retains first-save recovery after publishing only $length bytes (throws: $throws)", async ({ length, throws }) => {
    const test = harness();
    const publishPartial = (path: string, source: string): void => {
      if (!path.endsWith("/recovery.json")) return;
      test.files.set(path, source.slice(0, length));
      if (throws) throw new Error("Interrupted promotion");
    };
    const write = test.adapter.write;
    vi.spyOn(test.adapter, "write").mockImplementation(async (path, source) => {
      publishPartial(path, source);
      if (!path.endsWith("/recovery.json")) await write(path, source);
    });
    vi.spyOn(test.adapter, "rename").mockImplementation(async (from, to) => {
      publishPartial(to, test.files.get(from)!);
    });

    await expect(test.store.save(pending)).rejects.toThrow(throws ? "Interrupted promotion" : "Could not verify");
    await expect(test.reload().load()).resolves.toEqual(pending);
    await test.reload().save(null);
    await expect(test.reload().load()).resolves.toBeNull();
    },
  );

  it.each(["", "{", "{\"schemaVersion\":1,"])("ignores an incomplete bootstrap without active records: %s", async (source) => {
    const initial = ".obsidian/plugins/number-suite/recovery.initial.json";
    const test = harness({ [initial]: source });
    await expect(test.reload().load()).resolves.toBeNull();
    expect(test.files.get(initial)).toBe(source);
    await test.store.save(pending);
    await expect(test.reload().load()).resolves.toEqual(pending);
    expect(test.files.has(initial)).toBe(false);
  });

  it("preserves all bytes when both the bootstrap and active record are incomplete", async () => {
    const initial = ".obsidian/plugins/number-suite/recovery.initial.json";
    const durable = ".obsidian/plugins/number-suite/recovery.json";
    const test = harness({ [initial]: "{", [durable]: "" });
    await expect(test.store.load()).rejects.toThrow("recovery snapshot");
    await expect(test.store.save(pending)).rejects.toThrow("recovery snapshot");
    expect([...test.files]).toEqual([[initial, "{"], [durable, ""]]);
  });

  it.each([0, 2])("keeps complete unsupported bootstrap schema %s read-only", async (schemaVersion) => {
    const initial = ".obsidian/plugins/number-suite/recovery.initial.json";
    const source = JSON.stringify({ schemaVersion, snapshot: pending });
    const test = harness({ [initial]: source });
    await expect(test.store.load()).rejects.toThrow("unsupported initial");
    await expect(test.store.save(pending)).rejects.toThrow("unsupported initial");
    await expect(test.store.save(null)).rejects.toThrow("unsupported initial");
    expect([...test.files]).toEqual([[initial, source]]);
  });

  it("prefers a valid official slot but cannot clear an unknown bootstrap envelope", async () => {
    const initial = ".obsidian/plugins/number-suite/recovery.initial.json";
    const durable = ".obsidian/plugins/number-suite/recovery.json";
    const sources = { [initial]: JSON.stringify({ schemaVersion: 2, snapshot: pending }),
      [durable]: JSON.stringify(snapshot) };
    const test = harness(sources);
    await expect(test.store.load()).resolves.toEqual(snapshot);
    await expect(test.store.save(null)).rejects.toThrow("unsupported initial");
    expect([...test.files]).toEqual(Object.entries(sources));
  });

  it("preserves different first snapshots instead of clearing another instance's bootstrap", async () => {
    const initial = ".obsidian/plugins/number-suite/recovery.initial.json";
    const durable = ".obsidian/plugins/number-suite/recovery.json";
    const sources = { [initial]: JSON.stringify({ schemaVersion: 1, snapshot: pending }),
      [durable]: JSON.stringify({ revision: 2, snapshot }) };
    const test = harness(sources);
    await expect(test.store.load()).resolves.toEqual(snapshot);
    await expect(test.store.save(null)).rejects.toThrow("conflicting initial");
    expect([...test.files]).toEqual(Object.entries(sources));
  });

  it.each(["bootstrap", "active"] as const)("keeps a durable record through interrupted %s cleanup", async (failure) => {
    const test = harness();
    const initial = ".obsidian/plugins/number-suite/recovery.initial.json";
    const durable = ".obsidian/plugins/number-suite/recovery.json";
    vi.spyOn(test.adapter, "remove").mockRejectedValueOnce(new Error("Cleanup refused"));
    await test.store.save(pending);
    expect(test.files.size).toBe(2);
    await expect(test.reload().load()).resolves.toEqual(pending);
    vi.mocked(test.adapter.remove).mockImplementation(async (path) => {
      if (path === (failure === "bootstrap" ? initial : durable)) throw new Error("Cleanup refused");
      test.files.delete(path);
    });
    await expect(test.reload().save(null)).rejects.toThrow("Cleanup refused");
    await expect(test.reload().load()).resolves.toEqual(pending);
    expect(test.files.has(initial)).toBe(failure === "bootstrap");
    vi.mocked(test.adapter.remove).mockImplementation(async (path) => { test.files.delete(path); });
    await test.reload().save(null);
    await expect(test.reload().load()).resolves.toBeNull();
  });

  it("keeps a newer pending record authoritative while an initial copy awaits cleanup", async () => {
    const test = harness();
    vi.spyOn(test.adapter, "remove").mockRejectedValueOnce(new Error("Cleanup refused"));
    await test.store.save(snapshot);
    await test.reload().save(pending);
    expect(test.files.size).toBe(3);
    await expect(test.reload().load()).resolves.toEqual(pending);
    await test.reload().save(null);
    expect(test.files.size).toBe(0);
    await expect(test.reload().load()).resolves.toBeNull();
  });

  it("retains only one bounded copy after applying a batch", async () => {
    const test = harness();
    const previous = { ...snapshot, files: [{ ...snapshot.files[0]!, before: "旧".repeat(300_000) }] };
    const upcoming = { ...pending, files: [{ ...pending.files[0]!, before: "新".repeat(300_000) }] };
    await test.store.save(previous);
    await test.store.save(upcoming);
    expect(test.files.size).toBe(2);

    const applied = { ...upcoming, status: "applied" as const };
    await test.store.save(applied);
    expect(test.files.size).toBe(1);
    const bytes = new TextEncoder().encode([...test.files.values()][0]).byteLength;
    expect(bytes).toBeLessThanOrEqual(recoverySnapshotByteLimit(applied));
    expect(bytes).toBeLessThan(1024 * 1024);
    await expect(test.reload().load()).resolves.toEqual(applied);
  });

  it("keeps the confirmed applied snapshot when cleaning the old slot is refused", async () => {
    const test = harness();
    await test.store.save(pending);
    vi.spyOn(test.adapter, "remove").mockRejectedValueOnce(new Error("Cleanup refused"));
    const applied = { ...pending, status: "applied" as const };
    await test.store.save(applied);
    expect(test.files.size).toBe(2);
    await expect(test.reload().load()).resolves.toEqual(applied);
    await test.store.save(null);
    expect(test.files.size).toBe(0);
  });

  it("recovers a valid pending snapshot left by an interrupted promotion", async () => {
    const path = ".obsidian/plugins/number-suite/recovery.pending.json";
    const { store } = harness({ [path]: JSON.stringify(snapshot) });
    await expect(store.load()).resolves.toEqual(snapshot);
  });

  it.each([true, false])("retains prior recovery after interrupted writes (partial bytes: %s)", async (partial) => {
    const test = harness();
    await test.store.save(snapshot);
    vi.spyOn(test.adapter, "write").mockImplementationOnce(async (path, source) => {
      if (partial) test.files.set(path, source.slice(0, 12));
      throw new Error("Interrupted write");
    });
    await expect(test.store.save(pending)).rejects.toThrow("Interrupted write");
    await expect(test.reload().load()).resolves.toEqual(snapshot);
    await test.store.save(pending);
    await expect(test.reload().load()).resolves.toEqual(pending);
  });

  it("handles adapter rejection after exact bytes have already landed", async () => {
    const test = harness();
    await test.store.save(snapshot);
    vi.spyOn(test.adapter, "write").mockImplementationOnce(async (path, source) => {
      test.files.set(path, source);
      throw new Error("Late rejection");
    });
    await test.store.save(pending);
    await expect(test.reload().load()).resolves.toEqual(pending);
  });

  it.each(["commit-slot", "previous-slot", "silent-no-op"] as const)("keeps the latest snapshot through %s clear failure", async (failure) => {
    const test = harness();
    await test.store.save(snapshot);
    await test.store.save(pending);
    vi.spyOn(test.adapter, "remove").mockImplementation(async (path) => {
      if (failure === "silent-no-op") return;
      if (path.endsWith("/recovery.pending.json") === (failure === "commit-slot")) throw new Error("Cannot clear recovery");
      test.files.delete(path);
    });
    await expect(test.store.save(null)).rejects.toThrow(/clear.*recovery/);
    await expect(test.reload().load()).resolves.toEqual(pending);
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
