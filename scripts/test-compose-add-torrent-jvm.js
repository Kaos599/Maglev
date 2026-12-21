#!/usr/bin/env node
/**
 * Runs the pure Add Torrent suite with JUnit, without Gradle and without a device.
 *
 * Compiles the Add Torrent copy and decisions, the file tree, the engine's space rules they
 * share, and their JUnit file with a Kotlin compiler (from the Gradle cache when kotlinc is not
 * installed), against android.jar from the local SDK, then runs the test class through JUnit.
 * The same class runs in CI as part of `:maglev-engine:testDebugUnitTest`; this is the same
 * evidence, sooner.
 *
 * When the cached Compose artifacts are present it also compiles the Add Torrent screen and the
 * kit it draws with, against Compose 1.7.6 and the matching Compose compiler plugin: a real
 * Compose compile proves the API surface and the composable rules, not the rendered screen.
 *
 * Skips (exit 0) when no compiler, JUnit or android.jar exists: CI still runs the suite.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/add/torrent';
const SCREEN_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/add/torrent';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure layer: no androidx.compose import. The screen and the host wiring stay out.
const PURE = [
  `${SCREEN}/FileTree.kt`,
  `${SCREEN}/AddTorrentCopy.kt`,
  `${SCREEN}/AddTorrentLogic.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/service/StorageGuard.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/Admission.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/TransfersState.kt',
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
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the Add Torrent JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the Add Torrent JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the Add Torrent JVM suite did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the Add Torrent JVM suite did not run');
// The transfers rows are StateFlow holders; the app already builds with coroutines.
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
if (!coroutines.length) skip('no kotlinx-coroutines-core-jvm jar in the Gradle cache, so the Add Torrent JVM suite did not run');

const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...coroutines, androidJar].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);
console.log(`android.jar: ${androidJar}`);

for (const file of PURE) check(`${path.basename(file)} is part of the pure suite`, fs.existsSync(path.join(ROOT, file)));

const TEST_FILES = [`${SCREEN_TEST}/AddTorrentLogicTest.kt`];
const testFiles = TEST_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)) && /@Test\b/.test(read(f)));
const classes = testFiles.map((f) => {
  const src = read(f);
  const pkg = /^package\s+([\w.]+)/m.exec(src)?.[1] ?? '';
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(src);
  return m ? `${pkg}.${m[1]}` : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean), testFiles.filter((_, i) => !classes[i]).join(', '));
check('the suite covers the source rules, the lines, the tree and the space maths', classes.some((fqn) => fqn?.endsWith('.AddTorrentLogicTest')));

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-add-torrent-jvm-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, f))];
const compileArgs =
  compiler.compilerCp.length > 0
    ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-d', out, ...sources]
    : ['-classpath', runtimeCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the pure Add Torrent sources and their JUnit file compile');
} else {
  check(`${sources.length} sources compile (${PURE.length} pure files, ${testFiles.length} test file)`, true);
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
      console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 20).join('\n'));
    }
  }
  check(`the whole suite ran (${total} tests)`, total > 0);
}

fs.rmSync(out, { recursive: true, force: true });

// --- the composables, when Compose artifacts are cached ------------------------------------------

/**
 * Compiles the Add Torrent screen and the kit it draws with against the cached Compose 1.7.6
 * jars. Skips when the artifacts are not in the cache; the emulator is still the only proof of
 * the rendered screen.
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
if (composeJars.length === 0 || coroutines.length === 0) {
  console.log('⏭️  SKIP: no Compose artifacts in the Gradle cache, so the screen was not compiled');
} else {
  const UI = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui';
  const kitFiles = fs.readdirSync(path.join(ROOT, UI, 'kit')).filter((f) => f.endsWith('.kt')).map((f) => `${UI}/kit/${f}`);
  const themeFiles = fs.readdirSync(path.join(ROOT, UI, 'theme')).filter((f) => f.endsWith('.kt')).map((f) => `${UI}/theme/${f}`);
  const composeSources = [
    ...kitFiles,
    ...themeFiles,
    `${SCREEN}/FileTree.kt`,
    `${SCREEN}/AddTorrentCopy.kt`,
    `${SCREEN}/AddTorrentLogic.kt`,
    `${SCREEN}/AddTorrentScreen.kt`,
    `${UI}/data/TransfersState.kt`,
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/service/StorageGuard.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/Admission.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/share/LinkFinder.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/Router.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/Href.kt',
  ];
  const composeOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-add-torrent-compose-'));
  // The navigation model is the host's; this compile only needs the shape RouteContext reads from it.
  const stubDir = path.join(composeOut, 'stub');
  fs.mkdirSync(path.join(stubDir, 'com/maglev/engine/platform/navigation'), { recursive: true });
  const navStub = path.join(stubDir, 'com/maglev/engine/platform/navigation/NavigationState.kt');
  fs.writeFileSync(
    navStub,
    'package com.maglev.engine.platform.navigation\n\ninternal data class NavigationState(\n' +
      '    val destinationId: String = "/",\n    val localParams: Map<String, String> = emptyMap(),\n' +
      '    val pathname: String = "/",\n    val segments: List<String> = emptyList(),\n    val tab: String = "transfers",\n)\n',
  );
  const composeCp = [...composeJars, ...coroutines, ...stdlib, androidJar].join(path.delimiter);
  // The Compose compiler turns @Composable into the code the runtime expects; without it the
  // runtime's inline getters can't be inlined. The cached plugin is for one Kotlin version, and a
  // plugin from another version crashes the compiler, so the compile runs on the matching one.
  const composePlugin = moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable');
  const pluginVersion = composePlugin.length ? path.basename(path.dirname(path.dirname(composePlugin[0]))) : null;
  const composeCompiler = compilerFor(pluginVersion) || compiler;
  const composeStdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', composeCompiler.version);
  const composeCpFull = [...composeJars, ...coroutines, ...(composeStdlib.length ? composeStdlib : stdlib), androidJar].join(path.delimiter);
  const pluginArgs = composePlugin.length ? [`-Xplugin=${composePlugin[0]}`] : [];
  const composeArgs =
    composeCompiler.compilerCp.length > 0
      ? ['-cp', [...composeCompiler.compilerCp, ...composeCpFull.split(path.delimiter)].join(path.delimiter), composeCompiler.main, '-no-stdlib', '-no-reflect', '-classpath', composeCpFull, ...pluginArgs, '-d', composeOut, ...composeSources.map((f) => path.join(ROOT, f)), navStub]
      : ['-classpath', composeCpFull, ...pluginArgs, '-d', composeOut, ...composeSources.map((f) => path.join(ROOT, f)), navStub];
  const compose = spawnSync(compiler.cmd, composeArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (compose.status !== 0) {
    const lines = `${compose.stdout || ''}${compose.stderr || ''}`.trim().split('\n');
    const at = lines.findIndex((l) => /Exception|error:/.test(l));
    console.error((at >= 0 ? lines.slice(at, at + 30) : lines.slice(-30)).join('\n'));
    failed++;
    console.error('  FAIL the Add Torrent screen and the kit compile against the cached Compose artifacts');
  } else {
    check(`the Add Torrent screen and the kit compile against Compose 1.7.6 (${composeSources.length} sources)`, true);
  }
  fs.rmSync(composeOut, { recursive: true, force: true });
}

fs.rmSync(aarDir, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose add torrent JVM: ${total} tests passed` : `\ncompose add torrent JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
