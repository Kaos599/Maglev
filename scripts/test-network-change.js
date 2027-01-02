// Source-level check: a default-network change reaches Rust as nativeNetworkChanged.
const fs = require('fs');
const { readRustModule } = require('./lib/rust-module');
const path = require('path');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let failed = 0;
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
};

const { browserProxyAddress, validProxyHost } = require('../modules/maglev-engine/src/toNativeConfig.ts');
const peers = read('native/maglev-core/vendor/librqbit/src/stream_connect.rs');
const listener = read('native/maglev-core/vendor/librqbit/src/listen.rs');
check('SOCKS peers use independent TCP halves after the proxy handshake',
  peers.includes('split_peer(stream.into_inner())') && !peers.includes('tokio::io::split(stream)'));
check('peer TCP paths tune small control messages after accepting the connection',
  peers.includes('stream.set_nodelay(true)') && peers.includes('let (r, w) = split_peer(stream)') &&
  listener.includes('crate::stream_connect::split_peer(stream)'));
check('recovered stream commits leave the async worker free while persisting the checkpoint',
  read('native/maglev-core/src/http_dl/driver/stream_run.rs').includes('on_disk(|| self.commit_stream_recovery('));
check('the telemetry poll reuses the native download and job arrays across the bridge',
  ['downloads', 'debrid_jobs', 'debrid_accounts'].every(field =>
    read('native/maglev-core/src/engine/snapshot.rs').includes('Value::Array(' + field + ')')) &&
  read('native/maglev-core/src/jni.rs').includes('owned_result_envelope(e.list())'));
const activeRows = read('native/maglev-core/src/engine/snapshot.rs')
  .split('for (h, stats) in &handles {')[1].split('for (id, folder, _, member_denied)')[0];
check('poll borrows torrent metadata and strips provisional identities from the outgoing row',
  !activeRows.includes('.cloned()') && activeRows.includes('snapshot.transfer_instance = None') &&
  activeRows.includes('snapshot.backup_instance_id = None'));
check('polling or removing one torrent does not scan other torrents’ peer samples',
  read('native/maglev-core/src/engine/control.rs').includes('peer_cache.lock().remove(&id)') &&
  !read('native/maglev-core/src/engine/snapshot.rs').includes('.extract_if('));
check('detail polls borrow metadata without exposing a provisional transfer identity', (() => {
  const details = read('native/maglev-core/src/engine/snapshot.rs').split('let stats = h.stats();').pop().split('drop(meta);')[0];
  return !details.includes('.cloned()') && details.includes('if !owned {') &&
    details.includes('snapshot.transfer_instance = None') && details.includes('snapshot.backup_instance_id = None');
})());
check('the torrent list reads just the number of web seeds, including disabled entries',
  read('native/maglev-core/src/engine/snapshot.rs').includes('h.web_seed_count()') &&
  read('native/maglev-core/vendor/librqbit/src/webseed/mod.rs').includes('self.shared.web_seeds.list.read().len()'));
const proxy = { enabled: true, type: 'SOCKS5', host: 'proxy.test', port: 1080 };
check('only disabling the proxy requests direct browser access', browserProxyAddress({ ...proxy, enabled: false }) === null);
check('WebView gets SOCKS5 with a bracketed IPv6 host', browserProxyAddress({ ...proxy, host: '::1' }) === 'socks5://[::1]:1080');
check('credentials, incomplete settings and unsupported proxy types block the browser',
  [{ username: 'user' }, { password: 'secret' }, { host: '' }, { port: 0 }, { port: 65536 }, { type: 'HTTP' }]
    .every(change => browserProxyAddress({ ...proxy, ...change }) === false));
check('WebView gets a single SOCKS5 route', browserProxyAddress(proxy) === 'socks5://proxy.test:1080');

check('settings and WebView accept the same bare, bracketed and mapped IPv6 hosts',
  ['::1', '2001:db8::2', '::ffff:192.0.2.1'].every(ip =>
    [ip, '[' + ip + ']'].every(host => validProxyHost?.(host) && browserProxyAddress({ ...proxy, host }) === 'socks5://[' + ip + ']:1080')));
check('invalid literals, ports, URLs and zone identifiers cannot become proxy hosts',
  ['[abcd]', '[::1]:88', '::1]', '[::1', 'a::b::c', ':::', '::ffff:999.0.0.1', '::ffff:192.000.2.1', 'fe80::1%eth0', 'host:80', 'http://proxy', 'x@y', '[127.0.0.1]']
    .every(host => !validProxyHost?.(host) && browserProxyAddress({ ...proxy, host }) === false));
check('host entry delegates to the browser validator', read('app/settings/network-advanced.tsx').includes('validProxyHost(r)'));
const gate = read('components/browser/ProxyGate.tsx');
check('browser proxy wait and error screens remain reachable in the tab and on the navigation stack',
  read('app/browser.tsx').includes('<ProxyGate inTab={inTab}>') &&
  ['EDGES_NO_BOTTOM', 'onBack=', 'scroll', 'LoadingDots', '<EmptyBlock error', 'router.push'].every(x => gate.includes(x)) &&
  !gate.includes('return null;') && read('components/browser/NoWebView.tsx').includes('<EmptyBlock error'));

const A = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
for (const file of ['videosites/CoverFetch', 'videosites/VideoSites', 'share/QuickVideoFlow', 'browser/filters/FilterFetch']) {
  const source = read(A + file + '.kt');
  check(file + ' uses the checked HTTP transport',
    !source.includes('.openConnection(') && /EngineHost\.openPage\(|OwnNetwork\.connection\(/.test(source));
}

const sites = read(A + 'videosites/VideoSites.kt');
const jobs = read(A + 'videosites/VideoJobs.kt');
check('fresh reads join only the same video route and reject stale handoffs',
  sites.includes('route.key(joinKey(') && sites.includes('read.route !== route') &&
  sites.includes('requireCurrent(read.route)') && sites.includes('cached.answer.routeId == read.route.id'));
check('both disk caches and private memory use the originating route',
  sites.includes('digest(route.key(url))') && sites.includes('digest(route.key(url +') &&
  sites.includes('offAnswers[read.route.key(read.url)]') && sites.includes('it.answer.routeId == route.id'));
check('pending jobs refresh answers after a proxy change',
  jobs.includes('!VideoSites.routeMatches(j.optString("answerRoute"))'));
const queue = read(A + 'videosites/PlaylistQueue.kt');
check('playlist checks the completed read-ahead answer and retries before adding on a different route',
  /pending\?\.answer\?\.get\(\)\?\.getOrThrow\(\)\?\.also \{ answer ->\s*if \(!VideoSites\.routeMatches\(answer\.routeId\)\) return/.test(queue) &&
  /CoverFetch\.pending[\s\S]*?full = commit[\s\S]*?if \(!VideoSites\.routeMatches\(read\.routeId\)\) return@commit null\s*val res/.test(queue) &&
  queue.includes('val res = add(fresh) ?: return@synchronized null') &&
  /if \(!VideoSites\.routeMatches\(routeId\)\) return\s*val res = EngineHost\.addDownload\(photo.url/.test(queue));
check('Quick jobs requeue stale formats after cover fetch under the add lock',
  /CoverFetch\.pending[\s\S]*?synchronized\(VideoWork.lock\)[\s\S]*?if \(!VideoSites.routeMatches\(j.optString\("answerRoute"\)\)\) return reread\(\)\s*val added = if/.test(jobs));
const native = read(A + 'NativeCore.kt');
const host = read(A + 'EngineHost.kt');
const hostCode = host.replace(/^[ \t]*\/\/[^\n]*\n/gm, '');
const mgr = read(A + 'network/NetworkGovernanceManager.kt');
const jni = read('native/maglev-core/src/jni.rs');
const engine = readRustModule('native/maglev-core/src/engine.rs');
const drv = readRustModule('native/maglev-core/src/http_dl/driver.rs');

check('EngineHost has no unresolved merge markers', !/^(?:<<<<<<<|\|\|\|\|\|\|\||=======|>>>>>>>)/m.test(host));
check('Kotlin declares nativeNetworkChanged(): String', /@JvmStatic external fun nativeNetworkChanged\(\): String/.test(native));
const sig = jni.match(/pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeNetworkChanged\(([^)]*)\)\s*->\s*jstring/);
check('jni.rs exports Java_com_maglev_engine_NativeCore_nativeNetworkChanged returning jstring', !!sig);
check('jni.rs takes only env and class (no extra arguments)', !!sig && sig[1].split(',').filter((x) => x.trim()).length === 2);
check('jni.rs calls Engine::network_changed', /e\.network_changed\(\)/.test(jni));
check('Engine forwards to downloads.network_changed', /fn network_changed\(&self\)[\s\S]{0,200}self\.downloads\.network_changed\(\)/.test(engine));
check('Downloads::network_changed restarts Downloading and Resolving tasks', /pub fn network_changed[\s\S]{0,900}State::Downloading[\s\S]{0,200}State::Resolving/.test(drv));
const switchBody = drv.split('pub fn network_changed(')[1]?.split('\n    }')[0] ?? '';
check('a downloading row notes its place before it starts again, so nothing since the last 2 s write is fetched twice',
  /if !resolving \{\s*self\.note_restart\(rec, live, id\);\s*\}\s*self\.start_task\(/.test(switchBody));
check('manager reports a switch only through the tracker', /tracker\.available\(network\)/.test(mgr) && /if \(switched\) onSwitched\(\)/.test(mgr));
check('initial network publication yields to any callback in the same registration',
  mgr.includes('val updates = NetworkUpdates()') &&
  mgr.includes('updates.initial {') && mgr.includes('updates.changed {') &&
  ['onAvailable', 'onCapabilitiesChanged', 'onLost'].every(name =>
    mgr.split('override fun ' + name + '(')[1]?.split('override fun')[0].includes('publish {')));
check('EngineHost wires onSwitched to nativeNetworkChanged', /onSwitched = \{[^\n]*nativeNetworkChanged\(\)/.test(host));
const rules = read(A + 'network/NetworkRules.kt');
check('the watcher publishes a single snapshot and never gates file downloads on validation',
  mgr.includes('@Volatile private var current = NetworkLink(') &&
  mgr.includes('captivePortal = caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_CAPTIVE_PORTAL)') &&
  rules.includes('val offline = n.monitoring && !n.connected') && !/\bvalidated\b/.test(rules) &&
  host.includes('setBlock("offline", rules.offline, null)'));
check('a detected portal holds transfers separately from offline',
  rules.includes('val portal = known && n.captivePortal') &&
  rules.includes('send("network_unvalidated", allow)') && rules.includes('send("offline", allow)'));
const rulePass = hostCode.split('fun sendRule(')[1]?.split('val applied = rules.applyTo(')[0] ?? '';
const ruleOrder = hostCode.split('val applied = rules.applyTo(')[1]?.split('val timeoutApplied = ')[0] ?? '';
const send = host.split('private fun send(')[1]?.split('\n    }')[0] ?? '';
check('the tested rule order reaches each native tick, including forced startup',
  host.includes('val rules = networkRules(g, n)') &&
  ruleOrder.includes('send = ::sendRule,') &&
  /if \(!allowed\) return send\(tag, false, force\)/.test(rulePass) &&
  /val reply = if \(allowed\) \{\s*canSend\.admitIfReady\(afterNotification = \{\s*scope\.launch \{ evaluateGovernance\(force = false, retry = true\) \}\s*\}\) \{ NativeCore\.nativeSetTransfersAllowed\(true, reason\) \} \?: return false\s*\} else News\.restricting \{ call \{ NativeCore\.nativeSetTransfersAllowed\(false, reason\) \} \}\s*val ok = isOk\(reply\)/.test(hostCode) &&
  /internal fun admit\(block: \(\) -> String\) = admitting \{ call\(block\) \}/.test(host) &&
  /for \(allow in listOf\(false, true\)\) \{\s*if \(allow && !installed\) return false/.test(rules) &&
  rules.includes('send("wifi_only", allow)') && rules.includes('send("vpn_required", allow)') &&
  rules.includes('send("schedule", allow)'));
check('every governance allow, including schedule, checks live inputs inside reminder admission',
  /if \(!allowed\) return send\(tag, false, force\)\s*if \(staleRelease \|\| !governanceInputsCurrent\(inputs\)\) \{\s*staleRelease = true\s*return false\s*\}\s*if \(!fgsHoldConfirmed \|\| !limitsApplied\) return false\s*val confirmed = send\(tag, true, force\) \{\s*governanceInputsCurrent\(inputs\)\.also \{ current ->\s*staleRelease = !current\s*if \(current\) dispatchedAllows\.add\(tag\)\s*\}\s*\}/.test(rulePass) &&
  (rulePass.match(/send\(tag, (?:true|allowed),/g) ?? []).length === 1);
check('startup stays held if inputs change before the startup allow enters native code',
  ruleOrder.includes('startupTag = if (releaseStartup) REASON_STARTUP else null,') &&
  /return installed && \(startupTag == null \|\| send\(startupTag, true\)\)/.test(rules) &&
  /if \(staleRelease\) return false/.test(rulePass));
check('a stale allow reply invalidates the pass, rolls back the dispatched allows and keeps startup pending',
  /val confirmed = send\(tag, true, force\) \{[^]*?if \(staleRelease\) return false\s*if \(!governanceInputsCurrent\(inputs\)\) \{\s*staleRelease = true\s*return false\s*\}\s*return confirmed/.test(rulePass) &&
  /if \(!staleRelease && !governanceInputsCurrent\(inputs\)\) staleRelease = true\s*if \(releaseStartup && applied && !staleRelease\) startupPending = false\s*if \(staleRelease\) \{\s*if \(REASON_STARTUP in dispatchedAllows\) startupPending = true\s*governanceInputs = null\s*for \(tag in dispatchedAllows\.asReversed\(\)\) send\(tag, false, force = true\)\s*if \(initialized && !stopping\.get\(\)\) scope\.launch \{ evaluateGovernance\(force = false\) \}/.test(hostCode) &&
  !rulePass.includes('scope.launch') &&
  /onChanged = \{ scope\.launch \{ evaluateGovernance\(false\) \} \}/.test(hostCode));
check('storage: the tested rule order reaches each native tick, including forced startup',
  host.includes('val rules = networkRules(g, n)') &&
  ruleOrder.includes('send = ::sendRule,') &&
  /if \(!allowed\) return send\(tag, false, force\)/.test(rulePass) &&
  /canSend\.admitIfReady\([\s\S]*?NativeCore\.nativeSetTransfersAllowed\(true, reason\)/.test(send) &&
  /News\.restricting \{ call \{ NativeCore\.nativeSetTransfersAllowed\(false, reason\)/.test(send) &&
  rules.includes('send("wifi_only", allow)') && rules.includes('send("vpn_required", allow)'));
check('startup stays held when live inputs change before the final allow',
  ruleOrder.includes('startupTag = if (releaseStartup) REASON_STARTUP else null,') &&
  /if \(staleRelease \|\| !governanceInputsCurrent\(inputs\)\)[\s\S]*?if \(!fgsHoldConfirmed \|\| !limitsApplied\) return false\s*val confirmed = send\(tag, true, force\)/.test(rulePass) &&
  /return installed && \(startupTag == null \|\| send\(startupTag, true\)\)/.test(rules));
check('an input change during JNI, including startup, invalidates the pass despite the reply',
  /val confirmed = send\(tag, true, force\) \{\s*governanceInputsCurrent\(inputs\)\.also \{ current ->\s*staleRelease = !current\s*if \(current\) dispatchedAllows\.add\(tag\)\s*\}\s*\}\s*if \(staleRelease\) return false\s*if \(!governanceInputsCurrent\(inputs\)\) \{\s*staleRelease = true\s*return false/.test(rulePass) &&
  /if \(releaseStartup && applied && !staleRelease\) startupPending = false\s*if \(staleRelease\) \{\s*if \(REASON_STARTUP in dispatchedAllows\) startupPending = true\s*governanceInputs = null\s*for \(tag in dispatchedAllows\.asReversed\(\)\) send\(tag, false, force = true\)/.test(hostCode) &&
  /onChanged = \{ scope\.launch \{ evaluateGovernance\(false\) \} \}/.test(hostCode));
const admission = hostCode.split('private fun (() -> Boolean).admitIfReady(')[1]?.split('\n    }')[0] ?? '';
const news = read(A + 'news/News.kt');
check('guarded admission tests the live verdict after invalidation without waiting on the reminder ledger',
  /afterNotification: \(\(\) -> Unit\)\? = null,\s*block: \(\) -> String,\s*\): Map<String, Any\?>\? = News\.tryAdmitting\(afterNotification\) \{\s*if \(this\(\)\) call\(block\) else null\s*$/.test(admission) &&
  /private val work = NewsActivity\(\)/.test(news) &&
  /internal class NewsActivity \{\s*private val activityLock = Any\(\)/.test(news) &&
  /fun <T> admitting\(block: \(\) -> T\): T = track\(\{ synchronized\(handoffLock\) \{ enter\(\) \} \}, block\)/.test(news) &&
  /private fun enter\(\) = synchronized\(activityLock\) \{\s*admitting\+\+\s*update\(true\)/.test(news) &&
  /fun <T> admitted\(block: \(\) -> T\): T \{\s*return try \{\s*block\(\)\s*\} finally \{\s*synchronized\(activityLock\) \{\s*admitting--\s*update\(true\)/.test(news));
check('a failed rule update leaves just that rule unconfirmed and eligible to be sent again',
  /private val lastAllowed = HashMap<String, Boolean\?>\(\)/.test(host) &&
  /if \(!force && lastAllowed\[reason\] == allowed\) return true[\s\S]*?nativeSetTransfersAllowed[\s\S]*?lastAllowed\[reason\] = if \(ok\) allowed else null/.test(send) &&
  !/lastAllowed\.(remove|clear)\(/.test(send));
const startEngine = host.split('private fun startEngine(')[1]?.split('\n    }')[0] ?? '';
const warmInit = hostCode.split('private fun initLocked(')[1]?.split('if (!captureGlobalLimits(snake))')[0] ?? '';
check('warm init preserves the effective config reply, including a failed cap save or JNI call',
  /val applied = applyRunningConfig\(snake\)[\s\S]*?val out = LinkedHashMap<String, Any\?>\(applied\)[\s\S]*?out\["alreadyRunning"\] = true[\s\S]*?return out/.test(warmInit) &&
  !/out\["ok"\]\s*=/.test(warmInit));
check('stale governance restores every dispatched allow before another pass',
  /val dispatchedAllows = mutableListOf<String>\(\)/.test(hostCode) &&
  /if \(current\) dispatchedAllows\.add\(tag\)/.test(rulePass) &&
  /for \(tag in dispatchedAllows\.asReversed\(\)\) send\(tag, false, force = true\)/.test(hostCode));
check('a new native session must explicitly confirm caps even with no active schedule',
  /nativeInit\(configJson, session, target.path\)[\s\S]*?lastPushedLimits = null[\s\S]*?initialized = true/.test(startEngine) &&
  /val limitsApplied by lazy\(LazyThreadSafetyMode\.NONE\) \{ inputs\.limits\?\.let\(::applyLimits\) == true \}/.test(hostCode) &&
  /lastPushedLimits == limits \|\| isOk\(pushLimits\(limits\)\)/.test(hostCode));
check('a stale final pass invalidates its snapshot before scheduling reconciliation',
  /if \(staleRelease\) \{\s*if \(REASON_STARTUP in dispatchedAllows\) startupPending = true\s*governanceInputs = null\s*for \(tag in dispatchedAllows\.asReversed\(\)\) send\(tag, false, force = true\)\s*if \(initialized && !stopping\.get\(\)\) scope\.launch \{ evaluateGovernance\(force = false\) \}/.test(hostCode));
check('FGS timeout release is admitted only after the ordinary pass has succeeded',
  /val timeoutApplied = fgsHoldConfirmed && \(inputs\.fgsTimeout\.blocked \|\|\s*\(applied && lastAllowed\[REASON_STARTUP\] == true && sendRule\(REASON_FGS_TIMEOUT, true\)\)\)/.test(hostCode) &&
  /val fgsHoldConfirmed = !inputs\.fgsTimeout\.blocked \|\| send\(REASON_FGS_TIMEOUT, false, force\)/.test(hostCode) &&
  /if \(!stopping\.get\(\) && requestFgsTimeoutRelease\(c\)\) \{\s*scope\.launch \{\s*evaluateGovernance\(force = false\)/.test(hostCode) &&
  /fgsTimeoutVersion === timeout\.version && fgsTimeoutReleaseRequested/.test(hostCode) &&
  !/nativeSetTransfersAllowed\(true, REASON_FGS_TIMEOUT\)/.test(hostCode));
const moduleCode = read(A + 'MaglevEngineModule.kt');
const applyConfigHandler = moduleCode.split('AsyncFunction("applyConfig")')[1]?.split('AsyncFunction(')[0] ?? '';
check('Expo configuration goes through the schedule-aware host before JNI',
  /engine\(promise\) \{ EngineHost\.applyConfig\(config\) \}/.test(applyConfigHandler) &&
  !moduleCode.includes('NativeCore.nativeApplyConfig('));
check('a governance allow defers without holding up the next restrictive pass',
  /canSend\.admitIfReady\(/.test(hostCode) &&
  /retry = true/.test(send) && /deferredAdmission/.test(news));
check('user speed caps are committed together before native settings and inherited only when absent',
  /putLong\(KEY_LIMIT_DOWN,[^\n]*putLong\(KEY_LIMIT_UP,[^\n]*commit\(\)/.test(hostCode) &&
  /if \(!captureGlobalLimits\(snake\)\)/.test(hostCode) &&
  /if \(!restoreGlobalLimits\(\)\) return Json.failure/.test(startEngine) &&
  /val down = savedDown \?: \(native\["download_limit_bps"\] as\? Number\)\?\.toLong\(\) \?: return false/.test(hostCode) &&
  /val up = savedUp \?: \(native\["upload_limit_bps"\] as\? Number\)\?\.toLong\(\) \?: return false\s*return storeGlobalLimits\(down, up\)/.test(hostCode));
check('raw applyConfig sends effective caps before the native tick',
  /internal fun applyRunningConfig\(snake: Map<\*, \*>\): Map<String, Any\?> = admitting \{\s*synchronized\(this\) \{\s*if \(!captureGlobalLimits\(snake\)\) return@synchronized limitSaveFailure\(\)[\s\S]*?val inputs = confirmedReleaseInputs\s*val limits = inputs\?\.limits \?: return@synchronized rulesChanged\(\)[\s\S]*?effective\["download_limit_bps"\] = limits.first\s*effective\["upload_limit_bps"\] = limits.second[\s\S]*?if \(!releaseInputsCurrent\(inputs\)\) return@synchronized rulesChanged\(\)\s*confirmedReleaseInputs = null\s*val reply = call \{ NativeCore\.nativeApplyConfig\(json\) \}/.test(hostCode));
const retryOnControl = hostCode.split('private fun retryOnControl(')[1]?.split('\n    }')[0] ?? '';
const retryAdmission = retryOnControl.split('return synchronized(this) {')[1] ?? '';
const liveInputs = hostCode.split('private fun governanceInputsCurrent(')[1]?.split('\n    }')[0] ?? '';
const blocked = hostCode.split('private fun governanceBlocked(')[1]?.split('\n\n')[0] ?? '';
check('AutoRetry needs confirmed startup and every recorded rule allowed before counting a round or calling Rust',
  /synchronized\(this\) \{[^{}]*lastAllowed\.clear\(\)\s*initialized = true\s*\}/.test(startEngine) &&
  /lastAllowed\[REASON_STARTUP\] != true/.test(blocked) && /NetworkRules\.holdsLinks\(lastAllowed\)/.test(blocked) &&
  /answers\.any \{ \(tag, allowed\) -> tag != "seed_metered" && allowed != true \}/.test(rules) &&
  /!retryInputsCurrent\(inputs, epoch\)/.test(blocked) && /!releaseInputsCurrent\(inputs\)/.test(blocked) &&
  /val limitsReady = !staleRelease && limitsApplied/.test(hostCode) &&
  /if \(applied && timeoutApplied && limitsReady\) \{\s*confirmedReleaseInputs = governanceInputs\?\.takeIf \{ lastAllowed\[REASON_STARTUP\] == true \}/.test(hostCode) &&
  /if \(governanceBlocked\(inputs, epoch\)\) false else \{\s*AutoRetry\.countRound\(c, id\)\s*true\s*\}[\s\S]*?chargeIfAllowed\.admitIfReady \{ NativeCore\.nativeRetryDownload\(id, true\) \}/.test(retryAdmission));
check('a default published after list read invalidates AutoRetry before its queued evaluation can run',
  /val inputs = governanceInputs \?: return null\s*val list = call \{ NativeCore\.nativeListTorrents\(\) \}[\s\S]*?synchronized\(this\) \{\s*if \(!retryInputsCurrent\(inputs, epoch\)\) return null/.test(retryOnControl) &&
  /val observedNetwork = net\?\.snapshot[\s\S]*?val inputs = GovernanceInputs\(\s*observedNetwork,[\s\S]*?governanceInputs = inputs[\s\S]*?val applied = rules\.applyTo\(/.test(hostCode));
check('an eligible AutoRetry attempt reconciles unconfirmed governance once before its capacity measurement',
  /if \(!AutoRetry\.retryable\(d\)\) return false\s*synchronized\(this\) \{\s*if \(!retryInputsCurrent\(inputs, epoch\)\) return null\s*retryUnconfirmedGovernance\(\)\s*if \(governanceBlocked\(inputs, epoch\)\) return null\s*\}\s*if \(!isOk\(refreshTargetSpace/.test(retryOnControl) &&
  (retryOnControl.match(/retryUnconfirmedGovernance\(/g) ?? []).length === 1 &&
  !retryOnControl.includes('scheduleGovernanceRetry('));
const spacePublish = hostCode.split('private fun setTargetFree(')[1]?.split('\n    }')[0] ?? '';
const currentInputs = hostCode.split('private fun governanceInputsCurrent(')[1]?.split('\n    }')[0] ?? '';
check('AutoRetry checks confirmed inputs before storage work and only publishes after both stats and JSON are ready',
  /synchronized\(this\) \{[\s\S]*?if \(governanceBlocked\(inputs, epoch\)\) return null\s*\}\s*if \(!isOk\(refreshTargetSpace \{ releaseInputsCurrent\(inputs\) && shutdownEpoch\.get\(\) == epoch \}\)\) return null/.test(retryOnControl) &&
  /val pickedJson = Json\.toJson\(StorageManager\.pickedSpaces\(c\)\)[\s\S]*?canPublish\.admitIfReady\s*\{\s*NativeCore\.nativeSetTargetFree\(bytes \?: -3L, pickedJson\)\s*\}/.test(spacePublish));
check('the live comparison includes both power rules, effective schedule, reserve, settings, network and Stop',
  /val st = c\?\.let \{ ScheduleManager\.state\(it\) \}\s*val held = c != null && ScheduleManager\.isHeld\(c\)\s*val schedule = st\?\.let \{ it\.paused \|\| held \}/.test(currentInputs) &&
  /powerHolds\(g, p\?\.charging \?: true, p\?\.levelPct \?: 100\)/.test(currentInputs) &&
  ['inputs.settings == g', 'inputs.storageBlocked == storageReserveBlocked', 'inputs.power == holds',
    'inputs.scheduleBlocked == schedule', 'inputs.startupHeldForStop == startupHeldForStop',
    'inputs.network === net?.snapshot', 'initialized && !stopping.get()'].every(part => currentInputs.includes(part)));
check('a changed observation prevents a retry charge after the native capacity reply',
  /refreshTargetSpace \{ releaseInputsCurrent\(inputs\) && shutdownEpoch\.get\(\) == epoch \}[\s\S]*?return synchronized\(this\) \{[\s\S]*?if \(governanceBlocked\(inputs, epoch\)\) false else \{\s*AutoRetry\.countRound/.test(retryOnControl) &&
  /governanceInputsCurrent\(inputs\) && governanceInputs === inputs && shutdownEpoch\.get\(\) == epoch/.test(hostCode));
check('all governance releases check live inputs and a change during JNI ends that pass',
  /if \(!allowed\) return send\(tag, false, force\)\s*if \(staleRelease \|\| !governanceInputsCurrent\(inputs\)\)[\s\S]*?val confirmed = send\(tag, true, force\) \{[\s\S]*?if \(staleRelease\) return false\s*if \(!governanceInputsCurrent\(inputs\)\) \{\s*staleRelease = true\s*return false/.test(rulePass));


check('a stale pass records every release that reached admission before any native reply',
  /val dispatchedAllows = mutableListOf<String>\(\)/.test(hostCode) &&
  /val confirmed = send\(tag, true, force\) \{\s*governanceInputsCurrent\(inputs\)\.also \{ current ->\s*staleRelease = !current\s*if \(current\) dispatchedAllows\.add\(tag\)\s*\}/.test(rulePass) &&
  /canSend\.admitIfReady\([\s\S]*?NativeCore\.nativeSetTransfersAllowed\(true, reason\)/.test(send) &&
  /if \(this\(\)\) call\(block\) else null/.test(admission));
check('the stale pass reasserts each dispatched hold before another evaluation, regardless of its allow reply',
  /if \(staleRelease\) \{\s*if \(REASON_STARTUP in dispatchedAllows\) startupPending = true\s*governanceInputs = null\s*for \(tag in dispatchedAllows\.asReversed\(\)\) send\(tag, false, force = true\)\s*if \(initialized && !stopping\.get\(\)\) scope\.launch \{ evaluateGovernance\(force = false\) \}/.test(hostCode));
const storageHealth = read(A + 'service/StorageHealthDriver.kt');
const capacityAdmission = hostCode.split('private fun capacityAdmission(')[1]?.split('\n    }')[0] ?? '';
check('periodic and receipt capacity updates default to a confirmed live release gate after measurement',
  /fun refreshTargetSpace\(\): Map<String, Any\?> = refreshTargetSpace\(capacityAdmission\(\)\)/.test(hostCode) &&
  /canPublish: \(\) -> Boolean = capacityAdmission\(\)/.test(spacePublish) &&
  /val inputs = confirmedReleaseInputs\s*return \{ releaseInputsCurrent\(inputs\) \}/.test(capacityAdmission) &&
  /inputs != null && governanceInputsCurrent\(inputs\) && confirmedReleaseInputs === inputs/.test(hostCode));
check('the storage guard installs a stricter reserve before publishing and clears only after acknowledged capacity',
  /if \(next == true && !reserveBlocked\)[\s\S]*?EngineHost\.setStorageReserveBlocked\(true\)[\s\S]*?val fs = EngineHost\.refreshTargetSpace\(\)[\s\S]*?if \(next == false && reserveBlocked && fs\["ok"\] == true\)[\s\S]*?EngineHost\.setStorageReserveBlocked\(false\)/.test(storageHealth));
check('restored native caps are read before startup admits transfers and still compared outside speed windows',
  /if \(!restoreGlobalLimits\(\)\) return Json\.failure[\s\S]*?lastPushedLimits = null[\s\S]*?initialized = true/.test(startEngine) &&
  /call \{ NativeCore\.nativeGetEffectiveConfig\(\) \}\.takeIf\(::isOk\)/.test(hostCode) &&
  /inputs\.limits == effectiveLimits\(st\)/.test(currentInputs) &&
  /lastPushedLimits == limits \|\| isOk\(pushLimits\(limits\)\)/.test(hostCode));
check('a limit failure or stale input cannot release an ordinary hold or startup',
  /if \(!fgsHoldConfirmed \|\| !limitsApplied\) return false\s*val confirmed = send\(tag, true, force\) \{\s*governanceInputsCurrent\(inputs\)/.test(rulePass) &&
  /canSend\.admitIfReady\([\s\S]*?NativeCore\.nativeSetTransfersAllowed\(true, reason\)/.test(send) &&
  /val reply = call \{ NativeCore\.nativeSetGlobalLimits\(down, up\) \}\s*lastPushedLimits = limits\.takeIf \{ isOk\(reply\) \}/.test(hostCode) &&
  /val limitsReady = !staleRelease && limitsApplied[\s\S]*?if \(applied && timeoutApplied && limitsReady\) \{\s*confirmedReleaseInputs = governanceInputs\?\.takeIf \{ lastAllowed\[REASON_STARTUP\] == true \}/.test(hostCode));
check('automatic health and foreground timeout releases also require confirmed live rules and caps',
  /fun setHealth\(id: String, tag: String\): Map<String, Any\?> \{\s*val res = if \(tag\.isBlank\(\)\) \{\s*val canRelease = \{ releaseInputsCurrent\(confirmedReleaseInputs\) \}\s*withTorrentStart\(id\) \{\s*canRelease\.admitIfReady \{ NativeCore\.nativeSetHealth\(id, tag\) \}/.test(hostCode) &&
  /val timeoutApplied = fgsHoldConfirmed && \(inputs\.fgsTimeout\.blocked \|\|\s*\(applied && lastAllowed\[REASON_STARTUP\] == true && sendRule\(REASON_FGS_TIMEOUT, true\)\)\)/.test(hostCode) &&
  /if \(staleRelease \|\| !governanceInputsCurrent\(inputs\)\)[\s\S]*?if \(!fgsHoldConfirmed \|\| !limitsApplied\) return false/.test(rulePass));
const platformConfig = hostCode.split('internal fun applyRunningConfig(')[1]?.split('\n    }')[0] ?? '';
check('warm init uses the guarded config apply with effective caps instead of writing raw globals',
  /if \(initialized\) \{\s*val applied = applyRunningConfig\(snake\)/.test(hostCode) &&
  /captureGlobalLimits\(snake\)/.test(platformConfig) &&
  /evaluateGovernance\(force = false\)\s*val inputs = confirmedReleaseInputs\s*val limits = inputs\?\.limits \?: return@synchronized rulesChanged\(\)/.test(platformConfig) &&
  /effective\["download_limit_bps"\] = limits.first\s*effective\["upload_limit_bps"\] = limits.second/.test(platformConfig) &&
  /releaseInputsCurrent\(inputs\)/.test(platformConfig) && /confirmedReleaseInputs = null/.test(platformConfig) &&
  /admitting \{[\s\S]*?NativeCore\.nativeApplyConfig\(json\)/.test(platformConfig));
check('reminder: AutoRetry needs confirmed startup and every recorded rule allowed before counting a round or calling Rust',
  /synchronized\(this\) \{[^{}]*lastAllowed\.clear\(\)\s*initialized = true\s*\}/.test(startEngine) &&
  /val limitsReady = !staleRelease && limitsApplied/.test(hostCode) &&
  /if \(applied && timeoutApplied && limitsReady\) \{\s*confirmedReleaseInputs = governanceInputs\?\.takeIf \{ lastAllowed\[REASON_STARTUP\] == true \}/.test(hostCode) && /lastAllowed\[REASON_STARTUP\] != true/.test(blocked) &&
  /NetworkRules\.holdsLinks\(lastAllowed\)/.test(blocked) &&
  /answers\.any \{ \(tag, allowed\) -> tag != "seed_metered" && allowed != true \}/.test(rules) && /!retryInputsCurrent\(inputs, epoch\)/.test(blocked) &&
  /!releaseInputsCurrent\(inputs\)/.test(blocked) &&
  /val chargeIfAllowed = \{\s*if \(governanceBlocked\(inputs, epoch\)\) false else \{\s*AutoRetry\.countRound\(c, id\)\s*true\s*\}\s*\}\s*val res = copying\.startRows\(targets\) \{\s*chargeIfAllowed\.admitIfReady \{ NativeCore\.nativeRetryDownload\(id, true\) \}\s*\} \?: return null/.test(retryAdmission) &&
  (retryAdmission.match(/AutoRetry\.countRound\(/g) ?? []).length === 1 &&
  (retryAdmission.match(/NativeCore\.nativeRetryDownload\(/g) ?? []).length === 1 &&
  !retryAdmission.includes('lifecycleLock'));
check('network, power, storage, settings and stop inputs published before dispatch veto a stale retry',
  /val list = call \{ NativeCore\.nativeListTorrents\(\) \}[\s\S]*?return synchronized\(this\)/.test(retryOnControl) &&
  /fun governanceBlocked\(inputs: GovernanceInputs, epoch: Long\): Boolean =[\s\S]*?!retryInputsCurrent\(inputs, epoch\)/.test(hostCode) &&
  /governanceInputsCurrent\(inputs\) && governanceInputs === inputs && shutdownEpoch\.get\(\) == epoch/.test(hostCode) &&
  /val g = governance\s*val p = power\s*val holds = powerHolds\(g, p\?\.charging \?: true, p\?\.levelPct \?: 100\)\s*return initialized && !stopping\.get\(\) && inputs\.settings == g && inputs\.storageBlocked == storageReserveBlocked &&\s*inputs\.power == holds && inputs\.scheduleBlocked == schedule && inputs\.limits == effectiveLimits\(st\) &&\s*inputs\.startupHeldForStop == startupHeldForStop && inputs\.fgsTimeout == fgsTimeout\(c\) &&\s*inputs\.network === net\?\.snapshot/.test(liveInputs) &&
  /data class PowerHolds\(val battery: Boolean, val charging: Boolean\)/.test(hostCode) &&
  /val holds = powerHolds\(g, charging, level\)\s*val batteryBlocked = holds\.battery\s*val chargingBlocked = holds\.charging/.test(hostCode) &&
  /val observedNetwork = net\?\.snapshot[\s\S]*?val inputs = GovernanceInputs\(\s*observedNetwork,[\s\S]*?governanceInputs = inputs[\s\S]*?rules\.applyTo\(/.test(host));
check('guarded release compares both live effective caps even if the pause verdict is unchanged',
  /inputs\.limits == effectiveLimits\(st\)/.test(liveInputs) &&
  /ScheduleEvaluator\.effectiveLimit\(down, st\?\.downBps\)[\s\S]*?ScheduleEvaluator\.effectiveLimit\(up, st\?\.upBps\)/.test(hostCode) &&
  /val confirmed = send\(tag, true, force\) \{\s*governanceInputsCurrent\(inputs\)/.test(rulePass));
check('every allow requires the effective limits to have been accepted by Rust',
  /if \(!fgsHoldConfirmed \|\| !limitsApplied\) return false\s*val confirmed = send\(tag, true, force\)/.test(rulePass) &&
  /val limitsApplied by lazy\(LazyThreadSafetyMode\.NONE\) \{ inputs\.limits\?\.let\(::applyLimits\) == true \}/.test(hostCode) &&
  /fun applyLimits\(limits: Pair<Long, Long>\): Boolean =\s*lastPushedLimits == limits \|\| isOk\(pushLimits\(limits\)\)/.test(hostCode) &&
  /lastPushedLimits = limits\.takeIf \{ isOk\(reply\) \}/.test(hostCode));
const setLimits = hostCode.split('fun setGlobalLimits(')[1]?.split('\n    }')[0] ?? '';
check('a successful user limit change keeps AutoRetry current without another governance event',
  /confirmedReleaseInputs = null\s*val limits = checkNotNull\(effectiveLimits\(ctx\?\.let \{ ScheduleManager\.state\(it\) \}\)\)\s*val reply = pushLimits\(limits\)/.test(setLimits) &&
  /if \(isOk\(reply\)\) evaluateGovernance\(force = false, retry = true\)\s*else if \(initialized\) scheduleGovernanceRetry\(\)/.test(setLimits));
check('a schedule boundary or a persisted hold before dispatch vetoes a stale retry',
  /val st = c\?\.let \{ ScheduleManager\.state\(it\) \}\s*val held = c != null && ScheduleManager\.isHeld\(c\)\s*val schedule = st\?\.let \{ it\.paused \|\| held \}/.test(liveInputs) &&
  /inputs\.scheduleBlocked == schedule &&/.test(liveInputs) &&
  /val st = c\?\.let \{ ScheduleManager\.state\(it\) \}\s*val held = c != null && ScheduleManager\.isHeld\(c\)\s*val storageBlocked = storageReserveBlocked\s*val scheduleBlocked = st\?\.let \{ it\.paused \|\| held \}/.test(hostCode) &&
  /val inputs = GovernanceInputs\(\s*observedNetwork, g, holds, storageBlocked, scheduleBlocked, startupHeldForStop, effectiveLimits\(st\), fgsTimeout\(c\)/.test(hostCode));
check('an eligible AutoRetry attempt can reconcile an unconfirmed rule once after the burst, then rechecks admission',
  /if \(!AutoRetry\.retryable\(d\)\) return false\s*synchronized\(this\) \{\s*if \(!retryInputsCurrent\(inputs, epoch\)\) return null\s*retryUnconfirmedGovernance\(\)\s*if \(governanceBlocked\(inputs, epoch\)\) return null/.test(retryOnControl) &&
  /chargeIfAllowed\.admitIfReady\s*\{\s*NativeCore\.nativeRetryDownload\(id, true\)\s*\}/.test(retryAdmission) &&
  (retryOnControl.match(/retryUnconfirmedGovernance\(/g) ?? []).length === 1 &&
  !retryOnControl.includes('scheduleGovernanceRetry('));
const foreground = hostCode.split('fun onForeground() {')[1]?.split('\n    }')[0] ?? '';
const recoveryPass = hostCode.split('private fun retryUnconfirmedGovernance() {')[1]?.split('\n    }')[0] ?? '';
check('foreground entry recovers unresolved governance for restored torrents without an eligible link',
  /val enteringForeground = !appInForeground\s*appInForeground = true/.test(foreground) &&
  /if \(enteringForeground && initialized\) scope\.launch \{ retryUnconfirmedGovernance\(\) \}/.test(foreground) &&
  /if \(canRetryUnconfirmedGovernance\(\)\) \{\s*evaluateGovernance\(force = false\)\s*\}/.test(recoveryPass) &&
  /val observedNetwork = net\?\.snapshot[\s\S]*?governanceInputsCurrent\(inputs\)/.test(hostCode) &&
  (recoveryPass.match(/evaluateGovernance\(/g) ?? []).length === 1 &&
  !/nativeListTorrents|AutoRetry|scheduleGovernanceRetry/.test(recoveryPass));
check('duplicate link readings keep their identity and a default switch publishes a new observation',
  /internal val snapshot: NetworkLink get\(\) = if \(callback == null\) unmonitored else current/.test(mgr) &&
  /publishSnapshot\(link, switched \|\| gained\)\s*onChanged\(\)/.test(mgr) &&
  /if \(newObservation \|\| current != link\) current = link/.test(mgr));
check('device holds share the same pass and the service owns schedule resume',
  /val limitsApplied by lazy\(LazyThreadSafetyMode\.NONE\) \{ inputs\.limits\?\.let\(::applyLimits\) == true \}/.test(hostCode) &&
  /if \(!fgsHoldConfirmed \|\| !limitsApplied\) return false/.test(rulePass) &&
  ruleOrder.includes('startupTag = if (releaseStartup) REASON_STARTUP else null') &&
  host.includes('batteryBlocked = batteryBlocked,') && host.includes('chargingBlocked = chargingBlocked,') &&
  host.includes('storageBlocked = storageBlocked,') &&
  rules.includes('storageBlocked: Boolean = false') &&
  host.includes('scheduleBlocked = st?.let { it.paused || held }') &&
  /if \(held && !st\.paused\) \{\s*News\.tryAdmitting\(afterNotification = \{ scope\.launch \{ evaluateGovernance\(force = false, retry = true\) \} \}\) \{\s*ScheduleManager\.requestResumeIfAllowed\(c\)/.test(hostCode));
check('the retry job wakes at most three times and only a changed input can start a fresh burst',
  /val inputsChanged = force \|\| inputs != governanceInputs \|\| observedNetwork !== governanceInputs\?\.network/.test(host) &&
  /if \(inputsChanged \|\| retry \|\| canRetryUnconfirmedGovernance\(\)\) \{[\s\S]*?val limitsReady = !staleRelease && limitsApplied[\s\S]*?if \(applied && timeoutApplied && limitsReady\) \{[\s\S]*?confirmedReleaseInputs = governanceInputs\?\.takeIf \{ lastAllowed\[REASON_STARTUP\] == true \}[\s\S]*?cancelGovernanceRetry\(\)\s*\} else if \(inputsChanged\) scheduleGovernanceRetry\(\)/.test(host) &&
  /if \(governanceRetryJob\?\.isActive == true\) return\s+governanceRetryJob = scope.launch/.test(host) &&
  /for \(wait in longArrayOf\(1_000L, 2_000L, 4_000L\)\) \{\s+delay\(wait\)\s+synchronized\(lifecycleLock\) \{\s+if \(!isActive \|\| !initialized\) return@launch\s+evaluateGovernance\(force = false, retry = true\)/.test(host));
const scheduleTick = hostCode.split('private fun scheduleTick() {')[1]?.split('\n    }')[0] ?? '';
const retryUnconfirmed = hostCode.split('private fun canRetryUnconfirmedGovernance()')[1]?.split('\n\n')[0] ?? '';
// The reminder branch retries unconfirmed caps even when a pending Stop keeps startup held.
// A null pushed limit is the storage branch's unconfirmed-limit representation.
const retryBeforeStopGate = retryUnconfirmed.split('!startupHeldForStop')[0];
check('unconfirmed speed limits remain retryable while a pending Stop holds startup',
  /initialized && !stopping\.get\(\) && governanceRetryJob\?\.isActive != true/.test(retryUnconfirmed) &&
  /(?:!governanceLimitsConfirmed|lastPushedLimits == null)/.test(retryBeforeStopGate));
check('unchanged polls and callbacks can recover an outstanding torrent hold after the burst only',
  /scope\.launch \{ evaluateGovernance\(false\) \}/.test(scheduleTick) &&
  /onChanged = \{ scope\.launch \{ evaluateGovernance\(false\) \} \}/.test(hostCode) &&
  /initialized && !stopping\.get\(\) && governanceRetryJob\?\.isActive != true/.test(retryUnconfirmed) &&
  /lastAllowed\.containsValue\(null\)/.test(retryUnconfirmed) && /startupPending/.test(retryUnconfirmed) &&
  /confirmedReleaseInputs == null/.test(retryUnconfirmed) &&
  /if \(applied && timeoutApplied && limitsReady\) \{\s*confirmedReleaseInputs =/.test(hostCode) &&
  /if \(inputsChanged \|\| retry \|\| canRetryUnconfirmedGovernance\(\)\) \{\s*confirmedReleaseInputs = null\s*if \(inputsChanged\) \{[\s\S]*?val applied = rules\.applyTo\(/.test(hostCode));
check('reminder: unchanged polls and callbacks recover outstanding holds',
  /scope\.launch \{ evaluateGovernance\(false\) \}/.test(scheduleTick) &&
  /onChanged = \{ scope\.launch \{ evaluateGovernance\(false\) \} \}/.test(hostCode) &&
  /initialized && !stopping\.get\(\) && governanceRetryJob\?\.isActive != true/.test(retryUnconfirmed) &&
  /lastAllowed\.containsValue\(null\)/.test(retryUnconfirmed) &&
  /startupPending/.test(retryUnconfirmed) && /confirmedReleaseInputs == null/.test(retryUnconfirmed) &&
  /if \(applied && timeoutApplied && limitsReady\) \{\s*confirmedReleaseInputs =/.test(hostCode) &&
  /if \(inputsChanged \|\| retry \|\| canRetryUnconfirmedGovernance\(\)\) \{\s*confirmedReleaseInputs = null\s*if \(inputsChanged\) \{[\s\S]*?rules\.applyTo\(/.test(hostCode));
check('combined retry measures capacity only after governance and rechecks inside reminder admission before charging',
  /if \(governanceBlocked\(inputs, epoch\)\) return null[\s\S]*?refreshTargetSpace\s*\{\s*releaseInputsCurrent\(inputs\) && shutdownEpoch\.get\(\) == epoch\s*\}[\s\S]*?return synchronized\(this\)/.test(retryOnControl) &&
  /chargeIfAllowed\s*=\s*\{\s*if \(governanceBlocked\(inputs, epoch\)\) false else \{\s*AutoRetry\.countRound\(c, id\)\s*true\s*\}\s*\}/.test(retryOnControl) &&
  /chargeIfAllowed\.admitIfReady\s*\{\s*NativeCore\.nativeRetryDownload\(id, true\)\s*\}/.test(retryOnControl) &&
  (retryOnControl.match(/AutoRetry\.countRound\(/g) ?? []).length === 1 &&
  (retryOnControl.match(/NativeCore\.nativeRetryDownload\(/g) ?? []).length === 1);
check('combined capacity publication validates the captured storage gate inside reminder admission',
  /val pickedJson = Json\.toJson\(StorageManager\.pickedSpaces\(c\)\)/.test(spacePublish) &&
  /canPublish\.admitIfReady\s*\{\s*NativeCore\.nativeSetTargetFree\(bytes \?: -3L, pickedJson\)\s*\}/.test(spacePublish));
check('session replacement and shutdown cancel outstanding governance retries',
  ['cycleSessionLocked', 'shutdownEngineLocked'].every(name =>
    host.split('private fun ' + name + '(')[1].split('\n    }')[0].includes('cancelGovernanceRetry()')));
check('no fake-unvalidated hold is left', !/SWITCH_HOLD_MS|endSwitch/.test(mgr));
check('the manager no longer reads the Wi-Fi name (it needs the location permission Maglev does not ask for)', !/currentSsid|WifiManager/.test(mgr));

// Android reports the current network to every new callback at once. Taken for a gained one, it cleared no_peers the
// moment it was set, and the ten-minute search for peers ran again without end.
const again = read(A + 'ResolveRetryWorker.kt');
check('a torrent that found no one is tried again on a gained network, not on the one it gave up on',
  /val current = try \{\s*cm\.activeNetwork[\s\S]*var validated: Network\? = current[\s\S]*val gained = ok && validated != network[\s\S]*registerDefaultNetworkCallback\(cb\)/.test(again));
check('the hourly try waits its first hour, and a second request never moves it',
  /PeriodicWorkRequest\.Builder\(ResolveRetryWorker::class\.java, 1, TimeUnit\.HOURS\)\s*\.setInitialDelay\(1, TimeUnit\.HOURS\)/.test(again)
    && /enqueueUniquePeriodicWork\(UNIQUE, ExistingPeriodicWorkPolicy\.KEEP, req\)/.test(again));

async function testProxyWait() {
  const { watchBrowserProxy } = require('../components/browser/watchBrowserProxy.ts');
  let complete;
  const native = new Promise(resolve => { complete = resolve; });
  const notices = [];
  const turn = () => new Promise(resolve => setTimeout(resolve, 5));
  const stop = watchBrowserProxy(() => native, state => notices.push(state), 0);
  await turn();
  check('a delayed native route stays hidden while Android is still installing it',
    notices.join() === 'timeout' && gate.includes("ready?.state === 'timeout'") && gate.includes('|| timedOut ? undefined'));
  complete(true);
  await turn();
  check('late confirmation for the same mounted route can recover', notices.join() === 'timeout,ready');
  stop();

  const stale = [];
  let finish;
  const blocked = new Promise(resolve => { finish = resolve; });
  const cancel = watchBrowserProxy(() => blocked, state => stale.push(state), 1000);
  await Promise.resolve();
  cancel();
  let calls = 0;
  const fresh = [];
  const close = watchBrowserProxy(async () => { calls++; return false; }, state => fresh.push(state), 0);
  await turn();
  check('changing routes never overlaps pending Android operations', calls === 0 && fresh.join() === 'timeout');
  finish(true);
  await turn();
  check('an old route never unlocks the new page', !stale.length && calls === 1 && fresh.join() === 'timeout,failed');
  close();
}

testProxyWait().then(() => {
  if (failed) {
    console.log(`\n${failed} check(s) failed`);
    process.exitCode = 1;
  } else console.log('\nnetwork-change: all checks passed');
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
