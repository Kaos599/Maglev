#!/usr/bin/env node
/**
 * Compiles the Compose Backup screen against the Compose 1.7.6 artifacts in the Gradle cache
 * and the Compose compiler plugin, with the kit, the settings shell and the navigation host
 * stubbed at their signatures: the screen is what is compiled here, not the whole UI layer.
 *
 * The real pure files are compiled with it (BackupCopy, BackupLogic, BackupHost,
 * BackupPrefsState, the kv store) and the real theme. The kit is stubbed because it does not
 * compile against Compose 1.7.6 today (pre-existing errors: `hint` and a mangled `role`
 * semantics setter, `Dp.dp`, `Dp + Int`); that is a kit finding, not this screen's.
 *
 * Skips (exit 0) when no Compose artifacts, compiler or android.jar exist: CI's Gradle build
 * compiles the same sources for real.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const UI = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui';
const CACHE = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches', 'modules-2', 'files-2.1');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

const skip = (why) => {
  console.log(`⏭️  SKIP: ${why}`);
  process.exit(0);
};

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

function filesUnder(dir, ext) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(p, ext));
    else if (entry.name.endsWith(ext) && !entry.name.includes('-sources') && !entry.name.includes('-javadoc')) out.push(p);
  }
  return out;
}

function versions(groupAndName) {
  const base = path.join(CACHE, groupAndName);
  if (!fs.existsSync(base)) return [];
  return fs
    .readdirSync(base)
    .filter((v) => filesUnder(path.join(base, v), '.jar').length > 0 || filesUnder(path.join(base, v), '.aar').length > 0)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

function moduleJars(groupAndName, version) {
  const all = versions(groupAndName);
  if (!all.length) return [];
  const pick = version && all.includes(version) ? version : all[all.length - 1];
  const base = path.join(CACHE, groupAndName, pick);
  return [...filesUnder(base, '.jar'), ...filesUnder(base, '.aar')];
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

// --- the compiler and the Compose plugin -------------------------------------------------------

const composePluginVersions = versions('org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable');
if (!composePluginVersions.length) skip('no Compose compiler plugin in the Gradle cache, so the Backup screen was not compiled');
const pluginVersion = composePluginVersions[composePluginVersions.length - 1];
const composePlugin = filesUnder(path.join(CACHE, 'org.jetbrains.kotlin/kotlin-compose-compiler-plugin-embeddable', pluginVersion), '.jar')[0];
const compilerJars = moduleJars('org.jetbrains.kotlin/kotlin-compiler-embeddable', pluginVersion);
if (!compilerJars.length) skip(`no Kotlin compiler ${pluginVersion} in the Gradle cache, so the Backup screen was not compiled`);
const compilerCp = [
  ...compilerJars,
  ...moduleJars('org.jetbrains.kotlin/kotlin-stdlib', pluginVersion),
  ...moduleJars('org.jetbrains.kotlin/kotlin-script-runtime', pluginVersion),
  ...moduleJars('org.jetbrains.kotlin/kotlin-reflect', pluginVersion),
  ...moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm'),
  ...moduleJars('org.jetbrains.intellij.deps/trove4j'),
  ...moduleJars('org.jetbrains/annotations'),
];
const stdlib = moduleJars('org.jetbrains.kotlin/kotlin-stdlib', pluginVersion);
const coroutines = moduleJars('org.jetbrains.kotlinx/kotlinx-coroutines-core-jvm');
const annotations = moduleJars('androidx.annotation/annotation-jvm').concat(moduleJars('androidx.annotation/annotation'));
const collections = moduleJars('androidx.collection/collection-jvm').concat(moduleJars('androidx.collection/collection'));
const androidJar = findAndroidJar();
if (!stdlib.length || !coroutines.length) skip('no kotlin-stdlib or coroutines jar in the Gradle cache, so the Backup screen was not compiled');
if (!androidJar) skip('no android.jar under $ANDROID_HOME/platforms, so the Backup screen was not compiled');
if (spawnSync('java', ['-version'], { encoding: 'utf8' }).error) skip('no java on PATH, so the Backup screen was not compiled');

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-backup-compile-'));
const composeJars = [];
for (const group of fs.readdirSync(CACHE).filter((g) => g.startsWith('androidx.compose.'))) {
  for (const aar of filesUnder(path.join(CACHE, group), '.aar')) {
    const jar = path.join(out, `${composeJars.length}-${path.basename(aar, '.aar')}.jar`);
    const unzip = spawnSync('unzip', ['-p', aar, 'classes.jar'], { maxBuffer: 64 * 1024 * 1024 });
    if (unzip.status === 0 && unzip.stdout.length) {
      fs.writeFileSync(jar, unzip.stdout);
      composeJars.push(jar);
    }
  }
}
if (!composeJars.length) skip('unzip or the Compose AARs are missing, so the Backup screen was not compiled');

// --- sources, with the kit and the shell stubbed at their signatures ----------------------------

const sources = [
  `${UI}/theme/MaglevColor.kt`,
  `${UI}/theme/MaglevTheme.kt`,
  `${UI}/screens/settings/backup/BackupCopy.kt`,
  `${UI}/screens/settings/backup/BackupLogic.kt`,
  `${UI}/screens/settings/backup/BackupHost.kt`,
  `${UI}/screens/settings/backup/BackupScreen.kt`,
  `${UI}/data/BackupPrefsState.kt`,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/kv/KvStore.kt',
].map((f) => path.join(ROOT, f));

const NAV_STUB = `package com.maglev.engine.platform.navigation

internal interface Router {
    fun push(href: Href): Boolean
    fun back(): Boolean
    fun setParams(params: Map<String, String?>): Boolean
}

internal interface ComposeNavigation : Router

internal sealed interface Href {
    data class Path(val path: String) : Href
    data class Named(val pathname: String, val params: Map<String, String> = emptyMap()) : Href
}
`;

const KIT_STUB = `package com.maglev.engine.ui.kit

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.TextUnit

@Composable
internal fun KitText(
    text: String,
    style: TextStyle,
    color: Color,
    modifier: Modifier = Modifier,
    fontSize: TextUnit = TextUnit.Unspecified,
    maxLines: Int = Int.MAX_VALUE,
    overflow: TextOverflow = TextOverflow.Clip,
    textAlign: TextAlign? = null,
    onTextLayout: ((TextLayoutResult) -> Unit)? = null,
) {}

internal enum class BannerTone { Info, Warning, Danger, Success, Neutral }

@Composable
internal fun Banner(
    title: String,
    modifier: Modifier = Modifier,
    tone: BannerTone = BannerTone.Info,
    body: String? = null,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    onDismiss: (() -> Unit)? = null,
    extraAction: (@Composable () -> Unit)? = null,
    actionBeside: Boolean = false,
    floating: Boolean = false,
    compact: Boolean = false,
    testID: String? = null,
) {}

internal enum class ButtonVariant { Primary, Secondary, Ghost, Danger, DangerFilled }

internal enum class ButtonSize { Md, Lg }

@Composable
internal fun Button(
    label: String,
    onPress: () -> Unit,
    modifier: Modifier = Modifier,
    variant: ButtonVariant = ButtonVariant.Primary,
    size: ButtonSize = ButtonSize.Md,
    icon: String? = null,
    loading: Boolean = false,
    disabled: Boolean = false,
    fullWidth: Boolean = false,
    stacked: Boolean = false,
    compact: Boolean = false,
    onLabelWrap: (() -> Unit)? = null,
    accessibilityLabel: String? = null,
    testID: String? = null,
) {}

internal enum class SubtitleTone { Danger }

internal enum class IconTone { Accent }

@Composable
internal fun ListRow(
    title: String,
    modifier: Modifier = Modifier,
    experimental: Boolean = false,
    subtitle: String? = null,
    subtitleTone: SubtitleTone? = null,
    icon: String? = null,
    iconTone: IconTone? = null,
    value: String? = null,
    accessory: (@Composable () -> Unit)? = null,
    onPress: (() -> Unit)? = null,
    destructive: Boolean = false,
    selected: Boolean? = null,
    disabled: Boolean = false,
    accessibilityLabel: String? = null,
    accessibilityHint: String? = null,
    testID: String? = null,
) {}

@Composable
internal fun Toggle(
    value: Boolean,
    onValueChange: (Boolean) -> Unit,
    accessibilityLabel: String,
    modifier: Modifier = Modifier,
    disabled: Boolean = false,
    silent: Boolean = false,
    testID: String? = null,
) {}
`;

const SHELL_STUB = `package com.maglev.engine.ui.screens.settings

import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

@Composable
internal fun SettingsPage(
    title: String,
    onBack: () -> Unit,
    content: @Composable ColumnScope.() -> Unit,
) {}

@Composable
internal fun SettingsCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {}

@Composable
internal fun FocusAnchor(
    anchorKey: String,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    content()
}

internal fun rowKey(title: String): String = "row:" + title.lowercase()
`;

for (const [name, text] of [
  ['navigation/HostStubs.kt', NAV_STUB],
  ['kit/KitStubs.kt', KIT_STUB],
  ['screens/settings/ShellStubs.kt', SHELL_STUB],
]) {
  const file = path.join(out, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  sources.push(file);
}

// The stubs are only honest while they name the real API.
const realKit = fs
  .readdirSync(path.join(ROOT, `${UI}/kit`))
  .filter((f) => f.endsWith('.kt'))
  .map((f) => read(`${UI}/kit/${f}`))
  .join('\n');
const realShell = read(`${UI}/screens/settings/SettingsPage.kt`) + read(`${UI}/screens/settings/SettingsFocus.kt`) + read(`${UI}/screens/settings/SettingsSearch.kt`);
check('every stubbed kit signature still exists in the kit', ['fun KitText(', 'fun Banner(', 'fun Button(', 'fun ListRow(', 'fun Toggle('].every((f) => realKit.includes(f)));
check('every stubbed shell signature still exists in the shell', ['fun SettingsPage(', 'fun SettingsCard(', 'fun FocusAnchor(', 'fun rowKey('].every((f) => realShell.includes(f)));
check('the screen is the one compiled', sources.some((s) => s.endsWith('BackupScreen.kt')));

const runtimeCp = [...stdlib, ...coroutines, ...annotations, ...collections, ...composeJars, androidJar].join(path.delimiter);
const args = [
  '-cp',
  [...compilerCp, runtimeCp].join(path.delimiter),
  'org.jetbrains.kotlin.cli.jvm.K2JVMCompiler',
  '-no-stdlib',
  '-no-reflect',
  `-Xplugin=${composePlugin}`,
  '-classpath',
  runtimeCp,
  '-d',
  path.join(out, 'classes'),
  ...sources,
];
console.log(`Kotlin ${pluginVersion} with the Compose compiler plugin, ${composeJars.length} Compose AARs, android.jar ${path.basename(path.dirname(androidJar))}`);
const compile = spawnSync('java', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const text = `${compile.stdout || ''}${compile.stderr || ''}`;
const errors = text.split('\n').filter((l) => /error:/.test(l));
if (compile.status !== 0) {
  console.error(text.split('\n').slice(0, 60).join('\n'));
  console.error(`\ncompose backup compile: FAILED (${errors.length} error(s))`);
  fs.rmSync(out, { recursive: true, force: true });
  process.exit(1);
}
console.log(text.split('\n').filter((l) => /warning:/.test(l)).slice(0, 10).join('\n'));
console.log(`\ncompose backup compile: ${sources.length} sources compiled, no errors`);
fs.rmSync(out, { recursive: true, force: true });
process.exit(failed === 0 ? 0 : 1);
