use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;

use super::{Error, Result};

/// Page metadata without the document body, used to build the sidebar tree.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSummary {
    pub id: i64,
    pub parent_id: Option<i64>,
    pub title: String,
    pub icon: Option<String>,
    pub position: f64,
}

/// A full page, including its BlockNote document serialized as JSON.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub id: i64,
    pub parent_id: Option<i64>,
    pub title: String,
    pub icon: Option<String>,
    pub content: String,
    pub position: f64,
    pub archived: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

const PAGE_COLUMNS: &str =
    "id, parent_id, title, icon, content, position, archived, created_at, updated_at";

fn page_from_row(row: &Row<'_>) -> rusqlite::Result<Page> {
    Ok(Page {
        id: row.get(0)?,
        parent_id: row.get(1)?,
        title: row.get(2)?,
        icon: row.get(3)?,
        content: row.get(4)?,
        position: row.get(5)?,
        archived: row.get(6)?,
        created_at: row.get(7)?,
        updated_at: row.get(8)?,
    })
}

pub(crate) fn page_exists(conn: &Connection, id: i64) -> Result<bool> {
    Ok(conn
        .query_row("SELECT 1 FROM pages WHERE id = ?1", [id], |_| Ok(()))
        .optional()?
        .is_some())
}

pub fn list_pages(conn: &Connection) -> Result<Vec<PageSummary>> {
    let mut stmt = conn.prepare(
        "SELECT id, parent_id, title, icon, position
         FROM pages
         WHERE archived = 0
         ORDER BY parent_id, position",
    )?;
    let pages = stmt
        .query_map([], |row| {
            Ok(PageSummary {
                id: row.get(0)?,
                parent_id: row.get(1)?,
                title: row.get(2)?,
                icon: row.get(3)?,
                position: row.get(4)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(pages)
}

pub fn get_page(conn: &Connection, id: i64) -> Result<Page> {
    conn.query_row(
        &format!("SELECT {PAGE_COLUMNS} FROM pages WHERE id = ?1"),
        [id],
        page_from_row,
    )
    .optional()?
    .ok_or(Error::PageNotFound)
}

/// Creates a page as the last child of `parent_id` (or of the root when `None`).
pub fn create_page(conn: &mut Connection, parent_id: Option<i64>, title: &str) -> Result<Page> {
    let tx = conn.transaction()?;
    if let Some(parent) = parent_id
        && !page_exists(&tx, parent)?
    {
        return Err(Error::ParentNotFound);
    }
    let position: f64 = tx.query_row(
        "SELECT COALESCE(MAX(position), 0) + 1 FROM pages WHERE parent_id IS ?1",
        [parent_id],
        |row| row.get(0),
    )?;
    tx.execute(
        "INSERT INTO pages (parent_id, title, position) VALUES (?1, ?2, ?3)",
        params![parent_id, title, position],
    )?;
    let id = tx.last_insert_rowid();
    tx.execute(
        "INSERT INTO pages_fts (rowid, title, body) VALUES (?1, ?2, '')",
        params![id, title],
    )?;
    let page = get_page(&tx, id)?;
    tx.commit()?;
    Ok(page)
}

/// Saves the title and document of a page and refreshes its search index entry
/// in the same transaction. `plain_text` is the text of all blocks, extracted
/// by the frontend.
pub fn save_page(
    conn: &mut Connection,
    id: i64,
    title: &str,
    content: &str,
    plain_text: &str,
) -> Result<()> {
    if serde_json::from_str::<serde_json::Value>(content).is_err() {
        return Err(Error::InvalidContent);
    }
    let tx = conn.transaction()?;
    let updated = tx.execute(
        "UPDATE pages
         SET title = ?2,
             content = ?3,
             updated_at = MAX(updated_at + 1, CAST(unixepoch('subsec') * 1000 AS INTEGER))
         WHERE id = ?1",
        params![id, title, content],
    )?;
    if updated == 0 {
        return Err(Error::PageNotFound);
    }
    tx.execute("DELETE FROM pages_fts WHERE rowid = ?1", [id])?;
    tx.execute(
        "INSERT INTO pages_fts (rowid, title, body) VALUES (?1, ?2, ?3)",
        params![id, title, plain_text],
    )?;
    tx.commit()?;
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::db::open_in_memory;

    pub(crate) fn fts_row(conn: &Connection, id: i64) -> Option<(String, String)> {
        conn.query_row(
            "SELECT title, body FROM pages_fts WHERE rowid = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .unwrap()
    }

    #[test]
    fn create_page_appends_after_siblings() {
        let mut conn = open_in_memory().unwrap();
        let a = create_page(&mut conn, None, "A").unwrap();
        let b = create_page(&mut conn, None, "B").unwrap();
        let child = create_page(&mut conn, Some(a.id), "Child").unwrap();

        assert_eq!(a.position, 1.0);
        assert_eq!(b.position, 2.0);
        assert_eq!(child.position, 1.0);
        assert_eq!(child.parent_id, Some(a.id));
        assert_eq!(a.content, "[]");
        assert!(!a.archived);
    }

    #[test]
    fn create_page_indexes_title() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, None, "Receitas").unwrap();
        assert_eq!(
            fts_row(&conn, page.id),
            Some(("Receitas".into(), String::new()))
        );
    }

    #[test]
    fn create_page_rejects_missing_parent() {
        let mut conn = open_in_memory().unwrap();
        assert!(matches!(
            create_page(&mut conn, Some(42), "Orphan"),
            Err(Error::ParentNotFound)
        ));
        assert!(list_pages(&conn).unwrap().is_empty());
    }

    #[test]
    fn list_pages_orders_by_parent_and_position_and_skips_archived() {
        let mut conn = open_in_memory().unwrap();
        let a = create_page(&mut conn, None, "A").unwrap();
        let b = create_page(&mut conn, None, "B").unwrap();
        let a1 = create_page(&mut conn, Some(a.id), "A1").unwrap();
        let hidden = create_page(&mut conn, None, "Hidden").unwrap();
        conn.execute("UPDATE pages SET archived = 1 WHERE id = ?1", [hidden.id])
            .unwrap();
        conn.execute("UPDATE pages SET position = 0.5 WHERE id = ?1", [b.id])
            .unwrap();

        let ids: Vec<i64> = list_pages(&conn).unwrap().iter().map(|p| p.id).collect();
        assert_eq!(ids, vec![b.id, a.id, a1.id]);
    }

    #[test]
    fn get_page_returns_not_found() {
        let conn = open_in_memory().unwrap();
        assert!(matches!(get_page(&conn, 1), Err(Error::PageNotFound)));
    }

    #[test]
    fn save_page_updates_page_and_index() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, None, "Old").unwrap();
        let content = r#"[{"type":"paragraph","content":"Olá mundo"}]"#;

        save_page(&mut conn, page.id, "New", content, "Olá mundo").unwrap();

        let saved = get_page(&conn, page.id).unwrap();
        assert_eq!(saved.title, "New");
        assert_eq!(saved.content, content);
        assert!(saved.updated_at > page.updated_at);
        assert_eq!(saved.created_at, page.created_at);
        assert_eq!(
            fts_row(&conn, page.id),
            Some(("New".into(), "Olá mundo".into()))
        );
        let fts_rows: i64 = conn
            .query_row("SELECT COUNT(*) FROM pages_fts", [], |row| row.get(0))
            .unwrap();
        assert_eq!(fts_rows, 1);
    }

    #[test]
    fn save_page_rejects_invalid_json_without_changes() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, None, "Title").unwrap();
        assert!(matches!(
            save_page(&mut conn, page.id, "Other", "not json", "x"),
            Err(Error::InvalidContent)
        ));
        assert_eq!(get_page(&conn, page.id).unwrap(), page);
    }

    #[test]
    fn save_page_returns_not_found_and_leaves_index_untouched() {
        let mut conn = open_in_memory().unwrap();
        assert!(matches!(
            save_page(&mut conn, 7, "T", "[]", "body"),
            Err(Error::PageNotFound)
        ));
        assert_eq!(fts_row(&conn, 7), None);
    }
}
