//! Automatic updates through Tauri's updater plugin. The app goes online only
//! when the frontend asks for a check, which the user turns on or off in
//! Settings › About. Updates are published as `latest.json` on the GitHub
//! release (see `.github/workflows/release.yml`) and signed with the app's own
//! key, whose public half is in tauri.conf.json.
//!
//! The plugin knows how the app was installed (NSIS, MSI, .deb, .rpm, AppImage
//! or .app) and downloads the same kind of package.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::commands::Db;
use crate::db::backup;

/// Folder in the app data folder that keeps the database copies made before
/// each update.
pub const BACKUPS_DIR: &str = "backups";
/// How many of those copies are kept; older ones are removed.
const KEPT_BACKUPS: usize = 3;
const BACKUP_PREFIX: &str = "before-update-";

/// The update found by the last check, kept for `install_update`.
#[derive(Default)]
pub struct PendingUpdate(Mutex<Option<Update>>);

/// Mirrors `UpdateInfo` in `src/api/updates.ts`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    current_version: String,
    /// Publication date, as RFC 3339.
    date: Option<String>,
    /// The release notes, in Markdown.
    notes: Option<String>,
    /// True when installing asks for an administrator password (.deb and .rpm).
    needs_admin: bool,
}

/// Download progress sent to the frontend while an update downloads.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "event")]
pub enum InstallProgress {
    Downloading { downloaded: u64, total: Option<u64> },
    BackingUp,
    Installing,
}

fn update_error(error: impl std::fmt::Display) -> String {
    format!("update error: {error}")
}

/// Looks for a newer version. `None` when the app is up to date.
#[tauri::command]
pub async fn check_for_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, String> {
    let update = app
        .updater()
        .map_err(update_error)?
        .check()
        .await
        .map_err(update_error)?;
    let info = update.as_ref().map(|update| UpdateInfo {
        version: update.version.clone(),
        current_version: update.current_version.clone(),
        // As written in latest.json, which uses RFC 3339.
        date: update.raw_json["pub_date"].as_str().map(str::to_owned),
        notes: update.body.clone(),
        needs_admin: needs_admin(),
    });
    *pending
        .0
        .lock()
        .map_err(|_| update_error("lock poisoned"))? = update;
    Ok(info)
}

/// Downloads the update found by the last check, copies the database to the
/// backups folder, installs the update and restarts the app. On Windows the
/// installer closes the app itself.
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
    db: State<'_, Db>,
    on_progress: Channel<InstallProgress>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|_| update_error("lock poisoned"))?
        .clone()
        .ok_or_else(|| update_error("no update to install"))?;

    let mut downloaded: u64 = 0;
    let mut last_sent: u64 = 0;
    let bytes = update
        .download(
            |chunk, total| {
                downloaded += chunk as u64;
                // About every 1% (or 256 KiB when the size is unknown).
                let step = total.map_or(256 * 1024, |total| (total / 100).max(1));
                if downloaded - last_sent >= step || Some(downloaded) == total {
                    last_sent = downloaded;
                    let _ = on_progress.send(InstallProgress::Downloading { downloaded, total });
                }
            },
            || {},
        )
        .await
        .map_err(update_error)?;

    // A new version may migrate the database, and an older one cannot open it
    // afterwards: keep a copy from just before the update.
    let _ = on_progress.send(InstallProgress::BackingUp);
    let backups = app
        .path()
        .data_dir()
        .map_err(update_error)?
        .join(crate::app_paths::DATA_FOLDER)
        .join(BACKUPS_DIR);
    {
        let conn = db.0.lock().map_err(|_| update_error("lock poisoned"))?;
        backup_before_update(&conn, &backups, &update.current_version)?;
    }

    let _ = on_progress.send(InstallProgress::Installing);
    update.install(bytes).map_err(update_error)?;
    app.restart();
}

/// Writes `before-update-<version>-<date>.db` and keeps only the newest copies.
fn backup_before_update(
    conn: &rusqlite::Connection,
    dir: &Path,
    current_version: &str,
) -> Result<PathBuf, String> {
    fs::create_dir_all(dir).map_err(|e| format!("file error: {e}"))?;
    let date = backup::local_date(conn).map_err(|e| e.to_string())?;
    let path = dir.join(format!("{BACKUP_PREFIX}{current_version}-{date}.db"));
    backup::backup_to(conn, &path).map_err(|e| e.to_string())?;
    prune_backups(dir, KEPT_BACKUPS);
    Ok(path)
}

/// Removes all but the `keep` most recently written pre-update copies.
fn prune_backups(dir: &Path, keep: usize) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut backups: Vec<_> = entries
        .flatten()
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            name.starts_with(BACKUP_PREFIX) && name.ends_with(".db")
        })
        .filter_map(|entry| {
            let modified = entry.metadata().and_then(|m| m.modified()).ok()?;
            Some((modified, entry.path()))
        })
        .collect();
    backups.sort_by_key(|(modified, _)| std::cmp::Reverse(*modified));
    for (_, path) in backups.into_iter().skip(keep) {
        let _ = fs::remove_file(path);
    }
}

/// .deb and .rpm updates run the system package manager, which asks for an
/// administrator password.
fn needs_admin() -> bool {
    use tauri::utils::config::BundleType;
    matches!(
        tauri::utils::platform::bundle_type(),
        Some(BundleType::Deb | BundleType::Rpm)
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open;

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("perai-anota-updater-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn backup_before_update_writes_a_copy() {
        let dir = temp_dir("copy");
        let conn = open(&dir.join("notes.db")).unwrap();
        let path = backup_before_update(&conn, &dir.join(BACKUPS_DIR), "0.1.3").unwrap();
        assert!(path.exists());
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.starts_with("before-update-0.1.3-"), "{name}");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn prune_keeps_the_newest_copies_and_other_files() {
        let dir = temp_dir("prune");
        for i in 0..5 {
            fs::write(
                dir.join(format!("{BACKUP_PREFIX}0.1.{i}-2026-01-01.db")),
                b"x",
            )
            .unwrap();
            // Distinct modification times.
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        fs::write(dir.join("my-own-backup.db"), b"x").unwrap();
        prune_backups(&dir, 3);
        let mut names: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        assert_eq!(
            names,
            [
                "before-update-0.1.2-2026-01-01.db",
                "before-update-0.1.3-2026-01-01.db",
                "before-update-0.1.4-2026-01-01.db",
                "my-own-backup.db",
            ]
        );
        let _ = fs::remove_dir_all(&dir);
    }
}
