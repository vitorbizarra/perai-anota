import { invoke } from "@tauri-apps/api/core";

/** The workspace's start screen layout as saved (JSON), or null for the default one. */
export function getHomeLayout(workspaceId: number): Promise<string | null> {
  return invoke("get_home_layout", { workspaceId });
}

/** Saves the workspace's start screen layout; null goes back to the default one. */
export function setHomeLayout(workspaceId: number, layout: string | null): Promise<void> {
  return invoke("set_home_layout", { workspaceId, layout });
}

/** Mirrors `db::home::OpenTask`: an unchecked to-do in one of the workspace's pages. */
export interface OpenTask {
  pageId: number;
  blockId: string | null;
  text: string;
}

/** Unchecked to-dos of the workspace's pages, the most recently edited page first. */
export function listOpenTasks(workspaceId: number): Promise<OpenTask[]> {
  return invoke("list_open_tasks", { workspaceId });
}
