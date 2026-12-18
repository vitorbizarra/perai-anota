//! This device, and the devices it is paired with (`sync_meta`, `sync_peers`).

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::db::Result;

/// This device's id, made by the migration that added syncing.
pub fn device_id(conn: &Connection) -> Result<String> {
    Ok(conn.query_row("SELECT value FROM sync_meta WHERE key = 'device_id'", [], |row| row.get(0))?)
}

/// The name other devices show for this one: the computer's name, or the
/// phone's model.
pub fn device_name() -> String {
    #[cfg(target_os = "android")]
    {
        let model = std::process::Command::new("getprop")
            .arg("ro.product.model")
            .output()
            .ok()
            .and_then(|out| String::from_utf8(out.stdout).ok())
            .map(|name| name.trim().to_string())
            .unwrap_or_default();
        if model.is_empty() { "Android".into() } else { model }
    }
    #[cfg(not(target_os = "android"))]
    {
        std::env::var("COMPUTERNAME")
            .or_else(|_| std::env::var("HOSTNAME"))
            .ok()
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| "Computer".into())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Peer {
    pub device_id: String,
    pub name: String,
    /// When the last sync with it ended, in ms.
    pub last_sync: Option<i64>,
}

pub fn list(conn: &Connection) -> Result<Vec<Peer>> {
    let mut stmt = conn.prepare("SELECT device_id, name, last_sync FROM sync_peers ORDER BY name")?;
    let rows = stmt.query_map([], |row| {
        Ok(Peer { device_id: row.get(0)?, name: row.get(1)?, last_sync: row.get(2)? })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

pub fn key(conn: &Connection, device_id: &str) -> Result<Option<Vec<u8>>> {
    Ok(conn
        .query_row("SELECT key FROM sync_peers WHERE device_id = ?1", [device_id], |row| row.get(0))
        .optional()?)
}

/// Keeps a newly paired device, or the new key of one paired again.
pub fn add(conn: &Connection, device_id: &str, name: &str, key: &[u8]) -> Result<()> {
    conn.execute(
        "INSERT INTO sync_peers (device_id, name, key) VALUES (?1, ?2, ?3)
         ON CONFLICT (device_id) DO UPDATE SET name = excluded.name, key = excluded.key",
        params![device_id, name, key],
    )?;
    Ok(())
}

pub fn remove(conn: &Connection, device_id: &str) -> Result<()> {
    conn.execute("DELETE FROM sync_peers WHERE device_id = ?1", [device_id])?;
    Ok(())
}

/// Notes a sync with the device just ended, and the name it goes by now.
pub fn synced(conn: &Connection, device_id: &str, name: &str, at: i64) -> Result<()> {
    conn.execute(
        "UPDATE sync_peers SET last_sync = ?2, name = ?3 WHERE device_id = ?1",
        params![device_id, at, name],
    )?;
    Ok(())
}
