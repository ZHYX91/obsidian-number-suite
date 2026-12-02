import { LOCALE_AR } from "../../src/config/locales/ar";
import { LOCALE_DE } from "../../src/config/locales/de";
import { createSettingsTabs } from "../../src/ui/settings/tabs";
import { installDomFixture } from "../../tests/ui/dom-fixture";

installDomFixture();
window.mountSettingsTabs = (locale) => {
  const root = document.querySelector("main");
  const messages = locale === "ar" ? LOCALE_AR : LOCALE_DE;
  root.dir = locale === "ar" ? "rtl" : "ltr";
  const tabs = ["general", "headings", "captions", "references", "notes", "cleanup", "views"]
    .map(id => ({ id, label: messages["settings.tab." + id] }));
  let current;
  const render = (active) => {
    current?.cleanup();
    root.replaceChildren();
    current = createSettingsTabs(root, tabs, active, messages["settings.tabs.label"], {
      earlier: messages["settings.tabs.earlier"], later: messages["settings.tabs.later"],
    }, render);
    current.panel.textContent = "Panel: " + tabs.find(tab => tab.id === active).label;
  };
  render("general");
};
