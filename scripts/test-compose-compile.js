#!/usr/bin/env node
/**
 * Compiles the Compose UI files of the port with the Compose compiler plugin, without Gradle
 * and without a device.
 *
 * The Kotlin compiler and the Compose compiler plugin come from the Gradle cache, and the
 * Compose 1.7.6 artifacts (AAR classes.jar) are read from it too, against android.jar from the
 * local SDK. This is a real compile of the composables, so a wrong Compose API, a missing
 * import or a broken bracket fails here; it does not render anything.
 *
 *   node scripts/test-compose-compile.js             the Browser History screen and what it draws
 *   node scripts/test-compose-compile.js --all       every ui file that needs no host-only type
 *
 * Skips (exit 0) when the compiler, the compose plugin, the Compose artifacts or android.jar
 * is missing: Gradle compiles the same files in CI.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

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
    .filter((v) => jarsUnder(path.join(base, v)).length > 0 || fs.readdirSync(path.join(base, v)).length > 0)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

function moduleJars(groupAndName, version) {
  const all = versions(groupAndName);
  if (!all.length) return [];
  const pick = version && all.includes(version) ? version : all[all.length - 1];
  return jarsUnder(path.join(CACHE, groupAndName, pick));
}

function findCompiler(version) {
  const kotlinc = process.env.KOTLINC || 'kotlinc';
  if (!version) {
    const probe = spawnSync(kotlinc, ['-version'], { encoding: 'utf8' });
    if (!probe.error && probe.status === 0) return { cmd: kotlinc, compilerCp: [] };
  }
  const compilerVersions = versions('org.jetbrains.kotlin/kotlin-compiler-embeddable');
  if (!compilerVersions.length) return null;
  const pick = version && compilerVersions.includes(version) ? version : compilerVersions[compilerVersions.length - 1];
  const jars = [
    ...moduleJars('org.jetbrains.kotlin/kotlin-compiler-embeddable', pick),
    ...moduleJars('org.jetbrains.kotlin/kotlin-stdlib', pick),
    ...moduleJars('org.jetbrains.kotlin/kotlin-script-runtime', pick),
    ...moduleJars('org.jetbrains.kotlin/kotlin-reflect', pick),
    ...moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
    ...moduleJars('org.jetbrains.intellij.deps/trove4j'),
    ...moduleJars('org.jetbrains/annotations'),
  ];
  return { cmd: 'java', compilerCp: jars, main: 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', version: pick };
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

// The Compose compiler plugin decides its own Kotlin version; use the compiler that matches it.
const composeVersions = versions('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable');
if (!composeVersions.length) skip('no Compose compiler plugin in the Gradle cache, so nothing was compiled; Gradle compiles the same files in CI');
const composeVersion = composeVersions[composeVersions.length - 1];
const composePlugin = moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable', composeVersion)[0];

const compiler = findCompiler(composeVersion);
if (!compiler) skip('no Kotlin compiler (kotlinc or a Gradle cache), so nothing was compiled; Gradle compiles the same files in CI');

const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so nothing was compiled');

// --- the Compose classpath, out of the Gradle cache -------------------------------------------

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-compile-'));
const extracted = [];
let aarCount = 0;
function aarClasses(aar) {
  const out = path.join(tmp, `aar-${aarCount++}`);
  fs.mkdirSync(out);
  const unzip = spawnSync('unzip', ['-o', '-q', aar, 'classes.jar', '-d', out], { encoding: 'utf8' });
  const jar = path.join(out, 'classes.jar');
  if (unzip.status !== 0 || !fs.existsSync(jar)) return null;
  extracted.push(out);
  return jar;
}

/** The newest version of every artifact under these groups, as jars (AARs unpacked). */
function classpathFor(groups) {
  const out = [];
  for (const group of groups) {
    const groupDir = path.join(CACHE, group);
    if (!fs.existsSync(groupDir)) continue;
    for (const artifact of fs.readdirSync(groupDir)) {
      const artifactDir = path.join(groupDir, artifact);
      if (!fs.statSync(artifactDir).isDirectory()) continue;
      const all = fs.readdirSync(artifactDir).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
      const latest = all[all.length - 1];
      if (!latest) continue;
      for (const file of jarsUnder(path.join(artifactDir, latest))) out.push(file);
      const files = fs.readdirSync(path.join(artifactDir, latest), { recursive: true }).map(String);
      for (const file of files.filter((f) => f.endsWith('.aar'))) {
        const jar = aarClasses(path.join(artifactDir, latest, file));
        if (jar) out.push(jar);
      }
    }
  }
  return out;
}

const composeCp = classpathFor([
  'androidx.compose.animation',
  'androidx.compose.foundation',
  'androidx.compose.runtime',
  'androidx.compose.ui',
  'androidx.collection',
  'androidx.annotation',
  'androidx.lifecycle',
]);
if (!composeCp.some((j) => /compose\/ui\/ui\//.test(j) || /ui-release/.test(j) || /classes\.jar/.test(j))) {
  // The artifacts were found by module; a cache with none of them is a skip, not a failure.
  if (!composeCp.length) skip('no Compose 1.7 artifacts in the Gradle cache, so nothing was compiled');
}
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const runtimeCp = [...composeCp, ...stdlib, ...coroutines, androidJar].join(path.delimiter);

// --- the sources -------------------------------------------------------------------------------

const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const HISTORY = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/browser/history';

// The history screen and everything it draws: the theme, the kit, its store and the navigation
// types it takes. Files that need the engine host are left out.
const historySources = [
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/theme/MaglevColor.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/theme/MaglevTheme.kt',
  ...fs.readdirSync(path.join(ROOT, KIT)).filter((f) => f.endsWith('.kt')).map((f) => `${KIT}/${f}`),
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/HistoryState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/HistoryStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/TabPrefsState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/Href.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/NavigationState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/Router.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/sqlite/Sqlite.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/TabStates.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
  ...fs.readdirSync(path.join(ROOT, HISTORY)).filter((f) => f.endsWith('.kt')).map((f) => `${HISTORY}/${f}`),
];

const all = process.argv.includes('--all');
if (all) console.log('--all has no wider set yet: every ui file outside this list needs a host-only type; compiling the history screen.');

const sources = historySources.filter((f) => fs.existsSync(path.join(ROOT, f)));
check(`the history screen is in the set (${sources.filter((f) => f.startsWith(HISTORY)).length} files)`, sources.some((f) => f.endsWith('BrowserHistoryScreen.kt')));

// Host types a screen only names, at their signatures: the screen itself is what compiles.
const stubDir = path.join(tmp, 'stubs');
fs.mkdirSync(stubDir);
const stubs = [
  ['HistoryFlags.kt', 'package com.maglev.engine.browser\n\n/** A saved tab keeps its back/forward flags; the history screen only passes them through. */\nclass HistoryFlags {\n    class Snapshot\n}\n'],
];
for (const [name, body] of stubs) {
  fs.writeFileSync(path.join(stubDir, name), body);
  sources.push(path.relative(ROOT, path.join(stubDir, name)));
}

const out = path.join(tmp, 'out');
fs.mkdirSync(out);
const args = [
  ...(compiler.compilerCp.length ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main] : []),
  '-no-stdlib',
  '-no-reflect',
  '-classpath',
  runtimeCp,
  `-Xplugin=${composePlugin}`,
  '-d',
  out,
  ...sources.map((f) => path.join(ROOT, f)),
];
const compile = spawnSync(compiler.cmd, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error(`  FAIL the ${sources.length} Compose sources compile`);
} else {
  check(`${sources.length} Compose sources compile with the Compose compiler plugin ${composeVersion}`, true);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed === 0 ? '\ncompose compile: all checks passed' : `\ncompose compile: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
