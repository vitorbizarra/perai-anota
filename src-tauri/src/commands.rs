//! Tauri commands exposed to the frontend. Each one is a thin wrapper that
//! locks the shared connection and delegates to the `db` module.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;
use tauri::http::{Request, Response, StatusCode, header};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;
use zeroize::Zeroizing;

use crate::app_paths;
use crate::auto_backup::{self, AutoBackup, Frequency};
use crate::db::backup;
use crate::db::events::{self, Event, EventFields, Scope, Target};
use crate::db::home::{self, ActivityDay, OpenTask, PastWriting};
use crate::db::labels::{self, Label};
use crate::db::links::{self, Backlink};
use crate::db::pages::{self, Page, PageSummary};
use crate::db::privacy;
use crate::db::search::{self, SearchResult};
use crate::db::templates::{self, TemplateSummary};
use crate::db::trash::{self, TrashedPage};
use crate::db::vault::{self, Vault, VaultStatus};
use crate::db::versions::{self, PageVersion, VersionSummary};
use crate::db::workspaces::{self, TrashedWorkspace, Workspace};
use crate::export::{self, ExportPage};
use crate::import::{self, ImportedPage};
use crate::link_preview::{self, LinkPreview};
use crate::media;
use crate::media_vault;
use crate::windows_hello;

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
pub async fn set_workspace_favorite(
    db: State<'_, Db>,
    id: i64,
    favorite: bool,
) -> Result<(), String> {
    workspaces::set_workspace_favorite(&*db.lock()?, id, favorite).map_err(to_message)
}

#[tauri::command]
pub async fn update_workspace(
    db: State<'_, Db>,
    id: i64,
    name: String,
    icon: Option<String>,
    color: Option<String>,
    theme: Option<String>,
) -> Result<(), String> {
    let fields = workspaces::WorkspaceFields {
        name: &name,
        icon: icon.as_deref(),
        color: color.as_deref(),
        theme: theme.as_deref(),
    };
    workspaces::update_workspace(&*db.lock()?, id, fields).map_err(to_message)
}

#[tauri::command]
pub async fn trash_workspace(db: State<'_, Db>, id: i64) -> Result<(), String> {
    workspaces::trash_workspace(&mut *db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn restore_workspace(db: State<'_, Db>, id: i64) -> Result<(), String> {
    workspaces::restore_workspace(&*db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn list_trashed_workspaces(db: State<'_, Db>) -> Result<Vec<TrashedWorkspace>, String> {
    workspaces::list_trashed_workspaces(&*db.lock()?).map_err(to_message)
}

/// Permanently deletes a workspace that is in the trash.
#[tauri::command]
pub async fn delete_workspace(
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    id: i64,
) -> Result<(), String> {
    let mut conn = db.lock()?;
    workspaces::delete_workspace(&mut conn, id).map_err(to_message)?;
    clean_up_media(&conn, &media);
    Ok(())
}

#[tauri::command]
pub async fn get_home_layout(
    db: State<'_, Db>,
    workspace_id: i64,
) -> Result<Option<String>, String> {
    home::get_home_layout(&*db.lock()?, workspace_id).map_err(to_message)
}

#[tauri::command]
pub async fn set_home_layout(
    db: State<'_, Db>,
    workspace_id: i64,
    layout: Option<String>,
) -> Result<(), String> {
    home::set_home_layout(&*db.lock()?, workspace_id, layout.as_deref()).map_err(to_message)
}

#[tauri::command]
pub async fn list_open_tasks(
    db: State<'_, Db>,
    workspace_id: i64,
) -> Result<Vec<OpenTask>, String> {
    home::list_open_tasks(&*db.lock()?, workspace_id).map_err(to_message)
}

#[tauri::command]
pub async fn list_activity(
    db: State<'_, Db>,
    workspace_id: i64,
    since: String,
) -> Result<Vec<ActivityDay>, String> {
    home::list_activity(&*db.lock()?, workspace_id, &since).map_err(to_message)
}

#[tauri::command]
pub async fn list_on_this_day(
    db: State<'_, Db>,
    workspace_id: i64,
    today: String,
) -> Result<Vec<PastWriting>, String> {
    home::list_on_this_day(&*db.lock()?, workspace_id, &today).map_err(to_message)
}

#[tauri::command]
pub async fn list_events(
    db: State<'_, Db>,
    workspace_id: i64,
    from: String,
    to: String,
) -> Result<Vec<Event>, String> {
    events::list_events(&*db.lock()?, workspace_id, &from, &to).map_err(to_message)
}

#[tauri::command]
pub async fn create_event(
    db: State<'_, Db>,
    workspace_id: i64,
    fields: EventFields,
) -> Result<Event, String> {
    events::create_event(&*db.lock()?, workspace_id, &fields).map_err(to_message)
}

#[tauri::command]
pub async fn update_event(
    db: State<'_, Db>,
    id: i64,
    fields: EventFields,
    occurrence: Option<String>,
    scope: Option<Scope>,
) -> Result<Event, String> {
    let target = target(occurrence.as_deref(), scope);
    events::update_event(&mut *db.lock()?, id, &fields, target).map_err(to_message)
}

#[tauri::command]
pub async fn delete_event(
    db: State<'_, Db>,
    id: i64,
    occurrence: Option<String>,
    scope: Option<Scope>,
) -> Result<(), String> {
    let target = target(occurrence.as_deref(), scope);
    events::delete_event(&mut *db.lock()?, id, target).map_err(to_message)
}

/// Which occurrences of a repeating event a change is for; the whole series
/// without an occurrence.
fn target(occurrence: Option<&str>, scope: Option<Scope>) -> Option<Target<'_>> {
    occurrence.map(|date| Target {
        date,
        scope: scope.unwrap_or(Scope::All),
    })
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
    vault: State<'_, Vault>,
    media: State<'_, MediaDir>,
    id: i64,
    title: String,
    content: String,
    plain_text: String,
) -> Result<(), String> {
    let mut conn = db.lock()?;
    pages::save_page(&mut conn, id, &title, &content, &plain_text).map_err(to_message)?;
    sync_saved_media(&conn, &media, &vault, id, &content);
    Ok(())
}

/// Encrypts the files a page that was just saved uses, or the opposite, after
/// its privacy.
fn sync_saved_media(conn: &Connection, media: &MediaDir, vault: &Vault, id: i64, content: &str) {
    let synced = privacy::is_sealed(conn, id)
        .map_err(std::io::Error::other)
        .and_then(|sealed| media_vault::sync_after_save(conn, &media.0, vault, content, sealed));
    if let Err(e) = synced {
        eprintln!("perai-anota: private media: {e}");
    }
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
pub async fn set_page_full_width(
    db: State<'_, Db>,
    id: i64,
    full_width: bool,
) -> Result<(), String> {
    pages::set_page_full_width(&*db.lock()?, id, full_width).map_err(to_message)
}

#[tauri::command]
pub async fn set_page_favorite(db: State<'_, Db>, id: i64, favorite: bool) -> Result<(), String> {
    pages::set_page_favorite(&*db.lock()?, id, favorite).map_err(to_message)
}

#[tauri::command]
pub async fn set_page_cover(
    db: State<'_, Db>,
    id: i64,
    cover: Option<String>,
    position: f64,
) -> Result<(), String> {
    pages::set_page_cover(&*db.lock()?, id, cover.as_deref(), position).map_err(to_message)
}

#[tauri::command]
pub async fn set_page_labels(
    db: State<'_, Db>,
    id: i64,
    label_ids: Vec<i64>,
) -> Result<(), String> {
    labels::set_page_labels(&mut *db.lock()?, id, &label_ids).map_err(to_message)
}

// --- Templates ---------------------------------------------------------------

#[tauri::command]
pub async fn list_templates(db: State<'_, Db>) -> Result<Vec<TemplateSummary>, String> {
    templates::list_templates(&*db.lock()?).map_err(to_message)
}

/// Saves a page as a template, or over the template `replace`.
#[tauri::command]
pub async fn save_template(
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    page_id: i64,
    replace: Option<i64>,
) -> Result<TemplateSummary, String> {
    let conn = db.lock()?;
    let template = templates::save_template(&conn, page_id, replace).map_err(to_message)?;
    if replace.is_some() {
        clean_up_media(&conn, &media);
    }
    Ok(template)
}

#[tauri::command]
pub async fn create_page_from_template(
    db: State<'_, Db>,
    vault: State<'_, Vault>,
    media: State<'_, MediaDir>,
    workspace_id: i64,
    template_id: i64,
) -> Result<Page, String> {
    let mut conn = db.lock()?;
    let page = templates::create_page_from_template(&mut conn, workspace_id, template_id)
        .map_err(to_message)?;
    sync_saved_media(&conn, &media, &vault, page.id, &page.content);
    Ok(page)
}

#[tauri::command]
pub async fn rename_template(db: State<'_, Db>, id: i64, title: String) -> Result<(), String> {
    templates::rename_template(&*db.lock()?, id, &title).map_err(to_message)
}

#[tauri::command]
pub async fn delete_template(
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    id: i64,
) -> Result<(), String> {
    let conn = db.lock()?;
    templates::delete_template(&conn, id).map_err(to_message)?;
    clean_up_media(&conn, &media);
    Ok(())
}

// --- Labels ------------------------------------------------------------------

#[tauri::command]
pub async fn list_labels(db: State<'_, Db>, workspace_id: i64) -> Result<Vec<Label>, String> {
    labels::list_labels(&*db.lock()?, workspace_id).map_err(to_message)
}

#[tauri::command]
pub async fn create_label(
    db: State<'_, Db>,
    workspace_id: i64,
    name: String,
    color: String,
) -> Result<Label, String> {
    labels::create_label(&*db.lock()?, workspace_id, &name, &color).map_err(to_message)
}

#[tauri::command]
pub async fn update_label(
    db: State<'_, Db>,
    id: i64,
    name: String,
    color: String,
) -> Result<(), String> {
    labels::update_label(&*db.lock()?, id, &name, &color).map_err(to_message)
}

#[tauri::command]
pub async fn delete_label(db: State<'_, Db>, id: i64) -> Result<(), String> {
    labels::delete_label(&*db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn move_page(
    db: State<'_, Db>,
    vault: State<'_, Vault>,
    media: State<'_, MediaDir>,
    id: i64,
    new_parent_id: Option<i64>,
    new_position: f64,
) -> Result<(), String> {
    let mut conn = db.lock()?;
    pages::move_page(&mut conn, id, new_parent_id, new_position).map_err(to_message)?;
    after_possible_sealing(&conn, &media, &vault);
    Ok(())
}

/// After a move, which may have taken pages into a private place.
fn after_possible_sealing(conn: &Connection, media: &MediaDir, vault: &Vault) {
    if vault.is_open() {
        sync_media(conn, media, vault);
        scrub(conn);
    }
}

#[tauri::command]
pub async fn delete_page(
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    id: i64,
) -> Result<(), String> {
    let mut conn = db.lock()?;
    pages::delete_page(&mut conn, id).map_err(to_message)?;
    clean_up_media(&conn, &media);
    Ok(())
}

/// The pages that link to `id`, for its "Mentioned in" footer.
#[tauri::command]
pub async fn list_backlinks(db: State<'_, Db>, id: i64) -> Result<Vec<Backlink>, String> {
    links::backlinks(&*db.lock()?, id).map_err(to_message)
}

/// The earlier versions of page `id`, newest first.
#[tauri::command]
pub async fn list_page_versions(db: State<'_, Db>, id: i64) -> Result<Vec<VersionSummary>, String> {
    versions::list_versions(&*db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn get_page_version(db: State<'_, Db>, id: i64) -> Result<PageVersion, String> {
    versions::get_version(&*db.lock()?, id).map_err(to_message)
}

/// Puts version `id` back on its page, keeping the page's current state as a version.
#[tauri::command]
pub async fn restore_page_version(db: State<'_, Db>, id: i64) -> Result<(), String> {
    versions::restore_version(&mut *db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn search_pages(
    db: State<'_, Db>,
    workspace_id: i64,
    query: String,
    label_ids: Option<Vec<i64>>,
) -> Result<Vec<SearchResult>, String> {
    let label_ids = label_ids.unwrap_or_default();
    search::search_labeled_pages(&*db.lock()?, workspace_id, &query, &label_ids).map_err(to_message)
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

/// What an import created: how many pages, the first top-level one to open,
/// and, for folders, the files copied and the links that led nowhere.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    count: usize,
    first_id: Option<i64>,
    #[serde(flatten)]
    report: import::Report,
}

/// Refuses imports too large to be what the user meant (a whole drive picked
/// by mistake, for example).
fn check_import_size(pages: &[ImportedPage]) -> Result<usize, String> {
    let count = import::count(pages);
    if count > import::MAX_PAGES {
        return Err(format!(
            "too many pages to import: {count} (at most {})",
            import::MAX_PAGES
        ));
    }
    Ok(count)
}

/// Stores imported pages under `parent_id`.
fn store_import(
    db: &Db,
    workspace_id: i64,
    parent_id: Option<i64>,
    pages: &[ImportedPage],
    report: import::Report,
) -> Result<ImportResult, String> {
    let count = check_import_size(pages)?;
    let ids =
        import::store(&mut *db.lock()?, workspace_id, parent_id, pages).map_err(to_message)?;
    Ok(ImportResult {
        count,
        first_id: ids.first().copied(),
        report,
    })
}

/// Reads the folder `root` as `flavor`, brings its links and files along and
/// stores its pages under `parent_id`.
fn import_folder(
    db: &Db,
    media: &MediaDir,
    workspace_id: i64,
    parent_id: Option<i64>,
    root: &Path,
    flavor: import::Flavor,
) -> Result<ImportResult, String> {
    let mut pages = import::read_folder_as(root, flavor).map_err(|e| format!("file error: {e}"))?;
    // Checked before copying any file, so a refused import leaves nothing behind.
    check_import_size(&pages)?;
    let report = import::prepare(&mut pages, root, flavor, &media.0);
    store_import(db, workspace_id, parent_id, &pages, report)
}

/// Asks for a folder and returns its path, or `None` if the user cancelled.
fn pick_folder(app: &AppHandle, title: String) -> Result<Option<PathBuf>, String> {
    let Some(folder) = app.dialog().file().set_title(title).blocking_pick_folder() else {
        return Ok(None);
    };
    folder
        .into_path()
        .map(Some)
        .map_err(|e| format!("invalid path: {e}"))
}

/// Asks for Markdown files and imports each as a page under `parent_id`, or at
/// the top level. Returns `None` if the user cancelled.
#[tauri::command]
pub async fn import_markdown_files(
    app: AppHandle,
    db: State<'_, Db>,
    dialog_title: String,
    workspace_id: i64,
    parent_id: Option<i64>,
) -> Result<Option<ImportResult>, String> {
    let Some(files) = app
        .dialog()
        .file()
        .set_title(dialog_title)
        .add_filter("Markdown", &["md", "markdown"])
        .blocking_pick_files()
    else {
        return Ok(None);
    };
    let mut pages = Vec::with_capacity(files.len());
    for file in files {
        let path = file.into_path().map_err(|e| format!("invalid path: {e}"))?;
        pages.push(import::read_file(&path).map_err(|e| format!("file error: {e}"))?);
    }
    store_import(
        &db,
        workspace_id,
        parent_id,
        &pages,
        import::Report::default(),
    )
    .map(Some)
}

/// Imports one Markdown file dropped on the sidebar: its text, read by the
/// page, and its name, which titles the page when the text has no heading.
#[tauri::command]
pub async fn import_markdown_text(
    db: State<'_, Db>,
    workspace_id: i64,
    parent_id: Option<i64>,
    file_name: String,
    text: String,
) -> Result<ImportResult, String> {
    let stem = Path::new(&file_name)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let page = import::parse_page(&text, &stem);
    store_import(
        &db,
        workspace_id,
        parent_id,
        &[page],
        import::Report::default(),
    )
}

/// Asks for a folder, such as one made by "Export all", and imports its pages
/// with their subpages under `parent_id`, or at the top level.
#[tauri::command]
pub async fn import_markdown_folder(
    app: AppHandle,
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    dialog_title: String,
    workspace_id: i64,
    parent_id: Option<i64>,
) -> Result<Option<ImportResult>, String> {
    let Some(folder) = pick_folder(&app, dialog_title)? else {
        return Ok(None);
    };
    import_folder(
        &db,
        &media,
        workspace_id,
        parent_id,
        &folder,
        import::Flavor::Markdown,
    )
    .map(Some)
}

/// Asks for an Obsidian vault and imports its notes, subfolders as subpages.
#[tauri::command]
pub async fn import_obsidian_vault(
    app: AppHandle,
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    dialog_title: String,
    workspace_id: i64,
    parent_id: Option<i64>,
) -> Result<Option<ImportResult>, String> {
    let Some(folder) = pick_folder(&app, dialog_title)? else {
        return Ok(None);
    };
    import_folder(
        &db,
        &media,
        workspace_id,
        parent_id,
        &folder,
        import::Flavor::Obsidian,
    )
    .map(Some)
}

/// Asks for the zip of a Notion export ("Markdown & CSV") and imports its pages.
/// The zip is unpacked into a temporary folder, removed afterwards.
#[tauri::command]
pub async fn import_notion_export(
    app: AppHandle,
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    dialog_title: String,
    workspace_id: i64,
    parent_id: Option<i64>,
) -> Result<Option<ImportResult>, String> {
    let Some(file) = app
        .dialog()
        .file()
        .set_title(dialog_title)
        .add_filter("Notion (zip)", &["zip"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let zip = file.into_path().map_err(|e| format!("invalid path: {e}"))?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let temp =
        std::env::temp_dir().join(format!("perai-anota-notion-{}-{stamp}", std::process::id()));
    let result = import::extract_zip(&zip, &temp)
        .and_then(|()| import::export_root(&temp))
        .map_err(|e| format!("file error: {e}"))
        .and_then(|root| {
            import_folder(
                &db,
                &media,
                workspace_id,
                parent_id,
                &root,
                import::Flavor::Notion,
            )
        });
    let _ = fs::remove_dir_all(&temp);
    result.map(Some)
}

/// Asks where to save and writes a backup copy of the whole database. Files
/// added to pages are copied into a `<name>-media` folder next to it.
#[tauri::command]
pub async fn backup_database(
    app: AppHandle,
    db: State<'_, Db>,
    media_dir: State<'_, MediaDir>,
    dialog_title: String,
) -> Result<Option<String>, String> {
    let file_name = format!("perai-anota-backup-{}.db", today(&db)?);
    // Keep the database unlocked while the dialog is open, so autosave keeps working.
    let Some(path) = pick_save_path(&app, dialog_title, file_name, "SQLite", "db")? else {
        return Ok(None);
    };
    let conn = db.lock()?;
    backup::backup_to(&conn, &path).map_err(to_message)?;
    media::copy_referenced(&conn, &media_dir.0, &backup_media_dir(&path))
        .map_err(|e| format!("file error: {e}"))?;
    Ok(Some(display_path(&path)))
}

/// Where a backup's media goes: `perai-anota-backup-2026-12-01.db` gets
/// `perai-anota-backup-2026-12-01-media`, next to it.
fn backup_media_dir(backup: &Path) -> PathBuf {
    let stem = backup
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "backup".into());
    backup.with_file_name(format!("{stem}-{}", media::MEDIA_DIR))
}

// --- Scheduled backup ----------------------------------------------------------

/// Sent to the frontend with the new state after every scheduled backup.
pub const AUTO_BACKUP_EVENT: &str = "auto-backup";

#[tauri::command]
pub async fn get_auto_backup(state: State<'_, auto_backup::State>) -> Result<AutoBackup, String> {
    Ok(state.get())
}

/// Asks for the folder scheduled backups go to and turns them on. The first
/// copy is written there at the scheduler's next look, within a minute.
#[tauri::command]
pub async fn choose_auto_backup_folder(
    app: AppHandle,
    state: State<'_, auto_backup::State>,
    dialog_title: String,
) -> Result<Option<AutoBackup>, String> {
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
    state
        .update(|c| {
            c.folder = Some(display_path(&folder));
            c.enabled = true;
            c.last_backup_at = None;
            c.last_backup_path = None;
            c.last_attempt_at = None;
            c.last_error = None;
        })
        .map(Some)
}

#[tauri::command]
pub async fn set_auto_backup(
    state: State<'_, auto_backup::State>,
    enabled: bool,
    frequency: Frequency,
    keep: u32,
) -> Result<AutoBackup, String> {
    state.update(|c| {
        c.enabled = enabled && c.folder.is_some();
        c.frequency = frequency;
        c.keep = keep;
    })
}

/// Writes a scheduled copy right away, whatever the schedule says.
#[tauri::command]
pub async fn run_auto_backup(
    state: State<'_, auto_backup::State>,
    db: State<'_, Db>,
    media_dir: State<'_, MediaDir>,
) -> Result<AutoBackup, String> {
    let conn = db.lock()?;
    auto_backup::run_and_record(&state, &conn, &media_dir.0)
}

/// Called by the scheduler thread: writes a copy when one is due and tells
/// the frontend how it went.
pub fn scheduled_backup_tick(app: &AppHandle) {
    let state = app.state::<auto_backup::State>();
    if !state.get().is_due(auto_backup::now()) {
        return;
    }
    let db = app.state::<Db>();
    let Ok(conn) = db.lock() else {
        return;
    };
    if let Err(e) = auto_backup::run_and_record(&state, &conn, &app.state::<MediaDir>().0) {
        eprintln!("perai-anota: scheduled backup failed: {e}");
    }
    drop(conn);
    let _ = app.emit(AUTO_BACKUP_EVENT, state.get());
}

// --- Links to the web ----------------------------------------------------------

/// Fetches a web page's title, description and picture for a link card. Runs
/// only when the user asks for a card: otherwise the app never goes online.
#[tauri::command]
pub async fn fetch_link_preview(
    media_dir: State<'_, MediaDir>,
    url: String,
) -> Result<LinkPreview, String> {
    link_preview::fetch(&url, &media_dir.0).await
}

/// Opens a web address in the system's browser.
#[tauri::command]
pub async fn open_url(app: AppHandle, url: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let url = link_preview::parse_url(&url)?;
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| format!("open error: {e}"))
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
    let executable_path = app_paths::executable_path()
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
pub async fn delete_from_trash(
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    id: i64,
) -> Result<(), String> {
    let mut conn = db.lock()?;
    trash::delete_from_trash(&mut conn, id).map_err(to_message)?;
    clean_up_media(&conn, &media);
    Ok(())
}

#[tauri::command]
pub async fn empty_trash(
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    workspace_id: i64,
) -> Result<usize, String> {
    let mut conn = db.lock()?;
    let deleted = trash::empty_trash(&mut conn, workspace_id).map_err(to_message)?;
    clean_up_media(&conn, &media);
    Ok(deleted)
}

#[tauri::command]
pub async fn move_page_to(
    db: State<'_, Db>,
    vault: State<'_, Vault>,
    media: State<'_, MediaDir>,
    id: i64,
    workspace_id: i64,
    parent_id: Option<i64>,
) -> Result<(), String> {
    let mut conn = db.lock()?;
    pages::move_page_to(&mut conn, id, workspace_id, parent_id).map_err(to_message)?;
    after_possible_sealing(&conn, &media, &vault);
    Ok(())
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

// --- Media -------------------------------------------------------------------

/// The folder that holds images, videos, audio and other files added to pages.
pub struct MediaDir(pub PathBuf);

/// Stores a file the editor added (raw body, original name in the
/// `x-file-name` header, URI-encoded) and returns its `perai-media://` URL.
#[tauri::command]
pub async fn save_media(
    media: State<'_, MediaDir>,
    request: tauri::ipc::Request<'_>,
) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected the file as raw bytes".into());
    };
    let name = request
        .headers()
        .get("x-file-name")
        .and_then(|value| value.to_str().ok())
        .unwrap_or("");
    media::save(&media.0, name, bytes).map_err(|e| format!("file error: {e}"))
}

/// Answers a `perai-media` request from the webview, honoring `Range` so video
/// and audio can seek. Files of private pages are decrypted on the way, while
/// the vault is unlocked.
pub fn serve_media(dir: &Path, vault: &Vault, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let name = request.uri().path().trim_start_matches('/');
    let range = request
        .headers()
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let response = Response::builder()
        .header(header::CONTENT_TYPE, media::mime_type(name))
        .header(header::ACCEPT_RANGES, "bytes")
        // The files are already on this disk; a copy in the webview's cache would
        // outlive a page becoming private.
        .header(header::CACHE_CONTROL, "no-store");
    let served =
        media::read(dir, name, range).or_else(|_| media_vault::read(dir, name, range, vault));
    let result = match served {
        Ok(media::Served {
            bytes,
            range: Some((start, end, total)),
        }) => response
            .status(StatusCode::PARTIAL_CONTENT)
            .header(
                header::CONTENT_RANGE,
                format!("bytes {start}-{end}/{total}"),
            )
            .body(bytes),
        Ok(served) => response.status(StatusCode::OK).body(served.bytes),
        Err(_) => Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Vec::new()),
    };
    result.unwrap_or_else(|_| {
        let mut response = Response::new(Vec::new());
        *response.status_mut() = StatusCode::INTERNAL_SERVER_ERROR;
        response
    })
}

/// Deletes media that no page refers to any more, after pages were deleted.
/// Failures are only logged: the files are cleaned up on a later run.
fn clean_up_media(conn: &Connection, media: &MediaDir) {
    if let Err(e) = media::collect_garbage(conn, &media.0, media::GARBAGE_GRACE) {
        eprintln!("perai-anota: media cleanup failed: {e}");
    }
}

/// Moves the files a page used while it was open (`urls`) that no page uses
/// any more out of the media folder (see `media::remove_unreferenced`). The editor calls it after saving a page it is leaving, since its
/// undo history (which could restore a removed image) goes away with it.
#[tauri::command]
pub async fn clean_up_unused_media(
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    urls: Vec<String>,
) -> Result<(), String> {
    media::remove_unreferenced(&*db.lock()?, &media.0, &urls)
        .map(|_| ())
        .map_err(|e| format!("file error: {e}"))
}

// --- Private pages ---------------------------------------------------------------

/// Sent to every window with the new state when the vault locks, unlocks or changes.
pub const VAULT_EVENT: &str = "vault-changed";

/// The vault's state, with whether this computer has Windows Hello.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultInfo {
    #[serde(flatten)]
    status: VaultStatus,
    hello_available: bool,
}

/// Whether Windows Hello is set up here, asked once.
fn hello_available() -> bool {
    static AVAILABLE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *AVAILABLE.get_or_init(windows_hello::is_available)
}

fn vault_info(conn: &Connection) -> Result<VaultInfo, String> {
    Ok(VaultInfo {
        status: vault::status(conn).map_err(to_message)?,
        hello_available: hello_available(),
    })
}

/// Tells every window the vault's new state, and returns it.
fn vault_changed(app: &AppHandle, conn: &Connection) -> Result<VaultInfo, String> {
    let info = vault_info(conn)?;
    let _ = app.emit(VAULT_EVENT, info.clone());
    Ok(info)
}

/// Encrypts or decrypts the media files whose pages changed. A failure is only
/// logged: it is tried again on the next change and on unlocking.
fn sync_media(conn: &Connection, media: &MediaDir, vault: &Vault) {
    if let Err(e) = media_vault::sync(conn, &media.0, vault) {
        eprintln!("perai-anota: private media: {e}");
    }
}

/// Clears readable text left in the file by what became private. Also tried
/// again later when it fails (see `vault::scrub`).
pub fn scrub(conn: &Connection) {
    if let Err(e) = vault::scrub(conn) {
        eprintln!("perai-anota: clearing private text: {e}");
    }
}

#[tauri::command]
pub async fn vault_status(db: State<'_, Db>) -> Result<VaultInfo, String> {
    vault_info(&*db.lock()?)
}

#[tauri::command]
pub async fn setup_vault(
    app: AppHandle,
    db: State<'_, Db>,
    vault: State<'_, Vault>,
    password: String,
) -> Result<VaultInfo, String> {
    let password = Zeroizing::new(password);
    let conn = db.lock()?;
    vault::setup(&conn, &vault, &password).map_err(to_message)?;
    vault_changed(&app, &conn)
}

#[tauri::command]
pub async fn unlock_vault(
    app: AppHandle,
    db: State<'_, Db>,
    vault: State<'_, Vault>,
    media: State<'_, MediaDir>,
    password: String,
) -> Result<VaultInfo, String> {
    let password = Zeroizing::new(password);
    let conn = db.lock()?;
    vault::unlock(&conn, &vault, &password).map_err(to_message)?;
    sync_media(&conn, &media, &vault);
    vault_changed(&app, &conn)
}

#[tauri::command]
pub async fn lock_vault(
    app: AppHandle,
    db: State<'_, Db>,
    vault: State<'_, Vault>,
) -> Result<VaultInfo, String> {
    let conn = db.lock()?;
    vault::lock(&conn, &vault).map_err(to_message)?;
    scrub(&conn);
    vault_changed(&app, &conn)
}

#[tauri::command]
pub async fn change_vault_password(
    db: State<'_, Db>,
    current: String,
    password: String,
) -> Result<(), String> {
    let (current, password) = (Zeroizing::new(current), Zeroizing::new(password));
    vault::change_password(&*db.lock()?, &current, &password).map_err(to_message)
}

#[tauri::command]
pub async fn set_vault_lock_minutes(
    app: AppHandle,
    db: State<'_, Db>,
    minutes: i64,
) -> Result<VaultInfo, String> {
    let conn = db.lock()?;
    vault::set_lock_minutes(&conn, minutes).map_err(to_message)?;
    vault_changed(&app, &conn)
}

/// Asks Windows Hello to sign, off the async threads: it waits for the user.
async fn hello_sign(challenge: Vec<u8>, create: bool) -> Result<Zeroizing<Vec<u8>>, String> {
    tauri::async_runtime::spawn_blocking(move || windows_hello::sign(&challenge, create))
        .await
        .map_err(|e| e.to_string())?
        .map(Zeroizing::new)
}

/// Turns Windows Hello on (with the vault's password) as another way in.
#[tauri::command]
pub async fn enable_vault_hello(
    app: AppHandle,
    db: State<'_, Db>,
    password: String,
) -> Result<VaultInfo, String> {
    let password = Zeroizing::new(password);
    // Before asking for a face or a finger, and with the database free meanwhile.
    vault::verify(&*db.lock()?, &password).map_err(to_message)?;
    let salt: [u8; 32] = vault::random().map_err(to_message)?;
    let signature = hello_sign(salt.to_vec(), true).await?;
    let conn = db.lock()?;
    vault::enroll_hello(&conn, &password, &salt, &signature).map_err(to_message)?;
    vault_changed(&app, &conn)
}

#[tauri::command]
pub async fn disable_vault_hello(app: AppHandle, db: State<'_, Db>) -> Result<VaultInfo, String> {
    windows_hello::forget();
    let conn = db.lock()?;
    vault::remove_hello(&conn).map_err(to_message)?;
    vault_changed(&app, &conn)
}

#[tauri::command]
pub async fn unlock_vault_with_hello(
    app: AppHandle,
    db: State<'_, Db>,
    vault: State<'_, Vault>,
    media: State<'_, MediaDir>,
) -> Result<VaultInfo, String> {
    let salt = vault::hello_salt(&*db.lock()?)
        .map_err(to_message)?
        .ok_or_else(|| to_message(crate::db::Error::HelloUnavailable))?;
    let signature = hello_sign(salt, false).await?;
    let conn = db.lock()?;
    vault::unlock_with_hello(&conn, &vault, &signature).map_err(to_message)?;
    sync_media(&conn, &media, &vault);
    vault_changed(&app, &conn)
}

#[tauri::command]
pub async fn set_page_private(
    db: State<'_, Db>,
    vault: State<'_, Vault>,
    media: State<'_, MediaDir>,
    id: i64,
    private: bool,
) -> Result<(), String> {
    let mut conn = db.lock()?;
    privacy::set_page_private(&mut conn, id, private).map_err(to_message)?;
    sync_media(&conn, &media, &vault);
    scrub(&conn);
    Ok(())
}

#[tauri::command]
pub async fn set_workspace_private(
    db: State<'_, Db>,
    vault: State<'_, Vault>,
    media: State<'_, MediaDir>,
    id: i64,
    private: bool,
) -> Result<(), String> {
    let mut conn = db.lock()?;
    privacy::set_workspace_private(&mut conn, id, private).map_err(to_message)?;
    sync_media(&conn, &media, &vault);
    scrub(&conn);
    Ok(())
}

/// Encrypts the value of a secret field, to keep in the page.
#[tauri::command]
pub async fn seal_secret(vault: State<'_, Vault>, value: String) -> Result<String, String> {
    vault
        .seal_secret(&Zeroizing::new(value))
        .map_err(to_message)
}

/// The value of a secret field, to show or copy.
#[tauri::command]
pub async fn reveal_secret(vault: State<'_, Vault>, sealed: String) -> Result<String, String> {
    vault.reveal_secret(&sealed).map_err(to_message)
}
