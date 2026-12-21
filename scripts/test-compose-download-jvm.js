#!/usr/bin/env node
/**
 * Runs the download page's pure Kotlin suite with JUnit, without Gradle.
 *
 * The files it compiles (ui/data/TransfersState.kt and BlocksState.kt, the download page's
 * DownloadCopy.kt and DownloadLogic.kt, service/SpeedText.kt and their JUnit class) are plain
 * Kotlin over the JDK, so no Compose artifact is needed: a Kotlin compiler, JUnit 4 and, when the
 * SDK is installed, android.jar are enough. The compiler is, in order:
 *
 *   1. $KOTLINC, then `kotlinc` on PATH (a normal Kotlin install);
 *   2. the Kotlin compiler jars a Gradle cache already holds (the version the app builds with),
 *      run through org.jetbrains.kotlin.cli.jvm.K2JVMCompiler.
 *
 * JUnit and kotlinx-coroutines come from the same Gradle cache. When nothing exists the check
 * skips: the suite still runs in CI as part of `:maglev-engine:testDebugUnitTest`.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/download';
const SERVICE = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/service';
const TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/download';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure layer: no android.* and no androidx.compose.* import.
const PURE = [
  `${DATA}/TransfersState.kt`,
  `${DATA}/BlocksState.kt`,
  `${SCREEN}/DownloadCopy.kt`,
  `${SCREEN}/DownloadLogic.kt`,
  `${SERVICE}/SpeedText.kt`,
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
  console.log(`SKIP: ${why}`);
  process.exit(0);
};

// --- finding a compiler, JUnit and android.jar ---------------------------------------------------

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

/** The newest android.jar an SDK platform holds, or null when no SDK is installed. */
function androidJar() {
  for (const home of [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT, path.join(os.homedir(), 'Library/Android/sdk')]) {
    if (!home) continue;
    const platforms = path.join(home, 'platforms');
    if (!fs.existsSync(platforms)) continue;
    const jars = fs
      .readdirSync(platforms)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((p) => path.join(platforms, p, 'android.jar'))
      .filter((p) => fs.existsSync(p));
    if (jars.length) return jars[jars.length - 1];
  }
  return null;
}

const compiler = findCompiler();
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the download page JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the download page JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the download page JVM suite did not run');

const android = androidJar();
const runtimeCp = [...stdlib, ...coroutines, ...junit, ...hamcrest, ...(android ? [android] : [])].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`android.jar: ${android ? path.relative(os.homedir(), android) : 'not found (the pure files do not need it)'}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);

for (const file of PURE) check(`${path.basename(file)} is part of the pure layer`, fs.existsSync(path.join(ROOT, file)));
const impure = [`${SCREEN}/DownloadScreen.kt`, `${SCREEN}/DownloadActions.kt`].filter((file) => read(file).includes('androidx.compose') || read(file).includes('EngineHost'));
check('the Compose screen and the EngineHost actions are excluded', impure.length === 2, impure.join(', '));

const testFiles = fs
  .readdirSync(path.join(ROOT, TEST))
  .filter((f) => f.endsWith('Test.kt'))
  .filter((f) => /@Test\b/.test(read(`${TEST}/${f}`)));
const classes = testFiles.map((f) => {
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(read(`${TEST}/${f}`));
  return m ? m[1] : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean), testFiles.filter((_, i) => !classes[i]).join(', '));

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-download-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, TEST, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-d', out, ...sources]
    : ['-classpath', runtimeCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure download sources and their JUnit file compile');
} else {
  check(`${sources.length} sources compile (${PURE.length} pure files, ${testFiles.length} test files)`, true);
}

let total = 0;
if (compile.status === 0) {
  for (let i = 0; i < classes.length; i++) {
    const cls = `com.maglev.engine.ui.screens.download.${classes[i]}`;
    const run = spawnSync('java', ['-cp', `${out}${path.delimiter}${runtimeCp}`, 'org.junit.runner.JUnitCore', cls], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const text = `${run.stdout || ''}${run.stderr || ''}`;
    const ok = /OK \((\d+) tests?\)/.exec(text);
    if (run.status === 0 && ok) {
      total += Number(ok[1]);
      check(`${classes[i]}: ${ok[1]} tests passed`, Number(ok[1]) > 0);
    } else {
      failed++;
      const summary = /Tests run: (\d+),\s+Failures: (\d+)/.exec(text);
      if (summary) total += Number(summary[1]);
      console.error(`  FAIL ${classes[i]}${summary ? ` (${summary[0]})` : ''}`);
      console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 12).join('\n'));
    }
  }
  check(`the whole suite ran (${total} tests)`, total > 0);
}

fs.rmSync(out, { recursive: true, force: true });
console.log(failed === 0 ? `\ndownload page JVM: ${total} tests passed` : `\ndownload page JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
