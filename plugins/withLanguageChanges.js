// Expo config plugin: a new language doesn't rebuild the main screen.
// Why: picking a language for Maglev on Android 13 and later, or changing the phone's, is a configuration change, and
// Android destroys an activity that doesn't say it handles it. Private tabs live only in that activity's web views, so
// they would close, and the reload that shows the new language would race a dying activity. JS binds its text when it
// loads, so there is nothing else to rebuild: utils/i18n/switchLanguage.ts reloads it when the language differs.
// Android asks for layoutDirection next to locale:
// https://developer.android.com/guide/topics/resources/runtime-changes
const HANDLED = ['locale', 'layoutDirection'];

/** Pure transform for AndroidManifest.xml (the parsed object). Idempotent. Throws when MainActivity is missing. */
function applyLanguageChanges(manifest) {
  const application = manifest.manifest.application?.[0];
  const activities = application?.activity ?? [];
  const main = activities.find((a) => /(^|\.)MainActivity$/.test(a.$['android:name']));
  if (!main) throw new Error('withLanguageChanges: MainActivity not found in the manifest');
  // Set this in the generated app manifest. A library-only declaration can disappear during merging.
  application.$ ??= {};
  application.$['android:localeConfig'] = '@xml/maglev_locales';
  const now = (main.$['android:configChanges'] ?? '').split('|').filter(Boolean);
  main.$['android:configChanges'] = [...new Set([...now, ...HANDLED])].join('|');
  return manifest;
}

// React Native tracks JS and TS sources. A reviewed JSON change or a switch from
// PR to release must also invalidate a previously bundled catalog.
function trackLanguageInputs(gradle) {
  if (gradle.includes('maglevLanguageVariant')) return gradle;
  return gradle + `
tasks.configureEach {
    if (name.startsWith('createBundle') && name.endsWith('JsAndAssets')) {
        inputs.property 'maglevLanguageVariant', providers.environmentVariable('MAGLEV_APP_VARIANT').orElse('')
        inputs.dir rootProject.file('../reviewed/locales')
        inputs.file rootProject.file('../reviewed/languages.json')
        inputs.dir rootProject.file('../locales')
    }
}
`;
}

function withLanguageChanges(config) {
  const { withAndroidManifest, withAppBuildGradle } = require('expo/config-plugins');
  config = withAppBuildGradle(config, (c) => {
    c.modResults.contents = trackLanguageInputs(c.modResults.contents);
    return c;
  });
  return withAndroidManifest(config, (c) => {
    c.modResults = applyLanguageChanges(c.modResults);
    return c;
  });
}

module.exports = withLanguageChanges;
module.exports.applyLanguageChanges = applyLanguageChanges;
module.exports.trackLanguageInputs = trackLanguageInputs;
