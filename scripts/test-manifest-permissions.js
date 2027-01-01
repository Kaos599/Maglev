// Contract: the release manifest declares only the permissions Maglev uses on purpose.
// SYSTEM_ALERT_WINDOW comes from Expo's base manifest template (prebuild-config), USE_FINGERPRINT from the
// androidx.biometric AAR that expo-secure-store depends on. Maglev uses neither overlays nor the old fingerprint
// screen, so app.json must block them (android.blockedPermissions).
// USE_BIOMETRIC is declared on purpose: Android's own prompt before Maglev opens a saved password needs it on Android 11
// and later (browser/passwords/PhoneUnlock.kt). It is granted at install and asks nothing.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const android = require(path.join('..', 'app.json')).expo.android;

const MUST_BLOCK = [
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.USE_FINGERPRINT',
];

// Permissions Maglev declares on purpose (short names, as written in app.json android.permissions).
const ALLOWED = [
  'INTERNET',
  'ACCESS_NETWORK_STATE',
  'CHANGE_NETWORK_STATE',
  'ACCESS_WIFI_STATE',
  'WAKE_LOCK',
  'FOREGROUND_SERVICE',
  'FOREGROUND_SERVICE_DATA_SYNC',
  'FOREGROUND_SERVICE_SPECIAL_USE',
  'POST_NOTIFICATIONS',
  'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  'USE_BIOMETRIC',
];

const blocked = android.blockedPermissions || [];
for (const p of MUST_BLOCK) {
  assert(blocked.includes(p), `app.json android.blockedPermissions must include ${p}`);
}

const declared = android.permissions || [];
for (const p of declared) {
  assert(ALLOWED.includes(p.replace(/^android\.permission\./, '')), `permission ${p} is not on the allow-list in scripts/test-manifest-permissions.js`);
  assert(!blocked.includes(p) && !blocked.includes('android.permission.' + p), `${p} is both declared and blocked`);
}
for (const p of ALLOWED) assert(declared.includes(p), `allow-listed permission ${p} is missing from app.json android.permissions`);

// In-app updater: added by plugins/withSelfUpdate.js, not by app.json android.permissions.
// A PLAY BUILD must drop the updater, the plugin and every permission below (Play forbids self-updating apps).
const SELF_UPDATE = [
  'android.permission.REQUEST_INSTALL_PACKAGES',
  'android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION',
  'android.permission.ENFORCE_UPDATE_OWNERSHIP',
];
const selfUpdate = require(path.join('..', 'plugins', 'withSelfUpdate.js'));
const manifest = selfUpdate.addSelfUpdatePermissions({});
const names = manifest['uses-permission'].map((p) => p.$['android:name']);
for (const p of SELF_UPDATE) {
  assert(names.includes(p), `plugins/withSelfUpdate.js must add ${p}`);
  assert(!blocked.includes(p), `${p} is needed by the updater and must not be in android.blockedPermissions`);
}
assert.strictEqual(names.length, SELF_UPDATE.length, 'withSelfUpdate adds exactly the updater permissions');
assert.strictEqual(selfUpdate.addSelfUpdatePermissions(manifest)['uses-permission'].length, SELF_UPDATE.length, 'plugin is idempotent');
assert((require(path.join('..', 'app.json')).expo.plugins || []).includes('./plugins/withSelfUpdate.js'), 'app.json must register ./plugins/withSelfUpdate.js');

// All files access: added by plugins/withAllFilesAccess.js alone, so a Play build can leave it out with one variable.
const allFiles = require(path.join('..', 'plugins', 'withAllFilesAccess.js'));
const ALL_FILES = 'android.permission.MANAGE_EXTERNAL_STORAGE';
const added = (env) => (allFiles.addAllFilesAccess({}, env)['uses-permission'] || []).map((p) => p.$['android:name']);
assert.deepStrictEqual(added({}), [ALL_FILES], 'withAllFilesAccess adds exactly one permission');
assert.deepStrictEqual(added({ MAGLEV_ALL_FILES_ACCESS: '0' }), [], 'a Play build leaves all files access out');
const switched = allFiles.addAllFilesAccess({ 'uses-permission': [{ $: { 'android:name': 'android.permission.INTERNET' } }] }, {});
allFiles.addAllFilesAccess(switched, { MAGLEV_ALL_FILES_ACCESS: '0' });
assert.deepStrictEqual(switched['uses-permission'].map((p) => p.$['android:name']), ['android.permission.INTERNET'],
  'switching to a restricted build removes a previous grant declaration and keeps unrelated permissions');
const twice = allFiles.addAllFilesAccess(allFiles.addAllFilesAccess({}, {}), {});
assert.strictEqual(twice['uses-permission'].length, 1, 'withAllFilesAccess is idempotent');
assert((require(path.join('..', 'app.json')).expo.plugins || []).includes('./plugins/withAllFilesAccess.js'), 'app.json must register ./plugins/withAllFilesAccess.js');

// React Native 0.88 only listens for Back through OnBackInvokedDispatcher on Android 16 (ReactActivity checks
// isAtLeastTargetSdk36), so with predictive back on, Back closes the app on Android 13-15 (facebook/react-native #58407).
// Turn it on again only once ReactActivity registers its callback on API 33+.
assert.strictEqual(require(path.join('..', 'app.json')).expo.android.predictiveBackGestureEnabled, false, 'predictive back stays off until React Native handles Back on Android 13-15');

const engineAndroid = path.join(__dirname, '..', 'modules', 'maglev-engine', 'android', 'src', 'main');
const engineManifest = fs.readFileSync(path.join(engineAndroid, 'AndroidManifest.xml'), 'utf8');
const permissionHelper = fs.readFileSync(path.join(engineAndroid, 'java', 'com', 'maglev', 'engine', 'permissions', 'PermissionHelper.kt'), 'utf8');
const liveSettings = permissionHelper.match(/fun openLiveUpdateSettings\(context: Context\): String\? \{([\s\S]*?)\n    \}/)?.[1] ?? '';
assert.match(engineManifest, /<uses-permission android:name="android\.permission\.POST_PROMOTED_NOTIFICATIONS"/);
assert.match(liveSettings, /if \(Build\.VERSION\.SDK_INT >= 36\) \{[\s\S]*?Intent\(Settings\.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS\)/,
  'Live progress must open the SDK promotion settings action on Android 16 and newer');
assert.match(liveSettings, /\.putExtra\(Settings\.EXTRA_APP_PACKAGE, context\.packageName\)/,
  'Android promotion settings require the app package extra');
assert.doesNotMatch(liveSettings, /setData\(|Uri\.parse\(/, 'the promotion action expects a package extra instead of a data URI');
assert.match(liveSettings, /catch \(_:\s*Exception\) \{[\s\S]*?return com\.maglev\.engine\.service\.Notifications\.openAppSettings\(context\)/,
  'use standard app notification settings when the promotion page cannot be opened');

console.log(`manifest permissions OK: ${declared.length} declared, ${blocked.length} blocked`);
