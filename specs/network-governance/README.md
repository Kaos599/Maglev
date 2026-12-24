# Network holds at each engine tick

[Android validation and captive portals](https://developer.android.com/develop/connectivity/network-ops/reading-network-state)
are separate signals. A missing validation result alone cannot tell us whether the file server answers.

| Model | Production and regression |
| --- | --- |
| Observe | NetworkGovernanceManager publishes one NetworkLink. EngineHost.evaluateGovernance samples it and the preferences once per synchronized pass. scripts/test-network-change.js checks the wiring. |
| Rules, Settled | NetworkRules derives five holds. vpn, portal, offline, wifi and seed map to vpn_required, network_unvalidated, offline, wifi_only and seed_metered. NetworkRulesTest.allNetworkAndPreferenceChanges checks all 80 × 80 transitions against independently specified sets. |
| Tick | NetworkRules.applyTo visits the five network tags and applicable device tags twice, first holds then releases. EngineHost.send skips unchanged verdicts unless forced. Each nativeSetTransfersAllowed can run engine/settings.rs set_transfers_allowed → tick_soon → engine/tick.rs and http_dl/driver/govern.rs before the next call. A skipped slot leaves the same set. |
| AllBeforeRelease, NoLinkGap | Every removed tag requires the entire target set already installed. A link held at both ends must stay held through each tick, excluding seed-only holds. NetworkRulesTest.transition checks both properties after individual sends. |
| OfflineOnlyOnLoss, PublicWifiAllowed, WifiRecovers | The matrix and portalToLoss cover loss and recovery to an unmetered default without validation. Progress assumes fair completion of a pass and stable permission to run. |
| PortalHeld, PreferencesHeld | The matrix includes simultaneous VPN, portal and metering. meteredVpnToWifiWithoutVpn and portalToLoss exercise the two release gaps. scripts/test-engine-restart-apply.js checks VPN startup. |

NetworkGovernance.cfg explores ten observations (unknown monitor, loss and every subset of VPN,
metering and portal) and eight combinations of Wi-Fi only, VPN only and restricted seeding.
The empty capability set represents unmetered public Wi-Fi without VPN or portal. Validation
does not change the decision. Other holds and per-item overrides are outside the model.

Rejected designs use the previous tag order in ReleaseFirst.cfg, VpnGap.cfg and PortalGap.cfg.
The first violates the ordering rule. The others admit a link between Wi-Fi release and VPN
hold, or between portal release and offline hold. ValidationRequired.cfg isolates the original
false offline decision after reconnect.

DevicePass.cfg isolates reconnect and startup. Begin combines startup, offline or both with
any subset of persisted battery, charging, storage, schedule and representative network holds.
The required subset is independent. Startup may also have a pending Stop.

| Action or rule | Production and regression |
| --- | --- |
| Install, Covered | NetworkRules.applyTo installs missing holds before releasing any. One missing tag can fail. The model stops at that failure, abstracting any remaining successful blocking sends into the next pass. reconnectInstallsDeviceHoldsBeforeOfflineLifts checks each device hold. |
| Timer, Recovered | EngineHost.scheduleGovernanceRetry coalesces failed passes into one job with three retries per input change. A changed default or rule input starts a new burst. test-network-change.js checks the timer, session cancellation and non-forced reevaluation. EngineHost.send skips confirmed values and retries failed ones. applyLimits keeps the cached limits on retries. |
| RetryStop, StopHeld | Only retryHeldStart succeeding at runPendingStop clears a pending Stop. The timer can reconcile other tags while startup stays held. startupRetriesAfterFailedInstallationAndWaitsForStop and the engine restart checks cover both paths. |
| Release | A successful pass sends the current reserve verdict even without a storage event. retryReconcilesPersistedStorageEvenWithoutANewStorageEvent checks startup with and without offline, persisted storage and pending Stop. The model groups releases after installation, retaining startup until Stop succeeds. |

Recovered assumes a stable target, a fair timer, installation success by the third retry and
eventual success of any required Stop retry. After the burst, an ordinary evaluation can
retry an unconfirmed verdict without arming a timer. EarlyOffline.cfg rejects releasing before installation.
FailedStartup.cfg rejects releasing after a failed send. Android callbacks, simultaneous
input changes, process death, HTTP responses and actual traffic are outside these bounds.

### First network reading

InitialLink bounds one initial sample and one newer default or loss in either
order. NetworkGovernanceManager serializes publication for one registration.
Newest rejects stale publication (StaleInitial). Settles assumes both calls
return. NetworkRulesTest exercises both orderings, including loss.

### Automatic link retries

AutoRetryGovernance models failed replies to a hold or release. Either reply
can be lost after the native change applied. EngineHost.send retains a failed
reply as unconfirmed for that tag, leaves other acknowledgements intact and
sends the verdict again on the next pass. AutoRetry checks for confirmed
startup and no held or unconfirmed tag under the governance monitor before it
counts a round or calls nativeRetryDownload.

ChargeOnlyWhenAllowed rejects both failed-reply cases when the host forgets
the unconfirmed tag. Recovers assumes the inputs settle and a reply succeeds
within the initial attempt and three retries.

AutoRetryNetwork separates reading the transfer list, publishing a new Android
default, evaluating that observation and admitting a retry. EngineHost compares
the latest network observation with the one confirmed by the last pass at
admission, before accounting or JNI. A true default switch publishes a new
observation even if its rule capabilities match the previous one. Duplicate
readings and unchanged schedule polls cannot start a new timer burst.
NoStaleCharge and BoundedWakeups reject the old admission and timer paths.
RecoversOnNewDefault assumes the next genuine input is applied successfully.

StartupRelease separates admission, native release and acknowledgement. The
startup send callback's final snapshot comparison is the admission point.
A switch before admission prevents the JNI call. During JNI, Android can
publish a new default without waiting. Rust may have released the old hold
before Kotlin sees its reply. The host reasserts the hold and queues a pass for
the latest default, even if the allow reply failed. It leaves startup pending
and does not admit AutoRetry on the old observation. The model does not
guarantee that bytes cannot move between the native release and the
compensating hold. StartupSettles assumes the new default is stable and the
reconciliation calls succeed.

AutoRetryDemand models a worker arriving after the timer burst has ended.
For an eligible row with an unconfirmed rule and an unchanged default, the
worker runs one governance pass and checks admission again. An unchanged input
does not arm another timer. A failed reply or a newer default still prevents
a charge. Recovers assumes this later pass receives the needed confirmation.

ForegroundGovernance covers a restored torrent when the timer is spent, the
inputs are unchanged and there are no eligible links. The background-to-
foreground edge queues one pass for unresolved rules. It needs no transfer
list or new timer. A duplicate foreground event cannot trigger another pass.
ForegroundRecovers assumes the one pass receives a confirmed verdict.

### Running torrents

RunningTorrentRecovery starts with a torrent still running because the first
required hold and all three timed retries failed before taking effect. An
unchanged network callback or schedule poll can retry the outstanding hold
once the timer ends, with no eligible link or foreground entry. While the
timer is active, ordinary evaluations with unchanged inputs leave the retry to
the timer. Later unchanged evaluations each get one pass while the verdict
remains unconfirmed. Only a genuine input change can arm a new burst.
RunningTorrentRecovers assumes two later evaluations, with the first reply
failing and the second installing the hold. RunningTorrentIgnored leaves the
torrent running after three failed timer sends, an interleaved poll and two
later evaluations. RunningTorrentDuplicate lets the interleaved poll send
during the burst. RunningTorrentRearm starts another timer after a failed
ordinary evaluation.

### Sign-in pages

The portal hold covers a network Android knows has a sign-in page. A network Android can't confirm may still have one, and
its server can answer a file request with that page. The existing content type rules (`http_dl/rules.rs`: `is_page` for a
new download, `not_a_file` for a resume) refuse an answer labelled as a web page. File contents are never inspected: a
README or a template can start with the same tags as a sign-in page, so guessing would refuse real files.
