import { invoke } from "@tauri-apps/api/core";

/** Mirrors `sync::peers::Peer` in Rust: a device this one is paired with. */
export interface Peer {
  deviceId: string;
  name: string;
  /** When the last sync with it ended, in ms. */
  lastSync: number | null;
}

export interface SyncInfo {
  /** What other devices call this one. */
  deviceName: string;
  peers: Peer[];
}

/** A computer found on the network (`sync::client::Nearby`). */
export interface Nearby {
  deviceId: string;
  name: string;
}

/** Mirrors `sync::host::PairingState`: the computer while a phone pairs. */
export type PairingState =
  | { state: "idle" }
  | { state: "waiting"; code: string }
  | { state: "locked" }
  | { state: "paired"; name: string };

/** Mirrors `sync::data::Applied`. */
export interface Applied {
  pages: number;
  events: number;
  other: number;
}

/** Mirrors `sync::client::Summary`. */
export interface SyncSummary {
  received: Applied;
  sent: Applied;
  files: number;
}

/** Mirrors `sync::client::Failure`, what a failed pairing or sync rejects with. */
export type SyncFailure =
  | { kind: "unreachable"; detail: string }
  | { kind: "notPairing" }
  | { kind: "wrongCode" }
  | { kind: "notPaired" }
  | { kind: "other"; detail: string };

export function syncInfo(): Promise<SyncInfo> {
  return invoke("sync_info");
}

export function forgetDevice(deviceId: string): Promise<void> {
  return invoke("sync_forget", { deviceId });
}

/** The computer: shows a new pairing code and waits for a phone. */
export function startPairing(): Promise<string> {
  return invoke("sync_start_pairing");
}

export function stopPairing(): Promise<void> {
  return invoke("sync_stop_pairing");
}

export function pairingState(): Promise<PairingState> {
  return invoke("sync_pairing_state");
}

/** The phone: computers on the network, looking for them from the first call on. */
export function nearbyComputers(): Promise<Nearby[]> {
  return invoke("sync_nearby");
}

/** Pairs with the computer showing `code`; resolves with its name. */
export function pairWith(deviceId: string, code: string): Promise<string> {
  return invoke("sync_pair", { deviceId, code });
}

export function syncWith(deviceId: string): Promise<SyncSummary> {
  return invoke("sync_now", { deviceId });
}
