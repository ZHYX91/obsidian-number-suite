import { normalizePath, type App, type PluginManifest } from "obsidian";

import { InvalidBatchRecoveryError } from "../../application/recovery-session";
import { sanitizeLastBatch, type LastBatchSnapshot } from "../../config/settings";

function serialize(snapshot: LastBatchSnapshot): string {
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

function serializeRecord(snapshot: LastBatchSnapshot, revision: number): string {
  return `${JSON.stringify({ revision, snapshot })}\n`;
}

export function recoverySnapshotByteLimit(snapshot: LastBatchSnapshot): number {
  return new TextEncoder().encode(serializeRecord(snapshot, Number.MAX_SAFE_INTEGER)).byteLength;
}

interface StoredRecovery {
  readonly path: string;
  readonly revision: number;
  readonly snapshot: LastBatchSnapshot;
}

export class RecoveryStore {
  private readonly directory: string;
  private readonly path: string;
  private readonly temporaryPath: string;
  private readonly initialPath: string;

  constructor(private readonly app: App, manifest: PluginManifest) {
    if (manifest.dir == null) throw new Error("Number Suite plugin directory is unavailable.");
    this.directory = normalizePath(manifest.dir);
    this.path = normalizePath(`${this.directory}/recovery.json`);
    this.temporaryPath = normalizePath(`${this.directory}/recovery.pending.json`);
    this.initialPath = normalizePath(`${this.directory}/recovery.initial.json`);
  }

  async load(): Promise<LastBatchSnapshot | null> {
    return (await this.latest())?.snapshot ?? null;
  }

  async save(snapshot: LastBatchSnapshot | null): Promise<void> {
    const current = await this.latest();
    const initial = await this.readInitial();
    if (initial != null && current != null && current.path !== initial.path && current.revision === initial.revision
      && serialize(current.snapshot) !== serialize(initial.snapshot)) {
      throw new InvalidBatchRecoveryError("Number Suite found conflicting initial batch recovery snapshots.");
    }
    const inactive = current?.path === this.path ? this.temporaryPath : this.path;
    if (snapshot == null) {
      // Remove the fallback before the authoritative record so an interrupted
      // clear cannot resurrect an older first snapshot on the next load.
      if (current?.path !== this.initialPath) await this.removeInitialIfPresent();
      for (const path of [this.path, this.temporaryPath]) {
        if (path !== current?.path) await this.removeIfPresent(path);
      }
      if (current != null) await this.removeIfPresent(current.path);
      return;
    }
    // Write and confirm the inactive slot while the latest valid recovery
    // remains intact. This avoids removing a valid record to rename over it.
    const revision = (current?.revision ?? 1) + 1;
    if (!Number.isSafeInteger(revision)) throw new InvalidBatchRecoveryError("Number Suite batch recovery revision exhausted.");
    const source = serializeRecord(snapshot, revision);
    if (current == null) {
      await this.saveInitial(source, snapshot);
      return;
    }
    await this.writeVerified(inactive, source, () => this.app.vault.adapter.write(inactive, source));
    if (snapshot.status === "applied") {
      try {
        await this.removeInitialIfPresent();
        await this.removeIfPresent(current.path);
      } catch (error) {
        // The latest applied record is already durable. A refused cleanup
        // can leave the backup slot behind, but the next save reuses it.
        console.error("Number Suite could not remove the previous recovery record", error);
      }
    }
  }

  async archive(snapshot: LastBatchSnapshot): Promise<string> {
    const path = normalizePath(`${this.directory}/recovery-discarded-${crypto.randomUUID()}.json`);
    const source = serialize(snapshot);
    await this.app.vault.adapter.write(path, source);
    if (await this.app.vault.adapter.read(path) !== source) throw new Error("Could not verify the recovery archive.");
    return path;
  }

  private async saveInitial(source: string, snapshot: LastBatchSnapshot): Promise<void> {
    // The adapter does not promise atomic rename. Keep an independently
    // readable first record until the normal slot has been verified; copying
    // bytes must not consume the only complete recovery record.
    const adapter = this.app.vault.adapter;
    const initial = `${JSON.stringify({ schemaVersion: 1, snapshot })}\n`;
    await this.writeVerified(this.initialPath, initial, () => adapter.write(this.initialPath, initial));
    await this.writeVerified(this.path, source, () => adapter.write(this.path, source));
    try {
      await this.removeInitialIfPresent();
    } catch (error) {
      // The normal record is durable. A refused cleanup retains a bounded
      // fallback, which must be removed before that record can be cleared.
      console.error("Number Suite could not remove the initial batch recovery record", error);
    }
  }

  private async writeVerified(path: string, source: string, write: () => Promise<void>): Promise<void> {
    const adapter = this.app.vault.adapter;
    try {
      await write();
    } catch (error) {
      // The adapter can reject after publishing the bytes.
      if (await adapter.exists(path) && await adapter.read(path) === source) return;
      throw error;
    }
    if (await adapter.read(path) !== source) throw new Error("Could not verify the batch recovery snapshot.");
  }

  private async latest(): Promise<StoredRecovery | null> {
    let latest: StoredRecovery | null = null;
    let found = false;
    // Legacy pending files took precedence after an interrupted promotion.
    for (const [path, legacyRevision] of [[this.path, 0], [this.temporaryPath, 1]] as const) {
      if (!await this.app.vault.adapter.exists(path)) continue;
      found = true;
      // A read error might hide the latest record. Only invalid bytes fall back.
      const record = await this.readCandidate(path, legacyRevision);
      if (record == null) continue;
      if (latest?.revision === record.revision) {
        throw new InvalidBatchRecoveryError("Number Suite found two batch recovery snapshots with the same revision.");
      }
      if (latest == null || record.revision > latest.revision) latest = record;
    }
    if (latest == null) latest = await this.readInitial();
    if (latest == null && found) throw new InvalidBatchRecoveryError("Number Suite could not read a valid batch recovery snapshot.");
    return latest;
  }

  private async readInitial(): Promise<StoredRecovery | null> {
    const adapter = this.app.vault.adapter;
    if (!await adapter.exists(this.initialPath)) return null;
    const source = await adapter.read(this.initialPath);
    let record: unknown;
    try {
      record = JSON.parse(source);
    } catch {
      // No note write can start before the first complete record is verified.
      // A torn bootstrap alone is therefore safe to replace on the next try.
      return null;
    }
    if (record != null && typeof record === "object" && !Array.isArray(record)
      && "schemaVersion" in record && record.schemaVersion === 1
      && "snapshot" in record && Object.keys(record).length === 2) {
      const snapshot = sanitizeLastBatch(record.snapshot);
      if (snapshot != null) return { path: this.initialPath, revision: 2, snapshot };
    }
    // A complete unknown envelope is not a torn write. Preserve it for the
    // version that owns it, even when another active slot is readable.
    throw new InvalidBatchRecoveryError("Number Suite found an unsupported initial batch recovery snapshot.");
  }

  private async removeInitialIfPresent(): Promise<void> {
    await this.readInitial();
    await this.removeIfPresent(this.initialPath);
  }

  private async readCandidate(path: string, legacyRevision: number): Promise<StoredRecovery | null> {
    const source = await this.app.vault.adapter.read(path);
    try {
      const record = JSON.parse(source) as { revision?: unknown; snapshot?: unknown } | null;
      const revision = record?.revision;
      if (revision === undefined) {
        const snapshot = sanitizeLastBatch(record);
        if (snapshot != null) return { path, revision: legacyRevision, snapshot };
      } else if (typeof revision === "number" && Number.isSafeInteger(revision) && revision >= 2) {
        const snapshot = sanitizeLastBatch(record?.snapshot);
        if (snapshot != null) return { path, revision, snapshot };
      }
    } catch {
      // An interrupted write can leave only a prefix in the inactive slot.
    }
    console.error(`Number Suite: ignored invalid recovery snapshot ${path}`);
    return null;
  }

  private async removeIfPresent(path: string): Promise<void> {
    const adapter = this.app.vault.adapter;
    if (!await adapter.exists(path)) return;
    await adapter.remove(path);
    if (await adapter.exists(path)) throw new Error("Could not clear the batch recovery snapshot.");
  }
}
