#!/usr/bin/env node
/**
 * Runs the pure browser suite with JUnit and compiles the browser composables, without Gradle
 * and without a device.
 *
 * First it compiles the address helpers, the tab selectors, the prefs payload, the copy and the
 * screen's pure decisions with a Kotlin compiler (from the Gradle cache when kotlinc is not
 * installed), against android.jar from the local SDK, and runs each test class through JUnit.
 * Then it compiles the browser screen, the shared kit and the theme with the Compose compiler
 * plugin against the cached Compose 1.7.6 artifacts: a real compile, not a parse check.
 *
 * Skips (exit 0) when no compiler, JUnit, android.jar or Compose artifacts exist: CI runs the
 * suite as :maglev-engine:testDebugUnitTest and builds the app.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/browser';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const UI = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui';
const SCREEN_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/browser';
const DATA_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure browser layer: no androidx.compose import.
const PURE = [
  `${DATA}/BrowserUrl.kt`,
  `${DATA}/BrowserTabsState.kt`,
  `${DATA}/BrowserPrefsState.kt`,
  `${SCREEN}/BrowserCopy.kt`,
  `${SCREEN}/BrowserLogic.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/RegistrableHost.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
];

// The composables, compiled with the Compose compiler plugin.
const COMPOSE = [
  `${SCREEN}/BrowserModel.kt`,
  `${SCREEN}/BrowserScreen.kt`,
  `${SCREEN}/BrowserPages.kt`,
  `${SCREEN}/BrowserMenu.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/Router.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/Href.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/NavigationState.kt',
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

/** Jars and AARs under a directory: Compose ships as AARs, so its presence is not a jar. */
function artifactsUnder(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...artifactsUnder(p));
    else if (/\.(jar|aar)$/.test(entry.name) && !/-(sources|javadoc)\.jar$/.test(entry.name)) out.push(p);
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
  return { cmd: 'java', compilerCp: compilerClasspath(version), main: 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', version };
}

function compilerClasspath(version) {
  return [
    ...moduleJars('org.jetbrains.kotlin/kotlin-compiler-embeddable', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-stdlib', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-script-runtime', version),
    ...moduleJars('org.jetbrains.kotlin/kotlin-reflect', version),
    ...moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
    ...moduleJars('org.jetbrains.intellij.deps/trove4j'),
    ...moduleJars('org.jetbrains/annotations'),
  ];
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
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the browser JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the browser JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the browser JVM suite did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the browser JVM suite did not run');
// android.jar's org.json is a stub that throws; the Gradle cache has the real one the app uses.
const orgJson = moduleJars('org.json/json');
// StateFlow holders compile and link against the coroutines jar the app already builds with.
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');

const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...orgJson, ...coroutines, androidJar].join(path.delimiter);

// --- the pure suite -----------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);
console.log(`android.jar: ${androidJar}`);

for (const file of PURE) check(`${path.basename(file)} is part of the pure suite`, fs.existsSync(path.join(ROOT, file)));
const impure = fs
  .readdirSync(path.join(ROOT, SCREEN))
  .filter((f) => f.endsWith('.kt'))
  .filter((f) => read(`${SCREEN}/${f}`).includes('androidx.compose'));
check(`Compose files are excluded (${impure.join(', ')})`, impure.length > 0);

const TEST_FILES = [
  `${DATA_TEST}/BrowserUrlTest.kt`,
  `${DATA_TEST}/BrowserTabsStateTest.kt`,
  `${DATA_TEST}/BrowserPrefsStateTest.kt`,
  `${SCREEN_TEST}/BrowserLogicTest.kt`,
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
  'the suite covers the address helpers, the tabs, the prefs and the screen logic',
  ['BrowserUrlTest', 'BrowserTabsStateTest', 'BrowserPrefsStateTest', 'BrowserLogicTest'].every((c) => classes.some((fqn) => fqn?.endsWith(`.${c}`))),
);

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-browser-jvm-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-d', out, ...sources]
    : ['-classpath', runtimeCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure browser sources and their JUnit files compile');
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

// --- the composables, against cached Compose 1.7.6 ----------------------------------------------

const composePluginVersion = versions('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable').pop();
const composeJars = composePluginVersion ? moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable', composePluginVersion) : [];
// Compose ships as AARs, so the presence check is the module directory, not a jar.
const hasComposeUi = fs.existsSync(path.join(CACHE, 'androidx.compose.ui', 'ui-android'));
if (!composePluginVersion || !composeJars.length || !hasComposeUi) {
  console.log('⏭️  Compose compiler plugin or Compose UI is not cached, so the composables were not compiled (CI builds the app).');
} else {
  console.log(`Compose compiler: ${composePluginVersion}, Compose UI from the Gradle cache`);
  const classesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-classes-'));
  const extracted = [];
  for (const group of fs.existsSync(CACHE) ? fs.readdirSync(CACHE) : []) {
    if (!/^(androidx\.|org\.jetbrains\.kotlinx|org\.jetbrains\.annotations)/.test(group)) continue;
    for (const name of fs.readdirSync(path.join(CACHE, group))) {
      const base = path.join(CACHE, group, name);
      if (!fs.statSync(base).isDirectory()) continue;
      const all = fs
        .readdirSync(base)
        .filter((v) => {
          try {
            return artifactsUnder(path.join(base, v)).length > 0;
          } catch {
            return false;
          }
        })
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      const v = all[all.length - 1];
      if (!v) continue;
      for (const file of artifactsUnder(path.join(base, v))) {
        if (file.endsWith('.jar')) extracted.push(file);
        else if (file.endsWith('.aar')) {
          const dest = fs.mkdtempSync(path.join(classesDir, 'm'));
          spawnSync('unzip', ['-o', '-q', file, 'classes.jar', '-d', dest]);
          const jar = path.join(dest, 'classes.jar');
          if (fs.existsSync(jar)) extracted.push(jar);
        }
      }
    }
  }
  const composeCompiler = compilerClasspath(composePluginVersion);
  const composePluginJar = composeJars.find((j) => /compose-compiler-plugin/.test(path.basename(j))) ?? composeJars[0];
  const composeStdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', composePluginVersion);
  const composeCp = [...extracted, ...(composeStdlib.length ? composeStdlib : stdlib), androidJar].join(path.delimiter);
  const composeOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-browser-compose-'));
  const composeSources = [
    ...fs
      .readdirSync(path.join(ROOT, `${UI}/theme`))
      .filter((f) => f.endsWith('.kt'))
      .map((f) => path.join(ROOT, `${UI}/theme`, f)),
    ...fs
      .readdirSync(path.join(ROOT, `${UI}/kit`))
      .filter((f) => f.endsWith('.kt'))
      .map((f) => path.join(ROOT, `${UI}/kit`, f)),
    ...PURE.map((f) => path.join(ROOT, f)),
    ...COMPOSE.map((f) => path.join(ROOT, f)),
  ];
  const composeArgs = [
    '-cp',
    [...composeCompiler, ...composeCp.split(path.delimiter)].join(path.delimiter),
    'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
    '-no-stdlib',
    '-no-reflect',
    `-Xplugin=${composePluginJar}`,
    '-classpath',
    composeCp,
    '-d',
    composeOut,
    ...composeSources,
  ];
  const composeCompile = spawnSync('java', composeArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const errors = `${composeCompile.stdout || ''}${composeCompile.stderr || ''}`.split('\n').filter((l) => l.includes('error:'));
  check(`${composeSources.length} sources compile with the Compose compiler plugin`, composeCompile.status === 0, errors.slice(0, 5).join(' | '));
  fs.rmSync(classesDir, { recursive: true, force: true });
  fs.rmSync(composeOut, { recursive: true, force: true });
}

fs.rmSync(out, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose browser JVM: ${total} tests passed` : `\ncompose browser JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
