import type { LastBatchSnapshot } from "../config/settings";

export class InvalidBatchRecoveryError extends Error {}

export interface RecoveryPersistence {
  load(): Promise<LastBatchSnapshot | null>;
  save(snapshot: LastBatchSnapshot | null): Promise<void>;
}

export type RecoveryLoadState = "loaded" | "loading" | "unloaded";

function sameSnapshot(left: LastBatchSnapshot | null, right: LastBatchSnapshot | null): boolean {
  if (left === right) return true;
  return left != null && right != null
    && left.createdAt === right.createdAt && left.operation === right.operation && left.status === right.status
    && left.files.length === right.files.length
    && left.files.every((file, index) => {
      const other = right.files[index];
      return other != null && file.path === other.path && file.before === other.before && file.afterHash === other.afterHash;
    });
}

export class RecoverySession {
  private snapshot: LastBatchSnapshot | null = null;
  private unconfirmedSave: LastBatchSnapshot | null = null;
  private state: RecoveryLoadState = "unloaded";
  private loading: Promise<void> | null = null;

  constructor(private readonly persistence: RecoveryPersistence) {}

  get(): LastBatchSnapshot | null {
    return this.state === "loaded" ? this.snapshot : null;
  }

  status(): RecoveryLoadState {
    return this.state;
  }

  async ensureLoaded(): Promise<void> {
    if (this.state === "loaded") return;
    if (this.loading != null) return this.loading;

    this.state = "loading";
    const loading = this.persistence.load()
      .then((snapshot) => {
        // An exact reload of either known value can keep the original object
        // and its live file bindings. A different record gets a new identity.
        if (!sameSnapshot(this.snapshot, snapshot)) {
          this.snapshot = sameSnapshot(this.unconfirmedSave, snapshot) ? this.unconfirmedSave : snapshot;
        }
        this.unconfirmedSave = null;
        this.state = "loaded";
      })
      .catch((error: unknown) => {
        this.state = "unloaded";
        throw error;
      })
      .finally(() => {
        if (this.loading === loading) this.loading = null;
      });
    this.loading = loading;
    return loading;
  }

  async save(snapshot: LastBatchSnapshot | null): Promise<void> {
    await this.ensureLoaded();
    try {
      await this.persistence.save(snapshot);
      this.snapshot = snapshot;
    } catch (error) {
      // Storage may have changed before an adapter error was reported.
      this.unconfirmedSave = snapshot;
      this.state = "unloaded";
      throw error;
    }
  }
}
