use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::pages::normalize_icon;
use super::{Error, Result};

/// Background colors for a workspace's initials, by key. The frontend maps
/// each key to its shade; keep both lists in sync (`src/api/workspaces.ts`).
pub const WORKSPACE_COLORS: &[&str] = &[
    "blue", "purple", "green", "orange", "red", "sky", "lilac", "gray",
];

/// Themes a workspace can use instead of the app's: the keys of
/// `ThemePreference` in the frontend (`src/theme.ts`); keep both in sync.
pub const WORKSPACE_THEMES: &[&str] = &[
    "light",
    "dark",
    "system",
    "custom",
    "dracula",
    "nord",
    "gruvbox",
    "solarized",
    "catppuccin-latte",
    "catppuccin-mocha",
    "rose-pine",
    "rose-pine-dawn",
    "tokyo-night",
    "sakura",
    "sakura-night",
];

/// A separate set of pages. Every page belongs to exactly one workspace.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub id: i64,
    pub name: String,
    pub position: f64,
    /// Emoji shown instead of the initials.
    pub icon: Option<String>,
    /// Background color of the initials (a `WORKSPACE_COLORS` key); `None`
    /// uses the default color for the workspace's id.
    pub color: Option<String>,
    /// Listed first in the workspace menu.
    pub favorite: bool,
    /// Theme shown while the workspace is open (a `WORKSPACE_THEMES` key);
    /// `None` follows the app's theme.
    pub theme: Option<String>,
    /// Its pages, events and start screen are encrypted (see `db::privacy`).
    pub private: bool,
}

/// A workspace shown in the trash.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedWorkspace {
    pub id: i64,
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub private: bool,
    /// When it was trashed, in milliseconds since the Unix epoch.
    pub deleted_at: i64,
    /// How many pages come back with it, without those in its own trash.
    pub page_count: i64,
}

/// Whether a workspace exists and is not in the trash.
pub(crate) fn workspace_exists(conn: &Connection, id: i64) -> Result<bool> {
    Ok(conn
        .query_row(
            "SELECT 1 FROM workspaces WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |_| Ok(()),
        )
        .optional()?
        .is_some())
}

/// Every workspace but those in the trash.
pub fn list_workspaces(conn: &Connection) -> Result<Vec<Workspace>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, position, icon, color, favorite, theme, private
         FROM workspaces WHERE deleted_at IS NULL ORDER BY position",
    )?;
    let workspaces = stmt
        .query_map([], |row| {
            Ok(Workspace {
                id: row.get(0)?,
                name: row.get(1)?,
                position: row.get(2)?,
                icon: row.get(3)?,
                color: row.get(4)?,
                favorite: row.get(5)?,
                theme: row.get(6)?,
                private: row.get(7)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(workspaces)
}

/// Creates a workspace after all existing ones.
pub fn create_workspace(conn: &Connection, name: &str) -> Result<Workspace> {
    let position: f64 = conn.query_row(
        "SELECT COALESCE(MAX(position), 0) + 1 FROM workspaces",
        [],
        |row| row.get(0),
    )?;
    conn.execute(
        "INSERT INTO workspaces (name, position) VALUES (?1, ?2)",
        params![name, position],
    )?;
    Ok(Workspace {
        id: conn.last_insert_rowid(),
        name: name.to_string(),
        position,
        icon: None,
        color: None,
        favorite: false,
        theme: None,
        private: false,
    })
}

/// What the workspace dialog edits: name, emoji icon, initials color and
/// theme. An empty icon, color or theme removes it.
#[derive(Debug, Clone, Copy, Default)]
pub struct WorkspaceFields<'a> {
    pub name: &'a str,
    pub icon: Option<&'a str>,
    pub color: Option<&'a str>,
    pub theme: Option<&'a str>,
}

/// Changes a workspace's name, icon, color and theme at once.
pub fn update_workspace(conn: &Connection, id: i64, fields: WorkspaceFields) -> Result<()> {
    let icon = normalize_icon(fields.icon)?;
    let color = fields.color.map(str::trim).filter(|c| !c.is_empty());
    if color.is_some_and(|c| !WORKSPACE_COLORS.contains(&c)) {
        return Err(Error::InvalidColor);
    }
    let theme = fields.theme.map(str::trim).filter(|t| !t.is_empty());
    if theme.is_some_and(|t| !WORKSPACE_THEMES.contains(&t)) {
        return Err(Error::InvalidTheme);
    }
    let updated = conn.execute(
        "UPDATE workspaces SET name = ?2, icon = ?3, color = ?4, theme = ?5 WHERE id = ?1",
        params![id, fields.name, icon, color, theme],
    )?;
    if updated == 0 {
        return Err(Error::WorkspaceNotFound);
    }
    Ok(())
}

/// Marks a workspace as favorite, or not.
pub fn set_workspace_favorite(conn: &Connection, id: i64, favorite: bool) -> Result<()> {
    let updated = conn.execute(
        "UPDATE workspaces SET favorite = ?2 WHERE id = ?1",
        params![id, favorite],
    )?;
    if updated == 0 {
        return Err(Error::WorkspaceNotFound);
    }
    Ok(())
}

pub fn rename_workspace(conn: &Connection, id: i64, name: &str) -> Result<()> {
    let updated = conn.execute(
        "UPDATE workspaces SET name = ?2 WHERE id = ?1",
        params![id, name],
    )?;
    if updated == 0 {
        return Err(Error::WorkspaceNotFound);
    }
    Ok(())
}

/// Moves a workspace to the trash with everything in it. The last workspace
/// out of the trash cannot be moved there.
pub fn trash_workspace(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    if !workspace_exists(&tx, id)? {
        return Err(Error::WorkspaceNotFound);
    }
    let active: i64 = tx.query_row(
        "SELECT COUNT(*) FROM workspaces WHERE deleted_at IS NULL",
        [],
        |row| row.get(0),
    )?;
    if active <= 1 {
        return Err(Error::LastWorkspace);
    }
    tx.execute(
        "UPDATE workspaces SET deleted_at = CAST(unixepoch('subsec') * 1000 AS INTEGER)
         WHERE id = ?1",
        [id],
    )?;
    tx.commit()?;
    Ok(())
}

/// Takes a workspace out of the trash, back to its place in the list.
pub fn restore_workspace(conn: &Connection, id: i64) -> Result<()> {
    let restored = conn.execute(
        "UPDATE workspaces SET deleted_at = NULL WHERE id = ?1 AND deleted_at IS NOT NULL",
        [id],
    )?;
    if restored == 0 {
        return Err(Error::WorkspaceNotFound);
    }
    Ok(())
}

/// The workspaces in the trash, most recently trashed first.
pub fn list_trashed_workspaces(conn: &Connection) -> Result<Vec<TrashedWorkspace>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, icon, color, private, deleted_at,
                (SELECT COUNT(*) FROM pages
                 WHERE workspace_id = workspaces.id AND archived = 0 AND pages.deleted_at IS NULL)
         FROM workspaces WHERE deleted_at IS NOT NULL
         ORDER BY deleted_at DESC, id DESC",
    )?;
    let workspaces = stmt
        .query_map([], |row| {
            Ok(TrashedWorkspace {
                id: row.get(0)?,
                name: row.get(1)?,
                icon: row.get(2)?,
                color: row.get(3)?,
                private: row.get(4)?,
                deleted_at: row.get(5)?,
                page_count: row.get(6)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(workspaces)
}

/// Permanently deletes a workspace that is in the trash, with all of its pages
/// and their search index entries. One out of the trash is not found.
pub fn delete_workspace(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let trashed = tx
        .query_row(
            "SELECT 1 FROM workspaces WHERE id = ?1 AND deleted_at IS NOT NULL",
            [id],
            |_| Ok(()),
        )
        .optional()?
        .is_some();
    if !trashed {
        return Err(Error::WorkspaceNotFound);
    }
    tx.execute(
        "DELETE FROM pages_fts WHERE rowid IN (SELECT id FROM pages WHERE workspace_id = ?1)",
        [id],
    )?;
    // Pages go with ON DELETE CASCADE.
    tx.execute("DELETE FROM workspaces WHERE id = ?1", [id])?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::pages::{create_page, get_page, list_pages, tests::fts_row};

    #[test]
    fn favorite_is_saved_and_listed() {
        let conn = open_in_memory().unwrap();
        let second = create_workspace(&conn, "Trabalho").unwrap();
        assert!(!second.favorite);
        set_workspace_favorite(&conn, second.id, true).unwrap();
        let listed = list_workspaces(&conn).unwrap();
        assert!(!listed[0].favorite);
        assert!(listed[1].favorite);
        set_workspace_favorite(&conn, second.id, false).unwrap();
        assert!(!list_workspaces(&conn).unwrap()[1].favorite);
        assert!(matches!(
            set_workspace_favorite(&conn, 999, true),
            Err(Error::WorkspaceNotFound)
        ));
    }

    #[test]
    fn new_database_has_one_default_workspace() {
        let conn = open_in_memory().unwrap();
        let workspaces = list_workspaces(&conn).unwrap();
        assert_eq!(workspaces.len(), 1);
        assert_eq!(workspaces[0].id, 1);
        assert_eq!(workspaces[0].name, "");
    }

    #[test]
    fn create_and_rename_workspaces() {
        let conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        assert_eq!(work.position, 2.0);
        rename_workspace(&conn, work.id, "Empresa").unwrap();

        let names: Vec<String> = list_workspaces(&conn)
            .unwrap()
            .into_iter()
            .map(|w| w.name)
            .collect();
        assert_eq!(names, vec!["".to_string(), "Empresa".to_string()]);
        assert!(matches!(
            rename_workspace(&conn, 99, "x"),
            Err(Error::WorkspaceNotFound)
        ));
    }

    #[test]
    fn update_sets_and_clears_the_icon_and_color() {
        let conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        assert_eq!((work.icon.as_deref(), work.color.as_deref()), (None, None));

        let fields = |name, icon, color| WorkspaceFields {
            name,
            icon,
            color,
            theme: None,
        };
        update_workspace(&conn, work.id, fields("Empresa", Some("💼"), Some("green"))).unwrap();
        let saved = list_workspaces(&conn).unwrap().pop().unwrap();
        assert_eq!(saved.name, "Empresa");
        assert_eq!(saved.icon.as_deref(), Some("💼"));
        assert_eq!(saved.color.as_deref(), Some("green"));

        update_workspace(&conn, work.id, fields("Empresa", Some(""), None)).unwrap();
        let saved = list_workspaces(&conn).unwrap().pop().unwrap();
        assert_eq!((saved.icon, saved.color), (None, None));

        assert!(matches!(
            update_workspace(&conn, work.id, fields("x", None, Some("#ff0000"))),
            Err(Error::InvalidColor)
        ));
        assert!(matches!(
            update_workspace(&conn, 99, fields("x", None, None)),
            Err(Error::WorkspaceNotFound)
        ));
    }

    #[test]
    fn update_sets_and_clears_the_theme() {
        let conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        assert_eq!(work.theme, None);
        let with_theme = |theme| WorkspaceFields {
            name: "Trabalho",
            theme,
            ..Default::default()
        };

        update_workspace(&conn, work.id, with_theme(Some("dracula"))).unwrap();
        assert_eq!(
            list_workspaces(&conn).unwrap()[1].theme.as_deref(),
            Some("dracula")
        );
        // Other workspaces keep following the app's theme.
        assert_eq!(list_workspaces(&conn).unwrap()[0].theme, None);

        update_workspace(&conn, work.id, with_theme(Some(""))).unwrap();
        assert_eq!(list_workspaces(&conn).unwrap()[1].theme, None);

        assert!(matches!(
            update_workspace(&conn, work.id, with_theme(Some("neon"))),
            Err(Error::InvalidTheme)
        ));
    }

    #[test]
    fn delete_workspace_removes_its_pages_and_index_only() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        let keep = create_page(&mut conn, 1, None, "Pessoal").unwrap();
        let parent = create_page(&mut conn, work.id, None, "Projeto").unwrap();
        let child = create_page(&mut conn, work.id, Some(parent.id), "Tarefa").unwrap();

        trash_workspace(&mut conn, work.id).unwrap();
        delete_workspace(&mut conn, work.id).unwrap();

        assert!(list_trashed_workspaces(&conn).unwrap().is_empty());
        assert_eq!(list_workspaces(&conn).unwrap().len(), 1);
        assert_eq!(list_pages(&conn, 1).unwrap()[0].id, keep.id);
        assert!(list_pages(&conn, work.id).unwrap().is_empty());
        assert_eq!(fts_row(&conn, parent.id), None);
        assert_eq!(fts_row(&conn, child.id), None);
        assert!(fts_row(&conn, keep.id).is_some());
    }

    #[test]
    fn last_workspace_cannot_be_trashed() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        trash_workspace(&mut conn, work.id).unwrap();
        // The one in the trash does not count.
        assert!(matches!(
            trash_workspace(&mut conn, 1),
            Err(Error::LastWorkspace)
        ));
        for id in [work.id, 99] {
            assert!(matches!(
                trash_workspace(&mut conn, id),
                Err(Error::WorkspaceNotFound)
            ));
        }
    }

    #[test]
    fn a_trashed_workspace_comes_back_as_it_was() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        create_workspace(&conn, "Estudos").unwrap();
        let page = create_page(&mut conn, work.id, None, "Projeto").unwrap();
        let old = create_page(&mut conn, work.id, None, "Velha").unwrap();
        crate::db::trash::trash_page(&mut conn, old.id).unwrap();
        let before = list_workspaces(&conn).unwrap();

        trash_workspace(&mut conn, work.id).unwrap();

        assert_eq!(list_workspaces(&conn).unwrap().len(), 2);
        let trashed = list_trashed_workspaces(&conn).unwrap();
        assert_eq!((trashed[0].id, trashed[0].page_count), (work.id, 1));
        // Its pages count as trashed, but cannot be restored on their own.
        assert!(get_page(&conn, page.id).unwrap().deleted_at.is_some());
        for id in [page.id, old.id] {
            assert!(matches!(
                crate::db::trash::restore_page(&mut conn, id),
                Err(Error::WorkspaceInTrash)
            ));
        }
        assert!(matches!(
            create_page(&mut conn, work.id, None, "x"),
            Err(Error::WorkspaceNotFound)
        ));

        restore_workspace(&conn, work.id).unwrap();

        assert_eq!(list_workspaces(&conn).unwrap(), before);
        assert_eq!(get_page(&conn, page.id).unwrap().deleted_at, None);
        assert!(get_page(&conn, old.id).unwrap().deleted_at.is_some());
        assert_eq!(list_pages(&conn, work.id).unwrap().len(), 1);
    }

    #[test]
    fn only_trashed_workspaces_are_restored_or_deleted() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        for id in [work.id, 99] {
            assert!(matches!(
                restore_workspace(&conn, id),
                Err(Error::WorkspaceNotFound)
            ));
            assert!(matches!(
                delete_workspace(&mut conn, id),
                Err(Error::WorkspaceNotFound)
            ));
        }
        assert_eq!(list_workspaces(&conn).unwrap().len(), 2);
    }
}
