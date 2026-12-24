# Receipt persistence

A completed download in either Android staging directory needs verified publication even if storage availability changes before restart. A direct file with a similar name should receive credit once the folder is known.

Run `node scripts/check-models.js specs/news-producer --jobs 1`.

## Actions and the code they stand for

| Action | Production code and executable checks |
| --- | --- |
| Init | `native/maglev-core/src/jni.rs` reads the current root from `modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/StorageManager.kt`. The model starts with an unavailable lookup. |
| Record | `native/maglev-core/src/news.rs` uses private_staging and Book.finish to retain the original publication obligation. Torrents.flush writes recovery before primary replacement. `native/maglev-core/src/http_dl/driver/dispatch.rs` uses the same classification after successful file completion. |
| Restart | Torrents.open prefers recovery. The active directory after restart can be internal or external independently of the original folder. Durable excludes a lost receipt and a reused retired generation. See failed_torrent_writes_survive_death_before_poll_and_readd in `native/maglev-core/src/news/tests.rs`. |
| Resolve | `native/maglev-core/src/engine.rs` calls Torrents.baseline and `native/maglev-core/src/http_dl/driver/manager.rs` restores the HTTP book. Book.resolve only revisits ambiguous paths. Correct and Recovers cover pending direct credit, staged publication and fresh identity after removal. The Rust journal test switching_android_roots_never_publishes_a_waiting_generation covers both switches. See news_unknown_root_is_reclassified_on_http_restore in `native/maglev-core/src/http_dl/driver/tests.rs` for the HTTP restore case. |
| Deliver and Remove | Book.deliver in `native/maglev-core/src/news.rs` can credit a detached key once. Book.remove drops ID ownership, and Reuse creates a new generation. The staged_copy_needs_matching_delivery regression replays the old key after replacement. |
| Flush and Ack | Torrents.snapshot and Downloads.news_book require persistence before `native/maglev-core/src/engine/news.rs` can return a ready response. Book.outbox includes only current Seen IDs in settled. Ack retires the pending credit while preserving cleanup eligibility. Tested by settled_requires_a_successful_flush_and_survives_ack_but_not_removal and news_rollout_baselines_existing_files_and_holds_staged_delivery_across_restart. |
| Checked | `native/maglev-core/vendor/librqbit/src/session.rs` binds the restore callback only for persisted entries. `native/maglev-core/vendor/librqbit/src/torrent_state/mod.rs` reports successful initialization before peers start. Torrents.bind_restore settles a legacy generation only for a complete, nonempty selection. See news_legacy_restore_verifies_existing_selection_without_credit in `native/maglev-core/src/engine/tests.rs`. |
| Piece | `native/maglev-core/vendor/librqbit/src/torrent_state/live/mod.rs` reports a verified selected final piece. The legacy_check_never_settles_a_new_owner_or_an_unpublished_copy test protects a partial transfer, a replaced owner and a copy awaiting delivery. |
| Poll | `native/maglev-core/src/http_dl/driver.rs` and the torrent journal hold reusable snapshots. The next successful receipt write invalidates each affected snapshot. The JNI encoder streams the settled IDs from both snapshots, as checked by news_wire_matches_the_existing_envelope_for_both_sources. |

## Bounds and rejected designs

One success or retirement, one possible failed primary replacement, one restart and a successful lookup. Storage must accept a durable recovery write. HTTP uses its own atomic download store. The model abstracts path parsing and assumes fair startup progress. [Delivery](../news-reminders/Delivery.tla) covers publication after binding.

Forget loses the transition after two steps. Wait strands a direct file after three. CurrentOnly credits unpublished bytes when the root changes in either direction after three steps.

[Settlement](Settlement.tla) follows one baseline or waiting generation, one removal and one possible reuse. Failed persistence and duplicate delivery stutter. Safe requires a durable current owner. Explicit requires every clean Seen row to be reported. Retry assumes an eventual successful flush. The Legacy and Lost configurations omit baseline and delivered IDs. Early exposes unsaved state. Detached attaches an old receipt to a removed ID. The model ends at the snapshot. Android must check the same transfer before cleanup.

[LegacyCheck](LegacyCheck.tla) follows a restored legacy, active or waiting generation through a successful check and one possible final selected piece. Initialization errors and pauses leave the check pending. Baseline and Protected prevent a new credit or loss of a staged obligation. Earned covers the later download. Timestamp misses a legacy seed without history. AllChecked incorrectly settles an existing tracked owner.

## Downgrades

The version 1 HTTP store keeps the transfer list readable by older versions. An older writer drops the additional news field when it saves. Upgrading again can lose unacknowledged successes and assign new lifetime keys to unfinished transfers. Already finished rows become baseline entries. The news_downgrade_keeps_transfer_records_readable test checks the older reader and writer shape. There is no separate downgrade journal.

## Polling cost

The JNI contract still carries every settled ID on every ready poll. Reusing the source snapshots avoids repeated ID clones. The response size still grows with history. Final piece callbacks synchronously save the torrent journal under the piece lock. Device latency has not been measured.

## Existing files verified by a staged recheck

[Recheck](Recheck.tla) starts with a callback bound to one generation.
The recheck path through engine/control.rs and librqbit session.rs is
distinct from a move, a fresh add and the legacy restore in LegacyCheck.
Check runs on successful initialization in torrent_state/mod.rs before
peers start, even if the synchronous recheck wait has timed out.
Only a complete nonempty staged selection may settle the bound active
or checking generation without a receipt. Android still verifies the
destination copy before seed-limit cleanup.

Replace changes the owner before Check. FinishPiece represents a prior
verified download that needs publication. Neither can be overwritten.
The bound includes one replacement, one such completion and one check.
Progress assumes the check finishes. IgnoreRecheck blocks cleanup,
CreditRecheck counts imported bytes, ReuseRecheck settles a replacement
and OverwriteRecheck loses a staged publication. The engine regression
news_staged_recheck_settles_import_without_credit imports matching local
pieces and calls the production recheck. The journal regression
staged_recheck_preserves_owner_and_publication covers stale callbacks.

BusyRead bounds one EngineHost.pollLocked list, one NewsCompletions batch
and at most one additional list. Consume covers the first live attempt,
silent replay or native veto. A local veto blocks the read. An interruption
models the final local check or invalidated News.polling epoch. Current is
the reread outcome only, unused for an initially idle list. Safe requires
complete evidence and intact guards. Fresh rejects keeping an obsolete
busy result, while trusting the receipt alone violates Safe. Consumed assumes
the probes return or throw. Eligibility still requires the separate reminder
policy. NewsCompletionsTest exercises the stale list and both veto paths.

BusyRead's interrupted guard includes native admissions after the last idle
read, even if the call fails or returns before handoff. EngineHost.admit
uses News.admitting to invalidate the poll on entry and exit. The admission
checks in scripts/test-engine-restart.js cover user recheck, debrid job
changes and link refresh, file selection, resume, health recovery, config
changes and lifting transfer holds. NewsPolicyTest checks that an interrupted
poll cannot restore idle and a later poll cannot replay the missed reminder.

Foreground redraws, notification preparation, follow changes and
dismissals request a poll without starting work. BusyRead models these as redraw. Invalidating the idle
sample on a redraw loses Fresh. An actual admission still interrupts it.
A malformed row is an incomplete list, including on the second read.
