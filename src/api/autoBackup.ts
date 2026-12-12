import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export const BACKUP_FREQUENCIES = ["hourly", "daily", "weekly"] as const;
export type BackupFrequency = (typeof BACKUP_FREQUENCIES)[number];

/** Mirrors `auto_backup::AutoBackup` in Rust. Times are Unix seconds. */
export interface AutoBackup {
  enabled: boolean;
  folder: string | null;
  frequency: BackupFrequency;
  /** How many scheduled copies stay in the folder. */
  keep: number;
  lastBackupAt: number | null;
  lastBackupPath: string | null;
  lastAttemptAt: number | null;
  /** Why the last attempt failed; null after a successful one. */
  lastError: string | null;
}

export function getAutoBackup(): Promise<AutoBackup> {
  return invoke("get_auto_backup");
}

/** Opens a folder dialog in Rust; null when the user cancels. */
export function chooseAutoBackupFolder(dialogTitle: string): Promise<AutoBackup | null> {
  return invoke("choose_auto_backup_folder", { dialogTitle });
}

export function setAutoBackup(enabled: boolean, frequency: BackupFrequency, keep: number): Promise<AutoBackup> {
  return invoke("set_auto_backup", { enabled, frequency, keep });
}

/** Writes a scheduled copy now. Rejects with the error, which is also recorded. */
export function runAutoBackup(): Promise<AutoBackup> {
  return invoke("run_auto_backup");
}

/** Called with the new state after each scheduled backup, done or failed. */
export function onAutoBackup(handler: (state: AutoBackup) => void): Promise<UnlistenFn> {
  return listen<AutoBackup>("auto-backup", (event) => handler(event.payload));
}
