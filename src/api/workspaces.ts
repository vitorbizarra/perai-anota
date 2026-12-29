import { invoke } from "@tauri-apps/api/core";

import type { ThemePreference } from "../theme";

/** Mirrors `db::workspaces::Workspace` in Rust. */
export interface Workspace {
  id: number;
  name: string;
  position: number;
  /** Emoji shown instead of the initials. */
  icon: string | null;
  /** Background color of the initials (a `WORKSPACE_COLORS` key); null uses the default. */
  color: string | null;
  /** Listed first in the workspace menu. */
  favorite: boolean;
  /** Theme shown while the workspace is open; null follows the app's theme. */
  theme: ThemePreference | null;
  /** Its pages, events and start screen are encrypted. */
  private: boolean;
}

/** A workspace in the trash; mirrors `db::workspaces::TrashedWorkspace` in Rust. */
export interface TrashedWorkspace extends Pick<Workspace, "id" | "name" | "icon" | "color" | "private"> {
  /** When it was trashed, in milliseconds since the Unix epoch. */
  deletedAt: number;
  /** Pages that come back with it, without those in its own trash. */
  pageCount: number;
}

/**
 * Background colors for a workspace's initials. Keys mirror
 * `db::workspaces::WORKSPACE_COLORS` in Rust; the order of the first seven is
 * the default rotation by workspace id, so existing workspaces keep their color.
 */
export const WORKSPACE_COLORS: Record<string, string> = {
  blue: "#2f80ed",
  purple: "#9b51e0",
  green: "#27ae60",
  orange: "#f2994a",
  red: "#eb5757",
  sky: "#2d9cdb",
  lilac: "#bb6bd9",
  gray: "#7a7a78",
};

const DEFAULT_ROTATION = ["blue", "purple", "green", "orange", "red", "sky", "lilac"];

/** The color key a workspace shows: its own, or the default for its id. */
export function workspaceColorKey(workspace: Pick<Workspace, "id" | "color"> | undefined): string {
  if (workspace?.color && workspace.color in WORKSPACE_COLORS) return workspace.color;
  return DEFAULT_ROTATION[(workspace?.id ?? 0) % DEFAULT_ROTATION.length];
}

export function listWorkspaces(): Promise<Workspace[]> {
  return invoke("list_workspaces");
}

export function createWorkspace(name: string): Promise<Workspace> {
  return invoke("create_workspace", { name });
}

/** Saves the name, emoji icon, initials color and theme; null removes any of the last three. */
export function updateWorkspace(
  id: number,
  fields: Pick<Workspace, "name" | "icon" | "color" | "theme">,
): Promise<void> {
  return invoke("update_workspace", { id, ...fields });
}

export function setWorkspaceFavorite(id: number, favorite: boolean): Promise<void> {
  return invoke("set_workspace_favorite", { id, favorite });
}

/** Moves a workspace to the trash with everything in it. */
export function trashWorkspace(id: number): Promise<void> {
  return invoke("trash_workspace", { id });
}

export function restoreWorkspace(id: number): Promise<void> {
  return invoke("restore_workspace", { id });
}

export function listTrashedWorkspaces(): Promise<TrashedWorkspace[]> {
  return invoke("list_trashed_workspaces");
}

/** Permanently deletes a workspace that is in the trash. */
export function deleteWorkspace(id: number): Promise<void> {
  return invoke("delete_workspace", { id });
}
