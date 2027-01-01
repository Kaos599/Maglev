#!/usr/bin/env node
// restartEngine, the blocklist status and the VPN rule at start. Static checks on the TS,
// Kotlin and Rust sources (Rust and Gradle are never run locally; CI compiles them). Rust unit tests cover the logic.
const fs = require('fs');
const { readRustModule } = require('./lib/rust-module');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}
/** Body of the Kotlin function whose declaration matches `re`, by brace counting. */
function body(src, re) {
  const m = re.exec(src);
  if (!m) return '';
  const start = src.indexOf('{', m.index);
  let depth = 0;
  for (let j = start; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) return src.slice(start, j + 1);
  }
  return src.slice(start);
}

const types = read('modules/maglev-engine/src/MaglevEngine.types.ts');
const bridge = read('modules/maglev-engine/src/MaglevNativeBridge.ts');
const mock = read('modules/maglev-engine/src/MaglevMockEngine.ts');
const host = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt');
const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
const nativeCore = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/NativeCore.kt');
const jni = read('native/maglev-core/src/jni.rs');
const engine = readRustModule('native/maglev-core/src/engine.rs');
const config = read('native/maglev-core/src/config.rs');

console.log('TS API and types');
check('EffectiveConfig extends NativeConfig with restartPending and blocklist',
  /export interface EffectiveConfig extends NativeConfig \{[^}]*restartPending: boolean;[^}]*blocklist: BlocklistStatus;/s.test(types));
check('BlocklistStatus is { state: off | on | unreadable, rules: number }',
  /export type BlocklistState = 'off' \| 'on' \| 'unreadable';/.test(types) && /export interface BlocklistStatus \{\s*state: BlocklistState;[^}]*rules: number;/s.test(types));
check('MaglevEngineApi has restartEngine(): Promise<EngineResult>', /restartEngine\(\): Promise<EngineResult>;/.test(types));
check('getEffectiveConfig returns EffectiveConfig', /getEffectiveConfig\(\): Promise<EngineResult<EffectiveConfig>>;/.test(types));
check('bridge forwards restartEngine to the native module', /public restartEngine\(\): Promise<EngineResult> \{\s*return this\.route\('restartEngine'\);/.test(bridge));
check('restartEngine is a read-class method (never auto-restarts on NOT_INITIALIZED)',
  /export const READ_METHODS[^;]*'restartEngine'/s.test(bridge));
check('bridge maps restart_pending to restartPending and normalises blocklist', /export function toEffectiveConfig/.test(bridge)
  && /restartPending: restart_pending === true/.test(bridge) && /'on' \|\| b\.state === 'unreadable'/.test(bridge));
check('mock engine implements restartEngine with an INVALID_STATE guard', /async restartEngine\(\)/.test(mock) && /restartRunning\) return fail\('INVALID_STATE'/.test(mock));
const mockConfig = body(mock, /async getEffectiveConfig\(\)/);
check('mock reports restartPending and distinguishes an unreadable list from no list',
  /state:\s*cfg\.ip_filter_path\s*\?\s*'unreadable'\s*:\s*'off',\s*rules:\s*0/.test(mockConfig)
  && /return \{ ok: true, \.\.\.cfg, restartPending, blocklist \}/.test(mockConfig));

console.log('Kotlin wiring');
check('module exposes AsyncFunction("restartEngine") calling EngineHost.restartEngine', /AsyncFunction\("restartEngine"\)[\s\S]{0,200}EngineHost\.restartEngine\(\)/.test(mod));
check('NativeCore declares nativeSetNetworkOff and Rust exports it',
  /external fun nativeSetNetworkOff\(off: Boolean\): String/.test(nativeCore) && /Java_com_maglev_engine_NativeCore_nativeSetNetworkOff/.test(jni));
const restart = body(host, /fun restartEngine\(\)/);
check('restartEngine fails with INVALID_STATE while one runs (compare-and-set flag)', /compareAndSet\(false, true\)/.test(restart) && /"INVALID_STATE"/.test(restart) && /restarting\.set\(false\)/.test(restart));
const cycle = body(host, /private fun cycleSessionLocked\(\)/);
check('restart stops the Rust session (nativeShutdown) then starts again from the saved config',
  cycle.indexOf('nativeShutdown') > 0 && cycle.lastIndexOf('startEngine("")') > cycle.indexOf('nativeShutdown'));
check('restart does not touch the service, the wanted flag or the user-shutdown flag', !/stopService|setWanted|KEY_USER_SHUTDOWN/.test(cycle));
check('restart refreshes telemetry (forceEmit + pollNow)', /forceEmit = true/.test(cycle) && /pollNow\(\)/.test(cycle));

console.log('Start order: governance before transfers');
const start = body(host, /private fun startEngine\(/);
const iWatch = start.indexOf('startGovernanceWatchers(c)');
const iOff = start.indexOf('nativeSetNetworkOff(networkOff)');
const iInit = start.indexOf('NativeCore.nativeInit(');
const iEval = start.indexOf('evaluateGovernance(force = true)');
const pass = body(host, /private fun evaluateGovernance\(force: Boolean, retry: Boolean = false\)/);
const iPoll = start.indexOf('startPolling()');
check('network watcher starts before the session is created', iWatch > 0 && iWatch < iInit);
check('network-off is decided before nativeInit', iOff > 0 && iOff < iInit);
check('startup is armed only after pending Stop and before polling',
  iInit < start.indexOf('startupHeldForStop = !runPendingStop(c)') &&
  start.indexOf('startupHeldForStop = !runPendingStop(c)') < iEval && iEval < iPoll &&
  start.indexOf('startupPending = false') < start.indexOf('initialized = true') &&
  start.includes('startupPending = false'));
check('only a successful governance pass can release startup, including retries',
  pass.includes('if (force) startupPending = true') &&
  pass.includes('val releaseStartup = startupPending && !startupHeldForStop') &&
  pass.includes('val applied = rules.applyTo(') &&
  pass.includes('startupTag = if (releaseStartup) REASON_STARTUP else null') &&
  pass.includes('if (releaseStartup && applied && !staleRelease) startupPending = false') &&
  !host.includes('nativeSetTransfersAllowed(true, REASON_STARTUP)'));
check('Rust holds every transfer with "startup" from engine creation until Kotlin releases it',
  /pub const STARTUP_HOLD: &str = "startup"/.test(engine) && /blocked\.push\(STARTUP_HOLD\.to_string\(\)\)/.test(engine) && /REASON_STARTUP = "startup"/.test(host));

console.log('VPN rule');
const vpn = body(host, /private fun vpnBlockedNow\(\)/);
const networkRules = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/network/NetworkRules.kt');
check('unknown network blocks the VPN rule (no watcher, no callback, no network)',
  vpn.includes('return networkRules().vpnBlocked') && host.includes('net?.snapshot ?: NetworkLink()') &&
  networkRules.includes('val known = n.monitoring && n.connected') &&
  networkRules.includes('val vpnBlocked = vpnOnly && !(known && n.vpn)'));
check('startup and evaluateGovernance share the VPN verdict',
  pass.includes('val rules = networkRules(g, n)') && pass.includes('setBlock("vpn_required", rules.vpnBlocked, null)') &&
  host.includes('NetworkRules(n, g.wifiOnly, g.vpnOnly, g.seedOnMobileData)'));
check('Wi-Fi only and portal holds require a monitored network',
  networkRules.includes('val portal = known && n.captivePortal') &&
  networkRules.includes('val wifiHeld = wifiOnly && (metered || offline)') &&
  networkRules.includes('val metered = known && !n.unmeteredLink') &&
  networkRules.includes('val offline = n.monitoring && !n.connected'));
check('the VPN verdict drives the network-off session', /reconcileNetworkOff\(networkOffWanted\(\)\)/.test(pass));
const wanted = body(host, /private fun networkOffWanted\(\)/);
check('no network at all keeps the current session (a Wi-Fi handoff does not cycle it)', /!n\.connected\) return networkOffApplied/.test(wanted));
check('a failed cycle retries with back-off', /scheduleEngineRetryLocked\(\)/.test(body(host, /private fun cycleSessionLocked\(\)/)) && /ENGINE_RETRY_BACKOFF_MS/.test(host));
const recon = body(host, /private fun reconcileNetworkOff\(/);
check('network-off cycle is debounced and reuses the restart path', /delay\(NETWORK_OFF_DEBOUNCE_MS\)/.test(recon) && /cycleSessionLocked\(\)/.test(recon));
check('Rust builds the session without DHT, listener, LSD and trackers when network-off',
  /enable_dht && !network_off/.test(engine) && /listen: if network_off \{\s*None/.test(engine) && /disable_trackers: network_off/.test(engine));

console.log('Rust status');
check('effective_config answers restart_pending and blocklist', /pub struct EffectiveConfig/.test(engine) && /restart_pending: bool/.test(engine) && /pub blocklist: BlocklistStatus/.test(engine));
check('restart_pending compares the session config with the saved one', /self\.session_config\.restart_required\(&config\)/.test(engine));
check('blocklist status has off / on / unreadable', /enum BlocklistState \{\s*(\/\/\/[^\n]*\n\s*)*Off,[\s\S]*?On,[\s\S]*?Unreadable,/.test(config));

console.log('Speed screen banner and restartReasons parity');
const speed = read('app/settings/speed.tsx');
const banner = read('components/settings/NetworkRestartBanner.tsx');
const toNative = read('modules/maglev-engine/src/toNativeConfig.ts');
check('speed.tsx uses useNetworkStatus and renders NetworkRestartBanner',
  /useNetworkStatus\(\)/.test(speed) && /<NetworkRestartBanner\b/.test(speed));
check('useNetworkStatus changeKey watches settings.network and maxConnectionsPerTorrent (not all of bandwidth)',
  /const changeKey = JSON\.stringify\(\[settings\.network,\s*settings\.bandwidth\.maxConnectionsPerTorrent\]\)/.test(banner));
const rustRestartFields = [...body(config, /pub fn restart_required\(/).matchAll(/self\.(\w+)\s*!=\s*new\.\1/g)].map((m) => m[1]).sort();
const tsRestartFields = [...body(toNative, /export function restartReasons\(/).matchAll(/prev\.(\w+)\s*!==\s*next\.\1/g)].map((m) => m[1]).sort();
check('TS restartReasons matches every field in Rust NativeConfig::restart_required',
  rustRestartFields.length === 8 && JSON.stringify(rustRestartFields) === JSON.stringify(tsRestartFields),
  `rust=${rustRestartFields.join(',')} ts=${tsRestartFields.join(',')}`);

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\nall engine restart checks passed');
