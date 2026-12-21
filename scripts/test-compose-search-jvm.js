#!/usr/bin/env node
/**
 * Runs the pure Search suite with JUnit, without Gradle and without a device.
 *
 * Compiles the result pipeline, the size range, the saved prefs parse and their JUnit files
 * with a Kotlin compiler (from the Gradle cache when kotlinc is not installed), against
 * android.jar from the local SDK, and runs each test class through JUnit. The same classes run
 * in CI as part of `:maglev-engine:testDebugUnitTest`; this is the same evidence, sooner.
 *
 * Skips (exit 0) when no compiler, JUnit or android.jar exists: CI still runs the suite.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/search';
const SCREEN_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/search';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const DATA_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// The pure search layer: no androidx.compose import. SearchScreen and its parts are Compose and
// stay out; they are source-checked by scripts/test-compose-search.js.
const PURE = [
    `${SCREEN}/SearchModels.kt`,
    `${SCREEN}/SearchProviders.kt`,
    `${SCREEN}/SearchCopy.kt`,
    `${SCREEN}/SearchLogic.kt`,
    `${SCREEN}/SearchSizeRange.kt`,
    `${DATA}/SearchPrefsState.kt`,
    `${DATA}/SearchStore.kt`,
    `${DATA}/SearchSession.kt`,
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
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
if (!compiler) skip('no Kotlin compiler (kotlinc, $KOTLINC or a Gradle cache), so the search JVM suite did not run; Gradle runs it as :maglev-engine:testDebugUnitTest');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const junit = moduleJars('junit/junit');
const hamcrest = moduleJars('org.hamcrest/hamcrest-core');
if (!stdlib.length || !junit.length || !hamcrest.length) skip('no kotlin-stdlib, JUnit 4 or hamcrest-core jar in the Gradle cache, so the search JVM suite did not run');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the search JVM suite did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the search JVM suite did not run');
// android.jar's org.json is a stub that throws; the Gradle cache has the real one the app uses.
const orgJson = moduleJars('org.json/json');
// StateFlow holders compile and link against the coroutines jar the app already builds with.
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');

const runtimeCp = [...stdlib, ...junit, ...hamcrest, ...orgJson, ...coroutines, androidJar].join(path.delimiter);

// --- the suite ----------------------------------------------------------------------------------

console.log(`Kotlin compiler: ${compiler.version ? `kotlin-compiler-embeddable ${compiler.version} from the Gradle cache (through java)` : compiler.cmd}`);
console.log(`JUnit: ${junit.map((j) => path.basename(j)).join(', ')}`);
console.log(`android.jar: ${androidJar}`);

for (const file of PURE) check(`${path.basename(file)} is part of the pure suite`, fs.existsSync(path.join(ROOT, file)));
const impure = fs
    .readdirSync(path.join(ROOT, SCREEN), { recursive: true })
    .filter((f) => String(f).endsWith('.kt'))
    .map(String)
    .filter((f) => read(`${SCREEN}/${f}`).includes('androidx.compose'));
check(`Compose files are excluded (${impure.join(', ')})`, impure.length > 0);

// The test files this suite owns; the other JUnit classes in the tree belong to their own suites.
const TEST_FILES = [
    `${SCREEN_TEST}/SearchLogicTest.kt`,
    `${SCREEN_TEST}/SearchSizeRangeTest.kt`,
    `${DATA_TEST}/SearchPrefsStateTest.kt`,
    `${DATA_TEST}/SearchSessionTest.kt`,
];
const testFiles = TEST_FILES.filter((f) => fs.existsSync(path.join(ROOT, f)) && /@Test\b/.test(read(f)));
const classes = testFiles.map((f) => {
    const src = read(f);
    const pkg = /^package\s+([\w.]+)/m.exec(src)?.[1] ?? '';
    const m = /^\s*(?:internal\s+)?class\s+(\w+)/m.exec(src);
    return m ? `${pkg}.${m[1]}` : null;
});
check(`every JUnit file names a class (${testFiles.length} files)`, classes.every(Boolean), testFiles.filter((_, i) => !classes[i]).join(', '));
check('the suite covers the pipeline, the size range, the saved prefs and the request state', ['SearchLogicTest', 'SearchSizeRangeTest', 'SearchPrefsStateTest', 'SearchSessionTest'].every((c) => classes.some((fqn) => fqn?.endsWith(`.${c}`))));

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-search-jvm-'));
const sources = [...PURE.map((f) => path.join(ROOT, f)), ...testFiles.map((f) => path.join(ROOT, f))];
const compileArgs =
    compiler.compilerCp.length > 0
        ? ['-cp', [...compiler.compilerCp, ...runtimeCp.split(path.delimiter)].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-d', out, ...sources]
        : ['-classpath', runtimeCp, '-d', out, ...sources];
const compile = spawnSync(compiler.cmd, compileArgs, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (compile.status !== 0) {
    console.error((compile.stdout || '') + (compile.stderr || ''));
    failed++;
    console.error('  FAIL the pure search sources and their JUnit files compile');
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

fs.rmSync(out, { recursive: true, force: true });

// --- the Compose sources, when the cached Compose artifacts are there --------------------------
// The kit, the theme, the Search screen and the little data layer it reads are compiled with the
// Compose compiler plugin against the AARs in the Gradle cache. Compose is not installed
// everywhere, so an absent artifact skips this phase instead of failing it; when it runs, a
// broken composable is a compile error, not a bracket count.
const UI = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui';
const NAV = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation';
const ktIn = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.kt')).sort().map((f) => `${dir}/${f}`);
const UI_SOURCES = [
    ...ktIn(`${UI}/kit`),
    ...ktIn(`${UI}/theme`),
    ...ktIn(`${SCREEN}`),
    `${UI}/navigation/RouteContext.kt`,
    `${DATA}/SearchPrefsState.kt`,
    `${DATA}/SearchStore.kt`,
    `${DATA}/SearchSession.kt`,
    `${NAV}/Router.kt`,
    `${NAV}/RouteRegistry.kt`,
    `${NAV}/RouteMatcher.kt`,
    `${NAV}/DeepLink.kt`,
    `${NAV}/Tabs.kt`,
    `${NAV}/Href.kt`,
    `${NAV}/NavigationState.kt`,
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/util/Json.kt',
];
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
const composePlugin = moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable');
const aars = filesUnder(CACHE, '.aar');
console.log('\nCompose sources: compiled against the cached Compose artifacts');
if (!composePlugin.length || !aars.length) {
    console.log('  ⏭️  SKIP: no Compose compiler plugin or Compose AAR in the Gradle cache, so the Compose sources were not compiled');
} else {
    const pluginVersion = path.basename(path.dirname(path.dirname(composePlugin[0])));
    const composeCompilerCp = compilerCpFor(pluginVersion);
    if (!composeCompilerCp.length) {
        console.log(`  ⏭️  SKIP: no Kotlin compiler ${pluginVersion} to match the Compose plugin`);
    } else {
        const aarOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-compose-aars-'));
        const composeJars = [];
        aars.forEach((aar, i) => {
            const dir = path.join(aarOut, String(i));
            const unzip = spawnSync('unzip', ['-o', '-q', aar, 'classes.jar', '-d', dir], { encoding: 'utf8' });
            const jar = path.join(dir, 'classes.jar');
            if (unzip.status === 0 && fs.existsSync(jar)) composeJars.push(jar);
        });
        if (composeJars.length === 0) {
            console.log('  ⏭️  SKIP: could not read classes.jar out of the cached AARs (is unzip installed?), so the Compose sources were not compiled');
        } else {
            const composeCp = `${runtimeCp}${path.delimiter}${composeJars.join(path.delimiter)}`;
            const composeOut = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-search-compose-'));
            const args = [
                '-cp',
                [...composeCompilerCp, ...composeCp.split(path.delimiter)].join(path.delimiter),
                'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
                `-Xplugin=${composePlugin[0]}`,
                '-no-stdlib',
                '-no-reflect',
                '-classpath',
                composeCp,
                '-d',
                composeOut,
                ...UI_SOURCES.map((f) => path.join(ROOT, f)),
            ];
            const run = spawnSync('java', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
            const errors = `${run.stdout || ''}${run.stderr || ''}`.split('\n').filter((l) => l.includes('error:'));
            check(`the ${UI_SOURCES.length} Compose sources compile (Compose plugin ${pluginVersion}, ${composeJars.length} cached AARs)`, run.status === 0, errors.slice(0, 6).join(' | '));
            fs.rmSync(composeOut, { recursive: true, force: true });
        }
        fs.rmSync(aarOut, { recursive: true, force: true });
    }
}

console.log(failed === 0 ? `\ncompose search JVM: ${total} tests passed` : `\ncompose search JVM: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
