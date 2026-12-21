#!/usr/bin/env node
/**
 * Parity between the Compose onboarding flow (ui/screens/onboarding plus the onboarding slice of
 * the data layer) and the React Native original: app/onboarding.tsx, its step components
 * (components/onboarding/), the step copy in constants/copy.ts and the storage notice.
 *
 * It checks the copy string by string, the steps and their conditions and order, the folder row's
 * rule, the settings keys the flow writes, the accessibility contract and the wiring (the host's
 * one settings store and engine status, no kv read or hex of its own).
 *
 * Compose artifacts are not installed here, so this is a source-level contract: it never renders
 * Compose. The pure decisions are executed by OnboardingLogicTest and OnboardingStateTest under
 * JUnit (scripts/test-compose-onboarding-jvm.js).
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/onboarding';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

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

const RN_SCREEN = read('app/onboarding.tsx');
const RN_COPY_FILE = read('constants/copy.ts');
const RN_STEP_LAYOUT = read('components/onboarding/StepLayout.tsx');
const RN_PROGRESS = read('components/onboarding/ProgressSquares.tsx');
const RN_SLIDE = read('components/onboarding/StepSlide.tsx');
const RN_MARK = read('components/brand/MaglevMark.tsx');
const RN_TYPES = read('modules/maglev-engine/src/MaglevSettings.types.ts');

const KT_COPY = read(`${SCREEN}/OnboardingCopy.kt`);
const KT_LOGIC = read(`${SCREEN}/OnboardingLogic.kt`);
const KT_UI = read(`${SCREEN}/OnboardingScreen.kt`);
const KT_DATA = read(`${DATA}/OnboardingState.kt`);
const KT_ACTIONS = read(`${DATA}/OnboardingActions.kt`);
const KT_STORE = read(`${DATA}/SettingsStore.kt`);
const KT_SCREENS = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt');
const KT_ALL = [KT_COPY, KT_LOGIC, KT_UI, KT_DATA, KT_ACTIONS].join('\n');

// --- copy ---------------------------------------------------------------------------------------

console.log('Copy: every string from the RN screen and its constants');

const copyBlock = /export const onboarding = \{([\s\S]*?)\n\};/.exec(RN_COPY_FILE)?.[1] ?? '';
const stepEntries = [...copyBlock.matchAll(/(\w+): \{\s*title: '([^']+)',\s*body: '([^']+)',(?:\s*detail: '([^']+)',)?\s*\}/g)].map((m) => ({
  step: m[1],
  title: m[2],
  body: m[3],
  detail: m[4],
}));
check(`the RN onboarding copy has its four steps (${stepEntries.map((e) => e.step).join(', ')})`, stepEntries.length === 5);
for (const entry of stepEntries) {
  const name = entry.step[0].toUpperCase() + entry.step.slice(1);
  check(`  ${entry.step} title`, KT_COPY.includes(`const val ${entry.step}Title = "${entry.title}"`));
  check(`  ${entry.step} body`, KT_COPY.includes(`const val ${entry.step}Body = "${entry.body}"`));
  if (entry.detail) check(`  ${entry.step} detail`, KT_COPY.includes(`const val ${entry.step}Detail = "${entry.detail}"`));
  check(`  ${entry.step} is a step in Kotlin`, KT_LOGIC.includes(`OnboardingStep.${name}`));
}

const buttonLabels = [...new Set([...RN_SCREEN.matchAll(/<Button label="([^"]+)"/g)].map((m) => m[1]))];
check(`the RN screen has its button labels (${buttonLabels.join(', ')})`, buttonLabels.length >= 8);
for (const label of buttonLabels) check(`  button "${label}"`, KT_COPY.includes(`"${label}"`));

const rows = [...RN_SCREEN.matchAll(/<ListRow\s+title="([^"]+)"\s+subtitle="([^"]+)"/gs)].map((m) => ({ title: m[1], subtitle: m[2] }));
check('the RN mobile-data step has its two rows', rows.length === 2);
for (const row of rows) {
  check(`  row "${row.title}"`, KT_COPY.includes(`"${row.title}"`));
  check(`  row subtitle "${row.subtitle}"`, KT_COPY.includes(`"${row.subtitle}"`));
}

check('the folder caption', RN_SCREEN.includes('Files are copied there when they finish.') && KT_COPY.includes('"Files are copied there when they finish."'));
check('the default folder label', RN_SCREEN.includes("DEFAULT_FOLDER_LABEL = 'Download/Maglev'") && KT_COPY.includes('const val defaultFolder = "Download/Maglev"'));
check('the app-storage label', RN_SCREEN.includes("'App storage'") && KT_COPY.includes('const val appStorage = "App storage"'));
check('the folder row label keeps its template', RN_SCREEN.includes('Current folder ${folderLabel}') && KT_COPY.includes('fun currentFolder(label: String): String = "Current folder $label"'));
check('the progress label keeps its template', RN_PROGRESS.includes('Step ${index + 1} of ${total}') && KT_COPY.includes('fun progress(step: Int, total: Int): String = "Step $step of $total"'));

const refused = /storageRefused: '([^']+)'/.exec(RN_COPY_FILE)?.[1];
check('the storage-refused notice', refused != null && KT_COPY.includes(`const val storageRefused = "${refused}"`));

check('copy lives in one file (the screen names OnboardingCopy, never a literal title)', !/Download almost any link/.test(KT_UI) && !/Download almost any link/.test(KT_LOGIC));
const unusedCopy = [...KT_COPY.matchAll(/const val (\w+) = /g)]
  .map((m) => m[1])
  .filter((name) => !KT_UI.includes(`OnboardingCopy.${name}`) && !KT_LOGIC.includes(`OnboardingCopy.${name}`));
check(`every copy constant is used (${unusedCopy.join(', ') || 'none unused'})`, unusedCopy.length === 0);

// --- steps --------------------------------------------------------------------------------------

console.log('Steps: the same list, conditions and order');

const notifApi = Number(/NEEDS_NOTIFICATION_STEP = Platform\.OS !== 'android' \|\| API_LEVEL >= (\d+)/.exec(RN_SCREEN)?.[1]);
const legacyApi = Number(/NEEDS_LEGACY_STORAGE = Platform\.OS === 'android' && API_LEVEL <= (\d+)/.exec(RN_SCREEN)?.[1]);
check(`the RN thresholds are read (${notifApi}, ${legacyApi})`, Number.isFinite(notifApi) && Number.isFinite(legacyApi));
check('the notification threshold matches', KT_LOGIC.includes(`NOTIFICATIONS_SINCE_API = ${notifApi}`) && KT_LOGIC.includes(`apiLevel >= NOTIFICATIONS_SINCE_API`));
check('the legacy storage threshold matches', KT_LOGIC.includes(`LEGACY_STORAGE_UNTIL_API = ${legacyApi}`) && KT_LOGIC.includes(`apiLevel <= LEGACY_STORAGE_UNTIL_API`));

const stepsExpr = /const STEPS: StepId\[\] = NEEDS_NOTIFICATION_STEP\s*\?\s*\[([^\]]+)\]\s*:\s*\[([^\]]+)\]/.exec(RN_SCREEN);
const rnSteps = (stepsExpr?.[1] ?? '').split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
const rnStepsNoNotif = (stepsExpr?.[2] ?? '').split(',').map((s) => s.trim().replace(/'/g, '')).filter(Boolean);
check(`the RN steps are read (${rnSteps.join(' > ')})`, rnSteps.length === 5 && rnStepsNoNotif.length === 4);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const enumValues = [...(/internal enum class OnboardingStep \{([^}]+)\}/.exec(KT_LOGIC)?.[1] ?? '').matchAll(/\b([A-Z]\w+)\b/g)].map((m) => m[1]);
check('the Kotlin enum is the RN steps, in order', JSON.stringify(enumValues) === JSON.stringify(rnSteps.map(cap)), enumValues.join(', '));
const addOrder = [...KT_LOGIC.matchAll(/add\(OnboardingStep\.(\w+)\)/g)].map((m) => m[1]);
check('the step list adds them in the RN order', JSON.stringify(addOrder) === JSON.stringify(rnSteps.map(cap)), addOrder.join(' > '));
check('the notification step is conditional', /if \(needsNotificationStep\(apiLevel\)\) add\(OnboardingStep\.Notifications\)/.test(KT_LOGIC));
check('the last step is the mobile-data one', /val last: Boolean get\(\) = index >= steps\.lastIndex/.test(KT_LOGIC) && rnSteps[rnSteps.length - 1] === 'mobileData');

// --- the folder row -----------------------------------------------------------------------------

console.log('Folder row: the RN rule, in the same order');

const rnFolder = /const folderLabel = folder[\s\S]{0,220}?DEFAULT_FOLDER_LABEL;/.exec(RN_SCREEN)?.[0] ?? '';
const rnOrder = ["folder.displayName", "storageStatus?.fallback && !legacyAccessPending", "'App storage'", 'DEFAULT_FOLDER_LABEL'].map((t) => rnFolder.indexOf(t));
check('the RN rule is read (saved name, fallback, app storage, default)', rnOrder.every((i) => i >= 0) && rnOrder.every((i, k) => k === 0 || i > rnOrder[k - 1]));
const ktFolderFn = /internal fun folderLabel\([\s\S]*?\n\n/.exec(KT_LOGIC)?.[0] ?? '';
const ktOrder = ['savedName ?:', 'storageFallback && !legacyAccessPending', 'APP_STORAGE_LABEL', 'DEFAULT_FOLDER_LABEL'].map((t) => ktFolderFn.indexOf(t));
check('the Kotlin rule keeps that order', ktOrder.every((i) => i >= 0) && ktOrder.every((i, k) => k === 0 || i > ktOrder[k - 1]), ktFolderFn.trim());
check('legacy access is pending only on old Android without the grant', /needsLegacyStorage\(apiLevel\) && legacyStorage != "granted"/.test(KT_LOGIC));
check('the staging caption shows only for a staging folder', RN_SCREEN.includes("folder?.mode === 'staging'") && KT_UI.includes('saved.folder?.mode == "staging"'));

// --- settings keys ------------------------------------------------------------------------------

console.log('Settings keys: the same three writes into the one payload');

check('the RN writes onboarded', /updateSettings\(\{ onboarded: true \}\)/.test(RN_SCREEN));
check('the RN writes network.wifiOnly and onboarded', /updateSettings\(\(prev\) => \(\{ network: \{ \.\.\.prev\.network, wifiOnly \}, onboarded: true \}\)\)/.test(RN_SCREEN));
check('the RN writes the picked download folder', /updateSettings\(\{ downloadFolder: \{ uri: res\.uri, displayName: res\.displayName, mode: res\.mode \} \}\)/.test(RN_SCREEN));

const bodyWrites = [...new Set([...KT_DATA.matchAll(/body\["(\w+)"\]\s*=/g)].map((m) => m[1]))].sort();
const networkWrites = [...new Set([...KT_DATA.matchAll(/network\["(\w+)"\]\s*=/g)].map((m) => m[1]))].sort();
check('Kotlin writes exactly onboarded, network and downloadFolder', JSON.stringify(bodyWrites) === JSON.stringify(['downloadFolder', 'network', 'onboarded']), bodyWrites.join(', '));
check('Kotlin writes only wifiOnly into network', JSON.stringify(networkWrites) === JSON.stringify(['wifiOnly']), networkWrites.join(', '));
check('Kotlin writes the folder as uri, displayName and mode', /"uri" to folder\.uri/.test(KT_DATA) && /"displayName" to folder\.displayName/.test(KT_DATA) && /"mode" to folder\.mode/.test(KT_DATA));
check('the payload key is the one settings key', KT_STORE.includes('settingsBody(kv.read())') && !/const val \w*KEY\s*=/.test(KT_DATA));

// --- defaults -----------------------------------------------------------------------------------

console.log('Defaults: nothing invented');

check('Wi-Fi only starts off', /const \[wifiOnly, setWifiOnly\] = useState\(false\)/.test(RN_SCREEN) && /val wifiOnly: Boolean = false/.test(KT_LOGIC) && /val wifiOnly: Boolean = false/.test(KT_DATA));
check('onboarded is off by default', /onboarded: false/.test(RN_TYPES) && /val onboarded: Boolean = false/.test(KT_DATA));

// --- accessibility ------------------------------------------------------------------------------

console.log('Accessibility: the same roles, labels and states');

check('the rail is a progress bar with the step label', RN_PROGRESS.includes('accessibilityRole="progressbar"') && RN_PROGRESS.includes('accessibilityValue={{ min: 1, max: total, now: index + 1 }}'));
check('  Kotlin keeps the range and the label', KT_UI.includes('progressBarRangeInfo = ProgressBarRangeInfo(index + 1f, 1f..total.toFloat())') && KT_UI.includes('contentDescription = OnboardingCopy.progress(index + 1, total)'));
check('the step title is a header', RN_STEP_LAYOUT.includes('accessibilityRole="header"') && KT_UI.includes('Modifier.semantics { heading() }'));
check('the folder row is one labelled element', KT_UI.includes('contentDescription = OnboardingCopy.currentFolder(label)'));
check('both mobile-data rows are radio choices', (RN_SCREEN.match(/\bselected=/g) || []).length === 2 && (KT_UI.match(/selected = /g) || []).length === 2);
check('the brand mark is an image named Maglev', RN_MARK.includes("accessibilityLabel: 'Maglev'") && KT_UI.includes('contentDescription = OnboardingCopy.brandLabel') && KT_COPY.includes('const val brandLabel = "Maglev"'));
check('every press goes through a kit control (the kit owns the 44 dp target)', !KT_UI.includes('.clickable(') && !KT_UI.includes('PressableScale(') && KT_UI.includes('Button(') && KT_UI.includes('ListRow('));
check('the screen keeps the RN test id', RN_SCREEN.includes('testID="onboarding"') && KT_UI.includes('testTag("onboarding")'));

// --- wiring -------------------------------------------------------------------------------------

console.log('Wiring: the host data, the kit, one registration');

for (const primitive of ['Button', 'ListRow', 'Banner', 'PixelIcon', 'KitText']) {
  check(`  uses the kit's ${primitive}`, new RegExp(`import com\\.maglev\\.engine\\.ui\\.kit\\.${primitive}\\b`).test(KT_UI));
}
check('the screen has no hex of its own', !/#[0-9a-fA-F]{6}\b/.test(KT_ALL));
check('the screen reads no kv or prefs directly', !/KvStore|SharedPreferences/.test(KT_UI));
check('the screen reads the host settings and engine status', KT_UI.includes('settings: SettingsStore') && KT_UI.includes('engineStatus: EngineStatusStore') && KT_UI.includes('settings.onboarding.collectAsState()') && KT_UI.includes('engineStatus.storage.collectAsState()') && KT_UI.includes('engineStatus.permissions.collectAsState()'));
check('the settings store holds the onboarding slice beside the appearance', /val onboarding: StateFlow<OnboardingSettings>/.test(KT_STORE) && /_onboarding\.value = onboardingOf\(body\)/.test(KT_STORE) && /fun updateOnboarding\(/.test(KT_STORE));
check('the flow is registered at /onboarding', /"\/onboarding" to ComposeScreen/.test(KT_SCREENS) && KT_SCREENS.includes('OnboardingScreen('));
check('back only goes to the previous step', KT_UI.includes('BackHandler(enabled = flow.index > 0)'));

// --- files and registration ---------------------------------------------------------------------

console.log('Files: balanced sources and the checks registered');

const TEST_LOGIC = read('modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/onboarding/OnboardingLogicTest.kt');
const TEST_STATE = read('modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/OnboardingStateTest.kt');
for (const [name, src] of [
  ['OnboardingCopy.kt', KT_COPY],
  ['OnboardingLogic.kt', KT_LOGIC],
  ['OnboardingScreen.kt', KT_UI],
  ['OnboardingState.kt', KT_DATA],
  ['OnboardingActions.kt', KT_ACTIONS],
  ['SettingsStore.kt', KT_STORE],
  ['OnboardingLogicTest.kt', TEST_LOGIC],
  ['OnboardingStateTest.kt', TEST_STATE],
]) {
  check(`${name}: balanced brackets`, balanced(src));
}
check('the route exists in the registry', /Destination\("\/onboarding"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')));
check('the parity check is in the ui area', read('scripts/run-checks.js').includes('test-compose-onboarding|ui|'));
check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-onboarding.js'));
check('the JVM suite runs in package.json', /"test:compose-onboarding-jvm": "node scripts\/test-compose-onboarding-jvm\.js"/.test(read('package.json')));
check('the JVM suite covers the step machine', /fun `the steps keep the RN order`/.test(TEST_LOGIC) && /fun `the flow moves one step at a time/.test(TEST_LOGIC));
check('the JVM suite covers the defaults and the payload', /fun `wifi only starts off/.test(TEST_LOGIC) && /fun `writing onboarded keeps/.test(TEST_STATE));

console.log(failed === 0 ? '\ncompose onboarding parity: every check passed' : `\ncompose onboarding parity: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
