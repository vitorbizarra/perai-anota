// The vault's state in the window, and asking the user to unlock it. The key
// itself never comes here: it stays on the Rust side.

import { useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";

import { lockVault, VAULT_EVENT, vaultStatus, type VaultInfo } from "../api/vault";

/** Locked and with no password, until the real state arrives. */
let info: VaultInfo = {
  configured: false,
  unlocked: false,
  hello: false,
  lockMinutes: 10,
  helloAvailable: false,
};
/** The dialog asked for with `ensureUnlocked`, and who waits for its answer. */
let request: { answer: Promise<boolean>; resolve: (unlocked: boolean) => void } | null = null;
const listeners = new Set<() => void>();
const lockListeners = new Set<() => Promise<unknown>>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** Takes the state a command returned. */
export function setVaultInfo(next: VaultInfo): void {
  info = next;
  notify();
}

const loaded: Promise<void> = vaultStatus()
  .then(setVaultInfo)
  .catch((error: unknown) => console.error("Failed to read the vault's state", error));
void listen<VaultInfo>(VAULT_EVENT, (event) => setVaultInfo(event.payload));

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useVault(): VaultInfo {
  return useSyncExternalStore(subscribe, () => info);
}

/** Whether the unlock (or first password) dialog should show. */
export function useVaultRequested(): boolean {
  return useSyncExternalStore(subscribe, () => request !== null);
}

/**
 * Resolves to true once the vault is unlocked, asking for the password if
 * needed (or to create one, the first time), and to false if the user gives up.
 */
export async function ensureUnlocked(): Promise<boolean> {
  await loaded;
  if (info.unlocked) return true;
  if (!request) {
    let resolve: (unlocked: boolean) => void = () => {};
    const answer = new Promise<boolean>((done) => (resolve = done));
    request = { answer, resolve };
    notify();
  }
  return request.answer;
}

/** Closes the dialog with the user's answer. */
export function answerRequest(unlocked: boolean): void {
  const answered = request;
  request = null;
  notify();
  answered?.resolve(unlocked);
}

/** Calls `listener` before the vault locks, to save what is pending. */
export function onBeforeLock(listener: () => Promise<unknown>): () => void {
  lockListeners.add(listener);
  return () => lockListeners.delete(listener);
}

/** Saves what is pending and locks. */
export async function lockNow(): Promise<void> {
  await Promise.allSettled([...lockListeners].map((listener) => listener()));
  setVaultInfo(await lockVault());
}

/** Whether a command failed only because the vault is locked. */
export function isLockedError(error: unknown): boolean {
  return String(error).startsWith("vault locked");
}
