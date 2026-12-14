//! Turns the links in imported files into what the app has: a link to another
//! imported file becomes a link to its page, and an image or other file the
//! text points to is copied into the media folder.

use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};

use serde::Serialize;

use super::{Flavor, ImportedPage, file_name, has_extension, placeholder_id, visit};
use crate::markdown::{LinkRef, LinkTarget, markdown_to_blocks_with};
use crate::media;

/// Most entries `Report::missing` lists; the rest are only counted.
const MAX_MISSING_LISTED: usize = 100;
/// Folders deeper than this are not searched for `![[attachments]]`.
const MAX_ATTACHMENT_DEPTH: usize = 32;

/// Something a page pointed to that could not be brought along.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Missing {
    /// Title of the page with the link.
    pub page: String,
    /// The link's target, as written.
    pub target: String,
}

/// What `prepare` did, for the summary shown after the import.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    /// Files copied into the media folder.
    pub attachments: usize,
    /// The first links that could not be followed.
    pub missing: Vec<Missing>,
    /// How many links could not be followed, listed or not.
    pub missing_count: usize,
}

impl Report {
    fn miss(&mut self, page: &str, target: &str) {
        self.missing_count += 1;
        if self.missing.len() < MAX_MISSING_LISTED {
            self.missing.push(Missing {
                page: page.to_string(),
                target: target.to_string(),
            });
        }
    }
}

/// `path` with `.` and `..` worked out, without touching the disk.
fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other),
        }
    }
    out
}

/// A key for finding a path in the indexes: case and separators do not count.
pub(super) fn path_key(path: &Path) -> String {
    normalize(path)
        .to_string_lossy()
        .replace('\\', "/")
        .to_lowercase()
}

/// `%XX` escapes decoded, as Notion and most editors write link targets.
pub(super) fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && let Some(byte) = text
                .get(i + 1..i + 3)
                .and_then(|hex| u8::from_str_radix(hex, 16).ok())
        {
            out.push(byte);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Whether a link target is a URL (`https:`, `mailto:`...) rather than a
/// path. A drive letter (`C:`) is no scheme.
fn has_scheme(target: &str) -> bool {
    target.split_once(':').is_some_and(|(scheme, _)| {
        scheme.len() > 1
            && scheme.starts_with(|c: char| c.is_ascii_alphabetic())
            && scheme
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'))
    })
}

/// The imported pages, found by file.
struct Pages {
    /// By the file's path.
    by_path: HashMap<String, usize>,
    /// By the file's path inside the folder, without extension (`folder/note`),
    /// then by its name (`note`) and the page title: how `[[links]]` name pages.
    by_name: HashMap<String, usize>,
    titles: Vec<String>,
}

impl Pages {
    fn new(pages: &[ImportedPage], root: &Path) -> Self {
        let mut found = Pages {
            by_path: HashMap::new(),
            by_name: HashMap::new(),
            titles: Vec::new(),
        };
        let mut file_names = Vec::new();
        let mut titles = Vec::new();
        visit(pages, &mut |page| {
            let index = found.titles.len();
            found.titles.push(page.title.clone());
            titles.push((index, page.title.to_lowercase()));
            if let Some(source) = &page.source {
                found.by_path.entry(path_key(source)).or_insert(index);
                // Notion links a database by `Name.csv`, read from `Name_all.csv`.
                let key = path_key(source);
                if let Some(base) = key.strip_suffix("_all.csv") {
                    found.by_path.entry(format!("{base}.csv")).or_insert(index);
                }
                let inside = source
                    .strip_prefix(root)
                    .unwrap_or(source)
                    .with_extension("");
                found.by_name.entry(path_key(&inside)).or_insert(index);
                file_names.push((index, super::stem(source).to_lowercase()));
            }
        });
        // Paths first, then file names, then titles: the first page wins a name.
        for (index, name) in file_names.into_iter().chain(titles) {
            found.by_name.entry(name).or_insert(index);
        }
        found
    }

    fn link(&self, index: usize) -> LinkTarget {
        LinkTarget::Page {
            id: placeholder_id(index),
            title: self.titles[index].clone(),
        }
    }
}

/// Files in a vault by name, for `![[image.png]]`, which names no folder.
fn attachments_by_name(root: &Path) -> HashMap<String, PathBuf> {
    fn walk(dir: &Path, depth: usize, found: &mut HashMap<String, PathBuf>) {
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let name = file_name(&path);
            if name.starts_with('.') {
                continue;
            }
            if path.is_dir() {
                if depth < MAX_ATTACHMENT_DEPTH {
                    walk(&path, depth + 1, found);
                }
            } else if !super::is_markdown(&path) {
                found.entry(name.to_lowercase()).or_insert(path);
            }
        }
    }
    let mut found = HashMap::new();
    walk(root, 0, &mut found);
    found
}

/// Copies files into the media folder, each once.
struct Copier<'a> {
    media_dir: &'a Path,
    copied: HashMap<String, Option<String>>,
}

impl Copier<'_> {
    /// The `perai-media://` URL of the file at `path`, copied on first use;
    /// `None` if it cannot be read or is too large.
    fn url(&mut self, path: &Path, report: &mut Report) -> Option<String> {
        let key = path_key(path);
        if let Some(url) = self.copied.get(&key) {
            return url.clone();
        }
        let url = fs::metadata(path)
            .ok()
            .filter(|m| m.is_file() && m.len() <= media::MAX_FILE_SIZE as u64)
            .and_then(|_| fs::read(path).ok())
            .and_then(|bytes| media::save(self.media_dir, &file_name(path), &bytes).ok());
        if url.is_some() {
            report.attachments += 1;
        }
        self.copied.insert(key, url.clone());
        url
    }
}

/// Converts every page's Markdown to blocks (`ImportedPage::blocks`), sending
/// links between the files of `root` to their pages and copying the files they
/// point to into `media_dir`. Files outside `root` are left alone.
pub fn prepare(
    pages: &mut [ImportedPage],
    root: &Path,
    flavor: Flavor,
    media_dir: &Path,
) -> Report {
    let root = normalize(root);
    let index = Pages::new(pages, &root);
    let vault_files = if flavor == Flavor::Obsidian {
        attachments_by_name(&root)
    } else {
        HashMap::new()
    };
    let mut context = Context {
        root: &root,
        pages: &index,
        vault_files: &vault_files,
        copier: Copier {
            media_dir,
            copied: HashMap::new(),
        },
        report: Report::default(),
    };
    prepare_tree(pages, &mut context);
    context.report
}

struct Context<'a> {
    root: &'a Path,
    pages: &'a Pages,
    vault_files: &'a HashMap<String, PathBuf>,
    copier: Copier<'a>,
    report: Report,
}

fn prepare_tree(pages: &mut [ImportedPage], context: &mut Context) {
    for page in pages {
        if let Some(source) = &page.source {
            let dir = source.parent().unwrap_or(context.root).to_path_buf();
            let title = page.title.clone();
            page.blocks = Some(markdown_to_blocks_with(&page.markdown, &mut |link| {
                resolve(link, &dir, &title, context)
            }));
        }
        prepare_tree(&mut page.children, context);
    }
}

/// Where one link of the page `title`, whose file is in `dir`, goes.
fn resolve(link: &LinkRef, dir: &Path, title: &str, context: &mut Context) -> LinkTarget {
    if link.wiki {
        return resolve_wiki(link, dir, title, context);
    }
    let target = link.url.trim();
    if target.is_empty() || target.starts_with('#') || has_scheme(target) {
        return LinkTarget::Keep;
    }
    let decoded = percent_decode(target);
    let path_part = decoded.split(['#', '?']).next().unwrap_or_default();
    let path = normalize(&dir.join(path_part));
    if !path.starts_with(context.root) {
        return LinkTarget::Keep;
    }
    if let Some(&index) = context.pages.by_path.get(&path_key(&path)) {
        return context.pages.link(index);
    }
    if super::is_markdown(&path) || has_extension(&path, &["csv"]) {
        // A page that was not imported (a database view, say): only the text stays.
        context.report.miss(title, &decoded);
        return LinkTarget::Plain;
    }
    match context.copier.url(&path, &mut context.report) {
        Some(url) => LinkTarget::Url(url),
        None => {
            context.report.miss(title, &decoded);
            LinkTarget::Keep
        }
    }
}

/// `[[Note]]`, `[[folder/Note#Heading]]`, `![[image.png|300]]`: the target
/// names a note or a file by its name, its path in the vault, or relative to
/// the page.
fn resolve_wiki(link: &LinkRef, dir: &Path, title: &str, context: &mut Context) -> LinkTarget {
    let target = link.url.split(['#', '^']).next().unwrap_or_default().trim();
    if target.is_empty() {
        // `[[#Heading]]` points inside the page itself.
        return LinkTarget::Plain;
    }
    let path = Path::new(target);
    let is_file = path.extension().is_some() && !super::is_markdown(path);
    if !is_file {
        let name = path.with_extension("");
        let key = path_key(&name);
        let last = name.file_name().map(|n| n.to_string_lossy().to_lowercase());
        let found = context
            .pages
            .by_name
            .get(&key)
            .or_else(|| last.and_then(|l| context.pages.by_name.get(&l)));
        return match found {
            Some(&index) => context.pages.link(index),
            // A note not written yet, as Obsidian has them: a link by title.
            None => LinkTarget::Page {
                id: 0,
                title: super::file_name(&name),
            },
        };
    }
    let candidates = [
        normalize(&dir.join(target)),
        normalize(&context.root.join(target)),
    ];
    let file = candidates
        .into_iter()
        .find(|p| p.starts_with(context.root) && p.is_file())
        .or_else(|| {
            let name = path.file_name()?.to_string_lossy().to_lowercase();
            context.vault_files.get(&name).cloned()
        });
    match file.and_then(|f| context.copier.url(&f, &mut context.report)) {
        Some(url) => LinkTarget::Url(url),
        None => {
            context.report.miss(title, target);
            LinkTarget::Plain
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_targets_and_tells_urls_from_paths() {
        assert_eq!(percent_decode("Minha%20p%C3%A1gina.md"), "Minha página.md");
        assert_eq!(percent_decode("100%"), "100%");
        assert!(has_scheme("https://x.com"));
        assert!(has_scheme("mailto:a@b.c"));
        assert!(!has_scheme("C:/notas/a.md"));
        assert!(!has_scheme("img/a.png"));
        assert_eq!(
            normalize(Path::new("/a/b/../c/./d.md")),
            PathBuf::from("/a/c/d.md")
        );
    }
}
