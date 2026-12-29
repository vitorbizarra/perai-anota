//! The trash: deleting a page from the tree moves it (with its subpages) here,
//! where it can be restored or deleted permanently.

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::workspaces::workspace_exists;
use super::{Error, Result, pages, privacy};

/// A page shown in the trash: one entry per trash action, not per subpage.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashedPage {
    pub id: i64,
    pub title: String,
    pub icon: Option<String>,
    /// When it was trashed, in milliseconds since the Unix epoch.
    pub deleted_at: i64,
    /// Title of the page it was under, if that page still exists.
    pub parent_title: Option<String>,
    /// Encrypted (see `Page::private`).
    pub private: bool,
    /// Private with the vault locked: the title is not known, and left empty.
    pub locked: bool,
}

/// Moves a page and its active subpages to the trash. Trashing a page that is
/// already in the trash does nothing.
pub fn trash_page(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let deleted_at: Option<i64> = tx
        .query_row("SELECT deleted_at FROM pages WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .optional()?
        .ok_or(Error::PageNotFound)?;
    if deleted_at.is_some() {
        return Ok(());
    }
    // A unique, increasing stamp identifies this trash action, even when two
    // actions happen within the same millisecond.
    let stamp: i64 = tx.query_row(
        "SELECT MAX(CAST(unixepoch('subsec') * 1000 AS INTEGER),
                    COALESCE(MAX(deleted_at), 0) + 1)
         FROM pages",
        [],
        |row| row.get(0),
    )?;
    // Subpages trashed earlier keep their own stamp, so they stay separate entries.
    tx.execute(
        "WITH RECURSIVE subtree (id) AS (
             SELECT ?1
             UNION
             SELECT pages.id FROM pages JOIN subtree ON pages.parent_id = subtree.id
         )
         UPDATE pages SET deleted_at = ?2
         WHERE deleted_at IS NULL AND id IN (SELECT id FROM subtree)",
        params![id, stamp],
    )?;
    tx.commit()?;
    Ok(())
}

/// Restores a trashed page with the subpages trashed together with it. If its
/// former parent is still in the trash, the page goes back to the workspace root.
/// Fails while its workspace is in the trash.
pub fn restore_page(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    let (workspace_id, parent_id, deleted_at): (i64, Option<i64>, Option<i64>) = tx
        .query_row(
            "SELECT workspace_id, parent_id, deleted_at FROM pages WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?
        .ok_or(Error::PageNotFound)?;
    if !workspace_exists(&tx, workspace_id)? {
        return Err(Error::WorkspaceInTrash);
    }
    let Some(stamp) = deleted_at else {
        return Err(Error::NotInTrash);
    };
    tx.execute(
        "WITH RECURSIVE batch (id) AS (
             SELECT ?1
             UNION
             SELECT pages.id FROM pages JOIN batch ON pages.parent_id = batch.id
             WHERE pages.deleted_at = ?2
         )
         UPDATE pages SET deleted_at = NULL WHERE id IN (SELECT id FROM batch)",
        params![id, stamp],
    )?;
    let parent_in_trash = match parent_id {
        Some(parent) => tx
            .query_row(
                "SELECT deleted_at IS NOT NULL FROM pages WHERE id = ?1",
                [parent],
                |row| row.get::<_, bool>(0),
            )
            .optional()?
            .unwrap_or(true),
        None => false,
    };
    if parent_in_trash {
        let position: f64 = tx.query_row(
            "SELECT COALESCE(MAX(position), 0) + 1
             FROM pages
             WHERE workspace_id = ?1 AND parent_id IS NULL AND deleted_at IS NULL",
            [workspace_id],
            |row| row.get(0),
        )?;
        tx.execute(
            "UPDATE pages SET parent_id = NULL, position = ?2 WHERE id = ?1",
            params![id, position],
        )?;
        // Out of a private page, it stays private.
        privacy::after_move(&tx, id)?;
    }
    tx.commit()?;
    Ok(())
}

/// Trash entries of a workspace, most recently trashed first. Subpages trashed
/// together with their parent are not listed separately.
pub fn list_trash(conn: &Connection, workspace_id: i64) -> Result<Vec<TrashedPage>> {
    let mut stmt = conn.prepare(
        "SELECT page.id,
                COALESCE(reveal(page.sealed, page.title, 'page:' || page.id || ':title'), ''),
                page.icon, page.deleted_at,
                reveal(parent.sealed, parent.title, 'page:' || parent.id || ':title'),
                page.sealed, page.sealed AND NOT vault_open()
         FROM pages AS page
         LEFT JOIN pages AS parent ON parent.id = page.parent_id
         WHERE page.workspace_id = ?1
           AND page.deleted_at IS NOT NULL
           AND (parent.id IS NULL
                OR parent.deleted_at IS NULL
                OR parent.deleted_at <> page.deleted_at)
         ORDER BY page.deleted_at DESC, page.id",
    )?;
    let entries = stmt
        .query_map([workspace_id], |row| {
            Ok(TrashedPage {
                id: row.get(0)?,
                title: row.get(1)?,
                icon: row.get(2)?,
                deleted_at: row.get(3)?,
                parent_title: row.get(4)?,
                private: row.get(5)?,
                locked: row.get(6)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(entries)
}

/// Permanently deletes a page that is in the trash, with all its subpages.
pub fn delete_from_trash(conn: &mut Connection, id: i64) -> Result<()> {
    let deleted_at: Option<i64> = conn
        .query_row("SELECT deleted_at FROM pages WHERE id = ?1", [id], |row| {
            row.get(0)
        })
        .optional()?
        .ok_or(Error::PageNotFound)?;
    if deleted_at.is_none() {
        return Err(Error::NotInTrash);
    }
    pages::delete_page(conn, id)
}

/// Permanently deletes every trashed page of a workspace. Returns how many
/// pages were removed.
pub fn empty_trash(conn: &mut Connection, workspace_id: i64) -> Result<usize> {
    let tx = conn.transaction()?;
    // Every descendant of a trashed page is trashed too, so deleting the
    // trashed rows (and cascading) never touches active pages.
    tx.execute(
        "DELETE FROM pages_fts WHERE rowid IN (
             SELECT id FROM pages WHERE workspace_id = ?1 AND deleted_at IS NOT NULL
         )",
        [workspace_id],
    )?;
    // Count first: rows removed by ON DELETE CASCADE are not included in the
    // DELETE statement's change count.
    let count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM pages WHERE workspace_id = ?1 AND deleted_at IS NOT NULL",
        [workspace_id],
        |row| row.get(0),
    )?;
    tx.execute(
        "DELETE FROM pages WHERE workspace_id = ?1 AND deleted_at IS NOT NULL",
        [workspace_id],
    )?;
    tx.commit()?;
    Ok(count as usize)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::pages::{
        create_page, get_page, list_pages, move_page, save_page, tests::fts_row,
    };
    use crate::db::search::search_pages;

    fn active_ids(conn: &Connection) -> Vec<i64> {
        list_pages(conn, 1).unwrap().iter().map(|p| p.id).collect()
    }

    fn trash_ids(conn: &Connection) -> Vec<i64> {
        list_trash(conn, 1).unwrap().iter().map(|p| p.id).collect()
    }

    #[test]
    fn trashed_pages_leave_the_tree_and_search_but_keep_content() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Receitas").unwrap();
        let child = create_page(&mut conn, 1, Some(page.id), "Bolos").unwrap();
        save_page(&mut conn, child.id, "Bolos", "[]", "bolo de cenoura").unwrap();

        trash_page(&mut conn, page.id).unwrap();

        assert!(active_ids(&conn).is_empty());
        assert!(search_pages(&conn, 1, "cenoura").unwrap().is_empty());
        assert_eq!(
            trash_ids(&conn),
            vec![page.id],
            "subpages are not listed separately"
        );
        assert!(get_page(&conn, child.id).unwrap().deleted_at.is_some());
        assert!(
            fts_row(&conn, child.id).is_some(),
            "index kept for a later restore"
        );
    }

    #[test]
    fn restore_brings_back_the_whole_subtree() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Receitas").unwrap();
        let child = create_page(&mut conn, 1, Some(page.id), "Bolos").unwrap();
        save_page(&mut conn, child.id, "Bolos", "[]", "bolo de cenoura").unwrap();
        trash_page(&mut conn, page.id).unwrap();

        restore_page(&mut conn, page.id).unwrap();

        assert_eq!(active_ids(&conn), vec![page.id, child.id]);
        assert_eq!(get_page(&conn, child.id).unwrap().parent_id, Some(page.id));
        assert_eq!(search_pages(&conn, 1, "cenoura").unwrap()[0].id, child.id);
        assert!(trash_ids(&conn).is_empty());
    }

    #[test]
    fn separately_trashed_subpages_stay_separate() {
        let mut conn = open_in_memory().unwrap();
        let parent = create_page(&mut conn, 1, None, "Pai").unwrap();
        let child = create_page(&mut conn, 1, Some(parent.id), "Filha").unwrap();

        trash_page(&mut conn, child.id).unwrap();
        trash_page(&mut conn, parent.id).unwrap();
        assert_eq!(trash_ids(&conn), vec![parent.id, child.id]);

        // Restoring the parent leaves the child, trashed earlier, in the trash.
        restore_page(&mut conn, parent.id).unwrap();
        assert_eq!(active_ids(&conn), vec![parent.id]);
        assert_eq!(trash_ids(&conn), vec![child.id]);
    }

    #[test]
    fn restoring_a_page_whose_parent_is_trashed_moves_it_to_the_root() {
        let mut conn = open_in_memory().unwrap();
        let other = create_page(&mut conn, 1, None, "Outra").unwrap();
        let parent = create_page(&mut conn, 1, None, "Pai").unwrap();
        let child = create_page(&mut conn, 1, Some(parent.id), "Filha").unwrap();
        trash_page(&mut conn, child.id).unwrap();
        trash_page(&mut conn, parent.id).unwrap();

        restore_page(&mut conn, child.id).unwrap();

        let restored = get_page(&conn, child.id).unwrap();
        assert_eq!(restored.parent_id, None);
        assert!(restored.position > other.position);
        assert_eq!(active_ids(&conn), vec![other.id, child.id]);
        assert_eq!(trash_ids(&conn), vec![parent.id]);
    }

    #[test]
    fn trashed_pages_cannot_receive_new_or_moved_pages() {
        let mut conn = open_in_memory().unwrap();
        let trashed = create_page(&mut conn, 1, None, "Lixo").unwrap();
        let page = create_page(&mut conn, 1, None, "Página").unwrap();
        trash_page(&mut conn, trashed.id).unwrap();

        assert!(matches!(
            create_page(&mut conn, 1, Some(trashed.id), "x"),
            Err(Error::ParentNotFound)
        ));
        assert!(matches!(
            move_page(&mut conn, page.id, Some(trashed.id), 1.0),
            Err(Error::ParentNotFound)
        ));
    }

    #[test]
    fn list_trash_reports_parent_and_order() {
        let mut conn = open_in_memory().unwrap();
        let parent = create_page(&mut conn, 1, None, "Receitas").unwrap();
        let first = create_page(&mut conn, 1, Some(parent.id), "Bolos").unwrap();
        let second = create_page(&mut conn, 1, None, "Diário").unwrap();
        trash_page(&mut conn, first.id).unwrap();
        trash_page(&mut conn, second.id).unwrap();

        let trash = list_trash(&conn, 1).unwrap();
        assert_eq!(trash[0].id, second.id, "most recent first");
        assert_eq!(trash[1].parent_title.as_deref(), Some("Receitas"));
        assert!(trash[0].deleted_at > trash[1].deleted_at);
    }

    #[test]
    fn delete_from_trash_removes_page_permanently() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Página").unwrap();
        let child = create_page(&mut conn, 1, Some(page.id), "Filha").unwrap();
        let active = create_page(&mut conn, 1, None, "Ativa").unwrap();

        assert!(matches!(
            delete_from_trash(&mut conn, active.id),
            Err(Error::NotInTrash)
        ));
        trash_page(&mut conn, page.id).unwrap();
        delete_from_trash(&mut conn, page.id).unwrap();

        assert!(matches!(
            get_page(&conn, child.id),
            Err(Error::PageNotFound)
        ));
        assert_eq!(fts_row(&conn, child.id), None);
        assert!(trash_ids(&conn).is_empty());
        assert_eq!(active_ids(&conn), vec![active.id]);
    }

    #[test]
    fn empty_trash_only_touches_trashed_pages_of_the_workspace() {
        let mut conn = open_in_memory().unwrap();
        let other = crate::db::workspaces::create_workspace(&conn, "Outro").unwrap();
        let a = create_page(&mut conn, 1, None, "A").unwrap();
        let b = create_page(&mut conn, 1, None, "B").unwrap();
        let b_child = create_page(&mut conn, 1, Some(b.id), "B1").unwrap();
        let elsewhere = create_page(&mut conn, other.id, None, "Fora").unwrap();
        trash_page(&mut conn, b.id).unwrap();
        trash_page(&mut conn, elsewhere.id).unwrap();

        assert_eq!(empty_trash(&mut conn, 1).unwrap(), 2);

        assert_eq!(active_ids(&conn), vec![a.id]);
        assert!(trash_ids(&conn).is_empty());
        assert_eq!(fts_row(&conn, b_child.id), None);
        assert_eq!(list_trash(&conn, other.id).unwrap().len(), 1);
    }

    #[test]
    fn restore_and_trash_validate_ids() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "P").unwrap();
        assert!(matches!(
            restore_page(&mut conn, page.id),
            Err(Error::NotInTrash)
        ));
        assert!(matches!(
            restore_page(&mut conn, 99),
            Err(Error::PageNotFound)
        ));
        assert!(matches!(
            trash_page(&mut conn, 99),
            Err(Error::PageNotFound)
        ));
        trash_page(&mut conn, page.id).unwrap();
        trash_page(&mut conn, page.id).unwrap(); // no-op
    }
}
