import { invoke } from "@tauri-apps/api/core";

/** Mirrors `commands::AppInfo` in Rust. */
export interface AppInfo {
  version: string;
  databasePath: string;
}

export function appInfo(): Promise<AppInfo> {
  return invoke("app_info");
}
