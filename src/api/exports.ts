import { invoke } from "@tauri-apps/api/core";

/** Mirrors `export::ExportPage` in Rust. */
export interface ExportPage {
  id: number;
  parentId: number | null;
  title: string;
  markdown: string;
}

// Each command opens a native dialog in Rust and resolves to the saved path,
// or null when the user cancels.

export function exportPageMarkdown(
  dialogTitle: string,
  title: string,
  untitledName: string,
  markdown: string,
): Promise<string | null> {
  return invoke("export_page_markdown", { dialogTitle, title, untitledName, markdown });
}

export function exportAllMarkdown(
  dialogTitle: string,
  untitledName: string,
  pages: ExportPage[],
): Promise<string | null> {
  return invoke("export_all_markdown", { dialogTitle, untitledName, pages });
}

export function backupDatabase(dialogTitle: string): Promise<string | null> {
  return invoke("backup_database", { dialogTitle });
}
