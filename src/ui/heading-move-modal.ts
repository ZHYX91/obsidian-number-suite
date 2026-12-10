import { Modal, type App } from "obsidian";
import type { HeadingMapNode } from "../application/heading-map";
import type { HeadingMovePlacement, HeadingMovePlan } from "../application/heading-map-reorder";
import type { Translate } from "../config/i18n";
import { applyModalDirection } from "./modal-direction";

let nextDialogId = 0;

export class HeadingMoveModal extends Modal {
  constructor(
    app: App,
    private readonly t: Translate,
    private readonly source: HeadingMapNode,
    private readonly targets: readonly HeadingMapNode[],
    private readonly assess: (target: HeadingMapNode, placement: HeadingMovePlacement) => HeadingMovePlan | "unchanged" | null,
    private readonly move: (target: HeadingMapNode, placement: HeadingMovePlacement) => void,
  ) { super(app); }

  override onOpen(): void {
    const t = this.t;
    applyModalDirection(this.modalEl, t);
    this.setTitle(t("headingMap.rearrange.chooseParent"));
    this.contentEl.createEl("p", { text: t("headingMap.rearrange.movingSection", { title: this.headingTitle(this.source) }) });
    const label = this.contentEl.createEl("label", {
      cls: "number-suite-heading-reparent-target",
      text: t("headingMap.search"),
    });
    const search = label.createEl("input", { attr: { type: "search" } });
    const count = this.contentEl.createDiv({ cls: "number-suite-heading-reparent-detail", attr: { role: "status" } });
    const destination = this.contentEl.createEl("label", {
      cls: "number-suite-heading-reparent-target",
      text: t("headingMap.rearrange.targetHeading"),
    });
    const select = destination.createEl("select");
    const positions = this.contentEl.createDiv({ cls: "number-suite-heading-reparent-positions" });
    const footer = this.contentEl.createDiv({ cls: "modal-button-container" });
    const cancel = footer.createEl("button", { type: "button", text: t("preview.cancel") });
    cancel.addEventListener("click", () => this.close());
    const byLine = new Map(this.targets.map((target) => [String(target.line), target]));
    const descriptionId = `number-suite-heading-move-${++nextDialogId}`;
    let shownTarget: HeadingMapNode | undefined;

    const updatePositions = () => {
      const target = byLine.get(select.value);
      if (target === shownTarget) return;
      shownTarget = target;
      positions.empty();
      if (target == null) return;
      for (const placement of ["before", "inside", "after"] as const) {
        const plan = this.assess(target, placement);
        const row = positions.createDiv({ cls: "number-suite-heading-reparent-position" });
        const id = `${descriptionId}-${placement}`;
        const button = row.createEl("button", {
          type: "button",
          text: t(`headingMap.rearrange.${placement}`, { title: this.headingTitle(target) }),
          attr: { "aria-describedby": id },
        });
        button.disabled = plan == null || plan === "unchanged";
        const detail = plan == null ? t("headingMap.rearrange.boundary")
          : plan === "unchanged" ? t("headingMap.rearrange.positionUnchanged")
            : plan.headingLevel === this.source.level
              ? t("headingMap.rearrange.levelUnchanged", { level: plan.headingLevel })
              : t("headingMap.rearrange.levelChange", { before: this.source.level, after: plan.headingLevel });
        row.createDiv({ cls: "number-suite-heading-reparent-detail", text: detail, attr: { id } });
        if (button.disabled) continue;
        button.addEventListener("click", () => {
          this.close();
          this.move(target, placement);
        });
      }
    };

    const updateTargets = () => {
      const previous = select.value;
      const query = search.value.trim().toLocaleLowerCase();
      const matches = query.length === 0 ? this.targets : this.targets.filter((target) => {
        const label = this.headingTitle(target);
        return [label, target.numberLabel, target.storedNumber?.label].some(
          (value) => value?.toLocaleLowerCase().includes(query),
        );
      });
      select.empty();
      select.createEl("option", { text: "—", attr: { value: "" } });
      for (const target of matches) {
        const location = t("preview.line", { line: target.line + 1, level: target.level });
        select.createEl("option", { text: `${this.headingTitle(target)} · ${location}`, attr: { value: String(target.line) } });
      }
      const soleMatch = matches.length === 1 ? matches[0] : undefined;
      select.disabled = matches.length === 0;
      select.value = soleMatch != null && query.length > 0 ? String(soleMatch.line)
        : matches.some((target) => String(target.line) === previous) ? previous : "";
      count.setText(matches.length === 0 ? t("headingMap.searchEmpty")
        : query.length > 0 ? t("headingMap.searchMatches", { total: matches.length }) : "");
      updatePositions();
    };

    select.addEventListener("change", updatePositions);
    search.addEventListener("input", updateTargets);
    updateTargets();
    search.focus();
  }

  override onClose(): void { this.contentEl.empty(); }

  private headingTitle(node: HeadingMapNode): string {
    return node.title || this.t("headingMap.untitled");
  }
}
