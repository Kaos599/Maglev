// Expo config plugin: Android's "all files access" (MANAGE_EXTERNAL_STORAGE, Android 11 and later).
// With it Maglev writes straight into any folder the person picks. Without it a folder outside Download and Documents
// needs a second copy, so twice the space. It is never on by itself: the person switches it on in Android's settings.
// PLAY BUILD: Google Play allows this only for apps such as file managers. Set MAGLEV_ALL_FILES_ACCESS=0 for the
// prebuild, or drop this plugin from app.json. The app reads its own manifest (AllFilesAccess.kt) and then neither
// offers nor mentions the access; those folders are staged and copied as before.
const PERMISSION = 'android.permission.MANAGE_EXTERNAL_STORAGE';

/** Pure transform for the <manifest> node. Idempotent. */
function addAllFilesAccess(manifest, env = process.env) {
  if (env.MAGLEV_ALL_FILES_ACCESS === '0') {
    // A previous prebuild may have generated this declaration in the same project.
    const previous = manifest['uses-permission'];
    if (previous) manifest['uses-permission'] = previous.filter((p) => p.$?.['android:name'] !== PERMISSION);
    return manifest;
  }
  const list = (manifest['uses-permission'] = manifest['uses-permission'] || []);
  if (!list.some((p) => p.$ && p.$['android:name'] === PERMISSION)) list.push({ $: { 'android:name': PERMISSION } });
  return manifest;
}

function withAllFilesAccess(config) {
  const { withAndroidManifest } = require('expo/config-plugins');
  return withAndroidManifest(config, (c) => {
    addAllFilesAccess(c.modResults.manifest);
    return c;
  });
}

module.exports = withAllFilesAccess;
module.exports.PERMISSION = PERMISSION;
module.exports.addAllFilesAccess = addAllFilesAccess;
