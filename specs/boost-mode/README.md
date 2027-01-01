# Boost: Wi-Fi and mobile data together

Planned (issue #515). With Boost on, a link download on Wi-Fi also fetches some of its parts over mobile data, so the two speeds add up, and a downloading torrent opens a few extra download-only peers there. The full design is [handbook/designs/boost-mode.md](../../handbook/designs/boost-mode.md).

Three things move on their own: Android (a VPN comes up, the phone starts roaming, mobile data drops, Maglev is closed), Kotlin (it hears about each change a moment later and requests or releases mobile data), and Rust (each part is a task that connects, downloads, finishes or is refused). Four things can go wrong between them:

- A socket bound to mobile data goes around a VPN. If a VPN comes up while parts run on mobile data, those parts must stop, including one that is still connecting.
- The mobile data limit is counted in memory and Android closes Maglev before the count reaches the disk, so the restart allows more than the limit.
- A server answers 403 on mobile data (the link works from one address only), and Wi-Fi takes the part over while the mobile task is still writing it.
- Nothing is downloading, or the limit is reached, and Maglev still holds mobile data up.
- A torrent peer reached over mobile data (or one that connects in over it) is uploaded to, or a private torrent uses mobile data.

A second model in this folder, `PartTakeover.tla`, covers what happens between the connections of one network: one that is done takes over the tail of a slow one. See [A finished connection takes over a slow one's tail](#a-finished-connection-takes-over-a-slow-ones-tail). A third, `StreamFront.tla`, covers the segments of video streams, which wait for requests and for the memory they all share. See [A stream never waits for itself](#a-stream-never-waits-for-itself).

Check both:

```bash
node scripts/check-models.js specs/boost-mode
```

## States

What Boost shows, for the design that passes (`BoostMode.cfg`). "Something to boost" means a download is running and the phone is on Wi-Fi. Android closing Maglev drops everything in memory and the request for mobile data; Boost starts again from Off once the service is back.

```mermaid
stateDiagram-v2
  state "Off (nothing to boost)" as Idle
  state "Waiting for mobile data" as Waiting
  state "Boosting" as Boosting
  state "Paused: limit reached" as Cap
  state "Off while a VPN is on" as Vpn
  state "Off while roaming" as Roaming
  [*] --> Idle
  Idle --> Waiting: something to boost
  Waiting --> Boosting: mobile data is up
  Boosting --> Waiting: mobile data lost
  Boosting --> Idle: downloads finish or pause (release after 30 s)
  Boosting --> Cap: limit reached
  Cap --> Idle: new day or month, or a higher limit
  Boosting --> Vpn: a VPN comes up (mobile parts stopped)
  Waiting --> Vpn: a VPN comes up
  Vpn --> Idle: the VPN goes down (after 60 s)
  Boosting --> Roaming: roaming starts (mobile parts stopped)
  Roaming --> Idle: roaming ends
```

## Rules

| Rule | In plain words |
|---|---|
| `NothingOnMobileWhenUnsafe` | Once Kotlin has heard that a VPN is on or that the phone is roaming, and the stops it asked for are done, no part is on mobile data, none is connecting there, and Maglev holds no request for mobile data. |
| `UnderLimit` | The mobile data Boost uses never passes the limit, even when Android closes Maglev between using bytes and writing the count down. |
| `OneWriter` | A part is never written by a Wi-Fi task and a mobile task at the same time. |
| `LockedStaysOnWifi` | A download that answered 403 on mobile data never starts a part there again, also after a restart. |
| `ReleasedWhenIdle` | With nothing left to download, once settled, Maglev holds no request for mobile data and no handle. |
| `ReleasedAtLimit` | With the limit reached, once settled, no request is held and nothing runs on mobile data. |
| `NoUploadOnMobile` | Nothing is ever uploaded over mobile data: not to a torrent peer reached over it, not to a peer that connected in over it. |
| `PrivateStaysOnWifi` | A private torrent never has a peer on mobile data. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

"Settled" is `Settled` in the model: Maglev is running, Kotlin has acted on the latest change, the engine has nothing left to report (limit reached, download locked to Wi-Fi, nothing to download), and every stop it asked for has happened. Android tells an app about a VPN a moment after it comes up; no app can close that gap, so the rule is checked once Kotlin has heard.

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `BoostMode.cfg` | A mobile task reads the handle and registers itself in one step under the registry lock, before it connects. Turning the handle off (VPN, roaming, limit, mobile data lost, nothing to boost) stops every registered task. Units are written to disk as used before any task spends them (a lease). A 403 locks the download to Wi-Fi on disk and stops its mobile tasks; the part goes back to the queue only once its task stopped. | A torrent's mobile peer goes through the same registry and lease, and is never unchoked or served. All rules hold in all 73,008 reachable states (seconds). |
| `ClearOnly.cfg` | On a VPN, Rust only forgets the handle, so no new part starts on mobile data, but open sockets carry on. | `NothingOnMobileWhenUnsafe` breaks in 4 steps: Kotlin turns Boost on, a part starts on mobile data, a VPN comes up, Kotlin clears the handle, and the part keeps going around the VPN. |
| `RegisterAfterConnect.cfg` | A mobile task joins the kill list once its socket is open. | `NothingOnMobileWhenUnsafe` breaks in 4 steps: a part starts connecting on mobile data, a VPN comes up, the kill misses the part because it is not on the list yet, and it opens around the VPN. |
| `CountAfterSpend.cfg` | The count is kept in memory and written to disk every few seconds. | `UnderLimit` breaks in 11 steps: Boost uses the whole limit, Android closes Maglev before the count is written, the restart reads the older count, and Boost uses more. |
| `HandOverAtOnce.cfg` | After a 403, Wi-Fi takes the part at once. | `OneWriter` breaks in 4 steps: the mobile task is still stopping when the Wi-Fi task starts writing the same part. |
| `UnchokeMobile.cfg` | A torrent peer on mobile data is treated like any other: unchoked, its requests served. | `NoUploadOnMobile` breaks in 2 steps: Kotlin turns Boost on, and a peer asks for a piece over mobile data and gets it. |

## Actions and the code they stand for

`KT/` is `modules/maglev-engine/android/src/main/java/com/maglev/engine/`.

| Action | Code |
|---|---|
| `VpnChanges`, `RoamingChanges`, `CellChanges`, `CellSocketBreaks` | Android. Maglev hears through `NetworkGovernanceManager` (default network: VPN) and the request's own callback (`onLost`, `onCapabilitiesChanged` without `NOT_ROAMING`). |
| `AndroidKills`, `Restart` | Android. The service is `START_STICKY`; Android drops a dead process's network requests by itself. |
| `KotlinActs` | `KT/network/BoostController.kt` `evaluate()`: under its lock, works out the state, calls `requestNetwork` or `unregisterNetworkCallback`, then `NativeCore.setBoostNetwork(handle)` (0 to turn off). |
| `EngineAsks` | The engine's `boost` event (limit reached, a download locked to Wi-Fi, nothing to boost), which makes Kotlin run `evaluate()` again. |
| `CellStart` | `native/maglev-core/src/boost.rs` `register()` (called first by `connect_on()`): under the registry lock, read the handle, refuse when it is 0 or the limit is used up, add the connection to the registry; only then resolve and connect. |
| `CellOpens` | The connect returning. |
| `Reserve` | `boost.rs` `lease()`: write the new used count (`boost.json`, fsync, rename) before handing units to tasks. |
| `CellSpends` | Each chunk read on a mobile socket takes from the lease; a task with no lease waits for one or stops at the limit. |
| `Cell403`, `CellStops` | `http_dl/driver/segments.rs`: a mobile part answered 403, 401, 410, a changed validator, a body that does not match, or from another mirror than the file's (bytes are compared over Wi-Fi only). The download's `boost_off` is written to its sidecar, its mobile tasks are cancelled, and each part goes back to the queue when its task ends. |
| `WifiStart`, `WifiFinishes`, `CellFinishes` | `segments.rs` slot scheduler. |
| `SaveCount` | Only in the rejected `CountAfterSpend` design. |
| `TorrentPeerStart`, `TorrentPeerOpens` | librqbit's peer adder (`vendor/librqbit/src/torrent_state/live/mod.rs`, `maglev_mobile_slot`): a downloading, non-private torrent whose Wi-Fi slots are full takes a mobile slot and dials through Boost's relay (`boost_torrent.rs` `proxy_url` gives `relay_url`), whose `connect_on` registers before it connects. |
| `TorrentPeerSpends` | The relay's `copy_counted`, both ways, from the lease. |
| `UploadAsked` | A request or metadata request from a mobile peer (`on_download_request`, dropped and counted), the writer's guard on piece data, and an incoming connection marked with the mobile network (`listen.rs`, refused). Enabled only in the rejected `UnchokeMobile` design. |
| `TorrentFinishes`, `TorrentDropsMobile` | `is_finished`; the mobile peer watchdog (`maglev_watch_mobile_peer`) ends the peer within 5 s, and the engine pass drops the torrent's hold on mobile data (`boost_torrent::torrents_downloading`). |
| `TorrentPeerStops`, `TorrentPeerBreaks` | The relay socket closing (cancel, or mobile data gone); librqbit marks the peer dead and may retry it later, over Wi-Fi or mobile data. |

## A finished connection takes over a slow one's tail

With no part left to start, a connection that is done used to stop, and the slowest one decided alone when the file was there. Now it asks the server for the tail of the part that would be done last. The slow connection is never stopped for this: it goes on writing while the taker asks, and hangs up when it reaches the end it has left.

```mermaid
stateDiagram-v2
  state "Connection free, no part waits" as Free
  state "Asking for the tail" as Asking
  state "The tail is its own part" as Own
  state "The tail waits" as Aside
  [*] --> Free
  Free --> Asking: a part has more than 4 s left
  Asking --> Own: exactly that range is answered, and the slow part has not reached it
  Asking --> Free: the slow part got there first
  Asking --> Free: refused (429, 503), so fewer connections until its Retry-After is over
  Asking --> Free: any other answer or none, so no more tails in this run
  Own --> Free: the tail is written
  Own --> Aside: its connection breaks and the server does not give the range again, whatever it sends
  Aside --> Own: the other parts are done, so it is asked for again
  Aside --> [*]: still not given, so it is judged like any part, and the download keeps all it has
```

| Rule | In plain words |
|---|---|
| `EveryByteOneOwner` | The parts, in memory and in the resume file, cover the file exactly once: no byte belongs to two parts or to none. |
| `OwnerWrites` | A byte is only written by the part that owns it at that moment. A task that lost its tail can't write into it late, and no byte is being written by two. |
| `NoHoles` | What the layout or the resume file calls written is in the file, also after a pause or a kill at any moment. |
| `UnderLimits` | A taker counts as a connection: never more than the setting, nor than the server took. |
| `FailedTakeoverIsFree` | A tail the server did not give, or gave once and then no more, never ends the split, drops a byte or stops the download while another connection is at work or a part waits for one. |
| `RestsOnlyWhenRefusedAlone` | The server is left alone for its `Retry-After` only when it refused the download itself, with no other connection open. A refused extra connection never keeps the next part waiting for a connection the server does give. |
| `FinishedIsWhole` | A finished download has every byte. |

| Design | What it did | Result |
|---|---|---|
| `PartTakeover.cfg` | Ask first. Move the tail in one step under the layout's lock once the answer is that range, never past what the slow part has claimed for the write it has under way. A tail whose connection breaks and that is not given again waits until the other parts are done. | All rules hold with a file of four blocks, three connections and one kill. |
| `TakeoverIgnoresClaim.cfg` | Move the tail when the slow part has not *written* it yet, whatever it is writing. | `OwnerWrites` breaks in 8 steps: the slow part claims a block, the tail that starts with it changes hands, and the block lands in a range that is no longer its own. |
| `SilentRequeuedEarly.cfg` | Queue the part of a silent connection at once, before its task has ended. | `OwnerWrites` breaks: the next connection writes bytes that a write still under way covers too. In the code the part goes back (`put_back`) only after the aborted task was joined. |
| `TakeoverCutsFirst.cfg` | Cut the slow part first, then ask for the tail like for any waiting part. | `FailedTakeoverIsFree` breaks in 4 steps: both parts start, the tail is cut off, its request gets a web page, and a download that needed no further request stops. With a server that stopped giving ranges it loses its split and its bytes one step later. |
| `TailEndsSplit.cfg` | A taken tail is a part like any other from then on. | `FailedTakeoverIsFree` breaks in 7 steps: both parts start, a taker asks and gets the tail, its connection breaks, the link runs out, and the refused tail ends the split and drops what the running parts have. |
| `TailStopsRun.cfg` | A taken tail that is refused waits for the others, but any other bad answer to it stops the download like it does for any part. | `FailedTakeoverIsFree` breaks in 6 steps: both parts start, a taker asks and gets the tail, its connection breaks, and the next request for the tail gets a web page, a 404 or no answer after every try. |
| `RestForAnyRefusal.cfg` | A `Retry-After` counts for the whole download, whichever connection was refused. | `RestsOnlyWhenRefusedAlone` breaks in 2 steps: one part starts and the next is refused. When the first is done, nothing starts for as long as the server told the second one to wait. |

| Action | Code (`native/maglev-core/src/http_dl/driver/segments.rs`) |
|---|---|
| `PartStarts`, `PartEnds`, `ConnectionBreaks` | `run_parts` and `segment_loop`: a waiting part gets a free connection; the task ends when its position passes the end the part has *now*. A broken connection asks again in place, which is the same two steps. |
| `PartRefused`, `TakerRefused`, `RoomAgain` | `Room`: `refused` and `one_more`. A 401, 403, 404 or 410 to a part counts as a refusal only while another Wi-Fi connection has a part; a link that ran out refuses those too when they ask again, and then the last one is judged as `PartAnsweredOddly` or `PartStopsTheRun`. The waits between tries only delay a step the model has. |
| `resting`, `RestEnds` | `Room::refused` says whether the server refused the download itself: no other Wi-Fi connection is open, and none brought bytes since the refused request was sent. `run_parts` then starts nothing on Wi-Fi before `resume_at`. |
| `PartAnsweredOddly` | `SegEnd::Fallback`, then `fall_back` once every task has ended. A part that got the whole file or an odd status is first asked for again (`UNRANGED_RETRIES`), which is the same step a little later; with bytes saved behind the first gap it then goes through `refused_alone` too. A 401, 403, 404 or 410, or a check that a person is there (`SegEnd::Check`), goes through `refused_alone` first: with every task ended and the layout saved, one byte is asked for, and the split ends only when that is answered oddly itself, or served with no byte saved behind the first gap. For a taken tail only when no other part is left. |
| `PartStopsTheRun` | `SegEnd::Page`, `SegEnd::Expired`, `SegEnd::Exhausted` and a refused redirect, and a 401, 403, 404, 410 or check that one connection alone gets as well (`refused_alone`, then one connection at a time): every task ends and the layout is kept. While `refused_alone` asks and waits, nothing runs and the layout is saved, as after `NetworkChanges`. For a taken tail only when no other part is left; there a check is asked about once more, because it may have been sent while another connection was still open, and a 401, 403, 404 or 410 a few times more. A 404 then ends in `Event::HttpFatal`, the others in `Event::Auth`, and the download stays split. |
| `TailSetAside`, `AsideAgain` | `run_parts`, for any end that would end the split or stop the download: `PartsShared::is_taken` knows the tails, and the part goes to the `aside` list until no task runs and no part waits. |
| `PartClaims` | `PartsShared::claim`, called by the task before every write, under the layout's lock. |
| `WriteLands` | The write itself, then `publish` under the same lock. |
| `TakerAsks` | `run_parts`, every 250 ms: `tail_keep` picks the cut, `spawn_task` starts the taker with a `Takeover`. |
| `TakerAnswered` | `Takeover::answered` and `PartsShared::take_tail`: the check and the move are one step under the lock. |
| `TakerGivesUp` | `NotTaken::Late` and `NotTaken::Odd`, also after 10 s without an answer. |
| `Flush` | `flush_parts`: a snapshot under the lock, then the sync, then the resume file. |
| `NetworkChanges` | `Outcome::Stalled`: every task ends before a part starts again. |
| `YouPause`, `AndroidKillsMaglev`, `RunStarts` | The transfer task is dropped with its tasks, and with it what `Room` knew about the server; the next run reads the resume file (`choose_parts`). A change to another network is both steps at once (`Downloads::network_changed`). |
| `Finishes` | `Outcome::AllDone`. |

It leaves out a server that goes on refusing parts with a 401, 403, 404, 410 or a check once nothing else runs, but serves one byte asked for alone: the parts then go on one connection at a time, which is [`RefusedPart.tla`](../link-downloads/RefusedPart.tla). It also leaves out how big a tail is and which part loses it (speed, not safety), the parts on mobile data (`BoostMode.tla`; only a Wi-Fi part is cut this way), and a download that starts a new run while a write of the old one is still landing: that write puts the same bytes of the same file in the same place.

## A stream never waits for itself

A video stream asks for several segments at once and writes them strictly in order. A segment is read only while the memory has room for it. So a later segment may wait for memory that is free only once the next one to write, the front segment, is written. When the server refuses the front segment (429, 503), that one waits for a request in turn, and the later ones held them all: both waited for good, and the card stayed on Downloading.

All streams share one memory. Before, each had its own of up to 192 MiB, and three streams could hold three times that on a phone with 2 GB. `StreamFront.tla` has one rule for every wait and one for the memory: the front segment is being fetched, or something of the same stream that ends by itself is running; and all streams together pass the limit by one segment each at most.

```mermaid
stateDiagram-v2
  state "Waits for a request" as Waits
  state "Asked for" as Asked
  state "Answered, waits for memory" as Memory
  state "Being read" as Body
  state "Partly read, waits for more memory" as More
  state "Arrived, waits for the ones before it" as In
  [*] --> Waits
  Waits --> Asked: a request is free, the front segment first
  Asked --> Body: answered, and the memory has room
  Asked --> Memory: answered, and it has none
  Memory --> Body: a segment is written, or another stream ends
  Memory --> Waits: the front segment needs its place
  Body --> More: bigger than the guess, and there is no room for more
  More --> Body: a segment is written, or another stream ends
  More --> Waits: the front segment needs its place
  state "Failed, waits a moment" as Again
  Asked --> Waits: refused or stalled
  Body --> Waits: stalled
  Asked --> Again: broken, a server error, or missing (404)
  Body --> Again: broken
  Again --> Waits: the moment is over
  Body --> In: the whole body is there
  In --> [*]: written
```

| Rule | In plain words |
|---|---|
| `FrontGoesOn` | The segment next to write is being fetched or can be asked for now, or one of these is running in the same stream: another request at work, the server's `Retry-After`, the wait before one more request is tried. No stream waits for another one. |
| `TracksEnd` | After any few refusals, breaks and stalls, every stream is written whole. |
| `FailureHoldsNobody` | A segment that failed and waits for its next try never holds up the ones that could be asked for. |
| `UnderLimits` | Never more requests than the setting, nor than the server took. |
| `MemoryBounded` | All streams together pass the limit of the memory by one segment each at most, the front one, which never waits for memory. |
| `StreamBounded` | One stream passes the limit only by what its front segment has more than was known of it. |

| Design | What it did | Result |
|---|---|---|
| `StreamFront.cfg` | One memory for all streams. The front segment of a stream always may be read. A later one needs room in the memory and in its stream's equal share, where every earlier segment that is not written keeps its place, also one that was refused. | All rules hold with two streams of four segments, two requests each, memory for four, one segment twice as big as the guess, and one refusal, break or stall. |
| `OneStream.cfg` | The same with one stream. When the front segment has no request and none is free, the newest one that only waits for memory gives its place up and is asked for again later. | All rules hold with five segments, four requests, memory for two, two bigger segments and three refusals, breaks or stalls. |
| `WaitersKeepTheirPlace.cfg` | A request that waits for memory counts as one at work, so the front segment waits for it. | `FrontGoesOn` breaks in 7 steps: three segments are asked for and the second arrives. The first is refused, and the server is known to take one request. The third has that one and waits for memory, which is kept for the first. It waits for the first segment, and the first segment for its place. |
| `RefusedIsForgotten.cfg` | A refused segment drops out of the count until it is asked for again. | `StreamBounded` breaks in 9 steps: the connections of the first segments break, and the ones behind them are each taken for the front one and read without room. |
| `StopsAtAFailure.cfg` | While a failed segment waits for its next try, nothing else is asked for. | `FailureHoldsNobody` breaks in 2 steps: a segment is asked for and its connection breaks, and the free requests stay unused. |
| `BudgetPerStream.cfg` | Every stream has a memory of its own. | `MemoryBounded` breaks in 12 steps: two streams each ask for three segments and read them all. |

| Action | Code (`native/maglev-core/src/http_dl/driver/stream_run.rs`) |
|---|---|
| `SegmentAsked` | `run_track`: the loop over waiting segments, then the next new ones, up to `room.now` open requests. |
| `MakesWay` | `run_track` calls `Window::free_idle`, which stops the newest request that `ByteBudget::waits` names. The key of a front segment is asked for in the same way (`Window::make_way`): beside open requests it may be refused too. |
| `MayHold` | `ByteBudget::try_take` (`http_dl/stream/mod.rs`), under the lock of the one `SegmentMemory` in `Downloads`. |
| `ServerAnswers`, `BodyIsBigger`, `MemoryComes` | `fetch_segment` (`http_dl/stream/fetch.rs`) and `ByteBudget::take`. A size the server states is taken at once; a body without one takes 8 MiB, then more as it comes. |
| `BodyEnds` | `Window::arrival`, which tells `Room::served`. |
| `FrontWritten` | The write in `run_track`, then `ByteBudget::release`, which wakes the waiting segments of every stream. |
| `ServerRefuses`, `RestEnds`, `OneMore` | `Window::settle` and `Room` (`segments.rs`). The refused segment gives its bytes back and keeps its place (`ByteBudget::ask_again`). `TrackEnd::Status` waits out the `Retry-After`. |
| `ConnectionBreaks`, `BackInLine` | `Window::retry_failed`: the segment waits about 1, 2 and 4 seconds (`Flight::after`, `Flight::ready`) before it is asked for again. After three tries it keeps its failure, and the track ends when it is its turn. So does one that fails while the segments that have not arrived had six tries in all: a server that lost the whole stream is asked a few times, not a few times for each segment. |
| `StallRuleEnds` | `TrackEnd::Stalled`, then `Window::give_back`, as for a track that ended at a failure: segments that have arrived are kept. The stall clock counts the bytes of the front segment, and while it has no request, those of the requests it waits for, so it is never held still. |

It leaves out segments over mobile data (they have places of their own and never take one from Wi-Fi), the guesses that only open fewer requests, a pause (what the stream held is free, and the next run asks afresh), a limit lower than the memory from the chunk setting, the decrypted copy of the one segment being written, the numbers of tries before the track ends and the waits of the whole transfer count, and a last segment that only a rounded duration promised, which is left out after four answers in a row that it is missing.

## What the model leaves out

- More than one torrent or mobile peer: each follows the same steps alone. The part-ownership rule has no torrent twin, because a torrent piece is checked by hash before it is kept.
- Which address goes to mobile data (Wi-Fi first, seeds kept, choking peers dropped). It changes speed, not what is allowed.
- The day or month rolling over, and the clock jumping. The count is kept per period for a short window (`boost.rs` `roll()`): a period not seen yet starts at 0, one seen before gets its own count back, so moving the clock never hands out more than the limit for any one period and never pins today's count to a future day. Each period's count is written with the same lease rule as the rest, so `UnderLimit` holds per period.
- Battery saver, heat, Data Saver and a proxy. Each one is another reason `want` is false in `KotlinActs`, the same as roaming. Heat is worked out from two readings, the battery's temperature and Android's thermal status (`BoostHeat` in `BoostController.kt`), and between 40 and 42 °C the battery keeps its last answer. Both readings are recorded under the lock `evaluate` runs in, and only the one answer reaches `want`, so the rules hold whichever reading comes first.
- Speeds and the share of parts each network gets. They change how fast, not what is allowed.
- The 60-second wait after a VPN goes down and the 30-second release when idle. Timers only delay a step the model already has.

### Large part counts

PartWindow models the full primary window with queued ranges, including a resumed layout with 32 extra tails. It checks request limits and unfinished work when mobile data drops. PartTakeover and BoostMode cover byte ownership, refusals and network policy separately. The large window model assumes a server accepting all requests and makes no throughput guarantee.
