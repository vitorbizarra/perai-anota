//! Version history of pages: earlier states kept in `page_versions`.
//!
//! A save does not keep a version each time, as the editor saves every half
//! second while someone types. Before a save replaces the page, its current
//! state is kept when the page was left alone for a while (a new writing
//! session), when the last version is old enough (a long session), or always
//! when asked (a restore, an edit from outside the app). Versions are thinned
//! out as they age: all of the last day, one a day for a month, then one a week.

use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::Value;

use super::{Error, Result, pages};

/// A save after this long without saves starts a new writing session.
const PAUSE_MS: i64 = 5 * 60 * 1000;
/// While someone keeps writing, a version at most this often.
const SPACING_MS: i64 = 10 * 60 * 1000;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// Versions younger than this are all kept; older ones, one a day.
const KEEP_ALL_MS: i64 = DAY_MS;
/// Versions older than this are kept one a week.
const KEEP_DAILY_MS: i64 = 30 * DAY_MS;

/// Whether a save keeps the state it replaces as a version.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Keep {
    /// Only when a new version is due (see the module docs): edits in the app.
    WhenDue,
    /// Whenever it changes the page: restoring a version, edits from outside
    /// the app (such as an AI assistant), which the user may want to undo.
    Always,
}

/// A version in the history list, without its content.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VersionSummary {
    pub id: i64,
    pub title: String,
    /// When the page looked like this, in milliseconds since the Unix epoch.
    pub saved_at: i64,
}

/// A version with its BlockNote document serialized as JSON.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PageVersion {
    pub id: i64,
    pub page_id: i64,
    pub title: String,
    pub content: String,
    pub saved_at: i64,
}

/// Milliseconds since the Unix epoch.
pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

/// Called inside a save, before page `page_id` gets `title` and `content`:
/// keeps its current state as a version if `keep` says so. Nothing is kept
/// when the save changes nothing, when the page is blank, or when its state
/// is already the latest version.
pub(crate) fn before_save(
    conn: &Connection,
    page_id: i64,
    title: &str,
    content: &str,
    keep: Keep,
    now: i64,
) -> Result<()> {
    let Some((old_title, old_content, updated_at, created_at, body)) = conn
        .query_row(
            "SELECT reveal(p.sealed, p.title, 'page:' || p.id || ':title'),
                    reveal(p.sealed, p.content, 'page:' || p.id || ':content'),
                    p.updated_at, p.created_at, COALESCE(f.body, '')
             FROM pages AS p LEFT JOIN pages_fts AS f ON f.rowid = p.id
             WHERE p.id = ?1",
            [page_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, String>(4)?,
                ))
            },
        )
        .optional()?
    else {
        return Ok(());
    };
    if old_title == title && old_content == content {
        return Ok(());
    }
    if old_title.trim().is_empty() && body.trim().is_empty() && !has_blocks(&old_content) {
        return Ok(());
    }
    let latest: Option<(String, String, i64)> = conn
        .query_row(
            "SELECT reveal(sealed, title, 'page:' || page_id || ':version-title'),
                    reveal(sealed, content, 'page:' || page_id || ':version-content'), taken_at
             FROM page_versions
             WHERE page_id = ?1 ORDER BY saved_at DESC, id DESC LIMIT 1",
            [page_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .optional()?;
    if let Some((latest_title, latest_content, _)) = &latest
        && *latest_title == old_title
        && *latest_content == old_content
    {
        return Ok(());
    }
    if keep == Keep::WhenDue {
        // A page just created counts as just kept, so its first letters are not a version.
        let last_taken = latest.map_or(created_at, |(_, _, taken)| taken);
        let due = now - updated_at >= PAUSE_MS || now - last_taken >= SPACING_MS;
        if !due {
            return Ok(());
        }
    }
    conn.execute(
        "INSERT INTO page_versions (page_id, title, content, saved_at, taken_at, sealed)
         SELECT id, protect(sealed, ?2, 'page:' || id || ':version-title'),
                protect(sealed, ?3, 'page:' || id || ':version-content'), ?4, ?5, sealed
         FROM pages WHERE id = ?1",
        params![page_id, old_title, old_content, updated_at, now],
    )?;
    prune(conn, page_id, now)
}

/// Whether a document has something other than empty paragraphs, such as an
/// image, which has no text.
fn has_blocks(content: &str) -> bool {
    let Ok(Value::Array(blocks)) = serde_json::from_str::<Value>(content) else {
        return false;
    };
    blocks.iter().any(|block| {
        let empty_content = match block.get("content") {
            None | Some(Value::Null) => true,
            Some(Value::Array(items)) => items.is_empty(),
            Some(Value::String(text)) => text.is_empty(),
            Some(_) => false,
        };
        let no_children = block
            .get("children")
            .and_then(Value::as_array)
            .is_none_or(|children| children.is_empty());
        !(block.get("type").and_then(Value::as_str) == Some("paragraph")
            && empty_content
            && no_children)
    })
}

/// Thins out the versions of a page: keeps every version of the last day, the
/// latest of each day of the last month and the latest of each week before.
fn prune(conn: &Connection, page_id: i64, now: i64) -> Result<()> {
    conn.execute(
        "DELETE FROM page_versions
         WHERE page_id = ?1 AND id NOT IN (
             SELECT id FROM (
                 SELECT id, ROW_NUMBER() OVER (
                     PARTITION BY bucket ORDER BY saved_at DESC, id DESC
                 ) AS rank
                 FROM (
                     SELECT id, saved_at, CASE
                         WHEN saved_at >= ?2 - ?3 THEN 'v' || id
                         WHEN saved_at >= ?2 - ?4
                             THEN 'd' || date(saved_at / 1000, 'unixepoch', 'localtime')
                         ELSE 'w' || CAST(
                             julianday(saved_at / 1000, 'unixepoch', 'localtime') / 7 AS INTEGER)
                     END AS bucket
                     FROM page_versions WHERE page_id = ?1
                 )
             )
             WHERE rank = 1
         )",
        params![page_id, now, KEEP_ALL_MS, KEEP_DAILY_MS],
    )?;
    Ok(())
}

/// The versions of a page, newest first.
pub fn list_versions(conn: &Connection, page_id: i64) -> Result<Vec<VersionSummary>> {
    let mut stmt = conn.prepare(
        "SELECT id, COALESCE(reveal(sealed, title, 'page:' || page_id || ':version-title'), ''),
                saved_at
         FROM page_versions
         WHERE page_id = ?1 ORDER BY saved_at DESC, id DESC",
    )?;
    let versions = stmt
        .query_map([page_id], |row| {
            Ok(VersionSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                saved_at: row.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(versions)
}

pub fn get_version(conn: &Connection, id: i64) -> Result<PageVersion> {
    let sealed: bool = conn
        .query_row(
            "SELECT sealed FROM page_versions WHERE id = ?1",
            [id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or(Error::VersionNotFound)?;
    if sealed {
        super::vault::require_open(conn)?;
    }
    conn.query_row(
        "SELECT id, page_id, reveal(sealed, title, 'page:' || page_id || ':version-title'),
                reveal(sealed, content, 'page:' || page_id || ':version-content'), saved_at
         FROM page_versions WHERE id = ?1",
        [id],
        |row| {
            Ok(PageVersion {
                id: row.get(0)?,
                page_id: row.get(1)?,
                title: row.get(2)?,
                content: row.get(3)?,
                saved_at: row.get(4)?,
            })
        },
    )
    .optional()?
    .ok_or(Error::VersionNotFound)
}

/// Puts a version's title and content back on its page. The page's current
/// state is kept as a version first, so the restore can be undone.
pub fn restore_version(conn: &mut Connection, id: i64) -> Result<()> {
    let version = get_version(conn, id)?;
    let blocks = match serde_json::from_str::<Value>(&version.content) {
        Ok(Value::Array(blocks)) => blocks,
        _ => return Err(Error::InvalidContent),
    };
    let plain_text = crate::markdown::plain_text(&blocks);
    pages::save_page_as(
        conn,
        version.page_id,
        &version.title,
        &version.content,
        &plain_text,
        Keep::Always,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::pages::{create_page, delete_page, get_page, save_page};

    const MINUTE: i64 = 60 * 1000;

    fn paragraph(text: &str) -> String {
        format!(
            r#"[{{"type":"paragraph","content":[{{"type":"text","text":"{text}","styles":{{}}}}]}}]"#
        )
    }

    /// Sets when the page was last saved and created, to simulate time passing.
    fn age_page(conn: &Connection, id: i64, updated_at: i64, created_at: i64) {
        conn.execute(
            "UPDATE pages SET updated_at = ?2, created_at = ?3 WHERE id = ?1",
            params![id, updated_at, created_at],
        )
        .unwrap();
    }

    fn insert_version(conn: &Connection, page_id: i64, text: &str, saved_at: i64) {
        conn.execute(
            "INSERT INTO page_versions (page_id, title, content, saved_at, taken_at)
             VALUES (?1, 'T', ?2, ?3, ?3)",
            params![page_id, paragraph(text), saved_at],
        )
        .unwrap();
    }

    fn texts(conn: &Connection, page_id: i64) -> Vec<String> {
        list_versions(conn, page_id)
            .unwrap()
            .into_iter()
            .map(|v| get_version(conn, v.id).unwrap().content)
            .collect()
    }

    #[test]
    fn saving_while_typing_keeps_no_version() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Notas").unwrap();
        save_page(&mut conn, page.id, "Notas", &paragraph("a"), "a").unwrap();
        save_page(&mut conn, page.id, "Notas", &paragraph("ab"), "ab").unwrap();
        assert!(list_versions(&conn, page.id).unwrap().is_empty());
    }

    #[test]
    fn a_new_session_keeps_the_state_before_it() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Notas").unwrap();
        save_page(&mut conn, page.id, "Notas", &paragraph("antes"), "antes").unwrap();
        let now = now_ms();
        age_page(&conn, page.id, now - 6 * MINUTE, now - DAY_MS);

        save_page(&mut conn, page.id, "Notas", &paragraph("depois"), "depois").unwrap();
        save_page(
            &mut conn,
            page.id,
            "Notas",
            &paragraph("depois!"),
            "depois!",
        )
        .unwrap();

        let versions = list_versions(&conn, page.id).unwrap();
        assert_eq!(versions.len(), 1);
        assert_eq!(versions[0].saved_at, now - 6 * MINUTE);
        assert_eq!(texts(&conn, page.id), [paragraph("antes")]);
    }

    #[test]
    fn a_long_session_keeps_a_version_every_so_often() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Notas").unwrap();
        save_page(&mut conn, page.id, "Notas", &paragraph("um"), "um").unwrap();
        // Created 11 minutes ago, last saved a second ago: no pause, but due.
        let now = now_ms();
        age_page(&conn, page.id, now - 1000, now - 11 * MINUTE);
        save_page(&mut conn, page.id, "Notas", &paragraph("dois"), "dois").unwrap();
        assert_eq!(texts(&conn, page.id), [paragraph("um")]);
    }

    #[test]
    fn blank_and_unchanged_pages_keep_no_version() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "").unwrap();
        let now = now_ms();
        age_page(&conn, page.id, now - DAY_MS, now - DAY_MS);
        save_page(&mut conn, page.id, "", &paragraph("primeira"), "primeira").unwrap();
        assert!(list_versions(&conn, page.id).unwrap().is_empty());

        age_page(&conn, page.id, now - DAY_MS, now - DAY_MS);
        save_page(&mut conn, page.id, "", &paragraph("primeira"), "primeira").unwrap();
        assert!(list_versions(&conn, page.id).unwrap().is_empty());
    }

    #[test]
    fn an_image_without_text_is_not_blank() {
        assert!(has_blocks(r#"[{"type":"image","props":{"url":"x"}}]"#));
        assert!(!has_blocks(
            r#"[{"type":"paragraph","content":[],"children":[]}]"#
        ));
        assert!(!has_blocks("[]"));
    }

    #[test]
    fn edits_from_outside_always_keep_a_version_once() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Notas").unwrap();
        save_page(&mut conn, page.id, "Notas", &paragraph("meu"), "meu").unwrap();
        pages::save_page_as(
            &mut conn,
            page.id,
            "Notas",
            &paragraph("da IA"),
            "",
            Keep::Always,
        )
        .unwrap();
        // The same state is not kept twice.
        save_page(&mut conn, page.id, "Notas", &paragraph("meu"), "meu").unwrap();
        pages::save_page_as(
            &mut conn,
            page.id,
            "Notas",
            &paragraph("da IA"),
            "",
            Keep::Always,
        )
        .unwrap();
        assert_eq!(texts(&conn, page.id), [paragraph("meu")]);
    }

    #[test]
    fn restoring_a_version_keeps_the_current_state() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Notas").unwrap();
        save_page(&mut conn, page.id, "Notas", &paragraph("velho"), "velho").unwrap();
        pages::save_page_as(
            &mut conn,
            page.id,
            "Novo",
            &paragraph("novo"),
            "novo",
            Keep::Always,
        )
        .unwrap();
        let old = list_versions(&conn, page.id).unwrap()[0].id;

        restore_version(&mut conn, old).unwrap();

        let restored = get_page(&conn, page.id).unwrap();
        assert_eq!(restored.title, "Notas");
        assert_eq!(restored.content, paragraph("velho"));
        assert_eq!(
            crate::db::search::search_pages(&conn, 1, "velho").unwrap()[0].id,
            page.id
        );
        let versions = list_versions(&conn, page.id).unwrap();
        assert_eq!(versions.len(), 2);
        assert_eq!(versions[0].title, "Novo");
        assert!(matches!(
            restore_version(&mut conn, 999),
            Err(Error::VersionNotFound)
        ));
    }

    #[test]
    fn old_versions_are_thinned_out() {
        let conn = open_in_memory().unwrap();
        let mut conn = conn;
        let page = create_page(&mut conn, 1, None, "T").unwrap();
        let now = now_ms();
        // Two an hour apart today: both stay.
        insert_version(&conn, page.id, "hoje 1", now - 2 * 60 * MINUTE);
        insert_version(&conn, page.id, "hoje 2", now - 60 * MINUTE);
        // Two on the same day ten days ago: the later stays. Noon keeps them on one local day.
        let ten_days = {
            let midnight: i64 = conn
                .query_row(
                    "SELECT CAST(unixepoch(date('now', 'localtime', '-10 days'), 'utc') AS INTEGER) * 1000",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            midnight + 12 * 60 * MINUTE
        };
        insert_version(&conn, page.id, "dia antigo 1", ten_days);
        insert_version(&conn, page.id, "dia antigo 2", ten_days + MINUTE);
        // Two a minute apart a year ago: one stays.
        insert_version(&conn, page.id, "ano 1", now - 365 * DAY_MS);
        insert_version(&conn, page.id, "ano 2", now - 365 * DAY_MS + MINUTE);

        prune(&conn, page.id, now).unwrap();

        assert_eq!(
            texts(&conn, page.id),
            [
                paragraph("hoje 2"),
                paragraph("hoje 1"),
                paragraph("dia antigo 2"),
                paragraph("ano 2")
            ]
        );
    }

    #[test]
    fn versions_go_with_their_page() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "T").unwrap();
        insert_version(&conn, page.id, "x", now_ms());
        delete_page(&mut conn, page.id).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM page_versions", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }
}
