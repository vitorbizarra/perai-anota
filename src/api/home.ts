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

/** Mirrors `db::home::ActivityDay`: a day the workspace's pages were written on. */
export interface ActivityDay {
  day: string;
  edits: number;
  pages: number;
}

/** The days from `since` (YYYY-MM-DD) on that the workspace's pages were written on, oldest first. */
export function listActivity(workspaceId: number, since: string): Promise<ActivityDay[]> {
  return invoke("list_activity", { workspaceId, since });
}

/** Mirrors `db::home::PastWriting`: a page written on a day like today. */
export interface PastWriting {
  pageId: number;
  day: string;
  created: boolean;
}

/** Pages written a week, months or years before `today` (YYYY-MM-DD), most recent first. */
export function listOnThisDay(workspaceId: number, today: string): Promise<PastWriting[]> {
  return invoke("list_on_this_day", { workspaceId, today });
}
