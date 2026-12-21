#!/usr/bin/env node
/**
 * Runs the pure Kotlin suite of Settings › Storage with JUnit, without Gradle.
 *
 * The files it compiles (the sort-folder rules, the storage half of the settings payload, the
 * storage status and the screen's pure decisions) are plain Kotlin over the JDK and org.json,
 * so a Kotlin compiler, android.jar, JUnit 4 and a JSON implementation are enough. The compiler
 * is, in order:
 *
 *   1. $KOTLINC, then `kotlinc` on PATH (a normal Kotlin install);
 *   2. the Kotlin compiler jars a Gradle cache already holds (the version the app builds with),
 *      run through org.jetbrains.kotlin.cli.jvm.K2JVMCompiler.
 *
 * The Android SDK's android.jar and every runtime jar come from the Gradle cache or the SDK.
 * When something is missing the check skips: the suite still runs in CI as part of
 * `:maglev-engine:testDebugUnitTest`.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MAIN = 'modules/maglev-engine/android/src/main/java';
const TEST = 'modules/maglev-engine/android/src/test/java';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure storage layer: no Compose and no android.* beyond Context in SettingsStore.
const PURE = [
  `${MAIN}/com/maglev/engine/util/Json.kt`,
  `${MAIN}/com/maglev/engine/platform/kv/KvStore.kt`,
  `${MAIN}/com/maglev/engine/ui/data/SortFolders.kt`,
  `${MAIN}/com/maglev/engine/ui/data/StorageState.kt`,
  `${MAIN}/com/maglev/engine/ui/data/SettingsState.kt`,
  `${MAIN}/com/maglev/engine/ui/data/SettingsStore.kt`,
  `${MAIN}/com/maglev/engine/ui/data/DownloadsState.kt`,
  `${MAIN}/com/maglev/engine/ui/data/OnboardingState.kt`,
  `${MAIN}/com/maglev/engine/ui/data/SpeedSettings.kt`,
  `${MAIN}/com/maglev/engine/ui/screens/settings/storage/StorageCopy.kt`,
  `${MAIN}/com/maglev/engine/ui/screens/settings/storage/StorageLogic.kt`,
  `${MAIN}/com/maglev/engine/storage/SortConfig.kt`,
];

const TEST_FILES = [
  `${TEST}/com/maglev/engine/ui/data/SortFoldersTest.kt`,
  `${TEST}/com/maglev/engine/ui/data/StorageSettingsTest.kt`,
  `${TEST}/com/maglev/engine/ui/data/StorageStateTest.kt`,
  `${TEST}/com/maglev/engine/ui/screens/settings/storage/StorageLogicTest.kt`,
  `${TEST}/com/maglev/engine/storage/SortConfigTest.kt`,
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

const CACHE = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches', 'modules-2', 'files-2.1');

/** Every non-source jar under [dir], recursively. */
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

/** Versions of one Gradle module, oldest first (2.10 sorts after 2.2). */
function versions(groupAndName) {
  const base = path.join(CACHE, groupAndName);
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base)
    .filter((v) => jarsUnder(path.join(base, v)).length > 0)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** The jars of one version of a module, or the newest version when [version] is absent. */
function moduleJars(groupAndName, version) {
  const all = versions(groupAndName);
  if (!all.length) return [];
  const pick = version && all.includes(version) ? version : all[all.length - 1];
  return jarsUnder(path.join(CACHE, groupAndName, pick));
}

function findAndroidJar() {
  const homes = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(os.homedir(), 'Library', 'Android', 'sdk'), path.join(os.homedir(), 'Android', 'Sdk')].filter(Boolean);
  for (const home of homes) {
    const platforms = path.join(home, 'platforms');
    if (!fs.existsSync(platforms)) continue;
    const found = fs
      .readdirSync(platforms)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((v) => path.join(platforms, v, 'android.jar'))
      .filter((p) => fs.existsSync(p));
    if (found.length) return found[found.length - 1];
  }
  return null;
}

/** A Kotlin compiler command: [cmd, argsBeforeSources] plus the jars it needs on its own classpath. */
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

const compiler = findCompiler();
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the Storage JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
const orgJson = moduleJars('org.json/json');
const androidJar = findAndroidJar();
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the Storage JVM suite did not run');
if (!coroutines.length) skip('no kotlinx-coroutines-core-jvm jar in the Gradle cache, so the Storage JVM suite did not run');
if (!orgJson.length) skip('no org.json jar in the Gradle cache, so the Storage JVM suite did not run');
if (!androidJar) skip('no android.jar (ANDROID_HOME), so the Storage JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the Storage JVM suite did not run');

const runtimeCp = [...stdlib, ...coroutines, ...junit, ...hamcrest, ...orgJson, androidJar].join(path.delimiter);
const compileCp = [androidJar, ...stdlib, ...coroutines, ...junit, ...hamcrest, ...orgJson].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.cmd}${compiler.version ? ` (embeddable ${compiler.version} from the Gradle cache)` : ''}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);
console.log(`android.jar: ${androidJar}`);

for (const file of PURE) check(`${path.basename(file)} is part of the pure layer`, fs.existsSync(path.join(ROOT, file)));
for (const file of TEST_FILES) check(`${path.basename(file)} exists`, fs.existsSync(path.join(ROOT, file)));

const classes = TEST_FILES.map((f) => {
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(read(f));
  return m ? m[1] : null;
});
check(`every JUnit file names a class (${TEST_FILES.length} files)`, classes.every(Boolean), TEST_FILES.filter((_, i) => !classes[i]).join(', '));

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-storage-'));
const sources = [...PURE, ...TEST_FILES].map((f) => path.join(ROOT, f));
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', compiler.compilerCp.join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', compileCp, '-d', out, ...sources]
    : ['-classpath', compileCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure storage sources and their JUnit files compile');
} else {
  check(`${sources.length} sources compile (${PURE.length} pure files, ${TEST_FILES.length} test files)`, true);
}

let total = 0;
if (compile.status === 0) {
  for (let i = 0; i < classes.length; i++) {
    const namespace = TEST_FILES[i].includes('/ui/data/')
      ? 'com.maglev.engine.ui.data'
      : TEST_FILES[i].includes('/ui/screens/settings/storage/')
        ? 'com.maglev.engine.ui.screens.settings.storage'
        : 'com.maglev.engine.storage';
    const cls = `${namespace}.${classes[i]}`;
    const run = spawnSync('java', ['-cp', `${out}${path.delimiter}${runtimeCp}`, 'org.junit.runner.JUnitCore', cls], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const text = `${run.stdout || ''}${run.stderr || ''}`;
    const ok = /OK \((\d+) tests?\)/.exec(text);
    if (run.status === 0 && ok) {
      total += Number(ok[1]);
      check(`${classes[i]}: ${ok[1]} tests passed`, Number(ok[1]) > 0);
    } else {
      failed++;
      const summary = /Tests run: (\d+),\s+Failures: (\d+)/.exec(text);
      console.error(`  FAIL ${classes[i]}${summary ? ` (${summary[0]})` : ''}`);
      console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 12).join('\n'));
    }
  }
  check(`the whole suite ran (${total} tests)`, total > 0);
}

fs.rmSync(out, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose storage JVM: ${total} tests passed` : `\ncompose storage JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
