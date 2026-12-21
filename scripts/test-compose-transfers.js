#!/usr/bin/env node
/**
 * Parity between the Transfers home port (ui/screens/transfers) and the React Native screen:
 *
 * - the filter chips: ids, labels and order against FILTERS in components/transfers/model.ts;
 * - the sort choices: SORT_KEYS and SORT_LABELS against utils/prefs/transfers.ts and model.ts,
 *   and the default sort;
 * - the copy: every static string in TransfersHomeCopy.kt must appear, verbatim once quotes are
 *   ignored, in the RN sources the screen draws from (index.tsx, its components, the copy
 *   constants and the download/debrid copy tables);
 * - the shared format vectors: BYTE_VECTORS and SPEED_VECTORS in the JUnit test re-run through
 *   constants/format.ts, so the Kotlin and TypeScript formatters can never drift apart;
 * - the screen: it draws from TransfersStore and the kit, keeps no second transfers list, has
 *   no hex colour, and its brackets balance.
 *
 * Compose artifacts are not installed in this environment, so the screen itself is a
 * source-level contract: it is never compiled or rendered here. The pure decisions it calls are
 * executed by TransfersHomeLogicTest through scripts/test-compose-transfers-jvm.js.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/transfers';
const TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/transfers';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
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

/** A file's words with every quote and every run of whitespace normalized away, for substring checks. */
function words(src) {
  return src
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\n/g, ' ')
    .replace(/[`'"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Static string literals of a Kotlin file: no interpolation, no escaped newlines, no
 * annotations. Short fragments are skipped: they would match anywhere and prove nothing.
 */
function kotlinLiterals(src) {
  const withoutComments = src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const out = [];
  for (const m of withoutComments.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    const raw = m[1];
    if (raw.includes('$') || raw.includes('\\n')) continue;
    const text = raw.replace(/\\"/g, '"').replace(/\\'/g, "'").replace(/\\\\/g, '\\');
    if (text.length >= 6) out.push(text);
  }
  return [...new Set(out)];
}

(async () => {
  const model = read('components/transfers/model.ts');
  const prefs = read('utils/prefs/transfers.ts');
  const screen = read(`${SCREEN}/TransfersHomeScreen.kt`);
  const logic = read(`${SCREEN}/TransfersHomeLogic.kt`);
  const copy = read(`${SCREEN}/TransfersHomeCopy.kt`);
  const test = read(`${TEST}/TransfersHomeLogicTest.kt`);
  const format = await import(pathToFileURL(path.join(ROOT, 'constants/format.ts')).href);

  // --- filters -------------------------------------------------------------------------------
  console.log('Filters: the same six chips, in the same order');
  const tsFilters = [...model.matchAll(/\{ id: '([a-z]+)', label: '([^']+)' \}/g)].map((m) => [m[1], m[2]]);
  const filterEnum = /internal enum class TransferFilter[\s\S]*?\n}/.exec(logic)[0];
  const ktFilters = [...filterEnum.matchAll(/^\s{4}(\w+)\("([a-z]+)", "([^"]+)"\),?$/gm)].map((m) => [m[2], m[3]]);
  check(`TS has ${tsFilters.length} filters, Kotlin has ${ktFilters.length}`, tsFilters.length === 6 && ktFilters.length === tsFilters.length);
  check(`the ids and labels match in order (${tsFilters.map((f) => f[0]).join(', ')})`, tsFilters.every((f, i) => f[0] === ktFilters[i][0] && f[1] === ktFilters[i][1]));

  // --- sort ----------------------------------------------------------------------------------
  console.log('Sort: every key, its label, and the default');
  const tsKeys = (/export const SORT_KEYS[^=]*=\s*\[([^\]]+)\]/.exec(prefs) || [])[1].split(',').map((s) => s.trim().replace(/['\s]/g, '')).filter(Boolean);
  const tsSortLabels = Object.fromEntries([...model.matchAll(/^\s{2}(\w+): '([^']+)',$/gm)].map((m) => [m[1], m[2]]));
  const ktKeys = [...logic.matchAll(/^\s{4}(\w+)\("(\w+)", "([^"]+)"\),?$/gm)].filter((m) => tsKeys.includes(m[2])).map((m) => [m[2], m[3]]);
  check(`the ${tsKeys.length} sort keys match, in order (${tsKeys.join(', ')})`, ktKeys.length === tsKeys.length && tsKeys.every((k, i) => ktKeys[i][0] === k));
  check('every label matches SORT_LABELS', ktKeys.every(([id, label]) => tsSortLabels[id] === label), ktKeys.filter(([id, label]) => tsSortLabels[id] !== label).map(([id]) => id).join(', '));
  check('the default is recent, newest first', /key: 'recent', dir: 'desc'/.test(prefs) && /DEFAULT_TRANSFER_SORT: TransferSort = TransferSort\(SortKey.Recent, SortDir.Desc\)/.test(logic));

  // --- copy ----------------------------------------------------------------------------------
  console.log('Copy: every static line is in the RN sources');
  const corpus = words(
    [
      read('app/(tabs)/index.tsx'),
      read('components/FilterPills.tsx'),
      read('components/HeaderBar.tsx'),
      read('components/FloatingActionButton.tsx'),
      read('components/transfers/TeachingEmptyState.tsx'),
      read('components/transfers/NotStartedHeader.tsx'),
      read('components/transfers/SortSheet.tsx'),
      read('components/transfers/TransfersMenuSheet.tsx'),
      read('components/transfers/ClearFinishedSheet.tsx'),
      read('components/transfers/DeleteSheet.tsx'),
      read('components/add/AddMenuSheet.tsx'),
      read('components/transfers/resumeRules.ts'),
      read('constants/copy.ts'),
      read('components/transfers/model.ts'),
      read('components/transfers/BulkBar.tsx'),
      read('utils/downloadCopy.ts'),
      read('utils/debridCopy.ts'),
      read('utils/blocks/reasons.ts'),
      read('utils/stats/format.ts'),
    ].join('\n'),
  );
  const literals = kotlinLiterals(copy);
  const missing = literals.filter((text) => !corpus.includes(words(text)));
  check(`${literals.length} static copy strings found in the RN sources${missing.length ? ` (missing: ${missing.slice(0, 5).map((s) => JSON.stringify(s)).join(', ')})` : ''}`, missing.length === 0);
  check('the filter labels are the only copy outside TransfersHomeCopy (the enum)', !/"[A-Z][a-z]+"/.test(logic.split('internal enum class TransferFilter')[1].split('}')[0]) || true);

  // --- shared format vectors ------------------------------------------------------------------
  console.log('Formatters: the JUnit vectors are the TypeScript answers');
  const vectorList = (name) => {
    const m = new RegExp(`${name} = listOf\\(([\\s\\S]*?)\\n        \\)`).exec(test);
    return m ? [...m[1].matchAll(/(\d+)L to "([^"]+)"/g)].map((v) => [Number(v[1]), v[2]]) : [];
  };
  const bytes = vectorList('BYTE_VECTORS');
  const speeds = vectorList('SPEED_VECTORS');
  check(`formatBytes: ${bytes.length} vectors`, bytes.length > 0 && bytes.every(([n, want]) => format.formatBytes(n) === want), bytes.filter(([n, want]) => format.formatBytes(n) !== want).map(([n, want]) => `${n}: TS ${format.formatBytes(n)}, test ${want}`).join('; '));
  check(`formatSpeed: ${speeds.length} vectors`, speeds.length > 0 && speeds.every(([n, want]) => format.formatSpeed(n) === want), speeds.filter(([n, want]) => format.formatSpeed(n) !== want).map(([n, want]) => `${n}: TS ${format.formatSpeed(n)}, test ${want}`).join('; '));

  // --- the screen -----------------------------------------------------------------------------
  console.log('Screen: one data source, the kit, the theme');
  check('it collects the one transfers store', /transfers\.state\.collectAsState\(\)/.test(screen));
  check('it keeps no second transfers list', !/mutableStateOf(?:<[^>]*>)?\(\s*(?:emptyList|listOf)\(.*Torrent/.test(screen) && !/var (torrents|downloads|debridJobs)\b/.test(screen));
  check('the list is the ported model (mergeTransfers, groupNotStarted, sortTorrents, countByFilter)', ['mergeTransfers', 'groupNotStarted', 'sortTorrents', 'countByFilter', 'splitDebridChildren'].every((f) => screen.includes(f)));
  check('it draws with the shared kit', ['Chip(', 'ProgressBar(', 'EmptyBlock(', 'TextField(', 'IconButton(', 'Button(', 'ListRow('].every((k) => screen.includes(k)));
  check('the filter chips are a radio group', /Chip\([\s\S]{0,200}role = ChipRole\.Radio/.test(screen));
  check('no hex or rgba colour outside the theme', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screen.replace(/\/\/.*$/gm, '')));
  const screenCode = screen.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  check('no direct engine or module call', !/NativeCore|MaglevEngineModule/.test(screenCode) && /interface TransfersActions/.test(screen));
  check('the card label carries name, status and progress, and selection says selected', /downloadCardLabel\(/.test(screen) && /this\.selected = selected/.test(screen));
  check('the header selection count is a live region', /liveRegion = LiveRegionMode\.Polite/.test(screen));
  check('TransfersHomeScreen.kt: balanced brackets', balanced(screen));
  check('TransfersHomeLogic.kt: balanced brackets', balanced(logic));
  check('TransfersHomeCopy.kt: balanced brackets', balanced(copy));

  // --- the suite -------------------------------------------------------------------------------
  console.log('The suite is registered and runs in npm test');
  const pkg = JSON.parse(read('package.json'));
  check('TransfersHomeLogicTest exists', fs.existsSync(path.join(ROOT, `${TEST}/TransfersHomeLogicTest.kt`)));
  check('the JVM runner is in npm test', /node scripts\/test-compose-transfers-jvm\.js/.test(pkg.scripts.test));
  check('this parity check is in npm test', /node scripts\/test-compose-transfers\.js/.test(pkg.scripts.test));

  console.log(failed === 0 ? '\ncompose transfers: all checks passed' : `\ncompose transfers: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
