# Start restored torrents

Start all uses the instance receipt from each fresh restore. The native resume
admits a paused torrent or releases a pending magnet. A completed torrent
subject to Stop when done and a torrent already released can settle without a
new start. This includes a staged torrent whose files were moved to its chosen
folder at Stop when done. A deleted, replaced or expired instance settles as unavailable.
Storage holds, a recheck replacing the same armed instance, and other
temporary errors keep their receipts for the next attempt.

The model checks both receipts in a batch and allows a held item to recover
after another item settles. It abstracts identity and admission checks as row outcomes. A pending magnet
can enter publication before its next attempt. A paused row can enter a
recheck or staged import before its next attempt.

| Rule | What it checks |
|---|---|
| `AccurateStartCredit` | The credited starts match new admissions. |
| `TerminalReceiptsRetired` | Settled receipts leave the retry list. |
| `UnsettledReceiptsRetryable` | Every unsettled receipt stays in the retry list. |
| `UnavailableIsSeparate` | Stale instances count as unavailable and receive no start credit. |

`Resume` pairs the engine outcome in `engine/control.rs` with its settlement
in `utils/backup/import.ts`. `BeginChange` represents handle publication from
`engine/add.rs`, ordinary recheck detachment, or a host staged import.
`Recover` represents a temporary refusal clearing while the same receipt stays
valid. The negative configurations count an unheld no-op as a start, keep a
stale receipt on the retry list, or treat publication, recheck or staged import
as terminal absence. `TorrentStartPublicationTrace` finds a refusal during
publication followed by a credited start for that receipt.

```sh
node scripts/check-models.js specs/backup-torrent-start
```

TorrentReply models a Start all attempt whose native start may complete before its reply is lost. A later manual pause survives because that target is no longer offered to the group retry. A confirmed refusal remains available for an explicit retry.
