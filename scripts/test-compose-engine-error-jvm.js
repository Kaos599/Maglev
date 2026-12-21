#!/usr/bin/env node
/**
 * Runs the engine-error shell's pure Kotlin suite with JUnit, without Gradle and without a device.
 *
 * Compiles the copy and logic of ui/screens/engineerror with the engine status they read
 * (ui/data/EngineStatus.kt and EngineFacts.kt) and their JUnit file, using a Kotlin compiler
 * (from the Gradle cache when kotlinc is not installed) against android.jar from the local SDK,
 * and runs the test class through JUnit. The same classes run in CI as part of
 * `:maglev-engine:testDebugUnitTest`; this is the same evidence, sooner.
 *
 * Skips (exit 0) when no compiler, JUnit or android.jar exists: CI still runs the suite.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/engineerror';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/engineerror';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure shell layer: no androidx.compose import. EngineErrorScreen.kt is Compose and stays out.
const PURE = [
  `${SCREEN}/EngineErrorCopy.kt`,
  `${SCREEN}/EngineErrorLogic.kt`,
  `${DATA}/EngineStatus.kt`,
  `${DATA}/EngineFacts.kt`,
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
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the engine-error JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the engine-error JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the engine-error JVM suite did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the engine-error JVM suite did not run');
// StateFlow holders compile and link against the coroutines jar the app already builds with.
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');

const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...coroutines, androidJar].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);
console.log(`android.jar: ${androidJar}`);

for (const file of PURE) check(`${path.basename(file)} is part of the pure suite`, fs.existsSync(path.join(ROOT, file)));
const screenFiles = fs
  .readdirSync(path.join(ROOT, SCREEN))
  .filter((f) => f.endsWith('.kt'));
const impure = screenFiles.filter((f) => read(`${SCREEN}/${f}`).includes('androidx.compose'));
check(`Compose files are excluded (${impure.join(', ')})`, impure.length > 0);

const testFile = `${TEST}/EngineErrorLogicTest.kt`;
if (!fs.existsSync(path.join(ROOT, testFile)) || !/@Test\b/.test(read(testFile))) skip('EngineErrorLogicTest.kt is missing, so the engine-error JVM suite did not run');
const src = read(testFile);
const pkg = /^package\s+([\w.]+)/m.exec(src)?.[1] ?? '';
const cls = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(src)?.[1];
check('the JUnit file names its class', Boolean(cls));
const className = `${pkg}.${cls}`;

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-engine-error-jvm-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), path.join(ROOT, testFile)];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-d', out, ...sources]
    : ['-classpath', runtimeCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure engine-error sources and their JUnit file compile');
} else {
  check(`${sources.length} sources compile (${PURE.length} pure files, 1 test file)`, true);
}

let total = 0;
if (compile.status === 0) {
  const run = spawnSync('java', ['-cp', `${out}${path.delimiter}${runtimeCp}`, 'org.junit.runner.JUnitCore', className], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const text = `${run.stdout || ''}${run.stderr || ''}`;
  const ok = /OK \((\d+) tests?\)/.exec(text);
  if (run.status === 0 && ok) {
    total = Number(ok[1]);
    check(`EngineErrorLogicTest: ${ok[1]} tests passed`, total > 0);
  } else {
    failed++;
    const summary = /Tests run: (\d+),\s+Failures: (\d+)/.exec(text);
    console.error(`  FAIL EngineErrorLogicTest${summary ? ` (${summary[0]})` : ''}`);
    console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 12).join('\n'));
  }
}

fs.rmSync(out, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose engine-error JVM: ${total} tests passed` : `\ncompose engine-error JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
