#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Scheduling screen (ui/screens/settings/scheduling
 * over ui/data/ScheduleState.kt and ScheduleStore.kt) and the React Native original
 * (app/settings/scheduling.tsx plus the shared parts it reads: utils/prefs/schedule.ts,
 * components/schedule/RuleSheet.tsx, TimePickerSheet.tsx, constants/copy.ts and the ui kit).
 *
 * It checks the copy string by string, the option lists, the day and limit presets, the one
 * persisted key and the payload fields, the engine status fields, the section order, the
 * accessibility contract (live status, labels, radio groups, 44 dp chips, 56 dp time fields,
 * Save off while invalid) and that the schedule has one source: ScheduleStore through
 * ComposeData, no kv read of its own in the screen, no hex outside the theme.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by
 * SchedulingLogicTest, ScheduleStateTest and ScheduleStoreTest under JUnit.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/scheduling';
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

/** A template with its placeholders as {}, so a JS `${x}` and a Kotlin `$x` compare. */
const normTemplate = (s) => s.replace(/\$\{[^}]*\}|\$[A-Za-z_][\w.]*/g, '{}');

/** The bps expression of a TS preset, `256 * 1024` or `MB`, as a number. */
const tsBps = (expr, MB) => Function('MB', `return ${expr};`)(MB);

/** The bps expression of a Kotlin preset, `256L * 1024` or `1_048_576`, as a number. */
const ktBps = (expr) => Function(`return ${expr.replace(/L/g, '').replace(/_/g, '')};`)();

(async () => {
  const rnScreen = read('app/settings/scheduling.tsx');
  const rnPrefs = read('utils/prefs/schedule.ts');
  const rnSheet = read('components/schedule/RuleSheet.tsx');
  const rnPicker = read('components/schedule/TimePickerSheet.tsx');
  const rnCopy = read('constants/copy.ts');
  const rnParts = read('components/settings/SettingsParts.tsx');
  const rnSources = [rnScreen, rnPrefs, rnSheet, rnPicker, rnCopy, rnParts].join('\n');

  const ktCopy = read(`${SCREEN}/SchedulingCopy.kt`);
  const ktLogic = read(`${SCREEN}/SchedulingLogic.kt`);
  const ktScreen = read(`${SCREEN}/SchedulingScreen.kt`);
  const ktSheet = read(`${SCREEN}/RuleSheet.kt`);
  const ktPicker = read(`${SCREEN}/TimePickerSheet.kt`);
  const ktPage = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/SettingsPage.kt');
  const ktAll = [ktCopy, ktLogic, ktScreen, ktSheet, ktPicker, ktPage].join('\n');
  const ktData = read(`${DATA}/ScheduleState.kt`);
  const ktStore = read(`${DATA}/ScheduleStore.kt`);
  const ktComposeData = read(`${DATA}/ComposeData.kt`);
  const ktHubValues = read(`${DATA}/HubValues.kt`);
  const ktHubStore = read(`${DATA}/SettingsHubStore.kt`);
  const ktScreens = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
  const rnTypes = read('modules/maglev-engine/src/MaglevEngine.types.ts');

  // --- copy: the fixed strings ----------------------------------------------------------------
  console.log('Copy: the same words');
  const inventory = [
    'Scheduling', 'Use a schedule', 'Pause or slow downloads at set times.',
    'Schedule is off', 'Checking the schedule', 'Paused now', 'No rule active',
    'Rules', 'Add rule', 'No rules yet', 'Add one to pause or limit speed at certain times.',
    'New rule', 'Edit rule', 'Days', 'Time', 'From', 'Until', 'What happens', 'Rule action',
    'Pause', 'Limit speed', 'Download limit', 'Upload limit',
    'Pick a download or upload limit.', 'Pick at least one day.', 'Delete', 'Cancel', 'Save',
    'Hour', 'Minute', 'Start time', 'End time',
    'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun',
    'No limit', '256 KB/s', '1 MB/s', '5 MB/s', '10 MB/s', '01:00', '07:00',
    'Every day', 'No days', 'Weekdays', 'Weekends',
    'Start and end are the same, so this runs all day.',
  ];
  const missingRn = inventory.filter((s) => !rnSources.includes(s));
  const missingKt = inventory.filter((s) => !ktAll.includes(s));
  check(
    `every screen string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
    missingRn.length === 0 && missingKt.length === 0,
  );

  // The templates: the same words around the same placeholders.
  const templates = [
    ['the night preset button', '`Only download at night (${NIGHT_PRESET.start}–${NIGHT_PRESET.end})`', '"Only download at night ($start–$end)"'],
    ['the paused status', '`Paused now · resumes ${until}`', '"Paused now · resumes $until"'],
    ['the overnight note', '`Runs overnight, from ${draft.start} until ${draft.end} the next morning. Days mean the day it starts.`', '"Runs overnight, from $start until $end the next morning. Days mean the day it starts."'],
    ['the time field label', '`${label} time ${value}`', '"$label time $value"'],
    ['the Set time button', '`Set ${hour}:${minute}`', '"Set $hour:$minute"'],
  ];
  for (const [name, rn, kt] of templates) {
    check(`${name} keeps the RN template`, rnSources.includes(rn) && ktAll.includes(kt) && normTemplate(rn.slice(1, -1)) === normTemplate(kt.slice(1, -1)), `${normTemplate(rn)} vs ${normTemplate(kt)}`);
  }
  check(
    'the active-rule status keeps its fragments',
    rnScreen.includes('`Active rule: ${actionLabel(limit)}') && ktAll.includes('"Active rule: $label"') && ktAll.includes('" until $it"'),
  );

  // The other direction: every const in the copy file is a string the RN source has.
  const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const strayConsts = consts.filter(([, value]) => !rnSources.includes(value));
  check(
    `every SchedulingCopy const comes from the RN source (${consts.length})${strayConsts.length ? ' (stray: ' + strayConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    strayConsts.length === 0,
  );
  const unusedConsts = consts.filter(([name]) => !new RegExp(`SchedulingCopy\\.${name}\\b`).test(ktAll));
  check(
    `every SchedulingCopy const is used${unusedConsts.length ? ' (unused: ' + unusedConsts.map((c) => c[0]).join(', ') + ')' : ''}`,
    unusedConsts.length === 0,
  );

  // --- the option lists and presets -----------------------------------------------------------
  console.log('Options: the same days, limits and night hours');
  const rnDays = /export const DAY_LABELS = \[([^\]]+)\]/.exec(rnPrefs)?.[1] ?? '';
  const rnDayList = [...rnDays.matchAll(/'([A-Za-z]+)'/g)].map((m) => m[1]);
  const ktDayList = [...ktCopy.matchAll(/dayLabels: List<String> = listOf\(([^)]*)\)/gs)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]));
  check(`the seven day labels are the RN ones (${rnDayList.join(' ')})`, JSON.stringify(rnDayList) === JSON.stringify(ktDayList));

  const MB = Number(/const MB = ([\d_]+);/.exec(rnPrefs)?.[1]?.replace(/_/g, '') ?? 1_048_576);
  const rnPresets = [...rnPrefs.matchAll(/^\s*\{ bps: ([\d\s*A-Za-z_]+), label: '([^']+)' \},?$/gm)].map((m) => [tsBps(m[1].trim(), MB), m[2]]);
  const ktPresets = [...ktCopy.matchAll(/LimitPreset\(([^,]+), "([^"]+)"\)/g)].map((m) => [ktBps(m[1].trim()), m[2]]);
  check(
    `the five speed presets keep the RN values and labels (${rnPresets.map((p) => p[1]).join(', ')})`,
    rnPresets.length === 5 && JSON.stringify(rnPresets) === JSON.stringify(ktPresets),
    `RN ${JSON.stringify(rnPresets)} KT ${JSON.stringify(ktPresets)}`,
  );

  const rnNight = /export const NIGHT_PRESET = \{ start: '([\d:]+)', end: '([\d:]+)' \}/.exec(rnPrefs);
  check(
    'the night preset keeps 01:00 to 07:00',
    rnNight && rnNight[1] === /nightStart = "([\d:]+)"/.exec(ktCopy)?.[1] && rnNight[2] === /nightEnd = "([\d:]+)"/.exec(ktCopy)?.[1],
  );

  check('the hour chips are the 24 hours, 00 to 23', rnPicker.includes('length: 24') && /hours: List<String> = \(0\.\.23\)/.test(ktCopy));
  const rnMinutes = /const MINUTES = \[([^\]]+)\]/.exec(rnPicker)?.[1] ?? '';
  const rnMinuteList = [...rnMinutes.matchAll(/'(\d+)'/g)].map((m) => m[1]);
  const ktMinuteList = [...(/minutes: List<String> = listOf\(([^)]*)\)/.exec(ktCopy)?.[1] ?? '').matchAll(/"(\d+)"/g)].map((m) => m[1]);
  check(`the quarter-hour grid is the RN one (${rnMinuteList.join(', ')})`, JSON.stringify(rnMinuteList) === JSON.stringify(ktMinuteList));

  // --- the persisted key, the payload and the status ------------------------------------------
  console.log('Data: one key, the same fields');
  const rnKey = /const KEY = '([^']+)'/.exec(rnPrefs)?.[1];
  const ktKey = /internal const val SCHEDULE_KEY = "([^"]+)"/.exec(ktData)?.[1];
  check(`the key is the RN one (${rnKey})`, rnKey === 'maglev.schedule.v1' && rnKey === ktKey);
  check('the hub reads the same key', /hubSchedulePrefs\(next, read\(SCHEDULE_KEY\)\)/.test(ktHubStore) && /SCHEDULE_KEY/.test(ktHubValues) === false);
  check('the store reads and writes that one key', /read\(SCHEDULE_KEY\)/.test(ktStore) && /write\(SCHEDULE_KEY, scheduleJson\(next\)\)/.test(ktStore));
  const savedKeyUses = [...strip(ktData + ktStore + ktHubStore + ktHubValues).matchAll(/maglev\.schedule\.v1/g)].length;
  check('the key literal is written once in the Kotlin source (ScheduleState)', savedKeyUses === 1, `${savedKeyUses}`);

  const tsProps = (name) => {
    const body = new RegExp(`export interface ${name} \\{([^}]*)\\}`).exec(rnTypes)?.[1] ?? '';
    return [...body.matchAll(/^\s*([A-Za-z]\w*)\??:/gm)].map((m) => m[1]);
  };
  const ktParams = (name) => {
    const src = ktData;
    const at = src.indexOf(`data class ${name}(`);
    if (at < 0) return [];
    let depth = 0;
    let end = at + `data class ${name}`.length;
    for (let i = end; i < src.length; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')' && --depth === 0) {
        end = i;
        break;
      }
    }
    return [...src.slice(at, end).matchAll(/val (\w+):/g)].map((x) => x[1]);
  };
  for (const name of ['ScheduleRule', 'ScheduleConfig', 'ScheduleStatus']) {
    check(`${name} has the TS fields (${tsProps(name).join(', ')})`, JSON.stringify(tsProps(name)) === JSON.stringify(ktParams(name)), `KT ${JSON.stringify(ktParams(name))}`);
  }
  check(
    'the written payload keeps the stored field names',
    ['"enabled" to', '"rules" to', '"id" to', '"days" to', '"start" to', '"end" to', '"action" to', '"downBps"', '"upBps"'].every((k) => ktData.includes(k)),
  );
  check(
    'the native status fields are the ones the engine returns',
    ['enabled', 'paused', 'activeRuleIds', 'nextBoundary'].every((k) => ktData.includes(`raw["${k}"]`)) &&
      ['enabled', 'paused', 'activeRuleIds', 'nextBoundary'].every((k) => read('modules/maglev-engine/android/src/main/java/com/maglev/engine/schedule/ScheduleManager.kt').includes(`"${k}" to`)),
  );

  // --- order ----------------------------------------------------------------------------------
  console.log('Layout: the same sections in the same order');
  const order = [
    ['the schedule card', 'SettingsCard {'],
    ['the switch row', 'title = SchedulingCopy.useSchedule'],
    ['the switch', 'accessory = {'],
    ['the status line', 'statusLine(status, config.rules, config.enabled)'],
    ['the night preset', 'SchedulingCopy.nightButton()'],
    ['the Rules header', 'sectionKey(SchedulingCopy.rules)'],
    ['the empty state', 'EmptyBlock(icon = "schedule"'],
    ['the rule rows', 'title = ruleTitle(rule)'],
    ['Add rule', 'SchedulingCopy.addRule'],
    ['the rule sheet', 'RuleSheet('],
  ];
  let last = -1;
  let inOrder = true;
  for (const [name, marker] of order) {
    const at = ktScreen.indexOf(marker);
    if (at < 0 || at < last) inOrder = false;
    if (at >= 0) last = at;
  }
  check(`the screen has the ${order.length} parts in the RN order`, inOrder);
  check('the rule sheet opens from the row and from Add rule', /editing = Editing\(rule, isNew = false\)/.test(ktScreen) && /editing = Editing\(pauseRule/.test(ktScreen));
  check('the time picker is a second sheet over the rule sheet', /if \(end != null\)/.test(ktSheet) && /TimePickerSheet\(/.test(ktSheet) && /Sheet\(visible = true/.test(ktPicker));

  // --- accessibility --------------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and states');
  check(
    'the status line is a polite live region',
    /accessibilityLiveRegion="polite"/.test(rnScreen) && /liveRegion = LiveRegionMode\.Polite/.test(ktScreen),
  );
  check(
    'the schedule switch is labelled "Use a schedule"',
    /accessibilityLabel="Use a schedule"/.test(rnScreen) && /accessibilityLabel = SchedulingCopy\.useSchedule/.test(ktScreen),
  );
  check('the rule action control is labelled', /accessibilityLabel="Rule action"/.test(rnSheet) && /accessibilityLabel = SchedulingCopy\.ruleAction/.test(ktSheet));
  check(
    'the limit chip groups are labelled radio groups',
    (rnSheet.match(/accessibilityRole="radiogroup"/g) || []).length === 2 &&
      /selectableGroup\(\)\.semantics \{ contentDescription = label \}/.test(ktSheet) &&
      /ChipRole\.Radio/.test(ktSheet),
  );
  check(
    'the hour and minute chip groups are labelled radio groups',
    (rnPicker.match(/accessibilityRole="radiogroup"/g) || []).length === 2 &&
      /selectableGroup\(\)\.semantics \{ contentDescription = label \}/.test(ktPicker) &&
      /ChipRole\.Radio/.test(ktPicker),
  );
  check(
    'a time field speaks its label and value',
    /accessibilityLabel=\{`\$\{label\} time \$\{value\}`\}/.test(rnSheet) && /contentDescription = SchedulingCopy\.timeButtonLabel\(label, value\)/.test(ktSheet),
  );
  check('a labelled control hides its inner text', /Modifier\.a11yHidden\(\)/.test(ktSheet));
  check('Save is off while a rule has no day or no limit', /disabled=\{noDays \|\| noLimit\}/.test(rnSheet) && /disabled = !canSave\(draft\)/.test(ktSheet));
  check('Delete shows only for a saved rule', /\{onDelete && !isNew \?/.test(rnSheet) && /onDelete != null && !isNew/.test(ktSheet));
  check(
    'both errors are shown under their controls',
    /Pick at least one day\./.test(rnSheet) && /Pick a download or upload limit\./.test(rnSheet) && /ErrorText\(SchedulingCopy\.pickDay\)/.test(ktSheet) && /ErrorText\(SchedulingCopy\.pickLimit\)/.test(ktSheet),
  );
  const ktChip = read(`${KIT}/Chip.kt`);
  check('every chip is a 44 dp target through the kit', /heightIn\(min = MaglevTouch\.min\)/.test(ktChip) && /widthIn\(min = MaglevTouch\.min\)/.test(ktChip));
  check('a time field is at least the RN 56 dp tall', /minHeight: 56/.test(rnSheet) && /heightIn\(min = 56\.dp\)/.test(ktSheet));
  check('the rule rows are pressable list rows', /onPress=\{\(\) => setEditing/.test(rnScreen) && /onPress = \{ editing = Editing\(rule, isNew = false\) \}/.test(ktScreen));

  // --- theme only, one source -----------------------------------------------------------------
  console.log('Theme only, one source');
  const screenNoComments = strip(ktAll);
  check('no hex or rgba in the screen files', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
  check('no raw Color literal', !/Color\(0x/.test(screenNoComments));
  check('the screen takes the host store', /schedule: ScheduleStore/.test(ktScreen) && /ComposeData\.schedule/.test(ktScreens));
  check('the screen folder has no kv read of its own', !/KvStore|SCHEDULE_KEY/.test(ktScreen + ktSheet + ktPicker + ktCopy));
  check(
    'ComposeData owns the one store and refreshes the hub on a write',
    /val schedule: ScheduleStore = ScheduleStore\.open\(context\) \{ hub\.reload\(\) \}/.test(ktComposeData) && /schedule\.reload\(\)/.test(ktComposeData),
  );
  check('the write pushes exactly the saved config to the engine', /EngineHost\.setSchedule\(scheduleMap\(config\)\)/.test(ktScreens) && /fun scheduleMap/.test(ktData));
  check('the status read is the engine status call', /ScheduleManager\.status\(context\)/.test(ktScreens) && /fun scheduleStatusFrom/.test(ktData));
  check('the poll is 30 s with the RN quick reads', /STATUS_REFRESH_MS = 30_000L/.test(ktScreen) && /delay\(250\)/.test(ktScreen) && /delay\(600\)/.test(ktScreen));

  // --- files and wiring -----------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['SchedulingCopy.kt', ktCopy],
    ['SchedulingLogic.kt', ktLogic],
    ['SchedulingScreen.kt', ktScreen],
    ['RuleSheet.kt', ktSheet],
    ['TimePickerSheet.kt', ktPicker],
    ['ScheduleState.kt', ktData],
    ['ScheduleStore.kt', ktStore],
    ['ComposeScreens.kt', ktScreens],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check('the screen is registered at its route', /"\/settings\/scheduling" to ComposeScreen/.test(ktScreens));
  check('the screen route exists in the registry', /Destination\("\/settings\/scheduling"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-scheduling|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-scheduling.js'));

  console.log('The pure contract is a JUnit test');
  for (const file of [
    'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/scheduling/SchedulingLogicTest.kt',
    'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/ScheduleStateTest.kt',
    'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/ScheduleStoreTest.kt',
  ]) {
    check(`${path.basename(file)} exists`, fs.existsSync(path.join(ROOT, file)));
    check(`${path.basename(file)} is in the JVM suite`, read('scripts/test-compose-settings-jvm.js').includes(path.basename(file)));
  }

  console.log(failed === 0 ? '\ncompose scheduling: all checks passed' : `\ncompose scheduling: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
