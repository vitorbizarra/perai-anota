//! Syncing with the user's other devices over the local network: the
//! computer listens (`host`, `server`), the phone finds it and asks
//! (`client`). See `protocol` for the messages and `data` for the merge.

pub mod client;
pub mod commands;
pub mod crypto;
pub mod data;
pub mod host;
pub mod peers;
pub mod protocol;
#[cfg(desktop)]
pub mod server;
