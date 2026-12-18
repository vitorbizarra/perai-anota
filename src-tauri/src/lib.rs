pub mod app_paths;
mod auto_backup;
// Desktop only: the tray, starting with the system, the quick capture
// shortcut, updates and the Claude desktop app have no counterpart on mobile.
#[cfg(desktop)]
mod background;
#[cfg(desktop)]
mod claude_desktop;
mod commands;
pub mod db;
pub mod export;
pub mod import;
pub mod link_preview;
pub mod markdown;
pub mod mcp;
pub mod media;
pub mod sync;
#[cfg(desktop)]
mod updater;
mod window_guard;

use std::path::PathBuf;
use std::sync::Mutex;

use tauri::Manager;

use app_paths::DATABASE_FILE;
use commands::{Db, MediaDir};

/// Runs the MCP server on stdin/stdout (`perai-anota --mcp [--db <path>]`).
/// Returns the process exit code. Diagnostics go to stderr, since stdout
/// carries the protocol.
pub fn run_mcp(args: &[String]) -> i32 {
    let path = match args.iter().position(|a| a == "--db") {
        Some(i) => match args.get(i + 1) {
            Some(path) => PathBuf::from(path),
            None => {
                eprintln!("perai-anota: --db needs a path");
                return 2;
            }
        },
        None => match app_paths::default_database_path() {
            Some(path) => path,
            None => {
                eprintln!("perai-anota: could not find the app data folder");
                return 1;
            }
        },
    };
    if let Some(dir) = path.parent()
        && let Err(e) = std::fs::create_dir_all(dir)
    {
        eprintln!("perai-anota: cannot create {}: {e}", dir.display());
        return 1;
    }
    let conn = match db::open(&path) {
        Ok(conn) => conn,
        Err(e) => {
            eprintln!("perai-anota: cannot open {}: {e}", path.display());
            return 1;
        }
    };
    let stdin = std::io::stdin();
    let stdout = std::io::stdout();
    match mcp::Server::new(conn).run(stdin.lock(), stdout.lock()) {
        Ok(()) => 0,
        Err(e) => {
            eprintln!("perai-anota: MCP server stopped: {e}");
            1
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        // First, so a second launch only brings this one's window back. Debug
        // builds share the installed app's identifier, so they skip it, or a
        // development run would only bring the installed app forward.
        if !cfg!(debug_assertions) {
            builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
                background::show_main(app);
            }));
        }
        builder = builder
            .plugin(
                tauri_plugin_autostart::Builder::new()
                    .arg(background::AUTOSTART_ARG)
                    // Its own entry, so a development build never replaces the installed app's.
                    .app_name(if cfg!(debug_assertions) {
                        "Perai Anota Dev"
                    } else {
                        "Perai Anota"
                    })
                    .build(),
            )
            .plugin(
                tauri_plugin_global_shortcut::Builder::new()
                    .with_handler(background::on_shortcut)
                    .build(),
            )
            .plugin(tauri_plugin_updater::Builder::new().build())
            .manage(updater::PendingUpdate::default());
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(window_guard::CloseAck::default())
        .on_window_event(window_guard::on_window_event)
        .setup(|app| {
            let data_dir = app.path().data_dir()?.join(app_paths::DATA_FOLDER);
            std::fs::create_dir_all(&data_dir)?;
            let database = data_dir.join(DATABASE_FILE);
            let conn = db::open(&database)?;
            let media_dir = media::media_dir(&database);
            // Remove files left behind by deleted blocks and pages.
            if let Err(e) = media::collect_garbage(&conn, &media_dir, media::GARBAGE_GRACE) {
                eprintln!("perai-anota: media cleanup failed: {e}");
            }
            app.manage(Db(Mutex::new(conn)));
            app.manage(MediaDir(media_dir));
            app.manage(auto_backup::State::load(&data_dir));
            app.manage(sync::commands::DiscoveryState::default());
            #[cfg(desktop)]
            {
                // A computer paired with a phone listens for it from the start.
                let paired = sync::peers::list(&app.state::<Db>().0.lock().expect("database lock"))
                    .is_ok_and(|peers| !peers.is_empty());
                app.manage(sync::server::Server::default());
                if paired && let Err(e) = sync::server::ensure_running(app.handle()) {
                    eprintln!("perai-anota: cannot listen for synced devices: {e}");
                }
                let background = background::State::load(&data_dir);
                let settings = background.get();
                app.manage(background);
                if let Err(e) = background::apply_tray(app.handle()) {
                    eprintln!("perai-anota: cannot show the tray icon: {e}");
                }
                if let Err(e) = background::apply_shortcut(app.handle(), &settings) {
                    eprintln!("perai-anota: cannot register the quick capture shortcut: {e}");
                }
                // Started with the system, the app waits in the tray; otherwise
                // the window, created hidden, shows now.
                let autostarted = std::env::args().any(|a| a == background::AUTOSTART_ARG);
                if !(autostarted && settings.close_to_tray) {
                    background::show_main(app.handle());
                }
            }
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                loop {
                    std::thread::sleep(auto_backup::CHECK_INTERVAL);
                    commands::scheduled_backup_tick(&handle);
                }
            });
            if let Some(window) = app.get_webview_window("main") {
                window_guard::reload_on_renderer_failure(&window);
            }
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol(media::SCHEME, |ctx, request, responder| {
            let dir = ctx.app_handle().state::<MediaDir>().0.clone();
            std::thread::spawn(move || responder.respond(commands::serve_media(&dir, &request)));
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_workspaces,
            commands::create_workspace,
            commands::update_workspace,
            commands::set_workspace_favorite,
            commands::delete_workspace,
            commands::get_home_layout,
            commands::set_home_layout,
            commands::list_open_tasks,
            commands::list_activity,
            commands::list_on_this_day,
            commands::list_events,
            commands::create_event,
            commands::update_event,
            commands::delete_event,
            commands::list_pages,
            commands::get_page,
            commands::create_page,
            commands::save_page,
            commands::rename_page,
            commands::set_page_icon,
            commands::set_page_full_width,
            commands::set_page_favorite,
            commands::set_page_cover,
            commands::set_page_labels,
            commands::list_labels,
            commands::create_label,
            commands::update_label,
            commands::delete_label,
            commands::move_page,
            commands::move_page_to,
            commands::delete_page,
            commands::search_pages,
            commands::list_backlinks,
            commands::list_page_versions,
            commands::get_page_version,
            commands::restore_page_version,
            commands::trash_page,
            commands::restore_page,
            commands::list_trash,
            commands::delete_from_trash,
            commands::empty_trash,
            commands::export_page_markdown,
            commands::export_all_markdown,
            commands::import_markdown_files,
            commands::import_markdown_folder,
            commands::import_obsidian_vault,
            commands::import_notion_export,
            commands::import_markdown_text,
            commands::backup_database,
            commands::get_auto_backup,
            commands::choose_auto_backup_folder,
            commands::set_auto_backup,
            commands::run_auto_backup,
            commands::app_info,
            commands::fetch_link_preview,
            commands::open_url,
            commands::print_page,
            commands::data_version,
            commands::save_media,
            commands::clean_up_unused_media,
            window_guard::acknowledge_close,
            sync::commands::sync_info,
            sync::commands::sync_forget,
            sync::commands::sync_nearby,
            sync::commands::sync_pair,
            sync::commands::sync_now,
            sync::commands::sync_workspaces,
            sync::commands::sync_set_scope,
            #[cfg(desktop)]
            sync::commands::sync_start_pairing,
            #[cfg(desktop)]
            sync::commands::sync_stop_pairing,
            #[cfg(desktop)]
            sync::commands::sync_pairing_state,
            #[cfg(desktop)]
            updater::check_for_update,
            #[cfg(desktop)]
            updater::install_update,
            #[cfg(desktop)]
            claude_desktop::claude_desktop_status,
            #[cfg(desktop)]
            claude_desktop::connect_claude_desktop,
            #[cfg(desktop)]
            claude_desktop::disconnect_claude_desktop,
            #[cfg(desktop)]
            background::get_background_settings,
            #[cfg(desktop)]
            background::set_background_settings,
            #[cfg(desktop)]
            background::set_autostart,
            #[cfg(desktop)]
            background::set_inbox_page,
            #[cfg(desktop)]
            background::set_tray_labels,
            #[cfg(desktop)]
            background::quick_capture,
            #[cfg(desktop)]
            background::show_main_window,
            #[cfg(desktop)]
            background::quit_app,
        ])
        .run(context())
        .expect("error while running tauri application");
}

/// The app's context. Debug builds keep the webview's data (localStorage,
/// WebView2 profile) in their own folder: the installed app's identifier would
/// otherwise share one profile with them, and a window theme set in either
/// (`setTheme`) applies to the whole profile, so to both apps.
fn context() -> tauri::Context<tauri::Wry> {
    let mut context = tauri::generate_context!();
    if cfg!(debug_assertions) {
        use tauri::utils::config::{AppDirectoriesOverride, AppDirectoryOverrides};
        context.config_mut().app.app_directories_override =
            Some(AppDirectoriesOverride::Directories(AppDirectoryOverrides {
                local_data: Some(format!("$LOCALDATA/{}", app_paths::DATA_FOLDER).into()),
                ..Default::default()
            }));
    }
    context
}
