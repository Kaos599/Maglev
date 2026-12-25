# Giving a download a new link

A link download can take a new link to the same file: one you paste on its page, or one you find again in Maglev's browser with **Get a new link from the page**. A download that waits for a new link (`needs_link`) always could. A paused download can too, so you can swap a slow mirror or a link that is about to expire. **Update link** on a running download pauses it first.

Maglev checks the new link against what it saved about the file:

- **The same file**: the saved size is known and the new link has the same size, the new link can continue (it answers a range request, and has an ETag or date of its own unless the bytes vouch for it), and either the ETag or date agree or the bytes agree. The download keeps its progress and takes the new link, and the size, ETag and resume support are read again from it. It goes back to what it was doing: a paused download stays paused, and one that Update link paused runs again.
- **The overlap check**: an ETag or date belongs to one server, so a mirror on another host rarely repeats it. When the size matches but the ETag or date don't (or the saved record had none), Maglev downloads small slices of the new link from the part you already have (up to six of 64 KiB, 384 KiB at most: just before where the download stopped, then evenly spaced over every byte that is written; fewer when less is on disk) and compares them byte for byte with the part file. A download split over several connections compares only bytes already written, never the gaps. If they all match it's the same file. If any differ, the server can't give a range or a read comes up short, it is treated as another file. The slices are fetched as part of probing the link, outside the lock, while nothing writes; the decision, the swap and the state change are still one step under one lock, which first checks that the record and the bytes on disk are as they were when the slices were read.
- **A link with no ETag or date**: equal bytes are enough to keep the progress, as long as the link answers a range request with a 206 and the same total size. A new download whose first probe gets such a 206 (its total size, no ETag or date) is the same kind of record from the start: it pauses and resumes instead of starting over from byte 0. Only a link that ignores the range (a 200) or gives no total (`*`) can't resume. Such a record has no validator, so the transfer resumes with a plain `Range` and no `If-Range`. Nothing then proves "still the same file" except the link itself, so before every resume or reconnect the transfer asks it: the 206 `Content-Range` total must equal the saved size, and the same spread of slices (up to six, 384 KiB) must equal the bytes on disk. Any difference ends in `FILE_CHANGED` ("That link points to a different file") before a byte is written (the part file is kept; Start over drops it). Slices only prove the bytes they cover, so a change between them is not seen at resume. That is why, once every byte is in, the same spread is read again over the whole file when the bytes came from more than one answer (a resume, a reconnect, the parts of a split). A file sent whole by one answer from byte 0 is that answer's own file and needs no look, so a link that runs out by the end can't fail it. The look: a difference ends in `CHANGED_WHILE_DOWNLOADING` ("The file changed on the server while downloading", Download again), the part is kept and the download is never reported as finished. A look that is refused (401, 403, 404, 410) or answered with a page is the link no longer serving the file, not other bytes: the download waits for a new link with every byte kept. A busy host (408, 429, 5xx) or any other answer is asked again after the usual wait. A resume answered with the whole file again (a 200 of file bytes with no length or the saved one, from a server node that ignores ranges) starts over from byte 0 by itself, as such a link did before it could resume; a 200 of another length still waits for a new link. What stays unproven is a change that falls between all the slices, both at resume and at the end. A link like this never starts a split: with no `If-Range`, every part would rest on the slices alone and every such download would be stitched from many answers. A split layout the download already holds is kept: every complete segment stays and the rest is fetched with plain ranges (each 206 held to the saved total).
- **Another file, a server that can't continue from where it stopped, or a download that never knew its size but holds bytes**: nothing changes. You choose **Keep the old link** or **Start over with this link**.
- A paused download with no bytes yet takes any link.

**Start over with this link** happens in one step under one lock, and only while the download is still paused: the part file goes, and so do the name, size and ETag of the old file (a name you typed yourself stays). Then the link is bound and the download probes it, or stays paused when a rule (Wi-Fi only, battery, schedule) holds it. A transfer that finds no name probes before it writes, so the probe also happens when the rule clears.

Leaving the page, closing the browser or cancelling puts back what Update link paused: the download runs again. One you paused yourself stays paused.

A link found in the browser carries the page's cookies, which are kept in memory only. When Android closes Maglev, a download on such a link waits for a new link on restart ("Sign in again"), with its bytes. A link from a video-site read (a signed link, often with the cookies the read set) waits the same way, but as an expired link the app fetches again from its page ("Link expired · Update"): the states are the same, only the words and the refresh differ. A pasted link without secrets stays paused or running as it was.

A download you paused yourself, or that **Stop Maglev** paused (it pauses everything the same way before Maglev stops), keeps that pause while it waits for its link after the restart: the wait carries a saved mark (`resume_paused`). The app reads a video-site page again as soon as it opens, and the link that read finds is taken with the bytes and the download is paused again, in the same lock that gives the link, so nothing starts it. Any other way out of the wait (Start over, another file) is your own, and ends the mark. The same link added again as a plain download is a start by you (Kotlin's `giveWaitingLink` sends `start`), so it runs, and the mark goes with the link. A same link that can't prove the bytes (`unproven`) starts over paused by you, in the same step. A **Stop Maglev** that couldn't pause (no engine, or a pause refused) saves its pause for the next start (`stop_pending`, `YouStopUnpaused`); that pause runs before anything can start, pauses what runs and gives the mark to every download waiting for its link, since the restart sent rows saved running to wait with no pause kept (Rust's `pause` of a `needs_link` download saves the mark and changes no state). While a marked download waits, its row says Paused, not Link expired (`keepsPause` in the snapshot).

A resume that gets anything but the file back (a sign-in page, an API's JSON error, plain text, a 200 with no type that doesn't prove it is the same file) waits for a new link with its bytes, as an expired link, also for a signed link: the answer is never written and the part file is never emptied or deleted. A split download keeps every part where it was and splits on after the new link. A server that answers a resume with the whole file starts over only when it sends back the saved size and ETag or date and they match. It is `FILE_CHANGED` (bytes kept until Start over) only when it sends a different ETag or date; any other answer that can't prove the file waits for a new link. Both reuse `LinkExpires` and the existing `FILE_CHANGED` path, so the model gains no transition.

While it waits with bytes held, **Paste new link** (or Find it on the page) goes on from the bytes when the link proves the same file. A resume that got the file sent whole with no length and no ETag or date marks the wait `unproven` (`unproven_whole`, saved): no link that answers like that can prove the bytes, so two ways drop them and download from the start, as Start over from a pause does (wipe, then probe, or a pause while a rule holds it, in one step under one lock). Pasting that same link again starts over by itself instead of waiting again, and **Start over** on the card (`YouStartOverWaiting`) starts over on the link the download has. The card offers it only for such a wait, and only when the link is saved whole: a browser link's cookies or a video-site read's signed link may be gone or expired after a restart, and their probe would fail with the bytes gone. A link that sent a real page keeps the bytes and offers no Start over. A download already waiting as an expired link keeps that reason, and its mark, across a restart.

Check it:

```bash
node scripts/check-models.js specs/link-downloads
```

### A link whose only secret is its query (`KeptLink.tla`)

A TorBox direct link with `?token=`, or any signed link with no cookie or sign-in, is kept whole across a restart, so the download goes on instead of asking for the link again. The download list on disk still holds scheme, host and path only. The whole link sits in the phone's encrypted store (`KeptLinkStore`, AES-GCM under an Android Keystore key, the same pattern as the debrid keys). Rust saves the list and Kotlin copies Rust's set of whole links into the store as two separate steps, so either can land first and Android can close Maglev between them:

- The list first, then Maglev closes: the store has no link for that download, and it waits for a new link with its bytes ("Paste the link again to continue"), as every such download did before.
- The store first, then Maglev closes: the store holds a link the list doesn't know yet (or no longer knows). Nothing takes it, and the first poll after the start, which always copies the whole set, deletes it.
- A download whose link changed (Paste new link) before Kotlin copied the new one: the store still holds the old link. At the start a download takes a stored link only when its scheme, host and path are the ones the list saved, so a link to another file never goes on writing these bytes.
- The Keystore key is gone (a restore onto another phone, cleared data): nothing opens, and the downloads wait for their link with their bytes.
- The Keystore fails for a moment at the start (after boot): the download waits, but the store keeps its link while it does (Rust lists it as `waiting`), and Kotlin gives it back once it opens (`refreshDownloadUrl` with `kept_link`, which Rust takes only for that wait and the saved path). A hiccup never loses a good link.

The model is a helper module in this folder; it has its own rules and rejected designs (the `Kept*.cfg` files).

| Rule | In plain words |
|---|---|
| `BytesMatchLink` | A download only goes on writing the file its bytes came from: a stored link is taken only for its own path. |
| `StoreMatchesWhenSettled` | Once Kotlin has caught up, the store holds the whole links of downloads that still need them, or the link a download waiting for its lost link may still get back, and nothing else: nothing for a removed or finished download, nothing left from before a restart. |
| `GoodLinkKept` | A link the Keystore failed to open for a moment is not lost: the store keeps it while its download waits for it. |
| `ListHasNoToken` | The saved list holds a path, never a token. |
| `RunsOnlyWithWholeLink` | A download never runs on a link it lost: without its whole link it waits for one, with its bytes. |

| Design | What it did | Result |
|---|---|---|
| `KeptLink.cfg` | The design above. | All rules hold. |
| `KeptNoLinkCheck.cfg` | The start gives a download whatever link the store holds for it. | `BytesMatchLink` breaks in 8 steps: a link to file a is stored, you paste a link to file b and start over, b's bytes are written, Android closes Maglev before Kotlin copied the new link, and the start resumes b's bytes from a. |
| `KeptForgetOnRemove.cfg` | Kotlin stores a link after an add and deletes it after a remove call, instead of copying Rust's whole set. | `StoreMatchesWhenSettled` breaks in 6 steps: the link is stored, you remove the download, Android closes Maglev before Kotlin deletes it, and nothing ever does. |
| `KeptPrunesUnopened.cfg` | A link the Keystore failed to open at the start is deleted at the next sync like any other (the first version). | `GoodLinkKept` breaks in 8 steps: the link is stored, Android closes Maglev, the Keystore fails for a moment at the start, the download waits, and the next sync deletes the good link for good. |
| `KeptNoSyncAtStart.cfg` | The first poll after a start copies only a change. | `StoreMatchesWhenSettled` breaks in 5 steps: the link is stored, you remove the download, Maglev closes before the copy, and after the start nothing changes, so the link stays. |

Which key seals a link is a model of its own, `KeptKey.tla`. A Keystore key that is gone for good and a Keystore that fails for a while look the same to Kotlin: no key, while a waiting download's link is still sealed with it. A new link is then sealed with the next key, and the first one is left alone. The next key can be lost the same way: after a restart the new download may wait too, with its link sealed under that key. So there is always another one after it.

| Rule | In plain words |
|---|---|
| `OldLinkKept` | Maglev never makes a waiting download's link unreadable: only the phone can lose its key. |
| `NewLinkSaved` | With a working Keystore a copy saves the new link, whatever became of the keys before it. |

| Design | What it did | Result |
|---|---|---|
| `KeptKey.cfg` | The design above. | All rules hold. |
| `KeptKeyOneKey.cfg` | One key: with it unreadable, a new link waits until nothing is sealed under it (the first version). | `NewLinkSaved` breaks in 3 steps: the phone loses the key while a download waits, and the new link is never saved. |
| `KeptKeyTwoKeys.cfg` | One spare key and no more. | `NewLinkSaved` breaks in 10 steps: the phone loses the first key, a new link is saved with the spare, its download waits after a restart, the phone loses the spare too, and the next new link is never saved. |
| `KeptKeyReplaced.cfg` | A save that can't read the key deletes it and the links sealed with it, and makes a new one. | `OldLinkKept` breaks in 5 steps: the Keystore fails while the copy asks for the key, works again, and the copy deletes a good key. |

| Action | Code |
|---|---|
| `YouAdd`, `YouGiveLink` (the `keep_link` mark) | `native/maglev-core/src/http_dl/driver/actions.rs` `add`, `driver.rs` `NewLinkBind::apply` (`keeps_whole_link`) |
| `SaveList` | `driver/manager.rs` `save` (`persisted` cuts the query; the set's fingerprint moves `kept_gen`). Each action saves its own change. A rule pass (`driver/govern.rs`) saves once, after its last download |
| `SyncRead`, `SyncWrite` | `EngineHost.kt` `pollLocked` → `links/KeptLinkStore.kt` `sync` (`nativeKeptLinks`, `kept_links_since`: `links` and `waiting`) and `replaceAll` (keeps what it holds for `waiting`; a failed copy is tried again at the next poll) |
| `Start` | `EngineHost.kt` `startEngine`: `KeptLinkStore.handToEngine` (`nativeSetKeptLinks`) before `nativeInit`; `driver/manager.rs` `restore` takes the link only when `safe_url` of it equals the saved link, else `SecretsLost` with `not_kept_info` |
| `KeyLost` | `KeptLinkStore` `readAllLocked`: a ciphertext the Keystore can never open is left out (and deleted at the next copy, or by `giveBackWaiting`). A missing key looks like a Keystore that fails for now, so its link stays stored while the download waits |
| `CopyAsks`, `CopyTries`, `CopyWrites` (`KeptKey`) | `KeptLinkStore.sealingKey` and `firstUsable` (`KeptLinkStoreTest`), and the rest of `replaceAll` |
| `KotlinGivesBack` | `KeptLinkStore.giveBackWaiting` → `EngineHost.giveKeptLink` → `refreshDownloadUrl` with `kept_link`; `driver/actions.rs` `refresh_url` refuses it unless `lost_kept_link` and the saved path, probes it like a pasted link to the same file, and checks both again inside the `dispatch_if` step that takes it (the model's one step). A refresh that fails for now (no network yet, Wi-Fi only on mobile data, a busy server) is given again after that download's backoff (`afterGiveBack`); any other answer settles it; the model's step is the one that succeeds |
| `Write` | the transfer. The action that gave the link has saved its path; the step that starts the transfer is saved right after the start, or at the end of the rule pass that started it |

### A site that asks for a name and password (`SignIn.tla`)

A site can refuse a download with an HTTP sign-in (401). The download then waits, and a [saved password](../password-store/) can answer it. The person taps the saved name and proves that it is them, unless they did so for filling in or for another download less than five minutes ago. Rust sends that password once. The download goes on when the site takes it, and also when the site no longer asks for one.

- **Where it is offered.** On the download's own page, and on Add a link when the site refuses the link. There a tap adds the download first, then asks for the unlock, and the download's page shows what came of it. Only an entry saved for that very address and area is offered: `www.` and the bare address are two addresses here.
- **What it stands beside.** Such a download has no **Sign in** button: signing in on the site's page can't get it through ([below](#a-site-that-stops-the-download-for-you-passedchecktla)). While a saved name is on the download's page, the words that send you to the site for a new link are gone; the field for a new link stays. When a link you gave is what brought the sign-in, the page doesn't say that the link couldn't be used, and the link is gone from the field. A list saved before Maglev noted who asks is put right by the same question that looks for a name.
- **When a check comes in front.** A site can put a check that a person is there before its sign-in, with a 403 or with a 401 that still names the area. It is known by the marks named [below](#a-site-that-stops-the-download-for-you-passedchecktla). It never gets the password: not after a tap, and not from a download that runs with one. The question that looks for a name, and the try after a tap, tell the waiting download, which then offers **Open page**. The browser's session can't go with a download from a private tab, nor with a link that has a user name of its own, so for those that page is no way on. A saved password that the site took stands in for that user name, so from then on the page is a way on for such a link too, and one that meets the check while it runs offers **Open page**. The others go on waiting for the sign-in, and the name is offered again once the check is gone. One from a private tab that meets the check while it runs with a saved password waits for the sign-in again in the same way. One that meets it without a password, as at its first request, can't know yet that the site wants a sign-in, so it says that the site wants a check. Give it the same link again once the check is gone: it then waits for the sign-in, and the name is offered. One that the site only refused does the same, since not every check is known as one. A refused link with a user name of its own says at once that it needs a sign-in, without a 401, and does the same too. With nothing saved in Maglev nobody asks, and the download goes on saying that it needs a sign-in.
- **After Maglev was closed.** A cookie, a user name in the link and a secret in the link's query are not in the saved list. A download that already waited after a 401 waits on, as long as its link is whole: who asks is looked up anew, and that needs none of them. Every other one that lost something says that it needs a sign-in, but doesn't know that the site asks for one. Give it the same link again: when the site answers with a 401, it waits for the sign-in and the name is offered. A link saved without its query can't be told from another one any more: the list says nothing about what it lost, because a `key` or `session` is a secret on one site and the number of the file on another, and even a checksum of a short one gives it away. So the link you give is taken only when something can still tell the file: its ETag or date, which the sign-in then compares, or, without these, at least 64 KB on disk that the server can go on from and the size of the whole file. Less proves too little: files of one kind often begin alike, and adding the download again costs little then. The sign-in compares that size, and then slices of the bytes on disk with the link's, before the download takes the link. A server that sends the file whole can't be compared like that, and the download would start over with whatever it sends, so its link is not taken. Neither is any once the part file is gone. Nothing says then that it is another file, so the page says to remove the download and add the link again. A part file that only can't be read, because the SD card is out, is another matter: its bytes come back with the card, so the page asks for that and the download waits on. After a link to another file the download waits on, with its bytes as they were. A download that knows none of this keeps saying that it needs a sign-in while the site asks. No link can help it then, so the page says to remove it and add the link again. The address without the secret is never taken, also not in a list from before Maglev noted that a link was cut. In such a list a link that still has its query was never cut, so it is the whole one. The whole link takes the place of the cut one, because the question and the password go to the link the download has.
- **When the link runs out while it waits.** Give the download a fresh one. With its whole link in memory Maglev sees that both are the same but for a token, a signature or the time it runs out, and takes the new one at once. The link it already has, given again, is no wrong link either: the download waits on with it. One that differs in another secret, as a `key`, `session` or `sign`, or in a value that can name the file on some sites (`ts`, `timestamp`, `st`, `se`, `is`, `ex`, `policy`), is taken only when the download knows its file, as after a restart. A name that only ends in `token` counts as such a secret too. What stays possible: a site whose plain `token` is another one for each file. With nothing known about the file, such a link can't be told from a fresh one, and its file is saved under this download's name. Any other difference makes it another link, which changes nothing. When the sign-in then finds another file by its size, ETag or date, or by the bytes on disk, the page says so and nothing else changes, whatever told the two links apart: the bytes stay, no **Start over** is offered for that link, and you can give the right one. A download that knows nothing about its file keeps the link it has, and every new one with such a value would be refused the same way. So the page says to remove it and add the link again.
- **When the site refuses the link itself.** Many sites answer a wrong or old token with a 401 that asks for no name and password. That is a no to the link you gave: the download keeps the one it has, and the page says that the link couldn't be used.
- **When the site is busy.** A busy answer to that question or to the try starts the same wait as one to the browser's session. Until it is over nothing is asked, also when you tap: the page then says how long is left. On Add a link, where nothing is a download yet, the same wait goes with the link. A busy answer names nobody, so the name is looked for again as after any other question without an answer, when something changes and never on a timer.
- **What is left out.** Video streams and share links. They wait for a new link, as before.
- **Where it goes.** Only to the scheme, host and port that asked, on https, and only when that server names the same area (realm) again. Each request goes out without the password first and gets it as the answer to the 401. So a redirect to another address, to plain http, or to another area of the same server gets nothing.
- **How often.** One answer at a time for all connections of a download. The first refusal (401, or 403 before it ever worked) ends the password for that download, and nothing sends it again without a new tap. So a wrong password goes out at most once for each tap, never by itself. While the five minutes run, a new tap needs no new unlock.
- **What counts as proof.** Only a password that the site asked for and took. The store then marks it as one that works and erases the one saved before it. A site that has stopped asking gives the file without a look at the password, so the download goes on and the store hears nothing. The person reads "The site refused that password" only when it was sent and refused, not when the site asks for another sign-in by then.
- **Where it is kept.** In memory, for that download only. It goes when the download finishes, is removed, waits for a link or a sign-in, or takes a new link, and when Maglev is closed. A download that fails for another reason, or is paused, keeps it, so that a retry goes on. After Android closed Maglev the next request meets the 401 and the download waits again, unless its link lost something with it (above).
- **Edits.** The password is read after the unlock, or after the tap while the five minutes run. A later edit or delete doesn't reach a download that already runs with the old one. When the site refuses that one, the next tap opens what is saved then.

| Rule | In plain words |
|---|---|
| `OneTryEachTap` | Every wrong password that reaches the site had its own tap. |
| `Tapped` | No download has a password without a tap and an unlock. |
| `OwnAddress` | It never goes to another address or area. |
| `MemoryOnly` | It is never in the saved record. |
| `DroppedAtEnd` | A download that ended, or waits, holds none. |
| `SavedNow` | What goes out is what was saved when it was opened. |
| `WorkedIsProven` | Only a password the site has taken counts as one that works, so the one before it is never erased on a guess. |
| `RefusedWasSent` | A password is called refused only when the site got it and refused it. |
| `NoneToCheck` | A check for a person gets no password, also when it asks for one. |
| `CheckIsSaid` | Once the site has answered a waiting download with a check, the download says so, when the site's page is a way on for it. |
| `NameComesBack` | Where that page is no way on, a check takes the sign-in from no download that waits for it or runs with a password. A restart takes it from none that waits with its whole link. One that met the check first, or lost what its link needs to a restart, waits for the sign-in once its own link, given again, asks for it, unless that link is cut and nothing the download has can tell its file. So the saved name is offered once the check is gone. |
| `WholeLink` | A download that runs or waits for its sign-in has its whole link, so no question and no password goes to a cut one. |
| `OwnLink` | No link to another file gets that file in place of the download's own. |
| `FreshLink` | A download that waits for its sign-in takes its own link with a fresh token, and never keeps one that ran out. |
| `RefusedIsNoSuccess` | A link that the site refuses without asking for a name and password is never taken as one that worked. |
| `WaitsOn` | A download waits on after a link to another file, whatever told the two apart, so the right link still fits. |
| `BusyLeftAlone` | A busy site is not asked again before its time is over, also when you tap. |

| Design | What it did | Result |
|---|---|---|
| `SignIn.cfg` | The design above. | All rules hold. |
| `SignInTriesAgain.cfg` | The usual retries send a refused password again. | `OneTryEachTap` breaks: the account can get locked. |
| `SignInAllAtOnce.cfg` | Every connection sends it without waiting for the first answer. | `OneTryEachTap` breaks when the site's password changed. |
| `SignInReadsAtTap.cfg` | Read the password when the name is tapped. | `SavedNow` breaks: it was edited during the unlock. |
| `SignInFollowsMoves.cfg` | The password goes along on a redirect. | `OwnAddress` breaks. |
| `SignInKeptInRecord.cfg` | The saved record keeps it. | `MemoryOnly` breaks. |
| `SignInAnswersItself.cfg` | A download takes a saved password by itself. | `Tapped` breaks. |
| `SignInBindsLate.cfg` | The answer is given to the download without looking at it again. | `DroppedAtEnd` breaks: it was removed while the site checked the password. |
| `SignInYesIsProof.cfg` | Any answer with the file counts as proof that the password works. | `WorkedIsProven` breaks: the site stopped asking during the unlock, and the store erases the previous password for one that nobody has tried. |
| `SignInBlamesPassword.cfg` | Every 401 after a tap is told as a wrong password. | `RefusedWasSent` breaks: the site asks for another area by then, so nothing was sent. |
| `SignInAnswersCheck.cfg` | A check that names the area of the sign-in gets the password. | `NoneToCheck` breaks. |
| `SignInKeepsSaying.cfg` | A check in front of the sign-in changes nothing on the download. | `CheckIsSaid` breaks: the page says to sign in and has no **Open page**. |
| `SignInMarksAll.cfg` | A check in front of the sign-in is noted on every download. | `NameComesBack` breaks: a private tab's download has no **Open page**, and nothing leads it back to its sign-in once the check is gone. |
| `SignInCheckEndsRun.cfg` | A check that a running download meets ends its sign-in, whatever the download. | `NameComesBack` breaks: a private tab's download that ran with a saved password waits for a new link, and every link of that site asks for the sign-in again. |
| `SignInPasteForgets.cfg` | The same link given again, which now asks for the sign-in, changes nothing on a download that met a check. | `NameComesBack` breaks: the advice on the page, a new link, never leads to the saved name. |
| `SignInRestartForgets.cfg` | A restart that lost a cookie also forgets that the site asked for a sign-in. | `NameComesBack` breaks: the saved name was on the page before Maglev was closed and is gone after it, though the link is whole. |
| `SignInLossForgets.cfg` | A download that lost what its link needs to a restart takes nothing from the same link given again. | `NameComesBack` breaks: it says to paste the link again, and that never leads to the saved name. |
| `SignInCutForgets.cfg` | A download whose link a restart cut takes no link, also when it knows its file. | `NameComesBack` breaks: the whole link is never the cut one letter for letter. |
| `SignInAsksCut.cfg` | The sign-in comes back, but the download keeps its cut link. | `WholeLink` breaks: the site is asked, and gets the password, for an address without its token. |
| `SignInTakesOther.cfg` | Any link with the same address before its query is taken, also when nothing is known about the file. | `OwnLink` breaks: a link with another `id` or `key` is another file, and nothing shows it after the sign-in. |
| `SignInTakesCut.cfg` | The cut link itself, given again, counts as the whole one, because it is what the list has. | `WholeLink` breaks: the password goes to an address without its token. |
| `SignInKeepsOld.cfg` | A download that already waits for its sign-in takes no link any more. | `FreshLink` breaks: its token runs out, and a good password looks refused from then on. |
| `SignInTakesRefused.cfg` | A link that the site refused with a 401 without a prompt is taken, as if the site had asked for a sign-in. | `RefusedIsNoSuccess` breaks: an old token replaces the one the download has, and the page says that the link was updated. |
| `SignInBytesForget.cfg` | A cut link is given back only when the download knows an ETag or a date. | `NameComesBack` breaks: a download with bytes on disk can only be removed, though these could tell the file. |
| `SignInSizeIsProof.cfg` | The same size is enough to go on from the bytes on disk. | `OwnLink` breaks: another file of that size is joined to them. |
| `SignInWholeIsProof.cfg` | A link of that size is also taken when its server sends the file whole, which leaves nothing to compare. | `OwnLink` breaks: the download starts over, and another file is saved under its name. |
| `SignInEndsAtBytes.cfg` | The link is taken on its size, and the download ends when its bytes show another file. | `WaitsOn` breaks: the right link can't be given any more, and **Start over** fetches the other file. |
| `SignInTrustsFresh.cfg` | A link that differs only in a fresh token counts as proven. | `WaitsOn` breaks: when it leads to another file after all, the download ends, and its **Start over** fetches that file. |
| `SignInForgetsBusy.cfg` | A busy answer to the question or to the password starts no wait. | `BusyLeftAlone` breaks: the next tap asks at once. |

| Action | Code |
|---|---|
| `Tap`, `Unlock`, `StillOpen`, `CloseUnlock` | `components/passwords/SavedSignIn.tsx` on `app/download/[id].tsx` and `app/add-download.tsx`, then `DownloadSignIn.kt` `signIn` and `PasswordDesk.openForDownload` (`unlockToFill`) |
| `SessionEnds` | `UnlockSession.kt` |
| `Look` | `driver/sign_in.rs` `sign_in_asking`, when the page opens and first in `DownloadSignIn.kt` `signIn` |
| `Answer` | `driver/sign_in.rs` `sign_in`: a probe with the password, for a link that only the bytes can prove also slices of it (`driver.rs` `bytes_prove`; `ranges` is a server that sends them), then the `dispatch_if` step that gives it to the download. `taken` in its reply is the model's `took`; `DownloadSignIn.kt` calls `signInWorked` for nothing else |
| `Learns` | `driver/sign_in.rs` `now_a_check`, and `driver/session.rs` `note_busy`, which sets `SessionAsks.not_before`. `Opens` is `driver/session.rs` `takes_session`; `way` becomes "page" where `sign_in_with` ends `link_login`. `MayAsk` is `SessionAsks::left_alone` |
| `Fetch` | `http_dl/sign_in.rs` `SignIn::answer`, from `redirect.rs` `follow`; a check stops the download in `driver/session.rs` `wait_for_you`, which keeps its wait a sign-in where the site's page is no way on |
| `PassCheck` | `driver/session.rs` `refresh_session` ([below](#a-site-that-stops-the-download-for-you-passedchecktla)) |
| `PasteAgain`, `PasteOther`, `PasteCut` | `driver/actions.rs` `refresh_with`, and `driver/sign_in.rs` `now_a_sign_in` when the answer is a 401. `driver.rs` `given_link` decides whether the link is taken, and `rules.rs` `same_but_fresh` what a fresh one is. `known` is `driver.rs` `knows_file`: "tag" is a saved `validator`, and "bytes" is at least 64 KB of a file of known size that can be resumed, which `bytes_prove` compares before such a link is taken, in `sign_in_with` and in `refresh_with`; `link_unproven` marks a link that you gave, and both leave the download as it was when that one leads to another file |
| `LinkRunsOut` | The site does this. |
| `Pause`, `Resume`, `End` | `driver/actions.rs`; the password goes in `driver/dispatch.rs` |
| `Close` | Android does this. `Live` is never written down, `driver.rs` `persisted` cuts the link, and `driver/manager.rs` `restore` decides what the download says at the next start |
| `SiteChanges`, `AsksChanges`, `EditSaved`, `DeleteSaved`, `TimePasses` | Nothing in a download. |

### A site that stops the download for you (`PassedCheck.tla`)

A site can stop a download to check for a person, to ask for a sign-in, or by sending a web page in place of the file. Maglev passes no check and signs in nowhere. The download waits with its bytes, and its page has **Open page** or **Sign in**: that opens the page it came from in Maglev's browser, you do what the site asks, and the waiting download goes on with the session the site gave you.

- **When it asks**: when a page has loaded in that tab, Maglev reads the browser's session, once for each page. A page already looked at that only changes its title or its `#fragment` is read again and looked at only when the session changed, so a login box that closes counts and a countdown in the title doesn't. If the cookies the link's own site gets differ from the ones it last said no to, the same link is asked once. Cookies of other sites on the page are no reason to ask. Rust claims the one try that may be on its way under the download list's lock, before the network is asked, so two page loads never try one session twice.
- **What counts**: only the site's own no. With no network, a network your rules hold back or a busy server, nothing was learned about the session, so nothing is counted and the next page load may ask again. A link sent on to an address on your own network is no answer of the site either (a Wi-Fi with a sign-in page does that), and neither is a link whose own name suddenly leads there. A busy server is left alone until the time it names (5 seconds at least, 10 minutes at most), or for 30 seconds when it names none; the fixed 30 seconds also follow such a link, unless you allowed the link's server as a device of your own: then nothing in between answered for it, and waiting would change nothing. When the time is over, the page is looked at once more by itself, if it is still open. A site that is busy again then gets no more looks until something happens on the page.
- **When it stops**: after three noes without a new byte, or as soon as the page is closed. After three the download says the site still says no. New bytes or a new link start the count again. A sign-in can take more pages than that, so opening the page again yourself (**Find it on the page**) allows one more ask, once the site's cookies have changed since its last no.
- **When nothing starts**: a site can take the session it already gave you as signed in, with no new cookie, or keep the sign-in on another host than the link's, or use up the three tries with cookies that change on every page. The strip over the page has **Try the download again** for that, while the download waits and also after the last no. One tap is one try with the session the tab has now, whether Maglev saw a change or not. A second tap before the answer does nothing. The site's no to it is not counted, and it takes nothing from the tries that start by themselves. It doesn't get past a busy server's time: then nothing is asked and the strip says how long is left, until that time is over. While a try from before is still on its way, also one from before you left the page and opened it again, a tap and a page's look wait for its answer.
- **What it never does**: it never writes after a file that isn't the same one (the size and ETag check is the one a pasted link gets), never drops saved bytes, and never sends a normal session with a download started in a private tab, nor takes a private tab's.
- **A web page in place of the file** still ends a link you pasted at once as `NOT_A_FILE` when nothing is saved, and a stream you pasted also later on: there is no page to look at. A link the browser found as a file waits for you, on one connection or several, because the page may be a sign-in. The answer to a session never ends a download, whatever it is: a page, or another file than the bytes saved.
- **Naming the check** (`cf-mitigated: challenge`, or a known check page's marks) picks the words, the button and what the page's tab lets through: for a check, a sign-in and a web page in place of the file, which often is the sign-in, ads, pop-ups on a tap and other sites' cookies. For a plain refusal your own settings stay. What the tab lets through is decided when the page opens: a refusal half way through a sign-in changes nothing on the page you are on. Your own settings come back when the download goes on, and with the next open if the site only refuses by then. The steps here are the same for all of them.

| Rule | Meaning |
|---|---|
| `OneTryPerChange` | A session the site said no to is not asked again by itself, except once when you open the page again. |
| `OneTryPerTap` | One tap on **Try the download again** is one try at most. |
| `LookKept` | A page that loaded gets its look, also when a busy server's time or an earlier try has to end first. So does a session that changed on the same page. |
| `OneLateLook` | After a busy answer the page gets one more look, not one after another. |
| `ThreeAtMost` | Three noes at most since the last saved byte or new link, and one more for each time you opened the page again. Your own taps are not in it. |
| `OnlyNoCounts` | A try the site never answered is not counted. |
| `BusyLeftAlone` | A busy server is not asked again before its time is over, also when you tap. |
| `SessionsApart` | A normal session never goes with a private download, and a private tab starts no try. |
| `ClosedPageWaits` | With the page closed nothing is tried, and every try follows a look at the page or your tap. |
| `FoundPageWaits` | A page in place of a file the browser found leaves you **Open page**, however many connections there were. |
| `SessionNeverEnds` | The answer to a session never ends a download. |
| `GoesOn` | Once you are done on the page, the download goes on by itself while tries are left. |
| `StillPossible` | After the last no too, opening the page again gets a finished sign-in through. |
| `ReopenStillHelps` | While tries are left, opening the page again helps, also when Maglev saw no change. |
| `StripIsTrue` | Once you are done you can tap the strip, and the try with the session that gets the file can begin at once, also when Maglev saw no change and after the last no. |
| `YourLinkStays` | A late answer never brings back a link you replaced. |
| `BytesKept` | Saved bytes are never dropped, and another file is never written after them. |

`PassedCheckQuiet.cfg` runs the same design with a site that signs you in without a new cookie. All rules hold there but `GoesOn` and `StillPossible`. That stays: with nothing to see, nothing starts by itself (`CheckQuietSignIn.cfg` keeps it on record), and after the last no opening the page again doesn't help. A tap does in both cases (`StripIsTrue`); `CheckQuietAfterNo` is the rejected design where a tap needed a changed cookie.

Designs tried: `CheckEveryLoad`, `CheckEveryEvent`, `CheckNoWait`, `CheckWholeJar`, `CheckNoLimit`, `CheckCountsFirst`, `CheckNoReopen`, `CheckLastEnds`, `CheckOtherEnds`, `CheckPartsExpire`, `CheckLateLink`, `CheckPageEnds`, `CheckAnyJar`, `CheckAsksClosed`, `CheckAsksAgain`, `CheckTakesAny`, `CheckUsesLook`, `CheckLosesLook`, `CheckNewPageOnly`, `CheckLooksOn`, `CheckTapSkipsWait`, `CheckTapStays` and `CheckQuietAfterNo` each break the rule their `.cfg` names.

| Action | Code |
|---|---|
| `SiteStops`, `PageInstead` | `driver/session.rs` `wait_for_you` and `page_waits`, from `driver/transfer.rs` (one connection, several, and the check of the saved bytes; over several, a check, whatever its status, and a 401, 403, 404 or 410 stop every part, and the download stops only once one connection alone gets the same, `RefusedPart.tla`; a 404 is then no wait but the error it is over one connection, except for a download from a video-site read, which waits for a fresh link) and the probe arms (`ProbeFail::Check`, a page for a link the browser found); `driver/stream_run.rs` for a stream's playlist and pieces. `rec.wait_for` picks `SITE_CHECK` or `PAGE_INSTEAD` |
| `YouOpenPage`, `YouClosePage` | `app/download/[id].tsx` opens the browser with `relink=<id>` and `session=1`; `components/browser/useSessionHandOff.ts` ends with the hand-off of `useRelinkHandOff.ts` |
| `SessionTurnsGood` | the site; Maglev can't see it |
| `SessionChanges`, `OtherCookieChanges`, `PageLoads` | the browser; `utils/browser/sessionHandOff.ts` `looked` takes one look per `documentId`; `utils/browser/sessionHandOff.ts` `sessionKey` and `driver/session.rs` `sent_to` leave out cookies the link's site never gets |
| `PageStirs` | `sessionHandOff.ts` `looked` with the `documentId` it had: the session is read, and asked only when `sessionKey` changed |
| `YouTapTryAgain` | `components/browser/SessionBar.tsx`, then `sessionHandOff.ts` `tap` |
| `AskBegins` | `sessionHandOff.ts` after a look or a tap, once `askEnded` says no try of this download is on its way, then `driver/session.rs` `claim_session`: still waiting, no try on its way, and a changed session, a page opened again or a tap (`session_tap`) |
| `TapTooSoon` | `claim_session` answers with the time left (`retry_after_secs`) and asks nothing |
| `AskEnds`, `AskLost` | `driver/actions.rs` `refresh_url_if` with `options.session` (`SaysYes`, only while the link is still the one asked), then `driver/session.rs` `session_refused`: the site's no is counted and saved, anything else changes nothing. The one more look after a busy answer is the only timer (`later` in `useSessionHandOff.ts`) |
| `TimePasses` | `driver/session.rs` `SessionAsks.not_before`, set by `wait_after`: `BUSY_WAIT` when the server names no time. A saved password's question and try set it too (`note_busy`) |
| `Write` | `driver/session.rs` `tries`: more saved than at the last try starts the count again |

What stays, and what the model leaves out:

- A sign-in with no new cookie for the link's own site starts nothing by itself. It takes a tap, or the page opened again while tries are left.
- A cookie of the link's own site that changes on every page can still use up the three tries, and the one more, before you are done. A tap or the page opened again gets it through then.
- A sign-in or a check that ends with only a cookie set, with no load, title or address change after it, gets no look (the model lets `PageLoads` and `PageStirs` happen at any time). A page that never finishes loading gets none either. A tap works in both cases.
- One page can use up more than one try: a page reports itself finished more than once, and a cookie its script sets for the link's own site just after loading counts as a change each time. A tap or the page opened again gets it through then.
- A server that takes the connection and drops it counts as no network, so it names no time. A page of the link's own site that changes a cookie and its title again and again then gets one ask after another, uncounted, for as long as it is open in front.
- A look lost to no network, or to a network your rules hold back, is not taken again by itself. The next page, a changed session or a tap asks again.
- A site that is busy a second time, at the one look after the wait, is not looked at again by itself.
- The link is asked with the cookies for its own address, for the page it came from and for the page the tab shows now. A sign-in kept on any other host doesn't reach it, and cookies a redirect sets on the way are not sent on. A tap doesn't help there; the file tapped on the page does.
- A session kept only in page storage never reaches the download, with a tap or without.
- A site that asks for a name and password itself (HTTP Basic or Digest, as many home servers do) has no session to give: the browser answers its prompt and a password typed there never reaches the download. Such a download doesn't offer **Sign in**. A [saved password](#a-site-that-asks-for-a-name-and-password-signintla) can answer a Basic one over https, with a tap on its name on the download's page; nothing answers Digest. Without one it waits for a new link. When the site only asks so on a later try, the tries end there. The model has no such site: each stop there is one a session can end. A file tapped on such a site's page is refused the same way.
- After a restart Maglev has forgotten that the page was opened before, unless a no was counted, and also a busy server's time.
- A busy server's time belongs to one download. Another download on the same host has its own.
- Which ads, pop-ups and cookies the page's tab lets through is not in the model.

### A refused part of a download over several connections (`RefusedPart.tla`)

A server can answer a 401, 403, 404 or 410, or a check that a person is there, to one part of a file. That is either about one connection more, or about the download: the file is gone, the link ran out, or the site wants to see you. The refusal doesn't say which, so Maglev finds out before it gives anything up:

- Every part stops, the layout is saved, and one byte is asked for with nothing beside it. The idle connections of the parts that are done are closed first, since a server may count those too.
- **Refused too**: the download stops, and every part keeps its bytes. A 404 ends it as over one connection, with "The file isn't there anymore (404)." and **Try again**. A 401, a 410 or a third 403 in a row waits for a new link, and a check waits for you. A download from a video-site read (`from_read`) waits for a new link after a 404 too: such a link runs out, and the app gets a fresh one from the page by itself, at most once an hour.
- **Served**: the parts go on from where each stopped, one after the other over the connection that got the byte, until the download is started again. A YouTube file is then asked for in pieces of 8 MiB, as over one plain connection, because YouTube slows one long request down. When no byte is saved behind the first gap there is nothing to keep apart, so one plain connection takes the rest of the file.
- **A refusal while one connection runs at a time** is about the download, so nothing is asked for alone again. A check stops it at once. A 401, 403, 404 or 410 is asked for up to three times more, and bytes in between start that count again.
- **A tail that a finished connection took from a slow part** ([boost-mode](../boost-mode/README.md)) waits until the other parts are done. A check on it is then asked about once more: the first may have been sent while another connection was still open. The idle connections are closed before a tail is asked for again.

| Rule | In plain words |
|---|---|
| `BytesKept` | A refused part costs no saved byte, whatever the byte asked for alone gets. |
| `AskedOnce` | One start asks alone once at most, so a refusal never goes round in a circle. |
| `ServedGoesOn` | A refusal of one connection too many never stops a download that one connection would get. |

| Design | What it did | Result |
|---|---|---|
| `RefusedPart.cfg` | The design above. | All rules hold. |
| `RefusedSplitEnds.cfg` | A refused part ends the split at once (a 404 did this up to this rule). | `BytesKept` breaks in 3 steps: the second part has bytes, the file goes, and the refused first part leaves only the bytes before the first gap. |
| `RefusedServedEndsSplit.cfg` | Ask for one byte alone, and give the split up when it is served (up to this rule). | `BytesKept` breaks in 5 steps: the server refuses a part, gives the one byte, and everything behind the first gap is fetched again. |
| `RefusedAsksAgain.cfg` | Once the byte is served, every part starts again. | `AskedOnce` breaks: a server that allows one connection refuses the second one again, and so on. |
| `RefusedEndsAtOnce.cfg` | The refusal of any part stops the download. | `ServedGoesOn` breaks in 2 steps: the server only refused the second connection. |
| `RefusedIdleStays.cfg` | Ask for one byte alone while the connections of the parts that are done stay open (up to this rule). | `ServedGoesOn` breaks in 5 steps: the server refuses the second connection, the first part is done, and its idle connection makes the byte a second one again. |
| `RefusedTailIsFinal.cfg` | With no other part left, the refusal of a taken tail stops the download, whenever it was sent (a check did this up to this rule). | `ServedGoesOn` breaks in 4 steps: the tail is refused beside the first part, that one is done, and only then is the refusal read. |

| Action | Code (`driver/segments.rs`) |
|---|---|
| `SecondRefused`, `FirstRefused` | `segment_loop`: `SegEnd::Fallback` with its status, or `SegEnd::Check` |
| `SecondIsOut` | `run_parts` when the task has ended: `Outcome::Refused`; for a taken tail the `aside` list, then `TAIL_REFUSALS` more requests, or one more after a check |
| `AskAlone` | `refused_alone`: `Outcome::OneByOne` when the byte is served and bytes stand behind the first gap, `Outcome::Check` or `refused_event` when it is refused (`Event::HttpFatal` for a 404, unless the download is `from_read`, else `Event::Auth`) |
| `OneConnection` | `run_parts` with `one_by_one` set: `Room` for one connection, none over mobile data, no tail taken |
| `YouTryAgain`, `Restart` | `choose_parts` takes the saved layout again |
| `YouGiveLink` | the same, after `driver/actions.rs` `refresh_with`; for a `from_read` download `components/transfers/useVideoSiteRefresh.ts` finds the link |

It leaves out share links, whose file address is read again first (`SegEnd::Expired`), a part over mobile data (`MobileRefused`: mobile data is off for the download and Wi-Fi goes on), a busy or broken answer to the byte asked for alone (asked again after the usual wait, ten times at most), and any other odd answer, which still ends the split.

### The part file and its final name (`PartIdentity.tla`, `OlderPart.tla`, `PublishName.tla`)

A download writes to a part file and takes its final name at the end. Two things about a phone's shared storage shape this. The device and inode numbers saved for the part file change when the phone restarts or a memory card is mounted again, though the file is the same. And shared storage has neither hard links nor a rename that refuses to replace, so a name can't be taken in one call.

- **Resume** is refused only when a part is there and the saved record speaks against it. With the card out it says so and the download stays paused. With the part deleted, no saved record, or a server that can't go on from the middle, the download starts from 0, and an old part stays where it is, unless it is proven (next line).
- **A part an older version left** has no numbers on its row, and up to 1.7 a server that can't go on from the middle left no saved record either. Maglev goes on in that very file, and Remove and Start over may delete it, only when all of this holds: the row was saved by an older version, the file has exactly the row's size (1.7 gave every part its full size at once), and it was last written before this version first read the row. With a saved record, the record must fit too, and the file must have been written no later than a minute after it: 1.7 saved the record every two seconds and at every stop. Without one, the older version must have begun the transfer and must have been one that kept no record, no record may lie there, the file must have been written after the row was added, and at least its last 4096 bytes must be left to fetch and its end still blank. A finished row has no part, so it proves none. Change link saves the record again at a new time, and a part that wasn't proven before that stays unproven. A part that isn't proven but has a fitting record with only blank space after its positions is gone on in too, and Start over leaves it. Anything else is treated as another app's file: a part with a fitting record is copied and the first file is kept in a hidden folder (`.maglev-legacy-…`) for good, because nothing shows that Maglev made it; one without a record stays and the download takes a free name. What stays possible: another app's file of the same name and exact size that carries a time from before the record, or an unfinished one with a blank end, looks the same.
- **The same file under other numbers** goes on when the saved record describes it: its position, the file's length and the server's ETag or date. Maglev then gives up the right to delete it, because the record can't tell a copy from the original.
- **The final name** is reserved first, by creating an empty file that fails when the name is taken, and the part then moves over that empty file. Another app that puts its own bytes there is noticed at the last look, which comes right before the move. Between that look and the move nothing can stop it, and `PublishLateWriter.cfg` keeps that gap on record. An empty file that another app has just created at the name, and not written to yet, looks the same as Maglev's reservation, so when it takes the reservation's place in that moment it is replaced too. Right before the reservation Maglev writes the name into a small hidden file (`.maglev-name-…`) in the same folder. When it is closed between the two calls, the next try, the next start or Remove reads that note and deletes the empty file, so the download gets the name it wanted. It does so only when the file is still empty and was made within two seconds after the note. It moves the file into a hidden folder (`.maglev-recovery-…`) first and looks at it again there: another app can write into it after the first look, and then it goes back to its name. When Maglev is closed in that very moment, or the name has been taken meanwhile, the file stays in the hidden folder. When storage can't make that folder just then, the empty file stays, the download finishes under the next number, and the note is kept until a later start or Remove has settled its name. The next number gets a note of its own. Any other file at the name stays, and the download takes the next number. What stays possible: another app makes an empty file with exactly that name in those two seconds, Maglev is closed at that very moment, and the file is still empty at the next start. No call on such storage can tell the two apart, and `PublishSameMoment.cfg` keeps that gap on record. When making the file takes longer than two seconds, or the note can't be saved, the empty file stays as before. A download has room for two notes: a third stop at the same moment, while the first two names still can't be settled, leaves its empty file too. So does a download that is removed from the list while its name can't be settled, because nothing leads to the note any more.

| Rule | In plain words |
|---|---|
| `Continues` | An untouched part file always goes on. |
| `OnlyOurs` | Nothing is written into another app's file. |
| `RightEnds` | A file known only by its record is never deleted by Maglev. |
| `InPlace` | An older version's part that is proven goes on where it is, with no second copy. |
| `NothingLeft` | An older version's part that is proven doesn't stay behind after Start over or Remove. |
| `NeverReplaces` | Another app's file at the final name is never lost. |
| `BytesKept` | The downloaded bytes are under one name or the other at every moment. |
| `NothingLeft` | Once the download has its name, no empty file stays behind without a note that leads to it. |
| `Cleaned` | Once storage works again, neither an empty file nor a note stays. |
| `Finishes` | A finished download gets a name. |

| Design | What it did | Result |
|---|---|---|
| `PartIdentity.cfg`, `PublishName.cfg` | The design above. | All rules hold. |
| `PartNumbersOnly.cfg` | The numbers alone decide. | `Continues` breaks: a restart of the phone refuses every paused download. |
| `PartNameOnly.cfg` | The name alone decides. | `OnlyOurs` breaks: another app's file is written over. |
| `PartKeepsRight.cfg` | The right to delete survives the change. | `RightEnds` breaks. |
| `OlderPart.cfg` | The design above, for an older version's part. | All rules hold. |
| `OlderPartLengthOnly.cfg` | The full size alone is the proof. | `OnlyOurs` breaks: another app made a file of that size after the update. |
| `OlderPartNever.cfg` | Without a record no older part is Maglev's (the first version). | `InPlace` breaks: the download starts again under another name and the old part stays. |
| `OlderPartNoRecordTime.cfg` | A fitting record is enough, whenever the file was written. | `OnlyOurs` breaks: another app's whole file of that size took the part's place before the update. |
| `OlderPartLinkProves.cfg` | The record that Change link saves proves the part by its new time. | `OnlyOurs` breaks: another app's file, written long after the older version's record, passes. |
| `OlderPartKeepsOld.cfg` | Start over leaves an older version's part (the first version). | `NothingLeft` breaks: its room is lost for good. |
| `OlderPartCleansAll.cfg` | The hidden folder always goes. | `OnlyOurs` breaks: it can hold another app's file. |
| `PublishNoFallback.cfg` | Only a link or a flagged rename. | `Finishes` breaks: every download stops at 100%. |
| `PublishNoCheck.cfg` | Reserve the name, then move without the last look. | `NeverReplaces` breaks: another app wrote into the empty file first. |
| `PublishLateWriter.cfg` | The design above, with another app writing between the last look and the move. | `NeverReplaces` breaks. No call on such storage closes this gap, which is one system call wide. |
| `PublishForgets.cfg` | Reserve the name without writing it down (up to this rule). | `NothingLeft` breaks: closed after the reservation, the next try finds the name taken, takes the next number and leaves the empty file. |
| `PublishDropsNote.cfg` | One note for each download, so the next name replaces a name that could not be settled yet (up to this rule). | `NothingLeft` breaks: closed after the reservation, no folder can be made at the next try, the download takes the next number and nothing leads to the empty file any more. |
| `PublishNoTime.cfg` | Any empty file at the noted name counts as Maglev's own. | `NeverReplaces` breaks: another app made its file there after Maglev was closed. |
| `PublishByName.cfg` | Look at the empty file once, then delete it by its name. | `NeverReplaces` breaks: another app wrote into it in between, and its bytes went. |
| `PublishSameMoment.cfg` | The design above, with another app making its own empty file in the moment after the note. | `NeverReplaces` breaks: closed at that moment, Maglev takes the file for its own at the next start. No call tells the two apart. |
| `PublishLooksFirst.cfg` | Look for the name, then a plain rename. | `NeverReplaces` breaks: another app's file made in between is lost. |

| Action | Code |
|---|---|
| `Resume` | `driver/publication.rs` `claim_part`, `open_download_part` (`whose`) |
| `StartOver` (both) | `driver/actions.rs` `reset_partial` |
| `Begin`, `Remove` (`OlderPart`) | `driver/publication.rs` `look` (`from_older`, `begun_by_older`, `RECORD_LAG`), `open_download_part`, `isolate_legacy`; `driver/files.rs` `delete_files`; the mark is set in `driver.rs` `parse_store` |
| `LinkChanges` (`OlderPart`) | `driver/duplicates.rs` `follow_link` and `driver/actions.rs` `refresh_url_if` (`forget_older`) |
| `Reserve`, `Check`, `Move` | `native/maglev-core/src/moves.rs` `reserve_and_rename` |
| `Note`, `Clear` | `driver/files.rs` `take_name`, `write_note` |
| `Settle` | `driver/files.rs` `settle_name`, from `finish_files_with` and `recover_final_part` (a start, a resume, Start over, Remove) |
| `Aside`, `Again` | `driver/publication.rs` `retire_empty`, from `settle_name` |
| `Refused` | `retire_empty` when `hidden_dir` finds no room: `settle_name` leaves the note, and `write_note` takes another file for the next name |
| `Later` | `settle_name` for a finished download: `sweep_sidecar_temps` in `driver/manager.rs` at the next start, `delete_files` in `driver/files.rs` on Remove |
| `Frees` | You make room. No Maglev code runs. |
| `Numbered`, `Found` | `driver/files.rs` `finish_files_with` |
| `Die` | `driver/files.rs` `recover_final_part` at the next start, and before a transfer goes on (`claim_part` in `driver/publication.rs`) |

## States

```mermaid
stateDiagram-v2
  state "Downloading" as Running
  state "Paused" as Paused
  state "Paused by a rule" as Held
  state "Checking the link" as Checking
  state "Keep the old link or start over?" as Ask
  state "Needs a new link" as NeedsLink
  state "That link points to a different file" as Changed
  state "The file changed while downloading" as ChangedAtEnd
  [*] --> Running
  Running --> Paused: you pause, or tap Update link
  Running --> Held: a rule holds downloads
  Held --> Running: the rule clears (probes first after Start over)
  Paused --> Running: you resume, or leave after Update link
  Running --> NeedsLink: the server refuses the link, or answers a resume with a web page
  Paused --> Checking: you paste a link, or use one found in the browser
  Checking --> Paused: same file, it was paused
  Checking --> Running: same file, Update link paused it
  Checking --> Ask: another file, can't continue, bytes differ, or size unknown
  Ask --> Paused: Keep the old link, or you edit the link
  Ask --> Checking: Start over with this link
  Checking --> Running: start over, probes the new link
  Checking --> Held: start over while a rule holds it
  NeedsLink --> Checking: you paste a link
  NeedsLink --> Running: Start over, or the same link pasted again (the link sent the file whole, nothing to prove it)
  NeedsLink --> Held: the same, while a rule holds it
  NeedsLink --> Checking: the app reads a video-site page again (an expired or refused link)
  Checking --> Changed: another file, it needed a link
  Changed --> Running: Start over
  Running --> ChangedAtEnd: no ETag or date, and the finished bytes differ from the link
  ChangedAtEnd --> Running: Download again
  Paused --> NeedsLink: Android closed Maglev, the link needed a browser cookie
  Checking --> Paused: same file, you had paused it before Android closed Maglev, or Pause all or Stop Maglev paused it while it waited
```

## Rules

| Rule | In plain words |
|---|---|
| `OneWriter` | At most one transfer writes the part file. |
| `WriterOnlyWhenRunning` | Only a running download has a transfer. |
| `PartMatchesLink` | The bytes on disk belong to the file the download's link points at: the size is known and equal on both sides, and the ETag or date agree or the overlap slices equal the bytes on disk. One exception is kept on purpose: `needs_link` still uses the old comparison, which trusts a record that never knew its size or ETag (see below). |
| `ProgressKeptOnMismatch` | A link to another file never costs progress. Only Start over (with a link, or on the card of an `unproven` wait), Restart, and the same link pasted again on an `unproven` wait drop it. |
| `ChoiceOnlyForPaused` | The choice is only open on a paused download, never on `needs_link`. |
| `ChoiceMatchesField` | The choice names the link on screen. Editing the link closes it, so Start over binds the link you see. |
| `WriteNeedsProbe` | A transfer never writes a started-over file it hasn't probed, even when a rule held it in between. |
| `StartOverTookEffect` | Start over never answers OK without having moved the download on. |
| `NothingPendingWhenClosed` | When Android closes Maglev, no check, choice, browser hand-off or "run it again after" is left waiting. |
| `ExpiredReadLinkIsRead` | A link from a video-site read that a restart lost waits as an expired link (`LINK_EXPIRED`), never a sign-in (`AUTH_REQUIRED`), and an expired link of a read is always read again: the read can start whenever no other link is being checked or asked about. |
| `NeedsLinkUnchanged` | `needs_link` behaves as before: the same file queues with its bytes (or stays paused, when you had paused it before the restart); another file is `FILE_CHANGED` with its bytes kept until Restart. The one exception: the same link pasted again on an `unproven` wait starts over (to a probe, or a pause for a rule). |
| `UnprovenWaitsWithBytes` | Only a wait for a new link that holds bytes carries the `unproven` mark, and it reads as an expired link, also after a restart. |
| `PausedByYouStaysPaused` | A download you had paused when Maglev opens again (Stop Maglev pauses the same way), or one waiting for its link when you tapped Pause all or Stop Maglev, runs only when you start it, not when the app reads its page again for its link. |
| `PauseMarkOnlyWhileWaiting` | The mark that keeps your pause lives only while the download waits for its link. |
| `StartOverNeedsAWorkingLink` | Start over on the card never drops bytes for a link that can't be shown to answer: a wait that isn't `unproven` (a page, a 404, a sign-in), a browser link with cookies, or a video-site read's link. |
| `RangedLinkResumes` | A link that answers a range request with its total size never starts over from byte 0 because it sends no ETag or date. |
| `ChangedMeansOtherBytes` | A finished file is called changed only for other bytes. A link that refuses the last look (401, 403, 404, 410) or sends a page waits for a new link with every byte kept; a busy host (408, 429, 5xx) or any other answer is asked again. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `LinkRefresh.cfg` | The design above. | All rules hold in all 11,531,840 reachable states. |
| `ForgetsPause.cfg` | Only a debrid link keeps your pause through a restart (how it was at first). | `PausedByYouStaysPaused` breaks in 8 steps: you pause, take a link found on the page (with its cookies), Android closes Maglev, on opening the download waits for its link with no mark, the app reads the page again, and the fresh link starts it. |
| `PauseAllSkipsWaiting.cfg` | Pause all and Stop Maglev pause only what runs or a rule holds (how it was before): a download waiting for its link gets no mark. | `PausedByYouStaysPaused` breaks in 4 steps: the link of a video-site download expires, you tap Pause all, the app reads the page again, and the fresh link starts it. |
| `StopSkipsWaiting.cfg` | The pause a stop that couldn't pause leaves for the next start pauses only what runs, as Pause all does. | `PausedByYouStaysPaused` breaks in 5 steps: the link expires, Stop Maglev can't pause, on opening the owed pause skips the wait, and you give it the same link, which starts it. |
| `StartOverAnyWait.cfg` | Start over on the card of any wait for a new link with bytes (the first version of the way out of Link expired). | `StartOverNeedsAWorkingLink` breaks in 3 steps: some bytes, the link answers a resume with a page, and Start over drops the bytes for a link that only sends a page (or, after a restart, lost its secret), so the probe that follows fails with nothing kept. |
| `ReadLostAsSignIn.cfg` | A video-site link lost to a restart waits as a sign-in, like a browser link (the first version of TikTok downloads). | `ExpiredReadLinkIsRead` breaks in 5 steps: the link expires, the app reads the page again, the read's link (with its cookies) is taken, Android closes Maglev, and on opening it waits for a sign-in that the app never refreshes. |
| `BareNoRecheck.cfg` | A link with no ETag or date keeps its bytes after the overlap, then resumes with a plain Range and never looks at the file again. | `PartMatchesLink` breaks in 2 steps: a link with no ETag or date that answers ranges with its size, some bytes, and on a resume the file on that link has changed: the new bytes are written after the old. (Before such a link could resume from its first probe, the shortest path went through a new link whose slices equal the bytes, in 5 steps.) |
| `NoPauseFirst.cfg` | Update link on a running download without pausing it. | `OneWriter` breaks in 4 steps: you give another file's link, the choice opens, you tap Start over, and a new transfer starts while the old one still writes. |
| `NoRecheck.cfg` | The engine applies a checked link without looking at the state again. | `OneWriter` breaks in 6 steps: you pause, give another file's link, tap Start over, resume while it is checked, and the restart starts a second transfer. |
| `WipesOnMismatch.cfg` | Another file drops the bytes before asking, the way `FILE_CHANGED` does. | `ProgressKeptOnMismatch` breaks in 4 steps: some bytes, pause, another file's link, and the progress is gone before you chose. |
| `SavesPending.cfg` | The browser hand-off and "run it again after" are saved to disk. | `NothingPendingWhenClosed` breaks in 2 steps: you open the page in the browser and Android closes Maglev. |
| `KeepsName.cfg` | Start over keeps the file name (the first version of this feature). | `WriteNeedsProbe` breaks in 6 steps: a rule holds the download, you give another file's link, tap Start over, it stays paused for the rule, the rule clears, and the transfer writes without a probe (no size, no ETag, no resume). |
| `TwoLocks.cfg` | Start over wipes under one lock and moves on under another (the first version). | `StartOverTookEffect` breaks in 7 steps: you pause, give another file's link, tap Start over, resume between the two halves, and the move is a no-op that answers OK. |
| `StaleChoice.cfg` | The choice keeps the link it opened for while you edit the field (the first version). | `ChoiceMatchesField` breaks in 4 steps: you pause, paste link A, the choice opens, you type link B, and Start over would bind A. |
| `RangesNeedTag.cfg` | Only an ETag or date makes a link resumable (the old rule): a link that answers the range probe with a 206 and its size but sends neither starts over from byte 0 when its connection breaks. | `RangedLinkResumes` breaks in 2 steps: such a link from the start, some bytes, and the connection breaks: the download starts over from byte 0. |
| `RefusedIsChanged.cfg` | The last look at a file stitched from several answers of a link with no ETag or date calls any answer but equal bytes a changed file (the first version). | `ChangedMeansOtherBytes` breaks in 3 steps: such a link from the start, some bytes, the connection breaks and the download goes on, and the last look is refused: a whole file fails as changed. |
| `TrustsUnknown.cfg` | A paused record that never knew its size takes any link and keeps its bytes (`link_matches(None, None, _)` is true; the first version). | `PartMatchesLink` breaks in 4 steps: bytes from a server that sent no size, pause, another file's link, and the old bytes are continued from the new file. |
| `SizeOnly.cfg` | Keep the bytes for any link of the same size, with no ETag or byte comparison (the quick answer to a mirror on another host). | `PartMatchesLink` breaks in 4 steps: some bytes, pause, another file's link of that size, and the old bytes are continued from the other file. |

## Actions and the code they stand for

| Action | Code |
|---|---|
| `Probe` | `native/maglev-core/src/http_dl/driver.rs` `do_probe`, from the `Probe` effect, or from `transfer` when the record has no name; what it finds (`facts`) is `classify_probe` in `http_dl/rules.rs`: a 206 with a total is `resumable`, with or without a validator |
| `ResumeFromZero` | `driver/transfer.rs` `resume_point` and `prepare_part`: a record `can_resume` refuses goes on from byte 0 (`NO_RESUME_NOTICE`). Also `transfer` (`sent_whole`): a resume of a record with no validator whose server answered the probe with a 206 but now answers the open range with a 200 (another node that ignores `Range`) starts again from byte 0 instead of waiting for a new link; the model has no step for it, as `ResumeFromZero` there needs a record that can't resume at all |
| `ResumeWrite` | `driver.rs` `transfer`: `recheck_bare` before the first request and after every break or stall of a record with no validator (`run_parts` does it before a split layout goes on), and the strict total in `judge_get` |
| `Finish` | `driver/transfer.rs` `finish_checked` (`stitched`: `offset > 0` in `transfer`, always for the parts of a split): `check_finished_bare` reads the spread again for a record with no validator whose bytes came from more than one answer; other bytes are `ChangedAtEnd`, a 401, 404, 410 or a page is the `Auth` wait (`LinkExpires`), a 403 is retried with back-off and is that wait only after three in a row (as in a transfer), anything else is retried |
| `Write`, `LinkExpires` | `driver.rs` `transfer` (bytes) and the `Auth` event (`needs_link`), also sent by `driver/transfer.rs` `wait_after_page` (the marks and the step under one lock) when a resume holding bytes, or a part of a split download (`driver/segments.rs`, `PartReply::Page`), gets a web page back, or the file sent whole with nothing to prove it (`unproven_whole`, the `unproven` mark) |
| `RuleHolds`, `RuleClears` | governance: `GovBlock` and `GovClear` in `http_dl/machine.rs`, one lock per download. The pass (`driver/govern.rs`) saves the list once, when every download has moved. A kill before that is `AndroidKillsMaglev` before the step: the list still has the state from before the pass, and the next start applies the rules to it under its startup hold (`a_kill_inside_a_rule_pass_ends_where_the_pass_would_have`) |
| `YouPause`, `YouResume` | `driver.rs` `pause`, `resume` |
| `YouPauseAll` | `EngineHost.kt` `pauseAll` (Pause all in the app, on the notification and the tile, and Stop Maglev's own pause, `specs/service-restart`): a running or rule-held download gets `driver/actions.rs` `pause` (`UserPause`), and a `needs_link` one the same call, which only saves the `resume_paused` mark |
| `YouResumeWaiting` | `EngineHost.kt` `resumeAll` (rows with `keeps_pause`), and `resumeDownload` (Start all): `driver/actions.rs` `resume` takes the `resume_paused` mark of a `needs_link` download away and saves, under the lock `refresh_url` reads it in |
| `YouTapUpdateOnRunning` | `app/download/[id].tsx` `startUpdateLink`: pauses a downloading download and remembers to run it again (memory only) |
| `YouGiveLink`, `YouEditField` | `app/download/[id].tsx` `applyLink`; any change to the field closes the choice |
| `YouOpenPage`, `YouUseFoundLink` | `[id].tsx` `linkFromPage` opens the browser with `relink=<id>` (`utils/browser/openBrowser.ts`); `components/browser/useRelinkHandOff.ts` keeps it in memory; `components/browser/FoundDownload.tsx` "Use this link for …" sends the page's headers and cookies |
| `YouLeave` | `[id].tsx` on leaving the page and on Cancel; `useRelinkHandOff` when the browser loses focus, its tab closes, or the offer is cancelled |
| `YouGiveLink`, `YouUseFoundLink` also run the probe (`probe`) | `driver.rs` `refresh_url`: `probe_request`, then `OverlapPlan::take` and `overlap_matches` (ranged GETs of the slices, compared with the part file) before any lock is taken for the swap |
| `CheckEnds` | `driver/actions.rs` `refresh_url`: compares and binds under the lock with the transition in the same lock (`dispatch_if`), for the same file, for `needs_link` (only while it still waits) and for `start_over`; `paused_link_fit` reads what the probe found, and `OverlapPlan::still_holds` refuses the swap when the record or the part file moved. The same link pasted again on an `unproven` wait goes to `start_over`. A wait marked `resume_paused` turns the mark into the `start_paused` hold in the step that takes the link (unless `options.start`), and `hold_after_link` pauses it under the same `start_lock` (`stream_run.rs` `refresh_stream_url` does the same in one `dispatch_if`); the same unproven link starts over as `UserStartOverBlocked(User)` (`start_over_with`); `driver/dispatch.rs` drops the mark on any other way out of `needs_link` |
| `YouStartOverWaiting` | `utils/downloadCopy.ts` `downloadActions` offers Start over on `needs_link` only when the snapshot's `unprovenWhole` is true; it runs `driver/actions.rs` `retry`, which takes it only when `starts_over_in_place` holds (the same check feeds the snapshot) and starts over in `start_over_with` under one lock (`UserStartOver` or `UserStartOverBlocked` from `NeedsLink` in `http_dl/machine.rs`) |
| `StartOverMovesOn` | Only the rejected `TwoLocks` design. |
| `YouKeepOld`, `YouStartOver` | `components/transfers/RelinkChoice.tsx`; Start over is `refreshDownloadUrl` with `restart: true` and the link the choice shows |
| `YouRestart` | `driver.rs` `retry` after `FILE_CHANGED`, unchanged |
| `YouStopUnpaused` | `EngineHost.kt` `shutdownAndExit`: a stop that finds no engine, or whose pause is refused, saves `stop_pending`; `runPendingStop` runs `pauseAll(byYou = false)` at the next start under Rust's startup hold, which also pauses `needs_link` rows (`driver/actions.rs` `pause`: the saved `resume_paused` mark) |
| `AndroidKillsMaglev`, `YouOpenMaglev` | Android does these. On restart a record whose link needed a cookie gets `SecretsLost` and waits for a new link (`http_dl/driver/manager.rs`, restore), marked `resume_paused` (saved) when you had paused it; `needs_link_info` in `driver.rs` names the reason, `LINK_EXPIRED` for a record with `from_read`. One already waiting as `LINK_EXPIRED` keeps that error and its saved `unproven_whole`. A joined pair waits the same way unless all its parts are in and only the join is left. |
| `AppReadsPage` | `components/transfers/useVideoSiteRefresh.ts` (`refreshVideoSiteDownload`, started by `shouldRefresh` in `utils/videoSiteRefresh.ts` for `LINK_EXPIRED` and `LINK_REFUSED` only); the new link goes to `refreshDownloadUrl` marked `fromRead`, so Kotlin adds the read's cookies (`ReadCookies`) |

## What the model leaves out

- Video streams (HLS and DASH). They take a new link only when they need one, as before. Update link is offered on plain files only. A stream's new link from another video than its own is refused with `FILE_CHANGED` while it holds segments (a segment count can't tell two clips apart), and the page stays as it was (`stream_run.rs` `refresh_stream_url`, `another_video` in `driver.rs`, tested in Rust). Another video is another site and id from the read, or another page however it is spelled.
- `needs_link` with a record that never knew its size or ETag keeps the old comparison, which accepts any link. It was asked to stay as it was; `PartMatchesLink` names it as the one exception, and the stricter comparison is the fix if it should change. One guard sits in front of it, outside the model since the model has no pages: while bytes are held, a link read from another video (`another_video`) is refused with `FILE_CHANGED` and nothing changes (`refresh_url` in `driver/actions.rs`, tested in Rust). Such a record never resumes (`can_resume` needs a size or a validator), so a link it takes starts at byte 0 either way.
- The size and ETag comparison itself (`link_matches`, `paused_link_fit`, Rust unit tests) and how the slices are chosen (`overlap_slices`, `complete_ranges`). The model only needs "the probe vouched for the file" or "it did not".
- A local-network host the user allowed: the same host, or one of its pinned addresses, keeps the permission across a new link (`driver.rs`, tested in Rust).
