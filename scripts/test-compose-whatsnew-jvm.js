#!/usr/bin/env node
/**
 * Runs the pure What's New Kotlin logic (the release notes parser, the copy and the bundled
 * notes) with JUnit, without Gradle. The same test class runs in CI as part of
 * `:maglev-engine:testDebugUnitTest`.
 *
 * The compiler is, in order: $KOTLINC, `kotlinc` on PATH, then the Kotlin compiler jars in a
 * Gradle cache (the version the app builds with), run through K2JVMCompiler. JUnit comes from
 * the same cache. When neither exists the check skips and Gradle still runs the suite.
 *
 * android.jar is put on the compile classpath when the Android SDK is installed, the way the
 * Gradle build sees it; these files import nothing from android.*, so they also compile
 * without it.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const MAIN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/whatsnew';
const TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/whatsnew';
const PACKAGE = 'com.maglev.engine.ui.screens.settings.whatsnew';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure layer: no android.* and no androidx.compose.* import. WhatsNewScreen.kt is the
// Compose side and stays out.
const PURE = ['ReleaseNotesParse.kt', 'WhatsNewCopy.kt', 'ReleaseNotesData.kt'];
const TESTS = ['ReleaseNotesParseTest.kt'];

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
  return fs.readdirSync(base).filter((v) => jarsUnder(path.join(base, v)).length > 0).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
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

/** The newest installed platform's android.jar, or null. */
function androidJar() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) return null;
  const platforms = path.join(sdk, 'platforms');
  if (!fs.existsSync(platforms)) return null;
  const api = (name) => Number((/android-(\d+)/.exec(name) || [])[1] || 0);
  const newest = fs.readdirSync(platforms).filter((n) => fs.existsSync(path.join(platforms, n, 'android.jar'))).sort((a, b) => api(a) - api(b)).pop();
  return newest ? path.join(platforms, newest, 'android.jar') : null;
}

const compiler = findCompiler();
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the What\'s New JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the What\'s New JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the What\'s New JVM suite did not run');

const android = androidJar();
const runtimeCp = [...stdlib, ...junit, ...hamcrest].join(path.delimiter);
const compileCp = [runtimeCp, ...(android ? [android] : [])].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`android.jar: ${android ? path.relative(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT, android) : 'not installed; compiling without it'}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);

for (const file of PURE) check(`${file} exists`, fs.existsSync(path.join(ROOT, MAIN, file)));
for (const file of TESTS) check(`${file} exists`, fs.existsSync(path.join(ROOT, TEST, file)));
const screen = read(`${MAIN}/WhatsNewScreen.kt`);
check('the Compose screen is excluded because it imports Compose', screen.includes('androidx.compose'));
check('the pure files import nothing from android or Compose',
  [...PURE].every((f) => !/import (android|androidx)\./.test(read(`${MAIN}/${f}`))));

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-whatsnew-'));
const sources = [...PURE.map((f) => path.join(ROOT, MAIN, f)), ...TESTS.map((f) => path.join(ROOT, TEST, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...compileCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', compileCp, '-d', out, ...sources]
    : ['-classpath', compileCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure What\'s New sources and their JUnit file compile');
} else {
  check(`${sources.length} sources compile (${PURE.length} pure files, ${TESTS.length} test files)`, true);
}

let total = 0;
if (compile.status === 0) {
  const run = spawnSync('java', ['-cp', `${out}${path.delimiter}${runtimeCp}`, 'org.junit.runner.JUnitCore', `${PACKAGE}.ReleaseNotesParseTest`], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const text = `${run.stdout || ''}${run.stderr || ''}`;
  const ok = /OK \((\d+) tests?\)/.exec(text);
  if (run.status === 0 && ok) {
    total = Number(ok[1]);
    check(`ReleaseNotesParseTest: ${ok[1]} tests passed`, total > 0);
  } else {
    failed++;
    const summary = /Tests run: (\d+),\s+Failures: (\d+)/.exec(text);
    console.error(`  FAIL ReleaseNotesParseTest${summary ? ` (${summary[0]})` : ''}`);
    console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 12).join('\n'));
  }
}

fs.rmSync(out, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose what's new JVM: ${total} tests passed` : `\ncompose what's new JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
