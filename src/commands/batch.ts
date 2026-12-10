import { Notice, TFile, TFolder, type App } from "obsidian";

import { BatchExecution, type BatchPersistence, type BatchUnavailable, type BatchWriteFailure } from "../adapters/obsidian/batch-execution";
import { batchFileIsCurrent, isBatchPathExcluded, readBatchPreviewSource } from "../adapters/obsidian/batch-sources";
import type { Translate } from "../config/i18n";
import type { NumberSuiteSettings } from "../config/settings";
import type { CleanupScope, TransformOperation, TransformPlan } from "../core/types";
import { planChangesSource } from "../core/transform";
import { BatchModal, confirmDiscardBatchRecovery, type BatchScope, type BatchPreview } from "../ui/batch-modals";
import type { PreviewApplyResult, PreviewDocument } from "../ui/preview-modal";
import { createSourcePlan } from "./transform-options";

export function planNeedsPreview(plan: TransformPlan): boolean {
  return planChangesSource(plan) || plan.changes.length > 0 || plan.warnings.length > 0;
}

export class BatchController {
  private readonly modalLifetime = new AbortController();
  private readonly execution: BatchExecution;

  constructor(
    private readonly app: App,
    private readonly getSettings: () => NumberSuiteSettings,
    persistence: BatchPersistence,
  ) {
    this.execution = new BatchExecution(app, getSettings, persistence, this.modalLifetime.signal);
  }

  dispose(): void {
    this.modalLifetime.abort();
  }

  private notify(message: string): void {
    if (!this.modalLifetime.signal.aborted) new Notice(message);
  }

  open(translate: Translate): void {
    if (this.modalLifetime.signal.aborted) return;
    new BatchModal(this.app, translate, this.modalLifetime.signal,
      (scope, operation, signal) => this.preview(scope, operation, translate, signal)).open();
  }

  async undo(translate: Translate): Promise<void> {
    const outcome = await this.execution.undo();
    switch (outcome.status) {
      case "no-batch": this.notify(translate("notice.noBatch")); break;
      case "undo-conflict": this.notify(translate("notice.undoConflict")); break;
      case "undone": this.notify(translate("notice.undoDone", { count: outcome.count })); break;
      case "write-failed": this.reportWriteFailure(outcome, translate, "notice.undoConflict"); break;
      default: this.reportUnavailable(outcome.status, translate);
    }
  }

  async discardPendingRecovery(translate: Translate): Promise<void> {
    const pending = await this.execution.pendingRecovery();
    switch (pending.status) {
      case "no-pending-recovery": this.notify(translate("notice.noPendingRecovery")); return;
      case "pending-recovery": break;
      default: this.reportUnavailable(pending.status, translate); return;
    }
    confirmDiscardBatchRecovery(this.app, translate, this.modalLifetime.signal, async () => {
      const outcome = await this.execution.discardRecovery(pending.snapshot,
        (path) => this.notify(translate("notice.batchRecoveryArchived", { path })));
      switch (outcome.status) {
        case "recovery-changed": this.notify(translate("notice.batchRecoveryChanged")); break;
        case "discarded": this.notify(translate("notice.batchRecoveryDiscarded")); break;
        default: this.reportUnavailable(outcome.status, translate);
      }
    });
  }

  private filesForScope(scope: BatchScope): TFile[] {
    const { excludedFolders } = this.getSettings();
    let files: TFile[];
    if (scope.folder === null) {
      files = this.app.vault.getMarkdownFiles().filter((file) => !isBatchPathExcluded(file.path, excludedFolders));
    } else {
      files = [];
      const prefix = `${scope.folder.path}/`;
      const folders = [scope.folder];
      for (const folder of folders) {
        if (isBatchPathExcluded(folder.path, excludedFolders)) continue;
        for (const child of folder.children) {
          if (!child.path.startsWith(prefix)) continue;
          if (child instanceof TFolder) {
            folders.push(child);
          } else if (child instanceof TFile && child.extension.toLowerCase() === "md" && !isBatchPathExcluded(child.path, excludedFolders)) {
            files.push(child);
          }
        }
      }
    }
    return files.sort((left, right) => left.path.localeCompare(right.path));
  }

  private async preview(
    scope: BatchScope,
    operation: TransformOperation,
    translate: Translate,
    signal: AbortSignal,
  ): Promise<BatchPreview | null> {
    if (this.modalLifetime.signal.aborted || signal.aborted) return null;
    if (scope.folder && (scope.folder.path !== scope.label || this.app.vault.getAbstractFileByPath(scope.label) !== scope.folder)) {
      this.notify(translate("notice.batchChanged"));
      return null;
    }
    const documents: PreviewDocument[] = [];
    const candidates: Array<Readonly<{ file: TFile; path: string; source: string }>> = [];
    let invalidFrontmatter = 0;
    const selectedFiles = this.filesForScope(scope).map((file) => ({ file, path: file.path }));
    for (const { file, path } of selectedFiles) {
      if (!batchFileIsCurrent(this.app, file, path)) {
        this.notify(translate("notice.batchChanged"));
        return null;
      }
      const source = await readBatchPreviewSource(this.app, file);
      if (this.modalLifetime.signal.aborted || signal.aborted) return null;
      if (source == null || !batchFileIsCurrent(this.app, file, path)) {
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
      if (this.modalLifetime.signal.aborted || signal.aborted) return false;
      if (candidates.every(({ file, path }) => batchFileIsCurrent(this.app, file, path))) return true;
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
        onCleanupScopeChange: (scope: CleanupScope) => {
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
    const changes = documents.map(({ path, plan: { source, result } }) => ({ path, source, result }));
    const outcome = await this.execution.apply(changes, operation, bindings);
    let message: string;
    switch (outcome.status) {
      case "no-changes": return;
      case "applied": this.notify(translate("notice.batchApplied", { count: outcome.count })); return;
      case "stale": this.notify(translate("notice.batchChanged")); return false;
      case "write-failed": return this.reportWriteFailure(outcome, translate, "notice.batchChanged");
      case "recovery-pending": message = translate("notice.batchRecoveryPending"); break;
      case "too-large": message = translate("notice.batchTooLarge", { limit: outcome.limit }); break;
      default: {
        const unavailable = this.reportUnavailable(outcome.status, translate);
        return unavailable === false ? false : { message: unavailable, stale: false };
      }
    }
    this.notify(message);
    return { message, stale: false };
  }

  private reportUnavailable(status: BatchUnavailable["status"], translate: Translate): string | false {
    if (status === "disposed") return false;
    const key = {
      busy: "notice.batchBusy",
      "invalid-recovery": "notice.batchInvalidRecovery",
      "preflight-failed": "notice.batchFailed",
    } as const;
    const message = translate(key[status]);
    this.notify(message);
    return message;
  }

  private reportWriteFailure(
    outcome: BatchWriteFailure,
    translate: Translate,
    conflictKey: "notice.batchChanged" | "notice.undoConflict",
  ): { message: string; stale: boolean } {
    const { rollback, conflict, recoverySaved } = outcome;
    const incomplete = rollback.filter((result) => result.status !== "restored");
    let message: string;
    if (incomplete.length > 0) {
      message = translate("notice.batchRollbackIncomplete", {
        restored: rollback.length - incomplete.length,
        failed: incomplete.filter((result) => result.status === "failed").length,
        uncertain: incomplete.filter((result) => result.status === "uncertain").length,
        files: incomplete.map((result) => result.path).join(", "),
      });
    } else if (conflict) {
      message = translate(conflictKey);
    } else {
      message = translate(rollback.length === 0 ? "notice.batchFailed" : "notice.batchRolledBack", { count: rollback.length });
    }
    this.notify(message);
    if (!recoverySaved) {
      const recoveryMessage = translate("notice.batchRecoveryUncertain");
      this.notify(recoveryMessage);
      message = [message, recoveryMessage].join(" ");
    }
    return { message, stale: conflict || incomplete.length > 0 || !recoverySaved };
  }
}
