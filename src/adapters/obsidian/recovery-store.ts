import { normalizePath, type App, type PluginManifest } from "obsidian";

import { InvalidBatchRecoveryError } from "../../application/recovery-session";
import { sanitizeLastBatch, type LastBatchSnapshot } from "../../config/settings";

function serialize(snapshot: LastBatchSnapshot): string {
  return `${JSON.stringify(snapshot, null, 2)}\n`;
}

export class RecoveryStore {
  private readonly directory: string;
  private readonly path: string;
  private readonly temporaryPath: string;

  constructor(private readonly app: App, manifest: PluginManifest) {
    if (manifest.dir == null) throw new Error("Number Suite plugin directory is unavailable.");
    this.directory = normalizePath(manifest.dir);
    this.path = normalizePath(`${this.directory}/recovery.json`);
    this.temporaryPath = normalizePath(`${this.directory}/recovery.pending.json`);
  }

  async load(): Promise<LastBatchSnapshot | null> {
    let found = false;
    for (const path of [this.temporaryPath, this.path]) {
      if (!await this.app.vault.adapter.exists(path)) continue;
      // An unreadable pending file may contain newer recovery. Do not fall back or
      // let the session cache absence until storage can actually be read.
      found = true;
      const source = await this.app.vault.adapter.read(path);
      try {
        const snapshot = sanitizeLastBatch(JSON.parse(source));
        if (snapshot != null) return snapshot;
        console.error(`Number Suite: ignored invalid recovery snapshot ${path}`);
      } catch (error) {
        console.error(`Number Suite: ignored invalid recovery JSON ${path}`, error);
      }
    }
    if (found) throw new InvalidBatchRecoveryError("Number Suite could not read a valid batch recovery snapshot.");
    return null;
  }

  async save(snapshot: LastBatchSnapshot | null): Promise<void> {
    if (snapshot == null) {
      await this.removeIfPresent(this.temporaryPath);
      await this.removeIfPresent(this.path);
      return;
    }
    await this.app.vault.adapter.write(this.temporaryPath, serialize(snapshot));
    await this.removeIfPresent(this.path);
    await this.app.vault.adapter.rename(this.temporaryPath, this.path);
  }

  async archive(snapshot: LastBatchSnapshot): Promise<string> {
    const path = normalizePath(`${this.directory}/recovery-discarded-${crypto.randomUUID()}.json`);
    const source = serialize(snapshot);
    await this.app.vault.adapter.write(path, source);
    if (await this.app.vault.adapter.read(path) !== source) throw new Error("Could not verify the recovery archive.");
    return path;
  }

  private async removeIfPresent(path: string): Promise<void> {
    if (await this.app.vault.adapter.exists(path)) await this.app.vault.adapter.remove(path);
  }
}
