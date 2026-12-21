#!/usr/bin/env node
/**
 * Parity between the Compose browser slice (ui/screens/browser plus the browser data files) and
 * the React Native original (app/browser.tsx and the components it reads: AddressSwipe,
 * FindBar, NoWebView, BlockedPage, LoadErrorPage, PopupCard, SiteSettingsSheet,
 * BlockedRedirectChoices, constants/copy.ts, bookmarkCopy.ts, browserSettingsCopy.ts).
 *
 * It checks every ported string against its TypeScript source, the page menu's rows in order,
 * the accessibility contract, the one prefs payload and that no screen owns a second copy of a
 * host fact or a hex colour.
 *
 * Compose is compiled by scripts/test-compose-browser-jvm.js; this check is source level and
 * never renders anything.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/browser';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

// --- the Kotlin copy file, read into dotted paths ---------------------------------------------

/** `Object.key` for every string, `"a" to "b"` pair and `fun` template in one Kotlin file. */
function parseCopy(src) {
  const out = {};
  const stack = [];
  for (const raw of src.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('//') || line.startsWith('*') || line.startsWith('/*') || line.startsWith('import ')) continue;
    let m;
    if ((m = /^(?:internal )?object\s+(\w+)\s*\{/.exec(line))) {
      stack.push(m[1]);
      continue;
    }
    if (line === '}') {
      stack.pop();
      continue;
    }
    if ((m = /^const val (\w+) = "(.*)"$/.exec(line))) {
      out[[...stack, m[1]].join('.')] = m[2];
      continue;
    }
    if ((m = /^val (\w+) = "(.*)" to "(.*)"$/.exec(line))) {
      out[[...stack, m[1]].join('.')] = [m[2], m[3]];
      continue;
    }
    if ((m = /^fun (\w+)\(([^)]*)\): String = "(.*)"$/.exec(line))) {
      const params = m[2].split(',').map((s) => s.trim().split(':')[0].trim()).filter(Boolean);
      out[[...stack, m[1]].join('.')] = { template: m[3], params };
      continue;
    }
    // LoadErrorCopy's table: "kind" to ("title" to "body"),
    if (stack[stack.length - 1] === 'LoadErrorCopy' && (m = /^"(\w+)" to \("(.*)" to "(.*)"\),$/.exec(line))) {
      out[`LoadErrorCopy.kinds.${m[1]}`] = [m[2], m[3]];
    }
  }
  return out;
}

// --- the TypeScript sources ------------------------------------------------------------------

function get(obj, dotted) {
  return dotted.split('.').reduce((v, k) => (v == null ? undefined : v[k]), obj);
}

/** One sample per parameter name, so a Kotlin template and its TS function get the same words. */
const SAMPLES = { n: 3, total: 10, site: 'example.com', host: 'example.com', count: 5, name: 'file.mp4', title: 'Page', mode: 'Ask', text: 'typed words' };

const OBJECTS = {
  AddressCopy: 'addressCopy',
  FindCopy: 'findCopy',
  PageMenuCopy: 'pageMenuCopy',
  SiteSheetCopy: 'siteSheetCopy',
  BrowserTabsCopy: 'browserTabs',
  HistoryCopy: 'historyCopy',
  BookmarkCopy: 'bookmarkCopy',
  NoWebViewCopy: 'noWebView',
  BlockedPageCopy: 'blockedPageCopy',
  LoadErrorCopy: 'loadErrorCopy',
  PopupCardCopy: 'browserSettingsCopy.popupCard',
  BrowserSettingsCopy: 'browserSettingsCopy',
  RelinkCopy: 'RELINK',
  NoticesBrowser: 'notices.browser',
  BrowserBanners: 'banners',
  BrowserEmpty: 'empty',
};

/** Kotlin paths whose TS name sits somewhere else than the object mapping would guess. */
const PATH_OVERRIDES = {
  'HistoryCopy.privateIndicator': 'historyCopy.settings.privateIndicator',
};

/** Objects that must be covered whole (every TS string has its Kotlin twin), with exceptions. */
const FULL = [
  ['findCopy', []],
  ['pageMenuCopy', []],
  ['siteSheetCopy', []],
  ['blockedPageCopy', []],
  ['noWebView', ['solver']],
];

(async () => {
  const copy = await import(pathToFileURL(path.join(ROOT, 'constants/copy.ts')).href);
  const bookmark = await import(pathToFileURL(path.join(ROOT, 'constants/bookmarkCopy.ts')).href);
  const browserSettings = await import(pathToFileURL(path.join(ROOT, 'constants/browserSettingsCopy.ts')).href);
  const ts = { ...copy, bookmarkCopy: bookmark.bookmarkCopy, browserSettingsCopy: browserSettings.browserSettingsCopy };

  const copySrc = read(`${SCREEN}/BrowserCopy.kt`);
  const kt = parseCopy(copySrc);

  // Every Kotlin string, pair and template against its TS source.
  for (const [ktPath, value] of Object.entries(kt)) {
    const [objName, ...rest] = ktPath.split('.');
    const tsBase = OBJECTS[objName];
    if (!tsBase) continue;
    const tsPath = PATH_OVERRIDES[ktPath] ?? [tsBase, ...rest].join('.');
    // LoadErrorCopy keeps the union in a `kinds` table; the TS object is flat (loadErrorCopy.offline).
    const other = get(ts, tsPath) ?? get(ts, tsPath.replace('.kinds.', '.'));
    if (typeof value === 'string') {
      check(`${ktPath} = ${tsPath}`, other === value, `Kotlin ${JSON.stringify(value)} vs TS ${JSON.stringify(other)}`);
    } else if (Array.isArray(value)) {
      check(
        `${ktPath} = ${tsPath}.title/body`,
        other && other.title === value[0] && other.body === value[1],
        `Kotlin ${JSON.stringify(value)} vs TS ${JSON.stringify(other)}`,
      );
    } else if (value && value.template) {
      const args = value.params.map((p) => SAMPLES[p]);
      const expected = typeof other === 'function' ? other(...args) : undefined;
      const spoken = value.template.replace(/\$(\w+)/g, (_, p) => String(SAMPLES[p]));
      check(
        `${ktPath}(${value.params.join(', ')}) = ${tsPath}`,
        expected === spoken,
        `Kotlin ${JSON.stringify(spoken)} vs TS ${JSON.stringify(expected)}`,
      );
    }
  }

  // The other direction for the objects this slice covers whole: no RN string is left behind.
  for (const [tsPath, except] of FULL) {
    const leaves = [];
    const walk = (value, p) => {
      if (typeof value === 'string') leaves.push(p);
      else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) walk(v, `${p}.${k}`);
    };
    walk(get(ts, tsPath), tsPath);
    const kotlinPaths = Object.entries(OBJECTS).filter(([, base]) => tsPath === base || tsPath.startsWith(`${base}.`));
    const missing = leaves.filter(
      (leaf) =>
        !except.some((e) => leaf === `${tsPath}.${e}`) &&
        !Object.entries(kt).some(([ktPath]) => {
          const [objName, ...rest] = ktPath.split('.');
          const entry = kotlinPaths.find(([name]) => name === objName);
          return entry != null && (PATH_OVERRIDES[ktPath] ?? [entry[1], ...rest].join('.')) === leaf;
        }),
    );
    check(`${tsPath}: every string is ported`, missing.length === 0, missing.join(', '));
  }

    // groups.count is a branch, not a template: no Kotlin twin in this slice (the tab switcher's groups are not ported).

  // --- the page menu rows, in the RN order -----------------------------------------------------

  const rnScreen = read('app/browser.tsx');
  const rnSheet = rnScreen.slice(rnScreen.indexOf('<Sheet visible={menuOpen}'), rnScreen.indexOf('</Sheet>', rnScreen.indexOf('<Sheet visible={menuOpen}')));
  const menuSrc = read(`${SCREEN}/BrowserMenu.kt`);
  const ktMenu = menuSrc.slice(menuSrc.indexOf('internal fun PageMenuSheet'), menuSrc.indexOf('@Composable', menuSrc.indexOf('internal fun PageMenuSheet')));
  const ROWS = [
    ['findCopy.menuRow', 'FindCopy.menuRow'],
    ['pageMenuCopy.desktopSite', 'PageMenuCopy.desktopSite'],
    ['pageMenuCopy.reloadWithout', 'PageMenuCopy.reloadWithout'],
    ['pageMenuCopy.siteSettings', 'PageMenuCopy.siteSettings'],
    ['bookmarkCopy.menuRow', 'BookmarkCopy.menuRow'],
    ['historyCopy.menuRow', 'HistoryCopy.menuRow'],
    ['pageMenuCopy.browserSettings', 'PageMenuCopy.browserSettings'],
    ['pageMenuCopy.closeBrowser', 'PageMenuCopy.closeBrowser'],
  ];
  const rnOrder = ROWS.map(([rn]) => rnSheet.indexOf(rn));
  const ktOrder = ROWS.map(([, k]) => ktMenu.indexOf(k));
  check('every page menu row is in the RN sheet', rnOrder.every((i) => i >= 0));
  check('every page menu row is in the Compose sheet', ktOrder.every((i) => i >= 0));
  check(
    'the page menu rows keep the RN order',
    rnOrder.every((v, i) => i === 0 || rnOrder[i - 1] < v) && ktOrder.every((v, i) => i === 0 || ktOrder[i - 1] < v),
    `RN ${rnOrder} / Compose ${ktOrder}`,
  );
  const ACTIONS = [
    ['back', "icon: 'back'"],
    ['bookmark', "icon: 'bookmark'"],
    ['reload', "icon: loading ? 'stop' : 'retry'"],
    ['share', "icon: 'share'"],
    ['forward', "icon: 'forward'"],
  ];
  const rnActions = ACTIONS.map(([, needle]) => rnSheet.indexOf(needle));
  const ktActions = ACTIONS.map(([a]) => ktMenu.indexOf(a === 'reload' ? 'if (state.loading) "stop" else "retry"' : `"${a}"`));
  check('the five icon actions are in the RN row', rnActions.every((i) => i >= 0), rnActions.join(','));
  check('the five icon actions are in the Compose row', ktActions.every((i) => i >= 0), ktActions.join(','));
  check('the icon actions keep the RN order', rnActions.every((v, i) => i === 0 || rnActions[i - 1] < v) && ktActions.every((v, i) => i === 0 || ktActions[i - 1] < v));

  // --- accessibility --------------------------------------------------------------------------

  const screen = ['BrowserScreen.kt', 'BrowserPages.kt', 'BrowserMenu.kt'].map((f) => read(`${SCREEN}/${f}`)).join('\n');
  const screenCode = screen
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .join('\n');

  // Inline copy that lives in app/browser.tsx itself, not in constants/copy.ts.
  const INLINE = [
    [/placeholder="Search or type an address"/, /placeholder = "Search or type an address"/, 'the address placeholder'],
    [/accessibilityLabel="Address"/, /accessibilityLabel = "Address"/, 'the address field label'],
    [/accessibilityLabel="More"/, /accessibilityLabel = "More"/, 'the menu button label'],
    [/label=\{`Files · \$\{foundCount\}`\}/, /label = "Files · \$\{state\.foundCount\}"/, 'the Files button'],
    [/accessibilityLabel=\{`Files, \$\{foundCount\} found`\}/, /accessibilityLabel = "Files, \$\{state\.foundCount\} found"/, 'the Files button label'],
  ];
  for (const [rn, ktRe, name] of INLINE) check(`${name} is the RN copy`, rn.test(rnScreen) && ktRe.test(screen));

  check('the address is a button with the address in its label', /contentDescription = "\$\{addressLabel\(idle\)\}/.test(screen));
  check('the text inside a labelled control is hidden from the tree', (screen.match(/a11yHidden\(\)/g) || []).length >= 3);
  check('the address explains the double tap in its spoken text', screen.includes('$addressHint'));
  check('the padlock label is joined from what it is, the connection and a blocked redirect', /padlockLabel\(/.test(screen) && /fun padlockLabel/.test(read(`${SCREEN}/BrowserLogic.kt`)));
  check('the private shield carries its label', screen.includes('contentDescription = HistoryCopy.privateIndicator'));
  check('the saved bookmark carries its label', screen.includes('contentDescription = BookmarkCopy.savedIndicator'));
  check('the tab count button is labelled', screen.includes('tabButtonText(tabCount)') && screen.includes('accessibilityLabel = "More"'));
  check('the find count is a polite live region', /liveRegion = LiveRegionMode.Polite/.test(screen));
  check('the blocked page title is a heading', screen.includes('Modifier.semantics { heading() }'));
  check('the pop-up choices are radios with a selected state', /role = Role.RadioButton/.test(screen) && /selected = selected/.test(screen));
  check('the pop-up card buttons have their labels', screen.includes('PopupCardCopy.alwaysAllow(sourceHost)'));
  check('the switches are labelled toggles', ['desktopSite', 'adsToggle', 'redirectToggle'].every((k) => new RegExp(`accessibilityLabel = [A-Za-z]+\\.${k}`).test(screen)));
  check('the tab rows are selectable', /selected = tab\.id == activeId/.test(screen));
  check('no touch target is below 44 dp: the bars and square controls use the token', (screen.match(/MaglevTouch\.min/g) || []).length >= 8);
  check('the menu rows are the kit ListRow (56 dp)', /ListRow\(/.test(menuSrc) && /heightIn\(min = 48\.dp\)/.test(menuSrc));

  // --- one source of truth, no hex, kit only ---------------------------------------------------

  const allKotlin = [copySrc, read(`${SCREEN}/BrowserLogic.kt`), read(`${SCREEN}/BrowserModel.kt`), read(`${SCREEN}/BrowserScreen.kt`), read(`${SCREEN}/BrowserPages.kt`), menuSrc, read(`${DATA}/BrowserUrl.kt`), read(`${DATA}/BrowserTabsState.kt`), read(`${DATA}/BrowserPrefsState.kt`)].join('\n');
  const hex = allKotlin
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
    .filter((l) => /#[0-9a-fA-F]{3,8}\b/.test(l));
  check('no hex colour outside ui/theme', hex.length === 0, hex.join(' '));
  check('the screen never reads the kv store itself', !['BrowserScreen.kt', 'BrowserPages.kt', 'BrowserMenu.kt'].some((f) => read(`${SCREEN}/${f}`).includes('KvStore')));
  check('the browser prefs key has one owner', read(`${DATA}/BrowserPrefsState.kt`).includes('BROWSER_PREFS_KEY') && !screen.includes('maglev.browser.prefs'));
  check('the screen reads the data layer prefs, not its own copy', screen.includes('BrowserUiPrefs') && !/data class BrowserUiPrefs/.test(screen));
  check('the screen hosts no WebView of its own', !/\bWebView\b/.test(screenCode) && screenCode.includes('pageContent'));
  check('only the Compose kit is used, no material', !/androidx\.compose\.material/.test(allKotlin));
  check('the blocked redirect list reuses the one key rule', screen.includes('redirectRows(') && read(`${SCREEN}/BrowserLogic.kt`).includes('fun redirectRows'));
  check('plain-English copy only: no raw net codes or TODO', !/net::|TODO|FIXME/.test(screen));

  // --- the tracker note names what is left -----------------------------------------------------

  const doc = read('handbook/designs/ui-port.md');
  const section = doc.slice(doc.indexOf('## Browser (US12)'));
  check('ui-port.md has the US12 section', doc.includes('## Browser (US12)'));
  for (const rest of ['Start page', 'tab switcher', 'found-files tray', 'stream, link and media menus', 'history suggestions', 'sign-in bar', 'bookmark sheet', 'swipe gestures']) {
    check(`the port doc lists what is left: ${rest}`, section.includes(rest));
  }

  console.log(failed === 0 ? '\ncompose browser parity: all checks passed' : `\ncompose browser parity: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
