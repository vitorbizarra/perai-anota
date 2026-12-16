//! Where the app keeps its data, computed without the Tauri runtime so the MCP
//! server (`perai-anota --mcp`) opens the same database as the app.

use std::env;
use std::path::{Path, PathBuf};

/// Must match `identifier` in tauri.conf.json (checked by a test): Tauri uses
/// it to name the app data folder.
pub const APP_IDENTIFIER: &str = "io.github.vitorbizarra.perai-anota";

/// Name of the folder holding the database, media and update backups, inside
/// the platform data folder. Debug builds (`tauri dev`, `cargo build`) keep
/// their own, so developing never touches, or migrates, the installed app’s
/// notes. Release builds use the identifier, as Tauri’s `app_data_dir` does.
pub const DATA_FOLDER: &str = if cfg!(debug_assertions) {
    "io.github.vitorbizarra.perai-anota.dev"
} else {
    APP_IDENTIFIER
};

pub const DATABASE_FILE: &str = "notes.db";

/// The platform data folder Tauri uses as the base of `app_data_dir`; the
/// same as `PathResolver::data_dir`.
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
    data_dir().map(|dir| dir.join(DATA_FOLDER).join(DATABASE_FILE))
}

/// The file to run to start this app again, which AI assistants keep in their
/// settings. An AppImage runs from a folder mounted only while it is open, so
/// there it is the `.AppImage` file itself.
pub fn executable_path() -> Option<PathBuf> {
    let running = env::current_exe().ok()?;
    let var = |name: &str| env::var_os(name).map(PathBuf::from);
    Some(outside_app_image(running, var("APPIMAGE"), var("APPDIR")))
}

/// `image` when `running` is inside its mounted folder. The variables alone
/// are not enough: an app started from another AppImage inherits them.
fn outside_app_image(
    running: PathBuf,
    image: Option<PathBuf>,
    mounted: Option<PathBuf>,
) -> PathBuf {
    match (image, mounted) {
        (Some(image), Some(mounted))
            if mounted != Path::new("") && running.starts_with(&mounted) =>
        {
            image
        }
        _ => running,
    }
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
    fn database_path_ends_with_data_folder_and_file() {
        let path = default_database_path().expect("data folder available in tests");
        assert!(path.ends_with(PathBuf::from(DATA_FOLDER).join(DATABASE_FILE)));
    }

    #[test]
    fn an_app_image_is_started_by_its_own_file() {
        let path = |p: &str| Some(PathBuf::from(p));
        let running = PathBuf::from("/tmp/.mount_perai/usr/bin/perai-anota");
        let image = "/home/ana/Perai.AppImage";
        assert_eq!(
            outside_app_image(running.clone(), path(image), path("/tmp/.mount_perai")),
            PathBuf::from(image)
        );
        // Inherited from another AppImage, or not one at all.
        assert_eq!(
            outside_app_image(running.clone(), path(image), path("/tmp/.mount_other")),
            running
        );
        assert_eq!(outside_app_image(running.clone(), None, None), running);
    }

    #[test]
    fn only_release_builds_use_the_installed_app_folder() {
        assert_eq!(DATA_FOLDER == APP_IDENTIFIER, !cfg!(debug_assertions));
    }
}
