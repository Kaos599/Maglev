#!/usr/bin/env node
/**
 * Runs the Transfers home's pure Kotlin suite with JUnit, without Gradle.
 *
 * The files it compiles (TransfersHomeLogic, TransfersHomeCopy and the row types of
 * ui/data/TransfersState) are plain Kotlin over the JDK and android.jar, so no Compose
 * artifact is needed. The compiler is, in order: $KOTLINC, `kotlinc` on PATH, then the Kotlin
 * compiler jars a Gradle cache already holds (the version the app builds with), run through
 * org.jetbrains.kotlin.cli.jvm.K2JVMCompiler. android.jar comes from the Android SDK's newest
 * installed platform. JUnit and kotlinx-coroutines come from the same Gradle cache.
 *
 * When the compiler, JUnit or android.jar is missing the check SKIPs and exits 0: CI still runs
 * the suite through `:maglev-engine:testDebugUnitTest`.
 *
 * This executes the same JUnit class Gradle would
 * (modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/transfers/), so a
 * green run here is the same evidence as a green unit-test task, just sooner.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/transfers';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/transfers';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure layer: no android.* and no androidx.compose.* import.
const PURE = [`${SCREEN}/TransfersHomeLogic.kt`, `${SCREEN}/TransfersHomeCopy.kt`, `${DATA}/TransfersState.kt`];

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

// --- finding a compiler, JUnit, android.jar ------------------------------------------------------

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
  return fs.readdirSync(base).filter((v) => jarsUnder(path.join(base, v)).length > 0).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** The jars of one version of a module, or the newest version when [version] is absent. */
function moduleJars(groupAndName, version) {
  const all = versions(groupAndName);
  if (!all.length) return [];
  const pick = version && all.includes(version) ? version : all[all.length - 1];
  return jarsUnder(path.join(CACHE, groupAndName, pick));
}

/** A Kotlin compiler command, as the navigation JVM suite finds it too. */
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

/** The newest android.jar an Android SDK here holds, or null. */
function findAndroidJar() {
  const homes = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(os.homedir(), 'Library/Android/sdk'), path.join(os.homedir(), 'Android/Sdk')].filter(Boolean);
  for (const home of homes) {
    const platforms = path.join(home, 'platforms');
    if (!fs.existsSync(platforms)) continue;
    const versions = fs.readdirSync(platforms)
      .map((d) => (/^android-(\d+(?:\.\d+)?)$/.exec(d) || [])[1])
      .filter(Boolean)
      .sort((a, b) => Number(a) - Number(b));
    for (const v of versions.reverse()) {
      const jar = path.join(platforms, `android-${v}`, 'android.jar');
      if (fs.existsSync(jar)) return jar;
    }
  }
  return null;
}

const compiler = findCompiler();
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the Transfers home JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
const androidJar = findAndroidJar();
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the Transfers home JVM suite did not run');
if (!androidJar) skip('no android.jar (Android SDK not installed), so the Transfers home JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the Transfers home JVM suite did not run');

const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...coroutines].join(path.delimiter);
const compileCp = [androidJar, ...stdlib, ...junit, ...hamcrest, ...coroutines].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`android.jar: ${androidJar}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);

for (const file of PURE) check(`${path.basename(file)} exists`, fs.existsSync(path.join(ROOT, file)));
check('the logic files import no Compose', !PURE.some((f) => /import androidx\.compose/.test(read(f))));
check('the logic files import no Android type', !PURE.filter((f) => !f.endsWith('TransfersState.kt')).some((f) => /import android\./.test(read(f))));
check('the screen is excluded because it imports Compose', read(`${SCREEN}/TransfersHomeScreen.kt`).includes('androidx.compose'));

const testFiles = fs.readdirSync(path.join(ROOT, TEST)).filter((f) => f.endsWith('Test.kt') && /@Test\b/.test(read(`${TEST}/${f}`)));
const classes = testFiles.map((f) => {
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(read(`${TEST}/${f}`));
  return m ? m[1] : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean), testFiles.filter((_, i) => !classes[i]).join(', '));
check('the suite covers filters, sorting, grouping, empty states, status, actions and the formatters', (() => {
  const src = read(`${TEST}/TransfersHomeLogicTest.kt`);
  return ['everyFilterHoldsItsRows', 'namesSortNaturally', 'notStartedRowsMoveToTheTopUnderOneHeader', 'noMatchSaysWhichFilterOrSearch', 'aPausedRowSaysWhyAndKeepsItsPercent', 'theFirstActionIsTheCardButton', 'bytesFormatLikeTheTypeScript'].every((n) => src.includes(n));
})());

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-transfers-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, TEST, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, compileCp].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', compileCp, '-d', out, ...sources]
    : ['-classpath', compileCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the Transfers home sources and their JUnit file compile');
} else {
  check(`${sources.length} sources compile (${PURE.length} pure files, ${testFiles.length} test files)`, true);
}

let total = 0;
if (compile.status === 0) {
  for (const cls of classes) {
    const run = spawnSync('java', ['-cp', `${out}${path.delimiter}${runtimeCp}`, 'org.junit.runner.JUnitCore', `com.maglev.engine.ui.screens.transfers.${cls}`], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const text = `${run.stdout || ''}${run.stderr || ''}`;
    const ok = /OK \((\d+) tests?\)/.exec(text);
    if (run.status === 0 && ok) {
      total += Number(ok[1]);
      check(`${cls}: ${ok[1]} tests passed`, Number(ok[1]) > 0);
    } else {
      failed++;
      const summary = /Tests run: (\d+),\s+Failures: (\d+)/.exec(text);
      console.error(`  FAIL ${cls}${summary ? ` (${summary[0]})` : ''}`);
      console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 12).join('\n'));
    }
  }
  check(`the whole suite ran (${total} tests)`, total > 0);
}

fs.rmSync(out, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose transfers JVM: ${total} tests passed` : `\ncompose transfers JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
