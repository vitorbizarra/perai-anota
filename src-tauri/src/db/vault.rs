//! The vault: the key private pages, workspaces and secret fields are encrypted
//! with, and the password that opens it.
//!
//! The data key is random. The database only holds it encrypted, with a key
//! Argon2id derives from the password (and, with Windows Hello on, once more
//! with one derived from Hello's signature), so changing the password does not
//! encrypt everything again. There is no way in without one of them.
//!
//! Text is encrypted by two SQL functions, so the queries of the other modules
//! say what is private where they read and write it:
//!
//! - `protect(sealed, text, place)`: `text` as stored, encrypted when `sealed`;
//!   fails with `Error::Locked` while the vault is locked.
//! - `reveal(sealed, stored, place)`: the text back; NULL while it is locked.
//!
//! `place` (e.g. `page:7:title`) is authenticated with the text, so encrypted
//! text moved to another row or column does not open. A connection has the
//! functions from the start, locked; only the app's own is ever unlocked. The
//! MCP server is another process, never has the key and so cannot read any of it.

use std::fmt;
use std::sync::{Arc, Mutex, MutexGuard};

use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine;
use base64::engine::general_purpose::STANDARD_NO_PAD as BASE64;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rusqlite::functions::{Context, FunctionFlags};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use zeroize::{Zeroize, Zeroizing};

use super::{Error, Result, privacy};

const KEY_LEN: usize = 32;
const SALT_LEN: usize = 16;
pub(crate) const NONCE_LEN: usize = 24;
/// Starts encrypted text, so a value can be told from plain text (secret fields).
const PREFIX: &str = "perai1:";
/// Argon2id's cost: 64 MiB and 3 passes, a fraction of a second here and
/// expensive for someone trying many passwords.
const MEMORY_KIB: u32 = 64 * 1024;
const PASSES: u32 = 3;
/// Shortest password accepted, in characters.
pub const MIN_PASSWORD_CHARS: usize = 8;
/// Longest wait before locking, in minutes; 0 waits for the app to close.
const MAX_LOCK_MINUTES: i64 = 24 * 60;

/// What the functions fail with while locked; `Error` turns it into `Error::Locked`.
pub(crate) const LOCKED_MESSAGE: &str = "perai-anota: vault locked";

/// What the wrapped keys are bound to.
const PASSWORD_PLACE: &str = "vault:password";
const HELLO_PLACE: &str = "vault:hello";
/// Secret fields can be copied between pages, so they are bound only to what they are.
const SECRET_PLACE: &str = "secret";

type Key = Zeroizing<[u8; KEY_LEN]>;

/// A connection's data key while unlocked. Cheap to clone: clones share it.
#[derive(Clone, Default)]
pub struct Vault(Arc<Mutex<Option<Key>>>);

impl fmt::Debug for Vault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Vault")
    }
}

impl Vault {
    fn key(&self) -> MutexGuard<'_, Option<Key>> {
        // The key is replaced whole, so a panic elsewhere cannot leave it half written.
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn is_open(&self) -> bool {
        self.key().is_some()
    }

    /// Encrypts bytes, as the nonce followed by the ciphertext.
    pub(crate) fn encrypt(&self, plain: &[u8], place: &str) -> Result<Vec<u8>> {
        let key = self.key();
        encrypt(key.as_ref().ok_or(Error::Locked)?, plain, place)
    }

    /// The bytes `encrypt` was given; fails if they or `place` differ.
    pub(crate) fn decrypt(&self, sealed: &[u8], place: &str) -> Result<Zeroizing<Vec<u8>>> {
        let key = self.key();
        decrypt(key.as_ref().ok_or(Error::Locked)?, sealed, place).ok_or(Error::Undecryptable)
    }

    fn encrypt_text(&self, text: &str, place: &str) -> Result<String> {
        Ok(format!(
            "{PREFIX}{}",
            BASE64.encode(self.encrypt(text.as_bytes(), place)?)
        ))
    }

    fn decrypt_text(&self, stored: &str, place: &str) -> Result<String> {
        if !self.is_open() {
            return Err(Error::Locked);
        }
        let sealed = sealed_bytes(stored).ok_or(Error::Undecryptable)?;
        let plain = self.decrypt(&sealed, place)?;
        std::str::from_utf8(&plain)
            .map(str::to_string)
            .map_err(|_| Error::Undecryptable)
    }

    /// Encrypts the value of a secret field.
    pub fn seal_secret(&self, value: &str) -> Result<String> {
        self.encrypt_text(value, SECRET_PLACE)
    }

    /// The value of a secret field.
    pub fn reveal_secret(&self, stored: &str) -> Result<String> {
        self.decrypt_text(stored.trim(), SECRET_PLACE)
    }
}

fn sealed_bytes(stored: &str) -> Option<Vec<u8>> {
    BASE64
        .decode(stored.strip_prefix(PREFIX)?)
        .ok()
        .filter(|bytes| bytes.len() > NONCE_LEN)
}

/// Whether `text` is encrypted text, such as a secret field's value.
pub fn is_sealed_text(text: &str) -> bool {
    sealed_bytes(text).is_some()
}

pub(crate) fn random<const N: usize>() -> Result<[u8; N]> {
    let mut bytes = [0; N];
    getrandom::fill(&mut bytes).map_err(|e| Error::Io(std::io::Error::other(e.to_string())))?;
    Ok(bytes)
}

fn cipher(key: &Key) -> XChaCha20Poly1305 {
    XChaCha20Poly1305::new((&**key).into())
}

fn encrypt(key: &Key, plain: &[u8], place: &str) -> Result<Vec<u8>> {
    // 24 random bytes never repeat in practice, however much is written.
    let nonce: [u8; NONCE_LEN] = random()?;
    let payload = Payload {
        msg: plain,
        aad: place.as_bytes(),
    };
    let ciphertext = cipher(key)
        .encrypt(&XNonce::from(nonce), payload)
        .map_err(|_| Error::Undecryptable)?;
    let mut sealed = nonce.to_vec();
    sealed.extend(ciphertext);
    Ok(sealed)
}

fn decrypt(key: &Key, sealed: &[u8], place: &str) -> Option<Zeroizing<Vec<u8>>> {
    let (nonce, ciphertext) = sealed.split_first_chunk::<NONCE_LEN>()?;
    let payload = Payload {
        msg: ciphertext,
        aad: place.as_bytes(),
    };
    cipher(key)
        .decrypt(&XNonce::from(*nonce), payload)
        .ok()
        .map(Zeroizing::new)
}

/// The key Argon2id derives from a password (or Windows Hello's signature).
fn derive(secret: &[u8], salt: &[u8], memory_kib: u32, passes: u32) -> Result<Key> {
    let params =
        Params::new(memory_kib, passes, 1, Some(KEY_LEN)).map_err(|_| Error::Undecryptable)?;
    let mut key = Key::default();
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(secret, salt, &mut *key)
        .map_err(|_| Error::Undecryptable)?;
    Ok(key)
}

// --- SQL functions ---------------------------------------------------------------

fn function_error(error: Error) -> rusqlite::Error {
    let message = match error {
        Error::Locked => LOCKED_MESSAGE.to_string(),
        other => other.to_string(),
    };
    rusqlite::Error::UserFunctionError(message.into())
}

/// Gives a connection the functions above and returns the vault they use,
/// locked. The index private pages are searched with lives here too: in
/// memory only, filled while unlocked.
pub fn attach(conn: &Connection) -> Result<Vault> {
    let vault = Vault::default();
    let flags = FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DIRECTONLY;

    let handle = vault.clone();
    conn.create_scalar_function("protect", 3, flags, move |ctx: &mut Context<'_>| {
        let text: Option<String> = ctx.get(1)?;
        match text {
            Some(text) if ctx.get::<bool>(0)? => handle
                .encrypt_text(&text, &ctx.get::<String>(2)?)
                .map(Some)
                .map_err(function_error),
            text => Ok(text),
        }
    })?;

    let handle = vault.clone();
    conn.create_scalar_function("reveal", 3, flags, move |ctx: &mut Context<'_>| {
        let text: Option<String> = ctx.get(1)?;
        match text {
            Some(stored) if ctx.get::<bool>(0)? => {
                match handle.decrypt_text(&stored, &ctx.get::<String>(2)?) {
                    Ok(text) => Ok(Some(text)),
                    Err(Error::Locked) => Ok(None),
                    Err(e) => Err(function_error(e)),
                }
            }
            text => Ok(text),
        }
    })?;

    let handle = vault.clone();
    conn.create_scalar_function("vault_open", 0, flags, move |_: &mut Context<'_>| {
        Ok(handle.is_open())
    })?;

    // Temporary tables stay in memory: the index holds the text in the open.
    conn.pragma_update(None, "temp_store", "MEMORY")?;
    reset_private_index(conn)?;
    Ok(vault)
}

fn reset_private_index(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "DROP TABLE IF EXISTS temp.private_fts;
         CREATE VIRTUAL TABLE temp.private_fts USING fts5 (
             title,
             body,
             tokenize = 'unicode61 remove_diacritics 2'
         );",
    )?;
    Ok(())
}

/// Whether the connection's vault is unlocked.
pub fn is_open(conn: &Connection) -> Result<bool> {
    Ok(conn.query_row("SELECT vault_open()", [], |row| row.get(0))?)
}

/// Fails with `Error::Locked` unless the connection's vault is unlocked.
pub(crate) fn require_open(conn: &Connection) -> Result<()> {
    if is_open(conn)? {
        Ok(())
    } else {
        Err(Error::Locked)
    }
}

// --- Setting up, locking and unlocking ----------------------------------------------

/// What the app shows about the vault.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    /// Whether a password was set.
    pub configured: bool,
    pub unlocked: bool,
    /// Whether Windows Hello opens it too.
    pub hello: bool,
    /// Minutes without use before it locks; 0 for only when the app closes.
    pub lock_minutes: i64,
}

pub fn status(conn: &Connection) -> Result<VaultStatus> {
    let stored: Option<(bool, i64)> = conn
        .query_row(
            "SELECT hello_key IS NOT NULL, lock_minutes FROM vault",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    Ok(VaultStatus {
        configured: stored.is_some(),
        unlocked: is_open(conn)?,
        hello: stored.is_some_and(|(hello, _)| hello),
        lock_minutes: stored.map_or(10, |(_, minutes)| minutes),
    })
}

fn check_password(password: &str) -> Result<()> {
    if password.chars().count() < MIN_PASSWORD_CHARS {
        return Err(Error::WeakPassword);
    }
    Ok(())
}

/// Creates the vault with its password, and leaves it unlocked.
pub fn setup(conn: &Connection, vault: &Vault, password: &str) -> Result<()> {
    check_password(password)?;
    if status(conn)?.configured {
        return Err(Error::VaultExists);
    }
    let key: Key = Zeroizing::new(random()?);
    let salt: [u8; SALT_LEN] = random()?;
    let password_key = derive(password.as_bytes(), &salt, MEMORY_KIB, PASSES)?;
    conn.execute(
        "INSERT INTO vault (id, salt, memory_kib, passes, wrapped_key) VALUES (1, ?1, ?2, ?3, ?4)",
        params![
            salt,
            MEMORY_KIB,
            PASSES,
            encrypt(&password_key, &*key, PASSWORD_PLACE)?
        ],
    )?;
    open_with(conn, vault, key)
}

/// The data key, opened with the password.
fn key_from_password(conn: &Connection, password: &str) -> Result<Key> {
    let (salt, memory_kib, passes, wrapped): (Vec<u8>, u32, u32, Vec<u8>) = conn
        .query_row(
            "SELECT salt, memory_kib, passes, wrapped_key FROM vault",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .optional()?
        .ok_or(Error::NoVault)?;
    let password_key = derive(password.as_bytes(), &salt, memory_kib, passes)?;
    unwrap(&password_key, &wrapped, PASSWORD_PLACE).ok_or(Error::WrongPassword)
}

fn unwrap(wrapping: &Key, wrapped: &[u8], place: &str) -> Option<Key> {
    let plain = decrypt(wrapping, wrapped, place)?;
    let mut key = Key::default();
    if plain.len() != KEY_LEN {
        return None;
    }
    key.copy_from_slice(&plain);
    Some(key)
}

fn open_with(conn: &Connection, vault: &Vault, key: Key) -> Result<()> {
    *vault.key() = Some(key);
    if let Err(e) = privacy::fill_private_index(conn) {
        lock(conn, vault)?;
        return Err(e);
    }
    Ok(())
}

pub fn unlock(conn: &Connection, vault: &Vault, password: &str) -> Result<()> {
    let key = key_from_password(conn, password)?;
    open_with(conn, vault, key)
}

/// Forgets the key (wiped from memory) and the private pages' index.
pub fn lock(conn: &Connection, vault: &Vault) -> Result<()> {
    if let Some(mut key) = vault.key().take() {
        key.zeroize();
    }
    reset_private_index(conn)
}

/// Fails unless `password` is the vault's.
pub fn verify(conn: &Connection, password: &str) -> Result<()> {
    key_from_password(conn, password).map(|_| ())
}

/// Changes the password. What is encrypted stays as it is: only the key is
/// encrypted again.
pub fn change_password(conn: &Connection, current: &str, new: &str) -> Result<()> {
    check_password(new)?;
    let key = key_from_password(conn, current)?;
    let salt: [u8; SALT_LEN] = random()?;
    let password_key = derive(new.as_bytes(), &salt, MEMORY_KIB, PASSES)?;
    conn.execute(
        "UPDATE vault SET salt = ?1, memory_kib = ?2, passes = ?3, wrapped_key = ?4",
        params![
            salt,
            MEMORY_KIB,
            PASSES,
            encrypt(&password_key, &*key, PASSWORD_PLACE)?
        ],
    )?;
    Ok(())
}

pub fn set_lock_minutes(conn: &Connection, minutes: i64) -> Result<()> {
    conn.execute(
        "UPDATE vault SET lock_minutes = ?1",
        [minutes.clamp(0, MAX_LOCK_MINUTES)],
    )?;
    Ok(())
}

// --- Windows Hello ------------------------------------------------------------------

/// Lets `signature`, which only Windows Hello can make again, open the vault.
/// Needs the password: an unlocked app left alone is not enough to add a way in.
pub fn enroll_hello(
    conn: &Connection,
    password: &str,
    salt: &[u8],
    signature: &[u8],
) -> Result<()> {
    let key = key_from_password(conn, password)?;
    let hello_key = derive(signature, salt, MEMORY_KIB, PASSES)?;
    conn.execute(
        "UPDATE vault SET hello_salt = ?1, hello_key = ?2",
        params![salt, encrypt(&hello_key, &*key, HELLO_PLACE)?],
    )?;
    Ok(())
}

/// What Windows Hello signs to open the vault; `None` while it is off.
pub fn hello_salt(conn: &Connection) -> Result<Option<Vec<u8>>> {
    Ok(conn
        .query_row("SELECT hello_salt FROM vault", [], |row| row.get(0))
        .optional()?
        .flatten())
}

pub fn unlock_with_hello(conn: &Connection, vault: &Vault, signature: &[u8]) -> Result<()> {
    let (salt, wrapped): (Vec<u8>, Vec<u8>) = conn
        .query_row(
            "SELECT hello_salt, hello_key FROM vault WHERE hello_key IS NOT NULL",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?
        .ok_or(Error::HelloUnavailable)?;
    let hello_key = derive(signature, &salt, MEMORY_KIB, PASSES)?;
    let key = unwrap(&hello_key, &wrapped, HELLO_PLACE).ok_or(Error::HelloUnavailable)?;
    open_with(conn, vault, key)
}

pub fn remove_hello(conn: &Connection) -> Result<()> {
    conn.execute("UPDATE vault SET hello_salt = NULL, hello_key = NULL", [])?;
    Ok(())
}

// --- Text left behind ---------------------------------------------------------------

/// Notes that text just encrypted may still be in the file's free space.
pub(crate) fn mark_for_scrub(conn: &Connection) -> Result<()> {
    conn.execute("UPDATE vault SET scrub_pending = 1", [])?;
    Ok(())
}

/// Rewrites the database file without the readable text left in its free
/// space, the search index and the write-ahead log after pages became private.
/// Does nothing when there is none; tried again later when it fails, such as
/// while another process is using the database.
pub fn scrub(conn: &Connection) -> Result<()> {
    let pending: bool = conn
        .query_row("SELECT scrub_pending FROM vault", [], |row| row.get(0))
        .optional()?
        .unwrap_or(false);
    if !pending {
        return Ok(());
    }
    // The index keeps deleted words until its parts are merged.
    conn.execute("INSERT INTO pages_fts (pages_fts) VALUES ('optimize')", [])?;
    conn.execute_batch("VACUUM")?;
    let busy: bool = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |row| row.get(0))?;
    if !busy {
        conn.execute("UPDATE vault SET scrub_pending = 0", [])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_in_memory;

    const PASSWORD: &str = "correct horse";

    fn new_vault() -> (Connection, Vault) {
        let conn = open_in_memory().unwrap();
        let vault = attach(&conn).unwrap();
        setup(&conn, &vault, PASSWORD).unwrap();
        (conn, vault)
    }

    #[test]
    fn setup_unlocks_and_the_password_opens_it_again() {
        let (conn, vault) = new_vault();
        assert!(status(&conn).unwrap().unlocked);
        let secret = vault.seal_secret("sk-123").unwrap();
        assert!(is_sealed_text(&secret) && !secret.contains("sk-123"));

        lock(&conn, &vault).unwrap();
        assert!(matches!(vault.reveal_secret(&secret), Err(Error::Locked)));
        assert!(matches!(vault.seal_secret("x"), Err(Error::Locked)));
        assert!(matches!(
            unlock(&conn, &vault, "wrong password"),
            Err(Error::WrongPassword)
        ));
        assert!(!vault.is_open());

        unlock(&conn, &vault, PASSWORD).unwrap();
        assert_eq!(vault.reveal_secret(&secret).unwrap(), "sk-123");
    }

    #[test]
    fn setup_refuses_short_passwords_and_a_second_vault() {
        let conn = open_in_memory().unwrap();
        let vault = attach(&conn).unwrap();
        assert!(matches!(
            setup(&conn, &vault, "1234567"),
            Err(Error::WeakPassword)
        ));
        assert!(matches!(
            unlock(&conn, &vault, PASSWORD),
            Err(Error::NoVault)
        ));
        setup(&conn, &vault, PASSWORD).unwrap();
        assert!(matches!(
            setup(&conn, &vault, "another password"),
            Err(Error::VaultExists)
        ));
    }

    #[test]
    fn changing_the_password_keeps_what_was_encrypted() {
        let (conn, vault) = new_vault();
        let secret = vault.seal_secret("token").unwrap();
        assert!(matches!(
            change_password(&conn, "wrong password", "new password"),
            Err(Error::WrongPassword)
        ));
        change_password(&conn, PASSWORD, "new password").unwrap();
        lock(&conn, &vault).unwrap();
        assert!(matches!(
            unlock(&conn, &vault, PASSWORD),
            Err(Error::WrongPassword)
        ));
        unlock(&conn, &vault, "new password").unwrap();
        assert_eq!(vault.reveal_secret(&secret).unwrap(), "token");
    }

    #[test]
    fn hello_opens_the_vault_until_it_is_removed() {
        let (conn, vault) = new_vault();
        assert_eq!(hello_salt(&conn).unwrap(), None);
        assert!(matches!(
            enroll_hello(&conn, "wrong password", &[7; 16], b"signature"),
            Err(Error::WrongPassword)
        ));
        enroll_hello(&conn, PASSWORD, &[7; 16], b"signature").unwrap();
        lock(&conn, &vault).unwrap();
        assert!(matches!(
            unlock_with_hello(&conn, &vault, b"another"),
            Err(Error::HelloUnavailable)
        ));
        unlock_with_hello(&conn, &vault, b"signature").unwrap();
        assert!(vault.is_open());

        remove_hello(&conn).unwrap();
        lock(&conn, &vault).unwrap();
        assert!(matches!(
            unlock_with_hello(&conn, &vault, b"signature"),
            Err(Error::HelloUnavailable)
        ));
    }

    #[test]
    fn sql_functions_bind_text_to_its_place() {
        let (conn, vault) = new_vault();
        let one = |sql: &str| conn.query_row(sql, [], |row| row.get::<_, Option<String>>(0));
        assert_eq!(
            one("SELECT protect(0, 'open', 'a')").unwrap().unwrap(),
            "open"
        );
        assert_eq!(
            one("SELECT reveal(1, protect(1, 'hidden', 'a'), 'a')")
                .unwrap()
                .unwrap(),
            "hidden"
        );
        // Moved to another row, or tampered with: refused.
        assert!(one("SELECT reveal(1, protect(1, 'hidden', 'a'), 'b')").is_err());
        assert!(one("SELECT reveal(1, 'not encrypted', 'a')").is_err());

        lock(&conn, &vault).unwrap();
        assert_eq!(one("SELECT reveal(1, 'perai1:x', 'a')").unwrap(), None);
        let error = Error::from(one("SELECT protect(1, 'x', 'a')").unwrap_err());
        assert!(matches!(error, Error::Locked));
    }
}
