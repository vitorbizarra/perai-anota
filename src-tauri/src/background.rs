//! Running in the background: the tray icon, which keeps the app running when
//! its window is closed, starting with the system, and quick capture, a small
//! window opened by a global shortcut whose notes go to an inbox page.
//!
//! The settings live in `background.json` next to the database, like those of
//! automatic backups: they belong to this computer.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Runtime, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

use crate::db::pages;
use crate::db::versions::Keep;
use crate::db::workspaces;
use crate::markdown::{is_blank, markdown_to_blocks, plain_text};

pub const CONFIG_FILE: &str = "background.json";

/// Given to the app when the system starts it, so it can start in the tray.
pub const AUTOSTART_ARG: &str = "--autostart";

pub const DEFAULT_SHORTCUT: &str = "CommandOrControl+Alt+N";

const TRAY_ID: &str = "main";
const MAIN_WINDOW: &str = "main";
const CAPTURE_WINDOW: &str = "capture";

/// How long the page has to write pending edits when quitting from the tray.
const QUIT_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Closing the window keeps the app running in the tray.
    pub close_to_tray: bool,
    /// The global shortcut opens the quick capture window.
    pub quick_capture: bool,
    /// The shortcut, as the global shortcut plugin writes it ("CommandOrControl+Alt+N").
    pub shortcut: String,
    /// The single inbox page of versions before each workspace had its own:
    /// read as the inbox of the workspace it is in, until one is set there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inbox_page_id: Option<i64>,
    /// Each workspace's inbox page, by workspace id; made on the first note
    /// when unset or gone.
    pub inbox_pages: BTreeMap<i64, i64>,
    /// The workspace chosen in the quick capture window, kept for the next note.
    pub capture_workspace_id: Option<i64>,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            close_to_tray: true,
            quick_capture: true,
            shortcut: DEFAULT_SHORTCUT.to_string(),
            inbox_page_id: None,
            inbox_pages: BTreeMap::new(),
            capture_workspace_id: None,
        }
    }
}

/// The tray menu's words, in the language the page shows.
#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TrayLabels {
    pub open: String,
    pub capture: String,
    pub quit: String,
}

impl Default for TrayLabels {
    fn default() -> Self {
        TrayLabels {
            open: "Abrir Peraí, Anota!".into(),
            capture: "Anotação rápida".into(),
            quit: "Sair".into(),
        }
    }
}

/// The settings file and its contents, with the tray's words.
pub struct State {
    path: PathBuf,
    settings: Mutex<Settings>,
    labels: Mutex<TrayLabels>,
}

impl State {
    /// Reads `background.json` in `data_dir`; a missing or unreadable file gives the defaults.
    pub fn load(data_dir: &Path) -> State {
        let path = data_dir.join(CONFIG_FILE);
        let settings = fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        State {
            path,
            settings: Mutex::new(settings),
            labels: Mutex::new(TrayLabels::default()),
        }
    }

    pub fn get(&self) -> Settings {
        self.settings.lock().map(|s| s.clone()).unwrap_or_default()
    }

    /// Changes the settings with `change` and saves them.
    pub fn update(&self, change: impl FnOnce(&mut Settings)) -> Result<Settings, String> {
        let mut settings = self
            .settings
            .lock()
            .map_err(|_| "file error: settings lock poisoned".to_string())?;
        let mut next = settings.clone();
        change(&mut next);
        save(&self.path, &next).map_err(|e| format!("file error: {e}"))?;
        *settings = next.clone();
        Ok(next)
    }

    fn labels(&self) -> TrayLabels {
        self.labels.lock().map(|l| l.clone()).unwrap_or_default()
    }
}

/// Writes the settings next to their final place first, so a crash never
/// leaves half a file.
fn save(path: &Path, settings: &Settings) -> std::io::Result<()> {
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(settings).map_err(std::io::Error::other)?;
    fs::write(&tmp, text)?;
    fs::rename(&tmp, path)
}

// --- Windows -------------------------------------------------------------------

/// Brings the main window back, from the tray or from behind other windows.
pub fn show_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(MAIN_WINDOW) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// How long the window waits for its page to have something to show.
const FIRST_SHOW_TIMEOUT: Duration = Duration::from_secs(3);

/// Whether the main window still has to show for the first time.
struct FirstShow(AtomicBool);

/// Shows the main window as soon as its loading screen is ready (see
/// `main_window_ready`), so it does not open blank; after a moment, anyway.
pub fn show_main_when_ready<R: Runtime>(app: &AppHandle<R>) {
    app.manage(FirstShow(AtomicBool::new(true)));
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_SHOW_TIMEOUT);
        finish_first_show(&app);
    });
}

/// Only once: a page that reloads does not bring back a window sent to the tray.
fn finish_first_show<R: Runtime>(app: &AppHandle<R>) {
    let waiting = app
        .try_state::<FirstShow>()
        .is_some_and(|first| first.0.swap(false, Ordering::SeqCst));
    if waiting {
        show_main(app);
    }
}

/// Called by the page once its loading screen is there, with its color, which
/// the window keeps behind the page until it is painted.
#[tauri::command]
pub fn main_window_ready<R: Runtime>(app: AppHandle<R>, background: String) {
    if let (Some(window), Ok(color)) = (
        app.get_webview_window(MAIN_WINDOW),
        background.parse::<tauri::window::Color>(),
    ) {
        let _ = window.set_background_color(Some(color));
    }
    finish_first_show(&app);
}

/// Opens the quick capture window, made the first time it is needed and
/// hidden, not closed, afterwards. Pressing the shortcut again hides it.
pub fn toggle_capture<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(CAPTURE_WINDOW) {
        if window.is_visible().unwrap_or(false) && window.is_focused().unwrap_or(false) {
            let _ = window.hide();
            return;
        }
        let _ = window.center();
        let _ = window.show();
        let _ = window.set_focus();
        let _ = window.emit("capture-shown", ());
        return;
    }
    let built =
        WebviewWindowBuilder::new(app, CAPTURE_WINDOW, WebviewUrl::App("capture.html".into()))
            .title("Peraí, Anota!")
            .inner_size(560.0, 260.0)
            .resizable(false)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .center()
            .focused(true)
            .disable_drag_drop_handler()
            .build();
    if let Err(e) = built {
        eprintln!("perai-anota: cannot open the quick capture window: {e}");
    }
}

/// Asks the page to write pending edits and quit; quits anyway if it does not
/// answer in time.
pub fn request_quit<R: Runtime>(app: &AppHandle<R>) {
    if app.emit_to(MAIN_WINDOW, "quit-requested", ()).is_err() {
        app.exit(0);
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(QUIT_TIMEOUT);
        eprintln!("perai-anota: the page did not answer the quit request, quitting anyway");
        app.exit(0);
    });
}

// --- Tray ------------------------------------------------------------------------

fn tray_menu<R: Runtime>(app: &AppHandle<R>, labels: &TrayLabels) -> tauri::Result<Menu<R>> {
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", &labels.open, true, None::<&str>)?,
            &MenuItem::with_id(app, "capture", &labels.capture, true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", &labels.quit, true, None::<&str>)?,
        ],
    )
}

fn on_menu_event<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    match event.id().as_ref() {
        "open" => show_main(app),
        "capture" => toggle_capture(app),
        "quit" => request_quit(app),
        _ => {}
    }
}

/// Shows the tray icon while the app is set to keep running there, with its
/// menu in the current words; removes it otherwise.
pub fn apply_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let state = app.state::<State>();
    if !state.get().close_to_tray {
        app.remove_tray_by_id(TRAY_ID);
        return Ok(());
    }
    let menu = tray_menu(app, &state.labels())?;
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        return tray.set_menu(Some(menu));
    }
    let mut tray = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Peraí, Anota!")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu_event)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

// --- Global shortcut -------------------------------------------------------------

/// Called by the global shortcut plugin for every registered shortcut.
pub fn on_shortcut<R: Runtime>(
    app: &AppHandle<R>,
    _shortcut: &Shortcut,
    event: tauri_plugin_global_shortcut::ShortcutEvent,
) {
    if event.state == ShortcutState::Pressed {
        toggle_capture(app);
    }
}

/// Registers the quick capture shortcut, or none when it is off. Fails when
/// the shortcut is not valid or another app already uses it.
pub fn apply_shortcut<R: Runtime>(app: &AppHandle<R>, settings: &Settings) -> Result<(), String> {
    let shortcuts = app.global_shortcut();
    shortcuts
        .unregister_all()
        .map_err(|e| format!("shortcut error: {e}"))?;
    if !settings.quick_capture {
        return Ok(());
    }
    let shortcut: Shortcut = settings
        .shortcut
        .parse()
        .map_err(|_| "invalid shortcut".to_string())?;
    shortcuts
        .register(shortcut)
        .map_err(|e| format!("shortcut taken: {e}"))
}

// --- Inbox -----------------------------------------------------------------------

/// Page `id`, if it is in workspace `workspace_id` and not in the trash.
fn active_page_in(conn: &Connection, id: i64, workspace_id: i64) -> Option<pages::Page> {
    pages::get_page(conn, id)
        .ok()
        .filter(|page| page.deleted_at.is_none() && page.workspace_id == workspace_id)
}

/// The inbox page of workspace `workspace_id`, if it has one that still exists.
pub fn inbox_page(
    conn: &Connection,
    settings: &Settings,
    workspace_id: i64,
) -> Option<pages::Page> {
    let own = settings.inbox_pages.get(&workspace_id).copied();
    own.and_then(|id| active_page_in(conn, id, workspace_id))
        .or_else(|| {
            settings
                .inbox_page_id
                .and_then(|id| active_page_in(conn, id, workspace_id))
        })
}

/// The workspace quick notes go to: `chosen` if it exists, else the one
/// chosen last, else the old single inbox's, else the first.
pub fn capture_workspace(
    conn: &Connection,
    settings: &Settings,
    chosen: Option<i64>,
) -> Result<i64, String> {
    let ids: Vec<i64> = workspaces::list_workspaces(conn)
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(|workspace| workspace.id)
        .collect();
    let legacy = settings
        .inbox_page_id
        .and_then(|id| pages::get_page(conn, id).ok())
        .filter(|page| page.deleted_at.is_none())
        .map(|page| page.workspace_id);
    [chosen, settings.capture_workspace_id, legacy]
        .into_iter()
        .flatten()
        .find(|id| ids.contains(id))
        .or_else(|| ids.first().copied())
        .ok_or_else(|| "workspace not found".to_string())
}

/// Adds a quick note (Markdown) at the end of the inbox page of the workspace
/// (see `capture_workspace`), making the page (titled `inbox_title`, at the
/// workspace's root) when there is none or it was deleted. Returns the
/// workspace's and the page's ids.
pub fn capture(
    conn: &mut Connection,
    settings: &Settings,
    workspace_id: Option<i64>,
    inbox_title: &str,
    markdown: &str,
) -> Result<(i64, i64), String> {
    let new_blocks = markdown_to_blocks(markdown);
    if new_blocks.is_empty() {
        return Err("invalid content: nothing to add".into());
    }
    let workspace_id = capture_workspace(conn, settings, workspace_id)?;
    let page = match inbox_page(conn, settings, workspace_id) {
        Some(page) => page,
        None => {
            pages::create_page(conn, workspace_id, None, inbox_title).map_err(|e| e.to_string())?
        }
    };
    let mut blocks = serde_json::from_str::<Value>(&page.content)
        .ok()
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default();
    if is_blank(&blocks) {
        blocks.clear();
    }
    blocks.extend(new_blocks);
    let content = serde_json::to_string(&blocks).map_err(|e| e.to_string())?;
    pages::save_page_as(
        conn,
        page.id,
        &page.title,
        &content,
        &plain_text(&blocks),
        Keep::WhenDue,
    )
    .map_err(|e| e.to_string())?;
    Ok((workspace_id, page.id))
}

/// Records `page_id` as the inbox of `workspace_id`, in place of the old
/// single inbox if that was in the same workspace.
fn remember_inbox(conn: &Connection, settings: &mut Settings, workspace_id: i64, page_id: i64) {
    settings.inbox_pages.insert(workspace_id, page_id);
    if settings
        .inbox_page_id
        .is_some_and(|id| id == page_id || active_page_in(conn, id, workspace_id).is_some())
    {
        settings.inbox_page_id = None;
    }
}

// --- Commands --------------------------------------------------------------------

/// A workspace's inbox page.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Inbox {
    pub workspace_id: i64,
    pub page_id: i64,
    pub title: String,
    /// Private with the vault locked: the title is left empty.
    pub locked: bool,
}

/// The settings, with whether the app starts with the system (kept by the
/// system), the inbox pages that exist and the workspace the next quick note
/// goes to (as `captureWorkspaceId`).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundInfo {
    #[serde(flatten)]
    pub settings: Settings,
    pub autostart: bool,
    /// One per workspace that has an inbox page, in the workspaces' order.
    pub inboxes: Vec<Inbox>,
}

/// The inbox pages that exist, and the workspace the next quick note goes to.
pub fn inboxes(conn: &Connection, settings: &Settings) -> (Vec<Inbox>, Option<i64>) {
    let list = workspaces::list_workspaces(conn)
        .unwrap_or_default()
        .into_iter()
        .filter_map(|workspace| {
            inbox_page(conn, settings, workspace.id).map(|page| Inbox {
                workspace_id: workspace.id,
                page_id: page.id,
                title: page.title,
                locked: page.locked,
            })
        })
        .collect();
    (list, capture_workspace(conn, settings, None).ok())
}

fn info<R: Runtime>(app: &AppHandle<R>, mut settings: Settings) -> BackgroundInfo {
    let db = app.state::<crate::commands::Db>();
    let (list, workspace) = match db.0.lock() {
        Ok(conn) => inboxes(&conn, &settings),
        Err(_) => (Vec::new(), settings.capture_workspace_id),
    };
    settings.capture_workspace_id = workspace;
    settings.inbox_page_id = None;
    BackgroundInfo {
        settings,
        autostart: app.autolaunch().is_enabled().unwrap_or(false),
        inboxes: list,
    }
}

#[tauri::command]
pub async fn get_background_settings<R: Runtime>(app: AppHandle<R>) -> BackgroundInfo {
    let settings = app.state::<State>().get();
    info(&app, settings)
}

/// Changes how the app runs in the background. A shortcut that cannot be
/// registered is not saved, and the previous one stays.
#[tauri::command]
pub async fn set_background_settings<R: Runtime>(
    app: AppHandle<R>,
    close_to_tray: bool,
    quick_capture: bool,
    shortcut: String,
) -> Result<BackgroundInfo, String> {
    let state = app.state::<State>();
    let previous = state.get();
    let mut next = previous.clone();
    next.close_to_tray = close_to_tray;
    next.quick_capture = quick_capture;
    next.shortcut = shortcut;
    if let Err(e) = apply_shortcut(&app, &next) {
        let _ = apply_shortcut(&app, &previous);
        return Err(e);
    }
    let saved = state.update(|settings| *settings = next)?;
    apply_tray(&app).map_err(|e| format!("tray error: {e}"))?;
    Ok(info(&app, saved))
}

#[tauri::command]
pub async fn set_autostart<R: Runtime>(app: AppHandle<R>, enabled: bool) -> Result<bool, String> {
    let autolaunch = app.autolaunch();
    let result = if enabled {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    };
    result.map_err(|e| format!("autostart error: {e}"))?;
    autolaunch
        .is_enabled()
        .map_err(|e| format!("autostart error: {e}"))
}

/// Makes page `page_id` the inbox of its workspace, or, with `inbox` false,
/// stops it being one (its workspace then gets a new inbox with the next note).
#[tauri::command]
pub async fn set_inbox_page<R: Runtime>(
    app: AppHandle<R>,
    page_id: i64,
    inbox: bool,
) -> Result<BackgroundInfo, String> {
    let saved = {
        let db = app.state::<crate::commands::Db>();
        let conn =
            db.0.lock()
                .map_err(|_| "database lock poisoned".to_string())?;
        let workspace_id = pages::get_page(&conn, page_id)
            .map_err(|e| e.to_string())?
            .workspace_id;
        app.state::<State>().update(|settings| {
            if inbox {
                remember_inbox(&conn, settings, workspace_id, page_id);
            } else {
                if settings.inbox_pages.get(&workspace_id) == Some(&page_id) {
                    settings.inbox_pages.remove(&workspace_id);
                }
                if settings.inbox_page_id == Some(page_id) {
                    settings.inbox_page_id = None;
                }
            }
        })?
    };
    Ok(info(&app, saved))
}

/// The tray menu's words, sent by the page when it starts and when the language changes.
#[tauri::command]
pub async fn set_tray_labels<R: Runtime>(
    app: AppHandle<R>,
    labels: TrayLabels,
) -> Result<(), String> {
    let state = app.state::<State>();
    if let Ok(mut current) = state.labels.lock() {
        *current = labels;
    }
    apply_tray(&app).map_err(|e| format!("tray error: {e}"))
}

/// Adds a quick note to the inbox page of workspace `workspace_id` (or of the
/// one chosen last) and tells the main window, which shows it if the page is
/// open. The workspace is kept for the next note. Returns the page's id.
#[tauri::command]
pub async fn quick_capture<R: Runtime>(
    app: AppHandle<R>,
    text: String,
    inbox_title: String,
    workspace_id: Option<i64>,
) -> Result<i64, String> {
    let state = app.state::<State>();
    let db = app.state::<crate::commands::Db>();
    let mut conn =
        db.0.lock()
            .map_err(|_| "database lock poisoned".to_string())?;
    let (workspace_id, id) = capture(&mut conn, &state.get(), workspace_id, &inbox_title, &text)?;
    state.update(|settings| {
        remember_inbox(&conn, settings, workspace_id, id);
        settings.capture_workspace_id = Some(workspace_id);
    })?;
    drop(conn);
    let _ = app.emit_to(MAIN_WINDOW, "pages-changed", id);
    Ok(id)
}

/// Shows the main window, such as from the quick capture window's "Open inbox".
#[tauri::command]
pub async fn show_main_window<R: Runtime>(app: AppHandle<R>, page_id: Option<i64>) {
    show_main(&app);
    if let Some(id) = page_id {
        let _ = app.emit_to(MAIN_WINDOW, "open-page", id);
    }
}

/// Quits the app, after the page wrote its pending edits.
#[tauri::command]
pub fn quit_app<R: Runtime>(app: AppHandle<R>) {
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::trash::trash_page;

    #[test]
    fn missing_or_partial_settings_use_the_defaults() {
        let dir = std::env::temp_dir().join(format!("perai-background-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        assert_eq!(State::load(&dir).get(), Settings::default());

        fs::write(dir.join(CONFIG_FILE), r#"{"closeToTray":false}"#).unwrap();
        let state = State::load(&dir);
        assert!(!state.get().close_to_tray);
        assert_eq!(state.get().shortcut, DEFAULT_SHORTCUT);

        state.update(|s| s.inbox_page_id = Some(7)).unwrap();
        assert_eq!(State::load(&dir).get().inbox_page_id, Some(7));
        state
            .update(|s| {
                s.inbox_pages.insert(2, 9);
                s.capture_workspace_id = Some(2);
            })
            .unwrap();
        let loaded = State::load(&dir).get();
        assert_eq!(loaded.inbox_pages.get(&2), Some(&9));
        assert_eq!(loaded.capture_workspace_id, Some(2));
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_default_shortcut_is_valid() {
        assert!(DEFAULT_SHORTCUT.parse::<Shortcut>().is_ok());
    }

    /// Captures like the command does: the inbox is remembered for the next note.
    fn capture_note(
        conn: &mut Connection,
        settings: &mut Settings,
        workspace_id: Option<i64>,
        text: &str,
    ) -> Result<(i64, i64), String> {
        let (workspace, page) = capture(conn, settings, workspace_id, "Entrada", text)?;
        remember_inbox(conn, settings, workspace, page);
        settings.capture_workspace_id = Some(workspace);
        Ok((workspace, page))
    }

    #[test]
    fn capture_makes_the_inbox_then_adds_to_it() {
        let mut conn = open_in_memory().unwrap();
        let mut settings = Settings::default();
        let (_, id) = capture_note(&mut conn, &mut settings, None, "Comprar pão").unwrap();
        let (_, again) =
            capture_note(&mut conn, &mut settings, None, "- [ ] Ligar para a Ana").unwrap();
        assert_eq!(id, again);

        let page = pages::get_page(&conn, id).unwrap();
        assert_eq!(page.title, "Entrada");
        let blocks: Vec<Value> = serde_json::from_str(&page.content).unwrap();
        assert_eq!(blocks.len(), 2);
        assert_eq!(blocks[0]["type"], "paragraph");
        assert_eq!(blocks[1]["type"], "checkListItem");
        assert_eq!(
            crate::db::search::search_pages(&conn, 1, "pão").unwrap()[0].id,
            id
        );
    }

    #[test]
    fn capture_replaces_an_inbox_in_the_trash_and_rejects_empty_notes() {
        let mut conn = open_in_memory().unwrap();
        let mut settings = Settings::default();
        let (_, id) = capture_note(&mut conn, &mut settings, None, "um").unwrap();
        trash_page(&mut conn, id).unwrap();
        let (_, new_id) = capture_note(&mut conn, &mut settings, None, "dois").unwrap();
        assert_ne!(id, new_id);
        assert!(capture_note(&mut conn, &mut settings, None, "  \n").is_err());
    }

    #[test]
    fn each_workspace_has_its_own_inbox_and_the_last_one_chosen_stays() {
        let mut conn = open_in_memory().unwrap();
        let first = workspaces::list_workspaces(&conn).unwrap()[0].id;
        let second = workspaces::create_workspace(&conn, "Trabalho").unwrap().id;
        let mut settings = Settings::default();

        let (ws, a) = capture_note(&mut conn, &mut settings, None, "um").unwrap();
        assert_eq!(ws, first);
        let (ws, b) = capture_note(&mut conn, &mut settings, Some(second), "dois").unwrap();
        assert_eq!(ws, second);
        assert_ne!(a, b);
        assert_eq!(pages::get_page(&conn, b).unwrap().workspace_id, second);

        // No workspace given: the one chosen last.
        let (ws, c) = capture_note(&mut conn, &mut settings, None, "três").unwrap();
        assert_eq!((ws, c), (second, b));
        let (list, next) = inboxes(&conn, &settings);
        assert_eq!(
            list.iter().map(|i| i.page_id).collect::<Vec<_>>(),
            vec![a, b]
        );
        assert_eq!(next, Some(second));
    }

    #[test]
    fn the_old_single_inbox_stays_the_inbox_of_its_workspace() {
        let mut conn = open_in_memory().unwrap();
        let second = workspaces::create_workspace(&conn, "Trabalho").unwrap().id;
        let old = pages::create_page(&mut conn, second, None, "Caixa")
            .unwrap()
            .id;
        let mut settings = Settings {
            inbox_page_id: Some(old),
            ..Settings::default()
        };
        // Notes keep going to the old inbox's workspace and page.
        let (ws, id) = capture_note(&mut conn, &mut settings, None, "um").unwrap();
        assert_eq!((ws, id), (second, old));
        assert_eq!(settings.inbox_page_id, None);
        assert_eq!(settings.inbox_pages.get(&second), Some(&old));
    }
}
