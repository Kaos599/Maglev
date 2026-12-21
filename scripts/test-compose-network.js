#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Network screen (ui/screens/settings/network) and the
 * React Native original (app/settings/network.tsx plus the shared parts it reads:
 * components/settings/SettingsParts.tsx, components/settings/NetworkRestartBanner.tsx,
 * constants/copy.ts networkAdvancedCopy and utils/networkStatus.ts).
 *
 * It checks the copy string by string, the three switch rows in the RN order with their saved
 * keys, the Advanced row and its route, the restart banner's states, the accessibility contract
 * (switch roles, labels, 44 dp targets, focus anchors), and that the screen has one source: the
 * host's SettingsStore and the injected NetworkStatusStore, no kv read of its own, no hex.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by NetworkLogicTest,
 * NetworkSettingsTest and NetworkStatusTest under JUnit (scripts/test-compose-settings-jvm.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/network';
const SETTINGS = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const NAV = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

/** Whether every bracket, brace and paren closes, outside strings and comments. */
function balanced(src) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      if (src.startsWith('"""', i)) {
        const end = src.indexOf('"""', i + 3);
        if (end < 0) return false;
        i = end + 2;
      } else {
        for (i++; i < src.length && src[i] !== '"'; i++) if (src[i] === '\\') i++;
      }
    } else if (c === "'") {
      for (i++; i < src.length && src[i] !== "'"; i++) if (src[i] === '\\') i++;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) return false;
      i = end + 1;
    } else if ('([{'.includes(c)) {
      stack.push(c);
    } else if (')]}'.includes(c)) {
      if (stack.pop() !== pairs[c]) return false;
    }
  }
  return stack.length === 0;
}

/** A TS/Kotlin string literal with its simple escapes resolved, so 'Restarting\u2026' equals 'Restarting…'. */
function unescape(text) {
  return text.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\'/g, "'").replace(/\\"/g, '"');
}

/** `const val NAME = "..."` of a Kotlin file, as name -> value. */
function kotlinConsts(src) {
  return new Map([...src.matchAll(/const val (\w+) = "((?:[^"\\]|\\.)*)"/g)].map((m) => [m[1], unescape(m[2])]));
}

(async () => {
  const rnScreen = read('app/settings/network.tsx');
  const rnBanner = read('components/settings/NetworkRestartBanner.tsx');
  const rnStatus = read('utils/networkStatus.ts');
  const rnCopy = read('constants/copy.ts');
  const rnParts = read('components/settings/SettingsParts.tsx');
  const rnSources = [rnScreen, rnBanner, rnStatus, rnCopy, rnParts].join('\n');

  const ktCopy = read(`${SCREEN}/NetworkCopy.kt`);
  const ktLogic = read(`${SCREEN}/NetworkLogic.kt`);
  const ktScreen = read(`${SCREEN}/NetworkScreen.kt`);
  const ktSettingsState = read(`${DATA}/SettingsState.kt`);
  const ktSettingsStore = read(`${DATA}/SettingsStore.kt`);
  const ktStatus = read(`${DATA}/NetworkStatus.kt`);
  const ktStatusStore = read(`${DATA}/NetworkStatusStore.kt`);
  const ktComposeData = read(`${DATA}/ComposeData.kt`);
  const ktScreens = read(`${NAV}/ComposeScreens.kt`);
  const ktRegistry = read(`${NAV}/RouteRegistry.kt`);
  const ktEngineHost = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt');
  const ktModule = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  const ktAll = [ktCopy, ktLogic, ktScreen].join('\n');

  const settingsTypes = await import(pathToFileURL(path.join(ROOT, 'modules/maglev-engine/src/MaglevSettings.types.ts')).href);

  // --- copy: the inventory ------------------------------------------------------------------
  console.log('Copy: the same words');
  const inventory = [
    'Network',
    'Wi-Fi only',
    'Pause downloads on mobile data.',
    'Share on mobile data',
    "Off: finished torrents stop uploading until you're on Wi-Fi.",
    'Only download over a VPN',
    'Pauses when no VPN is connected.',
    'Advanced',
    'Port, encryption, proxy, peer finding and blocked addresses.',
    'Restart the downloader to apply these changes',
    'Restart',
    'Restarting…',
    'The downloader restarted.',
    "Couldn't restart the downloader. Try again.",
  ];
  const rnNormalized = unescape(rnSources);
  const missingRn = inventory.filter((s) => !rnNormalized.includes(s));
  const missingKt = inventory.filter((s) => !ktAll.includes(s));
  check(
    `every screen string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
    missingRn.length === 0 && missingKt.length === 0,
  );
  // The other direction: every const in the copy file is a string the RN source has.
  const consts = [...kotlinConsts(ktCopy)];
  const strayConsts = consts.filter(([, value]) => !rnNormalized.includes(value));
  check(
    `every NetworkCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    strayConsts.length === 0,
  );
  const unusedConsts = consts.filter(([name]) => !new RegExp(`NetworkCopy\\.${name}\\b`).test(ktAll));
  check(
    `every NetworkCopy const is used by the screen${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    unusedConsts.length === 0,
  );

  // --- the three switch rows -----------------------------------------------------------------
  console.log('Rows: the same three switches, in the same order, on the same keys');
  const rnRows = [...rnScreen.matchAll(/<ListRow\s+title="([^"]+)"\s+subtitle="([^"]+)"\s+accessory=\{sw\('([^']+)', n\.(\w+)/g)].map((m) => ({
    title: m[1],
    subtitle: m[2],
    label: m[3],
    field: m[4],
  }));
  const ktRows = [...ktLogic.matchAll(/NetworkRow\(NetworkToggle\.(\w+), NetworkCopy\.(\w+), NetworkCopy\.(\w+), network\.(\w+)\)/g)].map((m) => ({
    toggle: m[1],
    title: m[2],
    subtitle: m[3],
    field: m[4],
  }));
  const copy = kotlinConsts(ktCopy);
  check(`the RN screen has the three rows (${rnRows.map((r) => r.field).join(', ')})`, rnRows.length === 3);
  check(`the Kotlin rows are the same three (${ktRows.map((r) => r.field).join(', ')})`, ktRows.length === 3 && JSON.stringify(rnRows.map((r) => r.field)) === JSON.stringify(ktRows.map((r) => r.field)));
  check(
    'each row keeps its title and subtitle',
    ktRows.length === 3 && rnRows.every((r, i) => r.title === copy.get(ktRows[i].title) && r.subtitle === copy.get(ktRows[i].subtitle)),
    JSON.stringify(rnRows.map((r) => [r.title, r.subtitle])),
  );
  check('each switch is labelled with its row title', rnRows.every((r) => r.label === r.title) && /accessibilityLabel = row\.title/.test(ktScreen));
  check('the toggle is the accessory, so the row is not merged', /accessory = \{\s*Toggle\(/.test(ktScreen) && /accessory == null\) \{\s*Modifier\.semantics\(mergeDescendants = true\)/.test(read(`${KIT}/ListRow.kt`)));

  // --- the Advanced row ----------------------------------------------------------------------
  console.log('Advanced: the same row and the same route');
  const advanced = /export const networkAdvancedCopy = \{([\s\S]*?)\} as const;/.exec(rnCopy)?.[1] ?? '';
  const advancedTitle = /rowTitle: '([^']+)'/.exec(advanced)?.[1];
  const advancedSubtitle = /rowSubtitle: '([^']+)'/.exec(advanced)?.[1];
  check('the Advanced row title and subtitle are the RN copy', advancedTitle === copy.get('advancedTitle') && advancedSubtitle === copy.get('advancedSubtitle'), `${advancedTitle} / ${advancedSubtitle}`);
  check('the RN row pushes the Advanced network page', /router\.push\('\/settings\/network-advanced' as never\)/.test(rnScreen));
  check('the Compose row pushes the same destination', /navigation\.push\(Href\.Path\("\/settings\/network-advanced"\)\)/.test(ktScreen));
  check('the destination is in the route registry', /Destination\("\/settings\/network-advanced"/.test(ktRegistry));

  // --- sections and order --------------------------------------------------------------------
  console.log('Layout: the same sections in the same order');
  const order = [
    ['the restart banner', 'restartBanner(downloader, busy)'],
    ['the notice', 'notice?.let { NoticeBanner(it) }'],
    ['the switches card', 'for (row in networkRows(network))'],
    ['the Advanced card', 'NetworkCopy.advancedTitle'],
  ];
  let last = -1;
  let inOrder = true;
  for (const [, marker] of order) {
    const at = ktScreen.indexOf(marker);
    if (at < 0 || at < last) inOrder = false;
    if (at >= 0) last = at;
  }
  check(`the screen has the ${order.length} sections in the RN order`, inOrder);
  check('the page is the Settings shell with Back', /SettingsPage\(title = NetworkCopy\.title, onBack = \{ navigation\.back\(\) \}\)/.test(ktScreen) && /onBack=\{\(\) => router\.back\(\)\}/.test(rnScreen + rnParts));

  // --- the restart banner's states -----------------------------------------------------------
  console.log('Restart banner: only what the downloader said');
  check('the RN banner renders nothing without a pending restart', /if \(!restartPending\) return null;/.test(rnBanner));
  check('the Compose banner renders nothing unless it is true', /status\.restartPending != true/.test(ktLogic) && /restartBanner\(downloader, busy\)\?\.let/.test(ktScreen));
  check('the RN button reads Restarting… while busy', /busy \? copy\.restarting : copy\.restartAction/.test(rnBanner));
  check('the Compose button reads the same and is inert while busy', /if \(busy\) NetworkCopy\.restarting else NetworkCopy\.restartAction/.test(ktLogic) && /if \(!busy\) scope\.launch \{ status\.restart\(\) \}/.test(ktScreen));
  check('the banner keeps the RN test id', /testID="network-restart-banner"/.test(rnBanner) && /testID = "network-restart-banner"/.test(ktScreen));
  check('a pending restart is read from the effective config, either casing', /r\.restartPending \?\? r\.restart_pending/.test(rnStatus) && /raw\["restartPending"\] \?: raw\["restart_pending"\]/.test(ktStatus));
  check('an unknown answer stays unknown, never a made-up flag', /typeof pending === 'boolean' \? pending : null/.test(rnStatus) && /val restartPending: Boolean\? = null/.test(ktStatus) && /pending as\? Boolean/.test(ktStatus));
  check('the restart is the module’s call and the status is fed back', /EngineHost\.restartEngine\(\)\.also \{ ComposeData\.onInitResult\(it\) \}/.test(ktScreens) && /fun restartEngine\(promiseRaw: Promise\)[\s\S]{0,200}EngineHost\.restartEngine\(\)/.test(ktModule));
  check('the effective config is the module’s read', /EngineHost\.call \{ NativeCore\.nativeGetEffectiveConfig\(\) \}/.test(ktScreens) && /fun getEffectiveConfig\(promiseRaw: Promise\)[\s\S]{0,200}NativeCore\.nativeGetEffectiveConfig\(\)/.test(ktModule));
  check('the status is read on entry and 700 ms after a change', /useFocusEffect\(/.test(rnBanner) && /setTimeout\(\(\) => void refresh\(\), 700\)/.test(rnBanner) && /LaunchedEffect\(Unit\) \{ status\.refresh\(\) \}/.test(ktScreen) && /APPLY_SETTLE_MS: Long = 700/.test(ktLogic) && /delay\(APPLY_SETTLE_MS\)/.test(ktScreen));
  check('the restart notice lasts the notice host’s 4 s', /showNotice\(\{ message: copy\.restarted \}, 4000\)/.test(rnBanner) && /ERROR_NOTICE_MS = 4000/.test(read('context/EngineContext.tsx')) && /NOTICE_MS: Long = 4000/.test(ktLogic));
  check('the notice is plain English for both outcomes', /NetworkCopy\.restarted else NetworkCopy\.restartFailed/.test(ktScreen) && /enum class NetworkNotice \{ Restarted, Failed \}/.test(ktStatus));
  check('a failure is a danger banner, a success a success one', /BannerTone\.Success else BannerTone\.Danger/.test(ktScreen));

  // --- settings: the same keys, one source ---------------------------------------------------
  console.log('Settings: the same keys, one source');
  const defaults = settingsTypes.DEFAULT_SETTINGS.network;
  const networkParams = [...(/internal data class UiNetwork\(([\s\S]*?)\)\n/.exec(ktSettingsState)?.[1] ?? '').matchAll(/val (\w+): Boolean = (true|false)/g)].map((m) => [m[1], m[2] === 'true']);
  check(`UiNetwork has the three fields the RN screen reads (${networkParams.map((p) => p[0]).join(', ')})`, JSON.stringify(networkParams.map((p) => p[0])) === JSON.stringify(rnRows.map((r) => r.field)));
  check(
    `their defaults are DEFAULT_SETTINGS.network (${networkParams.map((p) => p[1]).join(', ')})`,
    networkParams.every(([key, value]) => defaults[key] === value),
  );
  check(
    'every switch is read from the payload',
    rnRows.every((r) => new RegExp(`network\\["${r.field}"\\] as\\? Boolean`).test(ktSettingsState)),
  );
  check(
    'every switch is written back',
    rnRows.every((r) => new RegExp(`networkMap\\["${r.field}"\\] = network\\.${r.field}`).test(ktSettingsState)),
  );
  check('the screen writes through the host store', /settings\.updateNetwork \{ networkChange\(row\.toggle, on, it\) \}/.test(ktScreen) && /fun updateNetwork\(transform: \(UiNetwork\) -> UiNetwork\)/.test(ktSettingsStore));
  check('an appearance write does not rewrite the network', /settingsJson\(kv\.read\(\), appearance = next\)/.test(ktSettingsStore) && /settingsJson\(kv\.read\(\), network = next\)/.test(ktSettingsStore));
  check('the screen has no second settings source', !/KvStore|maglev_settings|SETTINGS_KEY/.test([ktCopy, ktLogic, ktScreen].join('\n')));
  check('the host owns the one SettingsStore', /SettingsStore\.open\(context\)/.test(ktComposeData) && /ComposeData\.settings/.test(ktScreens) && /NetworkScreen\(navigation, settings, status\)/.test(ktScreens));
  check('the status store is injected, not an engine of its own',
    /NetworkStatusStore\(\s*readStatus = \{/.test(ktScreens) &&
    !/import com\.maglev\.engine\.EngineHost/.test(ktStatusStore) &&
    /readStatus: suspend \(\) -> Map<String, Any\?>/.test(ktStatusStore) &&
    /restartEngine: suspend \(\) -> Map<String, Any\?>/.test(ktStatusStore));
  check('the switch reaches the engine’s governance rules, not a hand-built set',
    /EngineHost\.setGovernance\(\s*EngineHost\.currentGovernance\(\)\.copy\(/.test(ktComposeData) &&
    /wifiOnly = network\.wifiOnly/.test(ktComposeData) &&
    /seedOnMobileData = network\.seedOnMobileData/.test(ktComposeData) &&
    /vpnOnly = network\.vpnOnly/.test(ktComposeData) &&
    /fun currentGovernance\(\): Governance = governance/.test(ktEngineHost) &&
    /fun setGovernance\(g: Governance\)/.test(ktEngineHost));
  check('the governance change runs on the same serialized thread as the JS', /EngineHost\.scope\.launch/.test(ktComposeData) && /private fun engine\(promise: JsPromise[\s\S]{0,120}EngineHost\.scope\.launch/.test(ktModule));

  // --- accessibility -------------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and states');
  check('the switch has the Switch role and a 44 dp target', /role = Role\.Switch/.test(read(`${KIT}/Toggle.kt`)) && /size\(MIN_TOUCH_DP\.dp\)/.test(read(`${KIT}/Toggle.kt`)) && /MIN_TOUCH_DP: Int = 44/.test(read(`${KIT}/KitTokens.kt`)));
  check('every row is a focus anchor by its title', rnRows.length === 3 && /FocusAnchor\(rowKey\(row\.title\)\)/.test(ktScreen) && /FocusAnchor\(rowKey\(NetworkCopy\.advancedTitle\)\)/.test(ktScreen));
  check('the index knows each row title', rnRows.every((r) => read(`${SETTINGS}/SettingsIndex.kt`).includes(`"${r.title}"`)) && read(`${SETTINGS}/SettingsIndex.kt`).includes('"Advanced"'));
  check('the banner is a live region with a plain action', /liveRegion = live/.test(read(`${KIT}/Banner.kt`)) && /actionLabel = banner\.action/.test(ktScreen));

  // --- theme only ---------------------------------------------------------------------------
  console.log('Theme only');
  const screenNoComments = strip(ktAll);
  check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
  check('no raw Color literal', !/Color\(0x/.test(screenNoComments));

  // --- files and wiring ---------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['NetworkCopy.kt', ktCopy],
    ['NetworkLogic.kt', ktLogic],
    ['NetworkScreen.kt', ktScreen],
    ['SettingsState.kt', ktSettingsState],
    ['SettingsStore.kt', ktSettingsStore],
    ['NetworkStatus.kt', ktStatus],
    ['NetworkStatusStore.kt', ktStatusStore],
    ['ComposeScreens.kt', ktScreens],
    ['ComposeData.kt', ktComposeData],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the screen is registered at its route', /"\/settings\/network" to ComposeScreen/.test(ktScreens));
  check('the screen route exists in the registry', /Destination\("\/settings\/network"/.test(ktRegistry));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-network|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-network.js'));

  console.log('The pure contract is a JUnit test');
  const tests = [
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/network/NetworkLogicTest.kt', ['the three switches', 'a switch changes only its field', 'the banner shows only', 'the timings']],
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/NetworkSettingsTest.kt', ['an empty body reads the schema defaults', 'a network write keeps every other field', 'the store reloads and writes the network']],
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/NetworkStatusTest.kt', ['no answer is unknown', 'either casing', 'a second restart while one runs', 'a thrown restart']],
  ];
  for (const [file, names] of tests) {
    check(`${path.basename(file)} exists`, fs.existsSync(path.join(ROOT, file)));
    const src = fs.existsSync(path.join(ROOT, file)) ? read(file) : '';
    for (const name of names) check(`it covers ${name}`, src.includes(name));
  }

  console.log(failed === 0 ? '\ncompose network: all checks passed' : `\ncompose network: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
