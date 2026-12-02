import assert from "node:assert/strict";
import { build } from "esbuild";

export async function checkSettingsTabsLayout(browser) {
  const fixture = await build({
    entryPoints: ["scripts/browser/settings-tabs-layout.mjs"], bundle: true, write: false, platform: "browser",
  });
  for (const [locale, hasTouch] of [["de", false], ["ar", false], ["de", true]]) {
    const page = await browser.newPage({ viewport: { width: 1240, height: 600 }, hasTouch });
    const detail = locale + (hasTouch ? " touch" : " desktop");
    try {
      await page.setContent(`<!doctype html><style>
        main {
          width: 1200px; font: 14px system-ui;
          --font-ui-small: 14px; --font-semibold: 600; --size-2-1: 4px; --size-4-5: 20px;
          --text-normal: #232323; --text-muted: #555; --background-modifier-border: #777;
          --interactive-accent: rgb(32, 80, 142);
        }
        button { background: #eee; border: 3px solid #777; border-radius: 10px; box-shadow: 1px 1px #777 }
      </style><main class="number-suite-settings"></main>`);
      await page.addStyleTag({ path: "styles.css" });
      await page.addScriptTag({ content: fixture.outputFiles[0].text });
      await page.evaluate((locale) => window.mountSettingsTabs(locale), locale);
      const list = page.getByRole("tablist");
      const selected = list.getByRole("tab", { selected: true });
      const first = list.getByRole("tab").first();
      const last = list.getByRole("tab").last();
      const earlier = page.locator("button[data-direction=earlier]");
      const later = page.locator("button[data-direction=later]");
      const panel = page.getByRole("tabpanel");
      assert.equal(await selected.isVisible(), true, detail + " selected tab must be rendered");
      assert.equal(await list.getByRole("tab").count(), 7, detail + " all seven tabs must be available");
      const initialPanel = await panel.innerText();
      assert.equal(await earlier.isVisible(), false, detail + " wide earlier control");
      assert.equal(await later.isVisible(), false, detail + " wide later control");
      await page.keyboard.press("Tab");
      assert.equal(await selected.evaluate(tab => document.activeElement === tab), true, detail + " keyboard enters selected tab");
      assert.ok(await selected.evaluate(tab => parseFloat(getComputedStyle(tab).outlineWidth) > 0), detail + " keyboard focus indicator");

      const measureAt = async (width, fontSize = 14) => {
        await page.locator("main").evaluate((root, { width, fontSize }) => {
          root.style.width = width + "px";
          root.style.setProperty("--font-ui-small", fontSize + "px");
        }, { width, fontSize });
        return list.evaluate(list => {
          const bounds = list.getBoundingClientRect();
          const root = list.closest("main");
          const panel = root.querySelector('[role="tabpanel"]');
          const tabs = [...list.querySelectorAll('[role="tab"]')];
          const active = tabs.find(tab => tab.getAttribute("aria-selected") === "true");
          const activeStyle = getComputedStyle(active);
          return {
            coarse: matchMedia("(pointer: coarse)").matches,
            baseline: parseFloat(getComputedStyle(list).borderBottomWidth),
            panelGap: panel.getBoundingClientRect().top - bounds.bottom,
            overflowX: getComputedStyle(list).overflowX, overflowY: getComputedStyle(list).overflowY,
            viewport: list.clientWidth, content: list.scrollWidth, outerOverflow: root.scrollWidth - root.clientWidth,
            inlinePadding: parseFloat(activeStyle.paddingInlineStart), activeHeight: active.getBoundingClientRect().height,
            activeUnderline: activeStyle.borderBottomColor, activeWeight: Number(activeStyle.fontWeight),
            activeChrome: [activeStyle.backgroundColor, activeStyle.borderTopWidth, activeStyle.borderRightWidth,
              activeStyle.borderLeftWidth, activeStyle.borderRadius, activeStyle.boxShadow, activeStyle.appearance],
            tabs: tabs.map(tab => {
              const rect = tab.getBoundingClientRect();
              const style = getComputedStyle(tab);
              const range = document.createRange();
              range.selectNodeContents(tab);
              const text = range.getBoundingClientRect();
              return { width: rect.width, height: rect.height, top: rect.top, bottom: rect.bottom,
                textFits: text.width > 0 && text.left >= rect.left - 1 && text.right <= rect.right + 1
                  && text.top >= rect.top - 1 && text.bottom <= rect.bottom + 1,
                inactive: tab !== active ? [style.borderBottomColor, Number(style.fontWeight)] : null };
            }),
          };
        });
      };
      const wide = await measureAt(1200);
      const roomy = await measureAt(601);
      const compact = await measureAt(600);
      const narrow = await measureAt(360);
      const largeText = await measureAt(360, 32);
      assert.ok(wide.viewport >= wide.content, detail + " tabs must fit at wide width");
      assert.ok(compact.inlinePadding < roomy.inlinePadding, detail + " tab padding must get more compact at 600px");
      assert.ok(largeText.activeHeight > narrow.activeHeight, detail + " tab height must grow with UI text");
      assert.ok(narrow.content > narrow.viewport, detail + " fixture must require tab scrolling");
      for (const layout of [wide, roomy, compact, narrow, largeText]) {
        assert.equal(layout.coarse, hasTouch, detail + " pointer media query");
        assert.ok(layout.outerOverflow <= 1, detail + " tabs overflowed the settings panel");
        assert.match(layout.overflowX, /^(auto|scroll)$/u, detail + " tab list must scroll horizontally");
        assert.equal(layout.overflowY, "hidden", detail + " tab list must clip vertically");
        assert.ok(layout.baseline >= 1 && layout.panelGap >= 16, detail + " baseline and panel separation");
        assert.deepEqual(layout.activeChrome, ["rgba(0, 0, 0, 0)", "0px", "0px", "0px", "0px", "none", "none"],
          detail + " host button chrome must not appear behind the active tab");
        assert.equal(layout.activeUnderline, "rgb(32, 80, 142)", detail + " selected underline");
        for (const tab of layout.tabs) {
          assert.ok(tab.textFits && Math.abs(tab.top - layout.tabs[0].top) <= 1
            && Math.abs(tab.bottom - layout.tabs[0].bottom) <= 1, detail + " tab labels must fit on one baseline");
          if (tab.inactive) {
            assert.equal(tab.inactive[0], "rgba(0, 0, 0, 0)", detail + " unselected underline");
            assert.ok(layout.activeWeight > tab.inactive[1], detail + " selected label must be heavier");
          }
          assert.ok(tab.height >= (hasTouch ? 44 : 34), detail + " tab target height");
          if (hasTouch) assert.ok(tab.width >= 44, detail + " touch tab target width");
        }
      }
      await measureAt(360);
      await later.waitFor({ state: "visible" });
      const originalPosition = await list.evaluate(element => element.scrollLeft);
      const tabCount = await list.getByRole("tab").count();
      for (let index = 0; index < tabCount && await later.isVisible(); index++) {
        if (hasTouch) await assertTouchTarget(later, detail);
        await (hasTouch ? later.tap() : later.click());
      }
      assert.equal(await later.isVisible(), false, detail + " later control hides at the end");
      assert.equal(await earlier.isVisible(), true, detail + " earlier control appears after scrolling");
      if (hasTouch) await assertTouchTarget(earlier, detail);
      assert.ok(Math.abs(await list.evaluate(element => element.scrollLeft) - originalPosition) > 1, detail + " paging must move the scrollport");
      assert.equal(await first.getAttribute("aria-selected"), "true", detail + " paging must leave the original tab selected");
      assert.equal(await panel.innerText(), initialPanel, detail + " paging must leave the original panel mounted");
      const lastBounds = await last.boundingBox();
      const viewport = await list.boundingBox();
      assert.ok(lastBounds.x >= viewport.x - 1 && lastBounds.x + lastBounds.width <= viewport.x + viewport.width + 1,
        detail + " paging must reveal the last tab");
      await (hasTouch ? last.tap() : last.click());
      assert.equal(await last.getAttribute("aria-selected"), "true", detail + " selecting a tab changes the active tab");
      assert.equal(await panel.getAttribute("aria-labelledby"), await last.getAttribute("id"), detail + " active panel label");
      assert.notEqual(await panel.innerText(), initialPanel, detail + " selecting a tab changes its panel");
    } finally {
      await page.close();
    }
  }
  console.log("Production settings tabs preserve selection while paging, fit rendered text, and keep keyboard and touch targets.");
}

async function assertTouchTarget(control, detail) {
  const bounds = await control.boundingBox();
  assert.ok(bounds?.width >= 44 && bounds.height >= 44, detail + " paging control must be at least 44 × 44 CSS px");
}
