//! The packet numbers of MPEG-TS.
//!
//! A TS file is a row of 188 byte packets, each for one of a few tracks. Every packet that carries something for a track
//! has a number from 0 to 15, one more than the track's packet before it. A reader takes a number that jumps for a loss
//! and throws the picture in progress away, and a number that comes twice for the same packet again. Some servers start
//! these numbers over in every part, so the parts put one after the other lose a picture at each border, or a whole key
//! frame. Here each part goes on with the numbers of the one before it.

use std::collections::HashMap;
use std::fs::File;
use std::os::unix::fs::FileExt;

const PACKET: usize = 188;
const SYNC: u8 = 0x47;
/// Packets that only fill the line. They have no numbers.
const FILLER: u16 = 0x1fff;
/// How far back the last number of a track is looked for. A track that has no packet in so much is as good as new.
const LOOK_BACK: u64 = 8 * 1024 * 1024;

/// Whether `data` is nothing but whole packets.
pub fn whole(data: &[u8]) -> bool {
    !data.is_empty() && data.len() % PACKET == 0 && data.iter().step_by(PACKET).all(|b| *b == SYNC)
}

/// The track of a packet, unless it has none or its header came damaged.
fn track_of(packet: &[u8]) -> Option<u16> {
    let id = (u16::from(packet[1] & 0x1f) << 8) | u16::from(packet[2]);
    (packet[1] & 0x80 == 0 && id != FILLER).then_some(id)
}

/// Only these packets count. One without anything for the track repeats the number before it.
fn carries(packet: &[u8]) -> bool {
    packet[3] & 0x10 != 0
}

fn number(packet: &[u8]) -> u8 {
    packet[3] & 0x0f
}

/// The last packet of a track in the file.
#[derive(Clone, Copy)]
struct Last {
    written: u8,
    /// The numbers the server gave the first and the last packet of that part. Not known for a part read back from the file.
    sent: Option<(u8, u8)>,
}

/// Where the numbers of every track in the file stand.
#[derive(Default)]
pub struct Numbers(HashMap<u16, Last>);

impl Numbers {
    /// Reads them back from the end of a file of `len` bytes, so nothing about them has to be saved: a download that
    /// goes on after a pause, an update or a crash finds the numbers that are really there.
    pub fn of(file: &File, len: u64) -> Numbers {
        let mut last = HashMap::new();
        let mut end = len;
        let mut block = vec![0u8; PACKET * 1024];
        while len - end < LOOK_BACK {
            let n = (end.min(block.len() as u64) as usize) / PACKET * PACKET;
            if n == 0 || file.read_exact_at(&mut block[..n], end - n as u64).is_err() {
                break;
            }
            for packet in block[..n].rchunks_exact(PACKET) {
                if packet[0] != SYNC {
                    return Numbers(last);
                }
                if let Some(id) = track_of(packet).filter(|_| carries(packet)) {
                    last.entry(id).or_insert(Last { written: number(packet), sent: None });
                }
            }
            end -= n as u64;
        }
        Numbers(last)
    }

    /// Gives the packets of the next part the numbers that follow. Within the part each track's numbers all move by the
    /// same step, so a real loss in it stays one, and so does a packet that was sent twice. Nothing else is changed,
    /// also not the mark that says a clock starts over. Anything but whole packets is left as it is.
    pub fn go_on(&mut self, part: &mut [u8]) {
        if !whole(part) {
            self.0.clear();
            return;
        }
        /// A track in this part: its step, and the first and last number that the server gave it.
        struct Here {
            step: u8,
            first: u8,
            last: u8,
        }
        let mut here: HashMap<u16, Here> = HashMap::new();
        for packet in part.chunks_exact_mut(PACKET) {
            let Some(id) = track_of(packet) else { continue };
            let sent = number(packet);
            let before = self.0.get(&id);
            let now = match here.get_mut(&id) {
                Some(track) => {
                    if carries(packet) { track.last = sent; }
                    sent.wrapping_add(track.step)
                }
                None if !carries(packet) => before.map_or(sent, |b| b.written),
                None => {
                    let now = before.map_or(sent, |b| match b.sent {
                        // The part goes on in the middle of a picture, and its number neither follows nor is the one
                        // every part starts with: packets are missing here, and the jump has to show it. The very number
                        // of the packet before would show nothing: a reader takes that for a repeat and drops this one.
                        Some((first, last)) if packet[1] & 0x40 == 0 && ![(last + 1) & 0x0f, last, first].contains(&sent) => {
                            b.written.wrapping_add(sent.wrapping_sub(last))
                        }
                        _ => b.written + 1,
                    });
                    here.insert(id, Here { step: now.wrapping_sub(sent), first: sent, last: sent });
                    now
                }
            };
            packet[3] = (packet[3] & 0xf0) | (now & 0x0f);
        }
        for (id, t) in here {
            self.0.insert(id, Last { written: t.last.wrapping_add(t.step) & 0x0f, sent: Some((t.first, t.last)) });
        }
    }
}

/// Whether two pieces are the same but for the packet numbers. That tells a saved part from the server's own whether the
/// numbers were moved when it was saved or not, as in versions up to 1.8.
pub fn same_media(a: &[u8], b: &[u8]) -> bool {
    a == b || (a.len() == b.len() && whole(a) && whole(b) && a.chunks_exact(PACKET).zip(b.chunks_exact(PACKET)).all(|(a, b)| {
        a[..3] == b[..3] && a[3] & 0xf0 == b[3] & 0xf0 && a[4..] == b[4..]
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const START: u8 = 0x40;

    /// A packet of track `id` with the number `n`. `START` begins a new picture.
    fn packet(id: u8, flags: u8, n: u8) -> Vec<u8> {
        let mut p = vec![id ^ n; PACKET];
        p[..4].copy_from_slice(&[SYNC, flags, id, 0x10 | n]);
        p
    }

    fn part(packets: &[(u8, u8, u8)]) -> Vec<u8> {
        packets.iter().flat_map(|&(id, flags, n)| packet(id, flags, n)).collect()
    }

    fn numbers(data: &[u8], id: u8) -> Vec<u8> {
        data.chunks_exact(PACKET).filter(|p| p[2] == id && p[1] & 0x1f == 0).map(number).collect()
    }

    fn joined(parts: &[Vec<u8>]) -> Vec<u8> {
        let mut state = Numbers::default();
        parts.iter().flat_map(|p| {
            let mut p = p.clone();
            state.go_on(&mut p);
            p
        }).collect()
    }

    #[test]
    fn numbers_that_start_over_in_every_part_go_on() {
        // The second track repeats its last number, which a reader takes for the same packet.
        let one = part(&[(1, START, 0), (2, START, 5), (1, 0, 1), (1, 0, 2)]);
        let out = joined(&[one.clone(), one.clone(), one.clone()]);
        assert_eq!(numbers(&out, 1), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
        assert_eq!(numbers(&out, 2), [5, 6, 7]);
        // Also where a picture goes on over the border.
        let middle = part(&[(1, 0, 0), (1, START, 1)]);
        assert_eq!(numbers(&joined(&[middle.clone(), middle.clone(), middle]), 1), [0, 1, 2, 3, 4, 5]);
    }

    #[test]
    fn numbers_that_already_go_on_are_not_touched() {
        let parts = [part(&[(1, START, 14), (1, 0, 15)]), part(&[(1, 0, 0), (1, START, 1)]), part(&[(1, 0, 2)])];
        assert_eq!(joined(&parts), parts.concat());
    }

    #[test]
    fn a_real_loss_and_a_packet_sent_twice_stay() {
        // Number 3 is missing in the second part, and 6 comes twice.
        let out = joined(&[part(&[(1, START, 9)]), part(&[(1, START, 2), (1, 0, 4), (1, 0, 5), (1, 0, 6), (1, 0, 6)])]);
        assert_eq!(numbers(&out, 1), [9, 10, 12, 13, 14, 14]);
        // Two packets are missing between the parts, in the middle of a picture.
        assert_eq!(numbers(&joined(&[part(&[(1, START, 3), (1, 0, 4)]), part(&[(1, 0, 7)])]), 1), [3, 4, 7]);
        // The first number of the second part happens to be the last one of the first. It must not look sent twice.
        assert_eq!(numbers(&joined(&[part(&[(1, START, 3), (1, 0, 4)]), part(&[(1, 0, 4), (1, 0, 5)])]), 1), [3, 4, 5, 6]);
    }

    #[test]
    fn packets_without_anything_keep_the_last_number_and_the_clock_mark_stays() {
        let mut empty = packet(1, 0, 9);
        // Only an adaptation field, which says that the clock starts over.
        empty[3] = 0x20 | 9;
        empty[4..6].copy_from_slice(&[183, 0x80]);
        let second = [empty.clone(), packet(1, START, 9), empty].concat();
        let out = joined(&[part(&[(1, START, 4)]), second.clone()]);
        assert_eq!(numbers(&out, 1), [4, 4, 5, 5]);
        assert_eq!(out[PACKET + 3] & 0xf0, 0x20);
        assert_eq!(out[PACKET + 4..PACKET + 6], [183, 0x80]);
        assert!(same_media(&out[PACKET..], &second));
    }

    #[test]
    fn filler_damaged_packets_and_anything_else_are_left_alone() {
        let odd = [packet(0xff, 0x1f, 3), packet(1, 0x80, 7), packet(1, START, 0)].concat();
        let out = joined(&[part(&[(1, START, 8)]), odd.clone()]);
        assert_eq!(out[PACKET..PACKET * 3], odd[..PACKET * 2]);
        assert_eq!(number(&out[PACKET * 3..]), 9);
        for other in [b"ID3 packed sound".to_vec(), vec![], odd[..odd.len() - 1].to_vec()] {
            assert_eq!(joined(&[part(&[(1, START, 8)]), other.clone()])[PACKET..], other[..]);
        }
    }

    #[test]
    fn a_file_gives_its_last_numbers_back() {
        let path = std::env::temp_dir().join(format!("maglev-ts-{}", std::process::id()));
        // More than one block, and a head that is no packet.
        let long: Vec<u8> = (0..3000u32).flat_map(|i| packet(1, 0, (i % 16) as u8)).collect();
        let data = [b"head".to_vec(), part(&[(2, START, 6)]), long].concat();
        std::fs::write(&path, [&data[..], b"cut off"].concat()).unwrap();
        let mut state = Numbers::of(&File::open(&path).unwrap(), data.len() as u64);
        let _ = std::fs::remove_file(&path);
        let mut next = part(&[(1, START, 0), (2, START, 0), (3, START, 4)]);
        state.go_on(&mut next);
        assert_eq!([1, 2, 3].map(|id| numbers(&next, id)), [[8], [7], [4]]);
    }

    #[test]
    fn only_the_numbers_may_differ() {
        let one = part(&[(1, START, 0), (1, 0, 1)]);
        let mut other = one.clone();
        other[3] = 0x10 | 7;
        assert!(same_media(&one, &other));
        for at in [1, 2, 4, 300] {
            let mut changed = other.clone();
            changed[at] ^= 1;
            assert!(!same_media(&one, &changed), "{at}");
        }
        assert!(!same_media(&one, &one[..PACKET]));
        assert!(!same_media(b"\x47ab\x10", b"\x47ab\x11"));
    }
}
