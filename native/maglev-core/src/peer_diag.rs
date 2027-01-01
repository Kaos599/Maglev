//! One logcat line per torrent that cannot get data, about every 30 seconds, saying why.
//!
//! A torrent can sit at "Connecting to peers" because every address is behind a NAT (connects time out), because
//! its peers insist on encryption (the socket connects, then the handshake fails), or because its peers only answer
//! over uTP. The counters come from the librqbit patch (`vendor/librqbit/src/maglev_diag.rs`); this module decides
//! when to log and writes the line. Info level, so release builds forward it (`android_log.rs`). No addresses and
//! no torrent names: the torrent is the first 8 characters of its info hash.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::time::{Duration, Instant};

use librqbit::maglev_diag::{ConnectDiag, FamilyDiag, IncomingDiag};

/// How often one torrent's line repeats while it stays stuck.
pub const DIAG_EVERY: Duration = Duration::from_secs(30);

/// When each stuck torrent was last logged (or first seen stuck).
#[derive(Default)]
pub struct PeerDiagLog {
    last: HashMap<String, Instant>,
}

impl PeerDiagLog {
    /// The ids, out of `stuck`, whose line is due now. A torrent's first line comes `DIAG_EVERY` after it was
    /// first seen stuck, so a torrent that starts within half a minute logs nothing. Torrents no longer stuck are
    /// forgotten, so a later stall starts its own count.
    pub fn due(&mut self, now: Instant, stuck: &[String]) -> Vec<String> {
        self.last.retain(|id, _| stuck.contains(id));
        let mut out = Vec::new();
        for id in stuck {
            match self.last.get(id) {
                None => {
                    self.last.insert(id.clone(), now);
                }
                Some(t) if now.duration_since(*t) >= DIAG_EVERY => {
                    self.last.insert(id.clone(), now);
                    out.push(id.clone());
                }
                Some(_) => {}
            }
        }
        out
    }
}

/// The torrent's short id for logs.
pub fn short_id(info_hash_hex: &str) -> &str {
    info_hash_hex.get(..8).unwrap_or(info_hash_hex)
}

fn failed(f: &FamilyDiag) -> u64 {
    f.timeouts
        + f.refused
        + f.unreachable
        + f.connect_other
        + f.handshake_garbage
        + f.handshake_disconnect
        + f.handshake_timeout
        + f.handshake_other
        + f.encryption_refused
}

/// A one-word reading of the counters, so the line can be read at a glance. The numbers stay the evidence.
/// - `none_tried`: peers are known but no connect was made yet.
/// - `handshake_fails`: sockets connect but no handshake completes (with encryption Off, peers that want it look
///   like this; with it on, those peers get an encrypted handshake instead).
/// - `encryption_refused`: most attempts ended because encryption is set to Always and the peer can't do it.
/// - `utp_only`: only uTP connects get through.
/// - `unreachable`: nearly every connect times out or has no route (NAT, firewall, or no IPv6).
/// - `connected`: handshakes work; the peers are there but send nothing.
/// - `mixed`: none of the above stands out.
pub fn hint(d: &ConnectDiag) -> &'static str {
    let attempts = d.v4.attempts + d.v6.attempts;
    let tcp = d.v4.connected_tcp + d.v6.connected_tcp;
    let utp = d.v4.connected_utp + d.v6.connected_utp;
    let sockets = tcp + utp + d.v4.connected_other + d.v6.connected_other;
    let handshakes = d.v4.handshakes + d.v6.handshakes;
    let ended = failed(&d.v4) + failed(&d.v6);
    let no_route = d.v4.timeouts + d.v6.timeouts + d.v4.unreachable + d.v6.unreachable;
    let hs_fail = d.v4.handshake_garbage
        + d.v6.handshake_garbage
        + d.v4.handshake_disconnect
        + d.v6.handshake_disconnect
        + d.v4.handshake_timeout
        + d.v6.handshake_timeout;
    if attempts == 0 {
        return if d.seen > 0 { "none_tried" } else { "mixed" };
    }
    if d.live > 0 || handshakes > 0 {
        return if tcp == 0 && utp > 0 { "utp_only" } else { "connected" };
    }
    // Only possible under "Always": that setting is what leaves the torrent without peers.
    let enc_refused = d.v4.encryption_refused + d.v6.encryption_refused;
    if enc_refused > 0 && enc_refused * 2 > ended {
        return "encryption_refused";
    }
    if sockets > 0 && hs_fail * 2 >= sockets {
        return "handshake_fails";
    }
    if ended > 0 && no_route * 10 >= ended * 8 {
        return "unreachable";
    }
    "mixed"
}

fn family(out: &mut String, name: &str, f: &FamilyDiag) {
    let _ = write!(
        out,
        " {name}[try={} tcp_ok={} utp_ok={} hs_ok={} timeout={} refused={} unreach={} conn_err={} \
         hs_garbage={} hs_closed={} hs_timeout={} hs_other={} enc_refused={} dropped_later={}]",
        f.attempts,
        f.connected_tcp,
        f.connected_utp,
        f.handshakes,
        f.timeouts,
        f.refused,
        f.unreachable,
        f.connect_other,
        f.handshake_garbage,
        f.handshake_disconnect,
        f.handshake_timeout,
        f.handshake_other,
        f.encryption_refused,
        f.after_handshake,
    );
}

/// The whole line. `incoming` is session-wide (an incoming peer is matched to a torrent only after its handshake).
pub fn format_line(id: &str, d: &ConnectDiag, incoming: &IncomingDiag) -> String {
    let mut out = format!(
        "peer reach t={} hint={} live={} seen={} seen_v6={} never_tried={} queued={} connecting={} dead={}",
        short_id(id),
        hint(d),
        d.live,
        d.seen,
        d.seen_v6,
        d.never_tried,
        d.queued,
        d.connecting,
        d.dead,
    );
    family(&mut out, "v4", &d.v4);
    family(&mut out, "v6", &d.v6);
    let _ = write!(out, " enc[ok={} plain_fallback={}]", d.encrypted, d.plain_fallbacks);
    let _ = write!(
        out,
        " in[tcp={} utp={} hs_ok={} hs_garbage={} hs_err={} enc_ok={} plain_refused={} shed={}]",
        incoming.tcp,
        incoming.utp,
        incoming.ok,
        incoming.garbage,
        incoming.other_errors,
        incoming.encrypted,
        incoming.plain_refused,
        incoming.shed
    );
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use librqbit::maglev_diag::{classify, half_open_limit, Outcome};
    use librqbit::Error;
    use std::io;

    fn io(errno: i32) -> io::Error {
        io::Error::from_raw_os_error(errno)
    }

    #[test]
    fn a_stuck_torrent_logs_every_30_s_and_restarts_after_it_recovers() {
        let mut log = PeerDiagLog::default();
        let t0 = Instant::now();
        let ids = vec!["abc".to_string()];
        assert!(log.due(t0, &ids).is_empty(), "first sight only starts the clock");
        assert!(log.due(t0 + Duration::from_secs(29), &ids).is_empty());
        assert_eq!(log.due(t0 + Duration::from_secs(30), &ids), ids);
        assert!(log.due(t0 + Duration::from_secs(45), &ids).is_empty());
        assert_eq!(log.due(t0 + Duration::from_secs(60), &ids), ids);
        // Recovered, then stuck again: a fresh 30 s.
        assert!(log.due(t0 + Duration::from_secs(61), &[]).is_empty());
        assert!(log.due(t0 + Duration::from_secs(62), &ids).is_empty());
        assert_eq!(log.due(t0 + Duration::from_secs(92), &ids), ids);
    }

    #[test]
    fn connect_failures_are_sorted_by_cause() {
        use librqbit_dualstack_sockets::Error as TcpErr;
        use librqbit_utp::Error as UtpErr;
        assert_eq!(classify(&Error::Timeout("connecting"), false), Outcome::ConnectTimeout);
        assert_eq!(classify(&Error::TcpConnect(TcpErr::Connect(io(111))), false), Outcome::Refused);
        assert_eq!(classify(&Error::TcpConnect(TcpErr::Connect(io(101))), false), Outcome::Unreachable);
        assert_eq!(classify(&Error::TcpConnect(TcpErr::Connect(io(113))), false), Outcome::Unreachable);
        assert_eq!(classify(&Error::UtpConnect(UtpErr::ErrorSendingSyn(io(101))), false), Outcome::Unreachable);
        // TCP reset and uTP gave up: the host is there, the port is closed.
        let both = Error::Connect { tcp: TcpErr::Connect(io(111)), utp: UtpErr::TaskCancelled };
        assert_eq!(classify(&both, false), Outcome::Refused);
        // TCP says nothing useful: uTP's reason counts.
        let both = Error::Connect { tcp: TcpErr::AsSocket, utp: UtpErr::ErrorSendingSyn(io(101)) };
        assert_eq!(classify(&both, false), Outcome::Unreachable);
    }

    #[test]
    fn handshake_failures_are_sorted_by_cause() {
        assert_eq!(classify(&Error::PeerDisconnectedReadingHandshake, false), Outcome::HandshakeDisconnect);
        assert_eq!(classify(&Error::ReadHandshake(io(104)), false), Outcome::HandshakeDisconnect);
        assert_eq!(classify(&Error::Timeout("reading"), false), Outcome::HandshakeTimeout);
        assert_eq!(classify(&Error::WrongInfoHash, false), Outcome::HandshakeOther);
        assert_eq!(classify(&Error::PeerDisconnected, true), Outcome::AfterHandshake);
        assert_eq!(classify(&Error::Timeout("connecting"), true), Outcome::AfterHandshake);
    }

    /// The librqbit patch that saves completed pieces every few seconds (hunk 32), so a killed process (an app
    /// update) loses at most that much, not up to 16 MiB.
    #[test]
    fn bitfield_is_saved_by_size_or_every_few_seconds() {
        use librqbit::maglev_diag::{bitv_flush_due, FLUSH_BITV_EVERY, FLUSH_BITV_EVERY_BYTES};
        use std::time::Duration;
        assert!(!bitv_flush_due(0, Duration::from_secs(3600)), "nothing new, nothing to save");
        assert!(!bitv_flush_due(1, FLUSH_BITV_EVERY - Duration::from_millis(1)));
        assert!(bitv_flush_due(1, FLUSH_BITV_EVERY), "a slow download still saves every few seconds");
        assert!(bitv_flush_due(FLUSH_BITV_EVERY_BYTES, Duration::ZERO), "a fast one saves by size as before");
        assert!(FLUSH_BITV_EVERY <= Duration::from_secs(10));
    }

    #[test]
    fn half_open_is_two_thirds_of_the_peer_limit_and_never_zero() {
        assert_eq!(half_open_limit(60), 40);
        assert_eq!(half_open_limit(40), 26);
        assert_eq!(half_open_limit(1), 1);
        assert_eq!(half_open_limit(0), 1);
    }

    fn fam(f: impl FnOnce(&mut FamilyDiag)) -> FamilyDiag {
        let mut d = FamilyDiag::default();
        f(&mut d);
        d
    }

    #[test]
    fn hint_names_the_cause() {
        let base = ConnectDiag { seen: 3563, ..Default::default() };
        assert_eq!(hint(&base), "none_tried");
        let unreachable = ConnectDiag {
            v4: fam(|f| {
                f.attempts = 400;
                f.timeouts = 350;
                f.refused = 10;
            }),
            v6: fam(|f| {
                f.attempts = 40;
                f.unreachable = 40;
            }),
            ..base
        };
        assert_eq!(hint(&unreachable), "unreachable");
        let encrypted = ConnectDiag {
            v4: fam(|f| {
                f.attempts = 100;
                f.connected_tcp = 30;
                f.handshake_disconnect = 25;
                f.timeouts = 70;
            }),
            ..base
        };
        assert_eq!(hint(&encrypted), "handshake_fails");
        let utp = ConnectDiag {
            v4: fam(|f| {
                f.attempts = 100;
                f.connected_utp = 4;
                f.handshakes = 4;
            }),
            live: 4,
            ..base
        };
        assert_eq!(hint(&utp), "utp_only");
        // Under "Always", peers that can't encrypt end as refusals; when they are most of the
        // failures, that is the reason the torrent is stuck.
        let always = ConnectDiag {
            v4: fam(|f| {
                f.attempts = 50;
                f.connected_tcp = 30;
                f.encryption_refused = 30;
                f.timeouts = 20;
            }),
            ..base
        };
        assert_eq!(hint(&always), "encryption_refused");
        // A few refusals among many unreachable addresses do not name encryption.
        let few = ConnectDiag {
            v4: fam(|f| {
                f.attempts = 100;
                f.connected_tcp = 5;
                f.encryption_refused = 5;
                f.timeouts = 95;
            }),
            ..base
        };
        assert_eq!(hint(&few), "unreachable");
        // Refusals count as failures: 8 timeouts out of 11 endings is not "nearly every connect".
        let counted = ConnectDiag {
            v4: fam(|f| {
                f.attempts = 11;
                f.connected_tcp = 3;
                f.encryption_refused = 3;
                f.timeouts = 8;
            }),
            ..base
        };
        assert_eq!(hint(&counted), "mixed");
        // Once a handshake works the torrent has peers, whatever was refused.
        let some_encrypted = ConnectDiag {
            v4: fam(|f| {
                f.attempts = 50;
                f.connected_tcp = 31;
                f.handshakes = 1;
                f.encryption_refused = 30;
            }),
            ..base
        };
        assert_eq!(hint(&some_encrypted), "connected");
    }

    #[test]
    fn the_line_has_counts_but_no_address_or_name() {
        let d = ConnectDiag {
            v6: fam(|f| f.unreachable = 7),
            seen: 12,
            ..Default::default()
        };
        let line = format_line("0123456789abcdef0123456789abcdef01234567", &d, &IncomingDiag::default());
        assert!(line.starts_with("peer reach t=01234567 "), "{line}");
        assert!(line.contains(" v6[try=0 ") && line.contains(" unreach=7 "), "{line}");
        assert!(line.contains(" enc_refused=0 ") && line.contains(" enc[ok=0 plain_fallback=0]"), "{line}");
        assert!(line.contains(" plain_refused=0 shed=0]"), "{line}");
        assert!(!line.contains("89abcdef"), "only the short id: {line}");
        assert!(!line.contains('.') && !line.contains("::"), "no addresses: {line}");
    }

    /// A whole session against a peer or tracker written here by hand, to see what goes over the wire.
    mod wire {
        use librqbit::{
            AddTorrent, AddTorrentOptions, CreateTorrentOptions, ManagedTorrent, Session, SessionOptions,
            SessionPersistenceConfig,
        };
        use std::{path::Path, path::PathBuf, sync::Arc, time::Duration};
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::{TcpListener, TcpStream};
        use tokio::time::timeout;

        const CHUNK: usize = 16 * 1024;
        const CHOKE: u8 = 0;
        const UNCHOKE: u8 = 1;
        const BITFIELD: u8 = 5;
        const REQUEST: u8 = 6;
        const PIECE: u8 = 7;

        fn tmpdir(name: &str) -> PathBuf {
            let d = std::env::temp_dir().join(format!("maglev-wire-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&d);
            std::fs::create_dir_all(&d).unwrap();
            d
        }

        fn rt() -> tokio::runtime::Runtime {
            tokio::runtime::Builder::new_multi_thread().enable_all().worker_threads(4).build().unwrap()
        }

        fn content() -> Vec<u8> {
            (0..4 * CHUNK).map(|i| (i * 7 + i / 977) as u8).collect()
        }

        /// One file, one piece of four chunks.
        async fn torrent(dir: &Path) -> bytes::Bytes {
            let file = dir.join("t.bin");
            std::fs::write(&file, content()).unwrap();
            librqbit::create_torrent(
                &file,
                CreateTorrentOptions { name: None, trackers: vec![], piece_length: Some(4 * CHUNK as u32) },
                &librqbit::spawn_utils::BlockingSpawner::new(2),
            )
            .await
            .unwrap()
            .as_bytes()
            .unwrap()
        }

        fn options() -> SessionOptions {
            SessionOptions { dht: None, disable_local_service_discovery: true, ..Default::default() }
        }

        async fn add(s: &Arc<Session>, torrent: bytes::Bytes, out: &Path, listener: Option<&TcpListener>) -> Arc<ManagedTorrent> {
            s.add_torrent(
                AddTorrent::TorrentFileBytes(torrent),
                Some(AddTorrentOptions {
                    overwrite: true,
                    output_folder: Some(out.to_string_lossy().into_owned()),
                    initial_peers: listener.map(|l| vec![l.local_addr().unwrap()]),
                    ..Default::default()
                }),
            )
            .await
            .unwrap()
            .into_handle()
            .unwrap()
        }

        /// The other end of one connection, which has the whole torrent.
        struct Seeder(TcpStream);

        impl Seeder {
            async fn accept(listener: &TcpListener) -> Self {
                let (mut s, _) = listener.accept().await.unwrap();
                let mut hello = [0u8; 68];
                s.read_exact(&mut hello).await.unwrap();
                hello[20..28].fill(0); // no extensions
                hello[48..68].copy_from_slice(b"-XX0001-abcdefghijkl");
                s.write_all(&hello).await.unwrap();
                let mut me = Self(s);
                me.send(BITFIELD, &[0x80]).await;
                me
            }

            async fn send(&mut self, id: u8, payload: &[u8]) {
                let mut msg = (payload.len() as u32 + 1).to_be_bytes().to_vec();
                msg.push(id);
                msg.extend_from_slice(payload);
                self.0.write_all(&msg).await.unwrap();
            }

            /// Where the next `n` requests start in the piece, in order. Other messages are skipped.
            async fn requests(&mut self, n: usize) -> Vec<u32> {
                let mut begins = Vec::new();
                while begins.len() < n {
                    let len = self.0.read_u32().await.expect("the connection was dropped") as usize;
                    let mut msg = vec![0u8; len];
                    self.0.read_exact(&mut msg).await.expect("the connection was dropped");
                    if msg.first() == Some(&REQUEST) {
                        begins.push(u32::from_be_bytes(msg[5..9].try_into().unwrap()));
                    }
                }
                begins.sort_unstable();
                begins
            }

            async fn serve(&mut self, begins: &[u32]) {
                let data = content();
                for begin in begins {
                    let mut payload = 0u32.to_be_bytes().to_vec();
                    payload.extend_from_slice(&begin.to_be_bytes());
                    payload.extend_from_slice(&data[*begin as usize..][..CHUNK]);
                    self.send(PIECE, &payload).await;
                }
            }
        }

        async fn finished(h: &ManagedTorrent) -> bool {
            for _ in 0..50 {
                if h.stats().finished {
                    return true;
                }
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            false
        }

        /// A choke drops the requests the peer had not answered. They used to stay open here for ever, so an unchoke got
        /// nothing going. What arrived before the choke is not fetched twice.
        #[test]
        fn a_choke_gives_the_requests_back_and_keeps_the_blocks() {
            rt().block_on(async {
                let dir = tmpdir("choke");
                let torrent = torrent(&dir).await;
                let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
                let s = Session::new_with_opts(dir.join("s"), options()).await.unwrap();
                let h = add(&s, torrent, &dir.join("out"), Some(&listener)).await;
                timeout(Duration::from_secs(20), async {
                    let mut peer = Seeder::accept(&listener).await;
                    peer.send(UNCHOKE, &[]).await;
                    assert_eq!(peer.requests(4).await, [0, 16384, 32768, 49152]);
                    peer.serve(&[0]).await;
                    peer.send(CHOKE, &[]).await;
                    peer.send(UNCHOKE, &[]).await;
                    let rest = peer.requests(3).await;
                    assert_eq!(rest, [16384, 32768, 49152]);
                    peer.serve(&rest).await;
                    assert!(finished(&h).await);
                })
                .await
                .expect("the rest of the piece was never asked for again");
                assert_eq!(std::fs::read(dir.join("out/t.bin")).unwrap(), content());
                s.stop().await;
                let _ = std::fs::remove_dir_all(&dir);
            });
        }

        /// A peer that keeps us choked says nothing for a while. That is healthy: it must still be there when our turn comes.
        #[test]
        fn a_silent_peer_that_owes_nothing_is_kept() {
            rt().block_on(async {
                let dir = tmpdir("idle");
                let torrent = torrent(&dir).await;
                let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
                let s = Session::new_with_opts(dir.join("s"), options()).await.unwrap();
                let h = add(&s, torrent, &dir.join("out"), Some(&listener)).await;
                timeout(Duration::from_secs(40), async {
                    let mut peer = Seeder::accept(&listener).await;
                    // Longer than the 10 seconds a peer gets to answer a request.
                    tokio::time::sleep(Duration::from_secs(13)).await;
                    peer.send(UNCHOKE, &[]).await;
                    let all = peer.requests(4).await;
                    peer.serve(&all).await;
                    assert!(finished(&h).await);
                })
                .await
                .unwrap();
                s.stop().await;
                let _ = std::fs::remove_dir_all(&dir);
            });
        }

        /// `left=0` means "I am a seeder", and a tracker may then send no seeders, the peers a magnet needs.
        #[test]
        fn a_magnet_does_not_tell_the_tracker_it_is_a_seeder() {
            rt().block_on(async {
                let dir = tmpdir("left");
                let tracker = TcpListener::bind("127.0.0.1:0").await.unwrap();
                let s = Session::new_with_opts(dir.join("s"), options()).await.unwrap();
                let magnet = format!(
                    "magnet:?xt=urn:btih:{}&tr=http%3A%2F%2F127.0.0.1%3A{}%2Fannounce",
                    "1".repeat(40),
                    tracker.local_addr().unwrap().port()
                );
                let adding = {
                    let s = s.clone();
                    tokio::spawn(async move { s.add_torrent(AddTorrent::from_url(magnet), None).await.map(|_| ()) })
                };
                let (mut conn, _) = timeout(Duration::from_secs(20), tracker.accept()).await.unwrap().unwrap();
                let mut head = Vec::new();
                while !head.windows(4).any(|w| w == b"\r\n\r\n") {
                    assert_ne!(conn.read_buf(&mut head).await.unwrap(), 0);
                }
                let head = String::from_utf8_lossy(&head).into_owned();
                let left = head.split(['&', '?', ' ']).find_map(|p| p.strip_prefix("left="));
                assert_eq!(left, Some("16384"), "{head}");
                adding.abort();
                s.stop().await;
                let _ = std::fs::remove_dir_all(&dir);
            });
        }

        /// The saved bitfield claims the piece, and the file changed since with its length kept.
        #[test]
        fn a_damaged_file_is_found_at_the_next_start() {
            rt().block_on(async {
                let dir = tmpdir("damaged");
                let out = dir.join("out");
                let torrent = torrent(&dir).await;
                std::fs::create_dir(&out).unwrap();
                std::fs::write(out.join("t.bin"), content()).unwrap();
                let options = || SessionOptions {
                    fastresume: true,
                    persistence: Some(SessionPersistenceConfig::Json { folder: Some(dir.join("session")) }),
                    ..options()
                };
                let s = Session::new_with_opts(out.clone(), options()).await.unwrap();
                let h = add(&s, torrent, &out, None).await;
                h.wait_until_initialized().await.unwrap();
                assert!(h.stats().finished);
                s.stop().await;
                drop((h, s));

                let mut bytes = content();
                bytes[CHUNK] ^= 1;
                std::fs::write(out.join("t.bin"), bytes).unwrap();
                let s = Session::new_with_opts(out.clone(), options()).await.unwrap();
                let h = s.with_torrents(|all| all.map(|(_, h)| h.clone()).next()).expect("restored");
                h.wait_until_initialized().await.unwrap();
                assert!(!h.stats().finished, "a piece with a wrong hash was taken as good");
                s.stop().await;
                let _ = std::fs::remove_dir_all(&dir);
            });
        }
    }
}
