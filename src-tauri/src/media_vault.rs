//! Media files of private pages, encrypted with the vault's key. A file only
//! private pages use is kept as `<name>.sealed` in place of `<name>`; one an
//! open page also uses, or an icon or a cover, stays as it is.
//!
//! A sealed file is a small header (magic and the file's length) and its
//! content in chunks, each encrypted on its own and bound to the file, the
//! length and its position. A player that seeks in a long video then needs only
//! the chunks it asks for.

use std::fs::{self, File};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use rusqlite::Connection;

use crate::db::vault::{NONCE_LEN, Vault};
use crate::media::{self, Served};

/// Ends the name of a sealed file.
pub const SUFFIX: &str = ".sealed";
const MAGIC: &[u8; 8] = b"PERAIM1\n";
const HEADER_LEN: u64 = 16;
const CHUNK: u64 = 1024 * 1024;
/// A chunk as stored: with its nonce and authentication tag.
const SEALED_CHUNK: u64 = CHUNK + NONCE_LEN as u64 + 16;

pub fn sealed_name(name: &str) -> String {
    format!("{name}{SUFFIX}")
}

/// The name pages know a stored file by, sealed or not.
pub fn plain_name(file_name: &str) -> &str {
    file_name.strip_suffix(SUFFIX).unwrap_or(file_name)
}

fn place(name: &str, total: u64, index: u64) -> String {
    format!("media:{name}:{total}:{index}")
}

fn vault_error(error: crate::db::Error) -> io::Error {
    io::Error::other(error.to_string())
}

/// Encrypts and decrypts files so that each matches the pages that use it.
/// Does nothing while the vault is locked: it runs again on unlocking.
pub fn sync(conn: &Connection, dir: &Path, vault: &Vault) -> io::Result<()> {
    if !vault.is_open() {
        return Ok(());
    }
    let (open, private) = media::names_by_privacy(conn).map_err(io::Error::other)?;
    for name in private.difference(&open) {
        if dir.join(name).is_file() {
            seal_file(dir, name, vault)?;
        }
    }
    for name in &open {
        if dir.join(sealed_name(name)).is_file() {
            unseal_file(dir, name, vault)?;
        }
    }
    Ok(())
}

/// `sync`, only when the page just saved needs it: a look at each file it uses.
pub fn sync_after_save(
    conn: &Connection,
    dir: &Path,
    vault: &Vault,
    content: &str,
    sealed: bool,
) -> io::Result<()> {
    let stale = media::names_in(content).any(|name| {
        if sealed {
            dir.join(&name).is_file()
        } else {
            dir.join(sealed_name(&name)).is_file()
        }
    });
    if stale {
        sync(conn, dir, vault)
    } else {
        Ok(())
    }
}

/// Writes `target` in full before it takes its place.
fn write_whole(target: &Path, write: impl FnOnce(&mut File) -> io::Result<()>) -> io::Result<()> {
    let mut part = target.as_os_str().to_owned();
    part.push(".part");
    let part = PathBuf::from(part);
    let written = File::create(&part).and_then(|mut file| {
        write(&mut file)?;
        file.sync_all()
    });
    let result = written.and_then(|()| fs::rename(&part, target));
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result
}

fn seal_file(dir: &Path, name: &str, vault: &Vault) -> io::Result<()> {
    let source = dir.join(name);
    let target = dir.join(sealed_name(name));
    let mut input = File::open(&source)?;
    let total = input.metadata()?.len();
    write_whole(&target, |out| {
        out.write_all(MAGIC)?;
        out.write_all(&total.to_le_bytes())?;
        for index in 0..total.div_ceil(CHUNK) {
            let mut chunk = vec![0; CHUNK.min(total - index * CHUNK) as usize];
            input.read_exact(&mut chunk)?;
            out.write_all(
                &vault
                    .encrypt(&chunk, &place(name, total, index))
                    .map_err(vault_error)?,
            )?;
        }
        Ok(())
    })?;
    // The readable file only goes once the sealed one reads back the same.
    drop(input);
    let mut original = File::open(&source)?;
    let mut sealed = Sealed::open(&target, name)?;
    for index in 0..total.div_ceil(CHUNK) {
        let mut chunk = vec![0; CHUNK.min(total - index * CHUNK) as usize];
        original.read_exact(&mut chunk)?;
        if sealed.chunk(index, vault)? != chunk {
            fs::remove_file(&target)?;
            return Err(io::Error::other("a sealed file does not match"));
        }
    }
    drop(original);
    fs::remove_file(source)
}

fn unseal_file(dir: &Path, name: &str, vault: &Vault) -> io::Result<()> {
    let source = dir.join(sealed_name(name));
    let target = dir.join(name);
    if !target.is_file() {
        let mut sealed = Sealed::open(&source, name)?;
        write_whole(&target, |out| {
            for index in 0..sealed.total.div_ceil(CHUNK) {
                out.write_all(&sealed.chunk(index, vault)?)?;
            }
            Ok(())
        })?;
    }
    fs::remove_file(source)
}

struct Sealed<'a> {
    file: File,
    name: &'a str,
    total: u64,
}

impl<'a> Sealed<'a> {
    fn open(path: &Path, name: &'a str) -> io::Result<Self> {
        let mut file = File::open(path)?;
        let mut header = [0; HEADER_LEN as usize];
        file.read_exact(&mut header)?;
        let (magic, total) = header.split_at(MAGIC.len());
        if magic != MAGIC {
            return Err(io::Error::other("not a sealed file"));
        }
        let total = u64::from_le_bytes(total.try_into().unwrap_or_default());
        Ok(Self { file, name, total })
    }

    fn chunk(&mut self, index: u64, vault: &Vault) -> io::Result<Vec<u8>> {
        self.file
            .seek(SeekFrom::Start(HEADER_LEN + index * SEALED_CHUNK))?;
        let mut stored = Vec::new();
        (&mut self.file)
            .take(SEALED_CHUNK)
            .read_to_end(&mut stored)?;
        vault
            .decrypt(&stored, &place(self.name, self.total, index))
            .map(|chunk| chunk.to_vec())
            .map_err(vault_error)
    }
}

/// Like `media::read`, for a sealed file; fails while the vault is locked.
pub fn read(dir: &Path, name: &str, range: Option<&str>, vault: &Vault) -> io::Result<Served> {
    if !media::is_valid_name(name) {
        return Err(io::Error::new(
            io::ErrorKind::NotFound,
            "invalid media name",
        ));
    }
    let file_name = sealed_name(name);
    let path = dir.join(&file_name);
    if !path.is_file() {
        media::restore_removed(dir, &file_name);
    }
    let mut sealed = Sealed::open(&path, name)?;
    let total = sealed.total;
    let range = range.and_then(|r| media::parse_range(r, total));
    if total == 0 {
        return Ok(Served {
            bytes: Vec::new(),
            range: None,
        });
    }
    let (start, end) = range.unwrap_or((0, total - 1));
    let mut bytes = Vec::new();
    for index in start / CHUNK..=end / CHUNK {
        let chunk = sealed.chunk(index, vault)?;
        let first = index * CHUNK;
        let from = (start.max(first) - first) as usize;
        let to = ((end + 1 - first) as usize).min(chunk.len());
        bytes.extend_from_slice(chunk.get(from..to).unwrap_or_default());
    }
    Ok(Served {
        bytes,
        range: range.map(|(start, end)| (start, end, total)),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{open_in_memory, pages, privacy, vault};
    use std::time::Duration;

    #[test]
    fn files_follow_the_privacy_of_the_pages_that_use_them() {
        let dir = std::env::temp_dir().join(format!("perai-anota-sealed-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let mut conn = open_in_memory().unwrap();
        let vault = vault::attach(&conn).unwrap();
        vault::setup(&conn, &vault, "correct horse").unwrap();
        // Longer than two chunks, so ranges cross from one to the next.
        let bytes: Vec<u8> = (0..2 * CHUNK + 500).map(|i| (i % 251) as u8).collect();
        let url = media::save(&dir, "video.mp4", &bytes).unwrap();
        let name = media::name_from_url(&url).unwrap();
        let content = format!(r#"[{{"type":"video","props":{{"url":"{url}"}}}}]"#);
        let page = pages::create_page(&mut conn, 1, None, "Privada")
            .unwrap()
            .id;
        pages::save_page(&mut conn, page, "Privada", &content, "").unwrap();

        privacy::set_page_private(&mut conn, page, true).unwrap();
        sync(&conn, &dir, &vault).unwrap();
        assert!(!dir.join(name).exists());
        let stored = fs::read(dir.join(sealed_name(name))).unwrap();
        assert!(!stored.windows(64).any(|w| w == &bytes[..64]));
        assert!(read(&dir, name, None, &vault).unwrap().bytes == bytes);
        let part = read(&dir, name, Some("bytes=1048570-1048585"), &vault).unwrap();
        assert_eq!(part.bytes, bytes[1048570..=1048585]);
        assert_eq!(part.range, Some((1048570, 1048585, bytes.len() as u64)));

        // Still in use, although the page's text no longer tells; also in a backup.
        assert_eq!(
            media::collect_garbage(&conn, &dir, Duration::ZERO).unwrap(),
            0
        );
        let backup = dir.join("backup");
        assert_eq!(media::copy_referenced(&conn, &dir, &backup).unwrap(), 1);
        assert!(backup.join(sealed_name(name)).is_file());
        vault::lock(&conn, &vault).unwrap();
        assert!(read(&dir, name, None, &vault).is_err());
        assert_eq!(
            media::collect_garbage(&conn, &dir, Duration::ZERO).unwrap(),
            0
        );
        vault::unlock(&conn, &vault, "correct horse").unwrap();

        // An open page using it too makes it readable again.
        let open = pages::create_page(&mut conn, 1, None, "Aberta").unwrap().id;
        pages::save_page(&mut conn, open, "Aberta", &content, "").unwrap();
        sync_after_save(&conn, &dir, &vault, &content, false).unwrap();
        assert!(fs::read(dir.join(name)).unwrap() == bytes);
        assert!(!dir.join(sealed_name(name)).exists());

        // With no page left, it is deleted in either form.
        pages::delete_page(&mut conn, open).unwrap();
        sync(&conn, &dir, &vault).unwrap();
        assert!(dir.join(sealed_name(name)).is_file());
        pages::delete_page(&mut conn, page).unwrap();
        assert_eq!(
            media::collect_garbage(&conn, &dir, Duration::ZERO).unwrap(),
            1
        );
        fs::remove_dir_all(&dir).unwrap();
    }
}
