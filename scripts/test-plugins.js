const assert = require('assert');
const { applySizeProperties, applyKeepRules, applySlimPython } = require('../plugins/withSizeReduction');

const props = applySizeProperties([
  { type: 'property', key: 'expo.useLegacyPackaging', value: 'false' },
  { type: 'property', key: 'newArchEnabled', value: 'true' },
]);
const get = (k) => props.filter((p) => p.key === k);
assert.strictEqual(get('expo.useLegacyPackaging').length, 1);
assert.strictEqual(get('expo.useLegacyPackaging')[0].value, 'true');
assert.strictEqual(get('android.enableMinifyInReleaseBuilds')[0].value, 'true');
assert.strictEqual(get('android.enableShrinkResourcesInReleaseBuilds')[0].value, 'true');
assert(get('newArchEnabled').length === 1, 'unrelated props kept');
assert.deepStrictEqual(applySizeProperties(props), props, 'props not idempotent');

const rules = applyKeepRules('# existing\n-keep class a.B');
assert(rules.includes('-keep class com.maglev.engine.** { *; }'));
assert(rules.includes('native <methods>'));
assert(rules.startsWith('# existing\n'));
assert.strictEqual(applyKeepRules(rules), rules, 'rules not idempotent');
assert(applyKeepRules('').includes('com.maglev.engine'));
// The Python runtime slimming hook goes into app/build.gradle once, points at the script, and stops the build loudly.
{
  const gradle = applySlimPython('android {\n}\n', '/repo/scripts/slim-python-runtime.py');
  assert(gradle.includes('/repo/scripts/slim-python-runtime.py') && gradle.includes("'rewrite'"), 'slim hook runs the script');
  assert(gradle.includes('merge(Debug|Release)NativeLibs') && gradle.includes('throw new GradleException'), 'slim hook fails loudly');
  assert.strictEqual(applySlimPython(gradle, '/other.py'), gradle, 'slim hook not idempotent');
}
// --- backup rules (exclude session/ from Auto Backup) ---
{
  const { fullBackupXml, dataExtractionXml, applyBackupAttributes } = require('../plugins/withBackupRules');
  const full = fullBackupXml();
  assert(full.includes('<exclude domain="file" path="session/"/>'), 'full backup excludes session/');
  assert(full.includes('domain="external" path="Download/"'), 'full backup excludes staging/downloads');
  const ext = dataExtractionXml();
  const cloud = /<cloud-backup>([\s\S]*?)<\/cloud-backup>/.exec(ext)[1];
  const transfer = /<device-transfer>([\s\S]*?)<\/device-transfer>/.exec(ext)[1];
  for (const part of [cloud, transfer]) assert(part.includes('path="session/"'), 'data extraction excludes session/ in both sections');
  const app = applyBackupAttributes({ $: { 'android:allowBackup': 'true' } });
  assert.strictEqual(app.$['android:fullBackupContent'], '@xml/maglev_backup_rules');
  assert.strictEqual(app.$['android:dataExtractionRules'], '@xml/maglev_data_extraction_rules');
  assert.strictEqual(app.$['android:allowBackup'], 'true', 'unrelated attributes kept');
  assert.deepStrictEqual(applyBackupAttributes(app), app, 'attributes not idempotent');
}

// --- share intents (ACTION_SEND / SEND_MULTIPLE) ---
{
  const { applyMainActivity, KOTLIN } = require('../plugins/withShareIntents');
  const tpl =
    'package com.maglev\n\nimport android.os.Bundle\n\nclass MainActivity : ReactActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    setTheme(R.style.AppTheme);\n    super.onCreate(null)\n  }\n}\n';
  const out = applyMainActivity(tpl);
  assert(out.includes('import android.content.Intent'));
  assert(out.includes('override fun onNewIntent(intent: Intent) {\n    MaglevShareIntent.rewrite(intent)\n    super.onNewIntent(intent)'));
  assert(/onCreate\(savedInstanceState: Bundle\?\) \{\n    MaglevShareIntent\.rewrite\(intent\)\n    setTheme/.test(out), 'rewrite runs before super.onCreate');
  assert.strictEqual(applyMainActivity(out), out, 'MainActivity patch not idempotent');
  assert.throws(() => applyMainActivity('class X'), /onCreate not found/);
  assert(KOTLIN.includes('ACTION_SEND_MULTIPLE') && KOTLIN.includes('magnet:'));
  const fs = require('fs');
  const path = require('path');
  const manifest = fs.readFileSync(path.join(__dirname, '..', 'modules/maglev-engine/android/src/main/AndroidManifest.xml'), 'utf8');
  assert(manifest.includes('android.intent.action.SEND') && manifest.includes('text/plain'), 'SEND text/plain filter');
  assert(manifest.includes('android.intent.action.SEND_MULTIPLE'), 'SEND_MULTIPLE filter');
  assert(manifest.includes('android:fullBackupContent="@xml/maglev_backup_rules"') && manifest.includes('com.maglev.engine.share.QuickShareActivity'));
}
// --- cleartext for the home network (custom assistant provider) ---
{
  const { networkSecurityXml, applyNetworkSecurityConfig } = require('../plugins/withCleartextLan');
  const xml = networkSecurityXml();
  assert(xml.includes('<base-config cleartextTrafficPermitted="true">'), 'base config permits cleartext');
  assert(xml.includes('<certificates src="system"/>'), 'system trust anchors');
  assert(!xml.includes('src="user"'), 'no user CAs');
  assert(xml.includes('src="@raw/isrg_root_x1"') && require('fs').existsSync(require('path').join(__dirname, '..', 'modules/maglev-engine/android/src/main/res/raw/isrg_root_x1.crt')), 'the root Android 7.0 lacks');
  const node = { $: { 'android:allowBackup': 'true', 'android:usesCleartextTraffic': 'false' } };
  assert.strictEqual(applyNetworkSecurityConfig(node), true);
  assert.strictEqual(node.$['android:networkSecurityConfig'], '@xml/maglev_network_security_config');
  assert.strictEqual(node.$['android:allowBackup'], 'true', 'unrelated attributes kept');
  assert.strictEqual(applyNetworkSecurityConfig(node), true, 'idempotent');
  const other = { $: { 'android:networkSecurityConfig': '@xml/other' } };
  assert.strictEqual(applyNetworkSecurityConfig(other), false, 'existing config is kept');
  assert.strictEqual(other.$['android:networkSecurityConfig'], '@xml/other');
  const fs = require('fs');
  const path = require('path');
  const manifest = fs.readFileSync(path.join(__dirname, '..', 'modules/maglev-engine/android/src/main/AndroidManifest.xml'), 'utf8');
  assert(manifest.includes('android:networkSecurityConfig="@xml/maglev_network_security_config"'), 'the manifest uses the network security config');
  assert(fs.existsSync(path.join(__dirname, '..', 'android/app/src/main/res/xml/maglev_network_security_config.xml')), 'the config is committed');
}
// --- release signing (env-driven, debug fallback) ---
{
  const { applyReleaseSigning, MARKER } = require('../plugins/withReleaseSigning');
  const fixture = 'apply plugin: "com.android.application"\n\nandroid {\n    signingConfigs {\n        debug {\n            storeFile file(\'debug.keystore\')\n        }\n    }\n    buildTypes {\n        release {\n            signingConfig signingConfigs.debug\n        }\n    }\n}\n';
  const out = applyReleaseSigning(fixture);
  assert(out.startsWith(fixture), 'template kept untouched (debug signing stays the fallback)');
  for (const v of ['MAGLEV_KEYSTORE_PATH', 'MAGLEV_KEYSTORE_PASSWORD', 'MAGLEV_KEY_ALIAS', 'MAGLEV_KEY_PASSWORD']) {
    assert(out.includes(`System.getenv("${v}")`), `reads ${v}`);
  }
  assert(/if \(maglevKeystorePath && new File\(maglevKeystorePath\)\.exists\(\)\)/.test(out), 'only signs when the keystore file exists');
  assert(out.includes('signingConfig signingConfigs.release'), 'release build type uses the release config');
  assert(out.includes('enableV1Signing = false') && out.includes('enableV2Signing = true') && out.includes('enableV3Signing = true'), 'v2+v3 on, v1 off');
  assert(!/storePassword\s+["'][^"']+["']/.test(out), 'no literal passwords');
  assert.strictEqual(out.split(MARKER).length - 1, 1, 'single marker');
  assert.strictEqual(applyReleaseSigning(out), out, 'release signing not idempotent');
  assert.throws(() => applyReleaseSigning('dependencies {}'), /android \{/);
  const gradle = require('fs').readFileSync(require('path').join(__dirname, '..', 'android/app/build.gradle'), 'utf8');
  assert(gradle.includes('MAGLEV_KEYSTORE_PATH') && gradle.includes('enableV1Signing = false') && gradle.includes('enableV2Signing = true') && gradle.includes('enableV3Signing = true'), 'the committed Gradle has the release signing');
}
// --- no CommonJS .js file inside a "type": "module" package ---
// React Native's CLI require()s react-native.config.js. In a "type": "module" package that
// file loads as ESM, module.exports is ignored, and the native module is not autolinked.
// A config that must stay CommonJS is .cjs (the CLI looks for react-native.config.cjs too).
{
  const fs = require('fs');
  const path = require('path');
  const root = path.join(__dirname, '..');
  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
      if (e.name === 'node_modules' || e.name === '.git') return [];
      const p = path.join(dir, e.name);
      return e.isDirectory() ? walk(p) : [p];
    });
  const esmPackages = walk(root).filter((f) => path.basename(f) === 'package.json' && JSON.parse(fs.readFileSync(f, 'utf8')).type === 'module');
  for (const pkg of esmPackages) {
    for (const f of walk(path.dirname(pkg)).filter((f) => f.endsWith('.js'))) {
      const src = fs.readFileSync(f, 'utf8');
      assert(!/\bmodule\.exports\b|\bexports\.[A-Za-z_$]|\brequire\s*\(/.test(src), `${path.relative(root, f)} is CommonJS inside a "type": "module" package: rename it to .cjs`);
    }
  }
}
console.log('test-plugins: all assertions passed');
