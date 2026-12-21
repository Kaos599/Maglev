#!/usr/bin/env node
/**
 * Runs the pure Kotlin settings and Browser settings suites with JUnit, without Gradle and
 * without a device.
 *
 * Compiles the settings index/search, the hub's pure row model, the Browser settings hub's
 * prefs, rows and bookmark transfer rules, the Power slider's decisions, the settings payload
 * store and their JUnit files with a Kotlin compiler (from the Gradle cache when kotlinc is not
 * installed), against android.jar from the local SDK, and runs each test class through JUnit.
 * The same classes run in CI as part of `:maglev-engine:testDebugUnitTest`; this is the same
 * evidence, sooner.
 *
 * Skips (exit 0) when no compiler, JUnit or android.jar exists: CI still runs the suite.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings';
const SCREEN_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings';
const DATA_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data';
const BROWSER = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser';
const BROWSER_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/browser';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure settings layer: no androidx.compose import. SettingsFocus.kt and the hub screen are
// Compose and stay out; SettingsPage.kt is UI too.
const PURE = [
  `${SCREEN}/SettingsIndex.kt`,
  `${SCREEN}/SettingsSearch.kt`,
  `${SCREEN}/SliderLogic.kt`,
  `${SCREEN}/downloads/DownloadsCopy.kt`,
  `${SCREEN}/downloads/DownloadsLogic.kt`,
  `${SCREEN}/appearance/InterfaceCopy.kt`,
  `${SCREEN}/hub/SettingsHubCopy.kt`,
  `${SCREEN}/hub/SettingsHubLogic.kt`,
  `${SCREEN}/notifications/NotificationsCopy.kt`,
  `${SCREEN}/notifications/NotificationsLogic.kt`,
  `${SCREEN}/power/PowerCopy.kt`,
  `${SCREEN}/power/PowerLogic.kt`,
  `${SCREEN}/browser/BrowserSettingsCopy.kt`,
  `${SCREEN}/browser/BrowserSettingsLogic.kt`,
  `${BROWSER}/Bookmarks.kt`,
  `${BROWSER}/BookmarkFile.kt`,
  `${BROWSER}/SearchEngines.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/HubValues.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/BrowserPrefsState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/BrowserSettingsStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/EngineFacts.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/SettingsState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/SettingsStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/SpeedSettings.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/DownloadsState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/OnboardingState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/TabPrefsState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/SortFolders.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/StorageState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/debrid/DebridTokenStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
];

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

const skip = (why) => {
  console.log(`⏭️  SKIP: ${why}`);
  process.exit(0);
};

// --- finding a compiler, JUnit and android.jar --------------------------------------------------

const CACHE = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches', 'modules-2', 'files-2.1');

function jarsUnder(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...jarsUnder(p));
    else if (entry.name.endsWith('.jar') && !entry.name.endsWith('-sources.jar') && !entry.name.endsWith('-javadoc.jar')) out.push(p);
  }
  return out;
}

function versions(groupAndName) {
  const base = path.join(CACHE, groupAndName);
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base)
    .filter((v) => jarsUnder(path.join(base, v)).length > 0)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

function moduleJars(groupAndName, version) {
  const all = versions(groupAndName);
  if (!all.length) return [];
  const pick = version && all.includes(version) ? version : all[all.length - 1];
  return jarsUnder(path.join(CACHE, groupAndName, pick));
}

function findCompiler() {
  const kotlinc = process.env.KOTLINC || 'kotlinc';
  const probe = spawnSync(kotlinc, ['-version'], { encoding: 'utf8' });
  if (!probe.error && probe.status === 0) return { cmd: kotlinc, compilerCp: [] };
  const compilerVersions = versions('org.jetbrains.kotlin/kotlin-compiler-embeddable');
  if (!compilerVersions.length) return null;
  const version = compilerVersions[compilerVersions.length - 1];
  const jars = [
    ...moduleJars('org.jetbrains.kotlin/kotlin-compiler-embeddable', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-stdlib', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-script-runtime', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-reflect', version),
    ...moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
    ...moduleJars('org.jetbrains.intellij.deps/trove4j'),
    ...moduleJars('org.jetbrains/annotations'),
  ];
  return { cmd: 'java', compilerCp: jars, main: 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', version };
}

/** The highest android.jar under $ANDROID_HOME/platforms, or null. */
function findAndroidJar() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) return null;
  const platforms = path.join(sdk, 'platforms');
  if (!fs.existsSync(platforms)) return null;
  const jars = fs
    .readdirSync(platforms)
    .map((v) => path.join(platforms, v, 'android.jar'))
    .filter((p) => fs.existsSync(p))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return jars.length ? jars[jars.length - 1] : null;
}

const compiler = findCompiler();
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the settings JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the settings JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the settings JVM suite did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the settings JVM suite did not run');
// android.jar's org.json is a stub that throws; the Gradle cache has the real one the app uses.
const orgJson = moduleJars('org.json/json');
// StateFlow holders compile and link against the coroutines jar the app already builds with.
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');

const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...orgJson, ...coroutines, androidJar].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);
console.log(`android.jar: ${androidJar}`);

for (const file of PURE) check(`${path.basename(file)} is part of the pure suite`, fs.existsSync(path.join(ROOT, file)));
const impure = fs
  .readdirSync(path.join(ROOT, SCREEN), { recursive: true })
  .filter((f) => String(f).endsWith('.kt'))
  .map(String)
  .filter((f) => read(`${SCREEN}/${f}`).includes('androidx.compose'));
check(`Compose files are excluded (${impure.join(', ')})`, impure.length > 0);

// The test files this suite owns; the other JUnit classes in the tree belong to their own suites.
const TEST_FILES = [
  `${SCREEN_TEST}/SettingsSearchTest.kt`,
  `${SCREEN_TEST}/SettingsHubLogicTest.kt`,
  `${SCREEN_TEST}/SliderLogicTest.kt`,
  `${SCREEN_TEST}/downloads/DownloadsLogicTest.kt`,
  `${SCREEN_TEST}/notifications/NotificationsLogicTest.kt`,
  `${SCREEN_TEST}/power/PowerLogicTest.kt`,
  `${SCREEN_TEST}/BrowserSettingsLogicTest.kt`,
  `${DATA_TEST}/HubValuesTest.kt`,
  `${DATA_TEST}/SettingsStateTest.kt`,
  `${DATA_TEST}/DownloadsStateTest.kt`,
  `${DATA_TEST}/TabPrefsStateTest.kt`,
  `${DATA_TEST}/BrowserPrefsStateTest.kt`,
  `${DATA_TEST}/BrowserSettingsStoreTest.kt`,
  `${BROWSER_TEST}/BookmarkFileTest.kt`,
  `${BROWSER_TEST}/BookmarksTest.kt`,
];
const testFiles = TEST_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)) && /@Test\b/.test(read(f)));
const classes = testFiles.map((f) => {
  const src = read(f);
  const pkg = /^package\s+([\w.]+)/m.exec(src)?.[1] ?? '';
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(src);
  return m ? `${pkg}.${m[1]}` : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean), testFiles.filter((_, i) => !classes[i]).join(', '));
check('the suite covers search, focus, the hub rows, the slider stops, the retry, the notifications and power decisions, the payload reads and the browser hub', ['SettingsSearchTest', 'SettingsHubLogicTest', 'SliderLogicTest', 'DownloadsLogicTest', 'NotificationsLogicTest', 'PowerLogicTest', 'HubValuesTest', 'SettingsStateTest', 'DownloadsStateTest', 'TabPrefsStateTest', 'BrowserSettingsLogicTest', 'BrowserPrefsStateTest', 'BrowserSettingsStoreTest', 'BookmarkFileTest', 'BookmarksTest'].every((c) => classes.some((fqn) => fqn?.endsWith(`.${c}`))));

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-settings-jvm-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-d', out, ...sources]
    : ['-classpath', runtimeCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure settings sources and their JUnit files compile');
} else {
  check(`${sources.length} sources compile (${PURE.length} pure files, ${testFiles.length} test files)`, true);
}

let total = 0;
if (compile.status === 0) {
  for (const cls of classes) {
    const name = cls.split('.').pop();
    const run = spawnSync('java', ['-cp', `${out}${path.delimiter}${runtimeCp}`, 'org.junit.runner.JUnitCore', cls], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const text = `${run.stdout || ''}${run.stderr || ''}`;
    const ok = /OK \((\d+) tests?\)/.exec(text);
    if (run.status === 0 && ok) {
      total += Number(ok[1]);
      check(`${name}: ${ok[1]} tests passed`, Number(ok[1]) > 0);
    } else {
      failed++;
      const summary = /Tests run: (\d+),\s+Failures: (\d+)/.exec(text);
      console.error(`  FAIL ${name}${summary ? ` (${summary[0]})` : ''}`);
      console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 12).join('\n'));
    }
  }
  check(`the whole suite ran (${total} tests)`, total > 0);
}

fs.rmSync(out, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose settings JVM: ${total} tests passed` : `\ncompose settings JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
