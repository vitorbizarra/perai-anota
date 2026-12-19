//! The computer listening on the local network, and announcing itself there
//! (mDNS) so phones find it. It starts when the user first pairs a phone,
//! and with the app from then on.

use std::io::Read;
use std::sync::{Arc, Mutex};

use mdns_sd::{ServiceDaemon, ServiceInfo};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use super::data::Applied;
use super::host::{Host, MAX_REQUEST_BYTES, Outcome};
use super::peers;
use super::protocol::{DEVICE_HEADER, SERVICE_TYPE};
use crate::commands::{Db, MediaDir};

/// Sent to the window when a phone paired or synced.
pub const PAIRED_EVENT: &str = "sync-paired";
const FORGOTTEN_EVENT: &str = "sync-forgotten";
pub const SYNCED_EVENT: &str = "sync-synced";

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncedPayload {
    name: String,
    applied: Applied,
}

#[derive(Default)]
pub struct Server {
    pub host: Arc<Host>,
    running: Mutex<Option<ServiceDaemon>>,
}

/// Starts listening, unless already listening.
pub fn ensure_running(app: &AppHandle) -> Result<(), String> {
    let server = app.state::<Server>();
    let mut running = server.running.lock().map_err(|_| "sync lock poisoned")?;
    if running.is_some() {
        return Ok(());
    }
    let http = tiny_http::Server::http("0.0.0.0:0").map_err(|e| e.to_string())?;
    let port = http
        .server_addr()
        .to_ip()
        .map(|a| a.port())
        .ok_or("no port")?;

    let device_id = {
        let db = app.state::<Db>();
        let conn = db.0.lock().map_err(|_| "database lock poisoned")?;
        peers::device_id(&conn).map_err(|e| e.to_string())?
    };
    let daemon = ServiceDaemon::new().map_err(|e| e.to_string())?;
    let properties = [("id", device_id.as_str()), ("name", &peers::device_name())];
    let info = ServiceInfo::new(
        SERVICE_TYPE,
        &device_id,
        &format!("{device_id}.local."),
        "",
        port,
        &properties[..],
    )
    .map_err(|e| e.to_string())?
    .enable_addr_auto();
    daemon.register(info).map_err(|e| e.to_string())?;
    *running = Some(daemon);

    let app = app.clone();
    let host = Arc::clone(&server.host);
    std::thread::spawn(move || {
        for request in http.incoming_requests() {
            serve(&app, &host, request);
        }
    });
    Ok(())
}

fn serve(app: &AppHandle, host: &Host, mut request: tiny_http::Request) {
    let respond = |request: tiny_http::Request, status: u16, body: Vec<u8>| {
        let _ = request.respond(tiny_http::Response::from_data(body).with_status_code(status));
    };
    if *request.method() != tiny_http::Method::Post {
        return respond(request, 405, Vec::new());
    }
    let device = request
        .headers()
        .iter()
        .find(|h| h.field.equiv(DEVICE_HEADER))
        .map(|h| h.value.as_str().to_string())
        .unwrap_or_default();
    let path = request.url().to_string();
    let mut body = Vec::new();
    let read = request
        .as_reader()
        .take(MAX_REQUEST_BYTES as u64 + 1)
        .read_to_end(&mut body);
    if read.is_err() || body.len() > MAX_REQUEST_BYTES {
        return respond(request, 413, Vec::new());
    }
    let db = app.state::<Db>();
    let media = app.state::<MediaDir>();
    match host.handle(&db.0, &media.0, &path, &device, &body) {
        Ok((reply, outcome)) => {
            respond(request, 200, reply);
            match outcome {
                Some(Outcome::Paired { name }) => {
                    let _ = app.emit(PAIRED_EVENT, name);
                }
                Some(Outcome::Forgotten) => {
                    let _ = app.emit(FORGOTTEN_EVENT, ());
                }
                Some(Outcome::Synced { name, applied }) => {
                    let _ = app.emit("pages-changed", ());
                    let _ = app.emit(SYNCED_EVENT, SyncedPayload { name, applied });
                }
                None => {}
            }
        }
        Err(refused) => respond(request, refused.0, refused.1.as_bytes().to_vec()),
    }
}
