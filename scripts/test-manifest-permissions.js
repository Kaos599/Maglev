// Contract: the merged manifest declares only the permissions Maglev uses on purpose.
// SYSTEM_ALERT_WINDOW can come from dependencies, USE_BIOMETRIC and USE_FINGERPRINT from the
// androidx.biometric AAR, so the app manifest removes them (tools:node="remove"). Maglev uses neither
// overlays nor a biometric prompt.
//
// The declarations live in the engine module's manifest, which the app manifest is merged with; the
// blocked ones and the predictive-back setting live in android/app/src/main/AndroidManifest.xml.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const APP_MANIFEST = 'android/app/src/main/AndroidManifest.xml';
const MODULE_MANIFEST = 'modules/maglev-engine/android/src/main/AndroidManifest.xml';
const appManifest = read(APP_MANIFEST);
const moduleManifest = read(MODULE_MANIFEST);

const short = (p) => p.replace(/^android\.permission\./, '');
const permissionsIn = (xml) => [...xml.matchAll(/<uses-permission[\s\S]*?android:name="([^"]+)"/g)].map((m) => short(m[1]));

const MUST_BLOCK = [
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.USE_BIOMETRIC',
  'android.permission.USE_FINGERPRINT',
];

// Permissions Maglev declares on purpose (short names).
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
];

// Declared by the engine itself, with the reason each one exists.
const EXTRA = {
  RECEIVE_BOOT_COMPLETED: 'restarts downloads after a reboot or an app update',
  POST_PROMOTED_NOTIFICATIONS: 'promoted Live Update notification on Android 16+',
  REQUEST_INSTALL_PACKAGES: 'the in-app updater hands the APK to PackageInstaller',
  UPDATE_PACKAGES_WITHOUT_USER_ACTION: 'an update from the installer of record skips the confirm screen (API 31+)',
  ENFORCE_UPDATE_OWNERSHIP: 'update-ownership requests (API 34+)',
  WRITE_EXTERNAL_STORAGE: 'legacy storage below API 30 only (maxSdkVersion 29)',
};

const blocked = [...appManifest.matchAll(/<uses-permission[\s\S]*?android:name="([^"]+)"[\s\S]*?tools:node="remove"/g)].map((m) => m[1]);
for (const p of MUST_BLOCK) {
  assert(blocked.includes(p), `${APP_MANIFEST} must remove ${p}`);
}

const declared = permissionsIn(moduleManifest);
const known = new Set([...ALLOWED, ...Object.keys(EXTRA)]);
for (const p of declared) {
  assert(known.has(p), `permission ${p} is not on the allow-list in scripts/test-manifest-permissions.js`);
  assert(!blocked.includes(p) && !blocked.includes('android.permission.' + p), `${p} is both declared and blocked`);
}
for (const p of ALLOWED) assert(declared.includes(p), `allow-listed permission ${p} is missing from ${MODULE_MANIFEST}`);

// In-app updater: a PLAY BUILD must drop the updater, its code and every permission below
// (Play forbids self-updating apps), and set maglev_can_install_apks to false.
const SELF_UPDATE = ['REQUEST_INSTALL_PACKAGES', 'UPDATE_PACKAGES_WITHOUT_USER_ACTION', 'ENFORCE_UPDATE_OWNERSHIP'];
for (const p of SELF_UPDATE) {
  assert(declared.includes(p), `${MODULE_MANIFEST} must declare ${p}`);
  assert(!blocked.includes('android.permission.' + p), `${p} is needed by the updater and must not be removed`);
}

// React Native 0.88 only listens for Back through OnBackInvokedDispatcher on Android 16 (ReactActivity checks
// isAtLeastTargetSdk36), so with predictive back on, Back closes the app on Android 13-15 (facebook/react-native #58407).
// Turn it on again only once ReactActivity registers its callback on API 33+.
assert(
  /android:enableOnBackInvokedCallback="false"/.test(appManifest),
  'predictive back stays off until React Native handles Back on Android 13-15'
);

console.log(`manifest permissions OK: ${declared.length} declared, ${blocked.length} removed`);
