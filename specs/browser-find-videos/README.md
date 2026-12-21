# Finding videos before you press play

## Goal

A page that says where its video is lists it in Files before play: in the main page, in a frame from another site, and in the page's own data (structured data, player meta tags, scripts).

## Rules

- The new subframe scan requires document-start injection in Maglev's isolated world. Private mode skips registration and discards frame messages. Basic discovery needs no quality lookup or permission to contact a provider.
- An isolated frame asks for its document nonce through the WebView reply channel. The first reply starts discovery after commit. A full navigation drops the previous proxies. A history change rotates the nonce. Surviving frames scan their current DOM again. The cleared tracker needs each live declaration once, even when its URL appeared on an earlier route. They never resend a saved report. Scan again always delivers the final live slots, even for an empty frame. On pagehide the frame releases its channel and its rows. A cached page requests another binding when it returns. The browser retains at most 128 frame proxies per document and rejects a report whose captured nonce has expired. The [transport model](../video-sites-quick/EarlyRead.tla) covers delayed delivery.
- An item a frame declared carries that frame's origin as its Referer, never the frame's full address.
- A frame declares media only (video, audio, player meta): its images and file links stay the main page's scan's.
- A frame too small to show a player withdraws any previous declarations and a resize scans again. The final batch of a changed scan lists live slots. A missing slot removes its row only when no other frame, main document or network hit owns it. Hidden or tiny player elements are skipped. With blocking on, the browser checks the reporting origin and original embed address against subdocument rules. One frame reports at most 100 distinct items in batches of up to 50. The page's tracker caps the whole page as before (500).
- The page's own statements are read: JSON-LD `VideoObject` (`contentUrl`, `embedUrl`), `twitter:player:stream`, `data-src`/`data-video-src` on media elements, and quoted `.m3u8`/`.mpd`/`.mp4` addresses in inline scripts. Structured data and scripts share one 200,000-character text budget per document. Ordinary scripts contribute up to 20,000 characters each. Scan again resets the main document budget.
- A known YouTube or Vimeo embed (iframe, or a JSON-LD `embedUrl`) becomes a row for the video's own page, named by the iframe's title when it has one.
- The main frame also reports the UA, DRM and blob notes. Scan again asks every committed frame to report current declarations, including previously shown items. The [delivery model](../video-sites-quick/FrameDelivery.tla) covers the reset and history races. A reset does not refill a subframe’s script or item allowance.

## Opening qualities

An explicit Files tap can open qualities on a supported public single-video page even with early reads off. It never grants background permission. Private, sign-in, hidden and ambiguous visits stay manual.

| Model step and rule | Code and check |
| --- | --- |
| Tap, Open, Opens | `app/browser.tsx` calls `videoPick` only on a tap. It uses [Expo Crypto randomUUID](https://docs.expo.dev/versions/latest/sdk/crypto/#cryptorandomuuid) for the one pending ticket. Add consumes it and requests a plain read with the cache enabled. ManualPick misses that read. |
| Trusted, Once | `app/+native-intent.tsx` strips external markers. `takeVideoPick` requires a matching ticket and exact URL within 30 seconds. A replacement or restart invalidates it. ForgedPick, ChangedPick and RepeatPick accept an external marker, changed URL or replay. |
| Stop, Acquire, NoLateLaunch, Settles | Last-holder cancellation marks the read. `VideoSites.runRequest` checks it after acquiring the reader lock and immediately before execution. LateLaunch checks only before waiting. The existing kill loop covers cancellation during process registration. |

`BrowserPick.tla` bounds one tap and two deliveries, abstracting the ticket and expiry as matches or misses. It assumes the lock eventually becomes available. It cannot prove Android scheduling, process termination or elapsed time. `scripts/test-browser-ui.js` runs Files, the native intent rewrite and Add callbacks with a fixture resolver. `scripts/test-video-sites.js` checks guard placement.

## Out of scope

- A player that hides its address until play: unchanged, as the issue says.
- Playlists a player fetches: `StreamSniff` already finds those by response type.
- Frame scans on a WebView without isolated document-start injection (they stay main-frame only, as the rest of the document-start work does).

## Files

- `modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/PageScan.kt` (shared sources, main scan, entry parsing)
- `modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/FrameScan.kt` (every-frame script and its parse)
- `modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt` (registration, message handling, Referer)
- `modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/FoundClassifier.kt` (a row's own name)
- `scripts/test-browser-found-files.js` (runs the real scripts against a fake page)

## How it will be checked

```bash
node scripts/check-models.js specs/browser-find-videos --jobs 1
node scripts/test-browser-ui.js
node scripts/test-browser-found-files.js
node scripts/test-browser-contract.js
npm run check -- --area browser
```

Pending phone checks with synthetic pages and early reads off — a blog post with an embedded YouTube video lists it before play and opens the quality list; a page with only JSON-LD `contentUrl` lists that file; a `<video preload="none">` inside a cross-site frame lists before play; a page with blocking on shows no rows from ad frames. On an eligible test site, opt in and leave before and after the timer fires. Verify the first visit starts nothing and the second drops only its own holder.

### FoundOwnership

The main report includes the address captured from document.URL at injection. PageScan checks it against the document address, ignoring fragments. Both StreamSniff worlds register reply channels (up to 128) and use a document ID separate from the scanner nonce. They observe buffered entries on first binding only. A new binding ends previous probes and forgets queued work while retaining per-frame budgets. A cached page requests another binding on pageshow. The same ID keys the tray, including its selection and connection test, so a same-address reload cannot reuse a previous row. Scan again retains this ID.

On a device, open a page with 25 text links and navigate to a different path with no links. Check Files immediately and after the delayed flush. Reload a fixed address whose next response omits the player. Verify zero old rows after reload and one new row when the player returns. Change history during a delayed playlist probe and verify that only a fresh request is listed.


One shared URL has two frame origins. Overlap and Release map to FoundTracker.add and reconcile. Durable gives the main page or a request priority. Owner requires the surviving origin. Flush maps to drain and mergeFound before buildDownloadHeaders. Current requires convergence after the last change, with fair flushing, commit and delivery. FoundClassifierTest and test-browser-found-files exercise replacement on either side of a flush.

Navigate clears one page for another. Zero means no remaining row or page header candidates. OldAgents retains those candidates across reset. Manual rescans stay on the same document. Commit permits the new scan. Deliver represents one delayed report crossing the reset, including a request delayed by filtering. test-browser-found-lifecycle checks both guards. Isolated rejects both injecting into the outgoing DOM and accepting a result after its page changed. EarlyScan and LateScan exercise those alternatives. StickyOrigin and StaleTray separate native and tray retention. The model abstracts WebView timing and assumes ordered UI events.

VisitSpec follows two documents with the same or different URL, one pending discovery from the first and one fresh hit on the second. ReplacePage maps to resetPageState and the tray reset in onPage. Bind maps to the StreamSniff reply channel. CompleteOld checks the captured probe or blob generation, the DOM report address and nonce, or the onFound batch ID. OwnVisit excludes every old effect. CurrentHit and Rediscovered require fresh results after binding, assuming eventual callback delivery. A row stands for a result or a note. The model assumes ordered page events and a live channel, abstracting 25 old documents as one batch. UrlOnly, UnboundSniff, WrongDom and LateBatch reject dropping each check. See FoundClassifierTest and the browser found-files and lifecycle scripts.

VisitTimer checks one reload at the same URL with consent and quota available.
Loading, Replace and Commit update the live tab before or between renders.
Render maps to earlyVisit and effect cleanup in app/browser.tsx. FreshTimer
requires a fresh delay after a committed replacement given a fair render,
even if both events arrive together. Expire abstracts one timer callback
in scheduleEarlyRead. It records a valid start or a
violation (uncommitted or stale). TimerBeforeCommit,
TimerByAddress and ReuseTimer each drop one guard. EarlyRead in video-sites-quick
checks delay, quota and cancellation. The browser UI fixture runs the screen's
memo and effect with delayed callbacks.
