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
  const read = (file) => require('fs').readFileSync(require('path').join(__dirname, '..', file), 'utf8');
  assert(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/StorageManager.kt')
    .includes('File(context.filesDir, "session")'), 'Android roots the engine session under filesDir');
  assert(read('native/maglev-core/src/engine.rs').includes('DebridJobs::load(\n            &session_dir,'),
    'Rust loads Debrid jobs under the engine session');
  assert(read('native/maglev-core/src/debrid/jobs.rs').includes('self.dir.join("debrid-sources")'),
    'local Debrid-Link torrent source spool remains under that session');
  for (const part of [cloud, transfer]) assert(part.includes('path="session/"'), 'data extraction excludes session/ in both sections');
  for (const [rules, part] of Object.entries({ full, cloud, transfer })) {
    const fileExcludes = [...part.matchAll(/<exclude domain="file" path="([^"]+)"\/>/g)].map((match) => match[1]);
    assert(fileExcludes.some((excluded) => 'session/debrid-sources/'.startsWith(excluded)),
      `${rules} backup excludes the session's Debrid-Link torrent source spool`);
    assert(part.includes('<exclude domain="sharedpref" path="SecureStore.xml"/>'), 'keep SecureStore on this device');
    assert(part.includes('<exclude domain="sharedpref" path="maglev_held_links.xml"/>'), 'links that wait for the access stay on this device');
    assert(part.includes('<exclude domain="sharedpref" path="maglev_share_handoff.xml"/>'), `${rules} backup excludes pending shares`);
    assert(part.includes('<exclude domain="file" path="link-share/"/>'), `${rules} backup excludes combined link lists`);
  }
  // The preference files of the site icons name sites the user opened, so no rule set may let them into a backup. The
  // names come from the Kotlin that writes the files, so a rename there fails here.
  const icons = require('fs').readFileSync(
    require('path').join(__dirname, '..', 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/SiteIcons.kt'), 'utf8');
  for (const name of ['PREFS', 'TONES']) {
    const file = new RegExp(`const val ${name} = "([^"]+)"`).exec(icons)?.[1];
    assert(file, `SiteIcons.kt names its ${name} file`);
    for (const [rules, part] of Object.entries({ full, cloud, transfer })) {
      assert(part.includes(`<exclude domain="sharedpref" path="${file}.xml"/>`), `${rules} backup excludes ${file}.xml`);
    }
  }
  const app = applyBackupAttributes({ $: { 'android:allowBackup': 'true' } });
  assert.strictEqual(app.$['android:fullBackupContent'], '@xml/maglev_backup_rules');
  assert.strictEqual(app.$['android:dataExtractionRules'], '@xml/maglev_data_extraction_rules');
  assert.strictEqual(app.$['android:allowBackup'], 'true', 'unrelated attributes kept');
  assert.deepStrictEqual(applyBackupAttributes(app), app, 'attributes not idempotent');
}

// --- GWP-ASan off (its stack walker crashes on Hermes's compiler stack) ---
let gwpAsanCheck; // runs the real manifest step, which is async, so the last line waits for it
{
  const withBackupRules = require('../plugins/withBackupRules');
  const run = async (attrs) => {
    const config = withBackupRules({ name: 'x', slug: 'x' });
    const modResults = { manifest: { application: [{ $: attrs }] } };
    const out = await config.mods.android.manifest({ ...config, modRequest: {}, modResults });
    return out.modResults.manifest.application[0].$;
  };
  gwpAsanCheck = (async () => {
    for (const attrs of [{ 'android:label': 'Maglev' }, { 'android:label': 'Maglev', 'android:gwpAsanMode': 'default' }]) {
      const $ = await run(attrs);
      assert.strictEqual($['android:gwpAsanMode'], 'never', 'the generated manifest turns GWP-ASan off');
      assert.strictEqual($['android:label'], 'Maglev', 'unrelated attributes kept');
      assert.strictEqual($['android:fullBackupContent'], '@xml/maglev_backup_rules', 'backup rules still applied');
    }
  })();
}

// --- language changes ---
{
  const { applyLanguageChanges, trackLanguageInputs } = require('../plugins/withLanguageChanges');
  const inputs = trackLanguageInputs('android {}');
  assert.strictEqual(trackLanguageInputs(inputs), inputs);
  assert.match(inputs, /release-languages/);
  assert.match(inputs, /locales/);
  const main = { $: { 'android:name': '.MainActivity', 'android:configChanges': 'keyboard|orientation|uiMode' } };
  const appManifest = { manifest: { application: [{ activity: [main] }] } };
  applyLanguageChanges(applyLanguageChanges(appManifest));
  assert.strictEqual(appManifest.manifest.application[0].$?.['android:localeConfig'], '@xml/maglev_locales');
  assert.strictEqual(main.$['android:configChanges'], 'keyboard|orientation|uiMode|locale|layoutDirection', 'a language change must not rebuild the main screen');
  assert.throws(() => applyLanguageChanges({ manifest: { application: [{}] } }), /MainActivity not found/);
  assert.ok(require('../app.json').expo.plugins.includes('./plugins/withLanguageChanges.js'));
}

// --- share intents (ACTION_SEND / SEND_MULTIPLE) ---
{
  const { applyMainActivity, KOTLIN } = require('../plugins/withShareIntents');
  const tpl =
    'package com.maglev\n\nimport android.os.Bundle\n\nclass MainActivity : ReactActivity() {\n  override fun onCreate(savedInstanceState: Bundle?) {\n    setTheme(R.style.AppTheme);\n    super.onCreate(null)\n  }\n}\n';
  const out = applyMainActivity(tpl);
  assert(out.includes('import android.content.Intent'));
  // React Native and Expo drop an intent that reaches an activity before it was ever in front, so its link goes to the
  // one-shot store. One that arrives later goes on as usual.
  assert(out.includes('override fun onNewIntent(intent: Intent) {\n    MaglevShareIntent.rewrite(intent)\n    if (!shown && MaglevShareIntent.keepEarly(this, intent)) return\n    super.onNewIntent(intent)'));
  assert(/override fun onResume\(\) \{\s*super\.onResume\(\)\s*shown = true/.test(out), 'an activity in front no longer counts as new');
  // A restored task receives the new intent before React listens. Updates must replace the old
  // launch link before the held-share queue is consulted, even if that queue already has a download.
  const update = KOTLIN.match(/val UPDATE_NOTICE = Regex\("([^"]+)"\)/);
  assert(update, 'the timestamped update route has a distinct early-intent path');
  const matchesUpdate = new RegExp('^' + update[1] + '$');
  assert(matchesUpdate.test('maglev://settings/updates?at=1798890000000'));
  for (const other of ['maglev://settings/updates', 'maglev://settings/updates?at=1&url=x',
    'maglev://settings/updates?at=bad', 'maglev://settings/browser?at=1', 'https://example.org/file']) {
    assert(!matchesUpdate.test(other), other);
  }
  assert(/fun keepEarly[\s\S]*?intent\.action != Intent\.ACTION_VIEW\) return false[\s\S]*?if \(UPDATE_NOTICE\.matches\(link\)\) \{\s*activity\.setIntent\(intent\)\s*return true\s*\}\s*return ShareHandoff\.put\(activity, link\)/.test(KOTLIN),
    'a recreated activity adopts Updates as its launch intent and queues only ordinary links');
  assert(/onCreate\(savedInstanceState: Bundle\?\) \{\n    MaglevShareIntent\.rewrite\(intent\)\n    setTheme/.test(out), 'rewrite runs before super.onCreate');
  assert.strictEqual(applyMainActivity(out), out, 'MainActivity patch not idempotent');
  assert.throws(() => applyMainActivity('class X'), /onCreate not found/);
  assert(KOTLIN.includes('ACTION_SEND_MULTIPLE') && KOTLIN.includes('magnet:'));
  const fs = require('fs');
  const path = require('path');
  const app = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8')).expo;
  const filters = app.android.intentFilters;
  assert(filters.some((f) => f.action === 'SEND' && f.data.some((d) => d.mimeType === 'text/plain')), 'SEND text/plain filter');
  assert(filters.some((f) => f.action === 'SEND_MULTIPLE'), 'SEND_MULTIPLE filter');
  assert(app.plugins.includes('./plugins/withBackupRules.js') && app.plugins.includes('./plugins/withShareIntents.js'));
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
  const app = require('../app.json').expo.android || require('../app.json').expo;
  assert((app.plugins || require('../app.json').expo.plugins).includes('./plugins/withCleartextLan.js'), 'registered');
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
  assert(require('../app.json').expo.plugins.includes('./plugins/withReleaseSigning.js'), 'registered');
}
gwpAsanCheck.then(() => console.log('test-plugins: all assertions passed'));
