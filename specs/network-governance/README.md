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
| Timer, Recovered | EngineHost.scheduleGovernanceRetry coalesces failed passes into one job with successive waits of 1, 2 and 4 seconds. test-network-change.js checks the timer, session cancellation and non-forced reevaluation. EngineHost.send skips confirmed values and retries failed ones. applyLimits keeps the cached limits on retries. |
| RetryStop, StopHeld | Only retryHeldStart succeeding at runPendingStop clears a pending Stop. The timer can reconcile other tags while startup stays held. startupRetriesAfterFailedInstallationAndWaitsForStop and the engine restart checks cover both paths. |
| Release | A successful pass sends the current reserve verdict even without a storage event. retryReconcilesPersistedStorageEvenWithoutANewStorageEvent checks startup with and without offline, persisted storage and pending Stop. The model groups releases after installation, retaining startup until Stop succeeds. |

Recovered assumes a stable target, a fair timer, installation success by the third retry and
eventual success of any required Stop retry. Persistent failure leaves the old protection in
place until a later evaluation. EarlyOffline.cfg rejects releasing before installation.
FailedStartup.cfg rejects releasing after a failed send. Android callbacks, simultaneous
input changes, process death, HTTP responses and actual traffic are outside these bounds.

### First network reading

InitialLink bounds one initial sample and one newer default or loss in either
order. NetworkGovernanceManager serializes publication for one registration.
Newest rejects stale publication (StaleInitial). Settles assumes both calls
return. NetworkRulesTest exercises both orderings, including loss.

### Sign-in pages

The portal hold covers a network Android knows has a sign-in page. A network Android can't confirm may still have one, and
its server can answer a file request with that page. The existing content type rules (`http_dl/rules.rs`: `is_page` for a
new download, `not_a_file` for a resume) refuse an answer labelled as a web page. File contents are never inspected: a
README or a template can start with the same tags as a sign-in page, so guessing would refuse real files.
