# Debrid: download a torrent through your own account

A debrid service (TorBox, AllDebrid, Real-Debrid, Offcloud, Premiumize or Debrid-Link) downloads a torrent on its own servers, then gives you a direct link, so the file arrives at full speed even when the torrent has few peers (issue #286). Debrid is optional and off by default. The account is yours: you connect it in Settings, and Maglev stays free and works the same without one. The full design is [handbook/designs/debrid.md](../../handbook/designs/debrid.md).

Eight things can go wrong, and the model checks each:

- The service doesn't have the torrent yet. Fetching it takes one of your account's active slots (TorBox free has one).
- The service can't say whether it has a torrent without adding it (AllDebrid, Offcloud, Real-Debrid). Maglev adds it to look, and must take the copy it made off again before it asks you anything. A copy that may be yours stays.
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
  [*] --> Adding: you pick AllDebrid, Offcloud or Real-Debrid on Add torrent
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
  Failed --> Adding: you tap Try again after an answer Maglev doesn't know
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
| `AskLeavesNothing` | When Maglev asks whether to fetch it there, nothing Maglev can prove it added only to look is still on your account. A copy it can't prove stays, and the question says the service has it. |
| `DirectWithoutCopy` | A Premiumize cache hit sends no create and consumes no transfer. |
| `ExistingSurvives` | A transfer present before create stays on the account. |
| `OnlyTheGap` ([AbsentBefore.tla](AbsentBefore.tla)) | On AllDebrid and Offcloud, Maglev can remove another app's copy only if that app added it between Maglev's list and Maglev's create. |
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
| `Debrid.cfg` | Look before adding where the service can, ask before using a slot, save "add sent" before sending, stop on a bad token, refresh links in place, remove from the service only after the file is done, forget the token on Disconnect. | All rules hold in all 19,600 reachable states. |
| `AutoSlot.cfg` | A torrent the service doesn't have starts downloading there without asking. | `NoSlotWithoutTap` breaks in 3 steps: you connect, add a torrent the service doesn't have, and it takes your only free slot. |
| `AsksWithCopy.cfg` | AllDebrid, Offcloud or Real-Debrid adds the torrent to look, then asks whether to fetch it there, with the copy still on the account. | `AskLeavesNothing` breaks in 3 steps. Tap "Download with Maglev" and AllDebrid keeps fetching a torrent you said no to. |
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
| `YouConnect` | Kotlin `DebridAccounts.connectPoll` or `saveKey` calls `nativeCommitDebridAccount`, which saves the key through `DebridTokenStore.save` and then installs it with `DebridJobs::commit_account`: a job of the same account on `signIn` goes back to `checking` or `adding` in the same locked call. JS never receives the key. |
| `YouDisconnect` | `DebridAccounts.disconnect` deletes the stored key, then calls `nativeSetDebridToken` with an empty key; `DebridJobs::forget_account` forgets the key and cancels that service's jobs in one locked call, and records `still_on_service` for a job that holds a copy (or an add that was sent). Unfinished files stay as ordinary link downloads; `debrid_accounts` reports how many (`unfinished`) so the app can ask before it disconnects, and such a job is not pruned while a file is unfinished. |
| `ServiceRevokes`, `AndroidKillsMaglev` | The service and Android do these. No Maglev code runs. |
| the "bad token" branch of `Call` | `DebridJobs::on_error`: the key is forgotten, every job of the service (including one waiting on a question) moves to `signIn` (one that is removing its copy just ends), unless the call used a key that has been replaced since, and a job that finds no key at all (lost, or one that could not be opened) takes the same step from the poller (`DebridJobs::advance`) after a short start-up grace. Then `debrid_accounts` tells Kotlin to save the bad mark (`DebridAccounts.syncBadMarks`). |
| `MaglevStarts` | `EngineHost.startEngine` (app and headless) calls `nativeInit`, which runs `DebridJobs::load` (a `downloading` job becomes `ready`; its child download is in `needs_link` from `SecretsLost`), then `DebridAccounts.handTokensToEngine`, which calls `nativeRestoreDebridAccount` (`DebridJobs::restore_account`). A key marked bad is not handed over. A key saved with no record of its account is checked first (`SavedKeyCheck`, see [SavedKey](#a-key-saved-without-its-account)). |
| `YouAddViaDebrid` | `nativeAddDebridTorrent` calls `DebridJobs::add`. |
| `YouAddWithMaglev` | `maglevEngine.addTorrent`, as today. |
| `LookupAnswers` | `DebridJobs::on_lookup` after `Client::look` (TorBox `checkcached`, Premiumize `cache/check`). |
| `Add` | `Client::add` reads the account's list or fetches a token first and waits for its turn. As the create leaves, `DebridJobs::begin_add` checks the job, account and session again and saves `sent` (the add does not go out when the save fails); `DebridJobs::on_added` saves the service's id and whether the add's own answer says the copy is Maglev's (TorBox `DUPLICATE_ITEM`, and an AllDebrid or Offcloud torrent the list already held or whose list had become old, are not; see [AbsentBefore](#whose-copy-is-it)). In the model they are one action: the request goes out between them, outside the lock. |
| `AddRefused` | `DebridJobs::on_add_error` clears `sent` only for an answer that proves nothing was added, then `DebridJobs::on_error` (`Refused`); an unreadable or lost reply keeps `sent`. `DebridJobs::step_add` applies `AddNotCached` for TorBox's `DOWNLOAD_NOT_CACHED`. |
| `PremiumizeResume` | `step_add` reuses an ID or hash magnet through `on_found`. An unanswered create stops through `on_error`. |
| `PremiumizeIncomplete` | `premiumize_ids` rejects an incomplete snapshot before create. An incomplete listing from `premiumize_files` stops the job before any child starts. |
| `LookUpCopy` | `DebridJobs::on_found` after `Client::find_copy` (TorBox `mylist`, AllDebrid `magnet/status`, Real-Debrid `torrents`, Offcloud `cloud/history`). After a create with no answer it waits a minute first; the end of that minute is saved with `sent`. A listed row that can't be read leaves the question open. Except on Premiumize, a first by-hash lookup also runs before the first add. A hash match can resume the transfer. Only a confirmed creation receipt for that same ID permits cleanup. |
| `YouApprove`, `YouTryAgain` | `nativeDebridJobAction` with `fetch` or `retry` calls `DebridJobs::approve`, `DebridJobs::retry`. |
| `CloudFinishes`, `CloudFails` | The poller: `DebridJobs::step_cloud` calls `on_cloud_ready` or `on_error`. |
| `GetLink` | `DebridJobs::step_links`: starts a child link download marked secret (`Downloads::add` with `secret_link`), or calls `Downloads::refresh_url` on the one it has; `finish_links` moves the job to `downloading`. Wi-Fi only and VPN only hold the file downloads. A file that waits for a fresh link asks for none while they do (WaitingLink). A child that ended in an error is handled here too: a dead link (404, 410, ...) is sent to `needs_link` by `Downloads::expire_link` and takes a fresh link through `refresh_url`, so the bytes already on disk are kept (same file, same size and validator rules); three dead links in a row stop the job; a network error gets one retry. |
| `BytesArrive`, `Finishes`, `LinkStops` | The existing link downloader, `http_dl/driver.rs`. `DebridJobs::step_children` reads the children: all finished moves the job on, one in `needs_link` moves it to `ready`. |
| `RemoveCopy` | `DebridJobs::step_remove` after `Client::remove` (TorBox `controltorrent` delete, AllDebrid `magnet/delete`), skipping protected Premiumize references and unanswered requests for all services. A pending add with only `sent` recorded takes RemoveSkipped without a lookup or deletion. A copy Maglev did not add is never removed. A removal that fails for another reason is retried; a copy taken only to look never reaches the question until it is verified gone. |
| `TimePasses` | Only in the rejected design. |
| `YouUseMaglevInstead` | `nativeDebridToTorrent` calls `DebridJobs::hand_to_torrent`. The engine takes its own locks to add the torrent, so the store's lock is not held across that call (holding it deadlocked against the snapshot): the job is marked busy, so the poller does not step it; the phase is checked under the lock, the torrent is added, and under the lock again the job goes to `cancelling`. If a tap moved the job meanwhile, it is cancelled instead. With the poller held off, no step of the job can download in between, so the model's single step stays a faithful summary. |
| `YouCancel` | `nativeDebridJobAction` with `cancel` calls `DebridJobs::cancel`. |
| `Over` | No code. |

### Premiumize and the lookup model

A cache hit uses the existing ready-copy path (`CopyFound`). Its reference is the hash-only magnet.
`GetLink` calls `transfer/directdl` and matches the selected path and size again on refresh. That answer lists every
file, so its unused links are held in memory for ten minutes, for the same sign-in and torrent. Each starts one
download (`premiumize_first_links_come_from_the_list_already_read`).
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

### More files from a retained transfer

`selection/MoreFiles.cfg` starts with one of three files already running or
finished. The retention setting can change at any step. The current account
can be unknown, verified as the owner or verified as different. Restart
forgets that verification. A
choice is one atomic save. A failed save leaves the old record intact.
`selection/Replace.cfg` rejects replacing that first choice in one step.
`Discard.cfg` loses a finished child on cancellation in two steps.
`Delete.cfg` removes the remote copy when the setting changes after the
choice, in four steps. Both designs must fail.

| Action or rule | Implementation and local regression in debrid/jobs.rs |
| --- | --- |
| Choose, Preserve, KeepCopy | `choose_files` and `Event::MoreFiles` add exact keys to the saved selection. `more_files_refuses_invalid_and_unavailable_choices`, `more_files_rolls_back_a_failed_save` and `more_files_rejects_incomplete_lists_and_competing_jobs` cover rejected submissions. |
| Link, OnlyNew | `step_links` skips running and finished children. `more_files_after_restart_keeps_first_child_and_tree` checks both file paths, the existing child ID and the one new start. |
| Restart, Resume, Finish, Complete | `Loaded`, `LinkGot` and `ChildrenFinished` reuse the stored file and child lists. `more_files_partial_retained_and_cleaned_jobs_are_distinct` checks availability against the current policy and saved ID. |
| Change, OnlyNew | `set_settings`, `commit_account`, `restore_account`, `same_account`, `note_account_for` and `step_links` gate the picker and link requests on verified ownership. See `more_files_requires_current_verified_identity_after_restart`, `more_files_pasted_key_is_bound_only_when_installed` and `more_files_in_flight_restart_with_other_account_starts_nothing`. |
| Stop, KeepCopy | `cancel` keeps finished children, removes unfinished children and skips remote removal for continuations. `ChildrenFinished` leaves their copy alone even if the setting changed. See `more_files_cancel_keeps_only_completed_children` and `more_files_never_cleans_after_policy_change`. |
| Copy | A completed child can reach SAF before or after a restart. A failed copy or missing grant leaves it staged. `debrid_tree_snapshot_survives_record_reload` checks the saved directory and sorting. `DebridDestinationTest` checks staged siblings, older records and the provider's actual root. `EngineHost.copyOneDownload` passes the path to `copyNewFileIntoTree` and `openDownloadFolder` uses the recorded tree. |
| Pause, Retry, Settles | `on_error`, `TryAgain`, `Connected` and `step_remove` stop on expiry, resume link requests after a limit or sign-in, and skip remote deletion on cancellation. See `more_files_preserves_running_and_stops_on_expiry` and `more_files_retry_and_reconnect_keep_the_saved_id`. |

The small model tracks file identities. Each held file is complete and a
copy records its identity once. The model abstracts the successful copy and
receipt as one step. The Android implementation checks the pending document
before retrying. `mixed_listing_has_one_root_even_when_some_paths_already_include_it`
and `offcloud_tree_separates_encoded_names_from_real_directories` cover layout
and parsing outside TLC. It assumes a stable list
and eventual link progress or a reported stop. It does not verify provider
availability, path normalization or the timing of Android callbacks. The
parent model covers the original add, download and cleanup lifecycle.
Run `node scripts/test-transfer-filters.js` for the picker and mock engine.

`selection/Restricted.cfg` adds the TorBox plan. On Free no app may fetch a file, the plan can change at any time, and
a restart forgets it. `GuessPlan.cfg` reopens a finished job on what Maglev remembers of the plan, and must fail.
`PlanFirst.cfg` reads the plan before it looks at which files are here, fails a job that needs nothing more after a
restart, and must fail.

| Action or rule | Implementation and local regression in debrid/jobs.rs |
| --- | --- |
| Choose, KeepsDone | `pick_files` reads the plan again before `choose_files` reopens a finished job, and refuses with `DEBRID_PLAN_NO_APPS`. An unknown plan that can't be read refuses with the service's own error. See `more_files_on_a_free_plan_is_refused_and_the_job_stays_done` and `more_files_waits_for_an_answer_when_the_plan_is_unknown`. The model lets every read succeed. With a plan already known, a read that gets no answer keeps it, so a plan that ended meanwhile is only found by the next link. |
| Advance, Finish, FailedMissing, AllHereEnds | `advance` moves a ready job on when `all_linked` says every chosen file runs or is finished, before it looks at a wait, a key, the account or the plan. See `a_job_whose_files_are_all_here_ends_done_on_a_free_plan_or_without_a_key`. |

A restricted source (a private tracker, see `specs/private-discovery`) behaves like a Free plan that never changes:
`pick_files` refuses it before the plan read, and `advance` fails the job only when a chosen file still needs a link. See
`a_restricted_kept_transfer_refuses_more_files_before_any_request` and
`a_restricted_kept_transfer_ends_done_only_when_its_files_need_no_link`.

### Batch ownership and destination

Batch models one original owner A, two children, two trees and two possible
provider names. Change includes key replacement, loss of permission and a new
default. Restart forgets the verified identity but preserves the binding.
Remove maps to step_remove and stalled cleanup. Owner requires a matching
verified key, an owned copy and no retained selection. Bind serializes the
first resolution in DebridDestination and saves the actual root before copy.
Copy maps to copyOneDownload and its pending document recovery. Together
requires both receipts to use the saved tree and root. Progress assumes
successful provider calls with a lasting grant and fair copy scheduling.
Unchecked, DefaultTree and GuessRoot reject cross-account removal, switching
defaults and resolving the requested root again. The model abstracts file IO
and assumes successful persistence. DebridDestinationTest and the jobs tests
exercise the corresponding decisions.

| Batch rule | Regression |
|---|---|
| Owner, Remove | `cancellation_preserves_unverified_and_other_accounts` covers Failed to Cancelling and replacement without an identity. `stalled_cleanup_requires_verified_owner` covers the other removal call. `torbox_cached_torrent_goes_all_the_way_and_removes_its_copy` checks verified cleanup. |
| Bind, Change, Restart | `restartAndChangedDefaultKeepTheOriginalTreeAndRenamedRoot` and `migrateAnOlderReceiptWithoutCreatingTheRequestedName` check the tree used for status and copying. |
| Copy, Together | `bindBeforeCopyAndNeverRecreateAMissingDirectory` checks failed saves and retry with a missing root. `cannotAdoptAnotherDirectoryOrLoseTheBindingOnRetry` checks the document identity. |
| Before Copy | `final_names_and_directory_prefixes_must_be_distinct` checks final HTTP names and both orders of a file/directory conflict outside TLC. |

### Identity and nested batch directories

Identity starts with a restored key and no verified identity. Verify maps to
advance and note_account_for. Create maps to begin_add under the token lock.
Lookup maps to CopyFound with the original ID, another ID or no copy.
Owned limits deletion authority to the original ID. Start, Replace and Reply
map to Kotlin account reads, key installation and conditional cache writes,
including rejected-key marks. Cold, Replaced and LateKey break Verified,
Owned and Current. Progress assumes eventual account verification and replies.
The bound is one transfer, two successive keys and one outstanding read.

[Cleanup](selection/Cleanup.tla) starts after a restart with one finished
job, a restored key and no account cache. Ask and Reply map to advance and
note_account_for. Change replaces the key or disconnects during verification
or pacing. Keep disables automatic removal. Finish maps to the initial
step_remove check. Dispatch maps to Client.call_if after the rate limiter.
The job checks the current phase, policy, creation proof, transfer, owner
and key again before transport. Refused models one authentication retry
through oc_call_if or rd_if. Both attempts use the same live check.
Revocation stops unsent attempts. An already dispatched request may finish.

Owned protects existing and unproven copies. EarlyDelete and RetryDelete
violate Owned after five and six steps. NoLostCleanup rejects skipping
an eligible job just because the cache is cold (SkipCold, one step).
See paced_cleanup_rechecks_policy_and_connection_before_send and
provider_retries_recheck_removal_after_authentication. Stall cleanup also
uses removal_token. Real-Debrid rollback after a failed pick checks the
pending add instead (refused_pick_after_disconnect_cannot_delete).
These two paths are outside the finished-job model.

Progress assumes a key, eventual service replies and fair polling. The
startup grace and failure delays are tested separately. See
default_cleanup_recovers_owner_after_restart_and_retries,
cold_cleanup_without_a_key_eventually_reports_the_kept_copy,
cold_cleanup_rejects_replacement_and_changed_setting and
cold_cleanup_cannot_infer_missing_creation_or_owner.

Batch starts after admission to the card. Bind resolves both the root and
one nested directory, each with two possible names. Admitted checks that
Settings changes before the first child cannot move the batch. Together
checks both levels after restart. LateTree and Nested reject resolving the
default at completion and recreating a provider-renamed child. The same
directory rule repeats for deeper paths. Provider availability is assumed
only for progress, and missing grants leave the source staged.

Replace can also disconnect before the next key. Progress then assumes
reconnection. Reply covers both the Kotlin session revision and the Rust token
check under the job lock. See `disconnect_discards_in_flight_key_refusals`,
`DebridAccountsTest`, `cold_cleanup_checks_identity_before_first_send` and
`reauth_only_preserves_ownership_of_the_exact_transfer`. The batch checks
map to `DebridDestinationTest` and the two admission paths checked by
`scripts/test-transfer-filters.js`. TorBox listing validation and unique
remote IDs are input checks before selection.

### Recovery after an interrupted add or an expired listing

Recovery bounds the remote transfer to a confirmed creation or a hash match
and one replacement. One finished child may still need its staged copy.
The actions model independent decisions on these records. Delivered assumes
access returns and a fair retry succeeds. Provider answers, account identity
and directory resolution are inputs covered separately by Identity and Batch.

| Rule and rejected design | Production and regression |
|---|---|
| Answer, Cancel, Confirmed, GuessOwner | Only Added with creation evidence grants cleanup. CopyFound cannot infer it from sent. step_remove skips ambiguous removals. See recovery_ambiguous_add_cannot_authorize_delete and recovery_legacy_inferred_ownership_cannot_survive_reload. |
| Replace, Relist, Request, CurrentFile, ReuseFiles | CopyFound invalidates the old listing, step_links refreshes before get_link. See recovery_replacement_invalidates_file_ids and recovery_missing_pick_never_defaults_to_unrelated_single_file. |
| Fallback, Kept, WholeTorrent | debridActions and hand_over refuse a whole torrent over earlier children or an additional selection. See recovery_no_whole_torrent_fallback_after_expiry and test-transfer-filters. |
| Prune, Retry, Bound, DetachBatch | release_debrid_children preserves a storage-only batch reference. EngineHost resolves it independently of refresh eligibility. See debrid_tree_snapshot_survives_record_reload and test-transfer-filters. |

The original Debrid model assumes an add that lost its response created
the only remote copy. Recovery controls removal when that assumption fails.

Before Answer, creation by comparing service IDs requires a complete inventory.
TorBox lookup_page skips file details only for a different known hash and
counts all rows for pagination. AllDebrid inventory keeps every ID even when
a different hash has unreadable status. Offcloud history_match can return
a positive match among malformed siblings. Missing IDs still prevent a
negative lookup or an upload based on incomplete history. See
unrelated_inventory_details_do_not_block_lookup_or_hide_an_existing_id and
inventory_tolerance_never_hides_an_ambiguous_target.
Before Relist, the returned transfer ID must match the request. See
recovery_incomplete_inventory_cannot_establish_creation and
recovery_status_must_belong_to_requested_transfer. These checks assume the
service reports accurate identities and a complete account listing. TLC
does not model concurrent changes by other clients on the same account.

### Initial picks against a changed listing

`selection/InitialPick.tla` bounds the add screen to two paths and the provider
to one listing with up to two keys, including a shared basename without
its folder. One restart is optional. Empty picks represent an absent
add-screen list. The model assumes successful link creation with fair scheduling.

- `ListFiles` maps to `set_files` and `keys_for_picks`. Only a complete one-to-one match
  resolves the initial picks. An unrequested singleton can start automatically
  only if the user supplied no selection.
- `Auto`, `Wanted` and `Choose` map to `needs_choice`, `wanted_files`, the
  snapshot and `choose_files`. `Restart` preserves the stored selection.
- `Start` maps to `step_links`. `Authorized` rejects the `DefaultPick` design
  that starts B when A disappears. `Progress` requires a resolved selection
  to start without assuming the user will answer a new prompt.

`initial_missing_pick_requires_confirmation_even_after_restart` checks no link
or child before confirmation and exactly one request afterward.

`CollapsePick` breaks `Authorized` when two input paths match one provider key.
`initial_picks_cannot_share_a_provider_key` covers two suffix matches and an
exact match competing with a suffix. Either collision requires confirmation.

### Layout across Send again

`selection/Layout.tla` starts with one child under a named or common root.
`Resend` maps to `DebridJobs::resend` preserving the root while dropping remote
file IDs. `Reload` restores the job from disk. `Relist` maps to `set_files` and
`child_folder` when a replacement suggests a new name or a shorter common path.
`SameRoot` keeps the second child under the original root. `ForgetRoot` breaks
it. `Continues` assumes resend and a successful compatible listing, with at
most one restart. The regression is
`resend_keeps_batch_root_after_restart_and_shorter_listing`. Android directory
receipts remain covered separately by Batch.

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
DebridAccountSheet. Validated maps to connect through nativeCommitDebridAccount
and DebridJobs.commit_account. The validation flag belongs only to a successful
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

#### A key saved without its account

[SavedKey](device/SavedKey.tla) follows one key that a released version saved
with no record of its account. Unproven maps to DebridTokenStore.unprovenKey:
a key, no proof and no bad mark. Ask is SavedKeyCheck.run, which asks through
nativeDebridCheckKey, the call a pasted key uses. Publish runs under the
account's session lock. An accepted key goes through nativeCommitDebridAccount,
whose save callback is DebridTokenStore.proveKey: key, account text and proof in
one write, with the account ID from the service. The same check runs after a
refresh whose answer names a different account than the saved one. A proof that
doesn't match its key or text is a torn pair and asks for a sign-in, as in
RestoreOwner.

Until the answer, `nativeHoldDebridAccount` holds the jobs in Rust, so the
start-up grace can't end in "signed you out". Being offline or a busy service is
no answer: the check repeats after 30 seconds, then less often, up to 5 minutes
apart. trustSavedText hands over the ID in the saved text, which may come from
an earlier sign-in. askAtOnce is what a missing proof did before this check: it
signs every existing user out. offlineIsRefusal and graceRunsOut ask for a
sign-in nobody needs. lateAnswer overwrites a key you just changed. The model
assumes one key text names one account and that you change the account at most
once during the check. Settles assumes the phone comes online, the service
answers, and you act on an answer that needs you.

A service can answer without settling it: AllDebrid wants an email confirmed or
doesn't allow this network, Offcloud wants the IP address registered, or the
answer can't be used. `said` is `SavedKeyCheck.problem`, which the accounts list
reports as `check_error`. The key stays and the screens say what the service
said. YouAct is "Check again", and MaySignIn is "Sign in again" on the account
sheet. disconnectOnly treated such an answer like being offline: the sheet had
only Disconnect. unclearIsRefusal reads it as a refusal, which is what a firewall
or captcha page with status 401 or 403 used to be. Such a page is not JSON, so
`HttpReply::not_json` now makes it "isn't answering" on every service. Offcloud's
403 with JSON that does not name the key is an answer that can't be used.

The model has no clock. After such an answer the next automatic check waits 5
minutes, then twice as long after each further one, up to 6 hours. It waits 6
hours at once when the service asked for a confirmation, because each try may
send you another email. DebridTokenStore.saveCheck keeps the answer, its time and
how many came in a row with a proof of the key, so a restart goes on with the
same wait (SavedKeyCheckTest.anAnswerIsRememberedAcrossARestart and
everyAnswerThatSettlesNothingDoublesTheWaitUpToSixHours). Opening Maglev and "Check
again" ask at once.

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
| SavedKey, one key and one user action | DebridTokenStore.unprovenKey, proveKey and refuseUnproven; SavedKeyCheck.check and CheckPacer; DebridJobs::hold_account; the accounts list reports `checking` | SavedKeyCheckTest (anAnswerTheUserCanActOnIsToldApartFromBeingOffline for `said`), a_page_in_the_services_place_says_nothing_about_the_key, the account sheet checks in scripts/test-quick-share.js for WayOn, DebridTokenStoreTest.aKeySavedWithoutAProofWaitsForTheServiceToNameItsAccount, onlyAKeyWithNoProofAndNoRefusalIsChecked, aLateAnswerAboutAnOldKeyCannotTouchTheKeyThatReplacedIt and anInterruptedProofLeavesTheOldKeyToCheckAgain; a_saved_key_being_checked_holds_its_jobs, a_hold_ends_with_a_refusal_a_disconnect_or_a_sign_in and a_tap_while_the_account_is_checked_does_not_say_signed_out |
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
use with_current under the same job lock as install. Sign-in failures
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
| Removal | on_remove_error, step_remove and gave_up_waiting guard retries, skipped deletion and stall failure. LateRemoval consumes an old result. premiumize_late_removal_error_cannot_exhaust_attempts covers cleanup, cancellation, dropping and a stalled cloud transfer. Pages from something in between have their own, longer count (a_removal_answered_only_by_pages_ends_with_the_copy_recorded). |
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

### Creates on every service

CreateDispatch follows one create from the reads before it to its answer, on all
five services. The user can cancel, disconnect or change the account at any
point. Only one repeat is possible: a create refused for its key, sent again
with a new Real-Debrid token or with Offcloud's query form of the key. The
model assumes that a refused key made nothing and that every request returns or
times out. If Android closes Maglev between the refusal and the repeat, `sent`
stays and the next start looks the torrent up. That is safe, so it is left out.

| Rule or action | Code and regression |
|---|---|
| ReadsDone | `Client::add`: the plan, AllDebrid and Offcloud lists, the Real-Debrid token. The `current` check (`DebridJobs::is_adding`) guards them. |
| Dispatch and NoStaleCreate | `Client::call_if` runs `reserve` after pacing. `DebridJobs::begin_add` checks the job, account and session and saves `sent` in one locked step. non_premiumize_create_rechecks_session_and_phase_after_preflight_and_pacing covers four services and premiumize_paced_create_checks_session_at_dispatch covers the fifth. The reserveFirst design saved `sent` before the reads and sent without checking again. |
| KeyRefused | `Client::rd_send` and `Client::oc_call_if` run `reserve` again before the repeat. blindRetry skips that check. |
| HonestRecord | `DebridJobs::forget_unsent_add` clears `sent` when the repeat never left. keepReservation leaves a warning about a transfer that does not exist. a_refused_key_retry_rechecks_the_create_and_forgets_its_reservation covers both. |

Two checks sit next to this model. `reserve` reads "If the service doesn't have
it" again, so a create that needed "Fetch it there" does not leave after the
setting changes (turning_off_fetch_it_there_stops_a_create_that_is_still_waiting).
Real-Debrid's file pick starts a copy, so `Client::select_all` checks the job
just before it leaves
(realdebrid_picks_no_files_for_a_job_that_ended_while_its_status_was_read).

LostCreate covers a create with no answer on a service that lists transfers by
hash. WaitOver is `LOST_ADD_WAIT_MS` in `DebridJobs::step_add`. Look is
`Client::find_copy`. rush looks at once, reads "not there" while the service
still makes the copy, and adds a second one. skipRow treats a row it can't read
as proof of absence. savedLate saved the end of the wait only when the request
ended, so a restart during the request lost it. clearedBySignIn dropped it when
you signed in again. clearedByRemove dropped it when you removed the row and
added the torrent again; `DebridJobs::forget` now keeps it as a `LostAdd` until
the minute is over. `DebridJobs::begin_add` now saves it in the same write as
`sent`, and Transfers says when Maglev will look. Restart is `DebridJobs::load`
and NewSession is `DebridJobs::commit_account`. See
an_unanswered_create_gets_a_minute_to_appear_before_the_lookup,
a_restart_or_a_new_session_keeps_the_minute_after_a_create,
adding_the_torrent_again_waits_for_the_create_the_same_account_lost,
a_removed_row_keeps_the_minute_of_its_lost_create,
a_clock_set_back_cannot_stretch_the_minute,
the_row_says_when_a_lost_create_is_checked_and_what_a_cancel_waits_for and
realdebrid_an_unreadable_row_cannot_prove_a_lost_add_absent. The model assumes an
accepted create is listed within that minute. None of these services offers a
create that can be repeated safely, so no client can prove it.

RefusedCreate covers a create the service answers in a way Maglev doesn't know, each
time. Create is `DebridJobs::on_add_error`, which saves the answer in `Job::odd_adds`.
Look is `Event::CopyFound`. After the third such answer with no copy on the account the
job fails with the service's own code. forgetsOnLookup cleared the count at every
lookup, so the create went out once a minute for good. memory loses it on a restart. A
new sign-in, Try again and a copy start the count again. An answer that never came
isn't counted: the service is away, and the job waits for it. An answer that says the
torrent is already there, or already in TorBox's queue, starts the count again. The
torrent can be missing from the list until a slot frees, so the job keeps looking.
countsQueued counted those answers and gave up on a torrent the service then fetched.
known is `Job::there_answers` above 0, set by `DebridJobs::waits_in_queue` and cleared
only by `Job::got_copy`. While it is set, a full account, a used allowance or an unknown
answer means wait. forgetsThere dropped it at the lookup, so the next such answer ended a
job whose torrent TorBox still fetched. Remove is `Event::Cancel` or `Event::UseMaglev`,
and warned is `still_on_service`. forgetsThere lost that warning too. The model has no
clock: the code waits 1, 2, 4, 8 and then 15 minutes between those creates
(`queue_wait_ms`), see a_queued_torrent_is_asked_about_at_a_growing_wait. Hold is
`DebridJobs::step_add` when `Client::uncached_reask_turn` says no: TorBox counts creates by
the hour, so the job only reads the list again after 15 minutes. See
torrents_torbox_already_has_leave_the_hours_turns_to_new_ones.
When it is not set, a full account and a used download allowance are definite answers
(`DebridError::refuses_add`): nothing was added, and the job stops on `limit` at once.
resendsQuota looked the copy up after a used allowance and sent the create again every
minute. TryAgain is `Event::TryAgain` on a job that failed with `DEBRID_UNKNOWN`. The service can
have the torrent after all, so the job looks it up by hash before it sends anything.
A job that knows its copy's id asks for that first (`Client::known_copy`), since a list
can miss it. sendsAgain skipped that lookup. Premiumize can't look a torrent up, so there the job
stays failed and the app offers no Try again. See
a_create_refused_with_an_unknown_code_ends_after_three_tries,
an_unknown_answer_is_counted_until_there_is_a_copy,
a_torrent_the_service_already_has_is_never_given_up,
a_queued_torrent_survives_a_full_account_and_unknown_answers,
a_torrent_the_service_has_is_remembered_until_there_is_a_copy,
a_create_refused_for_a_used_allowance_stops_at_once,
try_again_after_an_unknown_answer_looks_the_copy_up_first and
try_again_asks_about_the_copy_it_knows_before_it_looks_by_hash.

WaitingLink covers a file that waits for a fresh link it can't use yet. Ask is
`DebridJobs::step_links`, which reads the network rule (`Host::network_blocked`) before
any call to the service. Give is `Host::refresh_child`. asksFirst asked for the link and
only then met the rule. noPause dropped the wait after a link that couldn't be used, so
the poller asked again five seconds later. The minute is `LOCAL_LINK_WAIT_MS`. Maglev can
read the rule, but not whether the file server answers, so while only the server is away
it still asks for one link a minute. See
a_held_file_asks_for_no_link_until_the_rule_lifts and
a_link_that_cannot_be_used_is_not_asked_for_again_at_once.

#### Whose copy is it

[AbsentBefore](AbsentBefore.tla) covers AllDebrid and Offcloud, which return an ID without saying
whether the add made that copy. ReadList is the list `Client::add` reads before the
create. Record is the `AddOutcome` it returns: `Added` permits removal and is saved
as `creation_confirmed`; `Existing` never does. `made_by_this_add` asks for a
complete list without the torrent, asked for at most `LISTING_FRESH_MS` (three
seconds) before the create left, and only the create's own answer counts. The age
counts from when the list request left, so a slow reply makes a list old. An
Offcloud answer whose `createdOn` is over a minute older than the add is a copy
that was already there, whatever the list showed. Clean is
`DebridJobs::step_remove`, which also checks that the account and session are the
same.

Another app can still add the torrent between that list and the create.
AbsentBefore-gap shows this one accepted case. OnlyTheGap is the rule that holds:
nothing else leads to removing another app's copy. partialList trusts a list that
failed or had an unreadable row, lookedUp trusts an ID found after a create with
no answer, and oldList trusts a list read before a long wait for a turn or whose
reply took long to arrive. Ownership
flags saved by released versions have no such receipt and permit nothing. See
a_copy_missing_just_before_the_add_is_removed_afterwards,
a_copy_without_that_proof_is_never_removed,
a_list_that_got_old_before_the_create_proves_nothing,
a_list_that_was_slow_to_arrive_proves_nothing,
offcloud_does_not_claim_a_request_that_is_older_than_the_add,
alldebrid_look_only_copy_is_deleted_before_asking and
offcloud_look_only_copy_is_deleted_before_asking. The model assumes the service's
list is complete when every row can be read. CreationReceiptInventory covers
Premiumize, whose list has no hash; Maglev never removes those by itself.

ReturnAccount covers Premiumize, which has no lookup by hash. A job sent on one
account is stopped by a sign-in to another. The user returns to the first
account and taps Send again. Add is `DebridJobs::reuse_earlier_transfer`: a kept
ID is used again, and a create with no answer stops the job. SendAgainAfterGone
is `DebridJobs::resend`, which drops the receipt once the account's own list says
the transfer is gone (`Job.transfer_gone`, set by `on_status_error`).
SendAgainAfterLinkGone is the same call after only a file is gone, whether its
link was refused or a listed transfer's file or folder is missing
(`Status::FilesGone`): the receipt stays on show, marked `spent`, and a new
transfer starts. A job that was sent once and never sent again has no receipt,
so this call writes one. forget creates a second transfer. keepGone returns to the
missing transfer forever. dropOnLink hides what is left on the account, and so
does fileIsGone, which reads a missing file as a missing transfer. onlyOld marks
only a receipt that is already there, so the first Send again hides it. See
premiumize_returning_to_an_account_never_creates_a_second_transfer,
a_listed_transfer_without_its_files_stays_on_show_after_send_again,
the_first_send_again_after_a_missing_file_records_what_is_left and
send_again_after_a_refused_link_still_shows_what_is_left_on_the_account.

### Removal receipts

RemovalReceipt covers all five services. It starts with one authorized cleanup, one saved transfer ID and
its creator. It assumes a reply eventually arrives. Settled covers processing
that answer, including an unknown result, without assuming a successful retry.

- List maps to Client.premiumize_remove. Evidence requires a targeted delete
  response before retiring the receipt. A missing list is an error. A missing
  target confirms deletion. See premiumize_only_targeted_not_found_confirms_removal.
  The list design wrongly retires the receipt after one step.
- Disconnect maps to forget_account and Event::Disconnect. Reply maps to
  step_remove, Event::Removed and Job.retire_copy. Retired requires a confirmed
  answer to clear the original receipt even when the job is already cancelled.
  See premiumize_disconnect_during_delete_preserves_the_answer_on_restart and
  non_premiumize_late_delete_retires_only_the_matching_saved_receipt.
  The phase design loses the answer after three steps.
- Replace changes either the owner or the transfer ID before Reply. Preserved
  protects the replacement under the job lock. The blind design clears it
  after three steps. See premiumize_delete_cannot_retire_a_replacement_receipt.
- SendAgain maps to `DebridJobs::resend` after a sign-in to another account. The
  receipt moves to the job's history while the delete is on the wire.
  `DebridJobs::settle_receipt`, shared by step_remove and gave_up_waiting, finds it
  there by transfer ID and account. KeptRetired rejects activeOnly, which warned
  about the deleted copy forever. NewJobUntouched rejects failNewJob, where the
  old stall failed the new job. See
  a_late_delete_settles_the_receipt_that_send_again_kept.

The account's `still_on_service` number counts each known copy once, including
receipts kept by Send again. It is a sum over saved receipts, so it needs no
model. See account_counts_include_retained_receipts_without_exposing_account_identity
and account_counts_name_each_known_copy_once.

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


## Debrid-Link

[DebridLink.tla](DebridLink.tla) checks explicit selection for magnets and
.torrent files, an authenticated account for active jobs, approval before a
new seedbox transfer, ready files before downloading, and retention of any
remote copy on cancel, finish, or disconnect. The setting for automatic
removal can change at any time and never grants deletion authority.

| Model action | Code path |
|---|---|
| Connect | The existing credential transaction validates the pasted API key against Debrid-Link's authenticated account response before committing it. |
| Select, List, Approve, Create | The existing Add torrent picker and uncached preference choose Debrid-Link, and the job checks the account's transfers before an approved create. |
| Poll, Download | The job polls the transfer by ID and passes selected files to the existing private link downloader. |
| Finish, Cancel, Disconnect | Debrid-Link grants no creation receipt for deletion. The job ends locally and existing copies stay on Debrid-Link. |
