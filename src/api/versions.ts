import { invoke } from "@tauri-apps/api/core";

/** Mirrors `db::versions::VersionSummary` in Rust: an earlier state of a page. */
export interface VersionSummary {
  id: number;
  title: string;
  /** When the page looked like this, in milliseconds since the Unix epoch. */
  savedAt: number;
}

/** Mirrors `db::versions::PageVersion` in Rust. `content` is the BlockNote document as JSON. */
export interface PageVersion extends VersionSummary {
  pageId: number;
  content: string;
}

/** The earlier versions of page `id`, newest first. */
export function listPageVersions(id: number): Promise<VersionSummary[]> {
  return invoke("list_page_versions", { id });
}

export function getPageVersion(id: number): Promise<PageVersion> {
  return invoke("get_page_version", { id });
}

/** Puts version `id` back on its page; the page's current state becomes a version. */
export function restorePageVersion(id: number): Promise<void> {
  return invoke("restore_page_version", { id });
}
