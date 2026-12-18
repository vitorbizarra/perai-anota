//! Commands for the sync section of the settings.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

use super::client::{self, Choice, Discovery, Failure, Http, Nearby, Summary};
use super::peers::{self, Peer};
use crate::commands::{Db, MediaDir};

#[derive(Default)]
pub struct DiscoveryState(Mutex<Option<Discovery>>);

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncInfo {
    device_name: String,
    peers: Vec<Peer>,
}

#[tauri::command]
pub async fn sync_info(db: State<'_, Db>) -> Result<SyncInfo, String> {
    let peers = peers::list(&lock(&db.0)).map_err(|e| e.to_string())?;
    Ok(SyncInfo { device_name: peers::device_name(), peers })
}

#[tauri::command]
pub async fn sync_forget(db: State<'_, Db>, device_id: String) -> Result<(), String> {
    peers::remove(&lock(&db.0), &device_id).map_err(|e| e.to_string())
}

// --- The computer -------------------------------------------------------------

#[cfg(desktop)]
#[tauri::command]
pub async fn sync_start_pairing(app: AppHandle, server: State<'_, super::server::Server>) -> Result<String, String> {
    super::server::ensure_running(&app)?;
    Ok(server.host.start_pairing())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn sync_stop_pairing(server: State<'_, super::server::Server>) -> Result<(), String> {
    server.host.stop_pairing();
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub async fn sync_pairing_state(server: State<'_, super::server::Server>) -> Result<super::host::PairingState, String> {
    Ok(server.host.pairing_state())
}

// --- The phone ----------------------------------------------------------------

/// Computers on the network, looking for them from the first call on.
#[tauri::command]
pub async fn sync_nearby(discovery: State<'_, DiscoveryState>) -> Result<Vec<Nearby>, String> {
    let mut discovery = lock(&discovery.0);
    if discovery.is_none() {
        *discovery = Some(Discovery::start()?);
    }
    Ok(discovery.as_ref().map(Discovery::nearby).unwrap_or_default())
}

fn address(discovery: &DiscoveryState, device_id: &str) -> Result<std::net::SocketAddr, Failure> {
    lock(&discovery.0)
        .as_ref()
        .and_then(|d| d.address(device_id))
        .ok_or_else(|| Failure::Unreachable("not found on the network".into()))
}

#[tauri::command]
pub async fn sync_pair(
    db: State<'_, Db>,
    discovery: State<'_, DiscoveryState>,
    device_id: String,
    code: String,
) -> Result<String, Failure> {
    let http = Http::new(address(&discovery, &device_id)?);
    let (_, name) = client::pair(&db.0, &http, &code).await?;
    Ok(name)
}

/// The workspaces here and on the computer, with which were chosen to sync.
#[tauri::command]
pub async fn sync_workspaces(
    db: State<'_, Db>,
    discovery: State<'_, DiscoveryState>,
    device_id: String,
) -> Result<Vec<Choice>, Failure> {
    let http = Http::new(address(&discovery, &device_id)?);
    client::choices(&db.0, &http, &device_id).await
}

#[derive(serde::Deserialize)]
pub struct ScopeChoice {
    uids: Vec<String>,
    included: bool,
}

#[tauri::command]
pub async fn sync_set_scope(db: State<'_, Db>, device_id: String, choices: Vec<ScopeChoice>) -> Result<(), String> {
    let pairs: Vec<(String, bool)> = choices
        .into_iter()
        .flat_map(|choice| choice.uids.into_iter().map(move |uid| (uid, choice.included)))
        .collect();
    peers::set_scope(&lock(&db.0), &device_id, &pairs).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn sync_now(
    app: AppHandle,
    db: State<'_, Db>,
    media: State<'_, MediaDir>,
    discovery: State<'_, DiscoveryState>,
    device_id: String,
) -> Result<Summary, Failure> {
    let http = Http::new(address(&discovery, &device_id)?);
    let summary = client::sync(&db.0, &media.0, &http, &device_id).await?;
    let _ = app.emit("pages-changed", ());
    Ok(summary)
}
