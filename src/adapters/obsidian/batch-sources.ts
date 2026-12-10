import { MarkdownView, type App, type TFile } from "obsidian";

import { displayedMarkdown } from "../markdown-source-binding";

export function isBatchPathExcluded(path: string, excludedFolders: readonly string[]): boolean {
  return excludedFolders.some((folder) => path === folder || path.startsWith(`${folder}/`));
}

export function batchFileIsCurrent(app: App, file: TFile, path: string): boolean {
  return file.path === path && app.vault.getAbstractFileByPath(path) === file;
}

export function openBatchMarkdownViews(app: App): MarkdownView[] {
  const views: MarkdownView[] = [];
  app.workspace.iterateAllLeaves((leaf) => {
    if (leaf.view instanceof MarkdownView && leaf.view.file != null) views.push(leaf.view);
  });
  return views;
}

export async function readBatchPreviewSource(app: App, file: TFile): Promise<string | null> {
  const views = openBatchMarkdownViews(app).filter((view) => view.file?.path === file.path);
  if (views.some((view) => view.file !== file)) return null;
  if (views.length === 0) return app.vault.cachedRead(file);
  const sources = new Set(views.map((view) => displayedMarkdown(view)));
  return sources.size === 1 ? sources.values().next().value ?? "" : null;
}
