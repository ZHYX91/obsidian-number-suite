// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TFile, type App } from "obsidian";
import { NoteSaveCoordinator } from "../../src/application/note-save-coordinator";
import { createTranslator } from "../../src/config/i18n";
import { DEFAULT_SETTINGS } from "../../src/config/settings";
import { clearNoteControlSessions, NoteControlPane } from "../../src/ui/note-control-modal";
import { installDomFixture } from "./dom-fixture";
import { fixtureProperties, mockNoteYamlApi, noteWithProperties } from "./note-properties-fixture";

interface PaneInternals {
  coordinator: NoteSaveCoordinator | null;
  file: TFile | null;
  frontmatter: Record<string, unknown> | null;
  createCoordinator(file: TFile): void;
  reload(): Promise<void>;
  retryDraft(overwrite?: boolean): void;
  reloadLatest(): void;
  applyLevelNumber(kind: "first-number", level: 1, raw: string, input: HTMLInputElement): void;
  finishLevelNumber(kind: "first-number", input: HTMLInputElement): void;
}

beforeEach(() => {
  installDomFixture();
  mockNoteYamlApi();
  document.body.replaceChildren();
});
afterEach(() => vi.restoreAllMocks());

function harness(initial: Record<string, unknown> = {}) {
  let current = noteWithProperties(initial);
  let failure: Error | null = null;
  let registered: TFile | null = null;
  let pendingRead: Promise<void> | null = null;
  const write = vi.fn(async (_file: TFile, apply: (source: string) => string) => {
    if (failure != null) throw failure;
    if (pendingRead != null) await pendingRead;
    current = apply(current);
    return current;
  });
  const app = {
    vault: {
      process: write,
      cachedRead: vi.fn().mockImplementation(async () => current),
      getAbstractFileByPath: (path: string) => registered?.path === path ? registered : null,
    },
  } as unknown as App;
  const host = document.createElement("div");
  const status = document.createElement("div");
  const actions = { refreshDisplay: vi.fn(), runCurrent: vi.fn(), openBatch: vi.fn(), openGlobalSettings: vi.fn() };
  const makePane = () => {
    const pane = new NoteControlPane(app, host, () => DEFAULT_SETTINGS, () => createTranslator("en"), actions);
    Object.assign(pane, { render: vi.fn(), renderLoading: vi.fn(), renderUnavailable: vi.fn(), saveStatus: status });
    return { pane, internal: pane as unknown as PaneInternals };
  };
  const { pane, internal } = makePane();
  const file = new (TFile as unknown as new (path: string) => TFile)("A.md");
  registered = file;
  internal.file = file;
  internal.frontmatter = structuredClone(initial);
  internal.createCoordinator(file);
  return { app, pane, internal, file, host, status, write, makePane, actions,
    current: () => fixtureProperties(current), source: () => current,
    external: (value: Record<string, unknown> | string) => {
      current = typeof value === "string" ? value : noteWithProperties(value);
    },
    fail: (error: Error | null) => { failure = error; },
    register: (replacement: TFile | null) => { registered = replacement; },
    deferWrite: () => {
      let resume = () => undefined as void;
      pendingRead = new Promise<void>((resolve) => { resume = resolve; });
      return () => { pendingRead = null; resume(); };
    } };
}

describe("current-note pane lifecycle", () => {
  it("refuses a deleted/replaced original before dispatching a Properties write", async () => {
    const h = harness();
    const replacement = new (TFile as unknown as new (path: string) => TFile)("A.md");
    h.internal.coordinator?.update({ kind: "show-virtual", value: "on" });
    h.register(replacement);
    h.external({ owner: "replacement" });
    await h.internal.coordinator?.flush();
    expect(h.write).not.toHaveBeenCalled();
    expect(h.current()).toEqual({ owner: "replacement" });
    expect(h.internal.coordinator?.state).toBe("error");
    expect(h.internal.coordinator?.pending).toBe(true);
    expect(h.actions.refreshDisplay).not.toHaveBeenCalled();
    h.pane.destroy();
  });

  it.each(["delete", "replace", "rename"] as const)("rechecks the registered file inside the actual callback after %s", async (change) => {
    const h = harness({ owner: "original" });
    const resume = h.deferWrite();
    const coordinator = h.internal.coordinator!;
    coordinator.update({ kind: "show-virtual", value: "on" });
    const writing = coordinator.flush();
    await Promise.resolve();
    expect(h.write).toHaveBeenCalledOnce();
    if (change === "delete") h.register(null);
    else if (change === "replace") {
      h.register(new (TFile as unknown as new (path: string) => TFile)("A.md"));
      h.external({ owner: "replacement" });
    } else h.file.path = "Moved.md";
    const before = structuredClone(h.current());
    resume();
    await writing;
    expect(h.current()).toEqual(before);
    expect(coordinator.state).toBe("error");
    expect(coordinator.pending).toBe(true);
    expect(h.actions.refreshDisplay).not.toHaveBeenCalled();
    // A new explicit save attempt can follow the same original TFile's rename.
    if (change === "rename") {
      await coordinator.flush();
      expect(coordinator.state).toBe("saved");
      expect(h.current()["number-suite"]).toEqual(["heading.virtual=true"]);
    }
    h.pane.destroy();
  });

  it("refuses unsafe raw YAML that arrives after the write was dispatched and retains the draft", async () => {
    const original = { "number-suite": ["heading.virtual=true"], owner: "unchanged" };
    const h = harness(original);
    const resume = h.deferWrite();
    const coordinator = h.internal.coordinator!;
    coordinator.update({ kind: "show-virtual", value: "off" });
    const writing = coordinator.flush();
    await Promise.resolve();
    expect(h.write).toHaveBeenCalledOnce();

    const quoted = h.source().replace("number-suite:", '"number-suite":');
    expect(fixtureProperties(quoted)).toEqual(original);
    h.external(quoted);
    resume();
    await writing;
    expect(h.source()).toBe(quoted);
    expect(coordinator.state).toBe("error");
    expect(coordinator.pending).toBe(true);
    expect(h.actions.refreshDisplay).not.toHaveBeenCalled();

    const newerBody = "## Newer body\r\n\nfollow-up";
    h.external(noteWithProperties(original, newerBody));
    await coordinator.flush();
    expect(h.current()).toEqual({ "number-suite": ["heading.virtual=false"], owner: "unchanged" });
    expect(h.source().endsWith(newerBody)).toBe(true);
    expect(coordinator.state).toBe("saved");
    h.pane.destroy();
  });

  it("keeps a valid pending save when the pane changes and permits an original rename before dispatch", async () => {
    const h = harness();
    h.file.path = "Moved.md";
    const resume = h.deferWrite();
    const coordinator = h.internal.coordinator!;
    coordinator.update({ kind: "show-virtual", value: "off" });
    const writing = coordinator.flush();
    await Promise.resolve();
    h.pane.setFile(null, false);
    resume();
    await writing;
    expect(coordinator.state).toBe("saved");
    expect(h.current()["number-suite"]).toEqual(["heading.virtual=false"]);
    expect(h.write).toHaveBeenCalledOnce();
    h.pane.destroy();
  });

  it("keeps numeric text local until valid blur/Enter commit and shows inline errors", async () => {
    const h = harness();
    const input = h.host.appendChild(document.createElement("input"));
    h.internal.applyLevelNumber("first-number", 1, "3", input);
    h.internal.applyLevelNumber("first-number", 1, "-1", input);
    h.internal.finishLevelNumber("first-number", input);
    await Promise.resolve();
    expect(h.write).not.toHaveBeenCalled();
    expect(h.host.textContent).toContain("whole number");
    expect(h.status.textContent).toContain("Unsaved changes");
    h.internal.applyLevelNumber("first-number", 1, "4", input);
    h.internal.finishLevelNumber("first-number", input);
    await h.internal.coordinator?.flush();
    expect(h.current()["number-suite"]).toEqual(["heading.first-number.h1=4"]);
    expect(h.status.textContent).toBe("Saved");
    h.pane.destroy();
  });

  it("coalesces external updates while navigating display controls and reads after focus leaves", async () => {
    const h = harness();
    document.body.appendChild(h.host);
    const display = h.host.querySelector<HTMLElement>('[role="tabpanel"]')!;
    const first = display.createEl("input");
    const second = display.createEl("select");
    first.focus();
    h.pane.refresh();
    h.pane.refresh();
    second.focus();
    await Promise.resolve();
    expect(h.app.vault.cachedRead).not.toHaveBeenCalled();
    h.host.querySelector<HTMLButtonElement>('[role="tab"]')!.focus();
    await vi.waitFor(() => expect(h.app.vault.cachedRead).toHaveBeenCalledExactlyOnceWith(h.file));
    h.pane.destroy();
  });

  it("retains invalid numeric input until corrected and refreshes after its save completes", async () => {
    const h = harness();
    const resume = h.deferWrite();
    const input = h.host.querySelector<HTMLElement>('[role="tabpanel"]')!.createEl("input");
    h.internal.applyLevelNumber("first-number", 1, "-1", input);
    h.pane.refresh();
    h.internal.finishLevelNumber("first-number", input);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(h.app.vault.cachedRead).not.toHaveBeenCalled();
    h.internal.applyLevelNumber("first-number", 1, "4", input);
    h.internal.finishLevelNumber("first-number", input);
    const writing = h.internal.coordinator!.flush();
    await Promise.resolve();
    expect(h.app.vault.cachedRead).not.toHaveBeenCalled();
    resume();
    await writing;
    await vi.waitFor(() => expect(h.app.vault.cachedRead).toHaveBeenCalledExactlyOnceWith(h.file));
    expect(h.current()["number-suite"]).toEqual(["heading.first-number.h1=4"]);
    h.pane.destroy();
  });

  it.each(["close", "switch"])("cancels a deferred read after %s before the focusout microtask", async (action) => {
    const h = harness();
    document.body.appendChild(h.host);
    const input = h.host.querySelector<HTMLElement>('[role="tabpanel"]')!.createEl("input");
    input.focus();
    h.pane.refresh();
    input.blur();
    if (action === "close") h.pane.destroy();
    else h.pane.setFile(null, false);
    await Promise.resolve();
    expect(h.app.vault.cachedRead).not.toHaveBeenCalled();
    if (action === "switch") h.pane.destroy();
  });

  it("ignores an old read that resolves after a same-path file replacement", async () => {
    const h = harness();
    let resume!: (source: string) => void;
    vi.mocked(h.app.vault.cachedRead).mockImplementationOnce(() => new Promise((resolve) => { resume = resolve; }));
    h.pane.refresh();
    const next = new (TFile as unknown as new (path: string) => TFile)(h.file.path);
    h.pane.setFile(next);
    await vi.waitFor(() => expect(h.internal.coordinator).not.toBeNull());
    const current = h.internal.coordinator;
    resume("# Old note");
    await Promise.resolve();
    expect(h.internal.coordinator).toBe(current);
    expect(h.internal.file).toBe(next);
    h.pane.destroy();
  });

  it("does not commit an input belonging to the previous file", async () => {
    const h = harness();
    const input = document.createElement("input");
    h.internal.applyLevelNumber("first-number", 1, "3", input);
    h.pane.setFile(null, false);
    h.internal.finishLevelNumber("first-number", input);
    await Promise.resolve();
    expect(h.write).not.toHaveBeenCalled();
    h.pane.destroy();
  });

  it("shows conflicting values and requires explicit application without losing other edits", async () => {
    const h = harness({ "number-suite": ["heading.first-number.h1=2"] });
    h.internal.coordinator?.update({ kind: "first-number", level: 1, value: 3 });
    h.external({ owner: "external", "number-suite": ["heading.first-number.h1=7", "heading.skip-first.h2=4"] });
    await h.internal.coordinator?.flush();
    h.internal.retryDraft();
    expect(h.status.textContent).toContain("latest saved value = 7; your change = 3");
    expect(h.current()["number-suite"]).toContain("heading.first-number.h1=7");
    h.internal.retryDraft(true);
    await h.internal.coordinator?.flush();
    expect(h.current()).toEqual({ owner: "external", "number-suite": ["heading.first-number.h1=3", "heading.skip-first.h2=4"] });
    h.pane.destroy();
  });

  it("retains failed drafts through switching and reopening a pane", async () => {
    const h = harness();
    h.fail(new Error("offline"));
    const coordinator = h.internal.coordinator;
    coordinator?.update({ kind: "show-virtual", value: "off" });
    await coordinator?.flush();
    h.pane.setFile(null, false);
    await coordinator?.flush();
    h.pane.destroy();
    const reopened = h.makePane();
    reopened.pane.setFile(h.file);
    expect(reopened.internal.coordinator).toBe(coordinator);
    expect(reopened.internal.coordinator?.snapshot["number-suite"]).toEqual(["heading.virtual=false"]);
    h.fail(null);
    reopened.internal.retryDraft();
    await coordinator?.flush();
    expect(h.current()["number-suite"]).toEqual(["heading.virtual=false"]);
    reopened.pane.destroy();
    clearNoteControlSessions(h.app);
  });

  it("allows discarding a conflict with invalid external Properties without writing over them", async () => {
    const h = harness();
    h.internal.coordinator?.update({ kind: "show-virtual", value: "on" });
    h.external({ "number-suite": ["invalid"] });
    await h.internal.coordinator?.flush();
    const writes = h.write.mock.calls.length;
    h.internal.reloadLatest();
    await Promise.resolve();
    await Promise.resolve();
    expect(h.write).toHaveBeenCalledTimes(writes);
    expect(h.current()["number-suite"]).toEqual(["invalid"]);
    expect(h.internal.coordinator?.pending).toBe(false);
    h.pane.destroy();
  });
});
