# Debrid: download a torrent through your own account

A debrid service (TorBox, AllDebrid, Real-Debrid, Offcloud or Premiumize) downloads a torrent on its own servers, then gives you a direct link, so the file arrives at full speed even when the torrent has few peers (issue #286). Debrid is optional and off by default. The account is yours: you connect it in Settings, and Maglev stays free and works the same without one. The full design is [handbook/designs/debrid.md](../../handbook/designs/debrid.md).

Eight things can go wrong, and the model checks each:

- The service doesn't have the torrent yet. Fetching it takes one of your account's active slots (TorBox free has one).
- The service can't say whether it has a torrent without adding it (AllDebrid, Real-Debrid). Maglev adds it to look, and must take that copy off again before it asks you anything.
- An add times out, or Android closes Maglev just after sending it, and the next try adds the same torrent twice.
- The account stops working: you revoked it on the website, the service rotated the key, or the token can't be refreshed.
- The direct link expires halfway through the file, or stops working when your phone changes network.
- Maglev removes the torrent from the service while the file still needs a fresh link from it.
- You disconnect the account while a download is running.
- The torrent engine and the service download the same torrent.

Check it:

```bash
node scripts/check-models.js specs/debrid
```

## States

One torrent sent to a debrid service. The chart shows the design to build (`Debrid.cfg`). `<service>` is the connected service's name, for example TorBox. Android closing Maglev can happen in any state; the job record is on disk, so the job comes back where it was, except that a running file waits for a fresh link.

```mermaid
stateDiagram-v2
  state "Checking <service>" as Checking
  state "Sending to <service>" as Adding
  state "<service> doesn't have this yet (Fetch it on <service> / Download with Maglev)" as Ask
  state "Your <service> account is full (Try again)" as Limit
  state "<service> is fetching it · 42%" as Cloud
  state "<service> couldn't fetch this" as Failed
  state "Getting a link from <service>" as Ready
  state "Downloading via <service>" as Downloading
  state "Sign in to <service> again" as SignIn
  state "Removing from <service>" as Removing
  state "Downloaded" as Done
  state "Removed, or handed to Maglev" as Cancelled

  [*] --> Checking: you pick TorBox or Premiumize on Add torrent
  [*] --> Adding: you pick AllDebrid (or Real-Debrid) on Add torrent
  Checking --> Adding: it has it, or you already agreed to wait
  Checking --> Ask: it doesn't
  Adding --> Ready: added, and it has the files
  Adding --> Cloud: added, it doesn't have them, you agreed to wait
  Adding --> Removing: added only to look, it doesn't have them
  Removing --> Ask: the look-only copy is gone
  Adding --> Limit: every slot or today's adds are used
  Adding --> Ready: Premiumize cache hit, keep the magnet
  Adding --> Failed: Premiumize list incomplete or create reply lost
  Adding --> Adding: other services look up a lost answer by hash
  Ask --> Adding: you tap Fetch it on <service>
  Limit --> Checking: you tap Try again (AllDebrid goes to Sending)
  Cloud --> Ready: the service finishes
  Cloud --> Failed: dead torrent, too big, refused
  Ready --> Downloading: Maglev gets a direct link
  Downloading --> Ready: link expired, network changed, or Maglev restarted
  Downloading --> Removing: all bytes arrive and cleanup is on for an owned transfer
  Downloading --> Done: all bytes arrive (Remove after download off)
  Removing --> Done: removed after download
  Checking --> SignIn: "bad token"
  Adding --> SignIn: "bad token"
  Cloud --> SignIn: "bad token"
  Ready --> SignIn: "bad token"
  SignIn --> Adding: you sign in again
  Ask --> Removing: Download with Maglev, or Cancel
  Limit --> Removing: Download with Maglev, or Cancel
  Failed --> Removing: Download with Maglev, or Remove
  SignIn --> Removing: Download with Maglev, or Cancel
  Cloud --> Removing: Download with Maglev, or Remove
  Removing --> Cancelled: removed after a cancel
  Cloud --> Cancelled: Disconnect
```

`Removing` is three states in the model (`dropping`, `cancelling`, `cleaning`), one per place it goes next. The Transfers row shows `dropping` as "Checking `<service>`", since you haven't been asked anything yet.

The direct link needs no token, so a revoked account does not stop a file that is already downloading. It only stops at the next call to the service, for example the next fresh link.

## Rules

Each rule is an invariant in `Debrid.tla`. TLC checks it in every state it can reach.

| Rule | In plain words |
|---|---|
| `OnlyConnectedService` | Nothing reaches a debrid service unless you connected an account with it: no magnet, no token, no call. |
| `NoSlotWithoutTap` | The service fetches a torrent it didn't have only after you tap "Fetch it on <service>", or chose "Fetch it there" under "If the service doesn't have it" in Settings. |
| `AskLeavesNothing` | When Maglev asks whether to fetch it there, nothing it added only to look is still on your account. |
| `DirectWithoutCopy` | A Premiumize cache hit sends no create and consumes no transfer. |
| `ExistingSurvives` | A transfer present before create stays on the account. |
| `UnansweredPreserved`, `NoBlindDelete` | Cancellation cannot remove a copy from any service on an unanswered request. A lost Premiumize answer also leaves no usable ID. |
| `OneCopy` | One add per torrent. A lost answer or a restart never puts a second copy on your account. |
| `RevokedNeverLoops` | A revoked or expired token gets one "bad token" answer, then the job waits for "Sign in again". Maglev doesn't keep calling, even after a restart. |
| `ResumeNotRestart` | A fresh link continues the file when the server supports Range. It never starts the file over. |
| `KeepUntilDone` | Maglev never removes the torrent from the service while the file may still need a fresh link from it. |
| `DisconnectForgets` | After Disconnect, no copy of the token is left, in storage or in memory, and no job runs on the account. |
| `NoDoubleDownload` | The torrent engine and the service never both download the same torrent. "Download with Maglev" stops the debrid job first. |
| `TypeOK` | Every variable holds the kind of value its comment promises. |

## Designs tried

| Design | What it did | Result |
|---|---|---|
| `DropsUnknown.cfg` | Allowing deletion without a returned ID. | NoBlindDelete breaks in 5 steps. |
| `CreatesOnHit.cfg` | Creating on a Premiumize cache hit. | DirectWithoutCopy breaks in 4 steps. |
| `DropsExisting.cfg` | Deleting a pre-existing Premiumize transfer on cancel. | ExistingSurvives breaks in 6 steps. |
| `Debrid.cfg` | Look before adding where the service can, ask before using a slot, save "add sent" before sending, stop on a bad token, refresh links in place, remove from the service only after the file is done, forget the token on Disconnect. | All rules hold in all 13,216 reachable states. |
| `AutoSlot.cfg` | A torrent the service doesn't have starts downloading there without asking. | `NoSlotWithoutTap` breaks in 3 steps: you connect, add a torrent the service doesn't have, and it takes your only free slot. |
| `AsksWithCopy.cfg` | AllDebrid adds the torrent to look, then asks whether to fetch it there, with the copy still on the account. | `AskLeavesNothing` breaks in 3 steps. Tap "Download with Maglev" and AllDebrid keeps fetching a torrent you said no to. |
| `AddsAgain.cfg` | An add whose answer was lost is simply sent again. | `OneCopy` breaks in 4 steps: connect, add, the answer times out, add again. This is the bug that filled rdt-client users' accounts with copies ([rdt-client #905](https://github.com/rogerfar/rdt-client/issues/905)). |
| `RetriesBadToken.cfg` | A "bad token" answer is treated like a network error and tried again later. | `RevokedNeverLoops` breaks in 5 steps. That is how a client gets its IP blocked. |
| `StartsOver.cfg` | An expired link removes the download and adds it again with the new link. | `ResumeNotRestart` breaks in 7 steps: half a 20 GB file is thrown away because a link expired. |
| `CleansEarly.cfg` | The torrent is removed from the service as soon as the first link arrives. | `KeepUntilDone` breaks in 4 steps. TorBox links expire within hours, and a paused file then has nothing to get a fresh link from. |
| `KeepsJobs.cfg` | Disconnect deletes the stored token, but running jobs keep going on the copy in memory. | `DisconnectForgets` breaks in 2 steps. |
| `FallsBack.cfg` | While the service is slow, Maglev's torrent engine starts on the same torrent to help. | `NoDoubleDownload` breaks in 4 steps: the same torrent downloads twice. |

## Actions and the code they stand for

Every Rust action is one function on `DebridJobs` (`native/maglev-core/src/debrid/jobs.rs`). It takes the store's one mutex, applies one `machine::Event` to the job (`machine.rs`, a pure function like `http_dl/machine.rs`) and saves `maglev-debrid.json` before it returns. Network calls happen outside the lock; their answers come back as events. A late answer for a job that moved on does not fit the phase and is ignored.

| Action | Code |
|---|---|
| `YouConnect` | Kotlin `DebridAccounts.connectPoll` or `saveKey` saves the key in `DebridTokenStore` and calls `nativeSetDebridToken`, which calls `DebridJobs::set_token`: a job on `signIn` goes back to `checking` or `adding` in the same locked call. JS never receives the key. |
| `YouDisconnect` | `DebridAccounts.disconnect` deletes the stored key, then `nativeSetDebridToken(service, "")`; `DebridJobs::set_token` forgets the key and cancels that service's jobs in one locked call, and records `still_on_service` for a job that holds a copy (or an add that was sent). Unfinished files stay as ordinary link downloads; `debrid_accounts` reports how many (`unfinished`) so the app can ask before it disconnects, and such a job is not pruned while a file is unfinished. |
| `ServiceRevokes`, `AndroidKillsMaglev` | The service and Android do these. No Maglev code runs. |
| the "bad token" branch of `Call` | `DebridJobs::on_error`: the key is forgotten, every job of the service (including one waiting on a question) moves to `signIn` (one that is removing its copy just ends), unless the call used a key that has been replaced since, and a job that finds no key at all (lost, or one that could not be opened) takes the same step from the poller (`DebridJobs::advance`) after a short start-up grace. Then `debrid_accounts` tells Kotlin to save the bad mark (`DebridAccounts.syncBadMarks`). |
| `MaglevStarts` | `EngineHost.startEngine` (app and headless) calls `nativeInit`, which runs `DebridJobs::load` (a `downloading` job becomes `ready`; its child download is in `needs_link` from `SecretsLost`), then `DebridAccounts.handTokensToEngine`. A key marked bad is not handed over. |
| `YouAddViaDebrid` | `nativeAddDebridTorrent` calls `DebridJobs::add`. |
| `YouAddWithMaglev` | `maglevEngine.addTorrent`, as today. |
| `LookupAnswers` | `DebridJobs::on_lookup` after `Client::look` (TorBox `checkcached`, Premiumize `cache/check`). |
| `Add` | `DebridJobs::begin_add` saves `sent` (the add does not go out when the save fails) and returns the job; the request goes out; `DebridJobs::on_added` saves the service's id and whether the add's own answer says the copy is Maglev's (TorBox `DUPLICATE_ITEM` and an AllDebrid id the list already held are not). In the model they are one action: the request goes out between them, outside the lock. |
| `AddRefused` | `DebridJobs::on_add_error` clears `sent` only for an answer that proves nothing was added, then `DebridJobs::on_error` (`Refused`); an unreadable or lost reply keeps `sent`. `DebridJobs::on_add_not_cached` for TorBox's `DOWNLOAD_NOT_CACHED`. |
| `PremiumizeResume` | `step_add` reuses an ID or hash magnet through `on_found`. An unanswered create stops through `on_error`. |
| `PremiumizeIncomplete` | `premiumize_ids` rejects an incomplete snapshot before create. An incomplete listing from `premiumize_files` stops the job before any child starts. |
| `LookUpCopy` | `DebridJobs::on_found` after `Client::find_copy` (TorBox `mylist`, AllDebrid `magnet/status`). Except on Premiumize, a first by-hash lookup also runs before the first add. A hash match can resume the transfer. Only a confirmed creation receipt for that same ID permits cleanup. |
| `YouApprove`, `YouTryAgain` | `nativeDebridJobAction` with `fetch` or `retry` calls `DebridJobs::approve`, `DebridJobs::retry`. |
| `CloudFinishes`, `CloudFails` | The poller: `DebridJobs::step_cloud` calls `on_cloud_ready` or `on_error`. |
| `GetLink` | `DebridJobs::step_links`: starts a child link download marked secret (`Downloads::add` with `secret_link`), or calls `Downloads::refresh_url` on the one it has; `finish_links` moves the job to `downloading`. Wi-Fi only and VPN only hold the file downloads, not these calls. A child that ended in an error is handled here too: a dead link (404, 410, ...) is sent to `needs_link` by `Downloads::expire_link` and takes a fresh link through `refresh_url`, so the bytes already on disk are kept (same file, same size and validator rules); three dead links in a row stop the job; a network error gets one retry. |
| `BytesArrive`, `Finishes`, `LinkStops` | The existing link downloader, `http_dl/driver.rs`. `DebridJobs::step_children` reads the children: all finished moves the job on, one in `needs_link` moves it to `ready`. |
| `RemoveCopy` | `DebridJobs::step_remove` after `Client::remove` (TorBox `controltorrent` delete, AllDebrid `magnet/delete`), skipping protected Premiumize references and unanswered requests for all services. A copy Maglev did not add is never removed. A removal that fails for another reason is retried; a copy taken only to look never reaches the question until it is verified gone. |
| `TimePasses` | Only in the rejected design. |
| `YouUseMaglevInstead` | `nativeDebridToTorrent` calls `DebridJobs::hand_to_torrent`. The engine takes its own locks to add the torrent, so the store's lock is not held across that call (holding it deadlocked against the snapshot): the job is marked busy, so the poller does not step it; the phase is checked under the lock, the torrent is added, and under the lock again the job goes to `cancelling`. If a tap moved the job meanwhile, it is cancelled instead. With the poller held off, no step of the job can download in between, so the model's single step stays a faithful summary. |
| `YouCancel` | `nativeDebridJobAction` with `cancel` calls `DebridJobs::cancel`. |
| `Over` | No code. |

### Premiumize and the lookup model

A cache hit uses the existing ready-copy path (`CopyFound`). Its reference is the hash-only magnet.
`GetLink` calls `transfer/directdl` and matches the selected path and size again on refresh.
No account copy is created or removed. A miss requires approval or the fetch setting before
`transfer/create`. On reconnect a saved transfer ID is reused. The list has no hash, so a lost
create reply cannot be reconciled by `LookUpCopy`. The existing `Fail` and `RemoveSkipped` events
stop the job and report a possible leftover instead of sending another add.

For one job with up to two copies, both policy choices, restarts and partial downloads,
`pmHit` must keep zero copies, `pmExisting` must preserve the original and `pmNew` may
remove only a confirmed ID. Lost answers retain a possible copy. The poller's next local
step stops an unanswered add when running with a key. No network progress is assumed.
The snapshot models a stable account between list and create. TLC cannot establish
concurrent external changes, API response completeness or file identity. Offline job
tests check parsing, the eight-level folder bound and selection on link renewal.

## What the model leaves out

- **Several torrents and files.** Jobs share only the account, whose states are all modelled. A job with several files starts one link download per file, and every rule applies to each one.
- **Choosing files.** When the add screen didn't have the file list, a ready job with more than one file waits for "Choose files" before `GetLink`. The choice is saved with the job. It is a guard on `GetLink` and changes no rule.
- **A service that doesn't answer, or answers 429.** For the rules, a slow service and no answer are the same thing: the job stays where it is, which TLC already tries. The code backs off, honouring `Retry-After`.
- **Real-Debrid's token refresh.** Its access token expires, but its refresh token lasts until you revoke the app. Rust refreshes once when a call answers "bad token". Only a refused refresh counts as revoked, so one refresh comes before the single "bad token" answer in `RevokedNeverLoops`.
- **The torrent removed on the service's website.** A fresh link then answers "not found", and the job ends as `failed` with "This torrent is no longer on `<service>`". For the rules that is `CloudFails`.
- **Refusals that aren't the account's fault.** Real-Debrid refuses some torrents by name (error 35), AllDebrid blocks VPN and server addresses (`NO_SERVER`), and TorBox refuses files over the plan's size. Each ends as `failed` or `limit` with its own message.
- **Rules for Wi-Fi, VPN, battery and schedule.** The file arrives as an ordinary link download, so the existing rules hold it.
- **Seeding.** A file from a debrid service has no peers to seed to. The row never offers seeding.
- **What the service charges.** Maglev never buys or upgrades anything. A plan limit ends as `limit` or `failed` with plain words.

## On a phone

The design's [phone test plan](../../handbook/designs/debrid.md#phone-test-plan) runs each counterexample against the shipped design on real TorBox and AllDebrid accounts:

1. **AddsAgain.** Send a magnet to AllDebrid and switch on airplane mode the moment you tap; switch it off. One copy appears on alldebrid.com, never two.
2. **AsksWithCopy.** Send a rare magnet to AllDebrid with "Ask" on. When the card asks, AllDebrid's magnet list is already empty.
3. **AutoSlot.** On TorBox free, send a rare magnet with "Ask" on. TorBox's list stays empty until you tap Fetch it on TorBox.
4. **CleansEarly.** Start a large file via TorBox with "Remove after download" on, pause it for 3 hours, resume. It continues; the torrent stays on TorBox until the file is done.
5. **RetriesBadToken.** Reset the TorBox key on torbox.app, add a torrent, restart Maglev twice. The debug log shows one "bad token" answer.
6. **StartsOver.** Pause a half-done file for 3 hours, resume. The bytes stay.
7. **KeepsJobs.** Disconnect while a torrent waits on TorBox. The row says "Removed" and nothing more reaches TorBox.
8. **FallsBack.** Wait an hour on a slow torrent on TorBox. Maglev's torrent engine never starts on its own.

### Premiumize delivery and ownership

[Delivery.tla](Delivery.tla) follows one unapproved request and at most one
reapproval. Fetch can change to Ask before the first reply. The second
transfer can be new or already present. The model distinguishes two files
sharing a key from a valid listing, and direct delivery from unknown or
staged delivery. A restored cleanup resumes at the same removal decision.

| Step | Rust check | Regression |
|---|---|---|
| Sent, dropping, ask, approved | Job::apply binds ownership to the current ID and clears it on removal. DebridJobs::step_add checks the pre-create list. | premiumize_reapproval_cannot_delete_an_existing_file |
| List, failed | parse_folder rejects repeated names and embedded path components. Restored records with duplicate keys cannot start a child. | ambiguous_cloud_names_fail_the_whole_listing, premiumize_saved_duplicate_keys_cannot_share_a_finished_child |
| Finished, end | step_remove checks the destination before cleanup, including after restart. RemoveSkipped records a retained copy. | premiumize_cleanup_requires_final_delivery_even_after_restart |

StaleOwner, Duplicate and Staging violate CurrentOwner, DistinctKeys and
DeliveredFirst in six, two and four steps respectively. Weak fairness covers
local decisions with replies supplied. The model assumes a stable account and
does not verify provider writes. Rust receives no SAF publication receipt, so
a finished staged child leaves the remote copy available.

### Premiumize account changes

[Account.tla](Account.tla) extends the delivery checks with one transfer created on A,
with or without durable proof, through cleanup, cancellation, dropping or a stall.
A restart retains only the saved owner. The active key may change during account
verification or listing. Each request uses the captured key.
The model assumes that a key identifies one account throughout a request and
that a request already sent cannot be recalled.

| Action or rule | Code and regression |
| --- | --- |
| Restart, Capture, Verify | step_add records a verified customer ID with the new copy. Both removal paths read account/info again. premiumize_rotation_before_removal and premiumize_missing_proof_keeps_remote cover restart, mismatch and missing evidence. |
| ListCopy, DeleteStep | Client checks the active key before each delete. premiumize_rotation_during_removal covers replacement while awaiting a reply. |
| MatchingOwner, Settles | A delete requires the creator, a matching answer and an unchanged key. Otherwise skip removal and retain the remote record. WrongAccount.cfg omits identity verification and RotatedKey.cfg trusts a stale answer. Progress assumes each request returns. |

WrongAccount.cfg and RotatedKey.cfg break MatchingOwner in
four steps. The account check uses a fresh response for the captured key.
The two keys in the model stand for different customers. The Rust test
premiumize_same_customer_new_key_after_restart also checks a renewed key
for the same customer. premiumize_unverified_creator_never_sends_create
covers a missing customer ID and a stale account reply before creation.

The same bounded run covers a saved transfer on reconnect, polling, starting
a child and renewing a link. A saved binding can be missing. A later account
label never proves the source of an old ID. A refresh may succeed or be
refused after a replacement or disconnect.

| Action and invariant | Implementation and regression |
| --- | --- |
| Verify, Read, MatchingOwner | DebridJobs checks the saved customer against the active key before reusing IDs. premiumize_saved_ids_require_the_same_customer covers restart and renewal. ReusesId.cfg skips the check. |
| DeleteStep, FilePreserved | Client removes only a verified transfer record. Even one file reference can be shared. premiumize_shared_file_survives_cleanup covers two references. SharedFile.cfg deletes the file. |
| Publish, CurrentCache | DebridAccounts checks for replacement under the same lock as publication. DebridAccountsTest covers stale success and refusal. LateRefresh.cfg accepts a stale reply. |

Capture includes EngineHost taking a per-service revision before the transfer
snapshot. Publish covers both the bad mark and the plan in syncBadMarks.
StalePoll.cfg accepts an old poll after replacement and fails in two steps.
Reconnect represents one disconnect and sign-in with identical key text.
The Kotlin revision and Rust token instance both change. SameKey.cfg checks
only the text and accepts an old account reply in three steps. CurrentCache
requires the original session for both success and refusal. The model cannot
prove provider behavior or the effects of a request already sent.

### Pasted keys

[KeyAttempt](KeyAttempt.tla) follows one service, two submissions and one sheet.
Submit reserves the attempt in DebridModulePart before Worker runs on the IO scope.
Dismiss invalidates the sheet callback and cancels pending validation or requests
disconnect. Forget clears the captured account unless a newer connection won.
Reply covers success and refusal. DebridAccounts checks the attempt under the
AccountSession lock before publishing either answer. Render checks the sheet
generation again before changing busy state, showing feedback or reloading.
Current excludes stale writes and feedback. Settled assumes workers return and
the bridge delivers replies. LateKey accepts every reply, LateDispatch assigns
order inside the worker and LateSheet renders after dismissal. DebridAccountsTest
and scripts/test-quick-share.js exercise these cases. The model abstracts storage
errors as rejection and leaves process restart to Account.

EarlyPlan records a candidate plan inside the Rust validation call. Premiumize
returns that plan to Kotlin and only the winning attempt publishes it. A new
token session drops prior plan notes even for identical key text. Render also
models the final publication check in useDebridAccounts.reload, where successive
list reads take the place of the two sheet attempts.
Worker includes resuming after an engine restart. MaglevNativeBridge keeps
the original attempt across that wait. A stale retry would claim a new ticket
as in LateDispatch. scripts/test-engine-restart.js holds the restart open to
exercise cancellation, disconnect and a second submission.

### Startup and explicit revalidation

Handover bounds one outstanding Keystore read of A, a replacement or
disconnect, a refusal and one revalidation. Restore maps to AccountSession.handover
in DebridAccounts. It checks the saved revision and bad mark before publishing
any read result, including a failed retry. Change maps to replace or forget.
Refuse maps to DebridJobs.on_error. Submit and Edit map to the key field in
DebridAccountSheet. Validated maps to connect through nativeSetDebridToken
and DebridJobs.install_token. The validation flag belongs only to a successful
sign-in. Automatic restore cannot clear a refusal.

Aligned keeps the engine on the usable saved account. Stable keeps a pending
submission visible unchanged. Settled assumes the read and validation return.
KeyAttempt separately covers dismissal and competing submissions. OldStartup
replays A over B, BlockedKey ignores a verified re-entry, and BusyEdit lets
the field change while A is pending.

### Device sign-in ownership

[DeviceSession](device/DeviceSession.tla) follows queued and active commands for
one service across cancellation, a new attempt, and an engine restart. The
bridge captures the current attempt before dispatching a poll. Start and Cancel
reserve a new attempt before dispatch. Pasting or disconnecting also retires
the previous attempt. Kotlin serializes device JNI calls for each service and
rechecks ownership under the account lock before saving a successful reply.
The account lock stays available during the network call.

`Current` checks dispatch and serialization. A request already running may
finish after a replacement is reserved. Its return may update the native
device session before the next dispatch. The model flags an attempt to
publish a superseded result, and Publication separately checks the effects
of the winning credential save. `Settled` assumes the commands return. `QueuedPoll`,
`LateApproval`, `OverlappingCalls` and `RestartPoll` remove one guard each.
`DebridAccountsTest` drives the per-service checks with fake replies, and
`test-engine-restart.js` checks replay through the TypeScript bridge.
After a replacement starts, `StaleCallback` delivers the old timer or a
delayed poll or cancel. The sheet checks ownership before its timer dispatches.
Poll and Cancel carry their originating ID and both boundaries reject an old ID.
`LateTimer`, `AdoptPoll` and `AdoptCancel` check these cases.

[Opening](device/Opening.tla) checks a queued key submission or device start
from the first time the account sheet opened. Dispatch can start validation
only while that opening is current. Close and an account refresh that shows
an existing connection both retire the request. The counterexamples allow
dispatch after dismissal, dispatch in a later opening, or a connected response
that forgets the request without cancelling it. The sheet regressions exercise
the corresponding event handlers in test-quick-share.js and test-engine-restart.js.

[Confirmation](device/Confirmation.tla) models the Disconnect confirmation
with one retry. The request claims the confirmation before the busy render.
Only one native call may run, dismissal waits for that call, and failure
creates a new confirmation. Success refreshes the account list once.
The three counterexamples accept duplicate presses, dismissal during the
request, or a callback retained from the previous confirmation.

[Publication](device/Publication.tla) starts with a running transfer owned
by B while A waits for approval. Reply represents the native validation result.
Save represents the session's ownership check and successful or failed key
storage. Only successful storage by the current attempt may replace B's account
and plan or stop B's job. Dismiss covers closing the sheet before the next
render as well as closing it after the reply arrives.

The four failing designs publish the account early, publish the plan early,
publish after a failed save, or drop a close before the next render. This
model checks the order of effects within one service. It assumes requests
return and treats publication of the winning credentials as one step.

[CredentialPair](device/CredentialPair.tla) checks the storage step inside
Save. The sealed key and its display fields must survive a restart as a pair.
Write changes the in-memory pair. Persist is the atomic disk update, and
Ack is its acknowledgement. Only Ack permits publication to the running
engine. A negative result before or after Persist restores the old pair in
memory and attempts to write it back. A confirmed rollback restores the old
pair on disk. If the rollback is unconfirmed, the disk can contain either
complete pair. Restart uses the complete pair on disk, even if the process
stopped before Ack. It never combines one account's key with another's plan.
The rejected designs separate the two fields, publish before Ack, expose a
failed save from memory or combine a new disk record with the old session
on restart. The model assumes one atomic preferences edit and does not
model the Rust job database or an unavailable Keystore.

[RestoreOwner](device/RestoreOwner.tla) follows one B-owned transfer
after restart. A or B owns the saved key. Older installs may have saved
a different account ID in a separate write. Kotlin checks the pairing
marker before handing Rust a key and ID. Rust checks that the job belongs
to that account before dispatch. A matching job must resume. A missing
or different owner prevents dispatch and can leave the job failed.
The counterexamples dispatch immediately, trust an unpaired ID or guess
the owner. The model fixes the credential during the recovery decision.

[CreateOwner](device/CreateOwner.tla) follows one outstanding service
request. The job can be cancelled or transferred to another account.
A late response records the copy without reopening the job. An existing
copy and a missing reply both leave deletion unauthorized. Send again
waits for the in-flight worker to leave and keeps the old receipt separate
from the new account. The model ends at that handover. It does not model
provider retention or jobs the user has removed from history.

[ReceiptHistory](device/ReceiptHistory.tla) checks restart and cleanup.
Only the new creation receipt authorizes removal. An old flag could have
come from a hash lookup. Earlier copies remain visible after resending
and automatic pruning until the user explicitly forgets the job.
Cancellation preserves ambiguous legacy references. After disconnect,
Forget waits for a pending creation reply.

[ResetLive](device/ResetLive.tla) checks two live sessions during a
shared alias reset. Both must suspend before reset, even when the save
later fails. Only a successful replacement restores the target. A read
captured before the reset cannot reinstall the other service. The model
covers eligibility for new requests. It cannot recall an HTTP request
already sent or model a remote service's response.

[ResetMarks](device/ResetMarks.tla) bounds a shared Keystore reset to
the service being replaced and one other service. Both require sign-in
before the old alias can be removed. Failure to persist those marks stops
the reset. A successful replacement clears only the target service's mark.
The rejected designs rotate first, ignore a failed write or omit the
target from the marked services.

#### Device sign-in test coverage

| Rule and bound | Code under test | Regression |
|---|---|---|
| DeviceSession.Current, three attempts on one service | MaglevNativeBridge passes the attempt ID through DebridModulePart to AccountSession.capturePoll and cancelSignIn | DebridAccountsTest.oldCallbacksCannotCaptureOrCancelAReplacementSignIn and test-engine-restart.js |
| Opening.Owner, two openings and one queued action | DebridAccountSheet checks the committed opening before starting a device request or submitting a key | test-engine-restart.js and test-quick-share.js deliver callbacks after Close and after reopening |
| Confirmation.Exclusive, two presses and one retry | DebridAccountSheet claims disconnectInFlight before calling the engine | test-quick-share.js delays the reply while pressing Disconnect twice and dismissing |
| Publication.Owned, one candidate and one running transfer | poll_candidate and check_candidate return data. nativeCommitDebridAccount calls the save callback before DebridJobs installs the winning account | rejected_debrid_candidate_device_reply_leaves_the_winner_and_its_job_untouched and debrid_commit_requires_save_and_keeps_the_same_account_jobs |
| RestoreOwner.Owned and Resumed, one B-owned job and two possible account IDs | restorePair and isCurrentRestore check the credential before handTokensToEngine calls nativeRestoreDebridAccount. Rust resumes matching jobs. | aLegacyKeyAndNonemptyAccountIdNeverAuthorizeRestore, independentRewritesCannotReuseAnEarlierProof, sameOwnerDisplayRefreshPreservesPairingAndIdentityChangeInvalidatesIt, debrid_restore_cold_crash_does_not_dispatch_b_job_with_saved_a_key and debrid_restore_warm_waits_for_handover_before_polling_or_cleaning |
| ReceiptHistory.Confirmed, Visible and Pending | Job deserialization, snapshots and prune preserve ownership and visibility across restarts. | create_owner_disconnect_waits_for_reply_before_forget, create_owner_restart_only_removes_a_confirmed_copy and create_owner_resend_waits_for_the_first_reply_and_retains_its_owner |
| CreateOwner.NoForeignDelete and NoLostReply | on_added records late replies. step_remove requires a positive receipt. resend rejects a pending create and preserves earlier receipts. | create_owner_cancelled_existing_is_never_deleted, create_owner_unanswered_add_never_authorizes_delete_after_restart and create_owner_resend_waits_for_the_first_reply_and_retains_its_owner |
| ResetLive.Suspended and Settled | DebridTokenStore suspends sessions before marking the old keys. DebridAccounts serializes restore and commit. Tokens.suspend_all clears active credentials. | suspensionPrecedesResetAndFailurePreservesTheAlias and reset_suspends_every_session_and_keeps_refusals |
| ResetMarks.Covered, two services with one shared alias | KeystoreKey.obtainForSave runs the debrid beforeReset callback under the lock | resetAcknowledgesAllOldCredentialsBeforeDeletingTheAlias and missingAcknowledgementLeavesTheAliasUntouched |
| CredentialPair.Coherent, two credential generations and one restart | DebridTokenStore.saveSealed commits the key and display metadata together and restores memory on failure | DebridTokenStoreTest.failedCommitRestoresThePreviousPairAndBadMark and acknowledgedSavePersistsTheWholePairAndClearsTheBadMark |

The progress checks assume callbacks eventually return. The preference tests
use a controllable disk fixture. They cannot establish how a particular
phone handles sudden power loss or an unavailable Android Keystore.

### Premiumize cloud file identity

[Media.tla](Media.tla) checks one completed request at each of three points.
The [Premiumize API](https://www.premiumize.me/api) documents a successful
`GET /api/item/details?id=…` response with a file `id`, `name`, byte `size`
and fresh `link`. The transfer supplies the single file's ID. For a folder,
each file's ID and byte count come from the folder listing. A missing size
cannot prove a match, even for an empty file. A signed URL may change.

| Model action or rule | Code and regression |
| --- | --- |
| Read at list | `Client::premiumize_files` checks the returned ID in `premiumize::parse_item` before recording the first size. `premiumize_media_listing_checks_the_transfer_file_id` rejects a substituted ID. |
| Read at start and renew | `Client::link` supplies the selected ID and size. `DebridJobs::get_link` sends errors to `on_error` before starting or refreshing a child. The `premiumize_media_start_checks_*` and `premiumize_media_renewal_checks_*` tests exercise both calls. |
| SameMedia | UncheckedList accepts a different ID. UncheckedStart and UncheckedRenew accept a different size. Each breaks the rule in one step. |
| AcceptValid and Settled | A matching reply succeeds in `premiumize_media_matching_start_and_renewal_succeed`. Progress assumes the request returns. |

Rotate models a key replacement, a fresh installation of identical key text,
or disconnect while a request is in flight. CurrentOnly requires a stale
response to be ignored and a current one to be handled. LateMediaError
applies an obsolete error after rotation and breaks this rule in two steps.
On success get_link checks still_takes. On failure on_error and on_add_error
use with_current under the same job lock as install_token. Sign-in failures
already check the captured session under that lock. The two
premiumize_late_media_error tests cover a substituted item during renewal,
retry with the new session, and unchanged prompt and backoff state.
premiumize_late_add_error_preserves_uncertain_submission checks that an
old refusal cannot clear the record of a possibly submitted add.

The bound covers a single reply with matching metadata, a different ID,
a missing required field, a changed byte count, a busy service or a refusal.
The addError case covers errors only. handledError abstracts the existing
retry, prompt and terminal outcomes. It assumes the service
reports metadata truthfully. Cache hits use separate path and size checks
on `transfer/directdl`.

### Delayed Premiumize results

DelayedResult checks one operation across one key change. Rotate can run
during the request or between receipt and commit. It covers a different key,
a fresh installation of the same text and a disconnect. Receive and Commit
are fair. The model assumes that the request returns and that saving succeeds.

| Model | Implementation and regression |
|---|---|
| SessionOnly and CurrentHandled | DebridJobs.with_current and apply_current compare token instances under the job lock. Lookup, add preflight, cloud and file listings use that check. LateRead accepts an obsolete answer. premiumize_late_cache_answer_leaves_lookup_pending exercises a same-key installation. |
| Refresh and NoStaleDelay | get_link reconciles a restarted child even on disconnect. It commits the result, refusal count and cooldown under the lock. finish_links checks again. LateChild and LateCooldown break these rules. premiumize_child_refresh_rechecks_session_at_completion checks successful and refused refreshes and a changed file. premiumize_child_start_ignores_late_error covers start failure. |
| Removal | on_remove_error, step_remove and gave_up_waiting guard retries, skipped deletion and stall failure. LateRemoval consumes an old result. premiumize_late_removal_error_cannot_exhaust_attempts covers cleanup, cancellation, dropping and a stalled cloud transfer. |
| KeepReceipt | Confirmed writes are facts about the original transfer. on_added retains creator proof for an accepted create and checks the session before publishing metadata. A disconnected job retains its uncertain submission. step_remove and gave_up_waiting record confirmed deletes to avoid repeating them. LostReceipt and LateName separate those cases. premiumize_late_create_keeps_proof_without_publishing_metadata and premiumize_late_delete_success_is_not_repeated exercise both paths. |

The cooldown flag represents the ten-minute child retry limit. A receipt
represents retaining evidence of the write or possible write, including a
cancelled submission. It grants no authority to delete on another account.
Account checks that separate decision. The bound omits simultaneous jobs,
transport timing and host file operations.

### Premiumize dispatch and the next poll

WriteBoundary follows one operation through a wait, the commit and a poll.
For automatic cleanup Cancel represents disabling removal after completion.
CleanupAllowed maps to step_remove and the final call_if predicate in
premiumize_remove. StaleDelete sends even when the setting or session changed.
premiumize_cleanup_rechecks_settings_and_session_after_pacing covers the wait.
premiumize_disabled_cleanup_survives_restart_but_explicit_cancel_still_works
covers the saved phase and the separate explicit action.
Change replaces the key, reinstalls identical text or disconnects. Cancel
can arrive while a create waits or after an authorized stall delete was
sent. A fair return and a subsequent fair poll are assumed. The model uses
a mismatching file probe and a confirmed successful deletion. Uncertain
replies and the creator evidence are covered separately above.

| Rule | Production step and regression |
|---|---|
| Authorized | Client.add passes a reservation to call_if. After pacing, DebridJobs.begin_add checks the captured token and phase and saves sent before handing the create to transport. premiumize_paced_create_checks_session_at_dispatch checks four invalidations and a live control. EarlyCreate sends before checking again. |
| FreshPoll | EngineHost.refresh_child passes the session predicate to Downloads.refresh_url_if. The downloader checks it in dispatch_if before applying NewLink, including a mismatch. premiumize_child_refresh_rechecks_session_at_completion polls again. premiumize_obsolete_probe_cannot_poison_the_real_child checks the downloader and retained progress against a local fixture. StaleChildState leaves an error for the next poll. |
| Once | gave_up_waiting retires the matching service ID on a confirmed delete even if Cancel has taken the job. step_remove can still finish local cancellation. premiumize_cancel_during_stall_delete_consumes_receipt_once counts calls across both polls. RepeatDelete makes receipt retirement depend on Fail. |
| Progress | A current create is dispatched, a current mismatch is reported and a confirmed stall delete retires ownership. |

### Premiumize removal receipts

RemovalReceipt starts with one authorized cleanup, one saved transfer ID and
its creator. It assumes a reply eventually arrives. Settled covers processing
that answer, including an unknown result, without assuming a successful retry.

- List maps to Client.premiumize_remove. Evidence requires a targeted delete
  response before retiring the receipt. A missing list is an error. A missing
  target confirms deletion. See premiumize_only_targeted_not_found_confirms_removal.
  The list design wrongly retires the receipt after one step.
- Disconnect maps to install_token and Event::Disconnect. Reply maps to
  step_remove, Event::Removed and Job.retire_copy. Retired requires a confirmed
  answer to clear the original receipt even when the job is already cancelled.
  See premiumize_disconnect_during_delete_preserves_the_answer_on_restart.
  The phase design loses the answer after three steps.
- Replace changes either the owner or the transfer ID before Reply. Preserved
  protects the replacement under the job lock. The blind design clears it
  after three steps. See premiumize_delete_cannot_retire_a_replacement_receipt.

### Premiumize create refusals

CreateReply starts after begin_add persisted one request. Answer distinguishes
a current HTTP 200 error envelope containing rate_limit_reached, service_down
or transient_error from an uncertain outcome. Only that refusal releases sent.
Client.add preserves Retry-After. DebridJobs.step_add checks the session and
pending job under with_current and records the release and transient deadline
in one update. Due and Poll cover the next eligible advance, including a
restart from the saved job. The bound is one response and one subsequent
attempt, assuming the same active job, fair polling and successful preflight.
A lost write followed by restart retains the previous sent record. WriteBoundary
covers cancellation and session changes before dispatch.

- Retry rejects sticky. Keeping sent after a refusal prevents a safe retry.
- NoReplay rejects guess and late. Transport errors, unknown codes, conflicting
  evidence and stale sessions cannot authorize a second create.
- Backoff rejects rush and pollStart. With a ten-second Retry-After, a reply
  arriving zero, eight or twelve seconds after poll start must still get the
  full ten seconds. step_add samples the clock when handling the refusal,
  then transient uses it for both job and service deadlines. See
  premiumize_retry_after_starts_when_the_busy_answer_arrives.

Offline regressions are only_explicit_busy_create_errors_prove_no_transfer,
premiumize_explicit_busy_create_retries_only_after_saved_deadline,
premiumize_ambiguous_or_stale_busy_create_cannot_replay and
premiumize_lost_create_never_adds_again_after_restart.
