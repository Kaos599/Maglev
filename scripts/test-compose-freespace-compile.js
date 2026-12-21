#!/usr/bin/env node
/**
 * Compiles the Free up space composable (and the kit, theme, data and navigation code it calls)
 * with the cached Kotlin compiler and Compose compiler plugin, against the cached Compose
 * artifacts and android.jar. No Gradle, no device: this is the compile step the spike can run
 * locally, and it reads the real APIs of every call the screen makes.
 *
 * The screen takes its engine calls through FreeSpaceHost, so no EngineHost (or other Android
 * service) is needed here: the host interface is the signature the real host implements.
 *
 * Skips (exit 0) when the compiler, the Compose plugin or the Compose artifacts are absent:
 * CI's Gradle build still compiles the module.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CACHE = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches', 'modules-2', 'files-2.1');

const skip = (why) => {
  console.log(`⏭️  SKIP: ${why}`);
  process.exit(0);
};

function filesUnder(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(p));
    else out.push(p);
  }
  return out;
}

function versions(groupAndName) {
  const base = path.join(CACHE, groupAndName);
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base)
    .filter((v) => filesUnder(path.join(base, v)).length > 0)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

function jarsOf(groupAndName, version) {
  const all = versions(groupAndName);
  if (!all.length) return [];
  const pick = version && all.includes(version) ? version : all[all.length - 1];
  return filesUnder(path.join(CACHE, groupAndName, pick)).filter(
    (f) => f.endsWith('.jar') && !f.endsWith('-sources.jar') && !f.endsWith('-javadoc.jar'),
  );
}

if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the Free up space composable was not compiled');
if (spawnSync('unzip', ['-v'], { encoding: 'utf8' }).error) skip('no unzip to open the cached Compose AARs, so the Free up space composable was not compiled');

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-freespace-'));

/** The classes.jar inside one Android Compose AAR, extracted once per module. */
function aarClasses(groupAndName) {
  const all = versions(groupAndName);
  if (!all.length) return [];
  const aars = filesUnder(path.join(CACHE, groupAndName, all[all.length - 1])).filter((f) => f.endsWith('.aar'));
  const out = [];
  for (const aar of aars) {
    const dest = fs.mkdtempSync(path.join(scratch, 'aar-'));
    const unzip = spawnSync('unzip', ['-o', '-q', '-j', aar, 'classes.jar', '-d', dest], { encoding: 'utf8' });
    if (unzip.status === 0) out.push(path.join(dest, 'classes.jar'));
  }
  return out;
}

// The Kotlin compiler and the Compose plugin must be the same version: the plugin is part of the compiler.
const COMPOSE_PLUGIN_VERSION = '2.2.10';
const compilerVersions = versions('org.jetbrains.kotlin/kotlin-compiler-embeddable');
const compilerVersion = compilerVersions.includes(COMPOSE_PLUGIN_VERSION) ? COMPOSE_PLUGIN_VERSION : compilerVersions[compilerVersions.length - 1];
const composePlugin = jarsOf('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable', COMPOSE_PLUGIN_VERSION);
if (!compilerVersions.length) skip('no Kotlin compiler in the Gradle cache, so the Free up space composable was not compiled');
if (!composePlugin.length) skip(`no Compose compiler plugin ${COMPOSE_PLUGIN_VERSION} in the Gradle cache, so the Free up space composable was not compiled`);

const compilerCp = [
  ...jarsOf('org.jetbrains.kotlin/kotlin-compiler-embeddable', compilerVersion),
  ...jarsOf('org.jetbrains.kotlin/kotlin-stdlib', compilerVersion),
  ...jarsOf('org.jetbrains.kotlin/kotlin-script-runtime', compilerVersion),
  ...jarsOf('org.jetbrains.kotlin/kotlin-reflect', compilerVersion),
  ...jarsOf('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
  ...jarsOf('org.jetbrains.intellij.deps/trove4j'),
  ...jarsOf('org.jetbrains/annotations'),
].join(path.delimiter);

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const androidJar = sdk
  ? fs
      .readdirSync(path.join(sdk, 'platforms'))
      .map((v) => path.join(sdk, 'platforms', v, 'android.jar'))
      .filter((p) => fs.existsSync(p))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .pop()
  : null;
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the Free up space composable was not compiled');

const composeJars = [
  'androidx.compose.ui/ui-android',
  'androidx.compose.ui/ui-graphics-android',
  'androidx.compose.ui/ui-text-android',
  'androidx.compose.ui/ui-unit-android',
  'androidx.compose.ui/ui-geometry-android',
  'androidx.compose.ui/ui-util-android',
  'androidx.compose.runtime/runtime-android',
  'androidx.compose.runtime/runtime-saveable-android',
  'androidx.compose.foundation/foundation-android',
  'androidx.compose.foundation/foundation-layout-android',
  'androidx.compose.animation/animation-android',
  'androidx.compose.animation/animation-core-android',
].flatMap(aarClasses);
if (!composeJars.length) skip('no Compose artifacts in the Gradle cache, so the Free up space composable was not compiled');

const runtimeCp = [
  ...composeJars,
  ...jarsOf('androidx.annotation/annotation-jvm'),
  ...jarsOf('androidx.collection/collection-jvm'),
  ...jarsOf('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
  ...jarsOf('org.jetbrains.kotlin/kotlin-stdlib', compilerVersion),
  androidJar,
].join(path.delimiter);

// The screen and everything it really calls: the kit primitives it spreads, the theme, the data
// types it reads, and the navigation facade. FreeSpaceHost is the stub: its signature, no engine.
const BASE = 'modules/maglev-engine/android/src/main/java/com/maglev/engine';
const SOURCES = [
  `${BASE}/ui/screens/freespace/FreeSpaceCopy.kt`,
  `${BASE}/ui/screens/freespace/FreeSpaceLogic.kt`,
  `${BASE}/ui/screens/freespace/FreeSpaceScreen.kt`,
  `${BASE}/ui/data/FreeSpaceState.kt`,
  `${BASE}/ui/data/TransfersState.kt`,
  `${BASE}/ui/theme/MaglevColor.kt`,
  `${BASE}/ui/theme/MaglevTheme.kt`,
  `${BASE}/ui/kit/Text.kt`,
  `${BASE}/ui/kit/KitTokens.kt`,
  `${BASE}/ui/kit/Modifiers.kt`,
  `${BASE}/ui/kit/Motion.kt`,
  `${BASE}/ui/kit/FocusRing.kt`,
  `${BASE}/ui/kit/Pressable.kt`,
  `${BASE}/ui/kit/PixelIcon.kt`,
  `${BASE}/ui/kit/MaglevIcons.kt`,
  `${BASE}/ui/kit/Button.kt`,
  `${BASE}/ui/kit/EmptyBlock.kt`,
  `${BASE}/ui/kit/Sheet.kt`,
  `${BASE}/platform/navigation/Router.kt`,
  `${BASE}/platform/navigation/Href.kt`,
  `${BASE}/platform/navigation/NavigationState.kt`,
  `${BASE}/service/StorageGuard.kt`,
  `${BASE}/storage/Admission.kt`,
];

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

for (const file of SOURCES) check(`${path.basename(file)} exists`, fs.existsSync(path.join(ROOT, file)));

console.log(`Kotlin compiler: kotlin-compiler-embeddable ${compilerVersion} from the Gradle cache (through java)`);
console.log(`Compose compiler plugin: ${composePlugin.map((j) => path.basename(j)).join(', ')}`);
console.log(`Compose artifacts: ${composeJars.length} classes jars from the cached AARs`);
console.log(`android.jar: ${androidJar}`);

const out = fs.mkdtempSync(path.join(scratch, 'out-'));
const args = [
  '-cp',
  compilerCp,
  'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
  '-no-stdlib',
  '-no-reflect',
  '-classpath',
  runtimeCp,
  `-Xplugin=${composePlugin.join(path.delimiter)}`,
  '-d',
  out,
  ...SOURCES.map((f) => path.join(ROOT, f)),
];
const compile = spawnSync('java', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (compile.status !== 0) {
  console.error((compile.stdout || '') + (compile.stderr || ''));
  failed++;
  console.error('  FAIL the Free up space composable and the kit it calls compile against Compose');
} else {
  check(`the Free up space composable compiles (${SOURCES.length} sources, Compose plugin on)`, true);
}

fs.rmSync(scratch, { recursive: true, force: true });
console.log(failed === 0 ? '\ncompose free space compile: passed' : `\ncompose free space compile: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
