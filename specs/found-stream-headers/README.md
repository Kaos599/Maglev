# Which User-Agent a found stream is fetched with

When you tap a stream in the browser's Found tray, the stream sheet probes the link, shows the qualities, and Start downloads it. Some video hosts bind the playlist link's token to the exact User-Agent that loaded the player frame. Any other User-Agent gets HTTP 403, even with the right Referer and cookies. One host also binds the Accept-Language header the WebView sent with the player page. Maglev's own requests never send that header, so every captured User-Agent can be refused even when one of them is the right one. The WebView can send a page's requests with more than one User-Agent (the request header, the frame's `navigator.userAgent`, the WebView setting), and Maglev cannot tell in advance which one the site bound the token to. It may be none of the ones it saw.

So the probe tries each User-Agent it captured, once each, and moves on only when the site refuses. When all are refused, Maglev reads the player frame again itself, once, and probes the fresh link that page holds. A playlist on another site is requested with only the player's origin as Referer, the browsers' default. That origin's root is the home page, with no player in it, so in that case Maglev reads the tab's page and the player iframes in it instead. The model checks that this never loops, never gives up while a working pair exists, and that Start downloads with the exact link and User-Agent that worked.

Check it:

```bash
node scripts/check-models.js specs/found-stream-headers
```

## Goal

A stream the browser found downloads on the first tap whenever some request Maglev can make gets a 2xx, and otherwise shows "The site refused this link" after a short, fixed number of tries.

## States

The chart shows the design that ships (`FoundStreamHeaders.cfg`). "Refused" means HTTP 401 or 403.

```mermaid
stateDiagram-v2
  state "Reading the stream (User-Agent k)" as Probing
  state "Reading the page again" as Reread
  state "Reading the fresh link" as Fresh
  state "Qualities shown" as Ready
  state "The site refused this link" as Error
  state "Downloading" as Downloading
  [*] --> Probing: you tap a found stream (k = 1)
  Probing --> Ready: 2xx
  Probing --> Probing: refused, k + 1 [another candidate left]
  Probing --> Reread: refused [no candidate left]
  note right of Reread: the Referer page, or the tab's page and its iframes when the Referer is only an origin
  Reread --> Fresh: the page holds a fresh link
  Reread --> Error: no link in the page
  Fresh --> Ready: 2xx
  Fresh --> Error: refused
  Error --> Probing: you tap Try again (k = 1)
  Ready --> Downloading: you tap Start (same link, same User-Agent)
```

## Rules

| Rule | In plain words |
|---|---|
| `DownloadUsesProbedPair` | Start downloads with exactly the link and User-Agent the probe got a 2xx with. If that was the fresh link, the download uses the fresh link. |
| `BoundedTries` | One round sends at most one probe per captured User-Agent plus one for the fresh link, and never the same link and User-Agent twice. No loop. Try again starts a new round with the same bound. |
| `RefreshLast` | Maglev reads the player frame again only after every captured User-Agent was refused, and probes the fresh link only after that. |
| `KeepsRefererAndCookies` | Every probe, and the re-read of the player frame, carries the item's Referer, Origin and cookies. |
| `FindsItWhenPossible` | If the bound User-Agent is one the browser captured, or the re-read finds a fresh link, the round ends with the qualities shown, never with the error. |
| `ErrorIsFinal` | "The site refused this link" shows only after every candidate and the fresh link were refused, or the page had no link. The sheet never stays on "Reading" with nothing left to try (TLC's deadlock check covers that). |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

Each `.cfg` uses three User-Agents, keeps up to two per found item, and lets TLC pick the site's bound User-Agent and whether a re-read works.

| Design | What it did | Result |
|---|---|---|
| `FoundStreamHeaders.cfg` | Try each captured User-Agent in order on 401/403, once each. When all are refused, read the player frame again natively, once, and probe the fresh link with the same User-Agent. Start uses the pair that got a 2xx. | All rules hold in all 444 reachable states. |
| `FirstUaWins.cfg` | Maglev 1.1.2: keep the first User-Agent seen for the item, probe once with it, no retry and no re-read. | `FindsItWhenPossible` breaks in 2 steps: the browser saw User-Agents `a` then `b`, the site bound the token to `b`. The probe sends `a`, gets 403, and the sheet shows the error although `b` would have worked. |
| `RetryForever.cfg` | On 401/403 try the next User-Agent, wrapping round to the first, and never give up. | `BoundedTries` breaks in 2 steps: with one captured User-Agent that the site refuses, the probe sends the same request again, and would keep doing so. |
| `RereadReferer.cfg` | The first version of this fix: the re-read reads the item's Referer as it is. When that is only the player's origin, it reads the site's home page. | `FindsItWhenPossible` breaks in 3 steps: the Referer is only an origin, the one captured User-Agent is refused, the re-read reads the home page and finds no link, and the sheet shows the error although the player page in the tab holds a fresh link. This is what Android 16 showed for issue #169. |
| `DownloadDefaultUa.cfg` | The probe tries the candidates as above, but Start sends the item's first User-Agent. | `DownloadUsesProbedPair` breaks in 3 steps: `a` is refused, `b` gets a 2xx and the qualities show, you tap Start, and the download goes out with `a` and gets 403. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `Init` (the captured User-Agents) | `MaglevBrowserView.kt` `noteNetwork` captures the request's User-Agent header, or the WebView's `currentUserAgent` when there is none. The fix keeps every distinct one per item, up to a small cap, in a new `userAgents` list on `FoundItem` (`modules/maglev-engine/src/MaglevBrowser.tsx` and `FoundClassifier.kt`), instead of only the first. The player frame's own `navigator.userAgent` and the WebView setting join the list. `FoundTracker.add` and `mergeFound` in `components/browser/foundFilter.ts` merge the lists instead of keeping the first value. A playlist found by its response type (`onSniffMessage`) takes the User-Agent and Referer its own request carried, looked up in `RecentRequestHeaders`, so it enters the same list. |
| `SheetProbesCandidate` | `components/browser/StreamSheet.tsx`, the probe effect: calls `probeStream` with `downloadHeaders(...)` for one candidate, and goes on to the next candidate only when the result's `httpStatus` is 401 or 403. |
| `MaglevRereadsFrame` | `resolveFreshStreamLink` (`StreamLinkRefresh.kt`, called from `components/browser/streamProbe.ts`): fetches the item's player frame (its `referer`, for example the `/e/<id>` page) natively with one User-Agent and the item's cookies, then up to 3 of its iframes on the player's site, unpacks the page's scripts, and returns a playlist link with the same path, plus the User-Agent it used. When the `referer` is only an origin (`originOnly`) it reads the tab's page instead (`ReadPage`). |
| `SheetProbesFreshLink` | `StreamSheet.tsx`: one more `probeStream` call for the link the re-read returned, with the User-Agent the re-read used. |
| `SheetShowsRefused` | `StreamSheet.tsx` sets the error phase with the refused message from `probeErrorView`. |
| `YouTryAgain` | Try again in `StreamSheet.tsx` bumps `tries`, which starts a new probe round from the first candidate. |
| `YouStart` | `StreamSheet.tsx` `start`: passes the link and User-Agent that got the 2xx to `downloadHeaders` and `startDownload`, instead of `it.url` and `it.userAgent`. |
| `Downloading` | The download runs in the engine (`driver.rs` sends the given User-Agent on the playlist, key and segment requests). No sheet code runs. |
| Every probe's headers | `components/browser/FoundDownload.tsx` `downloadHeaders`: Referer, Origin and cookies come from the item for every candidate; only the User-Agent changes between tries. |
| [Interactive HLS probing](VariantProbe.md) | `StreamSheet.tsx` and the typed stream check in `app/add-download.tsx` request the list. `driver/options.rs` and `driver/stream_run.rs` pass the opt-in to `stream/mod.rs` where `probe_master` tries at most three advertised child URLs in one round. HTTP 403, 404 and 410 discard failed rows including fragment aliases. Terminal errors stop the round. |
| [Quality and audio choice](VariantChoice.md) | `stream/plan.rs` preserves original variant IDs and lists each variant's available audio IDs. `streamChoice.ts` and `StreamSheet.tsx` limit choices to that set. `select_hls` resolves the chosen quality without retrying a different rendition. |

## On a phone

On Android 16:

1. Open `https://lplaygo.com/d/yzip3nvuot20` (from issue #169) in Maglev's browser and play the video.
2. Open the Found tray and tap the `master.m3u8` stream. The sheet shows the qualities, not "The site refused this link".
3. Pick a quality and tap Start. The download completes, and the file plays in Maglev and in the system player.
4. On a normal HLS site that already worked before this change, tap a found stream. The qualities show on the first try, with no visible delay from extra probes.

## What the model leaves out

- Failures other than 401/403 (timeouts, 5xx, bad playlists). They end the round with their own error, as before; they never trigger another User-Agent.
- More User-Agents than the cap. If the browser sees more distinct ones, the extra ones are dropped, and the bound one could be among them. The re-read is the fallback for that case.
- The site changing between rounds, for example a token that expires while the sheet is open. Try again starts a new bounded round against whatever the site says then.
- Several found items or several sheets at once. Each sheet runs its own round for its own item.
- The download's later requests (variant playlist, key, segments). They carry the same token and need the same User-Agent, which `DownloadUsesProbedPair` gives them.
- How the re-read finds the playlist link inside the page. The model only asks whether it found one that works with the User-Agent it used.

## Cancelling a sheet probe

`ProbeOwner.tla` follows one generation of `StreamSheet` through the longest round. A close, replacement or retry makes its token stale. A pending call may finish. `NoNewWork` requires the number of calls started by that generation to stay fixed from that point onward.

| Model action | Code |
|---|---|
| `Close` | Explicit close increments `token.current` before notifying the parent. Layout effect cleanup retires the previous generation on replacement or unmount. The earlier callback passed to `probeStreamWithAgents` now reports stale. |
| `Start` | In `components/browser/streamProbe.ts`, each candidate and the refreshed URL need headers before the native probe. Three refusals can lead to a cookie lookup and one fresh link read. |
| `Start` inside headers | `streamProbe.ts` passes the same stale check through `FoundDownload.tsx`’s `streamHeaders` to `downloadHeaders.ts`. The target cookie starts with the header build. Frame and page cookies each need another check before dispatch. |
| `Finish` | An active round can end at a probe or an unsuccessful refresh. A stale round stops, and the sheet checks its token before using the result. |
| `Leave` | `onPage` in `app/browser.tsx` sees another document in the stream's tab and `followStreamPage` sets `pageLeft`. The sheet stays open, since an advert or a timed refresh may be what replaced the page. `probeStreamWithAgents` lets the attempt under way finish and tries nothing more. |
| `MayContinue` | `streamProbe.ts` checks `pageLeft` before each later User-Agent, the page read and the fresh link. The first attempt answers the tap, so it always goes ahead. |

`ProbeAfterHeaders.cfg` lets a native probe start after the sheet closes during header preparation. `RefreshAfterCookie.cfg` lets the fresh read start after the sheet closes during cookie lookup. `ProbeOwnerLateFrame.cfg` and `ProbeOwnerLatePage.cfg` omit the check before the corresponding cookie lookup. Each design violates the rule. `ProbeOwner.cfg` checks the guarded round.

`NoDepartedRetry` allows at most the first attempt to complete after the page is replaced. `AnswersTap` keeps that attempt from being dropped. `ProbeOwnerDeparted.cfg` carries on with the other User-Agents and reads the page again after it has gone. `ProbeOwnerDropFirst.cfg` abandons the round as soon as the page changes, so the tap gets no answer. Try again starts a new round, and a page that had already gone does not shorten it. That is why `FindsItWhenPossible` holds for a round whose page stays, and for one started with Try again.
The deferred tests in `scripts/test-browser-found-lifecycle.js` also cover shorter rounds and a live replacement.

The model counts the longest header build with three distinct hosts. Missing or repeated hosts skip lookups, and `getDownloadCookies` answers for all of them in one lookup, which is a shorter build with the same check after it. On a WebView that can't answer it, that one lookup comes first and the three follow, each behind its own check. It assumes a monotonic generation and synchronous dispatch between awaits. It does not model React scheduling, interrupt a cookie lookup or native request already started, or prove that an outstanding call returns.

## Confirming a waiting stream

[ConfirmedChoice](ConfirmedChoice.tla) treats each choice as the video and effective sound identity, independent of master order. Choose is an explicit radio press in StreamSheet. A matching filename does not hide the picker for a partial HLS download. Submit waits for sound when a choice needs it. Submit is Use taking the action claim. Closing the sheet, replacing the transfer or probing again replaces that claim before dispatch. Resolve is the identity guard in refresh_stream_url, using hls_choice in plan.rs. It admits an omitted confirmation or the saved pair. This guard cannot reassign a partial. Other failures can still stop the operation, including a missing rendition or a different segment count. Requests already submitted to native code and byte continuity are outside this model.

## Recovering an earlier HLS selection

[RecoveryReopen](RecoveryReopen.tla) covers the older transfer that stored only the positions of the quality and audio choices. Those numbers cannot select anything from the replacement playlist. An explicit choice supplies the candidate. Begin and Check map to checking the retained files in `stream_run/recovery.rs` and `continuity.rs`. Commit maps to `refresh_stream_url` saving the new choice with `verify_stream_prefix` in the download record. A fresh resolve in `transfer_stream` rechecks the retained bytes before appending, also after a restart. Once a checkpoint of that transfer names the files and the new link, `verify_stream_prefix` is cleared and later resumes go by that checkpoint. An unavailable or changed track cannot authorize truncating the original. The existing 120-second deadline covers the playlist and every byte checked before commit. Large or slow transfers may time out. Dropping verification before commit keeps the saved choice and retained files. NetworkHold stops further prefix requests and leaves the old link in place if a network rule begins during verification. A track must have its original segment count. On restore, the saved bytes and completed segments come from one checkpoint. Start over after a mismatch and Download again after completion both clear the checkpoint and its verification requirement. The model abstracts equality of each track, owner changes and the write decision. It does not prove network availability or filesystem persistence.

## Going on with the saved parts

[PartsClaim](PartsClaim.tla) covers a resume of any stream. Maglev cuts and writes a part only once it is known to be its own. `OthersStayWhole` keeps another app's file whole, `OursIsKept` keeps what was saved from being left behind, and `AsksOnce` allows saved segments to be fetched again only for a checkpoint that can't tell.

| Action | Code |
|---|---|
| `Resume` | `claim` in `driver/stream_run/recovery.rs`: the file number in `stream_files` and `tail`, the ends of the parts. `EndsFit` is the sum of their last 4 KB. |
| `ServerAnswers`, `ServerFails` | `holds` in the same file fetches the last saved item of each track. A failed request goes through the retries in `stream_attempt`. |
| `CheckpointSaved` | `flush_stream_side`, right after the server's answer and at every checkpoint. |
| `PhoneRestarts`, `AnotherAppTakesTheName`, `YouPause` | Android, another app and you. |

`PartsClaimByName.cfg`, `PartsClaimByNumber.cfg`, `PartsClaimByDrive.cfg`, `PartsClaimFailure.cfg` and `PartsClaimEveryTime.cfg` are the rejected designs, each with the rule it breaks. Left out as well is a record with numbers and no ends, where nothing was saved yet or the parts couldn't be read at that moment: the numbers of the file and the drive are then enough, and with another drive number the server is asked. The model leaves out a changed playlist, several tracks and two files with the same last segment at the same place.

[RelinkCommit](RelinkCommit.tla) checks the save decision in `commit_stream_recovery`. A recovered identity, its verification flag and its pause preference must reach the saved list together before success or a task start. The negative case ignores a refused save and reports success while a restart still sees the old choice. The native test forces the final rename to fail for both Download and Add to queue, then retries and reopens the list without a shutdown save.
