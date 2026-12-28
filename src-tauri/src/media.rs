//! Images, videos, audio and other files added to pages. They are stored as
//! plain files in a `media` folder next to the database, never in it, and pages
//! refer to them as `perai-media://<file name>`. The app serves that folder
//! through its own `perai-media` URI scheme, so nothing is loaded from the
//! network.

use std::collections::HashSet;
use std::fs::{self, File};
use std::hash::{DefaultHasher, Hasher};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use rusqlite::Connection;

use crate::media_vault::{plain_name, sealed_name};

/// URI scheme the webview loads media from.
pub const SCHEME: &str = "perai-media";

/// Prefix of the URLs stored in page content.
pub const URL_PREFIX: &str = "perai-media://";

/// Folder next to the database that holds the files.
pub const MEDIA_DIR: &str = "media";

/// Largest file accepted, in bytes.
pub const MAX_FILE_SIZE: usize = 200 * 1024 * 1024;

/// For the general cleanup (app start, emptying the trash): unreferenced files
/// younger than this are kept, since they may have just been added to a page
/// whose edit is not saved yet. Files removed from a page leave the folder
/// without waiting when the user leaves it (see `remove_unreferenced`).
pub const GARBAGE_GRACE: Duration = Duration::from_secs(10 * 60);

/// The media folder for a database file.
pub fn media_dir(database: &Path) -> PathBuf {
    database
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join(MEDIA_DIR)
}

/// What kind of block a file becomes, from its file name.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Image,
    Video,
    Audio,
    File,
}

impl Kind {
    pub fn block_type(self) -> &'static str {
        match self {
            Kind::Image => "image",
            Kind::Video => "video",
            Kind::Audio => "audio",
            Kind::File => "file",
        }
    }
}

fn extension(name: &str) -> &str {
    name.rsplit_once('.').map_or("", |(_, ext)| ext)
}

/// MIME type served for a stored file, from its extension.
pub fn mime_type(name: &str) -> &'static str {
    match extension(name).to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "svg" => "image/svg+xml",
        "mp4" | "m4v" => "video/mp4",
        "webm" => "video/webm",
        "mov" => "video/quicktime",
        "ogv" => "video/ogg",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "aac" => "audio/aac",
        "wav" => "audio/wav",
        "ogg" | "oga" | "opus" => "audio/ogg",
        "flac" => "audio/flac",
        "pdf" => "application/pdf",
        "txt" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// The block kind for a file name, from its MIME type.
pub fn kind(name: &str) -> Kind {
    let mime = mime_type(name);
    if mime.starts_with("image/") {
        Kind::Image
    } else if mime.starts_with("video/") {
        Kind::Video
    } else if mime.starts_with("audio/") {
        Kind::Audio
    } else {
        Kind::File
    }
}

/// True for names this module creates: ASCII letters, digits, `-` and `.`,
/// not starting with a dot. Anything else (e.g. `..` or a path separator) is
/// rejected, so a URL can never reach outside the media folder.
pub fn is_valid_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && !name.starts_with('.')
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.')
}

/// True for the URL of a stored image, which pages and workspaces can use as icon.
pub fn is_image_url(url: &str) -> bool {
    name_from_url(url).is_some_and(|name| kind(name) == Kind::Image)
}

/// The stored file name in a `perai-media://` URL, if it is one.
pub fn name_from_url(url: &str) -> Option<&str> {
    let name = url.strip_prefix(URL_PREFIX)?.trim_end_matches('/');
    is_valid_name(name).then_some(name)
}

/// Stores `bytes` and returns the URL to put in the page. The name comes from
/// a hash of the content, so adding the same file twice stores it once; the
/// original name only contributes its extension.
pub fn save(dir: &Path, original_name: &str, bytes: &[u8]) -> io::Result<String> {
    if bytes.len() > MAX_FILE_SIZE {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            format!("file is larger than {} MB", MAX_FILE_SIZE / (1024 * 1024)),
        ));
    }
    let ext: String = extension(original_name)
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .take(10)
        .collect::<String>()
        .to_ascii_lowercase();
    let mut hasher = DefaultHasher::new();
    hasher.write(bytes);
    let stem = format!("{:016x}-{:x}", hasher.finish(), bytes.len());
    let name = if ext.is_empty() {
        stem
    } else {
        format!("{stem}.{ext}")
    };

    fs::create_dir_all(dir)?;
    let path = dir.join(&name);
    if !path.exists() {
        // Write next to the target first so a crash never leaves a partial file.
        let tmp = dir.join(format!("{name}.part"));
        fs::write(&tmp, bytes)?;
        if let Err(e) = fs::rename(&tmp, &path) {
            let _ = fs::remove_file(&tmp);
            return Err(e);
        }
    }
    Ok(format!("{URL_PREFIX}{name}"))
}

/// Every stored file name used by a page (in its content, as its icon or as
/// its cover, including pages in the trash), by a page's earlier version (so
/// restoring it brings its images back), by a page template or as a workspace
/// icon.
pub fn referenced_names(conn: &Connection) -> rusqlite::Result<HashSet<String>> {
    let (mut names, private) = names_by_privacy(conn)?;
    names.extend(private);
    Ok(names)
}

/// `referenced_names` in two sets: the files used where anyone can read, and
/// those private pages use. A file may be in both.
pub(crate) fn names_by_privacy(
    conn: &Connection,
) -> rusqlite::Result<(HashSet<String>, HashSet<String>)> {
    let mut stmt = conn.prepare(
        "SELECT content FROM pages WHERE instr(content, ?1) > 0
         UNION ALL SELECT icon FROM pages WHERE instr(icon, ?1) = 1
         UNION ALL SELECT cover FROM pages WHERE instr(cover, ?1) = 1
         UNION ALL SELECT content FROM page_versions WHERE instr(content, ?1) > 0
         UNION ALL SELECT icon FROM workspaces WHERE instr(icon, ?1) = 1
         UNION ALL SELECT content FROM page_templates WHERE instr(content, ?1) > 0
         UNION ALL SELECT icon FROM page_templates WHERE instr(icon, ?1) = 1
         UNION ALL SELECT cover FROM page_templates WHERE instr(cover, ?1) = 1",
    )?;
    let mut names = HashSet::new();
    let rows = stmt.query_map([URL_PREFIX], |row| row.get::<_, String>(0))?;
    for content in rows {
        names.extend(names_in(&content?));
    }
    let private = conn
        .prepare("SELECT name FROM page_media")?
        .query_map([], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    Ok((names, private))
}

/// Stored file names in a piece of text (a page's JSON content).
pub(crate) fn names_in(text: &str) -> impl Iterator<Item = String> + '_ {
    text.match_indices(URL_PREFIX).filter_map(|(start, _)| {
        let rest = &text[start + URL_PREFIX.len()..];
        let end = rest
            .find(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '.'))
            .unwrap_or(rest.len());
        let name = &rest[..end];
        is_valid_name(name).then(|| name.to_string())
    })
}

/// Deletes files no page refers to, unless they are younger than `grace`.
/// Returns how many were deleted.
pub fn collect_garbage(conn: &Connection, dir: &Path, grace: Duration) -> io::Result<usize> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(e),
    };
    let referenced = referenced_names(conn).map_err(io::Error::other)?;
    let now = SystemTime::now();
    let mut deleted = purge_removed(dir, &referenced)?;
    for entry in entries {
        let entry = entry?;
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if referenced.contains(plain_name(name)) || !entry.file_type()?.is_file() {
            continue;
        }
        let modified = entry.metadata()?.modified()?;
        if now.duration_since(modified).unwrap_or_default() < grace {
            continue;
        }
        fs::remove_file(entry.path())?;
        deleted += 1;
    }
    Ok(deleted)
}

/// Subfolder of the media folder holding files removed from pages until the
/// next general cleanup. A removed block can still come back (cut from one
/// page and pasted into another), and loading it restores its file.
pub const REMOVED_DIR: &str = ".removed";

/// Moves the given stored files (by URL) that no page refers to any more out
/// of the media folder, right away. Used for the files a page used while it
/// was being edited, which are known not to belong to an unsaved edit
/// elsewhere. Returns how many were moved.
pub fn remove_unreferenced(conn: &Connection, dir: &Path, urls: &[String]) -> io::Result<usize> {
    let referenced = referenced_names(conn).map_err(io::Error::other)?;
    let removed_dir = dir.join(REMOVED_DIR);
    let mut removed = 0;
    for name in urls.iter().filter_map(|url| name_from_url(url)) {
        if referenced.contains(name) {
            continue;
        }
        for file_name in [name.to_string(), sealed_name(name)] {
            let path = dir.join(&file_name);
            if !path.is_file() {
                continue;
            }
            fs::create_dir_all(&removed_dir)?;
            fs::rename(&path, removed_dir.join(&file_name))?;
            removed += 1;
        }
    }
    Ok(removed)
}

/// Puts a removed file back, if there is one. True when it was restored.
pub(crate) fn restore_removed(dir: &Path, name: &str) -> bool {
    let removed = dir.join(REMOVED_DIR).join(name);
    removed.is_file() && fs::rename(&removed, dir.join(name)).is_ok()
}

/// Empties the removed-files folder: files a page uses again go back to the
/// media folder, the rest are deleted. Returns how many were deleted.
fn purge_removed(dir: &Path, referenced: &HashSet<String>) -> io::Result<usize> {
    let entries = match fs::read_dir(dir.join(REMOVED_DIR)) {
        Ok(entries) => entries,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(0),
        Err(e) => return Err(e),
    };
    let mut deleted = 0;
    for entry in entries {
        let entry = entry?;
        let name = entry.file_name();
        match name.to_str() {
            Some(name) if referenced.contains(plain_name(name)) => {
                fs::rename(entry.path(), dir.join(name))?;
            }
            _ => {
                fs::remove_file(entry.path())?;
                deleted += 1;
            }
        }
    }
    Ok(deleted)
}

/// Copies the files pages refer to into `dest` (created if needed). Returns how
/// many were copied; with none, `dest` is not created.
pub fn copy_referenced(conn: &Connection, dir: &Path, dest: &Path) -> io::Result<usize> {
    let referenced = referenced_names(conn).map_err(io::Error::other)?;
    let mut copied = 0;
    for name in referenced {
        // A private page's file is copied encrypted, as it is.
        for file_name in [sealed_name(&name), name] {
            let source = dir.join(&file_name);
            if !source.is_file() && !restore_removed(dir, &file_name) {
                continue;
            }
            fs::create_dir_all(dest)?;
            fs::copy(&source, dest.join(&file_name))?;
            copied += 1;
            break;
        }
    }
    Ok(copied)
}

/// A byte range response for the media protocol.
pub struct Served {
    pub bytes: Vec<u8>,
    /// `(start, end, total)` when answering a range request (HTTP 206).
    pub range: Option<(u64, u64, u64)>,
}

/// Reads a stored file, or the part asked for by an HTTP `Range` header
/// (`bytes=start-end`), which video and audio players use to seek.
pub fn read(dir: &Path, name: &str, range: Option<&str>) -> io::Result<Served> {
    if !is_valid_name(name) {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            "invalid media name",
        ));
    }
    let mut file = match File::open(dir.join(name)) {
        Ok(file) => file,
        // A block whose file was removed is back (e.g. pasted into a page).
        Err(e) if e.kind() == io::ErrorKind::NotFound && restore_removed(dir, name) => {
            File::open(dir.join(name))?
        }
        Err(e) => return Err(e),
    };
    let total = file.metadata()?.len();
    let Some((start, end)) = range.and_then(|r| parse_range(r, total)) else {
        let mut bytes = Vec::with_capacity(total as usize);
        file.read_to_end(&mut bytes)?;
        return Ok(Served { bytes, range: None });
    };
    file.seek(SeekFrom::Start(start))?;
    let mut bytes = vec![0; (end - start + 1) as usize];
    file.read_exact(&mut bytes)?;
    Ok(Served {
        bytes,
        range: Some((start, end, total)),
    })
}

/// Largest part served for an open-ended range, so seeking in a long video does
/// not read the whole file.
const MAX_RANGE_CHUNK: u64 = 4 * 1024 * 1024;

/// Parses `bytes=start-end`, `bytes=start-` or `bytes=-suffix` into an
/// inclusive range within `total`.
pub(crate) fn parse_range(header: &str, total: u64) -> Option<(u64, u64)> {
    let spec = header.trim().strip_prefix("bytes=")?;
    if spec.contains(',') || total == 0 {
        return None; // Multiple ranges: serve the whole file instead.
    }
    let (start, end) = spec.split_once('-')?;
    let (start, end) = match (start.trim(), end.trim()) {
        ("", suffix) => {
            let suffix: u64 = suffix.parse().ok()?;
            (total.saturating_sub(suffix), total - 1)
        }
        (start, "") => {
            let start: u64 = start.parse().ok()?;
            (start, (start + MAX_RANGE_CHUNK - 1).min(total - 1))
        }
        (start, end) => (start.parse().ok()?, end.parse::<u64>().ok()?.min(total - 1)),
    };
    (start <= end && start < total).then_some((start, end))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;
    use crate::db::pages::{create_page, save_page, set_page_icon};
    use crate::db::workspaces::{WorkspaceFields, list_workspaces, update_workspace};

    fn temp_dir(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("perai-anota-media-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn saves_by_content_and_keeps_only_a_safe_extension() {
        let dir = temp_dir("save");
        let url = save(&dir, "Foto de férias.PNG", b"png bytes").unwrap();
        let name = name_from_url(&url).unwrap();
        assert!(name.ends_with(".png"), "{name}");
        assert_eq!(fs::read(dir.join(name)).unwrap(), b"png bytes");
        // Same content, same file.
        assert_eq!(save(&dir, "copia.png", b"png bytes").unwrap(), url);
        let no_ext = save(&dir, "../../evil", b"x").unwrap();
        assert!(is_valid_name(name_from_url(&no_ext).unwrap()));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_names_that_could_leave_the_folder() {
        for name in [
            "", "..", ".hidden", "a/b.png", "a\\b.png", "a b.png", "ç.png",
        ] {
            assert!(!is_valid_name(name), "{name}");
        }
        assert_eq!(name_from_url("perai-media://../notes.db"), None);
        assert_eq!(name_from_url("https://example.com/a.png"), None);
        assert_eq!(name_from_url("perai-media://abc-1.mp4"), Some("abc-1.mp4"));
    }

    #[test]
    fn kinds_follow_the_extension() {
        assert_eq!(kind("a.JPG"), Kind::Image);
        assert_eq!(kind("a.webm"), Kind::Video);
        assert_eq!(kind("a.mp3"), Kind::Audio);
        assert_eq!(kind("a.zip"), Kind::File);
        assert_eq!(kind("noext"), Kind::File);
    }

    #[test]
    fn garbage_collection_keeps_referenced_and_recent_files() {
        let dir = temp_dir("gc");
        let mut conn = open_in_memory().unwrap();
        let workspace = list_workspaces(&conn).unwrap()[0].id;
        let page = create_page(&mut conn, workspace, None, "Fotos").unwrap();

        let kept = save(&dir, "a.png", b"kept").unwrap();
        let orphan = save(&dir, "b.png", b"orphan").unwrap();
        let content = format!(r#"[{{"type":"image","props":{{"url":"{kept}"}}}}]"#);
        save_page(&mut conn, page.id, "Fotos", &content, "").unwrap();

        // Recent orphans survive the grace period.
        assert_eq!(collect_garbage(&conn, &dir, GARBAGE_GRACE).unwrap(), 0);
        assert_eq!(collect_garbage(&conn, &dir, Duration::ZERO).unwrap(), 1);
        assert!(dir.join(name_from_url(&kept).unwrap()).exists());
        assert!(!dir.join(name_from_url(&orphan).unwrap()).exists());

        // Files a page used leave the folder at once when nothing refers to them.
        let fresh = save(&dir, "c.png", b"just removed").unwrap();
        let fresh_name = name_from_url(&fresh).unwrap();
        let urls = [kept.clone(), fresh.clone(), "https://a.b/c.png".to_string()];
        assert_eq!(remove_unreferenced(&conn, &dir, &urls).unwrap(), 1);
        assert!(dir.join(name_from_url(&kept).unwrap()).exists());
        assert!(!dir.join(fresh_name).exists());

        // Loading it again (pasted into another page) brings it back.
        assert_eq!(read(&dir, fresh_name, None).unwrap().bytes, b"just removed");
        assert!(dir.join(fresh_name).exists());

        // The general cleanup deletes removed files for good.
        remove_unreferenced(&conn, &dir, &urls).unwrap();
        assert_eq!(collect_garbage(&conn, &dir, GARBAGE_GRACE).unwrap(), 1);
        assert!(!dir.join(REMOVED_DIR).join(fresh_name).exists());

        // Images used as page or workspace icons are kept too.
        let page_icon = save(&dir, "d.png", b"page icon").unwrap();
        let workspace_icon = save(&dir, "e.png", b"workspace icon").unwrap();
        set_page_icon(&conn, page.id, Some(&page_icon)).unwrap();
        let fields = WorkspaceFields {
            icon: Some(&workspace_icon),
            ..Default::default()
        };
        update_workspace(&conn, workspace, fields).unwrap();
        assert_eq!(collect_garbage(&conn, &dir, Duration::ZERO).unwrap(), 0);

        let backup = dir.join("backup-media");
        assert_eq!(copy_referenced(&conn, &dir, &backup).unwrap(), 3);
        assert!(backup.join(name_from_url(&kept).unwrap()).exists());
        assert!(backup.join(name_from_url(&page_icon).unwrap()).exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn missing_folder_has_no_garbage() {
        let conn = open_in_memory().unwrap();
        let dir = temp_dir("missing");
        assert_eq!(collect_garbage(&conn, &dir, Duration::ZERO).unwrap(), 0);
    }

    #[test]
    fn reads_whole_files_and_ranges() {
        let dir = temp_dir("read");
        let url = save(&dir, "a.mp4", b"0123456789").unwrap();
        let name = name_from_url(&url).unwrap();

        let whole = read(&dir, name, None).unwrap();
        assert_eq!(whole.bytes, b"0123456789");
        assert!(whole.range.is_none());

        let part = read(&dir, name, Some("bytes=2-4")).unwrap();
        assert_eq!(part.bytes, b"234");
        assert_eq!(part.range, Some((2, 4, 10)));

        let open = read(&dir, name, Some("bytes=7-")).unwrap();
        assert_eq!(open.bytes, b"789");
        let suffix = read(&dir, name, Some("bytes=-2")).unwrap();
        assert_eq!(suffix.bytes, b"89");
        // Out of range: the whole file.
        assert!(
            read(&dir, name, Some("bytes=20-30"))
                .unwrap()
                .range
                .is_none()
        );
        assert!(read(&dir, "../notes.db", None).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
