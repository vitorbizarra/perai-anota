// The first time the window closes into the tray, a notification says the app
// is still running there, so closing it does not look broken.

import { sendNotification } from "@tauri-apps/plugin-notification";

import { notificationsAllowed } from "./calendar/reminders";
import { t } from "./i18n";

const SHOWN_KEY = "perai-anota.trayHintShown";

export function showTrayHintOnce(): void {
  if (localStorage.getItem(SHOWN_KEY)) return;
  localStorage.setItem(SHOWN_KEY, "1");
  void notificationsAllowed().then((allowed) => {
    if (allowed) sendNotification({ title: t("appName"), body: t("trayHint") });
  });
}
