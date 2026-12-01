import React from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import App from "./App";
import { t } from "./i18n";

document.title = t("appName");
getCurrentWindow()
  .setTitle(t("appName"))
  .catch((error: unknown) => console.error("Failed to set window title", error));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
