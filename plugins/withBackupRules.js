// Expo config plugin: keep the engine's session and in-progress downloads out of Android Auto Backup.
// The session folder (`filesDir/session`, StorageManager.sessionDir) holds librqbit's resume state, which is
// tied to this install and useless on another device. Staging and fallback downloads live in
// `getExternalFilesDir(DOWNLOADS)` (domain "external"), which can be gigabytes. The video-site reader's settings
// (youtubedl-android's `youtubedl-android.xml`) name the yt-dlp file it downloaded; that file lives in `no_backup`, so
// a restored name would point at a file that isn't there and stop every update.
// The WebView's data folder (`app_webview/`, root domain) holds Maglev's browser cookie database and the private
// profiles. Without the exclusion a sign-in made in Maglev's browser would go to the user's cloud backup.
// - Android 6-11 reads android:fullBackupContent; Android 12+ reads android:dataExtractionRules (cloud + device transfer).
// Docs: https://developer.android.com/identity/data/autobackup
//
// It also turns GWP-ASan off, on the same <application> node. Android 14+ switches this memory checker on for about 1%
// of launches unless the manifest says otherwise. On each sampled free() it walks the stack by frame pointers, and
// trusts any address below the top of the thread's own stack. Hermes compiles JS on a separate stack, and its x86_64
// library is built without frame pointers, so the walk can follow a stray value into a guard page and end the app
// within seconds of starting. No Hermes release fixes that yet: https://github.com/facebook/hermes/issues/2225
// The cost is losing Android's reports of real memory errors from that 1%. Remove this once Hermes is fixed.
// Docs: https://developer.android.com/ndk/guides/gwp-asan
const FULL_BACKUP = '@xml/maglev_backup_rules';
const DATA_EXTRACTION = '@xml/maglev_data_extraction_rules';

const EXCLUDES = [
  '<exclude domain="file" path="session/"/>',
  '<exclude domain="external" path="Download/"/>',
  '<exclude domain="sharedpref" path="youtubedl-android.xml"/>',
  // Expo SecureStore holds browser sign-ins encrypted with this install's Keystore key.
  '<exclude domain="sharedpref" path="SecureStore.xml"/>',
  // Debrid API keys: encrypted with a Keystore key that never moves, so a copy could not be opened anyway.
  '<exclude domain="sharedpref" path="maglev_debrid.xml"/>',
  // Whole links of downloads whose only secret is their query (links/KeptLinkStore.kt): encrypted the same way.
  '<exclude domain="sharedpref" path="maglev_links.xml"/>',
  // Links that wait for the access to all files (share/ShareHandoff.kt): whole ones, a private tracker's magnet among
  // them. On another phone they would open by themselves, without the .torrent copies some of them name.
  '<exclude domain="sharedpref" path="maglev_held_links.xml"/>',
  // ShareHandoff also queues single links in preferences and combines multiple links in LinkShare files.
  '<exclude domain="sharedpref" path="maglev_share_handoff.xml"/>',
  // What this phone and the app agreed on. On another phone it would make the saved language look out of date.
  '<exclude domain="sharedpref" path="maglev_app_language.xml"/>',
  '<exclude domain="file" path="link-share/"/>',
  // The sites bookmarked or opened often, and the colour of each site's icon (browser/SiteIcons.kt). The icons
  // themselves are in `no_backup`.
  '<exclude domain="sharedpref" path="maglev.siteicons.xml"/>',
  '<exclude domain="sharedpref" path="maglev.siteicon-tones.xml"/>',
  '<exclude domain="root" path="app_webview/"/>',
];

const fullBackupXml = () =>
  `<?xml version="1.0" encoding="utf-8"?>\n<full-backup-content>\n${EXCLUDES.map((e) => '  ' + e).join('\n')}\n</full-backup-content>\n`;

const dataExtractionXml = () => {
  const body = EXCLUDES.map((e) => '    ' + e).join('\n');
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n' +
    `  <cloud-backup>\n${body}\n  </cloud-backup>\n` +
    `  <device-transfer>\n${body}\n  </device-transfer>\n` +
    '</data-extraction-rules>\n'
  );
};

/** Pure transform for the <application> manifest node. Idempotent. */
function applyBackupAttributes(app) {
  app.$ = app.$ || {};
  app.$['android:fullBackupContent'] = FULL_BACKUP;
  app.$['android:dataExtractionRules'] = DATA_EXTRACTION;
  return app;
}

/** Pure transform for the <application> manifest node. Idempotent. */
function applyGwpAsanOff(app) {
  app.$ = app.$ || {};
  app.$['android:gwpAsanMode'] = 'never';
  return app;
}

function withBackupRules(config) {
  const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
  const fs = require('fs');
  const path = require('path');
  config = withAndroidManifest(config, (c) => {
    applyBackupAttributes(c.modResults.manifest.application[0]);
    applyGwpAsanOff(c.modResults.manifest.application[0]);
    return c;
  });
  config = withDangerousMod(config, [
    'android',
    (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'maglev_backup_rules.xml'), fullBackupXml());
      fs.writeFileSync(path.join(dir, 'maglev_data_extraction_rules.xml'), dataExtractionXml());
      return c;
    },
  ]);
  return config;
}

module.exports = withBackupRules;
module.exports.fullBackupXml = fullBackupXml;
module.exports.dataExtractionXml = dataExtractionXml;
module.exports.applyBackupAttributes = applyBackupAttributes;
