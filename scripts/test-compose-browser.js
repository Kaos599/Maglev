#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Browser hub (ui/screens/settings/browser plus the
 * BrowserPrefsState and BrowserSettingsStore in ui/data and the bookmark domain in
 * com.maglev.engine.browser) and the React Native original (app/settings/browser.tsx and the
 * shared parts it reads: constants/browserSettingsCopy.ts, constants/bookmarkCopy.ts,
 * constants/copy.ts historyCopy, utils/prefs/browser.ts, utils/browser/bookmarks.ts and
 * bookmarkFile.ts).
 *
 * It checks every section and row in the RN order with its icon and route, the copy string by
 * string, the summary lines and import notices the TypeScript produces, the persisted keys, the
 * accessibility contract and the wiring (one host-owned store, one bookmark writer, no hex
 * outside the theme).
 *
 * Compose artifacts are not installed here, so this is a source-level contract: it never
 * renders Compose. The pure decisions are executed by the JUnit suite
 * (scripts/test-compose-settings-jvm.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/browser';
const SETTINGS = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const BROWSER = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser';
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

/** Every `name(...)` call in a Kotlin source, as the text inside its balanced parentheses. */
function calls(src, name) {
  const out = [];
  let i = 0;
  while ((i = src.indexOf(`${name}(`, i)) >= 0) {
    let depth = 0;
    let j = i + name.length;
    for (; j < src.length; j++) {
      const c = src[j];
      if (c === '"') {
        for (j++; j < src.length && src[j] !== '"'; j++) if (src[j] === '\\') j++;
      } else if (c === '(') {
        depth++;
      } else if (c === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    out.push(src.slice(i + name.length + 1, j));
    i = j + 1;
  }
  return out;
}

(async () => {
  const rnScreen = read('app/settings/browser.tsx');
  const rnBrowserCopy = read('constants/browserSettingsCopy.ts');
  const rnBookmarkCopy = read('constants/bookmarkCopy.ts');
  const rnCopy = read('constants/copy.ts');
  const rnPrefs = read('utils/prefs/browser.ts');
  const rnBookmarks = read('utils/browser/bookmarks.ts');
  const rnTransfer = read('utils/browser/bookmarkTransfer.ts');
  const { browserSettingsCopy, hubSummaries, searchEngineNames } = await import(pathToFileURL(path.join(ROOT, 'constants/browserSettingsCopy.ts')).href);
  const { bookmarkCopy } = await import(pathToFileURL(path.join(ROOT, 'constants/bookmarkCopy.ts')).href);
  const { historyCopy } = await import(pathToFileURL(path.join(ROOT, 'constants/copy.ts')).href);

  const ktCopy = read(`${SCREEN}/BrowserSettingsCopy.kt`);
  const ktLogic = read(`${SCREEN}/BrowserSettingsLogic.kt`);
  const ktScreen = read(`${SCREEN}/BrowserSettingsScreen.kt`);
  const ktPrefs = read(`${DATA}/BrowserPrefsState.kt`);
  const ktStore = read(`${DATA}/BrowserSettingsStore.kt`);
  const ktHubValues = read(`${DATA}/HubValues.kt`);
  const ktComposeData = read(`${DATA}/ComposeData.kt`);
  const ktScreens = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
  const ktBookmarks = read(`${BROWSER}/Bookmarks.kt`);
  const ktBookmarkFile = read(`${BROWSER}/BookmarkFile.kt`);
  const ktSearchEngines = read(`${BROWSER}/SearchEngines.kt`);
  const ktLogicTest = read('modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/BrowserSettingsLogicTest.kt');
  const ktJvm = read('scripts/test-compose-settings-jvm.js');
  const ktRoutes = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt');
  const ktAll = [ktCopy, ktLogic, ktScreen].join('\n');

  // --- sections and rows --------------------------------------------------------
  console.log('Layout: every section and row, in the RN order');
  const evalExpr = (expr) => {
    const t = expr.trim();
    if (t.startsWith("'") || t.startsWith('"')) return t.slice(1, -1);
    const [root, ...rest] = t.split('.');
    const base = { groups: browserSettingsCopy.groups, sections: browserSettingsCopy.sections, bookmarkCopy, historyCopy }[root];
    return rest.reduce((o, k) => o?.[k], base);
  };
  const rnSections = [...rnScreen.matchAll(/<Section title=\{groups\.(\w+)\}>([\s\S]*?)<\/Section>/g)].map((m) => ({
    title: browserSettingsCopy.groups[m[1]],
    rows: [...m[2].matchAll(/<ListRow\b([\s\S]*?)\/>/g)].map((r) => {
      const attrs = r[1];
      const icon = /icon="([\w-]+)"/.exec(attrs)?.[1] ?? null;
      const title = evalExpr(/title=(?:"([^"]+)"|\{([^}]+)\})/.exec(attrs)?.[1] ?? /title=(?:"([^"]+)"|\{([^}]+)\})/.exec(attrs)?.[2] ?? '');
      const subtitle = /\{([^}]+)\}/.exec(/subtitle=(\{[^}]+\})/.exec(attrs)?.[1] ?? '')?.[1];
      const onPress = /onPress=\{([^}]*)\}/.exec(attrs)?.[1] ?? '';
      const route = /(?:go|push)\('([^']+)'\)/.exec(onPress)?.[1] ?? (onPress.includes('importBookmarksFromFile') ? 'import' : onPress.includes('exportBookmarksToFile') ? 'export' : null);
      return { icon, title, route, subtitle: subtitle ? (evalExpr(subtitle) ?? null) : null, disabled: /disabled=\{!hasBookmarks\}/.test(attrs) };
    }),
  }));
  check(
    'the RN parse found every section and its rows',
    JSON.stringify(rnSections.map((s) => s.rows.length)) === JSON.stringify([2, 2, 4, 1]) && rnSections.map((s) => s.title).join('|') === 'Browsing|Privacy and safety|Your pages|More',
    JSON.stringify(rnSections.map((s) => s.rows.length)),
  );

  const ktConsts = Object.fromEntries([...ktCopy.matchAll(/const val (\w+) = "((?:[^"\\]|\\.)*)"/g)].map((m) => [m[1], m[2].replace(/\\"/g, '"')]));
  const ktSections = calls(ktLogic.slice(ktLogic.indexOf('internal fun browserSections(')), 'BrowserSection').map((sec) => {
    const titleConst = /BrowserSettingsCopy\.(\w+)/.exec(sec)?.[1];
    return {
      title: ktConsts[titleConst],
      rows: calls(sec, 'BrowserRow').map((row) => {
        const icon = /^\s*"([\w-]+)"/.exec(row)?.[1] ?? null;
        const title = ktConsts[/BrowserSettingsCopy\.(\w+)/.exec(row)?.[1]];
        const subtitle = /BrowserSettingsCopy\.(\w+)/.exec(row.slice(/BrowserSettingsCopy\.\w+/.exec(row).index + 1))?.[1];
        const route = /BrowserRowAction\.Open\("([^"]+)"\)/.exec(row)?.[1] ?? (/BrowserRowAction\.ImportBookmarks/.test(row) ? 'import' : /BrowserRowAction\.ExportBookmarks/.test(row) ? 'export' : null);
        return { icon, title, route, subtitle: subtitle ? ktConsts[subtitle] : null, disabled: /enabled = hasBookmarks/.test(row) };
      }),
    };
  });
  check(
    `the hub has the same ${rnSections.flatMap((s) => s.rows).length} rows, in the same order, with the same icons and routes`,
    JSON.stringify(ktSections) === JSON.stringify(rnSections),
    `RN ${JSON.stringify(rnSections)} KT ${JSON.stringify(ktSections)}`,
  );
  const destinations = rnSections.flatMap((s) => s.rows).map((r) => r.route).filter((r) => r && !['import', 'export'].includes(r));
  check(
    `every row route is registered (${destinations.length})`,
    destinations.every((d) => ktRoutes.includes(`Destination("${d}"`)),
    destinations.filter((d) => !ktRoutes.includes(`Destination("${d}"`)).join(', '),
  );

  // --- copy ---------------------------------------------------------------------
  console.log('Copy: the same words');
  const rnCopyAll = [rnBrowserCopy, rnBookmarkCopy, rnCopy].join('\n');
  const notInRn = Object.entries(ktConsts).filter(([, v]) => v && !rnCopyAll.includes(v));
  check(`every Kotlin string is an RN string (${Object.keys(ktConsts).length} constants)`, notInRn.length === 0, notInRn.map(([k]) => k).join(', '));
  check('the title is the RN hub title', rnScreen.includes('title={browserSettingsCopy.hubTitle}') && ktConsts.title === browserSettingsCopy.hubTitle);
  const ktEngineNames = Object.fromEntries([...ktSearchEngines.matchAll(/"(\w+)" to "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  check('the engine names are the RN ones', JSON.stringify(ktEngineNames) === JSON.stringify(searchEngineNames), `RN ${JSON.stringify(searchEngineNames)} KT ${JSON.stringify(ktEngineNames)}`);
  for (const key of ['general', 'startPage', 'privacy', 'blocking', 'extras']) {
    check(`the ${key} row title is the RN section title`, ktConsts[`section${key[0].toUpperCase()}${key.slice(1)}`] === browserSettingsCopy.sections[key]);
  }

  // --- summaries and import lines, from the TypeScript itself --------------------
  console.log('Values: the summary lines and import notices the TypeScript produces');
  const base = {
    adBlock: true,
    customEngines: [],
    searchEngine: 'duckduckgo',
    browserTextZoom: 100,
    darkPages: true,
    showFrequentSites: true,
    showBookmarksOnStart: true,
    privateBrowsing: false,
    saveHistory: true,
    popupPolicy: 'ask',
    hideSmallFiles: true,
    httpsFirst: true,
  };
  const changed = {
    ...base,
    adBlock: false,
    searchEngine: 'google',
    browserTextZoom: 115,
    darkPages: false,
    showFrequentSites: false,
    showBookmarksOnStart: false,
    privateBrowsing: true,
    popupPolicy: 'block',
    hideSmallFiles: false,
    httpsFirst: false,
  };
  for (const [name, prefs] of [
    ['default', base],
    ['changed', changed],
  ]) {
    const s = hubSummaries(prefs);
    for (const line of [s.general, s.startPage, s.privacy, s.blocking, s.more]) {
      check(`the ${name} summary is pinned in the JVM test: ${line}`, ktLogicTest.includes(line));
    }
  }
  for (const field of ['showFrequentSites', 'showBookmarksOnStart', 'privateBrowsing', 'saveHistory', 'adBlock', 'popupPolicy', 'hideSmallFiles', 'httpsFirst', 'searchEngine', 'customEngines', 'browserTextZoom', 'darkPages']) {
    check(`the summary reads ${field}`, new RegExp(`p\\.${field}\\b`).test(ktLogic));
  }
  const ic = bookmarkCopy.importResult;
  for (const line of [ic.added(312, 18, 0, 5000), ic.added(1, 0, 0, 5000), ic.added(2, 1, 0, 5000), ic.allThere(18), ic.allThere(1), ic.full(5000), ic.added(4982, 0, 30, 5000)]) {
    check(`the import line is pinned in the JVM test: ${line}`, ktLogicTest.includes(line));
  }
  check('the export line is pinned in the JVM test', ktLogicTest.includes(bookmarkCopy.exportResult.saved(4982)));
  for (const [name, value] of [
    ['not a bookmarks file', ic.notBookmarks],
    ['empty file', ic.empty],
    ['unreadable file', ic.unreadable],
    ['too big', ic.tooBig],
    ['zip without an entry', ic.zipNoEntry],
    ['unreadable zip', ic.zipUnreadable],
    ['undo gone', ic.undoGone],
    ['pick another', ic.pickAnother],
    ['export folder', bookmarkCopy.exportResult.folder],
    ['export download root', bookmarkCopy.exportResult.downloadRoot],
    ['picker failed', bookmarkCopy.exportResult.picker],
    ['pick folder', bookmarkCopy.exportResult.pickFolder],
  ]) {
    check(`the ${name} notice is the RN copy`, ktCopy.includes(value.replace(/"/g, '\\"').replace(/^|$/g, '')) || ktCopy.includes(value));
  }

  // --- the persisted keys ---------------------------------------------------------
  console.log('Keys: the same payloads, no second schema');
  check('the prefs key is the RN key', rnPrefs.includes("'maglev.browser.prefs.v1'") && ktHubValues.includes('"maglev.browser.prefs.v1"'));
  check('the bookmarks key is the RN key', rnBookmarks.includes("'maglev.browser.bookmarks.v1'") && ktBookmarks.includes('"maglev.browser.bookmarks.v1"'));
  check('the store reads the prefs and the bookmarks through those constants', /browserPrefsOf\(read\(BROWSER_PREFS_KEY\)\)/.test(ktStore) && /parseBookmarksJson\(read\(BOOKMARKS_KEY\)\)/.test(ktStore) && /kv\.read\(key\)[\s\S]{0,120}catch/.test(ktStore));
  check('the stored bookmark fields are the RN ones', /linkedMapOf\("id" to it\.id, "url" to it\.url, "title" to it\.title, "host" to it\.host, "addedAt" to it\.addedAt\)/.test(ktBookmarks));
  check('the screen has no key of its own', !/maglev\.browser/.test(ktAll));

  // --- accessibility ---------------------------------------------------------------
  console.log('Accessibility: roles, labels and states');
  check('the page is the shared SettingsPage with the Browser title', /SettingsPage\([\s\S]{0,120}title = BrowserSettingsCopy\.title/.test(ktScreen) && /semantics \{ heading\(\) \}/.test(read(`${SETTINGS}/SettingsPage.kt`)));
  check('every row is a pressable ListRow', /ListRow\(/.test(ktScreen) && /onPress = \{/.test(ktScreen) && /internal fun ListRow/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/ListRow.kt')));
  check('the rows keep a 44 dp target', /heightIn\(min = 56\.dp\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/ListRow.kt')));
  check('rows and sections are focus anchors', /FocusAnchor\(rowKey\(row\.title\)\)/.test(ktScreen) && /FocusAnchor\(sectionKey\(section\.title\)\)/.test(ktScreen));
  check('the export row is disabled until a bookmark is saved', /enabled = hasBookmarks/.test(ktLogic) && /disabled = !row\.enabled/.test(ktScreen));
  check('the notice is a live region with a 44 dp action', /notice = \{/.test(ktScreen) && /Banner\(/.test(ktScreen) && /liveRegion = live/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/Banner.kt')) && /heightIn\(min = buttonMinHeight\(size\)\.dp\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/Button.kt')) && /val min: Dp = 44\.dp/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/theme/MaglevTheme.kt')));

  // --- one source, one store, one writer -----------------------------------------------
  console.log('One source of truth');
  check('ComposeData owns the one browser settings store', /val browserSettings: BrowserSettingsStore = BrowserSettingsStore\.open\(context\)/.test(ktComposeData));
  check('the store reloads on foreground', /now\.browserSettings\.reload\(\)/.test(ktComposeData));
  check('the screen takes the host store', /store: BrowserSettingsStore/.test(ktScreen) && /ComposeData\.browserSettings/.test(ktScreens));
  check('the screen opens no store of its own', !/BrowserSettingsStore\.open/.test(ktScreen) && !/KvStore/.test(ktAll));
  const writers = ['Bookmarks.kt', 'BookmarkFile.kt', 'SearchEngines.kt', 'BrowserPrefsState.kt', 'BrowserSettingsStore.kt', 'BrowserSettingsScreen.kt', 'BrowserSettingsLogic.kt', 'BrowserSettingsCopy.kt'].filter((f) => {
    const src = f.startsWith('Browser') && (f === 'BrowserPrefsState.kt' || f === 'BrowserSettingsStore.kt') ? `${DATA}/${f}` : f.startsWith('Browser') ? `${SCREEN}/${f}` : `${BROWSER}/${f}`;
    return /BOOKMARKS_KEY/.test(read(src));
  });
  check('only the bookmark domain names the bookmarks key, and only the store writes it', writers.length === 2 && /kv\.write\(BOOKMARKS_KEY/.test(ktStore) && !/BOOKMARKS_KEY/.test(ktScreen + ktLogic + ktCopy));

  // --- theme only ---------------------------------------------------------------------
  console.log('Theme only');
  check('no hex or rgba in the screen, logic or copy', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(ktAll)));
  check('no raw Color literal', !/Color\(0x/.test(strip(ktAll)));

  // --- files and wiring ------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['BrowserSettingsCopy.kt', ktCopy],
    ['BrowserSettingsLogic.kt', ktLogic],
    ['BrowserSettingsScreen.kt', ktScreen],
    ['BrowserPrefsState.kt', ktPrefs],
    ['BrowserSettingsStore.kt', ktStore],
    ['Bookmarks.kt', ktBookmarks],
    ['BookmarkFile.kt', ktBookmarkFile],
    ['SearchEngines.kt', ktSearchEngines],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the screen is registered at its route', /"\/settings\/browser" to ComposeScreen/.test(ktScreens));
  check('the route exists in the registry', /Destination\("\/settings\/browser"/.test(ktRoutes));
  check('the parity check is in npm test', read('package.json').includes('node scripts/test-compose-browser.js'));
  check('the parity check is the ui area', /test-compose-browser\|ui\|/.test(read('scripts/run-checks.js')));
  check(
    'the JVM suite compiles and runs the browser pure files and tests',
    ['Bookmarks.kt', 'BookmarkFile.kt', 'SearchEngines.kt', 'BrowserPrefsState.kt', 'BrowserSettingsStore.kt', 'BrowserSettingsLogicTest.kt', 'BrowserPrefsStateTest.kt', 'BrowserSettingsStoreTest.kt', 'BookmarkFileTest.kt', 'BookmarksTest.kt'].every((f) => ktJvm.includes(f)),
  );

  console.log(failed === 0 ? '\ncompose browser: all checks passed' : `\ncompose browser: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
