#!/usr/bin/env node
/**
 * Parity between the Compose Browse screen (ui/screens/browser) and the React Native original:
 * app/(tabs)/browse.tsx → app/browser.tsx plus the parts this slice ports (StartPage,
 * NoWebView, SiteSettingsSheet, FindBar, LoadErrorPage, BlockedPage, TabSwitcher) and the copy
 * they read (constants/copy.ts, constants/bookmarkCopy.ts,
 * constants/browserSettingsCopy.ts, utils/browser/hardening.ts).
 *
 * It checks the copy string by string in both directions, the section and menu order, the
 * accessibility contract (roles, labels, hints, live regions, 44 dp targets) and that the screen
 * has one data source: the host's BrowserPrefsStore and BrowserSession, no kv read, no hex
 * outside the theme.
 *
 * Compose is not rendered here; scripts/test-compose-browser-jvm.js compiles the composable
 * against the cached Compose artifacts, and the pure decisions run under JUnit there.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/browser';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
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

/** The string literals of TS/TSX or Kotlin source (single, double and template quotes). */
function strings(src, kotlin = false) {
  const re = kotlin ? /"((?:[^"\\]|\\.)*)"/g : /'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g;
  const out = [];
  for (const m of src.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** One form for both sides: an interpolation becomes $, and escapes become their character. */
const norm = (s) =>
  s
    .replace(/\$\{[^}]*\}/g, '$')
    .replace(/\$[A-Za-z_][\w.]*/g, '$')
    .replace(/\\(['"`])/g, '$1');

/**
 * A form that ignores the quote style and the whitespace around a string: the RN source is read
 * as raw text, so an apostrophe in a JSX text or a comment can never break the match.
 */
const squash = (s) =>
  s
    .replace(/\$\{[^}]*\}/g, '$')
    .replace(/\$[A-Za-z_][\w.]*/g, '$')
    .replace(/[`'"]/g, '')
    .replace(/\\/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Drops line and block comments, keeping strings intact: for pulling literals out of a TS block. */
function stripComments(src) {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
      out += ' ';
    } else {
      out += c;
    }
  }
  return out;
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

const rn = {
  browse: read('app/(tabs)/browse.tsx'),
  screen: read('app/browser.tsx'),
  start: read('components/browser/StartPage.tsx'),
  noWebView: read('components/browser/NoWebView.tsx'),
  site: read('components/browser/SiteSettingsSheet.tsx'),
  find: read('components/browser/FindBar.tsx'),
  loadError: read('components/browser/LoadErrorPage.tsx'),
  blocked: read('components/browser/BlockedPage.tsx'),
  switcher: read('components/browser/TabSwitcher.tsx'),
  addressSwipe: read('components/browser/AddressSwipe.tsx'),
  copy: read('constants/copy.ts'),
  bookmarkCopy: read('constants/bookmarkCopy.ts'),
  settingsCopy: read('constants/browserSettingsCopy.ts'),
  hardening: read('utils/browser/hardening.ts'),
  sheet: read('components/ui/Sheet.tsx'),
};
const rnAll = Object.values(rn).join('\n');
const rnSquashed = squash(rnAll);

const kt = {
  copy: read(`${SCREEN}/BrowserCopy.kt`),
  logic: read(`${SCREEN}/BrowserLogic.kt`),
  screen: read(`${SCREEN}/BrowserScreen.kt`),
  start: read(`${SCREEN}/BrowserStartPage.kt`),
  states: read(`${SCREEN}/BrowserPageStates.kt`),
  sheets: read(`${SCREEN}/BrowserSheets.kt`),
  prefs: read(`${DATA}/BrowserPrefsState.kt`),
  session: read(`${DATA}/BrowserSession.kt`),
};
const ktAll = Object.values(kt).join('\n');
const ktOutsideCopy = [kt.logic, kt.screen, kt.start, kt.states, kt.sheets, kt.prefs, kt.session].join('\n');

// --- copy: nothing invented ------------------------------------------------------------------
console.log('Copy: the same words, both ways');
const ktLiterals = strings(kt.copy, true).filter((s) => /[A-Za-z0-9]/.test(s));
const stray = ktLiterals.filter((s) => !rnSquashed.includes(squash(norm(s))));
check(
  `every BrowserCopy string is in the RN source (${ktLiterals.length} strings)${stray.length ? ': ' + stray.slice(0, 6).join(' | ') : ''}`,
  stray.length === 0,
);

/** A forward list: these RN strings must be in the Kotlin copy. [ignore] is for type words, never shown. */
function mustHave(label, rnSrc, ignore = [], kotlinSrc = kt.copy) {
  const wanted = [...new Set(strings(stripComments(rnSrc)).map(norm))].filter((s) => /[A-Za-z0-9]/.test(s) && !ignore.includes(s));
  const have = new Set(strings(kotlinSrc, true).map(norm));
  const missing = wanted.filter((s) => !have.has(s));
  check(`${label}: all ${wanted.length} strings ported${missing.length ? ' (missing: ' + missing.slice(0, 5).join(' | ') + ')' : ''}`, missing.length === 0);
}

/** An explicit forward list, for a source file where only some fields are this screen's. */
function mustList(label, rnSrc, list, kotlinSrc = kt.copy) {
  const have = new Set(strings(kotlinSrc, true).map(norm));
  const notInRn = list.filter((s) => !rnSrc.includes(s));
  const missing = list.filter((s) => !have.has(norm(s)));
  check(
    `${label}: ${list.length} strings, all in the RN source and ported${notInRn.length ? ' (not RN: ' + notInRn.join(' | ') + ')' : ''}${missing.length ? ' (missing: ' + missing.join(' | ') + ')' : ''}`,
    notInRn.length === 0 && missing.length === 0,
  );
}

// The type annotation names the three modes; they are never drawn from there.
mustHave('pageMenuCopy', block(rn.copy, 'export const pageMenuCopy = {', '} as const;'), ['Ask', 'Allow', 'Block']);
mustHave('loadErrorCopy', block(rn.copy, 'export const loadErrorCopy = {', '} as const;'));
mustHave('blockedPageCopy', block(rn.copy, 'export const blockedPageCopy = {', '} as const;'));
mustHave('findCopy', block(rn.copy, 'export const findCopy = {', '} as const;'));
mustHave('noWebView (but solver)', block(rn.copy, 'export const noWebView = {', '} as const;').replace(/\n\s*solver:[\s\S]*$/, ''));
mustList(
  'bookmarkCopy, the start page',
  rn.bookmarkCopy,
  ['Bookmarks', 'Frequent sites', 'Recent', 'Recent pages', 'See all', 'No bookmarks yet', 'Open a page, then choose Bookmark from the page menu.', 'Bookmarked', 'Opens the page. Long press for more.'],
);
mustHave('browser start-page empty state', block(rn.settingsCopy, 'allHidden: {', '},'));
mustHave('empty.browser.crashed', block(rn.copy, 'crashed: {', '},'));

// Parameterised copy, one by one: the template has the same words around the same holes.
const templates = [
  ['tab button label', "tabButtonLabel: (count: number | string) => `Tabs, ${count} open`", 'BrowserTabsCopy.tabButtonLabel'],
  ['close tab label', "closeTabLabel: (title: string | number) => `Close ${title}`", 'BrowserTabsCopy.Switcher.closeTabLabel'],
  ['clear site body', "clearSiteBody: (host: string) => `You'll be signed out of ${host}.`", 'BrowserTabsCopy.ThisPage.clearSiteBody'],
  ['pop-ups summary', "popupsSummary: (mode: 'Ask' | 'Allow' | 'Block') => `Pop-ups: ${mode}`", 'PageMenuCopy.popupsSummary'],
  ['blocked here', "blockedHere: (n: number | string) => `${n} blocked here`", 'PageMenuCopy.blockedHere'],
  ['blocked on page', "blockedOnPage: (n: number | string) => `${n} blocked on this page`", 'SiteSheetCopy.blockedOnPage'],
  ['find count', "count: (n: number | string, total: number | string) => `${n}/${total}`", 'FindCopy.count'],
  ['find match label', "matchLabel: (n: number | string, total: number | string) => `Match ${n} of ${total}`", 'FindCopy.matchLabel'],
  ['tracker body', 'trackerBody: (host: string, list: string) =>', 'BlockedPageCopy.trackerBody'],
  ['scam body', 'scamBody: (host: string, list: string) =>', 'BlockedPageCopy.scamBody'],
  ['ad body', 'adBody: (host: string, list: string) =>', 'BlockedPageCopy.adBody'],
  ['unknown body', 'unknownBody: (host: string) =>', 'BlockedPageCopy.unknownBody'],
  ['files button', '`Files · ${foundCount}`', 'FilesCopy.button'],
  ['files button label', '`Files, ${foundCount} found`', 'FilesCopy.buttonLabel'],
  ['found hint', 'foundHintText', 'FilesCopy.hint'],
];
for (const [name, needle, symbol] of templates) {
  const inKt = new RegExp(`${symbol.replace('.', '\\.')}\\(`).test(ktAll);
  check(`${name}: the RN template is ported as ${symbol}`, rnAll.includes(needle) && inKt);
}

// Every top-level BrowserCopy declaration is used by the screen files (object members sit at
// four spaces; locals inside a function body sit deeper and are not the copy's API).
const declarations = [...kt.copy.matchAll(/^ {4}(?:const )?(?:val|fun)\s+(\w+)/gm)].map((m) => m[1]);
const unused = [...new Set(declarations)].filter((name) => !new RegExp(`\\.${name}\\b`).test(ktOutsideCopy));
check(`every BrowserCopy declaration is used${unused.length ? ' (unused: ' + unused.join(', ') + ')' : ''}`, unused.length === 0);

// --- order ------------------------------------------------------------------------------------
console.log('Layout: the same order');
const order = (src, markers) => {
  let last = -1;
  for (const m of markers) {
    const at = src.indexOf(m);
    if (at < 0 || at < last) return false;
    last = at;
  }
  return true;
};
check(
  'the start page goes Bookmarks, Frequent sites, Recent',
  order(rn.start, ['bookmarkCopy.section', 'bookmarkCopy.frequent', 'bookmarkCopy.recent']) &&
    order(kt.start, ['sections.showBookmarks', 'sections.frequent', 'sections.recent']),
);
check(
  'the page area is covered blocked page first, then load error, then crashed',
  order(rn.screen, ['{blockedPage && hasPage', '{loadError && hasPage', '{data.crashed']) &&
    order(kt.screen, ['PageCover.BLOCKED', 'PageCover.LOAD_ERROR', 'if (data.crashed)']),
);
check(
  'the address bar is shield, bookmark, padlock, address, tab count, menu',
  order(kt.screen, ['if (privateMode)', 'if (saved)', 'if (hasUrl || hasBlockedRedirect)', 'contentDescription = AddressCopy.idleLabel', 'onPress = onOpenSwitcher', 'onPress = onOpenMenu']),
);
check(
  'the editing bar is back, field, clear',
  order(kt.screen, ['IconButton("back"', 'TextField(', 'IconButton("close"']),
);
check(
  'find is field, count, previous, next, close',
  order(kt.screen, ['TextField(', 'findCountText(', 'FindCopy.previous', 'FindCopy.next', 'FindCopy.close']),
);
const menuKeys = (fn, end) => {
  const body = block(kt.logic, `internal fun ${fn}`, end);
  return [...body.matchAll(/BrowserMenuRow\(\s*"(\w+)"/g)].map((m) => m[1]);
};
const actionKeys = menuKeys('browserMenuActions', '\n\n/**');
const rowKeys = menuKeys('browserMenuRows', '\n}');
check(
  'the five menu actions are back, bookmark, reload, share, forward',
  JSON.stringify(actionKeys) === JSON.stringify(['back', 'bookmark', 'reload', 'share', 'forward']),
  actionKeys.join(', '),
);
check(
  'the menu rows then go find, desktop, visit exemption, site, bookmarks, history, settings, close',
  JSON.stringify(rowKeys) === JSON.stringify(['find', 'desktop', 'visitExempt', 'site', 'bookmarks', 'history', 'settings', 'closeBrowser']),
  rowKeys.join(', '),
);
check(
  'the browse tab is the browser screen inside the tab bar, skipping the bottom inset',
  /<BrowserScreen inTab \/>/.test(rn.browse) &&
    /edges=\{inTab \? \['top', 'left', 'right'\]/.test(rn.screen) &&
    /if \(inTab\)/.test(kt.screen) &&
    /WindowInsetsSides\.Top \+ WindowInsetsSides\.Horizontal\b/.test(kt.screen),
);

// --- accessibility ----------------------------------------------------------------------------
console.log('Accessibility: the same roles, labels and states');
check(
  'the idle address is a button labelled with the address and a hint',
  /accessibilityRole="button"/.test(rn.screen) &&
    /accessibilityLabel=\{idleText \? `Address, \$\{idleText\}` : 'Address, search or type an address'\}/.test(rn.screen) &&
    /accessibilityHint="Double tap to type an address"/.test(rn.screen) &&
    /clickable\(role = Role.Button/.test(kt.screen) &&
    /contentDescription = AddressCopy.idleLabel\(address\)/.test(kt.screen) &&
    /hint = AddressCopy.idleHint/.test(kt.screen),
);
check(
  'the tab count is a button that says how many tabs are open',
  /accessibilityLabel=\{browserTabs.tabButtonLabel\(tabCount\)\}/.test(rn.screen) &&
    /contentDescription = BrowserTabsCopy.tabButtonLabel\(tabCount\)/.test(kt.screen),
);
check(
  'the padlock speaks settings, security and a blocked redirect',
  /siteSheetCopy.padlockLabel/.test(rn.screen) &&
    /siteSheetCopy.secure/.test(rn.screen) &&
    /siteSheetCopy.notSecure/.test(rn.screen) &&
    /siteSheetCopy.redirectBlocked/.test(rn.screen) &&
    /padlockLabel\(hasUrl, secure, hasBlockedRedirect\)/.test(kt.screen),
);
check(
  'the find count is a polite live region with the match sentence',
  /accessibilityLiveRegion="polite"/.test(rn.find) && /findCopy.matchLabel/.test(rn.find) &&
    /liveRegion = LiveRegionMode.Polite/.test(kt.screen) && /findCountLabel\(query, result\)/.test(kt.screen),
);
check(
  'a start-page tile is one button: the label is title and host, the hint is spoken',
  /accessibilityRole="button"/.test(rn.start) &&
    /accessibilityLabel=\{sub \? `\$\{title\}, \$\{sub\}` : title\}/.test(rn.start) &&
    /accessibilityHint=\{hint\}/.test(rn.start) &&
    /role = Role.Button/.test(kt.start) &&
    /contentDescription = label/.test(kt.start) &&
    /this.hint = hint/.test(kt.start),
);
check(
  'a recent row speaks its title and address',
  /accessibilityLabel=\{`\$\{r\.title \|\| r\.host\}, \$\{shown\(r\.url\)\}`\}/.test(rn.start) &&
    /contentDescription = "\$title, \$\{shownAddress\(row.url\)\}"/.test(kt.start),
);
check(
  'the menu actions are labelled buttons and the switch row keeps its switch reachable',
  /accessibilityLabel/.test(rn.screen) &&
    /contentDescription = row.title/.test(kt.sheets) &&
    /accessory = \{/.test(kt.sheets) && /Toggle\(value = toggle/.test(kt.sheets),
);
check(
  'the site sheet is a labelled radio group with the pop-up counts',
  /accessibilityRole="radiogroup" accessibilityLabel=\{c\.popupsSection\}/.test(rn.site) &&
    /selectableGroup\(\)/.test(kt.sheets) && /contentDescription = SiteSheetCopy.popupsSection/.test(kt.sheets) &&
    /blockedOnPage\(popupsBlockedCount\)/.test(kt.sheets),
);
check(
  'the switcher rows are radios and each close names its tab',
  /accessibilityRole/.test(rn.switcher) &&
    /role = Role.RadioButton/.test(kt.sheets) && /selected = active/.test(kt.sheets) &&
    /closeTabLabel\(title\)/.test(kt.sheets),
);
check(
  'every target is at least 44 dp: the bar buttons, menu actions, rows and sheet controls',
  /size\(MaglevTouch\.min\)/.test(kt.screen) &&
    /heightIn\(min = 44\.dp\)/.test(kt.sheets) &&
    /heightIn\(min = 56\.dp\)/.test(kt.sheets) &&
    /heightIn\(min = MaglevTouch\.min\)|height\(MaglevTouch\.min\)/.test(kt.screen),
);
check(
  'a labelled control hides the text it repeats',
  /Modifier\.a11yHidden\(\)/.test(kt.screen) && /clearAndSetSemantics \{\}/.test(kt.start) && /clearAndSetSemantics \{\}/.test(kt.sheets),
);
check(
  'the found hint and the banners are live regions',
  /accessibilityLiveRegion="polite"/.test(rn.screen) &&
    /liveRegion = LiveRegionMode.Polite/.test(kt.screen) &&
    /liveRegion = live/.test(read(`${KIT}/Banner.kt`)),
);

// --- one source -------------------------------------------------------------------------------
console.log('One source, theme only');
const screenNoComments = strip([kt.screen, kt.start, kt.states, kt.sheets].join('\n'));
check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
check('no raw Color literal', !/Color\(0x/.test(screenNoComments));
check('the screen opens no kv store of its own', !/KvStore|maglev\.browser\.prefs/.test(screenNoComments));
check('the screen takes the host store and session', /prefsStore: BrowserPrefsStore/.test(kt.screen) && /session: BrowserSession/.test(kt.screen));
check('the prefs store reads the one key', /BROWSER_PREFS_KEY/.test(kt.prefs) && /fun reload\(\)/.test(kt.prefs) && /browserPrefsWith\(/.test(kt.prefs));
check('the tab state is one holder, never a second list in the screen', !/mutableStateOf\(listOf/.test(kt.screen) && /class BrowserSession/.test(kt.session) && /MutableStateFlow/.test(kt.session));

// --- files and wiring -------------------------------------------------------------------------
console.log('Files and wiring');
for (const [name, src] of Object.entries(kt)) check(`${name}: balanced brackets`, balanced(src));
check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-browser|ui|'));
check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-browser.js'));

console.log('The pure contract is a JUnit test');
const testFiles = [
  'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/browser/BrowserLogicTest.kt',
  'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/BrowserPrefsStateTest.kt',
  'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/BrowserSessionTest.kt',
];
for (const file of testFiles) check(`${path.basename(file)} exists`, fs.existsSync(path.join(ROOT, file)));
const logicTest = fs.existsSync(path.join(ROOT, testFiles[0])) ? read(testFiles[0]) : '';
for (const name of ['address', 'menu', 'start page', 'find', 'found']) {
  check(`the logic test covers ${name}`, logicTest.includes(name));
}

console.log(failed === 0 ? '\ncompose browse: all checks passed' : `\ncompose browse: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
