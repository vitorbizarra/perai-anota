import { Channel, invoke } from "@tauri-apps/api/core";

/** Mirrors `updater::UpdateInfo` in Rust. */
export interface UpdateInfo {
  version: string;
  currentVersion: string;
  /** Publication date, RFC 3339. */
  date: string | null;
  /** Release notes, in Markdown. */
  notes: string | null;
  /** Installing asks for an administrator password (.deb and .rpm). */
  needsAdmin: boolean;
}

/** Mirrors `updater::InstallProgress` in Rust. */
export type InstallProgress =
  | { event: "downloading"; downloaded: number; total: number | null }
  | { event: "backingUp" }
  | { event: "installing" };

/** Asks GitHub for a newer version. `null` when the app is up to date. */
export function checkForUpdate(): Promise<UpdateInfo | null> {
  return invoke("check_for_update");
}

/**
 * Downloads and installs the update found by the last check, after copying
 * the database to the backups folder, then restarts the app.
 */
export function installUpdate(onProgress: (progress: InstallProgress) => void): Promise<void> {
  const channel = new Channel<InstallProgress>();
  channel.onmessage = onProgress;
  return invoke("install_update", { onProgress: channel });
}
