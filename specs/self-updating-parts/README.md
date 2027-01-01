# Parts that update themselves: yt-dlp and the ad block list

## Goal

If nobody ships a Maglev release for months, installed apps keep working. Video links depend on yt-dlp, which sites break every few weeks, and ad blocking depends on upstream lists. Both now update straight from their own sources, with Maglev open or closed, and no Maglev server or release in the loop:

- **yt-dlp** comes from yt-dlp's own GitHub release files. Maglev checks each download against the release's `SHA2-256SUMS`, swaps it in only when no video is being read, runs it once, and puts the previous copy back if it doesn't run on the app's Python. Once a copy passed, Maglev compiles it in the background into a second file that starts sooner, and reads run that file while it matches the checked copy.
- **The ad block list** comes from its upstream addresses once a day, in a WorkManager job that runs with Maglev closed. A list that fails a check, or arrives cut short, never replaces the one in use. "Updated 3 h ago" is the time the list passed its checks, written inside the list file, never a file's modification time (which gave "Updated 57 y ago" after a restore).

The list checks use three complementary models alongside the reader and stored-list models.

`ForegroundLists` covers a due foreground opportunity that meets a manual reservation, including a reservation
appearing during network preflight. `Active` records the opportunity, `Done` releases a manual reservation,
`Retry` rechecks eligibility once it is idle, `Off` changes the setting, `Ready` reserves the check, and `Run`
checks the setting again after the runner's network wait; `Cancel` releases the reservation if it was turned off.
These correspond to `createForegroundLists` in `utils/lists/foreground.ts`, the list reducer notifications in
`utils/lists/index.ts`, and the reservation in `runListCheck`. The safe model checks `NoMiss` and `RespectOff`;
the `drop` and `stale` variants deliberately break each rule. It abstracts network success, daily eligibility,
the two rows as one reservation, and listener scheduling; it does not model the Android worker or prove liveness.
The focused JavaScript tests exercise the separate rows, reentry, cancellation and the actual list runner.

```bash
node scripts/check-models.js specs/self-updating-parts
```

## States

The yt-dlp update, as shipped (`YtDlpUpdate.cfg`):

```mermaid
stateDiagram-v2
  state "Idle (a copy that ran is in use)" as Idle
  state "Newer release found" as Checked
  state "Downloaded next to it (yt-dlp.new)" as Downloaded
  state "Checksum matches" as Verified
  state "Previous copy kept (yt-dlp.prev), reads wait" as Kept
  state "Swapped, test run going, reads wait" as Swapped
  [*] --> Idle: Maglev starts (puts yt-dlp.prev back if a test run never finished)
  Idle --> Checked: daily job, Check now, or Update now
  Checked --> Idle: matching bytes, test the installed reader
  Checked --> Downloaded: download
  Downloaded --> Verified: SHA-256 matches SHA2-256SUMS
  Downloaded --> Idle: mismatch, download deleted
  Verified --> Kept: no read running (write lock)
  Kept --> Swapped: one rename
  Swapped --> Idle: --version runs, yt-dlp.prev deleted
  Swapped --> Restored: --version fails, yt-dlp.prev renamed back
  Restored --> Idle: test restored reader or report cancellation
  Swapped --> [*]: Android closes Maglev (next start rolls back)
```

The compiled copy, made from the one in use (the same model):

```mermaid
stateDiagram-v2
  state "Reads run the checked copy" as Source
  state "Compiling next to it, reads go on" as Compiling
  state "In place, not recorded yet, reads wait a moment" as Placed
  state "Reads run the compiled copy" as Compiled
  [*] --> Source
  Source --> Compiling: some time after a read or an update
  Compiling --> Source: fails, doesn't run, or an update came first
  Compiling --> Placed: one rename, only when no read runs
  Placed --> Compiled: both hashes and the Python recorded
  Placed --> Source: Android closes Maglev (no matching record)
  Compiled --> Source: an update, another Python, or the file changed
```

The ad list update, as shipped (`ListUpdate.cfg`):

```mermaid
stateDiagram-v2
  state "List in use, with its update time inside" as InUse
  state "Fetched" as Fetched
  state "Passed the checks" as Checked
  [*] --> InUse: built-in list
  InUse --> Fetched: daily job (Maglev closed), daily check, or Check now
  Fetched --> InUse: broken, too small, or under half the list in use: refused
  Fetched --> Checked: passes
  Checked --> InUse: one atomic write of the domains and the time
```

### Reader startup and Check now

`YtDlpUpdate` assumes the built-in copy runs. `ReaderCheck` separately allows the interpreter to fail for every file, including a previously working installation. It follows one check and one waiter. The two ticks represent time before and at the caller deadline. Settings and Add bound a manual check at four minutes. Add gets failure details with the update result. Settings may read history within the same deadline. Weak fairness of the timer or return assumes the caller gets scheduled. The worker may stall forever. Timing out never releases a worker’s swap lock or cancels its rollback.

| Action | Implementation and checks |
|---|---|
| Choose | `VideoSites.updateLocked` compares the checksum. It can probe the installed reader, install a new one, or fail without any probe. If restoring the old file fails, keep the backup. Under the read lock, refuse to run the reader until startup can restore it. Startup restoration enters the restore path through `verifyRecovery` after library initialization. |
| Probe | `YtDlpInstall.testRun` runs the real interpreter with `--version`. `afterRestore` checks a failed release against the previous reader under the same write lock. Cancellation skips another launch and never marks the release. A failed installed probe clears the checked designation. Settings gives conditional instructions for moving Maglev itself to internal storage. |
| Probe after a failed launch | A wrapped process start error sets `launchFailed`. `YtDlpInstall.afterRestore` still verifies the previous reader. Success returns STOPPED so `VideoSites.updateLocked` leaves the release eligible. Failure returns UNAVAILABLE with startup guidance. `YtDlpInstallTest` checks both outcomes and a genuine nonzero exit. |
| Report | Settings reads saved history for its subtitle only. The notice uses the current worker outcome. |
| Direct | Add uses the current update reply without fetching history. A read maps a failed interpreter launch to retry before considering JavaScript. This pure classification is checked by `ReaderFailureTest` using the pinned library exception and real process failures. |
| Tick, Return | `CheckWait.await` bounds the caller even while the worker waits behind a daily check. Manual callers share that worker. `VideoSiteUpdates` also bounds bridge dispatch and report retrieval. `YtDlpInstallTest` checks timeouts, cancellation, version identity and sharing. `scripts/test-video-sites.js` runs the Settings and Add callbacks with stalled and late replies. The Settings notice never attributes a saved rollback to this tap. |

The check proves execution at probe time only. It cannot prove a website works, that a process obeys a stop request, or that Android allows moving an app. On a disposable test installation check the app storage location, try Check now, move the app to internal storage if offered, check again and retry a permitted video. Keep the download folder unchanged.

## Rules

| Rule | In plain words |
|---|---|
| `NeverRunUnverified` | A read only runs a yt-dlp whose SHA-256 matched the release's sums, or the one that came inside the app. |
| `NoReadSeesHalfSwap` | While a read runs, the file at yt-dlp's path is the whole copy it opened. Python opens the yt-dlp zip again by name for every module it loads, so a swap under a read would break it. |
| `AlwaysAWorkingCopy` | The newest copy that has worked is always on disk: in use, or kept to roll back to. A failed or broken update leaves it. |
| `ReadsRunAWorkingCopy` | A read only runs a copy that works on the app's Python. |
| `CompiledIsTheCheckedCopy` | A compiled copy runs only while the copy in use is the one it was made from, and the updater checked that one and saw it run. |
| `CompilingHoldsNobodyUp` | Compiling never makes a read wait. Only an update's swap and the rename of a finished compiled file do. |
| `KeepLastGood` | The ad list in use passed every check. A failed, broken or cut-short update leaves the last good one. |
| `TimeIsReal` | The "Updated" time is when the list in use passed its checks, never a file's modification time. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| ReaderStartup.cfg | Two callers wait for process-wide initialization or one shared page read. Stop removes an individual holder, Poll observes its departure, and Start delivers the result only to current holders. The separate QuickCard model covers killing the last holder’s page read. Each cancelled caller can stop waiting even when verification stalls. Only the waiter is released. | Independent, CanDetach and Released. |
| KillStartup.cfg | Cancel shared verification with a single read. | Independent breaks in two steps. |
| BlockStartup.cfg | Hold a cancelled caller until startup completes. | CanDetach breaks in one step. |
| `ReaderCheck.cfg` | Require execution and release the waiter by its deadline. | `Execution`, `FreshNotice`, `Bounded`, `Retryable` and `Released` hold in 85 states. |
| `BlameLaunch.cfg` | Mark the release bad after the interpreter failed to start and the previous reader ran. | `Retryable` breaks in 3 steps. |
| `OldReport.cfg` | Announce a historical rollback for a failed check. | `FreshNotice` breaks in 3 steps. |
| `StalledReport.cfg` | Exclude the report from the deadline. | `Bounded` breaks in 4 steps. |
| `HashOnly.cfg` | Trust matching bytes after a failed launch. | `Execution` breaks in 2 steps. |
| `UntestedRestore.cfg` | Trust the restored file despite a failed launch. | `Execution` breaks in 2 steps. |
| `EndlessCheck.cfg` | Leave the caller waiting when the deadline expires. | `Bounded` breaks in 2 steps. |
| `YtDlpUpdate.cfg` | Shipped: checksum, keep `yt-dlp.prev`, swap and test-run under the write lock, roll back on failure and at start-up. Compile the checked copy without the lock, and run the result only while its own hash and the copy it was made from both match the record. | All rules hold in all 2,959 reachable states. |
| `TrustCompiled.cfg` | Run the compiled copy when its own hash is right, without comparing the copy it was made from with the one in use. | `CompiledIsTheCheckedCopy` breaks in 17 steps: a copy is compiled, an update replaces it, Android closes Maglev or the delete fails before the compiled one is gone, and reads go on with the old release. |
| `LockCompile.cfg` | Hold the swap lock while compiling, so no update can land meanwhile. | `CompilingHoldsNobodyUp` breaks in 8 steps: the first update passes, compiling starts, and a video link you open waits until it is done. |
| `IgnoreBackup.cfg` | A failed rollback leaves the rejected reader in place. Let a read run while its backup still exists. | `ReadsRunAWorkingCopy` breaks in 8 steps. |
| `TodayUnverified.cfg` | Maglev 1.0: the library's `updateYoutubeDL` installs the download without checking it. | `NeverRunUnverified` breaks in 6 steps: Maglev gets ready, finds a newer release, the download arrives damaged, the library deletes the old copy and copies the damaged one in, and you open a video link. |
| `TodayHalfSwap.cfg` | Maglev 1.0: the library deletes the yt-dlp folder, then copies the new file in. | `NoReadSeesHalfSwap` breaks in 5 steps: you open a video link, the daily job finds and downloads a release, and deletes the file the read is running. |
| `TodayNoRollback.cfg` | Maglev 1.0: nothing keeps the copy in use. | `AlwaysAWorkingCopy` breaks in 4 steps: the folder is deleted before the new copy is in place. If Android closes Maglev here, the library puts back its built-in copy, a year behind the sites. |
| `NoLock.cfg` | Checksum, `yt-dlp.prev` and rollback, but the swap doesn't wait for a running read. | `NoReadSeesHalfSwap` breaks in 7 steps: you open a video link, and the rename lands while it runs. |
| `UnlockBeforeTest.cfg` | Reads may start again right after the rename, before the test run. | `ReadsRunAWorkingCopy` breaks in 7 steps: a release that fails on the app's Python is swapped in and you open a video link before the test run ends. |
| `NoStartupRollback.cfg` | The rollback happens only when the test run fails, not at start-up. | `ReadsRunAWorkingCopy` breaks in 10 steps: a broken release is swapped in, Android closes Maglev during the test run, Maglev starts, and your next video link runs the broken copy. |
| `ListUpdate.cfg` | Shipped: refuse a list under half the size of the one from the same addresses; the time goes inside the list file. | All rules hold in all 141 reachable states. |
| `ListsTodayTime.cfg` | Maglev 1.0: Settings shows the list file's modification time. | `TimeIsReal` breaks in 5 steps: the list updates, Android closes Maglev, and a backup restore writes the file back with time 0 ("Updated 57 y ago") or the restore's time. |
| `ListsTodayCut.cfg` | Maglev 1.0: a list that still has over 1,000 names is used, however much it shrank. | `KeepLastGood` breaks in 6 steps: a good list is in use, then the server sends one cut short and it replaces the good one. |
| `TimeInMeta.cfg` | The update time in `blocklist.json`, a second write after the list file. | `TimeIsReal` breaks in 3 steps: the new list is written and its time not yet. If Android closes Maglev there, the old time stays with the new list. |

## Actions and the code they stand for

`KT/` is `modules/maglev-engine/android/src/main/java/com/maglev/engine/`.

| Action | Code |
|---|---|
| `MaglevGetsReady` | `KT/videosites/VideoSites.kt` `ensureInit`: `YtDlpInstall.recover` (renames `yt-dlp.prev` back, deletes `yt-dlp.new`) under the write lock, then `YoutubeDL.init`, which copies the built-in copy only when the path is empty. |
| `ReadStarts`, `ReadEnds` | `VideoSites.resolve`: `YtDlpInstall.reading { YoutubeDL.execute(...) }` (read lock). |
| `CheckFindsNewer` | `VideoSites.update` → `YtDlpRelease.latest` (the redirect of `releases/latest/download/SHA2-256SUMS` names the tag; the sums file gives the `yt-dlp` hash), compared with `YtDlpInstall.runningSha256`. Equal bytes require a successful installed probe before reporting `current`. A hash that already failed its test run (`badSha`, with its reason in `badReason`): skipped by the background check (a timeout gets one more automatic try, counted in `badTries`), then tried again only by Check now (`manual`). Callers: `VideoSitesUpdateWorker` (daily and "soon"), the module's `videoSitesUpdate` (Check now, the card's Update, the add screen's Update now). |
| `Download` | `YtDlpRelease.download` into `yt-dlp.new` in the same folder, with connect and read timeouts, a size cap and a free-space check, synced to disk. |
| `ChecksumChecked` | `VideoSites.update`: `got != latest.sha256` deletes the download. |
| `KeepPrevious` | `YtDlpInstall.install`: `writeLock().tryLock(2 min)`, then the copy in use is copied to `yt-dlp.prev.tmp`, synced, renamed to `yt-dlp.prev`. |
| `Swap` | `YtDlpInstall.install`: `Os.rename(yt-dlp.new, yt-dlp)`. |
| `TestRunPasses`, `TestRunFailsRollBack` | `YtDlpInstall.testRun` (`yt-dlp --version` through `YoutubeDL.execute`, stop requested after 60 s with `destroyProcessById`; must print the version read from the zip). Pass: delete `yt-dlp.prev`, record `installedSha`. Fail (an error or a timeout): rename `yt-dlp.prev` back and test it. Only after it runs, record `badSha` with `badReason`, `badKind` and `badTries`; a later pass clears them. A run that ends for a reason that isn't the release's (a cancel Maglev didn't cause, the process not starting, out of memory) rolls back without marking the release. |
| `CheckFindsSame` | `VideoSites.updateLocked` with equal bytes: `probeInstalled` passes, then `installedSha` is written. |
| `ReadStarts` (which file) | `YtDlpCompiled.run` inside the read lock: `accepts` compares the SHA-256 of the copy in use and of `yt-dlp.compiled`, and the Python now unpacked, with the record in the status file. Any mismatch runs the checked copy. |
| `CompileStarts`, `CompileStops` | `YtDlpCompiled.afterRead` and `soon` → `make`, on its own low-priority thread, 15 s later and once nothing downloads or is being read. At most 3 tries per copy, counted in the record first. Python hashes the bytes it is about to compile and stops when they aren't the checked ones. The result must print the version before it goes on. |
| `CompiledPlaced`, `CompiledRecorded` | `YtDlpCompiled.place`: `YtDlpInstall.ifIdle` (`tryLock()`, which never waits in line), `Os.rename`, then `writeStatus`. |
| `CompiledDamaged` | Anything that changes the file's bytes. Its SHA-256 is taken again whenever its size or time changes. |
| `TodayDeletesOld`, `TodayCopiesNew` | Rejected design: youtubedl-android 0.18.1 `YoutubeDLUpdater.update` (`FileUtils.deleteDirectory`, then `FileUtils.copyFile`). No longer called. |
| `Fetch` | From 1.4 the ad list is the browser's filter lists, modelled in [`filter-lists`](../filter-lists/) and kept by `KT/browser/filters/FilterStore.kt`, which keeps both rules here (a refused copy never replaces the one in use; the time is written with the text, at the swap). The rows below describe 1.3 and older. `KT/lists/ListsUpdateWorker.kt` (daily, unmetered, Maglev closed) and the app's own check (`utils/lists/index.ts` `updateAdList`, `runListCheck`) → `KT/browser/BlocklistStore.kt` `update` → `fetchOrMirror` (a raw.githubusercontent.com address falls back to its jsDelivr copy). |
| `Check` | `BlocklistStore.update`: `BlocklistParser.requireEnough` and the size caps (as before), and the new rule: same addresses and under half the domains of the list in use throws `LIST_INVALID`. The signed sources file: `utils/lists/check.ts` (signature, schema, serial), unchanged. |
| `WriteList` | `BlocklistStore.update`: the list file with `# updated-at: <ms>` as its second line, written by `writeAtomic` (temp file, fsync, rename). `load` reads the time back with `updatedAtOf`. |
| `WriteMeta` | Rejected design. `blocklist.json` still holds the addresses and the ETag/Last-Modified values; a kill before it is written only costs one full fetch next time. |
| `TimePasses`, `AndroidKillsMaglev`, `MaglevStarts`, `AndroidRestoresBackup` | Android does these. No Maglev code runs. WorkManager starts Maglev's process for the daily jobs. |

## What the models leave out

- **Network rules.** "Update on mobile data" is the WorkManager constraint on the yt-dlp job (unmetered unless it's on); the ad list job always needs an unmetered network. Wi-Fi only and VPN only are checked before any download (`BrowserGovernance.blockedReason`). Check now and Update now are the person's own request, so they may use mobile data. Guards on when an update may start can't break a rule about what it does.
- **Several reads at once.** The read lock is shared, so many reads behave as one for the swap.
- **Which path the library runs.** The library runs the path in a private field, so `YtDlpCompiled` sets that field just before each run. Two runs that start together can only swap the checked copy for the compiled one made from it, or the other way round, and both are allowed. An update's test run keeps the field on the checked copy until it ends.
- **A compiled copy that doesn't load.** When Python ends because it couldn't load a module or the file, `YtDlpCompiled.run` repeats the run on the checked copy, after the same Stop and route checks as the first launch. If that one gets further, the compiled copy isn't used again. Any other end, another traceback included, is the read's answer: both copies hold the same code, and by then the site may have been asked already.
- **Two updates at once.** `VideoSites.update` and `BlocklistStore.update` are each `synchronized`, so the model has one updater.
- **Which release is newest.** The model picks any release that differs from the file. The code compares SHA-256 values, so a restored or crashed state where a saved tag and the file disagree can't arise: there is no saved tag.
- **The signed sources file in the background.** It updates when Maglev opens, as before, because its schema check and its store live in the app's JavaScript. It already keeps the last good file (signature and serial rules). Without new ones, the app keeps the last file it had.
- **A newer built-in yt-dlp.** The library's built-in copy (2025.11.12) stays. A fresh install gets the newest one on its first update; until then a failed read says so and offers Update now.
- **Power loss.** Every file that is renamed into place is synced first; the model only has process death, where unsynced data survives anyway.

## On a phone

1. **Fresh install on mobile data.** Install, turn Wi-Fi off, keep "Update on mobile data" off. Share a YouTube link. If the read fails, the add screen says video support still runs the version that came with the app and offers **Update now**. Tap it: it downloads over mobile data (you asked), then reads the link. Settings › Updates › Video site reader shows the new version and "checked just now". Before tapping, `adb shell run-as com.maglev ls files/../no_backup/youtubedl-android/yt-dlp/` shows only `yt-dlp`, and no mobile data is used by the background job.
2. **Kill during a swap.** Put the built-in copy back so the next check downloads: `adb shell run-as com.maglev rm no_backup/youtubedl-android/yt-dlp/yt-dlp no_backup/maglev-video-sites.json`, open a video link once (the library copies its built-in copy in), then tap Settings › Updates › Video site reader › Check now and run `adb shell am kill com.maglev` a few seconds later; repeat with different delays. Reopen and read a video link: it works, with the old copy or the new one. `adb shell run-as com.maglev ls no_backup/youtubedl-android/yt-dlp/` shows only `yt-dlp`, and later `yt-dlp.compiled`.
3. **A broken yt-dlp rolls back.** Leave the state a kill during a failed test run would leave: `adb shell run-as com.maglev sh -c 'cd no_backup/youtubedl-android/yt-dlp && cp yt-dlp yt-dlp.prev && echo broken > yt-dlp'`, then `adb shell am force-stop com.maglev`. Reopen and read a video link: it works, `ls` shows no `yt-dlp.prev`, and `adb logcat -s MaglevVideoSites` shows "start-up: put the previous yt-dlp back". The rollback after a failed test run is the same rename, logged as "yt-dlp test run failed"; a real release that fails on the app's Python can't be produced on cue, so that line is checked in the log when it happens.
4. **Lists update with the app closed.** Turn on "Update lists automatically", swipe Maglev away, stay on Wi-Fi. `adb shell dumpsys jobscheduler | grep -A3 maglev` lists the job; force it with `adb shell cmd jobscheduler run -f com.maglev <job id>`, or wait a day. Open Settings › Updates: the ad list says "updated" with the time the job ran, and `adb logcat -s MaglevLists` shows "background list check".
5. **"Updated" time is right.** After step 4, `adb shell run-as com.maglev head -2 files/browser/blocklist.txt` shows `# updated-at: <ms>` matching the Settings line. Then `adb shell run-as com.maglev touch -t 197001010000 files/browser/blocklist.txt`, kill and reopen: Settings still shows the same time, not "57 y ago".
6. **The compiled copy.** Run `adb logcat -v time -s MaglevVideo MaglevVideoSites`. With a checked copy in place and nothing downloading, tap Check now, then wait. `ytdlp --version stage=python_start ms=` is the checked copy's start. Within a few minutes the same line comes again with `compiled=true`, then "yt-dlp … compiled in … ms". Read the same public links before and after: once a read logs `ytdlp reads compiled=true`, compare the `stage=process` times. Then damage it, `adb shell run-as com.maglev sh -c 'echo x >> no_backup/youtubedl-android/yt-dlp/yt-dlp.compiled'`, and read another link: the log says `compiled=false`, the read works, and a new compiled copy follows.

### Independent list checks

`ListButtons.tla` treats each row as a separate reservation. `TapSource` and `TapFilter` map to the two manual calls to `runListCheck` in `utils/lists/check.ts`. Each checks its own row in `utils/lists/machine.ts` and starts it before waiting for the network. `Daily` represents a check for which both rows are due. A reservation includes time waiting for the network.

`SourceDone` and `FilterDone` release only their own rows. Assuming each request settles, both rows become available again. The global lock drops the second tap. Allowing a second filter request duplicates work. Both counterexamples take two taps.

### Independent foreground cadence

`ListCadence` checks which rows a foreground visit offers to the planner when
automatic updates are on. Each row is due 24 hours after its own success.
The previous shared gate can hide a due row after its sibling finishes later.
In `utils/lists/index.ts` the switch gates the visit, and in `foreground.ts`
`needsSources` and `needsAd` choose rows using their own history. A fresh
legacy timestamp is honored on upgrade while the per-row history is empty.
Existing models cover the network, cooldowns, and visit lifecycle.

### Completing a due foreground check

`ListOpportunity.tla` follows one due visit through the final network read and both phases. Each broken configuration changes one decision. The model treats the first source response and the settling of its sibling separately. It abstracts verification, Android network events and the worker. The tests in `scripts/test-lists.js` run the app wiring with controlled replies, including a visit that ends and restarts before the old network query returns.

| Action | Code and rule | Broken configuration |
|---|---|---|
| `ManualSuccess`, `Reserve` | In `foreground.ts`, `changed` credits applied or unchanged sources and updated or current filters while the visit waits. `attempt` requests only missing rows. Two successes complete that visit. Manual taps outside a due visit leave the daily time alone. | `repeat` |
| `Leave`, `Begin` | In `index.ts`, leaving the foreground or stopping invalidates the visit. In `check.ts`, the runner rechecks the visit after its network wait. | `late` |
| `Off`, `StartFilters` | The switch invalidates the visit even if quickly re-enabled. A source request already started can finish. The filter phase checks permission again before starting. | `ignoreOff` |
| `FirstReply`, `Settled` | In `fetchSources`, a failed request aborts its sibling. The row stays reserved until both promises settle or the shared deadline expires. | `release` |
| `Cancel` | Offline, blocked, failed or stale final network checks leave the daily timestamp untouched. In `machine.ts`, `cancelAutomatic` clears pending flags and retains prior results, including manual failures. | `charge`, `erase` |

The daily timestamp advances once every due row has had its turn. A low-memory delay waiting for the browser restores the earlier timestamp. A successful source check keeps credit only until its original date expires.

### Retry after interruption

`ListRetry` covers the boundary between two visits. Leave cancels the pending filter check without spending the daily opportunity. Return means another eligible foreground visit or re-enabling checks in an active app. A successful sources result survives in memory for at most one interval, so that only filters need another check. The model assumes an eligible return and a responsive filter worker.

Timeout ends the logical source request at its shared deadline. The outstanding transport retains its reservation until both requests settle. A late response cannot be applied. A manual tap waits up to one request deadline for the transport to drain before rechecking network policy. A transport that never resolves can require a process restart before sources can be fetched again. Filters stay available. The negative cases charge too early, miss the return, apply a late result or let an unresponsive source hold both rows forever.

`ListDrain` models a manual source retry and the filter-only visit. In `check.ts`, a manual tap waits for the previous request pair before checking network eligibility. The existing busy flag refuses another tap. Settlement allows the retry and timeout releases the reservation without overlapping the old pair. A filter update waiting for the browser leaves the daily check due. Deliberate variants overlap requests, drop the tap or charge the daily interval for a deferred check.

`ListReturn` isolates three boundaries: a source transport still draining when a new automatic visit starts, a foreground return before an in-flight filter reports that it must wait for the browser, and source credit expiring while a visit is deferred. The safe configurations require no false daily charge, retain the returned visit, and recheck expired credit. The broken configurations show each failure independently. Transport drain is bounded per attempt; the model makes no promise that an unresponsive transport eventually settles.

### Foreground retries and the filter catalog

`ListForegroundPolicy` models two independent automatic retry delays. A completed automatic failure
(including unavailable WebView) waits one check interval. Manual checks bypass the
delay and success replaces it. Only successful work can advance the shared daily time. A deferred
browser load, a blocked network and an old source transport still draining remain retryable.
`Try`, `Expire` and `Charge` map to the list runner and foreground coordinator. `Skip` releases an
unstarted filter reservation without clearing a manual error.

`Begin` and `Reply` represent native completion, the commit lookup and the catalog body. `Stop`
represents losing permission before a request or publication. `Timeout` is a scheduled deadline
independent of transport settlement. The model assumes the native call eventually answers for a
catalog request to start. JS tests cover timing, transport drainage and the manual exception.

`ListPersistentRetry` isolates the retry delay across process recreation. `Fail`, `Restart`, `Auto`,
`ManualSuccess` and `Expire` map to the foreground coordinator and its device-local SQLite retry store.
Each row keeps its own successful and failed time; a failure does not advance the shared daily time.
This model assumes durable storage succeeds. If a retry record cannot be read, automatic checks wait for a
later visit. Manual checks remain available.

`ListOutcome` covers one row from preflight through a restart, including a restart before the sibling drains.
An automatic check needs a writable record before it starts. A skipped row cannot earn daily credit
through its sibling if storage recovers during the visit. Record a terminal HTTP failure immediately.
If the retry database rejects a write, keep the latest pair of timestamps in a separate device-local SQLite
key for that row. This entry takes precedence until the database catches up, including after manual success.
If neither store can record an outcome after preflight, keep the latest result pending and retry on a
lifecycle change. Restart guarantees apply only to durable outcomes. Process death can lose pending writes.

`SourceDurability` checks source-file admission separately from the retry journal. A check can report
success only after storing its source serial and success time. The current serial is unchanged on a
failed write, and the same candidate can be tried again. A failed source write cannot advance the
legacy combined-manual time. The optimistic configuration reproduces the memory-only false credit.
`CheckFinishes` assumes weak fairness of the completion step, regardless of whether storage succeeds.

`SourceAutoChoice` checks that automatic foreground and native work wait for a known stored choice.
A failed preferences read cannot authorize work while the saved choice is unknown or disabled.
`SourcePrefsMerge` covers a setting change before a successful full-record read. Keep it in memory
until there is a durable base to merge, so a session opt-out cannot overwrite a saved source serial.
`SourceChoiceRecovery` checks that the pending on/off choice survives the next writable refresh without
an unrelated setting change. Refresh completion is weakly fair when reading and writing are available.
Foreground and native work use the refreshed choice, and reading identical source-record bytes reuses the
parsed record. `SourceFinalAdmission` checks the serial known at the final durable read and the
serial already applied in this process. A missing source cannot earn an unchanged result. A
choice that commits with a manual source check also reaches the native scheduling decision
without another preference read.
`SourceCorruptRecovery` checks that malformed list preference bytes are preserved before an explicit choice or a
verified manual source check repairs the record. An unreadable record cannot be repaired on that path. A repair must
retain at least the highest trusted serial, and a same-serial check must restore the trusted file before claiming
success. With no prior trusted choice, a manual source check leaves automatic checking off unless the user explicitly
opted in.

### Rechecking a request and finishing a row

`ListRecheck` covers one request after a connection change and one row completing during a foreground visit.
`Change` and `Request` model the network decision before a source, signature, catalog or native filter request.
This includes following a redirect or fetching an include or fallback. A tap bypasses automatic scheduling only.
When a tap loses its connection before transport, report a network failure. A known connection that violates
the user's rules reports a policy hold. In automatic mode either condition defers the request without a delay.
`Finish` and `Drain` separate a terminal HTTP error from a sibling still releasing its transport. The delay
starts when the error is reported even if drainage is incomplete. A timeout with no terminal response can still
retry after drainage. An automatic skip keeps the previous manual explanation.
`Expire` makes the other row due during the attempt. Completion reconsiders that row even after failure.
Scheduling means reconsidering eligibility, subject to foreground, network and opt-out checks.
