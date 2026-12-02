import { invoke } from "@tauri-apps/api/core";

/** Mirrors `commands::ImportResult` in Rust. */
export interface ImportResult {
  /** Pages created, subpages included. */
  count: number;
  /** The first top-level page created, to open after the import. */
  firstId: number | null;
}

// Each command opens a native dialog in Rust and resolves to what was
// imported, or null when the user cancels. Pages go under `parentId`, or at the
// top level of the workspace.

export function importMarkdownFiles(
  dialogTitle: string,
  workspaceId: number,
  parentId: number | null,
): Promise<ImportResult | null> {
  return invoke("import_markdown_files", { dialogTitle, workspaceId, parentId });
}

export function importMarkdownFolder(
  dialogTitle: string,
  workspaceId: number,
  parentId: number | null,
): Promise<ImportResult | null> {
  return invoke("import_markdown_folder", { dialogTitle, workspaceId, parentId });
}
