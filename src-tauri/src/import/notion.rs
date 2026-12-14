//! What sets a Notion export apart: it comes as a zip (sometimes holding more
//! zips), every file and folder name ends in the page's id, and databases are
//! CSV files next to a folder with a page per row.

use std::fs::{self, File};
use std::io::{self, BufReader, Read};
use std::path::{Path, PathBuf};

/// Most bytes and files one export may unpack to, so a zip bomb cannot fill the disk.
const MAX_UNPACKED_BYTES: u64 = 8 * 1024 * 1024 * 1024;
const MAX_UNPACKED_FILES: usize = 200_000;

/// A Notion id: 32 hexadecimal digits.
fn is_id(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

/// `name` without the ` <id>` Notion puts at its end. A name that is only an
/// id (an untitled page) is kept.
pub fn strip_id(name: &str) -> &str {
    match name.rsplit_once(' ') {
        Some((title, id)) if is_id(id) && !title.trim().is_empty() => title.trim_end(),
        _ => name,
    }
}

/// What is left to unpack.
struct Budget {
    bytes: u64,
    files: usize,
}

fn too_large() -> io::Error {
    io::Error::other("the export is too large to unpack")
}

/// Unpacks the zip at `zip` into `dest`. Zips found inside it (a large export
/// comes as `...-Part-1.zip`, `...-Part-2.zip`) are unpacked in their place,
/// so their trees merge. Entries whose names would leave `dest` are skipped.
pub fn extract_zip(zip: &Path, dest: &Path) -> io::Result<()> {
    let mut budget = Budget {
        bytes: MAX_UNPACKED_BYTES,
        files: MAX_UNPACKED_FILES,
    };
    extract_at(zip, dest, 0, &mut budget)
}

fn extract_at(zip: &Path, dest: &Path, depth: usize, budget: &mut Budget) -> io::Result<()> {
    let mut archive =
        zip::ZipArchive::new(BufReader::new(File::open(zip)?)).map_err(io::Error::other)?;
    let mut inner = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(io::Error::other)?;
        let Some(relative) = entry.enclosed_name() else {
            continue;
        };
        let out = dest.join(relative);
        if entry.is_dir() {
            fs::create_dir_all(&out)?;
            continue;
        }
        budget.files = budget.files.checked_sub(1).ok_or_else(too_large)?;
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent)?;
        }
        // Reading one byte past what is left shows an entry that does not fit,
        // whatever size it claims.
        let mut file = File::create(&out)?;
        let written = io::copy(&mut (&mut entry).take(budget.bytes + 1), &mut file)?;
        budget.bytes = budget.bytes.checked_sub(written).ok_or_else(too_large)?;
        if depth == 0 && super::has_extension(&out, &["zip"]) {
            inner.push(out);
        }
    }
    for zip in inner {
        let folder = zip.parent().unwrap_or(dest).to_path_buf();
        extract_at(&zip, &folder, depth + 1, budget)?;
        fs::remove_file(&zip)?;
    }
    Ok(())
}

/// The folder an unpacked export's pages are in: the export may wrap them in
/// folders of its own (`Export-<id>/`), which are no pages.
pub fn export_root(dir: &Path) -> io::Result<PathBuf> {
    let mut dir = dir.to_path_buf();
    for _ in 0..4 {
        let mut entries = Vec::new();
        for entry in fs::read_dir(&dir)? {
            let path = entry?.path();
            if !super::file_name(&path).starts_with('.') {
                entries.push(path);
            }
        }
        match entries.as_slice() {
            [only] if only.is_dir() => dir = only.clone(),
            _ => break,
        }
    }
    Ok(dir)
}

/// Rows of a CSV file: fields split by commas, quoted with `"` when they hold
/// commas, quotes (doubled) or line breaks.
fn parse_csv(text: &str) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match (quoted, c) {
            (true, '"') if chars.peek() == Some(&'"') => {
                field.push('"');
                chars.next();
            }
            (true, '"') => quoted = false,
            (true, c) => field.push(c),
            (false, '"') if field.is_empty() => quoted = true,
            (false, ',') => row.push(std::mem::take(&mut field)),
            (false, '\r') => {}
            (false, '\n') => {
                row.push(std::mem::take(&mut field));
                rows.push(std::mem::take(&mut row));
            }
            (false, c) => field.push(c),
        }
    }
    if !field.is_empty() || !row.is_empty() {
        row.push(field);
        rows.push(row);
    }
    rows.retain(|r| r.iter().any(|f| !f.trim().is_empty()));
    rows
}

/// A cell's text as it can sit in a Markdown table row.
fn table_cell(text: &str) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    text.replace('\\', "\\\\").replace('|', "\\|")
}

/// A database's CSV file as a Markdown table. Cells of the first column (the
/// title) that name one of the database's row pages link to it.
pub fn table_markdown(csv: &[u8], row_titles: &[&str]) -> String {
    let text = String::from_utf8_lossy(csv);
    let rows = parse_csv(text.strip_prefix('\u{feff}').unwrap_or(&text));
    let Some(width) = rows.iter().map(Vec::len).max() else {
        return String::new();
    };
    let mut out = String::new();
    for (i, row) in rows.iter().enumerate() {
        out.push('|');
        for column in 0..width {
            let text = row.get(column).map_or("", String::as_str).trim();
            let is_row_page = i > 0
                && column == 0
                && row_titles.iter().any(|t| t.eq_ignore_ascii_case(text))
                && !text.contains(['[', ']', '|']);
            let cell = if is_row_page {
                format!("[[{text}]]")
            } else {
                table_cell(text)
            };
            out.push_str(&format!(" {cell} |"));
        }
        out.push('\n');
        if i == 0 {
            out.push('|');
            out.push_str(&" --- |".repeat(width));
            out.push('\n');
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_the_id_from_names() {
        assert_eq!(
            strip_id("Receitas 0123456789abcdef0123456789ABCDEF"),
            "Receitas"
        );
        assert_eq!(strip_id("Receitas"), "Receitas");
        assert_eq!(strip_id("Nota 1234"), "Nota 1234");
        assert_eq!(
            strip_id("0123456789abcdef0123456789abcdef"),
            "0123456789abcdef0123456789abcdef"
        );
    }

    #[test]
    fn parses_quoted_csv_fields() {
        let rows = parse_csv("Name,Tags\r\n\"A, b\",\"diz \"\"oi\"\"\nlinha\"\n\nC,\n");
        assert_eq!(
            rows,
            vec![
                vec!["Name", "Tags"],
                vec!["A, b", "diz \"oi\"\nlinha"],
                vec!["C", ""],
            ]
        );
    }

    #[test]
    fn tables_link_their_row_pages() {
        let table = table_markdown(
            "\u{feff}Name,Status\nTarefa,Feito\nOutra | x,\n".as_bytes(),
            &["tarefa"],
        );
        assert_eq!(
            table,
            "| Name | Status |\n| --- | --- |\n| [[Tarefa]] | Feito |\n| Outra \\| x |  |\n"
        );
    }

    #[test]
    fn unpacks_nested_zips_into_one_tree() {
        use std::io::Write;
        let root = std::env::temp_dir().join(format!("perai-anota-zip-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();

        let zip_with = |path: &Path, files: &[(&str, &[u8])]| {
            let mut writer = zip::ZipWriter::new(File::create(path).unwrap());
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored);
            for (name, bytes) in files {
                writer.start_file(*name, options).unwrap();
                writer.write_all(bytes).unwrap();
            }
            writer.finish().unwrap();
        };
        let part = root.join("part.zip");
        zip_with(&part, &[("Export/B.md", b"# B")]);
        let outer = root.join("outer.zip");
        zip_with(
            &outer,
            &[
                ("Export/A.md", b"# A"),
                ("../fora.md", b"x"),
                ("Part-1.zip", &fs::read(&part).unwrap()),
            ],
        );
        let dest = root.join("out");
        extract_zip(&outer, &dest).unwrap();
        assert!(dest.join("Export/A.md").is_file());
        assert!(dest.join("Export/B.md").is_file());
        assert!(!dest.join("Part-1.zip").exists());
        assert!(!root.join("fora.md").exists());
        assert_eq!(export_root(&dest).unwrap(), dest.join("Export"));
        fs::remove_dir_all(&root).unwrap();
    }
}
