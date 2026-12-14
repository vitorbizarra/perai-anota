import { invoke } from "@tauri-apps/api/core";

/** A link an import could not follow. Mirrors `import::Missing` in Rust. */
export interface ImportMissing {
  /** Title of the page with the link. */
  page: string;
  /** The link's target, as written. */
  target: string;
}

/** Mirrors `commands::ImportResult` in Rust. */
export interface ImportResult {
  /** Pages created, subpages included. */
  count: number;
  /** The first top-level page created, to open after the import. */
  firstId: number | null;
  /** Images and other files copied into the app. */
  attachments: number;
  /** The first links that could not be followed... */
  missing: ImportMissing[];
  /** ...and how many there were in all. */
  missingCount: number;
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

/** Imports the zip of a Notion export ("Markdown & CSV"). */
export function importNotionExport(
  dialogTitle: string,
  workspaceId: number,
  parentId: number | null,
): Promise<ImportResult | null> {
  return invoke("import_notion_export", { dialogTitle, workspaceId, parentId });
}

/** Imports an Obsidian vault, its folders as subpages. */
export function importObsidianVault(
  dialogTitle: string,
  workspaceId: number,
  parentId: number | null,
): Promise<ImportResult | null> {
  return invoke("import_obsidian_vault", { dialogTitle, workspaceId, parentId });
}

/** Imports a Markdown file dropped on the sidebar, from its name and text. */
export function importMarkdownText(
  workspaceId: number,
  parentId: number | null,
  fileName: string,
  text: string,
): Promise<ImportResult> {
  return invoke("import_markdown_text", { workspaceId, parentId, fileName, text });
}
