import { displayedMarkdown } from "../adapters/markdown-source-binding";
import { App, MarkdownView, Notice, TFile, TFolder } from "obsidian";

import type { Translate } from "../config/i18n";
import type {
  NumberSuiteSettings,
  LastBatchSnapshot,
} from "../config/settings";
import type { TransformOperation, TransformPlan } from "../core/types";
import { planChangesSource } from "../core/transform";
import { digestText } from "../core/text-digest";
import { InvalidBatchRecoveryError } from "../application/recovery-session";
import { ContentConflictError } from "../application/conditional-replace";
import { withBatchSettlement } from "../adapters/obsidian/batch-settlement";
import { BatchModal, confirmDiscardBatchRecovery, type BatchScope, type BatchPreview } from "../ui/batch-modals";
import type { PreviewApplyResult, PreviewDocument } from "../ui/preview-modal";
import { createSourcePlan } from "./transform-options";

export interface BatchPersistence {
  ensureLoaded(): Promise<void>;
  getLastBatch(): LastBatchSnapshot | null;
  setLastBatch(snapshot: LastBatchSnapshot | null): Promise<void>;
  archiveLastBatch(snapshot: LastBatchSnapshot): Promise<string>;
}

function isExcluded(path: string, excludedFolders: readonly string[]): boolean {
  return excludedFolders.some((folder) => path === folder || path.startsWith(`${folder}/`));
}

function snapshotSizeBytes(snapshot: LastBatchSnapshot): number {
  return new TextEncoder().encode(JSON.stringify(snapshot)).byteLength;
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

class BatchChangedError extends Error {
  constructor(readonly writeMayHaveOccurred = false) {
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

export function planNeedsPreview(plan: TransformPlan): boolean {
  return planChangesSource(plan) || plan.changes.length > 0 || plan.warnings.length > 0;
}

export class BatchController {
  private readonly modalLifetime = new AbortController();
  private readonly recoveryBindings = new WeakMap<LastBatchSnapshot, ReadonlyMap<string, TFile>>();
  private operationActive = false;
  private disposed = false;

  constructor(
    private readonly app: App,
    private readonly getSettings: () => NumberSuiteSettings,
    private readonly persistence: BatchPersistence,
  ) {}

  private async runExclusive(translate: Translate, operation: () => Promise<PreviewApplyResult>): Promise<PreviewApplyResult> {
    if (this.disposed) return false;
    if (this.operationActive) {
      const message = translate("notice.batchBusy");
      this.notify(message);
      return { message, stale: false };
    }
    this.operationActive = true;
    try {
      return await withBatchSettlement(this.app, async () => this.disposed ? false : operation());
    } catch (error: unknown) {
      console.error("Number Suite batch preflight failed", error);
      const message = translate(error instanceof InvalidBatchRecoveryError ? "notice.batchInvalidRecovery" : "notice.batchFailed");
      this.notify(message);
      return { message, stale: false };
    } finally {
      this.operationActive = false;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.modalLifetime.abort();
  }

  private assertActive(): void {
    if (this.disposed) throw new BatchDisposedError();
  }

  private notify(message: string): void {
    if (!this.disposed) new Notice(message);
  }

  open(translate: Translate): void {
    if (this.disposed) return;
    new BatchModal(this.app, translate, this.modalLifetime.signal,
      (scope, operation, signal) => this.preview(scope, operation, translate, signal)).open();
  }

  async undo(translate: Translate): Promise<void> {
    await this.runExclusive(translate, async () => this.undoExclusive(translate));
  }

  async discardPendingRecovery(translate: Translate): Promise<void> {
    await this.runExclusive(translate, async () => {
      await this.persistence.ensureLoaded();
      if (this.disposed) return;
      const snapshot = this.persistence.getLastBatch();
      if (snapshot?.status !== "pending") {
        this.notify(translate("notice.noPendingRecovery"));
        return;
      }
      confirmDiscardBatchRecovery(this.app, translate, this.modalLifetime.signal, async () => {
        await this.runExclusive(translate, async () => {
          await this.persistence.ensureLoaded();
          if (this.disposed) return;
          if (this.persistence.getLastBatch() !== snapshot) {
            this.notify(translate("notice.batchRecoveryChanged"));
            return;
          }
          const path = await this.persistence.archiveLastBatch(snapshot);
          if (this.disposed) return;
          this.notify(translate("notice.batchRecoveryArchived", { path }));
          await this.persistence.setLastBatch(null);
          this.notify(translate("notice.batchRecoveryDiscarded"));
        });
      });
    });
  }

  private async undoExclusive(translate: Translate): Promise<void> {
    await this.persistence.ensureLoaded();
    if (this.disposed) return;
    const snapshot = this.persistence.getLastBatch();
    if (snapshot == null) {
      this.notify(translate("notice.noBatch"));
      return;
    }
    const preflight: BoundBatchFile[] = [];
    const bindings = new Map<string, TFile>();
    const expectedSources = new Map<string, string>();
    const originalBindings = this.recoveryBindings.get(snapshot);
    for (const item of snapshot.files) {
      const file = this.app.vault.getAbstractFileByPath(item.path);
      if (!(file instanceof TFile) || (originalBindings != null && originalBindings.get(item.path) !== file)) {
        this.notify(translate("notice.undoConflict"));
        return;
      }
      const current = await this.app.vault.read(file);
      this.assertActive();
      if (!this.fileBindingIsCurrent(file, item.path)) {
        this.notify(translate("notice.undoConflict"));
        return;
      }
      bindings.set(item.path, file);
      expectedSources.set(item.path, current);
      preflight.push({ file, path: item.path, before: current, after: item.before });
    }
    if (!(await this.validateBatchSources(expectedSources, bindings))) {
      this.notify(translate("notice.undoConflict"));
      return;
    }
    const verified: BoundBatchFile[] = [];
    for (const [index, item] of preflight.entries()) {
      if (!this.fileBindingIsCurrent(item.file, item.path)) {
        this.notify(translate("notice.undoConflict"));
        return;
      }
      const current = item.before;
      const snapshotFile = snapshot.files[index];
      if (snapshotFile == null) {
        this.notify(translate("notice.undoConflict"));
        return;
      }
      const matchesAfter = await digestText(current) === snapshotFile.afterHash;
      this.assertActive();
      if (current !== snapshotFile.before && !matchesAfter) {
        this.notify(translate("notice.undoConflict"));
        return;
      }
      verified.push({
        file: item.file,
        path: item.path,
        before: current,
        after: snapshotFile.before,
      });
    }
    const restored: BoundBatchFile[] = [];
    const remainingSources = new Map(verified.map((item) => [item.path, item.before] as const));
    if (this.disposed) return;
    const undoPending: LastBatchSnapshot = snapshot.status === "pending" ? snapshot : { ...snapshot, status: "pending" };
    this.recoveryBindings.set(snapshot, bindings);
    this.recoveryBindings.set(undoPending, bindings);
    try {
      if (undoPending !== snapshot && verified.some((item) => item.before !== item.after)) {
        await this.persistence.setLastBatch(undoPending);
      }
      for (const item of verified) {
        this.assertActive();
        if (
          !this.bindingsAreCurrent(verified)
          || !this.openMarkdownViewsMatch(remainingSources, bindings)
        ) throw new BatchChangedError();
        if (item.before !== item.after) {
          try {
            await this.replaceBoundExactly(item, item.before, item.after, "undo");
            restored.push(item);
          } catch (error) {
            if (error instanceof BatchWriteUncertainError) restored.push(item);
            throw error;
          }
        }
        remainingSources.delete(item.path);
      }
      await this.verifyCompletedWrites(verified);
      this.assertActive();
      await this.persistence.setLastBatch(null);
      this.notify(translate("notice.undoDone", { count: restored.length }));
    } catch (error) {
      console.error("Number Suite batch restore failed", error);
      const rollback = await this.rollbackBoundExactly(restored);
      for (const result of rollback) {
        if (result.status !== "restored") console.error("Number Suite restore rollback failed", result.error);
      }
      let recoverySaved = true;
      try {
        // An incomplete compensation is itself unresolved recovery. Keep all
        // original targets so the user can finish undoing the original batch.
        await this.persistence.setLastBatch(rollback.every((result) => result.status === "restored")
          ? snapshot : undoPending);
      } catch (persistenceError) {
        recoverySaved = false;
        console.error("Number Suite could not retain the recovery snapshot", persistenceError);
      }
      this.notify(this.batchFailureMessage(translate, error, rollback, "notice.undoConflict"));
      if (!recoverySaved) this.notify(translate("notice.batchRecoveryUncertain"));
    }
  }

  private filesForScope(scope: BatchScope): TFile[] {
    const { excludedFolders } = this.getSettings();
    let files: TFile[];
    if (scope.folder === null) {
      files = this.app.vault.getMarkdownFiles().filter((file) => !isExcluded(file.path, excludedFolders));
    } else {
      files = [];
      const prefix = `${scope.folder.path}/`;
      const folders = [scope.folder];
      for (const folder of folders) {
        if (isExcluded(folder.path, excludedFolders)) continue;
        for (const child of folder.children) {
          if (!child.path.startsWith(prefix)) continue;
          if (child instanceof TFolder) {
            folders.push(child);
          } else if (child instanceof TFile && child.extension.toLowerCase() === "md" && !isExcluded(child.path, excludedFolders)) {
            files.push(child);
          }
        }
      }
    }
    return files.sort((left, right) => left.path.localeCompare(right.path));
  }

  private openMarkdownViews(): MarkdownView[] {
    const views: MarkdownView[] = [];
    this.app.workspace.iterateAllLeaves((leaf) => {
      if (leaf.view instanceof MarkdownView && leaf.view.file != null) {
        views.push(leaf.view);
      }
    });
    return views;
  }

  private async validateBatchSources(
    expectedSources: ReadonlyMap<string, string>,
    expectedFiles: ReadonlyMap<string, TFile>,
  ): Promise<boolean> {
    const initialViews = this.openMarkdownViews();
    const relevantViews = initialViews.filter((view) => {
      const path = view.file?.path;
      return path != null && expectedSources.has(path);
    });
    const originalBindings = relevantViews.map((view) => ({
      view,
      path: view.file?.path ?? "",
      file: view.file,
      expected: expectedSources.get(view.file?.path ?? "") ?? "",
    }));
    if (!this.openMarkdownViewsMatch(expectedSources, expectedFiles, relevantViews)) return false;
    // A dirty editor may still hold the preview while sync has already delivered
    // a different disk revision. Calling view.save() here would erase that revision.
    for (const [path, expected] of expectedSources) {
      const file = expectedFiles.get(path);
      if (!file || !this.fileBindingIsCurrent(file, path)) return false;
      const current = await this.app.vault.read(file);
      this.assertActive();
      if (current !== expected || !this.fileBindingIsCurrent(file, path)) return false;
    }
    const currentViews = this.openMarkdownViews();
    if (originalBindings.some(({ view, path, file, expected }) => (
      !currentViews.includes(view)
      || view.file !== file
      || view.file?.path !== path
      || displayedMarkdown(view) !== expected
    ))) return false;
    return this.openMarkdownViewsMatch(expectedSources, expectedFiles, currentViews);
  }

  private openMarkdownViewsMatch(
    expectedSources: ReadonlyMap<string, string>,
    expectedFiles?: ReadonlyMap<string, TFile>,
    views = this.openMarkdownViews(),
  ): boolean {
    return views.every((view) => {
      const path = view.file?.path;
      if (path == null || !expectedSources.has(path)) return true;
      const expected = expectedSources.get(path);
      const expectedFile = expectedFiles?.get(path);
      return expected != null
        && (expectedFile == null || view.file === expectedFile)
        && displayedMarkdown(view) === expected;
    });
  }

  private fileBindingIsCurrent(file: TFile, path: string): boolean {
    return file.path === path && this.app.vault.getAbstractFileByPath(path) === file;
  }

  private bindingsAreCurrent(files: readonly BoundBatchFile[]): boolean {
    return files.every((item) => this.fileBindingIsCurrent(item.file, item.path));
  }

  private async verifyCompletedWrites(files: readonly BoundBatchFile[]): Promise<void> {
    for (const item of files) {
      this.assertActive();
      if (!this.fileBindingIsCurrent(item.file, item.path)
        || await this.app.vault.read(item.file) !== item.after) throw new BatchChangedError();
    }
    if (!this.bindingsAreCurrent(files)) throw new BatchChangedError();

    const filesByPath = new Map(files.map((item) => [item.path, item]));
    for (const view of this.openMarkdownViews()) {
      const item = filesByPath.get(view.file?.path ?? "");
      if (item == null) continue;
      const current = displayedMarkdown(view);
      // Obsidian may still be propagating the exact write to another pane.
      if (view.file !== item.file || (current !== item.before && current !== item.after)) {
        throw new BatchChangedError();
      }
    }
  }

  private openMarkdownViewsCompatible(
    item: BoundBatchFile,
    expected: string,
    replacement: string,
  ): boolean {
    return this.openMarkdownViews().every((view) => {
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
      if (mode === "apply" && isExcluded(item.path, this.getSettings().excludedFolders)) {
        throw new BatchChangedError();
      }
    };
    checkWrite();
    if (
      !this.fileBindingIsCurrent(item.file, item.path)
      || !this.openMarkdownViewsCompatible(item, expected, replacement)
    ) {
      throw new BatchChangedError();
    }
    let replacementAccepted = false;
    try {
      await this.app.vault.process(item.file, (current) => {
        checkWrite();
        if (
          !this.fileBindingIsCurrent(item.file, item.path)
          || !this.openMarkdownViewsCompatible(item, expected, replacement)
        ) {
          throw new BatchChangedError();
        }
        // A rejected forward process may never have committed its replacement.
        // Compensation can confirm that the original text is already present,
        // under the same file/editor guards, without accepting unrelated edits.
        if (current !== expected && !(mode === "rollback" && current === replacement)) {
          throw new ContentConflictError(item.path);
        }
        replacementAccepted = true;
        return replacement;
      });
    } catch (error) {
      if (replacementAccepted) throw new BatchWriteUncertainError(error);
      throw error;
    }
    if (
      !this.fileBindingIsCurrent(item.file, item.path)
      || !this.openMarkdownViewsCompatible(item, expected, replacement)
    ) {
      throw new BatchWriteUncertainError(new BatchChangedError(true));
    }
  }

  private async rollbackBoundExactly(
    replacements: readonly BoundBatchFile[],
  ): Promise<readonly BatchRollbackResult[]> {
    const results: BatchRollbackResult[] = [];
    for (const item of [...replacements].reverse()) {
      try {
        await this.replaceBoundExactly(item, item.after, item.before, "rollback");
        results.push({ path: item.path, status: "restored" });
      } catch (error) {
        results.push({
          path: item.path,
          status: error instanceof BatchWriteUncertainError ? "uncertain" : "failed",
          error,
        });
      }
    }
    return results;
  }

  private batchFailureMessage(
    translate: Translate,
    error: unknown,
    rollback: readonly BatchRollbackResult[],
    conflictKey: "notice.batchChanged" | "notice.undoConflict",
  ): string {
    const incomplete = rollback.filter((result) => result.status !== "restored");
    if (incomplete.length > 0) {
      return translate("notice.batchRollbackIncomplete", {
        restored: rollback.length - incomplete.length,
        failed: incomplete.filter((result) => result.status === "failed").length,
        uncertain: incomplete.filter((result) => result.status === "uncertain").length,
        files: incomplete.map((result) => result.path).join(", "),
      });
    } else if (isBatchConflict(error)) {
      return translate(conflictKey);
    } else {
      return translate(rollback.length === 0 ? "notice.batchFailed" : "notice.batchRolledBack", {
        count: rollback.length,
      });
    }
  }

  private async previewSource(file: TFile): Promise<string | null> {
    const views = this.openMarkdownViews().filter((view) => view.file?.path === file.path);
    if (views.some((view) => view.file !== file)) return null;
    if (views.length === 0) return this.app.vault.cachedRead(file);
    const sources = new Set(views.map((view) => displayedMarkdown(view)));
    return sources.size === 1 ? sources.values().next().value ?? "" : null;
  }

  private async preview(
    scope: BatchScope,
    operation: TransformOperation,
    translate: Translate,
    signal: AbortSignal,
  ): Promise<BatchPreview | null> {
    if (this.disposed || signal.aborted) return null;
    if (scope.folder && (scope.folder.path !== scope.label || this.app.vault.getAbstractFileByPath(scope.label) !== scope.folder)) {
      this.notify(translate("notice.batchChanged"));
      return null;
    }
    const documents: PreviewDocument[] = [];
    const candidates: Array<Readonly<{ file: TFile; path: string; source: string }>> = [];
    let invalidFrontmatter = 0;
    const selectedFiles = this.filesForScope(scope).map((file) => ({ file, path: file.path }));
    for (const { file, path } of selectedFiles) {
      if (!this.fileBindingIsCurrent(file, path)) {
        this.notify(translate("notice.batchChanged"));
        return null;
      }
      const source = await this.previewSource(file);
      if (this.disposed || signal.aborted) return null;
      if (source == null || !this.fileBindingIsCurrent(file, path)) {
        this.notify(translate("notice.batchChanged"));
        return null;
      }
      const result = createSourcePlan(source, operation, this.getSettings());
      if (result.status === "invalid-frontmatter" || result.status === "invalid-properties") {
        invalidFrontmatter += 1;
      }
      if (result.status === "ready") candidates.push({ file, path, source });
      if (result.status === "ready" && result.plan != null) {
        const document = { path, plan: result.plan };
        if (planNeedsPreview(document.plan)) documents.push(document);
      }
    }
    if (invalidFrontmatter > 0) {
      this.notify(translate("notice.batchSkippedInvalid", { count: invalidFrontmatter }));
    }
    const bindings = new Map(candidates.map(({ path, file }) => [path, file] as const));
    const previewIsCurrent = (): boolean => {
      if (this.disposed || signal.aborted) return false;
      if (candidates.every(({ file, path }) => this.fileBindingIsCurrent(file, path))) return true;
      this.notify(translate("notice.batchChanged"));
      return false;
    };
    if (!previewIsCurrent()) return null;
    return {
      checkedCount: selectedFiles.length,
      app: this.app,
      operation,
      documents,
      translate,
      ...(operation === "remove" || operation === "renumber" ? {
        cleanupScope: this.getSettings().cleanupScope,
        onCleanupScopeChange: (scope: import("../core/types").CleanupScope) => {
          if (!previewIsCurrent()) return [];
          return candidates.flatMap((candidate) => {
            const replanned = createSourcePlan(candidate.source, operation, this.getSettings(), scope);
            if (replanned.status !== "ready" || replanned.plan == null) return [];
            const document = { path: candidate.path, plan: replanned.plan };
            return planNeedsPreview(document.plan) ? [document] : [];
          });
        },
      } : {}),
      onConfirm: async (selected = documents) => {
        if (!previewIsCurrent()) return false;
        return this.apply(selected, operation, translate, bindings);
      },
    };
  }

  private async apply(
    documents: readonly PreviewDocument[],
    operation: TransformOperation,
    translate: Translate,
    bindings: ReadonlyMap<string, TFile>,
  ): Promise<PreviewApplyResult> {
    const changed = documents.filter((document) => planChangesSource(document.plan));
    if (changed.length === 0) return;
    return this.runExclusive(translate, async () => this.applyExclusive(changed, operation, translate, bindings));
  }

  private async applyExclusive(
    documents: readonly PreviewDocument[],
    operation: TransformOperation,
    translate: Translate,
    bindings: ReadonlyMap<string, TFile>,
  ): Promise<PreviewApplyResult> {
    await this.persistence.ensureLoaded();
    if (this.disposed) return false;
    const previousSnapshot = this.persistence.getLastBatch();
    if (previousSnapshot?.status === "pending") {
      const message = translate("notice.batchRecoveryPending");
      this.notify(message);
      return { message, stale: false };
    }
    const expectedSources = new Map(documents.map((document) => (
      [document.path, document.plan.source] as const
    )));
    const files: BoundBatchFile[] = [];
    const seen = new Set<string>();
    const { excludedFolders } = this.getSettings();
    for (const document of documents) {
      if (seen.has(document.path) || isExcluded(document.path, excludedFolders)) {
        this.notify(translate("notice.batchChanged"));
        return false;
      }
      seen.add(document.path);
      const file = bindings.get(document.path);
      if (file == null || !this.fileBindingIsCurrent(file, document.path)) {
        this.notify(translate("notice.batchChanged"));
        return false;
      }
      files.push({
        file,
        path: document.path,
        before: document.plan.source,
        after: document.plan.result,
      });
    }
    if (
      !this.bindingsAreCurrent(files)
      || !(await this.validateBatchSources(expectedSources, bindings))
    ) {
      this.notify(translate("notice.batchChanged"));
      return false;
    }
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
    if (snapshotSizeBytes(pendingSnapshot) > limit * 1024 * 1024) {
      const message = translate("notice.batchTooLarge", { limit });
      this.notify(message);
      return { message, stale: false };
    }
    const modified: BoundBatchFile[] = [];
    const remainingSources = new Map(expectedSources);
    if (this.disposed) return false;
    const recoveryBindings = new Map(files.map(({ path, file }) => [path, file]));
    this.recoveryBindings.set(pendingSnapshot, recoveryBindings);
    try {
      await this.persistence.setLastBatch(pendingSnapshot);
      for (const item of files) {
        this.assertActive();
        if (
          !this.bindingsAreCurrent(files)
          || !this.openMarkdownViewsMatch(remainingSources, bindings)
        ) throw new BatchChangedError();
        try {
          await this.replaceBoundExactly(item, item.before, item.after, "apply");
          modified.push(item);
        } catch (error) {
          if (error instanceof BatchWriteUncertainError) modified.push(item);
          throw error;
        }
        remainingSources.delete(item.path);
      }
      const appliedSnapshot: LastBatchSnapshot = {
        ...pendingSnapshot,
        status: "applied",
        files: pendingSnapshot.files.map((item) => ({ ...item })),
      };
      this.recoveryBindings.set(appliedSnapshot, recoveryBindings);
      await this.verifyCompletedWrites(files);
      this.assertActive();
      await this.persistence.setLastBatch(appliedSnapshot);
      this.notify(translate("notice.batchApplied", { count: modified.length }));
    } catch (error) {
      console.error("Number Suite batch failed", error);
      const rollback = await this.rollbackBoundExactly(modified);
      for (const result of rollback) {
        if (result.status !== "restored") console.error("Number Suite batch rollback failed", result.error);
      }
      let recoverySaved = true;
      try {
        const unresolved = new Set(rollback.filter((result) => result.status !== "restored").map(({ path }) => path));
        const recovery = unresolved.size === 0 ? previousSnapshot : {
          ...pendingSnapshot,
          files: pendingSnapshot.files.filter(({ path }) => unresolved.has(path)),
        };
        if (recovery != null && unresolved.size > 0) this.recoveryBindings.set(recovery, recoveryBindings);
        await this.persistence.setLastBatch(recovery);
      } catch (persistenceError) {
        recoverySaved = false;
        console.error("Number Suite could not retain the recovery snapshot", persistenceError);
      }
      const message = this.batchFailureMessage(translate, error, rollback, "notice.batchChanged");
      this.notify(message);
      if (!recoverySaved) {
        const recoveryMessage = translate("notice.batchRecoveryUncertain");
        this.notify(recoveryMessage);
        return { message: [message, recoveryMessage].join(" "), stale: true };
      }
      return { message, stale: isBatchConflict(error) || rollback.some((result) => result.status !== "restored") };
    }
  }
}
