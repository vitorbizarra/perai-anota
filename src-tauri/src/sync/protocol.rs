//! The messages of a sync, as JSON over HTTP on the local network.
//!
//! The computer listens; the phone finds it (mDNS) and asks. Every request
//! is a POST naming the asking device in `X-Device`:
//!
//! - `/pair/start`, in the clear: each side's SPAKE2 message, and its name.
//! - `/pair/finish`: the word `paired`, sealed with the new key, which
//!   proves the code was right; the computer answers the same way.
//! - `/workspaces`: the computer's workspaces, to choose which sync.
//! - `/hello`: the workspaces chosen and the phone's manifest of them; the
//!   answer has the computer's newer rows of those workspaces, the uids it
//!   wants, and the media files it has.
//! - `/push`: the rows the computer wanted.
//! - `/media/get` and `/media/put`: one media file each.
//! - `/forget`: the phone forgot the computer, which forgets it back.
//!
//! All but `/pair/start` travel sealed with the pair's key, bound to the
//! path, and their answers to the path with `/reply`.

use serde::{Deserialize, Serialize};

use super::data::{Applied, Changes, Manifest};

/// What the computer announces itself as on the network.
pub const SERVICE_TYPE: &str = "_perai-anota._tcp.local.";
pub const DEVICE_HEADER: &str = "X-Device";

pub const PAIR_START: &str = "/pair/start";
pub const PAIR_FINISH: &str = "/pair/finish";
pub const WORKSPACES: &str = "/workspaces";
pub const HELLO: &str = "/hello";
pub const PUSH: &str = "/push";
pub const MEDIA_GET: &str = "/media/get";
pub const MEDIA_PUT: &str = "/media/put";
pub const FORGET: &str = "/forget";

/// What proves, sealed, that both sides have the same key.
pub const PAIRED: &[u8] = b"paired";

pub fn reply_context(path: &str) -> String {
    format!("{path}/reply")
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairStart {
    pub device_id: String,
    pub name: String,
    /// The SPAKE2 message, in hex.
    pub message: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Hello {
    pub name: String,
    /// Uids of the workspaces to sync; the computer leaves the others out.
    pub scope: Vec<String>,
    pub manifest: Manifest,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct HelloReply {
    pub name: String,
    pub changes: Changes,
    pub wanted: Vec<String>,
    pub media: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Push {
    pub changes: Changes,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PushReply {
    pub applied: Applied,
}

/// A media file in one message: its name's length (2 bytes), name, bytes.
pub fn pack_media(name: &str, bytes: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(2 + name.len() + bytes.len());
    out.extend_from_slice(&(name.len() as u16).to_be_bytes());
    out.extend_from_slice(name.as_bytes());
    out.extend_from_slice(bytes);
    out
}

pub fn unpack_media(message: &[u8]) -> Option<(&str, &[u8])> {
    let len = u16::from_be_bytes(message.get(..2)?.try_into().ok()?) as usize;
    let name = std::str::from_utf8(message.get(2..2 + len)?).ok()?;
    Some((name, &message[2 + len..]))
}

pub fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn from_hex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(text.get(i..i + 2)?, 16).ok())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_and_media_round_trip() {
        assert_eq!(from_hex(&to_hex(&[0, 15, 255])), Some(vec![0, 15, 255]));
        assert_eq!(from_hex("abc"), None);
        assert_eq!(from_hex("zz"), None);
        let packed = pack_media("a1.png", b"bytes");
        assert_eq!(unpack_media(&packed), Some(("a1.png", &b"bytes"[..])));
        assert_eq!(unpack_media(&[0]), None);
    }
}
