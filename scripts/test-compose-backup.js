#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Backup screen (ui/screens/settings/backup) and the
 * React Native original (app/settings/backup.tsx plus the shared parts it reads:
 * constants/copy.ts backupCopy, utils/backup/format.ts, statsOption.ts, io.ts,
 * utils/feeds.ts relativeTime, utils/debridCopy.ts and sortFolders.ts).
 *
 * It checks the copy string by string in both directions, the part order and labels, the kv
 * keys, the screen's four states, the done lines' order, the relative-time thresholds, the
 * accessibility contract (labelled switches, dismissable banners, full-width buttons, no small
 * target of its own) and that the screen has no backup key, no kv access, no JSON parsing and
 * no hex of its own.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by BackupLogicTest and
 * BackupPrefsStateTest under JUnit (scripts/test-compose-settings-jvm.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/backup';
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

/** The text of one bracketed block, from a marker to the first matching close at line start. */
function block(src, start, end) {
  const a = src.indexOf(start);
  if (a < 0) return '';
  const b = src.indexOf(end, a + start.length);
  return b < 0 ? '' : src.slice(a, b + end.length);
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

function unescape(s) {
  return s.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|.)/g, (_, e) => {
    if (e.startsWith('u{')) return String.fromCodePoint(parseInt(e.slice(2, -1), 16));
    if (e.startsWith('u') && e.length === 5) return String.fromCharCode(parseInt(e.slice(1), 16));
    return ({ n: '\n', t: '\t', "'": "'", '"': '"', '\\': '\\', '`': '`' })[e] ?? e;
  });
}

/** The text of a JS string or template, split at its interpolations, escapes unescaped. Reads quotes in order, so an apostrophe inside "..." is not a string start. */
function jsStrings(src) {
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
      continue;
    }
    if (c !== '"' && c !== "'" && c !== '`') continue;
    let raw = '';
    let j = i + 1;
    for (; j < src.length && src[j] !== c; j++) {
      if (src[j] === '\\') {
        raw += src[j] + (src[j + 1] ?? '');
        j++;
      } else {
        raw += src[j];
      }
    }
    if (c === '`') {
      for (const piece of raw.split(/\$\{[^}]*\}/)) if (piece) out.push(unescape(piece));
    } else {
      out.push(unescape(raw));
    }
    i = j;
  }
  // Code inside a copy function (the replacement template of exportDoneName) is not copy.
  return out.filter((s) => s && !/^\$\d/.test(s));
}

/** Each call of [name] in [src], from the name to its matching close paren (strings respected). */
function calls(src, name) {
  const out = [];
  const re = new RegExp(`(?<![A-Za-z])${name}\\(`, 'g');
  let m;
  while ((m = re.exec(src))) {
    let depth = 0;
    let j = m.index + name.length;
    let inStr = false;
    for (; j < src.length; j++) {
      const c = src[j];
      if (inStr) {
        if (c === '\\') j++;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '(') depth++;
      else if (c === ')' && --depth === 0) break;
    }
    out.push(src.slice(m.index, j + 1));
    re.lastIndex = j;
  }
  return out;
}

/** The text of a Kotlin string, split at its templates ($name or ${...}). */
function ktStrings(src) {
  const out = [];
  for (const m of src.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
    const raw = m[1];
    if (/^\$\d/.test(raw)) continue; // a regex replacement, not copy
    for (const piece of raw.split(/\$\{[^}]*\}|\$\w+/)) if (piece) out.push(unescape(piece));
  }
  return out;
}

const unique = (list) => [...new Set(list)];

(async () => {
  const rnScreen = read('app/settings/backup.tsx');
  const rnCopyFile = read('constants/copy.ts');
  const rnCopy = block(rnCopyFile, 'export const backupCopy = {', '} as const;');
  const rnFormat = read('utils/backup/format.ts');
  const rnStats = read('utils/backup/statsOption.ts');
  const rnIo = read('utils/backup/io.ts');
  const rnFeeds = read('utils/feeds.ts');
  const rnDebrid = read('utils/debridCopy.ts');
  const rnSort = read('modules/maglev-engine/src/sortFolders.ts');

  const ktCopy = read(`${SCREEN}/BackupCopy.kt`);
  const ktLogic = read(`${SCREEN}/BackupLogic.kt`);
  const ktHost = read(`${SCREEN}/BackupHost.kt`);
  const ktScreen = read(`${SCREEN}/BackupScreen.kt`);
  const ktPrefs = read(`${DATA}/BackupPrefsState.kt`);
  const ktComposeData = read(`${DATA}/ComposeData.kt`);
  const ktAll = [ktCopy, ktLogic, ktHost, ktScreen, ktPrefs].join('\n');

  // --- copy: both directions -------------------------------------------------------------
  console.log('Copy: the same words, the same order');
  const rnPieces = unique(jsStrings(rnCopy));
  const ktPieces = unique(ktStrings(ktCopy));
  const rnElsewhere = unique(jsStrings([rnFormat, rnScreen, rnFeeds, rnDebrid, rnSort].join('\n')));
  const rnAllPieces = new Set([...rnPieces, ...rnElsewhere]);
  const rnRawText = [rnCopy, rnFormat, rnScreen, rnFeeds, rnDebrid, rnSort].join('\n');
  const ktSet = new Set(ktPieces);
  const missing = rnPieces.filter((s) => !ktSet.has(s));
  check(`every backupCopy string is in BackupCopy.kt (${rnPieces.length})`, missing.length === 0, missing.join(' | '));
  // Words only: a regex fragment or a zero-width break is code, not copy.
  const extra = ktPieces.filter((s) => /[A-Za-z]/.test(s) && !rnAllPieces.has(s) && !rnRawText.includes(s));
  check(`BackupCopy.kt invents nothing (${ktPieces.length})`, extra.length === 0, extra.join(' | '));
  check('the screen\'s one literal stays Cancel', /label="Cancel"/.test(rnScreen) && /const val cancel = "Cancel"/.test(ktCopy));

  const rnPartLabels = [...block(rnCopy, 'parts: {', '}').matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]]);
  const ktPartConsts = Object.fromEntries([...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const ktPartLabels = [...ktLogic.matchAll(/(SETTINGS|SEARCH|FEEDS|SCHEDULE|ASSISTANT|TORRENTS|DOWNLOADS)\("(\w+)", BackupCopy\.Parts\.(\w+)/g)].map((m) => [m[2], ktPartConsts[m[3]]]);
  check(
    `the seven part labels are the RN ones (${rnPartLabels.map((p) => p[1]).join(', ')})`,
    ktPartLabels.length === 7 && ktPartLabels.every((m, i) => rnPartLabels[i][0] === m[0] && rnPartLabels[i][1] === m[1]),
    `RN ${JSON.stringify(rnPartLabels)} KT ${JSON.stringify(ktPartLabels)}`,
  );

  // --- parts: the same order ---------------------------------------------------------------
  console.log('Parts: the same list, in the file order');
  const rnParts = [...block(rnFormat, 'export const BACKUP_PARTS', '];').matchAll(/'(\w+)'/g)].map((m) => m[1]);
  const ktParts = [...block(ktLogic, 'enum class BackupPart(', ';').matchAll(/^\s{4}([A-Z]+)\("([a-z]+)"/gm)].map((m) => m[2]).filter((w) => w !== 'stats');
  check(`BACKUP_PARTS is the same list (${rnParts.join(', ')})`, JSON.stringify(rnParts) === JSON.stringify(ktParts), `KT ${ktParts.join(', ')}`);

  // --- keys ---------------------------------------------------------------------------------
  console.log('Keys: the same kv names, no second list');
  const rnPrefKeys = [...block(rnFormat, 'export const PREF_KEYS = {', '} as const;').matchAll(/(\w+): '([^']+)'/g)].map((m) => m[2]);
  const ktPrefKeys = [...block(ktLogic, 'internal object BackupPrefKeys {', '}').matchAll(/(\w+) = "([^"]+)"/g)].map((m) => m[2]);
  check(
    `every pref key the screen reads is the RN one (${ktPrefKeys.length})`,
    ktPrefKeys.length > 0 && ktPrefKeys.every((k) => rnPrefKeys.includes(k)),
    ktPrefKeys.filter((k) => !rnPrefKeys.includes(k)).join(', '),
  );
  const includeKey = /INCLUDE_STATS_KEY = "([^"]+)"/.exec(ktPrefs)?.[1];
  const lastKey = /LAST_BACKUP_KEY = "([^"]+)"/.exec(ktPrefs)?.[1];
  const rnIncludeKey = /const INCLUDE_STATS_KEY = '([^']+)'/.exec(rnStats)?.[1];
  const rnLastKey = /const LAST_BACKUP_KEY = '([^']+)'/.exec(rnIo)?.[1];
  check(`Include stats keeps its key (${rnIncludeKey})`, includeKey === rnIncludeKey);
  check(`Last backup keeps its key (${rnLastKey})`, lastKey === rnLastKey);
  check('the screen has no backup key of its own', !/maglev\.backup\./.test(ktScreen));

  // --- states ------------------------------------------------------------------------------
  console.log('States: the same four steps');
  const rnStates = unique([...rnScreen.matchAll(/kind: '(\w+)'/g)].map((m) => m[1]));
  const ktStates = [...block(ktScreen, 'private sealed interface BackupStep', '}').matchAll(/(?:data object|data class) (\w+)/g)].map((m) => m[1].toLowerCase());
  check(`idle, busy, preview and done (${rnStates.join(', ')})`, JSON.stringify(rnStates) === JSON.stringify(ktStates), `KT ${ktStates.join(', ')}`);

  // --- done lines: the same fields, in the same order ------------------------------------------
  console.log('Done lines: the same result fields, in order');
  const fieldOrder = (src) => [...src.matchAll(/r\.(downloadsQueued|downloadsExpired|defaultFolderCount|resetSortFolders|debridSignIn|torrents|downloads|addedTorrent)/g)].map((m) => m[1]);
  const rnDoneBody = rnScreen.slice(rnScreen.indexOf('function Done('));
  const ktDoneBody = ktLogic.slice(ktLogic.indexOf('internal fun doneLines('), ktLogic.indexOf('internal fun debridName('));
  const order = (list) => list.filter((v, i) => list.indexOf(v) === i && v !== 'addedTorrent');
  check(
    `torrents, downloads, queued, expired, sign-in, folder, sort folders (${order(fieldOrder(rnDoneBody)).join(' → ')})`,
    JSON.stringify(order(fieldOrder(rnDoneBody))) === JSON.stringify(order(fieldOrder(ktDoneBody))),
    `KT ${order(fieldOrder(ktDoneBody)).join(' → ')}`,
  );

  // --- relative time thresholds --------------------------------------------------------------
  const rnRelative = block(rnFeeds, 'export function relativeTime', '\n}');
  const ktRelative = block(ktLogic, 'internal fun relativeTime', '\n}');
  const thresholds = (src) => [...src.matchAll(/<\s*(\d+)/g)].map((m) => Number(m[1]));
  check(
    `relative time keeps the RN thresholds (${thresholds(rnRelative).join(', ')})`,
    JSON.stringify(thresholds(rnRelative)) === JSON.stringify(thresholds(ktRelative)),
    `KT ${thresholds(ktRelative).join(', ')}`,
  );

  // --- accessibility -----------------------------------------------------------------------
  console.log('Accessibility: labels, live regions, targets');
  const rnToggles = [...rnScreen.matchAll(/<Toggle\b[\s\S]*?\/>/g)].map((m) => m[0]);
  const ktToggles = calls(ktScreen, 'Toggle');
  check(
    `every switch is labelled, as in RN (${rnToggles.length})`,
    rnToggles.length === 3 && rnToggles.every((t) => /accessibilityLabel=/.test(t)) && ktToggles.length === 3 && ktToggles.every((t) => /accessibilityLabel =/.test(t)),
    `RN ${rnToggles.length} KT ${ktToggles.length}`,
  );
  check(
    'the two action rows keep a press handler, disabled while busy',
    (rnScreen.match(/onPress=\{step\.kind === 'busy' \? undefined :/g) || []).length === 2 &&
      (ktScreen.match(/onPress = if \(busy\) null else /g) || []).length === 2,
  );
  check('the notice is dismissable and the confirm is a warning banner', /onDismiss=\{\(\) => setMessage\(null\)\}/.test(rnScreen) && /onDismiss = \{ notice = null \}/.test(ktScreen) && /tone="warning"/.test(rnScreen) && /tone = BannerTone\.Warning/.test(ktScreen));
  check('the done banner is the success tone', /<Banner tone="success" title=\{copy\.doneTitle\} \/>/.test(rnScreen) && /Banner\(title = BackupCopy\.doneTitle, tone = BannerTone\.Success\)/.test(ktScreen));
  const ktButtons = calls(ktScreen, 'Button');
  check(
    `every button fills the page width, as the RN column stretches them (${ktButtons.length})`,
    ktButtons.length === 5 && ktButtons.every((b) => /fullWidth = true/.test(b)),
    `${ktButtons.filter((b) => !/fullWidth = true/.test(b)).length} without`,
  );
  check('every control is a kit one: the screen draws no target smaller than 44 dp', !/\.(size|height|width)\(\s*\d/.test(ktScreen) && /ListRow\(|Toggle\(|Button\(|Banner\(/.test(ktScreen));
  check('the restore button is disabled only when nothing is ticked', /disabled = st\.parts\.isEmpty\(\) && !st\.stats/.test(ktScreen));
  check('the confirming restore is the danger variant', /if \(st\.confirming\) ButtonVariant\.Danger else ButtonVariant\.Primary/.test(ktScreen));
  check(
    'every row is a focus anchor, as RN ListRow wraps itself',
    calls(ktScreen, 'ListRow').length > 0 && calls(ktScreen, 'FocusAnchor').length === calls(ktScreen, 'ListRow').length,
  );

  // --- one source, no second stack ------------------------------------------------------------
  console.log('One source of truth');
  check('BackupPrefsStore is opened once, in ComposeData', /val backupPrefs: BackupPrefsStore = BackupPrefsStore\.open\(context\)/.test(ktComposeData) && /val backupPrefs: BackupPrefsStore\?/.test(ktComposeData));
  check('the two keys are named in BackupPrefsState.kt only', !/maglev\.backup\./.test(ktLogic + ktScreen + ktHost));
  check('the screen never touches kv', !/KvStore/.test(ktScreen));
  check('the screen never parses or writes JSON', !/Json\.|JSONObject|JSONArray/.test(ktScreen));
  check('the host owns the file and restore work', ['export\\(includeStats', 'pick\\(\\)', 'restore\\(backup', 'startAdded\\(result'].every((m) => new RegExp(m).test(ktHost)));
  check('no file, picker or engine call in the screen', !/DocumentPicker|Directory|File\(|maglevEngine|EngineHost/.test(ktScreen));
  check('the preview reads the file through the one model', /previewCounts\(st\.backup\)/.test(ktScreen) && /availableParts\(st\.backup\)/.test(ktScreen) && /hasStats\(st\.backup\)/.test(ktScreen));
  // Icons and routes are lowercase ids; copy is a sentence, so it always has a capital, a space or punctuation.
  const screenStrings = [...ktScreen.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]).filter((s) => !/^[a-z0-9/-]+$/.test(s));
  check('the screen names no copy of its own: every word comes from BackupCopy', screenStrings.length === 0, screenStrings.join(' | '));

  // --- theme only ----------------------------------------------------------------------------
  console.log('Theme only');
  check('no hex or rgba in the new Kotlin', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(ktAll)));
  check('no raw Color literal', !/Color\(0x/.test(strip(ktAll)));

  // --- files and wiring ----------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['BackupCopy.kt', ktCopy],
    ['BackupLogic.kt', ktLogic],
    ['BackupHost.kt', ktHost],
    ['BackupScreen.kt', ktScreen],
    ['BackupPrefsState.kt', ktPrefs],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the JVM suite compiles the backup pure files', /backup\/BackupLogic\.kt/.test(read('scripts/test-compose-settings-jvm.js')) && /data\/BackupPrefsState\.kt/.test(read('scripts/test-compose-settings-jvm.js')));
  check('the JVM suite runs the backup tests', /backup\/BackupLogicTest\.kt/.test(read('scripts/test-compose-settings-jvm.js')) && /BackupPrefsStateTest\.kt/.test(read('scripts/test-compose-settings-jvm.js')));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-backup|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-backup.js'));
  // The route stays on the RN screen until a Kotlin BackupHost exists (the stack is still TypeScript).
  if (!/"\/settings\/backup" to ComposeScreen/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt'))) {
    console.log('  note the /settings/backup route is still served by the RN screen: no Kotlin BackupHost yet');
  }

  console.log(failed === 0 ? '\ncompose backup parity: every check passed' : `\ncompose backup parity: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
