//! Pairing and sealing.
//!
//! Pairing turns the six-digit code the computer shows, typed on the phone,
//! into a key both devices keep (SPAKE2: someone listening on the network
//! learns nothing to guess the code with, and each wrong guess costs a try
//! the computer counts). Every message after that is sealed with the key
//! (ChaCha20-Poly1305), which both hides it and proves who sent it.

use chacha20poly1305::aead::{Aead, Generate, Payload};
use chacha20poly1305::{ChaCha20Poly1305, KeyInit, Nonce};
use spake2::{Ed25519Group, Identity, Password, Spake2};

const NONCE_LEN: usize = 12;

/// Names this app's pairings, so a code is never good for anything else.
const IDENTITY: &[u8] = b"perai-anota sync v1";

/// A fresh six-digit pairing code.
pub fn new_code() -> String {
    format!("{:06}", u32::generate() % 1_000_000)
}

/// One side of a pairing, from its first message to the key.
pub struct Pairing(Spake2<Ed25519Group>);

impl Pairing {
    /// Starts pairing with `code`; the message goes to the other side.
    pub fn start(code: &str) -> (Pairing, Vec<u8>) {
        let (state, message) = Spake2::<Ed25519Group>::start_symmetric(
            &Password::new(code.trim().as_bytes()),
            &Identity::new(IDENTITY),
        );
        (Pairing(state), message)
    }

    /// The key, from the other side's message. A wrong code still gives a
    /// key, only not the other side's: the first sealed message tells.
    pub fn finish(self, message: &[u8]) -> Option<Vec<u8>> {
        self.0.finish(message).ok()
    }
}

/// Seals `message` with `key`, bound to `context` (such as the request's
/// path), so it cannot be passed off as another kind of message.
pub fn seal(key: &[u8], context: &[u8], message: &[u8]) -> Vec<u8> {
    let cipher = ChaCha20Poly1305::new_from_slice(key).expect("a 32-byte key");
    let nonce = Nonce::generate();
    let sealed = cipher
        .encrypt(
            &nonce,
            Payload {
                msg: message,
                aad: context,
            },
        )
        .expect("a message within the cipher's limits");
    let mut out = Vec::with_capacity(NONCE_LEN + sealed.len());
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&sealed);
    out
}

/// Opens what `seal` made with the same key and context; `None` for anything
/// else, such as a message sealed with another key.
pub fn open(key: &[u8], context: &[u8], sealed: &[u8]) -> Option<Vec<u8>> {
    if sealed.len() < NONCE_LEN {
        return None;
    }
    let cipher = ChaCha20Poly1305::new_from_slice(key).ok()?;
    let (nonce, message) = sealed.split_at(NONCE_LEN);
    let nonce = Nonce::try_from(nonce).ok()?;
    cipher
        .decrypt(
            &nonce,
            Payload {
                msg: message,
                aad: context,
            },
        )
        .ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(code_a: &str, code_b: &str) -> (Vec<u8>, Vec<u8>) {
        let (a, to_b) = Pairing::start(code_a);
        let (b, to_a) = Pairing::start(code_b);
        (a.finish(&to_a).unwrap(), b.finish(&to_b).unwrap())
    }

    #[test]
    fn the_same_code_gives_both_sides_the_same_key() {
        let (a, b) = pair("123456", "123456");
        assert_eq!(a, b);
        assert_eq!(a.len(), 32);
        let sealed = seal(&a, b"/sync", b"hello");
        assert_eq!(open(&b, b"/sync", &sealed).as_deref(), Some(&b"hello"[..]));
    }

    #[test]
    fn a_wrong_code_gives_keys_that_do_not_open_each_others_messages() {
        let (a, b) = pair("123456", "654321");
        assert_ne!(a, b);
        assert_eq!(open(&b, b"/sync", &seal(&a, b"/sync", b"hello")), None);
    }

    #[test]
    fn a_message_opens_only_in_its_own_context_and_unchanged() {
        let (key, _) = pair("000001", "000001");
        let mut sealed = seal(&key, b"/sync", b"hello");
        assert_eq!(open(&key, b"/media", &sealed), None);
        let last = sealed.len() - 1;
        sealed[last] ^= 1;
        assert_eq!(open(&key, b"/sync", &sealed), None);
    }

    #[test]
    fn codes_have_six_digits() {
        for _ in 0..50 {
            let code = new_code();
            assert_eq!(code.len(), 6);
            assert!(code.chars().all(|c| c.is_ascii_digit()));
        }
    }
}
