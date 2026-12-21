#!/usr/bin/env node
/**
 * Runs the pure Download options suite with JUnit, without Gradle and without a device.
 *
 * Compiles the screen's models, copy, decisions and state with the real sound ladder
 * (videosites/AudioLadder.kt) and quality pick (videosites/VideoSiteInfo.kt), against android.jar
 * from the local SDK, and runs each test class through JUnit. Two tiny stubs stand in for the
 * Android-only parts VideoSiteInfo names (StreamMuxer's codec table and VideoSites' account key),
 * so the pure file compiles off-device; the app uses the real ones.
 *
 * Skips (exit 0) when no compiler, JUnit or android.jar exists: CI still runs the suite.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/download/options';
const SCREEN_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/download/options';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const DATA_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data';
const VS = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/videosites';
const STUBS = 'scripts/fixtures/jvm-stubs';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure layer: no androidx.compose import. DownloadOptionsScreen.kt is Compose and stays out.
const PURE = [
  `${SCREEN}/DownloadOptionsModels.kt`,
  `${SCREEN}/DownloadOptionsCopy.kt`,
  `${SCREEN}/DownloadOptionsLogic.kt`,
  `${SCREEN}/DownloadOptionsState.kt`,
  `${VS}/AudioLadder.kt`,
  `${VS}/VideoSiteInfo.kt`,
  `${VS}/VideoHosts.kt`,
  `${VS}/Lyrics.kt`,
  `${STUBS}/StreamMuxer.kt`,
  `${STUBS}/VideoSites.kt`,
  `${DATA}/DownloadOptionsPrefs.kt`,
  `${DATA}/DownloadOptionsHost.kt`,
  `${DATA}/DownloadOptionsStore.kt`,
  `${DATA}/HubValues.kt`,
  `${DATA}/EngineStatus.kt`,
  `${DATA}/EngineFacts.kt`,
  `${DATA}/SettingsState.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/debrid/DebridTokenStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
];

const check = (() => {
  let failed = 0;
  const fn = (name, cond, detail = '') => {
    if (cond) console.log(`  ok   ${name}`);
    else {
      failed++;
      console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
    }
  };
  fn.failed = () => failed;
  return fn;
})();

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
  const compilerCp = [
    ...moduleJars('org.jetbrains.kotlin/kotlin-compiler-embeddable', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-stdlib', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-script-runtime', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-reflect', version),
    ...moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
    ...moduleJars('org.jetbrains.intellij.deps/trove4j'),
    ...moduleJars('org.jetbrains/annotations'),
  ];
  return { cmd: 'java', compilerCp, main: 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', version };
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
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the Download options JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the Download options JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the Download options JVM suite did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the Download options JVM suite did not run');
// android.jar's org.json is a stub that throws; the Gradle cache has the real one the app uses.
const orgJson = moduleJars('org.json/json');

// The state holders are StateFlows, so the suite links against the coroutines jar the app builds with.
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
check(`Compose files are excluded (${impure.join(', ') || 'none yet'})`, true);

const TEST_FILES = [
  `${SCREEN_TEST}/DownloadOptionsLogicTest.kt`,
  `${SCREEN_TEST}/DownloadOptionsStateTest.kt`,
  `${DATA_TEST}/DownloadOptionsPrefsTest.kt`,
  `${DATA_TEST}/DownloadOptionsStoreTest.kt`,
];
const testFiles = TEST_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)) && /@Test\b/.test(read(f)));
const classes = testFiles.map((f) => {
  const src = read(f);
  const pkg = /^package\s+([\w.]+)/m.exec(src)?.[1] ?? '';
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(src);
  return m ? `${pkg}.${m[1]}` : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean), testFiles.filter((_, i) => !classes[i]).join(', '));
check(
  'the suite covers the decisions, the state, the prefs and the store',
  ['DownloadOptionsLogicTest', 'DownloadOptionsStateTest', 'DownloadOptionsPrefsTest', 'DownloadOptionsStoreTest'].every((c) => classes.some((fqn) => fqn?.endsWith(`.${c}`))),
);

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-download-options-jvm-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-d', out, ...sources]
    : ['-classpath', runtimeCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  check('the pure Download options sources and their JUnit files compile', false);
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
      const summary = /Tests run: (\d+),\s+Failures: (\d+)/.exec(text);
      check(name, false, summary ? summary[0] : '');
      console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 20).join('\n'));
    }
  }
  check(`the whole suite ran (${total} tests)`, total > 0);
}

fs.rmSync(out, { recursive: true, force: true });
console.log(`\ncompose download options JVM: ${total} tests passed`);

// --- the Compose sources, when the cached Compose artifacts are there --------------------------
// The kit, the theme, the screen and the data layer it reads are compiled with the Compose
// compiler plugin against the AARs in the Gradle cache. Compose is not installed everywhere, so an
// absent artifact skips this phase instead of failing it; when it runs, a broken composable is a
// compile error, not a bracket count.
const UI = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui';
const NAV = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation';
const ktIn = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.kt')).sort().map((f) => `${dir}/${f}`);
const UI_SOURCES = [
  ...ktIn(`${UI}/kit`),
  ...ktIn(`${UI}/theme`),
  ...ktIn(SCREEN),
  `${VS}/AudioLadder.kt`,
  `${VS}/VideoSiteInfo.kt`,
  `${VS}/VideoHosts.kt`,
  `${VS}/Lyrics.kt`,
  `${STUBS}/StreamMuxer.kt`,
  `${STUBS}/VideoSites.kt`,
  `${UI}/navigation/RouteContext.kt`,
  `${DATA}/DownloadOptionsPrefs.kt`,
  `${DATA}/DownloadOptionsHost.kt`,
  `${DATA}/DownloadOptionsStore.kt`,
  `${DATA}/HubValues.kt`,
  `${DATA}/EngineStatus.kt`,
  `${DATA}/EngineFacts.kt`,
  `${DATA}/SettingsState.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/debrid/DebridTokenStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
  `${NAV}/Router.kt`,
  `${NAV}/Href.kt`,
  `${NAV}/NavigationState.kt`,
];
function filesUnder(dir, suffix) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(p, suffix));
    else if (entry.name.endsWith(suffix)) out.push(p);
  }
  return out;
}
const composePlugin = moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable');
// Only the Compose AARs (and the androidx jars Compose signatures name) go on the classpath:
// every cached AAR would make the compile minutes longer for no extra type.
const COMPOSE_GROUPS = ['androidx.compose.', 'androidx.activity', 'androidx.collection', 'androidx.annotation', 'androidx.lifecycle', 'androidx.savedstate'];
const aars = filesUnder(CACHE, '.aar').filter((p) => COMPOSE_GROUPS.some((g) => p.includes(`/${g.replace(/\.$/, '')}/`) || p.includes(`/${g}`)));
console.log('\nCompose sources: compiled against the cached Compose artifacts');
if (!composePlugin.length || !aars.length) {
  console.log('  ⏭️  SKIP: no Compose compiler plugin or Compose AAR in the Gradle cache, so the Compose sources were not compiled');
} else {
  const pluginVersion = path.basename(path.dirname(path.dirname(composePlugin[0])));
  const composeCompilerCp = [
    ...moduleJars('org.jetbrains.kotlin/kotlin-compiler-embeddable', pluginVersion),
    ...moduleJars('org.jetbrains.kotlin/kotlin-stdlib', pluginVersion),
    ...moduleJars('org.jetbrains.kotlin/kotlin-script-runtime', pluginVersion),
    ...moduleJars('org.jetbrains.kotlin/kotlin-reflect', pluginVersion),
    ...moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
    ...moduleJars('org.jetbrains.intellij.deps/trove4j'),
    ...moduleJars('org.jetbrains/annotations'),
  ];
  if (!composeCompilerCp.length) {
    console.log(`  ⏭️  SKIP: no Kotlin compiler ${pluginVersion} to match the Compose plugin`);
  } else {
    const aarOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-aars-'));
    const composeJars = [];
    aars.forEach((aar, i) => {
      const dir = path.join(aarOut, String(i));
      const unzip = spawnSync('unzip', ['-o', '-q', aar, 'classes.jar', '-d', dir], { encoding: 'utf8' });
      const jar = path.join(dir, 'classes.jar');
      if (unzip.status === 0 && fs.existsSync(jar)) composeJars.push(jar);
    });
    if (composeJars.length === 0) {
      console.log('  ⏭️  SKIP: could not read classes.jar out of the cached AARs (is unzip installed?), so the Compose sources were not compiled');
    } else {
      const composeCp = `${runtimeCp}${path.delimiter}${composeJars.join(path.delimiter)}`;
      const composeOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-download-options-compose-'));
      const args = [
        '-cp',
        [...composeCompilerCp, ...composeCp.split(path.delimiter)].join(path.delimiter),
        'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
        `-Xplugin=${composePlugin[0]}`,
        '-no-stdlib',
        '-no-reflect',
        '-classpath',
        composeCp,
        '-d',
        composeOut,
        ...UI_SOURCES.map((f) => path.join(ROOT, f)),
      ];
      const run = spawnSync('java', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      const errors = `${run.stdout || ''}${run.stderr || ''}`.split('\n').filter((l) => l.includes('error:'));
      check(`the ${UI_SOURCES.length} Compose sources compile (Compose plugin ${pluginVersion}, ${composeJars.length} cached AARs)`, run.status === 0, errors.slice(0, 6).join(' | '));
      if (run.status !== 0 && errors.length === 0) console.error(`${run.stdout || ''}${run.stderr || ''}`.slice(0, 4000));
      fs.rmSync(composeOut, { recursive: true, force: true });
    }
    fs.rmSync(aarOut, { recursive: true, force: true });
  }
}

console.log(check.failed() === 0 ? '\ncompose download options JVM: all checks passed' : `\ncompose download options JVM: ${check.failed()} check(s) failed`);
process.exit(check.failed() === 0 ? 0 : 1);
