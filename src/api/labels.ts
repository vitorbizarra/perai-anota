import { invoke } from "@tauri-apps/api/core";

/** Mirrors `db::labels::Label` in Rust. */
export interface Label {
  id: number;
  name: string;
  /** A `WORKSPACE_COLORS` key. */
  color: string;
}

/** Longest label name the database accepts, in characters. */
export const MAX_LABEL_LENGTH = 40;

export function listLabels(workspaceId: number): Promise<Label[]> {
  return invoke("list_labels", { workspaceId });
}

export function createLabel(workspaceId: number, name: string, color: string): Promise<Label> {
  return invoke("create_label", { workspaceId, name, color });
}

export function updateLabel(id: number, name: string, color: string): Promise<void> {
  return invoke("update_label", { id, name, color });
}

/** Deletes a label, taking it off every page that carries it. */
export function deleteLabel(id: number): Promise<void> {
  return invoke("delete_label", { id });
}

/** Replaces the labels of a page; they must belong to its workspace. */
export function setPageLabels(id: number, labelIds: number[]): Promise<void> {
  return invoke("set_page_labels", { id, labelIds });
}
