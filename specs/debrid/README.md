# Debrid: download a torrent through your own account

A debrid service (TorBox, AllDebrid, Real-Debrid) downloads a torrent on its own servers, then gives you a direct link, so the file arrives at full speed even when the torrent has few peers (issue #286). Debrid is optional and off by default. The account is yours: you connect it in Settings, and Maglev stays free and works the same without one. The full design is [handbook/designs/debrid.md](../../handbook/designs/debrid.md).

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

  [*] --> Checking: you pick TorBox on Add torrent
  [*] --> Adding: you pick AllDebrid (or Real-Debrid) on Add torrent
  Checking --> Adding: it has it, or you already agreed to wait
  Checking --> Ask: it doesn't
  Adding --> Ready: added, and it has the files
  Adding --> Cloud: added, it doesn't have them, you agreed to wait
  Adding --> Removing: added only to look, it doesn't have them
  Removing --> Ask: the look-only copy is gone
  Adding --> Limit: every slot or today's adds are used
  Adding --> Adding: answer lost, so look the copy up by hash first
  Ask --> Adding: you tap Fetch it on <service>
  Limit --> Checking: you tap Try again (AllDebrid goes to Sending)
  Cloud --> Ready: the service finishes
  Cloud --> Failed: dead torrent, too big, refused
  Ready --> Downloading: Maglev gets a direct link
  Downloading --> Ready: link expired, network changed, or Maglev restarted
  Downloading --> Removing: all bytes arrive (Remove after download on)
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
| `Debrid.cfg` | Look before adding where the service can, ask before using a slot, save "add sent" before sending, stop on a bad token, refresh links in place, remove from the service only after the file is done, forget the token on Disconnect. | All rules hold in all 6,952 reachable states. |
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
| `LookupAnswers` | `DebridJobs::on_lookup` after `Client::look` (TorBox `checkcached`). |
| `Add` | `DebridJobs::begin_add` saves `sent` (the add does not go out when the save fails) and returns the job; the request goes out; `DebridJobs::on_added` saves the service's id and whether the add's own answer says the copy is Maglev's (TorBox `DUPLICATE_ITEM` and an AllDebrid id the list already held are not). In the model they are one action: the request goes out between them, outside the lock. |
| `AddRefused` | `DebridJobs::on_add_error` clears `sent` only for an answer that proves nothing was added, then `DebridJobs::on_error` (`Refused`); an unreadable or lost reply keeps `sent`. `DebridJobs::on_add_not_cached` for TorBox's `DOWNLOAD_NOT_CACHED`. |
| `LookUpCopy` | `DebridJobs::on_found` after `Client::find_copy` (TorBox `mylist`, AllDebrid `magnet/status`). A first by-hash lookup also runs before the first add. A hash match can resume the download. Only a confirmed add for the same transfer can authorize cleanup. |
| `YouApprove`, `YouTryAgain` | `nativeDebridJobAction` with `fetch` or `retry` calls `DebridJobs::approve`, `DebridJobs::retry`. |
| `CloudFinishes`, `CloudFails` | The poller: `DebridJobs::step_cloud` calls `on_cloud_ready` or `on_error`. |
| `GetLink` | `DebridJobs::step_links`: starts a child link download marked secret (`Downloads::add` with `secret_link`), or calls `Downloads::refresh_url` on the one it has; `finish_links` moves the job to `downloading`. Wi-Fi only and VPN only hold the file downloads, not these calls. A child that ended in an error is handled here too: a dead link (404, 410, ...) is sent to `needs_link` by `Downloads::expire_link` and takes a fresh link through `refresh_url`, so the bytes already on disk are kept (same file, same size and validator rules); three dead links in a row stop the job; a network error gets one retry. |
| `BytesArrive`, `Finishes`, `LinkStops` | The existing link downloader, `http_dl/driver.rs`. `DebridJobs::step_children` reads the children: all finished moves the job on, one in `needs_link` moves it to `ready`. |
| `RemoveCopy` | `DebridJobs::step_remove` after `Client::remove` (TorBox `controltorrent` delete, AllDebrid `magnet/delete`). A pending add with only `sent` recorded takes RemoveSkipped without a lookup or deletion. A copy Maglev did not add is never removed. A removal that fails for another reason is retried; a copy taken only to look never reaches the question until it is verified gone. |
| `TimePasses` | Only in the rejected design. |
| `YouUseMaglevInstead` | `nativeDebridToTorrent` calls `DebridJobs::hand_to_torrent`. The engine takes its own locks to add the torrent, so the store's lock is not held across that call (holding it deadlocked against the snapshot): the job is marked busy, so the poller does not step it; the phase is checked under the lock, the torrent is added, and under the lock again the job goes to `cancelling`. If a tap moved the job meanwhile, it is cancelled instead. With the poller held off, no step of the job can download in between, so the model's single step stays a faithful summary. |
| `YouCancel` | `nativeDebridJobAction` with `cancel` calls `DebridJobs::cancel`. |
| `Over` | No code. |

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
| Change, OnlyNew | `set_settings`, `set_token`, `verified_key`, `note_account_for` and `step_links` gate the picker and link requests on verified ownership. See `more_files_requires_current_verified_identity_after_restart`, `more_files_pasted_key_is_bound_only_when_installed` and `more_files_in_flight_restart_with_other_account_starts_nothing`. |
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
reconnection. Reply covers both the Kotlin epoch and the Rust token check
under the job lock. See `disconnect_discards_in_flight_key_refusals`,
`AccountEpochTest`, `cold_cleanup_checks_identity_before_first_send` and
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
