# Joining video and audio

Most video-site downloads come as two files, one with the video and one with the sound. On combined-file sites when saving **Audio only**, Maglev downloads the single MP4 file and copies its sound track out into `.m4a` (no re-encoding). A video stream that downloads as one MPEG-TS track (what used to be saved as `.ts`) is rewrapped into an `.mp4` the same way. When the input(s) are in, the card says "Finishing" while Maglev writes the output into one file (no re-encoding). Then the download is done and the input part(s) are deleted. When a stream can't be rewrapped (its picture or sound can't go into an mp4, its sound or picture changes its settings at an ad break, only one of the two jumps there, the muxer refuses), Maglev keeps its bytes as the `.ts` file and the download is done, never failed. Running out of memory says nothing about the stream, so the first time that happens the download stops with Retry instead; when it happens again the `.ts` is kept.

Writing the join straight into a shared folder such as `Download/Maglev` is slow: a 35 MB join took about 80 seconds. So Maglev now joins in its own storage and copies the finished file over. That adds a file and two steps, and Android can close Maglev between any two of them. The model checks that no order of events leaves a half-written file under the real name, deletes the parts too early, calls a download done without its file, or leaves a download failed while its `.ts` is on disk.

Android also restarts Maglev by itself after it closes in the background, and the waiting joins then start again. When one of them is what closed it (a very long video used to run out of memory), Maglev closed at every start, forever. So Maglev marks a join before it starts, looks at the next start how it ended, and stops a join that crashed it three times. Only that join: one that ran beside it, or that a phone restart cut short, is never stopped. `JoinTries.tla` is the model of this, with two downloads; `StreamJoin.tla` has the files of one.

## Fetching both tracks

For separate HLS renditions, Maglev requests the two selected media playlists together. The stream driver alternates pending video and audio segments in one request window when all pending segment addresses share a scheme, host and port. Different origins get separate passes so a video response cannot cancel an audio server’s retry delay. Each track starts from its own saved count. When either track finishes, the other can use every slot. A track that has to be read as a whole file still gets its own pass.

`TrackWindow.tla` models the shared request limit, out-of-order arrivals, ordered writes and recovery from a refusal. It allows a retry to discard all pending requests. The implementation also keeps completed responses when possible. `StreamFront.tla` in `specs/boost-mode` checks the memory rule. The Rust test `resolves_selected_hls_playlists_concurrently` covers playlist concurrency. The two-server test `another_origin_cannot_clear_audio_retry_after` checks that an audio refusal keeps its delay. The test `restored_hls_confirms_only_the_saved_video_and_sound_after_reorder` withholds each first missing segment until the sibling request arrives, then checks both files byte for byte.

Check it:

```bash
node scripts/check-models.js specs/stream-join
```

## Goal

The join takes seconds, not minutes, and closing Maglev at any moment never costs you the download.

## States

The chart shows the design that ships (`StreamJoin.cfg`). "Closed" can happen from every state; Maglev starts the join again when it opens.

```mermaid
stateDiagram-v2
  state "Finishing, waiting for the join" as Waiting
  state "Joining in app storage" as JoinWork
  state "Joining in the save folder (name.mux.tmp)" as JoinDirect
  state "Copying to name.mux.tmp" as Copying
  state "Renamed to its real name" as Placed
  state "Done, parts deleted" as Done
  state "Couldn't join (Retry)" as Failed
  state "Stopped (Retry), everything kept" as Stopped
  state "Kept as .ts" as KeptTs
  [*] --> Waiting: parts or extract source in
  Waiting --> JoinWork: Maglev claims it [room for a copy, has sound]
  Waiting --> JoinDirect: Maglev claims it [no room, has sound]
  Waiting --> Failed: no sound track (keeps part)
  Waiting --> Placed: Maglev claims it [the file is already there]
  Waiting --> Stopped: this join crashed Maglev three times
  JoinWork --> Stopped: a stream's rewrap ran out of memory
  JoinDirect --> Stopped: a stream's rewrap ran out of memory
  Stopped --> Waiting: you tap Retry
  JoinWork --> Copying: the muxer stops cleanly
  Copying --> Placed: copy synced, rename
  JoinDirect --> Placed: the muxer stops cleanly, rename
  Placed --> Done: the engine is told
  JoinWork --> Failed: an error
  JoinDirect --> Failed: an error, or no room for the file
  Copying --> Failed: an error
  Failed --> Waiting: you tap Retry
  JoinWork --> KeptTs: a stream that can't be rewrapped (name saved, part renamed)
  JoinDirect --> KeptTs: a stream that can't be rewrapped
  Waiting --> KeptTs: a stream whose picture or sound can't go into an mp4
  JoinWork --> Waiting: Android closes Maglev
  JoinDirect --> Waiting: Android closes Maglev
  Copying --> Waiting: Android closes Maglev
```

## Rules

| Rule | In plain words |
|---|---|
| `NoHalfFileVisible` | Nothing under the real name is ever half written. A gallery, a file manager, or Maglev's own "already joined" check after a restart only ever sees a whole file. |
| `NoLostOutput` | The parts are deleted only once the joined file is in place under its real name, or, for a stream that couldn't be rewrapped, once its bytes are under the `.ts` name. |
| `DoneMeansFile` | The engine never calls the download done without its file. |
| `NoLeftoverWhenDone` | A finished download leaves no temporary file behind, in app storage or in the save folder. |
| `NoSoundNeverDone` | An audio extraction from a video without a sound track never finishes as done. |
| `NoSoundKeepsPart` | An audio extraction failure for a missing sound track keeps `<name>.part` on disk so Retry stays safe. |
| `NeverFailedWithTs` | A download never ends failed while its bytes are kept as a `.ts` file. |
| `RemuxFailsOnlyWithoutBytes` | A stream rewrap ends failed only when its downloaded file is gone altogether; otherwise it is done as an mp4 or as a `.ts`. |
| `KeptTsMeansFile` | A download kept as `.ts` has the whole `.ts` file, no mp4 beside it, and no part left. |
| `TsOnlyForRemux`, `DoneHasNoTs` | Only a stream rewrap ever makes a `.ts`, and a done mp4 has none beside it. |
| `NoEndlessTries` | A join that crashes Maglev is started at most four times (once beside others, three times alone), then it waits for your Retry. |
| `OnlyTheCulpritStops` | Maglev never stops a join that did not crash it, whatever ran beside it and however often the phone restarted or Android closed Maglev. |
| `SuspectsRunAlone` | After a crash joins run one at a time until every join that was running then has ended, so the next crash has one possible cause. |
| `StoppedKeepsParts` | When Maglev stops trying, or a rewrap runs out of memory, everything it downloaded is still there for Retry. A stream isn't turned into a `.ts`. |
| `FailedKeepsParts` | A failed join or audio copy always still has its parts, so Try again can work. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `StreamJoin.cfg` | When the save folder is shared storage and there is room for one more copy, join in app storage, copy to `<name>.mux.tmp` in the save folder, sync, rename. Otherwise join into `<name>.mux.tmp` in the save folder and rename. A stream that can't be rewrapped: save its `.ts` name, rename the part to it, save again. | All rules hold in all 278 reachable states (joins, audio copies and stream rewraps). |
| `DirectOnly.cfg` | Maglev 1.1: always join into `<name>.mux.tmp` in the save folder and rename. | All rules hold in all 119 reachable states. It was safe, only slow, which is why it stays as the fallback when there is no room. |
| `MuxIntoFinal.cfg` | Join straight into the file under its real name. | `NoHalfFileVisible` breaks in 2 steps: Maglev claims the join, the muxer starts writing. If Android closes Maglev now, the next start sees a file under the real name and reports it as joined. |
| `DeletePartsEarly.cfg` | Join in app storage, then delete the parts to free space before the copy. | `NoLostOutput` breaks in 3 steps: Maglev claims the join, the muxer starts, the muxer stops and the parts go. If Android closes Maglev during the copy, the leftover cleanup deletes the only copy. |
| `TsNameNotKept.cfg` | A stream that can't be rewrapped renames its part to `.ts` without saving the `.ts` name first. | `NeverFailedWithTs` breaks in 9 steps: the rewrap can't be done, the part is renamed to `.ts`, and Android closes Maglev before the list is saved. The next start finds the saved wait, no part and no name to look for, and fails the download while its `.ts` sits in the folder. |
| `JoinTries.cfg` | Mark a join on disk before it starts. After a crash the marked joins are suspects and joins run one at a time; a crash with one join running counts against it, and after three it is stopped. | All rules hold in all 834 reachable states. |
| `JoinForever.cfg` | Maglev 1.7: every start joins again, however often the join has crashed Maglev. | `NoEndlessTries` breaks in 14 steps: the join starts, Maglev crashes and starts again, five times over, and nothing would ever stop it. |
| `EveryStartCounts.cfg` | Count a try for every join that starts, side by side. | `OnlyTheCulpritStops` breaks in 10 steps: a healthy join starts beside one that crashes Maglev, three times over, and is stopped with it. |
| `KillsCount.cfg` | One at a time, but any end of Maglev counts. | `OnlyTheCulpritStops` breaks in 10 steps: the phone restarts three times during a healthy join, which is then stopped. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `AppClaimsJoin` | `EngineHost.runPendingMuxes`: `muxTracker.claim` hands out the wait once; `StreamMuxer.sweepWork` clears leftover join files once per process, before any join starts. `MuxRunner.run` reports a non-empty file under the real name as joined. `StreamMuxer.mux(context, ...)` picks the route from `isAppStorage` and `roomForWork` (`StatFs`), and deletes this download's work file and `<name>.mux.tmp` before writing. |
| `MaglevGivesUp` | `JoinTries.begin` throws `JoinNotTried`, for `GAVE_UP` or when the mark can't be saved; `MuxRunner.run` sends it to `nativeStopMux` → `stop_mux`, which steps `MuxFailed` and never goes to `keep_as_ts`. |
| `MuxStarts`, `MuxEnds` | `StreamMuxer.writeJoin` with `Mp4FileWriter`, into the work file (`viaWork`) or into `<name>.mux.tmp` (`mux(video, audio, output)`). |
| `CopyStarts`, `CopyEnds` | `StreamMuxer.copyDurably`, then `work.delete()` in `viaWork`. |
| `RenameIntoPlace` | `tmp.renameTo(output)` in `viaWork` and in `mux(video, audio, output)`. Same folder, so one atomic rename. |
| `EngineHearsDone` | `nativeFinishMux` → `finish_mux` → `finish_files` in `native/maglev-core/src/http_dl/driver.rs`: checks the file is there, then `remove_stream_parts` deletes the parts and `<name>.mux.tmp`. |
| `JoinFails` | The `catch` blocks in `viaWork` and `mux` delete the work file and `<name>.mux.tmp`; `MuxRunner.run` reports the failure (`nativeFinishMux(id, false, ...)`). A join or audio copy becomes `MUX_FAILED`; a stream rewrap goes on to `keep_as_ts`. From `claimed` it is the free-space check in `StreamMuxer.direct` (`JoinSpace.forOne`), before anything is written. In `writeJoin` and `writeExtractAudio` it is also `Mp4IndexMemory` refusing a plain MP4 whose index doesn't fit in memory, before Media3 opens it, and memory running out anyway. Media3 reports memory that runs out while samples are read, and a place the storage can't read, as the end of the file; `ReadWatch` remembers them, and the join fails before `finish()`. It also covers a jump in the clock that `StreamClock` refuses to close ([stream-clock](../stream-clock/README.md)), and for a rewrap anything the writer throws. |
| `RemuxRunsOutOfMemory` | `StreamMuxer.NoMemory` in `MuxRunner.run` for a rewrap, also when something else failed after memory ran out (`ReadWatch.reasonFor`): the first time (`JoinTries.firstWithoutMemory`, kept in memory) it goes to `nativeStopMux` → `stop_mux`, as `MaglevGivesUp`. After that it is `JoinFails`. |
| `NoSoundTrack` | For an audio copy, `writeExtractAudio` finding no sound. For a stream rewrap, `canRewrap` refusing the picture or sound in `writeJoin` before anything is written. |
| `PartMissing` | `MuxRunner.run`: "A downloaded part is missing", reported without starting the muxer. |
| `EngineSavesTsName` | `keep_as_ts` in `native/maglev-core/src/http_dl/driver/stream_run.rs`: reserves a free `.ts` name in `ts_fallback` and records the part identity while the download still waits, then saves the list. |
| `EngineRenamesToTs`, `EngineSavesKeptTs` | `keep_as_ts`: `dispatch_if` clears the wait and steps `HashOk`; `finish_files_reserved` renames `<name>.part` to a free `.ts` name under the same lock, checking reservations again. The list is saved after the lock. |
| `EngineFindsTs` | `recover_ts_name`: the part is gone and its identity matches the published file, which can have a numbered name after a late collision. |
| `EngineHasNothingToKeep` | `keep_as_ts` returns false (no part, no `.ts`) and `finish_mux` steps `MuxFailed`. |
| `YouRetry` | Retry on the card: `retryDownload`, which puts the download back into `verifying`; `JoinTries.end` clears its count. |
| `AndroidKillsMaglev`, `MaglevStarts` | Android does these. No Maglev code runs; they are what the code has to survive. |

In `JoinTries.tla`:

| Action | Code |
|---|---|
| `JoinStarts` | `JoinTries.begin`: waits for its turn while there is a suspect, then saves the mark (`JoinMarksStore.save`, a `commit`) before `MuxRunner.run` touches a file. |
| `JoinEnds` | `JoinTries.end` in `MuxRunner.run`, after the engine was told. |
| `JoinClosesMaglev`, `AndroidKillsMaglev` | No Maglev code runs. |
| `MaglevStarts` | `JoinTries.marks`, at the first call of a process: `JoinMarksStore.crashed` asks Android how the process that wrote the marks ended (`ApplicationExitInfo`). |
| `MaglevGivesUp`, `YouRetry` | As above. |

## Saving sound as MP3

An MP3 conversion is the "extract audio" wait with a different writer: the downloaded file waits in Finishing, `Mp3Route.convert` writes the MP3 into app storage or into `<name>.mux.tmp` (decoding with `MediaCodec`, encoding in the Rust core), then the same copy, sync and rename puts it in place. No state or step is added, so the rules above cover it: a half-made MP3 never sits under its real name, the source stays until the engine is told, and closing Maglev mid-conversion converts again. The one new thing is cancelling: a download that is removed stops listing in the poll, and the conversion sees that between chunks and deletes its temp file.

## What the model leaves out

- Android 10 and older keep no note of how an app ended. A phone that restarted is still recognised, but any other end counts there as a crash, so three times low memory can stop a healthy join. Retry starts over.
- A crash that has nothing to do with the join that was running alone. It counts against that join; three in a row are needed, and Retry starts over.
- The marks when the engine refuses the report (`NOT_REPORTED`): that try ended, so its mark goes, and the next poll joins again. A refusal the engine didn't take keeps its count.
- Which `.ts` name is free. The engine picks one that no file has (`Film 1080p (1).ts` when `Film 1080p.ts` is taken) and the model treats the name as one file.
- How a stream comes to wait for a rewrap. The probe sets `remux_to_mp4` only for one MPEG-TS track of an HLS video stream, never for an audio save; a download saved before the field existed loads without it and finishes as `.ts` by the plain rename, outside this model.
- Several downloads joining at once. Each uses its own work file (named after the download id) and its own `<name>.mux.tmp`, so they never touch each other's files. The space they share is `JoinSpace`: each holds what it will still write, and a join that doesn't fit beside another waits for it.
- Removing the download in the middle of a join. Rust deletes the parts and `<name>.mux.tmp`; the join then fails or the engine refuses the report, and `MuxRunner` deletes the file it made. Same as before this change.
- The engine refusing the report (`NOT_REPORTED`). `MuxRunner` deletes the file this run made, and the next poll joins again. The parts are still there, so no rule is at stake.
- A chosen folder without a direct path. Those downloads are saved in app storage and copied into the folder after they are done; the join itself takes the save-folder route there, because the parts are already in app storage.
- Power loss. The copy and the save-folder join are synced to disk once before the rename, so a rename never points at an empty file, but the model has no disk cache.

## H.264 samples

Media3 1.11.1's H264Reader can report both the access unit delimiter and the first
slice as boundaries when slice detection is enabled. Disabling detection would lose
boundaries in streams without delimiters. Avc.tla starts at the extractor output.
It bounds a stream to five samples with up to two pictures. A picture here is a
complete extractor sample containing one or more slices.

- Step maps to StreamMuxer.AvcSamples.take in writeJoin. A header waits for the next
  picture. The picture supplies the time and sync flag. Audio uses its own track.
- Finish needs no extra write. A trailing delimiter cannot make a picture. An empty
  video fails the existing sample count check and follows the StreamJoin fallback.
- Pictures rejects AvcSplit, Preserved rejects AvcLost and Complete rejects AvcLast.
  Ends assumes the extractor eventually advances. StreamMuxerTest covers split headers,
  buffer reuse, multi-slice samples, missing delimiters and the final picture.

The model assumes Media3 recognizes the picture boundaries. Decoding, timestamp
accuracy and sample duration require fixture checks outside TLC.

For a short local fixture, run
`python3 scripts/device/check-hls-frames.py original.mp4 index.m3u8 saved.mp4`.
It requires strict decoding, identical ordered picture hashes, one video sample per
picture and matching video duration within 1 ms. Use a constant frame rate fixture.

### Check the saved file on Android

Use a short, unencrypted local HLS video with H.264 and AAC in MPEG-TS segments.
Serve a page with a video element pointing to its master playlist. Give the page
a distinct title. In Maglev PR, play it, open Found, select the master and choose
a video quality. Check the suggested name and wait for the transfer to finish.
Use a fresh master URL for each run. An entry marked In Transfers reopens its
existing transfer even if the page title changed.

Copy the saved MP4 from the folder shown in transfer details. Pass the selected
quality's media playlist with local segment paths. The master can resolve to a
different quality. When the original MP4 is unavailable, a continuous fixture
with three plain transport segments can use their concatenation as the reference.

```sh
cat high0.ts high1.ts high2.ts > reference.ts
python3 scripts/device/check-hls-frames.py reference.ts high.m3u8 saved.mp4
```

For a six-second, 24 fps sample, expect 144 pictures including the last frame.
The AAC packet count must match the reference. A completed transfer and the
correct duration alone can still hide extra header-only video samples.

The one-input remux path also covers fragmented MP4. The saved fallback name
in the model means the original container's name, with .ts for transport
streams and .mp4 for fragmented MP4. No fragment is deleted before publication.

A caption selection follows the existing single-file path. It has no join,
audio extraction or video conversion. The manifest must still offer the
selected rendition when it is read again. A missing choice stops the download.
