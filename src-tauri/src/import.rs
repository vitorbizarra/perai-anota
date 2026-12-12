//! Markdown import, the reverse of `export`: `.md` files become pages, and a
//! folder laid out like an export (`Title.md` plus a `Title/` folder holding its
//! subpages) becomes the same page tree.

use std::fs;
use std::io;
use std::path::Path;

use rusqlite::Connection;

use crate::db::{labels, pages};
use crate::markdown::{markdown_to_blocks, plain_text};

/// A page read from disk, not yet stored.
#[derive(Debug, Default, PartialEq)]
pub struct ImportedPage {
    pub title: String,
    pub icon: Option<String>,
    /// Label names from the file's front matter (`labels:` or `tags:`).
    pub labels: Vec<String>,
    pub markdown: String,
    pub children: Vec<ImportedPage>,
}

/// Folders nested deeper than this are left out, so a link loop cannot recurse forever.
const MAX_DEPTH: usize = 32;
/// Most pages one import may create.
pub const MAX_PAGES: usize = 5000;
/// Longest icon a page keeps; mirrors `pages::MAX_ICON_CHARS`.
const MAX_ICON_CHARS: usize = 16;

/// Whether `token` looks like an emoji: no letters or digits, and not plain ASCII
/// punctuation. The export writes the page icon this way, before the title.
fn is_emoji(token: &str) -> bool {
    !token.is_empty()
        && token.chars().count() <= MAX_ICON_CHARS
        && token.chars().all(|c| !c.is_alphanumeric())
        && !token.is_ascii()
}

/// A YAML scalar without its quotes. In double quotes (as the export writes
/// names that need them) `\"` and `\\` become `"` and `\`; in single quotes
/// `''` becomes `'`.
fn unquote(value: &str) -> String {
    let value = value.trim();
    if value.len() >= 2 && value.starts_with('"') && value.ends_with('"') {
        let mut out = String::new();
        let mut chars = value[1..value.len() - 1].chars();
        while let Some(c) = chars.next() {
            if c == '\\'
                && let Some(next) = chars.next()
            {
                out.push(next);
            } else {
                out.push(c);
            }
        }
        return out;
    }
    if value.len() >= 2 && value.starts_with('\'') && value.ends_with('\'') {
        return value[1..value.len() - 1].replace("''", "'");
    }
    value.to_string()
}

/// Label names in a front matter block: the `labels:` or `tags:` key, as a
/// list of `- name` lines, a `[a, b]` list or a single value. Other keys are
/// ignored. Obsidian-style `#tag` names lose the `#`.
fn front_matter_labels(block: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut in_list = false;
    for line in block.lines() {
        let trimmed = line.trim();
        if in_list {
            if let Some(item) = trimmed.strip_prefix("- ") {
                names.push(unquote(item));
                continue;
            }
            if trimmed.is_empty() {
                continue;
            }
            in_list = false;
        }
        let Some((key, value)) = line.split_once(':') else {
            continue;
        };
        let key = key.trim();
        if line.starts_with([' ', '\t']) || !(key == "labels" || key == "tags") {
            continue;
        }
        let value = value.trim();
        if value.is_empty() {
            in_list = true;
        } else if let Some(list) = value.strip_prefix('[').and_then(|v| v.strip_suffix(']')) {
            names.extend(list.split(',').map(unquote));
        } else {
            names.push(unquote(value));
        }
    }
    let mut unique: Vec<String> = Vec::new();
    for name in names {
        let name = name.trim().trim_start_matches('#').trim().to_string();
        if !name.is_empty() && !unique.iter().any(|u| u.eq_ignore_ascii_case(&name)) {
            unique.push(name);
        }
    }
    unique
}

/// Takes a leading `---` front matter block off a file: its labels and the
/// rest of the file. Without one, no labels and the whole file.
fn split_front_matter(markdown: &str) -> (Vec<String>, &str) {
    let Some(rest) = markdown
        .strip_prefix("---\n")
        .or_else(|| markdown.strip_prefix("---\r\n"))
    else {
        return (Vec::new(), markdown);
    };
    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        if line.trim_end() == "---" {
            let block = &rest[..offset];
            return (front_matter_labels(block), &rest[offset + line.len()..]);
        }
        offset += line.len();
    }
    (Vec::new(), markdown)
}

/// Splits a page file into title, icon, labels and body. The export starts
/// every file with front matter holding the labels (when the page has any),
/// then `# <icon> <title>`; without such a heading the file name is the title.
pub fn parse_page(markdown: &str, file_title: &str) -> ImportedPage {
    let markdown = markdown.strip_prefix('\u{feff}').unwrap_or(markdown);
    let (labels, markdown) = split_front_matter(markdown);
    let trimmed = markdown.trim_start_matches(['\n', '\r']);
    let (first_line, rest) = trimmed.split_once('\n').unwrap_or((trimmed, ""));
    let Some(heading) = first_line.trim_end().strip_prefix("# ") else {
        return ImportedPage {
            title: file_title.to_string(),
            labels,
            markdown: trimmed.to_string(),
            ..Default::default()
        };
    };
    let heading = heading.trim();
    let (icon, title) = match heading.split_once(' ') {
        Some((first, title)) if is_emoji(first) && !title.trim().is_empty() => {
            (Some(first.to_string()), title.trim())
        }
        _ => (None, heading),
    };
    ImportedPage {
        title: if title.is_empty() { file_title } else { title }.to_string(),
        icon,
        labels,
        markdown: rest.trim_start_matches(['\n', '\r']).to_string(),
        children: Vec::new(),
    }
}

fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("md") || e.eq_ignore_ascii_case("markdown"))
}

fn stem(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// Reads one Markdown file as a page; text that is not UTF-8 is read lossily.
pub fn read_file(path: &Path) -> io::Result<ImportedPage> {
    let bytes = fs::read(path)?;
    Ok(parse_page(&String::from_utf8_lossy(&bytes), &stem(path)))
}

/// Reads a folder as a list of pages, in name order. `Title.md` takes the
/// `Title/` folder next to it as its subpages; a folder with no such file
/// becomes a page of its own named after it. Folders without any Markdown
/// inside (images, for example) and hidden entries are left out.
pub fn read_folder(dir: &Path) -> io::Result<Vec<ImportedPage>> {
    read_folder_at(dir, 0)
}

fn read_folder_at(dir: &Path, depth: usize) -> io::Result<Vec<ImportedPage>> {
    if depth > MAX_DEPTH {
        return Ok(Vec::new());
    }
    let mut files = Vec::new();
    let mut folders = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        let hidden = path
            .file_name()
            .is_some_and(|n| n.to_string_lossy().starts_with('.'));
        if hidden {
            continue;
        }
        if path.is_dir() {
            folders.push(path);
        } else if is_markdown(&path) {
            files.push(path);
        }
    }
    let by_name = |a: &std::path::PathBuf, b: &std::path::PathBuf| {
        stem(a).to_lowercase().cmp(&stem(b).to_lowercase())
    };
    files.sort_by(by_name);
    folders.sort_by(by_name);

    let mut pages = Vec::new();
    let mut used_folders = Vec::new();
    for file in &files {
        let mut page = read_file(file)?;
        let name = stem(file);
        if let Some(folder) = folders.iter().find(|f| {
            f.file_name()
                .is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case(&name))
        }) {
            page.children = read_folder_at(folder, depth + 1)?;
            used_folders.push(folder.clone());
        }
        pages.push(page);
    }
    for folder in folders.iter().filter(|f| !used_folders.contains(f)) {
        let children = read_folder_at(folder, depth + 1)?;
        if !children.is_empty() {
            pages.push(ImportedPage {
                title: folder
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                children,
                ..Default::default()
            });
        }
    }
    pages.sort_by_key(|p| p.title.to_lowercase());
    Ok(pages)
}

/// How many pages `pages` holds, subpages included.
pub fn count(pages: &[ImportedPage]) -> usize {
    pages.iter().map(|p| 1 + count(&p.children)).sum()
}

/// Stores `pages` (and their subpages) under `parent_id` in the workspace.
/// Returns the ids of the top-level pages created, in order.
pub fn store(
    conn: &mut Connection,
    workspace_id: i64,
    parent_id: Option<i64>,
    pages: &[ImportedPage],
) -> crate::db::Result<Vec<i64>> {
    let mut created = Vec::new();
    let ids = store_tree(conn, workspace_id, parent_id, pages, &mut created)?;
    // `[[Title]]` links to pages imported after the page that has them.
    for id in created {
        crate::db::links::resolve_page(conn, id)?;
    }
    Ok(ids)
}

/// Stores `pages` like `store`, adding every page created to `created`.
fn store_tree(
    conn: &mut Connection,
    workspace_id: i64,
    parent_id: Option<i64>,
    pages: &[ImportedPage],
    created_ids: &mut Vec<i64>,
) -> crate::db::Result<Vec<i64>> {
    let mut ids = Vec::with_capacity(pages.len());
    for page in pages {
        let created = pages::create_page(conn, workspace_id, parent_id, &page.title)?;
        created_ids.push(created.id);
        // An icon the app would refuse is dropped rather than failing the import.
        if let Ok(Some(icon)) = pages::normalize_icon(page.icon.as_deref()) {
            pages::set_page_icon(conn, created.id, Some(icon))?;
        }
        // Labels are found by name in the workspace, or created; a name the
        // app would refuse (too long) is dropped.
        let label_ids: Vec<i64> = page
            .labels
            .iter()
            .filter_map(|name| labels::find_or_create_label(conn, workspace_id, name).ok())
            .map(|label| label.id)
            .collect();
        if !label_ids.is_empty() {
            labels::set_page_labels(conn, created.id, &label_ids)?;
        }
        let blocks = markdown_to_blocks(&page.markdown);
        if !blocks.is_empty() {
            let content = serde_json::to_string(&blocks).unwrap_or_else(|_| "[]".into());
            pages::save_page(
                conn,
                created.id,
                &page.title,
                &content,
                &plain_text(&blocks),
            )?;
        }
        store_tree(
            conn,
            workspace_id,
            Some(created.id),
            &page.children,
            created_ids,
        )?;
        ids.push(created.id);
    }
    Ok(ids)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_reads_labels_from_front_matter() {
        let page = parse_page(
            "---\nlabels:\n  - Tech\n  - \"Ficção: clássicos\"\n---\n\n# 📚 Livros\n\nTexto\n",
            "arquivo",
        );
        assert_eq!(page.labels, vec!["Tech", "Ficção: clássicos"]);
        assert_eq!(
            (page.title.as_str(), page.icon.as_deref()),
            ("Livros", Some("📚"))
        );
        assert_eq!(page.markdown, "Texto\n");

        // Obsidian-style tags, inline, with other keys around.
        let page = parse_page(
            "---\r\ntitle: x\r\ntags: [rust, \"#notas\", Rust]\r\naliases:\r\n  - y\r\n---\r\nCorpo\r\n",
            "Arquivo",
        );
        assert_eq!(page.labels, vec!["rust", "notas"]);
        assert_eq!(page.title, "Arquivo");
        assert_eq!(page.markdown, "Corpo\r\n");

        // Quotes and escapes, as the export writes them.
        let quoted = parse_page(
            "---\nlabels:\n  - \"Diz \\\"oi\\\"\"\n  - 'it''s'\n  - \"true\"\n---\n",
            "a",
        );
        assert_eq!(quoted.labels, vec!["Diz \"oi\"", "it's", "true"]);

        // A single value, and a file whose "---" is only a divider.
        assert_eq!(
            parse_page("---\ntags: diário\n---\nOi", "a").labels,
            vec!["diário"]
        );
        let divider = parse_page("---\nSó um divisor", "a");
        assert!(divider.labels.is_empty());
        assert_eq!(divider.markdown, "---\nSó um divisor");
    }

    #[test]
    fn store_gives_imported_pages_their_labels() {
        let mut conn = crate::db::open_in_memory().unwrap();
        let existing = labels::create_label(&conn, 1, "Tech", "red").unwrap();
        let pages = vec![parse_page("---\nlabels: [tech, Novo]\n---\n# A\n", "a")];
        let ids = store(&mut conn, 1, None, &pages).unwrap();
        let page = pages::get_page(&conn, ids[0]).unwrap();
        let all = labels::list_labels(&conn, 1).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(page.labels, vec![existing.id, all[1].id]);
        assert_eq!(all[1].name, "Novo");
    }

    #[test]
    fn parse_takes_icon_and_title_from_the_export_heading() {
        let page = parse_page("# 📚 Livros\n\nTexto\n", "arquivo");
        assert_eq!(page.title, "Livros");
        assert_eq!(page.icon.as_deref(), Some("📚"));
        assert_eq!(page.markdown, "Texto\n");
    }

    #[test]
    fn parse_keeps_a_title_without_icon() {
        let page = parse_page("\u{feff}# 2026 – Metas\nItem\n", "arquivo");
        assert_eq!(page.title, "2026 – Metas");
        assert_eq!(page.icon, None);
        assert_eq!(page.markdown, "Item\n");
    }

    #[test]
    fn parse_uses_the_file_name_without_a_heading() {
        let page = parse_page("## Seção\nTexto", "Notas");
        assert_eq!(page.title, "Notas");
        assert_eq!(page.markdown, "## Seção\nTexto");
    }

    #[test]
    fn parse_does_not_take_punctuation_as_icon() {
        let page = parse_page("# - Lista\n", "x");
        assert_eq!(page.title, "- Lista");
        assert_eq!(page.icon, None);
    }

    #[test]
    fn read_folder_rebuilds_an_exported_tree() {
        let root = std::env::temp_dir().join(format!("perai-anota-import-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("Receitas/Bolos")).unwrap();
        fs::create_dir_all(root.join("Solta")).unwrap();
        fs::create_dir_all(root.join("imagens")).unwrap();
        fs::create_dir_all(root.join(".git")).unwrap();
        fs::write(root.join("Receitas.md"), "# 🍰 Receitas\n").unwrap();
        fs::write(root.join("Receitas/Bolos.md"), "# Bolos\n").unwrap();
        fs::write(root.join("Receitas/Bolos/Cenoura.md"), "Massa").unwrap();
        fs::write(root.join("Solta/Nota.md"), "# Nota\n").unwrap();
        fs::write(root.join("imagens/foto.png"), "x").unwrap();
        fs::write(root.join(".git/x.md"), "x").unwrap();
        fs::write(root.join("leia.txt"), "x").unwrap();

        let pages = read_folder(&root).unwrap();
        let titles: Vec<&str> = pages.iter().map(|p| p.title.as_str()).collect();
        assert_eq!(titles, vec!["Receitas", "Solta"]);
        assert_eq!(pages[0].icon.as_deref(), Some("🍰"));
        assert_eq!(pages[0].children[0].title, "Bolos");
        assert_eq!(pages[0].children[0].children[0].title, "Cenoura");
        assert_eq!(pages[0].children[0].children[0].markdown, "Massa");
        assert_eq!(pages[1].children[0].title, "Nota");
        assert_eq!(count(&pages), 5);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn store_creates_the_tree_with_content() {
        let mut conn = crate::db::open_in_memory().unwrap();
        let workspace = 1;
        let pages = vec![ImportedPage {
            title: "Pai".into(),
            icon: Some("📁".into()),
            markdown: "Olá **mundo**".into(),
            children: vec![ImportedPage {
                title: "Filha".into(),
                ..Default::default()
            }],
            ..Default::default()
        }];
        let ids = store(&mut conn, workspace, None, &pages).unwrap();
        assert_eq!(ids.len(), 1);
        let parent = pages::get_page(&conn, ids[0]).unwrap();
        assert_eq!(parent.title, "Pai");
        assert_eq!(parent.icon.as_deref(), Some("📁"));
        assert!(parent.content.contains("mundo"));
        let all = pages::list_pages(&conn, workspace).unwrap();
        assert!(
            all.iter()
                .any(|p| p.title == "Filha" && p.parent_id == Some(ids[0]))
        );
    }

    #[test]
    fn store_links_pages_by_title_in_either_order() {
        let mut conn = crate::db::open_in_memory().unwrap();
        let pages = vec![
            ImportedPage {
                title: "Índice".into(),
                markdown: "Ver [[Receitas]] e [[Nada]]".into(),
                ..Default::default()
            },
            ImportedPage {
                title: "Receitas".into(),
                markdown: "Volta ao [[índice]]".into(),
                ..Default::default()
            },
        ];
        let ids = store(&mut conn, 1, None, &pages).unwrap();
        let first = pages::get_page(&conn, ids[0]).unwrap();
        assert!(
            first.content.contains(&format!(r#""pageId":{}"#, ids[1])),
            "{}",
            first.content
        );
        assert!(
            first.content.contains(r#""pageId":0"#),
            "unresolved [[Nada]] stays"
        );
        let backlinks = crate::db::links::backlinks(&conn, ids[1]).unwrap();
        assert_eq!(backlinks[0].id, ids[0]);
    }
}
