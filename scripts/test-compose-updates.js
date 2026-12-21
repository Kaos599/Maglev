#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Updates screen
 * (ui/screens/settings/updates + the update model in ui/data) and the React Native original
 * (app/settings/updates.tsx plus the shared parts it reads: constants/copy.ts,
 * components/settings/SettingsParts.tsx, components/settings/updates/useHasUpdate.ts,
 * utils/update/{machine,check,rules}.ts, utils/prefs/{update,lists}.ts, utils/lists/machine.ts,
 * utils/feeds.ts and constants/format.ts).
 *
 * It checks the copy string by string (consts, the templated lines and the refusals map), the
 * option lists, the section order, the two kv keys the screen reads and writes, the
 * accessibility contract (roles, labels, selected state, hidden inner text, the disabled
 * network action), and that the update state has one source: the hosted UpdatesStore, no kv
 * read or updater call in the screen, no hex outside the theme.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by UpdatesLogicTest,
 * UpdateStateTest, UpdatePrefsStateTest and ListsStateTest under JUnit.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/updates';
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

/** Every quoted string or template in a fragment, with a leading/trailing space dropped. */
function quoted(src) {
  const out = [];
  for (const m of src.matchAll(/`([^`]*)`|'([^']*)'|"([^"]*)"/g)) {
    const s = m[1] ?? m[2] ?? m[3] ?? '';
    if (s.trim()) out.push(s.trim());
  }
  return out;
}

/**
 * The text of a templated line with its holes removed: `${x}` in TypeScript and `$x` in Kotlin
 * both become `#`, so the fixed words can be compared.
 */
function templateText(line) {
  return line.replace(/\$\{[^}]*\}/g, '#').replace(/\$[A-Za-z_]\w*/g, '#');
}

/** A Kotlin function's body: to the blank line or the next 4-space member after it. */
function kotlinFunction(src, name) {
  const start = src.indexOf(`fun ${name}(`);
  if (start < 0) return '';
  const rest = src.slice(start + 1);
  const end = rest.search(/\n\n|\n    (?:const val|fun|val|data class|object|mapOf)/);
  return src.slice(start, end < 0 ? start + 600 : start + 1 + end);
}

/** One property of an object literal, from `name:` to the next property at the same indent. */
function tsProp(src, name) {
  const m = new RegExp(`\\n(\\s*)${name}:`).exec(src);
  if (!m) return '';
  const start = m.index;
  const rest = src.slice(start + 1 + m[1].length + name.length + 1);
  const end = rest.search(/\n\s{2,}[A-Za-z_][\w]*[:(]|\n\s{2,}\}|\n\s{2,}\/\*\*/);
  return src.slice(start, end < 0 ? start + 800 : start + 1 + m[1].length + name.length + 1 + end);
}

(async () => {
  const rnScreen = read('app/settings/updates.tsx');
  const rnCopy = read('constants/copy.ts');
  const rnParts = read('components/settings/SettingsParts.tsx');
  const rnHasUpdate = read('components/settings/updates/useHasUpdate.ts');
  const rnMachine = read('utils/update/machine.ts');
  const rnCheck = read('utils/update/check.ts');
  const rnRules = read('utils/update/rules.ts');
  const rnUpdatePrefs = read('utils/prefs/update.ts');
  const rnListPrefs = read('utils/prefs/lists.ts');
  const rnListsMachine = read('utils/lists/machine.ts');
  const rnFeeds = read('utils/feeds.ts');
  const rnFormat = read('constants/format.ts');
  const rnSources = [rnScreen, rnCopy, rnParts, rnHasUpdate, rnMachine, rnCheck, rnRules, rnUpdatePrefs, rnListPrefs, rnListsMachine, rnFeeds, rnFormat].join('\n');

  const ktCopy = read(`${SCREEN}/UpdatesCopy.kt`);
  const ktLogic = read(`${SCREEN}/UpdatesLogic.kt`);
  const ktScreen = read(`${SCREEN}/UpdatesScreen.kt`);
  const ktModel = read(`${DATA}/UpdateState.kt`);
  const ktPrefs = read(`${DATA}/UpdatePrefsState.kt`);
  const ktLists = read(`${DATA}/ListsState.kt`);
  const ktStore = read(`${DATA}/UpdatesStore.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen, ktModel, ktPrefs, ktLists, ktStore].join('\n');
  const updateBlock = block(rnCopy, 'export const updateCopy = {', '} as const;');
  const listsBlock = block(rnCopy, 'export const listsCopy = {', '} as const;');
  const highlightBlock = block(rnCopy, 'export const highlightCopy = {', '} as const;');
  const checkBlock = block(updateBlock, 'check: {', '  },');
  const cardBlock = block(updateBlock, 'card: {', '  },');
  const noticesBlock = block(updateBlock, 'notices: {', '  },');
  const adBlock = block(listsBlock, 'adList: {', '},');
  const sourcesBlock = block(listsBlock, 'sources: {', '},');
  const valuesBlock = block(listsBlock, 'values: {', '},');

  // --- copy: every const ----------------------------------------------------------------
  console.log('Copy: the same words, the same order');
  const consts = [...ktCopy.matchAll(/const val (\w+) =\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]);
  // Exact, not a substring: every RN quoted string or template, with the screen's JSX text.
  const rnExact = new Set([...quoted(strip(rnScreen)), ...quoted(strip(updateBlock)), ...quoted(strip(listsBlock)), ...quoted(strip(highlightBlock)), ...quoted(strip(rnParts))]);
  const strayConsts = consts.filter(([name, value]) => !rnExact.has(value) && name !== 'releasesPageUrl');
  check(
    `every UpdatesCopy const is exactly an RN string (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    strayConsts.length === 0,
  );
  check('the releases page is the RN one', ktCopy.includes('"https://github.com/Kaos599/Maglev/releases/latest"') && rnScreen.includes('RELEASES_PAGE_URL') && read('utils/update/index.ts').includes("RELEASES_PAGE_URL = 'https://github.com/Kaos599/Maglev/releases/latest'"));
  const unusedConsts = consts.filter(([name]) => !new RegExp(`UpdatesCopy\\.${name}\\b`).test(ktAll));
  check(
    `every UpdatesCopy const is used by the screen${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    unusedConsts.length === 0,
  );

  // --- copy: the templated lines --------------------------------------------------------
  const templated = [
    ['checkBusy', checkBlock, 'busy'],
    ['newerAndroid', updateBlock, 'newerAndroid'],
    ['available', updateBlock, 'available'],
    ['downloadSize', cardBlock, 'downloadSize'],
    ['cardTitle', cardBlock, 'title'],
    ['noticeCheckFirstAt', noticesBlock, 'checkFirstAt'],
    ['adListUpdated', adBlock, 'updated'],
    ['sourcesUpdated', sourcesBlock, 'updated'],
    ['sourcesChecked', sourcesBlock, 'checked'],
    ['valueUpdatedSources', valuesBlock, 'updatedSources'],
  ];
  for (const [ktName, tsBlock, tsName] of templated) {
    const ktText = quoted(kotlinFunction(ktCopy, ktName)).map(templateText).sort();
    const tsText = quoted(tsProp(tsBlock, tsName)).map(templateText).sort();
    check(
      `${ktName} keeps the RN words`,
      ktText.length > 0 && JSON.stringify(ktText) === JSON.stringify(tsText),
      `RN ${JSON.stringify(tsText)} KT ${JSON.stringify(ktText)}`,
    );
  }

  // managedBy builds its last line from a nested choice, so the sentences and store names are compared.
  const managedRn = tsProp(updateBlock, 'managedBy');
  const managedKt = kotlinFunction(ktCopy, 'managedBy');
  const managedSentences = quoted(managedRn).filter((t) => t.startsWith('Updates come from') && !t.includes('${'));
  check(
    'managedBy has every RN branch',
    managedSentences.every((t) => managedKt.includes(t)) &&
      ['F-Droid', 'Obtainium', 'Google Play'].every((store) => managedRn.includes(`'${store}'`) && managedKt.includes(store)),
    `RN ${JSON.stringify(quoted(managedRn))} KT ${JSON.stringify(quoted(managedKt))}`,
  );

  // --- copy: the modes and the refusals -------------------------------------------------
  const rnModes = [...block(rnCopy, 'modes: [', '],').matchAll(/\{ value: '(\w+)', title: '([^']+)', description: '([^']+)' \}/g)].map((m) => [m[1], m[2], m[3]]);
  const ktModes = [...ktCopy.matchAll(/UpdateModeOption\("(\w+)", "([^"]+)", "([^"]+)", "([^"]+)"\)/g)].map((m) => [m[1], m[2], m[3]]);
  check('the three modes keep the RN value, title and description, in order', JSON.stringify(rnModes) === JSON.stringify(ktModes), `RN ${JSON.stringify(rnModes)} KT ${JSON.stringify(ktModes)}`);
  const rnModeIcons = pairs(rnScreen, /(ask|download|auto): '([a-z-]+)'/g);
  const ktModeIcons = [...ktCopy.matchAll(/UpdateModeOption\("(\w+)", "[^"]+", "[^"]+", "([^"]+)"\)/g)].map((m) => [m[1], m[2]]);
  check('each mode keeps the RN icon', JSON.stringify(rnModeIcons) === JSON.stringify(ktModeIcons), `RN ${JSON.stringify(rnModeIcons)} KT ${JSON.stringify(ktModeIcons)}`);

  // Keys and values are quoted only when they hold an apostrophe; `pulled` is a bare key.
  const rnRefusals = [...block(rnCopy, 'refusals: {', '} as Record').matchAll(/(?:"([^"]+)"|'([^']+)'|([A-Za-z_][\w ]*)):\s*(?:'([^']*)'|"([^"]*)"),/g)].map((m) => [m[1] ?? m[2] ?? m[3], m[4] ?? m[5]]);
  const ktRefusals = pairs(block(ktCopy, 'val refusals', ')\n\n'), /"([^"]+)" to "([^"]+)",/g);
  check(
    `the refusals map keeps every RN reason and line (${rnRefusals.length})`,
    rnRefusals.length > 0 && JSON.stringify(rnRefusals) === JSON.stringify(ktRefusals),
    `RN ${rnRefusals.length} KT ${ktRefusals.length}`,
  );

  // --- copy: the screen's strings -------------------------------------------------------
  const inventory = [
    // The page and its section headers.
    'Updates', 'App', 'App version', 'When an update is found', 'Lists', 'Ad block list, search sources and trackers.',
    // The update row and the check row.
    'Update available', 'Check for updates', 'Checking…', "You're up to date", "Couldn't check. Try again.",
    "Couldn't verify the update information", "This build can't check for updates",
    'Check for updates another way', 'Use this only if the usual check fails. Maglev will ask first.',
    'Check without the signature?', 'Check GitHub', 'Cancel',
    'Check automatically', 'Once a day, Maglev asks GitHub for the latest version.',
    'Show new features after updates', 'A short card after a big update.',
    // The lists card.
    'Update lists automatically', 'Filter lists, search sources and trackers, once a day.',
    'Filter lists', 'Search sources and trackers', 'Check now', 'Checking', 'Built in', 'Up to date', 'Updated',
    "Couldn't check. Try again.", "The list didn't pass Maglev's checks, so it wasn't used.",
    'Your network settings block this download right now.',
    "The browser can't open on this phone, so the ad lists aren't used.",
    // The card.
    "What's new", 'No release notes.', 'Download', 'Later', 'Open network settings', 'Skip this version',
    'Check again', 'This is still the newest version.', "Couldn't check. Try again later.", 'Install', 'Try again',
    'Allow installs', 'Downloading', 'Waiting for Wi-Fi', 'Waiting for Wi-Fi. Wi-Fi only is on in Settings → Network.', 'Installing',
    'Confirm on the screen Android shows.',
    "This update didn't pass Maglev's checks, so it wasn't installed.",
    'To install updates, allow Maglev to install apps.',
    'Maglev closes to install. Tap the notice to open it again.',
    "Couldn't download the update. Try again.", "Can't download right now. Check your connection, then try again.",
    "There isn't enough space for the update.", "Android didn't install the update. Try again.",
    "This update can't install on this phone.", 'This update is no longer offered. Checking again.',
    'Android blocked the update. Tap to try again.', "Couldn't check the update again. Try again later.",
    "The install didn't finish. Tap Install to try again.",
    'Android asks you to confirm the first update. After that, updates can install on their own.',
    'Open GitHub',
    "Maglev normally offers only releases whose update information is signed. This check reads GitHub's release list instead. Maglev and Android still check that the file is ours and newer before it installs. It won't install on its own, and nothing it finds is remembered.",
    "Found without the update signature. Maglev still checks the file before it installs, and you'll confirm the install.",
    "This copy of Maglev was built by someone else, so it can't update itself. Install the version from GitHub once, and updates work from then on.",
    "This is a debug build, so it doesn't update itself.",
    'Wi-Fi only is on, so this waits for Wi-Fi. Connect to Wi-Fi, or change it in Settings → Network.',
    'VPN only is on, so this waits for a VPN. Turn on your VPN, or change it in Settings → Network.',
  ];
  const missingRn = inventory.filter((s) => !rnSources.includes(s));
  // The screen must USE each string, not just have it somewhere: a copy const is found by name
  // and must be referenced from the screen or the logic (the copy file alone proves nothing).
  const ktUi = [ktScreen, ktLogic, ktModel, ktStore, ktLists, ktPrefs].join('\n');
  const namesByValue = new Map();
  for (const [name, value] of consts) namesByValue.set(value, [...(namesByValue.get(value) || []), name]);
  const missingKt = inventory.filter((str) => {
    const names = namesByValue.get(str);
    if (names) return !names.some((n) => new RegExp(`UpdatesCopy\\.${n}\\b`).test(ktUi));
    return !ktUi.includes(str);
  });
  check(
    `every screen string is ported and used (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not used in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
    missingRn.length === 0 && missingKt.length === 0,
  );

  // --- the saved preferences ------------------------------------------------------------
  console.log('Settings: the same kv keys, one source');
  check('the update prefs key is the RN one', /UPDATE_PREFS_KEY = "maglev\.update\.prefs\.v1"/.test(ktPrefs) && rnUpdatePrefs.includes("KEY = 'maglev.update.prefs.v1'"));
  check('the list prefs key is the RN one', /LIST_PREFS_KEY = "maglev\.lists\.prefs\.v1"/.test(ktPrefs) && rnListPrefs.includes("KEY = 'maglev.lists.prefs.v1'"));
  for (const field of ['updateMode', 'updateAutoCheck', 'showHighlights']) {
    check(`${field} is read from the payload and written one field at a time`, new RegExp(`"${field}"`).test(ktPrefs) && new RegExp(`writePref\\(UPDATE_PREFS_KEY, "${field}"`).test(ktStore));
  }
  check('listsAutoCheck is read and written the same way', /"listsAutoCheck"/.test(ktPrefs) && /writePref\(LIST_PREFS_KEY, "listsAutoCheck"/.test(ktStore));
  check('the three update modes are the RN ones', /UPDATE_MODES: List<String> = listOf\("ask", "download", "auto"\)/.test(ktPrefs) && rnUpdatePrefs.includes("['ask', 'download', 'auto']"));
  check('the mode default is download', /DEFAULT_UPDATE_MODE = "download"/.test(ktPrefs) && /updateMode: 'download'/.test(rnUpdatePrefs));
  check('the screen has no kv read of its own', !/KvStore|maglev\.update\.prefs|maglev\.lists\.prefs|JSONObject/.test(ktScreen));
  check('the store is the one writer of the payloads', /kv\.write\(key, prefsWith/.test(ktStore) && /fun prefsWith/.test(ktPrefs));
  check('a write keeps every field it did not change', /o\.put\(key, value\)/.test(ktPrefs) && !/JSONObject\(\)\s*$/m.test(strip(ktPrefs).split('fun prefsWith')[1] || ''));

  // --- one source of update state -------------------------------------------------------
  console.log('One source: the hosted update state, not a second machine');
  check('the screen collects an UpdatesStore', /stores?: UpdatesStore|store: UpdatesStore/.test(ktScreen) && (ktScreen.match(/collectAsState\(\)/g) || []).length >= 8);
  check('the screen calls no updater or engine itself', !/AppEngine|maglevEngine|AppUpdater|UpdatePicker|UpdateStore\b/.test(strip(ktScreen)));
  check('mutating controls ask UpdateActions', /actions\?\.(check|download|install|recheck|skip|dismissFailure|checkLists|openInstallPermission)\(/.test(ktScreen) || /actions\?\.check\(\)/.test(ktScreen));
  check('a modal action has an interface the host implements', /internal interface UpdateActions/.test(ktStore) && /fun check\(\)/.test(ktStore) && /fun install\(\)/.test(ktStore));
  check('the store only publishes what the host decided (no reducer)', /fun publishState/.test(ktStore) && !/fun reduce\(/.test(ktStore) && !/UpdateEvent/.test(ktStore));
  check('the model mirrors the RN state kinds', [...rnMachine.matchAll(/kind: '(\w+)'/g)].map((m) => m[1]).filter((k, i, a) => a.indexOf(k) === i).every((kind) => new RegExp(`"${kind}"`).test(ktModel) || kind === 'idle'));
  check('the screen is registered at its route', /"\/settings\/updates" to ComposeScreen/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
  check('the screen route exists in the registry', /Destination\("\/settings\/updates"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));

  // --- order ----------------------------------------------------------------------------
  console.log('Layout: the same sections in the same order');
  const order = [
    ['App header', 'SectionHeader(UpdatesCopy.sectionApp)'],
    ['App version row', 'title = UpdatesCopy.appVersionRow'],
    ['check row', 'title = UpdatesCopy.checkTitle'],
    ['unsigned check row', 'title = UpdatesCopy.unsignedTitle'],
    ['When an update is found', 'UpdateModesBlock('],
    ['Check automatically', 'title = UpdatesCopy.autoCheck'],
    ['Feature highlights', 'title = UpdatesCopy.highlightTitle'],
    ['Lists header', 'SectionHeader(UpdatesCopy.sectionLists)'],
    ['Lists caption', 'Caption(UpdatesCopy.listsCaption)'],
    ['Update lists automatically', 'title = UpdatesCopy.listsAutoUpdate'],
    ['Filter lists', 'title = UpdatesCopy.adListTitle'],
    ['Search sources and trackers', 'title = UpdatesCopy.sourcesTitle'],
  ];
  let last = -1;
  let inOrder = true;
  for (const [name, marker] of order) {
    const at = ktScreen.indexOf(marker);
    if (at < 0 || at < last) inOrder = false;
    if (at >= 0) last = at;
  }
  check(`the screen has the ${order.length} parts in the RN order`, inOrder);
  check('the update card is a sheet over the page', /Sheet\(/.test(ktScreen) && /visible = cardOpen && cardInfo != null/.test(ktScreen));
  check('the unsigned check asks in a dialog first', /UnsignedDialog\(/.test(ktScreen) && /unsignedAsk = true/.test(ktScreen));

  // --- accessibility ---------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and states');
  check(
    'the modes are one labelled radio group',
    /accessibilityRole="radiogroup" accessibilityLabel=\{updateCopy\.updatesRow\.title\}/.test(rnScreen) &&
      /selectableGroup\(\)/.test(ktScreen) &&
      /contentDescription = UpdatesCopy\.updatesTitle/.test(ktScreen),
  );
  check(
    'each mode card is a radio that says its title and description',
    /accessibilityRole="radio"/.test(read('components/ui/RadioCard.tsx')) &&
      /accessibilityLabel=\{`\$\{m\.title\}\. \$\{m\.description\}`\}/.test(rnScreen) &&
      /role = Role\.RadioButton/.test(ktScreen) &&
      /selected = selected/.test(ktScreen) &&
      /contentDescription = "\$\{option\.title\}\. \$\{option\.description\}"/.test(ktScreen),
  );
  for (const [row, rnLabel, constName] of [
    ['Check automatically', 'updateCopy.updatesRow.autoCheck', 'autoCheck'],
    ['Show new features after updates', 'highlightCopy.settingTitle', 'highlightTitle'],
    ['Update lists automatically', 'listsCopy.autoUpdate', 'listsAutoUpdate'],
  ]) {
    check(
      `${row}: its toggle has a label`,
      new RegExp(`accessibilityLabel=\\{${rnLabel.replace(/\./g, '\\.')}\\}`).test(rnScreen) && new RegExp(`accessibilityLabel = UpdatesCopy\\.${constName}`).test(ktScreen),
    );
  }
  check(
    'the version badge is one node with its label',
    /accessibilityLabel=\{updateCopy\.versionBadge\}/.test(rnScreen) && /contentDescription = UpdatesCopy\.versionBadge/.test(ktScreen) && /UpdatesCopy\.versionBadge, type\.bodyStrong, colors\.onAccent, Modifier\.a11yHidden\(\)/.test(ktScreen),
  );
  check(
    'Check now names its list',
    /accessibilityLabel=\{`\$\{listsCopy\.checkNow\}: \$\{listsCopy\.adList\.title\}`\}/.test(rnScreen) && /accessibilityLabel = "\$\{UpdatesCopy\.checkNow\}: \$title"/.test(ktScreen),
  );
  check('the sheet has the release title', /title=\{cardInfo \? updateCopy\.card\.title\(cardInfo\.version\) : ''\}/.test(rnScreen) && /title = cardInfo\?\.let \{ UpdatesCopy\.cardTitle\(it\.version\) \} \?: ""/.test(ktScreen));
  check('a labelled control hides its inner text', /Modifier\.a11yHidden\(\)/.test(ktScreen));
  check('the mode card keeps the RN 64 dp target', /minHeight: 64/.test(read('components/ui/RadioCard.tsx')) && /heightIn\(min = 64\.dp\)/.test(ktScreen));
  check('the Check now button keeps the RN fixed width', /width: touch\.min \* 3/.test(rnScreen) && /width\(MaglevTouch\.min \* 3\)/.test(ktScreen));
  check('a network action the host cannot do is disabled, never a dead tap', /enabled = actions != null/.test(ktScreen) && /disabled = actions == null/.test(ktScreen));
  check('a failure is painted with the danger role', /status\.failed\) colors\.danger else colors\.text/.test(ktScreen));

  // --- theme only ------------------------------------------------------------------------
  console.log('Theme only, no literals');
  const screenNoComments = strip([ktScreen, ktLogic, ktCopy].join('\n'));
  check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
  check('no raw Color literal', !/Color\(0x/.test(screenNoComments));
  check('the screen reads theme tokens only', /MaglevTheme\.colors/.test(ktScreen) && /MaglevTheme\.type/.test(ktScreen) && /MaglevSpacing\./.test(ktScreen));
  const dataNoComments = strip([ktModel, ktPrefs, ktLists, ktStore].join('\n'));
  check('no Compose import in the data layer', !/import androidx\.compose/.test(dataNoComments));
  check('no hex or rgba in the data layer', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(dataNoComments));

  // --- files and wiring ------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['UpdatesCopy.kt', ktCopy],
    ['UpdatesLogic.kt', ktLogic],
    ['UpdatesScreen.kt', ktScreen],
    ['UpdateState.kt', ktModel],
    ['UpdatePrefsState.kt', ktPrefs],
    ['ListsState.kt', ktLists],
    ['UpdatesStore.kt', ktStore],
    ['ComposeData.kt', read(`${DATA}/ComposeData.kt`)],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the update holder is attached by the host', /updatesHolder = UpdatesStore\(/.test(read(`${DATA}/ComposeData.kt`)) && /updatesHolder\?\.reload\(\)/.test(read(`${DATA}/ComposeData.kt`)));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-updates|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-updates.js'));
  check('the JVM runner runs in npm test', read('package.json').includes('node scripts/test-compose-updates-jvm.js'));

  console.log('The pure contract is a JUnit test');
  const tests = [
    'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/updates/UpdatesLogicTest.kt',
    'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/UpdateStateTest.kt',
    'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/UpdatePrefsStateTest.kt',
    'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/ListsStateTest.kt',
  ];
  for (const file of tests) check(`${path.basename(file)} exists`, fs.existsSync(path.join(ROOT, file)));
  const logicTest = fs.existsSync(path.join(ROOT, tests[0])) ? read(tests[0]) : '';
  for (const name of ['the check row says', 'the download line', 'waiting for Wi-Fi', "the card's other states", 'the buttons follow', 'the sources result', 'the ad list result', 'relative time', 'bytes keep', 'the Android name']) {
    check(`the logic test covers ${name}`, logicTest.includes(name));
  }

  console.log(failed === 0 ? '\ncompose updates: all checks passed' : `\ncompose updates: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
