// Expo config plugin: alternate launcher icons (Settings > Appearance > App icon).
//
// Android switches the launcher icon by enabling one <activity-alias> and disabling the others
// (PackageManager.setComponentEnabledSetting). So at prebuild this plugin:
//   1. copies the generated drawables, colours and mipmaps from assets/app-icons/ (scripts/build-app-icons.py) into
//      android/app/src/main/res/, and
//   2. moves MainActivity's MAIN/LAUNCHER intent filter onto one alias per icon. MainActivity keeps every
//      other filter (maglev:// links, magnet:, .torrent, share), so deep links and shares are unaffected.
//      Only the default icon (teal) starts enabled.
// The Kotlin side (modules/maglev-engine/.../appicon/AppIconManager.kt) carries the same id list and the same
// alias names. scripts/test-app-icons.js fails when the two drift.
// Docs: https://developer.android.com/guide/topics/manifest/activity-alias-element
//       https://developer.android.com/reference/android/content/pm/PackageManager#setComponentEnabledSetting(android.content.ComponentName,%20int,%20int)
//       https://docs.expo.dev/config-plugins/plugins-and-mods/ (withAndroidManifest, withDangerousMod)

/** Selectable icons, in picker order. Must match constants/appIcons.ts. */
const ICON_IDS = [
  'teal', 'all-dark', 'lime', 'cyan', 'mono', 'mono-black', 'mono-white', 'mono-gray',
  'crt', 'amber', 'night-train', 'test-track', 'blueprint', 'amber-inverse',
  'cyberpunk', 'sakura', 'liquid-glass', 'blackout', 'game-boy', 'vaporwave', 'chrome', 'interstellar',
];
// Android keeps the enabled component override across upgrades, so keep retired launchers addressable.
const LEGACY_IDS = [
  'm-keycap-teal', 'm-keycap-lime', 'm-keycap-light', 'm-keycap-mono', 'm-keycap-cyan',
  'm-bare-lime', 'm-bare-teal', 'm-bare-mono', 'nose', 'dash',
];
const ALIAS_IDS = [...ICON_IDS, ...LEGACY_IDS];
const DEFAULT_ICON = 'teal';
const PACKAGE = 'com.maglev';
const RES_PREFIX = 'ic_launcher_alt_';
const MIPMAP_DIRS = ['mipmap-anydpi', 'mipmap-anydpi-v26'];
const RES_DIRS = ['drawable', 'drawable-nodpi', ...MIPMAP_DIRS, 'values'];

const resName = (id) => RES_PREFIX + id.replace(/-/g, '_');
/** Fully qualified, so it does not depend on how the manifest package is resolved. */
const aliasName = (id) => `${PACKAGE}.MaglevIcon_${id.replace(/-/g, '_')}`;

const isLauncherFilter = (f) =>
  (f.action || []).some((a) => a.$ && a.$['android:name'] === 'android.intent.action.MAIN') &&
  (f.category || []).some((c) => c.$ && c.$['android:name'] === 'android.intent.category.LAUNCHER');

function buildAlias(id) {
  return {
    $: {
      'android:name': aliasName(id),
      'android:targetActivity': '.MainActivity',
      'android:enabled': id === DEFAULT_ICON ? 'true' : 'false',
      'android:exported': 'true',
      'android:icon': `@mipmap/${resName(id)}`,
      'android:roundIcon': `@mipmap/${resName(id)}`,
      'android:label': '@string/app_name',
    },
    'intent-filter': [
      {
        action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
        category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
      },
    ],
  };
}

/** Pure transform for the parsed manifest (`modResults`). Idempotent. Throws when MainActivity is missing. */
function applyManifest(manifest) {
  const app = manifest.manifest.application[0];
  const main = (app.activity || []).find((a) => a.$ && a.$['android:name'] === '.MainActivity');
  if (!main) throw new Error('withAppIcons: .MainActivity not found in the manifest');
  main['intent-filter'] = (main['intent-filter'] || []).filter((f) => !isLauncherFilter(f));
  const mine = new Set(ALIAS_IDS.map(aliasName));
  const others = (app['activity-alias'] || []).filter((a) => !(a.$ && mine.has(a.$['android:name'])));
  app['activity-alias'] = [...others, ...ALIAS_IDS.map(buildAlias)];
  return manifest;
}

function withAppIcons(config) {
  const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');
  const fs = require('fs');
  const path = require('path');
  config = withAndroidManifest(config, (c) => {
    c.modResults = applyManifest(c.modResults);
    return c;
  });
  config = withDangerousMod(config, [
    'android',
    (c) => {
      const from = path.join(c.modRequest.projectRoot, 'assets', 'app-icons');
      const res = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res');
      for (const dir of RES_DIRS) {
        const src = path.join(from, dir);
        if (!fs.existsSync(src)) throw new Error(`withAppIcons: ${src} is missing. Run scripts/build-app-icons.py.`);
        fs.mkdirSync(path.join(res, dir), { recursive: true });
        // Drop what an earlier prebuild left, so renamed or merged drawables do not pile up.
        for (const old of fs.readdirSync(path.join(res, dir))) {
          if (old.startsWith(RES_PREFIX)) fs.rmSync(path.join(res, dir, old));
        }
        for (const file of fs.readdirSync(src)) {
          if (file.startsWith(RES_PREFIX)) fs.copyFileSync(path.join(src, file), path.join(res, dir, file));
        }
      }
      // Every icon needs its two mipmaps, and every drawable or colour they name must have arrived.
      const have = (dir, file) => fs.existsSync(path.join(res, dir, file));
      const colors = fs.readFileSync(path.join(res, 'values', 'ic_launcher_alt_colors.xml'), 'utf8');
      for (const id of ALIAS_IDS) {
        const mip = resName(id) + '.xml';
        for (const dir of MIPMAP_DIRS) {
          if (!have(dir, mip)) throw new Error(`withAppIcons: ${dir}/${mip} was not copied`);
          const xml = fs.readFileSync(path.join(res, dir, mip), 'utf8');
          for (const [, kind, name] of xml.matchAll(/@(drawable|color)\/([A-Za-z0-9_]+)/g)) {
            const ok = kind === 'drawable'
              ? have('drawable', `${name}.xml`) || have('drawable-nodpi', `${name}.webp`)
              : colors.includes(`name="${name}"`);
            if (!ok) throw new Error(`withAppIcons: ${dir}/${mip} uses @${kind}/${name}, which was not copied`);
          }
        }
      }
      return c;
    },
  ]);
  return config;
}

module.exports = withAppIcons;
module.exports.applyManifest = applyManifest;
module.exports.ICON_IDS = ICON_IDS;
module.exports.LEGACY_IDS = LEGACY_IDS;
module.exports.DEFAULT_ICON = DEFAULT_ICON;
module.exports.aliasName = aliasName;
module.exports.resName = resName;
module.exports.RES_DIRS = RES_DIRS;
