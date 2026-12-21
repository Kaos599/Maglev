#!/usr/bin/env node
/**
 * Parity between the Compose engine-error shell (ui/screens/engineerror) and the React Native
 * original (app/engine-error.tsx plus what it reads: constants/copy.ts, utils/addErrorNotice.ts,
 * components/ui/EmptyBlock.tsx, components/ui/Screen.tsx and handbook/engine-boundary.md).
 *
 * It checks the copy string by string, the code -> action table (the three folder codes and every
 * other one), the two message fallbacks, the layout and the accessibility contract, that the
 * screen reads the one status store and saves a folder through the one shared function, and that
 * its decisions run as a JUnit test over every code in the EngineErrorCode union.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions run under JUnit (test-compose-engine-error-jvm).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/engineerror';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const NAV = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation';
const TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/engineerror';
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

/** The members of the EngineErrorCode union (DebridCode expanded), as strings. */
function errorCodes() {
  const src = read('modules/maglev-engine/src/MaglevEngine.types.ts');
  const slice = (from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)));
  const quoted = (text) => [...text.matchAll(/'([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1]);
  return new Set([
    ...quoted(slice('export type DebridCode', 'export type EngineErrorCode')),
    ...quoted(slice('export type EngineErrorCode', 'export type NativeEncryption')),
  ]);
}

/** The codes the boundary's "Engine start failure" section sends to the folder picker. */
function documentedFolderCodes() {
  const md = read('handbook/engine-boundary.md');
  const section = md.slice(md.indexOf('### Engine start failure'));
  const sentence = section.slice(0, section.indexOf('Everything else'));
  return new Set([...sentence.matchAll(/`([A-Z][A-Z0-9_]+)`/g)].map((m) => m[1]));
}

(() => {
  const rnScreen = read('app/engine-error.tsx');
  const rnCopy = read('constants/copy.ts');
  const rnNotice = read('utils/addErrorNotice.ts');
  const rnEmpty = read('components/ui/EmptyBlock.tsx');
  const rnScreenShell = read('components/ui/Screen.tsx');
  const rnSources = [rnScreen, rnCopy, rnNotice, rnEmpty, rnScreenShell].join('\n');

  const ktCopy = read(`${SCREEN}/EngineErrorCopy.kt`);
  const ktLogic = read(`${SCREEN}/EngineErrorLogic.kt`);
  const ktScreen = read(`${SCREEN}/EngineErrorScreen.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen].join('\n');
  const ktEmpty = read(`${KIT}/EmptyBlock.kt`);
  const ktTokens = read(`${KIT}/KitTokens.kt`);
  const ktTest = read(`${TEST}/EngineErrorLogicTest.kt`);
  const composeScreens = read(`${NAV}/ComposeScreens.kt`);
  const composeData = read(`${DATA}/ComposeData.kt`);
  const registry = read(`${NAV}/RouteRegistry.kt`);

  // --- copy: the same words ----------------------------------------------------------------
  console.log('Copy: the same words');
  const rnStrings = [
    'The downloader didn\'t start',
    'Start the downloader',
    'Pick folder again',
    'Copy details',
    'The downloader took too long to start.',
    'The downloader didn\'t say why.',
  ];
  check(
    `every RN string is in the RN sources (${rnStrings.length})`,
    rnStrings.every((s) => rnSources.includes(s)),
    rnStrings.filter((s) => !rnSources.includes(s)).join(' | '),
  );
  const ktConsts = [...ktCopy.matchAll(/const val (\w+) = "((?:[^"\\]|\\.)*)"/g)].map((m) => [m[1], m[2].replace(/\\"/g, '"').replace(/\\'/g, "'")]);
  check(
    `every Kotlin copy const is an RN string (${ktConsts.length})`,
    ktConsts.every(([, value]) => rnSources.includes(value)),
    ktConsts.filter(([, value]) => !rnSources.includes(value)).map(([name]) => name).join(', '),
  );
  const unused = ktConsts.filter(([name]) => !new RegExp(`EngineErrorCopy\\.${name}\\b`).test(ktAll));
  check('every copy const is used', unused.length === 0, unused.map((c) => c[0]).join(', '));
  check(
    'the details line keeps the RN platform template',
    /Platform: \$\{Platform\.OS\} \$\{String\(Platform\.Version\)\}/.test(rnScreen) &&
      /fun platformLine\(os: String, version: String\): String = "Platform: \$os \$version"/.test(ktCopy),
  );
  check(
    'the details text is the title, the reason and the platform line, joined by newlines',
    /empty\.engineError\.title,\s*\n\s*message,\s*\n\s*`Platform: \$\{Platform\.OS\} \$\{String\(Platform\.Version\)\}`,\s*\n\s*\]\.join\('\\n'\)/.test(rnScreen) &&
      /joinToString\("\\n"\)/.test(ktLogic) &&
      /EngineErrorCopy\.platformLine\("android", platformVersion\.toString\(\)\)/.test(ktLogic),
  );

  // --- the code -> action table --------------------------------------------------------------
  console.log('Codes: the same table as the boundary');
  const rnFolder = new Set([...rnNotice.slice(rnNotice.indexOf('export function engineFailureAction')).matchAll(/'([A-Z][A-Z0-9_]+)'/g)].map((m) => m[1]));
  const ktFolder = new Set([...block(ktLogic, 'FOLDER_FAILURE_CODES', '\n\n').matchAll(/"([A-Z][A-Z0-9_]+)"/g)].map((m) => m[1]));
  const docFolder = documentedFolderCodes();
  check(`the boundary names ${docFolder.size} folder codes (${[...docFolder].join(', ')})`, docFolder.size === 3);
  check('the RN mapping is the boundary table', JSON.stringify([...rnFolder].sort()) === JSON.stringify([...docFolder].sort()), `RN ${[...rnFolder]}`);
  check('the Compose mapping is the boundary table', JSON.stringify([...ktFolder].sort()) === JSON.stringify([...docFolder].sort()), `KT ${[...ktFolder]}`);
  check('a folder code picks before it starts', /PickFolder, EngineErrorCopy\.pickFolder/.test(ktLogic));
  check('every other code restarts', /StartEngine, EngineErrorCopy\.startEngine/.test(ktLogic));
  check('no code (a starting or ready engine) restarts', /\(status as\? EngineStatus\.Unavailable\)\?\.code/.test(ktLogic) && /code != null && code in FOLDER_FAILURE_CODES/.test(ktLogic));
  check('the second button mirrors the first action', /if \(failure\.action == EngineFailureAction\.PickFolder\) EngineErrorCopy\.startEngine else EngineErrorCopy\.copyDetails/.test(ktLogic));

  // --- the two fallbacks --------------------------------------------------------------------
  console.log('Messages: the engine\'s own, with the same two fallbacks');
  check(
    'a start in flight reads as a timeout',
    /engineStatus\.kind === 'starting'[\s\S]{0,40}'The downloader took too long to start\.'/.test(rnScreen) &&
      /is EngineStatus\.Starting -> EngineErrorCopy\.tookTooLong/.test(ktLogic),
  );
  check(
    'no message reads as "didn\'t say why", never a made-up reason',
    /engineStatus\.message \|\| "The downloader didn't say why\."/.test(rnScreen) &&
      /status\.message\.ifEmpty \{ EngineErrorCopy\.noReason \}/.test(ktLogic),
  );
  check('the engine message is shown as it is', /body=\{message\}/.test(rnScreen) && /body = view\.message/.test(ktScreen));

  // --- layout -------------------------------------------------------------------------------
  console.log('Layout: the same shell');
  check('the screen is the safe area over the page background', /edges=\{\['top', 'bottom', 'left', 'right'\]\}/.test(rnScreen) && /safeDrawingPadding\(\)/.test(ktScreen) && /background\(colors\.bg\)/.test(ktScreen));
  check('the block is centred', /center: \{ flex: 1, justifyContent: 'center' \}/.test(rnScreen) && /contentAlignment = Alignment\.Center/.test(ktScreen));
  check('the block is the warning error state', /icon="warning"[\s\S]{0,20}error/.test(rnScreen) && /icon = "warning"/.test(ktScreen) && /error = true/.test(ktScreen));
  check('the title and body come from the copy and the status', /title=\{empty\.engineError\.title\}/.test(rnScreen) && /title = EngineErrorCopy\.title/.test(ktScreen));
  check('the primary button is the failure action', /primary=\{\{ label: failure\.label, onPress: primaryPress \}\}/.test(rnScreen) && /primary =\s*EmptyBlockAction\(\s*view\.failure\.label,/.test(ktScreen));
  check(
    'the secondary button is the RN one',
    /failure\.action === 'pickFolder'\s*\n?\s*\? \{ label: START_ENGINE_LABEL, onPress: \(\) => void retryEngine\(\) \}\s*\n?\s*: \{ label: 'Copy details', onPress: copyDetails \}/.test(rnScreen) &&
      /secondary =\s*EmptyBlockAction\(\s*view\.secondaryLabel,/.test(ktScreen),
  );

  // --- behaviour ----------------------------------------------------------------------------
  console.log('Behaviour: one restart, one folder save, one clipboard');
  check('the RN primary picks a folder then restarts', /await maglevEngine\.pickDownloadFolder\(\)[\s\S]{0,200}await retryEngine\(\)/.test(rnScreen));
  check('the Compose picker saves through the shared function then restarts', /savePickedDownloadFolder\(context, tree, saveAsDefault = true\)/.test(ktScreen) && /retryEngine\(\)/.test(ktScreen));
  const moduleSource = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  check('the React bridge saves through the shared folder pick', /FolderPick\.apply\(c, tree, saves\)/.test(moduleSource));
  const folderPick = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/FolderPick.kt');
  check('the shared folder pick is the one save implementation', /savePickedDownloadFolder\(context, tree, saveAsDefault\)/.test(folderPick));
  check('the screen does not save the folder itself', !/saveCustomFolder|takePersistablePermission|treeToPosixPath/.test(ktScreen));
  const shared = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/DownloadFolder.kt');
  check('the shared function is the module\'s old logic', /takePersistablePermission/.test(shared) && /saveCustomFolder/.test(shared) && /GalleryHide\.apply/.test(shared) && /probeWritable/.test(shared));
  check('the restart goes through EngineHost and the one status store', /EngineHost\.restartEngine\(\)/.test(ktScreen) && /engineStatus\.onInitResult/.test(ktScreen));
  check('the screen reads the host status store', /engineStatus\.status\.collectAsState\(\)/.test(ktScreen) && /ComposeData\.engineStatus/.test(composeScreens));
  check('there is no second status store in the screen', !/EngineStatusStore\(\)|MutableStateFlow/.test(ktScreen));
  check('copy details goes to the clipboard', /LocalClipboardManager/.test(ktScreen) && /clipboard\.setText\(AnnotatedString\(details\)\)/.test(ktScreen));

  // --- accessibility ------------------------------------------------------------------------
  console.log('Accessibility: the same contract');
  check('the title is a heading', /accessibilityRole="header"/.test(rnEmpty) && /heading\(\)/.test(ktEmpty));
  check('the buttons are at least 44 dp', /MIN_TOUCH_DP: Int = 44/.test(ktTokens) && /heightIn\(min = buttonMinHeight\(size\)\.dp\)/.test(read(`${KIT}/Button.kt`)));
  check('the buttons keep their labels as the accessible names', /contentDescription = accessibilityLabel \?: label/.test(read(`${KIT}/Button.kt`)));
  check('the screen adds no touch target of its own', !/clickable|pointerInput|combinedClickable/.test(ktScreen));
  check('the error icon is decorative (no label)', /PixelIcon\(icon, size = 24\.dp, color = if \(error\) colors\.danger else colors\.textMuted\)/.test(ktEmpty));
  check('the testID moves to the Compose root', /testID="engine-error"/.test(rnScreen) && /testTag\("engine-error"\)/.test(ktScreen));

  // --- theme and wiring ---------------------------------------------------------------------
  console.log('Theme only, one route');
  check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(ktAll)));
  check('no raw Color literal', !/Color\(0x/.test(strip(ktAll)));
  check('every colour is a theme role', /MaglevTheme\.colors/.test(ktScreen) && /colors\.bg/.test(ktScreen));
  check('the screen is registered at its route', /"\/engine-error" to ComposeScreen/.test(composeScreens));
  check('the route exists in the registry', /Destination\("\/engine-error"/.test(registry));
  check(
    'the error root (stored without its slash) finds the screen',
    /fun forDestination\(id: String\): ComposeScreen\? = screens\[id\] \?: screens\["\/\$id"\]/.test(read(`${NAV}/ComposeHost.kt`)),
  );

  // --- files and the JUnit contract ---------------------------------------------------------
  console.log('Files and the JUnit contract');
  for (const [name, src] of [
    ['EngineErrorCopy.kt', ktCopy],
    ['EngineErrorLogic.kt', ktLogic],
    ['EngineErrorScreen.kt', ktScreen],
    ['DownloadFolder.kt', shared],
    ['EngineErrorLogicTest.kt', ktTest],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  const allCodes = /val ALL_CODES: List<String> = listOf\(([\s\S]*?)\n\s*\)/.exec(ktTest)?.[1] ?? '';
  const testCodes = new Set([...allCodes.matchAll(/"([A-Z][A-Z0-9_]+)"/g)].map((m) => m[1]));
  const union = errorCodes();
  const missing = [...union].filter((c) => !testCodes.has(c));
  const extra = [...testCodes].filter((c) => !union.has(c));
  check(`the JUnit test covers every EngineErrorCode (${union.size})`, missing.length === 0 && extra.length === 0, `missing ${missing.join(', ')} extra ${extra.join(', ')}`);
  check('the JUnit test loops over every code', /for \(code in ALL_CODES\)/.test(ktTest));
  check('the JVM runner compiles the pure files and runs the test', /EngineErrorLogicTest/.test(read('scripts/test-compose-engine-error-jvm.js')));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-engine-error|ui|'));
  check('the JVM check is the ui area', read('scripts/run-checks.js').includes('test-compose-engine-error-jvm|ui|'));
  check('both checks run in npm test', read('package.json').includes('node scripts/test-compose-engine-error.js') && read('package.json').includes('node scripts/test-compose-engine-error-jvm.js'));

  console.log(failed === 0 ? '\ncompose engine-error: all checks passed' : `\ncompose engine-error: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
