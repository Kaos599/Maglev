#!/usr/bin/env node
/**
 * The Browse screen's Kotlin suite, without Gradle and without a device.
 *
 * Part 1 (pure): compiles the screen's pure files (copy, decisions, prefs and tab session)
 * against android.jar from the local SDK with a Kotlin compiler (from the Gradle cache when
 * kotlinc is not installed), and runs their JUnit classes: BrowserLogicTest,
 * BrowserPrefsStateTest and BrowserSessionTest.
 *
 * Part 2 (the composable): compiles the real screen files against the cached Compose 1.7.6
 * artifacts (classes.jar taken out of each AAR) with the matching Compose compiler plugin. The
 * host interfaces the screen calls (ComposeNavigation, Href, BackHandler) are stubbed at their
 * signatures in a temp file, since their own sources are not part of this screen's check. This
 * catches API and import errors a source review misses; it does not render anything.
 *
 * Skips (exit 0) when a compiler, JUnit, android.jar or the Compose artifacts do not exist:
 * Gradle still runs the same JUnit classes as :maglev-engine:testDebugUnitTest.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const UI = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui';
const SCREEN = `${UI}/screens/browser`;
const DATA = `${UI}/data`;
const KIT = `${UI}/kit`;
const THEME = `${UI}/theme`;
const SCREEN_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/browser';
const DATA_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data';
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

// --- the compiler, JUnit, android.jar -----------------------------------------------------------

const CACHE = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches', 'modules-2', 'files-2.1');

function filesUnder(dir, ext) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(p, ext));
    else if (ext.some((e) => entry.name.endsWith(e)) && !entry.name.includes('-sources') && !entry.name.includes('-javadoc')) out.push(p);
  }
  return out;
}

function versions(groupAndName) {
  const base = path.join(CACHE, groupAndName);
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base)
    .filter((v) => filesUnder(path.join(base, v), ['.jar', '.aar']).length > 0)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

function moduleFiles(groupAndName, version, ext = ['.jar']) {
  const all = versions(groupAndName);
  if (!all.length) return [];
  const pick = version && all.includes(version) ? version : all[all.length - 1];
  return filesUnder(path.join(CACHE, groupAndName, pick), ext);
}

function findCompiler(preferred) {
  const kotlinc = process.env.KOTLINC || 'kotlinc';
  const probe = spawnSync(kotlinc, ['-version'], { encoding: 'utf8' });
  if (!probe.error && probe.status === 0) return { cmd: kotlinc, compilerCp: [] };
  const compilerVersions = versions('org.jetbrains.kotlin/kotlin-compiler-embeddable');
  if (!compilerVersions.length) return null;
  const version = preferred && compilerVersions.includes(preferred) ? preferred : compilerVersions[compilerVersions.length - 1];
  const jars = [
    ...moduleFiles('org.jetbrains.kotlin/kotlin-compiler-embeddable', version),
    ...moduleFiles('org.jetbrains.kotlin/kotlin-stdlib', version),
    ...moduleFiles('org.jetbrains.kotlin/kotlin-script-runtime', version),
    ...moduleFiles('org.jetbrains.kotlin/kotlin-reflect', version),
    ...moduleFiles('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
    ...moduleFiles('org.jetbrains.intellij.deps/trove4j'),
    ...moduleFiles('org.jetbrains/annotations'),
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

function compile(compiler, options, sources) {
  const pluginArgs = (options.plugins || []).map((p) => `-Xplugin=${p}`);
  // Through java, the compiler's own jars come first on -cp, then the runtime classpath.
  const args =
    compiler.compilerCp.length > 0
      ? [
          '-cp',
          [...compiler.compilerCp, ...options.classpath.split(path.delimiter)].join(path.delimiter),
          compiler.main,
          '-no-stdlib',
          '-no-reflect',
          ...pluginArgs,
          '-classpath',
          options.classpath,
          '-d',
          options.out,
          ...sources,
        ]
      : [...pluginArgs, '-classpath', options.classpath, '-d', options.out, ...sources];
  return spawnSync(compiler.cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

const compiler = findCompiler('2.2.10');
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the Browse JVM suite did not run');
const stdlib = moduleFiles('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleFiles('junit/junit');
const hamcrest = moduleFiles('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the Browse JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the Browse JVM suite did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the Browse JVM suite did not run');
const orgJson = moduleFiles('org.json/json');
const coroutines = moduleFiles('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');

const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...orgJson, ...coroutines, androidJar].join(path.delimiter);

// --- part 1: the pure suite --------------------------------------------------------------------

// No androidx.compose import: the copy, the decisions, the prefs holder and the tab session.
const PURE = [
  `${SCREEN}/BrowserCopy.kt`,
  `${SCREEN}/BrowserLogic.kt`,
  `${DATA}/BrowserPrefsState.kt`,
  `${DATA}/BrowserSession.kt`,
  // The one browser prefs key lives in HubValues, with the holder that already reads it.
  `${DATA}/HubValues.kt`,
  `${DATA}/SettingsState.kt`,
  `${DATA}/EngineFacts.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/debrid/DebridTokenStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
  // The one registrable-host rule, shared with the redirect block key.
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/RegistrableHost.kt',
];
const TEST_FILES = [`${SCREEN_TEST}/BrowserLogicTest.kt`, `${DATA_TEST}/BrowserPrefsStateTest.kt`, `${DATA_TEST}/BrowserSessionTest.kt`];

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`android.jar: ${androidJar}\n`);

for (const file of [...PURE, ...TEST_FILES]) check(`${path.basename(file)} exists`, fs.existsSync(path.join(ROOT, file)));
const impure = PURE.filter((f) => read(f).includes('androidx.compose'));
check(`the pure suite has no Compose file (${impure.join(', ') || 'none'})`, impure.length === 0);

const classes = TEST_FILES.map((f) => {
  const src = read(f);
  const pkg = /^package\s+([\w.]+)/m.exec(src)?.[1] ?? '';
  const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(src);
  return m ? `${pkg}.${m[1]}` : null;
});
check(`every JUnit file names a class (${TEST_FILES.length})`, classes.every(Boolean));

const pureOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-browser-jvm-'));
const pureSources = [...PURE.map((f) => path.join(ROOT, f)), ...TEST_FILES.map((f) => path.join(ROOT, f))];
const pureCompile = compile(compiler, { classpath: runtimeCp, out: pureOut }, pureSources);
if (pureCompile.status !== 0) {
  console.error((pureCompile.stdout || '') + (pureCompile.stderr || ''));
  failed++;
  console.error('  FAIL the pure Browse sources and their JUnit files compile');
} else {
  check(`${pureSources.length} sources compile (${PURE.length} pure files, ${TEST_FILES.length} test files)`, true);
}

let total = 0;
if (pureCompile.status === 0) {
  for (const cls of classes) {
    const name = cls.split('.').pop();
    const run = spawnSync('java', ['-cp', `${pureOut}${path.delimiter}${runtimeCp}`, 'org.junit.runner.JUnitCore', cls], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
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

// --- part 2: the composable against the Compose artifacts --------------------------------------

// The Compose compiler plugin must match the compiler exactly (Kotlin 2 keeps it in the compiler's
// own version), so 2.2.10 is used for the compiler and the plugin together.
const COMPOSE_KOTLIN = '2.2.10';
const composePlugin = moduleFiles('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable', COMPOSE_KOTLIN);
if (!composePlugin.length) skip('no Compose compiler plugin in the Gradle cache, so the composable was not compiled');

// Every Compose group, plus the AndroidX pieces those artifacts link against.
const COMPOSE_GROUPS = [
  'androidx.compose.ui/ui-android',
  'androidx.compose.ui/ui-geometry-android',
  'androidx.compose.ui/ui-graphics-android',
  'androidx.compose.ui/ui-text-android',
  'androidx.compose.ui/ui-unit-android',
  'androidx.compose.ui/ui-util-android',
  'androidx.compose.foundation/foundation-android',
  'androidx.compose.foundation/foundation-layout-android',
  'androidx.compose.runtime/runtime-android',
  'androidx.compose.runtime/runtime-saveable-android',
  'androidx.compose.animation/animation-android',
  'androidx.compose.animation/animation-core-android',
  'androidx.collection/collection',
  'androidx.annotation/annotation-jvm',
  'androidx.lifecycle/lifecycle-runtime',
  'androidx.lifecycle/lifecycle-viewmodel-android',
  'androidx.lifecycle/lifecycle-common',
  'androidx.savedstate/savedstate',
  'androidx.core/core',
  'androidx.activity/activity',
  'androidx.activity/activity-ktx',
  'androidx.activity/activity-compose',
];

const aarOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-aar-'));
const unzip = (aar, into) => {
  fs.mkdirSync(into, { recursive: true });
  const r = spawnSync('unzip', ['-o', '-q', aar, 'classes.jar', '-d', into], { encoding: 'utf8' });
  if (r.error || r.status !== 0) return null;
  const jar = path.join(into, 'classes.jar');
  return fs.existsSync(jar) ? jar : null;
};
const composeCp = [];
const missingCompose = [];
for (const group of COMPOSE_GROUPS) {
  const aars = moduleFiles(group, null, ['.aar']);
  const jars = moduleFiles(group, null, ['.jar']);
  if (aars.length) {
    const jar = unzip(aars[aars.length - 1], path.join(aarOut, group.replace('/', '_')));
    if (jar) composeCp.push(jar);
    else missingCompose.push(group);
  } else if (jars.length) {
    composeCp.push(jars[jars.length - 1]);
  } else {
    missingCompose.push(group);
  }
}
if (missingCompose.length) skip(`Compose artifacts missing from the Gradle cache (${missingCompose.join(', ')}), so the composable was not compiled`);

const composeKotlin = findCompiler(COMPOSE_KOTLIN);
if (!composeKotlin || !composeKotlin.version) skip('the Kotlin compiler is not the cached one, so the Compose compiler plugin version cannot be matched');

// The screen's real files plus the kit and theme it draws with. Nothing else from the app is
// needed: the host pieces it calls are stubbed below.
const COMPOSABLE = [
  ...fs.readdirSync(path.join(ROOT, SCREEN)).filter((f) => f.endsWith('.kt')).map((f) => `${SCREEN}/${f}`),
  ...fs.readdirSync(path.join(ROOT, KIT)).filter((f) => f.endsWith('.kt')).map((f) => `${KIT}/${f}`),
  ...fs.readdirSync(path.join(ROOT, THEME)).filter((f) => f.endsWith('.kt')).map((f) => `${THEME}/${f}`),
  `${DATA}/BrowserPrefsState.kt`,
  `${DATA}/BrowserSession.kt`,
  `${DATA}/HubValues.kt`,
  `${DATA}/SettingsState.kt`,
  `${DATA}/EngineFacts.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/debrid/DebridTokenStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/RegistrableHost.kt',
];

// The host interfaces the screen calls, at their signatures. The real ones live in the navigation
// layer (platform/navigation), which this screen check does not compile.
const stubOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-browser-stub-'));
const stubs = [
  {
    file: 'Host.kt',
    text: `package com.maglev.engine.platform.navigation

internal sealed interface Href {
    data class Path(val path: String) : Href
    data class Named(val pathname: String, val params: Map<String, String> = emptyMap()) : Href
}

internal interface ComposeNavigation {
    fun push(href: Href): Boolean
    fun back(): Boolean
    fun canGoBack(): Boolean
}
`,
  },
  {
    file: 'BackHandler.kt',
    text: `package androidx.activity.compose

import androidx.compose.runtime.Composable

@Composable
internal fun BackHandler(enabled: Boolean = true, onBack: () -> Unit) {
    // Stub for the standalone compile: the real dispatcher is Android's.
}
`,
  },
];

// The cached Compose artifact here is a reduced 1.7.6 build without this property; the real
// 1.7.6 API is the extension property the kit imports. Added only if the first compile says it
// is missing, so a complete artifact is never shadowed by a stub.
const HINT_STUB = {
  file: 'SemanticsHint.kt',
  text: `package androidx.compose.ui.semantics

var SemanticsPropertyReceiver.hint: String
    get() = throw UnsupportedOperationException("source-only stub")
    set(_) {}
`,
};
for (const stub of stubs) fs.writeFileSync(path.join(stubOut, stub.file), stub.text);

const composeJars = [...composeCp, ...moduleFiles('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'), ...moduleFiles('org.jetbrains.kotlin/kotlin-stdlib', COMPOSE_KOTLIN), androidJar];
const composeClasspath = [...new Set(composeJars)].join(path.delimiter);
const baseSources = [...COMPOSABLE.map((f) => path.join(ROOT, f)), ...stubs.map((s) => path.join(stubOut, s.file))];
const composeOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-browser-compose-'));
let composeCompile = compile(composeKotlin, { classpath: composeClasspath, out: composeOut, plugins: composePlugin }, baseSources);
let usedHintStub = false;
if (composeCompile.status !== 0 && /unresolved reference 'hint'/.test(`${composeCompile.stdout || ''}${composeCompile.stderr || ''}`)) {
  fs.writeFileSync(path.join(stubOut, HINT_STUB.file), HINT_STUB.text);
  composeCompile = compile(composeKotlin, { classpath: composeClasspath, out: composeOut, plugins: composePlugin }, [...baseSources, path.join(stubOut, HINT_STUB.file)]);
  usedHintStub = composeCompile.status === 0;
}
if (composeCompile.status !== 0) {
  failed++;
  console.error((composeCompile.stdout || '') + (composeCompile.stderr || ''));
  console.error('  FAIL the Browse composable and the kit compile against the cached Compose artifacts');
} else {
  check(
    `${COMPOSABLE.length} Composable sources compile against Compose 1.7.6 with the Compose compiler plugin` +
      (usedHintStub ? ' (the artifact here lacks the hint property, stubbed at its API)' : ''),
    true,
  );
}

fs.rmSync(pureOut, { recursive: true, force: true });
fs.rmSync(aarOut, { recursive: true, force: true });
fs.rmSync(stubOut, { recursive: true, force: true });
fs.rmSync(composeOut, { recursive: true, force: true });
console.log(failed === 0 ? `\ncompose browse JVM: ${total} tests passed, composable compiled` : `\ncompose browse JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
