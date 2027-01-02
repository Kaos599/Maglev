# Finding videos before you press play

[PlayerType](PlayerType.tla) follows one exact stream address. A new HLS or DASH declaration
can correct a page-only hint for the same owner. A playlist reported through `stream-sniff`
takes precedence over that hint, even when both agree. A later page declaration cannot replace it.

## Goal

A page that says where its video is lists it in Found before play: in the main page, in a frame from another site, and in the page's own data (structured data, player meta tags, scripts).

## Rules

[PlayerScan](PlayerScan.tla) checks one initial scan and one possible source attachment in either scan context. A supplied source on an ordinary player must appear even before Play. The model treats ad evidence as an input. PosterLost rejects size-only filtering, AdPlayer admits a blocked player and Decoration schedules work for class or style churn. The observer still coalesces source mutations. The executable scan fixtures check the actual attributes and ad hints.

- The full FrameScan script requires document-start injection in Maglev's isolated world. Private frame declarations are provisional and require a live isolated profile whose session matches the document. Never grant private body reads, legacy declarations or automatic lookups. Basic discovery needs no quality lookup or permission to contact a provider.
- An isolated frame asks for its document nonce through the WebView reply channel. The first reply starts discovery after commit. A full navigation drops the previous proxies. A history change rotates the nonce. Surviving frames scan their current DOM again. The cleared tracker needs each live declaration once, even when its URL appeared on an earlier route. They never resend a saved report. Scan again always delivers the final live slots, even for an empty frame. On pagehide the frame releases its channel and its rows. A cached page requests another binding when it returns. The browser retains at most 128 frame proxies per document and rejects a report whose captured nonce has expired. The [transport model](../video-sites-quick/EarlyRead.tla) covers delayed delivery.
- An item a frame declared carries that frame's origin as its Referer, never the frame's full address.
- A frame declares media only (video, audio, player meta): its images and file links stay the main page's scan's.
- A frame too small to show a player withdraws any previous declarations and a resize scans again. The final batch of a changed scan lists live slots. A missing slot removes its row only when no other frame, main document or network hit owns it. A poster-hidden or tiny video can declare media before Play. Skip videos marked by the blocker and hidden players with ad or tracking hints. With blocking on, the browser checks the reporting origin and original embed address against subdocument rules. One frame reports at most 100 distinct items in batches of up to 50. The page's tracker caps the whole page as before (500).
- The page's own statements are read: JSON-LD `VideoObject` (`contentUrl`, `embedUrl`), `twitter:player:stream`, `data-src`/`data-lazy-src`/`data-video-src` on media elements, and quoted `.m3u8`/`.mpd`/`.mp4`/`.webm` addresses in inline scripts and in a player's `data-` settings (a fixed list of names, 60 elements at most, never inside a link, nor on an element other than a video or audio one that holds a link to another page of the same site: both are previews). Escaped slashes, quotes and character codes are decoded first, and an address with `{` or `}` is a template, not a file. An address with no ending counts when the `type` in its own entry names HLS or DASH, and then it is listed as that stream. Only that entry's own keys count, `file` and `src` before `url`. A player's type also covers the untyped entries of its own `source` or `sources`, and an address that names another kind of file never becomes a stream. An address kept in base64 counts when the text decodes to a whole `http(s)` address of a video or playlist; at most ten a script.
- An open web component is searched like the page for media elements, player settings and known embeds, also before play, and watched for changes. No search finds a component, so the first 4,000 elements of a page are asked one by one, for at most 20 components, nested ones included. A blocked component, one inside a link and a clip inside a link of one add nothing.
- Structured data, scripts and settings share one 200,000-character text budget per document, in that order. Ordinary scripts contribute up to 20,000 characters each. A longer script is searched for media addresses and only the text around them is read, over at most 2,000,000 characters per document; past that a long script gives only its first 20,000. Scan again resets both limits for the main document.
- A known YouTube, Vimeo or Dailymotion embed (iframe, or a JSON-LD `embedUrl`) becomes a row for the video's own page, named by the iframe's title when it has one. So does one that keeps its address in `data-src` or `data-lazy-src` until a tap or a scroll. The original address still goes to the blocker's subdocument rules.
- An element the scan cannot reach (never added to the page, or inside a closed web component) is known from the page's own list of loaded media, reported by `StreamSniff`. The page's word is only a hint: a row needs a request Maglev let through with a Range header in the same document, which a blocked file, a poster and a made-up address all lack. An address whose ending already says what it is has a row from its request; there the report tells that it is a file of its own and no piece of a stream. Alongside a playlist, an unnamed media load requires an independent GET for bytes=0- and a non-segment address. A separate frame's whole-file signature can qualify with the same request proof and a known size. The one-frame FileAlone rule still applies. The browser lists a load when it ends, so a file of more than a few megabytes shows up once it has loaded or the player moves on. A request for the whole file (`Range: bytes=0-`) can say the same at once for other formats; it cannot establish that a transport stream is not a segment. One frame reports at most 50 of each kind for each page it shows, and nothing is read from the network.
- A wiki run by MediaWiki (its pages say so in `<meta name="generator">`) has a page for every file at an address that ends like the file, `/wiki/File:Title.webm`, and more for its subtitles and discussion. Its file names can't hold a colon, so on such a page a link whose last part is `Name:title` is a page and adds nothing. A link the wiki marks as external counts only in the page's own folder, and so does one to another host, where the top of a site is no such folder. A link with a `download` attribute and one below another page's name stay, because those can lead to the file. The page itself loses the row its own request made, unless the page names that address as media or a player loaded it.
- The main frame also reports the UA, DRM and blob notes. Scan again asks every committed frame to report current declarations, including previously shown items. The [delivery model](../video-sites-quick/FrameDelivery.tla) covers the reset and history races. A reset does not refill a subframe’s script or item allowance.

## A stream and its parts

[StreamEvidence](StreamEvidence.tla) abstracts a selected stream and an unrelated one for refresh,
playing marks, numbered transport streams and private page replay. Identity rejects accepting another stream on path, folder or range alone and rejects a private replay.
The code paths are StreamLinkRefresh.findFresh and streamProbe, nowPlaying.playingIds, and classifyNetwork in
FoundClassifier. The executable fixtures cover the actual addresses and request handling; the model does not prove URL parsing. WholeRequest separately rejects treating an ambiguous range as a file while preserving an independently declared file.


[StreamName](StreamName.tla) models editing the save name, a probe restart, and selecting a different
stream. Edit maps to StreamSheet's text change, Retry to its layout-effect restart, and Select to a
new selection. Preserved rejects resetting an edit on retry; Fresh requires a new selection to start
with its own default. The browser UI regression runs the synchronous probe setup itself.


[StreamCapacity](StreamCapacity.tla) follows four videos of one server that share two places. A full server's oldest row makes room
for the newest (`ManifestAdmissions`), because the newest is most likely the video just opened. The one that plays never
goes, and a row that made room comes back once, so channels that are all asked for in turn come to rest. Qualities named by
a main playlist take no place. Reject refuses the newest, Evict drops the one that plays and Thrash lets rows return
for ever. Addresses that differ only in a token or a reload field still share four places, and a fifth is refused there:
a live player asks for a new one every second.

[StreamFeed](StreamFeed.tla) follows a page with several videos, where each has a main playlist and one that the main one
names. They are asked for in any order, and all of them take a place until the main one has been read. Ask is
`ManifestAdmissions.admit`. Read is `ManifestAdmissions.names`, when the page script has read a main playlist: what it
names gives its place back, and `FoundTracker.restore` brings back a row that had made room. Files counts playlists
instead of videos. Ignore doesn't listen to a main playlist that had to make room, and Forget frees the place but brings
nobody back: each loses a video. A server has 40 places, enough for a feed of a dozen videos that nobody can read. The
script reads eight playlists and two more for every main one it finds, 32 at most, most of them from the browser's own
copy. In the background the list asks each server for the size of eight streams.

[CarriedVideo](CarriedVideo.tla) covers an address change inside the page. Only the row of what plays crosses it, with its
main playlist and its own title. Its frame is asked again: the row goes when nobody answers in three seconds, or when that
player plays something else, and a pause keeps it. It crosses a second change too, makes no room for other playlists, and
belongs to the new view once that asks for it itself. Clear drops the video that plays, All shows the old view's files as
the new page's, Keep ignores the next video, Trust never asks, Twice forgets the row at a second change, Crowd lets other
playlists push it out and Disown drops a row the new view asked for. The model has two changes; `CarriedRows` stops after
three without an answer.

[StreamIdentity](StreamIdentity.tla) models three admissions per host and two per group.
Key represents the exact request in StreamSniffGate and the HLS row in Files. Different rejects
path-only matching. Distinct keeps the raw query, including each reload's delivery directives.
Fair reserves room for another selection by limiting related requests. Bounded checks the host cap.
The fixtures exercise the real limits, query spellings and opaque paths.

[StreamPromotion](StreamPromotion.tla) follows two links with the same normalized file URL.
One response proves it is HLS before or after the files were sent, then the page repeats both links.
Promoted requires the exact file to disappear and stay gone. Independent protects the other link.
ExactURL requires the tracker to withdraw a sent file when replacing it so the receiving list
cannot keep its shortened URL. FoundClassifierTest exercises both batches and a response between
the two drain calls.


[StreamParts](StreamParts.tla) follows a main playlist, one of its qualities, one piece and another film of the same
folder. The player asks for the first three in that order and for the other film at any moment, and each can be
recognised later still: an address that hides its type is known only by its reply.

A playlist gives up its row only when it is known to belong to the main one. The proof is the main playlist's own text,
which Maglev's script reads in the page once a player runs. An unread playlist called "master" does not prove that
another stream in its folder belongs to it. MainStands and OtherStands preserve both films; QualityFolded follows an
explicit declaration. Order, Arrival and Cover reject inferring ownership from request order, arrival or a name.

Each playlist represents one exact request in this model. A quality reloaded with a different
delivery directive, range or token has a different address. Only a request explicitly named by the
main playlist folds into it. FoundClassifierTest checks this with distinct low-latency reloads.

A piece folds into its stream even when it was sent as a row before. What counts as a piece is in
[the boundary](../../handbook/engine-boundary.md): its place and its look, and for a `.ts` file one of them is enough.
A piece no playlist claims stays a file, and one held back returns when the playlist that claimed it is withdrawn.
Sticky never takes a sent row back, Always drops every piece and AnyPage accepts the batch of the page before.

[DashTracks](DashTracks.tla) follows a DASH list that plays from whole files of one track each, one such file and another
film of the same folder. Alone a track file is a film with no sound, or only the sound, so it is held back while the
list that names it has a row. The proof is the list's own text again.

| Action | Code |
|---|---|
| Ask, Recognise | The request passes `noteNetwork`, or the frame reports the list (`report` in StreamSniff) |
| Read | `read` in StreamSniff, for two lists a page, from the browser's cache when it is there; `tracksOf` finds the files |
| Name | The page scan, or a media element that loads the file by itself (`own` in FoundTracker) |
| Withdraw | The last frame that declared the list goes (`FoundTracker.reconcile`), or the list makes room for a newer one (`FoundTracker.drop`) |
| Send | `FoundTracker.drain`, which works out again what is held back |

The list is read only after a script asked for a file it could name (ReadForATrack, which Eager breaks). Folder takes
the place for the proof and loses the other film. Blind believes a list that Maglev can't save: a live or protected one,
one of several periods, one with no length, one whose only sound can't be joined to its picture, or one the engine's
reader refuses. `tracksOf` keeps the rules of `stream/dash.rs` for that. Then the file is all there is, and it stays, as it does when only the start
of the list could be read. Sticky keeps it hidden after the list has gone, and Overrule hides a file that the page itself
offers. A list that names one file only, on however many servers, holds nothing back, because that file is the whole film. FoundClassifierTest and
`scripts/test-browser-found-files.js` check the code.

## Files a script loads, and playlists a service worker answers

A script can load a whole file and hand it to a player as a blob. An address with no ending then says nothing, so a player
frame that may inspect reads the first 4 KB: three files a page at most, out of its eight checks, and none once the page
has a playlist or one look found a piece of a stream. The bytes have to name a film or song and show that it is not
protected: an MP4 whose `moov` box, or a WebM whose track list, is not in those 4 KB is left out.

The first piece of a stream can carry the same start as a whole file. So a row needs more than 128 KB, and a size that
its bytes agree with. Without that (a fragmented MP4, a WebM or WAV of another length than it states, an MP3 with no tag,
an Ogg file, a size nobody told) it counts only when the player asked for everything (`Range: bytes=0-`). A piece found
later takes back that frame's rows that were only guessed; a file the player asked for from start to end stays. Once the
main page plays something protected (an `encrypted` event, or a player that holds keys), the files of every frame go and
no more are listed. In an embedded frame only the `encrypted` event tells it, and only that frame's files go: other
frames keep theirs and can still list more. Asking which protection the phone has does not count. FileAlone, PieceAlone, AskedKept and LockedAlone in
[ManifestEvidence](ManifestEvidence.tla) cover the order.

A film a player adds piece by piece to Media Source gives no row when its script loaded it with one plain request. Such a
file is always written as a stream of pieces, so its bytes can't show that it is all of it. A missing row is better than a
few seconds saved as the film.

What a service worker answers never passes the app as a request of the page. The page's own list shows it, with a
`workerStart` time, so an address ending in `.m3u8` or `.mpd` there is reported by its ending. Nothing is asked for a
second time, and a refused one is left out. The app saw no headers for it, so it gets the frame's origin as its Referer.

Not covered, by choice: a playlist with a disguised ending that a web worker fetched. No list the page keeps names it, and
the app can't tell such a request from the page's own. Asking for it again could use up a link or upset a chat session.

An address with no ending can say in its query what it is (`format=m3u8`). `classifyQuery` in FoundClassifier takes only a
whole value of a few known names, and leaves out statistics, scripts, pieces and addresses that carry another one.
FoundClassifierTest has the examples.

## Playlists written out in the page

A page can carry a whole playlist as text, in one of its own scripts or in a `data:` address, plain or in base64. No
request names it. So a script in Maglev's isolated world reads each inline script once, when the page is complete or when
a script is added later, in idle time: two million characters a document at most. It asks the network for nothing. It tells
the app the addresses the playlist names, with the same message a fetched playlist gets and `i: 1`: the best quality of
each height of an HLS main playlist, and the `Location` of a DASH one. The app treats such an address like a request of the
page that it did not see: ad blocking decides first, a page on the internet can't name one in the home network, and a page
gets 24 such rows. They take no other row's place, and a row that is there already stays as it is. This also works in a
private tab, since nothing is asked for and nothing is kept.

[PageText](PageText.tla) has a page that changes its scripts and its address while messages are on their way. Read maps to
`take`, Bind to `again`, Move to resetPageState and Arrive to onNamedPlaylist. Current rejects a message of the former view
(Late) and a script the page no longer holds (Ghost). Told rejects an address change that loses what the page still holds
(Forget), ReadOnce rejects reading everything on each pass (Again) and Bounded a list without a limit (Flood).

## Playlists only the page's own scripts see

A playlist can come as a `blob:` address, as the answer to a form, from a service worker, as JSON that may not be kept, or
under an address with a one-time ticket. The looks above leave all of those out, because they would have to ask again. The
page already has the answer, so `PageAnswers` takes it from there, for every site alike. It puts a small script into the
page's own world that wraps six ways to read an answer (`text`, `json`, `arrayBuffer`, `blob`, `bytes` and `body` of a
Response), `send` of XMLHttpRequest, and `URL.createObjectURL`. `PageAnswers.ON` turns all of it off.

- It only adds. Everything else runs as before and is not told of it. An address that has a row already is left alone, and
  a new one needs a place nobody else has to give up. When the script can't be put in, or fails, the page and the other
  looks go on as without it.
- The page keeps its own promise, answer and errors. The look reads a clone, and only when the page starts to read: first
  the type and the size, then the first bytes, and the rest (64 KB at most) only if those are a playlist's. Sound, video,
  fonts, pages, styles and scripts are not looked at, nor anything over 5 MB. An answer of unknown size that the page reads
  piece by piece is left out as well: a copy would make the browser load all of it at once.
- On a sign-in or payment page it reads the same: the first bytes of a data answer the page reads itself, which are
  forgotten unless they are a playlist's. It never reads a request, what was sent with it, a form or a password.
- It hands the text to the script in the isolated world by an event with a random name. That one judges the content, adds
  its own frame's document and tells the app: `i: 2` for the address of the answer, and `i: 1` with `o` for the qualities it
  names. Those count only when the page had to send something to get the playlist (`o` says from where), and always for a
  `blob:` or `data:` address. One document hands over 32 playlists at most and a frame reports 24 addresses.
- The page could make a text up, so the addresses pass the same checks as the ones written out in a page: ad blocking, no
  home network from a page on the internet, and only headers of a request Maglev saw itself.
- After a same-document address change, an answer needs exactly one resource-timing entry at or after that change. An
  answer without one, or with several for the same address, is left out. Timing does not identify a particular response:
  if an older request has no entry and a newer request uses the same address, the old answer can still be mistaken for it.
- It asks the network for nothing and keeps nothing, so it also works in a private tab.
- A page that looks for it can tell. A wrapped function prints as native code without its name, and an error has one more
  line in its trace. The script adds no object or name of its own. It runs in strict mode and uses no pattern (regular
  expression), so the page can't reach its functions, or the name of the event, through a call of its own, and the page's
  last match stays what it was.
- A robot check looks for changed functions, so the script stays out of where one runs: a page that came with 403, 429 or
  503, a frame smaller than any player (its width times its height under 25,000), and a sign-in tab. A frame that has no
  size yet gets it once it is shown in a size that a player has.

[PageAnswers](PageAnswers.tla) has one frame, three playlists, an address change and a frame that goes while reports are on
their way. Hand maps to `judge`, Bind to `again`, Follow to resetPageState, Find to addStream and Arrive to
onNamedPlaylist. Current rejects listing what the former view asked for (Blind), One a second row (Twice), Kept a row
that is pushed out (Push), Gone a report of a frame that left (Ghost), and Told losing what came before the app said which
document it is (Deaf).

Left out for now: video addresses inside a JSON answer, and anything a web worker reads.

Not covered, by choice: a playlist in the page that names only its pieces. It has no address of its own, and the engine
saves from an address. The same goes for a quality whose sound is a list of its own: saved alone it would have no sound.

Not covered, by choice: the look at a playlist with a misleading type, in a private tab. That tab's WebView keeps no cache
(`LOAD_NO_CACHE`), and it then sends even a request marked `only-if-cached` to the server. So the look can't be done without
asking a second time. What the page's own scripts read is found there too, see above.

Not covered, by choice: a playlist written inside a JSON reply. It has no address, so nothing could be saved from it, and
reading the reply again repeats the page's own request, which may work only once.

## Legacy child declarations

On WebViews without isolated injection, the existing StreamSniff page-world
channel can carry a limited declaration from a child frame. Keep FrameScan
and its nonce isolated. Only accept an explicit HTTP(S) HLS or DASH manifest
path (.m3u8 or .mpd) on a media element or its nested source. A blob,
an opaque address, a filename in script text or a claimed response type
cannot supply this evidence. Treat the message as untrusted.

[LegacyDeclaration](LegacyDeclaration.tla) follows one normalized media
address and one delayed message. Grant requires a registered legacy child
of the current committed document, an active foreground tab, inspection
enabled and private mode off. Disabled includes sign-in tabs. Hide, loss
of permission, detach, withdrawal, rescan and navigation retire pending
evidence. A new grant must read live declarations. A delayed message cannot
become current by showing the tab again or revisiting the same address.
The model represents a fresh binding or slot revision as a current message.

Deliver lists a provisional row before play. Neither discovery nor rendering
that row may start a request, including the size lookup in useFoundSize.
An explicit tap is separate from automatic probing. Observe represents
independent network evidence for the same item. Withdrawal of the last
declaring owner removes a provisional row but preserves an observed one.
History replacement and full navigation clear both kinds of ownership.
FoundOwnership covers multiple frame owners. PlayerTitle covers naming.
In PlayerTitle, Reset is another document replacing the page. It empties Found
but leaves an open quality sheet alone: someone picked that stream on purpose,
and an advert or a timed refresh may be what replaced the page. selectStream
copies the page's title, address and user agent when the sheet opens, and
followStreamPage accepts a late title from that document only. TitleDeparted
reads the page now showing instead, so the sheet takes the new page's title.

[LegacyDeclarationBudget](LegacyDeclarationBudget.tla) scales the limits
down to one distinct address per frame and two frame/address pairs per
document. Three successive proxies and two addresses exercise both limits.
Scan again clears live declarations. The same frame can report a previously
charged URL even at capacity. Neither rescanning nor replacing a frame
refunds the document's reservations.

| Negative controls (after the module name) | Rule broken |
| --- | --- |
| Early, Background, Private, Disabled, Main, Isolated, Detached | Consent at grant |
| Hidden, Replay | Revocation on hide and rejection of stale delivery |
| Guess, Probe | Explicit manifests and no automatic request for a provisional row |
| Miss, Ghost, Erase | Pre-play listing, final withdrawal and retention of network evidence |
| Frame, Document, Refund, Recycle, Forget | Per-frame and document limits, persistent charges and reuse |

The models abstract URL parsing, DOM timing and actual network traffic.
Check a cross-origin child with a titled video and nested source before
play. Open Found and verify zero extra requests. Remove the source before
and after a real request, hide and show the tab, change history with a
message in flight, and repeat Scan again at capacity. Check that private
and sign-in tabs never receive a declaration grant.

## Opening qualities

An explicit Found tap can open qualities on a supported public single-video page even with early reads off. The first read keeps the account off. A login challenge offers an explicit account retry, which starts a fresh read for that link. Neither action grants background permission. Private, sign-in, hidden and ambiguous visits stay manual.

| Model step and rule | Code and check |
| --- | --- |
| Tap, Open, Opens | `app/browser.tsx` calls `videoPick` only on a tap. It uses [Expo Crypto randomUUID](https://docs.expo.dev/versions/latest/sdk/crypto/#cryptorandomuuid) for the one pending ticket. Add consumes it and requests a plain read with the cache enabled. ManualPick misses that read. |
| Trusted, Once | `app/+native-intent.tsx` strips external markers. `takeVideoPick` requires a matching ticket and exact URL within 30 seconds. A replacement or restart invalidates it. ForgedPick, ChangedPick and RepeatPick accept an external marker, changed URL or replay. |
| Stop, Acquire, NoLateLaunch, Settles | Last-holder cancellation marks the read. `VideoSites.runRequest` checks it after acquiring the reader lock and immediately before execution. LateLaunch checks only before waiting. The existing kill loop covers cancellation during process registration. |

`BrowserPick.tla` bounds one tap and two deliveries, abstracting the ticket and expiry as matches or misses. It assumes the lock eventually becomes available. It cannot prove Android scheduling, process termination or elapsed time. `scripts/test-browser-ui.js` runs Files, the native intent rewrite and Add callbacks with a fixture resolver. `scripts/test-video-sites.js` checks guard placement.

## Out of scope

- A player that hides its address until play: unchanged, as the issue says.
- A player inside a web component that has loaded nothing yet, and a playlist sent as JSON.
- Playlists a player fetches: `StreamSniff` already finds those by response type.
- Full child-frame scanning without isolated injection. The legacy exception covers explicit media manifests only.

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

On a device, open a page with 25 text links and navigate to a different path with no links. Check Found immediately and after the delayed flush. Reload a fixed address whose next response omits the player. Verify zero old rows after reload and one new row when the player returns. Change history during a delayed playlist probe and verify that only a fresh request is listed.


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

StreamRescan follows one playlist still in the bounded tracker. Init covers
a network request, a frame declaration, both or neither. The player can
disappear before Scan again. ScanAgain maps to resetFound, which keeps the
rows and queues them again (FoundTracker.rescan). ScanDom maps to scan and
bindFrameScanners. Legacy child declarations use their own grant and budget models.
Flush maps to drain and onFound. Leave covers failure or a new document,
including same-address replacement. Exact rejects ForgetRequest and
ReplayFrame, which respectively lose a request or replay a withdrawn
declaration. Isolated rejects LeakRequest. Settles assumes scans and flushes
run unless the page changes. Repeated scans require no new request.
FoundClassifierTest covers duplicate observations, eviction and headers.

FoundRescan follows the Found list over Scan again: listed, removed and ticked
files, and one the page added since. NothingDropped: a scan drops no file and
no tick. RemovedStay: a removed file returns only when the list is empty.
BringsBack: an empty list is filled again. Scan maps to scanAgain in
app/browser.tsx with FoundTracker.rescan, Remove and Undo to foundDismiss,
Tick to foundBatch. RescanForgets is the older design, which emptied the list.
RescanUnticks and RescanUnhides each lose one other promise. A page at its
limit of 500 files is outside this model: a new file there pushes out the oldest.

BatchAdd follows a big batch into the engine while Android may close the app at
any step, up to twice, so the files left over can be taken up again. NothingSilent:
in the end every file is in the engine or the person was told about it.
CountedOnce: the question after a restart counts no file twice and none that is in
the engine. AddedOnce: no file is added twice. The engine refuses a second copy of
a link only while the first is not over (same_link in http_dl/driver.rs), so the
app looks for the mark each download of a batch carries (batchMark) and does not
lean on that refusal.

| Action | Code |
| --- | --- |
| Begin, AddThem | `begin` in utils/browser/batchJournal.ts. For a batch that is taken up again it writes the new note in the place of the old one, in one write |
| Add | `startBatchFile`, a few at a time through `runBatch`. A server that asks for a break gets its files later, and one that only refuses fails the rest of them |
| End | A download finishes |
| WriteDown | `added` in batchJournal.ts, every ten files, and at once for a file that was in Transfers already |
| Tell | The one message at the end of `runBatchFor` or of UnfinishedBatch, then `end` |
| Start | UnfinishedBatch reads the notes and leaves out what the engine's list has (`notInEngine`) |
| Show, Forget | UnfinishedBatch asks once nothing covers the notice, and forgets only after it could be read |

A Retry of failed files is a batch of its own and starts at Begin. A download the
person removed from Transfers before the question is offered again. BatchAddCap is
the older limit of 25, which dropped the rest without a word. BatchAddNoJournal
writes nothing down and BatchAddDropFailed forgets the files that had failed.
BatchAddTwoNotes keeps the old note until every file ran, so closing the app again
counts each file twice. BatchAddNoLookup trusts the note alone, and a file that
finished before the restart comes in again. BatchAddTimer forgets the files some
seconds after the question was raised, seen or not. The engine's own queue is not
modelled here.

RequestReset checks one delayed request crossing a main-frame failure.
Deliver maps to shouldInterceptRequest after filtering. Both request paths
check ownership, currentView and loadFailed under the tracker lock
before noteNetwork can store a playlist or its headers. Invalidate maps to
onReceivedError rotating the nonce, clearing the tracker and recentHeaders
and setting loadFailed under that same lock. The sniffed list is cleared
on the main thread before reporting the error. Ordinary navigation and
history replacement use resetPageState. tearDown retires the request view
before a replacement can start. A forgotten page rejects further reports.

Isolated forbids retained rows and headers after failure. Settled assumes
the callback and failure handler eventually run. SplitReset uses Finish to
reopen the old gap between clearing and invalidation. KeepHeaders omits
header cleanup and LateRequest accepts a delayed callback. The lifecycle
script checks the lock boundaries and callback ownership. StreamRescan
covers the later tray flush. The model does not simulate WebView scheduling.

MainRequest covers one approved main navigation and one filtered callback.
Init starts on a healthy or failed page. expectMain gives the navigation a new
owner even on reload. Filter maps to MainRequests.filtered under the tracker
lock. Only a matching main request can carry its URL and discovery headers
across Start. A failed page cannot show them. Start maps to onPageStarted
and resetPageState, which consumes the saved observation once after clearing
the old tracker. A healthy page can show a direct download that never starts
a page. EarlyRequest covers the requests that the page's own elements make.

Retire covers a later navigation, failure, Stop or history replacement.
Current requires the matching main result on either side of Start. Isolated
rejects late callbacks even when another navigation reuses the URL. DropEarlyMain,
StrictNonce and AddressOnly each break a rule in two steps. Settles assumes
filtering ends and the navigation starts or is retired. FoundClassifierTest
checks both orders, header selection, another query and repeated loads.

MainRequest varies the filtered request and page start independently against
the approved URL. Each can match literally, differ in host case or default
port, or carry another query. Matches maps to the navigation address used
by expect, filtered and start. LiteralAddress loses a matching request in
two steps. The JVM fixtures check the concrete HTTP and HTTPS spellings,
including raw query differences that file deduplication would discard.

EarlyRequest covers what a page asks for before the app hears that it started.
WebView queues the page start on the main thread when the document is already
there, while its requests reach shouldInterceptRequest on another thread. The
start clears the list, so a video that only its own request shows was lost.

| Action | Code |
|---|---|
| Begin, BeginLeft | The document exists and its document-start script runs (`began` in StreamSniff) |
| Ask | shouldInterceptRequest notes the time before filtering |
| Filter | The end of shouldInterceptRequest, under the tracker lock: listed, held or given back by `EarlyRequests.hold` |
| Hear, HearLeft | The main frame's `ready` in onSniffMessage, `documentBegan`, with the document's address |
| Start | onPageStarted: resetPageState, then `EarlyRequests.started` |

Hear and Start come in either order. Isolated keeps the old page's requests out
of the new list, also when both pages are of one site. Complete gives the new
page its own. Listening keeps the frame registered when it spoke first.
EarlyRequestDrop is the older design, which forgot them all. EarlyRequestAll
hands over everything that waited. EarlyRequestArrival compares with the moment
the word was heard, not with the moment the document began. EarlyRequestForget
clears the frames at the page start even when they are the new page's.

A page that was given up for another one can still come first, when its document
was already on its way. Its start is never told, but its script speaks, and it
began after the new page was asked for. EarlyRequestNameless takes that word for
the new page's and lists the other one's files there. So the word carries the
document's address, and `EarlyRequests` knows the addresses that were given up.

The model assumes one clock and a start that matches the approved address. A
failed load, a start at another address and an address change inside the page
drop what waits. A WebView without document-start scripts never says when its
document began and keeps the older behaviour. FoundClassifierTest checks these.

### Late main-frame callbacks

FilterRefusal covers one queued decision, an intervening visit change,
a competing request or Back followed by Forward, and a progress callback
that can still report the outgoing URL. Queue corresponds to
captureFilter under the same tracker lock as expectMain. Advance permits
a later request to replace the ticket or history to return to the source.
Deliver checks the ticket and visit on the main queue. An early form
refusal waits in deferForm for its matching start. archiveHistory remembers
Back independently of the retry ticket. CurrentOnly excludes stale events.
RefusalVisible and Settled require delivery for a current request under
weak fairness, assuming an implicit form start arrives.

SplitVisit, DropFormRefusal, IgnoreArchiveBack, ReviveBlock, ReuseBlock and
UnboundPost each remove one guard. UnrelatedForm loses a pending
form when a second URL fails. LateProgress clears an overlay on an
outgoing page event. canReportPage suppresses that event in emitPage. PageCallbacksTest exercises the matching
Kotlin transitions. test-browser-found-lifecycle checks the view wiring.
The model treats interception order as request order and assumes WebView
reports the source history position. It cannot identify requests WebView
reports out of order with the same address and no navigation identifier.

PageCallbacks bounds a WebView to two distinct main addresses, A then B,
one same-document history change H, a possible stop and one delayed event.
Late represents an old failure, commit, finish or visited-history callback.
A delayed filter refusal also carries the generation captured before the
filter wait. ReloadBlock models a second visit to B at the same address.
An address-only check lets the first visit cover the second. The generation
check belongs on the main queue in postBlockedPage, after filtering.
Deliver covers the current refusal, error, commit and finish. PageCallbacks.begin
sets the target in expectMain and onPageStarted. Stop retires it. History
accepts the WebView's current route without losing the original document.
Isolated forbids a stale change. Accepted and Settled require delivery
for the current load under weak fairness. LateMainCallback demonstrates
why checking the view alone is insufficient. RouteOnlyCallback loses a
valid finish after history changes. The model assumes the history address
is the one WebView reports. Android supplies no navigation ID on these
callbacks, so two loads with identical addresses are indistinguishable.
The generation check applies to app-posted work, which can carry a token.

CallbackHistory separates a pending B with A still visible from a committed
B and models one different history address. Commit is the successful commit
or finish, Stop retires load callbacks only, and Visit calls history with
WebView's current address. VisibleOnlyHistory lets A reclaim a pending B.
DropStoppedHistory prevents a surviving B from updating its route after Stop.
WaitCommitHistory rejects a new visible route after the current page starts.
LoseTraversalHistory rejects the next route after a matching history-only
Back or Forward. The Kotlin fixtures cover these plus a late outgoing start
that must leave the generation of a posted replacement untouched.

PostedLoad covers one replacement A to B. Dispatch repeats begin(B) when
the main queue runs. Start rejects the outgoing A. Commit accepts A only
when the current visible page is A with original request B, as checked by
confirmRedirect. ReplaceOutgoing loses A on dispatch. DropRedirect strands
a confirmed redirect. ForgetRedirect forgets that destination after a history
change and loses the finish. The Kotlin tests additionally cover history
arriving before commit and a failed redirect with only the initial address
visible. That failure requires a started request, an explicit redirect flag,
a matching original address and a destination outside the outgoing page.
It cannot promote a failed address to a document. This checks distinct normalized addresses, not the
ordering guarantees of a particular Android WebView.

RefusalReload checks one blocked document, one explicit retry and one later request.
Retry maps to openAnyway and reloadMainFrame. Request consumes approval under the
tracker lock before filtering. Again has no permission. RetypeFragment represents
the observed same-fragment navigation with no network request. ReusedGrant and
FutureGrant show why permission belongs to one MainRequests navigation. The model
assumes a GET was blocked and a reload reaches interception. PageCallbacksTest
covers matching, replacement and cancellation. The browser lifecycle check binds
the model to WebView.reload and the main-frame filter.
EarlyReopen keeps the overlay until the native view acknowledges a matching
reload. SpendOther includes a different request before the approved GET.
Neither a subresource nor another address can consume the permission.

Refresh may replace an expired signature only when the selected HTTPS manifest has a
stable asset path, an explicit expiry, and a unique later signature with identical
selection fields. Two different replacements are ambiguous. Other opaque values,
parameters and paths are never normalized. The refresh still needs a non-private
selection and the same host. Frame reads stay within the existing three-read budget.
A same-origin cache lookup may recover a player response without contacting a server.
No new network request may send the player's credentials. Caption declarations must
name a supported subtitle format and cannot name a video or installer.
