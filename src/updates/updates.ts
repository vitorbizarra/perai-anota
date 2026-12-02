// Update checks: the user's choice (kept on this computer, like the other
// preferences) and the state of the last check, shared by the start-up check,
// Settings › About and the update dialog.

import { useSyncExternalStore } from "react";

import { checkForUpdate, type UpdateInfo } from "../api/updates";

/** "on": check when the app opens. "off": only when asked. `null`: not asked yet. */
export type UpdateCheckPreference = "on" | "off" | null;

export type UpdateStatus =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "upToDate" }
  | { kind: "available"; info: UpdateInfo }
  | { kind: "error"; error: unknown };

const STORAGE_KEY = "perai-anota.updates.check";

function storedPreference(): UpdateCheckPreference {
  const value = localStorage.getItem(STORAGE_KEY);
  return value === "on" || value === "off" ? value : null;
}

let preference = storedPreference();
let status: UpdateStatus = { kind: "idle" };
let dialogOpen = false;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useUpdateCheckPreference(): UpdateCheckPreference {
  return useSyncExternalStore(subscribe, () => preference);
}

export function setUpdateCheckPreference(value: "on" | "off"): void {
  if (preference === value) return;
  preference = value;
  localStorage.setItem(STORAGE_KEY, value);
  emit();
}

export function getUpdateCheckPreference(): UpdateCheckPreference {
  return preference;
}

export function useUpdateStatus(): UpdateStatus {
  return useSyncExternalStore(subscribe, () => status);
}

export function useUpdateDialogOpen(): boolean {
  return useSyncExternalStore(subscribe, () => dialogOpen);
}

export function setUpdateDialogOpen(open: boolean): void {
  if (dialogOpen === open) return;
  dialogOpen = open;
  emit();
}

let running: Promise<UpdateStatus> | null = null;

/** Checks for a newer version; a check already running is reused. */
export function runUpdateCheck(): Promise<UpdateStatus> {
  if (running) return running;
  status = { kind: "checking" };
  emit();
  running = checkForUpdate()
    .then((info): UpdateStatus => (info ? { kind: "available", info } : { kind: "upToDate" }))
    .catch((error: unknown): UpdateStatus => {
      console.error(error);
      return { kind: "error", error };
    })
    .then((result) => {
      status = result;
      running = null;
      emit();
      return result;
    });
  return running;
}
