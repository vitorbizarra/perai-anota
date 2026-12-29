pub mod backup;
mod error;
pub mod events;
pub mod home;
pub mod labels;
pub mod links;
pub mod pages;
pub mod privacy;
pub mod recurrence;
pub mod search;
pub mod templates;
pub mod trash;
pub mod vault;
pub mod versions;
pub mod workspaces;

use std::path::Path;
use std::time::Duration;

use rusqlite::Connection;

pub use error::{Error, Result};

/// Schema migrations, applied in order. `PRAGMA user_version` stores how many
/// of them have been applied. Never edit or reorder an existing entry.
const MIGRATIONS: &[&str] = &[
    include_str!("../../migrations/0001_init.sql"),
    include_str!("../../migrations/0002_workspaces.sql"),
    include_str!("../../migrations/0003_trash.sql"),
    include_str!("../../migrations/0004_workspace_appearance.sql"),
    include_str!("../../migrations/0005_page_full_width.sql"),
    include_str!("../../migrations/0006_page_cover.sql"),
    include_str!("../../migrations/0007_workspace_favorite.sql"),
    include_str!("../../migrations/0008_events.sql"),
    include_str!("../../migrations/0009_workspace_theme.sql"),
    include_str!("../../migrations/0010_event_recurrence.sql"),
    include_str!("../../migrations/0011_page_favorite.sql"),
    include_str!("../../migrations/0012_home_layout.sql"),
    include_str!("../../migrations/0013_page_activity.sql"),
    include_str!("../../migrations/0014_labels.sql"),
    include_str!("../../migrations/0015_label_carried.sql"),
    include_str!("../../migrations/0016_event_reminder.sql"),
    include_str!("../../migrations/0017_page_links.sql"),
    include_str!("../../migrations/0018_page_versions.sql"),
    include_str!("../../migrations/0019_privacy.sql"),
    include_str!("../../migrations/0020_page_templates.sql"),
    include_str!("../../migrations/0021_workspace_trash.sql"),
];

/// Opens (or creates) the database file and brings the schema up to date.
pub fn open(path: &Path) -> Result<Connection> {
    let mut conn = Connection::open(path)?;
    // The app and the MCP server may write at the same time: wait for locks.
    conn.busy_timeout(Duration::from_secs(5))?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    configure(&mut conn)?;
    Ok(conn)
}

/// Opens a fresh in-memory database with the full schema.
#[cfg(test)]
pub(crate) fn open_in_memory() -> Result<Connection> {
    let mut conn = Connection::open_in_memory()?;
    configure(&mut conn)?;
    Ok(conn)
}

fn configure(conn: &mut Connection) -> Result<()> {
    // Migrations run with foreign keys off, as SQLite requires for rebuilding
    // tables; each one is checked with `foreign_key_check` before committing.
    conn.pragma_update(None, "foreign_keys", "OFF")?;
    migrate(conn)?;
    conn.pragma_update(None, "foreign_keys", "ON")?;
    // Deleted text is overwritten, not only forgotten.
    conn.pragma_update(None, "secure_delete", "ON")?;
    // Locked until the app attaches its own vault; the MCP server never does.
    vault::attach(conn)?;
    Ok(())
}

fn migrate(conn: &mut Connection) -> Result<()> {
    let applied: i64 = conn.pragma_query_value(None, "user_version", |row| row.get(0))?;
    let latest = MIGRATIONS.len() as i64;
    if applied > latest {
        return Err(Error::UnsupportedSchemaVersion(applied));
    }
    for (index, sql) in MIGRATIONS.iter().enumerate().skip(applied as usize) {
        // Take the write lock first and re-check, in case another process
        // (the app or the MCP server) ran this migration meanwhile.
        let tx = conn.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let current: i64 = tx.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if current > index as i64 {
            continue;
        }
        tx.execute_batch(sql)?;
        let violation = tx
            .prepare("PRAGMA foreign_key_check")?
            .query([])?
            .next()?
            .is_some();
        if violation {
            return Err(Error::MigrationIntegrity(index as i64 + 1));
        }
        tx.pragma_update(None, "user_version", index as i64 + 1)?;
        tx.commit()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user_version(conn: &Connection) -> i64 {
        conn.pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap()
    }

    #[test]
    fn migrations_set_user_version_to_latest() {
        let conn = open_in_memory().unwrap();
        assert_eq!(user_version(&conn), MIGRATIONS.len() as i64);
    }

    #[test]
    fn migrate_is_idempotent() {
        let mut conn = open_in_memory().unwrap();
        migrate(&mut conn).unwrap();
        assert_eq!(user_version(&conn), MIGRATIONS.len() as i64);
    }

    #[test]
    fn foreign_keys_are_enabled() {
        let conn = open_in_memory().unwrap();
        let enabled: i64 = conn
            .pragma_query_value(None, "foreign_keys", |row| row.get(0))
            .unwrap();
        assert_eq!(enabled, 1);
    }

    #[test]
    fn newer_schema_version_is_rejected() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.pragma_update(None, "user_version", 999).unwrap();
        assert!(matches!(
            migrate(&mut conn),
            Err(Error::UnsupportedSchemaVersion(999))
        ));
    }

    #[test]
    fn workspaces_migration_keeps_existing_pages() {
        // A database as created by the first app version, with real data.
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(MIGRATIONS[0]).unwrap();
        conn.pragma_update(None, "user_version", 1).unwrap();
        conn.execute_batch(
            "INSERT INTO pages (id, parent_id, title, content, position) VALUES
                 (1, NULL, 'Receitas', '[]', 1),
                 (2, 1, 'Bolos', '[{\"type\":\"paragraph\"}]', 1);
             INSERT INTO pages_fts (rowid, title, body) VALUES
                 (1, 'Receitas', ''),
                 (2, 'Bolos', 'bolo de cenoura');",
        )
        .unwrap();

        configure(&mut conn).unwrap();

        assert_eq!(user_version(&conn), MIGRATIONS.len() as i64);
        let bolos = pages::get_page(&conn, 2).unwrap();
        assert_eq!(bolos.workspace_id, 1);
        assert_eq!(bolos.parent_id, Some(1));
        assert_eq!(bolos.content, "[{\"type\":\"paragraph\"}]");
        assert_eq!(pages::list_pages(&conn, 1).unwrap().len(), 2);
        assert_eq!(search::search_pages(&conn, 1, "cenoura").unwrap()[0].id, 2);

        // Foreign keys work on the rebuilt table: deleting the parent cascades.
        pages::delete_page(&mut conn, 1).unwrap();
        assert!(pages::list_pages(&conn, 1).unwrap().is_empty());
    }

    #[test]
    fn file_database_uses_wal() {
        let dir = std::env::temp_dir().join(format!("perai-anota-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("notes.db");
        let conn = open(&path).unwrap();
        let mode: String = conn
            .pragma_query_value(None, "journal_mode", |row| row.get(0))
            .unwrap();
        assert_eq!(mode, "wal");
        drop(conn);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
