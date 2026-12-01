//! Tauri commands exposed to the frontend. Each one is a thin wrapper that
//! locks the shared connection and delegates to the `db` module.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;

use crate::db::backup;
use crate::db::pages::{self, Page, PageSummary};
use crate::db::search::{self, SearchResult};
use crate::db::trash::{self, TrashedPage};
use crate::db::workspaces::{self, Workspace};
use crate::export::{self, ExportPage};

/// The app's single SQLite connection, shared across commands.
pub struct Db(pub Mutex<Connection>);

impl Db {
    fn lock(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.0
            .lock()
            .map_err(|_| "database lock poisoned".to_string())
    }
}

fn to_message(error: crate::db::Error) -> String {
    error.to_string()
}

#[tauri::command]
pub async fn list_workspaces(db: State<'_, Db>) -> Result<Vec<Workspace>, String> {
    workspaces::list_workspaces(&*db.lock()?).map_err(to_message)
}

#[tauri::command]
pub async fn create_workspace(db: State<'_, Db>, name: String) -> Result<Workspace, String> {
    workspaces::create_workspace(&*db.lock()?, &name).map_err(to_message)
}

#[tauri::command]
pub async fn rename_workspace(db: State<'_, Db>, id: i64, name: String) -> Result<(), String> {
    workspaces::rename_workspace(&*db.lock()?, id, &name).map_err(to_message)
}

#[tauri::command]
pub async fn delete_workspace(db: State<'_, Db>, id: i64) -> Result<(), String> {
    workspaces::delete_workspace(&mut *db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn list_pages(db: State<'_, Db>, workspace_id: i64) -> Result<Vec<PageSummary>, String> {
    pages::list_pages(&*db.lock()?, workspace_id).map_err(to_message)
}

#[tauri::command]
pub async fn get_page(db: State<'_, Db>, id: i64) -> Result<Page, String> {
    pages::get_page(&*db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn create_page(
    db: State<'_, Db>,
    workspace_id: i64,
    parent_id: Option<i64>,
    title: String,
) -> Result<Page, String> {
    pages::create_page(&mut *db.lock()?, workspace_id, parent_id, &title).map_err(to_message)
}

#[tauri::command]
pub async fn save_page(
    db: State<'_, Db>,
    id: i64,
    title: String,
    content: String,
    plain_text: String,
) -> Result<(), String> {
    pages::save_page(&mut *db.lock()?, id, &title, &content, &plain_text).map_err(to_message)
}

#[tauri::command]
pub async fn rename_page(db: State<'_, Db>, id: i64, title: String) -> Result<(), String> {
    pages::rename_page(&mut *db.lock()?, id, &title).map_err(to_message)
}

#[tauri::command]
pub async fn set_page_icon(db: State<'_, Db>, id: i64, icon: Option<String>) -> Result<(), String> {
    pages::set_page_icon(&*db.lock()?, id, icon.as_deref()).map_err(to_message)
}

#[tauri::command]
pub async fn move_page(
    db: State<'_, Db>,
    id: i64,
    new_parent_id: Option<i64>,
    new_position: f64,
) -> Result<(), String> {
    pages::move_page(&mut *db.lock()?, id, new_parent_id, new_position).map_err(to_message)
}

#[tauri::command]
pub async fn delete_page(db: State<'_, Db>, id: i64) -> Result<(), String> {
    pages::delete_page(&mut *db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn search_pages(
    db: State<'_, Db>,
    workspace_id: i64,
    query: String,
) -> Result<Vec<SearchResult>, String> {
    search::search_pages(&*db.lock()?, workspace_id, &query).map_err(to_message)
}

// --- Export and backup -------------------------------------------------------
// Native dialogs are opened from Rust, so the frontend never sends file paths
// and needs no dialog or file system permissions.

fn pick_save_path(
    app: &AppHandle,
    title: String,
    file_name: String,
    filter_name: &str,
    extension: &str,
) -> Result<Option<PathBuf>, String> {
    app.dialog()
        .file()
        .set_title(title)
        .set_file_name(file_name)
        .add_filter(filter_name, &[extension])
        .blocking_save_file()
        .map(|path| path.into_path().map_err(|e| format!("invalid path: {e}")))
        .transpose()
}

fn display_path(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn today(db: &Db) -> Result<String, String> {
    backup::local_date(&*db.lock()?).map_err(to_message)
}

/// Asks where to save and writes one page as Markdown. Returns the saved path,
/// or `None` if the user cancelled.
#[tauri::command]
pub async fn export_page_markdown(
    app: AppHandle,
    dialog_title: String,
    title: String,
    untitled_name: String,
    markdown: String,
) -> Result<Option<String>, String> {
    let file_name = format!("{}.md", export::sanitize_file_name(&title, &untitled_name));
    let Some(path) = pick_save_path(&app, dialog_title, file_name, "Markdown", "md")? else {
        return Ok(None);
    };
    fs::write(&path, markdown).map_err(|e| format!("file error: {e}"))?;
    Ok(Some(display_path(&path)))
}

/// Asks for a folder and writes every page into a new export folder inside it.
#[tauri::command]
pub async fn export_all_markdown(
    app: AppHandle,
    db: State<'_, Db>,
    dialog_title: String,
    untitled_name: String,
    pages: Vec<ExportPage>,
) -> Result<Option<String>, String> {
    let Some(folder) = app
        .dialog()
        .file()
        .set_title(dialog_title)
        .blocking_pick_folder()
    else {
        return Ok(None);
    };
    let folder = folder
        .into_path()
        .map_err(|e| format!("invalid path: {e}"))?;
    let base_name = format!("perai-anota-export-{}", today(&db)?);
    let dir =
        export::create_export_dir(&folder, &base_name).map_err(|e| format!("file error: {e}"))?;
    export::write_export(&dir, &export::plan_export(&pages, &untitled_name))
        .map_err(|e| format!("file error: {e}"))?;
    Ok(Some(display_path(&dir)))
}

/// Asks where to save and writes a backup copy of the whole database.
#[tauri::command]
pub async fn backup_database(
    app: AppHandle,
    db: State<'_, Db>,
    dialog_title: String,
) -> Result<Option<String>, String> {
    let file_name = format!("perai-anota-backup-{}.db", today(&db)?);
    // Keep the database unlocked while the dialog is open, so autosave keeps working.
    let Some(path) = pick_save_path(&app, dialog_title, file_name, "SQLite", "db")? else {
        return Ok(None);
    };
    backup::backup_to(&*db.lock()?, &path).map_err(to_message)?;
    Ok(Some(display_path(&path)))
}

// --- App information ---------------------------------------------------------

/// Version, data location and executable path, shown in the settings dialog.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: String,
    pub database_path: String,
    /// This executable, which AI assistants run with `--mcp`.
    pub executable_path: String,
}

#[tauri::command]
pub async fn app_info(app: AppHandle, db: State<'_, Db>) -> Result<AppInfo, String> {
    let database_path = db.lock()?.path().unwrap_or_default().to_string();
    let executable_path = std::env::current_exe()
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok(AppInfo {
        version: app.package_info().version.to_string(),
        database_path,
        executable_path,
    })
}

// --- Trash -------------------------------------------------------------------

#[tauri::command]
pub async fn trash_page(db: State<'_, Db>, id: i64) -> Result<(), String> {
    trash::trash_page(&mut *db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn restore_page(db: State<'_, Db>, id: i64) -> Result<(), String> {
    trash::restore_page(&mut *db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn list_trash(db: State<'_, Db>, workspace_id: i64) -> Result<Vec<TrashedPage>, String> {
    trash::list_trash(&*db.lock()?, workspace_id).map_err(to_message)
}

#[tauri::command]
pub async fn delete_from_trash(db: State<'_, Db>, id: i64) -> Result<(), String> {
    trash::delete_from_trash(&mut *db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn empty_trash(db: State<'_, Db>, workspace_id: i64) -> Result<usize, String> {
    trash::empty_trash(&mut *db.lock()?, workspace_id).map_err(to_message)
}

#[tauri::command]
pub async fn move_page_to(
    db: State<'_, Db>,
    id: i64,
    workspace_id: i64,
    parent_id: Option<i64>,
) -> Result<(), String> {
    pages::move_page_to(&mut *db.lock()?, id, workspace_id, parent_id).map_err(to_message)
}

// --- PDF ---------------------------------------------------------------------

/// Opens the system print dialog for the window, where the page can be saved as
/// PDF. Uses the webview's native printing, since `window.print()` does not
/// work in every platform's webview (e.g. macOS).
#[tauri::command]
pub async fn print_page(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| format!("print error: {e}"))
}

/// SQLite's `data_version` for the app's connection. It changes only when
/// another connection (the MCP server) writes, so the frontend polls it to
/// refresh after external edits.
#[tauri::command]
pub async fn data_version(db: State<'_, Db>) -> Result<i64, String> {
    db.lock()?
        .pragma_query_value(None, "data_version", |row| row.get(0))
        .map_err(|e| format!("database error: {e}"))
}
