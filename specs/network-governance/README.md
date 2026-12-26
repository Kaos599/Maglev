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

AutoRetryAdmission models a blocked network, power, storage or schedule update
before the worker enters admission. The schedule can change
when a pause window starts or when the service records a schedule hold. The
final comparison runs after entry and before charging or invoking JNI.
Admission invalidates the idle sample under a short activity lock and releases
it before running the guarded call. Ordinary starts serialize entry against
the final notification handoff only. Restrictive sends bypass that handoff
gate. New inputs can still arrive after the final comparison. The model treats a change
in the effective power or schedule rule as a new input. The
AutoRetryAdmissionWithoutSchedule case rejects a final check that ignores both
schedule inputs.

GovernanceRelease models a new pause window or persisted hold taking effect
between preparing a schedule allow and entering admission. Every allow
from the rule pass checks the live inputs inside reminder admission. Required
holds still run first and do not require a fresh snapshot. Once a release
observes stale inputs, the pass sends no further allows and queues one fresh
pass. An input published during JNI can race a release that already entered.
The fresh pass installs the new holds before any further allows.
GovernanceReleaseBeforeNews catches a check made only before admission.
GovernanceReleaseStaleAck catches accepting a release reply after publication.

SpeedRelease models changes in the effective download and upload caps without
a change in the pause verdict. The pass applies required holds first and confirms
the sampled caps before any allow. Inside admission it compares both caps
against the current schedule and global limits with the rest of the inputs.
A mismatch leaves startup held and queues a fresh pass. An unconfirmed limit
call leaves releases and AutoRetry pending for reconciliation.
SpeedReleasePauseOnly rejects checking just the pause verdict.
SpeedReleaseIgnoresReply rejects releasing after an unconfirmed limit call.

ConfigDispatch models an Expo update and a warm initialization while the
schedule caps a direction. Both store the user caps and pass effective caps
to the first native tick. ConfigDispatchRaw rejects raw Expo dispatch.

`GlobalCapAuthority` models the durable user cap pair and the native
effective caps separately. A settings write commits the user caps before
native dispatch. Startup uses committed caps when present, otherwise it
commits the caps already loaded by Rust before applying a schedule. This covers a process death before
the bridge's later speed call as well as a schedule window ending offline.

ResumeReconciliation covers a headless restart after an effective cap was saved
in Rust, an app open with the FGS timeout hold, and a stale final governance
retry whose inputs return to the same values. Every native start starts with
unconfirmed limits, even outside scheduled windows. Both the startup and
foreground-timeout releases are subject to the rule pass and limit checks.
An aborted pass discards its snapshot so the queued reconciliation cannot
mistake unchanged inputs for a completed pass.

StartupRelease separates admission, native release and acknowledgement. The
final snapshot comparison inside admission is the admission point.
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

### Admission before publishing capacity or releasing a hold

ReleaseAdmission separates read-only storage measurement, the last host check
before JNI, native publication, and acknowledgement. Capacity publication can
run the download scheduler. AutoRetry needs a confirmed and current pass
before publication and checks the same pass again before charging a round.
Both startup and ordinary rule releases re-read the effective inputs. A
publication during JNI requires a fresh pass and prevents further admissions
from that observation. A stale startup allow is followed by a startup hold.
The native call can take effect before its reply. The model covers one input
change and one operation and does not constrain that in-flight interval.

The rejected designs publish during measurement, check only the network,
guard only startup rule releases, or charge without checking again.

CapacityCaps includes periodic and retry capacity publication, a saved native cap
from an earlier schedule window, and an effective input that changes and returns
before a fresh evaluation. A publishing pass must use live inputs with confirmed
caps. Startup capacity can be prepared under Rust's startup hold before transfer
release. A skipped release must be reconsidered when the observation returns to
the same values. The model abstracts one confirmed native limit pair.

StaleReleaseRollback follows Wi-Fi, charging, schedule, startup and
foreground service timeout allows already dispatched
by a pass. A stale pass reasserts every dispatched tag before queuing the next
evaluation, including a release whose reply was lost. Each re-hold can itself
be unconfirmed. A failed re-hold leaves that reason unconfirmed and a new
evaluation installs all current holds before allowing work. Unrelated holds
stay installed. The startup-only and acknowledged-only variants leave tags
without a re-hold attempt. The in-flight counterexample is intentional. A
native release and its scheduler tick can take effect before Kotlin receives
the reply. Compensation cannot recall that work.

WarmInitResult keeps an existing session running while reporting any failure
to persist user limits or apply the effective configuration.
