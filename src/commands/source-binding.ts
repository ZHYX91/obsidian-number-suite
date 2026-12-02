import { MarkdownView, type App, type Editor, type MarkdownFileInfo } from "obsidian";
import { displayedMarkdown, markdownPanesAtPath } from "../adapters/markdown-source-binding";

/** Pin an editable source, including the registered file object, for deferred commands. */
export function captureSourceBinding(app: App, editor: Editor, info: MarkdownView | MarkdownFileInfo) {
  const file = info.file;
  const path = file?.path;
  const source = editor.getValue();
  const view = info instanceof MarkdownView ? info : null;
  return {
    source,
    editor,
    view,
    isCurrent(expectedSource = source): boolean {
      if (file == null || path == null || info.file !== file || file.path !== path
        || app.vault.getAbstractFileByPath(path) !== file || editor.getValue() !== expectedSource) return false;
      const panes = markdownPanesAtPath(app, path);
      try {
        if (panes.some(({ view: pane }) => {
          if (pane.file !== file) return true;
          const visible = displayedMarkdown(pane);
          // Focus restoration after a write can precede native peer refresh.
          // Before a write, every pane must still show the previewed source.
          return visible !== expectedSource && (expectedSource === source || visible !== source);
        })) return false;
      } catch {
        return false;
      }
      if (view !== null) return panes.some((pane) => pane.view === view)
        && view.editor === editor && view.getMode() === "source" && view.containerEl.isConnected;
      if (info.editor != null && info.editor !== editor) return false;
      // File-info can retain an Editor after its owning pane closes or changes mode.
      // Require a live editable owner even when that retained reference still matches.
      return panes.some((leaf) => leaf.view.file === file && leaf.view.editor === editor
        && leaf.view.getMode() === "source" && leaf.view.containerEl.isConnected);
    },
  };
}
