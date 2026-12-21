#!/usr/bin/env node
/**
 * Parity between the Compose Add a link screen (ui/screens/add) and the React Native original
 * (app/add-download.tsx plus the shared sources it reads: constants/copy.ts,
 * utils/downloadCopy.ts, utils/videoSites.ts, utils/linkRecognised.ts,
 * constants/selfUpdateCopy.ts, components/ui/TextField.tsx and components/ui/Screen.tsx).
 *
 * It checks the copy string by string, the phases and their order, the three buttons and their
 * disabled rules, the accessibility contract (field labels, the quality group, 44 dp kit
 * targets), that the screen has one engine source (AddDownloadHost, no EngineHost or kv read)
 * and one host list (ShareHosts/VideoHosts/LinkFinder, no second site list), and the wiring.
 *
 * Compose artifacts are not installed here, so this is a source-level contract: it never
 * renders Compose. AddDownloadLogicTest (run by test-compose-add-jvm.js) executes the pure rules,
 * and that script also compiles the composable against the cached Compose 1.7.6 artifacts.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/add';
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

/** Every plain Kotlin string literal in [src], unescaped. */
function kotlinStrings(src) {
  const out = [];
  for (const m of src.matchAll(/"((?:[^"\\]|\\.)*)"/g)) {
    out.push(m[1].replace(/\\"/g, '"').replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\'));
  }
  return out;
}

const rnScreen = read('app/add-download.tsx');
const rnCopy = read('constants/copy.ts');
const rnDownloadCopy = read('utils/downloadCopy.ts');
const rnVideoSites = read('utils/videoSites.ts');
const rnRecognised = read('utils/linkRecognised.ts');
const rnSelfUpdate = read('constants/selfUpdateCopy.ts');
const rnOptions = read('utils/downloadOptions.ts');
const rnAddError = read('utils/addErrorNotice.ts');
const rnTextField = read('components/ui/TextField.tsx');
const rnScreenShell = read('components/ui/Screen.tsx');
const rnSources = [rnScreen, rnCopy, rnDownloadCopy, rnVideoSites, rnRecognised, rnSelfUpdate, rnOptions, rnAddError, rnTextField, rnScreenShell].join('\n');

const ktCopy = read(`${SCREEN}/AddDownloadCopy.kt`);
const ktLogic = read(`${SCREEN}/AddDownloadLogic.kt`);
const ktHost = read(`${SCREEN}/AddDownloadHost.kt`);
const ktScreen = read(`${SCREEN}/AddDownloadScreen.kt`);
const ktEngineHost = read(`${SCREEN}/EngineAddDownloadHost.kt`);
const ktAll = [ktCopy, ktLogic, ktHost, ktScreen].join('\n');
const ktScreenNoComments = strip(ktScreen);

// --- copy: every string of the ported phases ------------------------------------------------
console.log('Copy: the same words');
const inventory = [
  'Add a link',
  'Link',
  'Paste a link',
  'Paste',
  'Get info',
  "That isn't a link. Use a link that starts with http or https.",
  'Your clipboard is empty.',
  'Checking the link…',
  'Reading the video…',
  'Looking for a video on this page…',
  'Cancel',
  'File name',
  'Size unknown',
  'You can pause and resume this one.',
  "This server can't resume. It starts over if it stops.",
  'Start',
  'Add to queue',
  'Enter a file name.',
  "A file name can't contain a slash.",
  'Quality',
  "This phone's player can't play this format.",
  "Couldn't start this download.",
  'This link is already in Transfers.',
  'The downloader stopped',
  "It couldn't be started again.",
  'Start the downloader',
  "Couldn't update video support. Check your connection and try again.",
  'Not enough space',
  'Free up some storage, then try again.',
  "Couldn't use this link",
  'Blocked by your network settings',
  'Waiting for Wi-Fi',
  'A device on your network',
  'No connection',
  'Check your connection, then try again.',
  'Your network settings block downloads right now. Open settings to change that, or add it anyway and it starts when downloads are allowed.',
  'This address points to a device on your network.',
  "If it's your own server, allow this device. Only do this for devices you trust.",
  'This is a web page, not a file. On the page, long-press the download button, tap Copy link address, then paste it here.',
  'This site wants you to sign in. Sign in on the site in your browser, copy the download link again, and paste it here.',
  "The site refused this link. Open the page in Maglev's browser and start the download from there, or paste a fresh link.",
  'Something went wrong.',
  'Open settings',
  'Add anyway',
  'Allow this device',
  'Back',
  'Try again',
  'Paste another link',
  'Open in browser',
  "Open in Maglev's browser",
  'Update now',
  'This waits for Wi-Fi.',
  "You're on mobile data. This is ",
  'File extension: ',
  'Recognized: ',
  ' video',
  ' post',
  ' song',
  ' folder',
  ' file',
  ' album or playlist',
  ' artist',
  ' playlist',
  'Link to ',
  "There's no video in this post. Open it in Maglev's browser to see it.",
  "The site offers it in a way Maglev can't save yet. Open it in Maglev's browser to look for another copy.",
  "Couldn't read this video. Try again.",
  'Connect to the internet, then try again.',
  'No video Maglev can read here. Open it in Maglev\'s browser to find the video.',
  'This site only shows this video to people who are signed in.',
];
const missingRn = inventory.filter((s) => !rnSources.includes(s));
const missingKt = inventory.filter((s) => !ktCopy.includes(s));
check(
  `every ported string is the RN one (${inventory.length})${missingRn.length ? ` (not in RN: ${missingRn.join(' | ')})` : ''}${missingKt.length ? ` (not in Kotlin: ${missingKt.join(' | ')})` : ''}`,
  missingRn.length === 0 && missingKt.length === 0,
);

// The other direction: every literal in the copy file is a string the RN sources have (a
// template's static fragments count: "$site video" is " video" in `${site} video`).
const literals = kotlinStrings(ktCopy).filter((s) => s.length > 0);
const stray = literals.filter((s) => {
  if (rnSources.includes(s)) return false;
  if (!s.includes('$')) return true;
  return s.split(/\$\w+/).map((part) => part.trim()).filter((part) => part.length >= 3).some((part) => !rnSources.includes(part));
});
check(`every AddDownloadCopy string comes from the RN source (${literals.length})${stray.length ? ` (stray: ${stray.join(' | ')})` : ''}`, stray.length === 0);

const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
const unused = consts.filter(([name]) => !new RegExp(`AddDownloadCopy\\.${name}\\b`).test([ktLogic, ktScreen].join('\n')));
check(`every AddDownloadCopy const is used (${consts.length})${unused.length ? ` (unused: ${unused.map((c) => c[0]).join(', ')})` : ''}`, unused.length === 0);

// The one string the screen builds itself, exactly as RN has it.
const rnInvalid = /const INVALID_TEXT = "([^"]+)"/.exec(rnScreen)?.[1];
const ktInvalid = /const val invalidLink = "([^"]+)"/.exec(ktCopy)?.[1];
check('the invalid-link line is the RN one, word for word', rnInvalid && rnInvalid === ktInvalid);

// --- phases ---------------------------------------------------------------------------------
console.log('States: the same phases');
const rnPhases = [...(/type Phase = ([^;]+);/.exec(rnScreen)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
const ktPhases = [...ktLogic.matchAll(/enum class AddPhase \{ ([^}]+) \}/g)][0]?.[1].split(',').map((s) => s.trim().toLowerCase());
check(`the six phases are the RN ones (${rnPhases.join(', ')})`, JSON.stringify(rnPhases) === JSON.stringify(ktPhases), `RN ${JSON.stringify(rnPhases)} KT ${JSON.stringify(ktPhases)}`);

const order = [
  ['the link field', 'TextField('],
  ['Paste', 'AddDownloadCopy.paste,'],
  ['Get info', 'AddDownloadCopy.getInfo,'],
];
let last = -1;
let inOrder = true;
for (const [, marker] of order) {
  const at = ktScreen.indexOf(marker);
  if (at < 0 || at < last) inOrder = false;
  if (at >= 0) last = at;
}
check(`the input has its ${order.length} parts in the RN order`, inOrder);

// --- buttons --------------------------------------------------------------------------------
console.log('Buttons: the same rules');
check('the ready view has Start, Add to queue and Cancel in order', (() => {
  const from = ktScreen.indexOf('private fun AddButtons');
  const body = from < 0 ? '' : ktScreen.slice(from, ktScreen.indexOf('\n}', from));
  const at = (s) => body.indexOf(s);
  return at('AddDownloadCopy.start,') >= 0 && at('AddDownloadCopy.start,') < at('AddDownloadCopy.addToQueue,') && at('AddDownloadCopy.addToQueue,') < at('AddDownloadCopy.cancel,');
})());
check(
  'Start is disabled by space, the name, the folder and a queued add, as RN',
  /disabled=\{doesntFit \|\| nameInvalid \|\| save\.blocked \|\| \(adding && queuedAdd\)\}/.test(rnScreen) &&
    /enabled = !\(doesntFit \|\| nameInvalid \|\| saveBlocked \|\| \(adding && queuedAdd\)\)/.test(ktLogic),
);
check(
  'Add to queue loads for a queued add and is disabled for a normal one, as RN',
  /loading=\{adding && queuedAdd\} disabled=\{\(adding && !queuedAdd\) \|\| nameInvalid \|\| save\.blocked\}/.test(rnScreen) &&
    /enabled = !\(\(adding && !queuedAdd\) \|\| nameInvalid \|\| saveBlocked\)/.test(ktLogic) &&
    /loading = adding && queuedAdd/.test(ktLogic),
);
check('the buttons read the pure state, never decide again', /startButton\(/.test(ktScreen) && /queueButton\(/.test(ktScreen) && !/disabled = .*nameInvalid/.test(ktScreen));

// --- accessibility --------------------------------------------------------------------------
console.log('Accessibility: the same labels and roles');
check('the link field is labelled Link', /accessibilityLabel="Link"/.test(rnScreen) && /accessibilityLabel = AddDownloadCopy\.link/.test(ktScreen));
check('the name field is labelled File name', /accessibilityLabel="File name"/.test(rnScreen) && /accessibilityLabel = AddDownloadCopy\.fileName/.test(ktScreen));
check('the quality list is a labelled radio group', /accessibilityRole="radiogroup"/.test(rnScreen) && /selectableGroup\(\)/.test(ktScreen) && /contentDescription = AddDownloadCopy\.quality/.test(ktScreen) && /selected = row\.id == pickedId/.test(ktScreen));
check('the busy lines are polite live regions', (rnScreen.match(/accessibilityLiveRegion="polite"/g) || []).length >= 2 && (ktScreen.match(/liveRegion = LiveRegionMode\.Polite/g) || []).length >= 2);
check('a labelled control hides its inner text', /a11yHidden\(\)/.test(read(`${KIT}/Button.kt`)) && /a11yHidden\(\)/.test(read(`${KIT}/ListRow.kt`)));
check('every target is a kit control (44 dp or more)', /TextField\(/.test(ktScreen) && /Button\(/.test(ktScreen) && /ListRow\(/.test(ktScreen) && /IconButton\(/.test(ktScreen));
check('no hand-made clickable in the screen', !/\.clickable\(/.test(ktScreenNoComments) && !/\.selectable\(/.test(ktScreenNoComments));

// --- one source of truth --------------------------------------------------------------------
console.log('One source: the engine, the settings, the host lists');
check('the screen asks the host, never EngineHost', !/EngineHost/.test(strip(ktAll)) && /host: AddDownloadHost/.test(ktScreen));
check('the host is the one engine implementation', /internal interface AddDownloadHost/.test(ktHost) && /internal class EngineAddDownloadHost/.test(ktEngineHost) && /EngineHost\.probeUrl/.test(ktEngineHost) && /EngineHost\.addDownload/.test(ktEngineHost));
check('the screen reads no kv and no hex', !/KvStore|maglev_settings|SETTINGS_KEY/.test(ktAll) && !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(ktAll)) && !/Color\(0x/.test(strip(ktAll)));
check('Wi-Fi only comes in as a value, from the one settings payload', /wifiOnly: Boolean/.test(ktScreen) && /hub\.data\.collectAsState\(\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
check('the link rules reuse their Kotlin homes', /ShareHosts\.isShareLink/.test(ktLogic) && /VideoHosts\.(isPlaylist|isMusic|videoPage)/.test(ktLogic) && /LinkFinder\.bareInfoHash/.test(ktLogic) && /Bytes\.sizeLabel/.test(ktLogic));
check('no second host list in the screen', !/endsWith\("\.?(?:youtube|soundcloud|instagram|twitter|drive|mediafire|onedrive)/i.test(strip(ktLogic) + ktScreenNoComments) && !/host == "/.test(strip(ktLogic) + ktScreenNoComments) && /VideoHosts\.siteOf|VideoHosts\.videoPage/.test(ktLogic) && /ShareHosts\.recognise/.test(ktLogic));
check('the sparse share host list is the browser-independent one', /ShareHosts\.recognise/.test(ktLogic));

// --- files and wiring -----------------------------------------------------------------------
console.log('Files and wiring');
for (const [name, src] of [
  ['AddDownloadCopy.kt', ktCopy],
  ['AddDownloadLogic.kt', ktLogic],
  ['AddDownloadHost.kt', ktHost],
  ['AddDownloadScreen.kt', ktScreen],
  ['EngineAddDownloadHost.kt', ktEngineHost],
]) {
  check(`${name}: balanced brackets`, balanced(src));
}
check('the screen is registered at its route', /"\/add-download" to ComposeScreen/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
check('the route exists in the registry', /Destination\("\/add-download"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-add.js'));
check('the JVM check runs in npm test', read('package.json').includes('node scripts/test-compose-add-jvm.js'));
check('both checks are in the ui area', /test-compose-add\|ui\|/.test(read('scripts/run-checks.js')) && /test-compose-add-jvm\|ui\|/.test(read('scripts/run-checks.js')));

console.log('The pure contract is a JUnit test');
const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/add/AddDownloadLogicTest.kt';
check('AddDownloadLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
for (const name of ['classify follows', 'the field is empty', 'splitName', 'a name needs', 'start is disabled', 'queue spins', 'a probe answer', 'a probe error']) {
  check(`the logic test covers ${name}`, test.includes(name));
}

console.log(failed === 0 ? '\ncompose add download: all checks passed' : `\ncompose add download: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
