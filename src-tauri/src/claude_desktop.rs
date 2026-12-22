//! Connects the MCP server to Claude Desktop by editing its configuration
//! file, so nobody has to paste JSON by hand. Only this app's entry changes:
//! everything else in the file stays, and the file as it was is kept next to
//! it. A file that cannot be understood is never touched.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::{env, fs, io};

use serde::Serialize;
use serde_json::{Map, Value, json};

use crate::app_paths;

/// The server's name in the file. Debug builds keep their own entry, so
/// developing never replaces the installed app's.
pub(crate) const SERVER_NAME: &str = if cfg!(debug_assertions) {
    "perai-anota-dev"
} else {
    "perai-anota"
};
pub(crate) const SERVER_ARG: &str = "--mcp";
const CONFIG_FILE: &str = "claude_desktop_config.json";
const BACKUP_FILE: &str = "claude_desktop_config.perai-backup.json";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    /// No Claude Desktop folder: not installed, or never opened.
    NotFound,
    Disconnected,
    /// Connected to another executable (the app moved), or only in part.
    Outdated,
    Connected,
    /// A configuration file is not valid JSON, or not in the expected shape.
    Invalid,
}

// --- Where the configuration is ---------------------------------------------

/// The configuration folders that exist. On Windows there may be two: the
/// Store-style (MSIX) package can keep a private copy of the roaming folder
/// and then ignores the usual one, so both are kept up to date.
fn config_dirs() -> Vec<PathBuf> {
    let var = |name: &str| {
        env::var_os(name)
            .filter(|v: &OsString| !v.is_empty())
            .map(PathBuf::from)
    };
    let mut dirs = Vec::new();
    if cfg!(target_os = "windows") {
        dirs.extend(var("APPDATA").map(|dir| dir.join("Claude")));
        if let Some(local) = var("LOCALAPPDATA") {
            dirs.extend(packaged_dirs(&local.join("Packages")));
        }
    } else if cfg!(target_os = "macos") {
        dirs.extend(var("HOME").map(|home| {
            home.join("Library")
                .join("Application Support")
                .join("Claude")
        }));
    } else {
        dirs.extend(
            var("XDG_CONFIG_HOME")
                .or_else(|| var("HOME").map(|home| home.join(".config")))
                .map(|dir| dir.join("Claude")),
        );
    }
    dirs.retain(|dir| dir.is_dir());
    dirs
}

/// Claude's private roaming folders inside the Windows `Packages` folder.
fn packaged_dirs(packages: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(packages) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter(|entry| entry.file_name().to_string_lossy().starts_with("Claude_"))
        .map(|entry| {
            entry
                .path()
                .join("LocalCache")
                .join("Roaming")
                .join("Claude")
        })
        .collect()
}

// --- Reading and changing one file -------------------------------------------

fn invalid() -> String {
    "invalid claude config".to_string()
}

fn file_error(error: io::Error) -> String {
    format!("file error: {error}")
}

/// The configuration in `dir`; empty when there is no file yet.
fn read(dir: &Path) -> Result<Map<String, Value>, String> {
    let bytes = match fs::read(dir.join(CONFIG_FILE)) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Map::new()),
        Err(e) => return Err(file_error(e)),
    };
    let text = String::from_utf8(bytes).map_err(|_| invalid())?;
    // Some Windows editors start the file with a byte order mark.
    let text = text.trim_start_matches('\u{feff}').trim();
    if text.is_empty() {
        return Ok(Map::new());
    }
    let config: Map<String, Value> = serde_json::from_str(text).map_err(|_| invalid())?;
    match config.get("mcpServers") {
        None | Some(Value::Object(_)) => Ok(config),
        Some(_) => Err(invalid()),
    }
}

fn runs_server(entry: &Value) -> bool {
    entry["args"]
        .as_array()
        .is_some_and(|args| args.iter().any(|arg| arg == SERVER_ARG))
}

fn status_of(config: &Map<String, Value>, executable: &str) -> Status {
    match config.get("mcpServers").and_then(|s| s.get(SERVER_NAME)) {
        None => Status::Disconnected,
        Some(entry) if entry["command"] == executable && runs_server(entry) => Status::Connected,
        Some(_) => Status::Outdated,
    }
}

/// Adds the entry, or points the one there to `executable`, keeping what the
/// user added to it (`env`, `--db`).
fn add_server(config: &mut Map<String, Value>, executable: &str) {
    let servers = config.entry("mcpServers").or_insert_with(|| json!({}));
    let entry = &mut servers[SERVER_NAME];
    if !entry.is_object() {
        *entry = json!({});
    }
    entry["command"] = json!(executable);
    if !runs_server(entry) {
        entry["args"] = json!([SERVER_ARG]);
    }
}

fn remove_server(config: &mut Map<String, Value>) {
    if let Some(Value::Object(servers)) = config.get_mut("mcpServers") {
        // Not `remove`, which would move the last server into its place.
        servers.shift_remove(SERVER_NAME);
    }
}

/// Replaces the file in one step, after copying the current one to the backup.
fn write(dir: &Path, config: &Map<String, Value>) -> io::Result<()> {
    let mut path = dir.join(CONFIG_FILE);
    let mut text = serde_json::to_string_pretty(config)?;
    text.push('\n');
    let exists = path.exists();
    if exists {
        // Follow a link, so it is its target that changes.
        path = path.canonicalize()?;
        fs::copy(&path, dir.join(BACKUP_FILE))?;
    }
    let temporary = path.with_extension("perai-tmp");
    let written = fs::write(&temporary, text)
        .and_then(|()| {
            // The file may hold other servers' keys: stay as private as it was.
            if exists {
                fs::set_permissions(&temporary, fs::metadata(&path)?.permissions())?;
            }
            Ok(())
        })
        .and_then(|()| fs::rename(&temporary, &path));
    if written.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    written
}

// --- All the files -----------------------------------------------------------

fn status_in(dirs: &[PathBuf], executable: &str) -> Result<Status, String> {
    let mut all: Option<Status> = None;
    for dir in dirs {
        let status = match read(dir) {
            Ok(config) => status_of(&config, executable),
            Err(e) if e == invalid() => return Ok(Status::Invalid),
            Err(e) => return Err(e),
        };
        all = Some(match all {
            Some(previous) if previous != status => Status::Outdated,
            _ => status,
        });
    }
    Ok(all.unwrap_or(Status::NotFound))
}

fn change_in(dirs: &[PathBuf], change: impl Fn(&mut Map<String, Value>)) -> Result<(), String> {
    if dirs.is_empty() {
        return Err("claude desktop not found".to_string());
    }
    // Read them all first, so a file with a problem stops before any change.
    let configs = dirs
        .iter()
        .map(|dir| read(dir))
        .collect::<Result<Vec<_>, _>>()?;
    for (dir, before) in dirs.iter().zip(configs) {
        let mut after = before.clone();
        change(&mut after);
        if after != before {
            write(dir, &after).map_err(file_error)?;
        }
    }
    Ok(())
}

fn executable() -> Result<String, String> {
    app_paths::executable_path()
        .map(|path| path.to_string_lossy().into_owned())
        .ok_or_else(|| "file error: executable not found".to_string())
}

#[tauri::command]
pub async fn claude_desktop_status() -> Result<Status, String> {
    status_in(&config_dirs(), &executable()?)
}

/// Adds the MCP server to Claude Desktop and returns the status read back.
#[tauri::command]
pub async fn connect_claude_desktop() -> Result<Status, String> {
    let (dirs, executable) = (config_dirs(), executable()?);
    change_in(&dirs, |config| add_server(config, &executable))?;
    status_in(&dirs, &executable)
}

#[tauri::command]
pub async fn disconnect_claude_desktop() -> Result<Status, String> {
    let dirs = config_dirs();
    change_in(&dirs, remove_server)?;
    status_in(&dirs, &executable()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXE: &str = r"C:\Apps\perai-anota.exe";

    /// A folder of its own for each test, removed at the end.
    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let dir = env::temp_dir().join(format!("perai-claude-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        fn with(name: &str, config: &str) -> Self {
            let folder = Self::new(name);
            fs::write(folder.0.join(CONFIG_FILE), config).unwrap();
            folder
        }

        fn text(&self) -> String {
            fs::read_to_string(self.0.join(CONFIG_FILE)).unwrap()
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn connect(dirs: &[PathBuf]) -> Result<(), String> {
        change_in(dirs, |config| add_server(config, EXE))
    }

    #[test]
    fn creates_the_file_when_there_is_none() {
        let folder = Folder::new("new");
        let dirs = [folder.0.clone()];
        assert_eq!(status_in(&dirs, EXE), Ok(Status::Disconnected));
        connect(&dirs).unwrap();
        assert_eq!(status_in(&dirs, EXE), Ok(Status::Connected));
        assert!(!folder.0.join(BACKUP_FILE).exists());
    }

    #[test]
    fn keeps_everything_else_in_order_and_a_backup() {
        let original = "\u{feff}{\"z\": 1, \"mcpServers\": {\"other\": {\"command\": \"x\"}, \"another\": {}}, \"a\": [true]}";
        let folder = Folder::with("keep", original);
        let dirs = [folder.0.clone()];
        connect(&dirs).unwrap();
        let text = folder.text();
        let at = |key: &str| text.find(key).unwrap();
        assert!(at("\"z\"") < at("\"other\"") && at("\"other\"") < at("\"another\""));
        assert!(at("\"another\"") < at(SERVER_NAME) && at(SERVER_NAME) < at("\"a\""));
        assert_eq!(
            fs::read_to_string(folder.0.join(BACKUP_FILE)).unwrap(),
            original
        );

        change_in(&dirs, remove_server).unwrap();
        let before: Value = serde_json::from_str(original.trim_start_matches('\u{feff}')).unwrap();
        let after: Value = serde_json::from_str(&folder.text()).unwrap();
        assert_eq!(after, before);
    }

    #[test]
    fn a_moved_app_is_outdated_and_reconnecting_keeps_the_options() {
        let config = json!({ "mcpServers": { SERVER_NAME: {
            "command": "old.exe", "args": ["--mcp", "--db", "x.db"], "env": { "A": "1" }
        } } });
        let folder = Folder::with("moved", &config.to_string());
        let dirs = [folder.0.clone()];
        assert_eq!(status_in(&dirs, EXE), Ok(Status::Outdated));
        connect(&dirs).unwrap();
        assert_eq!(status_in(&dirs, EXE), Ok(Status::Connected));
        let after: Value = serde_json::from_str(&folder.text()).unwrap();
        let entry = &after["mcpServers"][SERVER_NAME];
        assert_eq!(entry["args"], json!(["--mcp", "--db", "x.db"]));
        assert_eq!(entry["env"]["A"], "1");
    }

    #[test]
    fn a_broken_file_stops_every_change() {
        for (name, broken) in [
            ("broken", "{ \"mcpServers\": {"),
            ("shape", "{ \"mcpServers\": [] }"),
            ("list", "[]"),
        ] {
            let good = Folder::with(&format!("{name}-good"), "{}");
            let bad = Folder::with(name, broken);
            let dirs = [good.0.clone(), bad.0.clone()];
            assert_eq!(status_in(&dirs, EXE), Ok(Status::Invalid));
            assert_eq!(connect(&dirs), Err(invalid()));
            assert_eq!(good.text(), "{}");
            assert_eq!(bad.text(), broken);
        }
    }

    #[test]
    fn connects_every_folder() {
        let (one, two) = (Folder::new("one"), Folder::new("two"));
        connect(std::slice::from_ref(&one.0)).unwrap();
        let dirs = [one.0.clone(), two.0.clone()];
        assert_eq!(status_in(&dirs, EXE), Ok(Status::Outdated));
        connect(&dirs).unwrap();
        assert_eq!(status_in(&dirs, EXE), Ok(Status::Connected));
    }

    #[test]
    fn without_claude_there_is_nothing_to_connect() {
        assert_eq!(status_in(&[], EXE), Ok(Status::NotFound));
        assert!(connect(&[]).is_err());
    }

    #[test]
    fn finds_the_packaged_folder() {
        let packages = Folder::new("packages");
        fs::create_dir_all(packages.0.join("Claude_abc")).unwrap();
        fs::create_dir_all(packages.0.join("Other_abc")).unwrap();
        let found = packaged_dirs(&packages.0);
        assert_eq!(found.len(), 1);
        assert!(found[0].ends_with("Claude_abc/LocalCache/Roaming/Claude"));
    }
}
