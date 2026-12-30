# Pick pictures from a post

The share card and Download options start with every identifiable item selected. A video without a media ID keeps its preview and a disabled checkbox explaining why it cannot be saved. Opening a preview leaves the ticks alone. On the share card the whole-screen picture has one button that picks it or leaves it out. Download queues the selected items in post order. Each entry must still resolve to its original media before the queue adds it.

Run `node scripts/check-models.js specs/photo-selection --jobs 1`.

## States

```mermaid
stateDiagram-v2
  [*] --> Picking
  Picking --> Picking: Toggle, select all, clear all or change mode
  Picking --> Picking: Switch between carousel and album
  Picking --> Preview: Open picture
  Preview --> Preview: Pick this one or Don't save this one
  Preview --> Picking: Close or Back
  Picking --> Queued: Download selected items
  Picking --> Checking: Download needs fresh links
  Checking --> Picking: Selection changed
  Checking --> Queued: Unchanged post and picks
  Queued --> Added: Identity matches
  Queued --> Failed: Missing or different item
```

## Rules

| Config | Expected result |
|---|---|
| PhotoSelection | PreviewPreservesSelection and ExactQueue hold in 348 states. Two photos surround a video with or without an ID. Photo mode hides the video and preserves its tick. |
| TapToggles | PreviewPreservesSelection breaks in one step if opening a picture also toggles it. |
| QueuesAll | ExactQueue breaks in two steps if Download forgets an unticked item. |
| UnknownVideo | ExactQueue breaks in one step when Save includes a video without an ID. |
| QueuesTwice | ExactQueue breaks in one step if the queue repeats its first entry. |
| PictureViews | SwitchKeeps, PlaceShown and BackOnce hold in 368 states. Three pictures, two of them on the album's screen. |
| PictureViewsForget, PictureViewsClear | SwitchKeeps breaks after two steps when the other view starts at the first picture or with fresh ticks. |
| PictureViewsTop | PlaceShown breaks after two steps when the album opens at its top instead of at the picture the carousel showed. |
| PictureViewsBoth | BackOnce breaks after two steps when Back on the whole-screen picture closes the card with it. |
| Refresh | Reconfirm, OriginalPicks and Settles hold in 29 states. The model checks two picks in a three-item post across two new reads. |
| NewItems | Reconfirm breaks after two steps when automatic submission ignores changed media. |
| PositionOnly, RepeatedIndex, Fallback, Duplicate | OriginalPicks breaks after four steps for each design. They respectively trust positions, resolve an old index, substitute a remaining video or repeat an object. |
| Identity | SameSelection, OwnAdd, SameTransfer and Settles hold in 348 states. Quiet and transfer reads can reorder, remove or repeat originals. |
| QuietSlots, SignedUrl | SameSelection breaks after two steps for positional exclusions or a changed signature treated as a replacement. |
| Unmarked | OwnAdd breaks after three steps when recovery adopts another same-page add. |
| TransferSlot | SameTransfer breaks after four steps when refresh follows a slot. |

The eligible set maps to selectable in postItemTiles and PostTile. Both pickers use it for counts, individual ticks and bulk changes. Both postEntries functions exclude unavailable videos while preserving original positions. PostSelectionTest and test-video-sites.js cover missing and blank IDs.

## Actions and the code they stand for

| Action | Code |
|---|---|
| Edit | `app/download-options.tsx` PostTile and bulkOff in `utils/downloadOptions.ts`. Native PostPicker uses PostSelection.set. QuickVideoFlow.postTiles and the screen's itemTiles restrict the visible mode. |
| Open, Close | The screen's preview state and Sheet. QuickShareCard.renderVideo mounts PostPicker, whose picture opens a window of its own (showWhole) on the size the carousel shows (PostTile.whole). |
| Press | The button of showWhole, which goes through PostSelection.set like a tick. Download options has no such button. |
| Swipe, Scroll, Tick (PictureViews) | PostPicker.standAt follows the page in the middle of the carousel, or placeInAlbum when the album scrolls. A tick is TickBox. |
| Switch | The view button calls PostPlace.switchView. Selection and place live beside the flow, not in the views, so a redrawn card keeps them too. |
| Back | The whole-screen picture is a Dialog, which takes Back before the activity does. |
| Save (PhotoSelection) | QuickVideoFlow.downloadItems takes PostSelection.picked before the worker starts. Native postEntries and the screen's postEntries use the original positions. A background job without a chooser keeps the default of all items. |
| Tap | Download options records postPickKey in download before waiting for a fresh read. |
| Read | startRead replaces the answer. PlaylistQueue.runVideo also reads the page before adding each entry. Keys include kind, position and a digest of the photo identity or video id. |
| Review | The startTick effect compares the keys and asks for another tap if they differ. |
| Resolve, Save (Refresh) | VideoHosts.photoLink and utils/videoSites.ts remove all existing indices. VideoSites.requestedVideoMissing guards trim. PlaylistQueue.runVideo checks VideoSiteInfo.matchesPostEntry before addPhoto or video selection. A missing identity fails that entry. |
| Quiet, Rebind | startRead uses reconcilePostOff with the latest exclusions. Only unique originals stay checked. A lone replacement needs an explicit tick. |
| Recover | PlaylistQueue.addPhoto writes BatchRules.mark to origin. BatchRules.recoveredAdd requires that exact mark for selections. |
| Transfer | readAgain calls pickSamePhoto with the stored origin. It offers a unique matching original at its new page position or fails the read. |

PostSelectionTest exercises the six-item selection, adjacent indices, changed or missing media, public gallery order and mixed boards. scripts/test-video-sites.js checks the matching TypeScript helpers, refresh and queue wiring. VideoSitesTest covers the trimmed video ids and missing positions.

## What the models leave out

Selection is per open form. An initial single photo on its own has no checkbox. The refresh model covers the waiting tap separately and abstracts a changed mode as changed keys. The chooser models an ordered queue. Refresh models two slots on a representative read, checked independently. An unchanged URL serving different bytes is indistinguishable. Photo identity uses provider ids where supplied, otherwise the original URL. For Instagram CDN image files the path identifies the original across query renewals. Other URL changes without an id require review. Legacy post origins containing only a position cannot refresh automatically. Downloads with no origin at all retain the existing page lookup. Backup imports have no picker snapshot and keep their existing restore path. The [queue model](../video-sites-quick/) covers reads, jobs, retries and recovery after submission.

## Source and device checks

The picker counts the items in the read. Instagram carousel entries and Pinterest pin sizes come through VideoSites.imagesOf. The Pinterest collection reader supplies pins in board order. A read with more than 500 entries exceeds the queue limit and is rejected. The bound applies to returned metadata, not the work the extractor does upstream. Reddit needs an explicit gallery record for the linked post in public page JSON, with ordered media ids and full source sizes. Missing items, unsupported media or more than 20 photos reject that gallery. Comment pages with a video keep the video path. These are fixture results. Public site availability and final bytes require separate verification. X supplies original photo URLs and can supply video thumbnails. When a photo preview falls back to the original, the picker keeps the tick and omits that image request.

Use a six-item local fixture with distinct thumbnails and originals. At 200% text with TalkBack, reach the sixth checkbox on both surfaces, open and close a picture, clear all, then tick 2 and 5. Check the count, disabled empty Download, and only the two numbered originals in Transfers. On a long fixture verify that unseen pictures stay unfetched. On a mixed post verify the play mark and that switching to Photo and back retains the video tick.

### Video refresh and X thumbnails

MarkedVideo.Check maps to readAgain and matchesMarkedVideo. A marked queue video
requires the freshly read extractor id to match before any quality lookup or
offer. SameVideo covers one original and an equal-quality replacement or missing
id, both before and after progress. Settles assumes the read returns. SameQuality
rejects relying on saved bytes to guard a zero-progress refresh. This model ends
at the offer and assumes ids are unique within each provider.
The saved page, replacement page and extractor must agree in samePostProvider.

The X preview is a pure URL choice in photosOf on both platforms. It uses the
small rendition only for the original URL shape produced by PhotoReader.x.
The original remains the identity and download source. test-video-sites.js and
PostSelectionTest check preview and original separately.

MarkedVideo also bounds two providers sharing an id. SameId rejects offering
a video from the other provider. Identity.Transfer includes zero and partial
progress. MovedPage models the engine refusing a changed page key with bytes
held. In useVideoSiteRefresh.readAgain the marked photo supplies the fresh
file URL while the partial download keeps its page key (driver.another_video).
test-video-sites exercises both decisions through the refresh callback.

Refresh also replaces the unticked middle item or appends a fourth. PicksOnly
violates Reconfirm even when both chosen originals still occupy their slots.
The warning in startRead cancels any deferred submission. postPickKey includes
unticked identities, order and ticks. test-video-sites checks both transitions.
postChangedSince compares the two reads. An unavailable video has no identity
and can never be saved, so one that stays unavailable is not a change.

PreviewWindow models four tiles, three visible slots (at most 32 in PostPreviews)
and two in-flight loads per share flow. Scroll is PostPicker.loadNear or
detach (empty). Two views can share an address, such as a page and the whole
screen: the second waits for the first and reuses what it fetched, which ends
when the first one ends. Start and Finish are the preview pump and its UI callback.
VisibleOnly requires eviction and ignoring late results. Bounded counts slow
requests even after a scroll. Settles assumes scrolling stops and each loader
answers, including failure. KeepBitmaps, LatePreview and LoadAll reject the
three shortcuts. PostPreviewsTest exercises the full 500-item bound.

BackgroundPost bounds a background share with two photos and two videos.
Either video can lack an id. HandOff maps to VideoJobs.addPhotos and the
first PlaylistQueue.start write. Exact requires only identifiable entries
and a separate, durable count of skipped videos. Resume and Reload keep
that count. Finish models every submitted entry succeeding, including
duplicates. Visible maps to VideoNotices.queueEnded and queueAllAdded in
useVideoWork. The Transfers row and queue details must explain omissions
even if notifications are off. Cancel before completion has no success
notice. Settles assumes the job runs and an unpaused queue answers.
This abstracts disk failures, actual Android notice delivery and the
existing parent job cancellation and duplicate recovery protocol.
SilentPost, ForgetPost, HidePost and UnsafePost respectively drop the
count, lose it on reload, hide the warning, or queue an unverified video.
BackgroundPostTest and test-video-sites exercise the handoff and summary.

QuickVideoChoice uses a six-item post with one video and five photos.
TapSelectedVideo maps to the Quick Share segment forwarding a tap even
when Video is highlighted during the read. Save maps to QuickVideoFlow
submitting the checked entries for All or Photo, or VideoJobs saving a
Video or Audio job. The saved Video job carries `videoOnly` across a
restart, a fresh read, and Retry. Legacy jobs without that field retain
the default. ExactChoice checks the media for immediate and paused adds.
The rejected variants lose the choice at submission, on reload, or at the
first tap. QuickVideoChoiceTest exercises the six-item picker and disk reload.

QuickVideoCleanup starts with failed Video, Audio, and whole-post jobs for
one page. VideoSucceeds maps to VideoJobs clearing failures after an add or
recovery. A completed Video settles only the failed Video job. The failed
whole-post job remains available to Retry. QuickVideoClearsAll shows why
matching a page and its picture-or-sound kind alone drops an unresolved job.

QuickVideoReadChoice models a tap while the read is running, then completion
before Download. The answer may lack the selected Video or Audio format.
KeepsChoice requires the selection to survive and permits a save only if
that mode is available. QuickVideoReadWidens reproduces the switch to All.

QuickVideoQueueReceipt follows a retried whole-post job when Transfers
already has a Video and a separate queue for that URL. Publish replaces the
job's record with its own queue under the same id. A restart before the
write still has the job. A restart after it has one queue with no job to
retry. Cancel removes only the job or the queue it created.
QuickVideoQueueGuesses and QuickVideoQueueTwoRecords reject page matching
and a separate child record.

QuickVideoUndo starts with the queue's own marked download, a preexisting
download that the queue retried, and a row without the queue's mark. Undo
stops the handoff queue and writes `undoing`. The runner reconciles an
interrupted or stopped add by its exact mark. The receipt survives an
unavailable engine snapshot or a kill before all owned removes finish.
The negative configurations delete the receipt too early, miss an
interrupted add, or remove a transfer without proof of ownership.

QuickVideoItemReceipt models Video and All recognizing the same identified
item after a CDN URL changes, without adopting other or unmarked items from
the page. A mixed-post Video add requires a verified item before it can
start. An ordinary single-video result also settles an older implicit
request. A whole-post failure remains available to Retry.

QuickVideoClip models a saved Video choice, expiry or restart, and a new
read with a different first clip. The private job retains the selected
provider ID independently of expiring formats. A fresh post read locates
that ID at its current position. A position read must return the same ID.
Unavailable or ambiguous clips leave a failed job for recovery.
QuickVideoClipForgetsId and QuickVideoClipTrustsSlot reject substitution
after expiry and after the post changes during a position read.

LegacyVideoChoice starts from an expiring saved answer or a failed job that
already lost its answer. A legacy Video job saves the clip ID or records that
it cannot prove the choice before another read can replace the evidence.
LegacyVideoChoiceDiscard reproduces a replacement read with no item list
being treated as an ordinary single video.
The fresh path saves the identity before checking for an existing transfer
or adding the known clip. LegacyVideoChoiceSkipsFresh rejects a refusal
when the saved answer already proves the clip.

QuickVideoDirectUndo follows both a newly created download and a refresh
that returned the ID of an existing one. Undo removes the new download
and preserves the refreshed download and its files.

PostAdmission bounds All to two identified videos around a photo. Choose
maps to VideoJobs.add, QuickVideoFlow and modeChoices. FirstFormats loses
the later video when the first has no picture. ReadFirst maps to runVideo
and VideoSiteInfo.pick. AudioInstead saves sound for a requested picture.
Claim models the later playable video's admission before the engine add.
SlotDuplicate trusts a page position or live job. SameMedia requires a
live picture with the same video mark on the same post, even after a move.
An unmarked job or download cannot establish that match. A video saved
alone from Download options carries the mark (postVideoOrigin), as Quick
Share's does. UnmarkedScreen omits it and saves a second copy. Recovery still
requires the exact queue and entry mark. Cancellation may interrupt any
step. Settles assumes reads return and excludes the engine's separate URL
check. BackgroundPostTest and test-video-sites cover these decisions.

RawPost starts with two duration-bearing videos around one photo. Each
video independently has or lacks formats and an id. Trim maps to
VideoSites.trim and the two videoItemsOf readers. DropVideo loses a slot.
TrustId enables a missing format. HandOff maps to postEntries and
backgroundPostSpec. CountIdOnly misses unavailable videos with ids.
BackgroundPostTest starts from raw entries and test-video-sites checks
the disabled tiles. The model assumes a returned post and synchronous
parsing. BackgroundPost covers cancellation and restart after parsing.

PhotoReshare follows two distinct marked originals on a repeat share.
Claim maps to PlaylistQueue.addPhoto and claimWithStore after the selection
check. Each pick independently has a retained copy on this post (same or
moved), another post or kind, changed or missing evidence, or a failed or
removed row. Only a matching photo digest on the same post skips the add.
BlindPhoto violates NoCopy by admitting an existing photo. SlotPhoto violates
NoFalseSkip by also trusting a reused slot. Write and Settle separate the
engine add from saving its result. One Restart returns to runVideo, where an
exact queue and entry mark recovers our own write before duplicate lookup.
Stop prevents further writes. Exact partitions a completed selection into
new and existing photos. Settles assumes reads and successful writes return.
The model holds other transfers fixed and excludes disk-only name collisions
and engine failures. BackgroundPostTest covers the per-entry decisions.

PhotoCollision refines one PhotoReshare claim and engine response. Old
and current Bluesky renditions vary independently for one DID and CID.
Claim skips a retained copy in either direction. Removing its transfer
and sharing again allows a new read to choose the original. PhotoUrl
incorrectly adds another copy when the rendition changes. Add covers
success and engine collisions. Only a verified live match counts as a
duplicate. A matching error defers to Start all when paused or takes
Retry under the add lock. Stop can win before the add. Retry rejection
is a failure. BlindCollision, RetryOther and HideRetry break these rules.
The bound is one collision and one immediate retry with a fixed transfer
snapshot. Settles assumes the engine responds. PhotoReader supplies the
provider id. PlaylistQueue.addPhoto and PostMediaAdmission handle Add
and Retry. BackgroundPostTest and test-video-sites check these paths.

SkyPair checks one rendered image against two record slots with independent
missing or swapped author/CID pairs. Resolve maps to blueskyItems matching
the full-size CDN identity against the record before probing an upload.
Show requires that same identity in the thumbnail. Missing record evidence
leaves the CDN download without a paired preview. SkySlot and SkyAnyThumb
reject positional originals and unrelated previews. The model assumes the
lookup returns. BackgroundPostTest exercises both server outcomes.

PhotoCollision varies URL equality independently within each rendition.
A changed rendition or server URL after an error can succeed as a fresh
add (same_link in the Rust driver). Only an engine collision can lead to
settlePhotoCollision. RetryChangedUrl wrongly retries the failed owner.
An unmarked owner is a live download on this post from a version before
marks. The engine reports the collision and both links agree, so the entry
is already in Maglev. MarksOnly fails that entry instead. Without a
collision nothing identifies an unmarked download and the item is added.
Videos use the same rule in checkedAdd.

## Mixed posts, old queues and large boards

PostReview models one decision and a board of three that shows two at a time.
Decide assumes a matching reread for verified media. Identity and MarkedVideo
separately check replacements. Responds assumes a fair decision even while
the user scrolls through the board.

- PhotoReader.xMediaId checks explicit identifiers and the video CDN paths
  used by the [yt-dlp X reader](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/twitter.py).
  Missing or conflicting evidence leaves the video unavailable. The drop
  and first designs lose a verified variant or accept conflicting variants.
- PlaylistQueue.runVideo and findAdd can recover an exact queue receipt.
  An unresolved positional entry requires Choose again in queue details.
  reselectPost opens a fresh read with the original privacy and sign-in
  exclusions. The position design incorrectly assumes the old slot is safe.
- Turn maps to a scroll of the carousel or the album. PostPicker's lists build
  the views on screen and a few to reuse (two in the model). Selection remains
  on the entire post. The eager design builds a view for every item. PreviewWindow covers late callbacks and eviction.

PostSelectionTest covers mixed X data, interrupted positional entries and
500 items. scripts/test-video-sites.js checks URL shapes, retry routing,
refresh refusal and the picker bindings. On device, tick items 1 and 500,
scroll back to the first one and verify the count and both original filenames.

## Photo names at the first probe

PhotoSuffix follows a queue-generated name through the initial response,
existing-file inspection and reservation. A CDN may serve JPEG at a PNG
address or the reverse. The post queue supplies the stem and the extension
flag. The first probe uses an explicit JPEG or PNG type for these suffixes.
An unknown type, unmarked name or old record keeps its extension. Resumes
keep the name already tied to their partial file. The model checks that both
inspection and reservation use the same proposal, including a dotted stem
and the post position. The transfer tests check the HTTP response and saved bytes.

FullPhoto models a Download options tile. A visible tile prefers its
thumbnail. If the thumbnail is missing or fails, the grid automatically
loads a display-sized copy from an eligible Instagram original. The parent
and all entries must allow it. Private, account, proxy, VPN-only and blocked
Wi-Fi-only reads cannot use the fallback. Leaving the foreground, blurring
the route or losing the connection revokes eligibility. Returning requires
a fresh Wi-Fi check when enabled and allows failed pictures to retry.
Changing the column count remounts the viewport with no visible positions.
Scrolling away removes the image.
A press enlarges the displayed source independently of the checkbox.
FullPhotoAuto rejects mounting the original outside the viewport.
