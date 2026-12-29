//! MCP tools: what an assistant can do with the user's pages and calendar.
//! Pages are read and written as Markdown; content is converted to BlockNote
//! documents. Calendar events are plain fields with local dates and times.

use std::collections::HashMap;

use rusqlite::Connection;
use serde_json::{Value, json};

use crate::db::events::{self, Event, EventFields, MAX_REMINDER_MINUTES, Scope, Target};
use crate::db::home;
use crate::db::labels;
use crate::db::pages::{self, Page, PageSummary};
use crate::db::recurrence::{Frequency, Recurrence};
use crate::db::search::{self, MATCH_END, MATCH_START};
use crate::db::trash;
use crate::db::versions::Keep;
use crate::db::workspaces::{self, WORKSPACE_COLORS, WORKSPACE_THEMES, Workspace, WorkspaceFields};
use crate::markdown::{
    blocks_to_markdown, inline_plain_text, is_blank, markdown_to_blocks, plain_text,
    refresh_page_link_titles, splice_markdown_edit,
};
use crate::media;

/// Shown for a workspace without a name (the default one), as in the app.
const UNNAMED_WORKSPACE: &str = "My workspace";
/// Names an assistant may use for the unnamed default workspace.
const UNNAMED_ALIASES: &[&str] = &["my workspace", "meu workspace", "default"];
/// Most open tasks list_open_tasks shows; the rest are counted.
const MAX_OPEN_TASKS: usize = 200;
/// Refusals for what is private: this process never has the key to it.
const PRIVATE_PAGE: &str =
    "That page is private: its content is encrypted and only the user can open it, in the app.";
const PRIVATE_WORKSPACE: &str = "That workspace is private: its content is encrypted and only the user can open it, in the app.";
/// Days list_events covers after `from` when no `to` is given.
const DEFAULT_EVENT_RANGE_DAYS: i64 = 30;

type ToolResult = Result<String, String>;

/// The tool list returned by `tools/list`.
pub fn definitions() -> Value {
    let workspace_arg = json!({
        "type": ["string", "integer"],
        "description": "Workspace name or id. Defaults to the first workspace."
    });
    // The colors and themes, and an empty string to go back to the default.
    let or_none = |keys: &[&'static str]| keys.iter().copied().chain([""]).collect::<Vec<_>>();
    let workspace_fields = json!({
        "name": { "type": "string", "description": "Name shown in the app, not used by another workspace." },
        "icon": { "type": "string", "description": "A single emoji shown instead of the name's initials, e.g. \"💼\"; empty for the initials." },
        "color": { "type": "string", "enum": or_none(WORKSPACE_COLORS), "description": "Background color of the initials; empty for the default." },
        "theme": { "type": "string", "enum": or_none(WORKSPACE_THEMES), "description": "Theme the app shows while the workspace is open (custom is the user's own colors); empty follows the app's theme. Leave out unless the user asks for one." }
    });
    let mut update_workspace_properties = workspace_fields.clone();
    update_workspace_properties["workspace"] = json!({
        "type": ["string", "integer"],
        "description": "The workspace to change: its current name or id."
    });
    let page_id_arg =
        json!({ "type": "integer", "description": "Page id, from search_pages or list_pages." });
    let event_id_arg = json!({ "type": "integer", "description": "Event id, from list_events." });
    let labels_arg = |note: &str| {
        json!({
            "type": "array",
            "items": { "type": "string" },
            "description": format!("Label names, shown as colored badges under the title. Labels belong to the workspace; a name it does not have yet becomes a new label.{note}")
        })
    };
    let event_fields = |start_note: &str| {
        json!({
            "title": { "type": "string" },
            "start_date": { "type": "string", "description": format!("First day, YYYY-MM-DD.{start_note}") },
            "end_date": { "type": "string", "description": "Last day, YYYY-MM-DD, for an event over several days. Defaults to the start date." },
            "start_time": { "type": "string", "description": "Start time on the start date, HH:MM (24 hours). Leave out (or empty) for an all-day event." },
            "end_time": { "type": "string", "description": "End time on the end date, HH:MM (24 hours). Needs start_time." },
            "notes": { "type": "string", "description": "Details, place, links: plain text." },
            "color": { "type": "string", "enum": WORKSPACE_COLORS, "description": "Event color; leave out (or empty) for the app's accent color." },
            "reminder": { "type": ["integer", "null"], "minimum": 0, "maximum": MAX_REMINDER_MINUTES, "description": "Minutes before the start the app shows a notification (0 = when it starts); for an all-day event, counted from 09:00 on its first day. null removes it." },
            "recurrence": {
                "type": ["object", "null"],
                "description": "Makes the event repeat from its start date on; null stops it repeating.",
                "properties": {
                    "frequency": { "type": "string", "enum": ["daily", "weekly", "monthly", "yearly"] },
                    "interval": { "type": "integer", "minimum": 1, "description": "Every how many days, weeks, months or years. Defaults to 1." },
                    "weekdays": { "type": "array", "items": { "type": "integer", "minimum": 0, "maximum": 6 }, "description": "Weekly only: days of the week, 0 Sunday … 6 Saturday. Defaults to the start date's day." },
                    "until": { "type": "string", "description": "Last day it can take place on, YYYY-MM-DD." },
                    "count": { "type": "integer", "minimum": 1, "description": "How many times it takes place in all. Not with until." },
                    "position": { "type": "integer", "enum": [1, 2, 3, 4, -1], "description": "Monthly or yearly only: on the start date's weekday in that week of the month (2 = the 2nd Tuesday when the start is a Tuesday; -1 = the last) instead of on the same day of the month." }
                },
                "required": ["frequency"]
            }
        })
    };
    let occurrence_args = json!({
        "occurrence_date": { "type": "string", "description": "For a repeating event: the occurrence's start date, as list_events shows it. Leave out to change the whole series." },
        "scope": { "type": "string", "enum": ["single", "following", "all"], "description": "With occurrence_date: only that occurrence (default), it and the ones after it, or the whole series." }
    });
    let mut create_properties = event_fields("");
    create_properties["workspace"] = workspace_arg.clone();
    let mut update_properties = event_fields(
        " Moving it keeps the event's length unless end_date is given too. For an occurrence, its dates are the occurrence's.",
    );
    update_properties["event_id"] = event_id_arg.clone();
    let mut delete_properties = json!({ "event_id": event_id_arg });
    for (key, value) in occurrence_args.as_object().into_iter().flatten() {
        update_properties[key] = value.clone();
        delete_properties[key] = value.clone();
    }
    json!([
        {
            "name": "list_workspaces",
            "title": "List workspaces",
            "description": "Lists the workspaces (separate sets of pages) with their ids, page counts and, when set, their icon, color and theme.",
            "inputSchema": { "type": "object", "properties": {} },
            "annotations": { "readOnlyHint": true }
        },
        {
            "name": "create_workspace",
            "title": "Create workspace",
            "description": "Creates an empty workspace, a separate set of pages, labels and events. Only when the user wants one: to group pages inside a workspace, nest them with create_page.",
            "inputSchema": { "type": "object", "properties": workspace_fields, "required": ["name"] },
            "annotations": { "readOnlyHint": false, "destructiveHint": false }
        },
        {
            "name": "update_workspace",
            "title": "Update workspace",
            "description": "Renames a workspace and/or changes its icon, color or theme; what is left out stays the same. Its pages do not change.",
            "inputSchema": { "type": "object", "properties": update_workspace_properties, "required": ["workspace"] },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": true }
        },
        {
            "name": "move_workspace_to_trash",
            "title": "Move workspace to trash",
            "description": "Moves a workspace to the trash with all its pages, labels and events. The user can restore it from the app, and only the user can delete it for good. Confirm with the user first unless they asked for it.",
            "inputSchema": {
                "type": "object",
                "properties": { "workspace": { "type": ["string", "integer"], "description": "The workspace to move: its name or id." } },
                "required": ["workspace"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true }
        },
        {
            "name": "list_pages",
            "title": "List pages",
            "description": "Shows the page tree of a workspace: titles, ids, nesting and labels, and the workspace's labels.",
            "inputSchema": { "type": "object", "properties": { "workspace": workspace_arg } },
            "annotations": { "readOnlyHint": true }
        },
        {
            "name": "search_pages",
            "title": "Search pages",
            "description": "Full-text search over page titles and text, optionally only among pages with some labels. Searches all workspaces unless one is given. Use it to find a page (e.g. \"books\") before reading or updating it, or to list the pages with a label.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Words to look for; pages with every word come first (prefixes count, case and accents do not). When no page has them all, pages with some of them are listed instead, and the answer says so. May be left out when labels are given." },
                    "labels": { "type": "array", "items": { "type": "string" }, "description": "Label names: only pages with at least one of them. Without query, lists every page with them." },
                    "workspace": workspace_arg
                }
            },
            "annotations": { "readOnlyHint": true }
        },
        {
            "name": "read_page",
            "title": "Read page",
            "description": "Returns a page's title, location, labels, the pages that link to it (backlinks), its sections (headings) and its content as Markdown. Give `section` to read only the part under one heading, for long pages.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "page_id": page_id_arg,
                    "section": { "type": "string", "description": "A heading's text, as listed in Sections: returns only that heading and what follows it, up to the next heading of the same level or a higher one. Case does not matter." }
                },
                "required": ["page_id"]
            },
            "annotations": { "readOnlyHint": true }
        },
        {
            "name": "create_page",
            "title": "Create page",
            "description": "Creates a page with an optional Markdown body, at the root of a workspace or inside another page.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string" },
                    "icon": { "type": "string", "description": "Page icon: a single emoji, e.g. \"📚\"." },
                    "content": { "type": "string", "description": "Page body in Markdown." },
                    "parent_page_id": { "type": "integer", "description": "Create the page inside this page (its workspace is used)." },
                    "labels": labels_arg(""),
                    "workspace": workspace_arg
                },
                "required": ["title"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false }
        },
        {
            "name": "append_to_page",
            "title": "Append to page",
            "description": "Adds Markdown content to the end of a page, keeping what is already there. Best for jotting down notes.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "page_id": page_id_arg,
                    "content": { "type": "string", "description": "Markdown to add." }
                },
                "required": ["page_id", "content"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false }
        },
        {
            "name": "update_page",
            "title": "Update page",
            "description": "Renames a page, changes its icon or labels and/or replaces its whole content with new Markdown. To change part of a page, prefer edit_page. Markdown has no columns: replacing the content of a page that uses columns puts their blocks one after another.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "page_id": page_id_arg,
                    "title": { "type": "string", "description": "New title." },
                    "icon": { "type": "string", "description": "New icon: a single emoji, or an empty string to remove it." },
                    "content": { "type": "string", "description": "New full content in Markdown; replaces the current content." },
                    "labels": labels_arg(" Replaces the page's labels; an empty list removes them all.")
                },
                "required": ["page_id"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true }
        },
        {
            "name": "edit_page",
            "title": "Edit page",
            "description": "Changes part of a page: replaces pieces of its Markdown, as read_page shows it, with new Markdown, without sending the whole page. Best for small changes: fixing a sentence, ticking a to-do, adding a line under a heading. Edits apply in order; each old_text must appear exactly once in the page as it stands when that edit applies (include surrounding text to make it unique). If any edit cannot be applied, nothing changes. Only the blocks an edit touches are rewritten from Markdown: the rest keep their colors, alignment and columns.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "page_id": page_id_arg,
                    "edits": {
                        "type": "array",
                        "minItems": 1,
                        "description": "The replacements, applied in order.",
                        "items": {
                            "type": "object",
                            "properties": {
                                "old_text": { "type": "string", "description": "The exact Markdown to replace, copied from read_page. Must appear exactly once." },
                                "new_text": { "type": "string", "description": "The Markdown to put in its place; empty deletes old_text." }
                            },
                            "required": ["old_text", "new_text"]
                        }
                    }
                },
                "required": ["page_id", "edits"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": true }
        },
        {
            "name": "move_page",
            "title": "Move page",
            "description": "Moves a page, with its subpages, inside another page or to the top level of a workspace, after the pages already there. Its content, links and history stay the same.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "page_id": page_id_arg,
                    "parent_page_id": { "type": "integer", "description": "Move the page inside this page (its workspace is used)." },
                    "workspace": { "type": ["string", "integer"], "description": "Without parent_page_id: move the page to the top level of this workspace (name or id)." }
                },
                "required": ["page_id"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false }
        },
        {
            "name": "move_page_to_trash",
            "title": "Move page to trash",
            "description": "Moves a page and its subpages to the trash. The user can restore them from the app.",
            "inputSchema": { "type": "object", "properties": { "page_id": page_id_arg }, "required": ["page_id"] },
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true }
        },
        {
            "name": "list_open_tasks",
            "title": "List open tasks",
            "description": "Lists the to-dos not checked yet (- [ ] items) of all pages, grouped by page, the most recently edited page first, as the app's Open tasks widget does. Searches all workspaces unless one is given.",
            "inputSchema": { "type": "object", "properties": { "workspace": workspace_arg } },
            "annotations": { "readOnlyHint": true }
        },
        {
            "name": "toggle_task",
            "title": "Check or uncheck a to-do",
            "description": "Checks or unchecks one to-do of a page, found by its text, without rewriting the page. Without `checked`, flips it.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "page_id": page_id_arg,
                    "text": { "type": "string", "description": "The to-do's text, as list_open_tasks or read_page shows it (without \"- [ ]\"). Case does not matter; a part of it is enough when only one to-do of the page contains it." },
                    "checked": { "type": "boolean", "description": "true checks it, false unchecks it. Leave out to flip it." }
                },
                "required": ["page_id", "text"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": false, "idempotentHint": false }
        },
        {
            "name": "list_events",
            "title": "List calendar events",
            "description": "Lists the calendar events taking place from one date to another (inclusive), in start order, with their ids. A repeating event is listed once per occurrence, with the series' id. Also says what day today is. Searches all workspaces unless one is given; without dates, lists the next 30 days.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "from": { "type": "string", "description": "First day, YYYY-MM-DD. Defaults to today." },
                    "to": { "type": "string", "description": "Last day, YYYY-MM-DD. Defaults to 30 days after `from`." },
                    "query": { "type": "string", "description": "Only events whose title or notes contain this text." },
                    "workspace": workspace_arg
                }
            },
            "annotations": { "readOnlyHint": true }
        },
        {
            "name": "create_event",
            "title": "Create calendar event",
            "description": "Adds an event to the calendar: for whole days, or from a start time to an optional end time. Dates and times are the user's local ones. Defaults to the first workspace.",
            "inputSchema": { "type": "object", "properties": create_properties, "required": ["title", "start_date"] },
            "annotations": { "readOnlyHint": false, "destructiveHint": false }
        },
        {
            "name": "update_event",
            "title": "Update calendar event",
            "description": "Changes an event. Fields left out keep their value; an empty start_time makes it an all-day event, and an empty end_time or color removes it. For a repeating event, give occurrence_date and scope to change some occurrences; changing a single occurrence makes it an event of its own.",
            "inputSchema": { "type": "object", "properties": update_properties, "required": ["event_id"] },
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true }
        },
        {
            "name": "delete_event",
            "title": "Delete calendar event",
            "description": "Deletes an event for good: the calendar has no trash, so confirm with the user first unless they asked for it. For a repeating event, without occurrence_date the whole series goes; with it, scope says which occurrences.",
            "inputSchema": { "type": "object", "properties": delete_properties, "required": ["event_id"] },
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true }
        }
    ])
}

/// Runs a tool. `Err` is a tool error, reported to the assistant as text.
/// Returns `None` for an unknown tool name.
pub fn call(conn: &mut Connection, name: &str, args: &Value) -> Option<ToolResult> {
    let result = match name {
        "list_workspaces" => list_workspaces(conn),
        "create_workspace" => create_workspace(conn, args),
        "update_workspace" => update_workspace(conn, args),
        "move_workspace_to_trash" => move_workspace_to_trash(conn, args),
        "list_pages" => list_pages(conn, args),
        "search_pages" => search_pages(conn, args),
        "read_page" => read_page(conn, args),
        "create_page" => create_page(conn, args),
        "append_to_page" => append_to_page(conn, args),
        "update_page" => update_page(conn, args),
        "edit_page" => edit_page(conn, args),
        "move_page" => move_page(conn, args),
        "move_page_to_trash" => move_page_to_trash(conn, args),
        "list_open_tasks" => list_open_tasks(conn, args),
        "toggle_task" => toggle_task(conn, args),
        "list_events" => list_events(conn, args),
        "create_event" => create_event(conn, args),
        "update_event" => update_event(conn, args),
        "delete_event" => delete_event(conn, args),
        _ => return None,
    };
    Some(result)
}

// --- Arguments and lookups ---------------------------------------------------------

fn db_error(error: crate::db::Error) -> String {
    match error {
        crate::db::Error::PageNotFound => "Page not found. Use search_pages to find its id.".into(),
        crate::db::Error::Locked => PRIVATE_PAGE.into(),
        crate::db::Error::ParentNotFound => "Parent page not found (or it is in the trash).".into(),
        crate::db::Error::InvalidMove => "A page cannot be moved inside itself or one of its subpages.".into(),
        crate::db::Error::WorkspaceNotFound => "Workspace not found. Use list_workspaces.".into(),
        crate::db::Error::LastWorkspace => "That is the only workspace, so it cannot go to the trash.".into(),
        crate::db::Error::EventNotFound => "Event not found. Use list_events to find its id.".into(),
        crate::db::Error::InvalidEventDate => "Invalid date or time: dates are YYYY-MM-DD and times HH:MM (24 hours); the end cannot be before the start, and end_time needs start_time.".into(),
        crate::db::Error::InvalidRecurrence => "Invalid recurrence: interval 1–999, weekdays 0–6, count 1–9999, until (YYYY-MM-DD) not before the start, and not both until and count.".into(),
        crate::db::Error::InvalidLabel => {
            "Invalid label: each name needs 1 to 40 characters.".into()
        }
        crate::db::Error::InvalidColor => {
            format!("Invalid color: use one of {}.", WORKSPACE_COLORS.join(", "))
        }
        crate::db::Error::InvalidTheme => {
            format!("Invalid theme: use one of {}.", WORKSPACE_THEMES.join(", "))
        }
        other => other.to_string(),
    }
}

fn arg_str<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args.get(key).and_then(Value::as_str)
}

fn arg_id(args: &Value, key: &str) -> Result<Option<i64>, String> {
    match args.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Number(n)) => n
            .as_i64()
            .map(Some)
            .ok_or_else(|| format!("`{key}` must be an integer.")),
        Some(Value::String(s)) => s
            .trim()
            .parse()
            .map(Some)
            .map_err(|_| format!("`{key}` must be an integer.")),
        Some(_) => Err(format!("`{key}` must be an integer.")),
    }
}

fn required_id(args: &Value, key: &str) -> Result<i64, String> {
    arg_id(args, key)?.ok_or_else(|| format!("Missing `{key}`."))
}

/// A text argument that may be cleared: absent is `None` (keep the value), an
/// empty string `Some(None)` (remove it), anything else `Some(Some(text))`.
fn arg_clearable(args: &Value, key: &str) -> Option<Option<String>> {
    let value = arg_str(args, key)?.trim();
    Some((!value.is_empty()).then(|| value.to_string()))
}

/// The `reminder` argument: `Some(None)` for null (no reminder), `None` when absent.
fn arg_reminder(args: &Value) -> Result<Option<Option<u32>>, String> {
    match args.get("reminder") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(value) => value
            .as_u64()
            .and_then(|m| u32::try_from(m).ok())
            .filter(|&m| m <= MAX_REMINDER_MINUTES)
            .map(|m| Some(Some(m)))
            .ok_or_else(|| {
                format!("`reminder` must be a number of minutes from 0 to {MAX_REMINDER_MINUTES}, or null.")
            }),
    }
}

/// A reminder for messages, e.g. ", reminder 10 min before".
fn reminder_label(reminder: Option<u32>) -> String {
    match reminder {
        None => String::new(),
        Some(0) => ", reminder when it starts".to_string(),
        Some(minutes) => format!(", reminder {minutes} min before"),
    }
}

fn workspace_label(workspace: &Workspace) -> &str {
    if workspace.name.is_empty() {
        UNNAMED_WORKSPACE
    } else {
        &workspace.name
    }
}

/// The workspaces an assistant can read and write: all but the private ones.
fn open_workspaces(conn: &Connection) -> Result<Vec<Workspace>, String> {
    let all = workspaces::list_workspaces(conn).map_err(db_error)?;
    Ok(all.into_iter().filter(|w| !w.private).collect())
}

/// Whether an assistant means this workspace by `name`, ignoring case.
fn is_named(workspace: &Workspace, name: &str) -> bool {
    let wanted = name.trim().to_lowercase();
    workspace.name.to_lowercase() == wanted
        || (workspace.name.is_empty() && UNNAMED_ALIASES.contains(&wanted.as_str()))
}

/// The workspace named by `arg` (name or id), or the first one when absent.
/// Refuses a private one.
fn resolve_workspace(conn: &Connection, arg: Option<&Value>) -> Result<Workspace, String> {
    let all = workspaces::list_workspaces(conn).map_err(db_error)?;
    let found = match arg {
        None | Some(Value::Null) => all.into_iter().find(|w| !w.private),
        Some(Value::Number(n)) => all.into_iter().find(|w| Some(w.id) == n.as_i64()),
        Some(Value::String(name)) => {
            // A name may be a number too, such as a year; an id comes first.
            let id = name.trim().parse::<i64>().ok();
            let found = all
                .iter()
                .position(|w| Some(w.id) == id)
                .or_else(|| all.iter().position(|w| is_named(w, name)));
            found.and_then(|index| all.into_iter().nth(index))
        }
        Some(_) => None,
    };
    let found = found
        .ok_or_else(|| "Workspace not found. Use list_workspaces to see the names.".to_string())?;
    if found.private {
        return Err(PRIVATE_WORKSPACE.into());
    }
    Ok(found)
}

/// The workspace a tool changes, which must be named: `resolve_workspace`
/// alone would pick the first one.
fn required_workspace(conn: &Connection, args: &Value) -> Result<Workspace, String> {
    match args.get("workspace").filter(|value| !value.is_null()) {
        Some(target) => resolve_workspace(conn, Some(target)),
        None => Err("Missing `workspace`: say which one.".into()),
    }
}

fn workspace_by_id(conn: &Connection, id: i64) -> Result<Workspace, String> {
    resolve_workspace(conn, Some(&json!(id)))
}

/// An active (not trashed) page that is not private.
fn active_page(conn: &Connection, id: i64) -> Result<Page, String> {
    let page = pages::get_page(conn, id).map_err(db_error)?;
    if page.private {
        return Err(PRIVATE_PAGE.into());
    }
    if page.deleted_at.is_some() {
        return Err("That page is in the trash. The user can restore it from the app.".into());
    }
    Ok(page)
}

fn page_title(title: &str) -> &str {
    if title.is_empty() { "Untitled" } else { title }
}

/// "Parent / Child" titles from the workspace root to the page.
fn page_path(conn: &Connection, page: &Page) -> String {
    let mut titles = vec![page_title(&page.title).to_string()];
    let mut parent = page.parent_id;
    let mut guard = 0;
    while let Some(id) = parent {
        guard += 1;
        let Ok(p) = pages::get_page(conn, id) else {
            break;
        };
        if guard > 64 {
            break;
        }
        titles.push(page_title(&p.title).to_string());
        parent = p.parent_id;
    }
    titles.reverse();
    titles.join(" / ")
}

/// The page's blocks as read_page writes them: page links show the linked
/// page's current title, as in the app.
fn markdown_blocks(conn: &Connection, page: &Page) -> Vec<Value> {
    let mut blocks = page_blocks(page);
    refresh_page_link_titles(&mut blocks, &|id| {
        pages::get_page(conn, id)
            .ok()
            .filter(|p| p.deleted_at.is_none())
            .map(|p| match p.private {
                true => "Private page".to_string(),
                false => page_title(&p.title).to_string(),
            })
    });
    blocks
}

fn page_blocks(page: &Page) -> Vec<Value> {
    serde_json::from_str::<Value>(&page.content)
        .ok()
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
}

/// The `labels` argument: absent is `None` (keep the labels), a list of names
/// `Some(names)`. Checked up front, so a bad name changes nothing.
fn arg_labels(args: &Value) -> Result<Option<Vec<&str>>, String> {
    let items = match args.get("labels") {
        None | Some(Value::Null) => return Ok(None),
        Some(Value::Array(items)) => items,
        Some(_) => return Err("`labels` must be a list of names.".into()),
    };
    items
        .iter()
        .map(|item| match item.as_str().map(str::trim) {
            Some(name) if !name.is_empty() && name.chars().count() <= 40 => Ok(name),
            Some(_) => Err(db_error(crate::db::Error::InvalidLabel)),
            None => Err("`labels` must be a list of names.".to_string()),
        })
        .collect::<Result<Vec<_>, _>>()
        .map(Some)
}

/// Gives a page the labels with these names, creating the missing ones.
fn set_labels_by_name(conn: &mut Connection, page: &Page, names: &[&str]) -> Result<(), String> {
    let ids = names
        .iter()
        .map(|name| labels::find_or_create_label(conn, page.workspace_id, name).map(|l| l.id))
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_error)?;
    labels::set_page_labels(conn, page.id, &ids).map_err(db_error)
}

fn save_blocks(
    conn: &mut Connection,
    id: i64,
    title: &str,
    blocks: &[Value],
) -> Result<(), String> {
    let content = serde_json::to_string(blocks).map_err(|e| e.to_string())?;
    // The page's state before an assistant's edit is always kept, to undo it.
    pages::save_page_as(conn, id, title, &content, &plain_text(blocks), Keep::Always)
        .map_err(db_error)
}

// --- Tools ---------------------------------------------------------------------

fn list_workspaces(conn: &mut Connection) -> ToolResult {
    let all = workspaces::list_workspaces(conn).map_err(db_error)?;
    let lines: Vec<String> = all
        .iter()
        .map(|w| {
            if w.private {
                return format!(
                    "- {} (id {}): private, only readable in the app",
                    workspace_label(w),
                    w.id
                );
            }
            let count = pages::list_pages(conn, w.id)
                .map(|pages| pages.iter().filter(|p| !p.private).count())
                .unwrap_or(0);
            format!(
                "- {} (id {}): {count} pages{}",
                workspace_label(w),
                w.id,
                workspace_look(w)
            )
        })
        .collect();
    Ok(lines.join("\n"))
}

/// What a workspace has of its own, e.g. ", icon 💼, color green".
fn workspace_look(workspace: &Workspace) -> String {
    let icon = workspace
        .icon
        .as_deref()
        .map(|icon| match media::is_image_url(icon) {
            true => "an image",
            false => icon,
        });
    [
        ("icon", icon),
        ("color", workspace.color.as_deref()),
        ("theme", workspace.theme.as_deref()),
    ]
    .into_iter()
    .filter_map(|(key, value)| value.map(|value| format!(", {key} {value}")))
    .collect()
}

/// Refuses a name another workspace has: tools find workspaces by name.
fn check_name_is_free(conn: &Connection, name: &str, own_id: Option<i64>) -> Result<(), String> {
    let all = workspaces::list_workspaces(conn).map_err(db_error)?;
    match all
        .iter()
        .find(|w| Some(w.id) != own_id && is_named(w, name))
    {
        Some(taken) => Err(format!(
            "There is already a workspace “{}” (id {}).",
            workspace_label(taken),
            taken.id
        )),
        None => Ok(()),
    }
}

fn create_workspace(conn: &mut Connection, args: &Value) -> ToolResult {
    let name = arg_str(args, "name").map(str::trim).unwrap_or("");
    if name.is_empty() {
        return Err("Missing `name`.".into());
    }
    check_name_is_free(conn, name, None)?;
    // Both steps or neither: a bad color leaves no workspace behind.
    let tx = conn.transaction().map_err(|e| db_error(e.into()))?;
    let workspace = workspaces::create_workspace(&tx, name).map_err(db_error)?;
    let fields = WorkspaceFields {
        name,
        icon: arg_str(args, "icon"),
        color: arg_str(args, "color"),
        theme: arg_str(args, "theme"),
    };
    workspaces::update_workspace(&tx, workspace.id, fields).map_err(db_error)?;
    tx.commit().map_err(|e| db_error(e.into()))?;
    Ok(format!("Created workspace “{name}” (id {}).", workspace.id))
}

fn update_workspace(conn: &mut Connection, args: &Value) -> ToolResult {
    let workspace = required_workspace(conn, args)?;
    let name = arg_str(args, "name").map(str::trim);
    let icon = arg_str(args, "icon");
    let color = arg_str(args, "color");
    let theme = arg_str(args, "theme");
    if [name, icon, color, theme].iter().all(Option::is_none) {
        return Err("Nothing to update: give `name`, `icon`, `color` and/or `theme`.".into());
    }
    if let Some(name) = name {
        if name.is_empty() {
            return Err("`name` cannot be empty.".into());
        }
        check_name_is_free(conn, name, Some(workspace.id))?;
    }
    let fields = WorkspaceFields {
        name: name.unwrap_or(&workspace.name),
        icon: icon.or(workspace.icon.as_deref()),
        color: color.or(workspace.color.as_deref()),
        theme: theme.or(workspace.theme.as_deref()),
    };
    workspaces::update_workspace(conn, workspace.id, fields).map_err(db_error)?;
    let updated = workspace_by_id(conn, workspace.id)?;
    Ok(format!(
        "Updated workspace “{}” (id {}){}.",
        workspace_label(&updated),
        updated.id,
        workspace_look(&updated)
    ))
}

fn move_workspace_to_trash(conn: &mut Connection, args: &Value) -> ToolResult {
    let workspace = required_workspace(conn, args)?;
    workspaces::trash_workspace(conn, workspace.id).map_err(db_error)?;
    Ok(format!(
        "Moved workspace “{}” (id {}) and everything in it to the trash. The user can restore it from the app.",
        workspace_label(&workspace),
        workspace.id
    ))
}

fn list_pages(conn: &mut Connection, args: &Value) -> ToolResult {
    let workspace = resolve_workspace(conn, args.get("workspace"))?;
    let (private, all): (Vec<_>, Vec<_>) = pages::list_pages(conn, workspace.id)
        .map_err(db_error)?
        .into_iter()
        .partition(|page| page.private);
    let hidden = match private.len() {
        0 => None,
        1 => Some("1 private page is not shown: only the user can open it, in the app.".into()),
        n => Some(format!(
            "{n} private pages are not shown: only the user can open them, in the app."
        )),
    };
    if all.is_empty() {
        return Ok(hidden.unwrap_or_else(|| {
            format!(
                "The workspace “{}” has no pages.",
                workspace_label(&workspace)
            )
        }));
    }
    let mut children: HashMap<Option<i64>, Vec<&PageSummary>> = HashMap::new();
    for page in &all {
        children.entry(page.parent_id).or_default().push(page);
    }
    let workspace_labels = labels::list_labels(conn, workspace.id).map_err(db_error)?;
    let label_names: HashMap<i64, &str> = workspace_labels
        .iter()
        .map(|label| (label.id, label.name.as_str()))
        .collect();
    let mut lines = vec![format!("Pages in “{}”:", workspace_label(&workspace))];
    fn visit(
        children: &HashMap<Option<i64>, Vec<&PageSummary>>,
        label_names: &HashMap<i64, &str>,
        parent: Option<i64>,
        depth: usize,
        lines: &mut Vec<String>,
    ) {
        for page in children.get(&parent).into_iter().flatten() {
            // Uploaded image icons mean nothing as text, so only emoji are shown.
            let icon = page
                .icon
                .as_deref()
                .filter(|i| !media::is_image_url(i))
                .map(|i| format!("{i} "))
                .unwrap_or_default();
            let names: Vec<&str> = page
                .labels
                .iter()
                .filter_map(|id| label_names.get(id).copied())
                .collect();
            let labels = if names.is_empty() {
                String::new()
            } else {
                format!(" [{}]", names.join(", "))
            };
            lines.push(format!(
                "{}- {icon}{} (id {}){labels}",
                "  ".repeat(depth),
                page_title(&page.title),
                page.id
            ));
            visit(children, label_names, Some(page.id), depth + 1, lines);
        }
    }
    visit(&children, &label_names, None, 0, &mut lines);
    if !workspace_labels.is_empty() {
        let names: Vec<&str> = workspace_labels.iter().map(|l| l.name.as_str()).collect();
        lines.push(String::new());
        lines.push(format!("Labels: {}", names.join(", ")));
    }
    if let Some(hidden) = hidden {
        lines.push(String::new());
        lines.push(hidden);
    }
    Ok(lines.join("\n"))
}

fn search_pages(conn: &mut Connection, args: &Value) -> ToolResult {
    let query = arg_str(args, "query").map(str::trim).unwrap_or("");
    let label_names = arg_labels(args)?.unwrap_or_default();
    if query.is_empty() && label_names.is_empty() {
        return Err("Missing `query` (or `labels`).".into());
    }
    let scope = match args.get("workspace") {
        None | Some(Value::Null) => open_workspaces(conn)?,
        Some(arg) => vec![resolve_workspace(conn, Some(arg))?],
    };
    let mut lines = Vec::new();
    // When no page has every word, any one of them will do.
    let mut widened = false;
    for any_word in [false, true] {
        if any_word && (query.is_empty() || !lines.is_empty()) {
            break;
        }
        widened = any_word;
        for workspace in &scope {
            // Labels belong to a workspace: match the names in each one.
            let label_ids: Vec<i64> = labels::list_labels(conn, workspace.id)
                .map_err(db_error)?
                .into_iter()
                .filter(|label| {
                    label_names
                        .iter()
                        .any(|name| name.to_lowercase() == label.name.to_lowercase())
                })
                .map(|label| label.id)
                .collect();
            if !label_names.is_empty() && label_ids.is_empty() {
                continue;
            }
            if query.is_empty() {
                for page in pages::list_pages(conn, workspace.id).map_err(db_error)? {
                    if !page.private && page.labels.iter().any(|id| label_ids.contains(id)) {
                        lines.push(format!(
                            "- {} ({})",
                            page_title(&page.title),
                            result_location(conn, page.id, workspace)
                        ));
                    }
                }
                continue;
            }
            let results = if any_word {
                search::search_labeled_pages_any(conn, workspace.id, query, &label_ids)
            } else {
                search::search_labeled_pages(conn, workspace.id, query, &label_ids)
            }
            .map_err(db_error)?;
            for result in results {
                let snippet = result
                    .snippet
                    .replace(MATCH_START, "**")
                    .replace(MATCH_END, "**");
                lines.push(format!(
                    "- {} ({}): {}",
                    page_title(&result.title),
                    result_location(conn, result.id, workspace),
                    snippet.replace('\n', " ")
                ));
            }
        }
    }
    if widened && !lines.is_empty() {
        lines.insert(
            0,
            format!("No page has every word of “{query}”; these have some of them, best first:"),
        );
    }
    if lines.is_empty() {
        let labels = label_names.join(", ");
        return Ok(match (query.is_empty(), labels.is_empty()) {
            (true, _) => format!("No pages have the labels {labels}."),
            (false, true) => format!("No pages match “{query}”."),
            (false, false) => format!("No pages with the labels {labels} match “{query}”."),
        });
    }
    Ok(lines.join("\n"))
}

/// "id 7, workspace “Notes”, in “Books / 2026”": where a search result is,
/// so pages with the same title can be told apart.
fn result_location(conn: &Connection, id: i64, workspace: &Workspace) -> String {
    let parent = pages::get_page(conn, id)
        .ok()
        .and_then(|page| page.parent_id)
        .and_then(|parent| pages::get_page(conn, parent).ok());
    let place = match parent {
        Some(parent) => format!(", in “{}”", page_path(conn, &parent)),
        None => String::new(),
    };
    format!("id {id}, workspace “{}”{place}", workspace_label(workspace))
}

fn read_page(conn: &mut Connection, args: &Value) -> ToolResult {
    let page = active_page(conn, required_id(args, "page_id")?)?;
    let workspace = workspace_by_id(conn, page.workspace_id)?;
    let subpages: Vec<String> = pages::list_pages(conn, page.workspace_id)
        .map_err(db_error)?
        .into_iter()
        .filter(|p| p.parent_id == Some(page.id) && !p.private)
        .map(|p| format!("{} (id {})", page_title(&p.title), p.id))
        .collect();
    let mut header = vec![
        format!("Title: {}", page_title(&page.title)),
        format!("Id: {}", page.id),
        format!("Workspace: {}", workspace_label(&workspace)),
        format!("Path: {}", page_path(conn, &page)),
    ];
    match &page.icon {
        Some(icon) if media::is_image_url(icon) => header.push("Icon: (uploaded image)".into()),
        Some(icon) => header.push(format!("Icon: {icon}")),
        None => {}
    }
    let page_labels = labels::page_labels(conn, page.id).map_err(db_error)?;
    if !page_labels.is_empty() {
        let names: Vec<&str> = page_labels.iter().map(|l| l.name.as_str()).collect();
        header.push(format!("Labels: {}", names.join(", ")));
    }
    if !subpages.is_empty() {
        header.push(format!("Subpages: {}", subpages.join(", ")));
    }
    let backlinks: Vec<String> = crate::db::links::backlinks(conn, page.id)
        .map_err(db_error)?
        .into_iter()
        .map(|p| format!("{} (id {})", page_title(&p.title), p.id))
        .collect();
    if !backlinks.is_empty() {
        header.push(format!("Linked from: {}", backlinks.join(", ")));
    }
    let blocks = markdown_blocks(conn, &page);
    let headings = page_headings(&blocks);
    if !headings.is_empty() {
        let names: Vec<String> = headings
            .iter()
            .map(|(_, level, text)| format!("{} {text}", "#".repeat(*level)))
            .collect();
        header.push(format!("Sections: {}", names.join(" | ")));
    }
    let blocks = match arg_str(args, "section")
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        None => &blocks[..],
        Some(section) => {
            let wanted = section.trim_start_matches('#').trim().to_lowercase();
            let Some((start, level, title)) = headings
                .iter()
                .find(|(_, _, text)| text.to_lowercase() == wanted)
            else {
                return Err(if headings.is_empty() {
                    format!(
                        "The page has no section “{section}”: it has no headings. Leave out `section` to read it all."
                    )
                } else {
                    format!(
                        "The page has no section “{section}”. Its sections are listed by read_page without `section`."
                    )
                });
            };
            // Up to the next heading of the same level or a higher one.
            let end = headings
                .iter()
                .find(|(index, other, _)| index > start && other <= level)
                .map_or(blocks.len(), |(index, _, _)| *index);
            header.push(format!("Section: {} {title}", "#".repeat(*level)));
            &blocks[*start..end]
        }
    };
    let body = blocks_to_markdown(blocks);
    let body = if body.trim().is_empty() {
        "(empty page)".to_string()
    } else {
        body
    };
    Ok(format!("{}\n\n---\n\n{body}", header.join("\n")))
}

/// The page's top-level headings, as (block index, level, text).
fn page_headings(blocks: &[Value]) -> Vec<(usize, usize, String)> {
    blocks
        .iter()
        .enumerate()
        .filter(|(_, block)| block["type"] == "heading")
        .map(|(index, block)| {
            let level = block["props"]["level"].as_u64().unwrap_or(1).clamp(1, 6) as usize;
            (
                index,
                level,
                inline_plain_text(&block["content"]).trim().to_string(),
            )
        })
        .filter(|(_, _, text)| !text.is_empty())
        .collect()
}

fn create_page(conn: &mut Connection, args: &Value) -> ToolResult {
    let title = arg_str(args, "title").map(str::trim).unwrap_or("");
    if title.is_empty() {
        return Err("Missing `title`.".into());
    }
    let icon = pages::normalize_icon(arg_str(args, "icon")).map_err(db_error)?;
    let label_names = arg_labels(args)?;
    let parent_id = arg_id(args, "parent_page_id")?;
    let workspace = match parent_id {
        Some(parent) => workspace_by_id(conn, active_page(conn, parent)?.workspace_id)?,
        None => resolve_workspace(conn, args.get("workspace"))?,
    };
    let page = pages::create_page(conn, workspace.id, parent_id, title).map_err(db_error)?;
    if icon.is_some() {
        pages::set_page_icon(conn, page.id, icon).map_err(db_error)?;
    }
    if let Some(names) = label_names.filter(|names| !names.is_empty()) {
        set_labels_by_name(conn, &page, &names)?;
    }
    if let Some(markdown) = arg_str(args, "content").filter(|m| !m.trim().is_empty()) {
        save_blocks(conn, page.id, title, &markdown_to_blocks(markdown))?;
    }
    Ok(format!(
        "Created page “{title}” (id {}) in workspace “{}”.",
        page.id,
        workspace_label(&workspace)
    ))
}

fn append_to_page(conn: &mut Connection, args: &Value) -> ToolResult {
    let page = active_page(conn, required_id(args, "page_id")?)?;
    let markdown = arg_str(args, "content").unwrap_or("");
    let new_blocks = markdown_to_blocks(markdown);
    if new_blocks.is_empty() {
        return Err("Missing `content`: nothing to append.".into());
    }
    let mut blocks = page_blocks(&page);
    if is_blank(&blocks) {
        blocks.clear();
    }
    blocks.extend(new_blocks);
    save_blocks(conn, page.id, &page.title, &blocks)?;
    Ok(format!(
        "Appended to “{}” (id {}).",
        page_title(&page.title),
        page.id
    ))
}

fn update_page(conn: &mut Connection, args: &Value) -> ToolResult {
    let page = active_page(conn, required_id(args, "page_id")?)?;
    let title = arg_str(args, "title")
        .map(str::trim)
        .filter(|t| !t.is_empty());
    let content = arg_str(args, "content");
    // An empty string is a request to remove the icon, so only absence means "keep".
    let icon = match arg_str(args, "icon") {
        Some(icon) => Some(pages::normalize_icon(Some(icon)).map_err(db_error)?),
        None => None,
    };
    let label_names = arg_labels(args)?;
    if title.is_none() && content.is_none() && icon.is_none() && label_names.is_none() {
        return Err("Nothing to update: give `title`, `icon`, `labels` and/or `content`.".into());
    }
    match (title, content) {
        (None, None) => {}
        (Some(title), None) => pages::rename_page(conn, page.id, title).map_err(db_error)?,
        (title, Some(markdown)) => {
            let title = title.unwrap_or(&page.title);
            save_blocks(conn, page.id, title, &markdown_to_blocks(markdown))?;
        }
    }
    if let Some(icon) = icon {
        pages::set_page_icon(conn, page.id, icon).map_err(db_error)?;
    }
    if let Some(names) = label_names {
        set_labels_by_name(conn, &page, &names)?;
    }
    let title = title.unwrap_or(&page.title);
    Ok(format!("Updated “{}” (id {}).", page_title(title), page.id))
}

fn edit_page(conn: &mut Connection, args: &Value) -> ToolResult {
    let page = active_page(conn, required_id(args, "page_id")?)?;
    let edits = match args.get("edits") {
        Some(Value::Array(edits)) if !edits.is_empty() => edits,
        _ => return Err("Missing `edits`: a list of { old_text, new_text }.".into()),
    };
    let blocks = markdown_blocks(conn, &page);
    let mut markdown = blocks_to_markdown(&blocks);
    for (index, edit) in edits.iter().enumerate() {
        let number = index + 1;
        let (Some(old), Some(new)) = (arg_str(edit, "old_text"), arg_str(edit, "new_text")) else {
            return Err(format!(
                "Edit {number} needs `old_text` and `new_text`. Nothing was changed."
            ));
        };
        if old.is_empty() {
            return Err(format!(
                "Edit {number}: `old_text` is empty. To add at the end, use append_to_page. Nothing was changed."
            ));
        }
        match markdown.matches(old).count() {
            1 => markdown = markdown.replacen(old, new, 1),
            0 => {
                return Err(format!(
                    "Edit {number}: `old_text` is not in the page. Copy it exactly from read_page (earlier edits in this call apply first). Nothing was changed."
                ));
            }
            count => {
                return Err(format!(
                    "Edit {number}: `old_text` appears {count} times; include more of the text around it so it appears once. Nothing was changed."
                ));
            }
        }
    }
    let edited = splice_markdown_edit(&blocks, &markdown);
    save_blocks(conn, page.id, &page.title, &edited)?;
    let count = edits.len();
    let noun = if count == 1 { "edit" } else { "edits" };
    Ok(format!(
        "Edited “{}” (id {}): {count} {noun} applied.",
        page_title(&page.title),
        page.id
    ))
}

fn move_page(conn: &mut Connection, args: &Value) -> ToolResult {
    let page = active_page(conn, required_id(args, "page_id")?)?;
    let parent = arg_id(args, "parent_page_id")?
        .map(|id| active_page(conn, id))
        .transpose()?;
    let workspace_id = match (&parent, args.get("workspace")) {
        (Some(parent), _) => parent.workspace_id,
        (None, None | Some(Value::Null)) => {
            return Err("Say where to: give `parent_page_id` or `workspace`.".into());
        }
        (None, workspace) => resolve_workspace(conn, workspace)?.id,
    };
    pages::move_page_to(conn, page.id, workspace_id, parent.map(|p| p.id)).map_err(db_error)?;
    let moved = active_page(conn, page.id)?;
    Ok(format!(
        "Moved “{}” (id {}). It is now at “{}” in workspace “{}”.",
        page_title(&moved.title),
        moved.id,
        page_path(conn, &moved),
        workspace_label(&workspace_by_id(conn, workspace_id)?)
    ))
}

fn move_page_to_trash(conn: &mut Connection, args: &Value) -> ToolResult {
    let page = active_page(conn, required_id(args, "page_id")?)?;
    trash::trash_page(conn, page.id).map_err(db_error)?;
    Ok(format!(
        "Moved “{}” (id {}) and its subpages to the trash. The user can restore them from the app.",
        page_title(&page.title),
        page.id
    ))
}

// --- Tasks ---------------------------------------------------------------------

fn list_open_tasks(conn: &mut Connection, args: &Value) -> ToolResult {
    let scope = match args.get("workspace") {
        None | Some(Value::Null) => open_workspaces(conn)?,
        Some(arg) => vec![resolve_workspace(conn, Some(arg))?],
    };
    let mut lines = Vec::new();
    let mut shown = 0;
    let mut hidden = 0;
    for workspace in &scope {
        let mut current_page = None;
        for task in home::list_open_tasks(conn, workspace.id).map_err(db_error)? {
            if shown == MAX_OPEN_TASKS {
                hidden += 1;
                continue;
            }
            if current_page != Some(task.page_id) {
                current_page = Some(task.page_id);
                let title = pages::get_page(conn, task.page_id)
                    .map(|page| page_title(&page.title).to_string())
                    .unwrap_or_default();
                if !lines.is_empty() {
                    lines.push(String::new());
                }
                lines.push(format!(
                    "{title} ({}):",
                    result_location(conn, task.page_id, workspace)
                ));
            }
            lines.push(format!("- [ ] {}", task.text.replace('\n', " ")));
            shown += 1;
        }
    }
    if lines.is_empty() {
        return Ok("No open tasks: every to-do is checked.".into());
    }
    if hidden > 0 {
        lines.push(String::new());
        lines.push(format!(
            "And {hidden} more. Give `workspace` to narrow the list."
        ));
    }
    Ok(lines.join("\n"))
}

/// The to-dos (checkListItem blocks) of a page, children included, as paths
/// of indices into the block tree.
fn collect_tasks(blocks: &[Value], path: &mut Vec<usize>, found: &mut Vec<(Vec<usize>, String)>) {
    for (index, block) in blocks.iter().enumerate() {
        path.push(index);
        if block["type"] == "checkListItem" {
            let text = inline_plain_text(&block["content"]).trim().to_string();
            found.push((path.clone(), text));
        }
        if let Some(children) = block["children"].as_array() {
            collect_tasks(children, path, found);
        }
        path.pop();
    }
}

fn block_at<'a>(blocks: &'a mut [Value], path: &[usize]) -> Option<&'a mut Value> {
    let (first, rest) = path.split_first()?;
    let block = blocks.get_mut(*first)?;
    if rest.is_empty() {
        return Some(block);
    }
    block_at(block["children"].as_array_mut()?, rest)
}

fn toggle_task(conn: &mut Connection, args: &Value) -> ToolResult {
    let page = active_page(conn, required_id(args, "page_id")?)?;
    let wanted = arg_str(args, "text").map(str::trim).unwrap_or("");
    if wanted.is_empty() {
        return Err("Missing `text`: the to-do's text.".into());
    }
    let checked = match args.get("checked") {
        None | Some(Value::Null) => None,
        Some(Value::Bool(checked)) => Some(*checked),
        Some(_) => return Err("`checked` must be true or false.".into()),
    };
    let mut blocks = page_blocks(&page);
    let mut tasks = Vec::new();
    collect_tasks(&blocks, &mut Vec::new(), &mut tasks);
    let wanted_lower = wanted.to_lowercase();
    // The to-do with exactly that text, or else the only one containing it.
    let exact: Vec<_> = tasks
        .iter()
        .filter(|(_, text)| text.to_lowercase() == wanted_lower)
        .collect();
    let matches = if exact.is_empty() {
        tasks
            .iter()
            .filter(|(_, text)| text.to_lowercase().contains(&wanted_lower))
            .collect()
    } else {
        exact
    };
    let (path, text) = match matches[..] {
        [one] => one.clone(),
        [] => {
            return Err(format!(
                "No to-do of “{}” has the text “{wanted}”. Use read_page or list_open_tasks to see them.",
                page_title(&page.title)
            ));
        }
        _ => {
            let names: Vec<String> = matches
                .iter()
                .map(|(_, text)| format!("“{text}”"))
                .collect();
            return Err(format!(
                "{} to-dos match “{wanted}”: {}. Give more of the text.",
                matches.len(),
                names.join(", ")
            ));
        }
    };
    let Some(block) = block_at(&mut blocks, &path) else {
        return Err("The to-do could not be found again.".into());
    };
    let now = checked.unwrap_or(block["props"]["checked"] != true);
    block["props"]["checked"] = Value::Bool(now);
    save_blocks(conn, page.id, &page.title, &blocks)?;
    let verb = if now { "Checked" } else { "Unchecked" };
    Ok(format!(
        "{verb} “{text}” in “{}” (id {}).",
        page_title(&page.title),
        page.id
    ))
}

// --- Calendar ------------------------------------------------------------------

/// Today's local date, YYYY-MM-DD, as the computer's clock and time zone say.
fn today(conn: &Connection) -> Result<String, String> {
    conn.query_row("SELECT date('now', 'localtime')", [], |row| row.get(0))
        .map_err(|e| e.to_string())
}

/// A YYYY-MM-DD day moved by a number of days, or `None` for an invalid date.
fn shift_date(conn: &Connection, date: &str, days: i64) -> Result<Option<String>, String> {
    conn.query_row(
        "SELECT date(?1, printf('%+d days', ?2))",
        rusqlite::params![date, days],
        |row| row.get(0),
    )
    .map_err(|e| e.to_string())
}

/// Days from one YYYY-MM-DD day to another, or `None` for an invalid date.
fn days_between(conn: &Connection, from: &str, to: &str) -> Result<Option<i64>, String> {
    conn.query_row(
        "SELECT CAST(round(julianday(?2) - julianday(?1)) AS INTEGER)",
        [from, to],
        |row| row.get(0),
    )
    .map_err(|e| e.to_string())
}

/// "Wed 2026-12-02": a day with its weekday, so assistants need not work it out.
fn day_label(date: &str) -> String {
    const WEEKDAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const OFFSETS: [i64; 12] = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4];
    let parts: Vec<i64> = date.split('-').filter_map(|p| p.parse().ok()).collect();
    let [year, month, day] = parts[..] else {
        return date.to_string();
    };
    if !(1..=12).contains(&month) {
        return date.to_string();
    }
    // Sakamoto's method; 0 is Sunday.
    let y = if month < 3 { year - 1 } else { year };
    let weekday = (y + y / 4 - y / 100 + y / 400 + OFFSETS[month as usize - 1] + day).rem_euclid(7);
    format!("{} {date}", WEEKDAYS[weekday as usize])
}

/// When an event takes place, e.g. "Wed 2026-12-02 09:30–10:00" or
/// "Sun 2026-12-20 – Sun 2026-12-27, all day".
fn event_when(event: &Event) -> String {
    let start = day_label(&event.start_date);
    let one_day = event.end_date == event.start_date;
    match (&event.start_time, &event.end_time) {
        (None, _) if one_day => format!("{start}, all day"),
        (None, _) => format!("{start} – {}, all day", day_label(&event.end_date)),
        (Some(from), Some(to)) if one_day => format!("{start} {from}–{to}"),
        (Some(from), None) if one_day => format!("{start} {from}"),
        (Some(from), Some(to)) => format!("{start} {from} – {} {to}", day_label(&event.end_date)),
        (Some(from), None) => format!("{start} {from} – {}", day_label(&event.end_date)),
    }
}

fn event_title(title: &str) -> &str {
    if title.is_empty() { "Untitled" } else { title }
}

/// One event for list_events: when, title, id, workspace and color, then notes.
fn event_entry(event: &Event, workspace: &Workspace) -> String {
    let mut line = format!(
        "- {} · {} (id {}, workspace “{}”",
        event_when(event),
        event_title(&event.title),
        event.id,
        workspace_label(workspace)
    );
    if let Some(color) = &event.color {
        line.push_str(&format!(", {color}"));
    }
    if let Some(rule) = &event.recurrence {
        line.push_str(&format!(", {}", recurrence_label(rule)));
    }
    line.push_str(&reminder_label(event.reminder));
    line.push(')');
    if !event.notes.is_empty() {
        line.push_str(&format!("\n  Notes: {}", event.notes.replace('\n', "\n  ")));
    }
    line
}

/// How an event repeats, e.g. "repeats every 2 weeks on Mon, Wed, until 2027-01-31".
fn recurrence_label(rule: &Recurrence) -> String {
    const DAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    let unit = match rule.frequency {
        Frequency::Daily => "day",
        Frequency::Weekly => "week",
        Frequency::Monthly => "month",
        Frequency::Yearly => "year",
    };
    let mut label = if rule.interval == 1 {
        format!("repeats every {unit}")
    } else {
        format!("repeats every {} {unit}s", rule.interval)
    };
    if let (Some(position), Some(&day)) = (rule.position, rule.weekdays.first()) {
        let which = match position {
            1 => "1st",
            2 => "2nd",
            3 => "3rd",
            4 => "4th",
            _ => "last",
        };
        label.push_str(&format!(
            " on the {which} {} of the month",
            DAYS[day as usize % 7]
        ));
    } else if !rule.weekdays.is_empty() {
        let days: Vec<&str> = rule
            .weekdays
            .iter()
            .map(|&d| DAYS[d as usize % 7])
            .collect();
        label.push_str(&format!(" on {}", days.join(", ")));
    }
    if let Some(until) = &rule.until {
        label.push_str(&format!(", until {until}"));
    }
    if let Some(count) = rule.count {
        label.push_str(&format!(", {count} times in all"));
    }
    label
}

/// The `recurrence` argument: `None` when left out, `Some(None)` for null.
fn arg_recurrence(args: &Value) -> Result<Option<Option<Recurrence>>, String> {
    match args.get("recurrence") {
        None => Ok(None),
        Some(Value::Null) => Ok(Some(None)),
        Some(value) => serde_json::from_value(value.clone())
            .map(|rule| Some(Some(rule)))
            .map_err(|e| format!("Invalid `recurrence`: {e}.")),
    }
}

/// The occurrence a change is for, from `occurrence_date` and `scope`.
fn arg_target(args: &Value) -> Result<Option<Target<'_>>, String> {
    let Some(date) = arg_str(args, "occurrence_date")
        .map(str::trim)
        .filter(|d| !d.is_empty())
    else {
        return Ok(None);
    };
    let scope = match arg_str(args, "scope") {
        None | Some("single") => Scope::Single,
        Some("following") => Scope::Following,
        Some("all") => Scope::All,
        Some(other) => {
            return Err(format!(
                "Unknown scope “{other}”: use single, following or all."
            ));
        }
    };
    Ok(Some(Target { date, scope }))
}

fn list_events(conn: &mut Connection, args: &Value) -> ToolResult {
    let today = today(conn)?;
    let from = arg_str(args, "from")
        .map(str::trim)
        .filter(|d| !d.is_empty())
        .unwrap_or(&today)
        .to_string();
    let to = match arg_str(args, "to").map(str::trim).filter(|d| !d.is_empty()) {
        Some(to) => to.to_string(),
        None => shift_date(conn, &from, DEFAULT_EVENT_RANGE_DAYS)?
            .ok_or_else(|| db_error(crate::db::Error::InvalidEventDate))?,
    };
    if to < from {
        return Err("`to` is before `from`.".into());
    }
    let scope = match args.get("workspace") {
        None | Some(Value::Null) => open_workspaces(conn)?,
        Some(arg) => vec![resolve_workspace(conn, Some(arg))?],
    };
    let query = arg_str(args, "query")
        .map(|q| q.trim().to_lowercase())
        .filter(|q| !q.is_empty());
    let mut found: Vec<(Event, &Workspace)> = Vec::new();
    for workspace in &scope {
        for event in events::list_events(conn, workspace.id, &from, &to).map_err(db_error)? {
            let matches = query.as_deref().is_none_or(|q| {
                event.title.to_lowercase().contains(q) || event.notes.to_lowercase().contains(q)
            });
            if matches {
                found.push((event, workspace));
            }
        }
    }
    // Each workspace comes in start order: merge them into one.
    found.sort_by(|(a, _), (b, _)| {
        (&a.start_date, a.start_time.is_some(), &a.start_time, a.id).cmp(&(
            &b.start_date,
            b.start_time.is_some(),
            &b.start_time,
            b.id,
        ))
    });
    let header = format!("Today is {}.", day_label(&today));
    let range = format!("{} to {}", day_label(&from), day_label(&to));
    if found.is_empty() {
        let filter = query
            .map(|q| format!(" matching “{q}”"))
            .unwrap_or_default();
        return Ok(format!("{header}\nNo events{filter} from {range}."));
    }
    let lines: Vec<String> = found
        .iter()
        .map(|(event, workspace)| event_entry(event, workspace))
        .collect();
    Ok(format!(
        "{header}\nEvents from {range}:\n{}",
        lines.join("\n")
    ))
}

fn create_event(conn: &mut Connection, args: &Value) -> ToolResult {
    let title = arg_str(args, "title").map(str::trim).unwrap_or("");
    if title.is_empty() {
        return Err("Missing `title`.".into());
    }
    let start_date = arg_str(args, "start_date").map(str::trim).unwrap_or("");
    if start_date.is_empty() {
        return Err("Missing `start_date` (YYYY-MM-DD).".into());
    }
    let workspace = resolve_workspace(conn, args.get("workspace"))?;
    let fields = EventFields {
        title: title.to_string(),
        start_date: start_date.to_string(),
        end_date: arg_clearable(args, "end_date").flatten(),
        start_time: arg_clearable(args, "start_time").flatten(),
        end_time: arg_clearable(args, "end_time").flatten(),
        notes: arg_str(args, "notes").unwrap_or("").to_string(),
        color: arg_clearable(args, "color").flatten(),
        recurrence: arg_recurrence(args)?.flatten(),
        reminder: arg_reminder(args)?.flatten(),
    };
    let event = events::create_event(conn, workspace.id, &fields).map_err(db_error)?;
    Ok(format!(
        "Created event “{}” (id {}) in workspace “{}”: {}{}.",
        event_title(&event.title),
        event.id,
        workspace_label(&workspace),
        event_when(&event),
        reminder_label(event.reminder)
    ))
}

/// An event that is not in a private workspace.
fn open_event(conn: &Connection, id: i64) -> Result<Event, String> {
    let event = events::get_event(conn, id).map_err(db_error)?;
    workspace_by_id(conn, event.workspace_id)?;
    Ok(event)
}

fn update_event(conn: &mut Connection, args: &Value) -> ToolResult {
    let mut event = open_event(conn, required_id(args, "event_id")?)?;
    let target = arg_target(args)?;
    if event.recurrence.is_none() && target.is_some() {
        return Err("This event does not repeat: leave out occurrence_date.".into());
    }
    // An occurrence's dates stand in for the series'.
    if let Some(target) = target {
        let length = days_between(conn, &event.start_date, &event.end_date)?.unwrap_or(0);
        event.end_date = shift_date(conn, target.date, length)?
            .ok_or_else(|| db_error(crate::db::Error::InvalidEventDate))?;
        event.start_date = target.date.to_string();
    }
    let recurrence = arg_recurrence(args)?;
    let reminder = arg_reminder(args)?;
    let keys = [
        "title",
        "start_date",
        "end_date",
        "start_time",
        "end_time",
        "notes",
        "color",
    ];
    if recurrence.is_none()
        && reminder.is_none()
        && keys.iter().all(|key| arg_str(args, key).is_none())
    {
        return Err(format!(
            "Nothing to update: give any of {}, recurrence, reminder.",
            keys.join(", ")
        ));
    }
    let title = arg_str(args, "title")
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .unwrap_or(&event.title)
        .to_string();
    let start_date = arg_clearable(args, "start_date")
        .flatten()
        .unwrap_or_else(|| event.start_date.clone());
    let end_date = match arg_clearable(args, "end_date").flatten() {
        Some(end) => end,
        // Moving the start keeps the event's length.
        None if start_date != event.start_date => {
            let length = days_between(conn, &event.start_date, &event.end_date)?.unwrap_or(0);
            shift_date(conn, &start_date, length)?
                .ok_or_else(|| db_error(crate::db::Error::InvalidEventDate))?
        }
        None => event.end_date.clone(),
    };
    let start_time = arg_clearable(args, "start_time").unwrap_or_else(|| event.start_time.clone());
    // An all-day event has no end time either.
    let end_time = match start_time {
        None => None,
        Some(_) => arg_clearable(args, "end_time").unwrap_or_else(|| event.end_time.clone()),
    };
    let fields = EventFields {
        title,
        start_date,
        end_date: Some(end_date),
        start_time,
        end_time,
        notes: arg_str(args, "notes").map_or_else(|| event.notes.clone(), str::to_string),
        color: arg_clearable(args, "color").unwrap_or_else(|| event.color.clone()),
        recurrence: recurrence.unwrap_or_else(|| event.recurrence.clone()),
        reminder: reminder.unwrap_or(event.reminder),
    };
    let updated = events::update_event(conn, event.id, &fields, target).map_err(db_error)?;
    if updated.id != event.id {
        return Ok(format!(
            "Updated event “{}”: the changed occurrences are now event id {} ({}){}.",
            event_title(&updated.title),
            updated.id,
            event_when(&updated),
            updated
                .recurrence
                .as_ref()
                .map(|rule| format!(", {}", recurrence_label(rule)))
                .unwrap_or_default()
        ));
    }
    Ok(format!(
        "Updated event “{}” (id {}): {}{}.",
        event_title(&updated.title),
        updated.id,
        event_when(&updated),
        reminder_label(updated.reminder)
    ))
}

fn delete_event(conn: &mut Connection, args: &Value) -> ToolResult {
    let event = open_event(conn, required_id(args, "event_id")?)?;
    let target = arg_target(args)?;
    events::delete_event(conn, event.id, target).map_err(db_error)?;
    let what = match target {
        Some(Target {
            date,
            scope: Scope::Single,
        }) => {
            format!("the occurrence on {} of ", day_label(date))
        }
        Some(Target {
            date,
            scope: Scope::Following,
        }) => {
            format!("the occurrences from {} on of ", day_label(date))
        }
        _ => String::new(),
    };
    Ok(format!(
        "Deleted {what}event “{}” (id {}, {}).",
        event_title(&event.title),
        event.id,
        event_when(&event)
    ))
}

#[cfg(test)]
mod tests {
    use super::day_label;

    #[test]
    fn day_labels_name_the_weekday() {
        assert_eq!(day_label("2026-12-02"), "Wed 2026-12-02");
        assert_eq!(day_label("2027-01-01"), "Fri 2027-01-01");
        assert_eq!(day_label("2024-02-29"), "Thu 2024-02-29");
        assert_eq!(day_label("2000-03-01"), "Wed 2000-03-01");
        assert_eq!(day_label("nope"), "nope");
    }
}
