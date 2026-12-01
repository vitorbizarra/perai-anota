import { invoke } from "@tauri-apps/api/core";

/** Mirrors `db::workspaces::Workspace` in Rust. */
export interface Workspace {
  id: number;
  name: string;
  position: number;
}

export function listWorkspaces(): Promise<Workspace[]> {
  return invoke("list_workspaces");
}

export function createWorkspace(name: string): Promise<Workspace> {
  return invoke("create_workspace", { name });
}

export function renameWorkspace(id: number, name: string): Promise<void> {
  return invoke("rename_workspace", { id, name });
}

export function deleteWorkspace(id: number): Promise<void> {
  return invoke("delete_workspace", { id });
}
