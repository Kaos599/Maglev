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

### First file bytes

FreshBody models one fresh file response at byte zero (200 or 206). Inspect
maps to BodyPrefix.inspect before chunk releases buffered bytes. A binary
target with an unresolved HTML prefix at the inspection bound follows the
same refusal as a recognized page. Transfer reports NotAFile and discards
the empty part. Segment zero reports Page through the existing split fallback.
Write is the first delivery to the writer. Stop represents cancellation before
delivery. NoPageBytes rejects the LatePage design that trusts a binary label.
FilesAllowed covers ordinary data, XML and explicitly named HTML files served
as binary. HTML MIME responses remain subject to the existing probe refusal.

The input classes abstract parsing. The portal tests in link_refused_tests.rs
exercise late navigation, original bytes and explicit file types. No new
resume transition is modeled. LinkRefresh.LinkExpires covers existing
resume refusals. The model assumes a response or cancellation and excludes
later ranges, network stalls and arbitrary markup outside the classifier.

The classifier reads 8192 bytes after skipping up to 8192 leading whitespace bytes. For fresh binary files, an HTML fragment at
that bound, or a leading HTML comment that still hides the root, is refused
without waiting for a later navigation tag. The guard is not applied to the
middle of an existing file. A .htm, .html or .xhtml file served as
application/octet-stream needs both an HTML destination and an explicit
HTML request name or original URL. A server-suggested name alone cannot
grant the exception. Recognized login forms and redirects are still checked.

Run the Rust filter `portal_` to exercise the fresh 200 and whole-range 206
refusals, XML and HTML file bytes, interrupted comparisons and split downloads.

FreshBody includes a blank first window followed by a redirect, binary data
or EOF. BlankPrefix rejects trusting that first window. BodyPrefix.inspect
retains the padding for replay. The portal_fresh tests compare saved bytes.
Padding beyond the extra window can still hide markup.

InitialLink bounds one initial sample and one newer default or loss in either
order. NetworkGovernanceManager serializes publication for one registration.
Newest rejects stale publication (StaleInitial). Settles assumes both calls
return. NetworkRulesTest exercises both orderings, including loss.

FreshBody also covers a buffered HLS segment after a blank window (hlsPage)
and a whole DASH track with a comment spanning the inspection limit
(dashComment). Inspect runs before writing each segment in stream_run.rs
after stream/fetch.rs returns its bytes, or through BodyPrefix::media
for whole tracks. SegmentPadding and TrackComment reject writing these
as media. NoPageBytes applies to this response only. Earlier complete
segments remain in the part file. The bound does not classify arbitrary
markup or guarantee that an accepted video will decode.

FreshBody also bounds a closed leading comment followed by one to five
visible bytes of the opening HTML tag at offsets 8187 through 8191.
DirectCuts and MediaCuts map to page::classify on a full binary window
for direct files and media, respectively. Inspect must refuse before Write
for both 200 and 206. DirectCut and MediaCut violate NoPageBytes in two
steps. AllRoots violates FilesAllowed by refusing a distinguishable file
root. The portal_comment_ unit tests cover these cuts, mixed case, fragments,
declarations, XML, short windows and explicit HTML. The model abstracts
tag parsing. A lone opening angle bracket at the bound cannot distinguish
a page from a legitimate file, so the binary guard refuses both there.

DoctypePages covers direct and media responses with repeated or line-breaking
ASCII whitespace between DOCTYPE and HTML, including cuts within the separator
or root name. Inspect maps to page::classify. LiteralSpace lets a page reach
Write in two steps, violating NoPageBytes. FilesAllowed protects a distinct
doctype such as SVG. The portal_doctype_ tests exercise the byte spellings,
root delimiters and explicit HTML exception that these input classes abstract.
