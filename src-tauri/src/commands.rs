//! Tauri commands exposed to the frontend. Each one is a thin wrapper that
//! locks the shared connection and delegates to the `db` module.

use std::sync::{Mutex, MutexGuard};

use rusqlite::Connection;
use tauri::State;

use crate::db::pages::{self, Page, PageSummary};
use crate::db::search::{self, SearchResult};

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
pub async fn list_pages(db: State<'_, Db>) -> Result<Vec<PageSummary>, String> {
    pages::list_pages(&*db.lock()?).map_err(to_message)
}

#[tauri::command]
pub async fn get_page(db: State<'_, Db>, id: i64) -> Result<Page, String> {
    pages::get_page(&*db.lock()?, id).map_err(to_message)
}

#[tauri::command]
pub async fn create_page(
    db: State<'_, Db>,
    parent_id: Option<i64>,
    title: String,
) -> Result<Page, String> {
    pages::create_page(&mut *db.lock()?, parent_id, &title).map_err(to_message)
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
pub async fn search_pages(db: State<'_, Db>, query: String) -> Result<Vec<SearchResult>, String> {
    search::search_pages(&*db.lock()?, &query).map_err(to_message)
}
