#!/usr/bin/env node
// The Bookmarks screen: a full list with search, reached from the browser page menu and from "See all" on the start page.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');
const { browserCopy } = require('../constants/browserCopy.ts');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const exists = (p) => fs.existsSync(path.join(__dirname, '..', p));
let failed = 0;
function check(name, cond) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}`); }
}
function load(file, extra = {}) {
  const js = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require: (n) => extra[n] ?? require(n), Promise }, { filename: file });
  return mod.exports;
}

// 1. The filter, run for real.
const { filterBookmarks } = load('utils/browser/bookmarks.ts', {
  react: { useSyncExternalStore: () => [] },
  '../prefs/kv.ts': { kvGet: () => null, kvSet: () => {} },
});
check('filterBookmarks is exported', typeof filterBookmarks === 'function');
const mk = (id, title, url) => ({ id, title, url, host: new URL(url).host, addedAt: 0 });
const list = [
  mk('1', 'Ubuntu ISO', 'https://releases.ubuntu.com/24.04/'),
  mk('2', 'Blender', 'https://www.blender.org/download'),
  mk('3', 'Arch Wiki', 'https://wiki.archlinux.org/title/Installation_guide'),
];
const f = (q) => (typeof filterBookmarks === 'function' ? filterBookmarks(list, q).map((b) => b.id).join(',') : 'missing');
check('empty query keeps everything in stored order', f('') === '1,2,3');
check('whitespace-only query keeps everything', f('   ') === '1,2,3');
check('matches the title, ignoring case', f('BLEND') === '2');
check('matches the host', f('archlinux') === '3');
check('matches the address path', f('installation') === '3');
check('trims the query', f('  ubuntu ') === '1');
check('no match gives an empty list', f('zzz') === '');
check('keeps stored order for several matches', f('.org') === '2,3');

// A new character narrows a complete search, but can reveal a match after the cap.
const cache = {};
const search = (items, q, limit) => filterBookmarks(items, q, limit, cache);
const docs = [
  mk('a', 'React state', 'https://react.dev/learn/state'),
  mk('b', 'React refs', 'https://react.dev/learn/refs'),
  mk('c', 'React Suspense', 'https://react.dev/reference/react/Suspense'),
];
check('narrowing a capped search finds matches beyond the cap',
  search(docs, 'react', 2).length === 2 && search(docs, 'react suspense', 2)[0]?.id === 'c');
check('editing a query can find different matches', search(docs, 'react refs', 2)[0]?.id === 'b');
const mutableResult = search(docs, 'react');
mutableResult.length = 0;
check('callers can change the returned list without changing a later search', search(docs, 'react suspense')[0]?.id === 'c');
const renamed = [...docs.slice(0, 2), { ...docs[2], title: 'Streaming UI' }];
check('search uses the latest bookmark snapshot', search(renamed, 'streaming')[0]?.id === 'c');

// 2. Route and screen.
check('screen file exists', exists('app/browser-bookmarks.tsx'));
const screen = exists('app/browser-bookmarks.tsx') ? read('app/browser-bookmarks.tsx') : '';
const layout = read('app/_layout.tsx');
check('route registered next to browser-history', /<Stack\.Screen name="browser-history" \/>\s*<Stack\.Screen name="browser-bookmarks" \/>/.test(layout));
check('uses useBookmarks and filterBookmarks', /useBookmarks\(/.test(screen) && /filterBookmarks\(/.test(screen));
check('has a search TextField', /<TextField/.test(screen) && /searchPlaceholder/.test(screen));
check('empty state uses bookmarkCopy.empty', /EmptyBlock/.test(screen) && /bookmarkCopy\.empty/.test(screen));
check('no-results state has its own copy', /bookmarkCopy\.noResults/.test(screen));
check('tap opens through openBrowser with dismissTo', /openBrowser\(router,[^)]*'dismissTo'\)/.test(screen));
check('long-press opens the menu', /onLongPress/.test(screen));
check('trailing menu IconButton has an accessibilityLabel', /<IconButton[\s\S]*?accessibilityLabel=\{bookmarkCopy\.moreLabel/.test(screen));
check('menu offers new tab, rename, remove from bookmarkCopy.menu', /M\.openNewTab/.test(screen) && /M\.rename/.test(screen) && /M\.remove/.test(screen));
check('remove goes through removeWithUndo', /removeWithUndo\(/.test(screen));
check('rename opens BookmarkSheet', /<BookmarkSheet/.test(screen));
const minHeights = [...screen.matchAll(/minHeight:\s*(\d+|touch\.min)/g)].map((m) => (m[1] === 'touch.min' ? 44 : Number(m[1])));
check('row is at least 44 px tall', minHeights.length > 0 && minHeights.every((n) => n >= 44));
check('no hex colours in the screen', !/#[0-9a-fA-F]{3,8}\b/.test(screen));

// 3. Page menu.
const browser = read('app/browser.tsx');
const bm = browser.indexOf("router.push('/browser-bookmarks')");
const hist = browser.indexOf("router.push('/browser-history')");
check('page menu pushes /browser-bookmarks', bm > 0);
check('Bookmarks row comes before the History row', bm > 0 && hist > bm);
check('Bookmarks row uses the bookmark icon and menuRow copy', /icon="bookmark"\s+title=\{bookmarkCopy\.menuRow\}/.test(browser));
check('Library and Bookmarks remain reachable on a blank tab', (() => {
  const root = browser.slice(browser.indexOf("{menuSection === 'root' ? (<>"), browser.indexOf("{menuSection === 'tools' && hasPage"));
  const library = browser.slice(browser.indexOf("{menuSection === 'library' ? (<>"), browser.indexOf('</Sheet>', browser.indexOf("{menuSection === 'library' ? (<>")));
  return browserCopy.menu.library === 'Library' && /<ListRow icon="bookmark" title=\{bc\.menu\.library\} onPress=\{\(\) => setMenuSection\('library'\)\} \/>/.test(root) &&
    /title=\{bookmarkCopy\.menuRow\}[\s\S]*?router\.push\('\/browser-bookmarks'\)/.test(library) &&
    !/menuSection === 'library' && hasPage/.test(browser);
})());

// 4. Start page.
const start = read('components/browser/StartPage.tsx');
check('start page caps tiles at 8', /START_BOOKMARK_LIMIT\s*=\s*8/.test(start) && /const slots = START_BOOKMARK_LIMIT - folderTiles\.length/.test(start) && /bookmarksIn\(bookmarks, folders, ''\)\.slice\(0, slots\)/.test(start));
check('See all link goes to /browser-bookmarks', /router\.push\('\/browser-bookmarks'\)/.test(start));
check('See all shows whenever there is a bookmark', /!nothingSaved\s*\?\s*\(\s*<PressableScale[\s\S]{0,200}browser-bookmarks/.test(start) && !/bookmarks\.length\s*>\s*START_BOOKMARK_LIMIT/.test(start));
check('See all has its own label', /bookmarkCopy\.seeAllBookmarksLabel/.test(start));

// Folders and site icons.
const sheetSrc = read('components/browser/BookmarkSheet.tsx');
const picker = read('components/browser/FolderPicker.tsx');
const icon = read('components/browser/SiteIcon.tsx');
check('the sheet picks a folder, defaulting to none', /<FolderPicker selected=\{folder\}/.test(sheetSrc) && /useState\(''\)/.test(sheetSrc) && /createFolder\(/.test(picker));
check('Save keeps a new folder whose name is still in the field, and stays open when the name is refused', /pending=\{typedFolder\}/.test(sheetSrc) && /typedFolder\.current \? typedFolder\.current\(\) : folder;\s*if \(into === null\) return;/.test(sheetSrc) && /\{ folder: into \}/.test(sheetSrc) && /pending\.current = adding && name\.trim\(\) \? create : null/.test(picker));
check('New folder is offered once: in the bar, or in the menu where there is no bar', /const folderBar = /.test(screen) && /\{folderBar \? null : \(\s*<ListRow\s+icon="folder"\s+title=\{F\.newFolder\}/.test(screen) && /\) : folderBar \? \(/.test(screen));
check('saving from the page menu stays one tap, with the folder offered after', /addWithNotice\(pageUrl, pageTitle, showNotice, \{ onChooseFolder/.test(read('app/browser.tsx')));
check('Back leaves the selection, then the folder, then the screen', /hardwareBackPress/.test(screen) && /if \(selecting\)[\s\S]{0,120}if \(current\)[\s\S]{0,120}return false/.test(screen));
check('folders list with a count, rename, delete with Undo, and Move to', /F\.pages\(item\.count\)/.test(screen) && /F\.rename/.test(screen) && /restoreFolder\(removed\)/.test(screen) && /moveToFolder\(ids, folder\)/.test(screen));
check('start page shows folders', /folderTiles\.map/.test(start) && /params: \{ folder: f \}/.test(start));
check('site icons on both screens, with the letter until one loads', /<SiteIcon/.test(screen) && /<SiteIcon/.test(start) && /siteInitial\(host\)/.test(icon) && !/fetch\(|https?:\/\//.test(icon + read('utils/browser/siteIcons.ts')));
check('bookmarks disable lookup and remove site icons in both row modes', /useSiteIcons\(null, prefs\.showSiteIcons\)/.test(screen) &&
  /const siteIcon = prefs\.showSiteIcons \? <SiteIcon[^\n]+ : null;/.test(screen) &&
  /leading=\{siteIcon\}/.test(screen) && /\{siteIcon\}\s*<View style=\{styles\.rowText\}>/.test(screen) &&
  /extraData=\{\[picked, icons, prefs\.showSiteIcons\]\}/.test(screen));
check('start page disables lookup and omits both site tile icons while preserving folder glyphs',
  /useSiteIcons\([\s\S]*?,\s*prefs\.showSiteIcons,\s*\)/.test(start) &&
  (start.match(/icon=\{prefs\.showSiteIcons \? <SiteIcon[^\n]+ : null\}/g) || []).length === 2 &&
  /<PixelIcon name="folder"/.test(start));
const view = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
const store = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/SiteIcons.kt');
check('a private tab keeps no icon', /onReceivedIcon\(view: WebView, icon: Bitmap\?\) \{[\s\S]{0,200}privateMode[\s\S]{0,60}return/.test(view));
check('icons come from the WebView alone, stay out of backups, and are bounded', /noBackupFilesDir/.test(store) && /MAX_FILES/.test(store) && /SIZE_PX = 64/.test(store) && !/HttpURLConnection|OkHttp|openConnection/.test(store));
check('clearing browsing data clears icons, and so does the close-time history wipe', /clearSiteIcons\(\)/.test(read('components/browser/ClearHistorySheet.tsx')) && /SiteIcons\.forgetFrequent/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/HistoryWipe.kt')));

// Dark and light icons get a tile. The numbers are what SiteIconTone.kt measures (SiteIconToneTest.kt asserts them).
{
  const fontStyles = load('constants/fontStyles.ts');
  const theme = load('constants/theme.ts', { './fontStyles.ts': fontStyles });
  let needsTile = () => null;
  try { needsTile = load('utils/browser/siteIconTone.ts', { '../../constants/theme': theme }).needsTile; } catch (e) { console.error(String(e.message)); }
  const uri = (tone) => `file:///x.png?v=1&tone=${tone}`;
  const icons = { black: '0-0', white: '1000-1000', coloured: '213-213', 'transparent edge around black': '0-0', mixed: '0-1000' };
  const tiled = { oled: ['black', 'transparent edge around black'], dim: ['black', 'transparent edge around black'], light: ['white'] };
  for (const mode of Object.keys(tiled)) {
    for (const accent of ['lime', 'violet']) {
      const bg = theme.buildColors(mode, accent).bg;
      for (const [name, tone] of Object.entries(icons)) {
        const want = tiled[mode].includes(name);
        check(`${mode} ${accent}: ${name} icon ${want ? 'gets a tile' : 'stays bare'}`, needsTile(uri(tone), bg) === want);
      }
    }
  }
  check('pure black page: a black icon gets a tile', needsTile(uri('0-0'), theme.buildColors('oled', 'lime', true).bg) === true);
  check('an icon that was not measured stays bare', needsTile('file:///x.png?v=1', '#05070A') === false && needsTile(undefined, '#05070A') === false);
  check('the tile is a theme colour, drawn only when needed', /needsTile\(uri, colors\.bg\)/.test(icon) && /tile: \{[^}]*backgroundColor: c\.text/.test(icon));
  check('the measurement is saved with the icon, filled in for older ones, and cleared with it', /SiteIconTone\.measure/.test(store) && /tones\(context\)\.edit\(\)\.clear\(\)/.test(store) && /&tone=/.test(store));
}

// 5. Copy.
const copy = read('constants/bookmarkCopy.ts');
for (const k of ['screenTitle', 'menuRow', 'searchPlaceholder', 'noResults', 'seeAllBookmarksLabel', 'moreLabel']) check(`bookmarkCopy.${k}`, new RegExp(`\\b${k}\\b`).test(copy));

// 6. Move to top, Settings row, saved-state icon.
check('copy has Move to top', /moveToTop:\s*'Move to top'/.test(copy));
check('Bookmarks screen offers Move to top, hidden for the first', /M\.moveToTop/.test(screen) && /moveBookmark\(\w+\.id, 0\)/.test(screen) && /shown\[0\]\?\.id !== /.test(screen));
check('Start page offers Move to top, hidden for the first', /M\.moveToTop/.test(start) && /moveBookmark\(target\.id, 0\)/.test(start) && /bookmarks\[0\]\?\.id !== /.test(start));
const sb = read('app/settings/browser.tsx');
check('Settings has a Bookmarks row to /browser-bookmarks', /title=\{bookmarkCopy\.screenTitle\}[\s\S]{0,120}router\.push\('\/browser-bookmarks'\)/.test(sb));
const idx = read('utils/settingsIndex.ts');
check('settings index has the Bookmarks row', /"browser-open-bookmarks",\s*"Bookmarks"/.test(idx));
check('address bar shows a Bookmarked indicator that opens the sheet', /findBookmark\(bookmarks, page\.url\)/.test(browser) && /accessibilityLabel=\{bookmarkCopy\.savedIndicator\}/.test(browser) && /<BookmarkSheet/.test(browser));
check('indicator copy', /savedIndicator:\s*'Bookmarked'/.test(copy));

if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nbookmarks screen: all checks passed');
