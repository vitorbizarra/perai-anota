//! Where the app keeps its data, computed without the Tauri runtime so the MCP
//! server (`perai-anota --mcp`) opens the same database as the app.

use std::env;
use std::path::PathBuf;

/// Must match `identifier` in tauri.conf.json (checked by a test): Tauri uses
/// it to name the app data folder.
pub const APP_IDENTIFIER: &str = "io.github.vitorbizarra.perai-anota";

pub const DATABASE_FILE: &str = "notes.db";

/// The platform data folder Tauri uses as the base of `app_data_dir`.
fn data_dir() -> Option<PathBuf> {
    let non_empty = |name: &str| {
        env::var_os(name)
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
    };
    if cfg!(target_os = "windows") {
        non_empty("APPDATA")
    } else if cfg!(target_os = "macos") {
        non_empty("HOME").map(|home| home.join("Library").join("Application Support"))
    } else {
        non_empty("XDG_DATA_HOME")
            .or_else(|| non_empty("HOME").map(|home| home.join(".local").join("share")))
    }
}

/// Path of the app's database file, as the app itself would open it.
pub fn default_database_path() -> Option<PathBuf> {
    data_dir().map(|dir| dir.join(APP_IDENTIFIER).join(DATABASE_FILE))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifier_matches_tauri_config() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["identifier"], APP_IDENTIFIER);
    }

    #[test]
    fn database_path_ends_with_identifier_and_file() {
        let path = default_database_path().expect("data folder available in tests");
        assert!(path.ends_with(PathBuf::from(APP_IDENTIFIER).join(DATABASE_FILE)));
    }
}
