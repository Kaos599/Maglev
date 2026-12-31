# Finding manifests behind blob video

This is a design contract for the general frame sniffer in `StreamSniff` in
`PageScan.kt`. It requires no host list. The existing explicit playlist MIME
path (`KnownMime`) still reports immediately for a bound owner, even without
a blob or with no fallback budget left. Its existing message and URL checks
remain in force. `explicit` records whether that path reported in this generation.
`shown` holds only reports from the new body check, before downstream tray limits.

## Response evidence

A successful player request with an explicit playlist path and a compatible generic
type uses the existing KnownMime transition. Use the original address, including
its query. Classification needs no second request. Existing authorized grouping
can still inspect related script playlists. Accept public HTTPS or the frame's
exact HTTP(S) origin. Preserve passive worker reports on HTTP(S) when older
WebViews lack response status. An explicit zero does not prove success.

For authorized Observe and Answer, an exact service worker cache match is a
local response. Reject conflicting unencoded lengths. Never retry a cache miss through a controlling worker. The same
body limits, generation checks and proof requirements apply. Whole-file checks
can use a same-origin HTTP cache hit, including on a local player. A nonpublic
cache miss cannot fall back to the network.

## Player declarations and partial responses

The main page can also supply a declared source through Shaka UI or Video.js.
Require a playing blob, a matching local element, an explicit stream format
and an observed successful fetch or XHR for the exact URL. These declarations
use the existing page-source path. They grant no additional inspection rights.
Do not report player hints for media with keys.

For a partial playlist inspection the visible Content-Range must begin at
zero and agree with known lengths. An interior chunk cannot prove a playlist.
A partial final line cannot establish a complete variant URI.

## Candidate lifetime

* `Observe(g,u)` admits a distinct eligible HTTPS XHR or fetch URL observed
  by this frame under owner g. This includes an empty or misleading type even
  when the WebView exposes the contentType property. Keep existing address,
  initiator and resource filters. Each approved frame has eight places per
  binding. CSS, XML and scripts or images each have a two-place limit, HTML one.
  XML is admitted because newer WebViews report a DASH list as `application/xml`, the type of any feed or advert. Only the body tells them apart.
  The shared probe count remains per frame across rebindings. The blob URL itself is never a candidate.
* The same eight places also serve films and songs with no ending that a script loads for a player. They take at most
  three, and none once the page has a playlist or a look found a piece of a stream.
* Reserve a place when observed. A repeated URL consumes no second place in
  the generation. `VideoBlob(g)` latches a video blob signal. It enables
  `Start` for earlier observations and stays set for late arrivals. An admitted
  URL can start once. Without a signal the bounded queue may wait until release.
* `Answer` accepts a bounded prefix with positive manifest structure. For HLS
  require an initial `#EXTM3U` line and a complete variant URI or target duration with a segment URI. For DASH
  require a namespaced MPD document root and a Period element, allowing a leading XML declaration. CSS, HTML,
  embedded marker text, ambiguous or incomplete evidence and read failures
  produce no report. These are classifier obligations for implementation tests.
  TLC takes body classes as inputs and checks the decision for each class.
  For a file the first bytes must name a film or song, unprotected, and not the short start of a stream. `FileAlone`:
  it is never reported beside a playlist known before it, since it is then most likely a part of it (`ManifestFilePiece.cfg`).
  A playlist found later leaves the row. `PieceAlone`: a piece found later takes back the rows that were only guessed
  (`whole`), since the first piece of a stream can carry the start of a whole file (`ManifestPieceKept.cfg`).
  `AskedKept`: a file the player asked for from start to end (`Range: bytes=0-`, `asked`) stays (`ManifestAskedLost.cfg`).
* `Protect` is an `encrypted` event or a player that holds keys. `LockedAlone`: it takes every such file away and no
  more are reported (`ManifestLockedKept.cfg`). A page that only asks which protection the phone has does not take it.
  The model has one frame. In the app a piece takes back the files of its own frame only.
* A reply, failure or timeout releases the slot once. `Leave(2)` replaces the
  owner on SPA navigation. `Leave(0)` models pagehide. Both clear the queue,
  blob latch, active reads and reports. Never replay the old timing buffer on
  rebind. A delayed callback carries its original generation and URL. `Late`
  consumes a retired callback without publishing or releasing another slot,
  even when the same URL is active again. A fresh binding after pagehide is
  outside this two-owner run.

## Bounds and progress

Four URL identities compete for two total reservations and one concurrent
read. The reduced limits exercise overflow and waiting behind a hung read.
Navigation resets the candidate reservations for the next grant. The shared
count of actual queued requests survives navigation, as checked in InspectionGrant. The current sniffer has limits of 40 probes, three concurrent probes
and a 4,000 ms timeout. Treat existing probes and fallback work as sharing
those ceilings. The model counts fallback reservations only. It abstracts
wall time, byte parsing, cross-frame scheduling and bridge delivery.

`Current`, `Evidence` and `Delivered` check ownership and both directions of
the body decision. `Triggered`, `Bounded` and `Detached` check gating, limits
and release. `Settles` checks every admitted candidate after the blob signal
until it settles or its owner leaves. Weak fairness of the pump and timeout
is sufficient because fresh admissions are finite and spent places cannot
be recycled. No network response is assumed. A deadline must cover reading
the body as well as waiting for headers.

## Checked traces

Pinned TLC 1.7.4, one worker per sequential run. `ManifestEvidence.cfg`
passed all six invariants and all six generation/URL branches of `Settles`.
TLC found 5,409 distinct states with none pending. That was with three URLs and no whole files. The edited model has
not been run with TLC by hand: CI runs it. A small search written apart from it found 29,053 states and the expected
verdict for each configuration. It does not check `Settles`.

| Rejected configuration | Shortest observed sequence | Violation |
| --- | --- | --- |
| `ManifestMissingEvidence.cfg` | Video blob, observe b, start b, publish CSS | `Evidence` at step 4 |
| `ManifestStale.cfg` | Video blob, observe b, start b, pagehide, publish generation 1 while detached | `Current` at step 5 |
| `ManifestBudget.cfg` | Observe b, a and c before playback, spending three reservations | `Bounded` at step 3 |
| `ManifestLateTimeout.cfg` | Video blob, observe b, start b, timeout, publish delayed reply | `Evidence` at step 5 |

The passing configuration also explores observe-before-blob, SPA replacement,
same-URL reuse, HTML rejection, both accepted formats and timer-only settlement.
The failing configurations deliberately weaken one rule each.
