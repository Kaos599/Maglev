# YouTube playlist downloads

When a user pastes or shares a YouTube playlist link (or switches to the playlist from a watch link with `&list=`), Maglev fetches the playlist's item list cleanly without downloading every video's formats upfront, lets the user pick one target quality (`1080p`, `720p`, `480p`, `360p`, or `Audio only`) and toggle individual videos, and then resolves and adds the selected entries sequentially until complete or cancelled.

Check it:

```bash
node scripts/check-models.js specs/video-playlist
```

## Rules

| Rule | In plain words |
|---|---|
| `OnlySelectedQueued` | Unticked playlist entries are never added to Transfers. |
| `DisjointOutcomes` | Every processed entry counts once (added or failed, never both). |
| `CancelStopsQueuing` | Tapping Cancel stops further per-video resolves and adds cleanly. |
| `DoneAccountsForSelected` | Completing an uncancelled batch processes every ticked entry. |
| `TypeOK` | Every variable holds its documented values. |

## Files checked

- `VideoPlaylist.cfg` (`DESIGN = "checked"`): passes all invariants.
- `QueueUnselected.cfg` (`DESIGN = "queueAll"`): fails `OnlySelectedQueued` because unticked entries still get queued.
