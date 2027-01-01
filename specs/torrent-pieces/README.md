# Torrent pieces

A torrent comes in pieces. Each one is fetched from other people in blocks, written, and checked against its hash. Maglev saves a list of the pieces it has, so it can go on after a restart without reading every file again. Two things can go wrong. The saved list can name a piece that a power cut then takes away (`SavedPieces.tla`), and a piece can end up in no list at all, so the download stops just short of the end until Maglev restarts (`PieceOwner.tla`).

Check it:

```bash
node scripts/check-models.js specs/torrent-pieces
```

## States

```mermaid
stateDiagram-v2
  state "Waiting in the queue" as Queue
  state "Being fetched by one peer" as Flight
  state "All blocks written, being checked" as Checking
  state "Checked, in memory" as Have
  state "Files synced to the disk" as Synced
  state "Named in the saved list" as Saved
  [*] --> Queue
  Queue --> Flight: a peer takes it
  Flight --> Flight: a faster peer steals it
  Flight --> Queue: the peer chokes us or goes, or you pause (written blocks stay)
  Flight --> Checking: the last block arrives
  Checking --> Queue: the check or the read fails, or you pause (all blocks again)
  Checking --> Have: the check passes
  Have --> Synced: a save starts
  Synced --> Saved: the list is written
  Have --> Queue: Android closes Maglev or the power goes
```

## Rules

| Rule | In plain words |
|---|---|
| `SavedIsOnDisk` | The saved list never names a piece whose bytes a power cut could still take. |
| `NeverForgotten` | A wanted piece is always waiting, being fetched, being checked, or had. |
| `NoWaitOnAChoke` | No piece waits for a peer that won't send it. |
| `QueuedHasMissingBlocks` | Whoever takes a piece from the queue has at least one block to ask for. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `SavedPieces-DataFirst.cfg` | Copy the list, sync the written files, write the copy. After a failed sync, add no piece until a restart. | Ships. |
| `SavedPieces-NoSync.cfg` | Sync the list and never the files. What Maglev did before. | `SavedIsOnDisk` breaks. |
| `SavedPieces-SnapshotLast.cfg` | Sync the files, then write the list as it is by then. | `SavedIsOnDisk` breaks: a piece arrives between the two. |
| `SavedPieces-SyncAgain.cfg` | Try again after a failed sync. | `SavedIsOnDisk` breaks: Linux counts the dropped bytes as written, so the second sync says all is well. |
| `SavedPieces-CheckUnsynced.cfg` | Save the result of a full check without a sync. | `SavedIsOnDisk` breaks: the check read bytes that were only in memory. |
| `PieceOwner-StaysInFlight.cfg` | A piece stays in flight, marked, while it is checked. A choke gives it back with its written blocks. | Ships. |
| `PieceOwner-TakenOut.cfg` | Take the piece out of flight before its check. What Maglev did before. | `NeverForgotten` breaks on a pause or a failed read during the check. |
| `PieceOwner-FlagOnly.cfg` | A choke only stops new requests. What Maglev did before. | `NoWaitOnAChoke` breaks. |
| `PieceOwner-KeepsAll.cfg` | Keep the written blocks even when all of them are written. | `QueuedHasMissingBlocks` breaks on a pause during the check: the next peer would ask for nothing, for ever. |

## Actions and the code they stand for

`LQ` is `native/maglev-core/vendor/librqbit/src`.

| Action | Code |
|---|---|
| `PieceArrives` | `LQ/torrent_state/live/mod.rs` `process_received_chunk`; `LQ/storage/filesystem/fs.rs` `pwrite_all_vectored` notes the file after the write, before the piece counts as had |
| `SaveStarts` | `LQ/torrent_state/live/mod.rs` `try_flush_bitv`; `LQ/bitv.rs` `flush` and `drop` copy the list |
| `FilesSynced`, `SyncFails` | `LQ/bitv.rs`, the flusher task; `LQ/storage/filesystem/unsynced.rs` `sync` |
| `ListWritten` | `LQ/bitv.rs`, the flusher task |
| `MaglevOpens` | `LQ/torrent_state/initializing.rs` `validate_fastresume` |
| `MaglevOpensAndChecksAll` | `LQ/torrent_state/initializing.rs` `check`, `sync_checked_files` |
| `PeerTakes`, `PeerSteals` | `LQ/piece_tracker.rs` `reserve_piece`, `try_steal` |
| `BlockArrives` | `LQ/torrent_state/live/mod.rs` `process_received_chunk`; `LQ/piece_tracker.rs` `begin_check` |
| `CheckPasses`, `CheckFails`, `ReadFails` | `LQ/torrent_state/live/mod.rs` `process_received_chunk`, each in one hold of the state lock |
| `PeerChokes`, `PeerUnchokes` | `LQ/torrent_state/live/mod.rs` `on_i_am_choked`, `on_i_am_unchoked` |
| `PeerGoes` | `LQ/torrent_state/live/mod.rs` `on_peer_died` |
| `YouPause` | `LQ/torrent_state/live/mod.rs` `pause_locked`; `LQ/piece_tracker.rs` `into_chunks`; `LQ/chunk_tracker.rs` `maglev_requeue` |
| `YouResume` | `LQ/torrent_state/live/mod.rs` `TorrentStateLive::new` |
| `AndroidWritesBack`, `AndroidKillsMaglev`, `ThePowerGoes` | Android or the phone does these. No Maglev code runs. |

## What the model leaves out

- A file system that can't sync at all. Maglev goes on as before there, because failing would check the whole torrent on every start.
- A memory card that says a sync is done when it isn't.
- Bytes that a failed sync dropped but that can still be read. A full check in a new run, before Android lets go of them, would take them as good. The disk has just reported an error by then.
- A file that can't be reached for a moment, such as on a card taken out. The list is then saved without the new pieces, and the next save tries again.
- Files you delete. The start-up check finds them.
- Which piece or peer comes first. It doesn't change where a piece can end up.
- A file turned off while one of its pieces is in flight. The piece is then not put back in the queue.
