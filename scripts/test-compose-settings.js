#!/usr/bin/env node
/**
 * Parity between the Compose Settings hub (ui/screens/settings/hub plus SettingsFocus.kt and the
 * generated SettingsIndex.kt) and the React Native original (app/(tabs)/settings.tsx and the
 * shared parts it reads: components/settings/SettingsSearch.tsx, StopMaglev.tsx, MoreBelow.tsx,
 * settingsFocus.tsx/settingsFocusMatch.ts, constants/copy.ts, constants/tipsCopy.ts,
 * constants/debridSettingsCopy.ts, utils/settingsIndex.tsand the prefs hooks).
 *
 * It checks the generated index, every section and row in the RN order with its icon and route,
 * the copy, the value sources, the accessibility contract, the focus param and the wiring (one
 * host-owned tab-prefs store, no second settings source, no hex outside the theme).
 *
 * Compose artifacts are not installed here, so this is a source-level contract: it never renders
 * Compose. The pure decisions are executed by SettingsSearchTest, SettingsHubLogicTest and
 * HubValuesTest under JUnit (scripts/test-compose-settings-jvm.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SETTINGS = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings';
const HUB = `${SETTINGS}/hub`;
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

/** The text between a marker and its closing line. */
function block(src, start, end) {
  const a = src.indexOf(start);
  if (a < 0) return '';
  const b = src.indexOf(end, a + start.length);
  return b < 0 ? '' : src.slice(a, b + end.length);
}

(async () => {
  const rnScreen = read('app/(tabs)/settings.tsx');
  const rnSearch = read('components/settings/SettingsSearch.tsx');
  const rnStop = read('components/settings/StopMaglev.tsx');
  const rnMore = read('components/settings/MoreBelow.tsx');
  const rnFocus = read('components/settings/settingsFocus.tsx');
  const rnFocusMatch = read('components/settings/settingsFocusMatch.ts');
  const rnCopy = read('constants/copy.ts');
  const rnTips = read('constants/tipsCopy.ts');
  const rnDebrid = read('constants/debridSettingsCopy.ts');
  const rnSources = [
    rnScreen,
    rnSearch,
    rnStop,
    rnMore,
    rnFocus,
    rnFocusMatch,
    rnCopy,
    rnTips,
    rnDebrid,
    read('utils/prefs/schedule.ts'),
    read('utils/prefs/feedAutomation.ts'),
    read('utils/prefs/browser.ts'),
    read('utils/prefs/search.ts'),
    read('utils/prefs/update.ts'),
    read('utils/prefs/linkDownloads.ts'),
    read('utils/stats/prefs.ts'),
    read('utils/debridAccounts.ts'),
    read('utils/speedLimits.ts'),
    read('utils/watch/storeCore.ts'),
  ].join('\n');

  const ktCopy = read(`${HUB}/SettingsHubCopy.kt`);
  const ktLogic = read(`${HUB}/SettingsHubLogic.kt`);
  const ktScreen = read(`${HUB}/SettingsHubScreen.kt`);
  const ktFocus = read(`${SETTINGS}/SettingsFocus.kt`);
  const ktPage = read(`${SETTINGS}/SettingsPage.kt`);
  const ktSearch = read(`${SETTINGS}/SettingsSearch.kt`);
  const ktIndex = read(`${SETTINGS}/SettingsIndex.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen, ktFocus, ktPage, ktSearch].join('\n');
  const ktData = read(`${DATA}/HubValues.kt`) + '\n' + read(`${DATA}/DownloadsState.kt`);
  const ktStore = read(`${DATA}/SettingsHubStore.kt`);
  const ktComposeData = read(`${DATA}/ComposeData.kt`);
  const ktScreens = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
  const ktNavHost = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/navigation/ComposeNavHost.kt');

  // --- the index ---------------------------------------------------------------
  console.log('Index: generated from the one TS source');
  const { render } = require('./gen-settings-index.js');
  const mod = await import(pathToFileURL(path.join(ROOT, 'utils/settingsIndex.ts')).href);
  check(
    `SettingsIndex.kt is up to date (${mod.SETTINGS_INDEX.length} entries)`,
    ktIndex === render(mod.SETTINGS_INDEX, mod.SYNONYM_GROUPS),
    'run node scripts/gen-settings-index.js',
  );
  check('the index keeps every entry id', mod.SETTINGS_INDEX.every((e) => ktIndex.includes(`SettingEntry(${JSON.stringify(e.id)}`)));
  check('the index keeps the synonym groups', mod.SYNONYM_GROUPS.every((g) => ktIndex.includes(g.map((w) => JSON.stringify(w)).join(', '))));

  // --- sections and rows --------------------------------------------------------
  console.log('Layout: every section and row, in the RN order');
  const titleExpr = {
    'tipsCopy.title': /title: '([^']+)'/.exec(rnTips)[1],
    'watchCopy.rowTitle': /rowTitle: '([^']+)'/.exec(rnCopy)[1],
  };
  const rnRowsIn = (name) => {
    const b = block(rnScreen, `const ${name}: RowSpec[] = [`, '];');
    return [...b.matchAll(/\{\s*icon: '([\w-]+)',\s*title: (?:'([^']+)'|([\w.]+)),\s*value:\s*[\s\S]*?,\s*route: '([\w-]+)'\s*,?\s*\}/g)].map((m) => ({
      icon: m[1],
      title: m[2] || titleExpr[m[3]],
      route: `/settings/${m[4]}`,
    }));
  };
  const rnRow = (name) => {
    const b = block(rnScreen, `const ${name}: RowSpec = {`, '};');
    const m = /\{\s*icon: '([\w-]+)',\s*title: (?:'([^']+)'|([\w.]+)),\s*value:\s*[\s\S]*?,\s*route: '([\w-]+)'\s*,?\s*\}/.exec(b);
    return m ? { icon: m[1], title: m[2] || titleExpr[m[3]], route: `/settings/${m[4]}` } : null;
  };
  const debridTitle = /rowTitle: '([^']+)'/.exec(rnDebrid)[1];
  const stopTitle = /stopTitle: '([^']+)'/.exec(rnCopy)[1];
  const statsTitle = 'Stats';
  const storageTitle = 'Storage';

  // Each section's JSX: block rows, inline rows, then the special rows, in source order.
  const rnSection = (header, endMarker) => {
    const start = rnScreen.indexOf(`<SectionHeader title="${header}" />`);
    const end = rnScreen.indexOf(endMarker, start);
    const body = rnScreen.slice(start, end);
    const out = [];
    for (const m of body.matchAll(/\{(\w+)\.map\(|\{\.\.\.(\w+Row)\}|<(StatsRow|DebridRow|StorageRow|StopMaglevRow)\b/g)) {
      if (m[1]) {
        out.push(...rnRowsIn(m[1]));
      } else if (m[2]) {
        out.push(rnRow(m[2]));
      } else if (m[3] === 'StatsRow') {
        out.push({ icon: 'grid', title: statsTitle, route: '/stats' });
      } else if (m[3] === 'DebridRow') {
        out.push({ icon: 'cloud', title: debridTitle, route: '/settings/debrid' });
      } else if (m[3] === 'StorageRow') {
        out.push({ icon: 'folder', title: storageTitle, route: '/settings/storage' });
      } else if (m[3] === 'StopMaglevRow') {
        out.push({ icon: 'power-off', title: stopTitle, route: 'stop' });
      }
    }
    return out;
  };
  const rnOrder = [
    { section: 'App', rows: rnSection('App', '</View>') },
    { section: 'General', rows: rnSection('General', '</View>') },
    { section: 'Finding things', rows: rnSection('Finding things', '</View>') },
    { section: 'Transfers', rows: rnSection('Transfers', '</View>') },
    { section: 'Network and power', rows: rnSection('Network and power', '</View>') },
    { section: null, rows: [{ icon: 'power-off', title: stopTitle, route: 'stop' }] },
  ];
  check(
    'the RN parse found every section and its rows',
    rnOrder[0].rows.length === 4 && rnOrder[1].rows.length === 5 && rnOrder[2].rows.length === 3 && rnOrder[3].rows.length === 7 && rnOrder[4].rows.length === 2 && rnOrder[5].rows.length === 1,
    JSON.stringify(rnOrder.map((s) => s.rows.length)),
  );

  // The Kotlin side, from the HubRow calls in hubSections and the consts they name.
  const consts = Object.fromEntries([...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const hubBody = block(ktLogic, 'internal fun hubSections(', '\n}');
  const ktRows = hubBody
    .split('HubRow(')
    .slice(1)
    .map((chunk) => {
      const icon = /^\s*"([\w-]+)"/.exec(chunk);
      const title = /SettingsHubCopy\.(\w+)/.exec(chunk);
      const route = /open\("([^"]+)"\)/.exec(chunk);
      const stop = /HubRowAction\.Stop/.test(chunk);
      return { icon: icon ? icon[1] : null, title: title ? consts[title[1]] : null, route: stop ? 'stop' : route ? route[1] : null };
    });
  const rnFlat = rnOrder.flatMap((s) => s.rows);
  check(
    `the hub has the same ${rnFlat.length} rows, in the same order, with the same icons and routes`,
    JSON.stringify(ktRows) === JSON.stringify(rnFlat),
    `RN ${JSON.stringify(rnFlat.map((r) => r.title))} KT ${JSON.stringify(ktRows.map((r) => r.title))}`,
  );

  // --- copy ---------------------------------------------------------------------
  console.log('Copy: the same words');
  const inventory = [
    'SETTINGS', 'Search settings', 'Clear search', 'No settings match', 'Needs attention', 'App', 'General', 'Finding things', 'Transfers', 'Network and power',
    'About', 'Updates', 'Stats', 'Your downloads, by day', 'Tips', 'How-to guides',
    'Appearance', 'Assistant', 'Experimental · On', 'Experimental · Off', 'Browser', 'Ad blocking on', 'Ad blocking off', 'Notifications', 'Backup and restore', 'Settings and downloads',
    'Search sources', 'Auto-download', 'Subtitles',
    'Adding and finishing', 'Video sites', 'Debrid services', 'Speed and sharing', 'Storage', 'Scheduling', 'Watches',
    'Network', 'Power',
    'Stop Maglev', 'Stops every download and closes Maglev.', 'Stop Maglev?', 'Downloads stay stopped until you open Maglev again.', 'Stop', "Couldn't stop Maglev. Try again.", 'Try again', 'Cancel',
    'More below', 'Scroll down for more settings',
    'Off', 'On', 'Unlimited', 'Wi-Fi only', 'Any network', 'Charging only', 'Sign in again',
    ' at a time', '↓ ', ' · ↑ ', 'Pause below ', ' on', ' part', ' parts', 'Checks daily', 'Manual', 'None', '1 title', ' titles',
    'Video · ', 'Audio · ', 'Ask for quality', 'p', 'No rules', 'Pause ', 'Limit', ' rules', ' rule', 'Every ', ' min · ',
    'Notifications are off', 'Downloads may stop in the background.', 'Battery limits may stop downloads', 'Storage access denied', 'Files are saved in app storage instead.',
    'Folder access lost', 'Maglev can no longer write to your chosen folder.', 'Files are saved in app storage', 'Choose a folder to save them where your file manager can see them.',
    'Open settings', 'Allow', 'Grant access', 'Pick again', 'Choose folder',
  ];
  const missingRn = inventory.filter((s) => !rnSources.includes(s));
  const missingKt = inventory.filter((s) => !ktAll.includes(s));
  check(
    `every hub string is in both sources (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
    missingRn.length === 0 && missingKt.length === 0,
  );

  // --- values -------------------------------------------------------------------
  console.log('Values: every row reads a real source, none is invented');
  const valueSources = [
    ['appearance mode and accent', /appearanceOf\(body/, ktData],
    ['bandwidth limits and queue', /bandwidth\?\.long\("downloadLimitBytesPerSec"\)[\s\S]*?maxActiveDownloads/, ktData],
    ['battery and charging', /batteryCutoffThreshold[\s\S]*?downloadOnlyWhileCharging/, ktData],
    ['Wi-Fi only', /network\?\.bool\("wifiOnly"\)/, ktData],
    ['download folder', /folder\?\.string\("displayName"\)/, ktData],
    ['subtitles', /subtitles\?\.bool\("enabled"\)/, ktData],
    ['debrid switch', /debrid\?\.bool\("enabled"\)/, ktData],
    ['browser ad blocking and video quality', /hubBrowserPrefs[\s\S]*?adBlock[\s\S]*?streamQuality/, ktData],
    ['search sources', /hubSearchPrefs[\s\S]*?enabled/, ktData],
    ['feed automation', /hubFeedPrefs[\s\S]*?intervalMins/, ktData],
    ['schedule', /hubSchedulePrefs[\s\S]*?rules/, ktData],
    ['watches', /hubWatchPrefs[\s\S]*?Json\.parseArray/, ktData],
    ['updates', /hubUpdatePrefs[\s\S]*?updateAutoCheck/, ktData],
    ['stats', /hubStatsPrefs[\s\S]*?keepStats/, ktData],
    ['download parts', /hubLinkPrefs[\s\S]*?downloadParts/, ktData],
    ['more-below hint', /hubMoreHint[\s\S]*?moreHintSeen/, ktData],
    ['debrid accounts', /fun debridRowOf\(accounts/, ktData],
  ];
  for (const [name, rule, src] of valueSources) check(`the hub reads ${name} from the saved source`, rule.test(src));
  check('the assistant gate comes from the one host flow', /assistantOn: StateFlow<Boolean>/.test(ktComposeData) && /assistant\.value = assistantEnabled/.test(ktComposeData));
  check('an unknown permission shows no value rather than a guess', /fun alertsValue\(granted: Boolean\?\): String\? = granted\?\.let/.test(ktCopy));
  check('the storage row prefers the chosen folder name', /downloadFolderName\s*\?:\s*d\.storage\?\.path\?\.let\(::friendlyPath\)/.test(ktLogic));
  check('an unreadable payload keeps the defaults', /prefsObject\(raw: String\?\): Map<String, Any\?>\?/.test(ktData) && /if \(parsed\["ok"\] == false\) null/.test(ktData));

  // --- the focus param ------------------------------------------------------------
  console.log('Focus: handled once, for the hub and every page');
  check('the RN page clears the param after use', /setParams\(\s*\{\s*focus:\s*undefined/.test(rnScreen + read('components/settings/SettingsParts.tsx')));
  check('one target lookup from the focus param', /params\["focus"\]/.test(ktFocus) && /focusTargetOf\(focus\)/.test(ktFocus));
  check('one clear after use', /setParams\(mapOf\("focus" to null\)\)/.test(ktFocus));
  check('the provider is shared by the hub and the pages', /SettingsFocusProvider\(/.test(ktScreen) && /SettingsFocusProvider\(/.test(ktPage));
  check('the row anchor is the row title, then the section', /rowKey\(target\.title\)/.test(ktSearch) && /section\?\.let\(::sectionKey\)/.test(ktSearch));
  check('anchors are no-ops outside a provider', /if \(focus == null\)[\s\S]{0,80}content\(\)[\s\S]{0,40}return/.test(ktFocus));
  check('the highlight is held, then fades (RN 1500/900)', /FOCUS_HOLD_MS: Long = 1500/.test(ktFocus) && /FOCUS_FADE_MS: Int = 900/.test(ktFocus));
  check('the highlight overlay is hidden from screen readers', /clearAndSetSemantics/.test(ktFocus));
  check('the search result carries the id as focus', /params\["focus"\] = entry\.id/.test(ktLogic));
  check('the hub leaves search when a focus arrives', /if \(focusTarget != null\) query = ""/.test(ktScreen));

  // --- accessibility ---------------------------------------------------------------
  console.log('Accessibility: roles, labels and states');
  check('the search field is labelled', /accessibilityLabel="Search settings"/.test(rnSearch) && /accessibilityLabel = SettingsHubCopy\.searchLabel/.test(ktScreen));
  check('the search field is the large field and clears', /size="lg"/.test(rnSearch) && /size = FieldSize\.Lg/.test(ktScreen) && /clearable = true/.test(ktScreen) && /clearLabel = SettingsHubCopy\.clearSearch/.test(ktScreen));
  check('the title is a heading', /accessibilityRole="header"/.test(read('components/ui/Screen.tsx')) && /semantics \{ heading\(\) \}/.test(ktScreen));
  check('section headers are the kit heading', /internal fun SectionHeader/.test(read(`${KIT}/SectionHeader.kt`)) && /SectionHeader\(/.test(ktScreen));
  check('rows are pressable ListRows with their title spoken', /onPress = \{/.test(ktScreen) && /internal fun ListRow/.test(read(`${KIT}/ListRow.kt`)));
  check('the Stop row asks first, and only its own press opens the dialog', /onStop = \{ stopOpen = true \}/.test(ktScreen) && /if \(stopOpen\) StopMaglevDialog/.test(ktScreen));
  check('the dialog names a failure and offers the retry', /stopFailed/.test(ktScreen) && /stopRetry/.test(ktScreen));
  check('the banner action keeps its 44 dp kit button', /Button\(/.test(read(`${KIT}/Banner.kt`)));
  check('the more-below pill is a 44 dp target with a spoken label', /heightIn\(min = MaglevTouch\.min\)/.test(ktScreen) && /contentDescription = SettingsHubCopy\.moreBelowLabel/.test(ktScreen));
  check('the fade never takes a touch', !/onPress|clickable/.test(block(ktScreen, 'val fade by', 'if (!hintSeen')));

  // --- one source, one store ---------------------------------------------------------
  console.log('One source of truth');
  check('the screen reads the host hub store', /hub: SettingsHubStore/.test(ktScreen) && /ComposeData\.hub/.test(ktScreens));
  check('tab prefs live in ComposeData once', /val tabPrefs: TabPrefsStore = TabPrefsStore\.open\(context\)/.test(ktComposeData));
  check('no screen opens its own tab prefs', !/TabPrefsStore\.open/.test(ktScreens + ktScreen + read(`${SETTINGS}/appearance/InterfaceScreen.kt`)));
  check('the Appearance screen takes the shared store', /ComposeData\.tabPrefs/.test(ktScreens) && /tabPrefs: TabPrefsStore/.test(read(`${SETTINGS}/appearance/InterfaceScreen.kt`)));
  check('the tab bar draws the saved order and visibility', /savedTabPrefs: SavedTabPrefs\? = null/.test(ktNavHost) && /savedTabPrefs\?\.toPlatformPrefs\(\)/.test(ktNavHost) && /navigator\.tabs\(prefs = tabPrefs, assistantEnabled = assistantEnabled\)/.test(ktNavHost));
  check('the host collects the one tab-prefs flow', /tabPrefsFlow/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeHost.kt')));
  check('the screen has no kv or payload string of its own', !/KvStore|maglev_settings|SETTINGS_KEY/.test([ktScreen, ktLogic].join('\n')));
  check('the rows come from the one model', /hubSections\(data\)/.test(ktScreen) && /fun hubSections\(d: HubData\)/.test(ktLogic));

  // --- theme only ---------------------------------------------------------------------
  console.log('Theme only');
  check('no hex or rgba in the screen or the focus', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(ktScreen + ktFocus + ktLogic + ktCopy)));
  check('no raw Color literal', !/Color\(0x/.test(strip(ktScreen + ktFocus)));

  // --- files and wiring ------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['SettingsHubCopy.kt', ktCopy],
    ['SettingsHubLogic.kt', ktLogic],
    ['SettingsHubScreen.kt', ktScreen],
    ['SettingsFocus.kt', ktFocus],
    ['SettingsSearch.kt', ktSearch],
    ['SettingsPage.kt', ktPage],
    ['HubValues.kt', ktData],
    ['SettingsHubStore.kt', ktStore],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the hub is registered at its tab route', /"\/settings" to ComposeScreen/.test(ktScreens));
  check('the route exists in the registry', /Destination\("\/settings"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-settings|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-settings.js'));
  check('the JVM suite runs in package.json', /"test:compose-settings-jvm": "node scripts\/test-compose-settings-jvm\.js"/.test(read('package.json')));

  console.log('The pure contract is a JUnit test');
  for (const [file, names] of [
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/SettingsSearchTest.kt', ['norm', 'stem', 'wifi', 'focus anchors', 'focus id']],
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/SettingsHubLogicTest.kt', ['every section and row', 'icons', 'banners', 'search result', 'route']],
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/HubValuesTest.kt', ['settings payload', 'browser prefs', 'search sources', 'schedule rules', 'watch list']],
  ]) {
    const exists = fs.existsSync(path.join(ROOT, file));
    check(`${path.basename(file)} exists`, exists);
    const src = exists ? read(file) : '';
    for (const name of names) check(`it covers ${name}`, src.includes(name));
  }

  console.log(failed === 0 ? '\ncompose settings: all checks passed' : `\ncompose settings: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
