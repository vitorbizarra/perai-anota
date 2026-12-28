//! The start screen: each workspace's widget layout, the open tasks of its
//! pages for the "Open tasks" widget, and the days pages were written on for
//! the "Activity" and "On this day" widgets.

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
        "SELECT reveal(private, home_layout, 'workspace:' || id || ':home')
         FROM workspaces WHERE id = ?1",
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
        "UPDATE workspaces
         SET home_layout = protect(private, ?2, 'workspace:' || id || ':home')
         WHERE id = ?1",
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
/// recently edited page on, each page's in document order. Private pages are
/// left out while locked.
pub fn list_open_tasks(conn: &Connection, workspace_id: i64) -> Result<Vec<OpenTask>> {
    let mut stmt = conn.prepare(
        "SELECT id, reveal(sealed, content, 'page:' || id || ':content') FROM pages
         WHERE workspace_id = ?1 AND archived = 0 AND deleted_at IS NULL
           AND ((sealed AND vault_open()) OR content LIKE '%checkListItem%')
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

/// A day pages of the workspace were written on.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityDay {
    /// The local day, YYYY-MM-DD.
    pub day: String,
    /// Saves that day, all pages together.
    pub edits: i64,
    /// Pages written that day.
    pub pages: i64,
}

/// The days from `since` (YYYY-MM-DD) on that the workspace's pages were
/// written on, oldest first. Pages in the trash count: the writing happened.
pub fn list_activity(
    conn: &Connection,
    workspace_id: i64,
    since: &str,
) -> Result<Vec<ActivityDay>> {
    let mut statement = conn.prepare(
        "SELECT a.day, SUM(a.edits), COUNT(*)
         FROM page_activity a JOIN pages p ON p.id = a.page_id
         WHERE p.workspace_id = ?1 AND a.day >= ?2
         GROUP BY a.day
         ORDER BY a.day",
    )?;
    let days = statement
        .query_map(params![workspace_id, since], |row| {
            Ok(ActivityDay {
                day: row.get(0)?,
                edits: row.get(1)?,
                pages: row.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(days)
}

/// A page written on a day like `today`: a week, months or years before.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PastWriting {
    pub page_id: i64,
    /// The day it was written on, YYYY-MM-DD.
    pub day: String,
    /// Whether the page was created that day (else only edited).
    pub created: bool,
}

/// How many past days "On this day" lists at most.
const MAX_PAST_WRITING: i64 = 30;

/// Active pages written on a day like `today` (YYYY-MM-DD): a week before, the
/// same day of an earlier month, or the same date of an earlier year. Most
/// recent first.
pub fn list_on_this_day(
    conn: &Connection,
    workspace_id: i64,
    today: &str,
) -> Result<Vec<PastWriting>> {
    let mut statement = conn.prepare(
        "SELECT p.id, a.day, date(p.created_at / 1000, 'unixepoch', 'localtime') = a.day
         FROM page_activity a JOIN pages p ON p.id = a.page_id
         WHERE p.workspace_id = ?1 AND p.archived = 0 AND p.deleted_at IS NULL
           AND a.day < ?2
           AND (substr(a.day, 9) = substr(?2, 9) OR a.day = date(?2, '-7 days'))
         ORDER BY a.day DESC, a.edits DESC
         LIMIT ?3",
    )?;
    let found = statement
        .query_map(params![workspace_id, today, MAX_PAST_WRITING], |row| {
            Ok(PastWriting {
                page_id: row.get(0)?,
                day: row.get(1)?,
                created: row.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<_>>()?;
    Ok(found)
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

    #[test]
    fn saving_records_the_day_once_per_page() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Diário").unwrap();
        save_page(&mut conn, page.id, "Diário", "[]", "").unwrap();
        save_page(&mut conn, page.id, "Diário", "[]", "").unwrap();
        create_page(&mut conn, 1, None, "Outra").unwrap();

        let days = list_activity(&conn, 1, "2000-01-01").unwrap();
        assert_eq!(days.len(), 1);
        assert_eq!(days[0].edits, 4);
        assert_eq!(days[0].pages, 2);
        let today: String = conn
            .query_row("SELECT date('now', 'localtime')", [], |r| r.get(0))
            .unwrap();
        assert_eq!(days[0].day, today);
        assert!(list_activity(&conn, 1, "2999-01-01").unwrap().is_empty());
    }

    #[test]
    fn on_this_day_finds_a_week_months_and_years_before() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "Diário").unwrap();
        let gone = create_page(&mut conn, 1, None, "Lixo").unwrap();
        for (id, day) in [
            (page.id, "2026-12-03"),
            (page.id, "2026-11-26"),
            (page.id, "2026-11-03"),
            (page.id, "2025-12-03"),
            (page.id, "2026-11-27"),
            (gone.id, "2025-12-03"),
        ] {
            conn.execute(
                "INSERT OR IGNORE INTO page_activity (page_id, day) VALUES (?1, ?2)",
                params![id, day],
            )
            .unwrap();
        }
        trash_page(&mut conn, gone.id).unwrap();

        let days: Vec<String> = list_on_this_day(&conn, 1, "2026-12-03")
            .unwrap()
            .into_iter()
            .map(|found| found.day)
            .collect();
        assert_eq!(days, ["2026-11-26", "2026-11-03", "2025-12-03"]);
    }
}
