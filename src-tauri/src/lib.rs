mod commands;
pub mod db;
pub mod export;
pub mod markdown;
pub mod mcp;

use std::sync::Mutex;

use tauri::Manager;

use commands::Db;

const DATABASE_FILE: &str = "notes.db";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open(&data_dir.join(DATABASE_FILE))?;
            app.manage(Db(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_workspaces,
            commands::create_workspace,
            commands::rename_workspace,
            commands::delete_workspace,
            commands::list_pages,
            commands::get_page,
            commands::create_page,
            commands::save_page,
            commands::rename_page,
            commands::set_page_icon,
            commands::move_page,
            commands::move_page_to,
            commands::delete_page,
            commands::search_pages,
            commands::trash_page,
            commands::restore_page,
            commands::list_trash,
            commands::delete_from_trash,
            commands::empty_trash,
            commands::export_page_markdown,
            commands::export_all_markdown,
            commands::backup_database,
            commands::app_info,
            commands::print_page,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
