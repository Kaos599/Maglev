use std::future::Future;
use std::io::Read;

use crate::http_dl::stream::ts::same_media;

#[derive(Clone, Copy)]
pub(crate) struct Checkpoint {
    pub done: usize,
    pub bytes: u64,
    pub total: usize,
    pub last_len: Option<u64>,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum Failure<E> {
    Mismatch,
    Fetch(E),
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct VerifiedPosition {
    pub done: usize,
    pub bytes: u64,
    pub last_len: u64,
}

/// Compares a part with the candidate items in writer order and returns its append position.
/// The caller verifies the part's physical role, keeps the source and checkpoint stable,
/// and supplies each item in the same representation the writer would append.
pub(crate) async fn verify<E, F: Future<Output = Result<Vec<u8>, E>>>(
    local: &mut (impl Read + Send),
    held: Checkpoint,
    candidate_total: usize,
    init_items: usize,
    mut fetch_item: impl FnMut(usize) -> F,
) -> Result<VerifiedPosition, Failure<E>> {
    if held.done <= init_items
        || held.done > held.total
        || held.total != candidate_total
        || held.bytes == 0
        || held.last_len.is_some_and(|len| len == 0 || len > held.bytes)
    {
        return Err(Failure::Mismatch);
    }

    let mut remaining = held.bytes;
    let mut buffer = [0; 188 * 43];
    let mut last_len = 0;
    let mut media = false;
    for index in 0..held.done {
        let item = fetch_item(index).await.map_err(Failure::Fetch)?;
        last_len = item.len() as u64;
        // A server may have nothing in its last segment. Something must still show that this is the same video.
        if (last_len == 0 && (index < init_items || index + 1 != held.total)) || last_len > remaining {
            return Err(Failure::Mismatch);
        }
        for expected in item.chunks(buffer.len()) {
            // Pieces of whole packets, so the packet numbers, which may have been moved, are found in them.
            let actual = &mut buffer[..expected.len()];
            local.read_exact(actual).map_err(|_| Failure::Mismatch)?;
            if !same_media(actual, expected) {
                return Err(Failure::Mismatch);
            }
        }
        remaining -= last_len;
        media |= index >= init_items && last_len > 0;
    }

    if remaining != 0
        || !media
        || held.last_len.is_some_and(|saved| saved != last_len)
        || local.read(&mut buffer[..1]).map_err(|_| Failure::Mismatch)? != 0
    {
        return Err(Failure::Mismatch);
    }
    Ok(VerifiedPosition { done: held.done, bytes: held.bytes, last_len })
}

#[cfg(test)]
#[path = "continuity_tests.rs"]
mod tests;
