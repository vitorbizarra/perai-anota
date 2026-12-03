//! The start screen: each workspace's widget layout, and the open tasks of
//! its pages for the "Open tasks" widget.

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use serde_json::Value;

use super::{Error, Result};
use crate::markdown::inline_plain_text;

/// Largest layout accepted, in bytes: room for many widgets and quick notes.
const MAX_LAYOUT_BYTES: usize = 256 * 1024;

/// The workspace's layout as the app saved it; `None` for the default one.
pub fn get_home_layout(conn: &Connection, workspace_id: i64) -> Result<Option<String>> {
    conn.query_row(
        "SELECT home_layout FROM workspaces WHERE id = ?1",
        [workspace_id],
        |row| row.get(0),
    )
    .optional()?
    .ok_or(Error::WorkspaceNotFound)
}

/// Saves the workspace's layout: a JSON object, which the app reads back as is.
/// `None` goes back to the default layout.
pub fn set_home_layout(conn: &Connection, workspace_id: i64, layout: Option<&str>) -> Result<()> {
    if let Some(layout) = layout {
        let valid = layout.len() <= MAX_LAYOUT_BYTES
            && serde_json::from_str::<Value>(layout).is_ok_and(|value| value.is_object());
        if !valid {
            return Err(Error::InvalidContent);
        }
    }
    let updated = conn.execute(
        "UPDATE workspaces SET home_layout = ?2 WHERE id = ?1",
        params![workspace_id, layout],
    )?;
    if updated == 0 {
        return Err(Error::WorkspaceNotFound);
    }
    Ok(())
}

/// A to-do not checked yet, in one of the workspace's pages.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTask {
    pub page_id: i64,
    /// The BlockNote block's id, when it has one.
    pub block_id: Option<String>,
    pub text: String,
}

fn collect_open_tasks(page_id: i64, blocks: &[Value], tasks: &mut Vec<OpenTask>) {
    for block in blocks {
        if block["type"] == "checkListItem" && block["props"]["checked"] != true {
            let text = inline_plain_text(&block["content"]);
            let text = text.trim();
            if !text.is_empty() {
                tasks.push(OpenTask {
                    page_id,
                    block_id: block["id"].as_str().map(str::to_string),
                    text: text.to_string(),
                });
            }
        }
        if let Some(children) = block["children"].as_array() {
            collect_open_tasks(page_id, children, tasks);
        }
    }
}

/// The unchecked to-dos of the workspace's active pages, from the most
/// recently edited page on, each page's in document order.
pub fn list_open_tasks(conn: &Connection, workspace_id: i64) -> Result<Vec<OpenTask>> {
    let mut stmt = conn.prepare(
        "SELECT id, content FROM pages
         WHERE workspace_id = ?1 AND archived = 0 AND deleted_at IS NULL
           AND content LIKE '%checkListItem%'
         ORDER BY updated_at DESC, id",
    )?;
    let mut rows = stmt.query([workspace_id])?;
    let mut tasks = Vec::new();
    while let Some(row) = rows.next()? {
        let page_id: i64 = row.get(0)?;
        let content: String = row.get(1)?;
        // A page whose content is not a document has no tasks to show.
        if let Ok(Value::Array(blocks)) = serde_json::from_str::<Value>(&content) {
            collect_open_tasks(page_id, &blocks, &mut tasks);
        }
    }
    Ok(tasks)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::pages::{create_page, save_page};
    use crate::db::trash::trash_page;
    use crate::db::workspaces::create_workspace;

    #[test]
    fn layout_is_saved_per_workspace() {
        let conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        assert_eq!(get_home_layout(&conn, 1).unwrap(), None);

        set_home_layout(&conn, work.id, Some(r#"{"widgets":[]}"#)).unwrap();
        assert_eq!(
            get_home_layout(&conn, work.id).unwrap().as_deref(),
            Some(r#"{"widgets":[]}"#)
        );
        assert_eq!(get_home_layout(&conn, 1).unwrap(), None);

        set_home_layout(&conn, work.id, None).unwrap();
        assert_eq!(get_home_layout(&conn, work.id).unwrap(), None);
    }

    #[test]
    fn layout_must_be_a_json_object() {
        let conn = open_in_memory().unwrap();
        for bad in ["", "[]", "{", "\"x\""] {
            assert!(matches!(
                set_home_layout(&conn, 1, Some(bad)),
                Err(Error::InvalidContent)
            ));
        }
        let huge = format!(r#"{{"text":"{}"}}"#, "a".repeat(MAX_LAYOUT_BYTES));
        assert!(matches!(
            set_home_layout(&conn, 1, Some(&huge)),
            Err(Error::InvalidContent)
        ));
        assert!(matches!(
            get_home_layout(&conn, 99),
            Err(Error::WorkspaceNotFound)
        ));
        assert!(matches!(
            set_home_layout(&conn, 99, None),
            Err(Error::WorkspaceNotFound)
        ));
    }

    fn task(id: &str, text: &str, checked: bool, children: &str) -> String {
        format!(
            r#"{{"id":"{id}","type":"checkListItem","props":{{"checked":{checked}}},"content":[{{"type":"text","text":"{text}","styles":{{}}}}],"children":[{children}]}}"#
        )
    }

    #[test]
    fn open_tasks_are_listed_from_every_active_page() {
        let mut conn = open_in_memory().unwrap();
        let older = create_page(&mut conn, 1, None, "Casa").unwrap();
        let newer = create_page(&mut conn, 1, None, "Trabalho").unwrap();
        let trashed = create_page(&mut conn, 1, None, "Velha").unwrap();
        let other = create_workspace(&conn, "Outro").unwrap();
        let elsewhere = create_page(&mut conn, other.id, None, "Fora").unwrap();

        let nested = task("c", "Comprar pão", false, "");
        let content = format!(
            "[{},{},{}]",
            task("a", "Lavar louça", false, &nested),
            task("b", "Feito", true, ""),
            task("e", "  ", false, "")
        );
        save_page(&mut conn, older.id, "Casa", &content, "").unwrap();
        let content = format!(
            r#"[{{"type":"paragraph","content":[]}},{}]"#,
            task("d", "Enviar relatório", false, "")
        );
        save_page(&mut conn, newer.id, "Trabalho", &content, "").unwrap();
        // Both saves may fall on the same millisecond.
        conn.execute(
            "UPDATE pages SET updated_at = updated_at + 1000 WHERE id = ?1",
            [newer.id],
        )
        .unwrap();
        let content = format!("[{}]", task("x", "Esquecida", false, ""));
        save_page(&mut conn, trashed.id, "Velha", &content, "").unwrap();
        trash_page(&mut conn, trashed.id).unwrap();
        save_page(&mut conn, elsewhere.id, "Fora", &content, "").unwrap();

        let tasks = list_open_tasks(&conn, 1).unwrap();
        let listed: Vec<(i64, Option<&str>, &str)> = tasks
            .iter()
            .map(|t| (t.page_id, t.block_id.as_deref(), t.text.as_str()))
            .collect();
        assert_eq!(
            listed,
            vec![
                (newer.id, Some("d"), "Enviar relatório"),
                (older.id, Some("a"), "Lavar louça"),
                (older.id, Some("c"), "Comprar pão"),
            ]
        );
    }
}
