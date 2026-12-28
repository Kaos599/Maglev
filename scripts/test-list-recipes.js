#!/usr/bin/env node
// Exercise the real source check and Ext parser. Node signs test lists in memory and stands in for the Android verifier.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const { parseSourcesFile } = await import('../utils/lists/schema.ts');
  const { normalizeListPrefs } = await import('../utils/prefs/lists.ts');
  const { getAppliedFile, setAppliedFile } = await import('../utils/lists/store.ts');
  const { runListCheck, countChangedSources, SIGNATURE_URL } = await import('../utils/lists/check.ts');
  const { initialState, reduce, busy } = await import('../utils/lists/machine.ts');
  const recipe = { version: 1, tableClass: 'results_2', titleClass: 'result-name', idClass: 'id-link' };
  const known = new Set(['ext', 'other']);
  const file = (serial, value) => JSON.stringify({ schema: 1, serial, sources: { ext: { enabled: true, recipe: value } } });
  const entry = value => parseSourcesFile(file(1, value), known).file.sources.ext;
  assert.deepEqual(entry(recipe), { enabled: true, recipe });
  assert.equal(entry({ ...recipe, tableClass: 'a'.repeat(64) }).recipe.tableClass.length, 64);
  for (const bad of [null, [], 'table', {}, { ...recipe, version: 2 }, { ...recipe, script: 'ignored' },
    { ...recipe, titleClass: undefined }, { ...recipe, idClass: 1 }, { ...recipe, tableClass: '.results' },
    ...['', 'a b', 'a,b', 'a\nb', 'a[href]', 'a:has(b)', 'a'.repeat(65)].map(titleClass => ({ ...recipe, titleClass })),
  ]) assert.deepEqual(entry(bad), { enabled: true });
  const raw = JSON.stringify({ schema: 1, serial: 1, sources: { other: { recipe }, unknown: { recipe } }, subtitles: { ext: { recipe } } });
  const scoped = parseSourcesFile(raw, known, known).file;
  assert.deepEqual(scoped.sources, { other: {} });
  assert.deepEqual(scoped.subtitles, { ext: {} });
  console.log('PASS only Ext accepts a complete, bounded version 1 recipe');

  const { extRecipe, DEFAULT_EXT_RECIPE } = await import('../utils/search/extRecipe.ts');
  const { parse } = await import('../utils/search/providers/ext.ts');
  const ctx = { baseUrl: 'https://example.invalid', category: 'all', hideAdult: true, limit: 100 };
  const html = fs.readFileSync(path.join(__dirname, 'fixtures/search/ext_search.html'), 'utf8');
  const expected = parse(html, ctx);
  assert.equal(expected.length, 50);
  const updated = html.replaceAll('search-table', recipe.tableClass)
    .replaceAll('torrent-title-link', recipe.titleClass).replaceAll('search-magnet-btn', recipe.idClass);
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });

  async function deliver(serial, value, { tamper = false, failSave = false } = {}) {
    const body = file(serial, value);
    const sig = crypto.sign('sha256', Buffer.from(body), privateKey).toString('base64');
    let state = initialState;
    await runListCheck({
      known,
      net: async () => ({ connected: true, wifiOrEthernet: true, metered: false, vpn: false }),
      rules: () => ({ wifiOnly: false, vpnOnly: false }),
      fetch: async url => ({ ok: true, status: 200, text: async () => url === SIGNATURE_URL ? sig : body + (tamper ? ' ' : '') }),
      verify: async (text, proof) => crypto.verify('sha256', Buffer.from(text), publicKey, Buffer.from(proof, 'base64')),
      appliedSerial: () => getAppliedFile()?.serial ?? 0,
      recordSourcesCurrent: () => true,
      apply: next => {
        if (failSave) throw new Error('disk full');
        const changed = countChangedSources(getAppliedFile(), next);
        setAppliedFile(next);
        return changed;
      },
      dispatch: event => (state = reduce(state, event)),
      isBusy: part => busy(state, part),
    }, { manual: true, part: 'sources' });
    return state.sources;
  }

  assert.deepEqual(extRecipe(), DEFAULT_EXT_RECIPE);
  assert.deepEqual(await deliver(2, recipe), { kind: 'applied', changed: 1 });
  assert.deepEqual(extRecipe(), recipe);
  const saved = JSON.stringify({ sourcesFile: getAppliedFile() });
  setAppliedFile(null);
  assert.deepEqual(extRecipe(), DEFAULT_EXT_RECIPE);
  setAppliedFile(normalizeListPrefs(JSON.parse(saved)).sourcesFile);
  assert.deepEqual(extRecipe(), recipe);
  assert.deepEqual(await deliver(3, undefined, { tamper: true }), { kind: 'rejected', why: 'signature' });
  assert.deepEqual(await deliver(1), { kind: 'rejected', why: 'serial' });
  assert.deepEqual(await deliver(2), { kind: 'unchanged' });
  assert.deepEqual(await deliver(3, undefined, { failSave: true }), { kind: 'failed', why: 'storage' });
  assert.deepEqual(extRecipe(), recipe);
  console.log('PASS signed update survives restart, stale or invalid deliveries and storage failure');
  assert.deepEqual(parse(updated, ctx), expected);
  assert.deepEqual(parse(html, ctx), expected);
  assert.deepEqual(await deliver(3, { ...recipe, version: 2 }), { kind: 'applied', changed: 1 });
  assert.deepEqual(extRecipe(), DEFAULT_EXT_RECIPE);
  assert.deepEqual(parse(html, ctx), expected);
  assert.deepEqual(await deliver(4, recipe), { kind: 'applied', changed: 1 });
  assert.deepEqual(await deliver(5), { kind: 'applied', changed: 1 });
  assert.deepEqual(extRecipe(), DEFAULT_EXT_RECIPE);
  console.log('PASS signed class changes preserve all 50 rows and a newer unsupported recipe restores built-ins');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
