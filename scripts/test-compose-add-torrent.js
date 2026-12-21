#!/usr/bin/env node
/**
 * Parity between the Compose Add Torrent port (US09) and the React Native screen it ports:
 *
 * - the phase union: every state name, both sides;
 * - the copy: every string the Kotlin copy holds exists in the RN sources (no invented words),
 *   and the inventory of states and labels the port claims is in both;
 * - the constants the screen's behaviour hangs on (resolve timeout, Start now delay, text cap);
 * - the engine calls: each host method has its RN counterpart;
 * - the pure ports: the file-tree and source-parsing functions exist in both;
 * - the wiring: the route is registered, and the screen reads the same route params;
 * - the rules: no hex outside the theme, 44 dp targets, and the accessibility labels and roles.
 *
 * Source-level only: it never executes Kotlin and never renders Compose. The pure decisions run
 * in AddTorrentLogicTest (scripts/test-compose-add-torrent-jvm.js), and the emulator is still
 * the only proof of the drawn screen.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/add/torrent';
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

const rnScreen = read('app/add-torrent.tsx');
const rnResolve = read('components/add/ResolveProgress.tsx');
const rnFileRow = read('components/add/AddFileRow.tsx');
const rnFolderRow = read('components/files/FolderRow.tsx');
const rnUpRow = read('components/files/UpRow.tsx');
const rnSelection = read('components/add/SelectionCard.tsx');
const rnTree = read('utils/fileTree.ts');
const rnMagnet = read('modules/maglev-engine/src/magnet.ts');
const rnDownloadLink = read('modules/maglev-engine/src/downloadLink.ts');
const rnFormat = read('constants/format.ts');
const rnSpace = read('utils/addSpace.ts');
const rnAdmission = read('utils/admission.ts');
const rnLinkBatch = read('utils/linkBatch.ts');
const rnCopy = read('constants/copy.ts');
const rnPriority = read('components/detail/PrioritySheet.tsx');
const rnErrors = read('utils/addErrorNotice.ts');
const rnAdmissionUse = read('utils/useDownloadAdmission.ts');
const rnAll = [rnScreen, rnResolve, rnFileRow, rnFolderRow, rnUpRow, rnSelection, rnTree, rnMagnet, rnDownloadLink, rnFormat, rnSpace, rnAdmission, rnLinkBatch, rnCopy, rnPriority, rnErrors, rnAdmissionUse].join('\n');

const ktCopySrc = read(`${SCREEN}/AddTorrentCopy.kt`);
const ktLogic = read(`${SCREEN}/AddTorrentLogic.kt`);
const ktTree = read(`${SCREEN}/FileTree.kt`);
const ktScreen = read(`${SCREEN}/AddTorrentScreen.kt`);
const ktHost = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/AddTorrentHost.kt');
const ktScreens = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
const ktRegistry = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt');
const ktAll = [ktCopySrc, ktLogic, ktTree, ktScreen, ktHost].join('\n');

// --- the phases -------------------------------------------------------------------------------
console.log('Phases: the same states');
const rnPhases = [.../type Phase = ([^;]+);/.exec(rnScreen)[1].matchAll(/'([\w-]+)'/g)].map((m) => m[1]);
const ktPhases = [...ktLogic.matchAll(/^\s{4}(\w+)\("([\w-]+)"\)/gm)].map((m) => m[2]);
check(`the RN union has all ${rnPhases.length} states`, rnPhases.length === 11);
check('every phase name is the same, in the same order', JSON.stringify(ktPhases) === JSON.stringify(rnPhases), `RN ${rnPhases} KT ${ktPhases}`);

// --- copy -------------------------------------------------------------------------------------
console.log('Copy: the same words');
// Every string literal the Kotlin copy holds, as static chunks (a template's ${...} splits it),
// must exist somewhere in the RN sources: a typo or an invented line fails here.
/**
 * A Kotlin string template can hold a quoted string (${if (n == 1) "address" else ...}), so the
 * templates are cut out first, with their balanced braces, before the literals are read.
 */
function stripTemplates(src) {
  let out = '';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '$' && src[i + 1] === '{') {
      let depth = 1;
      let j = i + 2;
      let quote = null;
      while (j < src.length && depth > 0) {
        const c = src[j];
        if (quote) {
          if (c === quote && src[j - 1] !== '\\') quote = null;
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '{') depth++;
        else if (c === '}') depth--;
        j++;
      }
      out += ' ';
      i = j - 1;
    } else if (ch === '$' && /[A-Za-z_]/.test(src[i + 1] || '')) {
      let j = i + 1;
      while (j < src.length && /\w/.test(src[j])) j++;
      out += ' ';
      i = j - 1;
    } else {
      out += ch;
    }
  }
  return out;
}
/** The words a literal keeps around its templates: a typo or an invented word fails, spacing does not. */
function staticWords(literal) {
  return literal
    .replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\'/g, "'")
    .split('\u0000')
    .flatMap((s) => s.split(/\s+/))
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);
}
const ktLiterals = [...stripTemplates(strip(ktCopySrc)).matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]);
const invented = [];
for (const literal of ktLiterals) {
  for (const word of staticWords(literal)) {
    if (!rnAll.includes(word)) invented.push(word);
  }
}
check(`every Kotlin copy string exists in the RN source (${ktLiterals.length} literals)`, invented.length === 0, invented.join(' | '));

// The inventory the port claims: state and label strings that must be on both sides.
const inventory = [
  // input
  'Add torrent', 'Add a link', 'Add multiple links', "That isn't a link, magnet link or torrent file.",
  'Link', 'Paste a link', 'One link on each line, or a block of text with links in it', 'A video, web page, file, magnet or .torrent link',
  'Paste', 'Open .torrent file', 'Import a .txt file', 'Get info', 'Your clipboard is empty.',
  'Review ', 'Found ', 'No links found in this text.', 'This file is too big to read. Split it and try again.', "Couldn't read this file.",
  // resolving
  'Getting torrent info…', 'Looking for people sharing it', 'Asking trackers…', ' · trying ', ' address',
  'This can take up to a minute for magnet links.', 'Start now, choose files later', 'Cancel',
  // terminal states
  'Already in Transfers', 'This torrent is already added.', 'Open it', 'Back',
  "Couldn't find torrent info", 'No peers answered in time. Retry, or add it anyway and Maglev keeps looking.', 'No peers answered in time.',
  'Retry', 'Add anyway', "Couldn't read this torrent", "Couldn't read this file", 'Pick it again.', 'Pick the file',
  'The downloader stopped', "It couldn't be started again.", 'Start the downloader',
  // preview
  'Skipped', '..', 'Back to all files', 'Back to ', 'Up one folder, back to ', 'folder', 'all files',
  ' of ', ' selected', 'Include all files in ', 'Search files', 'Close search', 'Sort files', 'Sort by',
  'Ascending', 'Descending', 'Show', 'All', 'Videos', 'Audio', 'Subtitles', 'Images', 'Other', 'audio files', 'subtitle files', 'other files',
  'Filter files', 'Filter files by name', 'Clear file filter', 'Clear filter', 'Select all files', 'Deselect all files',
  'No files listed', 'This torrent has no files to choose from.', 'No files match', 'Try a different search or clear the filter.',
  'Check again', 'Biggest first', 'Untick the largest files until the rest fits', 'Untick this and it fits',
  'Maglev storage', 'Target folder', ' free', 'Files wait in Maglev storage before they move, so room there counts twice.',
  'Fits. Leaves ', ' after your other downloads finish', 'Tight fit. Leaves ', ' over the line. Untick files to fit.',
  ' Your other downloads are using the rest.',
  'Select a file to start', 'Start download · ', 'Add to queue',
  'Include ', 'Skipped · ',
  "Couldn't add this torrent", 'Something went wrong. Try again.',
];
const missingRn = inventory.filter((s) => !rnAll.includes(s));
const missingKt = inventory.filter((s) => !ktAll.includes(s));
check(
  `every claimed state and label is in both sources (${inventory.length})${missingRn.length ? ' · not in RN: ' + missingRn.join(' | ') : ''}${missingKt.length ? ' · not in Kotlin: ' + missingKt.join(' | ') : ''}`,
  missingRn.length === 0 && missingKt.length === 0,
);

// --- constants --------------------------------------------------------------------------------
console.log('Constants: the same behaviour');
const has = (src, re) => re.test(src);
check('the resolve gives up after a minute', has(rnScreen, /RESOLVE_TIMEOUT_MS = 60_000/) && has(ktScreen, /RESOLVE_TIMEOUT_MS: Long = 60_000/));
check('Start now appears after five seconds', has(rnResolve, /START_NOW_AFTER_MS = 5000/) && has(ktLogic, /START_NOW_AFTER_MS: Long = 5_000/));
check('text over 2 MiB is refused', has(rnLinkBatch, /MAX_TEXT_BYTES = 2 \* 1024 \* 1024/) && has(ktScreen, /MAX_TEXT_BYTES: Int = 2 \* 1024 \* 1024/));

// --- the engine calls -------------------------------------------------------------------------
console.log('Engine: one call per RN action');
const engineBody = /internal interface AddTorrentEngine \{([\s\S]*?)\n\}/.exec(ktScreen)[1];
const ktCalls = [...engineBody.matchAll(/suspend fun (\w+)\(/g)].map((m) => m[1]);
const rnCalls = {
  resolveMetadata: /maglevEngine\.resolveMetadata\(/,
  resolveActivity: /maglevEngine\.getResolveActivity\(/,
  cancelResolve: /maglevEngine\.cancelResolve\(/,
  addTorrent: /addTorrent\(/,
  freeSpace: /maglevEngine\.getFreeSpace\(/,
  restartEngine: /restartEngine\(/,
};
for (const [name, re] of Object.entries(rnCalls)) {
  check(`${name} is called by the RN flow and declared by the host`, re.test(rnAll) && ktCalls.includes(name), `Kotlin ${ktCalls}`);
}
check('the host is the one EngineHost, not a second engine', /EngineHost\./.test(ktHost) && (ktHost.match(/object AddTorrentHost : AddTorrentEngine/) || []).length === 1);
const engineHost = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt');
for (const name of ktCalls) {
  check(`${name} exists on EngineHost and the host calls it`, new RegExp(`fun ${name}\\(`).test(engineHost) && new RegExp(`EngineHost\\.${name}\\(`).test(ktHost));
}

// --- the pure ports ---------------------------------------------------------------------------
console.log('Pure ports: the same rules');
const treeFns = ['buildTree', 'buildView', 'tickState', 'tickTotals', 'toggleFiles', 'showKind', 'compareNames'];
check(`the file tree ports its functions (${treeFns.join(', ')})`, treeFns.every((f) => rnTree.includes(`export function ${f}`) && ktTree.includes(`internal fun ${f}(`)));
const magnetFns = ['parseSource', 'parseMagnet', 'infoHashToMagnet', 'normalizeInfoHash'];
check(`the source rules port their functions (${magnetFns.join(', ')})`, magnetFns.every((f) => rnMagnet.includes(`export function ${f}`) && ktLogic.includes(`internal fun ${f}(`)));
check('the size formatter keeps the RN rule', /if \(bytes < 1\) return "0 B"/.test(ktLogic) && /bytes < 1\) return '0 B'/.test(rnFormat));
check('the space verdict is the engine\'s Admission, not a second judge', /Admission\.admit\(/.test(ktScreen) && !/fun admit\(/.test(ktLogic + ktScreen));

// --- the wiring -------------------------------------------------------------------------------
console.log('Wiring: the route and its params');
check('the route is registered in the Compose registry', /"\/add-torrent" to ComposeScreen/.test(ktScreens));
check('the route exists in the navigation registry', /Destination\("\/add-torrent"/.test(ktRegistry));
const params = ['source', 'uri', 'magnet', 'multiple'];
check('the screen reads the same route params as the RN screen', params.every((p) => rnScreen.includes(`params.${p}`) && ktScreen.includes(`params["${p}"]`)), params.filter((p) => !ktScreen.includes(`params["${p}"]`)).join(', '));

// --- the rules --------------------------------------------------------------------------------
console.log('Rules: theme, targets, accessibility');
const newFiles = [ktCopySrc, ktLogic, ktTree, ktScreen, ktHost];
check('no hex outside the theme', newFiles.every((src) => !/#[0-9a-fA-F]{3,8}\b/.test(strip(src))));
check('the screen draws with kit primitives', ['Button', 'TextField', 'Banner', 'EmptyBlock', 'ProgressBar', 'Sheet', 'Chip', 'PressableScale', 'KitText', 'PixelIcon'].every((k) => new RegExp(`\\b${k}\\(`).test(ktScreen)));
// Every selection modifier is inside a 44 dp target: the box composables size themselves, the rows use heightIn.
const lines = ktScreen.split('\n');
const targets = lines
  .map((line, i) => ({ line: line.trim(), near: lines.slice(Math.max(0, i - 10), i + 1).join('\n') }))
  .filter((l) => /\.(toggleable|triStateToggleable|selectable)\(/.test(l.line));
check(`every toggle or radio sits in a 44 dp target (${targets.length})`, targets.length >= 3 && targets.every((t) => /MaglevTouch\.min|48\.dp/.test(t.near)), targets.filter((t) => !/MaglevTouch\.min|48\.dp/.test(t.near)).map((t) => t.line).join(' | '));
check('no bare clickable in the screen', !/\.clickable\(/.test(ktScreen));
check('the back control is labelled', /contentDescription = "Go back"/.test(ktScreen));
check('the boxes are checkboxes with their file label', /role = Role\.Checkbox/.test(ktScreen) && /role = Role\.RadioButton/.test(ktScreen) && /contentDescription = label/.test(ktScreen));
check('the found line and the resolve block are live regions', (ktScreen.match(/liveRegion = LiveRegionMode\.Polite/g) || []).length >= 2);
check('the torrent name is capped at three lines like the RN screen', /maxLines = 3/.test(ktScreen) && /numberOfLines=\{3\}/.test(rnScreen));

console.log(failed === 0 ? '\ncompose add torrent parity: passed' : `\ncompose add torrent parity: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
