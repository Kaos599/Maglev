#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Power screen (ui/screens/settings/power) and the React
 * Native original (app/settings/power.tsx plus the shared parts it reads: SliderSetting.tsx,
 * SettingsParts.tsx, StepSlider.tsx and MaglevSettings.types.ts).
 *
 * It checks the copy string by string, the stops, the setting keys the screen reads and writes,
 * their schema defaults, the section order, the accessibility contract and that power has one
 * source: the SettingsStore over the one payload, no kv read of its own, no hex outside the theme.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by PowerLogicTest,
 * SettingsStateTest and the data tests under JUnit.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings';
const POWER = `${SCREEN}/power`;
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

(() => {
  const rnScreen = read('app/settings/power.tsx');
  const rnSlider = read('components/settings/SliderSetting.tsx');
  const rnParts = read('components/settings/SettingsParts.tsx');
  const rnStep = read('components/ui/StepSlider.tsx');
  const rnTypes = read('modules/maglev-engine/src/MaglevSettings.types.ts');
  const rnSources = [rnScreen, rnSlider, rnParts, rnStep, rnTypes].join('\n');

  const ktCopy = read(`${POWER}/PowerCopy.kt`);
  const ktLogic = read(`${POWER}/PowerLogic.kt`);
  const ktScreen = read(`${POWER}/PowerScreen.kt`);
  const ktSlider = read(`${KIT}/StepSlider.kt`);
  const ktPage = read(`${SCREEN}/SettingsPage.kt`);
  const ktSettings = read(`${DATA}/SettingsState.kt`);
  const ktStore = read(`${DATA}/SettingsStore.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen, ktSlider, ktPage].join('\n');

  // --- copy: the same words ---------------------------------------------------------------
  console.log('Copy: the same words, the same order');
  const inventory = [
    'Power',
    'Charging only',
    'Download only while plugged in.',
    'Pause below',
    'Downloads pause when the battery drops under this level.',
    'Off',
    'Enter a battery level from 0 to 100. 0 turns it off.',
    'Enter a whole number from 0 to 100.',
    'Opens a field to type a value',
    'Save',
    'Cancel',
  ];
  const missingRn = inventory.filter((s) => !rnSources.includes(s));
  const missingKt = inventory.filter((s) => !ktAll.includes(s));
  check(
    `every screen string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
    missingRn.length === 0 && missingKt.length === 0,
  );

  const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const strayConsts = consts.filter(([, value]) => !rnSources.includes(value));
  check(
    `every PowerCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    strayConsts.length === 0,
  );
  const unusedConsts = consts.filter(([name]) => !new RegExp(`PowerCopy\\.${name}\\b`).test(ktAll));
  check(
    `every PowerCopy const is used by the screen${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    unusedConsts.length === 0,
  );

  // The stops: Array.from({ length: 21 }, (_, i) => i * 5) is (0..100 step 5).
  const rnStops = block(rnScreen, 'const CUTOFF_STOPS', ';');
  check(
    'the cutoff stops are every 5% (21 of them), from the RN formula',
    /length: 21/.test(rnStops) && /i \* 5/.test(rnStops) && /CUTOFF_STOPS: List<Int> = \(0\.\.100 step 5\)\.toList\(\)/.test(ktLogic),
    rnStops,
  );
  check(
    'at most 7 stops are named under the track',
    /MAX_LABELLED = 7/.test(rnSlider) && /MAX_LABELLED_STOPS: Int = 7/.test(ktLogic),
  );

  // The value label: Off at 0, else the percent.
  check(
    'the value label is Off at 0 and a percent otherwise',
    /v === 0 \? 'Off' : `\$\{v\}%`/.test(rnScreen) && /if \(value == 0\) PowerCopy\.off else "\$value\$\{PowerCopy\.percentSymbol\}"/.test(ktLogic),
  );
  check(
    'the typing unit is the percent sign',
    /unit: '%'/.test(rnScreen) && /typingUnit = "%"/.test(ktCopy) && /PowerCopy\.typingUnit/.test(ktScreen),
  );

  // --- the setting keys ---------------------------------------------------------------------
  console.log('Settings: the same keys, one source');
  const rnKeys = [...new Set([...rnScreen.matchAll(/\bp\.(\w+)/g)].map((m) => m[1]))].sort();
  const powerBlock = block(ktSettings, 'data class UiPower(', ')');
  const ktFields = [...powerBlock.matchAll(/val (\w+): (?:Boolean|Int)/g)].map((m) => m[1]).sort();
  check(`the screen touches ${rnKeys.length} power keys (${rnKeys.join(', ')})`, rnKeys.length === 2);
  check(
    'every key the RN screen touches is a UiPower field, and no other',
    JSON.stringify(rnKeys) === JSON.stringify(ktFields),
    `RN ${JSON.stringify(rnKeys)} KT ${JSON.stringify(ktFields)}`,
  );
  check(
    'every key is read from the payload',
    rnKeys.every((k) => new RegExp(`power\\["${k}"\\]`).test(ktSettings)),
  );
  check(
    'every key is written back into the same payload',
    rnKeys.every((k) => new RegExp(`powerMap\\["${k}"\\] = power\\.${k}`).test(ktSettings)),
  );

  // The schema defaults: power: { downloadOnlyWhileCharging: false, batteryCutoffThreshold: 20 }.
  const tsPower = block(rnTypes, 'power: {', '},');
  const tsDefaults = Object.fromEntries([...tsPower.matchAll(/(downloadOnlyWhileCharging|batteryCutoffThreshold): (true|false|\d+)/g)].map((m) => [m[1], m[2]]));
  check(
    'the defaults are the schema defaults',
    tsDefaults.downloadOnlyWhileCharging === 'false' &&
      tsDefaults.batteryCutoffThreshold === '20' &&
      /DEFAULT_DOWNLOAD_ONLY_WHILE_CHARGING = false/.test(ktSettings) &&
      /DEFAULT_BATTERY_CUTOFF = 20/.test(ktSettings),
    JSON.stringify(tsDefaults),
  );

  // The engine's configuration is built from these same keys, so the toggle and the cutoff reach it.
  const nativeConfig = read('modules/maglev-engine/src/toNativeConfig.ts');
  check(
    'the engine config reads the same two keys',
    rnKeys.every((k) => nativeConfig.includes(`power.${k}`)),
    rnKeys.filter((k) => !nativeConfig.includes(`power.${k}`)).join(', '),
  );

  check('the screen takes the host SettingsStore and writes through updatePower', /settings: SettingsStore/.test(ktScreen) && /settings\.updatePower/.test(ktScreen) && !/updateAppearance/.test(ktScreen));
  const powerJson = block(ktSettings, 'internal fun powerJson', '}');
  check(
    'updatePower writes only the power object of the one payload',
    /kv\.write\(powerJson\(kv\.read\(\), next\)\)/.test(ktStore) && /writePower\(body, power\)/.test(powerJson) && !/appearance/.test(powerJson),
  );
  check('the screen has no second settings source', !/KvStore|maglev_settings|SETTINGS_KEY|Json\./.test([ktScreen, ktCopy, ktLogic].join('\n')));
  check('the screen is registered at its route', /"\/settings\/power" to ComposeScreen/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
  check('the screen takes the one host store', /ComposeData\.settings\?\.let \{ settings -> PowerScreen\(navigation, settings\) \}/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));

  // --- order --------------------------------------------------------------------------------
  console.log('Layout: the same sections in the same order');
  const rnCards = (rnScreen.match(/<Card>\s*\n?\s*<(ListRow|SliderSetting)/g) || []).length;
  check('the RN screen has two cards, a row then a slider', rnCards === 2 && rnScreen.indexOf('<ListRow') < rnScreen.indexOf('<SliderSetting'));
  const order = [
    ['the Charging only card', 'title = PowerCopy.chargingOnly'],
    ['the cutoff card', 'PowerCutoff('],
  ];
  let last = -1;
  let inOrder = true;
  for (const [, marker] of order) {
    const at = ktScreen.indexOf(marker);
    if (at < 0 || at < last) inOrder = false;
    if (at >= 0) last = at;
  }
  check('the screen has the cards in the RN order', inOrder);
  const cutoff = block(ktScreen, 'private fun PowerCutoff', 'private fun CutoffTypingSheet');
  check(
    'the slider names the value, draws the track, then the caption',
    cutoff.indexOf('PowerCopy.pauseBelow') < cutoff.indexOf('StepSlider(') &&
      cutoff.indexOf('StepSlider(') < cutoff.indexOf('SettingsCaption(PowerCopy.pauseBelowCaption)'),
  );
  check(
    'the charging row keeps its title and subtitle',
    /title="Charging only"[\s\S]{0,120}?subtitle="Download only while plugged in\."/.test(rnScreen) &&
      /title = PowerCopy\.chargingOnly/.test(ktScreen) &&
      /subtitle = PowerCopy\.chargingOnlyCaption/.test(ktScreen),
  );
  check('both rows are focus anchors, so a search result can reach them', /FocusAnchor\(anchorKey = rowKey\(PowerCopy\.chargingOnly\)\)/.test(ktScreen) && /FocusAnchor\(anchorKey = rowKey\(PowerCopy\.pauseBelow\)\)/.test(ktScreen));

  // --- accessibility ------------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and states');
  check(
    'Charging only: the switch is labelled',
    /accessibilityLabel="Charging only"/.test(rnScreen) && /accessibilityLabel = PowerCopy\.chargingOnly/.test(ktScreen),
  );
  check(
    'the slider is adjustable: label, spoken value, range and step actions',
    /accessibilityRole="adjustable"/.test(rnStep) &&
      /accessibilityValue=\{\{ min: 0, max: last, now: nearest, text: valueText\(nearest\) \}\}/.test(rnStep) &&
      /accessibilityActions=\{\[\{ name: 'increment' \}, \{ name: 'decrement' \}\]\}/.test(rnStep) &&
      /contentDescription = label/.test(ktSlider) &&
      /stateDescription = valueText\(nearest\)/.test(ktSlider) &&
      /progressBarRangeInfo = ProgressBarRangeInfo\(nearest\.toFloat\(\), 0f\.\.last\.toFloat\(\)\)/.test(ktSlider) &&
      /CustomAccessibilityAction\("Increment"\)/.test(ktSlider) &&
      /CustomAccessibilityAction\("Decrement"\)/.test(ktSlider),
  );
  check(
    'the value is the button that opens the field, with its hint',
    /accessibilityRole="button"/.test(rnSlider) &&
      /accessibilityLabel=\{`\$\{label\}: \$\{text\}`\}/.test(rnSlider) &&
      /accessibilityHint="Opens a field to type a value"/.test(rnSlider) &&
      /contentDescription = "\$\{PowerCopy\.pauseBelow\}: \$text"/.test(ktScreen) &&
      /hint = PowerCopy\.typingHint/.test(ktScreen),
  );
  check(
    'a labelled control hides its inner text',
    /Modifier\.a11yHidden\(\)/.test(ktScreen) && /\.a11yHidden\(\)/.test(ktSlider),
  );
  check(
    'the slider is a 44 dp strip with a 44 dp thumb target',
    /const height = touch\.min/.test(rnStep) &&
      /width: touch\.min, height: touch\.min/.test(rnStep) &&
      /\.height\(MaglevTouch\.min\)/.test(ktSlider) &&
      /\.size\(MaglevTouch\.min\)/.test(ktSlider),
  );
  check(
    'the typing sheet labels the field with the setting, shows the error and keeps Save for a valid value',
    /accessibilityLabel=\{title\}/.test(rnParts) &&
      /disabled=\{!!error\}/.test(rnParts) &&
      /<Button label="Cancel" variant="ghost"/.test(rnParts) &&
      /accessibilityLabel = PowerCopy\.pauseBelow/.test(ktScreen) &&
      /error = if \(touched && parsed == null\) PowerCopy\.typingError else null/.test(ktScreen) &&
      /disabled = parsed == null/.test(ktScreen) &&
      /label = PowerCopy\.cancel[\s\S]*?variant = ButtonVariant\.Ghost/.test(ktScreen),
  );
  check(
    'the typing field is numeric and focuses when the sheet opens',
    /keyboardType=\{numeric \? \(decimal \? 'decimal-pad' : 'number-pad'\) : 'default'\}/.test(rnParts) &&
      /KeyboardType\.Number/.test(ktScreen) &&
      /onOpened = \{/.test(ktScreen) &&
      /focus\.requestFocus\(\)/.test(ktScreen) &&
      /focusRequester: FocusRequester\? = null/.test(read(`${KIT}/TextField.kt`)),
  );
  check(
    'the typed value is trimmed and parsed by the screen rule',
    /validate=\{\(raw\) => \(typing\.parse\(raw\) === null \? typing\.error : null\)\}/.test(rnSlider) &&
      /onSubmit=\{\(raw\) => \{[\s\S]*?typing\.parse\(raw\)/.test(rnSlider) &&
      /parsePercent\(text\.trim\(\)\)/.test(ktScreen),
  );

  // --- theme only ---------------------------------------------------------------------------
  console.log('Theme only, no second store');
  const screenNoComments = strip([ktScreen, ktCopy, ktLogic, ktSlider].join('\n'));
  check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
  check('no raw Color literal', !/Color\(0x/.test(screenNoComments));
  check('the screen reads the theme', /MaglevTheme\.colors/.test(ktScreen) && /MaglevTheme\.type/.test(ktScreen));
  check('the slider uses theme spacing and touch tokens', /MaglevTouch\.min/.test(ktSlider) && /MaglevSpacing/.test(ktScreen));

  // --- the slider is the RN primitive, prop by prop ------------------------------------------
  console.log('Kit: StepSlider keeps the RN props');
  const rnSliderProps = block(rnStep, 'export interface StepSliderProps {', '}');
  for (const [rn, kt] of [
    ['steps', 'steps'],
    ['index', 'index'],
    ['onChange', 'onChange'],
    ['label', 'label'],
    ['valueText', 'valueText'],
    ['stopLabels', 'stopLabels'],
    ['nearestIndex', 'nearestIndex'],
  ]) {
    check(`StepSlider: ${rn} is ${kt}`, new RegExp(`\\b${rn}\\??:`).test(rnSliderProps) && new RegExp(`\\b${kt}:`).test(ktSlider));
  }
  check(
    'StepSlider: a fractional index keeps the thumb between stops, a screen reader step may snap it',
    /if \(!stepping && index != Math\.rint\(index\) && clamped == nearest\) return/.test(ktSlider) &&
      /moveNow\.value\(floor\(index\)\.toInt\(\) \+ 1, true\)/.test(ktSlider) &&
      /moveNow\.value\(ceil\(index\)\.toInt\(\) - 1, true\)/.test(ktSlider),
  );

  // --- files and wiring ---------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['PowerCopy.kt', ktCopy],
    ['PowerLogic.kt', ktLogic],
    ['PowerScreen.kt', ktScreen],
    ['StepSlider.kt', ktSlider],
    ['SettingsPage.kt', ktPage],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the screen route exists in the registry', /Destination\("\/settings\/power"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-power|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-power.js'));

  console.log('The pure contract is a JUnit test');
  const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/power/PowerLogicTest.kt';
  check('PowerLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
  const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
  for (const name of ['the stops are every 5 percent', 'nearest stop', 'exact position', 'label is Off', 'typed level', 'only a short track']) {
    check(`the logic test covers ${name}`, test.includes(name));
  }
  const dataTest = read('modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/SettingsStateTest.kt');
  for (const name of ['power reads the schema defaults', 'a power write keeps appearance', 'the store writes power once']) {
    check(`the data test covers ${name}`, dataTest.includes(name));
  }
  const jvm = read('scripts/test-compose-settings-jvm.js');
  check('the JVM runner compiles the Power logic and its test', jvm.includes('power/PowerLogic.kt') && jvm.includes('power/PowerLogicTest.kt'));
  check('the JVM runner compiles the payload store and its test', jvm.includes('SettingsStore.kt') && jvm.includes('SettingsStateTest.kt'));

  console.log(failed === 0 ? '\ncompose power: all checks passed' : `\ncompose power: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
