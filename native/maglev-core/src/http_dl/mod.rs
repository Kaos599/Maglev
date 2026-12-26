//! Downloads from any http(s) link, kept separate from the torrent engine.
//!
//! - `machine`: the pure transition table, `step(state, event) -> (state, effects)`.
//! - `rules`: pure decisions (probe answer, resume answer, backoff, pacing).
//! - `content_disposition`: file names (RFC 6266) and sanitising.
//! - `sidecar`: the resume record beside the `.part` file.
//! - `stream`: HLS and DASH downloads: playlist parsers, plan, segment fetching.
//! - `asked_password`: whether a site asks for a name and password itself.
//! - `client`: the download client, HTTP/1.1 first and HTTP/2 when a host refuses it (and back).
//! - `redirect`: following redirects by hand, one cookie per hop.
//! - `sign_in`: a saved password for one download, sent only to the address and area that ask for it.
//! - `share_link`: Google Drive, MediaFire and OneDrive share links, read to the file's own address.
//! - `driver`: reqwest, files, the persisted list and the governance pass.

pub mod asked_password;
pub mod client;
pub mod content_disposition;
pub mod cookies;
pub mod driver;
pub mod existing;
pub mod machine;
mod probe_html;
pub mod redirect;
pub mod rules;
pub mod share_link;
pub mod sidecar;
pub mod sign_in;
pub mod stream;
#[cfg(test)]
mod tls_tests;

pub use driver::{AddedDownload, Downloads, ProbeResult};
