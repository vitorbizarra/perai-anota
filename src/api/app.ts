import { invoke } from "@tauri-apps/api/core";

/** Mirrors `commands::AppInfo` in Rust. */
export interface AppInfo {
  version: string;
  databasePath: string;
}

export function appInfo(): Promise<AppInfo> {
  return invoke("app_info");
}

/** Opens the system print dialog, where the page can be saved as PDF. */
export function printPage(): Promise<void> {
  return invoke("print_page");
}
