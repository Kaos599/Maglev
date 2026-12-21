#!/usr/bin/env node
/**
 * Parity between the Compose Browser Bookmarks screen
 * (ui/screens/browser/bookmarks) and the React Native original (app/browser-bookmarks.tsx
 * plus components/browser/BookmarkSheet.tsx, bookmarkActions.ts, bookmarkTransfer.ts,
 * constants/bookmarkCopy.ts, components/ui/Screen.tsx, Sheet.tsx, utils/browser/bookmarks.ts
 * and openBrowser.ts).
 *
 * It checks the copy string by string, the order of the rows and sheets, the one bookmark
 * store and key, the accessibility contract (row label and hint, more labels, the search label,
 * 44 dp targets) and that the screen has no hex outside the theme. The pure decisions it relies
 * on are executed by BookmarksLogicTest and the bookmark suites under JUnit; the composables are
 * compiled by test-compose-bookmarks-compose.js.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/browser/bookmarks';
const BROWSER = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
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

const rnScreen = read('app/browser-bookmarks.tsx');
const rnSheet = read('components/browser/BookmarkSheet.tsx');
const rnActions = read('components/browser/bookmarkActions.ts');
const rnTransfer = read('utils/browser/bookmarkTransfer.ts');
const rnCopy = read('constants/bookmarkCopy.ts');
const rnScreenShell = read('components/ui/Screen.tsx');
const rnSheetShell = read('components/ui/Sheet.tsx');
const rnBookmarks = read('utils/browser/bookmarks.ts');
const rnOpen = read('utils/browser/openBrowser.ts');
const rnSources = [rnScreen, rnSheet, rnActions, rnTransfer, rnCopy, rnScreenShell, rnSheetShell, rnBookmarks, rnOpen].join('\n');

const ktCopy = read(`${SCREEN}/BookmarksCopy.kt`);
const ktLogic = read(`${SCREEN}/BookmarksLogic.kt`);
const ktScreen = read(`${SCREEN}/BookmarksScreen.kt`);
const ktSheet = read(`${SCREEN}/BookmarkSheet.kt`);
const ktHost = read(`${SCREEN}/BookmarksFileHost.kt`);
const ktStore = read(`${DATA}/BookmarksStore.kt`);
const ktList = read(`${BROWSER}/BookmarksList.kt`);
const ktModel = read(`${BROWSER}/Bookmarks.kt`);
const ktComposeData = read(`${DATA}/ComposeData.kt`);
const ktScreens = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
const ktAll = [ktCopy, ktLogic, ktScreen, ktSheet, ktHost].join('\n');

// --- copy: every string the screen shows ------------------------------------------------------
console.log('Copy: the same words');
// The one line the port leaves out on purpose: the read runs off the main thread, so the picker
// is the progress (documented in handbook/designs/ui-port.md).
const omitted = new Set(["Importing bookmarks…"]);
const inventory = [
  'Bookmarks', 'Search bookmarks', 'Clear search', 'No matches', 'Try another word or part of an address.',
  'No bookmarks yet', 'Open a page, then choose Bookmark from the page menu.', 'Opens the page. Long press for more.',
  'Bookmark options', 'Open in new tab', 'Move to top', 'Rename', 'Remove bookmark',
  'Import bookmarks', "From an HTML file or Safari's ZIP.", 'Export bookmarks', 'Save them as an HTML file.',
  'Add bookmark', 'Edit bookmark', 'Name', 'Address', 'Save', 'Cancel', 'Clear name', 'Go back',
  'Bookmark added.', 'Already in your bookmarks.', 'Bookmarks are full. Remove one first.', 'Only web pages can be bookmarked.',
  'Undo', 'This isn\'t a bookmarks file. Export bookmarks as HTML from your other browser.', 'No bookmarks in this file.',
  'Maglev couldn\'t read that file.', 'That file is too big to be a bookmarks file.',
  'No bookmarks file in that ZIP. Export bookmarks as HTML from your other browser.', 'Maglev couldn\'t open that ZIP.',
  'Those bookmarks were already removed.', 'Pick another file', 'Pick folder again',
  'Couldn\'t save the file. Pick the folder again.',
  'Android doesn\'t let apps save straight into Download. Pick or create a folder inside it, like Download/Maglev.',
  'Maglev couldn\'t open the folder picker.',
];
const missingRn = inventory.filter((s) => !rnSources.includes(s));
const missingKt = inventory.filter((s) => !ktAll.includes(s));
check(
  `every screen string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
  missingRn.length === 0 && missingKt.length === 0,
);

// The other direction: every const in the copy file is a string the RN source has.
const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
const strayConsts = consts.filter(([, value]) => !rnSources.includes(value) && !omitted.has(value));
check(
  `every BookmarksCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
  strayConsts.length === 0,
);
const unusedConsts = consts.filter(([name]) => !new RegExp(`BookmarksCopy\\.${name}\\b`).test(ktAll));
check(
  `every BookmarksCopy const is used by the screen${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
  unusedConsts.length === 0,
);

// The assembled lines keep the RN fragments.
const fragments = [
  ['Added ', 'addedLine'],
  [' bookmark', 'the singular'],
  ['bookmarks', 'the plural'],
  [' was already there', 'one duplicate'],
  [' were already there', 'several duplicates'],
  ["The rest didn't fit: Maglev keeps up to ", 'the cap'],
  ['That bookmark was already there.', 'allThere singular'],
  [' bookmarks were already there.', 'allThere plural'],
  ['Bookmarks are full. Maglev keeps up to ', 'fullAt'],
  [' Only the first ', 'fileTooLong'],
  [' links in the file were read.', 'fileTooLong end'],
  ['Removed ', 'removed'],
  ['Saved ', 'saved'],
];
for (const [fragment, name] of fragments) {
  check(`${name} keeps its fragment "${fragment.trim()}"`, rnSources.includes(fragment) && (ktCopy + ktLogic).includes(fragment));
}

// --- one store, one key ------------------------------------------------------------------------
console.log('Data: one store, one key');
check('the store uses the payload key from the bookmark model', /kv\.read\(BOOKMARKS_KEY\)/.test(ktStore) && /kv\.write\(BOOKMARKS_KEY/.test(ktStore));
check('the key is the TypeScript one', /BOOKMARKS_KEY = "maglev\.browser\.bookmarks\.v1"/.test(ktModel) && /BOOKMARKS_KEY = 'maglev\.browser\.bookmarks\.v1'/.test(rnBookmarks));
check('no kv or key literal in the screen', !/KvStore|maglev\.browser\.bookmarks|BOOKMARKS_KEY/.test(strip([ktScreen, ktSheet, ktHost].join('\n'))));
check('the screen takes the host store', /store: BookmarksStore/.test(ktScreen) && /ComposeData\.bookmarks/.test(ktScreens) && /val bookmarks: BookmarksStore\?/.test(ktComposeData));
check('the store parses and writes with the shared model', /parseBookmarksJson/.test(ktStore) && /bookmarksJson/.test(ktStore) && /bookmarksToHtml/.test(ktStore) && /mergeImported/.test(ktStore));
check('the list edits are the shared ones', /addTo\(/.test(ktStore) && /removeFrom\(/.test(ktStore) && /renameIn\(/.test(ktStore) && /moveIn\(/.test(ktStore) && /restoreIn\(/.test(ktStore));
check('the screen filters with the shared rule', /filterBookmarks\(/.test(ktScreen) && !/fun filterBookmarks/.test(ktAll));

// --- order ------------------------------------------------------------------------------------
console.log('Layout: the same rows in the same order');
const order = [
  ['header back', 'BookmarksCopy.goBack'],
  ['header title', 'BookmarksCopy.screenTitle'],
  ['header menu', 'BookmarksCopy.menuButtonLabel'],
  ['search', 'BookmarksCopy.searchPlaceholder'],
  ['empty state', 'BookmarksCopy.emptyTitle'],
  ['no-results state', 'BookmarksCopy.noResultsTitle'],
  ['rows', 'BookmarkListRow('],
  ['options import', 'title = BookmarksCopy.importRow'],
  ['options export', 'BookmarksCopy.exportRow'],
  ['menu new tab', 'BookmarksCopy.openNewTab'],
  ['menu move to top', 'BookmarksCopy.moveToTop'],
  ['menu rename', 'BookmarksCopy.rename'],
  ['menu remove', 'BookmarksCopy.remove'],
];
let last = -1;
let inOrder = true;
for (const [name, marker] of order) {
  const at = ktScreen.indexOf(marker);
  if (at < 0 || at < last) inOrder = false;
  if (at >= 0) last = at;
}
check(`the screen has the ${order.length} parts in the RN order`, inOrder);
const rowBody = ktScreen.slice(ktScreen.indexOf('private fun BookmarkListRow'), ktScreen.indexOf('private fun NoticeBar'));
check('a row draws the title above the host, then its more button', rowBody.indexOf('bookmark.title') >= 0 && rowBody.indexOf('bookmark.title') < rowBody.indexOf('bookmark.host') && rowBody.indexOf('bookmark.host') < rowBody.indexOf('BookmarksCopy.moreLabel(bookmark.title)'));
check('the empty state offers Import', /EmptyBlockAction\(BookmarksCopy\.importRow/.test(ktScreen) && /primary=\{\{ label: T\.importRow/.test(rnScreen));
check('Export is hidden with no bookmarks', /showBookmarkExport\(bookmarks\)/.test(ktScreen) && /bookmarks\.length > 0 \?[\s\S]{0,80}T\.exportRow/.test(rnScreen));
check('Move to top is hidden for the first', /showMoveToTop\(bookmarks, menu\)/.test(ktScreen) && /bookmarks\[0\]\?\.id !== menuFor\.id/.test(rnScreen));
check('the search shows only with bookmarks', /showBookmarkSearch\(bookmarks\)/.test(ktScreen) && /bookmarks\.length > 0 \? \(/.test(rnScreen));
check('the add/edit sheet is the RN one', /BookmarkSheet\(/.test(ktScreen) && /bookmarkSheetTitle\(existing\)/.test(ktSheet) && /bookmarkSheetName\(existing, title\)/.test(ktSheet));
check('the address cannot be changed', /SelectionContainer/.test(ktSheet) && !/onValueChange = \{[^}]*url/.test(ktSheet) && /cannot change|can't change|can’t change/i.test(rnSheet));

// --- accessibility ----------------------------------------------------------------------------
console.log('Accessibility: the same roles, labels and states');
check('a row is one button labelled title and host', /accessibilityRole="button"/.test(rnScreen) && /accessibilityLabel=\{`\$\{item\.title\}, \$\{item\.host\}`\}/.test(rnScreen) && /bookmarkRowLabel\(bookmark\)/.test(ktScreen));
check('the row hint is the RN tile hint', /accessibilityHint=\{bookmarkCopy\.tileHint\}/.test(rnScreen) && /BookmarksCopy\.tileHint/.test(ktScreen));
check('the row text is hidden from the tree once the row is labelled', /a11yHidden\(\)/.test(ktScreen));
check('the more button has its own label', /moreLabel\(item\.title\)/.test(rnScreen) && /BookmarksCopy\.moreLabel\(bookmark\.title\)/.test(ktScreen));
check('the header menu button is labelled', /menuButtonLabel/.test(rnScreen) && /BookmarksCopy\.menuButtonLabel/.test(ktScreen));
check('the search field is labelled', /accessibilityLabel=\{bookmarkCopy\.searchLabel\}/.test(rnScreen) && /accessibilityLabel = BookmarksCopy\.searchLabel/.test(ktScreen));
check('the search field turns autocorrect and spellcheck off', /autoCorrect=\{false\}/.test(rnScreen) && /spellCheck=\{false\}/.test(rnScreen) && /autoCorrectEnabled = false/.test(ktScreen));
check('the row is at least 56 dp tall and the buttons 44', /minHeight: 56/.test(rnScreen) && /heightIn\(min = 56\.dp\)/.test(ktScreen) && /MaglevTouch\.min/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/Button.kt')));
check('a long press opens the menu, as the RN onLongPress', /onLongPress/.test(rnScreen) && /onLongPress = onMenu/.test(ktScreen));
check('the notice is a polite live region', /liveRegion = LiveRegionMode\.Polite/.test(ktScreen));
check('the sheet title is a heading', /heading\(\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/Sheet.kt')));
check('the empty block title is a heading', /heading\(\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/EmptyBlock.kt')));

// --- theme only -------------------------------------------------------------------------------
console.log('Theme only');
const noComments = strip(ktAll);
check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(noComments));
check('no raw Color literal', !/Color\(0x/.test(noComments));
check('the screen reads the theme', /MaglevTheme\.colors/.test(ktScreen) && /MaglevTheme\.type/.test(ktScreen));

// --- files and wiring -------------------------------------------------------------------------
console.log('Files and wiring');
for (const [name, src] of [
  ['BookmarksCopy.kt', ktCopy],
  ['BookmarksLogic.kt', ktLogic],
  ['BookmarksScreen.kt', ktScreen],
  ['BookmarkSheet.kt', ktSheet],
  ['BookmarksFileHost.kt', ktHost],
  ['BookmarksStore.kt', ktStore],
  ['BookmarksList.kt', ktList],
]) {
  check(`${name}: balanced brackets`, balanced(src));
}
check('the screen is registered at its route', /"\/browser-bookmarks" to ComposeScreen/.test(ktScreens));
check('the screen route exists in the registry', /Destination\("\/browser-bookmarks"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-bookmarks|ui|'));
check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-bookmarks.js'));

console.log('The pure contract is a JUnit test');
const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/browser/bookmarks/BookmarksLogicTest.kt';
check('BookmarksLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
for (const name of ['digitsAreGrouped', 'importLinesMatch', 'listStatesAre', 'moveToTopIsHidden', 'rowAndSheetLabels', 'removeOffersUndo', 'addNoticesCover', 'readFailuresSay', 'aParsedFileIs', 'mergeResultIs', 'undoOfAnImport', 'exportNotices', 'openingAPage', 'browseCounts']) {
  check(`the logic test covers ${name}`, test.includes(name));
}

console.log(failed === 0 ? '\ncompose bookmarks: all checks passed' : `\ncompose bookmarks: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
