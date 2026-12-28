import { invoke } from "@tauri-apps/api/core";

import { t } from "../i18n";

/** Mirrors `db::pages::PageSummary` in Rust. */
export interface PageSummary {
  id: number;
  parentId: number | null;
  title: string;
  icon: string | null;
  position: number;
  /** Listed in the start screen's favorites. */
  favorite: boolean;
  /** Ids of the page's labels (see `api/labels`), in the workspace's order. */
  labels: number[];
  /** Encrypted: marked private, or inside a private page or workspace. */
  private: boolean;
  /** Private and locked: `title` is only a placeholder, never to be saved. */
  locked: boolean;
}

/** Mirrors `db::pages::Page` in Rust. `content` is the BlockNote document as JSON. */
export interface Page extends PageSummary {
  workspaceId: number;
  content: string;
  archived: boolean;
  createdAt: number;
  updatedAt: number;
  /** When the page was moved to the trash; null for active pages. */
  deletedAt: number | null;
  /** Whether the page spans the window's width instead of a centered column. */
  fullWidth: boolean;
  /** Banner at the top: a `perai-media://` image or `preset:<name>`. */
  cover: string | null;
  /** Vertical position of a cover image, from 0 (top) to 100 (bottom). */
  coverPosition: number;
}

/** Mirrors `db::search::SearchResult` in Rust. */
export interface SearchResult {
  id: number;
  title: string;
  icon: string | null;
  /** Matched terms are wrapped in MATCH_START / MATCH_END. */
  snippet: string;
}

export const MATCH_START = "\u{E000}";
export const MATCH_END = "\u{E001}";

export function listPages(workspaceId: number): Promise<PageSummary[]> {
  return invoke<PageSummary[]>("list_pages", { workspaceId }).then((pages) =>
    pages.map((page) => (page.locked ? { ...page, title: t("privatePage") } : page)),
  );
}

/** Mirrors `db::links::Backlink` in Rust: a page that links to another. */
export interface Backlink {
  id: number;
  title: string;
  icon: string | null;
}

/** The pages that link to page `id`, by title, without those in the trash. */
export function listBacklinks(id: number): Promise<Backlink[]> {
  return invoke("list_backlinks", { id });
}

/** A page; a locked one comes with no title and no content. */
export function getPage(id: number): Promise<Page> {
  return invoke("get_page", { id });
}

export function createPage(
  workspaceId: number,
  parentId: number | null,
  title: string,
): Promise<Page> {
  return invoke("create_page", { workspaceId, parentId, title });
}

export function savePage(
  id: number,
  title: string,
  content: string,
  plainText: string,
): Promise<void> {
  return invoke("save_page", { id, title, content, plainText });
}

export function renamePage(id: number, title: string): Promise<void> {
  return invoke("rename_page", { id, title });
}

/** Sets the page icon (an emoji), or removes it with null. */
export function setPageIcon(id: number, icon: string | null): Promise<void> {
  return invoke("set_page_icon", { id, icon });
}

export function setPageFavorite(id: number, favorite: boolean): Promise<void> {
  return invoke("set_page_favorite", { id, favorite });
}

export function setPageFullWidth(id: number, fullWidth: boolean): Promise<void> {
  return invoke("set_page_full_width", { id, fullWidth });
}

/** Sets or removes (null) the page cover, with the position of a cover image. */
export function setPageCover(id: number, cover: string | null, position: number): Promise<void> {
  return invoke("set_page_cover", { id, cover, position });
}

export function movePage(
  id: number,
  newParentId: number | null,
  newPosition: number,
): Promise<void> {
  return invoke("move_page", { id, newParentId, newPosition });
}

/** Moves a page with its subpages to the end of a parent (or the root) in any workspace. */
export function movePageTo(
  id: number,
  workspaceId: number,
  parentId: number | null,
): Promise<void> {
  return invoke("move_page_to", { id, workspaceId, parentId });
}

export function deletePage(id: number): Promise<void> {
  return invoke("delete_page", { id });
}

/** Full-text search; with `labelIds`, only among pages carrying any of them. */
export function searchPages(
  workspaceId: number,
  query: string,
  labelIds: number[] = [],
): Promise<SearchResult[]> {
  return invoke("search_pages", { workspaceId, query, labelIds });
}
