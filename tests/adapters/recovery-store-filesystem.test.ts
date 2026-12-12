import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { App, PluginManifest } from "obsidian";
import { expect, it } from "vitest";

import { RecoveryStore } from "../../src/adapters/obsidian/recovery-store";
import type { LastBatchSnapshot } from "../../src/config/settings";

it("reopens complete first recovery from real files after a partial normal-slot write", async () => {
  const directory = await mkdtemp(join(tmpdir(), "number-suite-recovery-"));
  const pluginDirectory = ".obsidian/plugins/number-suite";
  const snapshot: LastBatchSnapshot = {
    createdAt: "2026-12-12T00:00:00.000Z", operation: "write", status: "pending",
    files: [{ path: "note.md", before: "# 保留原文\r\n", afterHash: `sha256:${"a".repeat(64)}` }],
  };
  try {
    await mkdir(join(directory, pluginDirectory), { recursive: true });
    const ignored = `${pluginDirectory}/recovery-staging-old.tmp`;
    await writeFile(join(directory, ignored), "unactivated old staging", "utf8");
    let interrupt = true;
    const adapter = {
      exists: async (path: string) => {
        try { await access(join(directory, path)); return true; }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
          throw error;
        }
      },
      read: (path: string) => readFile(join(directory, path), "utf8"),
      write: async (path: string, source: string) => {
        await mkdir(dirname(join(directory, path)), { recursive: true });
        if (interrupt && path.endsWith("/recovery.json")) {
          interrupt = false;
          await writeFile(join(directory, path), source.slice(0, 1), "utf8");
          throw new Error("Interrupted normal-slot write");
        }
        await writeFile(join(directory, path), source, "utf8");
      },
      remove: (path: string) => rm(join(directory, path)),
    };
    const app = { vault: { adapter } } as unknown as App;
    const manifest = { dir: pluginDirectory } as PluginManifest;
    await expect(new RecoveryStore(app, manifest).save(snapshot)).rejects.toThrow("Interrupted normal-slot write");
    expect(await adapter.read(`${pluginDirectory}/recovery.json`)).toBe("{");

    const reopened = new RecoveryStore(app, manifest);
    await expect(reopened.load()).resolves.toEqual(snapshot);
    await reopened.save({ ...snapshot, status: "applied" });
    await expect(new RecoveryStore(app, manifest).load()).resolves.toEqual({ ...snapshot, status: "applied" });
    await reopened.save(null);
    await expect(new RecoveryStore(app, manifest).load()).resolves.toBeNull();
    expect(await adapter.read(ignored)).toBe("unactivated old staging");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
