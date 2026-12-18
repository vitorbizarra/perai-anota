import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { ConfirmProvider } from "./ui/confirm";
import { CrashNotice, ErrorBoundary } from "./ui/ErrorBoundary";
import { getLanguage, t } from "./i18n";
import { setupPrinting } from "./print";
import { setupContextMenu } from "./contextMenu";
import { setupShortcuts } from "./shortcuts";
import { applyAppearance } from "./appearance";
import { applyTheme, loadShownTheme } from "./theme";
import { IS_MOBILE, trackNarrowClass } from "./platform";

if (IS_MOBILE) document.documentElement.classList.add("mobile");
trackNarrowClass();

// Apply the saved theme and text settings before the first render to avoid a
// flash of the wrong ones.
applyTheme(loadShownTheme());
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
    {/* The last resort: App keeps its own boundary around each screen. */}
    <ErrorBoundary
      fallback={(error) => <CrashNotice error={error} onReload={() => window.location.reload()} />}
    >
      <ConfirmProvider>
        <App />
      </ConfirmProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
