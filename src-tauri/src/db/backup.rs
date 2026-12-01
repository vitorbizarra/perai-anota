use std::fs;
use std::path::Path;

use rusqlite::Connection;

use super::{Error, Result};

/// Writes a consistent, compacted copy of the database to `dest` using
/// `VACUUM INTO`. The copy is written next to `dest` first and then moved into
/// place, so an existing file at `dest` survives a failed backup.
pub fn backup_to(conn: &Connection, dest: &Path) -> Result<()> {
    if targets_database_files(conn, dest) {
        return Err(Error::BackupTargetIsDatabase);
    }
    let tmp = dest.with_file_name(format!(
        "{}.tmp",
        dest.file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| "backup".into())
    ));
    remove_if_exists(&tmp)?;
    let tmp_str = tmp.to_str().ok_or(Error::InvalidPath)?;
    if let Err(e) = conn.execute("VACUUM INTO ?1", [tmp_str]) {
        let _ = fs::remove_file(&tmp);
        return Err(e.into());
    }
    fs::rename(&tmp, dest).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        Error::Io(e)
    })
}

/// True when `dest` is the open database file or one of its WAL companions.
fn targets_database_files(conn: &Connection, dest: &Path) -> bool {
    let Some(db_path) = conn.path().filter(|p| !p.is_empty()) else {
        return false;
    };
    let Ok(dest) = dest.canonicalize() else {
        return false; // A file that does not exist yet cannot be the database.
    };
    ["", "-wal", "-shm"].iter().any(|suffix| {
        Path::new(&format!("{db_path}{suffix}"))
            .canonicalize()
            .is_ok_and(|p| p == dest)
    })
}

fn remove_if_exists(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(Error::Io(e)),
    }
}

/// Today's date as `YYYY-MM-DD` in local time, for default file names.
pub fn local_date(conn: &Connection) -> Result<String> {
    Ok(conn.query_row(
        "SELECT strftime('%Y-%m-%d', 'now', 'localtime')",
        [],
        |row| row.get(0),
    )?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::pages::{create_page, list_pages, save_page};
    use crate::db::search::search_pages;
    use crate::db::{open, open_in_memory};

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("perai-anota-backup-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn backup_contains_pages_and_search_index() {
        let dir = temp_dir("contents");
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Receitas").unwrap();
        save_page(&mut conn, page.id, "Receitas", "[]", "bolo de cenoura").unwrap();

        let dest = dir.join("backup.db");
        backup_to(&conn, &dest).unwrap();

        let restored = open(&dest).unwrap();
        assert_eq!(list_pages(&restored, 1).unwrap().len(), 1);
        assert_eq!(search_pages(&restored, 1, "cenoura").unwrap().len(), 1);
        drop(restored);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn backup_replaces_existing_file() {
        let dir = temp_dir("replace");
        let dest = dir.join("backup.db");
        fs::write(&dest, b"old contents").unwrap();
        let mut conn = open_in_memory().unwrap();
        create_page(&mut conn, 1, None, "Nova").unwrap();

        backup_to(&conn, &dest).unwrap();

        let restored = open(&dest).unwrap();
        assert_eq!(list_pages(&restored, 1).unwrap()[0].title, "Nova");
        assert!(!dir.join("backup.db.tmp").exists());
        drop(restored);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn backup_refuses_to_overwrite_the_open_database() {
        let dir = temp_dir("self");
        let db_path = dir.join("notes.db");
        let mut conn = open(&db_path).unwrap();
        create_page(&mut conn, 1, None, "Keep me").unwrap();

        assert!(matches!(
            backup_to(&conn, &db_path),
            Err(Error::BackupTargetIsDatabase)
        ));
        assert_eq!(list_pages(&conn, 1).unwrap()[0].title, "Keep me");
        drop(conn);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn local_date_is_iso_formatted() {
        let conn = open_in_memory().unwrap();
        let date = local_date(&conn).unwrap();
        assert_eq!(date.len(), 10);
        assert_eq!(&date[4..5], "-");
        assert_eq!(&date[7..8], "-");
    }
}
