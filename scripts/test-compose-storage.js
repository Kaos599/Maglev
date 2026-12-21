#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Storage screen (ui/screens/settings/storage) and the
 * React Native original (app/settings/storage.tsx plus the shared parts it reads:
 * components/settings/SettingsParts.tsx, RenameTypeFolderSheet.tsx, constants/copy.ts and
 * modules/maglev-engine/src/sortFolders.ts).
 *
 * It checks the copy string by string, the section order, the setting keys the screen reads and
 * writes, the accessibility contract (labels, disabled rows, banner actions, the sheet's field
 * and buttons, 44 dp kit targets) and that storage has one source: the SettingsStore and the
 * host's data, no kv read of its own, no hex outside the theme.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions are executed by the JUnit suite that
 * scripts/test-compose-storage-jvm.js runs.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/storage';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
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

/** A copy template with its interpolation names erased, so RN `${x}` and Kotlin `$x` compare. */
function template(text) {
  return text.replace(/\$\{[^}]+\}/g, '{}').replace(/\$[A-Za-z_]\w*/g, '{}').replace(/\\"/g, '"');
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

const rnScreen = read('app/settings/storage.tsx');
const rnCopy = read('constants/copy.ts');
const rnParts = read('components/settings/SettingsParts.tsx');
const rnRename = read('components/settings/RenameTypeFolderSheet.tsx');
const rnSort = read('modules/maglev-engine/src/sortFolders.ts');
const rnSources = [rnScreen, rnCopy, rnParts, rnRename, rnSort].join('\n');

const ktCopy = read(`${SCREEN}/StorageCopy.kt`);
const ktLogic = read(`${SCREEN}/StorageLogic.kt`);
const ktScreen = read(`${SCREEN}/StorageScreen.kt`);
const ktRename = read(`${SCREEN}/RenameTypeFolderSheet.kt`);
const ktPage = read(`${SCREEN}/../SettingsPage.kt`);
const ktAll = [ktCopy, ktLogic, ktScreen, ktRename, ktPage].join('\n');
const ktSettings = read(`${DATA}/SettingsState.kt`);
const ktStorage = read(`${DATA}/StorageState.kt`);

// --- copy: the per-type lists -----------------------------------------------------------------
console.log('Copy: the same words, the same order');
const sortBlock = block(rnCopy, 'export const sortByTypeCopy = {', '} as const;');
const rnSubtitles = pairs(block(sortBlock, 'subtitles: {', '},'), /(\w+): '([^']+)'/g);
const ktSubtitles = pairs(block(ktCopy, 'val subtitles:', 'val examples:'), /"(\w+)" to "([^"]+)"/g);
check(
  `the seven type subtitles are the RN ones (${rnSubtitles.length})`,
  JSON.stringify(rnSubtitles) === JSON.stringify(ktSubtitles),
  `RN ${JSON.stringify(rnSubtitles)} KT ${JSON.stringify(ktSubtitles)}`,
);
const rnExamples = pairs(block(sortBlock, 'examples: {', '},'), /(\w+): '([^']+)'/g);
const ktExamples = pairs(block(ktCopy, 'val examples:', 'fun renameTitle'), /"(\w+)" to "([^"]+)"/g);
check(
  `the seven rename examples are the RN ones (${rnExamples.length})`,
  JSON.stringify(rnExamples) === JSON.stringify(ktExamples),
  `RN ${JSON.stringify(rnExamples)} KT ${JSON.stringify(ktExamples)}`,
);

// The templates the screen builds at run time.
const rnTemplates = [
  'Rename the ${folderName} folder',
  '${otherName} already uses this name.',
  'Use "${def}"',
  '${folderName} folder can\'t be used',
  'New downloads for this type go straight into ${rootName} instead. Rename the folder or check it in Files.',
].map(template);
/** The string a single-expression `fun name(...): String` returns. */
function ktFun(name) {
  const m = new RegExp(`fun ${name}\\([^)]*\\): String =\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(ktCopy);
  return m ? m[1] : '';
}
const ktTemplates = ['renameTitle', 'renameTakenError', 'useDefault', 'unwritableTitle', 'unwritableBody'].map((name) => template(ktFun(name)));
check(
  'every run-time string keeps the RN template',
  rnTemplates.every((t) => ktTemplates.includes(t)),
  `RN ${JSON.stringify(rnTemplates)} KT ${JSON.stringify(ktTemplates)}`,
);

// --- copy: the screen's strings ---------------------------------------------------------------
const inventory = [
  'Storage', 'Download folder', 'Files are saved to the default folder.', 'Files are copied there when they finish.',
  'Files are saved straight to this folder.', 'Change folder', 'Use default folder',
  'Sort by type', 'New downloads go into a folder for their type, like Videos or Music.',
  'Type folders', 'Only new downloads. Files you have stay where they are.', 'Turn on Sort by type to rename these.',
  'Saved folders', 'Folders you picked for one download',
  'Hide from gallery', "Gallery apps won't list Maglev's downloads.",
  'Turn it off and new files show in gallery apps at once. Older ones can take a while to appear.',
  'Folder access lost', 'Maglev can no longer write to your chosen folder.', 'Pick again',
  'Files are saved in app storage', 'Choose a folder to save them where your file manager can see them.', 'Choose folder',
  'Retry', 'Rename', 'Download folder updated.', 'Using the default download folder.',
  "Couldn't open the folder picker. Try again.", "Couldn't reset the download folder. Try again.",
  'Folder name', 'Files already in the old folder stay there.', 'Cancel', 'Enter a folder name.',
];
const missingRn = inventory.filter((s) => !rnSources.includes(s));
const missingKt = inventory.filter((s) => !ktAll.includes(s));
check(
  `every screen string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
  missingRn.length === 0 && missingKt.length === 0,
);

const consts = [...ktCopy.matchAll(/const val (\w+) = "((?:[^"\\]|\\.)*)"/g)].map((m) => [m[1], m[2].replace(/\\"/g, '"')]);
const strayConsts = consts.filter(([, value]) => !rnSources.includes(value));
check(
  `every StorageCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
  strayConsts.length === 0,
);
const screenFiles = [ktScreen, ktRename, ktLogic].join('\n');
const unusedConsts = consts.filter(([name]) => !new RegExp(`StorageCopy\\.${name}\\b`).test(screenFiles));
check(
  `every StorageCopy const is used by the screen${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
  unusedConsts.length === 0,
);

// --- the setting keys -------------------------------------------------------------------------
console.log('Settings: the same keys, one source');
const rnKeys = ['downloadFolder', 'sortByType', 'folders', 'savedFolders', 'hideFromGallery'];
check('the screen touches the five storage keys', rnKeys.every((k) => rnScreen.includes(k)));
const ktFields = [...ktStorage.matchAll(/val (\w+): (?:String|Boolean|UiDownloadFolder|Map|List|Int)/g)].map((m) => m[1]);
const fieldOf = { downloadFolder: 'downloadFolder', sortByType: 'sortByTypeEnabled', folders: 'sortFolders', savedFolders: 'savedFolders', hideFromGallery: 'hideFromGallery' };
check(
  'every key the RN screen touches is a UiStorage field',
  rnKeys.every((k) => ktFields.includes(fieldOf[k])),
  rnKeys.filter((k) => !ktFields.includes(fieldOf[k])).join(', '),
);
check(
  'every field is read from the payload',
  /settings\["downloadFolder"\]/.test(ktStorage) &&
    /storage\?\.get\("sortByType"\)/.test(ktStorage) &&
    /storage\?\.get\("savedFolders"\)/.test(ktStorage) &&
    /storage\?\.get\("hideFromGallery"\)/.test(ktStorage),
);
check(
  'every field is written back, keeping the rest',
  /body\["downloadFolder"\]/.test(ktSettings) &&
    /storageMap\["sortByType"\]/.test(ktSettings) &&
    /storageMap\["savedFolders"\]/.test(ktSettings) &&
    /storageMap\["hideFromGallery"\]/.test(ktSettings),
);
check('the screen writes through updateStorage()', /settings\.updateStorage \{/.test(ktScreen));
check('the screen has no second settings source', !/KvStore|maglev_settings|SETTINGS_KEY/.test([ktScreen, ktRename, ktLogic].join('\n')));
check('the screen takes the host SettingsStore', /settings: SettingsStore/.test(ktScreen) && /ComposeData\.settings/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
check('the storage status comes from the host data', /statusStore: StorageStatusStore/.test(ktScreen) && /ComposeData\.storageStatus/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
check('the engine event feeds the status store', /"onStorageStatus" -> \{[\s\S]{0,200}storageStatus\.onStatus\(body\)/.test(read(`${DATA}/ComposeData.kt`)) && /engineStatus\.onStorageStatus\(body\)/.test(read(`${DATA}/ComposeData.kt`)));
check('the host owns the picker and the engine calls', /StorageActions/.test(ktScreen) && /class ComposeStorageActions/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
check('the folder pick is one implementation', /FolderPick\.apply\(/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')) && /FolderPick\.apply\(c, tree, saves\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt')));

// Every data import names something ui/data declares: without a compiler, a moved class would
// otherwise only fail in the Gradle build.
const dataDeclarations = new Set(
  ['SortFolders.kt', 'StorageState.kt', 'SettingsState.kt', 'SettingsStore.kt', 'ComposeData.kt']
    .flatMap((f) => [...read(`${DATA}/${f}`).matchAll(/^(?:internal\s+)?(?:data\s+|sealed\s+|enum\s+)?(?:class|interface|object|fun|val|const val)\s+(\w+)/gm)].map((m) => m[1])),
);
const dataImports = [...[ktScreen, ktRename].join('\n').matchAll(/import com\.maglev\.engine\.ui\.data\.(\w+)/g)].map((m) => m[1]);
check(
  `every ui.data import is declared there (${dataImports.length})${dataImports.filter((n) => !dataDeclarations.has(n)).length ? ' (missing: ' + dataImports.filter((n) => !dataDeclarations.has(n)).join(', ') + ')' : ''}`,
  dataImports.every((n) => dataDeclarations.has(n)),
);

// --- order ------------------------------------------------------------------------------------
console.log('Layout: the same sections in the same order');
const order = [
  ['storage banner', ['{storageStatus?.safLost ?', 'val banner = storageBanner(']],
  ['error banner', ['{error ? (', 'error?.let { current ->']],
  ['download folder card', ['title="Download folder"', 'title = StorageCopy.downloadFolder']],
  ['folder caption', ['<Caption>{caption}</Caption>', 'StorageCaption(folderCaption(']],
  ['change folder button', ['label="Change folder"', 'Button(StorageCopy.changeFolder']],
  ['use default button', ['label="Use default folder"', 'Button(StorageCopy.useDefaultFolder']],
  ['sort by type card', ['sortByTypeCopy.toggle.title', 'title = StorageCopy.sortByType']],
  ['type folders section', ['title="Type folders"', 'SectionHeader(StorageCopy.typeFolders)']],
  ['saved folders card', ['savedFoldersCopy.title', 'title = StorageCopy.savedFolders']],
  ['hide from gallery card', ['hideCopy.title', 'title = StorageCopy.hideFromGallery']],
  ['hide caption', ['{hideCopy.caption}', 'StorageCaption(StorageCopy.hideFromGalleryCaption)']],
];
let last = -1;
let inOrder = true;
for (const [name, [rnMarker, ktMarker]] of order) {
  const at = ktScreen.indexOf(ktMarker);
  if (!rnScreen.includes(rnMarker) || at < 0 || at < last) inOrder = false;
  if (at >= 0) last = at;
}
check(`the screen has the ${order.length} sections in the RN order`, inOrder);
check('the rename sheet is a sheet over the page', /RenameTypeFolderSheet\(/.test(ktScreen) && /Sheet\(/.test(ktRename));

// --- accessibility ----------------------------------------------------------------------------
console.log('Accessibility: the same labels, states and actions');
check('Sort by type: the toggle is labelled with the row title', /accessibilityLabel=\{sortByTypeCopy\.toggle\.title\}/.test(rnScreen) && /accessibilityLabel = StorageCopy\.sortByType/.test(ktScreen));
check('Hide from gallery: the toggle is labelled with the row title', /accessibilityLabel=\{hideCopy\.title\}/.test(rnScreen) && /accessibilityLabel = StorageCopy\.hideFromGallery/.test(ktScreen));
check('the two toggles are the kit Toggle (Role.Switch)', (ktScreen.match(/Toggle\(/g) || []).length === 2 && /role = Role\.Switch/.test(read(`${KIT}/Toggle.kt`)));
check('the folder row opens the picker', /onPress=\{change\}/.test(rnScreen) && /onPress = change/.test(ktScreen));
check('the type rows are disabled with the switch but keep their place', /disabled=\{!sortByType\.enabled\}/.test(rnScreen) && /disabled = !storage\.sortByTypeEnabled/.test(ktScreen));
check('Retry repeats the action that failed', /error\.kind === 'reset' \? useDefault : change/.test(rnScreen) && /if \(current\.kind == StorageErrorKind\.Reset\) useDefault else change/.test(ktScreen));
check('the banners carry their action labels', ['pickAgain', 'chooseFolder', 'unwritableAction'].every((k) => new RegExp(`actionLabel = StorageCopy\\.${k}`).test(ktScreen)));
check('the saved folders row shows the count and opens the list', /value=\{String\(settings\.storage\.savedFolders\.length\)\}/.test(rnScreen) && /value = storage\.savedFolders\.size\.toString\(\)/.test(ktScreen) && /Href\.Path\("\/settings\/saved-folders"\)/.test(ktScreen));
check('the saved folders route exists', /"\/settings\/saved-folders"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
check('the sheet field is labelled and focuses when it opens', /accessibilityLabel=\{copy\.renameSheet\.label\}/.test(rnRename) && /onOpened=\{focusField\}/.test(rnRename) && /accessibilityLabel = StorageCopy\.renameLabel/.test(ktRename) && /onOpened = \{ focus\.requestFocus\(\) \}/.test(ktRename));
check('the sheet field caps at 64 characters', /maxLength=\{64\}/.test(rnRename) && /SORT_FOLDER_MAX_LENGTH = 64/.test(ktRename) && /raw\.length <= SORT_FOLDER_MAX_LENGTH/.test(ktRename));
check('Rename is disabled until the name is valid', /disabled=\{!validation\.ok\}/.test(rnRename) && /disabled = validation !is SortFolderValidation\.Ok/.test(ktRename));
check('the sheet shows the same three buttons', /copy\.renameSheet\.cancel/.test(rnRename) && /copy\.renameSheet\.useDefault\(defaultName\)/.test(rnRename) && /copy\.renameSheet\.rename/.test(rnRename) && /StorageCopy\.cancel/.test(ktRename) && /StorageCopy\.useDefault\(defaultName\)/.test(ktRename) && /StorageCopy\.rename,/.test(ktRename));
check('Use default is offered only while the name differs', /showUseDefault \?/.test(rnRename) && /if \(showUseDefault\(currentName, defaultName\)\)/.test(ktRename));
check('rows and toggles are 44 dp kit targets', /heightIn\(min = 56\.dp\)/.test(read(`${KIT}/ListRow.kt`)) && /size\(MIN_TOUCH_DP\.dp\)/.test(read(`${KIT}/Toggle.kt`)));
check('the screen draws no pressable of its own', !/\bclickable\(/.test(strip(ktScreen)) && !/\bPressableScale\(/.test(strip(ktScreen)));

// --- theme only -------------------------------------------------------------------------------
console.log('Theme only, no second store');
const screenNoComments = strip(ktAll);
check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
check('no raw Color literal', !/Color\(0x/.test(screenNoComments));
check('the screen uses the kit primitives', ['Banner(', 'Button(', 'ListRow(', 'SectionHeader(', 'Toggle('].every((k) => ktScreen.includes(k)));

// --- files and wiring -------------------------------------------------------------------------
console.log('Files and wiring');
for (const [name, src] of [
  ['StorageCopy.kt', ktCopy], ['StorageLogic.kt', ktLogic], ['StorageScreen.kt', ktScreen], ['RenameTypeFolderSheet.kt', ktRename],
  ['StorageState.kt', ktStorage], ['SettingsState.kt', ktSettings], ['SortFolders.kt', read(`${DATA}/SortFolders.kt`)],
  ['SortConfig.kt', read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/SortConfig.kt')],
  ['FolderPick.kt', read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/FolderPick.kt')],
]) {
  check(`${name}: balanced brackets`, balanced(src));
}
check('the screen is registered at its route', /"\/settings\/storage" to ComposeScreen/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
check('the screen route exists in the registry', /Destination\("\/settings\/storage"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-storage|ui|'));
check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-storage.js'));
check('the JVM suite runs in npm test', read('package.json').includes('node scripts/test-compose-storage-jvm.js'));

console.log('The pure contract is a JUnit test');
const testFiles = [
  'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/storage/StorageLogicTest.kt',
  'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/SortFoldersTest.kt',
  'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/StorageSettingsTest.kt',
  'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/StorageStateTest.kt',
  'modules/maglev-engine/android/src/test/java/com/maglev/engine/storage/SortConfigTest.kt',
];
for (const file of testFiles) check(`${path.basename(file)} exists`, fs.existsSync(path.join(ROOT, file)));
const logicTest = read(testFiles[0]);
for (const name of ['friendly path', 'caption', 'unwritable folder', 'banner precedence', 'rename error', 'use default', 'type folder rows']) {
  check(`the logic test covers ${name}`, logicTest.includes(name));
}

console.log(failed === 0 ? '\ncompose storage: all checks passed' : `\ncompose storage: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
