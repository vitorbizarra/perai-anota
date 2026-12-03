import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { ConfirmProvider } from "./ui/confirm";
import { getLanguage, t } from "./i18n";
import { setupPrinting } from "./print";
import { setupContextMenu } from "./contextMenu";
import { setupShortcuts } from "./shortcuts";
import { applyAppearance } from "./appearance";
import { applyTheme, loadThemePreference } from "./theme";

// Apply the saved theme and text settings before the first render to avoid a
// flash of the wrong ones.
applyTheme(loadThemePreference());
applyAppearance();
setupPrinting();
setupContextMenu();
setupShortcuts();

document.documentElement.lang = getLanguage();
document.title = t("appName");
getCurrentWindow()
  .setTitle(t("appName"))
  .catch((error: unknown) => console.error("Failed to set window title", error));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ConfirmProvider>
      <App />
    </ConfirmProvider>
  </React.StrictMode>,
);
