use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::Serialize;

use super::versions::Keep;
use super::workspaces::workspace_exists;
use super::{Error, Result, privacy, search, vault};

/// Page metadata without the document body, used to build the sidebar tree.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageSummary {
    pub id: i64,
    pub parent_id: Option<i64>,
    pub title: String,
    pub icon: Option<String>,
    pub position: f64,
    /// Listed in the start screen's favorites.
    pub favorite: bool,
    /// Ids of the page's labels, in the workspace's order.
    pub labels: Vec<i64>,
    /// Encrypted: marked private, or inside a private page or workspace.
    pub private: bool,
    /// Private with the vault locked: the title is not known, and left empty.
    pub locked: bool,
}

/// A full page, including its BlockNote document serialized as JSON.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Page {
    pub id: i64,
    pub workspace_id: i64,
    pub parent_id: Option<i64>,
    pub title: String,
    pub icon: Option<String>,
    pub content: String,
    pub position: f64,
    pub archived: bool,
    pub created_at: i64,
    pub updated_at: i64,
    /// When the page, or else its workspace, was moved to the trash; `None`
    /// for active pages.
    pub deleted_at: Option<i64>,
    /// Whether the page spans the window's width instead of a centered column.
    pub full_width: bool,
    /// Banner at the top: a stored image or `preset:<name>`; `None` for none.
    pub cover: Option<String>,
    /// Vertical position of a cover image, from 0 (top) to 100 (bottom).
    pub cover_position: f64,
    /// Ids of the page's labels, in the workspace's order.
    pub labels: Vec<i64>,
    /// Encrypted: marked private, or inside a private page or workspace.
    pub private: bool,
    /// Private with the vault locked: the title and content are not known, and
    /// left empty. Saving such a page fails, so they are never written over.
    pub locked: bool,
}

const PAGE_COLUMNS: &str = "id, workspace_id, parent_id, \
     COALESCE(reveal(sealed, title, 'page:' || id || ':title'), ''), icon, \
     COALESCE(reveal(sealed, content, 'page:' || id || ':content'), '[]'), position, archived, \
     created_at, updated_at, \
     COALESCE(deleted_at, (SELECT w.deleted_at FROM workspaces AS w WHERE w.id = workspace_id)), \
     full_width, cover, cover_position, \
     sealed, sealed AND NOT vault_open()";

fn page_from_row(row: &Row<'_>) -> rusqlite::Result<Page> {
    Ok(Page {
        id: row.get(0)?,
        workspace_id: row.get(1)?,
        parent_id: row.get(2)?,
        title: row.get(3)?,
        icon: row.get(4)?,
        content: row.get(5)?,
        position: row.get(6)?,
        archived: row.get(7)?,
        created_at: row.get(8)?,
        updated_at: row.get(9)?,
        deleted_at: row.get(10)?,
        full_width: row.get(11)?,
        cover: row.get(12)?,
        cover_position: row.get(13)?,
        labels: Vec::new(),
        private: row.get(14)?,
        locked: row.get(15)?,
    })
}

/// Workspace of an active (not trashed) page, used to validate parents.
fn active_page_workspace(conn: &Connection, id: i64) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT workspace_id FROM pages WHERE id = ?1 AND deleted_at IS NULL",
            [id],
            |row| row.get(0),
        )
        .optional()?)
}

fn page_workspace(conn: &Connection, id: i64) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT workspace_id FROM pages WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()?)
}

/// Pages of one workspace, without archived or trashed ones.
pub fn list_pages(conn: &Connection, workspace_id: i64) -> Result<Vec<PageSummary>> {
    let mut stmt = conn.prepare(
        "SELECT id, parent_id, COALESCE(reveal(sealed, title, 'page:' || id || ':title'), ''),
                icon, position, favorite, sealed, sealed AND NOT vault_open()
         FROM pages
         WHERE workspace_id = ?1 AND archived = 0 AND deleted_at IS NULL
         ORDER BY parent_id, position",
    )?;
    let mut labels = super::labels::label_ids_by_page(conn, workspace_id)?;
    let pages = stmt
        .query_map([workspace_id], |row| {
            Ok(PageSummary {
                id: row.get(0)?,
                parent_id: row.get(1)?,
                title: row.get(2)?,
                icon: row.get(3)?,
                position: row.get(4)?,
                favorite: row.get(5)?,
                labels: Vec::new(),
                private: row.get(6)?,
                locked: row.get(7)?,
            })
        })?
        .map(|page| {
            page.map(|mut page| {
                page.labels = labels.remove(&page.id).unwrap_or_default();
                page
            })
        })
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(pages)
}

pub fn get_page(conn: &Connection, id: i64) -> Result<Page> {
    let mut page = conn
        .query_row(
            &format!("SELECT {PAGE_COLUMNS} FROM pages WHERE id = ?1"),
            [id],
            page_from_row,
        )
        .optional()?
        .ok_or(Error::PageNotFound)?;
    page.labels = super::labels::page_labels(conn, id)?
        .into_iter()
        .map(|label| label.id)
        .collect();
    Ok(page)
}

/// Creates a page as the last child of `parent_id` (or of the workspace root
/// when `None`). The parent must be an active page of the same workspace. A page
/// made in a private place is private from the start.
pub fn create_page(
    conn: &mut Connection,
    workspace_id: i64,
    parent_id: Option<i64>,
    title: &str,
) -> Result<Page> {
    let tx = conn.transaction()?;
    if !workspace_exists(&tx, workspace_id)? {
        return Err(Error::WorkspaceNotFound);
    }
    if let Some(parent) = parent_id
        && active_page_workspace(&tx, parent)? != Some(workspace_id)
    {
        return Err(Error::ParentNotFound);
    }
    let position: f64 = tx.query_row(
        "SELECT COALESCE(MAX(position), 0) + 1
         FROM pages
         WHERE workspace_id = ?1 AND parent_id IS ?2",
        params![workspace_id, parent_id],
        |row| row.get(0),
    )?;
    let sealed = privacy::place_is_private(&tx, workspace_id, parent_id)?;
    tx.execute(
        "INSERT INTO pages (workspace_id, parent_id, position, sealed) VALUES (?1, ?2, ?3, ?4)",
        params![workspace_id, parent_id, position, sealed],
    )?;
    let id = tx.last_insert_rowid();
    // Encrypted text is bound to its page, so the id comes first.
    tx.execute(
        "UPDATE pages
         SET title = protect(sealed, ?2, 'page:' || id || ':title'),
             content = protect(sealed, '[]', 'page:' || id || ':content')
         WHERE id = ?1",
        params![id, title],
    )?;
    search::index_page(&tx, id, sealed, title, "")?;
    // Creating a page counts as writing that day.
    tx.execute(
        "INSERT INTO page_activity (page_id, day) VALUES (?1, date('now', 'localtime'))
         ON CONFLICT (page_id, day) DO UPDATE SET edits = edits + 1",
        [id],
    )?;
    let page = get_page(&tx, id)?;
    tx.commit()?;
    Ok(page)
}

/// Saves the title and document of a page and refreshes its search index entry
/// in the same transaction. `plain_text` is the text of all blocks, extracted
/// by the frontend. The state it replaces is kept as a version when one is due.
pub fn save_page(
    conn: &mut Connection,
    id: i64,
    title: &str,
    content: &str,
    plain_text: &str,
) -> Result<()> {
    save_page_as(conn, id, title, content, plain_text, Keep::WhenDue)
}

/// Like `save_page`, choosing when the state it replaces is kept as a version.
pub fn save_page_as(
    conn: &mut Connection,
    id: i64,
    title: &str,
    content: &str,
    plain_text: &str,
    keep: Keep,
) -> Result<()> {
    let Ok(mut document) = serde_json::from_str::<serde_json::Value>(content) else {
        return Err(Error::InvalidContent);
    };
    let tx = conn.transaction()?;
    let (workspace_id, sealed): (i64, bool) = tx
        .query_row(
            "SELECT workspace_id, sealed FROM pages WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?
        .ok_or(Error::PageNotFound)?;
    if sealed {
        vault::require_open(&tx)?;
    }
    // `[[Title]]` links to a page that exists by now get its id, and links from
    // a page anyone can read do not carry the title of a private one.
    let resolved = super::links::resolve_titles(&tx, workspace_id, sealed, &mut document)?;
    let hidden = !sealed && super::links::hide_sealed_titles(&tx, &mut document)?;
    let new_plain_text = document
        .as_array()
        .filter(|_| hidden)
        .map(|blocks| crate::markdown::plain_text(blocks));
    let plain_text = new_plain_text.as_deref().unwrap_or(plain_text);
    let new_content = (resolved || hidden).then(|| document.to_string());
    let content = new_content.as_deref().unwrap_or(content);
    super::versions::before_save(&tx, id, title, content, keep, super::versions::now_ms())?;
    let updated = tx.execute(
        "UPDATE pages
         SET title = protect(sealed, ?2, 'page:' || id || ':title'),
             content = protect(sealed, ?3, 'page:' || id || ':content'),
             updated_at = MAX(updated_at + 1, CAST(unixepoch('subsec') * 1000 AS INTEGER))
         WHERE id = ?1",
        params![id, title, content],
    )?;
    if updated == 0 {
        return Err(Error::PageNotFound);
    }
    search::index_page(&tx, id, sealed, title, plain_text)?;
    super::links::replace_links(&tx, id, &document)?;
    if sealed && (content.contains(crate::media::URL_PREFIX) || uses_media(&tx, id)?) {
        privacy::refresh_media(&tx, id)?;
    }
    // For the start screen's activity map and "On this day".
    tx.execute(
        "INSERT INTO page_activity (page_id, day) VALUES (?1, date('now', 'localtime'))
         ON CONFLICT (page_id, day) DO UPDATE SET edits = edits + 1",
        [id],
    )?;
    tx.commit()?;
    Ok(())
}

/// Whether a sealed page is known to use media files.
fn uses_media(conn: &Connection, id: i64) -> Result<bool> {
    Ok(conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM page_media WHERE page_id = ?1)",
        [id],
        |row| row.get(0),
    )?)
}

/// Changes only the title of a page, in both `pages` and the search index.
pub fn rename_page(conn: &mut Connection, id: i64, title: &str) -> Result<()> {
    let tx = conn.transaction()?;
    let updated = tx.execute(
        "UPDATE pages
         SET title = protect(sealed, ?2, 'page:' || id || ':title'),
             updated_at = MAX(updated_at + 1, CAST(unixepoch('subsec') * 1000 AS INTEGER))
         WHERE id = ?1",
        params![id, title],
    )?;
    if updated == 0 {
        return Err(Error::PageNotFound);
    }
    let index = search::index_table(privacy::is_sealed(&tx, id)?);
    tx.execute(
        &format!("UPDATE {index} SET title = ?2 WHERE rowid = ?1"),
        params![id, title],
    )?;
    tx.commit()?;
    Ok(())
}

/// Longest icon accepted, in chars. Emoji with skin tones or ZWJ sequences
/// (e.g. family emoji) use several code points.
const MAX_ICON_CHARS: usize = 16;

/// Trims an icon and checks it is an emoji or a stored image
/// (`perai-media://` URL); an empty icon becomes `None`.
pub fn normalize_icon(icon: Option<&str>) -> Result<Option<&str>> {
    let icon = icon.map(str::trim).filter(|i| !i.is_empty());
    if icon.is_some_and(|i| i.chars().count() > MAX_ICON_CHARS && !crate::media::is_image_url(i)) {
        return Err(Error::InvalidIcon);
    }
    Ok(icon)
}

/// Sets the page icon (an emoji or stored image), or removes it with `None` or an empty string.
pub fn set_page_icon(conn: &Connection, id: i64, icon: Option<&str>) -> Result<()> {
    let icon = normalize_icon(icon)?;
    let updated = conn.execute(
        "UPDATE pages SET icon = ?2 WHERE id = ?1",
        params![id, icon],
    )?;
    if updated == 0 {
        return Err(Error::PageNotFound);
    }
    Ok(())
}

/// Sets whether the page uses the window's full width.
pub fn set_page_full_width(conn: &Connection, id: i64, full_width: bool) -> Result<()> {
    let updated = conn.execute(
        "UPDATE pages SET full_width = ?2 WHERE id = ?1",
        params![id, full_width],
    )?;
    if updated == 0 {
        return Err(Error::PageNotFound);
    }
    Ok(())
}

/// Marks a page as favorite, or not.
pub fn set_page_favorite(conn: &Connection, id: i64, favorite: bool) -> Result<()> {
    let updated = conn.execute(
        "UPDATE pages SET favorite = ?2 WHERE id = ?1",
        params![id, favorite],
    )?;
    if updated == 0 {
        return Err(Error::PageNotFound);
    }
    Ok(())
}

/// True for a preset cover name: `preset:` and up to 32 lowercase letters,
/// digits and dashes. The app knows which presets exist; unknown ones show a
/// neutral background.
fn is_preset_cover(cover: &str) -> bool {
    cover.strip_prefix("preset:").is_some_and(|name| {
        !name.is_empty()
            && name.len() <= 32
            && name
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    })
}

/// Sets the page cover (a stored image or a preset) and the position of a
/// cover image, or removes the cover with `None`.
pub fn set_page_cover(
    conn: &Connection,
    id: i64,
    cover: Option<&str>,
    position: f64,
) -> Result<()> {
    let cover = cover.map(str::trim).filter(|c| !c.is_empty());
    if cover.is_some_and(|c| !crate::media::is_image_url(c) && !is_preset_cover(c)) {
        return Err(Error::InvalidCover);
    }
    let position = if position.is_finite() {
        position.clamp(0.0, 100.0)
    } else {
        50.0
    };
    let updated = conn.execute(
        "UPDATE pages SET cover = ?2, cover_position = ?3 WHERE id = ?1",
        params![id, cover, position],
    )?;
    if updated == 0 {
        return Err(Error::PageNotFound);
    }
    Ok(())
}

/// Moves a page under `new_parent_id` (root when `None`) at `new_position`.
/// Rejects moving a page into itself, into one of its descendants, or under a
/// trashed page or a page of another workspace.
pub fn move_page(
    conn: &mut Connection,
    id: i64,
    new_parent_id: Option<i64>,
    new_position: f64,
) -> Result<()> {
    if !new_position.is_finite() {
        return Err(Error::InvalidMove);
    }
    let tx = conn.transaction()?;
    let Some(workspace_id) = page_workspace(&tx, id)? else {
        return Err(Error::PageNotFound);
    };
    if let Some(parent) = new_parent_id {
        if active_page_workspace(&tx, parent)? != Some(workspace_id) {
            return Err(Error::ParentNotFound);
        }
        // Walk up from the new parent; finding `id` means the move would create a cycle.
        let creates_cycle = tx
            .query_row(
                "WITH RECURSIVE ancestors (id) AS (
                     SELECT ?1
                     UNION
                     SELECT pages.parent_id
                     FROM pages JOIN ancestors ON pages.id = ancestors.id
                     WHERE pages.parent_id IS NOT NULL
                 )
                 SELECT 1 FROM ancestors WHERE id = ?2",
                params![parent, id],
                |_| Ok(()),
            )
            .optional()?
            .is_some();
        if creates_cycle {
            return Err(Error::InvalidMove);
        }
    }
    tx.execute(
        "UPDATE pages SET parent_id = ?2, position = ?3 WHERE id = ?1",
        params![id, new_parent_id, new_position],
    )?;
    privacy::after_move(&tx, id)?;
    tx.commit()?;
    Ok(())
}

/// Moves a page, with all of its subpages, to the end of `parent_id`'s children
/// (or of the root) in `workspace_id`, which may be a different workspace.
/// The target parent must be an active page of that workspace and must not be
/// the page itself or one of its subpages.
pub fn move_page_to(
    conn: &mut Connection,
    id: i64,
    workspace_id: i64,
    parent_id: Option<i64>,
) -> Result<()> {
    let tx = conn.transaction()?;
    if page_workspace(&tx, id)?.is_none() {
        return Err(Error::PageNotFound);
    }
    if !workspace_exists(&tx, workspace_id)? {
        return Err(Error::WorkspaceNotFound);
    }
    let subtree: Vec<i64> = tx
        .prepare(
            "WITH RECURSIVE subtree (id) AS (
                 SELECT ?1
                 UNION
                 SELECT pages.id FROM pages JOIN subtree ON pages.parent_id = subtree.id
             )
             SELECT id FROM subtree",
        )?
        .query_map([id], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    if let Some(parent) = parent_id {
        if subtree.contains(&parent) {
            return Err(Error::InvalidMove);
        }
        if active_page_workspace(&tx, parent)? != Some(workspace_id) {
            return Err(Error::ParentNotFound);
        }
    }
    let position: f64 = tx.query_row(
        "SELECT COALESCE(MAX(position), 0) + 1
         FROM pages
         WHERE workspace_id = ?1 AND parent_id IS ?2 AND id <> ?3",
        params![workspace_id, parent_id, id],
        |row| row.get(0),
    )?;
    // The whole subtree changes workspace, including subpages in the trash, so
    // a page and its descendants always share a workspace.
    tx.execute(
        "WITH RECURSIVE subtree (id) AS (
             SELECT ?1
             UNION
             SELECT pages.id FROM pages JOIN subtree ON pages.parent_id = subtree.id
         )
         UPDATE pages SET workspace_id = ?2 WHERE id IN (SELECT id FROM subtree)",
        params![id, workspace_id],
    )?;
    // Labels belong to a workspace: the pages take the target's labels of the
    // same names, created when missing.
    super::labels::carry_labels_to_workspace(&tx, &subtree, workspace_id)?;
    tx.execute(
        "UPDATE pages SET parent_id = ?2, position = ?3 WHERE id = ?1",
        params![id, parent_id, position],
    )?;
    privacy::after_move(&tx, id)?;
    tx.commit()?;
    Ok(())
}

/// Deletes a page and all of its descendants, including their search index entries.
pub fn delete_page(conn: &mut Connection, id: i64) -> Result<()> {
    let tx = conn.transaction()?;
    // The FTS table has no foreign key, so clear the whole subtree from it
    // before `ON DELETE CASCADE` removes the descendant rows from `pages`.
    tx.execute(
        "WITH RECURSIVE subtree (id) AS (
             SELECT ?1
             UNION
             SELECT pages.id FROM pages JOIN subtree ON pages.parent_id = subtree.id
         )
         DELETE FROM pages_fts WHERE rowid IN (SELECT id FROM subtree)",
        [id],
    )?;
    let deleted = tx.execute("DELETE FROM pages WHERE id = ?1", [id])?;
    if deleted == 0 {
        return Err(Error::PageNotFound);
    }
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
        let a = create_page(&mut conn, 1, None, "A").unwrap();
        let b = create_page(&mut conn, 1, None, "B").unwrap();
        let child = create_page(&mut conn, 1, Some(a.id), "Child").unwrap();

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
        let page = create_page(&mut conn, 1, None, "Receitas").unwrap();
        assert_eq!(
            fts_row(&conn, page.id),
            Some(("Receitas".into(), String::new()))
        );
    }

    #[test]
    fn pages_are_scoped_to_their_workspace() {
        let mut conn = open_in_memory().unwrap();
        let other = crate::db::workspaces::create_workspace(&conn, "Outro").unwrap();
        let mine = create_page(&mut conn, 1, None, "Minha").unwrap();
        let theirs = create_page(&mut conn, other.id, None, "Deles").unwrap();

        assert_eq!(theirs.workspace_id, other.id);
        assert_eq!(theirs.position, 1.0, "positions count per workspace");
        assert_eq!(list_pages(&conn, 1).unwrap()[0].id, mine.id);
        assert_eq!(list_pages(&conn, other.id).unwrap()[0].id, theirs.id);

        // Parents and move targets must be in the same workspace.
        assert!(matches!(
            create_page(&mut conn, other.id, Some(mine.id), "x"),
            Err(Error::ParentNotFound)
        ));
        assert!(matches!(
            move_page(&mut conn, theirs.id, Some(mine.id), 1.0),
            Err(Error::ParentNotFound)
        ));
        assert!(matches!(
            create_page(&mut conn, 99, None, "x"),
            Err(Error::WorkspaceNotFound)
        ));
    }

    #[test]
    fn create_page_rejects_missing_parent() {
        let mut conn = open_in_memory().unwrap();
        assert!(matches!(
            create_page(&mut conn, 1, Some(42), "Orphan"),
            Err(Error::ParentNotFound)
        ));
        assert!(list_pages(&conn, 1).unwrap().is_empty());
    }

    #[test]
    fn list_pages_orders_by_parent_and_position_and_skips_archived() {
        let mut conn = open_in_memory().unwrap();
        let a = create_page(&mut conn, 1, None, "A").unwrap();
        let b = create_page(&mut conn, 1, None, "B").unwrap();
        let a1 = create_page(&mut conn, 1, Some(a.id), "A1").unwrap();
        let hidden = create_page(&mut conn, 1, None, "Hidden").unwrap();
        conn.execute("UPDATE pages SET archived = 1 WHERE id = ?1", [hidden.id])
            .unwrap();
        conn.execute("UPDATE pages SET position = 0.5 WHERE id = ?1", [b.id])
            .unwrap();

        let ids: Vec<i64> = list_pages(&conn, 1).unwrap().iter().map(|p| p.id).collect();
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
        let page = create_page(&mut conn, 1, None, "Old").unwrap();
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
        let page = create_page(&mut conn, 1, None, "Title").unwrap();
        assert!(matches!(
            save_page(&mut conn, page.id, "Other", "not json", "x"),
            Err(Error::InvalidContent)
        ));
        assert_eq!(get_page(&conn, page.id).unwrap(), page);
    }

    #[test]
    fn rename_page_updates_title_and_index_but_keeps_body() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Old").unwrap();
        save_page(&mut conn, page.id, "Old", "[]", "body text").unwrap();

        rename_page(&mut conn, page.id, "New").unwrap();

        let renamed = get_page(&conn, page.id).unwrap();
        assert_eq!(renamed.title, "New");
        assert_eq!(renamed.content, "[]");
        assert_eq!(
            fts_row(&conn, page.id),
            Some(("New".into(), "body text".into()))
        );
        assert!(matches!(
            rename_page(&mut conn, 99, "X"),
            Err(Error::PageNotFound)
        ));
    }

    #[test]
    fn set_page_icon_sets_and_clears_icon() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Receitas").unwrap();
        assert_eq!(page.icon, None);

        set_page_icon(&conn, page.id, Some("👨‍👩‍👧‍👦")).unwrap();
        assert_eq!(
            get_page(&conn, page.id).unwrap().icon.as_deref(),
            Some("👨‍👩‍👧‍👦")
        );
        assert_eq!(list_pages(&conn, 1).unwrap()[0].icon.as_deref(), Some("👨‍👩‍👧‍👦"));

        set_page_icon(&conn, page.id, Some("  ")).unwrap();
        assert_eq!(get_page(&conn, page.id).unwrap().icon, None);
        set_page_icon(&conn, page.id, Some("🍰")).unwrap();
        set_page_icon(&conn, page.id, None).unwrap();
        assert_eq!(get_page(&conn, page.id).unwrap().icon, None);
    }

    #[test]
    fn set_page_cover_accepts_images_and_presets() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "P").unwrap();
        assert_eq!((page.cover, page.cover_position), (None, 50.0));

        set_page_cover(&conn, page.id, Some("preset:sunset"), 50.0).unwrap();
        assert_eq!(
            get_page(&conn, page.id).unwrap().cover.as_deref(),
            Some("preset:sunset")
        );

        set_page_cover(
            &conn,
            page.id,
            Some("perai-media://0123456789abcdef.jpg"),
            140.0,
        )
        .unwrap();
        let saved = get_page(&conn, page.id).unwrap();
        assert_eq!(
            saved.cover.as_deref(),
            Some("perai-media://0123456789abcdef.jpg")
        );
        assert_eq!(saved.cover_position, 100.0);

        set_page_cover(&conn, page.id, None, 50.0).unwrap();
        assert_eq!(get_page(&conn, page.id).unwrap().cover, None);

        for invalid in [
            "https://example.com/a.png",
            "preset:",
            "preset:Bad Name",
            "perai-media://a.pdf",
        ] {
            assert!(matches!(
                set_page_cover(&conn, page.id, Some(invalid), 50.0),
                Err(Error::InvalidCover)
            ));
        }
        assert!(matches!(
            set_page_cover(&conn, 99, None, 50.0),
            Err(Error::PageNotFound)
        ));
    }

    #[test]
    fn set_page_full_width_toggles_the_option() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "P").unwrap();
        assert!(!page.full_width);
        set_page_full_width(&conn, page.id, true).unwrap();
        assert!(get_page(&conn, page.id).unwrap().full_width);
        set_page_full_width(&conn, page.id, false).unwrap();
        assert!(!get_page(&conn, page.id).unwrap().full_width);
        assert!(matches!(
            set_page_full_width(&conn, 99, true),
            Err(Error::PageNotFound)
        ));
    }

    #[test]
    fn set_page_favorite_is_listed() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "P").unwrap();
        assert!(!list_pages(&conn, 1).unwrap()[0].favorite);
        set_page_favorite(&conn, page.id, true).unwrap();
        assert!(list_pages(&conn, 1).unwrap()[0].favorite);
        set_page_favorite(&conn, page.id, false).unwrap();
        assert!(!list_pages(&conn, 1).unwrap()[0].favorite);
        assert!(matches!(
            set_page_favorite(&conn, 99, true),
            Err(Error::PageNotFound)
        ));
    }

    #[test]
    fn set_page_icon_validates_input() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "P").unwrap();
        assert!(matches!(
            set_page_icon(&conn, page.id, Some(&"x".repeat(17))),
            Err(Error::InvalidIcon)
        ));
        // Stored images are accepted; other stored files and long URLs are not.
        set_page_icon(&conn, page.id, Some("perai-media://0123456789abcdef.png")).unwrap();
        assert!(matches!(
            set_page_icon(&conn, page.id, Some("perai-media://0123456789abcdef.pdf")),
            Err(Error::InvalidIcon)
        ));
        assert!(matches!(
            set_page_icon(&conn, page.id, Some("https://example.com/a.png")),
            Err(Error::InvalidIcon)
        ));
        assert!(matches!(
            set_page_icon(&conn, 99, Some("🍰")),
            Err(Error::PageNotFound)
        ));
    }

    #[test]
    fn move_page_reorders_and_reparents() {
        let mut conn = open_in_memory().unwrap();
        let a = create_page(&mut conn, 1, None, "A").unwrap();
        let b = create_page(&mut conn, 1, None, "B").unwrap();
        let c = create_page(&mut conn, 1, None, "C").unwrap();

        // Reorder at root: C between A and B.
        move_page(&mut conn, c.id, None, 1.5).unwrap();
        let ids: Vec<i64> = list_pages(&conn, 1).unwrap().iter().map(|p| p.id).collect();
        assert_eq!(ids, vec![a.id, c.id, b.id]);

        // Nest B under A, then bring it back to the root.
        move_page(&mut conn, b.id, Some(a.id), 1.0).unwrap();
        assert_eq!(get_page(&conn, b.id).unwrap().parent_id, Some(a.id));
        move_page(&mut conn, b.id, None, 10.0).unwrap();
        let moved = get_page(&conn, b.id).unwrap();
        assert_eq!(moved.parent_id, None);
        assert_eq!(moved.position, 10.0);
    }

    #[test]
    fn move_page_rejects_cycles() {
        let mut conn = open_in_memory().unwrap();
        let root = create_page(&mut conn, 1, None, "Root").unwrap();
        let child = create_page(&mut conn, 1, Some(root.id), "Child").unwrap();
        let grandchild = create_page(&mut conn, 1, Some(child.id), "Grandchild").unwrap();

        for target in [root.id, child.id, grandchild.id] {
            assert!(matches!(
                move_page(&mut conn, root.id, Some(target), 1.0),
                Err(Error::InvalidMove)
            ));
        }
        assert_eq!(get_page(&conn, root.id).unwrap(), root);
    }

    #[test]
    fn move_page_to_moves_subtree_to_another_workspace() {
        let mut conn = open_in_memory().unwrap();
        let work = crate::db::workspaces::create_workspace(&conn, "Trabalho").unwrap();
        let existing = create_page(&mut conn, work.id, None, "Existente").unwrap();
        let page = create_page(&mut conn, 1, None, "Projeto").unwrap();
        let child = create_page(&mut conn, 1, Some(page.id), "Tarefa").unwrap();
        save_page(&mut conn, child.id, "Tarefa", "[]", "revisar contrato").unwrap();

        move_page_to(&mut conn, page.id, work.id, None).unwrap();

        assert!(list_pages(&conn, 1).unwrap().is_empty());
        let moved: Vec<i64> = list_pages(&conn, work.id)
            .unwrap()
            .iter()
            .map(|p| p.id)
            .collect();
        assert_eq!(moved, vec![existing.id, page.id, child.id]);
        let moved_page = get_page(&conn, page.id).unwrap();
        assert_eq!(moved_page.parent_id, None);
        assert!(moved_page.position > existing.position, "placed at the end");
        assert_eq!(get_page(&conn, child.id).unwrap().parent_id, Some(page.id));
        assert_eq!(
            crate::db::search::search_pages(&conn, work.id, "contrato").unwrap()[0].id,
            child.id
        );
        assert!(
            crate::db::search::search_pages(&conn, 1, "contrato")
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn move_page_to_nests_under_a_page_and_keeps_trashed_subpages_together() {
        let mut conn = open_in_memory().unwrap();
        let work = crate::db::workspaces::create_workspace(&conn, "Trabalho").unwrap();
        let target = create_page(&mut conn, work.id, None, "Destino").unwrap();
        let page = create_page(&mut conn, 1, None, "Projeto").unwrap();
        let trashed = create_page(&mut conn, 1, Some(page.id), "Antiga").unwrap();
        crate::db::trash::trash_page(&mut conn, trashed.id).unwrap();

        move_page_to(&mut conn, page.id, work.id, Some(target.id)).unwrap();

        assert_eq!(get_page(&conn, page.id).unwrap().parent_id, Some(target.id));
        assert_eq!(get_page(&conn, trashed.id).unwrap().workspace_id, work.id);
        assert_eq!(
            crate::db::trash::list_trash(&conn, work.id).unwrap()[0].id,
            trashed.id
        );
    }

    #[test]
    fn move_page_to_validates_target() {
        let mut conn = open_in_memory().unwrap();
        let work = crate::db::workspaces::create_workspace(&conn, "Trabalho").unwrap();
        let page = create_page(&mut conn, 1, None, "Projeto").unwrap();
        let child = create_page(&mut conn, 1, Some(page.id), "Tarefa").unwrap();
        let elsewhere = create_page(&mut conn, 1, None, "Outra").unwrap();
        let trashed = create_page(&mut conn, work.id, None, "Lixo").unwrap();
        crate::db::trash::trash_page(&mut conn, trashed.id).unwrap();

        // Into itself or a subpage.
        for target in [page.id, child.id] {
            assert!(matches!(
                move_page_to(&mut conn, page.id, 1, Some(target)),
                Err(Error::InvalidMove)
            ));
        }
        // Parent in a different workspace than the target workspace, or trashed.
        assert!(matches!(
            move_page_to(&mut conn, page.id, work.id, Some(elsewhere.id)),
            Err(Error::ParentNotFound)
        ));
        assert!(matches!(
            move_page_to(&mut conn, page.id, work.id, Some(trashed.id)),
            Err(Error::ParentNotFound)
        ));
        assert!(matches!(
            move_page_to(&mut conn, page.id, 99, None),
            Err(Error::WorkspaceNotFound)
        ));
        assert!(matches!(
            move_page_to(&mut conn, 99, 1, None),
            Err(Error::PageNotFound)
        ));
        assert_eq!(get_page(&conn, page.id).unwrap().workspace_id, 1);
    }

    #[test]
    fn move_page_validates_ids_and_position() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Page").unwrap();
        assert!(matches!(
            move_page(&mut conn, 99, None, 1.0),
            Err(Error::PageNotFound)
        ));
        assert!(matches!(
            move_page(&mut conn, page.id, Some(99), 1.0),
            Err(Error::ParentNotFound)
        ));
        assert!(matches!(
            move_page(&mut conn, page.id, None, f64::NAN),
            Err(Error::InvalidMove)
        ));
    }

    #[test]
    fn delete_page_removes_subtree_from_pages_and_index() {
        let mut conn = open_in_memory().unwrap();
        let root = create_page(&mut conn, 1, None, "Root").unwrap();
        let child = create_page(&mut conn, 1, Some(root.id), "Child").unwrap();
        let grandchild = create_page(&mut conn, 1, Some(child.id), "Grandchild").unwrap();
        let sibling = create_page(&mut conn, 1, None, "Sibling").unwrap();
        save_page(&mut conn, grandchild.id, "Grandchild", "[]", "deep text").unwrap();

        delete_page(&mut conn, root.id).unwrap();

        let ids: Vec<i64> = list_pages(&conn, 1).unwrap().iter().map(|p| p.id).collect();
        assert_eq!(ids, vec![sibling.id]);
        for id in [root.id, child.id, grandchild.id] {
            assert!(matches!(get_page(&conn, id), Err(Error::PageNotFound)));
            assert_eq!(fts_row(&conn, id), None);
        }
        assert!(fts_row(&conn, sibling.id).is_some());
    }

    #[test]
    fn delete_page_returns_not_found() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Keep").unwrap();
        assert!(matches!(
            delete_page(&mut conn, 99),
            Err(Error::PageNotFound)
        ));
        assert!(fts_row(&conn, page.id).is_some());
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
