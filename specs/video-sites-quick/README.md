# Video links: the Quick card, the playlist queue and Add multiple links

You share a video link (YouTube, Facebook, Twitch clips and so on) and a card opens at once over the app you shared from: a big picture, the title, **Download** and **More options**. Download works before the video is read. The card closes, and Maglev reads and adds the video in the background. A playlist link always opens **Choose videos**, and the picked videos are added one by one by a queue that survives Android closing Maglev. **Add multiple links** uses the same queue for a list of links of any kind (video pages, file links, magnets), with Undo for a few seconds after Add.

A read belongs to its holders. Most reads use a yt-dlp process. Public Spotlight reads use the same holder and result lifecycle with an HTTP lookup. The things that can go wrong are about those reads and about work that outlives the card: a read nobody waits for keeps running, a second share starts a second read, a slow site never gets read, a Download tap disappears when Android closes Maglev, a card left open adds from expired file links, a playlist is added without asking, a Stop doesn't stop, a full disk takes 24 paused downloads, a restart adds a video twice, a rate limit on one site stops links on another, or Undo removes a download you already had. The models check each of these.

The browser only checks qualities early after you choose **Check qualities early** for that provider. Permission lasts until you turn it off or the browser screen unmounts. After two seconds on an eligible page, the browser can make one plain read without your account. It may use mobile data. Private and sign-in tabs are excluded. Finding files works with this option off (`EarlyRead.tla`).

Check it:

```bash
node scripts/check-models.js specs/video-sites-quick
```

For a public Spotlight link, `VideoSites.snapchatPage` returns the matching clip or a read error. It does not create another holder or an account file. The last holder leaving sets `killing` and stops the connection. `SnapchatSpotlight.bounded` stops waiting even during DNS resolution. The model tracks ownership of the logical read, not when a system resolver returns. `SnapchatTest` checks cancellation and timeouts. `VideoSitesTest` checks that the resulting file survives format selection.

`CheckWait.tla` models a manual update caller and its worker: `Start` includes a rejected thread launch, `Reply` maps to `CheckWait.await` returning its result or null, and `Leave` maps to timeout or interruption. `CheckWaitEscape.cfg` rejects an exception escaping instead of settling. A late worker may finish after a caller leaves without changing its reply. The model assumes a rejected launch did not start work and abstracts multiple callers and Android bridge scheduling. `CheckWaitTest` exercises the actual launch seam, retry, interruption and shared late worker.

## States

The card (`QuickCard.tla`, the design that passes):

```mermaid
stateDiagram-v2
  state "Checking the link…" as Checking
  state "Card: reading (Download on)" as Reading
  state "This site is taking too long" as Slow
  state "Card: the video" as Video
  state "Playlist card" as Playlist
  state "Error card" as Error
  state "The server is busy" as Busy
  state "Background job (on disk)" as Job
  state "Download options" as Options

  [*] --> Reading: you share a link on a known video host
  [*] --> Checking: you share any other link
  Checking --> Reading: the server says page, or 403
  Checking --> Busy: the server says 429 or 503 (no read)
  Reading --> Video: the read finds a video
  Reading --> Playlist: the read finds a playlist
  Reading --> Error: the read fails
  Reading --> Slow: 60 s pass (a known site)
  Reading --> Error: 20 s pass on a page the server check called a page or 403 (the read is killed)
  Slow --> Video: the late answer lands
  Slow --> Error: 3 minutes pass (the read is killed)
  Slow --> Reading: you tap Try again (the old read is killed)
  Reading --> Job: you tap Download (the job takes the read over)
  Slow --> Job: you tap Download (the job takes the read over)
  Video --> Job: you tap Download (the job reads again if the answer is 10 min old)
  Job --> [*]: added, or a notification with the reason and an action
  Reading --> Options: More options (the read goes with it)
  Slow --> Options: More options (the read goes with it)
  Video --> Options: More options (read again there if 10 min old)
  Options --> [*]: a video: Download; a playlist: Choose videos; an error or 3 minutes: Try again
  state "Add a link: reading" as AddRead
  [*] --> AddRead: you tap Get info on Add a link
  AddRead --> Options: the read finds a post with photos (the screen is replaced; the read is cached, so Options doesn't read again)
  AddRead --> [*]: you leave first (the finished read opens nothing)
  Playlist --> [*]: Choose videos (the queue below)
  Error --> [*]: Open in Maglev's browser, then the found stream opens the stream sheet
  Reading --> [*]: you close the card or share again (the read is killed)
```

The queue (`PlaylistQueue.tla`):

```mermaid
stateDiagram-v2
  state "Choose videos (all ticked)" as Picker
  state "Reading an entry" as ReadingE
  state "Adding (on disk)" as Adding
  [*] --> Picker
  Picker --> Waiting: Download N videos (the queue is written to disk)
  Waiting --> ReadingE: next entry
  ReadingE --> Adding: found, and the free space checked
  ReadingE --> Waiting: read failed, or 90 s passed (the entry's result is saved)
  ReadingE --> Waiting: this file exceeds the card format limit
  ReadingE --> Full: too little free space for its size
  Adding --> Waiting: added (paused if the disk filled meanwhile), or already in Maglev
  Waiting --> Full: a download paused with storage_full (every entry left: "not added: storage full")
  Full --> Waiting: space is free, Try again
  Waiting --> Stopped: you tap Stop adding (the read is killed)
  Waiting --> Done: every picked entry has a result
  Done --> Waiting: Try these with my account (that site's entries run again)
  Adding --> Adding: Android closes Maglev; on restart, look in Transfers first
  ReadingE --> Waiting: the site stops itself (its other entries: "stopped by the site"; other sites carry on)
  Waiting --> WaitWifi: Wi-Fi only, no Wi-Fi
  WaitWifi --> Waiting: Wi-Fi is back
  Waiting --> Undoing: Undo ("undoing" written before any remove)
  Done --> Undoing: Undo, within a few seconds of Add
  Undoing --> Undone: every download this batch added is removed (also across a restart)
```

The early read (`EarlyRead.tla`):

```mermaid
stateDiagram-v2
  state "Video page open" as Open
  state "2 s passed" as Waited
  state "Early read running" as Reading
  state "Answer cached" as Cached
  [*] --> Open: you open one video's page on a listed site
  Open --> Waited: 2 s pass with consent on a public page
  Waited --> Reading: the site is under its cap (never with the account)
  Open --> [*]: leave before timer
  Reading --> Cached: cacheable answer
  Reading --> [*]: failure or uncached answer
  Reading --> [*]: leave and drop the holder
  Cached --> [*]: leave or use the cached answer
```

The queue's states for a batch are the same, plus "Waiting for Wi-Fi", "undoing" and "undone". Entries that aren't videos go first, then the videos. Before an entry is marked "adding" it is looked up in Transfers, in a playlist queue as in a batch: found, it is "already in Transfers" ("Already in Maglev" on Choose videos) and the queue never adds or removes it, so adding the same playlist again adds only the videos that are new. A download that failed (`error`) is not in Transfers for this look-up: adding the list again reads that page afresh and adds it anew, or tries the failed download again when the engine refuses its link as the same.

## Rules

Card (`QuickCard.tla`):

| Rule | In plain words |
|---|---|
| `ReadsDieOrBelong` | Every yt-dlp process still alive belongs to the card, the job or Download options, or is being killed. Closing, replacing or giving up on a card never leaves a read running. |
| `OneLiveReadPerCard` | At most one card read is alive and not being killed. A second share replaces the card. |
| `OnlyCurrentReadShown` | The card shows only the answer of the read it waits for, never one from an earlier link or try. |
| `LateAnswerReplacesSlowCard` | While the card says "This site is taking too long", its read is still running, so a late answer replaces that card. |
| `ActionsStayOn` | Download and More options stay on while the card reads, also after 60 s, and on every new card, not only the first of a run. |
| `NoReadOnBusy` | A link the server called busy (429, 503) is never read. A page or a 403 is. |
| `PlaylistAlwaysPicked` | A playlist is never added without Choose videos. |
| `NoDownloadWithoutQuality` | With "Ask each time", nothing is downloaded before you pick a quality. |
| `BackgroundEndsVisible` | A Download tap is never dropped: it ends on an added download or a notification. |
| `JobAddedOnce` | Android closing Maglev between the job's add and its "added" on disk never adds the video twice. |
| `OneReadPerCard` | Download options never reads a link again while a fresh read of it exists. |
| `OptionsShowsItsAnswer` | Download options shows the video form only for a link that is a video. A playlist goes to Choose videos, an error gets its message and Try again. |
| `NoStaleHandoff` | No download starts from a read result 10 minutes old or older: not from the card, not from Download options. |
| `NoBrowserLoop` | The stream-only error's way out (Maglev's browser, then the found stream) never leads back to the same error. |
| `ErrorMapping` | Every answer maps to one card, an unknown code to "Couldn't read this video", and a read never closes the card by itself. |
| `ErrorHasWayOut` | Every error card offers something besides Close. |
| `UndoLeavesNothing` | Download right away: after Undo on the bar, no download from that job is in Transfers and none is ever added, whatever state the job had reached. |
| `OneJobPerLink` | Download right away: at most one live job per page link, also when one link is shared twice from two apps at once. |
| `PageReadEnds` (liveness) | A guess on a page that isn't a known video site never reads for ever: it answers, fails, or gives up at about 20 s. |
| `SlowSiteStillShown` (liveness) | A slow site's answer reaches the card after 60 s, unless you leave. |
| `DownloadTapEnds` (liveness) | A Download tap, or a share the bar confirmed, ends: added, a notification says why not, or you took it back (Undo, Cancel), even after Android closed Maglev. |
| `OptionsReadEnds` (liveness) | Download options never waits for ever: its read answers, or the 3-minute limit ends it. |
| `KilledReadsDie` (liveness) | Every read Maglev kills does die. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

Queue (`PlaylistQueue.tla`):

`PlaylistLookahead.tla` covers the two reads that can overlap inside one queue step. `Read` reserves the current and adjacent playlist entries in `ReadSlots`, shared with Quick jobs. `Finish` leaves the second answer in memory until its turn. Only the head can `Commit` through the ordinary space, duplicate and cancellation checks. `Drop` forgets the answer on a stop, a different run or a restart. Mixed batches, private lists and posts keep their original order of reads. A queue that explicitly requested an account can start on that site with a live grant. `VideoSites.withPolicy` checks the grant again for every entry.

Caption links for public pages stay in `CaptionLinks` for up to five minutes of reuse. The [OkHttp client](https://square.github.io/okhttp/4.x/okhttp/okhttp3/-ok-http-client/) sends no credentials and follows no redirects. A missing, expired or unusable selection falls back to the existing extractor. The subtitle staging states stay the same.

| Rule | In plain words |
|---|---|
| `OnlyPickedAdded` | No entry you didn't tick is ever added. |
| `StopMeansNoMoreAdds` | After Stop adding, nothing more is added, not even the entry that was being read. |
| `NoAddAfterUndo` | After Undo, nothing more is added. |
| `StorageFullStopsQueue` | A full disk costs at most the one entry already past its checks (it waits in Transfers as "Storage full"). Then the queue stops, adds nothing more, and says "not added: storage full" for the rest. |
| `ProcessDeathMidAdd` | Android closing Maglev between "adding" and the engine's answer never adds an entry twice: not a video, a file link or a torrent. |
| `AllPickedAccountedFor` | When the queue ends, every picked entry has a result. |
| `ListStoppedNeverAdded` | An entry its site stopped before its turn was never added. |
| `OtherSitesUnaffected` | A rate limit or sign-in problem on one site stops only that site's entries. An entry on another site, or one that isn't a video, is never stopped by it. |
| `RestCanGoOn` | What a playlist or a board never reached because its site stopped it can always go on: a button on the screen runs it, whatever the reason was and whatever became of the entry that failed. |
| `FullListKept` | What a full disk kept out of Transfers stays in its list: Done never forgets it, only Remove does. |
| `UndoRemovesOnlyOwn` | Undo never removes a download this batch didn't add: not one that was in Transfers before, not one added from elsewhere while the batch waited, also after Android closed Maglev at "adding". |
| `AddedIsInTransfers` | An entry that says "added" is in Transfers (outside an undo, which removes it before writing "removed"). The photos of one Instagram post are entries of one queue, so a photo is never counted as saved because another photo of the same post was. |
| `QueueFinishes` (liveness) | A running queue always ends (done, stopped, full or undone) or waits for Wi-Fi. Each entry's read has a time limit, so one stuck site can't hold it. |
| `UndoCompletes` (liveness) | An undo always finishes: the batch ends undone with nothing it added left in Transfers, even when Android closes Maglev between removes. |
| `HeldMeansNothingRuns` | A queue a restore started held (`paused` in the saved queue) adds every download paused: nothing it added runs until Start all. |
| `StartedWereAdded` | Only downloads the queue added (and has not removed) are ever started by it. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

The liveness rules are checked with `FairSpec`: Maglev's own steps (a process starting, a kill landing, a site that answers, a timer, the job and the queue moving on, Undo's removes, the network callback while Wi-Fi is on, the service restarting) happen once they can. Your taps, Wi-Fi coming back, other adds and Android closing Maglev get no such promise.

The queue model checks a batch of three links: a video on site A, a video on site B and a torrent. The same rules also hold, checked by hand, with a file link in place of the site B video (183,122 states) and with two videos on site A and one on site B (856,530 states).

Early read (`EarlyRead.tla`):

| Rule | In plain words |
|---|---|
| `NoReadInPrivate` | A private visit owns no early read. A previous public holder may still be stopping. |
| `NoAccountForEarly` | The early read is always the plain read, never the account's. |
| `CancelOnLeave` | A running early read belongs to the page on screen, or is being killed: leaving the page stops it. |
| `Consent`, `Delay` | A live read requires permission and two elapsed seconds until cancellation begins. |
| `OncePerVisit` | At most one start per uninterrupted eligible visit. |
| `Cancelled` | After leaving, each pending stop completes under weak fairness per holder. |
| `CapPerSite` | One site starts only a few early reads. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `QuickCard.cfg` | The shipped card. | All rules hold in 3,835,504 states (two shares, three reads plus the job's). |
| `QuickCardLive.cfg` | The shipped card, liveness. | Holds in 69,694 states (one share). |
| `ShareDirect.cfg` | The shipped design with Download right away on: a share with no card writes its job under the lock that checks for a live job of the same link; Undo keeps an in-memory record of an add already done. One card read, so TLC stays quick (three reads already fill its time budget for the card alone). | All rules hold in 619,118 states (two shares). |
| `ShareDirectLive.cfg` | The same, liveness. | Holds in 7,393 states (one share). |
| `AddLinkHandoff.cfg` | The shipped design with the Add a link hand-off on: the screen's own read, a post with photos handed to Download options on the cached answer, and leaving before the answer. Two reads and one share. | All rules hold in 84,719 states (one share, two reads). |
| `DedupeOutsideLock.cfg` | The share checks "is a job for this link live?" in one step and writes its job in another. | `OneJobPerLink` breaks: two shares of one link both check, then both write. |
| `UndoOnlyDeletesFile.cfg` | Undo deletes the job file but keeps no record of an add already done. | `UndoLeavesNothing` breaks: the job adds just before you tap Undo, and the download stays. |
| `DropWithoutKill.cfg` | Closing the card stops listening but leaves yt-dlp running (1.2's `resolve` has no process id). | `ReadsDieOrBelong` breaks in 2 steps: you share a link and close the card. |
| `KillOnce.cfg` | `destroyProcessById` is called once. | `ReadsDieOrBelong` breaks in 3 steps: you close the card before the process started, the call misses, the process starts. |
| `CardPerShare.cfg` | No `singleTop` and no `CurrentCard`: each share opens its own card. | `OneLiveReadPerCard` breaks in 2 steps: two shares, two reads. |
| `AnyAnswerShown.cfg` | Reads carry no id. | `OnlyCurrentReadShown` breaks in 4 steps: the first link's answer lands on the second link's card. |
| `DropLateAnswer.cfg` | A hard 30 s limit that drops the read. | `LateAnswerReplacesSlowCard` breaks in 2 steps: a slow site can never be read. |
| `ReadOn429.cfg` | The quiet read also runs after 429 or 503. | `NoReadOnBusy` breaks in 2 steps. |
| `ArmedDownload.cfg` | Download while reading is held in the card's memory and acts on whatever comes back. | `PlaylistAlwaysPicked` breaks in 4 steps: the link is a playlist and every video is added. |
| `OneTapAnyPlaylist.cfg` | The playlist card adds the whole list. | `PlaylistAlwaysPicked` breaks in 4 steps. |
| `SilentJob.cfg` | The background job lives in memory. | `BackgroundEndsVisible` breaks in 3 steps: you tap Download and Android closes Maglev. |
| `ReadsAgain.cfg` | More options always reads again. | `OneReadPerCard` breaks in 2 steps. |
| `OptionsAssumeVideo.cfg` | Download options opens the video form whatever its read answers (the first draft of this model). | `OptionsShowsItsAnswer` breaks in 4 steps: More options while reading, and the link is a playlist. |
| `StaleHandoff.cfg` | Download options uses a read however old. | `NoStaleHandoff` breaks in 6 steps: 10 minutes pass and you tap Download. |
| `CardNeverStale.cfg` | The card's answer never goes stale (the first draft). | `NoStaleHandoff` breaks in 5 steps: the card sits open 10 minutes and you tap Download. |
| `SlowDisables.cfg` | Download and More options turn off on "This site is taking too long" (the first draft). | `ActionsStayOn` breaks in 2 steps. |
| `OneJobEver.cfg` | The job never goes back to "none", so Download works once per run (the first draft). | `ActionsStayOn` breaks in 4 steps: share, Download, share again, the first job ends. |
| `JobResumeBlind.cfg` | After a restart, a job left at "adding" adds again (the first draft had no step for this). | `JobAddedOnce` breaks in 7 steps: the add reached the engine just before Android closed Maglev. |
| `StreamToPageRead.cfg` | Today's `pickFile`: a found stream on a video-site page goes back to a read of the page. | `NoBrowserLoop` breaks in 7 steps: stream-only error, browser, play, tap the stream, the same error. |
| `UnknownCloses.cfg` | An unknown error code closes the card. | `ErrorMapping` breaks in 3 steps. |
| `PlaylistQueue.cfg` | The shipped queue (a video on site A, a video on site B, a torrent). | All rules hold in 505,392 states (the queue held or not). |
| `PlaylistQueueLive.cfg` | The shipped queue, liveness. | Both hold in 505,392 states. |
| `MemoryQueue.cfg` | The loop inside a screen. | `AllPickedAccountedFor` breaks in 3 steps: you start the queue and Android closes Maglev. |
| `QueueAfterStop.cfg` | Stop marks what's waiting but lets the current entry finish. | `StopMeansNoMoreAdds` breaks in 7 steps: an entry is added after Stop. The same entry also breaks `AllPickedAccountedFor`; the .cfg leaves that out to show the add itself. |
| `TrustsRefusal.cfg` | The queue waits for `addDownload` to refuse on a full disk (the first draft). The engine never refuses: it adds the download paused with `storage_full`. | `StorageFullStopsQueue` breaks in 13 steps: two entries are added onto a full disk. |
| `ResumeBlind.cfg` | After a restart, an entry left at "adding" is added again straight away. Safe for a torrent (the core refuses a hash it holds), not for a video or a file link. A lookup that compares the raw page link, while the engine saved it with a secret-looking query cut off, misses the same way. | `ProcessDeathMidAdd` breaks in 13 steps: the add reached the engine just before Android closed Maglev. |
| `SharedPageLink.cfg` | The photos of one Instagram post are queue entries that all carry the post's own link. The shipped queue gives each one the post link with its place in it (`?img_index=N`). | `AddedIsInTransfers` breaks in 17 steps: a photo is left at "adding" when Android closes Maglev, and after the restart the look finds another photo of the post and calls it added. |
| `IgnoresHold.cfg` | A restored queue adds its downloads without the pause. | `HeldMeansNothingRuns` breaks in 6 steps: every restored video starts at once. |
| `NoItemLimit.cfg` | An entry's read has no time limit. | `QueueFinishes` breaks: a site that never answers holds the queue for ever. |
| `PlaylistQueueOneSite.cfg` | The shipped queue as a playlist: two videos on one site. | All rules hold. |
| `RestLeftBehind.cfg` | After a rate limit, Try again runs only the entry that failed. | `RestCanGoOn` breaks: the site stops the list at its first video, and nothing runs the second any more. |
| `AccountByFailure.cfg` | Try these with my account shows only while an entry failed for want of one. | `RestCanGoOn` breaks: the site stops the list at its first video, that one is tried alone and goes in, and no button runs the second. |
| `DoneDropsFull.cfg` | Done on a list that filled the storage forgets it. | `FullListKept` breaks: the disk fills, the queue ends, you tap Done, and nothing can try the rest again. |
| `WholeListStops.cfg` | The playlist rule kept for a batch: a rate limit or sign-in problem on one site stops every entry left and ends the queue. | `OtherSitesUnaffected` breaks in 6 steps: site A rate-limits and the site B video is stopped with it. |
| `UndoInMemory.cfg` | Undo writes only Stop adding and keeps the list of what to remove in the screen. | `UndoCompletes` breaks: Android closes Maglev while undoing, the batch is left stopped, and the downloads it added stay. |
| `EarlyRead.cfg` | Two providers with independent grants, two starts each, new visits during pending stops. | All rules hold in 988 states. |
| `ForeignConsent.cfg` | Use one provider’s permission on another site. | `Consent` breaks in 4 steps. |
| `WrongKill.cfg` | An old stop clears the new holder. | `OldStopIsolated` breaks in 10 steps. |
| `Transport.cfg` | One queued frame message, three document identities and two redirect hops. | `CurrentFrame` and `NoLaterHop` hold in 90 states. |
| `FrameDelivery.cfg` | One frame and its replacement, three visits, two URLs or an empty player, one delayed report, one manual reset and an optional shared item. | `CanRecover`, `SharedKept`, `Detached` and `Visible` hold in 4,278 states. |
| `EmptyReset.cfg` | Skip the final empty report after clearing sent keys. | `CanRecover` breaks after 4 steps. |
| `LostDetach.cfg` | Retain the removed frame’s rows. | `Detached` breaks after 3 steps. |
| `LateDetached.cfg` | Accept a report after the reply channel leaves. | `Detached` breaks after 3 steps. |
| `StaleRows.cfg` | Append every declaration even after withdrawal. | `CanRecover` breaks after 5 steps. |
| `SharedRow.cfg` | Discard an independent hit with the frame row. | `SharedKept` breaks after 4 steps. |
| `LostRescan.cfg` | Reset only the main scan. | `CanRecover` breaks after 3 steps. |
| `LostRebind.cfg` | Suppress a declaration reported under an expired nonce. | `CanRecover` breaks after 3 steps. |
| `OldFrame.cfg` | Keep accepted URLs after clearing the tracker. | `CanRecover` breaks after 4 steps. |
| `LateFrame.cfg` | Accept a delayed report after navigation. | `CurrentFrame` breaks in 3 steps. |
| `LateHop.cfg` | Follow a redirect after Stop during the first hop. | `NoLaterHop` breaks in 3 steps. |
| `NoConsent.cfg` | Start without opting in. | `Consent` breaks in 4 steps. |
| `RepeatRead.cfg` | Start again after the first answer on the same visit. | `OncePerVisit` breaks in 6 steps. |
| `NoCancelOnLeave.cfg` | Leaving the page leaves its early read running. | `CancelOnLeave` breaks in 5 steps. |
| `PrivateEarlyRead.cfg` | A private page gets its early read too. | `NoReadInPrivate` breaks in 4 steps. |
| `AccountEarlyRead.cfg` | The early read may fall back to the account. | `NoAccountForEarly` breaks in 4 steps. |
| `FileCheck.cfg` | One link, a site the reader knows or not, every answer of the check, before or beside the read. | Every rule holds. |
| `FileCheckDecides.cfg` | An error, silence, JSON or a script from the check ends the matter. | `PageGetsItsRead` breaks. |
| `FileCheckUnknownReads.cfg` | A link of no known site is read after an error too. | `UnknownEndsAtOnce` breaks: a dead link takes 20 s more to say so. |
| `FileCheckReadsAgain.cfg` | A late answer of the check starts a second read. | `OneRead` breaks. |
| `FileCheckDropsAnswer.cfg` | A read that finds nothing puts its own message over the check's. | `AnswerKept` breaks: a JSON file can no longer be saved. |
| `FileCheckFileWaits.cfg` | The read beside a slow check is waited for even when the check says file. | `FileNeverWaits` breaks. |
| `FileCheckReadsBusy.cfg` | A busy server's page is read. | `LeftAlone` breaks. |
| `FileCheckReadsPaywall.cfg` | A page behind a paywall (402) is read. | `LeftSaid` breaks: a video found there would be offered with no word of the paywall. |
| `FileCheckErrorWins.cfg` | The reader's own error replaces what the check said, a file too. | `FileKept` breaks: a phone whose reader doesn't start can't save a JSON file from these sites. |
| `FileCheckErrorFirst.cfg` | The reader's error is shown while the check is still out. | `ErrorWaits` breaks: a ZIP that answers after 9 s is never offered. |
| `FileCheckJobForgets.cfg` | Download tapped during the read makes a job that isn't told about the file. | `FileKept` breaks: the job ends on "no video". |
| `FileCheckJobNeverAsks.cfg` | A job whose Download was tapped before the server answered ends on how its read ended. | `ErrorWaits` breaks: a ZIP that answers after 9 s is lost to a tap at 6 s. |
| `FileCheckSavesData.cfg` | A job or a batch entry saves JSON after a time-out, a rate limit or a sign-in. | `NoDataForMedia` breaks: a data file lands in Transfers in place of the video. |
| `FileCheckDropsAnyFile.cfg` | The same care taken with every type of file. | `FileKept` breaks: a named ZIP is lost to a time-out. |
| `FileCheckOptionsNeverAsks.cfg` | More options during a slow check asks nothing after its read. | `ErrorWaits` breaks: the file the server names a second later is lost. |
| `FileCheckOptionsForgets.cfg` | More options hands on the link and the read, not the file. | `FileKept` breaks: a JSON file can't be saved any more. |
| `FileCheckListWins.cfg` | A playlist on the page replaces a file. | `FileKept` breaks. |
| `FileCheckLateNo.cfg` | A paywall said after the video was found takes the video away. | `FoundStays` breaks: the reader met the same address and found the video. |
| `NoSiteCap.cfg` | One site starts early reads without a cap. | `CapPerSite` breaks in 14 steps. |

## Actions and the code they stand for

Each action is one function in the code, under one lock at most. Where the code does two things in a row with another thread able to step in between, the model has two actions. `KT/` is `modules/maglev-engine/android/src/main/java/com/maglev/engine/`.

The queue is written (`KT/videosites/PlaylistQueue.kt`; its lock is `VideoWork.lock`). Every step that ends entries (Stop, Undo, storage full, a site stopping itself) looks an entry at "adding" up in Transfers under the lock first: the add runs under the same lock, so none is in flight, and found means it went in (`added`), not found means it gets the ending.

| Action | Code |
|---|---|
| `YouOpenPicker`, `YouToggle` | Choose videos (Select all, Clear and Pick a range are several toggles). |
| `YouTapAdd` | `PlaylistQueue.start` (bridge `linkQueueStart` for a batch): the queue saved, synced, under the lock, before the screen closes. |
| `YouRetryWithAccount(s)` | `PlaylistQueue.retryWithAccount` (bridge `videoQueueRetryWithAccount`), for one site: under the lock, on a done queue, that site's entries that ended on `SITE_NEEDS_LOGIN` or `SIGN_IN_MISSING` and the ones it stopped go back to waiting, its entry in `stoppedSites` is cleared, and the queue runs again. Offered while an entry asks for an account, and as long as entries wait in a playlist that stopped for want of one (`canTryWithAccount`). Not offered when the site stopped itself for another reason (a rate limit, private browsing, the cookies file, a browser that can't share its sign-in). The account's grant is modelled in [`specs/video-sites-cookies/QueueAccount.tla`](../video-sites-cookies/QueueAccount.tla). |
| `YouRetryFailed(again)` | `PlaylistQueue.retryFailed` (bridge `videoQueueRetryFailed`): under the lock, on a playlist queue that is done, the entries that failed or took too long (only one when the screen names it, and only when that one failed or took too long) and, when it names none, the ones the list stopped itself before reaching (`BatchRules.restGoesOn`; the button then says Resume) go back to waiting, and the queue runs again. A stop's reason is cleared once none of its entries is left stopped. Entries that were added keep their result. The reason it stopped doesn't matter: what it never reached has not failed, and if the site still refuses, the first read stops the list again. Entries that need an account, and the rest of a list that stopped for want of one, run only while the queue's revocable grant remains; otherwise they are left to Try these with my account. A stopped queue starts a new queue with entries not added. |
| `YouRetryFull` / `FreeSpace` | After space is freed, `videoQueueRetryFailed` retries the full queue's remaining entries in place, for a playlist and for a batch of links (whose `stoppedSites` it clears). It keeps the entries already added or already in Transfers and does not restore a revoked account grant. `FullRetryConsent.tla` checks the separate consent lifecycle. |
| `YouStartAll` | `PlaylistQueue.startAll` (bridge `videoQueueStartAll`): under the lock the saved queue loses `paused` and the ids of the entries already `added` are taken; they are resumed after the lock is released. The add step reads `paused` from the queue it just loaded under the same lock, so an entry is either added paused and listed, or added after and running. Android closing Maglev between the flag and the resumes leaves some paused in Transfers, each resumable by hand. |
| `YouStop` | `PlaylistQueue.stop` (bridge `videoQueueStop`): under the lock, every entry left `stopped`; then `VideoSites.cancel` on the read. |
| `YouUndo` | `linkQueueUndo`: under the lock, `state = undoing` written synced before any remove, every entry left `stopped`; then `VideoSites.cancel` on the read. Idempotent: on `undoing` or `undone` it does nothing. |
| `UndoRemove`, `UndoMarkRemoved`, `UndoEnds` | The removes, one per entry at `added` that isn't `preexisting`: `EngineHost` remove (a torrent with only the data this batch fetched, a download with its partial file; a missing id is fine), then `removed` written through an update that works outside `running`; with none left, `state = undone`. `VideoWork.busy` and `nextRunning` count `undoing` as live, so after a restart the runner finishes them. |
| `YouDismiss` | `videoWorkDismiss`, refused (`INVALID_STATE`) while `undoing`. |
| `YouDone` | `done` in `app/choose-videos.tsx`: `videoWorkSeen` (only the notification goes) while `keepsWaiting` says entries wait for space or for their site, else `videoWorkDismiss`. A list from a private tab is always dismissed. |
| `KillLands` | The read throws CANCELLED; `runEntry` returns. |
| `QueueChecksPause` | `loop`: `diskFull()` (a download paused with `storage_full`), then `storageFull` under the lock. |
| `NextEntry` | `runEntry`: the next waiting entry, every entry that isn't a video before the videos. A video is read, a file link probed, a torrent goes straight to the check. |
| `QueueWaitsNetwork`, `NetworkKick` | Wi-Fi only and no Wi-Fi: `state = waitingNetwork` under the lock (not busy, so the service may stop); the network callback the transfer rules use sets it back to running and kicks the runner. |
| `ResumeAdding` | `runEntry`: an entry at `adding` is settled first. A video page is looked up in `nativeListTorrents` by its page link (compared as the engine saves it), a file link by its `origin` mark (`<queue>:<entry>`); then `update(added)` or the entry runs again. A torrent is added again: `DUPLICATE` from the core means added. Anything that was in Transfers before was caught before `adding`, so a match is this queue's own. |
| `EntryReadAnswers`, `EntryTimeLimit` | `VideoSites.resolve` returning or throwing (the 90 s timer cancels it), then `update(failed / timeout)` under the lock. |
| `ListStopsItself(why)` | `VideoSites.resolve` throwing a code every later entry on that site would get too (`SITE_RATE_LIMITED`, `SIGN_IN_PRIVATE`, `SIGN_IN_MISSING`, `SIGN_IN_FILE_UNREADABLE`, `SIGN_IN_BROWSER_UNSUPPORTED`), then `PlaylistQueue.stopItself` under the lock while the queue runs: the entry's failure, `listStopped` for every entry left on the same site (`VideoHosts.siteOf(entry.url)`, since a rate limit names no site), the code saved in `stoppedSites`, and the runner carries on. A playlist is one site, so it ends there. `why` is `account` for `SIGN_IN_MISSING`, else `other`. |
| `SpaceCheck` | `QuickShareAdd.lowSpace(estBytes)` when the size is known, then `storageFull` for low space or `markEntryFailed` for the FAT32 limit under the lock. |
| `MarkAdding` | Under the lock: the entry looked up in Transfers (a torrent by its info hash, a file by its full link, a video by its page link); found, `duplicate` with `preexisting: true`; else `update(adding)`. |
| `EngineAdds` | Under the lock: the queue still runs, `EngineHost.addDownload` with `origin` (or `addTorrent`), the result saved. |
| `RunnerSeesStop` | Any `update` that finds the queue no longer running returns false, and `runEntry` returns. |
| `QueueEnds` | `loop`: no entry left, `state = done` under the lock. |
| `DiskFills` | Not Maglev: the disk fills, and a download that was running may pause with `storage_full`. |
| `WifiFlips` | Not Maglev: Wi-Fi goes or comes back. |
| `SomeoneElseAdds` | Not this queue: the same link added with Add a link or a share, before the review list or while its entry waits or is read. |
| `AndroidKillsMaglev`, `MaglevRestarts` | Android does these. The restart is `RestartPolicy` starting the service, then `VideoWork.resume`. |

The card is `KT/share/QuickVideoFlow.kt` (drawn by `QuickShareCard.renderVideo`) and its job is `KT/videosites/VideoJobs.kt`, with the same rule of one function per action:

| Action | Code |
|---|---|
| `YouShare` | `KT/share/QuickShareActivity.onCreate` and `onNewIntent` (`launchMode="singleTop"` from `plugins/withShareIntents.js`), with a `CurrentCard` holder that finishes the older card and kills its read. The host and path list comes from `constants/videoHosts.json`. |
| `YouClose`, `YouTryAgain` | `QuickShareActivity.onDestroy` calls `QuickVideoFlow.kill`; `QuickVideoFlow.tryAgain` kills the old read and starts a fresh one. |
| `ProcessStarts`, `KillerTries` | `KT/videosites/VideoSites.resolve`: `YoutubeDL.execute(request, processId, null)`; the kill calls `YoutubeDL.destroyProcessById(processId)` and repeats every 200 ms until `execute` returns. For public Spotlight, `snapchatPage` starts a bounded lookup. On cancellation `PhotoReader.Stop` disconnects its tracked request and `checkStop` ends the wait. |
| `ReadAnswers` | Public Spotlight returns the trimmed matching `VideoObject` or a read error through the same holder. Other video reads use `execute` returning, or throwing `YoutubeDL.CanceledException` after a kill (no card for that). The built info comes from `KT/videosites/VideoSiteInfo.kt`. |
| `PageGiveUp` | `QuickVideoFlow.pageGiveUp`, the timer a read of an unlisted page (`via` "page") gets in place of the 60 s and 3-minute ones. The card's wait ends at the deadline even when another caller shares the read (the card drops only its own hold, and a late answer is ignored because `readId` is 0); the Add a link screen races its wait against the same deadline. The error also names the site: a listed one by its own name, any other from the page address the read settled on (`VideoHosts.displayName`). |
| `SixtySecondsPass`, `HardLimit`, `OptionsHardLimit` | `QuickVideoFlow.sixtySeconds` and `hardLimit`, timers started after `VideoSites.prepare` (yt-dlp's init) returns; Download options' timer comes with that screen. |
| `ServerAnswers` | `QuickShareAdd.askServer` (`EngineHost.probeUrl`). A page or a 403 comes back as an error with no final URL, so the quiet read reads the shared link; busy shows the busy card. |
| `YouPickQuality`, `YouTapDownload` | `QuickVideoFlow.pickQuality` and `download`. Download calls `VideoJobs.create` (fsync, then `VideoSites.handOver` of a running read) before the card closes; a card answer 10 minutes old is written as a job with no answer (`waiting`), so the job reads again. |
| `JobStartsRead`, `JobHardLimit`, `JobAdds`, `JobLooksUp` | `VideoJobs.startRead`, `read` (its 3-minute timer), `add` and `lookUp`, one runner thread per job under the foreground service. `add` is the add and the result written under `VideoWork.lock`; endings post on the "Problems" channel and keep a line on Transfers, the post made under the same lock as the saved failure (and only while the job still exists), so a Cancel lands wholly before or after it. `read` checks that the job still exists and reserves its read in one `VideoWork.lock` step, so a Cancel between `startRead` and the reservation stops the read before it starts. `lookUp` runs for a job saved at `adding` by an earlier process, and compares page links the way `ResumeAdding` does. |
| `YouTapMoreOptions`, `OptionsReadsAgain`, `YouDownloadFromOptions`, `YouRetryOptions`, `YouLeaveOptions` | The Download options screen (`app/download-options.tsx`, `videoSitesOptions`): it joins the card's running read, or takes the card's answer with its age and reads again (with `fresh`, past the 10-minute read cache) when it's stale. `YouTapMoreOptions` is `QuickVideoFlow.moreOptions` (the card's hold moves to an options id under `readsLock`) and then, in the screen's call, `VideoSites.resolve` with `takeOver`: the claim of the reservation, the hand-over to the screen's id and the cache read are one step under one lock, so a cancel lands before it (the read never starts) or after it (the read dies). `OptionsHardLimit` is the screen's timer, counted from the card's read start (`since`), plus `VideoSites.limitRead`, which kills the read at the same limit inside the engine. |
| `YouChooseVideos` | The playlist card's Choose videos. |
| `YouGetInfo`, `AddLinkAnswers`, `YouLeaveAddLink` | The Add a link screen's own read (`app/add-download.tsx`, `videoSitesOptions`; `AddLinkHandoff.cfg`). `YouGetInfo` is the read starting: a read of its own, with its own id, owned by the screen. `AddLinkAnswers` is the answer landing while the screen is open (`addRead` is not 0, the model's form of `!leftRef.current`): a post with photos is replaced by Download options through `router.replace` with `from=add-link`, `account=on` and `private=1`, and Options opens on the answer that read cached (`handoff` is fresh), so it starts no read of its own (`OneReadPerCard`), and a hand-off that is 10 minutes old is read again as everywhere else (`NoStaleHandoff`). Any other answer stays on Add a link. `YouLeaveAddLink` is the screen's cancel (`videoSitesCancel` on its read id): the read is killed, and an answer that lands after it opens nothing because `leftRef` is set (`ReadsDieOrBelong`). Android closing Maglev kills the screen and its read with the rest. A post with photos is a video-kind answer in the model, since only the kind of answer decides where the screen goes. |
| `YouOpenBrowser`, `YouTapFoundStream` | The error's Open in Maglev's browser; `app/browser.tsx` `pickFile` and `utils/browser/mediaHit.ts` send `item.stream` to `StreamSheet`. |
| `CardGoesStale`, `HandoffGoesStale` | No code: time passes. The card and Download options keep the time their answer came. |
| `YouShareDirect` | `QuickShareActivity` with Download right away on and a quality set: `VideoJobs.createDirect`, which checks for a live job of the same page link (`VideoWork.pageLinkMatches`) and writes the new one in one `VideoWork.lock` step, then starts the service. The bar (`KT/share/QuickShareBar.kt`) shows only after it returns. A card on screen is replaced, as with any share. |
| `ShareWrites` | No code: the rejected design's second step. |
| `YouUndo`, `YouCancel` | `VideoJobs.cancel` (Undo on the bar; Cancel on a live job's banner in Transfers, bridge `videoWorkCancel`): under the lock, the job file deleted, or the added download's id taken from the in-memory record; after the lock, `VideoSites.cancel` on the read and `EngineHost.removeDownload(id, deleteFiles = true)`. |
| `BarCloses` | The bar's timer (4 s, or the accessibility timeout, never more than 30 s), a tap outside it, Back, or Open. |
| `RecordExpires` | No code: 30 s pass after the add (`VideoJobs.RECENT_ADD_MS`). |
| `AndroidKillsMaglev` | Android does this. The bar and the in-memory record die with it; Cancel in Transfers still works on the job on disk. |
| `Done` | No code. Nothing more happens. |

In `CompletedPrivateOptions.tla`, `Take` hands the private Quick card's one account answer to Download options. `Refresh` is that answer turning ten minutes old, by the screen's own timer or by a tap on Download. The card's yes was for that one answer, so without a choice on this screen (`allowed`) the next read would leave the account out. The form then stays as it is, nothing starts, and a notice says the choice expired and offers it again (`UseAgain`, `accountRanOut` in `app/download-options.tsx`). `CompletedPrivateOptionsSwaps.cfg` reads without the account and starts that download, which breaks `NoQuietSwap`.

In `OptionsSoundRefresh.tla`, `Tap` records the sound of the selected row, its kind and quality, and whether the person chose Add to queue. The tap can start a read or join a check already running. `Refresh` compares the new row in Download options with the one at the tap. The language, audio description and rank must still match. A new URL or a change between playlist and file does not change the sound. When the site names no language on either read, the same kind of row and the same quality pick go on: nothing the person saw has changed, and a question they can't answer would come back every ten minutes. A language that came or went, another quality of an unnamed sound, and an address that holds several languages while the row names none (`shared`, `sharedStreamSoundConflict` in the code) require review. `Confirm` is a fresh tap on the new selection. Only then can `Start` submit an unverified replacement. `OptionsSoundRefreshSilent.cfg` catches starting it without review, `OptionsSoundRefreshLoose.cfg` letting a missing language on one read stand for any sound, and `OptionsSoundRefreshStrict.cfg` asking again when neither read named one. The model represents different ranks as different sounds.

The early read is the browser's (`EarlyRead.tla`, `app/browser.tsx`):

| Action | Code |
|---|---|
| `YouOpen` | `earlyCandidate` in `utils/browser/earlyRead.ts` checks the visible, committed HTTPS video page. Blocked, failed, private and sign-in pages cannot opt in. The screen’s `earlySites` holds provider permission. `earlySite` compares the exact provider again. Only direct routes for YouTube, Vimeo, Snapchat Spotlight, Instagram Reels or TV, Facebook videos, TikTok, Twitch clips, Bilibili and VK qualify. Profiles, ambiguous posts, playlists and unresolved short links remain manual. |
| `TwoSecondsPass` | `scheduleEarlyRead` waits two seconds after eligibility and consent. It rechecks ownership, tab, address, foreground and privacy before dispatch. |
| `StartRead` | `earlyStart` allows five starts per provider per rolling ten minutes across screens. Each timer calls `videoSitesResolve(url, id, false, 'off')` once with its own `early-<n>` holder. |
| `YouLeave` | Changing page, tab, visibility, eligibility or consent ends the visit. Cleanup clears the timer and calls `videoSitesCancel(id)` for an outstanding read. |
| `KillLands` | `VideoSites.cancel` drops the reservation even before dispatch or releases the active holder. Only the last holder stops the process. |
| `ReadAnswers` | Success or failure releases the screen's reference. A later tap can use a cacheable answer for ten minutes. |

`scripts/test-browser-ui.js` exercises the timer, stale callbacks, cleanup and rolling window. `scripts/test-video-sites.js` checks the browser wiring. The visit model samples the provider set at initialization. A change in eligibility ends the active visit. A provider and start number identify a unique holder within the bounded window. An old stop may finish during another read or private visit without changing that visit. The cap failure now needs only 14 steps because the next visit can start before cancellation completes.

The separate `Transport` check in the same module keeps the visit variables fixed. `Request` and `Stop` map to the native redirect loop and the last holder’s `photoStop.stop()`. The shared stop tracks and disconnects the connection. Early reads never enter short-link resolution. `Report`, `Navigate` and `Deliver` map to isolated frame messages, document nonce rotation and `FrameScan.parse`. `EarlyReadTest` uses fake HTTP connections and actual frame parsing. These checks do not establish Android callback order, cancellation latency or third-party reader behavior.

### The file check and the page read

`FileCheck.tla` follows one link from "is this a file?" to what is shown, on Add a link, the Quick card and a batch entry. A site may answer that question with an error, with nothing, or with JSON or a script although its page holds a video. For a link that may be a page of a site the reader knows, such an answer is not the end: the page is read once. Only a video or sound really found replaces a file; a playlist or pictures don't. One case waits: a job or a batch entry saves what it ends on with nobody there to look at it, so JSON, a script, XML or plain text is not saved as the media while the page was never really read (`Doubtful`). What the check said is shown when the read finds nothing, and nothing the reader says is shown before the check has answered. A video that was found stays offered, also when the check says no after that.

| Action | Code |
|---|---|
| `known` | `mayBeReaderPage` (`utils/readerSites.ts`) and `ReaderSites.mayBePage` (Kotlin): the host is one in `constants/readerSites.json` or `constants/videoHosts.json`, and the address names no file. A cloud share link never is, and neither are a company's other hosts, such as its mail. No `*.` entry stands for a host people sign in on (a label `accounts`, `login`, `passport`, `signin`, `auth`, `sso` or `id`). |
| `CheckAnswers` | `afterCheck` and `ReaderSites.afterCheck` sort the answer. `file`: save it. `page`: read the page. `final`: show it. `busy` stands for 429, 509, 529 and a plain 503, `paywall` for 402, 407 and 451, `gone` for 404 and 410, `signIn` for 401, 511 and every answer about the phone's own network. All but the 503 stay that whatever page comes with them; a 403 or 503 with a check for a person is `page`. `noAnswer` is also an engine that didn't start or took all the time (`QuickShareAdd.noAnswer`). On the card a late answer comes in through `onServerAnswer`. |
| `LateAnswer` | Add a link has stopped waiting for the check once `readSite` shows a video. On the card `onServerAnswer` changes nothing when the flow no longer guesses (`guessing`). |
| `SlowCheck` | After 5 s the read starts beside the check: `CHECK_ALONE_MS` on Add a link, `ASK_MS` (`giveUp`) on the Quick card. The check goes on, for 15 s in all. A batch entry never starts early: its check ends first. |
| `Tap("download")` | Download on the Quick card. `Host.knownFile` is saved with the job (`file`), and `VideoJobs.addKnownFile` adds it when the read finds no video or sound. `ReaderSites.isData` and `ReaderSites.notRead` are `Doubtful`: the job fails with the read's code and keeps `file`. |
| `TryAgain` | `VideoJobs.retry` on such a job. The file stays on it, so a page that now proves to hold nothing ends on the file. |
| The job's `noSession` | Whether private browsing held the browser's sign-in back at the tap is saved with every job (`noSession`), so the file never gets the normal session later, and the page is read without your account. It changes no state: a page that asks for an account ends the read as a failed one. |
| `AsksAgain` | After Download: `Host.asking` is saved with the job (`askFile`) when the server hadn't answered by the tap. `VideoJobs.askForFile` then asks it once, for 15 s, after a read without a video. It takes a file and nothing else: after any other answer the job says how its read ended. A Try again reads again, and asks again. |
| `Tap("options")` | More options on the Quick card. When the server named a file, or hasn't answered yet, the route carries `file=1`, and `startRead` on Download options ends a read without a video on Add a link (`endOnFile`). That screen asks the server, once, and doesn't read the page (`readBefore`). `private=1` (private browsing was open at the tap) reads and opens it as a private link. When the server names no file, Add a link shows how that read ended (`ended`); a `Left` answer is said in the server's own words. |
| `ReadFinds` | The quiet read, at most 20 s, found a video or sound that Maglev can save. Pictures alone, a stream that can't be saved and an http address are `ReadEnds("error")`. |
| `ReadEnds`, `Over` | Add a link: `readSite` hands back what it would show (`ReadEnd`), and `submit` shows it only when the check named no file. The card: `Host.readOver` and `QuickShareAdd.shownOf`. A batch: `runVideo` runs `instead`, for a file (`file = true`) after a refusal too, unless the page was never really read, and the site's other links go on. After a rate limit no more pages of that site are read (`stopSite`), and the files it names are still added, JSON and scripts aside. A playlist is `ReadEnds("list")` on the card and in its job; Add a link and a batch take it as a page with no video. |

The reader's own words for a lock, a live stream or a block are `ReadEnds("error")`: they are shown over an error of the check, never over a file. A sign-in, a rate limit, a time-out, no connection and a reader that doesn't start are `ReadEnds("failed")`: the same, but a job or a batch entry then doesn't take data for the media either. In the check's own answer only JSON and scripts lead to a read. XML and plain text count as `text` only for a job that asks after its read.

**Why 403 is read and 402 is not.** 401, 402, 407, 429, 451, 509, 511, 529 and a plain 503 say what stands in the way, and 404 and 410 say that nothing is there, so they are said as soon as they come. No read is started after one, and a read already running beside a slow check is stopped. Only a video found before such a late answer stays offered: the reader met the same address and got it. The price is a page that answers 404 and still holds a video: in a test of one link for each of 854 sites, 2 of 90 did. A 403 gives no reason. In that test 54 sites refused the plain check with it, and 6 of them gave the reader's own request the page. The same went for 4 of 32 sites that showed the plain check a check for a person (`SITE_CHECK`, with a 403 or 503). The read is one more ordinary request. It solves no check, so a sign-in, a paywall or a check that also stands in front of the reader ends the read without a video, and is said. The longest wait is 25 s on Add a link and on the card (5 s alone, then 20 s), where a check of 15 s followed by a read of 20 s would be 35 s.

QuietReader covers Add a link after `NOT_A_FILE` or `LINK_REFUSED`, and after an unclear answer above that is an error.
`submit` starts a quiet `readSite` and shows the original probe error for an
unknown reply, no video, or a deadline. A reader that failed to start shows
installation help and Try again. A pending restore shows restart guidance
and Back. The rejected designs lose either recovery message or allow an
unknown reply to replace the original probe error. The callback checks in
`scripts/test-video-sites.js` cover both probe outcomes.

## What the model leaves out

- **The Undo window.** Undo is offered for about 8 s after Add; the model lets you tap it at any time before the batch is dismissed.
- **Another add of the same link at the worst moment.** The model lets the same link be added from elsewhere until its entry is marked "adding". In the second between that mark and the engine's answer, or between an undo's remove and its "removed" on disk, an add from elsewhere followed by Android closing Maglev could be taken for the batch's own. File links and videos avoid it when the look-up uses the `origin` mark; a torrent by hash cannot tell.
- **Seconds.** 8 s, 20 s (an unlisted page), 60 s, 3 minutes, 90 s and 10 minutes are events, not clocks: "Still reading" at 8 s, "This site is taking too long" at 60 s, the hard limit at 3 minutes, 90 s per queue entry, and a read result goes stale after 10 minutes.
- **The format pick.** Which quality, sound language and sound tier a video gets is a pure function (`VideoSiteInfo`), checked against format lists, not here.
- **yt-dlp's own redirects and embeds.** The host is checked against private addresses before a read. `probe_url` gives no final URL for a page or a 403, so the quiet read reads the shared link, and redirects yt-dlp follows aren't guarded. A known gap.
- **What the engine does, as `dev` has it.** `addDownload` on a full disk answers Ok and the download waits paused with `storage_full` (so the queue and the job check before they add). A page link with a secret-looking query is saved without the secret-looking keys, so a lookup by page link compares the link the same way. The core refuses a second torrent with a hash it holds. The one engine change assumed: `addDownload` saves an `origin` string with the download and lists it, so a file link is found by its batch mark.
- **The read lock** (`YtDlpInstall.reading`) and the yt-dlp updater waiting on it. A kill that lands releases the lock, which `KilledReadsDie` covers.
- **A Files tap.** A single-use [browser pick](../browser-find-videos/README.md) requests qualities in the same plain mode. It can reuse a cached answer or join a surviving plain read. A cancellation that already took the last holder can require a fresh process. No latency is guaranteed.
- **The per-site count's memory.** The shared start history is in memory: a restart starts every site's window again. The model's `starts` never resets, so it checks the cap within one run.
- **Mobile data.** The early read runs on whatever network the page opened on, like a read you asked for. The issue's question of Wi-Fi only is left open.
- **The read slot limit.** A job at `waiting` starts its read only while fewer reads than Active downloads run. It is an in-memory gate on when a read starts and changes nothing on disk.
- **Several jobs at once.** The model follows one job at a time: a new Download waits in the model until the last job ended. Jobs share nothing but the engine, and the app never makes you wait. So a share with no card while a job is live stands for a second share of the same page link; shares of other links each get their own job.
- **Subtitles.** They're fetched at add time and copied next to the video when it finishes; a failure never touches the video's states. Their staging (`SubtitleStaging`) is one lock for the folder's state; a fetch marker with no running fetch (the app was killed) counts as failed.
- **The single-video card's own adds while it's open** (Add a link in the app). That screen adds directly and has no background step. Its read and its one hand-off, a post with photos opened on Download options, are modelled by `AddLinkHandoff.cfg` (the actions table); the rest of the screen is not.
- **Music sites.** A link on YouTube Music, SoundCloud or JioSaavn starts on Audio whatever Save as says, and the Save as row says so. An album, a set or a curated playlist counts as a playlist for Download right away too (it opens Choose videos, never saves one song). Which paths are a song, an album or a set is the host list's `path` and `list` patterns (`constants/videoHosts.json`), checked by one link table in `scripts/test-video-sites.js` and `VideoSitesTest.kt`. No state changes: only the starting chip does.


### Frame delivery

`History` and `ScanAgain` map to tracker resets in `MaglevBrowserView.doUpdateVisitedHistory` and `resetFound`. `ScanFrame` reads the live DOM through `PageScan.sources`. `Receive` checks the captured nonce and reconciles the final live slots in `FoundTracker`. The model treats ordered batches and the subsequent `onFound` flush to `mergeFound` as one delivery. Zero represents no visible video. `other` abstracts a second frame or a network or main page hit present on each visit. `SharedKept` protects that hit. `FoundClassifierTest` checks overlapping owners and removal before flush. `Rebind` clears the frame’s sent keys for the new tracker while preserving document budgets. Only the rejected design uses the old acknowledgement. `ChangeMedia` can occur before or after rebinding, including when A returns after B.

`Withdraw` removes a declaration from the first visit. `ScanFrame` captures the nonce, reply channel and declaration in an immutable message. `ScanAgain` leaves that message in flight. The model serializes the next report behind it, as delivery from one frame is ordered. `forceReport` in `PageScan.finishFrame` sends even an empty final set on a manual reset, including when the window is tiny.

`Detach` represents delivery of a trusted pagehide notification. `FrameScan.Channels.detach` unregisters that channel and reconciles its slots to empty. `Detached` excludes late replies while other owners remain. `Replace` represents a fresh registration. The frame tests exercise removal without media mutations, a replacement, and a cached document returning via pageshow. `FoundClassifierTest` covers overlapping ownership while the replacement is already live. The model assumes WebView delivers pagehide and orders messages per channel. It does not cover a renderer killed before sending the event.

`CanRecover` requires a scan, pending rebind or current report for a missing declaration. `Visible` requires the final stable declaration to remain visible under fair scanning, delivery and binding. The model assumes an allowed visible frame within budget and ordered native replies. `scripts/test-browser-found-files.js` runs the scripts with unchanged, removed and returning media, expired resets, multiple batches and exhausted budgets. Device callback ordering remains unverified.

### Optional engine check

ProbeStart models one library initialization, one optional worker and one cancellation.
Start maps to startOptionalProbe in VideoSites.ensureInit, including failure to launch.
EarlyDone maps to that worker's JsEngine.works call: a yes is kept, and a no is
only unsure, because the check can run out of time beside the unpacking. KeptEarlyFailure
rejects keeping that no for the process. Complete maps to the check a read asks for, whose
answer is kept either way (EngineAnswer). Cancel releases a read, leaving
the process-wide probe alone. Finish maps to YoutubeDL.init returning or failing.
Optional forbids a launch failure from blocking library startup. RequiredProbe
rejects the old dependency. Progress assumes library initialization eventually
returns or throws. Neither process timing nor the platform scheduler is modeled.
ProbeStartTest exercises rejected launches, a late failing worker and which answers are kept.

Two callers wait for readiness. Cancel can withdraw the first. Demand maps to
the synchronized JsEngine.works call on a supported reader after a rejected
launch or an unsure early check. Answer releases callers on a cached result or library error. Progress
assumes a scheduled probe returns and each continuously enabled action runs.
It checks that the second caller can finish even if the first cancels.

### Public Spotlight redirects

SpotlightRoute starts on a share and models one redirect to a public clip, a
clip resolving to a local address, or a destination that fails validation.
Resolve maps to the identity and address checks in VideoSites.fetchSpotlight,
including the stop check after resolution and before an explicit account
handoff. Response maps to the HTTP result and redirect. Stop models the last
holder leaving and PhotoReader.Stop disconnecting an active connection.
Checked forbids opening or handing off a rejected destination. Settles assumes
resolution and response return. DNS scheduling and thread interruption are
outside this model. The production lookup checks up to five destinations.

SpotlightEarlyAccount skips the local check for account requests.
SpotlightNoStop ignores cancellation during resolution. EarlyReadTest checks
both paths, live redirects, unrelated destinations and cancellation while
reading the response or body.

SpotlightAlias checks the redirect host instead of the canonical account host.
The account fixture resolves the two differently and tests Stop during lookup.
## Card file limit

`CardLimit.tla` refines `SpaceCheck` for a known file or video followed by one
that fits. Read and Settle map to PlaylistQueue.runFile and runVideo calling
checkEntrySpace. The running-state check in update or storageFull serializes
settlement with Stop. Restart discards an unfinished probe once and keeps
settled results. Continue is the next successful loop iteration, with no
unrelated failures. Correct rules out stopping the queue for one oversized
entry. Progress requires termination under fair execution, including Stop.

Tap covers a separate QuickVideoFlow card with the same verdict. More options
remains available to change quality or folder. A known format limit cannot
be overridden. The stopAll and override configurations reject the old queue
and card behaviors. The file limit and ordinary shortage are exercised by
the video-sites and quick-share checks. Unknown sizes and other queue races
remain in the general models.

### Choosing a quality and destination

CardChoice refines the verdict used by CardLimit. Select represents one
QuickVideoFlow chip, with a small or oversized single file, an estimate,
extracted audio or joined tracks. Only the oversized single file has a
known output above the limit. Check maps to selectedSpace, VideoJobs and
PlaylistQueue.checkEntrySpace. Again checks a queued job or retry after
a possible default change. An explicit phone or FAT32 folder stays fixed.
Correct covers both false refusals and missed limits. Progress assumes
the selection and checks run. The ask and queue variants skip a check,
defaultOnly ignores the chosen folder and estimate treats input bytes as
output. Ordinary space shortages and Stop remain in CardLimit.

### Private page reads

`PrivatePageRead.tla` follows the privacy captured for one link through a file check, page read, retry and media-options handoff, even if private browsing closes. An unavailable privacy check is treated as private, and leaving while it waits prevents a later read. A private read never uses the normal account by itself: only Try again with my account does (`UseAccount`), for that one link and that one read, and the handoff stays private. A private link's page opens in the browser only while private browsing is on, where its tabs are private (`OpenPage`); otherwise the screens leave the button out. `PrivatePageReadForgets.cfg`, `PrivatePageReadHandoff.cfg`, `PrivatePageReadUnknown.cfg`, `PrivatePageReadLate.cfg`, `PrivatePageReadSticky.cfg` (the press goes on to the next link) and `PrivatePageReadOpensRegular.cfg` demonstrate rejected designs. The model does not represent the browser's native profile detection or the contents of the read. `scripts/test-add-download-private-pages.js` exercises the actual Add a link callbacks.

`CompletedAccountHandoff` models a completed native card read. More options issues a bounded one-use holder only for explicit account use; the private Options read consumes it at the same normalized link. Expiry and replay never restore consent. The Options timer can win after a native answer is ready, in which case the UI drops the answer. These map to `QuickVideoFlow.moreOptions`, `VideoSites.handoffUnclaimedAccount` and its claim in `read`, and `startRead` in `app/download-options.tsx`. The rejected configurations cover loss, wrong link, expiry, replay, late acceptance and persistence.

`ExplicitAccountDuringHandoff` follows an explicit native card retry from reservation through completion. `Tap` represents the native same-link proof in `handoffToOptions` or `hasExplicitCardChoice`. More options can consume a one-use holder and start the same private retry while the original card is still preparing. Download and Add to queue save the proven choice with the job, so `Commit` can survive the card read completing during the save. A failed save keeps the card's ownership. The rejected configurations cover dropping the choice before startup, dropping it during the save, dropping it after a transient reader failure, and carrying it to a different link. Expiry and replay of the Options holder are covered by `CompletedAccountHandoff`.

`CheckedFileFallback` follows the local duplicate check, the final claim and Resume. It maps to `QuickShareAdd.addNamedChecked`, `VideoJobs.addNamedFile` and the core's existing checked-add gate. A queued add makes no transfer request before Resume and a duplicate supplies no Undo ownership. The model starts after any earlier classification probe.

PrivatePostQueue follows a private background job, a completed Photo or All card or a private picker into a queue. Keeping a picker open cannot preserve a revoked account choice. A private read stays private after the tab closes. Opening private browsing before saving also keeps the site out of Stats. An automatic read or the absence of a prompt never proves consent. The explicit choice is for the account site confirmed by the same post read. Site revocation invalidates pending conversions, as does process loss before grant preparation. A published grant follows QueueAccount. Child reads bypass ordinary page and account caches. The list keeps the post's last answer in memory (`VideoSites.ListAnswers`), so its photos are one read and not one each: `Read` and `Answer` are `ticket` and `keep`. `Revoke` is `SignInGrants.revokeLocked`, which also changes the generation the answer is checked against, `End` is `parkQueue` and `revokeQueue`, and `CloseTab` is the last private view closing (`PrivateProfiles.viewClosed`, `PrivateMarker.unmark`). Each drops the kept answer and the right of a running read to leave one. With private browsing closed nothing is kept and every photo is read by itself. The answer belongs to one list and one link; the model has only one of each. The rejected designs keep it past one of these ends, keep a late answer (`Late`), or read the post again for every photo (`Reread`). The model abstracts the same-site check and the grant store's atomic preparation.
