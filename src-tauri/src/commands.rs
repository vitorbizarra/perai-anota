//! Tauri commands exposed to the frontend. Each one is a thin wrapper that
//! locks the shared connection and delegates to the `db` module.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;
use tauri::http::{Request, Response, StatusCode, header};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_fs::{FsExt, OpenOptions};

use crate::app_paths;
use crate::auto_backup::{self, AutoBackup, Frequency};
use crate::db::backup;
use crate::db::events::{self, Event, EventFields, Scope, Target};
use crate::db::home::{self, ActivityDay, OpenTask, PastWriting};
use crate::db::labels::{self, Label};
use crate::db::links::{self, Backlink};
use crate::db::pages::{self, Page, PageSummary};
use crate::db::search::{self, SearchResult};
use crate::db::trash::{self, TrashedPage};
use crate::db::versions::{self, PageVersion, VersionSummary};
use crate::db::workspaces::{self, Workspace};
use crate::export::{self, ExportPage};
use crate::import::{self, ImportedPage};
use crate::link_preview::{self, LinkPreview};
use crate::media;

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
    id: i64,
    new_parent_id: Option<i64>,
    new_position: f64,
) -> Result<(), String> {
    pages::move_page(&mut *db.lock()?, id, new_parent_id, new_position).map_err(to_message)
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

/// Asks where to save a file. On a computer the answer is a path; on Android
/// it is a document the system just made, reached by its content URI.
fn pick_save_file(
    app: &AppHandle,
    title: String,
    file_name: &str,
    filter_name: &str,
    extension: &str,
) -> Option<FilePath> {
    app.dialog()
        .file()
        .set_title(title)
        .set_file_name(file_name)
        .add_filter(filter_name, &[extension])
        .blocking_save_file()
}

/// Writes `bytes` to a file from `pick_save_file`, and says where it went: its
/// path, or for an Android document, which has none to show, its name.
fn write_picked(
    app: &AppHandle,
    file: FilePath,
    file_name: &str,
    bytes: &[u8],
) -> Result<String, String> {
    let shown = match &file {
        FilePath::Path(path) => display_path(path),
        FilePath::Url(_) => file_name.to_string(),
    };
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    let mut out = app
        .fs()
        .open(file, options)
        .map_err(|e| format!("file error: {e}"))?;
    out.write_all(bytes)
        .map_err(|e| format!("file error: {e}"))?;
    Ok(shown)
}

/// Reads a file picked in an open dialog: a path, or an Android document.
fn read_picked(app: &AppHandle, file: FilePath) -> Result<Vec<u8>, String> {
    app.fs().read(file).map_err(|e| format!("file error: {e}"))
}

/// The name of an Android document, when its content URI tells it (most do:
/// `…/document/primary%3ADownload%2Fnotes.md`); empty otherwise.
fn document_name(file: &FilePath) -> String {
    let FilePath::Url(url) = file else {
        return String::new();
    };
    let last = url
        .path_segments()
        .and_then(|mut s| s.next_back())
        .unwrap_or_default();
    let decoded = percent_decode(last);
    let name = decoded.rsplit(['/', ':']).next().unwrap_or_default();
    match name.rsplit_once('.') {
        Some((stem, "md" | "markdown")) => stem.to_string(),
        _ => String::new(),
    }
}

fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = bytes
            .get(i + 1..i + 3)
            .and_then(|h| std::str::from_utf8(h).ok());
        match (bytes[i], hex.and_then(|h| u8::from_str_radix(h, 16).ok())) {
            (b'%', Some(byte)) => {
                out.push(byte);
                i += 3;
            }
            (byte, _) => {
                out.push(byte);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A folder for scratch files. The system's own is shut to apps on Android,
/// so there this is the app's cache.
fn scratch_dir(app: &AppHandle) -> PathBuf {
    app.path()
        .app_cache_dir()
        .unwrap_or_else(|_| std::env::temp_dir())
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
    let Some(file) = pick_save_file(&app, dialog_title, &file_name, "Markdown", "md") else {
        return Ok(None);
    };
    write_picked(&app, file, &file_name, markdown.as_bytes()).map(Some)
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
    let Some(folder) = pick_folder(&app, dialog_title)? else {
        return Ok(None);
    };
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
#[cfg(desktop)]
fn pick_folder(app: &AppHandle, title: String) -> Result<Option<PathBuf>, String> {
    let Some(folder) = app.dialog().file().set_title(title).blocking_pick_folder() else {
        return Ok(None);
    };
    folder
        .into_path()
        .map(Some)
        .map_err(|e| format!("invalid path: {e}"))
}

/// Mobile systems have no folder picker that gives a path.
#[cfg(mobile)]
fn pick_folder(_app: &AppHandle, _title: String) -> Result<Option<PathBuf>, String> {
    Err("choosing a folder is not available on this device".into())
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
        let page = match file {
            FilePath::Path(path) => {
                import::read_file(&path).map_err(|e| format!("file error: {e}"))?
            }
            // An Android document has no path, so no folder to find its images in.
            document => {
                let name = document_name(&document);
                let bytes = read_picked(&app, document)?;
                import::parse_page(&String::from_utf8_lossy(&bytes), &name)
            }
        };
        pages.push(page);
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
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let temp = scratch_dir(&app).join(format!("perai-anota-notion-{}-{stamp}", std::process::id()));
    // An Android document has no path: its bytes go to a scratch copy first.
    let (zip, copied) = match file {
        FilePath::Path(path) => (path, None),
        document => {
            let copy = temp.with_extension("zip");
            let bytes = read_picked(&app, document)?;
            fs::create_dir_all(scratch_dir(&app)).map_err(|e| format!("file error: {e}"))?;
            fs::write(&copy, bytes).map_err(|e| format!("file error: {e}"))?;
            (copy.clone(), Some(copy))
        }
    };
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
    if let Some(copy) = copied {
        let _ = fs::remove_file(copy);
    }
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
    let Some(file) = pick_save_file(&app, dialog_title, &file_name, "SQLite", "db") else {
        return Ok(None);
    };
    let FilePath::Path(path) = file else {
        // An Android document takes bytes, not a path: back up to a scratch
        // file and copy it over. The media files stay behind, as there is no
        // folder beside such a document to put them in.
        fs::create_dir_all(scratch_dir(&app)).map_err(|e| format!("file error: {e}"))?;
        let scratch = scratch_dir(&app).join(&file_name);
        backup::backup_to(&*db.lock()?, &scratch).map_err(to_message)?;
        let bytes = fs::read(&scratch).map_err(|e| format!("file error: {e}"));
        let _ = fs::remove_file(&scratch);
        return write_picked(&app, file, &file_name, &bytes?).map(Some);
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
    let Some(folder) = pick_folder(&app, dialog_title)? else {
        return Ok(None);
    };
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
#[cfg(desktop)]
#[tauri::command]
pub async fn print_page(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| format!("print error: {e}"))
}

#[cfg(mobile)]
#[tauri::command]
pub async fn print_page(_window: tauri::WebviewWindow) -> Result<(), String> {
    Err("printing is not available on this device".into())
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
    let (name, bytes) = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => {
            let name = request
                .headers()
                .get("x-file-name")
                .and_then(|value| value.to_str().ok())
                .unwrap_or("");
            (
                name.to_string(),
                std::borrow::Cow::Borrowed(bytes.as_slice()),
            )
        }
        // Android's IPC carries no raw body: there the file comes as
        // `{ name, data }`, its bytes in base64.
        tauri::ipc::InvokeBody::Json(args) => {
            use base64::Engine;
            let name = args
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let data = args
                .get("data")
                .and_then(|v| v.as_str())
                .ok_or("expected the file's bytes")?;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(data)
                .map_err(|e| format!("invalid file data: {e}"))?;
            (name, std::borrow::Cow::Owned(bytes))
        }
    };
    media::save(&media.0, &name, &bytes).map_err(|e| format!("file error: {e}"))
}

/// Answers a `perai-media` request from the webview, honoring `Range` so video
/// and audio can seek.
pub fn serve_media(dir: &Path, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let name = request.uri().path().trim_start_matches('/');
    let range = request
        .headers()
        .get(header::RANGE)
        .and_then(|value| value.to_str().ok());
    let response = Response::builder()
        .header(header::CONTENT_TYPE, media::mime_type(name))
        .header(header::ACCEPT_RANGES, "bytes")
        // Names come from the content, so a URL always serves the same bytes.
        .header(header::CACHE_CONTROL, "max-age=31536000, immutable");
    let result = match media::read(dir, name, range) {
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

#[cfg(test)]
mod tests {
    use super::*;

    fn url(text: &str) -> FilePath {
        FilePath::Url(text.parse().unwrap())
    }

    #[test]
    fn an_android_document_is_named_from_its_uri_when_it_tells() {
        let named = url(
            "content://com.android.externalstorage.documents/document/primary%3ADownload%2FMinhas%20notas.md",
        );
        assert_eq!(document_name(&named), "Minhas notas");
        let raw = url(
            "content://com.android.providers.downloads.documents/document/raw%3A%2Fstorage%2Femulated%2F0%2FDownload%2Fideias.markdown",
        );
        assert_eq!(document_name(&raw), "ideias");
        let opaque = url("content://com.android.providers.downloads.documents/document/msf%3A31");
        assert_eq!(document_name(&opaque), "");
        assert_eq!(document_name(&FilePath::Path("C:/notes/a.md".into())), "");
    }
}
