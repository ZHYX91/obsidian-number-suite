import type { HeadingMovePlan } from "../application/heading-map-reorder";
import { commitConfirmedEditorPlan } from "./obsidian/editor-write";
import { MarkdownView, type App, type Editor, type TFile, type WorkspaceLeaf } from "obsidian";

export function displayedMarkdown(view: MarkdownView): string {
  return view.getMode() === "preview" ? view.getViewData() : view.editor.getValue();
}

export function isExternalMarkdownPath(path?: string | null): boolean {
  return path?.startsWith("file:") === true;
}

/** External Markdown belongs to a live editor. A URI alone does not identify its buffer. */
export function externalMarkdownView(
  app: App, path: string, preferred?: WorkspaceLeaf | null,
): MarkdownView | undefined {
  const workspace = app.workspace;
  const matches = workspace.getLeavesOfType("markdown").map((leaf) => leaf.view)
    .filter((view): view is MarkdownView => view instanceof MarkdownView
      && view.file?.path === path && view.getState().file === path);
  if (preferred != null) return matches.find((view) => view === preferred.view);
  const active = workspace.getActiveViewOfType(MarkdownView);
  if (active != null && matches.includes(active)) return active;
  const recent = workspace.getMostRecentLeaf()?.view;
  return matches.find((view) => view === recent) ?? (matches.length === 1 ? matches[0] : undefined);
}

export interface BoundMarkdownSource {
  readonly leaf: WorkspaceLeaf | null;
  readonly source: string;
}

/** Prefer an explicitly bound pane, then the active same-file pane, then a unique same-file pane. */
export function markdownSourceLeaf(app: App, file: TFile, preferredLeaf: WorkspaceLeaf | null): WorkspaceLeaf | null {
  const matching: WorkspaceLeaf[] = [];
  app.workspace.iterateAllLeaves((leaf) => {
    if (leaf.view instanceof MarkdownView && leaf.view.file === file) matching.push(leaf);
  });
  if (preferredLeaf != null && matching.includes(preferredLeaf)) return preferredLeaf;
  const active = app.workspace.getActiveViewOfType(MarkdownView);
  if (active?.file === file && matching.includes(active.leaf)) return active.leaf;
  return matching.length === 1 ? matching[0]! : null;
}

export async function readBoundMarkdownSource(
  app: App, file: TFile, preferredLeaf: WorkspaceLeaf | null,
): Promise<BoundMarkdownSource> {
  const leaf = markdownSourceLeaf(app, file, preferredLeaf);
  if (leaf?.view instanceof MarkdownView) return { leaf, source: displayedMarkdown(leaf.view) };
  return { leaf: null, source: await app.vault.cachedRead(file) };
}

export interface SectionEditorBinding {
  readonly leaf: WorkspaceLeaf;
  readonly view: MarkdownView;
  readonly editor: Editor;
}

export function bindSectionEditor(leaf: WorkspaceLeaf | null): SectionEditorBinding | null {
  if (!(leaf?.view instanceof MarkdownView)) return null;
  return { leaf, view: leaf.view, editor: leaf.view.editor };
}

export function markdownPanesAtPath(app: App, path: string): Array<WorkspaceLeaf & { view: MarkdownView }> {
  return app.workspace.getLeavesOfType("markdown").filter((leaf): leaf is WorkspaceLeaf & { view: MarkdownView } =>
    leaf.view instanceof MarkdownView && leaf.view.file?.path === path);
}

/** Recheck the live editors and apply one native undo step without an intervening await. */
export function commitSectionMove(
  app: App, file: TFile, path: string, binding: SectionEditorBinding | null, plan: HeadingMovePlan,
): SectionEditorBinding | "no-editor" | "stale" {
  if (file.path !== path || app.vault.getAbstractFileByPath(path) !== file) return "stale";
  if (binding == null) return "no-editor";
  const { leaf, view, editor } = binding;
  const panes = markdownPanesAtPath(app, path);
  if (!panes.some((pane) => pane === leaf) || leaf.view !== view || view.file !== file || view.editor !== editor) return "stale";
  if (view.getMode() !== "source") return "no-editor";
  if (panes.some((pane) => pane.view.file !== file || displayedMarkdown(pane.view) !== plan.expectedSource)
    || plan.expectedSource.slice(plan.from, plan.to) !== plan.original) return "stale";
  if (!commitConfirmedEditorPlan(editor, {
    source: plan.expectedSource, result: plan.resultSource,
    changes: [{ from: plan.from, to: plan.to, insert: plan.replacement }],
  })) return "stale";
  return binding;
}
