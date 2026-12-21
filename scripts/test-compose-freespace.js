#!/usr/bin/env node
/**
 * Parity between the Compose Free up space screen (ui/screens/freespace) and the React Native
 * original (app/free-space.tsx plus the shared parts it reads: components/transfers/DeleteSheet.tsx,
 * components/transfers/freeSpace.ts, components/ui/Screen.tsx and constants/copy.ts).
 *
 * It checks the copy string by string, the sections in order, the states, the accessibility
 * contract (checkbox rows, labels, 44 dp targets, live regions) and that the screen has one
 * source each: the transfers store for rows, FreeSpaceState for the space answer, StorageGuard
 * for the reserve, no kv read of its own and no hex outside the theme.
 *
 * Compose is not installed everywhere, so this is a source-level contract: it never renders
 * Compose. The pure decisions are executed by FreeSpaceLogicTest and FreeSpaceStateTest, and
 * scripts/test-compose-freespace-compile.js compiles the composable against the cached artifacts.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/freespace';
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

const rnScreen = read('app/free-space.tsx');
const rnCopy = read('constants/copy.ts');
const rnDelete = read('components/transfers/DeleteSheet.tsx');
const rnFreeSpace = read('components/transfers/freeSpace.ts');
const rnScreenShell = read('components/ui/Screen.tsx');
const rnSources = [rnScreen, rnCopy, rnDelete, rnFreeSpace, rnScreenShell].join('\n');

const ktCopy = read(`${SCREEN}/FreeSpaceCopy.kt`);
const ktLogic = read(`${SCREEN}/FreeSpaceLogic.kt`);
const ktScreen = read(`${SCREEN}/FreeSpaceScreen.kt`);
const ktData = read(`${DATA}/FreeSpaceState.kt`);
const ktGuard = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/service/StorageGuard.kt');
const ktAll = [ktCopy, ktLogic, ktScreen, ktData].join('\n');

// --- copy: the same words ----------------------------------------------------------------
console.log('Copy: the same words');
const inventory = [
  'Go back',
  'Free up space',
  'Free now',
  'Kept free for your phone',
  '—',
  'Paused: phone storage is almost full',
  'Finished downloads, largest first',
  'Nothing finished to remove',
  'Finished torrents and downloads show up here, largest first.',
  'Remove and delete files',
  'Select all',
  'Select none',
  "Couldn't remove everything. Try again.",
  'Downloaded files can stay on your device or be deleted too.',
  'Delete files',
  'Keep files',
  'Cancel',
  'This permanently deletes the downloaded files.',
  '1 transfer',
  'transfers',
];
const missingRn = inventory.filter((s) => !rnSources.includes(s));
const missingKt = inventory.filter((s) => !(ktAll + ktGuard).includes(s));
check(
  `every screen string is in both sources (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
  missingRn.length === 0 && missingKt.length === 0,
);

const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
const strayConsts = consts.filter(([, value]) => !rnSources.includes(value));
check(
  `every FreeSpaceCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
  strayConsts.length === 0,
);
const unusedConsts = consts.filter(([name]) => !new RegExp(`FreeSpaceCopy\\.${name}\\b`).test(ktAll));
check(
  `every FreeSpaceCopy const is used${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
  unusedConsts.length === 0,
);

// The strings built from values: the RN template and the Kotlin one say the same thing.
console.log('Copy: the same templates');
check(
  'the remove button counts items',
  /storageCopy\.removeSelected\(selected\.size\)/.test(rnScreen) &&
    /removeSelected: \(n: number\) => `Remove and delete \$\{n\} \$\{n === 1 \? 'item' : 'items'\}`/.test(rnCopy) &&
    /fun removeSelected\(n: Int\): String = "Remove and delete \$n \$\{itemNoun\(n\)\}"/.test(ktCopy),
);
check(
  "the notice counts items: 'Removed 1 item.', 'Removed 2 items.'",
  /removed: \(count: number\) => `Removed \$\{count\} \$\{count === 1 \? 'item' : 'items'\}\./.test(rnCopy) &&
    /fun removed\(n: Int\): String = "Removed \$n \$\{itemNoun\(n\)\}\."/.test(ktCopy) &&
    /fun itemNoun\(n: Int\): String = if \(n == 1\) "item" else "items"/.test(ktCopy),
);
check(
  'the sheet counts transfers: 1 transfer, N transfers',
  /const noun = count === 1 \? '1 transfer' : `\$\{count\} transfers`/.test(rnDelete) &&
    /fun transferCount\(n: Int\): String = if \(n == 1\) "1 transfer" else "\$n transfers"/.test(ktCopy),
);
check(
  'the sheet titles: Remove N transfers? and Delete N transfers and files?',
  /title=\{`Remove \$\{noun\}\?`\}/.test(rnDelete) &&
    /title=\{`Delete \$\{noun\} and files\?`\}/.test(rnDelete) &&
    /fun removeTitle\(n: Int\): String = "Remove \$\{transferCount\(n\)\}\?"/.test(ktCopy) &&
    /fun deleteTitle\(n: Int\): String = "Delete \$\{transferCount\(n\)\} and files\?"/.test(ktCopy),
);
check(
  'the sheet names the size only when there is one',
  /const size = bytes > 0 \? formatBytes\(bytes\) : null/.test(rnDelete) &&
    /fun deleteSheetSize\(bytes: Long\): String\? = if \(bytes > 0\) formatBytes\(bytes\) else null/.test(ktLogic) &&
    /if \(size != null\) "This permanently deletes \$size from your device\."/.test(ktCopy) &&
    /fun deleteSize\(size: String\): String = "Delete \$size"/.test(ktCopy),
);

// --- layout: the same sections in the same order ------------------------------------------
console.log('Layout: the same sections in the same order');
const order = [
  ['header with back', 'Header(onBack = { navigation.back() })'],
  ['free now and the reserve', 'Summary(free = free, reserve = reserve, low = low)'],
  ['the low-space line', 'if (low) {'],
  ['the empty block', 'EmptyBlock(icon = "folder"'],
  ['the list head', 'ListHead('],
  ['the finished list', 'LazyColumn('],
  ['the result line', 'notice.orEmpty(),'],
  ['the remove bar', 'if (chosen.isNotEmpty()) {'],
  ['the delete sheet', 'DeleteSheet('],
];
let last = -1;
let inOrder = true;
for (const [name, marker] of order) {
  const at = ktScreen.indexOf(marker);
  if (at < 0 || at < last) inOrder = false;
  if (at >= 0) last = at;
}
check(`the screen has the ${order.length} sections in the RN order`, inOrder);

// --- states ------------------------------------------------------------------------------
console.log('States: the same ones');
check('unknown space reads as a dash, never a number', /bytes\?\.let\(::formatBytes\) \?: FreeSpaceCopy\.unknown/.test(ktScreen));
check('the free value turns danger only when low', /if \(danger\) colors\.danger else colors\.text/.test(ktScreen) && /danger = low/.test(ktScreen));
check('low is free under the reserve', /internal fun isLow\(free: Long\?, reserve: Long\?\): Boolean = free != null && reserve != null && free < reserve/.test(ktLogic));
check('nothing finished shows the empty block', /if \(rows\.isEmpty\(\)\)/.test(ktScreen) && /EmptyBlock\(icon = "folder", title = FreeSpaceCopy\.emptyTitle, body = FreeSpaceCopy\.emptyBody\)/.test(ktScreen));
check('select all flips to select none', /if \(all\) FreeSpaceCopy\.selectNone else FreeSpaceCopy\.selectAll/.test(ktScreen) && /all = allSelected\(rows, selected\)/.test(ktScreen));
check('the remove bar follows the selection', /label = FreeSpaceCopy\.removeSelected\(chosen\.size\)/.test(ktScreen));
check('the sheet asks again before deleting files', /var confirming by remember \{ mutableStateOf\(false\) \}/.test(ktScreen) && /onConfirm\(true\)/.test(ktScreen) && /onConfirm\(false\)/.test(ktScreen));
check('space is read again when the list changes', /LaunchedEffect\(rows\.size\) \{[\s\S]{0,300}?freeSpaceOf\(host\.readFreeSpace\(\)\)/.test(ktScreen) && /catch \(_: Throwable\) \{\s*\n\s*null/.test(ktScreen));
check('a failed removal says so in plain English', /notice = if \(done == picked\.size\) FreeSpaceCopy\.removed\(done\) else FreeSpaceCopy\.removeFailed/.test(ktScreen));

// --- accessibility -----------------------------------------------------------------------
console.log('Accessibility: the same roles, labels and states');
check('a finished row is one checkbox', /toggleable\(/.test(ktScreen) && /role = Role\.Checkbox/.test(ktScreen));
check('the row speaks the name and the size', /contentDescription = "\$\{row\.name\}, \$size"/.test(ktScreen));
check('the row text and box are hidden from the tree', /KitText\(\s*\n\s*row\.name,[\s\S]*?Modifier\.a11yHidden\(\)/.test(ktScreen) && /\.a11yHidden\(\),\s*\n\s*contentAlignment = Alignment\.Center/.test(ktScreen));
check('the trash button names the file it removes', /accessibilityLabel = "\$\{FreeSpaceCopy\.removeAction\}: \$\{row\.name\}"/.test(ktScreen));
check('the header title is a heading', /\.semantics \{ heading\(\) \}/.test(ktScreen));
check('the row keeps a 56 dp target', /heightIn\(min = 56\.dp\)/.test(ktScreen));
check('buttons come from the kit', /import com\.maglev\.engine\.ui\.kit\.Button/.test(ktScreen) && /import com\.maglev\.engine\.ui\.kit\.IconButton/.test(ktScreen));
const lowBlock = ktScreen.slice(ktScreen.indexOf('if (low) {'), ktScreen.indexOf('if (rows.isEmpty())'));
const noticeBlock = ktScreen.slice(ktScreen.indexOf('notice.orEmpty(),'), ktScreen.indexOf('if (chosen.isNotEmpty())'));
check('the new warnings are announced', /liveRegion = LiveRegionMode\.Polite/.test(lowBlock) && /liveRegion = LiveRegionMode\.Polite/.test(noticeBlock));

// --- theme only --------------------------------------------------------------------------
console.log('Theme only, no second store');
const screenNoComments = strip(ktAll);
check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
check('no raw Color literal', !/Color\(0x/.test(screenNoComments));
check('colours come from MaglevTheme', /MaglevTheme\.colors/.test(ktScreen) && !/Color\.(?!Transparent)\w+/.test(strip(ktScreen).replace(/MaglevTheme\.colors/g, '')));

// --- one source of truth -----------------------------------------------------------------
console.log('One source of truth');
check('the rows come from the host transfers store', /transfers: TransfersStore/.test(ktScreen) && /transfers\.state\.collectAsState\(\)/.test(ktScreen));
check('the space answer is mapped by the data layer', /freeSpaceOf\(/.test(ktScreen) && /internal fun freeSpaceOf\(/.test(ktData));
check('the reserve is the storage guard', /StorageGuard\.reserve\(/.test(ktLogic) && !/500L \* 1024|1024L \* 1024 \* 1024/.test(ktLogic));
check('the screen reads no kv store of its own', !/KvStore|maglev_settings/.test(ktAll));
check('the engine calls go through the host interface', /internal interface FreeSpaceHost/.test(ktScreen) && /host\.readFreeSpace\(\)/.test(ktScreen) && /host\.deleteTorrent\(/.test(ktScreen) && /host\.removeDownload\(/.test(ktScreen));
check('the host interface is the engine, one call per action', /EngineHost\.freeSpace\(\)/.test(read(`${NAV}/ComposeScreens.kt`)) && /EngineHost\.deleteTorrent\(id, deleteFiles\)/.test(read(`${NAV}/ComposeScreens.kt`)) && /EngineHost\.removeDownload\(id, deleteFiles\)/.test(read(`${NAV}/ComposeScreens.kt`)));

// --- files and wiring --------------------------------------------------------------------
console.log('Files and wiring');
for (const [name, src] of [
  ['FreeSpaceCopy.kt', ktCopy],
  ['FreeSpaceLogic.kt', ktLogic],
  ['FreeSpaceScreen.kt', ktScreen],
  ['FreeSpaceState.kt', ktData],
]) {
  check(`${name}: balanced brackets`, balanced(src));
}
check('the screen is registered at its route', /"\/free-space" to ComposeScreen/.test(read(`${NAV}/ComposeScreens.kt`)));
check('the screen route exists in the registry', /Destination\("\/free-space"/.test(read(`${NAV}/RouteRegistry.kt`)));
check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-freespace|ui|'));
check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-freespace.js'));
check('the JVM suite runs in npm test', read('package.json').includes('node scripts/test-compose-freespace-jvm.js'));
check('the compile check runs in npm test', read('package.json').includes('node scripts/test-compose-freespace-compile.js'));

console.log('The pure contract is a JUnit test');
const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/freespace/FreeSpaceLogicTest.kt';
check('FreeSpaceLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
for (const name of ['finished rows', 'selection counts', 'select all', 'usable free', 'the reserve', 'low means', 'bytes read', 'delete sheet']) {
  check(`the logic test covers ${name}`, test.includes(name));
}
const dataTest = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/FreeSpaceStateTest.kt';
check('FreeSpaceStateTest.kt exists', fs.existsSync(path.join(ROOT, dataTest)));

console.log(failed === 0 ? '\ncompose free space: all checks passed' : `\ncompose free space: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
