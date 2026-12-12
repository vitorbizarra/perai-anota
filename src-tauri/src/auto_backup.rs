//! Scheduled backups: a copy of the database, with its media, written to a
//! folder the user chose (such as one synced by OneDrive or Google Drive)
//! every hour, day or week while the app is open. Only the newest copies are
//! kept there.
//!
//! The settings live in `auto-backup.json` next to the database, not in it:
//! the folder belongs to this computer, and a restored backup must not bring
//! another computer's folder along.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::db::backup;
use crate::media;

pub const CONFIG_FILE: &str = "auto-backup.json";

/// Names of scheduled copies start with this, so copies made by hand in the
/// same folder are never pruned.
pub const FILE_PREFIX: &str = "perai-anota-auto-backup-";

/// How often the scheduler looks at the clock.
pub const CHECK_INTERVAL: Duration = Duration::from_secs(60);

/// After a failed backup (the folder's drive unplugged, say), wait this long
/// before trying again.
const RETRY_SECS: i64 = 30 * 60;

pub const MIN_KEEP: u32 = 1;
pub const MAX_KEEP: u32 = 100;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Frequency {
    Hourly,
    #[default]
    Daily,
    Weekly,
}

impl Frequency {
    fn seconds(self) -> i64 {
        match self {
            Frequency::Hourly => 60 * 60,
            Frequency::Daily => 24 * 60 * 60,
            Frequency::Weekly => 7 * 24 * 60 * 60,
        }
    }
}

/// The settings and the outcome of the last run, as the settings dialog shows
/// them. Times are Unix seconds.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct AutoBackup {
    pub enabled: bool,
    pub folder: Option<String>,
    pub frequency: Frequency,
    /// How many scheduled copies stay in the folder.
    pub keep: u32,
    pub last_backup_at: Option<i64>,
    pub last_backup_path: Option<String>,
    pub last_attempt_at: Option<i64>,
    /// Why the last attempt failed; cleared by a successful one.
    pub last_error: Option<String>,
}

impl Default for AutoBackup {
    fn default() -> Self {
        AutoBackup {
            enabled: false,
            folder: None,
            frequency: Frequency::default(),
            keep: 10,
            last_backup_at: None,
            last_backup_path: None,
            last_attempt_at: None,
            last_error: None,
        }
    }
}

impl AutoBackup {
    /// Whether a backup should run at `now`.
    pub fn is_due(&self, now: i64) -> bool {
        if !self.enabled || self.folder.is_none() {
            return false;
        }
        // A time in the future means the clock was turned back: start over.
        let elapsed =
            |time: Option<i64>| time.map_or(i64::MAX, |t| if t > now { i64::MAX } else { now - t });
        elapsed(self.last_backup_at) >= self.frequency.seconds()
            && elapsed(self.last_attempt_at) >= RETRY_SECS.min(self.frequency.seconds())
    }
}

/// The settings file and its contents, shared by the commands and the
/// scheduler.
pub struct State {
    path: PathBuf,
    config: Mutex<AutoBackup>,
}

impl State {
    /// Reads `auto-backup.json` in `data_dir`. A missing or unreadable file
    /// means scheduled backups are off.
    pub fn load(data_dir: &Path) -> State {
        let path = data_dir.join(CONFIG_FILE);
        let config = fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        State {
            path,
            config: Mutex::new(config),
        }
    }

    pub fn get(&self) -> AutoBackup {
        self.config.lock().map(|c| c.clone()).unwrap_or_default()
    }

    /// Changes the settings with `change` and saves them.
    pub fn update(&self, change: impl FnOnce(&mut AutoBackup)) -> Result<AutoBackup, String> {
        let mut config = self
            .config
            .lock()
            .map_err(|_| "file error: settings lock poisoned".to_string())?;
        let mut next = config.clone();
        change(&mut next);
        next.keep = next.keep.clamp(MIN_KEEP, MAX_KEEP);
        save(&self.path, &next).map_err(|e| format!("file error: {e}"))?;
        *config = next.clone();
        Ok(next)
    }
}

/// Writes the settings next to their final place first, so a crash never
/// leaves half a file.
fn save(path: &Path, config: &AutoBackup) -> std::io::Result<()> {
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(config).map_err(std::io::Error::other)?;
    fs::write(&tmp, text)?;
    fs::rename(&tmp, path)
}

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64)
}

/// Writes a copy of the database and of the media its pages use into
/// `folder`, then removes all but the `keep` newest scheduled copies.
/// Returns the new copy's path.
pub fn run(
    conn: &Connection,
    media_dir: &Path,
    folder: &Path,
    keep: u32,
) -> Result<PathBuf, String> {
    // Never create the folder: if a synced drive is missing, writing to a new
    // empty folder in its place would only hide the problem.
    if !folder.is_dir() {
        return Err(format!(
            "file error: folder not found: {}",
            folder.display()
        ));
    }
    let stamp: String = conn
        .query_row(
            "SELECT strftime('%Y-%m-%d-%H%M%S', 'now', 'localtime')",
            [],
            |row| row.get(0),
        )
        .map_err(|e| format!("database error: {e}"))?;
    let path = folder.join(format!("{FILE_PREFIX}{stamp}.db"));
    backup::backup_to(conn, &path).map_err(|e| e.to_string())?;
    media::copy_referenced(conn, media_dir, &media_dir_of(&path))
        .map_err(|e| format!("file error: {e}"))?;
    prune(folder, keep);
    Ok(path)
}

/// `perai-anota-auto-backup-2026-12-12-090000.db` keeps its media in
/// `perai-anota-auto-backup-2026-12-12-090000-media`.
fn media_dir_of(backup: &Path) -> PathBuf {
    let stem = backup
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    backup.with_file_name(format!("{stem}-{}", media::MEDIA_DIR))
}

/// Removes all but the `keep` newest scheduled copies, with their media. The
/// time stamp in the names sorts them, whatever the files' dates say after a
/// sync service copied them around.
fn prune(folder: &Path, keep: u32) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    let mut copies: Vec<PathBuf> = entries
        .flatten()
        .filter(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            name.starts_with(FILE_PREFIX) && name.ends_with(".db")
        })
        .map(|entry| entry.path())
        .collect();
    copies.sort_unstable_by(|a, b| b.file_name().cmp(&a.file_name()));
    for path in copies.into_iter().skip(keep.max(MIN_KEEP) as usize) {
        let _ = fs::remove_file(&path);
        let _ = fs::remove_dir_all(media_dir_of(&path));
    }
}

/// Runs a backup now and records how it went. `Err` carries the error that
/// was recorded, for the caller to report.
pub fn run_and_record(
    state: &State,
    conn: &Connection,
    media_dir: &Path,
) -> Result<AutoBackup, String> {
    let config = state.get();
    let folder = config
        .folder
        .clone()
        .ok_or_else(|| "file error: no backup folder chosen".to_string())?;
    let at = now();
    let outcome = run(conn, media_dir, Path::new(&folder), config.keep);
    let error = outcome.as_ref().err().cloned();
    state.update(|c| {
        c.last_attempt_at = Some(at);
        match &outcome {
            Ok(path) => {
                c.last_backup_at = Some(at);
                c.last_backup_path = Some(path.to_string_lossy().into_owned());
                c.last_error = None;
            }
            Err(e) => c.last_error = Some(e.clone()),
        }
    })?;
    match error {
        Some(e) => Err(e),
        None => Ok(state.get()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::pages::{create_page, list_pages};

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "perai-anota-auto-backup-{name}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn enabled(frequency: Frequency) -> AutoBackup {
        AutoBackup {
            enabled: true,
            folder: Some("x".into()),
            frequency,
            ..AutoBackup::default()
        }
    }

    #[test]
    fn due_only_when_enabled_with_a_folder() {
        assert!(!AutoBackup::default().is_due(1_000_000));
        assert!(enabled(Frequency::Daily).is_due(1_000_000));
        let no_folder = AutoBackup {
            folder: None,
            ..enabled(Frequency::Daily)
        };
        assert!(!no_folder.is_due(1_000_000));
    }

    #[test]
    fn due_after_the_frequency_has_passed() {
        let now = 10_000_000;
        let mut config = enabled(Frequency::Daily);
        config.last_backup_at = Some(now - 23 * 3600);
        config.last_attempt_at = config.last_backup_at;
        assert!(!config.is_due(now));
        assert!(config.is_due(now + 3600));
    }

    #[test]
    fn failed_attempts_wait_before_retrying() {
        let now = 10_000_000;
        let mut config = enabled(Frequency::Weekly);
        config.last_attempt_at = Some(now - 60);
        assert!(!config.is_due(now));
        assert!(config.is_due(now + RETRY_SECS));
    }

    #[test]
    fn clock_turned_back_starts_over() {
        let mut config = enabled(Frequency::Weekly);
        config.last_backup_at = Some(2_000_000);
        config.last_attempt_at = Some(2_000_000);
        assert!(config.is_due(1_000_000));
    }

    #[test]
    fn run_writes_a_copy_and_keeps_the_newest() {
        let dir = temp_dir("run");
        let media_dir = dir.join("media");
        let folder = dir.join("backups");
        fs::create_dir_all(&folder).unwrap();
        for stamp in [
            "2020-01-01-000000",
            "2020-01-02-000000",
            "2020-01-03-000000",
        ] {
            fs::write(folder.join(format!("{FILE_PREFIX}{stamp}.db")), b"old").unwrap();
            fs::create_dir_all(folder.join(format!("{FILE_PREFIX}{stamp}-media"))).unwrap();
        }
        fs::write(folder.join("perai-anota-backup-2020-01-01.db"), b"by hand").unwrap();
        let mut conn = open_in_memory().unwrap();
        create_page(&mut conn, 1, None, "Receitas").unwrap();

        let path = run(&conn, &media_dir, &folder, 2).unwrap();

        let restored = crate::db::open(&path).unwrap();
        assert_eq!(list_pages(&restored, 1).unwrap()[0].title, "Receitas");
        drop(restored);
        let mut names: Vec<String> = fs::read_dir(&folder)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        names.sort();
        // Pages without files leave no media folder for the new copy.
        let new_name = path.file_name().unwrap().to_string_lossy().into_owned();
        let mut expected = vec![
            format!("{FILE_PREFIX}2020-01-03-000000-media"),
            format!("{FILE_PREFIX}2020-01-03-000000.db"),
            new_name,
            "perai-anota-backup-2020-01-01.db".to_string(),
        ];
        expected.sort();
        assert_eq!(names, expected);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn run_refuses_a_missing_folder() {
        let dir = temp_dir("missing");
        let conn = open_in_memory().unwrap();
        let missing = dir.join("not-there");
        assert!(
            run(&conn, &dir.join("media"), &missing, 3)
                .unwrap_err()
                .starts_with("file error")
        );
        assert!(!missing.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn settings_survive_a_reload() {
        let dir = temp_dir("settings");
        let state = State::load(&dir);
        assert_eq!(state.get(), AutoBackup::default());
        state
            .update(|c| {
                c.enabled = true;
                c.folder = Some("D:/Backups".into());
                c.frequency = Frequency::Weekly;
                c.keep = 1000;
            })
            .unwrap();
        let reloaded = State::load(&dir).get();
        assert!(reloaded.enabled);
        assert_eq!(reloaded.frequency, Frequency::Weekly);
        assert_eq!(reloaded.keep, MAX_KEEP);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn run_and_record_keeps_the_error() {
        let dir = temp_dir("record");
        let state = State::load(&dir);
        state
            .update(|c| {
                c.enabled = true;
                c.folder = Some(dir.join("gone").to_string_lossy().into_owned());
            })
            .unwrap();
        let conn = open_in_memory().unwrap();
        assert!(run_and_record(&state, &conn, &dir.join("media")).is_err());
        let config = state.get();
        assert!(config.last_error.is_some());
        assert!(config.last_attempt_at.is_some());
        assert!(config.last_backup_at.is_none());
        fs::remove_dir_all(&dir).unwrap();
    }
}
