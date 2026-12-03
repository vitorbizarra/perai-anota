import { invoke } from "@tauri-apps/api/core";

/** Mirrors `commands::AppInfo` in Rust. */
export interface AppInfo {
  version: string;
  databasePath: string;
  /** This executable; AI assistants run it with `--mcp`. */
  executablePath: string;
}

export function appInfo(): Promise<AppInfo> {
  return invoke("app_info");
}

/** Opens the system print dialog, where the page can be saved as PDF. */
export function printPage(): Promise<void> {
  return invoke("print_page");
}

/** Changes when another process (e.g. the MCP server) writes to the database. */
export function dataVersion(): Promise<number> {
  return invoke("data_version");
}

/**
 * Tells the app the page is handling a close request. Without it, the window
 * closes anyway after a few seconds, so a crashed page can't keep it open.
 */
export function acknowledgeClose(): Promise<void> {
  return invoke("acknowledge_close");
}
