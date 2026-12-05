import {
  Notice,
  type App,
  type Editor,
  type MarkdownFileInfo,
  type MarkdownView,
  type Menu,
} from "obsidian";

import type { Translate } from "../config/i18n";
import { commitConfirmedEditorPlan } from "../adapters/obsidian/editor-write";
import { createStableReferencePlan, type StableReferencePlan } from "../core/stable-reference";
import { captureSourceBinding } from "./source-binding";
import { StableReferenceModal } from "../ui/stable-reference-modal";

function applyChange(editor: Editor, plan: StableReferencePlan): void {
  if (plan.change == null) return;
  const change = plan.change;
  if (!commitConfirmedEditorPlan(editor, {
    source: plan.source,
    result: plan.source.slice(0, change.from) + change.insert + plan.source.slice(change.to),
    changes: [change],
  }, "number-suite-stable-reference")) {
    throw new Error("The editor did not apply the confirmed cross-reference plan.");
  }
}

async function writeClipboard(text: string, owner: Window | null): Promise<void> {
  const clipboard = (owner?.navigator ?? (typeof navigator === "undefined" ? undefined : navigator))?.clipboard;
  if (clipboard?.writeText == null) {
    throw new Error("Clipboard API is unavailable.");
  }
  await clipboard.writeText(text);
}

async function copyWithNotice(plan: StableReferencePlan, t: Translate, created: boolean, owner: Window | null, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  try {
    await writeClipboard(plan.link, owner);
    if (signal?.aborted) return;
    new Notice(t(created ? "reference.notice.createdCopied" : "reference.notice.copied"));
  } catch (error: unknown) {
    if (signal?.aborted) return;
    console.error("Number Suite could not copy the cross-reference", error);
    new Notice(t("reference.notice.copyFailed"));
  }
}

export function addStableReferenceContextMenuItem(
  app: App,
  menu: Menu,
  editor: Editor,
  info: MarkdownView | MarkdownFileInfo,
  translate: Translate,
  contextOffset?: number,
  signal?: AbortSignal,
): void {
  if (signal?.aborted) return;
  const file = info.file;
  if (file == null || file.extension.toLowerCase() !== "md") return;
  const binding = captureSourceBinding(app, editor, info);
  const { source } = binding;
  const cursorOffset = contextOffset ?? editor.posToOffset(editor.getCursor("head"));
  const plan = createStableReferencePlan(source, cursorOffset);
  if (plan == null) return;
  menu.addItem((item) => item
    .setTitle(translate("reference.menu.copy"))
    .setIcon("copy")
    .onClick((event) => {
      if (signal?.aborted) return;
      if (!binding.isCurrent()) { new Notice(translate("notice.stalePreview")); return; }
      if (plan.change == null) {
        const current = editor.getValue();
        const refreshed = createStableReferencePlan(current, cursorOffset);
        if (
          !binding.isCurrent()
          || current !== source
          || refreshed == null
          || refreshed.change != null
          || refreshed.blockId !== plan.blockId
          || refreshed.target.kind !== plan.target.kind
          || refreshed.target.line !== plan.target.line
          || refreshed.link !== plan.link
        ) {
          new Notice(translate("notice.stalePreview"));
          return;
        }
        void copyWithNotice(refreshed, translate, false, event?.view ?? binding.view?.containerEl.ownerDocument?.defaultView ?? null, signal);
        return;
      }
      new StableReferenceModal({
        app,
        plan,
        translate,
        ...(signal === undefined ? {} : { signal }),
        onConfirm: async (owner) => {
          if (signal?.aborted) return;
          const current = editor.getValue();
          const refreshed = createStableReferencePlan(current, cursorOffset);
          if (
            !binding.isCurrent()
            || current !== source
            || refreshed == null
            || refreshed.blockId !== plan.blockId
            || refreshed.target.kind !== plan.target.kind
            || refreshed.target.line !== plan.target.line
          ) {
            new Notice(translate("notice.stalePreview"));
            return;
          }
          applyChange(editor, plan);
          await copyWithNotice(plan, translate, true, owner ?? event?.view ?? null, signal);
        },
      }).open();
    }));
}
