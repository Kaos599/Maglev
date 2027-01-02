#!/usr/bin/env node
// The compiled modules run with the same guarded redirect loop as the phone. Only the transport and storage are replaced.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
process.removeAllListeners('warning');

function load(file, imports) {
  const entry = path.resolve(__dirname, '..', file);
  const { outputText } = ts.transpileModule(fs.readFileSync(entry, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  const result = {};
  new Function('require', 'exports', outputText)(id => imports[id] ?? require(path.resolve(path.dirname(entry), id)), result);
  return result;
}

async function main() {
  const agg = await import('../utils/search/aggregate.ts');
  const calls = [];
  let html = [
    '<!-- <a href="ghost.pdf"> -->',
    '<script>let a = \'<a href="ghost.pdf">\'</script>',
    '<a href="javascript:alert(1)">', '<a href="http://files.example/book.pdf">',
    '<a href="https://127.0.0.1/book.pdf">', '<a href="//other.example/book.pdf">',
    '<a href="https://me@files.example/book.pdf">', '<a href="book.html">', '<a href="book.torrent">',
    '<a href="book%2Ffake.zip">', '<a href="book%E2%80%AEfdp.zip">',
    '<a href="book%20one.pdf">a</a>', '<a href="book%20one.pdf#fragment">',
    '<a href="/other.zip">b</a>', '<a href="Book.two.epub">c</a>',
  ].join('');
  let response = () => new Response(html, { headers: { 'content-type': 'text/html' } });
  const guard = load('utils/guardedFetch.ts', {
    'expo/fetch': { fetch: async (url, init) => { calls.push({ url, init }); return response(); } },
  });
  const web = load('utils/search/web.ts', { '../guardedFetch.ts': guard });
  const site = { kind: 'directory', url: 'https://files.example/books/', name: 'Books', enabled: true, id: 'web:books' };
  const search = { ...site, kind: 'search', url: 'https://files.example/find?q={query}', id: 'web:find' };
  for (const url of ['http://a.example/', 'https://127.1/', 'https://0x7f000001/', 'https://[::1]/', 'https://x.local/',
    'https://files.example@host.example/', 'https://files.example/?token=k', 'https://files.example/#x',
    'https://files.example\\@x.example/', 'https://files.example/{query}']) {
    assert.equal(web.validWebAddress('directory', url), false, url);
  }
  for (const url of ['https://{query}.example/', 'https://files.example/', 'https://files.example/?q={query}&key=bad',
    'https://files.example/find?q={query}{query}', 'https://files.example/?q={query}#x']) {
    assert.equal(web.validWebAddress('search', url), false, url);
  }
  const ctx = { baseUrl: 'https://unexpected.example', limit: 5, signal: new AbortController().signal, hideAdult: true };
  const provider = web.createWebProvider(site);
  const rows = await provider.search('book', 'all', 1, ctx);
  assert.deepEqual(rows.map(r => r.name), ['book one.pdf', 'Book.two.epub']);
  assert.equal(calls[0].url, site.url);
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.redirect, 'manual');
  assert.equal(rows[0].magnet, '');
  assert.deepEqual(agg.directAddRoute(rows[0]), { pathname: '/add-download', params: { source: site.url + 'book%20one.pdf' } });
  assert.equal((await provider.search('book', 'all', 1, { ...ctx, limit: 1 })).length, 1);
  html = '<a href=book-before.pdf><base target="_blank"><template><template></template><a href=book-hidden.pdf>' +
    '<base href="/hidden/"></template><BASE href=/assets/><base href="/ignored/">' +
    '<a title=" href=book-ghost.zip " href=book-real.zip><a href="book-two.zip">';
  const urls = async () => (await provider.search('book', 'all', 1, ctx)).map(r => r.directUrl);
  assert.deepEqual(await urls(), ['book-before.pdf', 'book-real.zip', 'book-two.zip'].map(f => 'https://files.example/assets/' + f));
  html = '<base href="//outside.example/assets/"><a href="book.pdf"><a href="/book.zip">' +
    '<a href="https://files.example/local-book.pdf"><base href="/local/">';
  assert.deepEqual(await urls(), ['https://files.example/local-book.pdf']);
  html = '<base href="../files/"><a href=book.pdf><a href=book.pdf#another>';
  assert.deepEqual(await urls(), ['https://files.example/files/book.pdf']);
  assert.deepEqual((await provider.search('book '.repeat(5000), 'all', 1, ctx)).map(r => r.name), ['book.pdf']);
  html = '<base href=""><base href="/ignored/"><a href="book.pdf">';
  assert.deepEqual(await urls(), [site.url + 'book.pdf']);
  html = '<base href="https://["><a href="book.pdf">';
  assert.deepEqual(await urls(), []);
  html = '<a href="ubuntu.iso">Download</a>';
  const remote = web.createWebProvider(search);
  await remote.search('a +&/#', 'all', 1, ctx);
  assert.equal(calls.at(-1).url, 'https://files.example/find?q=a%20%2B%26%2F%23');
  assert.deepEqual(await remote.search('private', 'adult', 1, ctx), []);
  const extra = load('components/search/extra.ts', {
    '../../utils/search/aggregate': agg, '../../utils/prefs/search': {}, '../../utils/search/web': web,
  });
  assert.deepEqual(await extra.loadExtraProviders([]), []);
  assert.equal((await extra.loadExtraProviders([], undefined, [site, { ...search, enabled: false }])).length, 1);
  const shortcut = { ...site, kind: 'website', id: 'web:website', url: 'https://files.example/find?q={query}' };
  const beforeShortcuts = calls.length;
  assert.equal(web.validWebAddress('website', shortcut.url), true);
  assert.equal(web.validWebAddress('website', 'https://localhost/search?q={query}'), false);
  assert.deepEqual(await extra.loadExtraProviders([], undefined, [shortcut]), []);
  assert.deepEqual(extra.buildExtraProviders([], [shortcut]), []);
  const targets = web.websiteSearchTargets([site, search, shortcut, { ...shortcut, id: 'web:off', enabled: false }]);
  assert.deepEqual(targets.map(({ id, host }) => [id, host]), [[shortcut.id, 'files.example'], ['youtube', 'www.youtube.com']]);
  assert.deepEqual(web.websiteSearchAction(targets[0], ' a +&/# '), {
    kind: 'page', destination: 'browser', url: 'https://files.example/find?q=a%20%2B%26%2F%23',
  });
  assert.deepEqual(web.websiteSearchAction(targets[1], 'public films'), {
    kind: 'page', destination: 'youtube', url: 'https://www.youtube.com/results?search_query=public%20films',
  });
  assert.equal(web.websiteSearchAction(targets[0], '  '), null);
  assert.equal(web.websiteSearchAction(targets[0], '\ud800'), null);
  assert.throws(() => web.createWebProvider(shortcut));
  assert.throws(() => web.createWebProbe(shortcut));
  assert.equal(calls.length, beforeShortcuts);
  const keyReads = [];
  await extra.loadExtraProviders([{id: 'private-index', name: 'Index', categories: [], url: 'https://index.example'}], async id => {
    keyReads.push(id);
    return '';
  });
  assert.deepEqual(keyReads, ['private-index']);
  assert.deepEqual(agg.eligibleProviders('all', { enabled: [site.id], extraProviders: await extra.loadExtraProviders([]) }), []);
  const probe = await agg.testProvider(search.id, { extraProviders: [web.createWebProbe(search)] });
  assert.ok(probe.ok && probe.count > 0);
  assert.match(probe.message, /filename.*ubuntu/i);
  assert.equal(calls.at(-1).url, 'https://files.example/find?q=ubuntu');
  html = '<a href="logo.png">Home</a>';
  const logo = await agg.testProvider(search.id, { extraProviders: [web.createWebProbe(search)] });
  assert.equal(logo.count, 0);
  assert.doesNotMatch(logo.message, /Working/);
  assert.equal((await agg.testProvider(search.id, { extraProviders: [remote] })).count, 0);
  html = '<a href="book%26copy%3B.pdf">book</a>';
  const literal = await provider.search('book', 'all', 1, ctx);
  assert.equal(agg.mergeResults(literal, [site.id])[0].name, 'book&copy;.pdf');
  for (const location of ['http://files.example/', 'https://other.example/', 'https://127.0.0.1/', '/another']) {
    const before = calls.length;
    response = () => new Response(null, { status: 302, headers: { location } });
    await assert.rejects(provider.search('book', 'all', 1, ctx));
    assert.equal(calls.length, before + 1);
  }
  response = () => new Response('a'.repeat(1024 * 1024 + 1), { headers: { 'content-type': 'text/html' } });
  await assert.rejects(provider.search('book', 'all', 1, ctx));
  let saved = null;
  let unreadable = false;
  const store = () => load('utils/prefs/webSources.ts', {
    react: require('react'), '../search/web.ts': web,
    './kv.ts': { kvGetDurable: () => { if (unreadable) throw Error(); return saved; }, kvSetDurable: (_, value) => { saved = value; } },
  });
  for (const fields of [{ name: 'zero\u200bwidth' }, { url: 'https://invalid..example/' },
    { url: 'https://-bad.example/' }, { url: 'https://files.example/\u200f' }]) {
    assert.throws(() => store().addWebSource({ ...site, ...fields }), /Check/);
  }
  for (const url of ['https://files.example/%E2%80%8B', 'https://files.example/test\u200d']) {
    assert.equal(web.validWebAddress('directory', url), false, url);
  }
  assert.throws(() => store().addWebSource({ ...site, name: ' \u200d\u200c ' }), /Check/);
  for (const name of ['Family 👩‍👩‍👧', 'کتاب‌ها']) {
    saved = JSON.stringify([{ ...site, name }]);
    assert.deepEqual(store().getWebSources(), [{ ...site, name }], 'keep meaningful joining characters in names');
  }
  saved = null;
  const root = { ...site, url: 'https://FILES.example' };
  const alias = { ...site, id: 'web:other', enabled: false, url: 'https://files.example/' };
  saved = JSON.stringify([alias, root, { ...search, name: 'zero\u200bwidth' }]);
  const existing = store();
  assert.deepEqual(existing.getWebSources(), [alias, root], 'loading keeps saved aliases and their consent');
  const aliases = extra.buildExtraProviders([], [{ ...alias, enabled: true }, root]);
  const eligible = enabled => agg.eligibleProviders('all', { enabled, extraProviders: aliases }).map(p => p.id);
  assert.deepEqual(eligible([alias.id, root.id]), [alias.id], 'one address is requested once');
  assert.deepEqual(eligible([root.id]), [root.id], 'an enabled alias remains usable');
  existing.toggleWebSource(alias.id, true);
  assert.deepEqual(existing.getWebSources().map(row => row.id), [alias.id, root.id], 'turning on one alias keeps both identities');
  assert.throws(() => existing.addWebSource(root), /already/);
  saved = null;
  const prefs = store();
  prefs.addWebSource(site);
  assert.deepEqual(prefs.enabledWebIds(prefs.getWebSources()), []);
  const added = prefs.getWebSources()[0];
  assert.throws(() => prefs.addWebSource(site));
  prefs.toggleWebSource(added.id, true);
  assert.deepEqual(prefs.enabledWebIds(store().getWebSources()), [added.id]);
  prefs.toggleWebSource(added.id, false);
  assert.deepEqual(prefs.enabledWebIds(store().getWebSources()), []);
  prefs.removeWebSource(added.id);
  assert.deepEqual(store().getWebSources(), []);
  const source = ({ kind, name, url }) => ({ kind, name, url });
  const pack = sources => JSON.stringify({ version: 1, sources });
  const definitions = [source(site), { ...source(shortcut), name: 'Library' }];
  let closed = 0;
  let bytes = new TextEncoder().encode(pack(definitions));
  const reader = load('utils/search/webFile.ts', {
    'expo-file-system': {
      FileMode: { ReadOnly: 'r' },
      File: class {
        open(mode) {
          assert.equal(mode, 'r');
          return { readBytes: async n => bytes.slice(0, n), size: bytes.length, close: () => { closed++; } };
        }
      },
    },
  });
  const uri = 'content://documents/web.json';
  assert.equal(await reader.readWebFile(uri), pack(definitions));
  await assert.rejects(reader.readWebFile('https://files.example/origin.json'));
  bytes = new Uint8Array(32769);
  await assert.rejects(reader.readWebFile(uri));
  assert.equal(closed, 2);
  const sourceSheet = fs.readFileSync(path.join(__dirname, '../components/search/WebSources.tsx'), 'utf8');
  assert.match(sourceSheet, /onBack=\{backToList\}/, 'Back unwinds the source editor before closing Web sources');
  const searchScreen = fs.readFileSync(path.join(__dirname, '../app/(tabs)/search.tsx'), 'utf8');
  const previewSheet = fs.readFileSync(path.join(__dirname, '../components/search/ResultPreviewSheet.tsx'), 'utf8');
  assert.doesNotMatch(searchScreen, /<Sheet visible=\{!!confirm\}/, 'risky warning shares the result preview window');
  assert.match(searchScreen, /warning=\{confirm \?/, 'risky warning is passed to the preview');
  assert.match(previewSheet, /if \(warningReason\.current !== null\)/, 'warning keeps its content while the preview closes');
  const providerRow = fs.readFileSync(path.join(__dirname, '../components/search-providers/ProviderRow.tsx'), 'utf8');
  assert.match(providerRow, /useNarrowText\(\)/, 'source notes adapt to large text');
  assert.match(previewSheet, /useNarrowText\(\)/, 'preview actions adapt to large text');
  const torznabSheet = fs.readFileSync(path.join(__dirname, '../components/search-providers/TorznabSheet.tsx'), 'utf8');
  assert.match(torznabSheet, /autoCorrect: false, autoCapitalize: 'none'/, 'API keys do not use keyboard corrections');
  const original = saved;
  const prior = calls.length;
  for (const host of ['.', 'a..example', '-a.example', 'a-.example', '.example.org', 'test.example.',
    'x'.repeat(64) + '.example', Array(4).fill('x'.repeat(63)).join('.')]) {
    assert.throws(() => prefs.previewWebSources(pack([{ ...source(site), url: 'https://' + host + '/docs/' }])), /source 1/, host);
  }
  const maximumLabel = { ...source(site), url: 'https://' + 'a'.repeat(63) + '.example/' };
  assert.deepEqual(prefs.previewWebSources(pack([maximumLabel])), [maximumLabel]);
  const preview = prefs.previewWebSources(pack(definitions));
  assert.deepEqual(preview, definitions);
  assert.equal(saved, original);
  for (const rejected of [
    '', '{', pack([]), pack([null]), pack([site]), pack([...definitions, source(site)]),
    pack(Array(13).fill(source(site))), JSON.stringify({ version: 2, sources: definitions }),
    JSON.stringify({ version: 1, sources: definitions, script: 'no' }),
    ...[{ enabled: true }, { id: 'forged' }, { cookie: 'no' }, { script: 'no' }, { kind: 'x' },
      { url: 'https://127.1/a' }, { url: 'https://user@site.example' }, { url: 'https://a.example/?key=x' },
      { name: 'a\u202eb' }, { name: '' }, { name: 123 }].map(fields => pack([source(shortcut), { ...source(site), ...fields }])),
  ]) assert.throws(() => prefs.previewWebSources(rejected));
  assert.equal(saved, original);
  const writeFails = load('utils/prefs/webSources.ts', {
    react: require('react'), '../search/web.ts': web,
    './kv.ts': { kvGetDurable: () => saved, kvSetDurable: () => { throw Error(); } },
  });
  assert.throws(() => writeFails.importWebSources(preview));
  assert.deepEqual(writeFails.getWebSources(), []);
  prefs.importWebSources(preview);
  const imported = store().getWebSources();
  assert.deepEqual(imported.map(source), definitions);
  assert(imported.every(row => row.enabled === false));
  assert.equal(new Set(imported.map(row => row.id)).size, definitions.length);
  assert.equal(calls.length, prior);
  assert.throws(() => prefs.importWebSources(preview), /already/);
  assert.deepEqual(store().getWebSources(), imported);
  const twelve = Array.from({ length: 12 }, (_, i) => ({ ...source(site), url: site.url + i + '/' }));
  assert.throws(() => prefs.previewWebSources(pack(twelve)), /12/);
  saved = '[]';
  const changed = store();
  const pending = changed.previewWebSources(pack(twelve));
  changed.addWebSource(site);
  assert.throws(() => changed.importWebSources(pending), /12/);
  assert.deepEqual(store().getWebSources().map(source), [source(site)]);
  saved = JSON.stringify([{ ...site, url: 'https://localhost/' }, { ...search, enabled: 'yes' }, null]);
  assert.deepEqual(store().getWebSources(), []);
  saved = JSON.stringify([shortcut]);
  const websitePrefs = store();
  assert.deepEqual(websitePrefs.getWebSources(), [shortcut]);
  assert.deepEqual(websitePrefs.enabledWebIds(websitePrefs.getWebSources()), []);
  saved = JSON.stringify([site]);
  unreadable = true;
  const recovery = store();
  assert.deepEqual(recovery.getWebSources(), []);
  assert.equal(recovery.webSourcesUnavailable(), true);
  assert.throws(() => recovery.addWebSource(search));
  assert.equal(saved, JSON.stringify([site]));
  unreadable = false;
  recovery.retryWebSources();
  assert.equal(recovery.webSourcesUnavailable(), false);
  assert.deepEqual(recovery.getWebSources(), [site]);
  console.log('Web sources passed address, privacy, directory, Add, probe, redirect, size, import and storage checks.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
