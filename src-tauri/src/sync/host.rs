//! The computer's side of a sync: answering the phone's requests. Apart from
//! HTTP (`server`), so tests can drive it directly.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rusqlite::Connection;
use serde::Serialize;

use super::crypto::{self, Pairing};
use super::data::{self, Applied};
use super::peers;
use super::protocol::*;

/// How long a pairing code shown on the computer stays good.
const PAIRING_TIME: Duration = Duration::from_secs(5 * 60);
/// Wrong codes allowed before the computer stops pairing.
const PAIRING_TRIES: u8 = 5;
/// Largest request taken, as a whole media file may come in one.
pub const MAX_REQUEST_BYTES: usize = 256 * 1024 * 1024;

struct PairingSession {
    code: String,
    started: Instant,
    tries_left: u8,
    /// Keys agreed on by `/pair/start`, until `/pair/finish` proves them.
    pending: HashMap<String, (Vec<u8>, String)>,
}

/// What the computer shows while it waits for a phone to pair.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "state")]
pub enum PairingState {
    Idle,
    Waiting {
        code: String,
    },
    /// Too many wrong codes: start again for a new one.
    Locked,
    Paired {
        name: String,
    },
}

/// Something that happened while answering, for the app to show.
pub enum Outcome {
    Paired {
        name: String,
    },
    Synced {
        name: String,
        applied: Applied,
    },
    /// The phone forgot this computer, and so this computer the phone.
    Forgotten,
}

#[derive(Debug, PartialEq)]
pub struct Refused(pub u16, pub &'static str);

pub struct Host {
    pairing: Mutex<Option<PairingSession>>,
    last_pairing: Mutex<PairingState>,
}

impl Default for Host {
    fn default() -> Self {
        Host {
            pairing: Mutex::new(None),
            last_pairing: Mutex::new(PairingState::Idle),
        }
    }
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn json<T: Serialize>(value: &T) -> Vec<u8> {
    serde_json::to_vec(value).expect("serializable")
}

fn db_error(_: impl std::fmt::Display) -> Refused {
    Refused(500, "database error")
}

/// Names of the media files in `dir`.
pub fn media_files(dir: &Path) -> HashSet<String> {
    std::fs::read_dir(dir)
        .map(|entries| {
            entries
                .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
                .filter(|name| crate::media::is_valid_name(name))
                .collect()
        })
        .unwrap_or_default()
}

impl Host {
    /// Shows a new code and waits for a phone to pair with it.
    pub fn start_pairing(&self) -> String {
        let code = crypto::new_code();
        *lock(&self.pairing) = Some(PairingSession {
            code: code.clone(),
            started: Instant::now(),
            tries_left: PAIRING_TRIES,
            pending: HashMap::new(),
        });
        *lock(&self.last_pairing) = PairingState::Waiting { code: code.clone() };
        code
    }

    pub fn stop_pairing(&self) {
        *lock(&self.pairing) = None;
        *lock(&self.last_pairing) = PairingState::Idle;
    }

    pub fn pairing_state(&self) -> PairingState {
        let expired = lock(&self.pairing)
            .as_ref()
            .is_some_and(|s| s.started.elapsed() > PAIRING_TIME);
        if expired {
            self.stop_pairing();
        }
        lock(&self.last_pairing).clone()
    }

    /// Answers one request from `device` (`X-Device`).
    pub fn handle(
        &self,
        db: &Mutex<Connection>,
        media_dir: &Path,
        path: &str,
        device: &str,
        body: &[u8],
    ) -> Result<(Vec<u8>, Option<Outcome>), Refused> {
        match path {
            PAIR_START => self.pair_start(db, body).map(|reply| (reply, None)),
            PAIR_FINISH => self.pair_finish(db, device, body),
            WORKSPACES | HELLO | PUSH | MEDIA_GET | MEDIA_PUT | FORGET => {
                let key = peers::key(&lock(db), device)
                    .map_err(db_error)?
                    .ok_or(Refused(403, "not paired"))?;
                let message =
                    crypto::open(&key, path.as_bytes(), body).ok_or(Refused(403, "not sealed"))?;
                let (reply, outcome) = self.sealed(db, media_dir, path, device, &message)?;
                Ok((
                    crypto::seal(&key, reply_context(path).as_bytes(), &reply),
                    outcome,
                ))
            }
            _ => Err(Refused(404, "no such request")),
        }
    }

    fn pair_start(&self, db: &Mutex<Connection>, body: &[u8]) -> Result<Vec<u8>, Refused> {
        let request: PairStart =
            serde_json::from_slice(body).map_err(|_| Refused(400, "bad request"))?;
        let their_message = from_hex(&request.message).ok_or(Refused(400, "bad request"))?;
        let mut session = lock(&self.pairing);
        let session = session
            .as_mut()
            .filter(|s| s.started.elapsed() <= PAIRING_TIME)
            .ok_or(Refused(409, "not pairing"))?;
        let (pairing, message) = Pairing::start(&session.code);
        let key = pairing
            .finish(&their_message)
            .ok_or(Refused(400, "bad request"))?;
        session
            .pending
            .insert(request.device_id, (key, request.name));
        let device_id = peers::device_id(&lock(db)).map_err(db_error)?;
        Ok(json(&PairStart {
            device_id,
            name: peers::device_name(),
            message: to_hex(&message),
        }))
    }

    fn pair_finish(
        &self,
        db: &Mutex<Connection>,
        device: &str,
        body: &[u8],
    ) -> Result<(Vec<u8>, Option<Outcome>), Refused> {
        let mut guard = lock(&self.pairing);
        let session = guard.as_mut().ok_or(Refused(409, "not pairing"))?;
        let (key, name) = session
            .pending
            .remove(device)
            .ok_or(Refused(409, "not pairing"))?;
        if crypto::open(&key, PAIR_FINISH.as_bytes(), body).as_deref() != Some(PAIRED) {
            session.tries_left = session.tries_left.saturating_sub(1);
            if session.tries_left == 0 {
                *guard = None;
                *lock(&self.last_pairing) = PairingState::Locked;
            }
            return Err(Refused(403, "wrong code"));
        }
        peers::add(&lock(db), device, &name, &key).map_err(db_error)?;
        *guard = None;
        *lock(&self.last_pairing) = PairingState::Paired { name: name.clone() };
        let reply = crypto::seal(&key, reply_context(PAIR_FINISH).as_bytes(), PAIRED);
        Ok((reply, Some(Outcome::Paired { name })))
    }

    fn sealed(
        &self,
        db: &Mutex<Connection>,
        media_dir: &Path,
        path: &str,
        device: &str,
        message: &[u8],
    ) -> Result<(Vec<u8>, Option<Outcome>), Refused> {
        let bad = || Refused(400, "bad request");
        match path {
            WORKSPACES => Ok((json(&peers::workspaces(&lock(db)).map_err(db_error)?), None)),
            FORGET => {
                peers::remove(&lock(db), device).map_err(db_error)?;
                Ok((Vec::new(), Some(Outcome::Forgotten)))
            }
            HELLO => {
                let hello: Hello = serde_json::from_slice(message).map_err(|_| bad())?;
                let scope: HashSet<String> = hello.scope.into_iter().collect();
                let conn = lock(db);
                let mine = data::manifest(&conn, Some(&scope)).map_err(db_error)?;
                let changes =
                    data::export(&conn, &data::newer(&mine, &hello.manifest)).map_err(db_error)?;
                let wanted = data::newer(&hello.manifest, &mine).into_iter().collect();
                let media = media_files(media_dir).into_iter().collect();
                Ok((
                    json(&HelloReply {
                        name: peers::device_name(),
                        changes,
                        wanted,
                        media,
                    }),
                    None,
                ))
            }
            PUSH => {
                let push: Push = serde_json::from_slice(message).map_err(|_| bad())?;
                let mut conn = lock(db);
                let applied = data::apply(&mut conn, &push.changes).map_err(db_error)?;
                let name = peers::list(&conn)
                    .map_err(db_error)?
                    .into_iter()
                    .find(|peer| peer.device_id == device)
                    .map(|peer| peer.name)
                    .unwrap_or_default();
                peers::synced(&conn, device, &name, crate::db::versions::now_ms())
                    .map_err(db_error)?;
                Ok((
                    json(&PushReply { applied }),
                    Some(Outcome::Synced { name, applied }),
                ))
            }
            MEDIA_GET => {
                let name = std::str::from_utf8(message).map_err(|_| bad())?;
                if !crate::media::is_valid_name(name) {
                    return Err(bad());
                }
                let bytes = std::fs::read(media_dir.join(name))
                    .map_err(|_| Refused(404, "no such file"))?;
                Ok((bytes, None))
            }
            MEDIA_PUT => {
                let (name, bytes) = unpack_media(message).ok_or_else(bad)?;
                if !crate::media::is_valid_name(name) {
                    return Err(bad());
                }
                std::fs::create_dir_all(media_dir).map_err(|_| Refused(500, "cannot save"))?;
                let path = media_dir.join(name);
                if !path.exists() {
                    std::fs::write(&path, bytes).map_err(|_| Refused(500, "cannot save"))?;
                }
                Ok((Vec::new(), None))
            }
            _ => Err(Refused(404, "no such request")),
        }
    }
}
