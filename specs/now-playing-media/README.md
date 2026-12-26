# What plays now

The browser's Found list marks the row whose file plays on the page. A page can hold players in several frames, change its address without loading again, and fetch many playlists and segments for one video. The model checks that the mark sits on a file that really plays, stays there while it plays, and goes when it stops.

Check it:

```bash
node scripts/check-models.js specs/now-playing-media
```

## States

```mermaid
stateDiagram-v2
  state "No mark" as None
  state "Marked" as Marked
  state "Plays, but not named" as Unnamed
  [*] --> None
  None --> Marked: a player starts, and only one file can be its own
  None --> Unnamed: a player starts, and a second player or playlist makes it a guess
  Unnamed --> None: it stops
  Marked --> None: it pauses, ends or its frame goes
  Marked --> Marked: the player fetches a variant or a segment
  Marked --> None: the page changes its address
  None --> Marked: the frame answers for the new address
```

## Rules

| Rule | In plain words |
|---|---|
| `OnlyWhatPlays` | Once nothing is on its way, every marked row's file plays. A playlist the tray hides behind its master is never marked. |
| `KeepsMark` | A playing file that its frame can name is marked, through requests, address changes and players in other frames. |
| `ThisPage` | What Maglev holds was reported for the page it shows. |
| `OneRedraw` | However often a page starts and stops a player, the tray redraws once per wait. |
| `NoTrace` | Nothing Maglev does here can be seen by the page. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `PlayingMedia.cfg` | Each frame says what plays, on its own channel, and is asked again after an address change. | All rules hold in all 232,710 reachable states. |
| `RequestMovesMark.cfg` | A variant or segment request replaced what the frame said. | `OnlyWhatPlays` breaks: the mark moves to a row the tray hides. |
| `PageFrameOnly.cfg` | Only the main frame was asked again after an address change. | `KeepsMark` breaks: a player in a frame plays on without its mark. |
| `GoneFrameKept.cfg` | A removed frame kept its entry. | `OnlyWhatPlays` breaks: the mark outlives the player. |
| `FirstPlaylistNames.cfg` | A lone player was named after the first playlist fetched, before it played. | `OnlyWhatPlays` breaks: the page had fetched another video ahead. |
| `AnyPlaylistNames.cfg` | A lone player was named at its first play, whatever else had been fetched. | `OnlyWhatPlays` breaks, for the same reason. |
| `GuessTwoPlayers.cfg` | With two players in one frame, one of their files was named anyway. | `OnlyWhatPlays` breaks: the paused player's file is marked. |
| `LateReport.cfg` | A report made for the last page was still taken. | `ThisPage` breaks. |
| `EveryMessage.cfg` | Every message redrew the tray. | `OneRedraw` breaks: a page can force constant redraws. |
| `PageEvent.cfg` | An event on the page's own document asked the frames again. | `NoTrace` breaks on the first address change. |

## Actions and the code they stand for

`PageScan.kt` holds the script, in `StreamSniff`. The playback part is `PLAYING_JS`.

| Action | Code |
|---|---|
| `PlayerOpens` | `PLAYING_JS` `follow`, on `loadstart` |
| `PlaylistFetched` | `PLAYING_JS` `requested` and `heard` keep the frame's playlists, and `note` which one had requests of its own (`ownsSegment`: anything below its folder, or at the root of a host only numbered media files with its name). No player gets a name here. |
| `PlayOrPause` | `PLAYING_JS` `follow`, and `listOf` for the name (`Named`). A request handed over late can still settle it in a later report, by the same rule. Once given, a name stays. |
| `PlayerRequests` | `PLAYING_JS` `requested`. `MaglevBrowserView.kt` `noteNetwork` has no playback code. |
| `FrameReports` | `PLAYING_JS` `tellPlaying`, on its timer |
| `InnerFrameGoes` | The script's `pagehide` listener sends `gone`. The page or Android removes the frame. |
| `MaglevReceives` | `MaglevBrowserView.kt` `onSniffMessage`, then `PlayingFrames` `report` or `gone`. `StreamSniff.parse` drops a report for another document. |
| `AddressChanges` | `MaglevBrowserView.kt` `updateVisitedHistory`: `resetPageState` clears `PlayingFrames` through `newNonce`, then `bindSniffers` tells every frame |
| `FrameIsBound` | The script's `onmessage`, which ends in `playing.again` |
| `TrayUpdates`, `WaitIsOver` | `MaglevBrowserView.kt` `schedulePlaying` and `tellPlaying`. `components/browser/nowPlaying.ts` `playingIds` picks the row. |

## What the model leaves out

- How a file's address finds its row. That is a pure function (`playingIds`), checked by `scripts/test-browser-playing.js`.
- A WebView without isolated worlds. The playback part is not in the script it gets, so it reports nothing and no row is marked.
- A frame that stops without `pagehide`, such as a crashed renderer. That tears the whole tab's page down, which clears every entry.
- A playlist the frame can't see, such as one a worker fetched or one written into the page. A player that holds one gets no name of its own, but a playlist fetched ahead for another video, with requests below it, can then be taken for it.
- More than 32 players in one frame. Those over the limit wait, and no media source is named while one waits.
- Timing. Between a pause and the next report the mark can be up to two seconds late. The rules that compare it with what plays wait until nothing is on its way.
