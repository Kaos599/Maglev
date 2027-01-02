#!/usr/bin/env node
// Launcher icon picker (Settings > Appearance > App icon): the approved choices agree everywhere.
// Checks constants/appIcons.ts, scripts/build-app-icons.py, assets/app-icons (generated), previews.ts,
// plugins/withAppIcons.js (and its manifest transform on a fixture), AppIconManager.kt, the TS bridge,
// the copy, and that the picker renders on Android only.
// Needs Node 22.18+ (loads the TypeScript source directly via type stripping).

process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const OWNER_IDS = [
  'teal', 'all-dark', 'lime', 'cyan', 'mono', 'mono-black', 'mono-white', 'mono-gray',
  'crt', 'amber', 'night-train', 'test-track', 'blueprint', 'amber-inverse',
  'cyberpunk', 'sakura', 'liquid-glass', 'blackout', 'game-boy', 'vaporwave', 'chrome', 'interstellar',
];
const LEGACY_IDS = [
  'm-keycap-teal', 'm-keycap-lime', 'm-keycap-light', 'm-keycap-mono', 'm-keycap-cyan',
  'm-bare-lime', 'm-bare-teal', 'm-bare-mono', 'nose', 'dash',
];
const ALL_IDS = [...OWNER_IDS, ...LEGACY_IDS];
const RASTER_IDS = OWNER_IDS.slice(14);
const VECTOR_IDS = [...OWNER_IDS.slice(0, 14), ...LEGACY_IDS];
const rid = (id) => id.replace(/-/g, '_');

async function main() {
  // ---- constants
  const consts = await import('../constants/appIcons.ts');
  const ids = consts.APP_ICONS.map((i) => i.id);
  check('constants list the 22 approved icon ids in order', same(ids, OWNER_IDS), ids.join(','));
  check('every icon has a name and a group', consts.APP_ICONS.every((i) => i.name && ['train', 'm', 'extra'].includes(i.group)));
  check('default icon is teal and first', consts.DEFAULT_APP_ICON === 'teal' && ids[0] === 'teal');
  check('ids are unique', new Set(ids).size === ids.length);

  // ---- generator
  const gen = read('scripts/build-app-icons.py');
  const genBlock = gen.slice(gen.indexOf('ICONS = ['), gen.indexOf('IDS = ['));
  const genIds = [...genBlock.matchAll(/^\s*\("([a-z-]+)",/gm)].map((m) => m[1]);
  check('generator builds visible vectors and retained legacy icons in order', same(genIds, VECTOR_IDS), genIds.join(','));
  check('generator writes VectorDrawables for the vector icons', gen.includes('<vector'));

  // ---- generated resources
  const res = 'assets/app-icons';
  const have = (rel) => fs.existsSync(path.join(root, res, rel));
  const colorsXml = have('values/ic_launcher_alt_colors.xml') ? read(`${res}/values/ic_launcher_alt_colors.xml`) : '';
  check('solid tiles live in one colours file', /<color name="ic_launcher_alt_bg_[0-9A-F]{6}">#[0-9A-F]{6}<\/color>/.test(colorsXml));
  const used = new Set(['values/ic_launcher_alt_colors.xml']);
  const monoSeen = new Set();
  const drawableFile = (name) => have(`drawable/${name}.xml`) ? `drawable/${name}.xml`
    : have(`drawable-nodpi/${name}.webp`) ? `drawable-nodpi/${name}.webp` : null;
  for (const id of ALL_IDS) {
    const base = `ic_launcher_alt_${rid(id)}`;
    const adaptive = `mipmap-anydpi-v26/${base}.xml`;
    const legacyFile = `mipmap-anydpi/${base}.xml`;
    check(`${id}: adaptive and legacy files exist`, have(adaptive) && have(legacyFile));
    if (!have(adaptive) || !have(legacyFile)) continue;
    used.add(adaptive); used.add(legacyFile);
    const ad = read(`${res}/${adaptive}`);
    const ref = (tag) => (ad.match(new RegExp(`<${tag} android:drawable="@(drawable|color)/([A-Za-z0-9_]+)"`)) || []);
    const [, , bgName] = ref('background'); const [, , fgName] = ref('foreground'); const [, , monoName] = ref('monochrome');
    check(`${id}: adaptive icon has background, foreground and monochrome`, !!(bgName && fgName && monoName));
    const bgKind = ref('background')[1];
    check(
      `${id}: background resolves (colour in the colours file, or a drawable)`,
      bgKind === 'color' ? colorsXml.includes(`name="${bgName}"`) : !!drawableFile(bgName),
      bgName,
    );
    if (bgKind === 'drawable' && drawableFile(bgName)) used.add(drawableFile(bgName));
    const fgKind = ref('foreground')[1];
    const fgFile = fgKind === 'drawable' ? drawableFile(fgName) : null;
    check(`${id}: foreground and monochrome references resolve`,
      (fgKind === 'color' ? colorsXml.includes(`name="${fgName}"`) : !!fgFile) && have(`drawable/${monoName}.xml`), `${fgName} ${monoName}`);
    if (fgFile) used.add(fgFile);
    used.add(`drawable/${monoName}.xml`); monoSeen.add(monoName);
    if (VECTOR_IDS.includes(id)) {
      const fg = fgFile?.endsWith('.xml') ? read(`${res}/${fgFile}`) : '';
      check(`${id}: foreground is a 108dp vector with a path`, /android:width="108dp"/.test(fg) && /android:viewportWidth="108"/.test(fg) && fg.includes('android:pathData='));
    }
    const mono = have(`drawable/${monoName}.xml`) ? read(`${res}/drawable/${monoName}.xml`) : '';
    check(`${id}: monochrome is a white 108dp vector`, /android:width="108dp"/.test(mono) && /fillColor="#FFFFFF"/.test(mono) && !/fillColor="#(?!FFFFFF)/.test(mono));
    const legacy = read(`${res}/${legacyFile}`);
    if (VECTOR_IDS.includes(id)) check(`${id}: API 24-25 icon is one 48dp vector over a 72 viewport`, /<vector/.test(legacy) && /android:width="48dp"/.test(legacy) && /android:viewportWidth="72"/.test(legacy));
    else check(`${id}: API 24-25 icon references its own cropped WebP`, legacy.includes(`@drawable/ic_launcher_alt_${rid(id)}_art`));
  }
  check('monochrome drawables share the five existing vector shapes', monoSeen.size === 5, [...monoSeen].join(','));
  const rasterDir = `${res}/drawable-nodpi`;
  check('raster resources use density-independent WebP files', fs.existsSync(path.join(root, rasterDir)));
  for (const id of RASTER_IDS) for (const part of ['art', 'adaptive']) {
    const name = `ic_launcher_alt_${rid(id)}_${part}.webp`;
    const full = path.join(root, rasterDir, name);
    check(`${id}: ${part} WebP exists and has valid container signature`, fs.existsSync(full) &&
      fs.readFileSync(full).subarray(0, 4).toString() === 'RIFF' && fs.readFileSync(full).subarray(8, 12).toString() === 'WEBP');
    if (fs.existsSync(full)) used.add(`drawable-nodpi/${name}`);
  }
  const allFiles = ['drawable', 'drawable-nodpi', 'mipmap-anydpi', 'mipmap-anydpi-v26', 'values']
    .filter((d) => fs.existsSync(path.join(root, res, d)))
    .flatMap((d) => fs.readdirSync(path.join(root, res, d)).map((f) => `${d}/${f}`));
  const orphans = allFiles.filter((f) => !used.has(f));
  check('every generated resource is used by some icon, none is left over', orphans.length === 0, orphans.join(','));
  const strays = allFiles.filter((f) => !f.includes('ic_launcher_alt_'));
  check('no stray generated resources', strays.length === 0, strays.join(','));
  check('generated resources never clash with Expo ic_launcher', !fs.readdirSync(path.join(root, res, 'drawable')).some((f) => /^ic_launcher(_|\.)/.test(f) && !f.startsWith('ic_launcher_alt_')));

  // ---- previews.ts
  const pv = await import('../assets/app-icons/previews.ts');
  check('vector previews cover the selected vectors and hidden legacy icons', same(Object.keys(pv.APP_ICON_PREVIEWS), VECTOR_IDS));
  check('every vector preview has artwork layers', VECTOR_IDS.every((id) => pv.APP_ICON_PREVIEWS[id]?.length >= 3 || id.startsWith('m-bare')));
  check('preview layers are [fill, path, evenodd, transform?]', VECTOR_IDS.every((id) => pv.APP_ICON_PREVIEWS[id]?.every(([f, d, e, t]) => /^#[0-9A-F]{6}$/.test(f) && /^M[\d. HVhvMmLlZz-]+$/.test(d) && typeof e === 'boolean' && (t === undefined || /^(translate\([-\d. ]+\) ?|scale\([-\d. ]+\) ?)+$/.test(t)))));
  const dupShapes = new Set(); let layerCount = 0;
  for (const id of VECTOR_IDS) for (const l of pv.APP_ICON_PREVIEWS[id] ?? []) { layerCount++; dupShapes.add(l[1]); }
  check('previews share shapes instead of repeating them', dupShapes.size < layerCount / 2, `${dupShapes.size} shapes for ${layerCount} layers`);
  check('previews are cropped like a launcher (middle 72 of 108)', pv.APP_ICON_PREVIEW_VIEWBOX === '18 18 72 72');
  const rasterPreviewSource = read('assets/app-icons/raster-previews.ts');
  const rasterPreviewIds = [...rasterPreviewSource.matchAll(/^\s*'([a-z-]+)': require\('\.\/drawable-nodpi\/ic_launcher_alt_[a-z_]+_art\.webp'\),$/gm)]
    .map((match) => match[1]);
  check('raster picker previews exactly match the eight new image icons', same(rasterPreviewIds, RASTER_IDS), rasterPreviewIds.join(','));

  // ---- plugin
  const plugin = require('../plugins/withAppIcons.js');
  if (process.platform !== 'win32') {
    const script = read('scripts/device/test-share-handoffs.sh');
    const rowFunction = script.slice(script.indexOf('row() {'), script.indexOf('APK_URL='));
    const rejected = (log, launch) => require('child_process').execFileSync('bash', ['-c', [
      'set -eu', 'CARD=test PKG=com.maglev.pr FAILED=0', 'ADB=(fixture)', 'sleep() { :; }',
      'fixture() { echo "$LOG"; }', 'resumed_screen() { echo closed; }',
      'on_phone() { if [[ "$1" = am && "$2" = start ]]; then echo "$*" >&2; [[ "$*" != *" -W "* && "$LAUNCH" = ok ]]; fi; }',
      rowFunction, 'row invalid closed -d maglev://not-a-route', 'echo "$FAILED"',
    ].join('\n')], { env: { ...process.env, LOG: log, LAUNCH: launch }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim().split('\n').pop();
    check('a rejected route does not wait for a window that never opens', rejected('route rejected', 'ok') === '0');
    check('a rejected route needs a successful launch and a rejection log',
      rejected('', 'ok') === '1' && rejected('route rejected', 'failed') === '1');
    const link = (status) => require('child_process').execFileSync('bash', ['-c', [
      'set -eu', 'CARD=test PKG=com.maglev.pr FAILED=0', 'ADB=(fixture)', 'sleep() { :; }',
      'fixture() { return "$STATUS"; }', 'resumed_screen() { echo link; }',
      'on_phone() { :; }', rowFunction, 'row card link -d https://example.com/file.zip', 'echo "$FAILED"',
    ].join('\n')], { env: { ...process.env, STATUS: String(status) }, encoding: 'utf8' }).trim().split('\n').pop();
    check('a visible card cannot pass when logcat failed', link(0) === '0' && link(1) === '1');
    const classifier = script.slice(script.indexOf('resumed_screen()'), script.indexOf('# row <name>'));
    const screen = (pkg, component) => require('child_process').execFileSync('bash', ['-c',
      'set -eu\nPKG=$1\nADB=(fixture)\nfixture() { cat; }\n' + classifier + '\nresumed_screen', 'fixture', pkg],
      { cwd: path.join(root, 'scripts/device'), input: 'mResumedActivity: ActivityRecord{a u0 ' + component + ' t1}\n', encoding: 'utf8' }).trim();
    check('share checks recognize abbreviated Android components',
      screen('com.maglev', 'com.maglev/.OpenWebLink') === 'link' &&
      screen('com.maglev', 'com.maglev/.engine.share.QuickShareActivity') === 'link' &&
      screen('com.maglev', 'com.maglev/.MaglevIcon_all_dark') === 'app');
    check('only the requested package and registered launcher aliases count',
      screen('com.maglev.pr', 'com.maglev.pr/com.maglev.MaglevIcon_teal') === 'app' &&
      screen('com.maglev.pr', 'com.maglev.pr/com.maglev.MaglevIcon_fake') === 'closed' &&
      screen('com.maglev.pr', 'com.maglev/.OpenWebLink') === 'closed');
  }
  check('plugin lists the same ids in order', same(plugin.ICON_IDS, OWNER_IDS));
  check('plugin keeps the retired aliases outside the picker', same(plugin.LEGACY_IDS, LEGACY_IDS));
  check('plugin copies density-independent raster resources', plugin.RES_DIRS.includes('drawable-nodpi'));
  check('plugin default is teal', plugin.DEFAULT_ICON === 'teal');
  check('app.json registers the plugin', JSON.parse(read('app.json')).expo.plugins.includes('./plugins/withAppIcons.js'));

  const filter = (action, cats, data) => ({
    action: [{ $: { 'android:name': action } }],
    category: cats.map((c) => ({ $: { 'android:name': c } })),
    ...(data ? { data: [{ $: data }] } : {}),
  });
  const fixture = () => ({
    manifest: {
      application: [
        {
          $: { 'android:name': '.MainApplication' },
          activity: [
            {
              $: { 'android:name': '.MainActivity', 'android:exported': 'true' },
              'intent-filter': [
                filter('android.intent.action.MAIN', ['android.intent.category.LAUNCHER']),
                filter('android.intent.action.VIEW', ['android.intent.category.DEFAULT', 'android.intent.category.BROWSABLE'], { 'android:scheme': 'magnet' }),
                filter('android.intent.action.SEND', ['android.intent.category.DEFAULT'], { 'android:mimeType': 'text/plain' }),
                filter('android.intent.action.SEND_MULTIPLE', ['android.intent.category.DEFAULT'], { 'android:mimeType': 'application/x-bittorrent' }),
              ],
            },
            { $: { 'android:name': '.OtherActivity' } },
          ],
        },
      ],
    },
  });
  const out = plugin.applyManifest(fixture());
  const app = out.manifest.application[0];
  const main = app.activity.find((a) => a.$['android:name'] === '.MainActivity');
  const actions = main['intent-filter'].map((f) => f.action[0].$['android:name']);
  check('MainActivity loses MAIN/LAUNCHER', !main['intent-filter'].some((f) => f.category.some((c) => c.$['android:name'] === 'android.intent.category.LAUNCHER')));
  check('MainActivity keeps the VIEW and share filters', same(actions, ['android.intent.action.VIEW', 'android.intent.action.SEND', 'android.intent.action.SEND_MULTIPLE']));
  check('other activities are untouched', app.activity.some((a) => a.$['android:name'] === '.OtherActivity'));
  const aliases = app['activity-alias'];
  check('one alias per selected or retained icon', aliases.length === ALL_IDS.length, String(aliases.length));
  check('aliases follow selected then legacy id order', same(aliases.map((a) => a.$['android:name']), ALL_IDS.map((id) => `com.maglev.MaglevIcon_${rid(id)}`)));
  check('every alias targets MainActivity and is exported', aliases.every((a) => a.$['android:targetActivity'] === '.MainActivity' && a.$['android:exported'] === 'true'));
  check('every alias carries MAIN and LAUNCHER', aliases.every((a) => a['intent-filter'].length === 1 && a['intent-filter'][0].action[0].$['android:name'] === 'android.intent.action.MAIN' && a['intent-filter'][0].category[0].$['android:name'] === 'android.intent.category.LAUNCHER'));
  check('every alias has its own icon and round icon', aliases.every((a, i) => a.$['android:icon'] === `@mipmap/ic_launcher_alt_${rid(ALL_IDS[i])}` && a.$['android:roundIcon'] === a.$['android:icon']));
  const enabled = aliases.filter((a) => a.$['android:enabled'] === 'true').map((a) => a.$['android:name']);
  check('exactly one alias is enabled, and it is teal', same(enabled, ['com.maglev.MaglevIcon_teal']), enabled.join(','));
  check('the manifest transform is idempotent', same(plugin.applyManifest(JSON.parse(JSON.stringify(out))), out));
  let threw = false;
  try { plugin.applyManifest({ manifest: { application: [{ activity: [] }] } }); } catch (e) { threw = /MainActivity/.test(e.message); }
  check('the transform throws when MainActivity is missing', threw);
  for (const id of ALL_IDS) {
    const r = `ic_launcher_alt_${rid(id)}`;
    const refs = aliases.find((a) => a.$['android:name'].endsWith(`_${rid(id)}`)).$['android:icon'];
    check(`${id}: the alias icon resolves to a generated mipmap`, refs === `@mipmap/${r}` && have(`mipmap-anydpi-v26/${r}.xml`) && have(`mipmap-anydpi/${r}.xml`));
  }

  // ---- Kotlin
  const kt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/appicon/AppIconManager.kt');
  const ktList = kt.slice(kt.indexOf('val IDS'), kt.indexOf('private const val PACKAGE'));
  const ktIds = [...ktList.slice(0, ktList.indexOf('private val LEGACY_IDS')).matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
  const ktLegacy = [...ktList.slice(ktList.indexOf('private val LEGACY_IDS')).matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
  check('AppIconManager lists the same ids in order', same(ktIds, OWNER_IDS), ktIds.join(','));
  check('AppIconManager retains all retired launcher aliases without offering them',
    same(ktLegacy, LEGACY_IDS) && kt.includes('private val ALIAS_IDS = IDS + LEGACY_IDS') &&
    kt.includes('fun isValid(id: String): Boolean = id in IDS') &&
    /fun applied\(context: Context\): String[\s\S]*ALIAS_IDS\.firstOrNull/.test(kt));
  check('AppIconManager alias class matches the plugin', kt.includes('"$PACKAGE.MaglevIcon_" + id.replace(\'-\', \'_\')') && kt.includes('const val DEFAULT = "teal"'));
  const apply = kt.slice(kt.indexOf('fun apply('));
  check('setAppIcon enables the target', /setComponentEnabledSetting\(target, PackageManager\.COMPONENT_ENABLED_STATE_ENABLED, PackageManager\.DONT_KILL_APP\)/.test(apply));
  check('setAppIcon disables every other alias, including retired ones', /for \(other in ALIAS_IDS\)[\s\S]*if \(other == id\) continue[\s\S]*COMPONENT_ENABLED_STATE_DISABLED, PackageManager\.DONT_KILL_APP/.test(apply));
  check('the target is enabled before the others are disabled', apply.indexOf('COMPONENT_ENABLED_STATE_ENABLED') < apply.indexOf('COMPONENT_ENABLED_STATE_DISABLED'));
  check('unknown ids are rejected', kt.includes('fun request(id: String): String?') && kt.includes('Unknown app icon'));
  const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  check('module exposes getAppIcon and setAppIcon', mod.includes('AsyncFunction("getAppIcon")') && mod.includes('AsyncFunction("setAppIcon")'));
  check('setAppIcon only records the choice', /AsyncFunction\("setAppIcon"\)[\s\S]*?AppIconManager\.request\(id\)/.test(mod) && !/AsyncFunction\("setAppIcon"\)[\s\S]{0,200}applyPending/.test(mod));
  check('the switch applies when the app goes to the background and on destroy', /OnActivityEntersBackground\s*\{[^}]*AppIconManager\.applyPending/.test(mod) && /OnDestroy\s*\{[^}]*AppIconManager\.applyPending/.test(mod));

  // ---- TS bridge and mock
  const types = read('modules/maglev-engine/src/MaglevEngine.types.ts');
  const bridge = read('modules/maglev-engine/src/MaglevNativeBridge.ts');
  const mock = read('modules/maglev-engine/src/MaglevMockEngine.ts');
  check('API type declares getAppIcon and setAppIcon', /getAppIcon\(\): Promise<string>/.test(types) && /setAppIcon\(id: string\): Promise<EngineResult>/.test(types));
  check('bridge calls the native functions', bridge.includes("callNative<{ ok?: boolean; id?: string }>('getAppIcon')") && bridge.includes("callNative<EngineResult>('setAppIcon', id)"));
  check('mock keeps the choice in memory', /private appIcon = 'teal'/.test(mock) && /async setAppIcon\(id: string\)/.test(mock));

  // ---- picker and copy
  const copy = await import('../constants/copy.ts');
  check('copy has the picker caption', /leave Maglev/.test(copy.appIconCopy.hint) && copy.appIconCopy.hint.split(/\s+/).length <= 16 && /\.$/.test(copy.appIconCopy.hint));
  check('accessibility label reads "Teal app icon, selected"', copy.appIconCopy.a11y('Teal', true) === 'Teal app icon, selected' && copy.appIconCopy.a11y('Teal', false) === 'Teal app icon');
  const ui = read('components/settings/AppIconSection.tsx');
  check('picker is Android only', /Platform\.OS !== 'android'\) return null/.test(ui));
  check('picker lists every icon from constants', ui.includes('APP_ICONS.map') && ui.includes('APP_ICON_PREVIEWS'));
  check('picker renders raster previews from the separate static map', ui.includes('APP_ICON_RASTER_PREVIEWS') &&
    ui.includes('<Image source={raster}'));
  check('picker targets are at least 44px', ui.includes('touch.min'));
  check('picker has no hex colours and no font file names', !/#[0-9A-Fa-f]{3,8}\b/.test(ui) && !/Inter_|Silkscreen|SpaceMono/.test(ui));
  check('picker uses theme colours for the ring', ui.includes('colors.accent') && ui.includes('useTheme()'));
  check('picker shows the caption', ui.includes('appIconCopy.hint'));

  console.log(failed ? `\n${failed} check(s) failed` : '\nall app icon checks passed');
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
