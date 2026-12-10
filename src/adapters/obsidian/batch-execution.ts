import { TFile, type App, type EventRef, type TAbstractFile } from "obsidian";

import { ContentConflictError } from "../../application/conditional-replace";
import { InvalidBatchRecoveryError } from "../../application/recovery-session";
import type { LastBatchSnapshot, NumberSuiteSettings } from "../../config/settings";
import { digestText } from "../../core/text-digest";
import { planChangesSource } from "../../core/transform";
import type { TransformOperation, TransformPlan } from "../../core/types";
import { displayedMarkdown } from "../markdown-source-binding";
import { withBatchSettlement } from "./batch-settlement";
import { batchFileIsCurrent, isBatchPathExcluded, openBatchMarkdownViews } from "./batch-sources";
import { recoverySnapshotByteLimit } from "./recovery-store";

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
    const size = recoverySnapshotByteLimit(pendingSnapshot);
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
      await this.verifyCompletedWrites(files, false);
      return { status: "applied", count: modified.length };
    } catch (error) {
      console.error("Number Suite batch failed", error);
      const recoveryFor = (rollback: readonly BatchRollbackResult[], retainAll: boolean): LastBatchSnapshot | null => {
        const unresolved = new Set(rollback.filter((result) => retainAll || result.status !== "restored").map(({ path }) => path));
        if (unresolved.size === 0) return previousSnapshot;
        const recovery = { ...pendingSnapshot, files: pendingSnapshot.files.filter(({ path }) => unresolved.has(path)) };
        this.recoveryBindings.set(recovery, recoveryBindings);
        return recovery;
      };
      const settled = await this.compensateAndSettle(modified, "apply", recoveryFor);
      return { status: "write-failed", conflict: isBatchConflict(error), ...settled };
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
    } catch (error) {
      console.error("Number Suite batch restore failed", error);
      // An incomplete compensation must retain all original targets so the
      // user can finish undoing the original batch.
      const settled = await this.compensateAndSettle(restored, "undo", (rollback, retainAll) =>
        !retainAll && rollback.every((result) => result.status === "restored") ? snapshot : undoPending);
      return { status: "write-failed", conflict: isBatchConflict(error), ...settled };
    }
    let settlementErrors: ReadonlyMap<string, unknown>;
    try {
      await this.persistence.setLastBatch(null);
      settlementErrors = await this.verifyBoundFiles(verified, "after");
    } catch (error) {
      settlementErrors = new Map(verified.map(({ path }) => [path, error]));
    }
    if (settlementErrors.size > 0) {
      // The original bytes were already verified. Further writes without the
      // recorded recovery would risk reintroducing the numbered contents.
      console.error("Number Suite could not confirm Undo settlement", settlementErrors.values().next().value);
      const rollback = verified.map<BatchRollbackResult>(({ path }) => settlementErrors.has(path)
        ? { path, status: "uncertain", error: settlementErrors.get(path) }
        : { path, status: "restored" });
      const recoverySaved = await this.retainRecovery(undoPending);
      return { status: "write-failed", conflict: false, rollback, recoverySaved };
    }
    return { status: "undone", count: restored.length };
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

  private async verifyCompletedWrites(files: readonly BoundBatchFile[], requireActive = true): Promise<void> {
    const errors = await this.verifyBoundFiles(files, "after", requireActive);
    if (errors.size > 0) throw errors.values().next().value;
  }

  private async verifyBoundFiles(
    files: readonly BoundBatchFile[],
    side: "before" | "after",
    requireActive = false,
  ): Promise<ReadonlyMap<string, unknown>> {
    const errors = new Map<string, unknown>();
    if (files.length === 0) return errors;
    const vault = this.app.vault;
    const filesByPath = byPath(files);
    const pathsByFile = new Map<TAbstractFile, string>(files.map(({ file, path }) => [file, path]));
    const recordUncertainGroup = (error: unknown): void => {
      for (const { path } of files) {
        if (!errors.has(path)) errors.set(path, error);
      }
    };
    const recordChange = (file: TAbstractFile): void => {
      const originalPath = pathsByFile.get(file);
      if (originalPath != null) errors.set(originalPath, new BatchChangedError());
      if (filesByPath.has(file.path)) errors.set(file.path, new BatchChangedError());
    };
    // Observe the full readback window so a later read cannot silently
    // invalidate the result for a file read earlier in the same group.
    const events: EventRef[] = [];
    try {
      if (typeof vault.on === "function" && typeof vault.offref === "function") {
        events.push(vault.on("modify", recordChange));
        events.push(vault.on("rename", recordChange));
        events.push(vault.on("delete", recordChange));
      }
      for (const item of files) {
        if (requireActive) this.assertActive();
        try {
          if (!batchFileIsCurrent(this.app, item.file, item.path) || await vault.read(item.file) !== item[side]) {
            errors.set(item.path, new BatchChangedError());
          }
        } catch (error) {
          errors.set(item.path, error);
        }
      }
      if (requireActive) this.assertActive();
      for (const item of files) {
        if (!batchFileIsCurrent(this.app, item.file, item.path)) errors.set(item.path, new BatchChangedError());
      }
      for (const view of openBatchMarkdownViews(this.app)) {
        const item = filesByPath.get(view.file?.path ?? "");
        if (item == null) continue;
        try {
          const current = displayedMarkdown(view);
          // Obsidian may still be propagating the exact write to another pane.
          if (view.file !== item.file || (current !== item.before && current !== item.after)) {
            errors.set(item.path, new BatchChangedError());
          }
        } catch (error) {
          errors.set(item.path, error);
        }
      }
    } catch (error) {
      recordUncertainGroup(error);
    } finally {
      for (const event of events) {
        try {
          vault.offref(event);
        } catch (error) {
          recordUncertainGroup(error);
        }
      }
    }
    return errors;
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

  private async compensateAndSettle(
    replacements: readonly BoundBatchFile[],
    mode: "apply" | "undo",
    recoveryFor: (results: readonly BatchRollbackResult[], retainAll: boolean) => LastBatchSnapshot | null,
  ): Promise<Pick<BatchWriteFailure, "rollback" | "recoverySaved">> {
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
    const collectRollback = (): BatchRollbackResult[] => reversed.map(({ path }) =>
      failures.get(path) ?? { path, status: "restored" });
    const verify = async (): Promise<boolean> => {
      const candidates = replacements.filter(({ path }) => !failures.has(path));
      const errors = await this.verifyBoundFiles(candidates, "before");
      for (const [path, error] of errors) failures.set(path, { path, status: "uncertain", error });
      return errors.size === 0;
    };
    await verify();
    let recoverySaved = await this.retainRecovery(recoveryFor(collectRollback(), false));
    // A save or sync can land while recovery metadata is being cleared or
    // narrowed. Reopen recovery for all touched files if that happens.
    if (recoverySaved && !await verify()) {
      recoverySaved = await this.retainRecovery(recoveryFor(collectRollback(), true));
    }
    const rollback = collectRollback();
    for (const result of rollback) {
      if (result.status !== "restored") {
        console.error(mode === "apply" ? "Number Suite batch rollback failed" : "Number Suite restore rollback failed", result.error);
      }
    }
    return { rollback, recoverySaved };
  }
}
