// "Download with Maglev" in the text-selection menu (ACTION_PROCESS_TEXT) and the Home clipboard chip using the quick share card.
// https://developer.android.com/reference/android/content/Intent#ACTION_PROCESS_TEXT
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

(async () => {
  const ACT = 'com.maglev.engine.share.QuickShareActivity';
  const manifest = read('modules/maglev-engine/android/src/main/AndroidManifest.xml');
  const at = manifest.indexOf(`android:name="${ACT}"`);
  assert(at >= 0, 'quick share activity declared');
  const block = manifest.slice(at, manifest.indexOf('</activity>', at));
  assert(/android:theme="@style\/MaglevQuickShare"/.test(block), 'theme kept');
  assert(/android:excludeFromRecents="true"/.test(block), 'recents setting kept');
  const filters = block.split('<intent-filter').slice(1);
  const pt = filters.filter((f) => f.includes('android.intent.action.PROCESS_TEXT'));
  assert.strictEqual(pt.length, 1, 'one PROCESS_TEXT filter');
  assert(pt[0].includes('android:label="Download with Maglev"'), 'filter label');
  assert(pt[0].includes('android.intent.category.DEFAULT'), 'DEFAULT category');
  assert(pt[0].includes('android:mimeType="text/plain"'), 'text/plain');
  assert.strictEqual(filters.filter((f) => /android:label=/.test(f.split('>')[0])).length, 1, 'only the PROCESS_TEXT filter is labelled');

  // The share payload is in the intent extras, so MainActivity rewrites it before React reads it:
  // before setTheme in onCreate (the theme switch must not lose it) and in onNewIntent.
  const mainActivity = read('android/app/src/main/java/com/maglev/MainActivity.kt');
  const functionBody = (src, signature) => {
    const at = src.indexOf(signature);
    if (at < 0) return null;
    const open = src.indexOf('{', at + signature.length);
    if (open < 0) return null;
    let depth = 0;
    for (let i = open; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) return src.slice(open + 1, i);
    }
    return null;
  };
  const onCreate = functionBody(mainActivity, 'override fun onCreate(');
  const onNewIntent = functionBody(mainActivity, 'override fun onNewIntent(');
  assert(onCreate, 'MainActivity.onCreate found');
  assert(onNewIntent, 'MainActivity.onNewIntent found');
  const rewriteAt = onCreate.indexOf('MaglevShareIntent.rewrite(intent)');
  assert(rewriteAt >= 0 && rewriteAt < onCreate.indexOf('setTheme('), 'the share rewrite runs before setTheme in onCreate');
  assert(onNewIntent.includes('MaglevShareIntent.rewrite(intent)'), 'onNewIntent rewrites the share too');

  const kt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareActivity.kt');
  // #162: text extras go through text(key), which reads getCharSequenceExtra (styled selections keep their text).
  assert(/Intent\.ACTION_PROCESS_TEXT\s*->\s*return listOf\(text\(Intent\.EXTRA_PROCESS_TEXT\)\)/.test(kt) && /fun text\(key: String\) = try \{ i\.getCharSequenceExtra\(key\)/.test(kt), 'reads EXTRA_PROCESS_TEXT');
  assert(!/setResult|EXTRA_PROCESS_TEXT_READONLY/.test(kt), 'never returns text');
  assert(/original\.action == Intent\.ACTION_PROCESS_TEXT && link != null/.test(kt), 'Open in Maglev hands over the found link');

  const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/MaglevQuickShareModule.kt');
  assert(/getName\(\): String = "MaglevQuickShare"/.test(mod) && /QuickShareActivity::class\.java/.test(mod) && /ACTION_SEND/.test(mod), 'launcher module');
  assert(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEnginePackage.kt').includes('MaglevQuickShareModule(reactContext)'), 'module registered');
  assert(/MaglevQuickShare/.test(read('modules/maglev-engine/src/MaglevQuickShare.ts')), 'TS wrapper');
  assert(/MaglevQuickShare/.test(read('modules/maglev-engine/src/index.ts')), 'TS export');

  const home = read('app/(tabs)/index.tsx');
  assert(/clipboardUsesCard\(link\) && openQuickShare\(link\)/.test(home), 'chip opens the card for file links');
  assert(/router\.push\(clipboardRoute\(link\)\)/.test(home), 'magnets and fallback keep the route');
  const copy = await import(path.join(root, 'constants/clipboardCopy.ts'));
  const got = ['https://a.com/f.zip', 'magnet:?xt=urn:btih:abc', 'https://a.com/x.torrent', 'hello'].map(copy.clipboardUsesCard);
  assert.deepStrictEqual(got, [true, false, false, false], 'only plain http(s) links use the card');
  console.log('process-text OK');
})().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});
