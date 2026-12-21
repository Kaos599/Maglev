#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Speed and sharing screen (ui/screens/settings/speed)
 * and the React Native original: app/settings/speed.tsx plus the shared parts it reads
 * (SpeedSection, QueueSection, BoostCard, BoostLimitPicker, SliderSetting, NetworkRestartBanner,
 * SettingsParts, StepSlider), constants/copy.ts, utils/speedLimits.ts, utils/sliderStops.ts,
 * utils/boost.ts, utils/prefs/boostIntro.ts and the settings schema.
 *
 * It checks the copy string by string, the option lists, the setting keys the screen reads and
 * writes, the defaults, the section order, the accessibility contract and that the settings have
 * one source: the SettingsStore payload, no kv read of its own, no hex outside the theme.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose and never executes Kotlin. The pure decisions it relies on are
 * executed by SpeedLogicTest and SpeedSettingsStateTest under JUnit.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/speed';
const SETTINGS_SCREENS = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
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

/** The text of one object literal, from a marker to the first line that closes it. */
function block(src, start, end) {
  const a = src.indexOf(start);
  if (a < 0) return '';
  const b = src.indexOf(end, a + start.length);
  return b < 0 ? '' : src.slice(a, b + end.length);
}

/** Pairs (first, second) from `{ value: X, label: 'y' }`-shaped entries. */
function pairs(src, regex) {
  return [...src.matchAll(regex)].map((m) => [m[1], m[2]]);
}

/** Whether every bracket, brace and paren closes, outside strings and comments. */
function balanced(src) {
  const stack = [];
  const closers = { ')': '(', ']': '[', '}': '{' };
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
      if (stack.pop() !== closers[c]) return false;
    }
  }
  return stack.length === 0;
}

/** Constructor defaults of a Kotlin data class: field -> literal text. */
function kotlinDefaults(src, name) {
  const m = new RegExp(`data class ${name}\\(([\\s\\S]*?)\\n\\)`).exec(src);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split('\n')) {
    const p = /^\s*val (\w+): [\w<>?. ]+ = ([^,]+),?$/.exec(line);
    if (p) out[p[1]] = p[2].trim();
  }
  return out;
}

/** A Kotlin listOf(...) of numbers as JS values (Infinity spelled out). */
function kotlinNumberList(src, name) {
  const m = new RegExp(`val ${name}: List<Double> =\\s*listOf\\(([^)]*)\\)`).exec(src);
  if (!m) return null;
  return m[1].split(',').map((s) => {
    s = s.trim();
    if (s === 'Double.POSITIVE_INFINITY') return Infinity;
    return Number(s);
  });
}

(async () => {
  const rnScreen = read('app/settings/speed.tsx');
  const rnSpeed = read('components/settings/SpeedSection.tsx');
  const rnQueue = read('components/settings/QueueSection.tsx');
  const rnBoost = read('components/settings/BoostCard.tsx');
  const rnPicker = read('components/settings/BoostLimitPicker.tsx');
  const rnSliderSetting = read('components/settings/SliderSetting.tsx');
  const rnBanner = read('components/settings/NetworkRestartBanner.tsx');
  const rnParts = read('components/settings/SettingsParts.tsx');
  const rnStepSlider = read('components/ui/StepSlider.tsx');
  const rnCopy = read('constants/copy.ts');
  const rnFormat = read('constants/format.ts');
  const rnBoostIntro = read('utils/prefs/boostIntro.ts');
  const rnSources =
    [rnScreen, rnSpeed, rnQueue, rnBoost, rnPicker, rnSliderSetting, rnBanner, rnParts, rnCopy, rnFormat, rnBoostIntro].join('\n');

  const speedLimits = await import(pathToFileURL(path.join(ROOT, 'utils/speedLimits.ts')).href);
  const sliderStops = await import(pathToFileURL(path.join(ROOT, 'utils/sliderStops.ts')).href);
  const format = await import(pathToFileURL(path.join(ROOT, 'constants/format.ts')).href);
  const settingsTypes = await import(pathToFileURL(path.join(ROOT, 'modules/maglev-engine/src/MaglevSettings.types.ts')).href);

  const ktCopy = read(`${SCREEN}/SpeedCopy.kt`);
  const ktLogic = read(`${SCREEN}/SpeedLogic.kt`);
  const ktScreen = read(`${SCREEN}/SpeedScreen.kt`);
  const ktSections = read(`${SCREEN}/SpeedSections.kt`);
  const ktBoost = read(`${SCREEN}/BoostCard.kt`);
  const ktPicker = read(`${SCREEN}/BoostLimitPicker.kt`);
  const ktSlider = read(`${SCREEN}/SpeedSlider.kt`);
  const ktChipGroup = read(`${SETTINGS_SCREENS}/SettingsChipGroup.kt`);
  const ktInputSheet = read(`${SETTINGS_SCREENS}/SettingsInputSheet.kt`);
  const ktOption = read(`${SETTINGS_SCREENS}/SettingsOption.kt`);
  const ktPage = read(`${SETTINGS_SCREENS}/SettingsPage.kt`);
  const ktStepSlider = read(`${KIT}/StepSlider.kt`);
  const ktSettings = read(`${DATA}/SpeedSettings.kt`);
  const ktAppearance = read(`${DATA}/SettingsState.kt`);
  const ktStore = read(`${DATA}/SettingsStore.kt`);
  const ktIntro = read(`${DATA}/BoostIntroState.kt`);
  const ktEngine = read(`${DATA}/SpeedEngineState.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen, ktSections, ktBoost, ktPicker, ktSlider, ktChipGroup, ktInputSheet, ktOption, ktStepSlider].join('\n');

  // --- copy: the screen's strings -----------------------------------------------------------
  console.log('Copy: the same words');
  const inventory = [
    'Speed and sharing', 'Speed', 'Boost mode', 'Queue',
    'Restart the downloader to apply these changes', 'Restart', 'Restarting', 'The downloader restarted.', "Couldn't restart the downloader. Try again.",
    'Download limit', 'Upload limit', 'Enter a speed from 0.1 to 1000 MB/s. Drag the slider to the right end for No limit.', 'MB/s', 'Enter a number from 0.1 to 1000.',
    'Connections per torrent', 'Enter a number from 10 to 500.', 'Enter a whole number from 10 to 500.',
    'Active downloads', 'Extra torrents wait in the queue.', 'Sharing at once', 'Stop a stuck torrent after',
    'It frees its place in the queue and is tried again every hour. Or tap Keep trying.', 
    'Stop when done', 'Finished torrents stop instead of sharing.', 'Only for torrents set to keep sharing in their own options.',
    'Share until I have uploaded this many times the size', '×1 means one full copy, ×2 means two.', 'Share for at most', 'Stop sharing after this long.',
    'Use Wi-Fi and mobile data together for faster downloads.', 'Uses more battery. Stops at your limit, while roaming and on a VPN.',
    'Mobile data limit', 'No limit', 'Pick between 50 MB and 1 TB.', 'Mobile data limit amount', 'Unit: ', '. Tap to change.',
    'Count data used', 'Per day', 'Per month', 'Month starts on', 'The day your plan renews, from 1 to 31.', 'Enter a whole number from 1 to 31.',
    'Only while charging', 'Boost mode pauses when the phone is not charging.', 'Used today', 'Used this month', 'Reset count',
    "Boost mode can't run while Wi-Fi only is on.", "Boost mode can't run while Only download over a VPN is on.", "Boost mode can't run while a proxy is set.",
    'Turn on Boost mode?',
    'Boost mode uses your mobile data and more battery while it runs. It stops at your limit if you set one, while roaming, and while a VPN is on.',
    'Some sites only work on one connection. Those stay on Wi-Fi.', 'Turn on', 'Cancel', 'Save', 'Opens a field to type a value',
    'Unlimited', '×1', '×1.5', '×2', '×3', '1 hour', '6 hours', '24 hours', '10 min', '30 min', 'Never',
  ];
  const missingRn = inventory.filter((s) => !rnSources.includes(s));
  const missingKt = inventory.filter((s) => !ktAll.includes(s));
  check(
    `every screen string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
    missingRn.length === 0 && missingKt.length === 0,
  );

  // The other direction: every const in the copy file is a string the RN source has.
  const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  // Two consts resolve a template in the RN source; they are checked right below.
  const templateConsts = ['countSheetSubtitle', 'countError'];
  const strayConsts = consts.filter(([name, value]) => !templateConsts.includes(name) && !rnSources.includes(value));
  check(
    `every SpeedCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    strayConsts.length === 0,
  );
  const copyWithoutDeclarations = consts.reduce((acc, [name]) => acc.replace(new RegExp(`const val ${name} = "[^"]*"`), ''), ktCopy);
  const unusedConsts = consts.filter(([name]) => !new RegExp(`SpeedCopy\\.${name}\\b`).test(ktAll) && !new RegExp(`\\b${name}\\b`).test(copyWithoutDeclarations));
  check(
    `every SpeedCopy const is used by the screen${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    unusedConsts.length === 0,
  );
  check('the count sheet words resolve the RN template',
    /Enter a number from 1 to \$\{COUNT_MAX\}\./.test(rnQueue) && /countSheetSubtitle = "Enter a number from 1 to \$COUNT_MAX\."/.test(ktCopy) &&
      /Enter a whole number from 1 to \$\{COUNT_MAX\}\./.test(rnQueue) && /countError = "Enter a whole number from 1 to \$COUNT_MAX\."/.test(ktCopy));
  check('the restarting label keeps the ellipsis escape', /restarting = "Restarting\\u2026"/.test(ktCopy) && /restarting: 'Restarting\\u2026'/.test(rnCopy));

  // --- copy: the option lists --------------------------------------------------------------
  console.log('Options: the same values, the same order');
  const opt = (src, start, end, re) => pairs(block(src, start, end), re);
  const rnRatios = opt(rnQueue, 'const RATIOS', '];', /\{ value: ([\d.]+), label: '([^']+)' \}/g).map(([v, l]) => [Number(v), l]);
  const ktRatios = pairs(block(ktCopy, 'val ratioOptions', 'val durationOptions'), /SettingsOption\(([\d.]+), "([^"]+)"\)/g).map(([v, l]) => [Number(v), l]);
  check(`ratio choices are the RN ones (${rnRatios.map((r) => r[1]).join(', ')})`, JSON.stringify(rnRatios) === JSON.stringify(ktRatios), `RN ${JSON.stringify(rnRatios)} KT ${JSON.stringify(ktRatios)}`);

  const rnDurations = opt(rnQueue, 'const DURATIONS', '];', /\{ value: (\d+), label: '([^']+)' \}/g).map(([v, l]) => [Number(v), l]);
  const ktDurations = pairs(block(ktCopy, 'val durationOptions', 'val peerTimeoutOptions'), /SettingsOption\((\d+), "([^"]+)"\)/g).map(([v, l]) => [Number(v), l]);
  check(`duration choices are the RN ones (${rnDurations.map((r) => r[1]).join(', ')})`, JSON.stringify(rnDurations) === JSON.stringify(ktDurations), `RN ${JSON.stringify(rnDurations)} KT ${JSON.stringify(ktDurations)}`);

  const rnPeers = opt(rnQueue, 'const PEER_TIMEOUTS', '];', /\{ value: (\d+), label: '([^']+)' \}/g).map(([v, l]) => [Number(v), l]);
  const ktPeers = pairs(ktCopy.slice(ktCopy.indexOf('val peerTimeoutOptions')), /SettingsOption\((\d+), "([^"]+)"\)/g).map(([v, l]) => [Number(v), l]);
  check(`peer-timeout choices are the RN ones (${rnPeers.map((r) => r[1]).join(', ')})`, JSON.stringify(rnPeers) === JSON.stringify(ktPeers), `RN ${JSON.stringify(rnPeers)} KT ${JSON.stringify(ktPeers)}`);

  const rnPeriods = pairs(block(rnBoost, 'const PERIOD_OPTIONS', '] as const;'), /\{ value: '(\w+)', label: c\.(\w+) \}/g);
  const ktPeriods = pairs(ktCopy, /SettingsOption\("(\w+)", (\w+)\)/g);
  check(
    'period choices are the RN ones (day, month)',
    rnPeriods.length === 2 && rnPeriods[0][0] === 'day' && rnPeriods[1][0] === 'month' &&
      ktPeriods.length === 2 && ktPeriods[0][0] === 'day' && ktPeriods[1][0] === 'month' &&
      ktPeriods[0][1] === 'perDay' && ktPeriods[1][1] === 'perMonth',
    `RN ${JSON.stringify(rnPeriods)} KT ${JSON.stringify(ktPeriods)}`,
  );

  // --- the numbers are the TS ones ----------------------------------------------------------
  console.log('Numbers: the same stops, presets and defaults');
  const ktStops = kotlinNumberList(ktLogic, 'SPEED_STOPS');
  check(
    `speed stops are SPEED_STOPS (${speedLimits.SPEED_STOPS.map(String).join(', ')})`,
    ktStops !== null && JSON.stringify(ktStops) === JSON.stringify(speedLimits.SPEED_STOPS),
    `KT ${JSON.stringify(ktStops)}`,
  );
  const rnCountStops = JSON.parse(block(rnQueue, 'const COUNT_STOPS = ', '];').replace('const COUNT_STOPS = ', '').replace(/;$/, ''));
  const ktCountStops = kotlinNumberList(ktLogic, 'COUNT_STOPS');
  check(`queue count stops are COUNT_STOPS (${rnCountStops.length})`, JSON.stringify(ktCountStops) === JSON.stringify(rnCountStops.map(Number)), `KT ${JSON.stringify(ktCountStops)}`);
  check('the queue cap is COUNT_MAX', /internal const val COUNT_MAX = 100/.test(ktLogic) && /const COUNT_MAX = 100/.test(rnQueue));
  check('at most 7 stops are labelled', /internal const val MAX_LABELLED_STOPS = 7/.test(ktLogic) && /const MAX_LABELLED = 7/.test(rnSliderSetting));

  const ktPresets = Object.fromEntries(pairs(ktLogic, /"(\w+)" to ([\d_]+)/g).map(([k, v]) => [k, Number(v.replaceAll('_', ''))]));
  for (const [preset, bps] of Object.entries(settingsTypes.SPEED_PRESET_MAP)) {
    check(`SPEED_PRESET_MAP[${preset}] = ${bps}`, ktPresets[preset] === bps);
  }
  check(`BYTES_PER_MB = ${speedLimits.BYTES_PER_MB}`, /BYTES_PER_MB = 1_048_576\b/.test(ktLogic));

  const defaults = settingsTypes.DEFAULT_SETTINGS.bandwidth;
  const ktBandwidthDefaults = kotlinDefaults(ktSettings, 'UiBandwidth');
  const expectedBandwidth = {
    downloadLimitBytesPerSec: defaults.downloadLimitBytesPerSec,
    uploadLimitBytesPerSec: defaults.uploadLimitBytesPerSec,
    downloadPreset: defaults.downloadPreset,
    uploadPreset: defaults.uploadPreset,
    maxActiveDownloads: defaults.maxActiveDownloads,
    maxActiveUploads: defaults.maxActiveUploads,
    maxConnectionsPerTorrent: defaults.maxConnectionsPerTorrent,
    seedingRatioLimit: defaults.seedingRatioLimit,
    seedingDurationLimitSeconds: defaults.seedingDurationLimitSeconds,
    stopWhenDone: defaults.stopWhenDone,
    peerTimeoutMins: defaults.peerTimeoutMins,
  };
  const defaultText = (v) => (typeof v === 'string' ? `"${v}"` : String(v));
  const bandwidthWrong = Object.entries(expectedBandwidth).filter(([k, v]) => ktBandwidthDefaults[k] !== defaultText(v));
  check(
    `UiBandwidth defaults are DEFAULT_SETTINGS.bandwidth (${Object.keys(expectedBandwidth).length})${bandwidthWrong.length ? ' (wrong: ' + bandwidthWrong.map(([k]) => k).join(', ') + ')' : ''}`,
    bandwidthWrong.length === 0,
  );

  const boostDefaults = settingsTypes.DEFAULT_BOOST;
  const ktBoostDefaults = kotlinDefaults(ktSettings, 'UiBoost');
  check(`UiBoost limit default is DEFAULT_BOOST.limitMb (${boostDefaults.limitMb})`,
    ktBoostDefaults.limitMb === 'DEFAULT_BOOST_LIMIT_MB' && /const val DEFAULT_BOOST_LIMIT_MB = 1000/.test(ktSettings));
  check(`UiBoost period default is ${boostDefaults.period}`, ktBoostDefaults.period === `"${boostDefaults.period}"`);
  check(`UiBoost month start default is ${boostDefaults.monthStartDay}`, ktBoostDefaults.monthStartDay === String(boostDefaults.monthStartDay));
  check('UiBoost switches default off', ktBoostDefaults.enabled === 'false' && ktBoostDefaults.chargingOnly === 'false' && boostDefaults.enabled === false && boostDefaults.chargingOnly === false);

  const networkDefaults = settingsTypes.DEFAULT_SETTINGS.network;
  const ktNetworkDefaults = kotlinDefaults(ktSettings, 'UiNetwork');
  check('UiNetwork defaults are the schema (wifi only, VPN only, proxy off)',
    ktNetworkDefaults.wifiOnly === String(networkDefaults.wifiOnly) && ktNetworkDefaults.vpnOnly === String(networkDefaults.vpnOnly) &&
      ktNetworkDefaults.proxyEnabled === String(networkDefaults.proxy.enabled));

  const numberConst = (name) => {
    const m = new RegExp(`${name} = ([\\d_]+)`).exec(ktSettings);
    return m ? Number(m[1].replaceAll('_', '')) : NaN;
  };
  check(`the Boost limit bounds are ${settingsTypes.BOOST_LIMIT_MIN_MB} to ${settingsTypes.BOOST_LIMIT_MAX_MB}`,
    numberConst('BOOST_LIMIT_MIN_MB') === settingsTypes.BOOST_LIMIT_MIN_MB && numberConst('BOOST_LIMIT_MAX_MB') === settingsTypes.BOOST_LIMIT_MAX_MB);
  const ktPeerSet = /PEER_TIMEOUT_MINS: Set<Int> = setOf\(([^)]*)\)/.exec(ktSettings);
  check('the peer-timeout set is PEER_TIMEOUT_OPTIONS',
    ktPeerSet !== null &&
      JSON.stringify([...settingsTypes.PEER_TIMEOUT_OPTIONS].sort((a, b) => a - b)) ===
        JSON.stringify(ktPeerSet[1].split(',').map((v) => Number(v.trim())).sort((a, b) => a - b)));
  // The data layer's set and the chip list are two files: they must still agree.
  const ktPeerOptions = ktPeers.map(([v]) => v).sort((a, b) => a - b);
  check('the peer-timeout set matches the chip options',
    JSON.stringify(ktPeerSet[1].split(',').map((v) => Number(v.trim())).sort((a, b) => a - b)) === JSON.stringify(ktPeerOptions));
  check('the last queue stop is the queue cap', ktCountStops[ktCountStops.length - 1] === 100 && /COUNT_MAX = 100/.test(ktLogic));

  // --- pure logic: the test's expected values are the TS answers ----------------------------
  console.log('Logic: the expected values in the JUnit test are the TS answers');
  const logicTest = read(`${SCREEN.replace('main/java', 'test/java')}/SpeedLogicTest.kt`);
  const linked = [
    [speedLimits.formatLimit(512 * 1024), 'assertEquals(EXPECTED, formatLimit(512 * 1024))'],
    [speedLimits.formatLimit(speedLimits.BYTES_PER_MB), 'assertEquals(EXPECTED, formatLimit(BYTES_PER_MB))'],
    [speedLimits.formatLimitMb(Infinity), 'assertEquals(EXPECTED, formatLimitMb(Double.POSITIVE_INFINITY))'],
    [speedLimits.formatLimitMb(5), 'assertEquals(EXPECTED, formatMb(5.0))'],
    [speedLimits.parseMb(' 1,5 '), 'assertEquals(EXPECTED, parseMb(" 1,5 ")!!, 0.0)'],
    [sliderStops.nearestStop(speedLimits.SPEED_STOPS, 7), 'assertEquals(EXPECTED, nearestStop(SPEED_STOPS, 7.0))'],
    [sliderStops.nearestStop(speedLimits.SPEED_STOPS, Infinity), 'assertEquals(EXPECTED, nearestStop(SPEED_STOPS, Double.POSITIVE_INFINITY))'],
    [sliderStops.stopPosition(speedLimits.SPEED_STOPS, 7), 'assertEquals(EXPECTED, stopPosition(SPEED_STOPS, 7.0), 1e-9)'],
    [format.formatDecimalBytes(4_600_000_000), 'assertEquals(EXPECTED, formatDecimalBytes(4_600_000_000))'],
    [format.formatDecimalBytes(312_000_000), 'assertEquals(EXPECTED, formatDecimalBytes(312_000_000))'],
  ];
  const bad = linked.filter(([value, assertion]) => !logicTest.includes(assertion.replace('EXPECTED', JSON.stringify(value))));
  check(`the ${linked.length} cross-checked expectations match the JUnit test${bad.length ? ' (missing: ' + bad.map(([v, a]) => a.replace('EXPECTED', JSON.stringify(v))).join(' ; ') + ')' : ''}`, bad.length === 0);
  // utils/boost.ts imports a TS path Node cannot load directly, so its two rules are compared in source.
  const rnOrdinal = block(read('utils/boost.ts'), 'export function ordinalDay', '\n}');
  check('ordinalDay keeps the teens and the 1/2/3 endings',
    /tens >= 11 && tens <= 13/.test(rnOrdinal) && /case 1:/.test(rnOrdinal) && /case 2:/.test(rnOrdinal) && /case 3:/.test(rnOrdinal) &&
      /tens in 11\.\.13/.test(ktLogic) && /1 -> "\$\{n\}st"/.test(ktLogic) && /2 -> "\$\{n\}nd"/.test(ktLogic) && /3 -> "\$\{n\}rd"/.test(ktLogic) &&
      logicTest.includes('assertEquals("22nd", ordinalDay(22))'));
  const rnBlocked = block(read('utils/boost.ts'), 'export function boostBlockedReason', '\n}');
  check('the blocked reason checks Wi-Fi only, then VPN only, then proxy, in the RN order',
    rnBlocked.indexOf('n.wifiOnly') < rnBlocked.indexOf('n.vpnOnly') && rnBlocked.indexOf('n.vpnOnly') < rnBlocked.indexOf('n.proxy.enabled') &&
      ktLogic.indexOf('wifiOnly ->') < ktLogic.indexOf('vpnOnly ->') && ktLogic.indexOf('vpnOnly ->') < ktLogic.indexOf('proxyEnabled ->') &&
      logicTest.includes('SpeedCopy.boostDisabledWifiOnly') && logicTest.includes('SpeedCopy.boostDisabledProxy'));

  // --- the setting keys ---------------------------------------------------------------------
  console.log('Settings: the same keys, one source');
  // The card reads the Boost fields as b.* and the bandwidth fields as b.*; the network rules
  // are read inside utils/boost.ts from n.*. `n.boost` is the section, not a field.
  const rnKeySource = [rnSpeed, rnQueue, rnBoost, rnPicker, read('utils/boost.ts')].join('\n');
  const rnKeys = [...new Set([...rnKeySource.matchAll(/\b[bn]\.(\w+)/g)].map((m) => m[1]))]
    .filter((k) => k !== 'boost')
    .sort();
  const ktFields = [...ktSettings.matchAll(/val (\w+):/g)].map((m) => m[1]);
  const keyField = (k) => (k === 'proxy' ? 'proxyEnabled' : k);
  check(`the screen touches ${rnKeys.length} setting keys (${rnKeys.join(', ')})`, rnKeys.length === 19);
  check(
    'every key the RN screen touches is a UiBandwidth, UiBoost or UiNetwork field',
    rnKeys.every((k) => ktFields.includes(keyField(k))),
    rnKeys.filter((k) => !ktFields.includes(keyField(k))).join(', '),
  );
  const boostKeys = new Set(['enabled', 'limitMb', 'period', 'monthStartDay', 'chargingOnly']);
  check(
    'every key is read from the payload and written back',
    rnKeys.every((k) => {
      const field = keyField(k);
      const readOk =
        k === 'proxy'
          ? /proxy\["enabled"\] == true/.test(ktSettings)
          : new RegExp(`\\b${field} = `).test(ktSettings);
      const writeOk =
        k === 'proxy'
          ? /proxy\["enabled"\] = network\.proxyEnabled/.test(ktSettings)
          : boostKeys.has(k)
            ? new RegExp(`savedBoost\\["${field}"\\] = `).test(ktSettings)
            : new RegExp(`map\\["${field}"\\] = `).test(ktSettings);
      return readOk && writeOk;
    }),
  );
  check('the screen has no second settings source', !/KvStore|maglev_settings|SETTINGS_KEY/.test([ktScreen, ktSections, ktBoost, ktPicker, ktSlider].join('\n')));
  check('the screen takes the host SettingsStore', /settings: SettingsStore/.test(ktScreen) && /ComposeData\.settings/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
  check('a write goes through the one payload helper', /settingsSectionJson\(raw, "bandwidth"\)/.test(ktSettings) && /settingsSectionJson\(raw, "network"\)/.test(ktSettings) && /internal fun settingsSectionJson/.test(ktAppearance));
  check('the store owns each section', ['bandwidth', 'network', 'boost'].every((s) => new RegExp(`val ${s}: StateFlow`).test(ktStore)));
  check('the preset write is the RN one',
    /downloadPreset = preset, downloadLimitBytesPerSec = if \(preset == "CUSTOM"\) customBps else 0/.test(ktStore) &&
      /downloadPreset: preset,\n\s*downloadLimitBytesPerSec: preset === 'CUSTOM' \? \(customBps \|\| 0\) : 0/.test(read('context/SettingsContext.tsx')));

  // --- order --------------------------------------------------------------------------------
  console.log('Layout: the same sections in the same order');
  const order = [
    ['restart banner', 'SpeedCopy.restartTitle'],
    ['Speed header', 'SectionHeader(SpeedCopy.sectionSpeed)'],
    ['Speed section', 'SpeedSection(bandwidth, settings)'],
    ['Boost header', 'SectionHeader(SpeedCopy.boostHeader)'],
    ['Boost card', 'BoostCard('],
    ['Queue header', 'SectionHeader(SpeedCopy.sectionQueue)'],
    ['Queue section', 'QueueSection(bandwidth, settings)'],
  ];
  let last = -1;
  let inOrder = true;
  for (const [, marker] of order) {
    const at = ktScreen.indexOf(marker);
    if (at < 0 || at < last) inOrder = false;
    if (at >= 0) last = at;
  }
  check(`the screen has the ${order.length} parts in the RN order`, inOrder);
  check('the page title is the RN one', /title="Speed and sharing"/.test(rnScreen) && /SpeedCopy\.pageTitle/.test(ktScreen) && /pageTitle = "Speed and sharing"/.test(ktCopy));

  // --- accessibility ------------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and states');
  check('a chip group is a labelled radio group',
    /accessibilityRole=\{control \? undefined : "radiogroup"\}/.test(rnParts) && /accessibilityLabel=\{control \? undefined : label\}/.test(rnParts) &&
      /selectableGroup\(\)/.test(ktChipGroup) && /contentDescription = label/.test(ktChipGroup) && /role = ChipRole\.Radio/.test(ktChipGroup));
  check('the chips are at least 44 dp wide', /widthIn\(min = MaglevTouch\.min\)/.test(ktChipGroup) && /minChipWidth/.test(rnParts));
  check('the slider is a 44 dp adjustable strip with a spoken value',
    /const height = touch\.min;/.test(rnStepSlider) && /accessibilityRole="adjustable"/.test(rnStepSlider) && /accessibilityValue=/.test(rnStepSlider) &&
      /\.height\(MaglevTouch\.min\)/.test(ktStepSlider) && /progressBarRangeInfo = ProgressBarRangeInfo/.test(ktStepSlider) && /stateDescription = valueText\(nearest\)/.test(ktStepSlider));
  check('the slider steps by an accessibility action',
    /accessibilityActions=\{\[\{ name: 'increment' \}, \{ name: 'decrement' \}\]\}/.test(rnStepSlider) && /CustomAccessibilityAction\("Increment"\)/.test(ktStepSlider) && /CustomAccessibilityAction\("Decrement"\)/.test(ktStepSlider));
  check('a typed speed value is a button with a hint',
    /accessibilityLabel=\{`\$\{label\}: \$\{text\}`\}/.test(rnSliderSetting) && /accessibilityHint="Opens a field to type a value"/.test(rnSliderSetting) &&
      /contentDescription = "\$label: \$text"/.test(ktSlider) && /hint = SpeedCopy\.typingHint/.test(ktSlider));
  const tappableValue = block(ktSlider, 'if (typing != null) {', '} else {');
  check('the tappable value hides its inner text', /Modifier\.a11yHidden\(\)/.test(tappableValue));
  check('Boost: the switch has a label and is disabled when blocked',
    /accessibilityLabel=\{c\.title\}/.test(rnBoost) && /disabled=\{!!blocked\}/.test(rnBoost) &&
      /accessibilityLabel = SpeedCopy\.boostTitle/.test(ktBoost) && /disabled = blocked != null/.test(ktBoost));
  check('Boost: the used line and meter say the period and the amount',
    /accessibilityRole="progressbar"/.test(rnBoost) && /accessibilityLabel=\{`\$\{month \? c\.usedMonth : c\.usedDay\}: \$\{usedLine\}`\}/.test(rnBoost) &&
      /tone = ProgressTone\.Accent/.test(ktBoost) && /accessibilityLabel = "\$periodLabel: \$usedLine"/.test(ktBoost));
  check('every toggle has its label',
    ['stopWhenDone', 'chargingOnly', 'boostLimit'].every((k) => new RegExp(`accessibilityLabel = SpeedCopy\\.${k}`).test(ktAll)) &&
      /accessibilityLabel=\{stopCopy\.title\}/.test(rnQueue) && /accessibilityLabel=\{c\.chargingTitle\}/.test(rnBoost) && /accessibilityLabel=\{c\.limitLabel\}/.test(rnPicker));
  check('the unit button speaks its unit', /accessibilityLabel=\{c\.limitUnitLabel\(unit\)\}/.test(rnPicker) && /contentDescription = SpeedCopy\.boostLimitUnit\(unit\)/.test(ktPicker));
  check('the intro sheet is one-time and cancels cleanly', /getBoostIntroSeen\(\)/.test(rnBoost) && /markBoostIntroSeen\(\)/.test(rnBoost) &&
    /introSeen/.test(ktBoost) && /boostIntro\.markSeen\(\)/.test(ktBoost) && /BOOST_INTRO_KEY = "maglev\.boost\.introSeen\.v1"/.test(ktIntro) && rnBoostIntro.includes("maglev.boost.introSeen.v1"));

  // --- theme only ---------------------------------------------------------------------------
  console.log('Theme only, no second store');
  const screenNoComments = strip(ktAll);
  check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
  check('no raw Color literal', !/Color\(0x/.test(screenNoComments));

  // --- files and wiring ---------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['SpeedCopy.kt', ktCopy], ['SpeedLogic.kt', ktLogic], ['SpeedScreen.kt', ktScreen], ['SpeedSections.kt', ktSections],
    ['BoostCard.kt', ktBoost], ['BoostLimitPicker.kt', ktPicker], ['SpeedSlider.kt', ktSlider],
    ['SettingsChipGroup.kt', ktChipGroup], ['SettingsInputSheet.kt', ktInputSheet], ['StepSlider.kt', ktStepSlider],
    ['SpeedSettings.kt', ktSettings], ['SettingsState.kt', ktAppearance], ['SettingsStore.kt', ktStore],
    ['BoostIntroState.kt', ktIntro], ['SpeedEngineState.kt', ktEngine],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the screen is registered at its route', /"\/settings\/speed" to ComposeScreen/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
  check('the screen route exists in the registry', /Destination\("\/settings\/speed"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
  check('the engine calls are the bridge ones', ['restartEngine', 'boostStatus', 'resetBoostCount', 'nativeGetEffectiveConfig'].every((n) => read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/SpeedEngineHost.kt').includes(n)));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-speed|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-speed.js'));

  console.log('The pure contract is a JUnit test');
  const logicTestFile = `${SCREEN.replace('main/java', 'test/java')}/SpeedLogicTest.kt`;
  const dataTestFile = `${DATA.replace('main/java', 'test/java')}/SpeedSettingsStateTest.kt`;
  check('SpeedLogicTest.kt exists', fs.existsSync(path.join(ROOT, logicTestFile)));
  check('SpeedSettingsStateTest.kt exists', fs.existsSync(path.join(ROOT, dataTestFile)));
  const dataTest = fs.existsSync(path.join(ROOT, dataTestFile)) ? read(dataTestFile) : '';
  for (const name of ['schema defaults', 'saved body', 'bad value', 'bandwidth write keeps', 'boost write keeps', 'store publishes', 'speed preset', 'boost intro', 'engine answers', 'engine store']) {
    check(`the data test covers ${name}`, dataTest.includes(name));
  }
  for (const name of ['speed limits', 'typed speed', 'megabytes convert', 'preset keeps', 'slider value', 'whole numbers', 'ordinal', 'boost checks', 'boost used', 'boost limit picker']) {
    check(`the logic test covers ${name}`, logicTest.includes(name));
  }

  console.log(failed === 0 ? '\ncompose speed: all checks passed' : `\ncompose speed: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
