#!/usr/bin/env node
// Exercise the hook and its real bridge with deferred native answers.
const assert = require('node:assert/strict');
const read = (file) => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', file), 'utf8');
const ts = require('typescript');
function load(file, imports) {
  const js = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exports = {};
  require('node:vm').runInNewContext(js, { exports, require: (id) => imports[id] }, { filename: file });
  return exports;
}

async function test() {
  const calls = [];
  const pruned = [];
  let bookmarks = [];
  let changed, state, deps, cleanup;
  const native = {
    addListener(name, fn) {
      if (name === 'onSiteIconsChanged') changed = fn;
      return { remove: () => { changed = undefined; } };
    },
    getPageIcons: (hosts) => new Promise((resolve) => calls.push({ hosts: [...hosts], resolve })),
  };
  const react = {
    forwardRef: (fn) => fn,
    useMemo: (fn) => fn(),
    useState: (initial) => [state ??= initial, (value) => { state = value; }],
    useEffect(fn, next) {
      if (deps && next.every((v, i) => deps[i] === v)) return;
      cleanup?.();
      deps = next;
      cleanup = fn();
    },
  };
  const bridge = load('modules/maglev-engine/src/MaglevBrowser.tsx', {
    react,
    'react-native': { StyleSheet: { create: (s) => s } },
    'expo-modules-core': { Platform: { OS: 'android' }, requireOptionalNativeModule: () => native, requireNativeViewManager: () => null },
  });
  const { usePageIcons, useSiteIcons, useSiteIconSync, forgetSiteIcons } = load('utils/browser/siteIcons.ts', {
    react, 'maglev-engine': bridge, './tabs': { MAX_TABS: 50 }, './bookmarks': { useBookmarks: () => bookmarks },
  });
  const answer = async (index, icons) => {
    calls[index].resolve(icons);
    await new Promise(setImmediate);
  };
  assert.equal(typeof usePageIcons, 'function');
  usePageIcons([]);
  assert.equal(calls.length, 0);
  assert.equal(changed, undefined);
  const visible = ['a.test', 'a.test', '', 'b.test'];
  usePageIcons(visible);
  usePageIcons([...visible]);
  assert.deepEqual(calls.map((c) => c.hosts), [['a.test', 'b.test']]);
  for (let i = 0; i < 100; i++) changed({ cleared: false });
  assert.equal(calls.length, 1, 'at most one lookup runs during an icon burst');
  await answer(0, { 'b.test': 'current' });
  assert.equal(calls.length, 2, 'one trailing lookup refreshes the batch');
  assert.equal(usePageIcons(visible)['b.test'], 'current', 'an ongoing burst cannot starve visible icons');
  await answer(1, { 'a.test': 'data:image/png;base64,AA==?tone=0-0' });
  assert.match(usePageIcons(visible)['a.test'], /tone=0-0$/);
  changed({ cleared: false });
  changed({ cleared: false });
  changed({ cleared: true });
  await answer(2, { 'b.test': 'late' });
  assert.equal(calls.length, 3, 'clear cancels the queued refresh');
  assert.deepEqual(Object.keys(usePageIcons(visible)), [], 'clear wins over outstanding answers');
  usePageIcons(['c.test']);
  const queued = changed;
  usePageIcons(['d.test']);
  queued({ cleared: false });
  assert.equal(calls.length, 5, 'queued events from a previous subscription have no effect');
  await answer(4, { 'd.test': 'file:///icon.png?v=1&tone=0-0' });
  await answer(3, { 'c.test': 'stale' });
  assert.deepEqual(Object.keys(usePageIcons(['d.test'])), ['d.test']);
  usePageIcons(Array.from({ length: 100 }, (_, i) => i + '.test'));
  assert.equal(calls[5].hosts.length, 50);
  usePageIcons([]);
  assert.equal(changed, undefined);
  await answer(5, { '0.test': 'late' });
  assert.deepEqual(Object.keys(usePageIcons([])), []);
  delete native.getPageIcons;
  assert.deepEqual(Object.keys(await bridge.getPageIcons(['a.test'])), []);
  native.getPageIcons = () => Promise.reject(new Error('unavailable'));
  assert.deepEqual(Object.keys(await bridge.getPageIcons(['a.test'])), []);

  state = deps = undefined;
  native.syncSiteIcons = () => new Promise((resolve) => calls.push({ resolve }));
  useSiteIconSync(true);
  assert.equal(state, undefined, 'browser sync has no icon state');
  deps = undefined;
  useSiteIcons(null);
  assert.equal(calls.length, 7, 'matching browser and bookmark syncs share the pending native call');
  await answer(6, { 'e.test': 'file:///saved.png' });
  assert.equal(useSiteIcons(null)['e.test'], 'file:///saved.png');
  useSiteIcons(['e.test']);
  forgetSiteIcons();
  assert.deepEqual(Object.keys(useSiteIcons(['e.test'])), [], 'clear resets a mounted bookmark list');
  await answer(7, { 'e.test': 'file:///late.png' });
  state = deps = undefined;
  assert.deepEqual(Object.keys(useSiteIcons(null)), [], 'bookmarks cannot resurrect cleared icons');

  assert.equal(typeof bridge.pruneSiteIcons, 'function');
  await bridge.pruneSiteIcons([], null);
  native.pruneSiteIcons = () => Promise.reject(new Error('unavailable'));
  await bridge.pruneSiteIcons([], null);
  native.pruneSiteIcons = async (saved, frequent) => {
    pruned.push([[...saved], frequent === null ? null : [...frequent]]);
  };
  const pending = calls.length - 1;
  const beforeOff = calls.length;
  bookmarks = [{ host: 'keep.test' }, { host: 'removed.test' }];
  assert.deepEqual(Object.keys(useSiteIcons(null, false)), [], 'Off immediately hides saved icons');
  bookmarks = [{ host: 'keep.test' }];
  useSiteIcons(null, false);
  useSiteIcons(null, false);
  useSiteIcons([], false);
  assert.deepEqual(pruned, [
    [['keep.test', 'removed.test'], null], [['keep.test'], null], [['keep.test'], []],
  ], 'Off tracks removals, distinguishes an unknown frequent list from an empty one, and skips unchanged inputs');
  useSiteIcons(['hidden.test'], false);
  assert.equal(calls.length, beforeOff, 'a disabled saved list never syncs even when its hosts change');
  await answer(pending, { 'late.test': 'file:///in-flight.png' });
  assert.deepEqual(Object.keys(useSiteIcons(null, false)), [], 'a delayed response stays hidden while Off');
  state = deps = undefined;
  assert.deepEqual(Object.keys(useSiteIcons(null, true)), [], 'an old in-flight response cannot populate the shared cache');
  assert.equal(calls.length, beforeOff + 1, 're-enabling performs a fresh sync');
  await answer(beforeOff, { 'fresh.test': 'file:///fresh.png' });
  assert.equal(useSiteIcons(null)['fresh.test'], 'file:///fresh.png');
  assert.deepEqual(Object.keys(useSiteIcons(null, false)), [], 'Off hides even an already loaded icon');

  const dir = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
  const store = read(dir + 'browser/SiteIcons.kt');
  const prune = store.split('fun pruneSaved(')[1].split('\n    }')[0];
  assert.match(prune, /intersect\(existing\)/, 'Off can retain only previously saved hosts');
  assert.match(prune, /\?: oldFrequent/);
  assert.match(prune, /if \(.*== oldBookmarks && .*== oldFrequent\) return/);
  assert.match(prune, /existing - .* - .*\) \{/);
  assert.match(prune, /delete\(context, file\)/);
  assert.doesNotMatch(prune, /pending|readBytes|\b(?:sync|write|keep|measure|offer|pageIcons)\(/, 'Off never reads or saves icons');
  const lookup = store.split('fun pageIcons(')[1].split('@Synchronized')[0];
  assert.match(lookup, /pending/);
  assert.match(lookup, /wanted\(context\)/);
  assert.doesNotMatch(lookup, /\.edit\(|\b(?:sync|prune|write|delete|keep|measure)\(/, 'page lookup cannot change saved icons');
  assert.match(store, /data:image\/png;base64,/);
  assert.match(store, /generation !=/);
  const tab = read('components/browser/TabWebView.tsx');
  assert.match(tab, /showSiteIcons=\{showSiteIcons\}/);
  assert.equal(read('modules/maglev-engine/src/MaglevBrowser.tsx').match(/showSiteIcons\?: boolean/g)?.length, 2);
  const module = read(dir + 'MaglevEngineModule.kt');
  const cleanupOnly = module.split('AsyncFunction("pruneSiteIcons")')[1].split('AsyncFunction(')[0];
  assert.match(cleanupOnly, /SiteIcons\.io\.execute[\s\S]*SiteIcons\.pruneSaved\(c, bookmarks, frequent\)/);
  assert.match(module, /Prop\("showSiteIcons"\)[^\n]+view\.showSiteIcons = value/);
  const view = read(dir + 'browser/MaglevBrowserView.kt');
  const props = view.split('fun applyProps()')[1].split('val u = pendingUrl')[0];
  const enable = view.split('private fun enableSiteIconsIfAllowed()')[1].split('\n    }')[0];
  assert.match(enable, /if \(showSiteIcons && mediaInspection && !privateMode && !privateDocument\) SiteIcons\.turnOn\(context\)/);
  assert.match(props, /enableSiteIconsIfAllowed\(\)/, 'enabling on a loaded tab does not require a new URL');
  assert.equal(view.match(/SiteIcons\.turnOn\(/g)?.length, 1, 'do not initialize icon downloads during construction');
  const offer = view.split('override fun onReceivedIcon')[1].split('SiteIcons.offer')[0];
  assert.match(offer, /!showSiteIcons/);
  for (const guard of ['privateDocument', 'privateMode', '!mediaInspection', 'pageForgotten', 'view !== webView', 'pageHost']) assert.ok(offer.includes(guard), guard);
  assert.match(read(dir + 'MaglevEngineModule.kt'), /AsyncFunction\("getPageIcons"\)/);
  console.log('Tab icon lookup, native wiring, clear, refresh, privacy guards and stale answers passed');
}

test().catch((error) => { console.error(error); process.exitCode = 1; });
