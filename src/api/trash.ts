import { invoke } from "@tauri-apps/api/core";

import { t } from "../i18n";

/** Mirrors `db::trash::TrashedPage` in Rust. */
export interface TrashedPage {
  id: number;
  title: string;
  icon: string | null;
  /** When it was trashed, in milliseconds since the Unix epoch. */
  deletedAt: number;
  parentTitle: string | null;
  /** Encrypted, and with the vault locked: `title` is only a placeholder. */
  private: boolean;
  locked: boolean;
}

/** Moves a page and its subpages to the trash. */
export function trashPage(id: number): Promise<void> {
  return invoke("trash_page", { id });
}

export function restorePage(id: number): Promise<void> {
  return invoke("restore_page", { id });
}

export function listTrash(workspaceId: number): Promise<TrashedPage[]> {
  return invoke<TrashedPage[]>("list_trash", { workspaceId }).then((entries) =>
    entries.map((entry) => (entry.locked ? { ...entry, title: t("privatePage") } : entry)),
  );
}

export function deleteFromTrash(id: number): Promise<void> {
  return invoke("delete_from_trash", { id });
}

/** Permanently deletes every trashed page of the workspace; resolves to the count. */
export function emptyTrash(workspaceId: number): Promise<number> {
  return invoke("empty_trash", { workspaceId });
}
