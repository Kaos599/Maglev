#!/usr/bin/env node
/**
 * Compiles the debrid detail composables (and the kit and theme they use) without Gradle.
 *
 * Uses the Kotlin compiler and the Compose compiler plugin from the Gradle cache, against
 * android.jar and the cached Compose 1.7.6 artifacts. The navigation entry point is stubbed at
 * its signature (ComposeNavigation, Href) because the screen only reads its own route id: this
 * check proves the Compose source compiles, not how it is wired.
 *
 * Skips (exit 0) when the compiler, the Compose plugin, Compose artifacts or android.jar are
 * missing: CI compiles it in the real Gradle build.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const THEME = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/theme';
const DEBRID = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/debrid';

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

/**
 * Android libraries ship as AARs: their classes.jar is extracted once into a shared temp folder
 * so kotlinc can read them from the classpath.
 */
function aarClasses(aar) {
    const dir = path.join(os.tmpdir(), 'maglev-aar-classes', path.basename(aar).replace(/\.aar$/, ''));
    const jar = path.join(dir, 'classes.jar');
    if (fs.existsSync(jar)) return jar;
    fs.mkdirSync(dir, { recursive: true });
    const unzip = spawnSync('unzip', ['-o', '-q', aar, 'classes.jar', '-d', dir], { encoding: 'utf8' });
    return unzip.status === 0 && fs.existsSync(jar) ? jar : null;
}

function jarsUnder(dir) {
    const out = [];
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...jarsUnder(p));
        else if (entry.name.endsWith('.jar') && !entry.name.endsWith('-sources.jar') && !entry.name.endsWith('-javadoc.jar')) out.push(p);
        else if (entry.name.endsWith('.aar')) {
            const jar = aarClasses(p);
            if (jar) out.push(jar);
        }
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

// Kotlin 2.2.10 matches the compose compiler plugin cached beside it.
function findCompiler() {
    const kotlinc = process.env.KOTLINC || 'kotlinc';
    const probe = spawnSync(kotlinc, ['-version'], { encoding: 'utf8' });
    if (!probe.error && probe.status === 0) return { cmd: kotlinc, compilerCp: [] };
    const all = versions('org.jetbrains.kotlin/kotlin-compiler-embeddable');
    if (!all.length) return null;
    const version = all.includes('2.2.10') ? '2.2.10' : all[all.length - 1];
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
if (!compiler) skip('no Kotlin compiler, so the debrid Compose compile did not run; Gradle compiles it in CI');
const composePlugin = moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable', compiler.version)[0] ?? moduleJars('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable')[0];
if (!composePlugin) skip('no Compose compiler plugin in the Gradle cache, so the debrid Compose compile did not run');
const androidJar = findAndroidJar();
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the debrid Compose compile did not run');

// Every androidx artifact the cached build has, at its newest version, plus coroutines.
const groups = fs
    .readdirSync(CACHE)
    .filter((g) => g.startsWith('androidx.') || g === 'org.jetbrains.kotlinx')
    .sort();
const cpJars = [];
for (const group of groups) {
    for (const name of fs.readdirSync(path.join(CACHE, group))) {
        const all = versions(`${group}/${name}`);
        if (!all.length) continue;
        // Compose itself is pinned to 1.7.6 (the version the port targets); other artifacts take their newest.
        const pick = all.includes('1.7.6') ? '1.7.6' : all[all.length - 1];
        cpJars.push(...moduleJars(`${group}/${name}`, pick));
    }
}
const composeCore = versions('androidx.compose.foundation/foundation-android');
if (!composeCore.includes('1.7.6')) skip(`Compose 1.7.6 artifacts are not cached (${composeCore.join(', ') || 'none'}), so the debrid Compose compile did not run`);
console.log('Compose: foundation-android 1.7.6 from the Gradle cache');

const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', compiler.version);
const runtimeCp = [...cpJars, ...stdlib, androidJar].join(path.delimiter);

// The screen reads its own route id; navigation is stubbed at its signature.
const STUB = `
package com.maglev.engine.platform.navigation

internal sealed interface Href {
    data class Path(val path: String) : Href
}

internal interface ComposeNavigation {
    fun canGoBack(): Boolean
    fun back(): Boolean
    fun replace(href: Href): Boolean
}
`;

const SOURCES = [
    ...fs.readdirSync(path.join(ROOT, KIT)).filter((f) => f.endsWith('.kt')).map((f) => `${KIT}/${f}`),
    ...fs.readdirSync(path.join(ROOT, THEME)).filter((f) => f.endsWith('.kt')).map((f) => `${THEME}/${f}`),
    'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data/TransfersState.kt',
    `${DEBRID}/DebridCopy.kt`,
    `${DEBRID}/DebridFormat.kt`,
    `${DEBRID}/DebridFileTree.kt`,
    `${DEBRID}/DebridModel.kt`,
    `${DEBRID}/DebridDetailLogic.kt`,
    `${DEBRID}/DebridDetailHost.kt`,
    `${DEBRID}/DebridFileList.kt`,
    `${DEBRID}/DebridDetailScreen.kt`,
];
for (const source of SOURCES) check(`${path.basename(source)} exists`, fs.existsSync(path.join(ROOT, source)));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-debrid-compose-'));
const stubPath = path.join(tmp, 'NavigationStub.kt');
fs.writeFileSync(stubPath, STUB);
const out = path.join(tmp, 'classes');
fs.mkdirSync(out);

const args =
    compiler.compilerCp.length > 0
        ? ['-cp', [...compiler.compilerCp, ...cpJars, ...stdlib, androidJar].join(path.delimiter), compiler.main, '-no-stdlib', '-no-reflect', '-classpath', runtimeCp, '-Xplugin=' + composePlugin, '-d', out, stubPath, ...SOURCES.map((f) => path.join(ROOT, f))]
        : ['-classpath', runtimeCp, '-Xplugin=' + composePlugin, '-d', out, stubPath, ...SOURCES.map((f) => path.join(ROOT, f))];
const compile = spawnSync(compiler.cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (compile.status !== 0) {
    failed++;
    const lines = `${compile.stdout || ''}${compile.stderr || ''}`.split('\n').filter((l) => /error:|warning: .*unresolved/.test(l));
    console.error(lines.slice(0, 40).join('\n'));
}
check(`${SOURCES.length} Compose sources compile against Compose 1.7.6 and the compiler plugin`, compile.status === 0);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed === 0 ? '\ncompose debrid UI: compiles' : `\ncompose debrid UI: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
