//! Markdown import, the reverse of `export`: `.md` files become pages, and a
//! folder laid out like an export (`Title.md` plus a `Title/` folder holding its
//! subpages) becomes the same page tree. Notion exports and Obsidian vaults are
//! folders of the same kind, with a few habits of their own (see `Flavor`).

mod notion;
mod obsidian;
mod resolve;

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use rusqlite::Connection;
use serde_json::Value;

use crate::db::{labels, pages};
use crate::markdown::{markdown_to_blocks, plain_text};

pub use notion::{export_root, extract_zip};
pub use resolve::{Missing, Report, prepare};

/// Where a folder comes from, which decides how its files are read.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Flavor {
    /// Any folder of Markdown files, such as one made by "Export all".
    Markdown,
    /// An unzipped Notion export: names end in an id, databases are CSV files.
    Notion,
    /// An Obsidian vault: `![[embeds]]` find files anywhere in it, and `#tags`
    /// in the text are labels.
    Obsidian,
}

/// A page read from disk, not yet stored.
#[derive(Debug, Default, PartialEq)]
pub struct ImportedPage {
    pub title: String,
    pub icon: Option<String>,
    /// Label names from the file's front matter (`labels:` or `tags:`).
    pub labels: Vec<String>,
    pub markdown: String,
    pub children: Vec<ImportedPage>,
    /// The file the page was read from; relative links are resolved from it.
    pub source: Option<PathBuf>,
    /// The content, once `prepare` has resolved its links and attachments.
    /// Without it, `store` converts `markdown`.
    pub blocks: Option<Vec<Value>>,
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

/// Adds `names` to `labels`, skipping blanks and names already there in any case.
fn add_labels(labels: &mut Vec<String>, names: impl IntoIterator<Item = String>) {
    for name in names {
        let name = name.trim().trim_start_matches('#').trim().to_string();
        if !name.is_empty() && !labels.iter().any(|u| u.eq_ignore_ascii_case(&name)) {
            labels.push(name);
        }
    }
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
    let mut unique = Vec::new();
    add_labels(&mut unique, names);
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
        ..Default::default()
    }
}

fn has_extension(path: &Path, extensions: &[&str]) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| extensions.iter().any(|x| e.eq_ignore_ascii_case(x)))
}

fn is_markdown(path: &Path) -> bool {
    has_extension(path, &["md", "markdown"])
}

fn stem(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn file_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// The page title a file or folder name gives: as is, or without the id a
/// Notion export adds.
fn title_from_name(name: &str, flavor: Flavor) -> String {
    match flavor {
        Flavor::Notion => notion::strip_id(name).to_string(),
        _ => name.to_string(),
    }
}

/// Reads one Markdown file as a page; text that is not UTF-8 is read lossily.
pub fn read_file(path: &Path) -> io::Result<ImportedPage> {
    read_file_as(path, Flavor::Markdown)
}

fn read_file_as(path: &Path, flavor: Flavor) -> io::Result<ImportedPage> {
    let bytes = fs::read(path)?;
    let mut page = parse_page(
        &String::from_utf8_lossy(&bytes),
        &title_from_name(&stem(path), flavor),
    );
    if flavor == Flavor::Obsidian {
        add_labels(&mut page.labels, obsidian::inline_tags(&page.markdown));
    }
    page.source = Some(path.to_path_buf());
    Ok(page)
}

/// Reads a folder as a list of pages, in name order. `Title.md` takes the
/// `Title/` folder next to it as its subpages; a folder with no such file
/// becomes a page of its own named after it. Folders without any Markdown
/// inside (images, for example) and hidden entries are left out.
pub fn read_folder(dir: &Path) -> io::Result<Vec<ImportedPage>> {
    read_folder_as(dir, Flavor::Markdown)
}

/// Like `read_folder`, reading the files as `flavor` has them.
pub fn read_folder_as(dir: &Path, flavor: Flavor) -> io::Result<Vec<ImportedPage>> {
    read_folder_at(dir, 0, flavor)
}

fn read_folder_at(dir: &Path, depth: usize, flavor: Flavor) -> io::Result<Vec<ImportedPage>> {
    if depth > MAX_DEPTH {
        return Ok(Vec::new());
    }
    let mut files = Vec::new();
    let mut tables = Vec::new();
    let mut folders = Vec::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if file_name(&path).starts_with('.') {
            continue;
        }
        if path.is_dir() {
            folders.push(path);
        } else if is_markdown(&path) {
            files.push(path);
        } else if flavor == Flavor::Notion && has_extension(&path, &["csv"]) {
            tables.push(path);
        }
    }
    let by_name = |a: &PathBuf, b: &PathBuf| stem(a).to_lowercase().cmp(&stem(b).to_lowercase());
    files.sort_by(by_name);
    folders.sort_by(by_name);
    // A database comes as `Name.csv` (the rows its view shows) and, in newer
    // exports, `Name_all.csv` (every row): the second one wins.
    let table_names: Vec<String> = tables.iter().map(|t| stem(t).to_lowercase()).collect();
    tables.retain(|t| !table_names.contains(&format!("{}_all", stem(t).to_lowercase())));

    let mut used_folders: Vec<PathBuf> = Vec::new();
    let mut take_folder = |name: &str| -> Option<PathBuf> {
        let folder = folders
            .iter()
            .find(|f| file_name(f).eq_ignore_ascii_case(name) && !used_folders.contains(f))?;
        used_folders.push(folder.clone());
        Some(folder.clone())
    };

    let mut pages = Vec::new();
    for file in &files {
        let mut page = read_file_as(file, flavor)?;
        if let Some(folder) = take_folder(&stem(file)) {
            page.children = read_folder_at(&folder, depth + 1, flavor)?;
        }
        pages.push(page);
    }
    for table in &tables {
        let name = stem(table);
        let name = name.strip_suffix("_all").unwrap_or(&name).to_string();
        let children = match take_folder(&name) {
            Some(folder) => read_folder_at(&folder, depth + 1, flavor)?,
            None => Vec::new(),
        };
        let child_titles: Vec<&str> = children.iter().map(|c| c.title.as_str()).collect();
        let markdown = notion::table_markdown(&fs::read(table)?, &child_titles);
        pages.push(ImportedPage {
            title: title_from_name(&name, flavor),
            markdown,
            source: Some(table.clone()),
            children,
            ..Default::default()
        });
    }
    let unused: Vec<PathBuf> = folders
        .iter()
        .filter(|f| !used_folders.contains(f))
        .cloned()
        .collect();
    for folder in unused {
        let children = read_folder_at(&folder, depth + 1, flavor)?;
        if !children.is_empty() {
            pages.push(ImportedPage {
                title: title_from_name(&file_name(&folder), flavor),
                children,
                ..Default::default()
            });
        }
    }
    pages.sort_by_key(|p| p.title.to_lowercase());
    if flavor == Flavor::Notion {
        pages = notion::nest_linked_subpages(pages);
    }
    Ok(pages)
}

/// How many pages `pages` holds, subpages included.
pub fn count(pages: &[ImportedPage]) -> usize {
    pages.iter().map(|p| 1 + count(&p.children)).sum()
}

/// Calls `f` on every page, parents before their subpages, in order. `prepare`
/// numbers pages in this order, and `store` creates them in it.
fn visit<'a>(pages: &'a [ImportedPage], f: &mut impl FnMut(&'a ImportedPage)) {
    for page in pages {
        f(page);
        visit(&page.children, f);
    }
}

/// The placeholder id `prepare` gives a link to the `index`-th imported page
/// (in `visit` order), which `store` replaces with the page's id.
fn placeholder_id(index: usize) -> i64 {
    -(index as i64) - 1
}

/// Points links with placeholder ids at the pages created, in `visit` order.
/// A placeholder with no page becomes a link by title.
fn replace_placeholders(value: &mut Value, ids: &[i64]) {
    match value {
        Value::Array(items) => items.iter_mut().for_each(|v| replace_placeholders(v, ids)),
        Value::Object(map) => {
            if map.get("type").and_then(Value::as_str) == Some("pageLink")
                && let Some(id) = map.get_mut("props").and_then(|p| p.get_mut("pageId"))
                && let Some(placeholder) = id.as_i64().filter(|id| *id < 0)
            {
                let index = usize::try_from(-placeholder - 1).ok();
                *id = index.and_then(|i| ids.get(i)).copied().unwrap_or(0).into();
            }
            map.values_mut().for_each(|v| replace_placeholders(v, ids));
        }
        _ => {}
    }
}

/// Stores `pages` (and their subpages) under `parent_id` in the workspace.
/// Returns the ids of the top-level pages created, in order.
pub fn store(
    conn: &mut Connection,
    workspace_id: i64,
    parent_id: Option<i64>,
    pages: &[ImportedPage],
) -> crate::db::Result<Vec<i64>> {
    // Every page is created first, so links between them can get their ids.
    let mut all_ids = Vec::new();
    let ids = create_tree(conn, workspace_id, parent_id, pages, &mut all_ids)?;
    let mut created = Vec::new();
    visit(pages, &mut |page| created.push(page));
    for (page, &id) in created.iter().zip(&all_ids) {
        let mut blocks = Value::Array(match &page.blocks {
            Some(blocks) => blocks.clone(),
            None => markdown_to_blocks(&page.markdown),
        });
        replace_placeholders(&mut blocks, &all_ids);
        let Value::Array(blocks) = blocks else {
            continue;
        };
        if blocks.is_empty() {
            continue;
        }
        let content = serde_json::to_string(&blocks).unwrap_or_else(|_| "[]".into());
        pages::save_page(conn, id, &page.title, &content, &plain_text(&blocks))?;
    }
    // `[[Title]]` links to pages imported after the page that has them.
    for id in all_ids {
        crate::db::links::resolve_page(conn, id)?;
    }
    Ok(ids)
}

/// Creates `pages` and their subpages, with icons and labels but no content
/// yet. Adds every id to `all_ids` in `visit` order; returns the top-level ones.
fn create_tree(
    conn: &mut Connection,
    workspace_id: i64,
    parent_id: Option<i64>,
    pages: &[ImportedPage],
    all_ids: &mut Vec<i64>,
) -> crate::db::Result<Vec<i64>> {
    let mut ids = Vec::with_capacity(pages.len());
    for page in pages {
        let created = pages::create_page(conn, workspace_id, parent_id, &page.title)?;
        all_ids.push(created.id);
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
        create_tree(
            conn,
            workspace_id,
            Some(created.id),
            &page.children,
            all_ids,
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

    /// A fresh, empty folder for a test.
    fn test_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("perai-anota-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn page_titled(conn: &Connection, title: &str) -> pages::Page {
        let summary = pages::list_pages(conn, 1)
            .unwrap()
            .into_iter()
            .find(|p| p.title == title)
            .unwrap_or_else(|| panic!("no page {title}"));
        pages::get_page(conn, summary.id).unwrap()
    }

    #[test]
    fn imports_a_notion_export() {
        let root = test_dir("notion");
        let id = |n: u8| format!("{n:032x}");
        let export = root.join(format!("Export-{}", id(9)));
        let home = format!("Casa {}", id(1));
        fs::create_dir_all(export.join(&home).join(format!("Tarefas {}", id(3)))).unwrap();
        fs::write(
            export.join(format!("{home}.md")),
            format!(
                "# Casa\n\nVer [Notas](Casa%20{0}/Notas%20{1}.md) e [Tarefas](Casa%20{0}/Tarefas%20{2}.csv).\n\n![planta.png](Casa%20{0}/planta.png)\n\n![sumiu](Casa%20{0}/sumiu.png)\n",
                id(1),
                id(2),
                id(3)
            ),
        )
        .unwrap();
        fs::write(export.join(&home).join("planta.png"), b"png").unwrap();
        fs::write(
            export.join(&home).join(format!("Notas {}.md", id(2))),
            format!("# Notas\n\nVolta para [Casa](../Casa%20{}.md)\n", id(1)),
        )
        .unwrap();
        fs::write(
            export.join(&home).join(format!("Tarefas {}.csv", id(3))),
            "Name,Status\nPintar,Feito\n",
        )
        .unwrap();
        fs::write(
            export
                .join(&home)
                .join(format!("Tarefas {}_all.csv", id(3))),
            "Name,Status\nPintar,Feito\nLavar,A fazer\n",
        )
        .unwrap();
        fs::write(
            export
                .join(&home)
                .join(format!("Tarefas {}", id(3)))
                .join(format!("Pintar {}.md", id(4))),
            "# Pintar\n\nStatus: Feito\n",
        )
        .unwrap();

        let dir = export_root(&root).unwrap();
        let mut pages = read_folder_as(&dir, Flavor::Notion).unwrap();
        assert_eq!(pages.len(), 1);
        let titles: Vec<&str> = pages[0].children.iter().map(|p| p.title.as_str()).collect();
        assert_eq!(titles, vec!["Notas", "Tarefas"]);
        assert_eq!(pages[0].children[1].children[0].title, "Pintar");

        let media_dir = root.join("media");
        let report = prepare(&mut pages, &dir, Flavor::Notion, &media_dir);
        assert_eq!(report.attachments, 1);
        assert_eq!(report.missing_count, 1);
        assert_eq!(report.missing[0].page, "Casa");
        assert!(report.missing[0].target.ends_with("sumiu.png"));

        let mut conn = crate::db::open_in_memory().unwrap();
        store(&mut conn, 1, None, &pages).unwrap();
        let notas = page_titled(&conn, "Notas");
        let tarefas = page_titled(&conn, "Tarefas");
        let pintar = page_titled(&conn, "Pintar");
        let casa = page_titled(&conn, "Casa");
        assert!(casa.content.contains(&format!(r#""pageId":{}"#, notas.id)));
        assert!(
            casa.content
                .contains(&format!(r#""pageId":{}"#, tarefas.id))
        );
        assert!(casa.content.contains("perai-media://"));
        assert!(notas.content.contains(&format!(r#""pageId":{}"#, casa.id)));
        assert!(tarefas.content.contains("Lavar"), "{}", tarefas.content);
        assert!(
            tarefas
                .content
                .contains(&format!(r#""pageId":{}"#, pintar.id))
        );
        assert_eq!(fs::read_dir(&media_dir).unwrap().count(), 1);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn imports_an_obsidian_vault() {
        let root = test_dir("obsidian");
        fs::create_dir_all(root.join(".obsidian")).unwrap();
        fs::create_dir_all(root.join("Projetos")).unwrap();
        fs::create_dir_all(root.join("anexos")).unwrap();
        fs::write(root.join(".obsidian/app.json"), "{}").unwrap();
        fs::write(root.join("anexos/foto.png"), b"png").unwrap();
        fs::write(root.join("anexos/manual.pdf"), b"pdf").unwrap();
        fs::write(
            root.join("Início.md"),
            "---\ntags: [diário]\n---\nOi #ideia. Ver [[Casa#Planta|a casa]], [[Projetos/Casa]] e [[Ainda não]].\n\n![[foto.png|300]]\n\n![[manual.pdf]]\n\n![[Casa]]\n\n![[perdida.png]]\n",
        )
        .unwrap();
        fs::write(root.join("Projetos/Casa.md"), "Tarefas #projeto/casa\n").unwrap();

        let mut pages = read_folder_as(&root, Flavor::Obsidian).unwrap();
        let titles: Vec<&str> = pages.iter().map(|p| p.title.as_str()).collect();
        assert_eq!(titles, vec!["Início", "Projetos"]);
        assert_eq!(pages[0].labels, vec!["diário", "ideia"]);
        assert_eq!(pages[1].children[0].labels, vec!["projeto/casa"]);

        let report = prepare(&mut pages, &root, Flavor::Obsidian, &root.join(".media"));
        assert_eq!(report.attachments, 2);
        assert_eq!(report.missing_count, 1);
        assert_eq!(report.missing[0].target, "perdida.png");

        let mut conn = crate::db::open_in_memory().unwrap();
        store(&mut conn, 1, None, &pages).unwrap();
        let casa = page_titled(&conn, "Casa");
        let inicio = page_titled(&conn, "Início");
        let link = format!(r#""pageId":{}"#, casa.id);
        assert_eq!(
            inicio.content.matches(&link).count(),
            3,
            "{}",
            inicio.content
        );
        assert!(inicio.content.contains(r#""title":"Ainda não""#));
        assert!(inicio.content.contains(r#""type":"image""#));
        assert!(inicio.content.contains(r#""type":"file""#));
        fs::remove_dir_all(&root).unwrap();
    }
}
