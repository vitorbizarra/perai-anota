import { invoke } from "@tauri-apps/api/core";

import type { Page } from "./pages";

/** Mirrors `db::templates::TemplateSummary` in Rust: one of the user's own templates. */
export interface SavedTemplate {
  id: number;
  title: string;
  icon: string | null;
}

/** The user's own templates, offered in every workspace. */
export function listTemplates(): Promise<SavedTemplate[]> {
  return invoke("list_templates");
}

/** Saves a copy of a page as a template, or over the template `replace`. */
export function saveTemplate(pageId: number, replace: number | null): Promise<SavedTemplate> {
  return invoke("save_template", { pageId, replace });
}

/** Creates a page from a template, at the end of the workspace's top level. */
export function createPageFromTemplate(workspaceId: number, templateId: number): Promise<Page> {
  return invoke("create_page_from_template", { workspaceId, templateId });
}

export function renameTemplate(id: number, title: string): Promise<void> {
  return invoke("rename_template", { id, title });
}

export function deleteTemplate(id: number): Promise<void> {
  return invoke("delete_template", { id });
}
