//! Labels: colored badges shown under a page's title. Each workspace has its
//! own set; a page carries any number of its workspace's labels.

use std::collections::HashMap;

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use super::workspaces::{WORKSPACE_COLORS, workspace_exists};
use super::{Error, Result};

/// A workspace's label.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Label {
    pub id: i64,
    pub name: String,
    /// A `WORKSPACE_COLORS` key.
    pub color: String,
}

/// Longest label name accepted, in chars.
const MAX_LABEL_CHARS: usize = 40;

/// Colors given in turn to labels created without one (by the MCP server):
/// the colorful `WORKSPACE_COLORS`, without gray.
const DEFAULT_ROTATION: &[&str] = &["blue", "purple", "green", "orange", "red", "sky", "lilac"];

/// Trims a label name and checks it is not empty or too long.
fn normalize_name(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_LABEL_CHARS {
        return Err(Error::InvalidLabel);
    }
    Ok(name)
}

fn check_color(color: &str) -> Result<()> {
    if WORKSPACE_COLORS.contains(&color) {
        Ok(())
    } else {
        Err(Error::InvalidColor)
    }
}

/// The id of the workspace's label with this name, ignoring case.
fn label_named(conn: &Connection, workspace_id: i64, name: &str) -> Result<Option<i64>> {
    Ok(conn
        .query_row(
            "SELECT id FROM labels WHERE workspace_id = ?1 AND name = ?2 COLLATE NOCASE",
            params![workspace_id, name],
            |row| row.get(0),
        )
        .optional()?)
}

fn label_workspace(conn: &Connection, id: i64) -> Result<i64> {
    conn.query_row(
        "SELECT workspace_id FROM labels WHERE id = ?1",
        [id],
        |row| row.get(0),
    )
    .optional()?
    .ok_or(Error::LabelNotFound)
}

/// A workspace's labels, in the order they were created.
pub fn list_labels(conn: &Connection, workspace_id: i64) -> Result<Vec<Label>> {
    let mut stmt = conn.prepare(
        "SELECT id, name, color FROM labels WHERE workspace_id = ?1 ORDER BY position, id",
    )?;
    let labels = stmt
        .query_map([workspace_id], |row| {
            Ok(Label {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(labels)
}

/// Adds a label at the end of the workspace's labels.
pub fn create_label(
    conn: &Connection,
    workspace_id: i64,
    name: &str,
    color: &str,
) -> Result<Label> {
    let name = normalize_name(name)?;
    check_color(color)?;
    if !workspace_exists(conn, workspace_id)? {
        return Err(Error::WorkspaceNotFound);
    }
    if label_named(conn, workspace_id, name)?.is_some() {
        return Err(Error::LabelExists);
    }
    conn.execute(
        "INSERT INTO labels (workspace_id, name, color, position)
         VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(position), 0) + 1 FROM labels WHERE workspace_id = ?1))",
        params![workspace_id, name, color],
    )?;
    Ok(Label {
        id: conn.last_insert_rowid(),
        name: name.to_string(),
        color: color.to_string(),
    })
}

/// Renames a label and changes its color. An edited label is the user's own,
/// so it stays even when a move brought it and no page carries it any more.
pub fn update_label(conn: &Connection, id: i64, name: &str, color: &str) -> Result<()> {
    let name = normalize_name(name)?;
    check_color(color)?;
    let workspace_id = label_workspace(conn, id)?;
    if label_named(conn, workspace_id, name)?.is_some_and(|other| other != id) {
        return Err(Error::LabelExists);
    }
    conn.execute(
        "UPDATE labels SET name = ?2, color = ?3, carried = 0 WHERE id = ?1",
        params![id, name, color],
    )?;
    Ok(())
}

/// Deletes a label, removing it from every page that carries it.
pub fn delete_label(conn: &Connection, id: i64) -> Result<()> {
    if conn.execute("DELETE FROM labels WHERE id = ?1", [id])? == 0 {
        return Err(Error::LabelNotFound);
    }
    Ok(())
}

/// The label of this name in the workspace, created with the next default
/// color when there is none.
pub fn find_or_create_label(conn: &Connection, workspace_id: i64, name: &str) -> Result<Label> {
    let name = normalize_name(name)?;
    if let Some(id) = label_named(conn, workspace_id, name)? {
        return list_labels(conn, workspace_id)?
            .into_iter()
            .find(|label| label.id == id)
            .ok_or(Error::LabelNotFound);
    }
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM labels WHERE workspace_id = ?1",
        [workspace_id],
        |row| row.get(0),
    )?;
    let color = DEFAULT_ROTATION[count as usize % DEFAULT_ROTATION.len()];
    create_label(conn, workspace_id, name, color)
}

/// Replaces the labels of a page. They must be labels of the page's workspace.
pub fn set_page_labels(conn: &mut Connection, page_id: i64, label_ids: &[i64]) -> Result<()> {
    let tx = conn.transaction()?;
    let workspace_id: i64 = tx
        .query_row(
            "SELECT workspace_id FROM pages WHERE id = ?1",
            [page_id],
            |row| row.get(0),
        )
        .optional()?
        .ok_or(Error::PageNotFound)?;
    for &label_id in label_ids {
        if label_workspace(&tx, label_id)? != workspace_id {
            return Err(Error::LabelNotFound);
        }
    }
    tx.execute("DELETE FROM page_labels WHERE page_id = ?1", [page_id])?;
    for &label_id in label_ids {
        tx.execute(
            "INSERT OR IGNORE INTO page_labels (page_id, label_id) VALUES (?1, ?2)",
            params![page_id, label_id],
        )?;
    }
    tx.commit()?;
    Ok(())
}

/// The labels of a page, in the workspace's order.
pub fn page_labels(conn: &Connection, page_id: i64) -> Result<Vec<Label>> {
    let mut stmt = conn.prepare(
        "SELECT labels.id, labels.name, labels.color
         FROM page_labels JOIN labels ON labels.id = page_labels.label_id
         WHERE page_labels.page_id = ?1
         ORDER BY labels.position, labels.id",
    )?;
    let labels = stmt
        .query_map([page_id], |row| {
            Ok(Label {
                id: row.get(0)?,
                name: row.get(1)?,
                color: row.get(2)?,
            })
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(labels)
}

/// The label ids of every page of a workspace that has labels, by page id,
/// each list in the workspace's order.
pub fn label_ids_by_page(conn: &Connection, workspace_id: i64) -> Result<HashMap<i64, Vec<i64>>> {
    let mut stmt = conn.prepare(
        "SELECT page_labels.page_id, labels.id
         FROM page_labels JOIN labels ON labels.id = page_labels.label_id
         WHERE labels.workspace_id = ?1
         ORDER BY labels.position, labels.id",
    )?;
    let mut by_page: HashMap<i64, Vec<i64>> = HashMap::new();
    let rows = stmt.query_map([workspace_id], |row| Ok((row.get(0)?, row.get(1)?)))?;
    for row in rows {
        let (page_id, label_id) = row?;
        by_page.entry(page_id).or_default().push(label_id);
    }
    Ok(by_page)
}

/// After pages moved to `workspace_id`, swaps the labels they carry from their
/// old workspace for the target's labels of the same name, creating the
/// missing ones with the same color (marked as carried). Carried labels the
/// pages leave behind unused, in the old workspace, are deleted.
pub(crate) fn carry_labels_to_workspace(
    conn: &Connection,
    page_ids: &[i64],
    workspace_id: i64,
) -> Result<()> {
    let mut left: Vec<i64> = Vec::new();
    for &page_id in page_ids {
        let foreign: Vec<Label> = page_labels(conn, page_id)?
            .into_iter()
            .filter(|label| label_workspace(conn, label.id).ok() != Some(workspace_id))
            .collect();
        for label in foreign {
            let target = match label_named(conn, workspace_id, &label.name)? {
                Some(id) => id,
                None => {
                    let created = create_label(conn, workspace_id, &label.name, &label.color)?;
                    conn.execute("UPDATE labels SET carried = 1 WHERE id = ?1", [created.id])?;
                    created.id
                }
            };
            left.push(label.id);
            conn.execute(
                "DELETE FROM page_labels WHERE page_id = ?1 AND label_id = ?2",
                params![page_id, label.id],
            )?;
            conn.execute(
                "INSERT OR IGNORE INTO page_labels (page_id, label_id) VALUES (?1, ?2)",
                params![page_id, target],
            )?;
        }
    }
    for label_id in left {
        conn.execute(
            "DELETE FROM labels
             WHERE id = ?1 AND carried = 1
               AND NOT EXISTS (SELECT 1 FROM page_labels WHERE label_id = ?1)",
            [label_id],
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::pages::{create_page, get_page, list_pages, move_page_to};
    use crate::db::workspaces::{create_workspace, delete_workspace, trash_workspace};

    #[test]
    fn creates_lists_updates_and_deletes_labels() {
        let conn = open_in_memory().unwrap();
        let urgent = create_label(&conn, 1, "  Urgente ", "red").unwrap();
        let reading = create_label(&conn, 1, "Leitura", "blue").unwrap();
        assert_eq!(urgent.name, "Urgente");
        assert_eq!(
            list_labels(&conn, 1).unwrap(),
            vec![urgent.clone(), reading.clone()]
        );

        update_label(&conn, urgent.id, "Importante", "orange").unwrap();
        // Changing only the case of its own name is fine.
        update_label(&conn, reading.id, "leitura", "blue").unwrap();
        let labels = list_labels(&conn, 1).unwrap();
        assert_eq!(
            (labels[0].name.as_str(), labels[0].color.as_str()),
            ("Importante", "orange")
        );
        assert_eq!(labels[1].name, "leitura");

        delete_label(&conn, urgent.id).unwrap();
        assert_eq!(list_labels(&conn, 1).unwrap().len(), 1);
        assert!(matches!(
            delete_label(&conn, urgent.id),
            Err(Error::LabelNotFound)
        ));
    }

    #[test]
    fn validates_names_colors_and_duplicates() {
        let conn = open_in_memory().unwrap();
        let first = create_label(&conn, 1, "Casa", "green").unwrap();
        let other = create_label(&conn, 1, "Trabalho", "blue").unwrap();
        assert!(matches!(
            create_label(&conn, 1, "  ", "green"),
            Err(Error::InvalidLabel)
        ));
        assert!(matches!(
            create_label(&conn, 1, &"x".repeat(41), "green"),
            Err(Error::InvalidLabel)
        ));
        assert!(matches!(
            create_label(&conn, 1, "Novo", "pink"),
            Err(Error::InvalidColor)
        ));
        assert!(matches!(
            create_label(&conn, 1, "CASA", "red"),
            Err(Error::LabelExists)
        ));
        assert!(matches!(
            update_label(&conn, other.id, "casa", "red"),
            Err(Error::LabelExists)
        ));
        assert!(matches!(
            create_label(&conn, 99, "X", "red"),
            Err(Error::WorkspaceNotFound)
        ));
        assert!(matches!(
            update_label(&conn, 99, "X", "red"),
            Err(Error::LabelNotFound)
        ));
        // The same name is fine in another workspace.
        let work = create_workspace(&conn, "Trabalho").unwrap();
        assert_ne!(
            create_label(&conn, work.id, "Casa", "green").unwrap().id,
            first.id
        );
    }

    #[test]
    fn pages_carry_labels_of_their_workspace() {
        let mut conn = open_in_memory().unwrap();
        let page = create_page(&mut conn, 1, None, "P").unwrap();
        let a = create_label(&conn, 1, "A", "red").unwrap();
        let b = create_label(&conn, 1, "B", "blue").unwrap();
        assert!(page.labels.is_empty());

        // Listed in the workspace's order, whatever order they were given in.
        set_page_labels(&mut conn, page.id, &[b.id, a.id]).unwrap();
        assert_eq!(get_page(&conn, page.id).unwrap().labels, vec![a.id, b.id]);
        assert_eq!(list_pages(&conn, 1).unwrap()[0].labels, vec![a.id, b.id]);

        set_page_labels(&mut conn, page.id, &[b.id]).unwrap();
        assert_eq!(get_page(&conn, page.id).unwrap().labels, vec![b.id]);

        // Deleting a label takes it off its pages.
        delete_label(&conn, b.id).unwrap();
        assert!(get_page(&conn, page.id).unwrap().labels.is_empty());

        let work = create_workspace(&conn, "Trabalho").unwrap();
        let foreign = create_label(&conn, work.id, "C", "green").unwrap();
        assert!(matches!(
            set_page_labels(&mut conn, page.id, &[a.id, foreign.id]),
            Err(Error::LabelNotFound)
        ));
        assert!(matches!(
            set_page_labels(&mut conn, 99, &[]),
            Err(Error::PageNotFound)
        ));
    }

    #[test]
    fn find_or_create_reuses_names_and_rotates_colors() {
        let conn = open_in_memory().unwrap();
        let first = find_or_create_label(&conn, 1, "Livros").unwrap();
        assert_eq!(first.color, "blue");
        assert_eq!(find_or_create_label(&conn, 1, " livros ").unwrap(), first);
        assert_eq!(
            find_or_create_label(&conn, 1, "Filmes").unwrap().color,
            "purple"
        );
    }

    #[test]
    fn moving_pages_to_another_workspace_brings_their_labels() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        let existing = create_label(&conn, work.id, "urgente", "gray").unwrap();
        let urgent = create_label(&conn, 1, "Urgente", "red").unwrap();
        let idea = create_label(&conn, 1, "Ideia", "lilac").unwrap();
        let page = create_page(&mut conn, 1, None, "Projeto").unwrap();
        let child = create_page(&mut conn, 1, Some(page.id), "Tarefa").unwrap();
        set_page_labels(&mut conn, page.id, &[urgent.id]).unwrap();
        set_page_labels(&mut conn, child.id, &[urgent.id, idea.id]).unwrap();

        move_page_to(&mut conn, page.id, work.id, None).unwrap();

        // A label of the same name is reused; a missing one is created.
        assert_eq!(get_page(&conn, page.id).unwrap().labels, vec![existing.id]);
        let labels = list_labels(&conn, work.id).unwrap();
        assert_eq!(labels.len(), 2);
        assert_eq!(
            (labels[1].name.as_str(), labels[1].color.as_str()),
            ("Ideia", "lilac")
        );
        assert_eq!(
            get_page(&conn, child.id).unwrap().labels,
            vec![existing.id, labels[1].id]
        );
        // The old workspace keeps its labels.
        assert_eq!(list_labels(&conn, 1).unwrap().len(), 2);
    }

    #[test]
    fn moving_pages_back_removes_the_labels_the_move_created() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        let tech = create_label(&conn, 1, "Tech", "green").unwrap();
        let page = create_page(&mut conn, 1, None, "Artigo").unwrap();
        set_page_labels(&mut conn, page.id, &[tech.id]).unwrap();

        move_page_to(&mut conn, page.id, work.id, None).unwrap();
        assert_eq!(list_labels(&conn, work.id).unwrap().len(), 1);
        move_page_to(&mut conn, page.id, 1, None).unwrap();

        // The label the move created is gone; the page has the original back.
        assert!(list_labels(&conn, work.id).unwrap().is_empty());
        assert_eq!(get_page(&conn, page.id).unwrap().labels, vec![tech.id]);
        // The user's own label stays in its workspace even when unused.
        move_page_to(&mut conn, page.id, work.id, None).unwrap();
        assert_eq!(list_labels(&conn, 1).unwrap(), vec![tech.clone()]);
    }

    #[test]
    fn carried_labels_stay_while_used_or_once_edited() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        let tech = create_label(&conn, 1, "Tech", "green").unwrap();
        let page = create_page(&mut conn, 1, None, "Artigo").unwrap();
        set_page_labels(&mut conn, page.id, &[tech.id]).unwrap();
        move_page_to(&mut conn, page.id, work.id, None).unwrap();
        let carried = list_labels(&conn, work.id).unwrap()[0].clone();

        // Another page there uses it: it stays when the first page leaves.
        let other = create_page(&mut conn, work.id, None, "Outro").unwrap();
        set_page_labels(&mut conn, other.id, &[carried.id]).unwrap();
        move_page_to(&mut conn, page.id, 1, None).unwrap();
        assert_eq!(list_labels(&conn, work.id).unwrap().len(), 1);

        // Once edited it is the user's own and stays even unused.
        update_label(&conn, carried.id, "Tecnologia", "blue").unwrap();
        move_page_to(&mut conn, other.id, 1, None).unwrap();
        assert_eq!(list_labels(&conn, work.id).unwrap().len(), 1);
    }

    #[test]
    fn deleting_a_workspace_deletes_its_labels() {
        let mut conn = open_in_memory().unwrap();
        let work = create_workspace(&conn, "Trabalho").unwrap();
        create_label(&conn, work.id, "A", "red").unwrap();
        trash_workspace(&mut conn, work.id).unwrap();
        delete_workspace(&mut conn, work.id).unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM labels", [], |row| row.get(0))
            .unwrap();
        assert_eq!(count, 0);
    }
}
