#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Interface screen (ui/screens/settings/appearance) and
 * the React Native original (app/settings/interface.tsx plus the shared parts it reads:
 * components/settings/SettingsParts.tsx, DensitySheet.tsx, DensityThumb.tsx,
 * constants/copy.ts, constants/appIcons.ts and components/ui/Screen.tsx).
 *
 * It checks the copy string by string, the order of the sections, the setting keys the screen
 * reads and writes, the accessibility contract (roles, labels, selected state, 44 dp targets,
 * silent vibration switch) and that appearance has one source: the SettingsStore, no kv read of
 * its own, no hex outside the theme.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by InterfaceLogicTest
 * and the data tests under JUnit.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/appearance';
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

(async () => {
  const rnScreen = read('app/settings/interface.tsx');
  const rnCopy = read('constants/copy.ts');
  const rnDensity = read('components/settings/DensitySheet.tsx');
  const rnScreenShell = read('components/ui/Screen.tsx');
  const rnSources = [rnScreen, rnCopy, rnDensity, rnScreenShell].join('\n');

  const ktCopy = read(`${SCREEN}/InterfaceCopy.kt`);
  const ktLogic = read(`${SCREEN}/InterfaceLogic.kt`);
  const ktScreen = read(`${SCREEN}/InterfaceScreen.kt`);
  const ktDensity = read(`${SCREEN}/DensitySheet.kt`);
  const ktTabs = read(`${SCREEN}/TabsSection.kt`);
  const ktAppIcon = read(`${SCREEN}/AppIconSection.kt`);
  const ktPage = read(`${SCREEN}/../SettingsPage.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen, ktDensity, ktTabs, ktAppIcon, ktPage].join('\n');
  const ktSettings = read(`${DATA}/SettingsState.kt`);

  // --- copy: the option lists ---------------------------------------------------------------
  console.log('Copy: the same words, the same order');
  const rnModes = pairs(rnScreen, /\{ value: '(oled|dim|light|system)', label: '([^']+)' \}/g);
  const ktModes = pairs(ktCopy.slice(ktCopy.indexOf('val modeOptions'), ktCopy.indexOf('val accentOptions')), /ModeOption\("(\w+)", "([^"]+)"\)/g);
  check(
    `mode options are the RN ones (${rnModes.map((m) => m[1]).join(', ')})`,
    JSON.stringify(rnModes) === JSON.stringify(ktModes),
    `RN ${JSON.stringify(rnModes)} KT ${JSON.stringify(ktModes)}`,
  );

  const rnAccents = pairs(rnScreen, /\{ name: '(\w+)', label: '(\w+)' \}/g);
  const ktAccents = pairs(ktCopy, /AccentOption\("(\w+)", "([^"]+)"\)/g);
  check(
    `accent options are the RN ones (${rnAccents.length})`,
    JSON.stringify(rnAccents) === JSON.stringify(ktAccents),
    `RN ${rnAccents.length} KT ${ktAccents.length}`,
  );

  const rnFonts = [...block(rnCopy, 'export const fontStyleCopy = {', '} as const;').matchAll(/\{ value: '(\w+)', title: '([^']+)', description: '([^']+)' \}/g)].map((m) => [m[1], m[2], m[3]]);
  const ktFonts = [...ktCopy.matchAll(/FontOption\("(\w+)", "([^"]+)", "([^"]+)"\)/g)].map((m) => [m[1], m[2], m[3]]);
  check(
    `font options keep the RN title and description (${rnFonts.length})`,
    JSON.stringify(rnFonts) === JSON.stringify(ktFonts),
    `RN ${JSON.stringify(rnFonts)} KT ${JSON.stringify(ktFonts)}`,
  );

  const rnLines = [...block(rnScreen, 'const TRANSFER_LINE_CHOICES', '];').matchAll(/\{ value: (\d), label: '([^']+)' \}/g)].map((m) => [Number(m[1]), m[2]]);
  const ktLines = [...ktCopy.matchAll(/NameLinesOption\((\d), "([^"]+)"\)/g)].map((m) => [Number(m[1]), m[2]]);
  check(
    `name-line choices are the RN ones (${rnLines.map((l) => l[1]).join(', ')})`,
    JSON.stringify(rnLines) === JSON.stringify(ktLines),
    `RN ${JSON.stringify(rnLines)} KT ${JSON.stringify(ktLines)}`,
  );

  const rnDensityOptions = [...rnDensity.matchAll(/\{ value: '(COMPACT|VERBOSE)', name: '([^']+)', text: '([^']+)', spoken: '([^']+)', icon: '([^']+)' \}/g)].map((m) => [m[1], m[2], m[3], m[4], m[5]]);
  const ktDensityOptions = [...ktCopy.matchAll(/DensityOption\("(COMPACT|VERBOSE)", "([^"]+)", "([^"]+)", "([^"]+)", "([^"]+)"\)/g)].map((m) => [m[1], m[2], m[3], m[4], m[5]]);
  check(
    'density options keep the RN name, text, spoken text and icon',
    JSON.stringify(rnDensityOptions) === JSON.stringify(ktDensityOptions),
    `RN ${JSON.stringify(rnDensityOptions)} KT ${JSON.stringify(ktDensityOptions)}`,
  );

  const rnDensityRows = pairs(rnScreen, /\{ line: '([^']+)', spoken: '([^']+)' \}/g);
  const ktDensityRows = pairs(ktCopy, /DensityRowCopy\("([^"]+)", "([^"]+)"\)/g);
  check(
    'the Download page look row says the same thing in both densities',
    JSON.stringify(rnDensityRows) === JSON.stringify(ktDensityRows),
    `RN ${JSON.stringify(rnDensityRows)} KT ${JSON.stringify(ktDensityRows)}`,
  );

  const rnFontIcons = pairs(rnScreen, /(clean|retro|mono): '([a-z-]+)'/g);
  check(
    'font card icons are the RN ones',
    rnFontIcons.length === 3 &&
      rnFontIcons.every(([style, icon]) =>
        style === 'clean' ? /else -> "interface"/.test(ktLogic) : new RegExp(`"${style}" -> "${icon}"`).test(ktLogic),
      ),
    JSON.stringify(rnFontIcons),
  );

  // --- copy: the screen's strings ----------------------------------------------------------
  const inventory = [
    'Appearance', 'Mode', 'OLED', 'Dim', 'Light', 'System', 'System follows your phone.',
    'Accent', 'Lime', 'Cyan', 'Pink', 'Orange', 'Violet', 'Blue', 'Amber', 'Mint',
    'Transfers', 'Download page look', 'Opens the choice with previews',
    'Transfer name lines', 'For long names in Transfers.',
    'File name lines', 'For long names in a torrent\'s file list.',
    'Speed totals', 'Total speed and Pause all, above Transfers.',
    'Swipe to pause or remove', 'In Transfers. Files are kept.',
    'Vibration', 'Show file type icons in Transfers', 'Full name',
    'How much a download\'s page shows.', 'Preview', 'Link', 'Torrent',
    'Detailed torrents also show upload and ratio.',
    'Font', 'Clean', 'Smooth and easy to read.', 'Retro', 'Pixel titles, like an old terminal.',
    'Mono', 'Fixed-width titles, names and numbers.', 'Big Buck Bunny 1080p', '691 MB',
    'Tabs', 'Choose which tabs show and their order.', 'Hold a tab and drag to reorder.',
    'Reorder tabs', 'Always shown', 'Turn the Assistant on in Settings to add its tab here.',
    'App icon', 'Changes when you leave Maglev.',
    'Search', 'Feeds', 'Assistant', 'Browser', 'Settings',
  ];
  const missingRn = inventory.filter((s) => !rnSources.includes(s));
  const missingKt = inventory.filter((s) => !ktAll.includes(s));
  check(
    `every screen string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
    missingRn.length === 0 && missingKt.length === 0,
  );

  // The other direction: every const in the copy file is a string the RN source has.
  const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const strayConsts = consts.filter(([, value]) => !rnSources.includes(value));
  check(
    `every InterfaceCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    strayConsts.length === 0,
  );
  const unusedConsts = consts.filter(([name]) => !new RegExp(`InterfaceCopy\\.${name}\\b`).test(ktAll));
  check(
    `every InterfaceCopy const is used by the screen${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    unusedConsts.length === 0,
  );

  // --- the setting keys ---------------------------------------------------------------------
  console.log('Settings: the same keys, one source');
  const rnKeys = [...new Set([...rnScreen.matchAll(/\ba\.(\w+)/g)].map((m) => m[1]))].sort();
  const ktFields = [...ktSettings.matchAll(/val (\w+): (?:String|Boolean)/g)].map((m) => m[1]);
  const keyField = (k) => (k === 'mode' ? 'modeChoice' : k);
  check(`the screen touches ${rnKeys.length} appearance keys (${rnKeys.join(', ')})`, rnKeys.length === 8);
  check(
    'every key the RN screen touches is a UiAppearance field',
    rnKeys.every((k) => ktFields.includes(keyField(k))),
    rnKeys.filter((k) => !ktFields.includes(keyField(k))).join(', '),
  );
  check(
    'every key is read from the payload and written back',
    rnKeys.every((k) => {
      const field = keyField(k);
      const readRule = k === 'mode' ? /appearance\["mode"\] as\? String/ : new RegExp(`appearance\\["${field}"\\]`);
      const writeRule =
        k === 'mode'
          ? /appearanceMap\["mode"\] = appearance\.modeChoice/
          : new RegExp(`appearanceMap\\["${field}"\\] = appearance\\.${field}`);
      return readRule.test(ktSettings) && writeRule.test(ktSettings);
    }),
  );
  check(
    'the screen writes each key through copy()',
    rnKeys.every((k) => new RegExp(`copy\\(${k === 'mode' ? 'modeChoice' : k} =`).test(ktScreen)),
  );
  check('the screen has no second settings source', !/KvStore|maglev_settings|SETTINGS_KEY/.test([ktScreen, ktDensity, ktTabs, ktAppIcon, ktPage].join('\n')));
  check('the screen takes the host SettingsStore', /settings: SettingsStore/.test(ktScreen) && /ComposeData\.settings/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
  const composeData = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/ComposeData.kt');
  const composeScreens = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
  check('name lines go through the host store', /NameLinesStore/.test(ktScreen) && /NameLinesStore\.open\(context\)/.test(composeData) && /ComposeData\.nameLines/.test(composeScreens));
  check('tab prefs go through the host store', /TabPrefsStore/.test(ktTabs) && /TabPrefsStore\.open\(context\)/.test(composeData) && /ComposeData\.tabPrefs/.test(composeScreens));

  // --- order --------------------------------------------------------------------------------
  console.log('Layout: the same sections in the same order');
  const order = [
    ['Mode', 'ModeBlock('],
    ['Accent', 'AccentBlock('],
    ['Font', 'FontBlock('],
    ['Transfers heading', 'TransfersHeading('],
    ['Download page look', 'title = InterfaceCopy.downloadPageLook'],
    ['Transfer name lines', 'label = InterfaceCopy.transferNameLines'],
    ['File name lines', 'label = InterfaceCopy.fileNameLines'],
    ['Speed totals', 'title = InterfaceCopy.speedTotals'],
    ['Swipe', 'title = InterfaceCopy.swipeActions'],
    ['Vibration', 'VibrationRow('],
    ['File icons', 'title = InterfaceCopy.fileIcons'],
    ['Tabs card', 'TabsSection(tabPrefs)'],
    ['App icon card', 'AppIconSection()'],
  ];
  let last = -1;
  let inOrder = true;
  for (const [name, marker] of order) {
    const at = ktScreen.indexOf(marker);
    if (at < 0 || at < last) inOrder = false;
    if (at >= 0) last = at;
  }
  check(`the screen has the ${order.length} sections in the RN order`, inOrder);
  check('the density sheet is a sheet over the page', /DensitySheet\(/.test(ktScreen) && /Sheet\(/.test(ktDensity));

  // --- accessibility ------------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and states');
  check('Mode: the segmented control is labelled', /accessibilityLabel="Mode"/.test(rnScreen) && /accessibilityLabel = InterfaceCopy\.modeLabel/.test(ktScreen));
  check('Mode: the selected segment is the saved choice, not the resolved one', /value=\{a\.mode\}/.test(rnScreen) && /value = appearance\.modeChoice/.test(ktScreen));
  check('the theme resolves System from the phone scheme, live', /themeMode\(resolveMode\(appearance\.modeChoice, systemLight\)\)/.test(ktScreen) && /isSystemInDarkTheme\(\)/.test(ktScreen));
  check('Accent: a labelled radio group', /accessibilityRole="radiogroup" accessibilityLabel="Accent"/.test(rnScreen) &&
    /selectableGroup\(\)\.semantics \{ contentDescription = InterfaceCopy\.accentLabel \}/.test(ktScreen));
  const accentBlock = block(ktScreen, 'private fun AccentSwatch', 'private fun FontBlock');
  check('Accent swatches are radios with a selected state', /accessibilityRole="radio"/.test(rnScreen) && /accessibilityState=\{\{ selected, checked: selected \}\}/.test(rnScreen) &&
    /role = Role\.RadioButton/.test(accentBlock) && /selected = selected/.test(accentBlock));
  const fontBlock = block(ktScreen, 'private fun FontCard', 'private fun RadioDot');
  check('Font: a labelled radio group of radio cards', /accessibilityRole="radiogroup" accessibilityLabel=\{fontStyleCopy\.label\}/.test(rnScreen) &&
    /contentDescription = InterfaceCopy\.fontLabel/.test(ktScreen) && /role = Role\.RadioButton/.test(fontBlock) && /selected = selected/.test(fontBlock));
  check('font cards speak the title and description', /accessibilityLabel=\{`\$\{o\.title\}\. \$\{o\.description\}`\}/.test(rnScreen) && /fontCardLabel\(option\)/.test(ktScreen));
  const rnParts = read('components/settings/SettingsParts.tsx');
  check('name-line chip groups are labelled radio groups',
    /accessibilityRole=\{control \? undefined : "radiogroup"\}/.test(rnParts) && /accessibilityLabel=\{control \? undefined : label\}/.test(rnParts) &&
    /selectableGroup\(\)/.test(ktScreen) && /contentDescription = label/.test(ktScreen));
  for (const [name, marker] of [['Speed totals', 'speedTotals'], ['Swipe', 'swipeActions'], ['Vibration', 'vibration'], ['File icons', 'fileIcons']]) {
    check(`${name}: its toggle has a label`, new RegExp(`accessibilityLabel="${name === 'File icons' ? 'Show file type icons in Transfers' : name === 'Swipe' ? 'Swipe to pause or remove' : name}"`).test(rnScreen) &&
      (name === 'Vibration' ? /accessibilityLabel = InterfaceCopy\.vibration/.test(ktScreen) : /accessibilityLabel = title/.test(ktScreen)));
  }
  check('Vibration: the switch is silent and buzzes itself once it is on',
    /silent\s*\n\s*onValueChange/.test(rnScreen) && /silent = true/.test(ktScreen) && /if \(on\) haptics\.performHapticFeedback/.test(ktScreen));
  check('Download page look: a pressable row with a spoken label and a hint',
    /accessibilityLabel=\{DENSITY_ROW\[a\.telemetryDensity\]\.spoken\}/.test(rnScreen) && /accessibilityHint="Opens the choice with previews"/.test(rnScreen) &&
    /accessibilityLabel = densityRow\(appearance\.telemetryDensity\)\.spoken/.test(ktScreen) && /accessibilityHint = InterfaceCopy\.downloadPageHint/.test(ktScreen));
  check('Density cards are radios that say selected',
    /accessibilityRole="radio"/.test(rnDensity) && /selected \? `\$\{o\.spoken\}, selected` : o\.spoken/.test(rnDensity) &&
    /role = Role\.RadioButton/.test(ktDensity) && /densityCardLabel\(option, selected\)/.test(ktDensity));
  check('App icon cells are radios with the copied label',
    /accessibilityRole="radio"/.test(read('components/settings/AppIconSection.tsx')) && /appIconCopy\.a11y\(name, selected\)/.test(read('components/settings/AppIconSection.tsx')) &&
    /role = Role\.RadioButton/.test(ktAppIcon) && /InterfaceCopy\.appIconA11y\(name, selected\)/.test(ktAppIcon));
  check('Tab rows: a toggle and a grip with move actions',
    /accessibilityRole="adjustable"/.test(read('components/tabs/TabsSection.tsx')) && /accessibilityActions/.test(read('components/tabs/TabsSection.tsx')) &&
    /customActions =/.test(ktTabs) && /CustomAccessibilityAction\("Move up"\)/.test(ktTabs) && /CustomAccessibilityAction\("Move down"\)/.test(ktTabs) &&
    /progressBarRangeInfo =/.test(ktTabs) && /setProgress \{/.test(ktTabs));
  check('the accent ring is a 44 dp target', /size\(MaglevTouch\.min\)/.test(ktScreen));
  check('the line chips are at least 44 dp wide', /widthIn\(min = MaglevTouch\.min\)/.test(ktScreen));
  check('the tab grip is a 44 dp target', /size\(MaglevTouch\.min\)/.test(ktTabs));
  check('the app icon ring is bigger than 44 dp', /size\(OUTER_DP\.dp\)/.test(ktAppIcon) && /OUTER_DP = PREVIEW_DP \+ 2 \* \(RING_DP \+ GAP_DP\)/.test(ktAppIcon));
  check('a labelled control hides its inner text', /Modifier\.a11yHidden\(\)/.test(ktScreen) && /Modifier\.a11yHidden\(\)/.test(ktDensity) && /Modifier\.a11yHidden\(\)/.test(ktAppIcon));
  check('the thumbnail is hidden from screen readers', /accessibilityElementsHidden/.test(read('components/settings/DensityThumb.tsx')) && /clearAndSetSemantics \{\}/.test(ktDensity));

  // --- theme only ---------------------------------------------------------------------------
  console.log('Theme only, no second store');
  const screenNoComments = strip(ktAll);
  check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
  check('no raw Color literal', !/Color\(0x/.test(screenNoComments));
  check('Vibration reaches the controls it lives with', /hapticsEnabled = appearance\.vibration/.test(ktScreen));
  check('the accent swatches come from the theme', /accentSwatch\(/.test(ktScreen) && /internal fun accentSwatch\(/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/theme/MaglevColor.kt')));

  // --- files and wiring ---------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [['InterfaceCopy.kt', ktCopy], ['InterfaceLogic.kt', ktLogic], ['InterfaceScreen.kt', ktScreen], ['DensitySheet.kt', ktDensity], ['TabsSection.kt', ktTabs], ['AppIconSection.kt', ktAppIcon], ['SettingsPage.kt', ktPage], ['Sheet.kt', read(`${KIT}/Sheet.kt`)]]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the screen is registered at its route', /"\/settings\/interface" to ComposeScreen/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')));
  check('the screen route exists in the registry', /Destination\("\/settings\/interface"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-interface|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-interface.js'));

  console.log('The pure contract is a JUnit test');
  const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/appearance/InterfaceLogicTest.kt';
  check('InterfaceLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
  const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
  for (const name of ['system follows the phone', 'download page row', 'density card', 'line count', 'font cards', 'every tab']) {
    check(`the logic test covers ${name}`, test.includes(name));
  }

  console.log(failed === 0 ? '\ncompose interface: all checks passed' : `\ncompose interface: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
