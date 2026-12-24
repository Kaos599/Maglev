#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Downloads screen (ui/screens/settings/downloads) and the
 * React Native original (app/settings/downloads.tsx plus the shared parts it reads:
 * components/settings/PartsSection.tsx, RetrySection.tsx, ClipboardSetting.tsx,
 * SliderSetting.tsx, SettingsParts.tsx, constants/copy.ts and constants/clipboardCopy.ts).
 *
 * It checks the copy string by string, the order of the sections and rows, the setting keys the
 * screen reads and writes, the accessibility contract (switch labels, the slider's value and
 * range, hidden inner text, the typing sheet) and that every setting has one source: the
 * SettingsStore payload or the two RN kv keys, never a copy in the screen.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by DownloadsLogicTest,
 * SliderLogicTest and DownloadsStateTest under JUnit.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/downloads';
const SETTINGS = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings';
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

/** One `const val name = "value"` from a Kotlin copy object. */
function kotlinConst(src, name) {
  const m = new RegExp(`const val ${name} = "((?:[^"\\\\]|\\\\.)*)"`).exec(src);
  return m ? m[1].replace(/\\"/g, '"') : undefined;
}

/** Pairs (key, value) from `key: 'value'` entries of an object literal. */
function pairs(src, regex) {
  return [...src.matchAll(regex)].map((m) => [m[1], m[2]]);
}

/** Whether every bracket, brace and paren closes, outside strings and comments. */
function balanced(src) {
  const stack = [];
  const closing = { ')': '(', ']': '[', '}': '{' };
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
      if (stack.pop() !== closing[c]) return false;
    }
  }
  return stack.length === 0;
}

(async () => {
  const rnScreen = read('app/settings/downloads.tsx');
  const rnCopy = read('constants/copy.ts');
  const rnClipboard = read('constants/clipboardCopy.ts');
  const rnPartsSection = read('components/settings/PartsSection.tsx');
  const rnRetry = read('components/settings/RetrySection.tsx');
  const rnClipboardSetting = read('components/settings/ClipboardSetting.tsx');
  const rnSlider = read('components/settings/SliderSetting.tsx');
  const rnStep = read('components/ui/StepSlider.tsx');
  const rnSettingsParts = read('components/settings/SettingsParts.tsx');
  const rnLinkPrefs = read('utils/prefs/linkDownloads.ts');
  const rnClipboardPrefs = read('utils/prefs/clipboard.ts');
  const rnSources = [rnScreen, rnCopy, rnClipboard, rnPartsSection, rnRetry, rnClipboardSetting, rnSlider, rnStep, rnSettingsParts].join('\n');

  const ktCopy = read(`${SCREEN}/DownloadsCopy.kt`);
  const ktLogic = read(`${SCREEN}/DownloadsLogic.kt`);
  const ktScreen = read(`${SCREEN}/DownloadsScreen.kt`);
  const ktSlider = read(`${SETTINGS}/SliderSetting.kt`);
  const ktSliderLogic = read(`${SETTINGS}/SliderLogic.kt`);
  const ktInput = read(`${SETTINGS}/SettingsInputSheet.kt`);
  const ktPage = read(`${SETTINGS}/SettingsPage.kt`);
  const ktStep = read(`${KIT}/StepSlider.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen, ktSlider, ktSliderLogic, ktInput, ktPage, ktStep].join('\n');
  const ktData = read(`${DATA}/DownloadsState.kt`);
  const ktSettings = read(`${DATA}/SettingsState.kt`);
  const ktStore = read(`${DATA}/SettingsStore.kt`);

  // --- copy: every string, from its RN source ------------------------------------------------
  console.log('Copy: the same words, the same order');
  const rnRetryCopy = block(rnRetry, 'const retryCopy = {', '} as const;');
  const RETRY = pairs(rnRetryCopy, /(\w+): '([^']+)'/g);
  const RETRY_CONST = { title: 'retryTitle', keepTitle: 'retryKeepTitle', keepSubtitle: 'retryKeepSubtitle', caption: 'retryCaption', custom: 'custom', typeSubtitle: 'retryTypeSubtitle', typeError: 'retryTypeError' };
  for (const [key, value] of RETRY) {
    check(`retryCopy.${key} is ported`, RETRY_CONST[key] != null && kotlinConst(ktCopy, RETRY_CONST[key]) === value, `RN "${value}" KT "${kotlinConst(ktCopy, RETRY_CONST[key] ?? '')}"`);
  }

  const quickSetting = /setting: \{\s*title: '([^']+)',\s*subtitle: '([^']+)',/.exec(rnCopy);
  check('quickShareCopy.setting.title is ported', quickSetting != null && kotlinConst(ktCopy, 'shareTitle') === quickSetting[1]);
  check('quickShareCopy.setting.subtitle is ported', quickSetting != null && kotlinConst(ktCopy, 'shareSubtitle') === quickSetting[2]);
  const clipTitle = /settingTitle: '([^']+)'/.exec(rnClipboard);
  const clipSubtitle = /settingSubtitle: '([^']+)'/.exec(rnClipboard);
  check('clipboardCopy.settingTitle is ported', clipTitle != null && kotlinConst(ktCopy, 'clipboardTitle') === clipTitle[1]);
  check('clipboardCopy.settingSubtitle is ported', clipSubtitle != null && kotlinConst(ktCopy, 'clipboardSubtitle') === clipSubtitle[1]);

  const parts = /label="([^"]+)"\s*caption="([^"]+)"/g;
  const rnPartSliders = [...rnPartsSection.matchAll(parts)].map((m) => [m[1], m[2]]);
  check(
    'the two link-download sliders keep their labels and captions',
    JSON.stringify(rnPartSliders) ===
      JSON.stringify([
        ['Parts per download', 'More can be faster. Some servers allow only one.'],
        ['Video stream parts at once', 'For videos saved from sites. Faster on a fast connection. Uses more memory.'],
      ]) &&
      rnPartSliders.every(([label, caption]) => ktCopy.includes(`"${label}"`) && ktCopy.includes(`"${caption}"`)),
    JSON.stringify(rnPartSliders),
  );

  const inventory = [
    'Adding and finishing',
    'Adding downloads',
    'Link downloads',
    'When downloads finish',
    'Close when done',
    'Exit Maglev after the last download finishes.',
    'Resume after restart',
    'Continue downloads after the phone restarts or Maglev updates.',
  ];
  const missingRn = inventory.filter((s) => !rnScreen.includes(s));
  const missingKt = inventory.filter((s) => !ktCopy.includes(s));
  check(
    `every page string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
    missingRn.length === 0 && missingKt.length === 0,
  );

  // The other direction: every const in the copy file is a string the RN source has.
  const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const stray = consts.filter(([, value]) => !rnSources.includes(value));
  check(`every DownloadsCopy const comes from the RN source (${consts.length})${stray.length ? ' (stray: ' + stray.map((c) => c[0]).join(', ') + ')' : ''}`, stray.length === 0);
  const unused = consts.filter(([name]) => !new RegExp(`DownloadsCopy\\.${name}\\b`).test(ktScreen + ktLogic));
  check(`every DownloadsCopy const is used${unused.length ? ' (unused: ' + unused.map((c) => c[0]).join(', ') + ')' : ''}`, unused.length === 0);

  // --- keys and sources ----------------------------------------------------------------------
  console.log('Settings: the same keys, one source');
  const fields = ['addWithoutAsking', 'autoExitOnComplete', 'resumeAfterRestart', 'autoRetry', 'autoRetryDelayMin', 'autoRetryAlways'];
  const rnKeys = [
    ['addWithoutAsking', /settings\.storage\.addWithoutAsking/],
    ['autoExitOnComplete', /p\.autoExitOnComplete/],
    ['resumeAfterRestart', /p\.resumeAfterRestart/],
    ['autoRetry', /b\.autoRetry\b/],
    ['autoRetryDelayMin', /b\.autoRetryDelayMin/],
    ['autoRetryAlways', /b\.autoRetryAlways/],
  ];
  for (const [field, re] of rnKeys) {
    check(
      `${field}: read from the payload and written back`,
      re.test(rnScreen + rnRetry) &&
        new RegExp(`\\b${field}\\b`).test(ktData) &&
        new RegExp(`["']${field}["']`).test(ktData) &&
        new RegExp(`(copy\\(${field} =|copy\\(autoRetry = "after", autoRetryDelayMin)`).test(ktScreen + ktLogic),
    );
  }
  check('the retry mode is only off or after', /if \(retry == "off" \|\| retry == "after"\)/.test(ktData) && /AutoRetryMode = 'off' \| 'after'/.test(read('modules/maglev-engine/src/MaglevSettings.types.ts')));
  check('a retry pick keeps the last wait when turned off', /copy\(autoRetry = "off"\)/.test(ktLogic) && /autoRetry: 'off'/.test(rnRetry));
  check('the link counts use the RN key and the RN normalization', /LINK_DOWNLOADS_KEY/.test(ktData) && rnLinkPrefs.includes('maglev.linkDownloads.prefs.v1') && /normalizeDownloadParts/.test(ktData) && /normalizeDownloadParts/.test(rnLinkPrefs));
  check('the copied-link prompt uses the RN key', /CLIPBOARD_CATCH_KEY = "maglev\.clipboard\.catch\.v1"/.test(ktData) && rnClipboardPrefs.includes('maglev.clipboard.catch.v1'));
  check('the screen has no second settings source', !/KvStore|maglev_settings|SETTINGS_KEY|maglev\.linkDownloads|maglev\.clipboard/.test([ktScreen, ktCopy, ktLogic].join('\n')));
  check('the screen takes the host stores', /settings: SettingsStore/.test(ktScreen) && /prefs: DownloadsPrefsStore/.test(ktScreen));
  const composeScreens = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
  const composeData = read(`${DATA}/ComposeData.kt`);
  check('the payload store is the host one', /ComposeData\.settings/.test(composeScreens) && /SettingsStore\.open\(context\)/.test(composeData));
  check('the auxiliary prefs are the host one', /ComposeData\.downloadsPrefs/.test(composeScreens) && /DownloadsPrefsStore\.open\(context\)/.test(composeData));
  check('a foreground reload sees the RN screens\' changes', /downloadsPrefs\.reload\(\)/.test(composeData) && /_downloads\.value = downloadsOf\(body\)/.test(ktStore));
  check('the write is a read-modify-write of the one payload', /editSettingsJson\(raw\)/.test(ktData) && /fun editSettingsJson/.test(ktSettings));

  // --- order ---------------------------------------------------------------------------------
  console.log('Layout: the same sections and rows in the same order');
  const order = [
    ['Adding downloads header', 'SectionHeader(DownloadsCopy.addingSection)'],
    ['shared links row', 'title = DownloadsCopy.shareTitle'],
    ['copied links row', 'title = DownloadsCopy.clipboardTitle'],
    ['Link downloads header', 'SectionHeader(DownloadsCopy.linkSection)'],
    ['parts slider', 'label = DownloadsCopy.partsLabel'],
    ['stream chunks slider', 'label = DownloadsCopy.streamLabel'],
    ['retry slider', 'label = DownloadsCopy.retryTitle'],
    ['retry keep row', 'title = DownloadsCopy.retryKeepTitle'],
    ['retry caption', 'SliderCaption(DownloadsCopy.retryCaption)'],
    ['When downloads finish header', 'SectionHeader(DownloadsCopy.finishSection)'],
    ['close row', 'title = DownloadsCopy.closeTitle'],
    ['resume row', 'title = DownloadsCopy.resumeTitle'],
  ];
  let last = -1;
  let inOrder = true;
  for (const [name, marker] of order) {
    const at = ktScreen.indexOf(marker);
    if (at < 0 || at < last) inOrder = false;
    if (at >= 0) last = at;
  }
  check(`the screen has the ${order.length} pieces in the RN order`, inOrder);
  const rnOrder = ['Adding downloads', 'quickShareCopy.setting.title', '<ClipboardSetting', 'Link downloads', '<PartsSection', '<RetrySection', 'When downloads finish', 'Close when done', 'Resume after restart'];
  let rnLast = -1;
  let rnInOrder = true;
  for (const marker of rnOrder) {
    const at = rnScreen.indexOf(marker);
    if (at < 0 || at < rnLast) rnInOrder = false;
    if (at >= 0) rnLast = at;
  }
  check('the RN screen reads in that order too', rnInOrder);
  check('the keep row shows only while retry is on', /if \(downloads\.autoRetry != "off"\)/.test(ktScreen) && /\{b\.autoRetry === 'off' \? null :/.test(rnRetry));

  // --- accessibility -------------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and states');
  check('every switch row is not merged and its switch is labelled', /accessory = \{ Toggle\(value = value, onValueChange = onChange, accessibilityLabel = title\) \}/.test(ktScreen) && /<Toggle[\s\S]{0,200}accessibilityLabel=/.test(rnScreen + rnRetry + rnPartsSection + rnClipboardSetting));
  for (const name of ['shareTitle', 'clipboardTitle', 'retryKeepTitle', 'closeTitle', 'resumeTitle']) {
    check(`${name} is a row of its own`, new RegExp(`title = DownloadsCopy\\.${name}`).test(ktScreen));
  }
  check('the slider speaks its label, its value and its range', /label = label/.test(ktSlider) && /stateDescription = valueText\(nearest\)/.test(ktStep) && /progressBarRangeInfo = ProgressBarRangeInfo\(nearest\.toFloat\(\), 0f\.\.last\.toFloat\(\)\)/.test(ktStep));
  check('the slider steps through screen-reader actions', /CustomAccessibilityAction\("Increment"\)/.test(ktStep) && /CustomAccessibilityAction\("Decrement"\)/.test(ktStep) && /accessibilityActions=\{\[\{ name: 'increment' \}, \{ name: 'decrement' \}\]\}/.test(rnStep));
  check('the slider is a 44 dp grab strip', /height\(MaglevTouch\.min\)/.test(ktStep) && /const height = touch\.min/.test(rnStep));
  check('the thumb is a 44 dp target around the 20 dp dot', /size\(MaglevTouch\.min\)/.test(ktStep) && /THUMB = 20/.test(rnStep));
  check('the stop labels are hidden from screen readers', /\.a11yHidden\(\)/.test(ktStep) && /importantForAccessibility="no"/.test(rnStep));
  check('the value beside the label is hidden or a labelled button', /KitText\(text, type\.mono, colors\.text, Modifier\.a11yHidden\(\)/.test(ktSlider) && /contentDescription = "\$label: \$text/.test(ktSlider) && rnSlider.includes('accessibilityLabel={`${label}: ${text}`}'));
  check('the value button says it opens a field', /contentDescription = "\$label: \$text\. Opens a field to type a value"/.test(ktSlider) && /accessibilityHint="Opens a field to type a value"/.test(rnSlider));
  check('Custom is a labelled button that opens the same field', /contentDescription = "\$customLabel \$\{label\.lowercase\(\)\}"/.test(ktSlider) && rnSlider.includes('accessibilityLabel={`${customLabel} ${label.toLowerCase()}`}'));
  check('the value and Custom buttons are 44 dp targets', (ktSlider.match(/heightIn\(min = MaglevTouch\.min\)/g) || []).length === 2 && /hitSlop/.test(rnSlider));
  check('the typing sheet disables Save while invalid and shows the error after an edit', /disabled = error != null/.test(ktInput) && /error = if \(touched\) error else null/.test(ktInput) && /disabled=\{!!error\}/.test(rnSettingsParts) && /touched && error \? error : undefined/.test(rnSettingsParts));
  check('each slider anchors for the focus param', /FocusAnchor\(anchorKey = rowKey\(label\)\)/.test(ktSlider) && /<FocusAnchor anchorKey=\{rowKey\(label\)\}>/.test(rnSlider));
  check('every switch row anchors too', [...ktScreen.matchAll(/^\s+ToggleRow\($/gm)].length === 5 && /FocusAnchor\(anchorKey = rowKey\(title\)\)/.test(ktScreen));
  check('stop names appear only for a short track', /MAX_LABELLED_STOPS = 7/.test(ktSlider) && /MAX_LABELLED = 7/.test(rnSlider));
  check('the retry slider keeps a typed value exact', /exactPosition = true/.test(ktScreen) && /exactPosition/.test(rnRetry) && /exactPosition/.test(ktSlider));
  check('the retry value offers Custom', /customLabel = DownloadsCopy\.custom/.test(ktScreen) && /customLabel=\{retryCopy\.custom\}/.test(rnRetry));

  // --- theme only ----------------------------------------------------------------------------
  console.log('Theme only, no second store');
  const noComments = strip([ktScreen, ktCopy, ktLogic, ktSlider, ktSliderLogic].join('\n'));
  check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(noComments));
  check('no raw Color literal', !/Color\(0x/.test(noComments));

  // --- files and wiring ----------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['DownloadsCopy.kt', ktCopy],
    ['DownloadsLogic.kt', ktLogic],
    ['DownloadsScreen.kt', ktScreen],
    ['SliderSetting.kt', ktSlider],
    ['SliderLogic.kt', ktSliderLogic],
    ['SettingsInputSheet.kt', ktInput],
    ['StepSlider.kt', ktStep],
    ['DownloadsState.kt', ktData],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the screen is registered at its route', /"\/settings\/downloads" to ComposeScreen/.test(composeScreens));
  check('the screen route exists in the registry', /Destination\("\/settings\/downloads"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-downloads|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-downloads.js'));

  console.log('The pure contract is a JUnit test');
  const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/downloads/DownloadsLogicTest.kt';
  check('DownloadsLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
  const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
  for (const name of ['the slider value', 'a wait reads', 'zero turns retry off', 'typed minutes']) {
    check(`the logic test covers ${name}`, test.includes(name));
  }
  check('the JVM suite runs it', read('scripts/test-compose-settings-jvm.js').includes('DownloadsLogicTest.kt'));

  console.log(failed === 0 ? '\ncompose downloads: all checks passed' : `\ncompose downloads: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
