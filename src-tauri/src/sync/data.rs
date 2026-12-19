//! What two devices exchange when they sync, and how a device takes in what
//! the other sent.
//!
//! Each side lists every synced row it has, and every row it deleted for
//! good, by uid with the time of its latest change (a `Manifest`). Comparing
//! the two lists tells each side what the other lacks: for each uid the
//! latest change wins, and a deletion wins a tie. The rows are sent whole
//! (`Changes`), with ids between rows given as uids, as row ids are local.
//!
//! Not synced: each workspace's home screen, which suits the screen it was
//! made on, the page history, and the activity map.

use std::collections::{HashMap, HashSet};

use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::db::{Result, links, versions};
use crate::markdown::plain_text;

/// Uid to the time of its latest change, for the rows a device has and the
/// rows it deleted.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Manifest {
    pub rows: HashMap<String, i64>,
    pub deleted: HashMap<String, i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceRow {
    pub uid: String,
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub theme: Option<String>,
    pub favorite: bool,
    pub position: f64,
    pub created_at: i64,
    pub changed_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LabelRow {
    pub uid: String,
    pub workspace: String,
    pub name: String,
    pub color: String,
    pub position: f64,
    pub carried: bool,
    pub changed_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageRow {
    pub uid: String,
    pub workspace: String,
    pub parent: Option<String>,
    pub title: String,
    pub icon: Option<String>,
    /// BlockNote JSON, its page links pointing at uids.
    pub content: String,
    pub position: f64,
    pub cover: Option<String>,
    pub cover_position: f64,
    pub full_width: bool,
    pub favorite: bool,
    pub labels: Vec<String>,
    pub deleted_at: Option<i64>,
    pub created_at: i64,
    pub updated_at: i64,
    pub changed_at: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventRow {
    pub uid: String,
    pub workspace: String,
    pub title: String,
    pub start_date: String,
    pub end_date: String,
    pub start_time: Option<String>,
    pub end_time: Option<String>,
    pub notes: String,
    pub color: Option<String>,
    pub recurrence: Option<String>,
    pub reminder: Option<i64>,
    pub exceptions: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
    pub changed_at: i64,
}

/// Rows one device sends the other.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Changes {
    pub workspaces: Vec<WorkspaceRow>,
    pub labels: Vec<LabelRow>,
    pub pages: Vec<PageRow>,
    pub events: Vec<EventRow>,
    /// Uids deleted for good, with when and the uid of their workspace.
    pub deleted: Vec<(String, i64, Option<String>)>,
}

/// How many rows a device took in.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Applied {
    pub pages: usize,
    pub events: usize,
    pub other: usize,
}

impl Applied {
    pub fn add(&mut self, other: Applied) {
        self.pages += other.pages;
        self.events += other.events;
        self.other += other.other;
    }
}

const SYNCED_TABLES: [&str; 4] = ["workspaces", "labels", "pages", "events"];

/// The rows and deletions of the workspaces in `scope` (by uid), or of all
/// of them for `None`. A deletion that names no workspace (a row deleted
/// with its whole workspace) goes only with all of them.
pub fn manifest(conn: &Connection, scope: Option<&HashSet<String>>) -> Result<Manifest> {
    let in_scope = |workspace: Option<&String>| match scope {
        None => true,
        Some(scope) => workspace.is_some_and(|uid| scope.contains(uid)),
    };
    let mut manifest = Manifest::default();
    for table in SYNCED_TABLES {
        let sql = if table == "workspaces" {
            "SELECT uid, changed_at, uid FROM workspaces".to_string()
        } else {
            format!(
                "SELECT t.uid, t.changed_at, w.uid FROM {table} AS t JOIN workspaces AS w ON w.id = t.workspace_id"
            )
        };
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?, row.get(2)?))
        })?;
        for row in rows {
            let (uid, changed_at, workspace): (String, i64, Option<String>) = row?;
            if in_scope(workspace.as_ref()) {
                manifest.rows.insert(uid, changed_at);
            }
        }
    }
    let mut stmt = conn.prepare("SELECT uid, deleted_at, workspace_uid FROM sync_tombstones")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?, row.get(2)?))
    })?;
    for row in rows {
        let (uid, deleted_at, workspace): (String, i64, Option<String>) = row?;
        if in_scope(workspace.as_ref()) {
            manifest.deleted.insert(uid, deleted_at);
        }
    }
    Ok(manifest)
}

/// A device's state of one uid: a row changed at, or deleted at, a time.
#[derive(Clone, Copy)]
enum State {
    Row(i64),
    Deleted(i64),
}

impl State {
    fn of(manifest: &Manifest, uid: &str) -> Option<State> {
        let row = manifest.rows.get(uid).map(|t| State::Row(*t));
        let deleted = manifest.deleted.get(uid).map(|t| State::Deleted(*t));
        match (row, deleted) {
            (Some(row), Some(deleted)) => Some(if deleted.beats(row) { deleted } else { row }),
            (row, deleted) => row.or(deleted),
        }
    }

    /// Whether this state is newer: the latest change wins, a deletion a tie.
    fn beats(self, other: State) -> bool {
        match (self, other) {
            (State::Row(a), State::Row(b)) => a > b,
            (State::Deleted(_), State::Deleted(_)) => false,
            (State::Deleted(a), State::Row(b)) => a >= b,
            (State::Row(a), State::Deleted(b)) => a > b,
        }
    }
}

/// The uids in `mine` whose state there is newer than in `theirs`.
pub fn newer(mine: &Manifest, theirs: &Manifest) -> HashSet<String> {
    let mut uids = HashSet::new();
    for uid in mine.rows.keys().chain(mine.deleted.keys()) {
        let Some(state) = State::of(mine, uid) else {
            continue;
        };
        let newer = match State::of(theirs, uid) {
            Some(other) => state.beats(other),
            // A row the other side never had; a deletion of one it never had
            // still goes, so the row cannot come back from a third device.
            None => true,
        };
        if newer {
            uids.insert(uid.clone());
        }
    }
    uids
}

/// Uid of each row id of `table`.
fn uids_by_id(conn: &Connection, table: &str) -> Result<HashMap<i64, String>> {
    let mut stmt = conn.prepare(&format!("SELECT id, uid FROM {table}"))?;
    let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

/// The rows and deletions named in `uids`.
pub fn export(conn: &Connection, uids: &HashSet<String>) -> Result<Changes> {
    let mut changes = Changes::default();
    if uids.is_empty() {
        return Ok(changes);
    }
    let workspace_uids = uids_by_id(conn, "workspaces")?;
    let page_uids = uids_by_id(conn, "pages")?;
    let label_uids = uids_by_id(conn, "labels")?;

    let mut stmt = conn.prepare(
        "SELECT uid, name, icon, color, theme, favorite, position, created_at, changed_at FROM workspaces",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(WorkspaceRow {
            uid: row.get(0)?,
            name: row.get(1)?,
            icon: row.get(2)?,
            color: row.get(3)?,
            theme: row.get(4)?,
            favorite: row.get(5)?,
            position: row.get(6)?,
            created_at: row.get(7)?,
            changed_at: row.get(8)?,
        })
    })?;
    for row in rows {
        let row = row?;
        if uids.contains(&row.uid) {
            changes.workspaces.push(row);
        }
    }

    let mut stmt = conn.prepare(
        "SELECT uid, workspace_id, name, color, position, carried, changed_at FROM labels",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, i64>(1)?,
            row.get::<_, String>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, f64>(4)?,
            row.get::<_, bool>(5)?,
            row.get::<_, i64>(6)?,
        ))
    })?;
    for row in rows {
        let (uid, workspace_id, name, color, position, carried, changed_at) = row?;
        if !uids.contains(&uid) {
            continue;
        }
        let Some(workspace) = workspace_uids.get(&workspace_id).cloned() else {
            continue;
        };
        changes.labels.push(LabelRow {
            uid,
            workspace,
            name,
            color,
            position,
            carried,
            changed_at,
        });
    }

    let mut page_labels: HashMap<i64, Vec<String>> = HashMap::new();
    let mut stmt = conn.prepare("SELECT page_id, label_id FROM page_labels")?;
    let rows = stmt.query_map([], |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)))?;
    for row in rows {
        let (page_id, label_id) = row?;
        if let Some(uid) = label_uids.get(&label_id) {
            page_labels.entry(page_id).or_default().push(uid.clone());
        }
    }

    let mut stmt = conn.prepare(
        "SELECT id, uid, workspace_id, parent_id, title, icon, content, position, cover,
                cover_position, full_width, favorite, deleted_at, created_at, updated_at, changed_at
         FROM pages",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let uid: String = row.get(1)?;
        if !uids.contains(&uid) {
            continue;
        }
        let id: i64 = row.get(0)?;
        let Some(workspace) = workspace_uids.get(&row.get::<_, i64>(2)?).cloned() else {
            continue;
        };
        let parent = row
            .get::<_, Option<i64>>(3)?
            .and_then(|id| page_uids.get(&id).cloned());
        let content: String = row.get(6)?;
        changes.pages.push(PageRow {
            uid,
            workspace,
            parent,
            title: row.get(4)?,
            icon: row.get(5)?,
            content: links_to_uids(&content, &page_uids),
            position: row.get(7)?,
            cover: row.get(8)?,
            cover_position: row.get(9)?,
            full_width: row.get(10)?,
            favorite: row.get(11)?,
            labels: page_labels.remove(&id).unwrap_or_default(),
            deleted_at: row.get(12)?,
            created_at: row.get(13)?,
            updated_at: row.get(14)?,
            changed_at: row.get(15)?,
        });
    }

    let mut exceptions: HashMap<i64, Vec<String>> = HashMap::new();
    let mut stmt = conn.prepare("SELECT event_id, date FROM event_exceptions ORDER BY date")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })?;
    for row in rows {
        let (event_id, date) = row?;
        exceptions.entry(event_id).or_default().push(date);
    }

    let mut stmt = conn.prepare(
        "SELECT id, uid, workspace_id, title, start_date, end_date, start_time, end_time, notes,
                color, recurrence, reminder, created_at, updated_at, changed_at
         FROM events",
    )?;
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let uid: String = row.get(1)?;
        if !uids.contains(&uid) {
            continue;
        }
        let id: i64 = row.get(0)?;
        let Some(workspace) = workspace_uids.get(&row.get::<_, i64>(2)?).cloned() else {
            continue;
        };
        changes.events.push(EventRow {
            uid,
            workspace,
            title: row.get(3)?,
            start_date: row.get(4)?,
            end_date: row.get(5)?,
            start_time: row.get(6)?,
            end_time: row.get(7)?,
            notes: row.get(8)?,
            color: row.get(9)?,
            recurrence: row.get(10)?,
            reminder: row.get(11)?,
            exceptions: exceptions.remove(&id).unwrap_or_default(),
            created_at: row.get(12)?,
            updated_at: row.get(13)?,
            changed_at: row.get(14)?,
        });
    }

    let mut stmt = conn.prepare("SELECT uid, deleted_at, workspace_uid FROM sync_tombstones")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?, row.get(2)?))
    })?;
    for row in rows {
        let (uid, deleted_at, workspace) = row?;
        if uids.contains(&uid) {
            changes.deleted.push((uid, deleted_at, workspace));
        }
    }
    Ok(changes)
}

/// The page's content with each page link's id swapped for the linked
/// page's uid. A link to no page stays as it is.
fn links_to_uids(content: &str, page_uids: &HashMap<i64, String>) -> String {
    let Ok(mut document) = serde_json::from_str::<Value>(content) else {
        return content.to_string();
    };
    let mut changed = false;
    links::visit_page_links(&mut document, &mut |props| {
        if let Some(uid) = props
            .get("pageId")
            .and_then(Value::as_i64)
            .and_then(|id| page_uids.get(&id))
        {
            props.insert("pageId".into(), Value::from(uid.clone()));
            changed = true;
        }
    });
    if changed {
        document.to_string()
    } else {
        content.to_string()
    }
}

/// The other way: each page link's uid back to this device's id for that
/// page, or 0 (a link known only by its title) for a page it does not have.
fn links_to_ids(document: &mut Value, page_ids: &impl Fn(&str) -> Option<i64>) {
    links::visit_page_links(document, &mut |props| {
        if let Some(uid) = props.get("pageId").and_then(Value::as_str) {
            let id = page_ids(uid).unwrap_or(0);
            props.insert("pageId".into(), Value::from(id));
        }
    });
}

/// Row id for a uid, in this device's tables, after the renames of `aliases`.
struct Ids<'a> {
    tx: &'a Transaction<'a>,
    aliases: HashMap<String, i64>,
}

impl Ids<'_> {
    fn get(&self, table: &str, uid: &str) -> Result<Option<i64>> {
        if let Some(id) = self.aliases.get(uid) {
            return Ok(Some(*id));
        }
        Ok(self
            .tx
            .query_row(
                &format!("SELECT id FROM {table} WHERE uid = ?1"),
                [uid],
                |row| row.get(0),
            )
            .optional()?)
    }

    fn changed_at(&self, table: &str, uid: &str) -> Result<Option<(i64, i64)>> {
        Ok(self
            .tx
            .query_row(
                &format!("SELECT id, changed_at FROM {table} WHERE uid = ?1"),
                [uid],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?)
    }
}

/// While rows are written, their change time is this, and only at the end
/// the one they came with. A change time that differs from the row's
/// current one keeps the triggers from setting it to now.
const WRITING: i64 = -1;

/// Takes in rows sent by another device: each one whose change is newer than
/// this device's own, and each deletion newer than the row it deletes.
pub fn apply(conn: &mut Connection, changes: &Changes) -> Result<Applied> {
    let tx = conn.transaction()?;
    let mut applied = Applied::default();
    let mut ids = Ids {
        tx: &tx,
        aliases: HashMap::new(),
    };

    for row in &changes.workspaces {
        if apply_workspace(&mut ids, row)? {
            applied.other += 1;
        }
    }
    for row in &changes.labels {
        if apply_label(&mut ids, row)? {
            applied.other += 1;
        }
    }

    // Pages in two passes, as a page may come before its parent or before a
    // page it links to: first each row with its own fields, then its parent,
    // content and labels, which name other rows.
    let mut written = Vec::new();
    for row in &changes.pages {
        if let Some(id) = write_page_fields(&ids, row)? {
            written.push((id, row));
        }
    }
    for (id, row) in &written {
        finish_page(&ids, *id, row)?;
    }
    if !written.is_empty() {
        break_cycles(&tx)?;
    }
    applied.pages += written.len();

    for row in &changes.events {
        if apply_event(&ids, row)? {
            applied.events += 1;
        }
    }

    for (uid, deleted_at, workspace) in &changes.deleted {
        if apply_deletion(&tx, uid, *deleted_at, workspace.as_deref())? {
            applied.other += 1;
        }
    }
    drop(ids);
    tx.commit()?;
    Ok(applied)
}

fn same_name_uid(
    tx: &Transaction,
    sql: &str,
    args: impl rusqlite::Params,
) -> Result<Option<(i64, String)>> {
    Ok(tx
        .query_row(sql, args, |row| Ok((row.get(0)?, row.get(1)?)))
        .optional()?)
}

/// Two devices that made a workspace or a label of the same name each
/// before syncing (as every device starts with "My workspace") end up with
/// one: both keep the smaller uid. When the incoming uid is the smaller,
/// the local row takes it; otherwise the incoming uid stands for the local
/// row from now on (`aliases`), and the other device takes the local uid
/// when this one sends its row.
fn merge_by_name(
    ids: &mut Ids,
    table: &str,
    local: Option<(i64, String)>,
    uid: &str,
) -> Result<()> {
    let Some((id, local_uid)) = local else {
        return Ok(());
    };
    if local_uid == uid {
        return Ok(());
    }
    if uid < local_uid.as_str() {
        ids.tx.execute(
            &format!("UPDATE {table} SET uid = ?2 WHERE id = ?1"),
            params![id, uid],
        )?;
        if table == "workspaces" {
            // What named the workspace by its old uid now names it by the new one.
            ids.tx.execute(
                "UPDATE OR IGNORE sync_scope SET workspace_uid = ?2 WHERE workspace_uid = ?1",
                params![local_uid, uid],
            )?;
            ids.tx.execute(
                "DELETE FROM sync_scope WHERE workspace_uid = ?1",
                [&local_uid],
            )?;
            ids.tx.execute(
                "UPDATE sync_tombstones SET workspace_uid = ?2 WHERE workspace_uid = ?1",
                params![local_uid, uid],
            )?;
        }
    } else {
        ids.aliases.insert(uid.to_string(), id);
    }
    Ok(())
}

fn apply_workspace(ids: &mut Ids, row: &WorkspaceRow) -> Result<bool> {
    if ids.get("workspaces", &row.uid)?.is_none() {
        let local = same_name_uid(
            ids.tx,
            "SELECT id, uid FROM workspaces WHERE trim(name) = trim(?1) COLLATE NOCASE ORDER BY id LIMIT 1",
            [&row.name],
        )?;
        merge_by_name(ids, "workspaces", local, &row.uid)?;
        if ids.aliases.contains_key(&row.uid) {
            return Ok(false);
        }
    }
    match ids.changed_at("workspaces", &row.uid)? {
        Some((_, changed_at)) if changed_at >= row.changed_at => Ok(false),
        Some((id, _)) => {
            ids.tx.execute(
                "UPDATE workspaces SET name = ?2, icon = ?3, color = ?4, theme = ?5, favorite = ?6,
                     position = ?7, changed_at = ?8
                 WHERE id = ?1",
                params![
                    id,
                    row.name,
                    row.icon,
                    row.color,
                    row.theme,
                    row.favorite,
                    row.position,
                    row.changed_at
                ],
            )?;
            Ok(true)
        }
        None => {
            ids.tx.execute(
                "INSERT INTO workspaces (uid, name, icon, color, theme, favorite, position, created_at, changed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    row.uid, row.name, row.icon, row.color, row.theme, row.favorite, row.position,
                    row.created_at, row.changed_at
                ],
            )?;
            ids.tx
                .execute("DELETE FROM sync_tombstones WHERE uid = ?1", [&row.uid])?;
            Ok(true)
        }
    }
}

fn apply_label(ids: &mut Ids, row: &LabelRow) -> Result<bool> {
    let Some(workspace_id) = ids.get("workspaces", &row.workspace)? else {
        return Ok(false);
    };
    if ids.get("labels", &row.uid)?.is_none() {
        let local = same_name_uid(
            ids.tx,
            "SELECT id, uid FROM labels WHERE workspace_id = ?1 AND name = ?2 COLLATE NOCASE",
            params![workspace_id, row.name],
        )?;
        merge_by_name(ids, "labels", local, &row.uid)?;
        if ids.aliases.contains_key(&row.uid) {
            return Ok(false);
        }
    }
    match ids.changed_at("labels", &row.uid)? {
        Some((_, changed_at)) if changed_at >= row.changed_at => Ok(false),
        Some((id, _)) => {
            // A label renamed to the name of another one there keeps its name.
            let taken: bool = ids.tx.query_row(
                "SELECT EXISTS (SELECT 1 FROM labels
                     WHERE workspace_id = ?1 AND name = ?2 COLLATE NOCASE AND id <> ?3)",
                params![workspace_id, row.name, id],
                |r| r.get(0),
            )?;
            ids.tx.execute(
                "UPDATE labels SET workspace_id = ?2, name = CASE WHEN ?3 THEN name ELSE ?4 END,
                     color = ?5, position = ?6, carried = ?7, changed_at = ?8
                 WHERE id = ?1",
                params![
                    id,
                    workspace_id,
                    taken,
                    row.name,
                    row.color,
                    row.position,
                    row.carried,
                    row.changed_at
                ],
            )?;
            Ok(true)
        }
        None => {
            ids.tx.execute(
                "INSERT INTO labels (uid, workspace_id, name, color, position, carried, changed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    row.uid,
                    workspace_id,
                    row.name,
                    row.color,
                    row.position,
                    row.carried,
                    row.changed_at
                ],
            )?;
            ids.tx
                .execute("DELETE FROM sync_tombstones WHERE uid = ?1", [&row.uid])?;
            Ok(true)
        }
    }
}

/// First pass of a page: its own fields, if the incoming row is newer.
/// Returns the page's id when it was written.
fn write_page_fields(ids: &Ids, row: &PageRow) -> Result<Option<i64>> {
    let Some(workspace_id) = ids.get("workspaces", &row.workspace)? else {
        return Ok(None);
    };
    match ids.changed_at("pages", &row.uid)? {
        Some((_, changed_at)) if changed_at >= row.changed_at => Ok(None),
        Some((id, _)) => {
            ids.tx.execute(
                "UPDATE pages SET workspace_id = ?2, icon = ?3, position = ?4, cover = ?5,
                     cover_position = ?6, full_width = ?7, favorite = ?8, deleted_at = ?9,
                     updated_at = ?10, changed_at = ?11
                 WHERE id = ?1",
                params![
                    id,
                    workspace_id,
                    row.icon,
                    row.position,
                    row.cover,
                    row.cover_position,
                    row.full_width,
                    row.favorite,
                    row.deleted_at,
                    row.updated_at,
                    WRITING
                ],
            )?;
            Ok(Some(id))
        }
        None => {
            ids.tx.execute(
                "INSERT INTO pages (uid, workspace_id, parent_id, title, icon, content, position, cover,
                     cover_position, full_width, favorite, deleted_at, created_at, updated_at, changed_at)
                 VALUES (?1, ?2, NULL, ?3, ?4, '[]', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                params![
                    row.uid, workspace_id, row.title, row.icon, row.position, row.cover, row.cover_position,
                    row.full_width, row.favorite, row.deleted_at, row.created_at, row.updated_at, WRITING
                ],
            )?;
            let id = ids.tx.last_insert_rowid();
            ids.tx.execute(
                "INSERT INTO pages_fts (rowid, title, body) VALUES (?1, ?2, '')",
                params![id, row.title],
            )?;
            ids.tx
                .execute("DELETE FROM sync_tombstones WHERE uid = ?1", [&row.uid])?;
            Ok(Some(id))
        }
    }
}

/// Second pass: parent, title and content, labels, and at last the change
/// time the row came with. What the page held before goes to its history.
fn finish_page(ids: &Ids, id: i64, row: &PageRow) -> Result<()> {
    let tx = ids.tx;
    let workspace_id: i64 =
        tx.query_row("SELECT workspace_id FROM pages WHERE id = ?1", [id], |r| {
            r.get(0)
        })?;
    // A parent this device lacks, or one now in another workspace: the page
    // goes to the top.
    let parent_id = match &row.parent {
        Some(uid) => ids.get("pages", uid)?.filter(|parent| {
            tx.query_row(
                "SELECT workspace_id FROM pages WHERE id = ?1",
                [parent],
                |r| r.get::<_, i64>(0),
            )
            .is_ok_and(|w| w == workspace_id)
        }),
        None => None,
    };
    let mut document =
        serde_json::from_str::<Value>(&row.content).unwrap_or(Value::Array(Vec::new()));
    links_to_ids(&mut document, &|uid| ids.get("pages", uid).ok().flatten());
    let content = document.to_string();
    versions::before_save(
        tx,
        id,
        &row.title,
        &content,
        versions::Keep::Always,
        versions::now_ms(),
    )?;

    tx.execute("DELETE FROM page_labels WHERE page_id = ?1", [id])?;
    for uid in &row.labels {
        if let Some(label_id) = ids.get("labels", uid)? {
            tx.execute(
                "INSERT OR IGNORE INTO page_labels (page_id, label_id) VALUES (?1, ?2)",
                params![id, label_id],
            )?;
        }
    }
    tx.execute(
        "UPDATE pages SET parent_id = ?2, title = ?3, content = ?4, changed_at = ?5 WHERE id = ?1",
        params![id, parent_id, row.title, content, row.changed_at],
    )?;
    let blocks = document.as_array().map(Vec::as_slice).unwrap_or_default();
    tx.execute("DELETE FROM pages_fts WHERE rowid = ?1", [id])?;
    tx.execute(
        "INSERT INTO pages_fts (rowid, title, body) VALUES (?1, ?2, ?3)",
        params![id, row.title, plain_text(blocks)],
    )?;
    links::replace_links(tx, id, &document)?;
    Ok(())
}

/// Moves made on two devices can put two pages each under the other: such a
/// page goes to the top.
fn break_cycles(tx: &Transaction) -> Result<()> {
    let parents: HashMap<i64, i64> = {
        let mut stmt = tx.prepare("SELECT id, parent_id FROM pages WHERE parent_id IS NOT NULL")?;
        let rows = stmt.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    for start in parents.keys() {
        let mut seen = HashSet::new();
        let mut current = *start;
        while let Some(parent) = parents.get(&current) {
            if !seen.insert(current) {
                tx.execute("UPDATE pages SET parent_id = NULL WHERE id = ?1", [current])?;
                break;
            }
            current = *parent;
        }
    }
    Ok(())
}

fn apply_event(ids: &Ids, row: &EventRow) -> Result<bool> {
    let Some(workspace_id) = ids.get("workspaces", &row.workspace)? else {
        return Ok(false);
    };
    let id = match ids.changed_at("events", &row.uid)? {
        Some((_, changed_at)) if changed_at >= row.changed_at => return Ok(false),
        Some((id, _)) => {
            ids.tx.execute(
                "UPDATE events SET workspace_id = ?2, title = ?3, start_date = ?4, end_date = ?5,
                     start_time = ?6, end_time = ?7, notes = ?8, color = ?9, recurrence = ?10,
                     reminder = ?11, updated_at = ?12, changed_at = ?13
                 WHERE id = ?1",
                params![
                    id,
                    workspace_id,
                    row.title,
                    row.start_date,
                    row.end_date,
                    row.start_time,
                    row.end_time,
                    row.notes,
                    row.color,
                    row.recurrence,
                    row.reminder,
                    row.updated_at,
                    WRITING
                ],
            )?;
            id
        }
        None => {
            ids.tx.execute(
                "INSERT INTO events (uid, workspace_id, title, start_date, end_date, start_time, end_time,
                     notes, color, recurrence, reminder, created_at, updated_at, changed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                params![
                    row.uid, workspace_id, row.title, row.start_date, row.end_date, row.start_time,
                    row.end_time, row.notes, row.color, row.recurrence, row.reminder, row.created_at,
                    row.updated_at, WRITING
                ],
            )?;
            ids.tx
                .execute("DELETE FROM sync_tombstones WHERE uid = ?1", [&row.uid])?;
            ids.tx.last_insert_rowid()
        }
    };
    ids.tx
        .execute("DELETE FROM event_exceptions WHERE event_id = ?1", [id])?;
    for date in &row.exceptions {
        ids.tx.execute(
            "INSERT OR IGNORE INTO event_exceptions (event_id, date) VALUES (?1, ?2)",
            params![id, date],
        )?;
    }
    ids.tx.execute(
        "UPDATE events SET changed_at = ?2 WHERE id = ?1",
        params![id, row.changed_at],
    )?;
    Ok(true)
}

/// Deletes the row with `uid`, unless it changed here after `deleted_at`.
/// The last workspace stays, as the app always has one.
fn apply_deletion(
    tx: &Transaction,
    uid: &str,
    deleted_at: i64,
    workspace: Option<&str>,
) -> Result<bool> {
    for table in SYNCED_TABLES {
        let found: Option<(i64, i64)> = tx
            .query_row(
                &format!("SELECT id, changed_at FROM {table} WHERE uid = ?1"),
                [uid],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()?;
        let Some((id, changed_at)) = found else {
            continue;
        };
        if changed_at > deleted_at {
            return Ok(false);
        }
        if table == "workspaces" {
            let count: i64 = tx.query_row("SELECT count(*) FROM workspaces", [], |r| r.get(0))?;
            if count <= 1 {
                return Ok(false);
            }
            tx.execute(
                "DELETE FROM pages_fts WHERE rowid IN (SELECT id FROM pages WHERE workspace_id = ?1)",
                [id],
            )?;
        }
        if table == "pages" {
            tx.execute(
                "WITH RECURSIVE subtree (id) AS (
                     SELECT ?1 UNION SELECT pages.id FROM pages JOIN subtree ON pages.parent_id = subtree.id
                 )
                 DELETE FROM pages_fts WHERE rowid IN (SELECT id FROM subtree)",
                [id],
            )?;
        }
        tx.execute(&format!("DELETE FROM {table} WHERE id = ?1"), [id])?;
        tx.execute(
            "INSERT OR REPLACE INTO sync_tombstones (uid, deleted_at, workspace_uid) VALUES (?1, ?2, ?3)",
            params![uid, deleted_at, workspace],
        )?;
        return Ok(true);
    }
    // Never had it: remember the deletion, so the row cannot come back.
    tx.execute(
        "INSERT INTO sync_tombstones (uid, deleted_at, workspace_uid) VALUES (?1, ?2, ?3)
         ON CONFLICT (uid) DO UPDATE SET deleted_at = max(deleted_at, excluded.deleted_at)",
        params![uid, deleted_at, workspace],
    )?;
    Ok(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{labels, open_in_memory, pages};

    /// Syncs `a` and `b` as the two sides of a sync do.
    fn sync(a: &mut Connection, b: &mut Connection) {
        let (ma, mb) = (manifest(a, None).unwrap(), manifest(b, None).unwrap());
        let to_b = export(a, &newer(&ma, &mb)).unwrap();
        let to_a = export(b, &newer(&mb, &ma)).unwrap();
        apply(b, &to_b).unwrap();
        apply(a, &to_a).unwrap();
    }

    fn titles(conn: &Connection) -> Vec<String> {
        let mut stmt = conn
            .prepare("SELECT title FROM pages ORDER BY title")
            .unwrap();
        stmt.query_map([], |r| r.get(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect()
    }

    fn id_of(conn: &Connection, title: &str) -> i64 {
        conn.query_row("SELECT id FROM pages WHERE title = ?1", [title], |r| {
            r.get(0)
        })
        .unwrap()
    }

    fn content_of(conn: &Connection, title: &str) -> String {
        conn.query_row("SELECT content FROM pages WHERE title = ?1", [title], |r| {
            r.get(0)
        })
        .unwrap()
    }

    fn workspace_count(conn: &Connection) -> i64 {
        conn.query_row("SELECT count(*) FROM workspaces", [], |r| r.get(0))
            .unwrap()
    }

    fn settle() {
        std::thread::sleep(std::time::Duration::from_millis(5));
    }

    #[test]
    fn pages_made_on_each_side_reach_the_other_in_one_shared_first_workspace() {
        let (mut a, mut b) = (open_in_memory().unwrap(), open_in_memory().unwrap());
        pages::create_page(&mut a, 1, None, "From A").unwrap();
        pages::create_page(&mut b, 1, None, "From B").unwrap();

        sync(&mut a, &mut b);
        sync(&mut a, &mut b);

        assert_eq!(titles(&a), ["From A", "From B"]);
        assert_eq!(titles(&b), ["From A", "From B"]);
        assert_eq!(workspace_count(&a), 1);
        assert_eq!(workspace_count(&b), 1);
        assert_eq!(manifest(&a, None).unwrap(), manifest(&b, None).unwrap());
        let found = crate::db::search::search_pages(&b, 1, "From").unwrap();
        assert_eq!(found.len(), 2);
    }

    #[test]
    fn the_latest_edit_wins_and_the_other_goes_to_the_history() {
        let (mut a, mut b) = (open_in_memory().unwrap(), open_in_memory().unwrap());
        let page = pages::create_page(&mut a, 1, None, "Notes").unwrap();
        sync(&mut a, &mut b);
        let on_b = id_of(&b, "Notes");

        pages::save_page(
            &mut a,
            page.id,
            "Notes",
            r#"[{"id":"x","type":"paragraph","content":"older"}]"#,
            "older",
        )
        .unwrap();
        settle();
        pages::save_page(
            &mut b,
            on_b,
            "Notes",
            r#"[{"id":"y","type":"paragraph","content":"newer"}]"#,
            "newer",
        )
        .unwrap();
        sync(&mut a, &mut b);

        assert!(content_of(&a, "Notes").contains("newer"));
        assert!(content_of(&b, "Notes").contains("newer"));
        let kept: i64 = a
            .query_row(
                "SELECT count(*) FROM page_versions WHERE content LIKE '%older%'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(kept, 1);
    }

    #[test]
    fn a_page_deleted_for_good_goes_from_both_and_does_not_come_back() {
        let (mut a, mut b) = (open_in_memory().unwrap(), open_in_memory().unwrap());
        let parent = pages::create_page(&mut a, 1, None, "Parent").unwrap();
        pages::create_page(&mut a, 1, Some(parent.id), "Child").unwrap();
        sync(&mut a, &mut b);
        assert_eq!(titles(&b), ["Child", "Parent"]);

        pages::delete_page(&mut a, parent.id).unwrap();
        sync(&mut a, &mut b);
        sync(&mut a, &mut b);

        assert!(titles(&a).is_empty());
        assert!(titles(&b).is_empty());
    }

    #[test]
    fn subpages_and_links_point_at_the_same_pages_on_the_other_side() {
        let (mut a, mut b) = (open_in_memory().unwrap(), open_in_memory().unwrap());
        // Pages already on B, so A's pages get other ids there.
        pages::create_page(&mut b, 1, None, "B one").unwrap();
        pages::create_page(&mut b, 1, None, "B two").unwrap();
        let target = pages::create_page(&mut a, 1, None, "Target").unwrap();
        let child = pages::create_page(&mut a, 1, Some(target.id), "Child").unwrap();
        let content = format!(
            r#"[{{"id":"l","type":"paragraph","content":[{{"type":"pageLink","props":{{"pageId":{},"title":""}}}}]}}]"#,
            target.id
        );
        pages::save_page(&mut a, child.id, "Child", &content, "").unwrap();

        sync(&mut a, &mut b);

        let target_on_b = id_of(&b, "Target");
        assert_ne!(target_on_b, target.id);
        let parent: i64 = b
            .query_row(
                "SELECT parent_id FROM pages WHERE title = 'Child'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(parent, target_on_b);
        let link: Value = serde_json::from_str(&content_of(&b, "Child")).unwrap();
        assert_eq!(link[0]["content"][0]["props"]["pageId"], target_on_b);
        let backlinks = crate::db::links::backlinks(&b, target_on_b).unwrap();
        assert_eq!(backlinks.len(), 1);
    }

    #[test]
    fn labels_of_the_same_name_become_one() {
        let (mut a, mut b) = (open_in_memory().unwrap(), open_in_memory().unwrap());
        let on_a = pages::create_page(&mut a, 1, None, "A page").unwrap();
        let on_b = pages::create_page(&mut b, 1, None, "B page").unwrap();
        let work_a = labels::create_label(&a, 1, "Work", "blue").unwrap();
        let work_b = labels::create_label(&b, 1, "work", "red").unwrap();
        labels::set_page_labels(&mut a, on_a.id, &[work_a.id]).unwrap();
        labels::set_page_labels(&mut b, on_b.id, &[work_b.id]).unwrap();

        sync(&mut a, &mut b);
        sync(&mut a, &mut b);

        for conn in [&a, &b] {
            let count: i64 = conn
                .query_row("SELECT count(*) FROM labels", [], |r| r.get(0))
                .unwrap();
            assert_eq!(count, 1);
            let tagged: i64 = conn
                .query_row("SELECT count(*) FROM page_labels", [], |r| r.get(0))
                .unwrap();
            assert_eq!(tagged, 2);
        }
        assert_eq!(manifest(&a, None).unwrap(), manifest(&b, None).unwrap());
    }

    #[test]
    fn events_keep_their_skipped_dates() {
        let (mut a, mut b) = (open_in_memory().unwrap(), open_in_memory().unwrap());
        a.execute(
            "INSERT INTO events (workspace_id, title, start_date, end_date, recurrence)
             VALUES (1, 'Gym', '2026-12-01', '2026-12-01', '{\"freq\":\"weekly\"}')",
            [],
        )
        .unwrap();
        let id = a.last_insert_rowid();
        a.execute(
            "INSERT INTO event_exceptions (event_id, date) VALUES (?1, '2026-12-08')",
            [id],
        )
        .unwrap();

        // The first sync merges the two first workspaces; the second evens out
        // which of them changed last.
        sync(&mut a, &mut b);
        sync(&mut a, &mut b);

        let skipped: String = b
            .query_row("SELECT date FROM event_exceptions", [], |r| r.get(0))
            .unwrap();
        assert_eq!(skipped, "2026-12-08");
        assert_eq!(manifest(&a, None).unwrap(), manifest(&b, None).unwrap());
    }

    /// Like `sync`, for the workspaces named `names` only.
    fn sync_only(a: &mut Connection, b: &mut Connection, names: &[&str]) {
        let uids = |conn: &Connection| -> HashSet<String> {
            let mut stmt = conn.prepare("SELECT uid, name FROM workspaces").unwrap();
            stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
                .unwrap()
                .map(|r| r.unwrap())
                .filter(|(_, name)| names.contains(&name.as_str()))
                .map(|(uid, _)| uid)
                .collect()
        };
        let mut scope = uids(a);
        scope.extend(uids(b));
        let (ma, mb) = (
            manifest(a, Some(&scope)).unwrap(),
            manifest(b, Some(&scope)).unwrap(),
        );
        let to_b = export(a, &newer(&ma, &mb)).unwrap();
        let to_a = export(b, &newer(&mb, &ma)).unwrap();
        apply(b, &to_b).unwrap();
        apply(a, &to_a).unwrap();
    }

    #[test]
    fn only_the_chosen_workspaces_sync_and_a_dropped_one_stays_whole() {
        let (mut a, mut b) = (open_in_memory().unwrap(), open_in_memory().unwrap());
        a.execute("UPDATE workspaces SET name = 'Home'", [])
            .unwrap();
        b.execute("UPDATE workspaces SET name = 'Home'", [])
            .unwrap();
        a.execute(
            "INSERT INTO workspaces (name, position) VALUES ('Work', 2)",
            [],
        )
        .unwrap();
        let work = a.last_insert_rowid();
        pages::create_page(&mut a, 1, None, "Home page").unwrap();
        let report = pages::create_page(&mut a, work, None, "Report").unwrap();

        sync_only(&mut a, &mut b, &["Home"]);
        assert_eq!(titles(&b), ["Home page"]);

        // Work syncs once, then no more: deleting its page on A leaves B's copy.
        sync_only(&mut a, &mut b, &["Home", "Work"]);
        assert_eq!(titles(&b), ["Home page", "Report"]);
        pages::delete_page(&mut a, report.id).unwrap();
        sync_only(&mut a, &mut b, &["Home"]);
        assert_eq!(titles(&b), ["Home page", "Report"]);

        // Choosing it again sends the deletion along.
        sync_only(&mut a, &mut b, &["Home", "Work"]);
        assert_eq!(titles(&b), ["Home page"]);
    }

    #[test]
    fn a_child_sent_before_its_parent_still_finds_it() {
        let (mut a, mut b) = (open_in_memory().unwrap(), open_in_memory().unwrap());
        let parent = pages::create_page(&mut a, 1, None, "Parent").unwrap();
        pages::create_page(&mut a, 1, Some(parent.id), "Child").unwrap();
        let mut changes = export(
            &a,
            &newer(&manifest(&a, None).unwrap(), &Manifest::default()),
        )
        .unwrap();
        changes.pages.sort_by_key(|page| page.parent.is_none());
        assert_eq!(changes.pages[0].title, "Child");

        apply(&mut b, &changes).unwrap();

        let parent_on_b = id_of(&b, "Parent");
        let child_parent: i64 = b
            .query_row(
                "SELECT parent_id FROM pages WHERE title = 'Child'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(child_parent, parent_on_b);
    }
}
