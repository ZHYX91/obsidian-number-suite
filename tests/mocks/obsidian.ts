import { StateField } from "@codemirror/state";

export const editorLivePreviewField = StateField.define<boolean>({
  create: () => true,
  update: (value) => value,
});

export const editorInfoField = StateField.define<unknown>({
  create: () => null,
  update: (value) => value,
});

export class App {}

export class MenuItem {
  title = "";
  icon: unknown = null;
  callback: (() => void) | null = null;
  disabled = false;

  setTitle(title: string): this {
    this.title = title;
    return this;
  }

  setIcon(icon: unknown): this {
    this.icon = icon;
    return this;
  }

  setDisabled(disabled: boolean): this {
    this.disabled = disabled;
    return this;
  }

  setSection(_section: string): this {
    return this;
  }

  onClick(callback: () => void): this {
    this.callback = callback;
    return this;
  }
}

const eventMenus = new WeakMap<Event, Menu>();

export class Menu {
  readonly items: MenuItem[] = [];

  static forEvent(event: Event): Menu {
    const existing = eventMenus.get(event);
    if (existing != null) return existing;
    const menu = new Menu();
    eventMenus.set(event, menu);
    return menu;
  }

  addItem(configure: (item: MenuItem) => unknown): this {
    const item = new MenuItem();
    configure(item);
    this.items.push(item);
    return this;
  }
}

export class Component {
  private readonly children = new Set<Component>();
  private readonly cleanups: Array<() => void> = [];
  load(): void {}
  unload(): void {
    for (const child of [...this.children]) this.removeChild(child);
    for (const cleanup of this.cleanups.splice(0).reverse()) cleanup();
  }
  addChild<T extends Component>(child: T): T { this.children.add(child); child.load(); return child; }
  removeChild<T extends Component>(child: T): T { this.children.delete(child); child.unload(); return child; }
  register(cleanup: () => void): void { this.cleanups.push(cleanup); }
  registerEvent<T>(event: T): T { return event; }
  registerDomEvent(target: EventTarget, type: string, listener: EventListener, options?: AddEventListenerOptions): void {
    target.addEventListener(type, listener, options);
    this.register(() => target.removeEventListener(type, listener, options));
  }
}

export class MarkdownView extends Component {
  declare editor: { getValue(): string };
  getMode(): "source" | "preview" { return "source"; }
  getViewData(): string { return this.editor.getValue(); }
  file: TFile | null = null;

  async save(): Promise<void> {}
}

export class Notice {
  static readonly messages: string[] = [];

  constructor(message: string) {
    Notice.messages.push(message);
  }
}

export function getLanguage(): string {
  return "en";
}

export function getFrontMatterInfo(_source: string) {
  return { exists: false, frontmatter: "", from: 0, to: 0, contentStart: 0 };
}

export function parseYaml(_source: string): unknown {
  return null;
}

export function stringifyYaml(_record: unknown): string {
  return "";
}

export class PluginSettingTab {
  containerEl: HTMLElement;

  constructor(public app: App, public plugin: unknown) {
    this.containerEl = typeof document === "undefined"
      ? {} as HTMLElement
      : document.createElement("div");
  }

  display(): void {}

  hide(): void {}

  update(): void {}
}

export class Modal {
  contentEl: HTMLElement;

  constructor(public app: App) {
    this.contentEl = typeof document === "undefined"
      ? {} as HTMLElement
      : document.createElement("div");
  }

  setTitle(_title: string): void {}

  open(): void {}

  close(): void {}
}

export class FuzzySuggestModal<T> extends Modal {
  setPlaceholder(_placeholder: string): void {}

  getItems(): T[] { return []; }

  getItemText(_item: T): string { return ""; }

  onChooseItem(_item: T): void {}
}

export class Setting {
  settingEl: HTMLElement;
  controlEl: HTMLElement;

  constructor(containerEl: HTMLElement) {
    this.settingEl = containerEl;
    this.controlEl = containerEl;
  }

  setName(_name: string): this { return this; }

  setDesc(_desc: string): this { return this; }

  setHeading(): this { return this; }

  addButton(_callback: (button: unknown) => void): this { return this; }

  addToggle(_callback: (toggle: unknown) => void): this { return this; }

  addDropdown(_callback: (dropdown: unknown) => void): this { return this; }
}

export class TFile {
  path: string;
  extension: string;

  constructor(path: string) {
    this.path = path;
    this.extension = path.split(".").pop() ?? "";
  }
}

export class TFolder {
  constructor(public path: string) {}
}

export function normalizePath(path: string): string {
  return path;
}

export function setIcon(_element: HTMLElement, _iconId: string): void {}
