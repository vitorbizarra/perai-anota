import { invoke } from "@tauri-apps/api/core";

/** Mirrors `commands::VaultInfo` in Rust: the state of the key to private pages. */
export interface VaultInfo {
  /** Whether a password was set. */
  configured: boolean;
  unlocked: boolean;
  /** Whether Windows Hello opens it too. */
  hello: boolean;
  /** Minutes without use before it locks; 0 for only when the app closes. */
  lockMinutes: number;
  /** Whether this computer has Windows Hello set up. */
  helloAvailable: boolean;
}

/** Sent with a `VaultInfo` when the vault locks, unlocks or changes. */
export const VAULT_EVENT = "vault-changed";

/** Mirrors `db::vault::MIN_PASSWORD_CHARS` in Rust. */
export const MIN_PASSWORD_CHARS = 8;

export function vaultStatus(): Promise<VaultInfo> {
  return invoke("vault_status");
}

export function setupVault(password: string): Promise<VaultInfo> {
  return invoke("setup_vault", { password });
}

export function unlockVault(password: string): Promise<VaultInfo> {
  return invoke("unlock_vault", { password });
}

export function unlockVaultWithHello(): Promise<VaultInfo> {
  return invoke("unlock_vault_with_hello");
}

export function lockVault(): Promise<VaultInfo> {
  return invoke("lock_vault");
}

export function changeVaultPassword(current: string, password: string): Promise<void> {
  return invoke("change_vault_password", { current, password });
}

export function setVaultLockMinutes(minutes: number): Promise<VaultInfo> {
  return invoke("set_vault_lock_minutes", { minutes });
}

export function enableVaultHello(password: string): Promise<VaultInfo> {
  return invoke("enable_vault_hello", { password });
}

export function disableVaultHello(): Promise<VaultInfo> {
  return invoke("disable_vault_hello");
}

/** Marks a page private, with its subpages, or removes the mark. */
export function setPagePrivate(id: number, isPrivate: boolean): Promise<void> {
  return invoke("set_page_private", { id, private: isPrivate });
}

export function setWorkspacePrivate(id: number, isPrivate: boolean): Promise<void> {
  return invoke("set_workspace_private", { id, private: isPrivate });
}

/** Encrypts the value of a secret field, to keep in the page. */
export function sealSecret(value: string): Promise<string> {
  return invoke("seal_secret", { value });
}

/** The value of a secret field, to show or copy. */
export function revealSecret(sealed: string): Promise<string> {
  return invoke("reveal_secret", { sealed });
}
