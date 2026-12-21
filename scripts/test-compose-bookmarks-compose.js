#!/usr/bin/env node
/**
 * Compiles the Bookmarks screen's composables with the Kotlin compiler and the Compose
 * compiler plugin, without Gradle: Compose artifacts are not installed in every environment, so
 * this is the check that the Compose code is real Kotlin that the 1.7.6 APIs accept, not only a
 * source-level contract.
 *
 * The compiler and the Compose plugin both come from the Gradle cache, the plugin's own Kotlin
 * version is the compiler's, and the androidx AARs are unzipped for their classes.jar. Skips
 * (exit 0) when any of that is missing: the parity check and the JVM suite still run.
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
    .filter((v) => filesUnder(path.join(base, v)).some((f) => /\.(jar|aar)$/.test(f) && !/-sources\.|-javadoc\./.test(f)))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

function artifacts(groupAndName) {
  const all = versions(groupAndName);
  if (!all.length) return [];
  return filesUnder(path.join(CACHE, groupAndName, all[all.length - 1])).filter((f) => /\.(jar|aar)$/.test(f) && !/-sources\.|-javadoc\./.test(f));
}

/** The Kotlin compiler matching [version] (the Compose plugin's), through java when kotlinc is not installed. */
function findCompiler(version) {
  const compilerVersions = versions('org.jetbrains.kotlin/kotlin-compiler-embeddable');
  if (!compilerVersions.includes(version)) return null;
  const jars = [
    ...artifactsOf('org.jetbrains.kotlin/kotlin-compiler-embeddable', version),
    ...artifactsOf('org.jetbrains.kotlin/kotlin-stdlib', version),
    ...artifactsOf('org.jetbrains.kotlin/kotlin-script-runtime', version),
    ...artifactsOf('org.jetbrains.kotlin/kotlin-reflect', version),
    ...artifacts('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
    ...artifacts('org.jetbrains.intellij.deps/trove4j'),
    ...artifacts('org.jetbrains/annotations'),
  ];
  return { cmd: 'java', compilerCp: jars, main: 'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler' };
}

function artifactsOf(groupAndName, version) {
  const base = path.join(CACHE, groupAndName, version);
  return fs.existsSync(base)
    ? filesUnder(base).filter((f) => /\.jar$/.test(f) && !/-sources\.|-javadoc\./.test(f))
    : [];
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

// --- what to compile ----------------------------------------------------------------------------

const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const THEME = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/theme';
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/browser/bookmarks';
const NAV = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation';

const kotlinFiles = (dir) =>
  fs
    .readdirSync(path.join(ROOT, dir))
    .filter((f) => f.endsWith('.kt'))
    .sort()
    .map((f) => `${dir}/${f}`);

const SOURCES = [
  ...kotlinFiles(KIT),
  ...kotlinFiles(THEME),
  ...kotlinFiles(SCREEN),
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/Bookmarks.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/BookmarksList.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/BookmarkFile.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/BookmarksStore.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/TabPrefsState.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
  `${NAV}/Href.kt`,
  `${NAV}/Router.kt`,
  `${NAV}/NavigationState.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/ZipEntryText.kt',
];

// --- the artifacts ------------------------------------------------------------------------------

const pluginVersions = versions('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable');
if (!pluginVersions.length) skip('no Compose compiler plugin in the Gradle cache, so the composables were not compiled');
const pluginVersion = pluginVersions[pluginVersions.length - 1];
const plugin = artifacts('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable').find((f) => f.endsWith('.jar'));
if (!plugin) skip('no Compose compiler plugin jar in the Gradle cache, so the composables were not compiled');

const compiler = findCompiler(pluginVersion);
if (!compiler) skip(`no Kotlin compiler ${pluginVersion} in the Gradle cache to match the Compose plugin, so the composables were not compiled`);

const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the composables were not compiled');

const GROUPS = [
  'androidx.compose.runtime',
  'androidx.compose.ui',
  'androidx.compose.foundation',
  'androidx.compose.animation',
  'androidx.activity',
  'androidx.annotation',
  'androidx.collection',
  'androidx.lifecycle',
  'androidx.savedstate',
  'org.jetbrains.kotlinx',
];

const jarAndAar = GROUPS.flatMap((g) => {
  const base = path.join(CACHE, g);
  if (!fs.existsSync(base)) return [];
  return fs.readdirSync(base).sort().flatMap((name) => artifacts(`${g}/${name}`));
});
const composeAars = jarAndAar.filter((f) => f.endsWith('.aar'));
if (composeAars.length === 0) skip('no androidx AARs in the Gradle cache, so the composables were not compiled');
if (spawnSync('unzip', ['-v'], { encoding: 'utf8' }).error) skip('no unzip to open the androidx AARs, so the composables were not compiled');

// --- extracting the AARs and compiling -----------------------------------------------------------

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-bookmarks-compose-'));
const classes = path.join(out, 'classes');
fs.mkdirSync(classes);

const aarJars = [];
composeAars.forEach((aar, i) => {
  const dir = path.join(out, `aar-${i}`);
  fs.mkdirSync(dir);
  const unzip = spawnSync('unzip', ['-o', aar, 'classes.jar', '-d', dir], { encoding: 'utf8' });
  if (unzip.status === 0) aarJars.push(path.join(dir, 'classes.jar'));
});
check(`the androidx AARs gave their classes.jar (${aarJars.length} of ${composeAars.length})`, aarJars.length > 0);

const plainJars = jarAndAar.filter((f) => f.endsWith('.jar'));
const stdlib = artifactsOf('org.jetbrains.kotlin/kotlin-stdlib', pluginVersion);
const runtimeCp = [...aarJars, ...plainJars, ...stdlib, androidJar].join(path.delimiter);

console.log(`Kotlin compiler: ${pluginVersion} (the Compose plugin's version) from the Gradle cache`);
console.log(`Compose compiler plugin: ${path.basename(plugin)}`);
console.log(`android.jar: ${androidJar}`);

const sources = SOURCES.map((f) => path.join(ROOT, f));
for (const file of SOURCES) check(`${path.basename(file)} is part of the compile set`, fs.existsSync(file));
const compileArgs = [
  '-cp',
  [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter),
  compiler.main,
  '-no-stdlib',
  '-no-reflect',
  '-classpath',
  runtimeCp,
  `-Xplugin=${plugin}`,
  '-d',
  classes,
  ...sources,
];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (compile.status !== 0) {
  const lines = `${compile.stdout || ''}${compile.stderr || ''}`.split('\n').slice(0, 40);
  console.error(lines.join('\n'));
  failed++;
  console.error('  FAIL the Bookmarks composables compile against Compose 1.7.6');
} else {
  check(`${sources.length} sources compile with the Compose compiler plugin`, true);
  const screenClass = path.join(classes, 'com/maglev/engine/ui/screens/browser/bookmarks/BookmarksScreenKt.class');
  check('BookmarksScreenKt.class was produced', fs.existsSync(screenClass));
}

fs.rmSync(out, { recursive: true, force: true });
console.log(failed === 0 ? '\ncompose bookmarks screen: compiled' : `\ncompose bookmarks screen: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
