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

const A = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
const native = read(A + 'NativeCore.kt');
const host = read(A + 'EngineHost.kt');
const hostCode = host.replace(/^[ \t]*\/\/[^\n]*\n/gm, '');
const mgr = read(A + 'network/NetworkGovernanceManager.kt');
const jni = read('native/maglev-core/src/jni.rs');
const engine = readRustModule('native/maglev-core/src/engine.rs');
const drv = readRustModule('native/maglev-core/src/http_dl/driver.rs');

check('Kotlin declares nativeNetworkChanged(): String', /@JvmStatic external fun nativeNetworkChanged\(\): String/.test(native));
const sig = jni.match(/pub extern "system" fn Java_com_maglev_engine_NativeCore_nativeNetworkChanged\(([^)]*)\)\s*->\s*jstring/);
check('jni.rs exports Java_com_maglev_engine_NativeCore_nativeNetworkChanged returning jstring', !!sig);
check('jni.rs takes only env and class (no extra arguments)', !!sig && sig[1].split(',').filter((x) => x.trim()).length === 2);
check('jni.rs calls Engine::network_changed', /e\.network_changed\(\)/.test(jni));
check('Engine forwards to downloads.network_changed', /fn network_changed\(&self\)[\s\S]{0,200}self\.downloads\.network_changed\(\)/.test(engine));
check('Downloads::network_changed restarts Downloading and Resolving tasks', /pub fn network_changed[\s\S]{0,900}State::Downloading[\s\S]{0,200}State::Resolving/.test(drv));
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
check('the tested rule order reaches each native tick, including forced startup',
  host.includes('val rules = networkRules(g, n)') &&
  /rules\.applyTo\([\s\S]*?\) \{ tag, allowed ->[\s\S]*?send\(tag, allowed, force\)/.test(host) &&
  host.includes('val ok = isOk(call { NativeCore.nativeSetTransfersAllowed(allowed, reason) })') &&
  rules.includes('send("wifi_only", allow)') && rules.includes('send("vpn_required", allow)'));
check('startup stays held if the default changes after the rule sends and before the startup allow',
  /startupTag = if \(releaseStartup\) REASON_STARTUP else null,\s*\) \{ tag, allowed ->\s*val startupAllow = tag == REASON_STARTUP && allowed\s*if \(startupAllow && observedNetwork !== net\?\.snapshot\) return@applyTo false\s*val confirmed = send\(tag, allowed, force\)/.test(hostCode) &&
  /return installed && \(startupTag == null \|\| send\(startupTag, true\)\)/.test(rules));
check('a switch during the startup JNI call reasserts startup and queues a fresh pass despite the reply',
  /val confirmed = send\(tag, allowed, force\)\s*if \(startupAllow && observedNetwork !== net\?\.snapshot\) \{\s*send\(tag, false, force = true\)\s*scope\.launch \{ evaluateGovernance\(force = false\) \}\s*return@applyTo false\s*\}\s*confirmed\s*\}\s*if \(releaseStartup && applied\) startupPending = false/.test(hostCode) &&
  /onChanged = \{ scope\.launch \{ evaluateGovernance\(false\) \} \}/.test(hostCode));
const send = host.split('private fun send(')[1]?.split('\n    }')[0] ?? '';
check('a failed rule update leaves just that rule unconfirmed and eligible to be sent again',
  /private val lastAllowed = HashMap<String, Boolean\?>\(\)/.test(host) &&
  /if \(!force && lastAllowed\[reason\] == allowed\) return true[\s\S]*?nativeSetTransfersAllowed[\s\S]*?lastAllowed\[reason\] = if \(ok\) allowed else null/.test(send) &&
  !/lastAllowed\.(remove|clear)\(/.test(send));
const startEngine = host.split('private fun startEngine(')[1]?.split('\n    }')[0] ?? '';
const retryOnControl = hostCode.split('private fun retryOnControl(')[1]?.split('\n    }')[0] ?? '';
const retryAdmission = retryOnControl.split('return synchronized(this) {')[1] ?? '';
check('AutoRetry needs confirmed startup and every recorded rule allowed before counting a round or calling Rust',
  /synchronized\(this\) \{[^{}]*lastAllowed\.clear\(\)\s*initialized = true\s*\}/.test(startEngine) &&
  /fun governanceBlocked\(\): Boolean =\s*!initialized \|\| lastAllowed\[REASON_STARTUP\] != true \|\| lastAllowed\.values\.any \{ it != true \}/.test(host) &&
  /if \(governanceBlocked\(\)\) return null\s*AutoRetry\.countRound\(c, id\)\s*val res = call \{ NativeCore\.nativeRetryDownload\(id, true\) \}/.test(retryAdmission));
check('a default published after list read invalidates AutoRetry before its queued evaluation can run',
  /val list = call \{ NativeCore\.nativeListTorrents\(\) \}[\s\S]*?return synchronized\(this\)/.test(retryOnControl) &&
  /if \(governanceBlocked\(\)\) return null\s*AutoRetry\.countRound/.test(retryAdmission) &&
  /fun governanceBlocked\(\): Boolean =[^}]+\}\s*\|\|\s+governanceInputs\?\.network !== net\?\.snapshot/.test(host) &&
  /val observedNetwork = net\?\.snapshot[\s\S]*?val inputs = GovernanceInputs\(\s*observedNetwork,[\s\S]*?governanceInputs = inputs[\s\S]*?val applied = rules\.applyTo\(/.test(host));
check('an eligible AutoRetry attempt can reconcile an unconfirmed rule once after the burst, then rechecks admission',
  /if \(!AutoRetry\.retryable\(d\)\) return false\s*return synchronized\(this\)/.test(retryOnControl) &&
  /^\s*retryUnconfirmedGovernance\(\)\s*if \(governanceBlocked\(\)\) return null\s*AutoRetry\.countRound/.test(retryAdmission) &&
  (retryAdmission.match(/retryUnconfirmedGovernance\(/g) ?? []).length === 1 &&
  !retryAdmission.includes('scheduleGovernanceRetry('));
const foreground = hostCode.split('fun onForeground() {')[1]?.split('\n    }')[0] ?? '';
const recoveryPass = hostCode.split('private fun retryUnconfirmedGovernance() {')[1]?.split('\n    }')[0] ?? '';
check('foreground entry recovers unresolved governance for restored torrents without an eligible link',
  /val enteringForeground = !appInForeground\s*appInForeground = true/.test(foreground) &&
  /if \(enteringForeground && initialized\) scope\.launch \{ retryUnconfirmedGovernance\(\) \}/.test(foreground) &&
  /if \(canRetryUnconfirmedGovernance\(\) && governanceInputs\?\.network === net\?\.snapshot\) \{\s*evaluateGovernance\(force = false\)\s*\}/.test(recoveryPass) &&
  (recoveryPass.match(/evaluateGovernance\(/g) ?? []).length === 1 &&
  !/nativeListTorrents|AutoRetry|scheduleGovernanceRetry/.test(recoveryPass));
check('duplicate link readings keep their identity and a default switch publishes a new observation',
  /internal val snapshot: NetworkLink get\(\) = if \(callback == null\) unmonitored else current/.test(mgr) &&
  /publishSnapshot\(link, switched \|\| gained\)\s*onChanged\(\)/.test(mgr) &&
  /if \(newObservation \|\| current != link\) current = link/.test(mgr));
const startupLimits = host.indexOf('if (releaseStartup && st != null) applyLimits(st, force)');
check('device holds share the same pass and the service owns schedule resume',
  startupLimits > 0 && startupLimits < host.indexOf('val applied = rules.applyTo(') &&
  host.includes('batteryBlocked = batteryBlocked,') && host.includes('chargingBlocked = chargingBlocked,') &&
  host.includes('storageBlocked = storageBlocked,') &&
  rules.includes('storageBlocked: Boolean = false') &&
  host.includes('scheduleBlocked = st?.let { it.paused || held }') &&
  host.includes('if (held && !st.paused) ScheduleManager.requestResumeIfAllowed(c)'));
check('the retry job wakes at most three times and only a changed input can start a fresh burst',
  /val inputsChanged = force \|\| inputs != governanceInputs \|\| observedNetwork !== governanceInputs\?\.network/.test(host) &&
  /if \(inputsChanged \|\| retry \|\| canRetryUnconfirmedGovernance\(\)\) \{[\s\S]*?if \(applied\) cancelGovernanceRetry\(\) else if \(inputsChanged\) scheduleGovernanceRetry\(\)/.test(host) &&
  /if \(governanceRetryJob\?\.isActive == true\) return\s+governanceRetryJob = scope.launch/.test(host) &&
  /for \(wait in longArrayOf\(1_000L, 2_000L, 4_000L\)\) \{\s+delay\(wait\)\s+synchronized\(lifecycleLock\) \{\s+if \(!isActive \|\| !initialized\) return@launch\s+evaluateGovernance\(force = false, retry = true\)/.test(host));
const scheduleTick = hostCode.split('private fun scheduleTick() {')[1]?.split('\n    }')[0] ?? '';
check('unchanged polls and callbacks can recover an outstanding torrent hold after the burst only',
  /scope\.launch \{ evaluateGovernance\(false\) \}/.test(scheduleTick) &&
  /onChanged = \{ scope\.launch \{ evaluateGovernance\(false\) \} \}/.test(hostCode) &&
  /private fun canRetryUnconfirmedGovernance\(\): Boolean =\s*initialized && !stopping\.get\(\) && governanceRetryJob\?\.isActive != true &&\s*\(lastAllowed\.containsValue\(null\) \|\| \(startupPending && !startupHeldForStop\)\)/.test(hostCode) &&
  /if \(inputsChanged \|\| retry \|\| canRetryUnconfirmedGovernance\(\)\) \{\s*if \(inputsChanged\) \{[\s\S]*?val applied = rules\.applyTo\(/.test(hostCode));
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

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\nnetwork-change: all checks passed');
