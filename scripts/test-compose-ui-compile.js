#!/usr/bin/env node
/**
 * Compiles the whole Compose UI tree together, so a duplicate declaration or a
 * cross-file API mistake cannot pass the source checks.
 *
 * Every check that parses one screen at a time can be green while two files
 * declare the same function, or while one screen calls another with an argument
 * the kit does not take. This check feeds every Kotlin file under ui/ (plus the
 * navigation host it draws in) to one Kotlin compiler invocation, with the
 * Compose compiler plugin and the Compose AARs from the Gradle cache, against
 * android.jar. The engine classes the tree reads from the outside are either
 * compiled from their real source or replaced by HostStubs.kt; when the tree
 * starts using a new host member the compiler says so and the stub is extended.
 *
 * Skips (exit 0) when no compiler, android.jar or Compose artifact exists: CI
 * still runs the Gradle build.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ENGINE = 'modules/maglev-engine/android/src/main/java/com/maglev/engine';
const UI = `${ENGINE}/ui`;
const NAV = `${ENGINE}/platform/navigation`;
const STUBS = path.join(__dirname, 'compose-ui-stubs');

const skip = (why) => {
  console.log(`⏭️  SKIP: ${why}`);
  process.exit(0);
};

// --- finding a compiler and android.jar ---------------------------------------------------------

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

function compilerCpFor(version) {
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

function findCompiler() {
  const kotlinc = process.env.KOTLINC || 'kotlinc';
  const probe = spawnSync(kotlinc, ['-version'], { encoding: 'utf8' });
  if (!probe.error && probe.status === 0) return { cmd: kotlinc, compilerCp: [] };
  const compilerVersions = versions('org.jetbrains.kotlin/kotlin-compiler-embeddable');
  if (!compilerVersions.length) return null;
  const version = compilerVersions[compilerVersions.length - 1];
  return { cmd: 'java', compilerCp: compilerCpFor(version), main: 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', version };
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
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the UI tree was not compiled; Gradle compiles it as :app / :maglev-engine');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the UI tree was not compiled');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the UI tree was not compiled');

const composePlugin = moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable');
if (!composePlugin.length) skip('no Compose compiler plugin in the Gradle cache, so the UI tree was not compiled');
const pluginVersion = path.basename(path.dirname(path.dirname(composePlugin[0])));

// The Compose plugin only runs on its own Kotlin version, so the compile uses that
// compiler when the cache has it (they are downloaded together by the Android build).
const pluginCompilerCp = compilerCpFor(pluginVersion);
const kotlin = pluginCompilerCp.length ? { cmd: 'java', compilerCp: pluginCompilerCp, main: 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler', version: pluginVersion } : compiler;

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', kotlin.version);
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
const orgJson = moduleJars('org.json/json');
// android.jar has the platform annotations' classes, but not the androidx ones the sources use.
const androidxAnnotation = moduleJars('androidx.annotation/annotation-jvm');
if (!stdlib.length || !coroutines.length) skip('no kotlin-stdlib or coroutines jar in the Gradle cache, so the UI tree was not compiled');

// --- the sources --------------------------------------------------------------------------------

function filesUnder(dir, suffix) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(p, suffix));
    else if (entry.name.endsWith(suffix)) out.push(p);
  }
  return out;
}

const abs = (rel) => path.join(ROOT, rel);

// Everything under ui/ is the tree under test; the navigation host is the surface it draws in.
// The engine files below are compiled from their real source: they are the dependencies the tree
// calls into and that carry no host state of their own. Everything else the tree imports from the
// engine is stubbed in HostStubs.kt at its signature.
const REAL_ENGINE = [
  `${ENGINE}/NativeCore.kt`,
  `${ENGINE}/SplashWatchdog.kt`,
  `${ENGINE}/appicon/AppIconManager.kt`,
  `${ENGINE}/browser/BookmarkFile.kt`,
  `${ENGINE}/browser/Bookmarks.kt`,
  `${ENGINE}/browser/LocalHost.kt`,
  `${ENGINE}/browser/SearchEngines.kt`,
  `${ENGINE}/debrid/DebridAccounts.kt`,
  `${ENGINE}/debrid/DebridTokenStore.kt`,
  `${ENGINE}/feeds/FeedParser.kt`,
  `${ENGINE}/platform/kv/KvStore.kt`,
  `${ENGINE}/platform/webbrowser/WebBrowser.kt`,
  `${ENGINE}/service/NoticePrefs.kt`,
  `${ENGINE}/service/SpeedText.kt`,
  `${ENGINE}/share/LinkFinder.kt`,
  `${ENGINE}/storage/DownloadFolder.kt`,
  `${ENGINE}/storage/FolderPick.kt`,
  `${ENGINE}/storage/FreeName.kt`,
  `${ENGINE}/storage/GalleryHide.kt`,
  `${ENGINE}/storage/SafCopyTemp.kt`,
  `${ENGINE}/storage/SafStorageManager.kt`,
  `${ENGINE}/storage/StagingCleanup.kt`,
  `${ENGINE}/storage/StorageManager.kt`,
  `${ENGINE}/util/Json.kt`,
  `${ENGINE}/util/OwnNetwork.kt`,
  `${ENGINE}/util/TorrentFetcher.kt`,
  `${ENGINE}/util/ZipEntryText.kt`,
  `${ENGINE}/videosites/VideoHosts.kt`,
];

const SOURCES = [
  ...filesUnder(abs(UI), '.kt'),
  ...filesUnder(abs(NAV), '.kt'),
  ...REAL_ENGINE.filter((f) => fs.existsSync(abs(f))).map(abs),
  ...filesUnder(STUBS, '.kt'),
];
const missing = REAL_ENGINE.filter((f) => !fs.existsSync(abs(f)));
if (missing.length) {
  console.error(`❌ engine source moved: ${missing.join(', ')}`);
  console.error('   Update REAL_ENGINE in scripts/test-compose-ui-compile.js to the new path.');
  process.exit(1);
}

// --- the Compose AARs ---------------------------------------------------------------------------

const aars = filesUnder(CACHE, '.aar');
if (!aars.length) skip('no Compose AAR in the Gradle cache, so the UI tree was not compiled');

console.log(`Kotlin compiler: ${kotlin.version ? `kotlin-compiler-embeddable ${kotlin.version} from the Gradle cache (through java)` : kotlin.cmd}`);
console.log(`Compose plugin: ${pluginVersion}`);
console.log(`android.jar: ${androidJar}`);

const aarOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-ui-aars-'));
const composeJars = [];
aars.forEach((aar, i) => {
  const dir = path.join(aarOut, String(i));
  const unzip = spawnSync('unzip', ['-o', '-q', aar, 'classes.jar', '-d', dir], { encoding: 'utf8' });
  const jar = path.join(dir, 'classes.jar');
  if (unzip.status === 0 && fs.existsSync(jar)) composeJars.push(jar);
});
if (composeJars.length === 0) {
  fs.rmSync(aarOut, { recursive: true, force: true });
  skip('could not read classes.jar out of the cached AARs (is unzip installed?), so the UI tree was not compiled');
}

const classpath = [...stdlib, ...coroutines, ...orgJson, ...androidxAnnotation, androidJar, ...composeJars].join(path.delimiter);
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-ui-tree-'));
const compileArgs =
  kotlin.compilerCp.length > 0
    ? ['-cp', [...kotlin.compilerCp, ...classpath.split(path.delimiter)].join(path.delimiter), kotlin.main, '-Xplugin=' + composePlugin[0], '-no-stdlib', '-no-reflect', '-classpath', classpath, '-d', out, ...SOURCES]
    : ['-Xplugin=' + composePlugin[0], '-classpath', classpath, '-d', out, ...SOURCES];
const run = spawnSync(kotlin.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
const output = `${run.stdout || ''}${run.stderr || ''}`;
const errors = output.split('\n').filter((l) => l.includes('error:'));

if (run.status !== 0) {
  console.error(output.split('\n').filter((l) => /error:|warning: unreleased/.test(l)).slice(0, 40).join('\n'));
  console.error(`\n❌ ${errors.length} error(s) compiling the ${SOURCES.length} UI sources together`);
  console.error('   A duplicate declaration or a real API error is a code fix; an unresolved host member means HostStubs.kt needs the new signature.');
} else {
  console.log(`✅ ${SOURCES.length} sources compile together (${composeJars.length} Compose AARs extracted)`);
}

fs.rmSync(out, { recursive: true, force: true });
fs.rmSync(aarOut, { recursive: true, force: true });
process.exit(run.status === 0 ? 0 : 1);
