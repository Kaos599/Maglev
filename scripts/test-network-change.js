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
  /rules\.applyTo\([\s\S]*?\) \{ tag, allowed -> send\(tag, allowed, force\) \}/.test(host) &&
  host.includes('val ok = isOk(call { NativeCore.nativeSetTransfersAllowed(allowed, reason) })') &&
  host.includes('if (ok) lastAllowed[reason] = allowed else lastAllowed.remove(reason)') &&
  rules.includes('send("wifi_only", allow)') && rules.includes('send("vpn_required", allow)'));
const startupLimits = host.indexOf('if (releaseStartup && st != null) applyLimits(st, force)');
check('device holds share the same pass and the service owns schedule resume',
  startupLimits > 0 && startupLimits < host.indexOf('val applied = rules.applyTo(') &&
  host.includes('batteryBlocked = batteryBlocked,') && host.includes('chargingBlocked = chargingBlocked,') &&
  host.includes('storageBlocked = storageBlocked,') &&
  rules.includes('storageBlocked: Boolean = false') &&
  host.includes('scheduleBlocked = st?.let { it.paused || held }') &&
  host.includes('if (held && !st.paused) ScheduleManager.requestResumeIfAllowed(c)'));
check('failed passes get one bounded retry job, including on a stable network',
  host.includes('if (applied) cancelGovernanceRetry() else scheduleGovernanceRetry()') &&
  /if \(governanceRetryJob\?\.isActive == true\) return\s+governanceRetryJob = scope.launch/.test(host) &&
  /for \(wait in longArrayOf\(1_000L, 2_000L, 4_000L\)\) \{\s+delay\(wait\)\s+synchronized\(lifecycleLock\) \{\s+if \(!isActive \|\| !initialized\) return@launch\s+evaluateGovernance\(force = false\)/.test(host));
check('session replacement and shutdown cancel outstanding governance retries',
  ['cycleSessionLocked', 'shutdownEngineLocked'].every(name =>
    host.split('private fun ' + name + '(')[1].split('\n    }')[0].includes('cancelGovernanceRetry()')));
check('no fake-unvalidated hold is left', !/SWITCH_HOLD_MS|endSwitch/.test(mgr));
check('the manager no longer reads the Wi-Fi name (it needs the location permission Maglev does not ask for)', !/currentSsid|WifiManager/.test(mgr));

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\nnetwork-change: all checks passed');
