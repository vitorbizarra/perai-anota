//! Markdown export: turns the page tree into a folder of `.md` files.
//! A page with subpages becomes `Title.md` plus a `Title/` folder holding them.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;

/// One page to export, already converted to Markdown by the frontend.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPage {
    pub id: i64,
    pub parent_id: Option<i64>,
    pub title: String,
    pub markdown: String,
}

const MAX_NAME_CHARS: usize = 80;
const WINDOWS_RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Makes `title` safe to use as a file name on Windows, macOS and Linux.
pub fn sanitize_file_name(title: &str, fallback: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '-',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let truncated: String = collapsed.chars().take(MAX_NAME_CHARS).collect();
    let trimmed = truncated.trim_matches(|c: char| c == '.' || c.is_whitespace());
    let name = if trimmed.is_empty() {
        fallback
    } else {
        trimmed
    };
    let stem = name.split('.').next().unwrap_or(name);
    if WINDOWS_RESERVED
        .iter()
        .any(|r| r.eq_ignore_ascii_case(stem))
    {
        format!("{name}_")
    } else {
        name.to_string()
    }
}

/// Picks `base`, or `base (2)`, `base (3)`… so names are unique among siblings.
/// Comparison ignores case because Windows and macOS file systems usually do.
fn unique_name(base: String, taken: &mut HashSet<String>) -> String {
    let mut name = base.clone();
    let mut n = 2;
    while !taken.insert(name.to_lowercase()) {
        name = format!("{base} ({n})");
        n += 1;
    }
    name
}

/// Relative file path and Markdown contents for every page. Siblings keep the
/// order in which they appear in `pages`. Pages whose parent is missing are
/// placed at the top level.
pub fn plan_export<'a>(pages: &'a [ExportPage], untitled: &str) -> Vec<(PathBuf, &'a str)> {
    let ids: HashSet<i64> = pages.iter().map(|p| p.id).collect();
    let mut children: HashMap<Option<i64>, Vec<&ExportPage>> = HashMap::new();
    for page in pages {
        let parent = page.parent_id.filter(|id| ids.contains(id));
        children.entry(parent).or_default().push(page);
    }

    let mut files = Vec::with_capacity(pages.len());
    let mut stack: Vec<(Option<i64>, PathBuf)> = vec![(None, PathBuf::new())];
    let mut visited = HashSet::new();
    while let Some((parent, dir)) = stack.pop() {
        let mut taken = HashSet::new();
        for page in children.get(&parent).into_iter().flatten() {
            if !visited.insert(page.id) {
                continue;
            }
            let name = unique_name(sanitize_file_name(&page.title, untitled), &mut taken);
            files.push((dir.join(format!("{name}.md")), page.markdown.as_str()));
            if children.contains_key(&Some(page.id)) {
                stack.push((Some(page.id), dir.join(&name)));
            }
        }
    }
    files
}

/// Creates a new, uniquely named export folder inside `parent`.
pub fn create_export_dir(parent: &Path, base_name: &str) -> std::io::Result<PathBuf> {
    let mut n = 1;
    loop {
        let name = if n == 1 {
            base_name.to_string()
        } else {
            format!("{base_name}-{n}")
        };
        let dir = parent.join(name);
        match fs::create_dir(&dir) {
            Ok(()) => return Ok(dir),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => n += 1,
            Err(e) => return Err(e),
        }
    }
}

/// Writes the planned files under `root`, creating folders as needed.
pub fn write_export(root: &Path, files: &[(PathBuf, &str)]) -> std::io::Result<()> {
    for (relative, contents) in files {
        let path = root.join(relative);
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::write(path, contents)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(id: i64, parent_id: Option<i64>, title: &str) -> ExportPage {
        ExportPage {
            id,
            parent_id,
            title: title.into(),
            markdown: format!("# {title}\n"),
        }
    }

    fn paths(files: &[(PathBuf, &str)]) -> Vec<String> {
        let mut paths: Vec<String> = files
            .iter()
            .map(|(p, _)| p.to_string_lossy().replace('\\', "/"))
            .collect();
        paths.sort();
        paths
    }

    #[test]
    fn sanitize_replaces_invalid_characters() {
        assert_eq!(
            sanitize_file_name("a/b\\c:d*e?f\"g<h>i|j", "x"),
            "a-b-c-d-e-f-g-h-i-j"
        );
        assert_eq!(sanitize_file_name("  Olá   mundo \n", "x"), "Olá mundo");
        assert_eq!(sanitize_file_name("...", "Sem título"), "Sem título");
        assert_eq!(sanitize_file_name("", "Sem título"), "Sem título");
        assert_eq!(sanitize_file_name("nota.", "x"), "nota");
    }

    #[test]
    fn sanitize_avoids_windows_reserved_names() {
        assert_eq!(sanitize_file_name("CON", "x"), "CON_");
        assert_eq!(sanitize_file_name("nul.txt", "x"), "nul.txt_");
        assert_eq!(sanitize_file_name("Console", "x"), "Console");
    }

    #[test]
    fn sanitize_truncates_long_titles() {
        let long = "á".repeat(200);
        assert_eq!(
            sanitize_file_name(&long, "x").chars().count(),
            MAX_NAME_CHARS
        );
    }

    #[test]
    fn plan_nests_subpages_in_folders() {
        let pages = vec![
            page(1, None, "Receitas"),
            page(2, Some(1), "Bolos"),
            page(3, Some(2), "Cenoura"),
            page(4, None, "Diário"),
        ];
        assert_eq!(
            paths(&plan_export(&pages, "Sem título")),
            vec![
                "Diário.md",
                "Receitas.md",
                "Receitas/Bolos.md",
                "Receitas/Bolos/Cenoura.md",
            ]
        );
    }

    #[test]
    fn plan_deduplicates_sibling_names_ignoring_case() {
        let pages = vec![
            page(1, None, "Nota"),
            page(2, None, "nota"),
            page(3, None, ""),
            page(4, None, ""),
            page(5, Some(1), "Filha"),
            page(6, Some(2), "Filha"),
        ];
        assert_eq!(
            paths(&plan_export(&pages, "Sem título")),
            vec![
                "Nota.md",
                "Nota/Filha.md",
                "Sem título (2).md",
                "Sem título.md",
                "nota (2).md",
                "nota (2)/Filha.md",
            ]
        );
    }

    #[test]
    fn plan_places_orphans_at_top_level() {
        let pages = vec![page(2, Some(99), "Órfã")];
        assert_eq!(paths(&plan_export(&pages, "x")), vec!["Órfã.md"]);
    }

    #[test]
    fn write_export_creates_files_and_folders() {
        let parent =
            std::env::temp_dir().join(format!("perai-anota-export-{}", std::process::id()));
        let _ = fs::remove_dir_all(&parent);
        fs::create_dir_all(&parent).unwrap();

        let first = create_export_dir(&parent, "export").unwrap();
        let second = create_export_dir(&parent, "export").unwrap();
        assert_ne!(first, second);

        let pages = vec![page(1, None, "A"), page(2, Some(1), "B")];
        write_export(&first, &plan_export(&pages, "x")).unwrap();
        assert_eq!(fs::read_to_string(first.join("A.md")).unwrap(), "# A\n");
        assert_eq!(
            fs::read_to_string(first.join("A").join("B.md")).unwrap(),
            "# B\n"
        );
        fs::remove_dir_all(&parent).unwrap();
    }
}
