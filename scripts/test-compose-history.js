#!/usr/bin/env node
/**
 * Parity between the Compose Browser History screen (ui/screens/browser/history) and the
 * React Native original (app/browser-history.tsx plus the shared parts it reads:
 * constants/copy.ts, components/browser/ClearHistorySheet.tsx, utils/history/store.ts,
 * utils/prefs/browser.ts, components/ui/Screen.tsx and openBrowser.ts).
 *
 * It checks the copy string by string, the chip and clear-range order, the states and the day
 * grouping, the SQL the store runs, the setting keys, the accessibility contract (roles,
 * labels, states, 44 dp targets) and that history has one source: maglev-history.db through
 * HistoryStore, no kv copy of the rows, no hex outside the theme.
 *
 * Compose artifacts may not be installed, so this is a source-level contract: it never
 * renders Compose. The compile and the pure decisions are covered by test-compose-compile.js
 * and the history JVM suite.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/browser/history';
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const NAV = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation';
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

/** Pairs (first, second) from `{ key: 'a', label: 'b' }`-shaped entries. */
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
  const rnScreen = read('app/browser-history.tsx');
  const rnCopy = read('constants/copy.ts');
  const rnClear = read('components/browser/ClearHistorySheet.tsx');
  const rnStore = read('utils/history/store.ts');
  const rnDb = read('utils/history/db.ts');
  const rnPrefs = read('utils/prefs/browser.ts');
  const rnOpen = read('utils/browser/openBrowser.ts');
  const rnNoticeHost = read('components/ui/NoticeHost.tsx');
  const rnSources = [rnScreen, rnCopy, rnClear, rnStore, rnDb, rnPrefs, rnOpen, rnNoticeHost].join('\n');

  const ktCopy = read(`${SCREEN}/HistoryCopy.kt`);
  const ktLogic = read(`${SCREEN}/HistoryLogic.kt`);
  const ktScreen = read(`${SCREEN}/BrowserHistoryScreen.kt`);
  const ktClear = read(`${SCREEN}/ClearHistorySheet.kt`);
  const ktDate = read(`${SCREEN}/HistoryDate.kt`);
  const ktState = read(`${DATA}/HistoryState.kt`);
  const ktStore = read(`${DATA}/HistoryStore.kt`);
  const ktNotice = read(`${KIT}/NoticeHost.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen, ktClear, ktDate, ktState, ktStore, ktNotice].join('\n');

  // --- copy: the same words ----------------------------------------------------------------
  console.log('Copy: the same words, the same order');
  const inventory = [
    // historyCopy
    'History', 'Search history', 'Clear history', 'Jump to a time range',
    'Shows the pages from this day', 'Hides the pages from this day', 'Loading more', 'Retry', 'Remove',
    'Today', 'Yesterday', 'Last 7 days', 'This month', 'Older',
    // empty.browser
    'No history yet', 'Pages you open in the browser show up here.',
    'History is off', 'Turn it on in the browser settings to keep pages you open.',
    'Nothing here', 'No pages from this time. Tap the chip again to see everything.',
    'No matches', 'Try another word or part of an address.',
    "History isn't available", "Maglev couldn't open it. Try again.",
    // notices.browser
    'Removed from history.', "Couldn't remove that page.", "Couldn't bring it back.",
    'History cleared.', "Couldn't clear history.",
    // ClearHistorySheet (range mode)
    'Removes pages you opened in the browser.', 'Last hour', 'All time', 'Clear', 'Cancel',
    // the search field's clear button
    'Clear search',
  ];
  const missingRn = inventory.filter((s) => !rnSources.includes(s));
  const missingKt = inventory.filter((s) => !ktAll.includes(s));
  check(
    `every history string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
    missingRn.length === 0 && missingKt.length === 0,
  );

  // The other direction: every string the copy file defines is a string the RN source has.
  const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const strayConsts = consts.filter(([, value]) => !rnSources.includes(value));
  check(
    `every HistoryCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    strayConsts.length === 0,
  );
  const unusedConsts = consts.filter(([name]) => !new RegExp(`HistoryCopy\\.(?:Sheet\\.)?${name}\\b`).test(ktAll));
  check(
    `every HistoryCopy const is used by the screen${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    unusedConsts.length === 0,
  );

  // The filter chips: RN's object order against the Kotlin enum order and its labels.
  const rnFilter = /ranges: \{ today: '([^']+)', yesterday: '([^']+)', week: '([^']+)', month: '([^']+)', older: '([^']+)' \}/.exec(rnCopy);
  const ktRangeId = /internal enum class RangeId\(val wire: String\) \{([\s\S]*?)\n\}/.exec(ktLogic)[1];
  const ktIds = [...ktRangeId.matchAll(/(\w+)\("(\w+)"\)/g)].map((m) => [m[1], m[2]]);
  const ktRangeFun = block(ktCopy, 'fun range(range: RangeId)', '}');
  const ktLabels = Object.fromEntries([...ktRangeFun.matchAll(/RangeId\.(\w+) -> "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  const rnFilterKeys = ['today', 'yesterday', 'week', 'month', 'older'];
  check(
    `filter chips are the RN ones, in order (${rnFilterKeys.join(', ')})`,
    rnFilter != null &&
      JSON.stringify(ktIds.map(([, wire]) => wire)) === JSON.stringify(rnFilterKeys) &&
      ktIds.every(([name], i) => ktLabels[name] === rnFilter[i + 1]),
    `KT ${JSON.stringify(ktIds.map(([n, w]) => [w, ktLabels[n]]))}`,
  );
  check('the chip list is the enum order', /HISTORY_FILTER_RANGES: List<RangeId> =\s*listOf\(RangeId\.TODAY, RangeId\.YESTERDAY, RangeId\.WEEK, RangeId\.MONTH, RangeId\.OLDER\)/.test(ktLogic));

  // Clear history's ranges: the store's order against the sheet's labels.
  const rnClearRanges = /ranges: \{ hour: '([^']+)', today: '([^']+)', week: '([^']+)', all: '([^']+)' \}/.exec(rnCopy);
  const ktRangeOrder = [.../HISTORY_RANGES: List<HistoryRange> = listOf\(([^)]*)\)/.exec(ktState)[1].matchAll(/HistoryRange\.(\w+)/g)].map((m) => m[1]);
  const ktSheetFun = block(ktCopy, 'fun range(range: HistoryRange)', '}');
  const ktClearLabels = Object.fromEntries([...ktSheetFun.matchAll(/HistoryRange\.(\w+) -> "([^"]+)"/g)].map((m) => [m[1], m[2]]));
  check(
    `clear ranges are the RN ones, in order (${ktRangeOrder.join(', ')})`,
    rnClearRanges != null &&
      JSON.stringify(ktRangeOrder) === JSON.stringify(['HOUR', 'TODAY', 'WEEK', 'ALL']) &&
      ['HOUR', 'TODAY', 'WEEK', 'ALL'].every((name, i) => ktClearLabels[name] === rnClearRanges[i + 1]),
    `KT ${JSON.stringify(ktClearLabels)}`,
  );

  // The count and the two date forms: the RN function, then the Kotlin test's expectations.
  const rnPageCount = /pageCount: \(n: number, atLeast: boolean\) => `([^`]+)`/.exec(rnCopy);
  check('the page count is the RN formula', rnPageCount != null && /\$\{n\}/.test(rnPageCount[1]) && /\$\{atLeast \? '\+' : ''\}/.test(rnPageCount[1]) && /n === 1 && !atLeast \? 'page' : 'pages'/.test(rnPageCount[1]));
  const pageCountArrow = /pageCount: (\(n: number, atLeast: boolean\) => `[^`]+`),/.exec(rnCopy);
  const rnPageCountFn = pageCountArrow
    ? eval(`(${pageCountArrow[1].replace(/n: number/, 'n').replace(/atLeast: boolean/, 'atLeast')})`)
    : () => '';
  // The JVM test pins the Kotlin output; these are the RN outputs it must agree with.
  const logicTest = read('modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/browser/history/HistoryLogicTest.kt');
  const countCases = [[1, false], [2, false], [100, true], [0, false], [1, true]];
  const rnCounts = countCases.map(([n, atLeast]) => rnPageCountFn(n, atLeast));
  check(
    `every page-count case the JVM test pins is the RN one (${rnCounts.join(', ')})`,
    rnCounts.every((s) => logicTest.includes(`"${s}"`)),
    rnCounts.filter((s) => !logicTest.includes(`"${s}"`)).join(', '),
  );
  check(
    'Today and Yesterday keep their name in front of the date',
    /todayDate: \(date: string\) => `Today · \$\{date\}`/.test(rnCopy) &&
      /yesterdayDate: \(date: string\) => `Yesterday · \$\{date\}`/.test(rnCopy) &&
      /HistoryCopy\.todayDate\(date\(day\)\)/.test(ktLogic) &&
      /HistoryCopy\.yesterdayDate\(date\(day\)\)/.test(ktLogic),
  );
  const rnHostRemoved = /historyHostRemoved: \(count: string \| number, host: string \| number\) =>\s*`Removed \$\{toName\(count\)\} \$\{Number\(count\) === 1 \? 'page' : 'pages'\} from \$\{toName\(host\)\}\.`/.test(rnCopy);
  check('the host-removed notice counts pages like the RN one', rnHostRemoved && /\$\{if \(count == 1\) "page" else "pages"\}/.test(ktCopy));

  // --- states: loading, failed, empty, list ---------------------------------------------------
  console.log('States: loading, failed, empty, the grouped list');
  check('Loading is a polite live region in both', /accessibilityLiveRegion="polite"/.test(rnScreen) && /liveRegion = LiveRegionMode\.Polite/.test(ktScreen));
  check('Failed is an error block with Retry', /icon="warning"\s*\n\s*error/.test(rnScreen) && /historyFailed\.title/.test(rnScreen) && /HistoryCopy\.failed\.title/.test(ktScreen) && /HistoryCopy\.retry/.test(ktScreen));
  check(
    'the empty block picks searching, then range, then history off',
    /searching\s*\n\s*\? empty\.browser\.historyNoResults\s*\n\s*: range\s*\n\s*\? empty\.browser\.historyNoneInRange\s*\n\s*: prefs\.saveHistory\s*\n\s*\? empty\.browser\.historyEmpty\s*\n\s*: empty\.browser\.historyOff/.test(rnScreen) &&
      /searching -> HistoryCopy\.noResults\s*range != null -> HistoryCopy\.noneInRange\s*saveHistory -> HistoryCopy\.empty\s*else -> HistoryCopy\.off/.test(ktLogic),
  );
  check('the empty block is the clock icon', /icon="clock"/.test(rnScreen) && /EmptyBlock\(icon = "clock"/.test(ktScreen));
  check('the day grouping is a run of neighbours, newest first', /const day = startOfDay\(entry\.lastVisited\)/.test(rnScreen) && /historyStartOfDay\(entry\.lastVisited, zone\)/.test(ktLogic));
  check('a collapsed day keeps its count and loses its rows', /if \(!collapsed\.has\(day\)\) sec\.data\.push\(entry\)/.test(rnScreen) && /if \(at !in collapsed\) shown \+= entry/.test(ktLogic));
  check('the last day is marked "at least" when more is loading', /if \(more && out\.length > 0\) out\[out\.length - 1\]\.more = true/.test(rnScreen) && /if \(more && out\.isNotEmpty\(\)\) out\[out\.size - 1\] = out\.last\(\)\.copy\(more = true\)/.test(ktLogic));
  check('the header pins while its rows scroll under it', /stickySectionHeadersEnabled/.test(rnScreen) && /stickyHeader\(key = "h:\$\{section\.key\}"\)/.test(ktScreen));
  check('the header is opaque so rows never show through', /backgroundColor: c\.bg/.test(rnScreen) && /\.background\(colors\.bg\)/.test(ktScreen));
  check('paging asks for the next page at the end of the list', /onEndReached=\{\(\) => void loadMore\(\)\}/.test(rnScreen) && /snapshotFlow \{ listState\.layoutInfo\.visibleItemsInfo\.lastOrNull\(\)\?\.index/.test(ktScreen));
  check('a page can only extend the list that loaded it', /paged\.seq !== seq\.current \|\| pagedRef\.current !== paged/.test(rnScreen) && /if \(paged != window\) return@collect/.test(ktScreen));
  check('the next page starts at the last row, ties included', /before: last\.lastVisited/.test(rnScreen) && /history\.listAfter\(query\.ifEmpty \{ null \}, PAGE, lastRow\)/.test(ktScreen) && /\(last_visited < \? OR \(last_visited = \? AND url < \?\)\)/.test(ktState));
  check('a page never repeats a listed url', /const seen = new Set\(rowsRef\.current\.map\(\(x\) => x\.url\)\)/.test(rnScreen) && /historyAppend\(rows, page, window\.window\)/.test(ktScreen) && /val seen = prev\.mapTo\(HashSet\(\)\) \{ it\.url \}/.test(ktState));
  check('the range window is the same rule', /rangeBounds\(range, Date\.now\(\)\)/.test(rnScreen) && /rangeBounds\(range, System\.currentTimeMillis\(\)\)/.test(ktScreen));
  check('the search waits 200 ms in both', /SEARCH_DEBOUNCE_MS = 200/.test(rnScreen) && /HISTORY_SEARCH_DEBOUNCE_MS = 200L/.test(ktState) && /delay\(HISTORY_SEARCH_DEBOUNCE_MS\)/.test(ktScreen));
  check('one page is 100 rows in both', /const PAGE = 100/.test(rnScreen) && /HISTORY_PAGE_SIZE = 100/.test(ktState));
  check('a store write reloads the list', /\[query, range, version, attempt\]/.test(rnScreen) && /LaunchedEffect\(query, range, version, attempt\)/.test(ktScreen) && /history\.version\.collectAsState\(\)/.test(ktScreen));
  check('Undo stays 5 s and an error 3 s', /const UNDO_MS = 5000/.test(rnScreen) && /HISTORY_UNDO_MS = 5000L/.test(ktState) && /durationMs = UNDO_MS/.test(ktScreen) && /durationMs = NOTICE_MS/.test(ktScreen));

  // --- actions ------------------------------------------------------------------------------
  console.log('Actions and sheets');
  check('the row menu has Remove and Remove all from host', /historyCopy\.remove\}/.test(rnScreen) && /historyCopy\.removeHost\(menuFor\?\.host \?\? ''\)/.test(rnScreen) && /HistoryCopy\.remove,/.test(ktScreen) && /HistoryCopy\.removeHost\(menu\?\.host\.orEmpty\(\)\)/.test(ktScreen));
  check('the host row is destructive', /destructive/.test(rnScreen) && /destructive = true/.test(ktScreen));
  check('removals offer Undo with the exact rows', /restorePages\(removed\)/.test(rnScreen) && /history\.restorePages\(removed\)/.test(ktScreen) && /actionLabel = "Undo"/.test(ktScreen));
  check('a failed Undo says so', /historyRestoreFailed/.test(rnScreen) && /HistoryCopy\.restoreFailed/.test(ktScreen));
  check('the menu sheet is titled by the page or its host', /title=\{menuFor \? menuFor\.title \|\| menuFor\.host : historyCopy\.title\}/.test(rnScreen) && /title = menu\?\.let \{ it\.title\.ifEmpty \{ it\.host \} \} \?: HistoryCopy\.title/.test(ktScreen));
  check('the clear sheet is the range mode', /<ClearHistorySheet visible=\{clearOpen\} mode="range"/.test(rnScreen) && /ClearHistorySheet\(\s*visible = clearOpen/.test(ktScreen) && /HISTORY_RANGES\.forEach/.test(ktClear));
  check('clearing also drops the slept tabs', /await clearTabStates\(\)/.test(rnClear) && /TabStates\.clear\(\)/.test(ktClear));
  check('the clear button is disabled until a range is picked', /disabled=\{!chosen \|\| busy\}/.test(rnClear) && /disabled = !chosen \|\| busy/.test(ktClear));
  check('a failed clear shows its banner and Clear becomes Retry', /phase === 'failed' \? copy\.retry : copy\.clear/.test(rnClear) && /if \(phase == ClearPhase\.FAILED\) HistoryCopy\.Sheet\.retry else HistoryCopy\.Sheet\.clear/.test(ktClear) && /Banner\(tone = BannerTone\.Danger, title = HistoryCopy\.clearFailed\)/.test(ktClear));
  check('the clear action is danger', /variant="danger"/.test(rnClear) && /variant = ButtonVariant\.Danger/.test(ktClear));
  check('back falls to Transfers when there is nothing behind', /router\.canGoBack\(\) \? router\.back\(\) : router\.replace\('\/'\)/.test(rnScreen) && /if \(navigation\.canGoBack\(\)\) navigation\.back\(\) else navigation\.replace\(Href\.Path\("\/"\)\)/.test(ktScreen));
  check('opening a page uses the one openBrowser rule', /openBrowser\(router, \{ url \}, 'dismissTo'\)/.test(rnScreen) && /TabId\.BROWSE in visibleTabs\(prefs, assistantEnabled\)/.test(ktScreen) && /navigation\.dismissTo\(Href\.Named\("\/browser", params\)\)/.test(ktScreen));
  check('a fresh open param reaches the mounted browser', /clean\.open = `\$\{Date\.now\(\)\.toString\(36\)\}-\$\{\+\+openCounter\}`/.test(rnOpen) && /openParam\(System\.currentTimeMillis\(\), \+\+openCounter\)/.test(ktScreen));
  check('the notice host draws the message and its action', /actionLabel=\{notice\.actionLabel\}/.test(rnNoticeHost) && /onDismiss=\{notice\.actionLabel \? undefined : dismissNotice\}/.test(rnNoticeHost) && /actionLabel = notice\.actionLabel/.test(ktNotice) && /onDismiss = if \(notice\.actionLabel == null\) state::dismiss else null/.test(ktNotice));

  // --- one data source ----------------------------------------------------------------------
  console.log('One source: the history database');
  check('the database is the one file the RN store and the wipe use', /maglev-history\.db/.test(rnDb) && /HISTORY_DB_NAME = "maglev-history\.db"/.test(ktState) && /Sqlite\.open\(app, HISTORY_DB_NAME\)/.test(ktStore));
  check('the pages table is the same schema', /CREATE TABLE IF NOT EXISTS pages \(/.test(rnStore) && /CREATE TABLE IF NOT EXISTS pages \(/.test(ktState) && /url TEXT PRIMARY KEY/.test(ktState) && /last_visited INTEGER NOT NULL/.test(ktState));
  check('no second history table or store', !/CREATE TABLE IF NOT EXISTS (?!pages)/.test(ktState) && !/CREATE TABLE/.test(ktStore));
  check('the screen keeps no rows of its own: it reads the store', /history: HistoryStore/.test(ktScreen) && !/KvStore|Json\.parse|SQLite/.test(ktScreen));
  check('the host owns one store', /val history: HistoryStore = HistoryStore\.open\(context\)/.test(read(`${DATA}/ComposeData.kt`)) && /ComposeData\.history/.test(read(`${NAV}/ComposeScreens.kt`)));
  check('save history comes from the browser prefs payload', /const KEY = 'maglev\.browser\.prefs\.v1'/.test(rnPrefs) && /BROWSER_PREFS_KEY = "maglev\.browser\.prefs\.v1"/.test(ktState) && /saveHistory: o\.saveHistory !== false/.test(rnPrefs) && /\["saveHistory"\] != false/.test(ktState));
  check('listing filters and orders like the RN SQL', /ORDER BY last_visited DESC, url DESC LIMIT \?/.test(rnStore) && /ORDER BY last_visited DESC, url DESC LIMIT \?/.test(ktState) && /lower\(url\) LIKE \? ESCAPE/.test(ktState) && /lower\(title\) LIKE \? ESCAPE/.test(ktState));
  check('removing is per url and per host', /DELETE FROM pages WHERE \$\{sql\}/.test(rnStore) && /DELETE FROM pages WHERE \$where/.test(ktStore) && /removeWhere\("host = \?", listOf\(hostOf\(host\)\)\)/.test(ktStore));
  check('Undo restores the exact row in one transaction', /INSERT OR REPLACE INTO pages \(url, title, host, first_visited, last_visited, visits\)/.test(rnStore) && /HISTORY_RESTORE_SQL/.test(ktState) && /INSERT OR REPLACE INTO pages \(url, title, host, first_visited, last_visited, visits\)/.test(ktState) && /db\.exec\("BEGIN"\)/.test(ktStore) && /db\.exec\("COMMIT"\)/.test(ktStore));
  check('the clear range is the same DELETE', /DELETE FROM pages WHERE last_visited >= \?/.test(rnStore) && /DELETE FROM pages WHERE last_visited >= \?/.test(ktState));
  check('the retention and cap are the same', /RETENTION_DAYS = 90/.test(rnStore) && /MAX_ROWS = 10_000/.test(rnStore) && /HISTORY_RETENTION_DAYS = 90/.test(ktState) && /HISTORY_MAX_ROWS = 10_000/.test(ktState));
  check('the chunk under SQLite\'s limit is the same', /const CHUNK = 400/.test(rnStore) && /HISTORY_CHUNK = 400/.test(ktState));

  // --- accessibility ------------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and states');
  check('the day header says its name, its count, its state and its hint',
    /accessibilityLabel=\{`\$\{section\.title\}, \$\{count\}`\}/.test(rnScreen) &&
      /accessibilityState=\{\{ expanded: !isCollapsed \}\}/.test(rnScreen) &&
      /accessibilityHint=\{isCollapsed \? historyCopy\.expandHint : historyCopy\.collapseHint\}/.test(rnScreen) &&
      /contentDescription = dayHeaderLabel\(section\.title, section\.count, section\.more\)/.test(ktScreen) &&
      /stateDescription = if \(dayExpanded\(collapsed\)\) "Expanded" else "Collapsed"/.test(ktScreen) &&
      /onClickLabel = if \(collapsed\) HistoryCopy\.expandHint else HistoryCopy\.collapseHint/.test(ktScreen));
  check('the day header is a 44 dp target', /minHeight: touch\.min/.test(rnScreen) && /heightIn\(min = MaglevTouch\.min\)/.test(ktScreen));
  check('a row speaks its title (or host), host and time',
    /accessibilityLabel=\{`\$\{item\.title \|\| item\.host\}, \$\{item\.host\}, \$\{timeLabel\(item\.lastVisited\)\}`\}/.test(rnScreen) &&
      /contentDescription = rowLabel\(entry, time\)/.test(ktScreen) &&
      /"\$\{entry\.title\.ifEmpty \{ entry\.host \}\}, \$\{entry\.host\}, \$time"/.test(ktLogic));
  check('a row is a 56 dp target', /minHeight: 56/.test(rnScreen) && /heightIn\(min = 56\.dp\)/.test(ktScreen));
  check('the more button names the page it belongs to', /accessibilityLabel=\{historyCopy\.rowMenuLabel\(item\.title \|\| item\.host\)\}/.test(rnScreen) && /IconButton\("more", HistoryCopy\.rowMenuLabel\(entry\.title\.ifEmpty \{ entry\.host \}\), onPress = onMenu\)/.test(ktScreen));
  check('the chips are one labelled radio group', /accessibilityRole="radiogroup"/.test(rnScreen) && /accessibilityLabel=\{historyCopy\.rangesLabel\}/.test(rnScreen) && /selectableGroup\(\)/.test(ktScreen) && /contentDescription = HistoryCopy\.rangesLabel/.test(ktScreen) && /role = ChipRole\.Radio/.test(ktScreen));
  check('a chip is a 44 dp target', /heightIn\(min = MaglevTouch\.min\)/.test(read(`${KIT}/Chip.kt`)));
  check('the trash is disabled until the list is ready', /disabled=\{status !== 'ready'\}/.test(rnScreen) && /canClear = status == HistoryStatus\.READY/.test(ktScreen) && /disabled = !canClear/.test(ktScreen));
  const icon = read(`${KIT}/Button.kt`);
  check('an icon button is a 44 dp target', /size\(MaglevTouch\.min, MaglevTouch\.min\)/.test(icon));
  check('the search field is labelled and its clear button too', /accessibilityLabel=\{historyCopy\.searchLabel\}/.test(rnScreen) && /clearLabel="Clear search"/.test(rnScreen) && /accessibilityLabel = HistoryCopy\.searchLabel/.test(ktScreen) && /clearLabel = HistoryCopy\.searchClearLabel/.test(ktScreen));
  check('a control that sets its own label hides its text', /Modifier\.a11yHidden\(\)/.test(read(`${KIT}/Chip.kt`)) && /contentDescription = rowLabel/.test(ktScreen));

  // --- theme only ---------------------------------------------------------------------------
  console.log('Theme only');
  const code = strip(ktAll);
  check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(code));
  check('no raw Color literal', !/Color\(0x/.test(code));
  check('the date and time come from the device language', /getBestDateTimePattern/.test(ktDate) && /Locale\.getDefault\(\)/.test(ktDate));

  // --- files and wiring ---------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['HistoryCopy.kt', ktCopy], ['HistoryLogic.kt', ktLogic], ['BrowserHistoryScreen.kt', ktScreen],
    ['ClearHistorySheet.kt', ktClear], ['HistoryDate.kt', ktDate], ['HistoryState.kt', ktState],
    ['HistoryStore.kt', ktStore], ['NoticeHost.kt', ktNotice],
  ]) check(`${name}: balanced brackets`, balanced(src));
  check('the screen is registered at its route', /"\/browser-history" to ComposeScreen/.test(read(`${NAV}/ComposeScreens.kt`)));
  check('the screen route exists in the registry', /Destination\("\/browser-history"/.test(read(`${NAV}/RouteRegistry.kt`)));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-history|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-history.js'));
  check('the JVM suite runs in npm test', read('package.json').includes('node scripts/test-compose-history-jvm.js'));
  check('the compile check exists', fs.existsSync(path.join(ROOT, 'scripts/test-compose-compile.js')));

  console.log('The pure contract is a JUnit test');
  const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/browser/history/HistoryLogicTest.kt';
  const dataTestFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/HistoryStateTest.kt';
  const storeTestFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/HistoryStoreTest.kt';
  check('HistoryLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
  check('HistoryStateTest.kt exists', fs.existsSync(path.join(ROOT, dataTestFile)));
  check('HistoryStoreTest.kt exists', fs.existsSync(path.join(ROOT, storeTestFile)));
  const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
  for (const name of ['rangeBounds', 'today, yesterday', 'group newest first', 'at least', 'empty block', 'page count', 'open value', 'row speaks']) {
    check(`the logic test covers ${name}`, test.includes(name));
  }
  const dataTest = fs.existsSync(path.join(ROOT, dataTestFile)) ? read(dataTestFile) : '';
  for (const name of ['parsed like the TS store', 'list SQL', 'next page', 'clear ranges', 'daylight-saving', 'retention and the cap', 'save history']) {
    check(`the data test covers ${name}`, dataTest.includes(name));
  }
  const storeTest = fs.existsSync(path.join(ROOT, storeTestFile)) ? read(storeTestFile) : '';
  for (const name of ['creates the pages schema once', 'chunks', 'normalises', 'one transaction', 'rolls back', 'does not bump']) {
    check(`the store test covers ${name}`, storeTest.includes(name));
  }

  console.log(failed === 0 ? '\ncompose history: all checks passed' : `\ncompose history: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
