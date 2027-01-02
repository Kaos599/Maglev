#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function testFoundIdentity() {
  const { dedupeByUrl, selectStream, followStreamPage, withPlayerTitle, mergeFound, isInstaller } = await import('../components/browser/foundFilter.ts');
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
  const unnamed = item('file', 'https://media.invalid/export', { kind: 'other', ext: null, stream: null, name: 'export' });
  for (const stream of ['dash', 'hls']) {
    const text = { ...unnamed, ext: 'txt', size: 512 };
    const playlist = { ...text, kind: 'video', stream, size: null };
    assert.equal(mergeFound([text], [playlist])[0].size, null, 'promotion discards the earlier text response length');
  }
  const named = { ...unnamed, kind: 'document', ext: 'pdf', name: 'Manual.pdf', declaredName: true };
  assert.deepEqual(mergeFound([unnamed], [named]), [named], 'a later native filename hint enriches the existing row');
  assert.equal(isInstaller({ ext: 'pdf', name: 'setup.apks' }), true, 'a known path ending cannot suppress a filename warning');
  assert.equal(isInstaller({ ext: 'apk', name: 'manual.pdf' }), true, 'a filename hint cannot suppress a path warning');
  const explicit = { ...named, explicitDownload: true, url: unnamed.url + '?range=full&sig=a%2Fb' };
  assert.equal(mergeFound([unnamed], [explicit])[0].url, explicit.url);
  assert.equal(dedupeByUrl([explicit, { ...explicit, url: explicit.url.replace('range=full', 'range=part') }]).length, 2);
  assert.equal(isInstaller({ ext: 'm3u8', name: 'master.m3u8', installer: true }), true);
  const typed = { ...unnamed, kind: 'document', ext: 'pdf', mime: 'application/pdf', explicitDownload: true };
  assert.deepEqual(mergeFound([{ ...unnamed, explicitDownload: true }], [typed]), [typed]);
  const encoded = { ...named, url: 'https://media.invalid/manual%2epdf?range=full&sig=a&&' };
  assert.equal(dedupeByUrl([encoded, { ...encoded, url: encoded.url.slice(0, -2) }]).length, 2);
  const tracked = { ...unnamed, url: unnamed.url + '?utm_source=page' };
  assert.equal(dedupeByUrl([tracked, { ...typed, installer: true }]).length, 2);
  const dash = { ...unnamed, stream: 'dash', ext: 'mpd', url: explicit.url + '&&' };
  assert.equal(mergeFound([unnamed], [dash])[0].url, dash.url);
  assert.equal(dedupeByUrl([dash, { ...dash, url: explicit.url }]).length, 2);
  const existingVideo = { ...unnamed, kind: 'video' };
  assert.equal(mergeFound([existingVideo], [{ ...unnamed, declaredName: true }])[0].kind, 'video');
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
  for (const ext of ['mpd', 'm3u8']) {
    const url = 'https://cdn.test/title/main.' + ext;
    let attempts = 0;
    const latest = { ok: false, code: 'STREAM_UNSUPPORTED', mediaStage: 'root', mediaReason: 'unsupported' };
    const result = await probeStreamWithAgents({
      headersFor: async () => ({}),
      probeStream: async () => ++attempts === 1 ? { ok: false, code: 'LINK_REFUSED', httpStatus: 403 } : latest,
      cookieFor: async () => null,
      resolveFreshStreamLink: async () => ({ ok: true, url, userAgent: 'ua' }),
    }, { url, pageUrl: 'https://page.invalid/watch', isPrivate: false, userAgents: ['ua'], settingsUa: 'ua' });
    assert.equal(result.res, latest, 'an earlier refusal cannot mask the latest manifest result');
  }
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
  const exportDone = callback.indexOf('loading = false');
  for (const kind of ['fromBlobDownload(', 'fromDataDownload(']) {
    assert(callback.indexOf(kind) >= 0 && callback.indexOf(kind) < exportDone, 'a slow export consumes its tap before loading clears');
  }
  const ordinary = callback.slice(callback.indexOf('val norm ='));
  assert(ordinary.indexOf('DownloadRules.tapped(') >= 0 && ordinary.indexOf('DownloadRules.tapped(') < ordinary.indexOf('loading = false'),
    'a slow download still sees its in-flight tap');
  assert.match(callback, /"url" to url\b/, 'the download event uses the original request');
  assert.match(callback, /FoundClassifier\.item\(url, c, "download"/, 'the found item receives the original request');
  assert.match(callback, /PageScan\.classifyDownload\(url, cleanMime\)/, 'the callback classifies disguised HLS without overriding known files');
  const browser = path.join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine/browser');
  const scan = fs.readFileSync(path.join(browser, 'PageScan.kt'), 'utf8');
  const classifier = fs.readFileSync(path.join(browser, 'FoundClassifier.kt'), 'utf8');
  assert(scan.slice(scan.indexOf('internal fun classifyDownload'), scan.indexOf('fun toItem(')).includes('it.stream != null'), 'download fallback accepts both playlist types');
  assert(classifier.includes('size = if (c.stream == null) size else null'), 'manifest length is not the video length');
  console.log('browser found identity: passed');
}

module.exports = testFoundIdentity;
if (require.main === module) testFoundIdentity().catch(e => { console.error(e); process.exitCode = 1; });
