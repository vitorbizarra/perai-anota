//! The phone's side of a sync: finding computers on the network, pairing
//! with one, and syncing with it.

use std::collections::{HashMap, HashSet};
use std::net::SocketAddr;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use mdns_sd::{ServiceDaemon, ServiceEvent};
use rusqlite::Connection;
use serde::Serialize;

use super::crypto::{self, Pairing};
use super::data::{self, Applied};
use super::host::media_files;
use super::peers;
use super::protocol::*;

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Why a pairing or a sync failed, for the app to say.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind", content = "detail")]
pub enum Failure {
    /// The computer could not be reached.
    Unreachable(String),
    /// The computer is not showing a code (or it ran out).
    NotPairing,
    WrongCode,
    /// The computer no longer knows this device: pair again.
    NotPaired,
    Other(String),
}

impl std::fmt::Display for Failure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{self:?}")
    }
}

fn other(error: impl std::fmt::Display) -> Failure {
    Failure::Other(error.to_string())
}

/// One POST to the computer: the status and the body of its answer.
#[allow(async_fn_in_trait)]
pub trait Transport {
    async fn post(
        &self,
        path: &str,
        device: &str,
        body: Vec<u8>,
    ) -> Result<(u16, Vec<u8>), Failure>;
}

pub struct Http {
    client: reqwest::Client,
    base: String,
}

impl Http {
    pub fn new(address: SocketAddr) -> Http {
        // reqwest needs a TLS provider even for plain HTTP; as for link previews.
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(120))
            .no_proxy()
            .build()
            .expect("an HTTP client");
        Http {
            client,
            base: format!("http://{address}"),
        }
    }
}

impl Transport for Http {
    async fn post(
        &self,
        path: &str,
        device: &str,
        body: Vec<u8>,
    ) -> Result<(u16, Vec<u8>), Failure> {
        let response = self
            .client
            .post(format!("{}{path}", self.base))
            .header(DEVICE_HEADER, device)
            .body(body)
            .send()
            .await
            .map_err(|e| Failure::Unreachable(e.to_string()))?;
        let status = response.status().as_u16();
        let bytes = response
            .bytes()
            .await
            .map_err(|e| Failure::Unreachable(e.to_string()))?;
        Ok((status, bytes.to_vec()))
    }
}

/// A sealed request and its opened answer.
async fn ask(
    transport: &impl Transport,
    key: &[u8],
    device: &str,
    path: &str,
    message: &[u8],
) -> Result<Vec<u8>, Failure> {
    let (status, body) = transport
        .post(path, device, crypto::seal(key, path.as_bytes(), message))
        .await?;
    match status {
        200 => crypto::open(key, reply_context(path).as_bytes(), &body).ok_or(Failure::NotPaired),
        403 => Err(Failure::NotPaired),
        status => Err(Failure::Other(format!(
            "{path}: {status} {}",
            String::from_utf8_lossy(&body)
        ))),
    }
}

/// Pairs with the computer showing `code`. Returns its device id and name.
pub async fn pair(
    db: &Mutex<Connection>,
    transport: &impl Transport,
    code: &str,
) -> Result<(String, String), Failure> {
    let device_id = peers::device_id(&lock(db)).map_err(other)?;
    let (pairing, message) = Pairing::start(code);
    let start = PairStart {
        device_id: device_id.clone(),
        name: peers::device_name(),
        message: to_hex(&message),
    };
    let (status, body) = transport
        .post(
            PAIR_START,
            &device_id,
            serde_json::to_vec(&start).map_err(other)?,
        )
        .await?;
    match status {
        200 => {}
        409 => return Err(Failure::NotPairing),
        status => return Err(Failure::Other(format!("pairing: {status}"))),
    }
    let reply: PairStart = serde_json::from_slice(&body).map_err(other)?;
    let their_message = from_hex(&reply.message).ok_or_else(|| other("bad pairing reply"))?;
    let key = pairing.finish(&their_message).ok_or(Failure::WrongCode)?;
    let sealed = crypto::seal(&key, PAIR_FINISH.as_bytes(), PAIRED);
    let (status, body) = transport.post(PAIR_FINISH, &device_id, sealed).await?;
    match status {
        200 => {}
        403 => return Err(Failure::WrongCode),
        409 => return Err(Failure::NotPairing),
        status => return Err(Failure::Other(format!("pairing: {status}"))),
    }
    if crypto::open(&key, reply_context(PAIR_FINISH).as_bytes(), &body).as_deref() != Some(PAIRED) {
        return Err(Failure::WrongCode);
    }
    peers::add(&lock(db), &reply.device_id, &reply.name, &key).map_err(other)?;
    Ok((reply.device_id, reply.name))
}

/// What a sync did, for the app to say.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub received: Applied,
    pub sent: Applied,
    pub files: usize,
}

/// Syncs with the paired computer `peer`: takes in its newer rows, sends it
/// the ones it wants, and then the media files each side lacks.
pub async fn sync(
    db: &Mutex<Connection>,
    media_dir: &Path,
    transport: &impl Transport,
    peer: &str,
) -> Result<Summary, Failure> {
    let (device_id, key, scope, manifest) = {
        let conn = lock(db);
        let key = peers::key(&conn, peer)
            .map_err(other)?
            .ok_or(Failure::NotPaired)?;
        let scope: HashSet<String> = peers::scope(&conn, peer)
            .map_err(other)?
            .into_iter()
            .filter_map(|(uid, included)| included.then_some(uid))
            .collect();
        let manifest = data::manifest(&conn, Some(&scope)).map_err(other)?;
        (
            peers::device_id(&conn).map_err(other)?,
            key,
            scope,
            manifest,
        )
    };
    let hello = Hello {
        name: peers::device_name(),
        scope: scope.iter().cloned().collect(),
        manifest,
    };
    let reply = ask(
        transport,
        &key,
        &device_id,
        HELLO,
        &serde_json::to_vec(&hello).map_err(other)?,
    )
    .await?;
    let reply: HelloReply = serde_json::from_slice(&reply).map_err(other)?;

    let mut summary = Summary::default();
    let changes = {
        let mut conn = lock(db);
        summary.received = data::apply(&mut conn, &reply.changes).map_err(other)?;
        let wanted: HashSet<String> = reply.wanted.into_iter().collect();
        data::export(&conn, &wanted).map_err(other)?
    };
    // Sent even when empty, as it tells the computer the sync took place.
    let push = serde_json::to_vec(&Push { changes }).map_err(other)?;
    let answer = ask(transport, &key, &device_id, PUSH, &push).await?;
    let answer: PushReply = serde_json::from_slice(&answer).map_err(other)?;
    summary.sent = answer.applied;

    // Media: what the pages here use and the computer lacks goes there, and
    // what they use and this device lacks comes from there.
    let referenced = referenced_in(&lock(db), &scope).map_err(other)?;
    let here = media_files(media_dir);
    let there: HashSet<String> = reply.media.into_iter().collect();
    for name in referenced
        .iter()
        .filter(|name| here.contains(*name) && !there.contains(*name))
    {
        let Ok(bytes) = std::fs::read(media_dir.join(name)) else {
            continue;
        };
        ask(
            transport,
            &key,
            &device_id,
            MEDIA_PUT,
            &pack_media(name, &bytes),
        )
        .await?;
        summary.files += 1;
    }
    for name in referenced
        .iter()
        .filter(|name| !here.contains(*name) && there.contains(*name))
    {
        let bytes = ask(transport, &key, &device_id, MEDIA_GET, name.as_bytes()).await?;
        std::fs::create_dir_all(media_dir).map_err(other)?;
        std::fs::write(media_dir.join(name), bytes).map_err(other)?;
        summary.files += 1;
    }

    peers::synced(&lock(db), peer, &reply.name, crate::db::versions::now_ms()).map_err(other)?;
    Ok(summary)
}

/// Tells the computer `peer` this device forgets it, so it forgets this one.
pub async fn forget(
    db: &Mutex<Connection>,
    transport: &impl Transport,
    peer: &str,
) -> Result<(), Failure> {
    let (device_id, key) = {
        let conn = lock(db);
        let key = peers::key(&conn, peer)
            .map_err(other)?
            .ok_or(Failure::NotPaired)?;
        (peers::device_id(&conn).map_err(other)?, key)
    };
    ask(transport, &key, &device_id, FORGET, b"")
        .await
        .map(|_| ())
}

/// Media files the pages and workspaces of the workspaces in `scope` use.
fn referenced_in(conn: &Connection, scope: &HashSet<String>) -> rusqlite::Result<HashSet<String>> {
    let mut stmt = conn.prepare(
        "SELECT w.uid, p.content FROM pages AS p JOIN workspaces AS w ON w.id = p.workspace_id
         UNION ALL SELECT w.uid, p.icon FROM pages AS p JOIN workspaces AS w ON w.id = p.workspace_id
             WHERE p.icon IS NOT NULL
         UNION ALL SELECT w.uid, p.cover FROM pages AS p JOIN workspaces AS w ON w.id = p.workspace_id
             WHERE p.cover IS NOT NULL
         UNION ALL SELECT uid, icon FROM workspaces WHERE icon IS NOT NULL",
    )?;
    let mut names = HashSet::new();
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;
    for row in rows {
        let (workspace, text) = row?;
        if scope.contains(&workspace) {
            names.extend(crate::media::names_in(&text));
        }
    }
    Ok(names)
}

/// Where a workspace in the list of what to sync is.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Place {
    Both,
    Computer,
    Phone,
}

/// A workspace in the list of what to sync with a computer.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    /// Its id here, or on the computer when it is only there: what picks
    /// its default color on the device that shows it.
    pub id: i64,
    /// Its uid on each side; two when each side made one of the same name
    /// before they ever synced, which the first sync makes one.
    pub uids: Vec<String>,
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub place: Place,
    /// Chosen to sync or not; `None` for a workspace never asked about.
    pub included: Option<bool>,
}

/// The workspaces on this device and on the computer `peer`, each once,
/// with whether it was chosen to sync.
pub async fn choices(
    db: &Mutex<Connection>,
    transport: &impl Transport,
    peer: &str,
) -> Result<Vec<Choice>, Failure> {
    let (device_id, key, local, scope) = {
        let conn = lock(db);
        let key = peers::key(&conn, peer)
            .map_err(other)?
            .ok_or(Failure::NotPaired)?;
        let local = peers::workspaces(&conn).map_err(other)?;
        (
            peers::device_id(&conn).map_err(other)?,
            key,
            local,
            peers::scope(&conn, peer).map_err(other)?,
        )
    };
    let remote = ask(transport, &key, &device_id, WORKSPACES, b"").await?;
    let remote: Vec<peers::WorkspaceInfo> = serde_json::from_slice(&remote).map_err(other)?;

    let same_name = |a: &str, b: &str| a.trim().to_lowercase() == b.trim().to_lowercase();
    let mut list: Vec<Choice> = local
        .into_iter()
        .map(|w| Choice {
            id: w.id,
            uids: vec![w.uid],
            name: w.name,
            icon: w.icon,
            color: w.color,
            place: Place::Phone,
            included: None,
        })
        .collect();
    for w in remote {
        let matched = list.iter().position(|c| c.uids[0] == w.uid).or_else(|| {
            list.iter()
                .position(|c| c.place == Place::Phone && same_name(&c.name, &w.name))
        });
        match matched {
            Some(i) => {
                let choice = &mut list[i];
                choice.place = Place::Both;
                if choice.uids[0] != w.uid {
                    choice.uids.push(w.uid);
                }
            }
            None => list.push(Choice {
                id: w.id,
                uids: vec![w.uid],
                name: w.name,
                icon: w.icon,
                color: w.color,
                place: Place::Computer,
                included: None,
            }),
        }
    }
    for choice in &mut list {
        choice.included = choice.uids.iter().find_map(|uid| scope.get(uid).copied());
    }
    Ok(list)
}

/// A computer found on the network.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Nearby {
    pub device_id: String,
    pub name: String,
    /// Every address it announced: a computer may have several networks,
    /// such as a virtual one, that the phone cannot reach.
    #[serde(skip)]
    pub addresses: Vec<SocketAddr>,
}

/// Looks for computers on the network for as long as it lives.
pub struct Discovery {
    daemon: ServiceDaemon,
    found: Arc<Mutex<HashMap<String, Nearby>>>,
}

impl Discovery {
    pub fn start() -> Result<Discovery, String> {
        let daemon = ServiceDaemon::new().map_err(|e| e.to_string())?;
        let events = daemon.browse(SERVICE_TYPE).map_err(|e| e.to_string())?;
        let found: Arc<Mutex<HashMap<String, Nearby>>> = Arc::default();
        let sink = Arc::clone(&found);
        std::thread::spawn(move || {
            while let Ok(event) = events.recv() {
                match event {
                    ServiceEvent::ServiceResolved(service) => {
                        let Some(device_id) =
                            service.get_property_val_str("id").map(str::to_string)
                        else {
                            continue;
                        };
                        let addresses: Vec<SocketAddr> = service
                            .get_addresses_v4()
                            .into_iter()
                            .map(|ip| SocketAddr::from((ip, service.port)))
                            .collect();
                        if addresses.is_empty() {
                            continue;
                        }
                        let name = service
                            .get_property_val_str("name")
                            .unwrap_or("")
                            .to_string();
                        lock(&sink).insert(
                            device_id.clone(),
                            Nearby {
                                device_id,
                                name,
                                addresses,
                            },
                        );
                    }
                    ServiceEvent::ServiceRemoved(_, fullname) => {
                        lock(&sink).retain(|id, _| !fullname.starts_with(id.as_str()));
                    }
                    ServiceEvent::SearchStopped(_) => break,
                    _ => {}
                }
            }
        });
        Ok(Discovery { daemon, found })
    }

    pub fn nearby(&self) -> Vec<Nearby> {
        let mut list: Vec<Nearby> = lock(&self.found).values().cloned().collect();
        list.sort_by(|a, b| a.name.cmp(&b.name));
        list
    }

    /// The first of the computer's addresses that answers.
    pub fn address(&self, device_id: &str) -> Option<SocketAddr> {
        let addresses = lock(&self.found).get(device_id)?.addresses.clone();
        addresses.into_iter().find(|address| {
            std::net::TcpStream::connect_timeout(address, Duration::from_millis(1500)).is_ok()
        })
    }
}

impl Drop for Discovery {
    fn drop(&mut self) {
        let _ = self.daemon.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{open_in_memory, pages};
    use crate::sync::host::Host;

    /// Requests go straight to a `Host` with its own database.
    struct Direct<'a> {
        host: &'a Host,
        db: &'a Mutex<Connection>,
        media: &'a Path,
    }

    impl Transport for Direct<'_> {
        async fn post(
            &self,
            path: &str,
            device: &str,
            body: Vec<u8>,
        ) -> Result<(u16, Vec<u8>), Failure> {
            Ok(
                match self.host.handle(self.db, self.media, path, device, &body) {
                    Ok((reply, _)) => (200, reply),
                    Err(refused) => (refused.0, refused.1.as_bytes().to_vec()),
                },
            )
        }
    }

    fn block_on<F: std::future::Future>(future: F) -> F::Output {
        tauri::async_runtime::block_on(future)
    }

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("perai-sync-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_phone_pairs_with_the_code_and_syncs_pages_and_files() {
        let host = Host::default();
        let computer = Mutex::new(open_in_memory().unwrap());
        let phone = Mutex::new(open_in_memory().unwrap());
        let (computer_media, phone_media) = (temp_dir("computer"), temp_dir("phone"));
        let link = Direct {
            host: &host,
            db: &computer,
            media: &computer_media,
        };

        // Not pairing yet, then a wrong code, then the right one.
        assert_eq!(
            block_on(pair(&phone, &link, "000000")),
            Err(Failure::NotPairing)
        );
        let code = host.start_pairing();
        let wrong = if code == "111111" { "222222" } else { "111111" };
        assert_eq!(
            block_on(pair(&phone, &link, wrong)),
            Err(Failure::WrongCode)
        );
        let (computer_id, _) = block_on(pair(&phone, &link, &code)).unwrap();
        assert!(matches!(
            host.pairing_state(),
            crate::sync::host::PairingState::Paired { .. }
        ));

        // A page with an image on the computer, a page on the phone.
        let image = "a1b2c3.png";
        std::fs::write(computer_media.join(image), b"png").unwrap();
        {
            let mut conn = lock(&computer);
            let page = pages::create_page(&mut conn, 1, None, "On the computer").unwrap();
            let content = format!(
                r#"[{{"id":"i","type":"image","props":{{"url":"perai-media://{image}"}}}}]"#
            );
            pages::save_page(&mut conn, page.id, "On the computer", &content, "").unwrap();
        }
        pages::create_page(&mut lock(&phone), 1, None, "On the phone").unwrap();

        // Nothing chosen yet: nothing syncs. Then both first workspaces,
        // which the list shows as one.
        let summary = block_on(sync(&phone, &phone_media, &link, &computer_id)).unwrap();
        assert_eq!(summary, Summary::default());
        let list = block_on(choices(&phone, &link, &computer_id)).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(
            (list[0].place, list[0].uids.len(), list[0].included),
            (Place::Both, 2, None)
        );
        let all: Vec<(String, bool)> = list[0].uids.iter().map(|uid| (uid.clone(), true)).collect();
        peers::set_scope(&lock(&phone), &computer_id, &all).unwrap();

        let summary = block_on(sync(&phone, &phone_media, &link, &computer_id)).unwrap();

        assert_eq!(summary.received.pages, 1);
        assert_eq!(summary.sent.pages, 1);
        assert_eq!(summary.files, 1);
        assert_eq!(std::fs::read(phone_media.join(image)).unwrap(), b"png");
        let count = |db: &Mutex<Connection>| -> i64 {
            lock(db)
                .query_row("SELECT count(*) FROM pages", [], |r| r.get(0))
                .unwrap()
        };
        assert_eq!(count(&computer), 2);
        assert_eq!(count(&phone), 2);

        // After the first sync the list still shows one workspace, chosen.
        let list = block_on(choices(&phone, &link, &computer_id)).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].included, Some(true));

        // Forgetting the computer on the phone forgets the phone on the computer.
        block_on(forget(&phone, &link, &computer_id)).unwrap();
        assert!(peers::list(&lock(&computer)).unwrap().is_empty());

        // A device the computer does not know is turned away.
        let stranger = Mutex::new(open_in_memory().unwrap());
        lock(&stranger)
            .execute(
                "INSERT INTO sync_peers (device_id, name, key) VALUES (?1, 'x', zeroblob(32))",
                [&computer_id],
            )
            .unwrap();
        assert_eq!(
            block_on(sync(&stranger, &phone_media, &link, &computer_id)),
            Err(Failure::NotPaired)
        );
    }
}
