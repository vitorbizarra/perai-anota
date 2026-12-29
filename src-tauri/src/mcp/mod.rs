//! A Model Context Protocol (MCP) server over stdio, so AI assistants such as
//! Claude can read and write the user's pages and calendar. It is started by the assistant
//! as `perai-anota --mcp` and talks JSON-RPC 2.0, one message per line. No
//! network is involved: the assistant app spawns this process locally.

mod tools;

use std::io::{self, BufRead, Write};

use rusqlite::Connection;
use serde_json::{Value, json};

/// Protocol versions this server understands, newest first.
const PROTOCOL_VERSIONS: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS: &str = "Peraí, Anota! is the user's local notes app. Pages are organized in \
workspaces and can be nested. Content is exchanged as Markdown; [[Page title]] links to the page with that title, or to one created when the link is clicked; $...$ and $$...$$ are LaTeX formulas a ```mermaid code block is drawn as a diagram, and a ```quiz code block is an interactive multiple-choice question: the question on the first lines, then one alternative per line as - [ ] (wrong) or - [x] (the one right answer), then > lines with the explanation; the question and the explanation may hold $...$ formulas, `code`, **bold**, Markdown tables, $$ formulas and fenced code (open and close the quiz with four backticks, ````quiz, when there is a ``` fence inside it). To find a page the user mentions \
(e.g. their book list), use search_pages, then read_page. A ```secret code block is a field with a label and an encrypted value (perai1:…) that you cannot read: leave it exactly as it is, and to make one for the user to fill in write only its label; never ask for the value. Private pages and workspaces are encrypted too and cannot be read or changed from here. To jot something down, prefer \
append_to_page on a fitting page, or create_page. To change part of a page, read it and use edit_page, which \
replaces pieces of its Markdown; update_page replaces the whole content. move_page puts a page inside another one. create_workspace makes a workspace and update_workspace renames it or changes its icon, color or theme. Pages and workspaces can only be moved to the trash (move_page_to_trash, move_workspace_to_trash): restoring them or deleting them for good is up to the user, in the app. To-dos are - [ ] items: list_open_tasks gathers the unchecked ones of all pages and toggle_task checks one off. The calendar holds events with local dates (YYYY-MM-DD) and times (HH:MM): use list_events to see what is planned (it also says what day today is), then create_event, update_event or delete_event. Deleting an event is permanent.";

const PARSE_ERROR: i64 = -32700;
const INVALID_REQUEST: i64 = -32600;
const METHOD_NOT_FOUND: i64 = -32601;
const INVALID_PARAMS: i64 = -32602;

pub struct Server {
    conn: Connection,
}

impl Server {
    pub fn new(conn: Connection) -> Self {
        Self { conn }
    }

    /// Reads requests from `input` until it closes, writing responses to `output`.
    pub fn run(&mut self, input: impl BufRead, mut output: impl Write) -> io::Result<()> {
        for line in input.lines() {
            let line = line?;
            if line.trim().is_empty() {
                continue;
            }
            for response in self.handle_line(&line) {
                serde_json::to_writer(&mut output, &response)?;
                output.write_all(b"\n")?;
                output.flush()?;
            }
        }
        Ok(())
    }

    /// Handles one line of input: a message or a batch. Returns the responses.
    pub fn handle_line(&mut self, line: &str) -> Vec<Value> {
        match serde_json::from_str::<Value>(line) {
            Ok(Value::Array(batch)) => batch
                .into_iter()
                .filter_map(|message| self.handle_message(message))
                .collect(),
            Ok(message) => self.handle_message(message).into_iter().collect(),
            Err(_) => vec![error_response(Value::Null, PARSE_ERROR, "Parse error")],
        }
    }

    fn handle_message(&mut self, message: Value) -> Option<Value> {
        let id = message.get("id").cloned();
        let Some(method) = message.get("method").and_then(Value::as_str) else {
            // Responses from the client need no answer; anything else is invalid.
            if message.get("result").is_some() || message.get("error").is_some() {
                return None;
            }
            return id.map(|id| error_response(id, INVALID_REQUEST, "Invalid request"));
        };
        let params = message.get("params").cloned().unwrap_or(Value::Null);
        let outcome = match method {
            "initialize" => Ok(initialize_result(&params)),
            "ping" => Ok(json!({})),
            "tools/list" => Ok(json!({ "tools": tools::definitions() })),
            "tools/call" => self.call_tool(&params),
            _ if method.starts_with("notifications/") => return None,
            _ => Err((METHOD_NOT_FOUND, format!("Method not found: {method}"))),
        };
        // Notifications (no id) never get a response.
        let id = id?;
        Some(match outcome {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err((code, message)) => error_response(id, code, &message),
        })
    }

    fn call_tool(&mut self, params: &Value) -> Result<Value, (i64, String)> {
        let name = params
            .get("name")
            .and_then(Value::as_str)
            .ok_or((INVALID_PARAMS, "Missing tool name".to_string()))?;
        let args = params
            .get("arguments")
            .cloned()
            .unwrap_or_else(|| json!({}));
        let result = tools::call(&mut self.conn, name, &args)
            .ok_or_else(|| (INVALID_PARAMS, format!("Unknown tool: {name}")))?;
        Ok(match result {
            Ok(text) => json!({ "content": [{ "type": "text", "text": text }] }),
            Err(text) => json!({ "content": [{ "type": "text", "text": text }], "isError": true }),
        })
    }
}

fn initialize_result(params: &Value) -> Value {
    let requested = params.get("protocolVersion").and_then(Value::as_str);
    let version = requested
        .filter(|v| PROTOCOL_VERSIONS.contains(v))
        .unwrap_or(PROTOCOL_VERSIONS[0]);
    json!({
        "protocolVersion": version,
        "capabilities": { "tools": { "listChanged": false } },
        "serverInfo": {
            "name": "perai-anota",
            "title": "Peraí, Anota!",
            "version": env!("CARGO_PKG_VERSION"),
        },
        "instructions": INSTRUCTIONS,
    })
}

fn error_response(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;

    fn server() -> Server {
        Server::new(open_in_memory().unwrap())
    }

    fn request(server: &mut Server, id: i64, method: &str, params: Value) -> Value {
        let line =
            json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }).to_string();
        let mut responses = server.handle_line(&line);
        assert_eq!(responses.len(), 1);
        responses.remove(0)
    }

    /// Calls a tool and returns (text, is_error).
    fn tool(server: &mut Server, name: &str, args: Value) -> (String, bool) {
        let response = request(
            server,
            9,
            "tools/call",
            json!({ "name": name, "arguments": args }),
        );
        let result = &response["result"];
        (
            result["content"][0]["text"].as_str().unwrap().to_string(),
            result["isError"] == true,
        )
    }

    /// Id at the end of messages like "Created page “x” (id 3) ...".
    fn created_id(text: &str) -> i64 {
        let start = text.find("(id ").unwrap() + 4;
        text[start..].split(')').next().unwrap().parse().unwrap()
    }

    #[test]
    fn private_pages_and_workspaces_stay_out_of_reach() {
        use crate::db::{events, pages, privacy, vault, workspaces};
        let mut s = server();
        // The app's own connection does this; here one connection stands for both.
        let key = vault::attach(&s.conn).unwrap();
        vault::setup(&s.conn, &key, "correct horse").unwrap();
        let mut create = |title: &str, args: Value| {
            let mut args = args;
            args["title"] = json!(title);
            args["content"] = json!("- [ ] zebra");
            created_id(&tool(&mut s, "create_page", args).0)
        };
        let hidden = create("Oculta", json!({}));
        let child = create("Filha", json!({ "parent_page_id": hidden }));
        let open = create("Aberta", json!({}));
        let work = workspaces::create_workspace(&s.conn, "Cofre").unwrap().id;
        let event = events::create_event(
            &s.conn,
            work,
            &events::EventFields {
                title: "Consulta".into(),
                start_date: "2026-12-28".into(),
                ..Default::default()
            },
        )
        .unwrap()
        .id;
        privacy::set_page_private(&mut s.conn, hidden, true).unwrap();
        privacy::set_workspace_private(&mut s.conn, work, true).unwrap();
        let before = pages::get_page(&s.conn, hidden).unwrap();
        vault::lock(&s.conn, &key).unwrap();

        for (name, args) in [
            ("read_page", json!({ "page_id": hidden })),
            ("read_page", json!({ "page_id": child })),
            ("update_page", json!({ "page_id": hidden, "content": "x" })),
            ("update_page", json!({ "page_id": hidden, "icon": "" })),
            (
                "append_to_page",
                json!({ "page_id": hidden, "content": "x" }),
            ),
            ("move_page_to_trash", json!({ "page_id": hidden })),
            (
                "move_page",
                json!({ "page_id": open, "parent_page_id": hidden }),
            ),
            (
                "move_page",
                json!({ "page_id": open, "workspace": "Cofre" }),
            ),
            (
                "create_page",
                json!({ "title": "x", "parent_page_id": hidden }),
            ),
            ("create_page", json!({ "title": "x", "workspace": "Cofre" })),
            ("list_pages", json!({ "workspace": work })),
            (
                "update_workspace",
                json!({ "workspace": "Cofre", "name": "x" }),
            ),
            ("move_workspace_to_trash", json!({ "workspace": "Cofre" })),
            (
                "create_event",
                json!({ "title": "x", "start_date": "2026-12-28", "workspace": "Cofre" }),
            ),
            ("update_event", json!({ "event_id": event, "title": "x" })),
            ("delete_event", json!({ "event_id": event })),
        ] {
            let (text, is_error) = tool(&mut s, name, args);
            assert!(is_error && text.contains("private"), "{name}: {text}");
        }
        let (list, _) = tool(&mut s, "list_pages", json!({}));
        assert!(
            list.contains("Aberta") && list.contains("2 private pages"),
            "{list}"
        );
        assert!(!list.contains("Oculta") && !list.contains("Untitled"));
        let (found, _) = tool(&mut s, "search_pages", json!({ "query": "zebra" }));
        assert!(
            found.contains("Aberta") && !found.contains(&format!("id {hidden}")),
            "{found}"
        );
        let (tasks, _) = tool(&mut s, "list_open_tasks", json!({}));
        assert_eq!(tasks.matches("zebra").count(), 1);
        let (events, _) = tool(&mut s, "list_events", json!({ "from": "2026-12-28" }));
        assert!(events.contains("No events"), "{events}");
        assert!(
            tool(&mut s, "list_workspaces", json!({}))
                .0
                .contains("Cofre (id")
        );

        vault::unlock(&s.conn, &key, "correct horse").unwrap();
        assert_eq!(pages::get_page(&s.conn, hidden).unwrap(), before);
    }

    #[test]
    fn initialize_negotiates_the_protocol_version() {
        let mut s = server();
        let known = request(
            &mut s,
            1,
            "initialize",
            json!({ "protocolVersion": "2025-06-18" }),
        );
        assert_eq!(known["result"]["protocolVersion"], "2025-06-18");
        assert_eq!(known["result"]["serverInfo"]["name"], "perai-anota");
        assert!(known["result"]["capabilities"]["tools"].is_object());

        let unknown = request(
            &mut s,
            2,
            "initialize",
            json!({ "protocolVersion": "1999-01-01" }),
        );
        assert_eq!(unknown["result"]["protocolVersion"], PROTOCOL_VERSIONS[0]);
    }

    #[test]
    fn lists_tools_with_schemas() {
        let mut s = server();
        let response = request(&mut s, 1, "tools/list", json!({}));
        let tools = response["result"]["tools"].as_array().unwrap();
        assert_eq!(tools.len(), 19);
        for tool in tools {
            assert!(tool["name"].is_string());
            assert_eq!(tool["inputSchema"]["type"], "object");
        }
    }

    #[test]
    fn notifications_get_no_response_and_errors_are_reported() {
        let mut s = server();
        let note = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }).to_string();
        assert!(s.handle_line(&note).is_empty());

        assert_eq!(s.handle_line("{not json")[0]["error"]["code"], PARSE_ERROR);
        let missing = request(&mut s, 3, "resources/list", json!({}));
        assert_eq!(missing["error"]["code"], METHOD_NOT_FOUND);
        let unknown_tool = request(&mut s, 4, "tools/call", json!({ "name": "nope" }));
        assert_eq!(unknown_tool["error"]["code"], INVALID_PARAMS);
        assert_eq!(request(&mut s, 5, "ping", json!({}))["result"], json!({}));
    }

    #[test]
    fn read_page_lists_the_pages_that_link_to_it() {
        let mut s = server();
        let (text, _) = tool(&mut s, "create_page", json!({ "title": "Duna" }));
        let target = created_id(&text);
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": target }));
        assert!(!page.contains("Linked from"), "{page}");

        let link = format!("Ler [Duna](perai-anota://page/{target}) nas férias");
        let (text, _) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Planos", "content": link }),
        );
        let source = created_id(&text);
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": target }));
        assert!(
            page.contains(&format!("Linked from: Planos (id {source})")),
            "{page}"
        );
    }

    #[test]
    fn creates_reads_appends_and_updates_a_book_list() {
        let mut s = server();
        let (text, error) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Livros", "content": "- [ ] Duna\n- [x] Neuromancer" }),
        );
        assert!(!error, "{text}");
        let id = created_id(&text);

        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(page.contains("Title: Livros"));
        assert!(page.ends_with("- [ ] Duna\n- [x] Neuromancer"), "{page}");

        tool(
            &mut s,
            "append_to_page",
            json!({ "page_id": id, "content": "- [ ] Fundação" }),
        );
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(
            page.ends_with("- [x] Neuromancer\n- [ ] Fundação"),
            "{page}"
        );

        let (_, error) = tool(
            &mut s,
            "update_page",
            json!({ "page_id": id, "content": "- [x] Duna\n- [x] Neuromancer\n- [ ] Fundação" }),
        );
        assert!(!error);
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(
            page.ends_with("- [x] Duna\n- [x] Neuromancer\n- [ ] Fundação"),
            "{page}"
        );

        // The search index follows the written content.
        let (found, _) = tool(&mut s, "search_pages", json!({ "query": "fundação" }));
        assert!(found.contains(&format!("Livros (id {id}")), "{found}");
    }

    #[test]
    fn sets_changes_and_removes_the_page_icon() {
        let mut s = server();
        let (text, error) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Livros", "icon": "📚" }),
        );
        assert!(!error, "{text}");
        let id = created_id(&text);
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(page.contains("Icon: 📚"), "{page}");

        // Changing only the icon keeps the title and content.
        let (text, error) = tool(
            &mut s,
            "update_page",
            json!({ "page_id": id, "icon": "📖" }),
        );
        assert!(!error, "{text}");
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(
            page.contains("Title: Livros") && page.contains("Icon: 📖"),
            "{page}"
        );

        // Updating the content without `icon` keeps the icon.
        tool(
            &mut s,
            "update_page",
            json!({ "page_id": id, "content": "Duna" }),
        );
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(page.contains("Icon: 📖"), "{page}");

        // An empty string removes it.
        tool(&mut s, "update_page", json!({ "page_id": id, "icon": "" }));
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(!page.contains("Icon:"), "{page}");

        // An invalid icon is rejected before anything is created.
        let (_, error) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Outra", "icon": "not an emoji at all" }),
        );
        assert!(error);
        let (list, _) = tool(&mut s, "list_pages", json!({}));
        assert!(!list.contains("Outra"), "{list}");
    }

    #[test]
    fn sets_lists_and_clears_page_labels() {
        let mut s = server();
        let (text, error) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Duna", "labels": ["Livros", "Ficção"] }),
        );
        assert!(!error, "{text}");
        let id = created_id(&text);
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(page.contains("Labels: Livros, Ficção"), "{page}");
        let (list, _) = tool(&mut s, "list_pages", json!({}));
        assert!(
            list.contains(&format!("Duna (id {id}) [Livros, Ficção]")),
            "{list}"
        );
        assert!(list.ends_with("Labels: Livros, Ficção"), "{list}");

        // Names match existing labels ignoring case; the content is kept.
        tool(
            &mut s,
            "update_page",
            json!({ "page_id": id, "content": "Herbert" }),
        );
        let (text, error) = tool(
            &mut s,
            "update_page",
            json!({ "page_id": id, "labels": ["ficção", "Lido"] }),
        );
        assert!(!error, "{text}");
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(
            page.contains("Labels: Ficção, Lido") && page.contains("Herbert"),
            "{page}"
        );

        // An empty list removes them; the workspace keeps its labels.
        tool(
            &mut s,
            "update_page",
            json!({ "page_id": id, "labels": [] }),
        );
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(!page.contains("Labels:"), "{page}");
        let (list, _) = tool(&mut s, "list_pages", json!({}));
        assert!(list.ends_with("Labels: Livros, Ficção, Lido"), "{list}");

        // Search and list by label.
        let (other, _) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Fundação", "labels": ["Lido"] }),
        );
        let other = created_id(&other);
        tool(
            &mut s,
            "update_page",
            json!({ "page_id": id, "labels": ["Ficção"] }),
        );
        let (found, error) = tool(&mut s, "search_pages", json!({ "labels": ["lido"] }));
        assert!(!error, "{found}");
        assert!(
            found.contains(&format!("(id {other}")) && !found.contains("Duna"),
            "{found}"
        );
        let (found, _) = tool(
            &mut s,
            "search_pages",
            json!({ "query": "herbert", "labels": ["Ficção"] }),
        );
        assert!(found.contains("Duna"), "{found}");
        let (found, _) = tool(
            &mut s,
            "search_pages",
            json!({ "query": "herbert", "labels": ["Lido"] }),
        );
        assert!(
            found.starts_with("No pages with the labels Lido"),
            "{found}"
        );
        let (found, _) = tool(&mut s, "search_pages", json!({ "labels": ["Nenhuma"] }));
        assert!(found.starts_with("No pages have"), "{found}");
        tool(
            &mut s,
            "update_page",
            json!({ "page_id": id, "labels": [] }),
        );

        // A bad name is rejected before the page is created.
        let (_, error) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Outra", "labels": ["  "] }),
        );
        assert!(error);
        let (list, _) = tool(&mut s, "list_pages", json!({}));
        assert!(!list.contains("Outra"), "{list}");
    }

    #[test]
    fn append_replaces_a_blank_page_and_create_nests_under_a_parent() {
        let mut s = server();
        let parent = created_id(&tool(&mut s, "create_page", json!({ "title": "Leituras" })).0);
        let child = created_id(
            &tool(
                &mut s,
                "create_page",
                json!({ "title": "2026", "parent_page_id": parent }),
            )
            .0,
        );
        tool(
            &mut s,
            "append_to_page",
            json!({ "page_id": child, "content": "Primeira nota" }),
        );

        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": child }));
        assert!(page.contains("Path: Leituras / 2026"));
        assert!(page.ends_with("---\n\nPrimeira nota"), "{page}");
        let (parent_page, _) = tool(&mut s, "read_page", json!({ "page_id": parent }));
        assert!(parent_page.contains(&format!("Subpages: 2026 (id {child})")));

        let (tree, _) = tool(&mut s, "list_pages", json!({}));
        assert!(tree.contains("- Leituras"));
        assert!(tree.contains("  - 2026"));
    }

    #[test]
    fn workspaces_are_found_by_name_or_id() {
        let mut s = server();
        let work = crate::db::workspaces::create_workspace(&s.conn, "Trabalho").unwrap();
        let (text, error) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Reunião", "workspace": "trabalho" }),
        );
        assert!(!error, "{text}");
        assert!(text.contains("workspace “Trabalho”"));

        let (list, _) = tool(&mut s, "list_workspaces", json!({}));
        assert!(list.contains("- My workspace (id 1): 0 pages"));
        assert!(list.contains(&format!("- Trabalho (id {}): 1 pages", work.id)));

        let (_, error) = tool(&mut s, "list_pages", json!({ "workspace": "Inexistente" }));
        assert!(error);
        let (tree, _) = tool(&mut s, "list_pages", json!({ "workspace": work.id }));
        assert!(tree.contains("Reunião"));
    }

    #[test]
    fn creates_and_updates_workspaces() {
        let mut s = server();
        let (text, error) = tool(
            &mut s,
            "create_workspace",
            json!({ "name": " Trabalho ", "icon": "💼", "color": "green" }),
        );
        assert!(!error, "{text}");
        let work = created_id(&text);
        let line = |s: &mut Server| {
            let (list, _) = tool(s, "list_workspaces", json!({}));
            list.lines().last().unwrap().to_string()
        };
        assert_eq!(
            line(&mut s),
            format!("- Trabalho (id {work}): 0 pages, icon 💼, color green")
        );

        // What is left out stays; an empty string removes.
        let (text, error) = tool(
            &mut s,
            "update_workspace",
            json!({ "workspace": "trabalho", "name": "Empresa", "icon": "", "theme": "nord" }),
        );
        assert!(!error, "{text}");
        assert_eq!(
            line(&mut s),
            format!("- Empresa (id {work}): 0 pages, color green, theme nord")
        );
        // Changing only the case of its own name is fine.
        let (text, error) = tool(
            &mut s,
            "update_workspace",
            json!({ "workspace": work, "name": "EMPRESA" }),
        );
        assert!(!error, "{text}");

        for (name, args, expected) in [
            ("create_workspace", json!({}), "Missing `name`"),
            ("create_workspace", json!({ "name": "empresa" }), "already"),
            (
                "create_workspace",
                json!({ "name": "My workspace" }),
                "already",
            ),
            (
                "create_workspace",
                json!({ "name": "x", "color": "pink" }),
                "Invalid color",
            ),
            (
                "create_workspace",
                json!({ "name": "x", "theme": "neon" }),
                "Invalid theme",
            ),
            (
                "update_workspace",
                json!({ "name": "x" }),
                "Missing `workspace`",
            ),
            (
                "update_workspace",
                json!({ "workspace": work }),
                "Nothing to update",
            ),
            (
                "update_workspace",
                json!({ "workspace": work, "name": " " }),
                "cannot be empty",
            ),
            (
                "update_workspace",
                json!({ "workspace": 1, "name": "Empresa" }),
                "already",
            ),
            (
                "update_workspace",
                json!({ "workspace": "Nenhum", "name": "x" }),
                "not found",
            ),
        ] {
            let (text, error) = tool(&mut s, name, args);
            assert!(error && text.contains(expected), "{name}: {text}");
        }
        // The refused ones left nothing behind.
        let (list, _) = tool(&mut s, "list_workspaces", json!({}));
        assert_eq!(list.lines().count(), 2);
    }

    #[test]
    fn a_workspace_named_like_a_number_is_found() {
        let mut s = server();
        tool(&mut s, "create_workspace", json!({ "name": "2026" }));
        let (text, error) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Metas", "workspace": "2026" }),
        );
        assert!(!error && text.contains("workspace “2026”"), "{text}");
    }

    #[test]
    fn deleting_only_moves_to_the_trash() {
        use crate::db::{pages, trash, workspaces};
        let mut s = server();
        let work = created_id(&tool(&mut s, "create_workspace", json!({ "name": "Velho" })).0);
        let mut create = |title: &str| {
            let args = json!({ "title": title, "content": "zebra", "workspace": work });
            created_id(&tool(&mut s, "create_page", args).0)
        };
        let (kept, trashed) = (create("Plano"), create("Rascunho"));
        let (text, error) = tool(&mut s, "move_page_to_trash", json!({ "page_id": trashed }));
        assert!(!error, "{text}");

        let (text, error) = tool(&mut s, "move_workspace_to_trash", json!({}));
        assert!(error && text.contains("Missing `workspace`"), "{text}");
        let args = json!({ "workspace": "velho" });
        let (text, error) = tool(&mut s, "move_workspace_to_trash", args.clone());
        assert!(!error && text.contains("can restore"), "{text}");

        // Asking again, or for pages already in the trash, erases nothing.
        for (name, args) in [
            ("move_workspace_to_trash", args),
            ("move_workspace_to_trash", json!({ "workspace": work })),
            ("move_page_to_trash", json!({ "page_id": kept })),
            ("move_page_to_trash", json!({ "page_id": trashed })),
        ] {
            let (text, error) = tool(&mut s, name, args);
            assert!(error, "{name}: {text}");
        }
        let (text, error) = tool(&mut s, "move_workspace_to_trash", json!({ "workspace": 1 }));
        assert!(error && text.contains("only workspace"), "{text}");

        workspaces::restore_workspace(&s.conn, work).unwrap();
        trash::restore_page(&mut s.conn, trashed).unwrap();
        for id in [kept, trashed] {
            let page = pages::get_page(&s.conn, id).unwrap();
            assert!(page.deleted_at.is_none() && page.content.contains("zebra"));
        }
    }

    #[test]
    fn trashed_workspaces_are_out_of_reach() {
        use crate::db::{events, workspaces};
        let mut s = server();
        let work = created_id(&tool(&mut s, "create_workspace", json!({ "name": "Velho" })).0);
        let page = created_id(
            &tool(
                &mut s,
                "create_page",
                json!({ "title": "Plano", "content": "- [ ] zebra", "workspace": work }),
            )
            .0,
        );
        let event = events::create_event(
            &s.conn,
            work,
            &events::EventFields {
                title: "Consulta".into(),
                start_date: "2026-12-28".into(),
                ..Default::default()
            },
        )
        .unwrap()
        .id;
        workspaces::trash_workspace(&mut s.conn, work).unwrap();

        for (name, args) in [
            ("read_page", json!({ "page_id": page })),
            ("append_to_page", json!({ "page_id": page, "content": "x" })),
            ("move_page", json!({ "page_id": page, "workspace": 1 })),
            ("list_pages", json!({ "workspace": "Velho" })),
            (
                "update_workspace",
                json!({ "workspace": work, "name": "x" }),
            ),
            ("create_page", json!({ "title": "x", "workspace": work })),
            ("update_event", json!({ "event_id": event, "title": "x" })),
            ("delete_event", json!({ "event_id": event })),
        ] {
            let (text, error) = tool(&mut s, name, args);
            assert!(error, "{name}: {text}");
        }
        for (name, args) in [
            ("list_workspaces", json!({})),
            ("search_pages", json!({ "query": "zebra" })),
            ("list_open_tasks", json!({})),
            ("list_events", json!({ "from": "2026-12-28" })),
        ] {
            let (text, _) = tool(&mut s, name, args);
            assert!(
                !text.contains("Velho") && !text.contains("Plano") && !text.contains("Consulta"),
                "{name}: {text}"
            );
        }
        // The name is free again.
        let (text, error) = tool(&mut s, "create_workspace", json!({ "name": "Velho" }));
        assert!(!error, "{text}");
    }

    #[test]
    fn move_page_changes_the_parent_or_the_workspace() {
        let mut s = server();
        let work = crate::db::workspaces::create_workspace(&s.conn, "Trabalho").unwrap();
        let releases = created_id(&tool(&mut s, "create_page", json!({ "title": "Releases" })).0);
        let page = created_id(
            &tool(
                &mut s,
                "create_page",
                json!({ "title": "0.1.0", "content": "Notas" }),
            )
            .0,
        );

        let (text, error) = tool(
            &mut s,
            "move_page",
            json!({ "page_id": page, "parent_page_id": releases }),
        );
        assert!(!error, "{text}");
        assert!(text.contains("now at “Releases / 0.1.0”"), "{text}");
        let (read, _) = tool(&mut s, "read_page", json!({ "page_id": page }));
        assert!(read.ends_with("Notas"), "{read}");

        // Not inside its own subpage, nor nowhere in particular.
        let (text, error) = tool(
            &mut s,
            "move_page",
            json!({ "page_id": releases, "parent_page_id": page }),
        );
        assert!(error && text.contains("inside itself"), "{text}");
        let (text, error) = tool(&mut s, "move_page", json!({ "page_id": page }));
        assert!(error && text.starts_with("Say where to"), "{text}");

        // The subpages go along to another workspace.
        let (text, error) = tool(
            &mut s,
            "move_page",
            json!({ "page_id": releases, "workspace": "trabalho" }),
        );
        assert!(!error, "{text}");
        let (tree, _) = tool(&mut s, "list_pages", json!({ "workspace": work.id }));
        assert!(
            tree.contains("- Releases") && tree.contains("  - 0.1.0"),
            "{tree}"
        );
    }

    #[test]
    fn trash_hides_the_page_from_tools() {
        let mut s = server();
        let id = created_id(&tool(&mut s, "create_page", json!({ "title": "Rascunho" })).0);
        let (_, error) = tool(&mut s, "move_page_to_trash", json!({ "page_id": id }));
        assert!(!error);

        let (text, error) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(error);
        assert!(text.contains("trash"));
        let (_, error) = tool(
            &mut s,
            "append_to_page",
            json!({ "page_id": id, "content": "x" }),
        );
        assert!(error);
        let (found, _) = tool(&mut s, "search_pages", json!({ "query": "rascunho" }));
        assert!(found.starts_with("No pages match"));
    }

    #[test]
    fn tool_errors_explain_what_is_wrong() {
        let mut s = server();
        let (text, error) = tool(&mut s, "read_page", json!({}));
        assert!(error);
        assert_eq!(text, "Missing `page_id`.");
        let (text, error) = tool(&mut s, "read_page", json!({ "page_id": 999 }));
        assert!(error);
        assert!(text.starts_with("Page not found"));
        let (_, error) = tool(&mut s, "update_page", json!({ "page_id": "abc" }));
        assert!(error);
        let (_, error) = tool(&mut s, "create_page", json!({ "title": "  " }));
        assert!(error);
    }

    #[test]
    fn creates_lists_updates_and_deletes_events() {
        let mut s = server();
        let (text, error) = tool(
            &mut s,
            "create_event",
            json!({ "title": "Dentista", "start_date": "2026-12-02", "start_time": "09:30", "end_time": "10:00", "notes": "Levar exames" }),
        );
        assert!(!error, "{text}");
        assert_eq!(
            text,
            "Created event “Dentista” (id 1) in workspace “My workspace”: Wed 2026-12-02 09:30–10:00."
        );
        let dentist = created_id(&text);
        let (text, _) = tool(
            &mut s,
            "create_event",
            json!({ "title": "Viagem", "start_date": "2026-12-20", "end_date": "2026-12-27", "color": "green" }),
        );
        let trip = created_id(&text);

        let (text, error) = tool(
            &mut s,
            "list_events",
            json!({ "from": "2026-12-01", "to": "2026-12-31" }),
        );
        assert!(!error);
        assert!(text.starts_with("Today is "));
        assert!(text.contains(
            "- Wed 2026-12-02 09:30–10:00 · Dentista (id 1, workspace “My workspace”)
  Notes: Levar exames"
        ));
        assert!(text.contains(
            "- Sun 2026-12-20 – Sun 2026-12-27, all day · Viagem (id 2, workspace “My workspace”, green)"
        ));
        // A day inside a longer event finds it; the query filters by title or notes.
        let (text, _) = tool(
            &mut s,
            "list_events",
            json!({ "from": "2026-12-25", "to": "2026-12-25" }),
        );
        assert!(text.contains("Viagem") && !text.contains("Dentista"));
        let (text, _) = tool(
            &mut s,
            "list_events",
            json!({ "from": "2026-12-01", "to": "2026-12-31", "query": "exames" }),
        );
        assert!(text.contains("Dentista") && !text.contains("Viagem"));

        // Moving the start keeps the length; an empty start_time makes it all day.
        let (text, error) = tool(
            &mut s,
            "update_event",
            json!({ "event_id": trip, "start_date": "2027-01-10" }),
        );
        assert!(!error, "{text}");
        assert!(
            text.ends_with("Sun 2027-01-10 – Sun 2027-01-17, all day."),
            "{text}"
        );
        let (text, _) = tool(
            &mut s,
            "update_event",
            json!({ "event_id": dentist, "start_time": "", "color": "red" }),
        );
        assert!(text.ends_with("Wed 2026-12-02, all day."), "{text}");
        let saved = crate::db::events::get_event(&s.conn, dentist).unwrap();
        assert_eq!(
            (saved.end_time, saved.color.as_deref()),
            (None, Some("red"))
        );
        assert_eq!(saved.notes, "Levar exames");

        let (text, error) = tool(&mut s, "delete_event", json!({ "event_id": dentist }));
        assert!(!error);
        assert!(text.starts_with("Deleted event “Dentista”"));
        let (text, error) = tool(&mut s, "delete_event", json!({ "event_id": dentist }));
        assert!(error);
        assert!(text.starts_with("Event not found"));
    }

    #[test]
    fn event_tools_explain_bad_input() {
        let mut s = server();
        let (text, error) = tool(
            &mut s,
            "create_event",
            json!({ "title": "x", "start_date": "02/12/2026" }),
        );
        assert!(error);
        assert!(text.starts_with("Invalid date or time"));
        let (text, error) = tool(
            &mut s,
            "create_event",
            json!({ "title": "x", "start_date": "2026-12-02", "color": "pink" }),
        );
        assert!(error);
        assert!(text.starts_with("Invalid color: use one of blue,"));
        let (text, error) = tool(&mut s, "create_event", json!({ "title": "x" }));
        assert!(error);
        assert!(text.starts_with("Missing `start_date`"));
        let (text, error) = tool(
            &mut s,
            "list_events",
            json!({ "from": "2026-12-10", "to": "2026-12-01" }),
        );
        assert!(error);
        assert_eq!(text, "`to` is before `from`.");
        let (_, created) = tool(
            &mut s,
            "create_event",
            json!({ "title": "x", "start_date": "2026-12-02" }),
        );
        assert!(!created);
        let (text, error) = tool(&mut s, "update_event", json!({ "event_id": 1 }));
        assert!(error);
        assert!(text.starts_with("Nothing to update"));
    }

    #[test]
    fn sets_and_removes_event_reminders() {
        let mut s = server();
        let (text, error) = tool(
            &mut s,
            "create_event",
            json!({ "title": "Call", "start_date": "2026-12-02", "start_time": "14:00", "reminder": 10 }),
        );
        assert!(!error, "{text}");
        assert!(text.ends_with(", reminder 10 min before."), "{text}");
        let (text, _) = tool(
            &mut s,
            "list_events",
            json!({ "from": "2026-12-02", "to": "2026-12-02" }),
        );
        assert!(text.contains("reminder 10 min before)"), "{text}");
        let (text, error) = tool(
            &mut s,
            "update_event",
            json!({ "event_id": 1, "reminder": null }),
        );
        assert!(!error, "{text}");
        assert!(!text.contains("reminder"), "{text}");
        let (text, error) = tool(
            &mut s,
            "update_event",
            json!({ "event_id": 1, "reminder": -5 }),
        );
        assert!(error);
        assert!(text.starts_with("`reminder` must be"), "{text}");
    }

    #[test]
    fn list_events_defaults_to_the_next_30_days() {
        let mut s = server();
        let today: String = s
            .conn
            .query_row("SELECT date('now', 'localtime')", [], |row| row.get(0))
            .unwrap();
        let later: String = s
            .conn
            .query_row("SELECT date('now', 'localtime', '+40 days')", [], |row| {
                row.get(0)
            })
            .unwrap();
        tool(
            &mut s,
            "create_event",
            json!({ "title": "Hoje", "start_date": today }),
        );
        tool(
            &mut s,
            "create_event",
            json!({ "title": "Depois", "start_date": later }),
        );
        let (text, _) = tool(&mut s, "list_events", json!({}));
        assert!(text.contains("Hoje") && !text.contains("Depois"), "{text}");
    }

    #[test]
    fn run_answers_line_by_line() {
        let mut s = server();
        let input = concat!(
            r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}"#,
            "\n",
            r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#,
            "\n\n",
            r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#,
            "\n"
        );
        let mut output = Vec::new();
        s.run(input.as_bytes(), &mut output).unwrap();
        let lines: Vec<Value> = String::from_utf8(output)
            .unwrap()
            .lines()
            .map(|l| serde_json::from_str(l).unwrap())
            .collect();
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0]["id"], 1);
        assert_eq!(lines[1]["id"], 2);
    }

    #[test]
    fn edit_page_changes_pieces_and_keeps_the_rest() {
        let mut s = server();
        let (text, _) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Livros", "content": "## Lendo\n\n- [ ] Duna\n- [ ] Neuromancer\n\nNotas soltas." }),
        );
        let id = created_id(&text);

        let (text, error) = tool(
            &mut s,
            "edit_page",
            json!({ "page_id": id, "edits": [
                { "old_text": "- [ ] Duna", "new_text": "- [x] Duna" },
                { "old_text": "Notas soltas.", "new_text": "Notas soltas.\n\n## Próximos\n\n- [ ] Fundação" }
            ] }),
        );
        assert!(!error, "{text}");
        assert!(text.contains("2 edits applied"), "{text}");
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(
            page.ends_with("## Lendo\n\n- [x] Duna\n- [ ] Neuromancer\n\nNotas soltas.\n\n## Próximos\n\n- [ ] Fundação"),
            "{page}"
        );
        // The search index follows the edit.
        let (found, _) = tool(&mut s, "search_pages", json!({ "query": "fundação" }));
        assert!(found.contains(&format!("(id {id}")), "{found}");
    }

    #[test]
    fn edit_page_changes_nothing_when_an_edit_does_not_fit() {
        let mut s = server();
        let (text, _) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Lista", "content": "- [ ] a\n- [ ] a\n- [ ] b" }),
        );
        let id = created_id(&text);
        let cases = [
            (
                json!([{ "old_text": "- [ ] a", "new_text": "x" }]),
                "appears 2 times",
            ),
            (
                json!([{ "old_text": "b", "new_text": "c" }, { "old_text": "zzz", "new_text": "y" }]),
                "Edit 2: `old_text` is not in the page",
            ),
            (json!([{ "old_text": "", "new_text": "y" }]), "is empty"),
            (
                json!([{ "old_text": "b" }]),
                "needs `old_text` and `new_text`",
            ),
            (json!([]), "Missing `edits`"),
        ];
        for (edits, message) in cases {
            let (text, error) = tool(
                &mut s,
                "edit_page",
                json!({ "page_id": id, "edits": edits }),
            );
            assert!(error, "{text}");
            assert!(text.contains(message), "{text}");
        }
        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(page.ends_with("- [ ] a\n- [ ] a\n- [ ] b"), "{page}");
    }

    #[test]
    fn search_widens_to_any_word_and_shows_where_pages_are() {
        let mut s = server();
        let (text, _) = tool(&mut s, "create_page", json!({ "title": "Receitas" }));
        let parent = created_id(&text);
        let (text, _) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Bolo", "parent_page_id": parent, "content": "Bolo de cenoura" }),
        );
        let child = created_id(&text);

        let (found, error) = tool(&mut s, "search_pages", json!({ "query": "cenoura" }));
        assert!(!error, "{found}");
        assert!(
            found.contains(&format!(
                "Bolo (id {child}, workspace “My workspace”, in “Receitas”)"
            )),
            "{found}"
        );
        assert!(!found.contains("No page has every word"), "{found}");

        let (found, _) = tool(
            &mut s,
            "search_pages",
            json!({ "query": "cenoura chocolate" }),
        );
        assert!(
            found.starts_with("No page has every word of “cenoura chocolate”"),
            "{found}"
        );
        assert!(found.contains(&format!("(id {child}")), "{found}");

        let (found, _) = tool(&mut s, "search_pages", json!({ "query": "lasanha" }));
        assert_eq!(found, "No pages match “lasanha”.");
    }

    #[test]
    fn read_page_lists_sections_and_reads_one() {
        let mut s = server();
        let markdown =
            "Intro.\n\n## Livros\n\n- [ ] Duna\n\n### Ficção\n\nNeuromancer\n\n## Filmes\n\nAlien";
        let (text, _) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Listas", "content": markdown }),
        );
        let id = created_id(&text);

        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(
            page.contains("Sections: ## Livros | ### Ficção | ## Filmes"),
            "{page}"
        );
        assert!(page.ends_with(markdown), "{page}");

        let (page, error) = tool(
            &mut s,
            "read_page",
            json!({ "page_id": id, "section": "livros" }),
        );
        assert!(!error, "{page}");
        assert!(
            page.ends_with("---\n\n## Livros\n\n- [ ] Duna\n\n### Ficção\n\nNeuromancer"),
            "{page}"
        );
        let (page, _) = tool(
            &mut s,
            "read_page",
            json!({ "page_id": id, "section": "### Ficção" }),
        );
        assert!(page.ends_with("---\n\n### Ficção\n\nNeuromancer"), "{page}");
        let (page, _) = tool(
            &mut s,
            "read_page",
            json!({ "page_id": id, "section": "Filmes" }),
        );
        assert!(page.ends_with("---\n\n## Filmes\n\nAlien"), "{page}");

        let (text, error) = tool(
            &mut s,
            "read_page",
            json!({ "page_id": id, "section": "Séries" }),
        );
        assert!(error);
        assert!(text.contains("no section “Séries”"), "{text}");
    }

    #[test]
    fn lists_open_tasks_and_toggles_them() {
        let mut s = server();
        let (found, _) = tool(&mut s, "list_open_tasks", json!({}));
        assert_eq!(found, "No open tasks: every to-do is checked.");

        let (text, _) = tool(
            &mut s,
            "create_page",
            json!({ "title": "Casa", "content": "## Hoje\n\n- [ ] Lavar louça\n- [x] Varrer\n  - [ ] Varrer a varanda\n- [ ] Lavar roupa" }),
        );
        let id = created_id(&text);

        let (found, _) = tool(&mut s, "list_open_tasks", json!({}));
        assert_eq!(
            found,
            format!(
                "Casa (id {id}, workspace “My workspace”):\n- [ ] Lavar louça\n- [ ] Varrer a varanda\n- [ ] Lavar roupa"
            )
        );

        // Exact text wins over a part; a part must point at one to-do.
        let (text, error) = tool(
            &mut s,
            "toggle_task",
            json!({ "page_id": id, "text": "varrer" }),
        );
        assert!(!error, "{text}");
        assert!(text.starts_with("Unchecked “Varrer”"), "{text}");
        let (text, error) = tool(
            &mut s,
            "toggle_task",
            json!({ "page_id": id, "text": "lavar" }),
        );
        assert!(error);
        assert!(text.contains("2 to-dos match"), "{text}");
        let (text, _) = tool(
            &mut s,
            "toggle_task",
            json!({ "page_id": id, "text": "varanda", "checked": true }),
        );
        assert!(text.starts_with("Checked “Varrer a varanda”"), "{text}");
        let (text, _) = tool(
            &mut s,
            "toggle_task",
            json!({ "page_id": id, "text": "Lavar louça", "checked": true }),
        );
        assert!(text.starts_with("Checked"), "{text}");
        let (text, error) = tool(
            &mut s,
            "toggle_task",
            json!({ "page_id": id, "text": "passar" }),
        );
        assert!(error);
        assert!(text.contains("No to-do"), "{text}");

        let (page, _) = tool(&mut s, "read_page", json!({ "page_id": id }));
        assert!(
            page.ends_with("## Hoje\n\n- [x] Lavar louça\n- [ ] Varrer\n  - [x] Varrer a varanda\n- [ ] Lavar roupa"),
            "{page}"
        );
    }
}
