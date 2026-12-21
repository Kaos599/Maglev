#!/usr/bin/env node
/**
 * Runs the pure Add a link suite with JUnit, then compiles the screen itself against the
 * cached Compose 1.7.6 artifacts, without Gradle and without a device.
 *
 * Stage 1 compiles AddDownloadCopy/Logic/Host and their Kotlin homes (Bytes, LinkFinder,
 * ShareHosts, VideoHosts) with a Kotlin compiler from the Gradle cache, against android.jar,
 * and runs AddDownloadLogicTest through JUnit: link parsing and classification, the name
 * checks, the button states, the lines and the engine-answer mappings.
 *
 * Stage 2 compiles AddDownloadScreen.kt with the Compose compiler plugin against the real
 * shared kit, theme and navigation interfaces. VideoSiteInfo.kt pulls in StreamMuxer and media3,
 * so a stub with its exact signatures stands in for it; the kit is the real one. That catches
 * real Compose API errors (an unavailable semantics property, a Dp typo) that a source read misses.
 *
 * Skips (exit 0) when a compiler, JUnit, android.jar or the Compose artifacts are absent: CI
 * still runs the Gradle suite and the parity check.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ADD = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/add';
const KT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine';
const ADD_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/add';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const at = (p) => path.join(ROOT, p);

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

// --- finding a compiler, JUnit, android.jar and Compose ----------------------------------------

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

/** The AAR of [groupAndName] at [version] (the newest when omitted), or null. */
function moduleAar(groupAndName, version) {
  const base = path.join(CACHE, groupAndName);
  if (!fs.existsSync(base)) return null;
  const withAar = (v) => fs.readdirSync(path.join(base, v), { recursive: true }).map((f) => String(f)).filter((f) => f.endsWith('.aar'));
  const all = fs.readdirSync(base).filter((v) => withAar(v).length > 0).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!all.length) return null;
  const pick = version && all.includes(version) ? version : all[all.length - 1];
  const file = withAar(pick)[0];
  return path.join(base, pick, file);
}

function findCompiler() {
  const kotlinc = process.env.KOTLINC || 'kotlinc';
  const probe = spawnSync(kotlinc, ['-version'], { encoding: 'utf8' });
  if (!probe.error && probe.status === 0) return { cmd: kotlinc, compilerCp: [] };
  const compilerVersions = versions('org.jetbrains.kotlin/kotlin-compiler-embeddable');
  if (!compilerVersions.length) return null;
  // Prefer a compiler the Compose compiler plugin has a matching version of: mixing them
  // (2.2.21 compiler, 2.2.10 plugin) crashes the IR pipeline.
  const composeVersions = new Set(versions('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable'));
  const both = compilerVersions.filter((v) => composeVersions.has(v));
  const version = both.length ? both[both.length - 1] : compilerVersions[compilerVersions.length - 1];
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
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache)');
const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms');
const orgJson = moduleJars('org.json/json');
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
const annotations = moduleJars('org.jetbrains/annotations');
const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...orgJson, ...coroutines, androidJar].join(path.delimiter);

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);
console.log(`android.jar: ${androidJar}`);

/** Runs the compiler over [sources]; returns its status and text. */
function compile(sources, classpath, out, plugin) {
  const args =
    compiler.compilerCp.length > 0
      ? ['-cp', [...compiler.compilerCp, ...classpath.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', classpath, '-d', out]
      : ['-classpath', classpath, '-d', out];
  if (plugin) args.push(`-Xplugin=${plugin}`);
  args.push(...sources);
  const run = spawnSync(compiler.cmd, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  return { status: run.status, text: `${run.stdout || ''}${run.stderr || ''}` };
}

// --- stage 1: the pure suite -------------------------------------------------------------------

const PURE = [
  `${ADD}/AddDownloadCopy.kt`,
  `${ADD}/AddDownloadLogic.kt`,
  `${ADD}/AddDownloadHost.kt`,
  `${KT}/util/Bytes.kt`,
  `${KT}/share/LinkFinder.kt`,
  `${KT}/share/ShareHosts.kt`,
  `${KT}/videosites/VideoHosts.kt`,
];
const TEST_FILES = [`${ADD_TEST}/AddDownloadLogicTest.kt`];

console.log('\nPure suite');
for (const file of PURE) check(`${path.basename(file)} is part of the pure suite`, fs.existsSync(at(file)));
const testFiles = TEST_FILES.filter((f) => fs.existsSync(at(f)) && /@Test\b/.test(read(f)));
const classes = testFiles.map((f) => {
  const src = read(f);
  const pkg = /^package\s+([\w.]+)/m.exec(src)?.[1] ?? '';
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(src);
  return m ? `${pkg}.${m[1]}` : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean));
check('the suite covers AddDownloadLogicTest', classes.some((c) => c?.endsWith('.AddDownloadLogicTest')));

const pureOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-add-jvm-'));
const pure = compile([...PURE, ...testFiles].map(at), runtimeCp, pureOut);
if (pure.status !== 0) {
  console.error(pure.text);
  failed++;
  console.error('  FAIL the pure Add a link sources and their JUnit file compile');
} else {
  check(`${PURE.length + testFiles.length} sources compile (${PURE.length} pure files, ${testFiles.length} test file)`, true);
}
let total = 0;
if (pure.status === 0) {
  for (const cls of classes) {
    const run = spawnSync('java', ['-cp', `${pureOut}${path.delimiter}${runtimeCp}`, 'org.junit.runner.JUnitCore', cls], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    const text = `${run.stdout || ''}${run.stderr || ''}`;
    const ok = /OK \((\d+) tests?\)/.exec(text);
    if (run.status === 0 && ok) {
      total += Number(ok[1]);
      check(`${cls.split('.').pop()}: ${ok[1]} tests passed`, Number(ok[1]) > 0);
    } else {
      failed++;
      const summary = /Tests run: (\d+),\s+Failures: (\d+)/.exec(text);
      console.error(`  FAIL ${cls.split('.').pop()}${summary ? ` (${summary[0]})` : ''}`);
      console.error(text.split('\n').filter((l) => /^\d+\)|expected|Exception|Error/.test(l)).slice(0, 12).join('\n'));
    }
  }
  check(`the whole suite ran (${total} tests)`, total > 0);
}
fs.rmSync(pureOut, { recursive: true, force: true });

// --- stage 2: the composable against Compose 1.7.6 ---------------------------------------------

console.log('\nCompose compile');
const COMPOSE_VERSION = '1.7.6';
const COMPOSE_MODULES = [
  'androidx.compose.runtime/runtime-android',
  'androidx.compose.runtime/runtime-saveable-android',
  'androidx.compose.ui/ui-android',
  'androidx.compose.ui/ui-text-android',
  'androidx.compose.ui/ui-graphics-android',
  'androidx.compose.ui/ui-unit-android',
  'androidx.compose.ui/ui-geometry-android',
  'androidx.compose.ui/ui-util-android',
  'androidx.compose.foundation/foundation-android',
  'androidx.compose.foundation/foundation-layout-android',
  'androidx.compose.animation/animation-core-android',
  'androidx.compose.animation/animation-android',
];
const composePlugin = moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable', compiler.version).find((j) => !j.endsWith('-sources.jar'));
const aars = COMPOSE_MODULES.map((m) => moduleAar(m, COMPOSE_VERSION));
const missingCompose = COMPOSE_MODULES.filter((_, i) => !aars[i]);
if (missingCompose.length || !composePlugin) {
  console.log(`  (no Compose ${COMPOSE_VERSION} artifacts or compiler plugin: ${missingCompose.join(', ') || 'plugin'})`);
} else {
  const libs = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-add-compose-'));
  const composeJars = [];
  for (const aar of aars) {
    const dir = fs.mkdtempSync(path.join(libs, 'aar-'));
    const unzip = spawnSync('unzip', ['-o', '-q', aar, 'classes.jar', '-d', dir], { encoding: 'utf8' });
    if (unzip.status === 0 && fs.existsSync(path.join(dir, 'classes.jar'))) composeJars.push(path.join(dir, 'classes.jar'));
  }
  check(`all ${COMPOSE_MODULES.length} Compose artifacts unpack`, composeJars.length === COMPOSE_MODULES.length);
  const collection = moduleJars('androidx.collection/collection');
  const composeCp = [...composeJars, ...stdlib, ...coroutines, ...annotations, ...collection, ...orgJson, androidJar].join(path.delimiter);

  // VideoSiteInfo.kt pulls StreamMuxer and media3 into the classpath; a stub with the same
  // signatures stands in, while every other file is the real one.
  const stub = path.join(libs, 'VideoSiteInfoStub.kt');
  fs.writeFileSync(
    stub,
    `package com.maglev.engine.videosites

import org.json.JSONObject

/** Compile-check stand-in for VideoSiteInfo.kt, same signatures for what the screen uses. */
object VideoSiteInfo {
    data class Part(val url: String, val headers: Map<String, String>, val size: Long?)
    data class Option(
        val id: String, val height: Int?, val audioOnly: Boolean, val extractAudio: Boolean, val ext: String,
        val estBytes: Long?, val video: Part, val audio: Part?, val sizeExact: Boolean = false,
        val stream: String? = null, val wontPlay: Boolean = false,
    )
    data class Info(
        val title: String, val id: String, val site: String, val thumbnail: String?, val durationSec: Double?,
        val options: List<Option>, val photos: List<Any> = emptyList(),
    )
    fun build(r: JSONObject, phoneLanguage: String? = null, support: Map<String, Any?>? = null, isListed: (String) -> Boolean = { true }): Info = TODO()
    fun pick(info: Info, quality: String): Option? = TODO()
    fun fileName(info: Info, o: Option, named: String? = null): String = TODO()
    fun addOptions(info: Info, o: Option, pageUrl: String, folder: String?, batch: String? = null, format: String? = null, named: String? = null, noSite: Boolean = false): Map<String, Any?> = TODO()
    fun line(o: Option): String = TODO()
}
`,
  );

  const COMPOSABLE = [
    `${ADD}/AddDownloadScreen.kt`,
    ...PURE,
    `${KT}/ui/kit/Banner.kt`,
    `${KT}/ui/kit/Button.kt`,
    `${KT}/ui/kit/EmptyBlock.kt`,
    `${KT}/ui/kit/FocusRing.kt`,
    `${KT}/ui/kit/KitTokens.kt`,
    `${KT}/ui/kit/ListRow.kt`,
    `${KT}/ui/kit/MaglevIcons.kt`,
    `${KT}/ui/kit/Modifiers.kt`,
    `${KT}/ui/kit/Motion.kt`,
    `${KT}/ui/kit/PixelIcon.kt`,
    `${KT}/ui/kit/Pressable.kt`,
    `${KT}/ui/kit/ProgressBar.kt`,
    `${KT}/ui/kit/Text.kt`,
    `${KT}/ui/kit/TextField.kt`,
    `${KT}/ui/theme/MaglevColor.kt`,
    `${KT}/ui/theme/MaglevTheme.kt`,
    `${KT}/platform/navigation/Router.kt`,
    `${KT}/platform/navigation/Href.kt`,
    `${KT}/platform/navigation/NavigationState.kt`,
    stub,
  ];
  const screenOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-add-screen-'));
  const screen = compile(COMPOSABLE.map((f) => (f.startsWith(libs) ? f : at(f))), composeCp, screenOut, composePlugin);
  if (screen.status !== 0) {
    failed++;
    const lines = screen.text.split('\n').filter((l) => /error|Exception|Caused by|Could not|not found/.test(l));
    console.error((lines.length ? lines : screen.text.split('\n')).slice(0, 25).join('\n'));
    console.error('  FAIL the Add a link composable compiles against Compose 1.7.6');
  } else {
    const count = fs.readdirSync(screenOut, { recursive: true }).filter((f) => String(f).endsWith('.class')).length;
    check(`the composable (and ${COMPOSABLE.length - 1} real sources) compiles against Compose ${COMPOSE_VERSION}: ${count} classes`, count > 0);
  }
  fs.rmSync(screenOut, { recursive: true, force: true });
  fs.rmSync(libs, { recursive: true, force: true });
}

console.log(failed === 0 ? `\ncompose add download JVM: ${total} tests passed, the screen compiled` : `\ncompose add download JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
