//! The user's own page templates, made from pages (see migration 0020).

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::pages::{self, Page};
use super::{Error, Result};

/// A template without its content, for the start screen.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateSummary {
    pub id: i64,
    pub title: String,
    pub icon: Option<String>,
}

/// Every template, in the order they were made.
pub fn list_templates(conn: &Connection) -> Result<Vec<TemplateSummary>> {
    let mut stmt = conn.prepare("SELECT id, title, icon FROM page_templates ORDER BY id")?;
    let templates = stmt
        .query_map([], |row| {
            Ok(TemplateSummary {
                id: row.get(0)?,
                title: row.get(1)?,
                icon: row.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(templates)
}

/// Copies a page into a new template, or over the template `replace`. Private
/// pages are refused: templates are not encrypted.
pub fn save_template(
    conn: &Connection,
    page_id: i64,
    replace: Option<i64>,
) -> Result<TemplateSummary> {
    let page = pages::get_page(conn, page_id)?;
    if page.private {
        return Err(Error::PrivateTemplate);
    }
    let id = match replace {
        Some(id) => {
            let updated = conn.execute(
                "UPDATE page_templates
                 SET title = ?2, icon = ?3, content = ?4, cover = ?5, cover_position = ?6,
                     full_width = ?7
                 WHERE id = ?1",
                params![
                    id,
                    page.title,
                    page.icon,
                    page.content,
                    page.cover,
                    page.cover_position,
                    page.full_width
                ],
            )?;
            if updated == 0 {
                return Err(Error::TemplateNotFound);
            }
            id
        }
        None => {
            conn.execute(
                "INSERT INTO page_templates
                     (title, icon, content, cover, cover_position, full_width)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    page.title,
                    page.icon,
                    page.content,
                    page.cover,
                    page.cover_position,
                    page.full_width
                ],
            )?;
            conn.last_insert_rowid()
        }
    };
    Ok(TemplateSummary {
        id,
        title: page.title,
        icon: page.icon,
    })
}

/// Creates a page from a template, at the end of the workspace's root.
pub fn create_page_from_template(
    conn: &mut Connection,
    workspace_id: i64,
    template_id: i64,
) -> Result<Page> {
    let (template, content, cover, cover_position, full_width) = conn
        .query_row(
            "SELECT id, title, icon, content, cover, cover_position, full_width
             FROM page_templates WHERE id = ?1",
            [template_id],
            |row| {
                let template = TemplateSummary {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    icon: row.get(2)?,
                };
                let content: String = row.get(3)?;
                let cover: Option<String> = row.get(4)?;
                let cover_position: f64 = row.get(5)?;
                let full_width: bool = row.get(6)?;
                Ok((template, content, cover, cover_position, full_width))
            },
        )
        .optional()?
        .ok_or(Error::TemplateNotFound)?;
    let Ok(blocks) = serde_json::from_str::<Vec<serde_json::Value>>(&content) else {
        return Err(Error::InvalidContent);
    };
    let plain_text = crate::markdown::plain_text(&blocks);
    let id = pages::create_page(conn, workspace_id, None, &template.title)?.id;
    pages::save_page(conn, id, &template.title, &content, &plain_text)?;
    pages::set_page_icon(conn, id, template.icon.as_deref())?;
    pages::set_page_cover(conn, id, cover.as_deref(), cover_position)?;
    pages::set_page_full_width(conn, id, full_width)?;
    pages::get_page(conn, id)
}

pub fn rename_template(conn: &Connection, id: i64, title: &str) -> Result<()> {
    let updated = conn.execute(
        "UPDATE page_templates SET title = ?2 WHERE id = ?1",
        params![id, title.trim()],
    )?;
    if updated == 0 {
        return Err(Error::TemplateNotFound);
    }
    Ok(())
}

pub fn delete_template(conn: &Connection, id: i64) -> Result<()> {
    if conn.execute("DELETE FROM page_templates WHERE id = ?1", [id])? == 0 {
        return Err(Error::TemplateNotFound);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::search::search_pages;
    use crate::media::{URL_PREFIX, referenced_names};

    const CONTENT: &str = r#"[{"type":"paragraph","content":[{"type":"text","text":"pauta da reunião","styles":{}}]}]"#;

    fn page_with_content(conn: &mut Connection) -> i64 {
        let id = pages::create_page(conn, 1, None, "Reunião").unwrap().id;
        pages::save_page(conn, id, "Reunião", CONTENT, "pauta da reunião").unwrap();
        pages::set_page_icon(conn, id, Some("📋")).unwrap();
        pages::set_page_full_width(conn, id, true).unwrap();
        id
    }

    #[test]
    fn a_template_outlives_its_page_and_makes_equal_ones() {
        let mut conn = open_in_memory().unwrap();
        let source = page_with_content(&mut conn);
        let template = save_template(&conn, source, None).unwrap();
        pages::delete_page(&mut conn, source).unwrap();

        let page = create_page_from_template(&mut conn, 1, template.id).unwrap();
        assert_eq!(page.title, "Reunião");
        assert_eq!(page.icon.as_deref(), Some("📋"));
        assert_eq!(page.content, CONTENT);
        assert!(page.full_width);
        assert_eq!(search_pages(&conn, 1, "pauta").unwrap()[0].id, page.id);
    }

    #[test]
    fn templates_can_be_replaced_renamed_and_deleted() {
        let mut conn = open_in_memory().unwrap();
        let source = page_with_content(&mut conn);
        let id = save_template(&conn, source, None).unwrap().id;
        pages::rename_page(&mut conn, source, "Reunião semanal").unwrap();
        save_template(&conn, source, Some(id)).unwrap();
        let titles = |conn: &Connection| -> Vec<String> {
            let templates = list_templates(conn).unwrap();
            templates.into_iter().map(|t| t.title).collect()
        };
        assert_eq!(titles(&conn), ["Reunião semanal"]);

        rename_template(&conn, id, " Semanal ").unwrap();
        assert_eq!(titles(&conn), ["Semanal"]);

        delete_template(&conn, id).unwrap();
        assert!(titles(&conn).is_empty());
        assert!(matches!(
            delete_template(&conn, id),
            Err(Error::TemplateNotFound)
        ));
        assert!(matches!(
            save_template(&conn, source, Some(id)),
            Err(Error::TemplateNotFound)
        ));
        assert!(matches!(
            create_page_from_template(&mut conn, 1, id),
            Err(Error::TemplateNotFound)
        ));
    }

    #[test]
    fn private_pages_do_not_become_templates() {
        let mut conn = open_in_memory().unwrap();
        let source = page_with_content(&mut conn);
        conn.execute("UPDATE pages SET sealed = 1 WHERE id = ?1", [source])
            .unwrap();
        assert!(matches!(
            save_template(&conn, source, None),
            Err(Error::PrivateTemplate)
        ));
    }

    #[test]
    fn files_of_a_template_are_kept() {
        let mut conn = open_in_memory().unwrap();
        let source = pages::create_page(&mut conn, 1, None, "Capa").unwrap().id;
        let image = |name: &str| format!("{URL_PREFIX}{name}");
        let content = format!(
            r#"[{{"type":"image","props":{{"url":"{}"}}}}]"#,
            image("a-1.png")
        );
        pages::save_page(&mut conn, source, "Capa", &content, "").unwrap();
        pages::set_page_icon(&conn, source, Some(&image("b-2.png"))).unwrap();
        pages::set_page_cover(&conn, source, Some(&image("c-3.png")), 20.0).unwrap();
        let id = save_template(&conn, source, None).unwrap().id;
        pages::delete_page(&mut conn, source).unwrap();

        let names = referenced_names(&conn).unwrap();
        assert!(
            ["a-1.png", "b-2.png", "c-3.png"]
                .iter()
                .all(|n| names.contains(*n))
        );

        delete_template(&conn, id).unwrap();
        assert!(referenced_names(&conn).unwrap().is_empty());
    }
}
