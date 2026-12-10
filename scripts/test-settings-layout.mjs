import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { LOCALE_DE } from "../src/config/locales/de.ts";
import { checkSettingsTabsLayout } from "./browser/check-settings-tabs-layout.mjs";

const browser = await chromium.launch(process.env.CHROME_BIN
  ? { executablePath: process.env.CHROME_BIN } : { channel: "chrome" });
try {
  const toggleFixture = await build({
    entryPoints: ["scripts/browser/settings-toggle-layout.mjs"], bundle: true, write: false, platform: "browser",
    alias: { obsidian: resolve("tests/mocks/obsidian.ts") },
  });
  let toggleLayouts = 0;
  for (const hasTouch of [false, true]) {
    const togglePage = await browser.newPage({ viewport: { width: 1024, height: 800 }, hasTouch });
    try {
      await togglePage.setContent("<!doctype html><body>");
      await togglePage.addStyleTag({ path: "styles.css" });
      await togglePage.addScriptTag({ content: toggleFixture.outputFiles[0].text });
      for (const language of ["en", "de", "ar"]) {
        for (const width of [260, 286, 360, 610]) {
          for (const fontSize of [14, 20]) {
            const result = await togglePage.evaluate(({ width, fontSize, language }) =>
              window.measureSettingsToggle(width, fontSize, language), { width, fontSize, language });
            const detail = `${hasTouch ? "coarse" : "fine"} pointer: ${JSON.stringify(result)}`;
            assert.ok(result.textFragments > 0, "The public setting must contain rendered name/description text: " + detail);
            assert.equal(result.overlaps.length, 0, "Visible toggle must not cover rendered settings text: " + detail);
            assert.ok(result.wrapperWidth >= result.toggleWidth - 1 && result.contained,
              "The control column must contain the full native toggle: " + detail);
            toggleLayouts += 1;
          }
        }
      }
    } finally { await togglePage.close(); }
  }
  const page = await browser.newPage({ viewport: { width: 1024, height: 600 } });
  // The second select measures the natural text width in Obsidian. Hiding or
  // shrinking it produces an incorrect width for the actual dropdown.
  await page.setContent(`<style>
    main { container-type:inline-size; font:20px system-ui }
    .setting-item { position:relative; display:flex; gap:8px }
    .setting-item-control { display:flex; justify-content:flex-end; width:100% }
    .setting-item:not(.mod-toggle) .setting-item-control { justify-content:flex-start }
    .dropdown.is-measuring { position:absolute; visibility:hidden; width:max-content!important; max-width:none!important }
    button { white-space:nowrap }
  </style><main><section class="number-suite-settings-panel"><div class="setting-item">
    <div class="setting-item-control"><select class="dropdown"><option>Aktuell</option></select>
    <select aria-hidden="true" tabindex="-1" class="dropdown is-measuring">
      <option>Nummern nach bekannten Schematiteln und benutzerdefinierten Nummerierungen erkennen</option>
    </select></div></div><p class="number-suite-settings-guide-exterior">Schreibweise (Überschriftenebene.Zahlenformat)</p></section></main>`);
  await page.addStyleTag({ path: "styles.css" });
  await page.locator("main").evaluate((main) => {
    const preview = main.querySelector("section").cloneNode(true);
    preview.className = "number-suite-sidebar-preview";
    main.append(preview);
  });
  for (const direction of ["ltr", "rtl"]) {
    for (const width of [260, 320, 760]) {
      const panels = await page.evaluate(({ direction, width }) => {
        const main = document.querySelector("main");
        main.dir = direction;
        main.style.width = width + "px";
        return Array.from(main.querySelectorAll("section"), (panel) => ({
          name: panel.className,
          actual: panel.scrollWidth,
          expected: panel.clientWidth,
          measured: panel.querySelector(".is-measuring").offsetWidth,
        }));
      }, { direction, width });
      for (const panel of panels) {
        assert.ok(panel.actual <= panel.expected + 1, `${panel.name} ${direction} ${width}px overflow: ${panel.actual}`);
        assert.ok(panel.measured > 320, "Host dropdown must still measure natural width");
      }
    }
  }
  // A long action can have a narrow column even in the desktop settings window.
  await page.setContent(`<style>
    main { width:611px; font:15px system-ui }
    .setting-item { display:flex; align-items:center; gap:8px; padding:16px }
    .setting-item-info { flex:1 }
    .setting-item-control { display:flex; justify-content:flex-end; flex:0 1 11rem }
    button { font:inherit; height:30px; white-space:nowrap; padding-inline:12px }
  </style><main><section class="number-suite-settings-panel"><div class="setting-item">
    <div class="setting-item-info"></div><div class="setting-item-control"><button></button></div>
  </div></section></main>`);
  await page.addStyleTag({ path: "styles.css" });
  await page.locator(".setting-item-info").evaluate((node, text) => { node.textContent = text; }, LOCALE_DE["settings.reset"]);
  await page.locator("button").evaluate((node, text) => { node.textContent = text; }, LOCALE_DE["settings.reset.button"]);
  for (const fontSize of [15, 20]) {
    const fits = await page.locator("button").evaluate((button, fontSize) => {
      button.style.fontSize = fontSize + "px";
      const range = document.createRange();
      range.selectNodeContents(button);
      const bounds = button.getBoundingClientRect();
      const lines = Array.from(range.getClientRects());
      return lines.length > 0 && lines.every((line) =>
        line.left >= bounds.left - 1 && line.right <= bounds.right + 1
        && line.top >= bounds.top - 1 && line.bottom <= bounds.bottom + 1);
    }, fontSize);
    assert.ok(fits, `German reset label exceeds its desktop button at ${fontSize}px`);
  }
  // Obsidian gives buttons an explicit display value, overriding the browser's hidden default.
  await page.setContent(`<style>button { display: inline-flex }</style>
    <div class="number-suite-heading-map-toolbar"><button hidden>Move section</button>
      <div class="number-suite-heading-map-sibling-actions" hidden><button>Move section up</button></div>
    </div>`);
  await page.addStyleTag({ path: "styles.css" });
  const moveActions = page.locator("button");
  assert.equal(await moveActions.count(), 2);
  for (const action of await moveActions.all()) {
    assert.equal(await action.isVisible(), false, "Inapplicable heading move actions must stay hidden");
    await action.evaluate((element) => { element.closest("[hidden]").hidden = false; });
    assert.equal(await action.isVisible(), true, "An available heading move action must become visible");
  }
  const graphToolbar = `<!doctype html><style>
    * { box-sizing: border-box } body { font: 16px system-ui }
    button { height: 30px; white-space: nowrap; font: inherit }
    input { height: 34px; font: inherit }
  </style><section class="number-suite-heading-map-view">
  <div class="number-suite-heading-map-controls"><main class="number-suite-heading-map-toolbar">
    <div class="number-suite-heading-map-toolbar-primary">
      <button class="number-suite-heading-map-file">A long document name in a narrow pane</button>
      <div class="number-suite-heading-map-scope">
        <button data-map-scope="document">Document</button>
        <button>Heading with a long selected subtree name</button>
      </div>
      <div class="number-suite-heading-map-search-group">
        <input type="search" placeholder="Search headings">
        <span class="number-suite-heading-map-search-status" role="status">Keine Treffer</span>
        <div class="number-suite-heading-map-search-navigation">
          <button>↑</button><button>↓</button>
        </div>
      </div>
      <div class="number-suite-heading-map-zoom"><button>−</button><button>55%</button><button>+</button><button>⊞</button></div>
    </div>
    <div class="number-suite-heading-map-toolbar-secondary">
      <button>Finish adjusting</button>
      <div class="number-suite-heading-map-sibling-actions"><button>↑</button><button>↓</button></div>
      <button>Move section</button>
      <details class="number-suite-heading-map-options"><summary>View options</summary>
        <div class="number-suite-heading-map-options-body">
          <select aria-label="Expand range"><option>Expand to three levels</option></select>
          <button class="number-suite-heading-map-direction">Layout direction</button>
        </div>
      </details>
    </div>
  </main><div class="number-suite-heading-map-move-status" role="status">Open the note in a source editor to move sections.</div></div>
  <div class="number-suite-heading-map-viewport"></div></section>`;
  for (const hasTouch of [false, true]) {
    const graphPage = await browser.newPage({ viewport: { width: 1024, height: 800 }, hasTouch });
    try {
      await graphPage.setContent(graphToolbar);
      await graphPage.addStyleTag({ path: "styles.css" });
      for (const width of [240, 320, 420, 610, 960]) {
        for (const direction of ["ltr", "rtl"]) {
          const measurement = await graphPage.locator("main").evaluate((toolbar, input) => {
            toolbar.dir = input.direction;
            toolbar.style.width = input.width + "px";
            const bounds = toolbar.getBoundingClientRect();
            const controls = Array.from(toolbar.querySelectorAll("input, button, summary"))
              .filter((element) => element.getClientRects().length > 0).map((element) => element.getBoundingClientRect());
            const buttons = Array.from(toolbar.querySelectorAll("button"))
              .filter((element) => element.getClientRects().length > 0).map((element) => element.getBoundingClientRect());
            return {
              contained: controls.every((rect) => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1),
              inputWidth: toolbar.querySelector("input").getBoundingClientRect().width,
              minWidth: Math.min(...buttons.map((rect) => rect.width)),
              minHeight: Math.min(...buttons.map((rect) => rect.height)),
            };
          }, { width, direction });
          assert.ok(measurement.contained && measurement.inputWidth >= 112, `Graph toolbar at ${width}px ${direction} must fit: ${JSON.stringify(measurement)}`);
          if (hasTouch) assert.ok(measurement.minWidth >= 44 && measurement.minHeight >= 44, "Graph toolbar touch targets must be 44px");
        }
      }
      const pane = graphPage.locator(".number-suite-heading-map-view");
      const toolbar = graphPage.locator("main");
      const documentScope = graphPage.getByRole("button", { name: "Document", exact: true });
      await documentScope.focus();
      await pane.evaluate((element) => {
        element.style.width = "320px";
        element.style.height = "260px";
        element.querySelector("main").style.removeProperty("width");
      });
      assert.ok(await documentScope.evaluate((element) => document.activeElement === element && element.getClientRects().length > 0),
        "Shrinking the pane must preserve keyboard focus on the document scope button");
      await graphPage.getByRole("searchbox").focus();
      assert.equal(await documentScope.isVisible(), false, "The narrow layout can rely on the file button after focus leaves Document");
      for (const direction of ["ltr", "rtl"]) {
        await toolbar.evaluate((element, dir) => { element.dir = dir; element.scrollTop = 0; }, direction);
        const moveSection = graphPage.getByRole("button", { name: "Move section", exact: true });
        await moveSection.focus();
        const initial = await toolbar.evaluate((element) => {
          const control = document.activeElement.getBoundingClientRect();
          const bounds = element.getBoundingClientRect();
          return {
            focusedBelowFold: element.scrollTop > 0,
            fullyVisible: control.top >= bounds.top - 1 && control.bottom <= bounds.bottom + 1,
          };
        });
        if (hasTouch) assert.ok(initial.focusedBelowFold, "The short touch toolbar must scroll to reveal Move section");
        assert.ok(initial.fullyVisible, `Move section must stay reachable in a short ${direction} pane`);
        const options = graphPage.locator("summary");
        await options.press("Enter");
        const directionButton = graphPage.getByRole("button", { name: "Layout direction", exact: true });
        await directionButton.focus();
        const expanded = await pane.evaluate((element) => {
          const control = document.activeElement.getBoundingClientRect();
          const toolbarBounds = element.querySelector("main").getBoundingClientRect();
          const viewport = element.querySelector(".number-suite-heading-map-viewport").getBoundingClientRect();
          const moveStatus = element.querySelector(".number-suite-heading-map-move-status").getBoundingClientRect();
          const isReachable = control.top >= toolbarBounds.top - 1 && control.bottom <= toolbarBounds.bottom + 1
            && document.activeElement.contains(document.elementFromPoint(control.x + control.width / 2, control.y + control.height / 2));
          const showsMoveStatus = moveStatus.height > 0 && moveStatus.top >= toolbarBounds.bottom - 1
            && moveStatus.bottom <= viewport.top + 1;
          return { canvasHeight: viewport.height, isReachable, showsMoveStatus, targetHeight: control.height, scrollTop: element.scrollTop };
        });
        assert.ok(expanded.canvasHeight >= 100 && expanded.isReachable && expanded.showsMoveStatus && expanded.scrollTop === 0,
          `Short graph must reserve canvas space and scroll within the toolbar in ${direction}: ${JSON.stringify(expanded)}`);
        if (hasTouch) assert.ok(expanded.targetHeight >= 44, "Expanded graph options keep touch targets at 44px");
        await options.press("Enter");
      }
      const moveSection = graphPage.getByRole("button", { name: "Move section", exact: true });
      for (const input of [
        { width: 260, height: 150, font: 16, text: "Drop on the center of a heading to make it the parent, or on an edge to insert beside it. This edits Markdown and can be undone." },
        { width: 240, height: hasTouch ? 170 : 120, font: 20, text: "In der Mitte wird die Überschrift zum übergeordneten Abschnitt, am Rand wird davor oder danach eingefügt. Die Markdown-Änderung lässt sich rückgängig machen." },
      ]) {
        await moveSection.blur();
        await pane.evaluate((element, testCase) => {
          element.style.width = testCase.width + "px";
          element.style.height = testCase.height + "px";
          element.style.setProperty("--font-ui-small", testCase.font + "px");
          element.querySelector(".number-suite-heading-map-move-status").textContent = testCase.text;
          element.querySelector("main").scrollTop = 0;
        }, input);
        await moveSection.focus();
        const target = await toolbar.evaluate((element) => {
          const control = document.activeElement.getBoundingClientRect();
          const bounds = element.getBoundingClientRect();
          const visible = control.top >= bounds.top - 1 && control.bottom <= bounds.bottom + 1;
          return { control: control.height, available: bounds.height, visible };
        });
        assert.ok(target.control >= (hasTouch ? 44 : 30) && target.visible,
          `Long move feedback must leave a full target at ${input.width}×${input.height}: ${JSON.stringify(target)}`);
      }
    } finally { await graphPage.close(); }
  }
  await page.setContent(`<!doctype html><style>button { white-space: nowrap; font: 16px system-ui } main { width: 260px }</style>
    <main class="number-suite-heading-reparent-positions">
      <div class="number-suite-heading-reparent-position"><button>Move under “${"A".repeat(140)}”</button></div>
    </main>`);
  await page.addStyleTag({ path: "styles.css" });
  const placementFits = await page.locator("main").evaluate((positions) => {
    const button = positions.querySelector("button");
    const range = document.createRange();
    range.selectNodeContents(button);
    const bounds = positions.getBoundingClientRect();
    return [...range.getClientRects()].every((rect) => rect.left >= bounds.left && rect.right <= bounds.right);
  });
  assert.ok(placementFits, "An unbroken destination heading must wrap inside the move dialog");
  await page.setContent(`<span class="number-suite-heading-map-search-status" role="status"></span>
    <div class="number-suite-heading-reparent-detail" role="status"></div>
    <div class="number-suite-heading-map-card is-match"></div>`);
  await page.addStyleTag({ path: "styles.css" });
  assert.equal(await page.locator(".number-suite-heading-map-card").evaluate((card) => getComputedStyle(card).borderTopStyle),
    "dashed", "A heading-map search match must differ in shape as well as color");
  const accessibility = await page.context().newCDPSession(page);
  try {
    const { nodes } = await accessibility.send("Accessibility.getFullAXTree");
    assert.equal(nodes.filter((node) => !node.ignored && node.role?.value === "status").length, 2,
      "Both search status regions must be exposed before they receive their first message");
  } finally { await accessibility.detach(); }
  await checkSettingsTabsLayout(browser);

  console.log(`Settings preserve dropdown measurements, fit the German reset label, and provide 44px touch targets for tab paging; ${toggleLayouts} native-shape toggle layouts keep rendered text separate.`);
  console.log("Heading-map toolbar fits narrow and wide panes in both directions and keeps 44px touch targets.");
} finally {
  await browser.close();
}
