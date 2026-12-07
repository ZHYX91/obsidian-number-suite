import type { Editor, EditorChange } from "obsidian";

interface ConfirmedEditorPlan {
  readonly source: string;
  readonly result: string;
  readonly changes: readonly Readonly<{ from: number; to: number; insert: string }>[];
}

/** A dispatched transaction can be filtered or rewritten by the host or another extension. */
export function commitConfirmedEditorPlan(editor: Editor, plan: ConfirmedEditorPlan, origin?: string): boolean {
  if (editor.getValue() !== plan.source) return false;
  const changes: EditorChange[] = plan.changes.map((change) => ({
    from: editor.offsetToPos(change.from),
    to: editor.offsetToPos(change.to),
    text: change.insert,
  }));
  if (editor.getValue() !== plan.source) return false;
  if (origin === undefined) editor.transaction({ changes });
  else editor.transaction({ changes }, origin);
  // Preserve the actual result on refusal; a second write could overwrite a
  // concurrent edit or bypass a host filter. Only the exact preview is success.
  return editor.getValue() === plan.result;
}
