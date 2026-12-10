import { TFile, type App } from "obsidian";

import { ContentConflictError } from "../../application/conditional-replace";
import { InvalidBatchRecoveryError } from "../../application/recovery-session";
import type { LastBatchSnapshot, NumberSuiteSettings } from "../../config/settings";
import { digestText } from "../../core/text-digest";
import { planChangesSource } from "../../core/transform";
import type { TransformOperation, TransformPlan } from "../../core/types";
import { displayedMarkdown } from "../markdown-source-binding";
import { withBatchSettlement } from "./batch-settlement";
import { batchFileIsCurrent, isBatchPathExcluded, openBatchMarkdownViews } from "./batch-sources";

export interface BatchPersistence {
  ensureLoaded(): Promise<void>;
  getLastBatch(): LastBatchSnapshot | null;
  setLastBatch(snapshot: LastBatchSnapshot | null): Promise<void>;
  archiveLastBatch(snapshot: LastBatchSnapshot): Promise<string>;
}

interface BatchChange extends Readonly<Pick<TransformPlan, "source" | "result">> {
  readonly path: string;
}

interface BoundBatchFile {
  readonly file: TFile;
  readonly path: string;
  readonly before: string;
  readonly after: string;
}

type BatchRollbackResult =
  | Readonly<{ path: string; status: "restored" }>
  | Readonly<{ path: string; status: "failed" | "uncertain"; error: unknown }>;

export interface BatchWriteFailure {
  readonly status: "write-failed";
  readonly conflict: boolean;
  readonly rollback: readonly BatchRollbackResult[];
  readonly recoverySaved: boolean;
}

export type BatchUnavailable = Readonly<{ status: "disposed" | "busy" | "invalid-recovery" | "preflight-failed" }>;

export type BatchApplyOutcome = BatchUnavailable | BatchWriteFailure
  | Readonly<{ status: "no-changes" | "stale" | "recovery-pending" }>
  | Readonly<{ status: "too-large"; limit: number }>
  | Readonly<{ status: "applied"; count: number }>;

type BatchUndoOutcome = BatchUnavailable | BatchWriteFailure
  | Readonly<{ status: "no-batch" | "undo-conflict" }>
  | Readonly<{ status: "undone"; count: number }>;

type BatchPendingOutcome = BatchUnavailable | Readonly<{ status: "no-pending-recovery" }>
  | Readonly<{ status: "pending-recovery"; snapshot: LastBatchSnapshot }>;

type BatchDiscardOutcome = BatchUnavailable | Readonly<{ status: "recovery-changed" | "discarded" }>;

class BatchChangedError extends Error {
  constructor() {
    super("A batch file, path, or editor binding changed.");
    this.name = "BatchChangedError";
  }
}

class BatchWriteUncertainError extends Error {
  constructor(readonly original: unknown) {
    super("A guarded batch write may have completed before its failure was observed.");
    this.name = "BatchWriteUncertainError";
  }
}

class BatchDisposedError extends Error {
  constructor() {
    super("The batch owner was unloaded; no further forward writes are allowed.");
    this.name = "BatchDisposedError";
  }
}

function isBatchConflict(error: unknown): boolean {
  return error instanceof BatchChangedError
    || error instanceof ContentConflictError
    || (error instanceof BatchWriteUncertainError && isBatchConflict(error.original));
}

function byPath(files: readonly BoundBatchFile[]): Map<string, BoundBatchFile> {
  return new Map(files.map((item) => [item.path, item]));
}

/** Holds batch recovery ownership through validation, writes and any compensation. */
export class BatchExecution {
  private readonly recoveryBindings = new WeakMap<LastBatchSnapshot, ReadonlyMap<string, TFile>>();
  private operationActive = false;

  constructor(
    private readonly app: App,
    private readonly getSettings: () => NumberSuiteSettings,
    private readonly persistence: BatchPersistence,
    private readonly owner: AbortSignal,
  ) {}

  apply(
    changes: readonly BatchChange[],
    operation: TransformOperation,
    bindings: ReadonlyMap<string, TFile>,
  ): Promise<BatchApplyOutcome> {
    const changed = changes.filter(planChangesSource);
    if (changed.length === 0) return Promise.resolve({ status: "no-changes" });
    return this.runExclusive(() => this.applyExclusive(changed, operation, bindings));
  }

  undo(): Promise<BatchUndoOutcome> {
    return this.runExclusive(() => this.undoExclusive());
  }

  pendingRecovery(): Promise<BatchPendingOutcome> {
    return this.runExclusive<BatchPendingOutcome>(async () => {
      await this.persistence.ensureLoaded();
      this.assertActive();
      const snapshot = this.persistence.getLastBatch();
      return snapshot?.status === "pending" ? { status: "pending-recovery", snapshot } : { status: "no-pending-recovery" };
    });
  }

  discardRecovery(snapshot: LastBatchSnapshot, onArchived: (path: string) => void): Promise<BatchDiscardOutcome> {
    return this.runExclusive<BatchDiscardOutcome>(async () => {
      await this.persistence.ensureLoaded();
      this.assertActive();
      if (this.persistence.getLastBatch() !== snapshot || snapshot.status !== "pending") {
        return { status: "recovery-changed" };
      }
      const path = await this.persistence.archiveLastBatch(snapshot);
      this.assertActive();
      onArchived(path);
      await this.persistence.setLastBatch(null);
      return { status: "discarded" };
    });
  }

  private async runExclusive<Result>(operation: () => Promise<Result>): Promise<Result | BatchUnavailable> {
    if (this.owner.aborted) return { status: "disposed" };
    if (this.operationActive) return { status: "busy" };
    this.operationActive = true;
    try {
      return await withBatchSettlement(this.app, async () => {
        this.assertActive();
        return operation();
      });
    } catch (error) {
      if (error instanceof BatchDisposedError) return { status: "disposed" };
      console.error("Number Suite batch preflight failed", error);
      return { status: error instanceof InvalidBatchRecoveryError ? "invalid-recovery" : "preflight-failed" };
    } finally {
      this.operationActive = false;
    }
  }

  private assertActive(): void {
    if (this.owner.aborted) throw new BatchDisposedError();
  }

  private async applyExclusive(
    changes: readonly BatchChange[],
    operation: TransformOperation,
    bindings: ReadonlyMap<string, TFile>,
  ): Promise<BatchApplyOutcome> {
    await this.persistence.ensureLoaded();
    this.assertActive();
    const previousSnapshot = this.persistence.getLastBatch();
    if (previousSnapshot?.status === "pending") return { status: "recovery-pending" };

    const files: BoundBatchFile[] = [];
    const seen = new Set<string>();
    const { excludedFolders } = this.getSettings();
    for (const { path, source, result } of changes) {
      if (seen.has(path) || isBatchPathExcluded(path, excludedFolders)) return { status: "stale" };
      seen.add(path);
      const file = bindings.get(path);
      if (file == null || !batchFileIsCurrent(this.app, file, path)) return { status: "stale" };
      files.push({ file, path, before: source, after: result });
    }
    if (!this.bindingsAreCurrent(files) || !(await this.validateBatchSources(files))) return { status: "stale" };

    const pendingSnapshot: LastBatchSnapshot = {
      createdAt: new Date().toISOString(),
      operation,
      status: "pending",
      files: await Promise.all(files.map(async (item) => ({
        path: item.path,
        before: item.before,
        afterHash: await digestText(item.after),
      }))),
    };
    const limit = this.getSettings().batchBackupLimitMb;
    const size = new TextEncoder().encode(JSON.stringify(pendingSnapshot)).byteLength;
    if (size > limit * 1024 * 1024) return { status: "too-large", limit };
    const modified: BoundBatchFile[] = [];
    this.assertActive();

    const recoveryBindings = new Map(files.map(({ path, file }) => [path, file]));
    this.recoveryBindings.set(pendingSnapshot, recoveryBindings);
    try {
      await this.persistence.setLastBatch(pendingSnapshot);
      await this.writeForward(files, modified, "apply");
      const appliedSnapshot: LastBatchSnapshot = {
        ...pendingSnapshot,
        status: "applied",
        files: pendingSnapshot.files.map((item) => ({ ...item })),
      };
      this.recoveryBindings.set(appliedSnapshot, recoveryBindings);
      await this.verifyCompletedWrites(files);
      this.assertActive();
      await this.persistence.setLastBatch(appliedSnapshot);
      return { status: "applied", count: modified.length };
    } catch (error) {
      console.error("Number Suite batch failed", error);
      const rollback = await this.rollbackBoundExactly(modified, "apply");
      const unresolved = new Set(rollback.filter((result) => result.status !== "restored").map(({ path }) => path));
      const recovery = unresolved.size === 0 ? previousSnapshot : {
        ...pendingSnapshot,
        files: pendingSnapshot.files.filter(({ path }) => unresolved.has(path)),
      };
      if (recovery != null && unresolved.size > 0) this.recoveryBindings.set(recovery, recoveryBindings);
      const recoverySaved = await this.retainRecovery(recovery);
      return { status: "write-failed", conflict: isBatchConflict(error), rollback, recoverySaved };
    }
  }

  private async undoExclusive(): Promise<BatchUndoOutcome> {
    await this.persistence.ensureLoaded();
    this.assertActive();
    const snapshot = this.persistence.getLastBatch();
    if (snapshot == null) return { status: "no-batch" };

    const verified: Array<BoundBatchFile & { readonly afterHash: string }> = [];
    const originalBindings = this.recoveryBindings.get(snapshot);
    for (const item of snapshot.files) {
      const file = this.app.vault.getAbstractFileByPath(item.path);
      if (!(file instanceof TFile) || (originalBindings != null && originalBindings.get(item.path) !== file)) {
        return { status: "undo-conflict" };
      }
      const current = await this.app.vault.read(file);
      this.assertActive();
      if (!batchFileIsCurrent(this.app, file, item.path)) return { status: "undo-conflict" };
      verified.push({ file, path: item.path, before: current, after: item.before, afterHash: item.afterHash });
    }
    if (!(await this.validateBatchSources(verified))) return { status: "undo-conflict" };
    for (const item of verified) {
      if (!batchFileIsCurrent(this.app, item.file, item.path)) return { status: "undo-conflict" };
      const matchesAfter = await digestText(item.before) === item.afterHash;
      this.assertActive();
      if (item.before !== item.after && !matchesAfter) return { status: "undo-conflict" };
    }

    const restored: BoundBatchFile[] = [];
    const bindings = new Map(verified.map(({ path, file }) => [path, file]));
    this.assertActive();
    const undoPending: LastBatchSnapshot = snapshot.status === "pending" ? snapshot : { ...snapshot, status: "pending" };
    this.recoveryBindings.set(snapshot, bindings);
    this.recoveryBindings.set(undoPending, bindings);
    try {
      if (undoPending !== snapshot && verified.some((item) => item.before !== item.after)) {
        await this.persistence.setLastBatch(undoPending);
      }
      await this.writeForward(verified, restored, "undo");
      await this.verifyCompletedWrites(verified);
      this.assertActive();
      await this.persistence.setLastBatch(null);
      return { status: "undone", count: restored.length };
    } catch (error) {
      console.error("Number Suite batch restore failed", error);
      const rollback = await this.rollbackBoundExactly(restored, "undo");
      // An incomplete compensation must retain all original targets so the
      // user can finish undoing the original batch.
      const recoverySaved = await this.retainRecovery(rollback.every((result) => result.status === "restored")
        ? snapshot : undoPending);
      return { status: "write-failed", conflict: isBatchConflict(error), rollback, recoverySaved };
    }
  }

  private async retainRecovery(snapshot: LastBatchSnapshot | null): Promise<boolean> {
    try {
      await this.persistence.setLastBatch(snapshot);
      return true;
    } catch (error) {
      console.error("Number Suite could not retain the recovery snapshot", error);
      return false;
    }
  }

  private async validateBatchSources(files: readonly BoundBatchFile[]): Promise<boolean> {
    const expected = byPath(files);
    const relevantViews = openBatchMarkdownViews(this.app).filter((view) => expected.has(view.file?.path ?? ""));
    const originalBindings = relevantViews.map((view) => ({ view, path: view.file?.path ?? "" }));
    if (!this.openMarkdownViewsMatch(expected, relevantViews)) return false;
    // A dirty editor may still hold the preview while sync has already delivered
    // a different disk revision. Calling view.save() here would erase that revision.
    for (const item of files) {
      if (!batchFileIsCurrent(this.app, item.file, item.path)) return false;
      const current = await this.app.vault.read(item.file);
      this.assertActive();
      if (current !== item.before || !batchFileIsCurrent(this.app, item.file, item.path)) return false;
    }
    const currentViews = openBatchMarkdownViews(this.app);
    if (originalBindings.some(({ view, path }) => !currentViews.includes(view) || view.file?.path !== path)) {
      return false;
    }
    return this.openMarkdownViewsMatch(expected, currentViews);
  }

  private openMarkdownViewsMatch(
    expected: ReadonlyMap<string, BoundBatchFile>,
    views = openBatchMarkdownViews(this.app),
  ): boolean {
    return views.every((view) => {
      const item = expected.get(view.file?.path ?? "");
      return item == null || (view.file === item.file && displayedMarkdown(view) === item.before);
    });
  }

  private bindingsAreCurrent(files: readonly BoundBatchFile[]): boolean {
    return files.every((item) => batchFileIsCurrent(this.app, item.file, item.path));
  }

  private async writeForward(
    files: readonly BoundBatchFile[],
    written: BoundBatchFile[],
    mode: "apply" | "undo",
  ): Promise<void> {
    const remaining = byPath(files);
    for (const item of files) {
      this.assertActive();
      if (!this.bindingsAreCurrent(files) || !this.openMarkdownViewsMatch(remaining)) throw new BatchChangedError();
      if (item.before !== item.after) {
        try {
          await this.replaceBoundExactly(item, item.before, item.after, mode);
          written.push(item);
        } catch (error) {
          if (error instanceof BatchWriteUncertainError) written.push(item);
          throw error;
        }
      }
      remaining.delete(item.path);
    }
  }

  private async verifyCompletedWrites(files: readonly BoundBatchFile[]): Promise<void> {
    for (const item of files) {
      this.assertActive();
      if (!batchFileIsCurrent(this.app, item.file, item.path)
        || await this.app.vault.read(item.file) !== item.after) throw new BatchChangedError();
    }
    if (!this.bindingsAreCurrent(files)) throw new BatchChangedError();

    const filesByPath = byPath(files);
    for (const view of openBatchMarkdownViews(this.app)) {
      const item = filesByPath.get(view.file?.path ?? "");
      if (item == null) continue;
      const current = displayedMarkdown(view);
      // Obsidian may still be propagating the exact write to another pane.
      if (view.file !== item.file || (current !== item.before && current !== item.after)) {
        throw new BatchChangedError();
      }
    }
  }

  private openMarkdownViewsCompatible(item: BoundBatchFile, expected: string, replacement: string): boolean {
    return openBatchMarkdownViews(this.app).every((view) => {
      if (view.file?.path !== item.path) return true;
      if (view.file !== item.file) return false;
      const current = displayedMarkdown(view);
      return current === expected || current === replacement;
    });
  }

  private async replaceBoundExactly(
    item: BoundBatchFile,
    expected: string,
    replacement: string,
    mode: "apply" | "undo" | "rollback",
  ): Promise<void> {
    const checkWrite = (): void => {
      if (mode !== "rollback") this.assertActive();
      if (mode === "apply" && isBatchPathExcluded(item.path, this.getSettings().excludedFolders)) {
        throw new BatchChangedError();
      }
    };
    const bindingIsCompatible = (): boolean => batchFileIsCurrent(this.app, item.file, item.path)
      && this.openMarkdownViewsCompatible(item, expected, replacement);
    checkWrite();
    if (!bindingIsCompatible()) throw new BatchChangedError();

    let replacementAccepted = false;
    try {
      await this.app.vault.process(item.file, (current) => {
        checkWrite();
        if (!bindingIsCompatible()) throw new BatchChangedError();
        // A rejected forward process may never have committed its replacement.
        // Compensation can confirm the original text is already present under
        // the same guards without accepting unrelated edits.
        if (current !== expected && !(mode === "rollback" && current === replacement)) {
          throw new ContentConflictError(item.path);
        }
        replacementAccepted = true;
        return replacement;
      });
      if (!bindingIsCompatible()) throw new BatchChangedError();
    } catch (error) {
      if (replacementAccepted) throw new BatchWriteUncertainError(error);
      throw error;
    }
  }

  private async rollbackBoundExactly(
    replacements: readonly BoundBatchFile[],
    mode: "apply" | "undo",
  ): Promise<readonly BatchRollbackResult[]> {
    const reversed = [...replacements].reverse();
    const failures = new Map<string, BatchRollbackResult>();
    for (const item of reversed) {
      try {
        await this.replaceBoundExactly(item, item.after, item.before, "rollback");
      } catch (error) {
        failures.set(item.path, {
          path: item.path,
          status: error instanceof BatchWriteUncertainError ? "uncertain" : "failed",
          error,
        });
      }
    }
    // Verify after all compensation writes. A host save or sync during a later
    // write can change a file that an earlier callback appeared to restore.
    const results: BatchRollbackResult[] = [];
    for (const item of reversed) {
      const failure = failures.get(item.path);
      if (failure != null) {
        results.push(failure);
        continue;
      }
      try {
        if (!batchFileIsCurrent(this.app, item.file, item.path)
          || await this.app.vault.read(item.file) !== item.before
          || !batchFileIsCurrent(this.app, item.file, item.path)
          || !this.openMarkdownViewsCompatible(item, item.after, item.before)) throw new BatchChangedError();
        results.push({ path: item.path, status: "restored" });
      } catch (error) {
        results.push({ path: item.path, status: "uncertain", error });
      }
    }
    for (const result of results) {
      if (result.status !== "restored") {
        console.error(mode === "apply" ? "Number Suite batch rollback failed" : "Number Suite restore rollback failed", result.error);
      }
    }
    return results;
  }
}
