#!/usr/bin/env node
/**
 * Runs the pure Kotlin Feeds suite with JUnit, without Gradle and without a device.
 *
 * Compiles the Feeds tab's copy and pure decisions, the Feeds data store and the shared feed
 * parser with their JUnit files, using a Kotlin compiler (from the Gradle cache when kotlinc is
 * not installed) against android.jar from the local SDK, and runs each test class through JUnit.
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
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/feeds';
const SCREEN_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/feeds';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const DATA_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure Feeds layer: no androidx.compose import. FeedsScreen.kt is Compose and stays out,
// and so does FeedFetcher.kt (it opens a connection).
const PURE = [
  `${SCREEN}/FeedsCopy.kt`,
  `${SCREEN}/FeedsLogic.kt`,
  `${DATA}/FeedsState.kt`,
  `${DATA}/FeedsStore.kt`,
  `${DATA}/FeedFetcher.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/feeds/FeedParser.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/OwnNetwork.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/TorrentFetcher.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/LocalHost.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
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
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the feeds JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the feeds JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the feeds JVM suite did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the feeds JVM suite did not run');
// android.jar's org.json is a stub that throws; the Gradle cache has the real one the app uses.
const orgJson = moduleJars('org.json/json');
// StateFlow holders compile and link against the coroutines jar the app already builds with.
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
// The parser test reads XML with the same kxml2 the Gradle test classpath has.
const kxml = [...moduleJars('net.sf.kxml/kxml2'), ...moduleJars('xmlpull/xmlpull')];

const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...orgJson, ...coroutines, ...kxml, androidJar].join(path.delimiter);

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
  `${SCREEN_TEST}/FeedsLogicTest.kt`,
  `${DATA_TEST}/FeedsStateTest.kt`,
  `${DATA_TEST}/FeedsStoreTest.kt`,
  'modules/maglev-engine/android/src/test/java/com/maglev/engine/feeds/FeedParserTest.kt',
];
const testFiles = TEST_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)) && /@Test\b/.test(read(f)));
const classes = testFiles.map((f) => {
  const src = read(f);
  const pkg = /^package\s+([\w.]+)/m.exec(src)?.[1] ?? '';
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(src);
  return m ? `${pkg}.${m[1]}` : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean), testFiles.filter((_, i) => !classes[i]).join(', '));
check('the suite covers the Feeds copy and rules, the saved payloads, the store and the parser', ['FeedsLogicTest', 'FeedsStateTest', 'FeedsStoreTest', 'FeedParserTest'].every((c) => classes.some((fqn) => fqn?.endsWith(`.${c}`))));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-feeds-jvm-'));
const out = path.join(dir, 'junit-out');
fs.mkdirSync(out);
const composeDir = path.join(dir, 'compose');
fs.mkdirSync(composeDir);
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-d', out, ...sources]
    : ['-classpath', runtimeCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure Feeds sources and their JUnit files compile');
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

// --- the Compose screen: compiled when Compose is in the Gradle cache ---------------------------------
// The composables cannot run without a device, but they can be type-checked and code-generated with the
// real Compose jars and the Compose compiler plugin. Absent artifacts skip this part; the JUnit suite above
// still runs.

const AAR_JAVA = 'androidx.compose';

/** One classes.jar per Compose AAR, the newest version of each artifact, extracted to [dir]. */
function extractComposeJars(dir) {
  const cache = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches', 'modules-2', 'files-2.1');
  if (!fs.existsSync(cache)) return [];
  if (spawnSync('jar', ['--version'], { encoding: 'utf8' }).error) return [];
  const jars = [];
  for (const group of fs.readdirSync(cache)) {
    if (!group.startsWith(AAR_JAVA)) continue;
    for (const name of fs.readdirSync(path.join(cache, group))) {
      const base = path.join(cache, group, name);
      // One version per artifact: mixing two versions would put two copies of a class on the classpath.
      const version = fs.readdirSync(base).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop();
      const files = [];
      (function walk(p) {
        for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
          const q = path.join(p, entry.name);
          if (entry.isDirectory()) walk(q);
          else if (entry.name.endsWith('.aar')) files.push(q);
        }
      })(path.join(base, version));
      for (const aar of files) {
        const target = fs.mkdtempSync(path.join(dir, 'aar-'));
        if (spawnSync('jar', ['xf', aar, 'classes.jar'], { cwd: target }).status === 0) jars.push(path.join(target, 'classes.jar'));
      }
    }
  }
  return jars;
}

const composeJarList = extractComposeJars(composeDir);
// The Compose compiler plugin is tied to one Kotlin version; the compiler of that same version must be cached.
const composePlugin = versions('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable');
const composeKotlin = [...composePlugin].reverse().find((v) => versions('org.jetbrains.kotlin/kotlin-compiler-embeddable').includes(v));
if (!composeJarList.length || !composeKotlin) {
  console.log(`\n⏭️  SKIP: no Compose artifacts in the Gradle cache, so the Feeds screen was not compiled (the pure suite above still ran)`);
} else {
  console.log('\nThe Compose screen');
  const plugin = moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable', composeKotlin)[0];
  const composeCompilerCp = [
    ...moduleJars('org.jetbrains.kotlin/kotlin-compiler-embeddable', composeKotlin),
    ...moduleJars('org.jetbrains.kotlin/kotlin-stdlib', composeKotlin),
    ...moduleJars('org.jetbrains.kotlin/kotlin-script-runtime', composeKotlin),
    ...moduleJars('org.jetbrains.kotlin/kotlin-reflect', composeKotlin),
    ...coroutines,
    ...moduleJars('org.jetbrains.intellij.deps/trove4j'),
    ...moduleJars('org.jetbrains/annotations'),
  ];
  const composeRuntimeCp = [
    ...composeJarList,
    ...moduleJars('org.jetbrains.kotlin/kotlin-stdlib', composeKotlin),
    ...moduleJars('androidx.annotation/annotation-jvm'),
    ...moduleJars('androidx.collection/collection-jvm'),
    ...coroutines,
    ...orgJson,
    androidJar,
  ].join(path.delimiter);
  const packageDir = (p) => fs.readdirSync(path.join(ROOT, p)).filter((f) => f.endsWith('.kt')).map((f) => `${p}/${f}`);
  const UI = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui';
  const NAV = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation';
  const composeSources = [
    ...packageDir(`${UI}/theme`),
    ...packageDir(`${UI}/kit`),
    ...packageDir(`${UI}/screens/feeds`),
    `${UI}/data/FeedsState.kt`,
    `${UI}/data/FeedsStore.kt`,
    `${NAV}/Router.kt`,
    `${NAV}/RouteRegistry.kt`,
    `${NAV}/RouteMatcher.kt`,
    `${NAV}/DeepLink.kt`,
    `${NAV}/Tabs.kt`,
    `${NAV}/Href.kt`,
    `${NAV}/NavigationState.kt`,
    `${UI}/navigation/RouteContext.kt`,
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
  ].map((f) => path.join(ROOT, f));
  const screenFiles = packageDir(`${UI}/screens/feeds`).map((f) => path.basename(f));
  check(`the screen files are in the Compose compile (${screenFiles.join(', ')})`, ['FeedsScreen.kt', 'FeedItemRow.kt', 'FeedsSheets.kt'].every((f) => screenFiles.includes(f)));
  const composeOut = fs.mkdtempSync(path.join(dir, 'compose-out-'));
  const composeCompile = spawnSync(
    'java',
    ['-cp', composeCompilerCp.join(path.delimiter), 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', '-no-stdlib', '-no-reflect', `-Xplugin=${plugin}`, '-classpath', composeRuntimeCp, '-d', composeOut, ...composeSources],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const errors = `${composeCompile.stdout || ''}${composeCompile.stderr || ''}`.split('\n').filter((l) => /error:|exception:/.test(l));
  if (composeCompile.status === 0 && !errors.length) {
    check(`the Feeds screen and the kit it uses compile against Compose (${composeSources.length} sources, Kotlin ${composeKotlin})`, true);
  } else {
    failed++;
    console.error(`  FAIL the Feeds screen and the kit it uses compile against Compose`);
    console.error(errors.slice(0, 12).join('\n'));
  }
}

fs.rmSync(dir, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose feeds JVM: ${total} tests passed` : `\ncompose feeds JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
