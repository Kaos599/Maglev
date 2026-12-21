#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Notifications screen
 * (ui/screens/settings/notifications) and the React Native original (app/settings/notifications.tsx
 * plus the shared parts it reads: components/settings/SettingsParts.tsx,
 * components/settings/NotificationPreview.tsx, components/ui/SegmentedControl.tsx,
 * components/ui/Toggle.tsx and constants/copy.ts).
 *
 * It checks the copy string by string, the order of the cards and their states, the setting keys
 * the screen reads and writes, the accessibility contract (labels, hints, hidden preview, 44 dp
 * targets in the kit) and that notifications have one source: the SettingsStore, no kv read of
 * its own, no hex outside the theme.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by
 * NotificationsLogicTest and SettingsStateTest under JUnit.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/notifications';
const SETTINGS_SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings';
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

/** Every `key: 'value'` pair in a block. */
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

(async () => {
  const rnScreen = read('app/settings/notifications.tsx');
  const rnCopy = read('constants/copy.ts');
  const rnPreview = read('components/settings/NotificationPreview.tsx');
  const rnParts = read('components/settings/SettingsParts.tsx');
  const rnSegmented = read('components/ui/SegmentedControl.tsx');
  const rnToggle = read('components/ui/Toggle.tsx');
  const rnSources = [rnScreen, rnCopy, rnPreview, rnParts, rnSegmented, rnToggle].join('\n');

  const ktCopy = read(`${SCREEN}/NotificationsCopy.kt`);
  const ktLogic = read(`${SCREEN}/NotificationsLogic.kt`);
  const ktScreen = read(`${SCREEN}/NotificationsScreen.kt`);
  const ktPreview = read(`${SCREEN}/NotificationPreview.kt`);
  const ktPage = read(`${SETTINGS_SCREEN}/SettingsPage.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen, ktPreview, ktPage].join('\n');
  const ktSettings = read(`${DATA}/SettingsState.kt`);

  // --- copy: every string this screen uses ------------------------------------------------
  console.log('Copy: the same words, the same order');
  const noticesBlock = block(rnCopy, 'export const notificationsCopy = {', '} as const;');
  const previewBlock = block(rnCopy, 'export const notificationPreviewCopy = {', '} as const;');
  const rnNotices = Object.fromEntries(pairs(noticesBlock, /(\w+): '([^']*)'/g));
  const rnPreviewStrings = Object.fromEntries(pairs(previewBlock, /(\w+): '([^']*)'/g));

  // Every notificationsCopy entry the RN screen names, by name.
  const usedNames = [...new Set([...rnScreen.matchAll(/\bcopy\.(\w+)/g)].map((m) => m[1]))];
  const ktConsts = Object.fromEntries(pairs(ktCopy, /const val (\w+) = "([^"]*)"/g));
  for (const name of usedNames) {
    check(`notificationsCopy.${name} is ported with the same words`, rnNotices[name] !== undefined && ktConsts[name] === rnNotices[name], `RN ${JSON.stringify(rnNotices[name])} KT ${JSON.stringify(ktConsts[name])}`);
  }

  // The preview's own words: every string the preview names exists in Kotlin, and back.
  const previewNames = [...new Set([...rnPreview.matchAll(/\bcopy\.(\w+)/g)].map((m) => m[1]))].filter((n) => n !== 'files');
  const ktPreviewValues = Object.entries(ktConsts).filter(([n]) => n.startsWith('preview')).map(([, v]) => v);
  for (const name of previewNames) {
    check(`notificationPreviewCopy.${name} is ported`, ktPreviewValues.includes(rnPreviewStrings[name]), JSON.stringify(rnPreviewStrings[name]));
  }
  const rnPreviewValues = Object.values(rnPreviewStrings);
  const strayPreview = Object.entries(ktConsts).filter(([n, v]) => n.startsWith('preview') && !rnPreviewValues.includes(v));
  check(`every preview const comes from notificationPreviewCopy${strayPreview.length ? ' (stray: ' + strayPreview.map((s) => s[0]).join(', ') + ')' : ''}`, strayPreview.length === 0);

  // The sample files, in order.
  const rnFiles = [...block(previewBlock, 'files: [', '],').matchAll(/\{ file: '([^']+)', pct: (\d+), text: '([^']+)' \}/g)].map((m) => [m[1], Number(m[2]), m[3]]);
  const ktFiles = [...ktCopy.matchAll(/PreviewFile\("([^"]+)", (\d+), "([^"]+)"\)/g)].map((m) => [m[1], Number(m[2]), m[3]]);
  check(`the ${rnFiles.length} sample files keep their name, percent and text`, JSON.stringify(rnFiles) === JSON.stringify(ktFiles), `RN ${JSON.stringify(rnFiles)} KT ${JSON.stringify(ktFiles)}`);

  // The screen's own literal rows.
  const literals = [
    'Notifications',
    'Finished-download alerts',
    'Choose sound and banners in Android settings.',
    'Opens Android settings',
    'Live progress in status bar',
    'Shows download progress at the top of your screen.',
    'On',
    'Off',
  ];
  const missingRn = literals.filter((s) => !rnSources.includes(s));
  const missingKt = literals.filter((s) => !ktAll.includes(s));
  check(`every screen literal is in both sources (${literals.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`, missingRn.length === 0 && missingKt.length === 0);

  const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const strayConsts = consts.filter(([, value]) => !rnSources.includes(value));
  check(`every NotificationsCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`, strayConsts.length === 0);
  // Usable bare (inside the copy object's own lists) or qualified from a screen.
  const unusedConsts = consts.filter(([name]) => !new RegExp(`\\b${name}\\b`).test(ktAll.replace(`const val ${name} =`, '')));
  check(`every NotificationsCopy const is used${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`, unusedConsts.length === 0);

  // --- the setting keys -------------------------------------------------------------------
  console.log('Settings: the same keys, one source');
  const noticesTs = read('modules/maglev-engine/src/MaglevSettings.types.ts');
  const interfaceProps = [...block(noticesTs, 'export interface NotificationSettings {', '}').matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1]);
  const ktFields = [...ktSettings.matchAll(/val (\w+): (?:String|Boolean)/g)].map((m) => m[1]);
  const uiFields = [...block(ktSettings, 'internal data class UiNotifications(', ') {').matchAll(/val (\w+): (?:String|Boolean)/g)].map((m) => m[1]);
  check(`NotificationSettings has ${interfaceProps.length} fields (${interfaceProps.join(', ')})`, interfaceProps.length === 2);
  check('UiNotifications has exactly the schema fields', JSON.stringify(interfaceProps) === JSON.stringify(uiFields), `TS ${interfaceProps} KT ${uiFields}`);
  check('both fields are in the one settings payload', interfaceProps.every((f) => ktFields.includes(f) || new RegExp(`notifications\\["${f}"\\]`).test(ktSettings)));
  check('the screen reads the payload through the host store',
    /settings\.notifications\.collectAsState\(\)/.test(ktScreen) &&
    /val notifications: StateFlow<UiNotifications>/.test(read(`${DATA}/SettingsStore.kt`)));
  check('the screen writes each field through updateNotifications', /updateNotifications \{ it\.copy\(downloads = mode\) \}/.test(ktScreen) && /updateNotifications \{ it\.copy\(bigOwn = on\) \}/.test(ktScreen));
  check('the screen has no second settings source', !/KvStore|maglev_settings|SETTINGS_KEY/.test([ktScreen, ktPreview].join('\n')));
  check('the screen takes the host SettingsStore', /settings: SettingsStore/.test(ktScreen) && /ComposeData\.settings/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));

  // --- states and order --------------------------------------------------------------------
  console.log('States: the same cards, in the same order');
  const order = [
    ['Downloads card', 'FocusAnchor(rowKey(NotificationsCopy.downloadsTitle))'],
    ['Preview and choice', 'SegmentedControl('],
    ['Caption', 'Caption(downloadsCaption(notices.downloads))'],
    ['Big own card', 'if (bigOwnVisible(notices.downloads))'],
    ['Finished alerts', 'FocusAnchor(rowKey(NotificationsCopy.finishedTitle))'],
    ['Live updates card', 'if (liveUpdatesVisible(sdkInt))'],
  ];
  let last = -1;
  let inOrder = true;
  for (const [name, marker] of order) {
    const at = ktScreen.indexOf(marker);
    if (at < 0 || at < last) inOrder = false;
    if (at >= 0) last = at;
  }
  check(`the screen has the ${order.length} parts in the RN order`, inOrder);
  check('the choice shows the normalized saved mode', /value = previewKind\(notices\.downloads\)/.test(ktScreen) && /notices\.downloads === 'each' \? 'each' : 'summary'/.test(rnScreen));
  check('the caption follows the mode', /notices\.downloads === 'each' \? copy\.eachBody : copy\.summaryBody/.test(rnScreen) && /if \(downloads == "each"\) NotificationsCopy\.eachBody else NotificationsCopy\.summaryBody/.test(ktLogic));
  check('the big switch hides when one per download is chosen', /notices\.downloads !== 'each' \? \(/.test(rnScreen) && /downloads != "each"/.test(ktLogic));
  check('the preview follows kind and bigOwn', /kind=\{notices\.downloads === 'each' \? 'each' : 'summary'\}/.test(rnScreen) && /bigOwn=\{notices\.downloads !== 'each' && notices\.bigOwn\}/.test(rnScreen) && /kind = previewKind\(notices\.downloads\)/.test(ktScreen) && /bigOwn = bigOwnPreview\(notices\.downloads, notices\.bigOwn\)/.test(ktScreen));
  check('the Live Updates row starts at API 36', /LIVE_UPDATES_API = 36/.test(rnScreen) && /Number\(Platform\.Version\) >= LIVE_UPDATES_API/.test(rnScreen) && /internal const val LIVE_UPDATES_API: Int = 36/.test(ktLogic) && /sdkInt >= LIVE_UPDATES_API/.test(ktLogic));
  check('the Live Updates value is On/Off from the permission', /permissionStatus\?\.liveUpdates === 'granted'/.test(rnScreen) && /liveUpdatesOn\(permissions\?\.liveUpdates\)/.test(ktScreen) && /liveUpdates == "granted"/.test(ktLogic));
  check('the summary bar is the mean of its rows', /const avg = \(rows: readonly \{ pct: number \}\[\]\) => Math\.round\(rows\.reduce\(\(n, r\) => n \+ r\.pct, 0\) \/ rows\.length\)/.test(rnPreview) && /Math\.round\(values\.sum\(\)\.toDouble\(\) \/ values\.size\)/.test(ktLogic));
  check('API 36 hides the file rows under the summary', /const rowsShown = !\(Platform\.OS === 'android' && Number\(Platform\.Version\) >= 36\)/.test(rnPreview) && /fun previewRowsShown\(sdkInt: Int\): Boolean = sdkInt < LIVE_UPDATES_API/.test(ktLogic));
  check('three rows then +N more', /const MAX_ROWS = 3/.test(rnPreview) && ktLogic.includes('files.take(max) + PreviewRow("+${files.size - max} more", -1)'));

  // --- accessibility ------------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and states');
  check('the choice is a labelled segmented control with the RN test id',
    /accessibilityLabel=\{copy\.downloadsTitle\}/.test(rnScreen) && /testID="download-notices-choice"/.test(rnScreen) &&
    /accessibilityLabel = NotificationsCopy\.downloadsTitle/.test(ktScreen) && /testID = "download-notices-choice"/.test(ktScreen));
  check('the segmented control is a radio group of radios',
    /accessibilityRole="radiogroup"/.test(rnSegmented) && /accessibilityRole="radio"/.test(rnSegmented) &&
    /selectableGroup\(\)/.test(read(`${KIT}/SegmentedControl.kt`)) && /Role\.RadioButton/.test(read(`${KIT}/SegmentedControl.kt`)));
  check('the big switch is labelled',
    /accessibilityLabel=\{copy\.bigTitle\}/.test(rnScreen) && /accessibilityLabel = NotificationsCopy\.bigTitle/.test(ktScreen) &&
    /accessibilityRole="switch"/.test(rnToggle) && /role = Role\.Switch/.test(read(`${KIT}/Toggle.kt`)));
  check('the finished row opens Android settings with a hint',
    /maglevEngine\.openNotificationSettings\('completed'\)/.test(rnScreen) && /accessibilityHint="Opens Android settings"/.test(rnScreen) &&
    /Notifications\.openChannelSettings\(context, Notifications\.CH_COMPLETED\)/.test(ktScreen) && /accessibilityHint = NotificationsCopy\.opensAndroidSettings/.test(ktScreen));
  check('the live row opens the Live Updates settings with a hint',
    /openLiveUpdateSettings\(\)/.test(rnScreen) && /permissionStatus\?\.liveUpdates/.test(rnScreen) &&
    /PermissionHelper\.openLiveUpdateSettings\(context\)/.test(ktScreen) && /engineStatus\.permissions\.collectAsState/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
  check('the preview is hidden from screen readers',
    /accessibilityElementsHidden importantForAccessibility="no-hide-descendants"/.test(rnPreview) && /clearAndSetSemantics \{\}/.test(ktPreview));
  check('a control with its own label hides its inner text',
    /Modifier\.a11yHidden\(\)/.test(read(`${KIT}/SegmentedControl.kt`)) && /Modifier\.a11yHidden\(\)/.test(read(`${KIT}/Chip.kt`)));
  check('the rows and choices keep 44 dp targets in the kit',
    /MaglevTouch\.min/.test(read(`${KIT}/SegmentedControl.kt`)) && /MIN_TOUCH_DP/.test(read(`${KIT}/Toggle.kt`)) && /heightIn\(min = 56\.dp\)/.test(read(`${KIT}/ListRow.kt`)));
  check('the page has Back and a heading',
    /onBack=\{\(\) => router\.back\(\)\}/.test(rnParts) && /IconButton\(icon = "back"/.test(ktPage) && /heading\(\)/.test(ktPage));

  // --- theme only ---------------------------------------------------------------------------
  console.log('Theme only, no second store');
  const screenNoComments = strip([ktScreen, ktPreview].join('\n'));
  check('no hex or rgba in the screen or preview', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
  check('no raw Color literal', !/Color\(0x/.test(screenNoComments));

  // --- files and wiring ---------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['NotificationsCopy.kt', ktCopy],
    ['NotificationsLogic.kt', ktLogic],
    ['NotificationsScreen.kt', ktScreen],
    ['NotificationPreview.kt', ktPreview],
    ['SettingsPage.kt', ktPage],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the screen is registered at its route', /"\/settings\/notifications" to ComposeScreen/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
  check('the screen route exists in the registry', /Destination\("\/settings\/notifications"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
  check('every row is a focus anchor', ['downloadsTitle', 'bigTitle', 'finishedTitle', 'liveTitle'].every((k) => new RegExp(`FocusAnchor\\(rowKey\\(NotificationsCopy\\.${k}\\)\\)`).test(ktScreen)));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-notifications|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-notifications.js'));

  console.log('The pure contract is a JUnit test');
  const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/notifications/NotificationsLogicTest.kt';
  check('NotificationsLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
  const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
  for (const name of ['only a saved each', 'the caption and the big switch', 'live updates exist from Android 16', 'On only when granted', 'the bar is the mean', 'three files then more', 'name and percent']) {
    check(`the logic test covers ${name}`, test.includes(name));
  }
  const jvm = read('scripts/test-compose-settings-jvm.js');
  check('the JVM runner compiles and runs it', jvm.includes('notifications/NotificationsCopy.kt') && jvm.includes('notifications/NotificationsLogic.kt') && jvm.includes('NotificationsLogicTest.kt'));

  console.log(failed === 0 ? '\ncompose notifications: all checks passed' : `\ncompose notifications: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
