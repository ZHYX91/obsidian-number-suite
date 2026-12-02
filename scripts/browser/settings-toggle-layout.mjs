import { createTranslator } from "../../src/config/i18n";

// Keep the recorded native switch wrapper: unlike a bare checkbox input, this
// visible element does not shrink when its flex control column becomes smaller.
window.measureSettingsToggle = (width, fontSize, language, retainForScreenshot = false) => {
  const t = createTranslator(language);
  const root = document.createElement("section");
  root.className = "number-suite-settings-panel";
  root.style.cssText = `width:${width}px;font:${fontSize}px sans-serif`;
  root.dir = t.direction;
  root.innerHTML = `<style>
    .setting-item { display:flex;align-items:center;padding:16px }
    .setting-item-info { flex:1 1 auto;min-width:0 }
    .setting-item-control { display:flex;align-items:center;justify-content:flex-end;flex:1 1 auto }
    .setting-item-control .checkbox-container { flex-shrink:0;width:40px;height:24px }
  </style><div class="setting-item mod-toggle">
    <div class="setting-item-info"><div class="setting-item-name"></div><div class="setting-item-description"></div></div>
    <div class="setting-item-control"><div class="checkbox-container number-suite-named-toggle"><input type="checkbox"></div></div>
  </div>`;
  root.querySelector(".setting-item-name").textContent = t("settings.outline.enabled");
  root.querySelector(".setting-item-description").textContent = t("settings.outline.enabled.desc");
  document.body.append(root);
  try {
    const row = root.querySelector(".setting-item").getBoundingClientRect();
    const control = root.querySelector(".setting-item-control").getBoundingClientRect();
    const toggle = root.querySelector(".checkbox-container").getBoundingClientRect();
    const fragments = Array.from(root.querySelectorAll(".setting-item-name, .setting-item-description")).flatMap((field) => {
      const range = document.createRange();
      range.selectNodeContents(field);
      return Array.from(range.getClientRects(), (line) => ({
        field: field.className, text: field.textContent,
        overlapWidth: Math.min(line.right, toggle.right) - Math.max(line.left, toggle.left),
        overlapHeight: Math.min(line.bottom, toggle.bottom) - Math.max(line.top, toggle.top),
      }));
    });
    return {
      width, fontSize, language, direction: t.direction,
      wrapperWidth: control.width, toggleWidth: toggle.width, textFragments: fragments.length,
      overlaps: fragments.filter((fragment) => fragment.overlapWidth > 0.5 && fragment.overlapHeight > 0.5),
      contained: toggle.left >= row.left && toggle.right <= row.right,
    };
  } finally { if (!retainForScreenshot) root.remove(); }
};
