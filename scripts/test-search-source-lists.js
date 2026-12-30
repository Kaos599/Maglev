const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

(async () => {
  const { normalizeLists, saveList, deleteList, listSources, sourceKey, canWatchSources, searchCategories } = await import('../utils/search/sourceLists.ts');
  globalThis.listStorage = { value: null, full: false };
  require('node:module').registerHooks({
    load(url, ctx, next) {
      if (!url.endsWith('/utils/prefs/kv.ts')) return next(url, ctx);
      return { format: 'module', shortCircuit: true, source: `
        export const kvGetDurable = () => globalThis.listStorage.value;
        export const kvSetDurable = (_, value) => {
          if (globalThis.listStorage.full) throw Error('full');
          globalThis.listStorage.value = value;
        };
      ` };
    },
  });
  const { readLists, writeLists } = await import('../utils/prefs/sourceLists.ts');
  const { eligibleProviders, searchAll } = await import('../utils/search/aggregate.ts');
  assert.deepEqual(normalizeLists(null), []);
  const one = { name: 'Books', ids: ['local', 'missing', 'off'] };
  const two = { name: 'Movies', ids: ['movies'] };
  assert.deepEqual(normalizeLists([null, {}, { name: ' ', ids: ['a'] }, { name: ' Books ', ids: [...one.ids, 'local', 2] }, { name: 'books', ids: ['other'] }]), [one]);
  const lists = saveList(saveList([], null, one), null, two);
  assert.deepEqual(lists, [one, two]);
  assert.equal(saveList(lists, null, { ...two, name: 'BOOKS' }), null);
  assert.equal(saveList(lists, one.name, { ...one, ids: [] }), null);
  assert.equal(saveList(lists, one.name, { ...one, name: ' ' }), null);
  assert.deepEqual(saveList(lists, one.name, { ...one, name: 'New' }), [{ ...one, name: 'New' }, two]);
  assert.deepEqual(deleteList(lists, one.name), [two]);
  writeLists(lists);
  assert.deepEqual(readLists(), [one, two]);
  globalThis.listStorage.full = true;
  assert.throws(() => writeLists([]));
  assert.deepEqual(readLists(), lists);
  globalThis.listStorage.value = 'corrupt';
  assert.equal(readLists(), null);
  const enabled = Object.freeze(['movies', 'local', 'missing', 'adultOnly']);
  assert.deepEqual(listSources(enabled, null), enabled);
  assert.deepEqual(listSources(enabled, one), ['local', 'missing']);
  assert.deepEqual(listSources(enabled, { ...one, ids: ['off'] }), []);
  const calls = [];
  const extraProviders = ['movies', 'local', 'off', 'adultOnly'].map(id => ({
    id, name: id, categories: [id === 'movies' ? 'movies' : 'books'], nsfw: id === 'adultOnly',
    mirrors: ['https://example.invalid'], search: async () => { calls.push(id); return []; },
  }));
  const opts = { enabled: listSources(enabled, { ...one, ids: [...one.ids, 'adultOnly'] }), extraProviders, adult: false };
  assert.deepEqual(eligibleProviders('movies', opts), []);
  assert.deepEqual(eligibleProviders('books', opts).map(p => p.id), ['local']);
  await searchAll('reading', 'books', opts);
  assert.deepEqual(calls, ['local']);
  assert.deepEqual(eligibleProviders('movies', { ...opts, enabled }).map(p => p.id), ['movies']);
  const prefs = { enabled: ['movies', 'books'], torznab: [], useFor: {}, mirrorOverride: {} };
  const site = { enabled: false, id: 'web:1', url: 'https://files.example' };
  const { setAppliedFile, getListsVersion } = await import('../utils/lists/store.ts');
  const initial = sourceKey(prefs, [], getListsVersion());
  setAppliedFile({ sources: { movies: { mirrors: ['https://new.example'] } } });
  assert.notEqual(sourceKey(prefs, [], getListsVersion()), initial);
  setAppliedFile(null);
  assert.equal(sourceKey(prefs, [site], 0), initial);
  assert.notEqual(sourceKey(prefs, [{ ...site, enabled: true }], 0), initial);
  assert.notEqual(sourceKey({ ...prefs, enabled: ['books'] }, [], 0), initial);
  assert.notEqual(sourceKey({ ...prefs, mirrorOverride: { movies: 'https://new.example' } }, [], 0), initial);
  assert.deepEqual(searchCategories(['all', 'books'], 'movies'), ['all', 'books', 'movies']);
  const books = [{ id: 'books' }];
  assert.equal(canWatchSources(one, books, 'books', books), false);
  assert.equal(canWatchSources(null, books, 'books', [{ id: 'other' }]), false);
  assert.equal(canWatchSources(null, [...books, site], 'all', books), false);
  assert.equal(canWatchSources(null, books, 'books', books), true);
  const mixed = { enabled: ['sukebei', 'torrentscsv'], adult: true, adultInAll: true };
  const adult = eligibleProviders('adult', mixed);
  const background = eligibleProviders('all', { ...mixed, adult: false });
  assert.ok(adult.length && background.length);
  assert.equal(canWatchSources(null, adult, 'adult', background), false);
  assert.equal(canWatchSources(null, eligibleProviders('all', mixed), 'all', background), false);
  assert.equal(canWatchSources(null, books, 'adult', books), false);
  const screen = readFileSync(require.resolve('../app/(tabs)/search.tsx'), 'utf8');
  const editor = readFileSync(require.resolve('../components/search/SourceLists.tsx'), 'utf8');
  const settings = readFileSync(require.resolve('../app/settings/search-providers.tsx'), 'utf8');
  const sheet = readFileSync(require.resolve('../components/search/SortFilterSheet.tsx'), 'utf8');
  assert.ok(settings.includes('<SourceLists title="Source lists"'), 'list editing belongs in Search sources');
  assert.match(editor, /footer=\{[\s\S]*label="Save"/);
  assert.match(editor, /<NamedChoices items=\{choices\} placeholder="Filter sources"/);
  assert.match(screen, /if \(needsSubmit \|\| trimmed.length < MIN_QUERY\)/);
  assert.match(screen, /if \(!watchable\) return/);
  assert.match(screen, /sourceKey\(prefs, savedWeb, listsVersion\)/);
  assert.match(screen, /sourceKey\(getSearchPrefs\(\), getWebSources\(\), getListsVersion\(\)\)/);
  assert.match(screen, /setTimeout\(\(\) => \{\s+if \(.*sourcesChanged\(providerKey\)/);
  assert.match(screen, /sourcesChanged\(providerKey\) \? undefined : searchAll/);
  assert.match(screen, /providerMap\(prefs, savedWeb\)/);
  assert.match(screen, /cParam === 'adult' && !prefs.adult/);
  assert.doesNotMatch(screen, /categories.includes\(prefs.lastCategory\) \?/);
  assert.doesNotMatch(screen, /<SourceLists\b|styles\.catRow/);
  assert.match(screen, /<SortFilterSheet[\s\S]*scope=\{[\s\S]*accessibilityLabel="Category"/);
  assert.ok(sheet.indexOf('{!sortFirst && scope}') > 0 && sheet.indexOf('{!sortFirst && scope}') < sheet.indexOf('{sortFirst ? scope : sortOptions}'));
  assert.ok(editor.includes('Find a list') && screen.includes('Find a list'));
  const { namedPage } = await import('../components/search/namedPage.ts');
  const large = Array.from({length: 250}, (_, i) => ({ name: 'List ' + i }));
  assert.deepEqual(namedPage(large, '  LIST 249 ', 8).rows, [large[249]]);
  assert.equal(namedPage(large, '', 8).pages, 32);
  assert.deepEqual(namedPage(large, '', 8, 31).rows, large.slice(248));
  assert.deepEqual(namedPage(large.slice(0, 7), '', 8, 31).rows, large.slice(0, 7));
  assert.doesNotMatch(settings, /useNamedPage|PageControls/, 'all source tabs scroll without pagers');
  for (const name of ['onList', 'offList', 'riskyList', 'checkList']) assert.ok(settings.includes('matching(' + name));
  const { createApp } = require('./lib/render-screen');
  const app = createApp({ params: { add: '1' } });
  await app.mount(app.React.createElement(app.use('app/settings/search-providers').default));
  for (const name of ['Project Gutenberg', 'LibriVox']) {
    assert.ok(app.find('PressableScale', p => p.accessibilityLabel?.startsWith(name + ',') && p.accessibilityLabel.includes('Files · Books')));
  }
  const sourceChoices = () => app.all('ListRow').map(row => row.title);
  assert.deepEqual(sourceChoices(), ['Directory', 'File search', 'Website shortcut', 'Import JSON', 'Connect Jackett or Prowlarr']);
  for (const [label, kind] of [['Directory', 'directory'], ['File search', 'search'], ['Website shortcut', 'website']]) {
    await app.run(() => app.find('ListRow', row => row.title === label).onPress());
    assert.equal(app.find('SegmentedControl', row => row.accessibilityLabel === 'Source type').value, kind);
    await app.run(() => app.find('Sheet', sheet => sheet.visible && sheet.title === 'Add web source').onClose());
  }
  await app.run(() => app.find('Button', b => b.label === 'Options').onPress());
  assert.ok(sourceChoices().includes('Show adult sources'));
  assert.ok(!sourceChoices().includes('Import JSON'));
  await app.run(() => app.find('Button', b => b.label === 'Lists').onPress());
  assert.ok(app.find('Sheet', sheet => sheet.visible && sheet.title === 'Source lists'));
  await app.unmount();
  assert.equal(namedPage(large, 'missing', 8).rows.length, 0);
  assert.equal(screen.match(/setSortOpen\(true\)/g)?.length, 1);
  assert.ok(screen.includes('subscribeListEdits') && screen.includes("authorized: ''"));
  assert.ok(screen.includes("setDraft") && sheet.includes('label="Apply"'));
  assert.doesNotMatch(screen.slice(screen.indexOf('scope={'), screen.indexOf('sort={draft.sort}')), /setActiveList|updatePrefs/);
  assert.match(screen, /setSourceFilter\(null\), \[trimmed, category, scopeKey\]/);
  const { subscribeListEdits, notifyListEdit, afterListEdit } = await import('../components/search/listEdits.ts');
  const edits = [];
  const unsubscribe = subscribeListEdits((previous, next) => edits.push([previous, next]));
  notifyListEdit(one.name, two);
  notifyListEdit(two.name, null);
  unsubscribe();
  notifyListEdit(two.name, one);
  assert.deepEqual(edits, [[one.name, two], [two.name, null]]);
  assert.match(screen, /searchAll\(trimmed, category, \{\s*\.\.\.current,\s*enabled: listSources\(/);
  assert.doesNotMatch(screen, /updatePrefs\(\{\s*enabled/);
  const input = { text: 'reading', authorized: 'was-enabled', fromWatch: false };
  const changed = { name: 'Books', ids: ['new'] };
  assert.equal(afterListEdit(null, one.name, changed, input), null);
  assert.equal(afterListEdit(one, two.name, changed, input), null);
  for (const next of [changed, { ...changed, name: 'Renamed' }, null]) {
    assert.deepEqual(afterListEdit(one, one.name, next, input), {
      list: next, input: { text: next ? input.text : '', authorized: '', fromWatch: false },
    });
  }
  console.log('PASS search source lists, persistence, source eligibility and dispatch');
})().catch(error => { console.error(error); process.exitCode = 1; });
