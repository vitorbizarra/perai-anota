// The quick capture window: a small window, opened by a global shortcut, to
// jot a note down without opening the app. Notes go to the inbox page.

import React from "react";
import ReactDOM from "react-dom/client";

import { applyAppearance } from "../appearance";
import { getLanguage, setLanguage, t, type LanguagePreference } from "../i18n";
import { applyTheme, loadShownTheme } from "../theme";
import { QuickCapture } from "./QuickCapture";
import "../App.css";
import "./capture.css";

applyTheme(loadShownTheme());
applyAppearance();
document.documentElement.lang = getLanguage();
document.title = t("trayCapture");

const THEME_KEYS = ["perai-anota.theme", "perai-anota.shownTheme", "perai-anota.customTheme"];

// The main window shares this window's storage: follow its theme and
// language when they change there.
window.addEventListener("storage", (event) => {
  if (event.key === "perai-anota.language" && event.newValue) {
    setLanguage(event.newValue as LanguagePreference);
  } else if (event.key && THEME_KEYS.includes(event.key)) {
    applyTheme(loadShownTheme());
  }
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <QuickCapture />
  </React.StrictMode>,
);
