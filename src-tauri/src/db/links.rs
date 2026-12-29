//! Links between pages, kept in `page_links` from the `pageLink` inline
//! content of each page, for backlinks ("Mentioned in").

use std::collections::BTreeSet;

use rusqlite::{Connection, params};
use serde::Serialize;
use serde_json::Value;

use super::Result;

/// Ids of the pages a BlockNote document links to, each once, without `own_id`.
pub fn linked_ids(content: &Value, own_id: i64) -> BTreeSet<i64> {
    let mut ids = BTreeSet::new();
    collect(content, &mut ids);
    ids.remove(&own_id);
    ids
}

fn collect(value: &Value, ids: &mut BTreeSet<i64>) {
    match value {
        Value::Array(items) => items.iter().for_each(|item| collect(item, ids)),
        Value::Object(map) => {
            if map.get("type").and_then(Value::as_str) == Some("pageLink")
                && let Some(id) = map
                    .get("props")
                    .and_then(|p| p.get("pageId"))
                    .and_then(as_id)
            {
                ids.insert(id);
            }
            map.values().for_each(|item| collect(item, ids));
        }
        _ => {}
    }
}

/// Page ids are numbers, but accept them as text too, as JSON from elsewhere may have.
fn as_id(value: &Value) -> Option<i64> {
    value
        .as_i64()
        .or_else(|| {
            value
                .as_f64()
                .filter(|f| f.fract() == 0.0)
                .map(|f| f as i64)
        })
        .or_else(|| value.as_str().and_then(|s| s.parse().ok()))
        .filter(|id| *id > 0)
}

/// Gives each link known only by its title (page id 0, written as `[[Title]]`)
/// the id of the workspace's page with that title, ignoring case, if there is
/// one; pages in the trash do not count, nor do private ones unless the
/// document is of one (`sealed`). Returns whether any link changed.
pub fn resolve_titles(
    conn: &Connection,
    workspace_id: i64,
    sealed: bool,
    content: &mut Value,
) -> Result<bool> {
    let mut stmt = conn.prepare_cached(
        "SELECT id FROM pages
         WHERE workspace_id = ?1 AND deleted_at IS NULL AND (?3 OR NOT sealed)
           AND reveal(sealed, title, 'page:' || id || ':title') = ?2 COLLATE NOCASE
         ORDER BY id LIMIT 1",
    )?;
    let mut changed = false;
    let mut error = None;
    visit_page_links(content, &mut |props| {
        if error.is_some() || props.get("pageId").and_then(as_id).is_some() {
            return;
        }
        let Some(title) = props.get("title").and_then(Value::as_str).map(str::trim) else {
            return;
        };
        if title.is_empty() {
            return;
        }
        match stmt.query_row(params![workspace_id, title, sealed], |row| {
            row.get::<_, i64>(0)
        }) {
            Ok(id) => {
                props.insert("pageId".into(), Value::from(id));
                changed = true;
            }
            Err(rusqlite::Error::QueryReturnedNoRows) => {}
            Err(e) => error = Some(e),
        }
    });
    match error {
        Some(e) => Err(e.into()),
        None => Ok(changed),
    }
}

/// Resolves the `[[Title]]` links of a saved page, such as one imported along
/// with the pages it links to, and stores them. The text is unchanged, so the
/// search index stays as it is.
pub fn resolve_page(conn: &Connection, id: i64) -> Result<()> {
    let (workspace_id, content, sealed): (i64, Option<String>, bool) = conn.query_row(
        "SELECT workspace_id, reveal(sealed, content, 'page:' || id || ':content'), sealed
         FROM pages WHERE id = ?1",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
    )?;
    let Ok(mut document) = serde_json::from_str::<Value>(&content.unwrap_or_default()) else {
        return Ok(());
    };
    if resolve_titles(conn, workspace_id, sealed, &mut document)? {
        conn.execute(
            "UPDATE pages SET content = protect(sealed, ?2, 'page:' || id || ':content')
             WHERE id = ?1",
            params![id, document.to_string()],
        )?;
        replace_links(conn, id, &document)?;
    }
    Ok(())
}

/// Empties the title copied into each link to a private page, which would give
/// it away in a page anyone can read. The app shows the current title while
/// unlocked. Returns whether any link changed.
pub fn hide_sealed_titles(conn: &Connection, content: &mut Value) -> Result<bool> {
    let mut stmt = conn.prepare_cached("SELECT 1 FROM pages WHERE id = ?1 AND sealed")?;
    let mut changed = false;
    let mut error = None;
    visit_page_links(content, &mut |props| {
        let Some(id) = props.get("pageId").and_then(as_id) else {
            return;
        };
        if props
            .get("title")
            .and_then(Value::as_str)
            .is_none_or(str::is_empty)
        {
            return;
        }
        match stmt.exists([id]) {
            Ok(true) => {
                props.insert("title".into(), Value::from(""));
                changed = true;
            }
            Ok(false) => {}
            Err(e) => error = Some(e),
        }
    });
    match error {
        Some(e) => Err(e.into()),
        None => Ok(changed),
    }
}

/// `hide_sealed_titles` for every page and version anyone can read, after
/// pages became private.
pub(crate) fn hide_sealed_titles_everywhere(conn: &Connection) -> Result<()> {
    for (table, page_id) in [("pages", "id"), ("page_versions", "page_id")] {
        let rows: Vec<(i64, i64, String)> = conn
            .prepare(&format!(
                "SELECT id, {page_id}, content FROM {table}
                 WHERE NOT sealed AND instr(content, 'pageLink') > 0"
            ))?
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?;
        for (id, page_id, content) in rows {
            let Ok(mut document) = serde_json::from_str::<Value>(&content) else {
                continue;
            };
            if !hide_sealed_titles(conn, &mut document)? {
                continue;
            }
            conn.execute(
                &format!("UPDATE {table} SET content = ?2 WHERE id = ?1"),
                params![id, document.to_string()],
            )?;
            if table == "pages" {
                let blocks = document.as_array().map_or(&[][..], Vec::as_slice);
                conn.execute(
                    "UPDATE pages_fts SET body = ?2 WHERE rowid = ?1",
                    params![page_id, crate::markdown::plain_text(blocks)],
                )?;
            }
        }
    }
    Ok(())
}

/// Calls `f` with the props of every page link in `value`.
fn visit_page_links(value: &mut Value, f: &mut impl FnMut(&mut serde_json::Map<String, Value>)) {
    match value {
        Value::Array(items) => items.iter_mut().for_each(|item| visit_page_links(item, f)),
        Value::Object(map) => {
            if map.get("type").and_then(Value::as_str) == Some("pageLink")
                && let Some(Value::Object(props)) = map.get_mut("props")
            {
                f(props);
                return;
            }
            map.values_mut().for_each(|item| visit_page_links(item, f));
        }
        _ => {}
    }
}

/// Rewrites the links of page `source_id` from its content. Links to pages
/// that do not exist are left out.
pub fn replace_links(conn: &Connection, source_id: i64, content: &Value) -> Result<()> {
    conn.execute("DELETE FROM page_links WHERE source_id = ?1", [source_id])?;
    let mut insert = conn.prepare_cached(
        "INSERT OR IGNORE INTO page_links (source_id, target_id)
         SELECT ?1, id FROM pages WHERE id = ?2",
    )?;
    for target in linked_ids(content, source_id) {
        insert.execute(params![source_id, target])?;
    }
    Ok(())
}

/// A page that links to another, as listed under "Mentioned in".
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    pub id: i64,
    pub title: String,
    pub icon: Option<String>,
}

/// The pages that link to `page_id`, by title; pages in the trash are left out,
/// and private ones while locked.
pub fn backlinks(conn: &Connection, page_id: i64) -> Result<Vec<Backlink>> {
    let mut stmt = conn.prepare_cached(
        "SELECT p.id, reveal(p.sealed, p.title, 'page:' || p.id || ':title') AS shown, p.icon
         FROM page_links AS l JOIN pages AS p ON p.id = l.source_id
         JOIN workspaces AS w ON w.id = p.workspace_id AND w.deleted_at IS NULL
         WHERE l.target_id = ?1 AND p.deleted_at IS NULL AND p.archived = 0
           AND (NOT p.sealed OR vault_open())
         ORDER BY shown COLLATE NOCASE, p.id",
    )?;
    let rows = stmt.query_map([page_id], |row| {
        Ok(Backlink {
            id: row.get(0)?,
            title: row.get(1)?,
            icon: row.get(2)?,
        })
    })?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::pages::{create_page, delete_page, save_page};
    use crate::db::trash::trash_page;

    fn link(id: i64) -> String {
        format!(
            r#"[{{"type":"paragraph","content":[{{"type":"pageLink","props":{{"pageId":{id},"title":"x"}}}},{{"type":"text","text":" "}}],"children":[]}}]"#
        )
    }

    #[test]
    fn finds_links_in_nested_content_once() {
        let content: Value = serde_json::from_str(
            r#"[{"content":[{"type":"pageLink","props":{"pageId":2}}],
                 "children":[{"content":{"type":"tableContent","rows":[{"cells":[[{"type":"pageLink","props":{"pageId":"3"}}]]}]},
                              "children":[{"content":[{"type":"pageLink","props":{"pageId":2}},
                                                      {"type":"pageLink","props":{"pageId":1}}]}]}]}]"#,
        )
        .unwrap();
        assert_eq!(
            linked_ids(&content, 1).into_iter().collect::<Vec<_>>(),
            vec![2, 3]
        );
    }

    #[test]
    fn saving_a_page_updates_its_links() {
        let mut conn = open_in_memory().unwrap();
        let a = create_page(&mut conn, 1, None, "A").unwrap();
        let b = create_page(&mut conn, 1, None, "B").unwrap();
        save_page(&mut conn, a.id, "A", &link(b.id), "").unwrap();
        assert_eq!(backlinks(&conn, b.id).unwrap()[0].title, "A");

        save_page(&mut conn, a.id, "A", "[]", "").unwrap();
        assert!(backlinks(&conn, b.id).unwrap().is_empty());
    }

    #[test]
    fn links_to_missing_pages_are_left_out() {
        let mut conn = open_in_memory().unwrap();
        let a = create_page(&mut conn, 1, None, "A").unwrap();
        save_page(&mut conn, a.id, "A", &link(999), "").unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM page_links", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn trashed_sources_are_hidden_and_deleted_ones_removed() {
        let mut conn = open_in_memory().unwrap();
        let a = create_page(&mut conn, 1, None, "A").unwrap();
        let b = create_page(&mut conn, 1, None, "B").unwrap();
        save_page(&mut conn, a.id, "A", &link(b.id), "").unwrap();
        trash_page(&mut conn, a.id).unwrap();
        assert!(backlinks(&conn, b.id).unwrap().is_empty());
        delete_page(&mut conn, a.id).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM page_links", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn migration_fills_links_of_existing_pages() {
        let mut conn = open_in_memory().unwrap();
        let a = create_page(&mut conn, 1, None, "A").unwrap();
        let b = create_page(&mut conn, 1, None, "B").unwrap();
        // Content written as before the table existed, with a link to itself
        // and to a page that is gone.
        let content = format!(
            r#"[{{"content":[{{"type":"pageLink","props":{{"pageId":{b}}}}},{{"type":"pageLink","props":{{"pageId":{a}}}}},{{"type":"pageLink","props":{{"pageId":999}}}}],"children":[{{"content":[{{"type":"pageLink","props":{{"pageId":{b}}}}}]}}]}}]"#,
            a = a.id,
            b = b.id
        );
        conn.execute(
            "UPDATE pages SET content = ?2 WHERE id = ?1",
            params![a.id, content],
        )
        .unwrap();
        let migration = include_str!("../../migrations/0017_page_links.sql");
        let fill = &migration[migration.find("INSERT OR IGNORE").unwrap()..];
        conn.execute_batch(fill).unwrap();
        let rows: Vec<(i64, i64)> = conn
            .prepare("SELECT source_id, target_id FROM page_links")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .collect::<rusqlite::Result<_>>()
            .unwrap();
        assert_eq!(rows, vec![(a.id, b.id)]);
    }

    #[test]
    fn saving_resolves_links_known_only_by_title() {
        let mut conn = open_in_memory().unwrap();
        let a = create_page(&mut conn, 1, None, "A").unwrap();
        let unresolved =
            r#"[{"content":[{"type":"pageLink","props":{"pageId":0,"title":"duna"}}]}]"#;
        save_page(&mut conn, a.id, "A", unresolved, "").unwrap();
        let stored = crate::db::pages::get_page(&conn, a.id).unwrap().content;
        assert!(stored.contains(r#""pageId":0"#));

        let duna = create_page(&mut conn, 1, None, "Duna").unwrap();
        save_page(&mut conn, a.id, "A", unresolved, "").unwrap();
        let stored = crate::db::pages::get_page(&conn, a.id).unwrap().content;
        assert!(
            stored.contains(&format!(r#""pageId":{}"#, duna.id)),
            "{stored}"
        );
        assert_eq!(backlinks(&conn, duna.id).unwrap()[0].id, a.id);
    }
}
