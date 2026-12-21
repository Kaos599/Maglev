#!/usr/bin/env node
/**
 * Runs the pure Settings › Updates Kotlin suite with JUnit, without Gradle.
 *
 * The files it compiles are plain Kotlin: the update model and prefs (ui/data), the lists
 * model, the store (StateFlow only) and the screen's copy and pure decisions (UpdatesCopy,
 * UpdatesLogic). UpdatesScreen.kt is the Compose side and stays out. The android.jar of an
 * installed SDK is put on the compile classpath when there is one, so the code is proved
 * against the same API surface the module builds against; at run time the real org.json jar
 * comes first.
 *
 * The compiler is, in order: $KOTLINC, `kotlinc` on PATH, then the Kotlin compiler jars a Gradle
 * cache already holds (the version the app builds with), run through
 * org.jetbrains.kotlin.cli.jvm.K2JVMCompiler. JUnit 4, hamcrest, org.json and coroutines come
 * from the same cache. When the compiler or a jar is missing the check skips: CI still runs the
 * suite as part of `:maglev-engine:testDebugUnitTest`.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/updates';
const DATA_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data';
const SCREEN_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/updates';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure layer: no android.* and no androidx.compose.* import. UpdatesScreen.kt (and
// ComposeData, which reads a Context) is the Android side and stays out.
const PURE = [`${DATA}/UpdateState.kt`, `${DATA}/UpdatePrefsState.kt`, `${DATA}/ListsState.kt`, `${DATA}/UpdatesStore.kt`, `${SCREEN}/UpdatesCopy.kt`, `${SCREEN}/UpdatesLogic.kt`];
// Only the suites whose sources are in PURE: the data test folder also holds the other holders' tests.
const TESTS = [`${DATA_TEST}/UpdateStateTest.kt`, `${DATA_TEST}/UpdatePrefsStateTest.kt`, `${DATA_TEST}/ListsStateTest.kt`, `${SCREEN_TEST}/UpdatesLogicTest.kt`];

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

// --- finding a compiler and JUnit ----------------------------------------------------------------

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

const compiler = findCompiler();
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the Updates JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
const json = moduleJars('org.json/json');
if (!stdlib.length || !coroutines.length || !junit.length || !hamcrest.length || !json.length) {
  skip('no kotlin-stdlib, coroutines, JUnit 4, hamcrest-core or org.json jar in the Gradle cache, so the Updates JVM suite did not run');
}
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the Updates JVM suite did not run');

// android.jar, last on the compile classpath: the module's real API surface, never run.
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '';
const androidJar = sdk ? path.join(sdk, 'platforms', 'android-36', 'android.jar') : '';
const compileAndroid = androidJar && fs.existsSync(androidJar);

const runtimeCp = [...stdlib, ...coroutines, ...junit, ...hamcrest, ...json].join(path.delimiter);
const compileCp = [runtimeCp, ...(compileAndroid ? [androidJar] : [])].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);
console.log(compileAndroid ? `android.jar: ${androidJar}` : 'android.jar: none found, compiled without it');

for (const file of PURE) check(`${path.basename(file)} is part of the pure layer`, fs.existsSync(path.join(ROOT, file)));
check('the Compose screen is excluded because it imports Compose', read(`${SCREEN}/UpdatesScreen.kt`).includes('androidx.compose'));
const noAndroid = PURE.every((f) => !/^import android\./m.test(read(f)));
check('every compiled file is free of android.* imports', noAndroid);

const testFiles = TESTS.filter((f) => fs.existsSync(path.join(ROOT, f)) && /@Test\b/.test(read(f)));
const classes = testFiles.map((f) => {
  const m = /^\s*class\s+(\w+)/m.exec(read(f));
  return m ? { file: f, name: m[1], pkg: /^package\s+([\w.]+)/m.exec(read(f))?.[1] ?? '' } : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean), testFiles.filter((_, i) => !classes[i]).join(', '));
const names = classes.map((c) => c && c.name);
for (const want of ['UpdateStateTest', 'UpdatePrefsStateTest', 'ListsStateTest', 'UpdatesLogicTest']) check(`the suite covers ${want}`, names.includes(want));

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-updates-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...compileCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', compileCp, '-d', out, ...sources]
    : ['-classpath', compileCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure Updates sources and their JUnit files compile');
} else {
  check(`${sources.length} sources compile (${PURE.length} pure files, ${testFiles.length} test files)`, true);
}

let total = 0;
if (compile.status === 0) {
  for (const cls of classes) {
    const run = spawnSync('java', ['-cp', `${out}${path.delimiter}${runtimeCp}`, 'org.junit.runner.JUnitCore', `${cls.pkg}.${cls.name}`], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const text = `${run.stdout || ''}${run.stderr || ''}`;
    const ok = /OK \((\d+) tests?\)/.exec(text);
    if (run.status === 0 && ok) {
      total += Number(ok[1]);
      check(`${cls.name}: ${ok[1]} tests passed`, Number(ok[1]) > 0);
    } else {
      failed++;
      const summary = /Tests run: (\d+),\s+Failures: (\d+)/.exec(text);
      console.error(`  FAIL ${cls.name}${summary ? ` (${summary[0]})` : ''}`);
      console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 12).join('\n'));
    }
  }
  check(`the whole suite ran (${total} tests)`, total > 0);
}

fs.rmSync(out, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose Updates JVM: ${total} tests passed` : `\ncompose Updates JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
