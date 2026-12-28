#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function testFoundIdentity() {
  const { dedupeByUrl, selectStream, followStreamPage, withPlayerTitle } = await import('../components/browser/foundFilter.ts');
  const { visibleFound } = await import('../components/browser/foundDismiss.ts');
  const item = (id, url, over = {}) => ({ id, url, kind: 'video', mime: 'application/vnd.apple.mpegurl', ext: 'm3u8',
    name: 'master.m3u8', source: 'network', stream: 'hls', pageUrl: 'https://page.invalid/watch', pageTitle: '', ...over });
  const urls = [
    'https://media.invalid/master.m3u8?sig=a%2Fb&utm_source=one&&range=0-9',
    'https://media.invalid/master.m3u8?sig=a%2Fb&utm_source=two&&range=0-9',
    'https://media.invalid/master.m3u8?sig=a%2Fb&utm_source=one&range=0-9',
    'https://media.invalid/master.m3u8?range=0-9&sig=a%2Fb&utm_source=one&&',
  ];
  const rows = urls.map((u, i) => item(String(i), u));
  assert.deepEqual(dedupeByUrl(rows).map(x => x.url), urls, 'signed query bytes select distinct requests');
  assert.deepEqual(visibleFound(rows, new Set()).map(x => x.url), urls, 'the tray preserves every unproven stream');
  assert.equal(selectStream(rows[1], 'tab', { url: rows[1].pageUrl, documentId: 'doc' }).url, urls[1]);
  const page = { url: rows[1].pageUrl, documentId: 'doc', title: 'First' };
  const a = selectStream(rows[1], 'tab', page);
  const b = selectStream(rows[1], 'tab', page);
  assert(a.selectionOccurrence && b.selectionOccurrence && a.selectionOccurrence !== b.selectionOccurrence, 'each explicit selection gets its own opaque owner');
  assert.deepEqual(Object.keys(a.selectionOccurrence), [], 'the owner does not contain the request or page');
  assert.strictEqual(followStreamPage(a, 'tab', { ...page, title: 'New' }, false).selectionOccurrence, a.selectionOccurrence, 'a title update preserves the owner');
  assert.strictEqual(withPlayerTitle(a, 'tab', 'doc', [{ ...rows[1], playerTitle: 'Player' }]).selectionOccurrence, a.selectionOccurrence, 'a player title preserves the owner');

  assert.equal(dedupeByUrl([rows[0], item('same', urls[0] + '#fragment')]).length, 1, 'an exact request duplicate is one row');
  const files = [item('f1', 'https://media.invalid/file.mp4?utm_source=one', { stream: null }),
    item('f2', 'https://media.invalid/file.mp4?utm_source=two', { stream: null })];
  assert.equal(dedupeByUrl(files).length, 1, 'unrelated file-list behavior remains unchanged');
  const plain = item('file', 'https://media.invalid/manifest?utm_source=one', { stream: null });
  const stream = item('stream', 'https://media.invalid/manifest');
  assert.equal(dedupeByUrl([plain, stream]).length, 2, 'a file tracking key cannot hide a different HLS request');
  const { probeStreamWithAgents } = await import('../components/browser/streamProbe.ts');
  const probes = [];
  const selected = urls[0];
  const outcome = await probeStreamWithAgents({
    headersFor: async () => ({}),
    probeStream: async url => { probes.push(url); return { ok: false, code: 'LINK_REFUSED' }; },
    cookieFor: async () => null,
    resolveFreshStreamLink: async () => ({ ok: true, url: urls[1], userAgent: 'ua' }),
  }, { url: selected, pageUrl: 'https://page.invalid/watch', isPrivate: false, userAgents: ['ua'], settingsUa: 'ua' });
  assert.deepEqual(probes, [selected], 'a different signed query is never probed as the selected stream');
  assert.equal(outcome.url, selected, 'refusal keeps the selected address');
  const signed = 'https://cdn.test/title42/main.m3u8?q=720&expires=1700000000&sig=aaaaaaaaaaaaaaaa';
  const rotated = signed.replace('1700', '1800').replace('aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb');
  for (const candidate of [rotated, rotated.replace('720', '1080'), rotated.replace('title42', 'title43'),
    rotated.replace('1800', '1600'), rotated.replace('cdn.test', 'other.test')]) {
    const requests = [];
    await probeStreamWithAgents({
      headersFor: async () => ({}),
      probeStream: async url => { requests.push(url); return { ok: false, code: 'LINK_REFUSED' }; },
      cookieFor: async () => null,
      resolveFreshStreamLink: async () => ({ ok: true, url: candidate, userAgent: 'ua' }),
    }, { url: signed, pageUrl: 'https://page.invalid/watch', isPrivate: false, userAgents: ['ua'], settingsUa: 'ua' });
    assert.deepEqual(requests, candidate === rotated ? [signed, rotated] : [signed]);
  }
  const add = fs.readFileSync(path.join(__dirname, '../app/add-download.tsx'), 'utf8');
  assert.equal((add.match(/setStreamItem\(selectStream\(/g) ?? []).length, 2, 'both direct-entry paths assign an occurrence');
  const view = fs.readFileSync(path.join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt'), 'utf8');
  const start = view.indexOf('    private fun onDownload(');
  const end = view.indexOf('\n    private fun kindFromMime', start);
  const callback = view.slice(start, end);
  assert(start >= 0 && end > start);
  assert.match(callback, /"url" to url\b/, 'the download event uses the original request');
  assert.match(callback, /FoundClassifier\.item\(url, c, "download"/, 'the found item receives the original request');
  assert.match(callback, /PageScan\.classifyDownload\(url, cleanMime\)/, 'the callback classifies disguised HLS without overriding known files');
  console.log('browser found identity: passed');
}

module.exports = testFoundIdentity;
if (require.main === module) testFoundIdentity().catch(e => { console.error(e); process.exitCode = 1; });
