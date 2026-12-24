#!/usr/bin/env node
/**
 * Runs the pure Add Links suite with JUnit, without Gradle and without a device.
 *
 * Compiles the link finder (the Kotlin twin of utils/linkBatch.ts), the Add Links copy and
 * decisions, and their JUnit files with a Kotlin compiler (from the Gradle cache when kotlinc is
 * not installed), against android.jar from the local SDK, and runs each test class through JUnit.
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
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/add/links';
const SCREEN_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/add/links';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure layer: no androidx.compose import. The screen and the host stay out.
const PURE = [
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/share/LinkFinder.kt',
  `${SCREEN}/AddLinksCopy.kt`,
  `${SCREEN}/LinkBatchLogic.kt`,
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

function compilerFor(version) {
  if (!version) return null;
  const jars = [
    ...moduleJars('org.jetbrains.kotlin/kotlin-compiler-embeddable', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-stdlib', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-script-runtime', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-reflect', version),
    ...moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
    ...moduleJars('org.jetbrains.intellij.deps/trove4j'),
    ...moduleJars('org.jetbrains/annotations'),
  ];
  if (!jars.length) return null;
  return { cmd: 'java', compilerCp: jars, main: 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', version };
}

function findCompiler() {
  const kotlinc = process.env.KOTLINC || 'kotlinc';
  const probe = spawnSync(kotlinc, ['-version'], { encoding: 'utf8' });
  if (!probe.error && probe.status === 0) return { cmd: kotlinc, compilerCp: [] };
  const compilerVersions = versions('org.jetbrains.kotlin/kotlin-compiler-embeddable');
  if (!compilerVersions.length) return null;
  return compilerFor(compilerVersions[compilerVersions.length - 1]);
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
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the Add Links JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the Add Links JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the Add Links JVM suite did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the Add Links JVM suite did not run');
// android.jar's org.json is a stub that throws; the Gradle cache has the real one the app uses.
const orgJson = moduleJars('org.json/json');

const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...orgJson, androidJar].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);
console.log(`android.jar: ${androidJar}`);

for (const file of PURE) check(`${path.basename(file)} is part of the pure suite`, fs.existsSync(path.join(ROOT, file)));

// The test files this suite owns: the finder's fixture test and the Add Links decisions.
const TEST_FILES = [
  `${SCREEN_TEST}/LinkBatchLogicTest.kt`,
];
const testFiles = TEST_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)) && /@Test\b/.test(read(f)));
const classes = testFiles.map((f) => {
  const src = read(f);
  const pkg = /^package\s+([\w.]+)/m.exec(src)?.[1] ?? '';
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(src);
  return m ? `${pkg}.${m[1]}` : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean), testFiles.filter((_, i) => !classes[i]).join(', '));
check('the suite covers the finder and the review list', ['LinkBatchLogicTest'].every((c) => classes.some((fqn) => fqn?.endsWith(`.${c}`))));

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-add-links-jvm-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-d', out, ...sources]
    : ['-classpath', runtimeCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure Add Links sources and their JUnit files compile');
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

// --- the composables, when Compose artifacts are cached ------------------------------------------

/**
 * Compiles the Add Links screen (and the kit it draws with) against the cached Compose 1.7.6
 * jars. With the cached Compose compiler plugin this is a real Compose compile: it proves the
 * Kotlin API surface and the composable rules, not the rendered screen; a rendering test is
 * still the emulator's job. Skips when the artifacts are not in the cache.
 */

// Every androidx group the Compose layer reads from (the bare `androidx.compose` is a prefix, not a group).
const composeGroups = fs
  .readdirSync(CACHE)
  .filter((g) => /^(androidx\.compose\..+|androidx\.collection|androidx\.annotation|androidx\.lifecycle|androidx\.savedstate|androidx\.core|androidx\.activity)$/.test(g));

// Android libraries ship as .aar; the compiler needs the classes.jar inside each one.
const aarDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-aars-'));
let aarCount = 0;
function artifactsOf(group) {
  const base = path.join(CACHE, group);
  if (!fs.existsSync(base)) return [];
  const out = [];
  for (const name of fs.readdirSync(base)) {
    const moduleDir = path.join(base, name);
    if (!fs.statSync(moduleDir).isDirectory()) continue;
    const all = fs
      .readdirSync(moduleDir)
      .filter((v) => fs.statSync(path.join(moduleDir, v)).isDirectory())
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    if (!all.length) continue;
    const versionDir = path.join(moduleDir, all[all.length - 1]);
    for (const entry of fs.readdirSync(versionDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = path.join(versionDir, entry.name);
      for (const file of fs.readdirSync(dir)) {
        const p = path.join(dir, file);
        if (file.endsWith('.jar') && !file.endsWith('-sources.jar') && !file.endsWith('-javadoc.jar')) out.push(p);
        else if (file.endsWith('.aar')) {
          const target = path.join(aarDir, `aar-${aarCount++}.jar`);
          const unzip = spawnSync('unzip', ['-p', p, 'classes.jar'], { maxBuffer: 256 * 1024 * 1024 });
          if (unzip.status === 0 && unzip.stdout && unzip.stdout.length > 0) {
            fs.writeFileSync(target, unzip.stdout);
            out.push(target);
          }
        }
      }
    }
  }
  return out;
}
const composeJars = [...new Set(composeGroups.flatMap(artifactsOf))];
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
if (composeJars.length === 0 || coroutines.length === 0) {
  console.log('⏭️  SKIP: no Compose artifacts in the Gradle cache, so the screen was not compiled');
} else {
  const UI = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui';
  const kitFiles = fs.readdirSync(path.join(ROOT, UI, 'kit')).filter((f) => f.endsWith('.kt')).map((f) => `${UI}/kit/${f}`);
  const themeFiles = fs.readdirSync(path.join(ROOT, UI, 'theme')).filter((f) => f.endsWith('.kt')).map((f) => `${UI}/theme/${f}`);
  const composeSources = [
    ...kitFiles,
    ...themeFiles,
    `${UI}/screens/add/links/AddLinksCopy.kt`,
    `${UI}/screens/add/links/LinkBatchLogic.kt`,
    `${UI}/screens/add/links/AddLinksScreen.kt`,
    `${UI}/screens/add/links/AddLinksOptions.kt`,
    `${UI}/data/TransfersState.kt`,
    `${UI}/data/EngineFacts.kt`,
    `${UI}/data/HubValues.kt`,
    `${UI}/data/SortFolders.kt`,
    `${UI}/data/AddLinksHost.kt`,
    `${UI}/data/SettingsState.kt`,
    `${UI}/data/DownloadsState.kt`,
    `${UI}/data/StorageState.kt`,
    `${UI}/data/OnboardingState.kt`,
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
    `${UI}/navigation/RouteContext.kt`,
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/share/LinkFinder.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/Router.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteMatcher.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/DeepLink.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/Tabs.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/NavigationState.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/Href.kt',
  ];
  // The debrid service names are the only host type HubValues needs; the real enum lives beside
  // the keystore store, which is not part of this compile.
  const composeOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-add-links-compose-'));
  const stubDir = path.join(composeOut, 'stub');
  fs.mkdirSync(path.join(stubDir, 'com/maglev/engine/debrid'), { recursive: true });
  const stub = path.join(stubDir, 'com/maglev/engine/debrid/DebridService.kt');
  fs.writeFileSync(
    stub,
    'package com.maglev.engine.debrid\n\nenum class DebridService(val wire: String, val label: String) {\n' +
      '    TORBOX("torbox", "TorBox"), ALLDEBRID("alldebrid", "AllDebrid"), REALDEBRID("realdebrid", "Real-Debrid"), OFFCLOUD("offcloud", "Offcloud");\n' +
      '    companion object { fun fromWire(s: String): DebridService? = entries.firstOrNull { it.wire == s } }\n}\n',
  );
  // The navigation model, its registry and matcher are real sources (Router reads their API);
  // no stub is needed for them.
  const composeCp = [...composeJars, ...coroutines, ...stdlib, androidJar].join(path.delimiter);
  // The Compose compiler turns @Composable into the code the runtime expects; without it the
  // runtime's inline getters can't be inlined. The cached plugin is for one Kotlin version, and a
  // plugin from another version crashes the compiler, so the compile runs on the matching one.
  const composePlugin = moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable');
  const pluginVersion = composePlugin.length ? path.basename(path.dirname(path.dirname(composePlugin[0]))) : null;
  const matchedCompiler = composePlugin.length ? compilerFor(pluginVersion) : compiler;
  const composeCompiler = matchedCompiler || compiler;
  if (composePlugin.length && !matchedCompiler) {
    console.log(`⏭️  SKIP: the Compose compiler plugin ${pluginVersion} is cached but its Kotlin compiler is not, so the screen was not compiled`);
    fs.rmSync(composeOut, { recursive: true, force: true });
  } else {
  const composeStdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', composeCompiler.version);
  const composeCpFull = [...composeJars, ...coroutines, ...(composeStdlib.length ? composeStdlib : stdlib), androidJar].join(path.delimiter);
  const pluginArgs = composePlugin.length ? [`-Xplugin=${composePlugin[0]}`] : [];
  const composeArgs =
    composeCompiler.compilerCp.length > 0
      ? ['-cp', [...composeCompiler.compilerCp, ...composeCpFull.split(path.delimiter)].join(path.delimiter), composeCompiler.main, '-no-stdlib', '-no-reflect', '-classpath', composeCpFull, ...pluginArgs, '-d', composeOut, ...composeSources.map((f) => path.join(ROOT, f)), stub]
      : ['-classpath', composeCpFull, ...pluginArgs, '-d', composeOut, ...composeSources.map((f) => path.join(ROOT, f)), stub];
  const compose = spawnSync('java', composeArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (compose.status !== 0) {
    const lines = `${compose.stdout || ''}${compose.stderr || ''}`.trim().split('\n');
    const at = lines.findIndex((l) => /Exception|error:/.test(l));
    console.error((at >= 0 ? lines.slice(at, at + 30) : lines.slice(-30)).join('\n'));
    failed++;
    console.error('  FAIL the Add Links screen and the kit compile against the cached Compose artifacts');
  } else {
    check(`the Add Links screen and the kit compile against Compose 1.7.6 (${composeSources.length} sources)`, true);
  }
  fs.rmSync(composeOut, { recursive: true, force: true });
  }
}

fs.rmSync(aarDir, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose add links JVM: ${total} tests passed` : `\ncompose add links JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
