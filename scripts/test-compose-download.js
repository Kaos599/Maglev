#!/usr/bin/env node
/**
 * Parity between the Compose download page (ui/screens/download) and the React Native original
 * (app/download/[id].tsx plus the shared sources it reads: utils/downloadCopy.ts,
 * utils/blocks/reasons.ts, components/transfers/relink.ts, constants/copy.ts,
 * components/detail/*, components/transfers/*, utils/speedLimits.ts, constants/format.ts).
 *
 * It checks the copy string by string, the section order, the reason and action tables, the
 * snapshot fields the data layer reads, the accessibility contract and that the page has one
 * source (ComposeData, with EngineHost only in the actions file).
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by DownloadLogicTest
 * through scripts/test-compose-download-jvm.js.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/download';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/download';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

/** The text between [start] and the first [end] after it ('' when either is absent). */
function block(src, start, end) {
  const a = src.indexOf(start);
  if (a < 0) return '';
  const b = src.indexOf(end, a + start.length);
  return b < 0 ? '' : src.slice(a, b + end.length);
}

/** Everything between a marker and the matching closing character, counting it. */
function braced(src, start, open = '{', close = '}') {
  const a = src.indexOf(start);
  if (a < 0) return '';
  let depth = 0;
  for (let i = a + start.length - 1; i < src.length; i++) {
    if (src[i] === open) depth++;
    else if (src[i] === close) {
      depth--;
      if (depth === 0) return src.slice(a, i + 1);
    }
  }
  return '';
}

/** A Kotlin data class body, from its header to the closing parenthesis. */
function dataClass(src, name) {
  return braced(src, `internal data class ${name}(`, '(', ')');
}

/** Kotlin string literals in [src], unescaped. */
function kotlinStrings(src) {
  const out = [];
  for (const m of src.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    if (m[1].length > 0) out.push(m[1].replace(/\\"/g, '"').replace(/\\n/g, '\n'));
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

/** A Kotlin string with `$name` / `${...}` turned into a wildcard, as a regex source. */
function templateRegex(literal) {
  const parts = literal.split(/\$\{[^}]*\}|\$[A-Za-z_]\w*/g).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return parts.join('[\\s\\S]*?');
}

(async () => {
  const rnScreen = read('app/download/[id].tsx');
  const rnCopy = read('utils/downloadCopy.ts');
  const rnReasons = read('utils/blocks/reasons.ts');
  const rnRelink = read('components/transfers/relink.ts');
  const rnConstants = read('constants/copy.ts');
  const rnSpeedLimits = read('utils/speedLimits.ts');
  const rnFormat = read('constants/format.ts');
  const rnRates = read('utils/rates.ts');
  const rnStats = read('utils/stats/format.ts');
  const rnExisting = read('components/detail/existingFiles.ts');
  const rnProgressCard = read('components/detail/ProgressCard.tsx');
  const rnInfoRow = read('components/detail/InfoRow.tsx');
  const rnCompact = read('components/detail/CompactLine.tsx');
  const rnDownloadStats = read('components/transfers/DownloadStats.tsx');
  const rnWhyHeld = read('components/transfers/WhyHeld.tsx');
  const rnWhyStuck = read('components/detail/WhyStuck.tsx');
  const rnMoreSheet = read('components/detail/DownloadMoreSheet.tsx');
  const rnSpeedSheet = read('components/detail/SpeedLimitSheet.tsx');
  const rnLinkFields = read('components/transfers/LinkFields.tsx');
  const rnScreenShell = read('components/ui/Screen.tsx');
  const rnSources = [
    rnScreen, rnCopy, rnReasons, rnRelink, rnConstants, rnSpeedLimits, rnFormat, rnRates, rnStats,
    rnExisting, rnProgressCard, rnInfoRow, rnCompact, rnDownloadStats, rnWhyHeld, rnWhyStuck,
    rnMoreSheet, rnSpeedSheet, rnLinkFields, rnScreenShell,
  ].join('\n');

  const ktCopy = read(`${SCREEN}/DownloadCopy.kt`);
  const ktLogic = read(`${SCREEN}/DownloadLogic.kt`);
  const ktScreen = read(`${SCREEN}/DownloadScreen.kt`);
  const ktActions = read(`${SCREEN}/DownloadActions.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen].join('\n');
  const ktTransfers = read(`${DATA}/TransfersState.kt`);
  const ktBlocks = read(`${DATA}/BlocksState.kt`);
  const ktRegistry = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');

  // --- copy: every Kotlin string is in the RN sources ------------------------------------------
  console.log('Copy: the same words as the RN sources');
  // Kotlin has no meaning of its own: a literal here is a literal somewhere there, template for template.
  const KOTLIN_ONLY = new Set([
    'Disabled', // Compose's stateDescription for an inactive row (RN uses the disabled state instead)
    '0', // number formatting fallbacks
    '%.${digits}f',
    '%02d:%02d',
  ]);
  const copyLiterals = kotlinStrings(ktCopy).filter((s) => !KOTLIN_ONLY.has(s));
  const missing = [];
  for (const literal of copyLiterals) {
    const re = new RegExp(templateRegex(literal));
    if (!re.test(rnSources)) missing.push(literal);
  }
  check(
    `every Kotlin string (${copyLiterals.length}) is in the RN sources`,
    missing.length === 0,
    missing.slice(0, 8).map((m) => JSON.stringify(m)).join(', '),
  );

  // --- RELINK: each of the RN constants has its words here --------------------------------------
  const relinkBlock = block(rnConstants, 'export const RELINK = {', '} as const;');
  const relinkPairs = [...relinkBlock.matchAll(/(\w+): '([^']+)'/g)].map((m) => [m[1], m[2]]);
  // The browser hand-off is its own flow, left out of this slice (handbook/designs/ui-port.md).
  const RELINK_DEFERRED = new Set(['waitingTitle', 'useForThis', 'useForThisLabel']);
  const relinkMissing = relinkPairs.filter(([key, value]) => !RELINK_DEFERRED.has(key) && !ktAll.includes(JSON.stringify(value).slice(1, -1))).map(([key]) => key);
  check(`RELINK keeps its ${relinkPairs.length} strings (${RELINK_DEFERRED.size} deferred with the browser hand-off)`, relinkMissing.length === 0, relinkMissing.join(', '));

  // --- screen labels ---------------------------------------------------------------------------
  const LABELS = [
    'Download', 'Back to transfers', 'More options', 'Download progress', 'Why it stopped', "Why it's paused",
    'Share', 'Open folder', 'Speed', 'Speed limit', 'Saved to', 'Started', 'Finished', 'Remove download',
    'Cancel', 'Delete', 'Delete the file?', 'Delete the partial file?', 'This removes the download.',
    'Time left', 'Downloaded', 'Connections', 'No limit', 'Already here · choose',
  ];
  const labelMissing = LABELS.filter((label) => !rnSources.includes(label) || !ktAll.includes(label));
  check(`the page labels are in both (${LABELS.length})`, labelMissing.length === 0, labelMissing.join(', '));

  // --- the reason table ------------------------------------------------------------------------
  console.log('Tables: reasons and actions');
  const rnReasonKeys = [...rnReasons.matchAll(/case '([a-z_]+)':/g)].map((m) => m[1]);
  const ktReasonKeys = [...block(ktLogic, 'internal fun reasonFor(', 'internal fun displayHold').matchAll(/"([a-z_]+)" ->/g)].map((m) => m[1]);
  check(
    `reasonFor covers every RN key (${rnReasonKeys.length})`,
    rnReasonKeys.length === ktReasonKeys.length && rnReasonKeys.every((k) => ktReasonKeys.includes(k)),
    `RN ${rnReasonKeys.join(',')} KT ${ktReasonKeys.join(',')}`,
  );
  const ktReasonTexts = [...ktLogic.matchAll(/fixed\(\s*key,\s*"([^"]*)",\s*"([^"]*)",\s*"([^"]*)"/g)].flatMap((m) => [m[1], m[2], m[3]]);
  const reasonTextMissing = ktReasonTexts.filter((text) => !rnReasons.includes(text));
  check(`every reason line (${ktReasonTexts.length}) is the RN one`, reasonTextMissing.length === 0, reasonTextMissing.slice(0, 6).join(' | '));

  const rnActionBlock = block(rnCopy, 'const A = {', '} as const satisfies');
  const rnActionLabels = [...rnActionBlock.matchAll(/label: '([^']+)'/g)].map((m) => m[1]);
  const rnActionEntries = [...rnActionBlock.matchAll(/^\s{2}\w+: \{/gm)].length;
  const ktActionCount = [...block(ktLogic, 'private object A {', '\n}').matchAll(/= DownloadAction\(/g)].length;
  const actionLabelMissing = rnActionLabels.filter((label) => !ktAll.includes(label));
  check(
    `the action table has every RN entry (${rnActionEntries}) and its words`,
    rnActionEntries === ktActionCount && actionLabelMissing.length === 0,
    `KT ${ktActionCount} entries, missing ${actionLabelMissing.join(', ')}`,
  );

  // --- the data row: every field is a DownloadSnapshot field -----------------------------------
  console.log('Data: one snapshot, no invented field');
  const downloadRow = dataClass(ktTransfers, 'DownloadRow');
  const ktFields = [...downloadRow.matchAll(/^\s*val (\w+):/gm)].map((m) => m[1]);
  const snapBlock = braced(read('modules/maglev-engine/src/MaglevEngine.types.ts'), 'export interface DownloadSnapshot {');
  const tsKeys = [...snapBlock.matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1]);
  // Kotlin names the nested fields it reads; each maps to one snapshot field.
  const FIELD_MAP = { etaSeconds: 'eta', errorCode: 'error', errorMessage: 'error', errorHttpStatus: 'error', httpStatus: 'error', audioFormat: 'audioConvert' };
  const fieldMissing = ktFields.filter((f) => !tsKeys.includes(FIELD_MAP[f] || f));
  check(`every DownloadRow field (${ktFields.length}) is a DownloadSnapshot field`, fieldMissing.length === 0, fieldMissing.join(', '));

  const blockFields = [...dataClass(ktBlocks, 'ActiveBlock').matchAll(/^\s*val (\w+):/gm)].map((m) => m[1]);
  const rnBlockKeys = [...braced(read('modules/maglev-engine/src/MaglevEngine.types.ts'), 'export interface ActiveBlock {').matchAll(/^\s{2}(\w+)\??:/gm)].map((m) => m[1]);
  check(`ActiveBlock keeps the RN fields (${rnBlockKeys.length})`, JSON.stringify(blockFields) === JSON.stringify(rnBlockKeys), `KT ${blockFields.join(',')} RN ${rnBlockKeys.join(',')}`);
  check('the blocks come from the same onBlocksChanged event JS gets', read(`${DATA}/ComposeData.kt`).includes('"onBlocksChanged" -> blocks.onBlocksChanged(body)'));

  // --- order of the page's sections -------------------------------------------------------------
  console.log('Order: the RN page, top to bottom');
  const rnOrder = ['<LongName', '<ProgressCard', '<WhyStuck', 'd.sortFallback', 'd.notice', '<WhyHeld', '{caption ?', '{problem ? (', 'mainActions.map', '<DownloadStats', '<InfoRows>', '<ChangeLinkSheet', '<DownloadMoreSheet', '<Sheet visible={removeStep', '<SpeedLimitSheet'];
  const ktOrder = ['// The whole name', 'ProgressCard(', 'whyModel?.let { WhyStuck', 'd.sortFallback', 'd.notice', 'if (showWhy)', 'caption?.let', 'problem?.let', 'mainActions.forEachIndexed', 'DownloadStats(d)', 'InfoRow(label = "Link"', 'ChangeLinkSheet(', 'MoreSheet(', 'RemoveSheet(', 'SpeedLimitSheet('];
  const rnOk = rnOrder.every((m, i) => rnScreen.indexOf(m) >= 0 && (i === 0 || rnScreen.indexOf(m) > rnScreen.indexOf(rnOrder[i - 1])));
  const ktOk = ktOrder.every((m, i) => ktScreen.indexOf(m) >= 0 && (i === 0 || ktScreen.indexOf(m) > ktScreen.indexOf(ktOrder[i - 1])));
  check('both pages keep the same section order', rnOk && ktOk, `RN ${rnOk ? 'ok' : rnOrder.filter((m) => !rnScreen.includes(m))} KT ${ktOk ? 'ok' : ktOrder.filter((m) => !ktScreen.includes(m))}`);

  // --- accessibility ---------------------------------------------------------------------------
  console.log('Accessibility: the same spoken page');
  const A11Y = [
    ['the name is a heading that says the state', 'contentDescription = "${d.name}, ${status.text}"'],
    ['the name is marked as a heading', 'heading()'],
    ['the card is one element with one label', 'mergeDescendants = true'],
    ['the bar has its label', 'barLabel = DownloadCopy.barLabel'],
    ['the bar under the card is not read twice', 'decorative = true'],
    ['a pressable row is a button', 'role = Role.Button'],
    ['a small target grows to 44 dp', 'heightIn(min = MaglevTouch.min)'],
    ['an inactive row says it is disabled', 'enabled = !disabled'],
    ['the text inside a labelled control is hidden', 'a11yHidden()'],
  ];
  for (const [name, marker] of A11Y) check(name, ktAll.includes(marker), marker);

  // --- one source of truth ---------------------------------------------------------------------
  console.log('One source: ComposeData, and EngineHost only in the actions');
  check('the page collects the host transfers store', ktScreen.includes('ComposeData.transfers'));
  check('the page collects the host blocks store', ktScreen.includes('ComposeData.blocks'));
  check('the page itself never calls the engine', !/EngineHost\.\w+\(/.test(ktScreen));
  check('the actions call EngineHost, the same methods the RN module exposes', ktActions.includes('EngineHost.pauseDownload') && ktActions.includes('EngineHost.removeDownload') && ktActions.includes('EngineHost.refreshDownloadUrl'));
  check('the screen is registered at its route', ktRegistry.includes('"/download/[id]" to ComposeScreen'));
  check('no hex outside the theme', ![ktCopy, ktLogic, ktScreen, ktActions].some((s) => /#[0-9A-Fa-f]{3,8}\b/.test(s)));
  const unbalanced = [ktCopy, ktLogic, ktScreen, ktActions, ktTransfers, ktBlocks].filter((s) => !balanced(s));
  check('every Kotlin file has balanced brackets', unbalanced.length === 0);

  // --- the test wiring -------------------------------------------------------------------------
  console.log('Checks: the JVM suite runs the pure rules');
  const pkg = JSON.parse(read('package.json'));
  check('the JVM suite is in npm test', (pkg.scripts.test || '').includes('test-compose-download-jvm.js'));
  check('the parity check is in npm test', (pkg.scripts.test || '').includes('test-compose-download.js'));
  check('the JUnit class exists', fs.existsSync(path.join(ROOT, TEST, 'DownloadLogicTest.kt')) && read(`${TEST}/DownloadLogicTest.kt`).includes('class DownloadLogicTest'));

  console.log(failed === 0 ? '\ncompose download parity: all checks passed' : `\ncompose download parity: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
