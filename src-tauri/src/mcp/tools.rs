//! MCP tools: what an assistant can do with the user's pages. Pages are read
//! and written as Markdown; content is converted to BlockNote documents.

use std::collections::HashMap;

use rusqlite::Connection;
use serde_json::{Value, json};

use crate::db::pages::{self, Page, PageSummary};
use crate::db::search::{self, MATCH_END, MATCH_START};
use crate::db::trash;
use crate::db::workspaces::{self, Workspace};
use crate::markdown::{
    blocks_to_markdown, markdown_to_blocks, plain_text, refresh_page_link_titles,
};
use crate::media;

/// Shown for a workspace without a name (the default one), as in the app.
const UNNAMED_WORKSPACE: &str = "My workspace";
/// Names an assistant may use for the unnamed default workspace.
const UNNAMED_ALIASES: &[&str] = &["my workspace", "meu workspace", "default"];

type ToolResult = Result<String, String>;

/// The tool list returned by `tools/list`.
pub fn definitions() -> Value {
    let workspace_arg = json!({
        "type": ["string", "integer"],
        "description": "Workspace name or id. Defaults to the first workspace."
    });
    let page_id_arg =
        json!({ "type": "integer", "description": "Page id, from search_pages or list_pages." });
    json!([
        {
            "name": "list_workspaces",
            "title": "List workspaces",
            "description": "Lists the workspaces (separate sets of pages) with their ids and page counts.",
            "inputSchema": { "type": "object", "properties": {} },
            "annotations": { "readOnlyHint": true }
        },
        {
            "name": "list_pages",
            "title": "List pages",
            "description": "Shows the page tree of a workspace: titles, ids and nesting.",
            "inputSchema": { "type": "object", "properties": { "workspace": workspace_arg } },
            "annotations": { "readOnlyHint": true }
        },
        {
            "name": "search_pages",
            "title": "Search pages",
            "description": "Full-text search over page titles and text. Searches all workspaces unless one is given. Use it to find a page (e.g. \"books\") before reading or updating it.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Words to look for; every word must match (prefixes count)." },
                    "workspace": workspace_arg
                },
                "required": ["query"]
            },
            "annotations": { "readOnlyHint": true }
        },
        {
            "name": "read_page",
            "title": "Read page",
            "description": "Returns a page's title, location and content as Markdown.",
            "inputSchema": { "type": "object", "properties": { "page_id": page_id_arg }, "required": ["page_id"] },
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
            "description": "Renames a page, changes its icon and/or replaces its whole content with new Markdown. To edit part of a page (e.g. a list), read_page first and send the complete updated Markdown. Markdown has no columns: replacing the content of a page that uses columns puts their blocks one after another.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "page_id": page_id_arg,
                    "title": { "type": "string", "description": "New title." },
                    "icon": { "type": "string", "description": "New icon: a single emoji, or an empty string to remove it." },
                    "content": { "type": "string", "description": "New full content in Markdown; replaces the current content." }
                },
                "required": ["page_id"]
            },
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true }
        },
        {
            "name": "move_page_to_trash",
            "title": "Move page to trash",
            "description": "Moves a page and its subpages to the trash. The user can restore them from the app.",
            "inputSchema": { "type": "object", "properties": { "page_id": page_id_arg }, "required": ["page_id"] },
            "annotations": { "readOnlyHint": false, "destructiveHint": true, "idempotentHint": true }
        }
    ])
}

/// Runs a tool. `Err` is a tool error, reported to the assistant as text.
/// Returns `None` for an unknown tool name.
pub fn call(conn: &mut Connection, name: &str, args: &Value) -> Option<ToolResult> {
    let result = match name {
        "list_workspaces" => list_workspaces(conn),
        "list_pages" => list_pages(conn, args),
        "search_pages" => search_pages(conn, args),
        "read_page" => read_page(conn, args),
        "create_page" => create_page(conn, args),
        "append_to_page" => append_to_page(conn, args),
        "update_page" => update_page(conn, args),
        "move_page_to_trash" => move_page_to_trash(conn, args),
        _ => return None,
    };
    Some(result)
}

// --- Arguments and lookups ---------------------------------------------------------

fn db_error(error: crate::db::Error) -> String {
    match error {
        crate::db::Error::PageNotFound => "Page not found. Use search_pages to find its id.".into(),
        crate::db::Error::ParentNotFound => "Parent page not found (or it is in the trash).".into(),
        crate::db::Error::WorkspaceNotFound => "Workspace not found. Use list_workspaces.".into(),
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

fn workspace_label(workspace: &Workspace) -> &str {
    if workspace.name.is_empty() {
        UNNAMED_WORKSPACE
    } else {
        &workspace.name
    }
}

/// The workspace named by `arg` (name or id), or the first one when absent.
fn resolve_workspace(conn: &Connection, arg: Option<&Value>) -> Result<Workspace, String> {
    let all = workspaces::list_workspaces(conn).map_err(db_error)?;
    let found = match arg {
        None | Some(Value::Null) => all.into_iter().next(),
        Some(Value::Number(n)) => all.into_iter().find(|w| Some(w.id) == n.as_i64()),
        Some(Value::String(name)) => {
            let wanted = name.trim().to_lowercase();
            if let Ok(id) = wanted.parse::<i64>() {
                all.into_iter().find(|w| w.id == id)
            } else {
                all.into_iter().find(|w| {
                    w.name.to_lowercase() == wanted
                        || (w.name.is_empty() && UNNAMED_ALIASES.contains(&wanted.as_str()))
                })
            }
        }
        Some(_) => None,
    };
    found.ok_or_else(|| "Workspace not found. Use list_workspaces to see the names.".to_string())
}

fn workspace_by_id(conn: &Connection, id: i64) -> Result<Workspace, String> {
    resolve_workspace(conn, Some(&json!(id)))
}

/// An active (not trashed) page.
fn active_page(conn: &Connection, id: i64) -> Result<Page, String> {
    let page = pages::get_page(conn, id).map_err(db_error)?;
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

fn page_blocks(page: &Page) -> Vec<Value> {
    serde_json::from_str::<Value>(&page.content)
        .ok()
        .and_then(|v| v.as_array().cloned())
        .unwrap_or_default()
}

/// True for a document with no text: `[]` or a single empty paragraph.
fn is_blank(blocks: &[Value]) -> bool {
    blocks.iter().all(|b| {
        b["type"] == "paragraph"
            && b["content"].as_array().is_none_or(Vec::is_empty)
            && b["children"].as_array().is_none_or(Vec::is_empty)
    })
}

fn save_blocks(
    conn: &mut Connection,
    id: i64,
    title: &str,
    blocks: &[Value],
) -> Result<(), String> {
    let content = serde_json::to_string(blocks).map_err(|e| e.to_string())?;
    pages::save_page(conn, id, title, &content, &plain_text(blocks)).map_err(db_error)
}

// --- Tools ---------------------------------------------------------------------

fn list_workspaces(conn: &mut Connection) -> ToolResult {
    let all = workspaces::list_workspaces(conn).map_err(db_error)?;
    let lines: Vec<String> = all
        .iter()
        .map(|w| {
            let count = pages::list_pages(conn, w.id).map(|p| p.len()).unwrap_or(0);
            format!("- {} (id {}): {count} pages", workspace_label(w), w.id)
        })
        .collect();
    Ok(lines.join("\n"))
}

fn list_pages(conn: &mut Connection, args: &Value) -> ToolResult {
    let workspace = resolve_workspace(conn, args.get("workspace"))?;
    let all = pages::list_pages(conn, workspace.id).map_err(db_error)?;
    if all.is_empty() {
        return Ok(format!(
            "The workspace “{}” has no pages.",
            workspace_label(&workspace)
        ));
    }
    let mut children: HashMap<Option<i64>, Vec<&PageSummary>> = HashMap::new();
    for page in &all {
        children.entry(page.parent_id).or_default().push(page);
    }
    let mut lines = vec![format!("Pages in “{}”:", workspace_label(&workspace))];
    fn visit(
        children: &HashMap<Option<i64>, Vec<&PageSummary>>,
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
            lines.push(format!(
                "{}- {icon}{} (id {})",
                "  ".repeat(depth),
                page_title(&page.title),
                page.id
            ));
            visit(children, Some(page.id), depth + 1, lines);
        }
    }
    visit(&children, None, 0, &mut lines);
    Ok(lines.join("\n"))
}

fn search_pages(conn: &mut Connection, args: &Value) -> ToolResult {
    let query = arg_str(args, "query").map(str::trim).unwrap_or("");
    if query.is_empty() {
        return Err("Missing `query`.".into());
    }
    let scope = match args.get("workspace") {
        None | Some(Value::Null) => workspaces::list_workspaces(conn).map_err(db_error)?,
        Some(arg) => vec![resolve_workspace(conn, Some(arg))?],
    };
    let mut lines = Vec::new();
    for workspace in &scope {
        for result in search::search_pages(conn, workspace.id, query).map_err(db_error)? {
            let snippet = result
                .snippet
                .replace(MATCH_START, "**")
                .replace(MATCH_END, "**");
            lines.push(format!(
                "- {} (id {}, workspace “{}”): {}",
                page_title(&result.title),
                result.id,
                workspace_label(workspace),
                snippet.replace('\n', " ")
            ));
        }
    }
    if lines.is_empty() {
        return Ok(format!("No pages match “{query}”."));
    }
    Ok(lines.join("\n"))
}

fn read_page(conn: &mut Connection, args: &Value) -> ToolResult {
    let page = active_page(conn, required_id(args, "page_id")?)?;
    let workspace = workspace_by_id(conn, page.workspace_id)?;
    let subpages: Vec<String> = pages::list_pages(conn, page.workspace_id)
        .map_err(db_error)?
        .into_iter()
        .filter(|p| p.parent_id == Some(page.id))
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
    if !subpages.is_empty() {
        header.push(format!("Subpages: {}", subpages.join(", ")));
    }
    // Page links show the linked page's current title, as in the app.
    let mut blocks = page_blocks(&page);
    refresh_page_link_titles(&mut blocks, &|id| {
        pages::get_page(conn, id)
            .ok()
            .filter(|p| p.deleted_at.is_none())
            .map(|p| page_title(&p.title).to_string())
    });
    let body = blocks_to_markdown(&blocks);
    let body = if body.trim().is_empty() {
        "(empty page)".to_string()
    } else {
        body
    };
    Ok(format!("{}\n\n---\n\n{body}", header.join("\n")))
}

fn create_page(conn: &mut Connection, args: &Value) -> ToolResult {
    let title = arg_str(args, "title").map(str::trim).unwrap_or("");
    if title.is_empty() {
        return Err("Missing `title`.".into());
    }
    let icon = pages::normalize_icon(arg_str(args, "icon")).map_err(db_error)?;
    let parent_id = arg_id(args, "parent_page_id")?;
    let workspace = match parent_id {
        Some(parent) => workspace_by_id(conn, active_page(conn, parent)?.workspace_id)?,
        None => resolve_workspace(conn, args.get("workspace"))?,
    };
    let page = pages::create_page(conn, workspace.id, parent_id, title).map_err(db_error)?;
    if icon.is_some() {
        pages::set_page_icon(conn, page.id, icon).map_err(db_error)?;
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
    if title.is_none() && content.is_none() && icon.is_none() {
        return Err("Nothing to update: give `title`, `icon` and/or `content`.".into());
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
    let title = title.unwrap_or(&page.title);
    Ok(format!("Updated “{}” (id {}).", page_title(title), page.id))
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
