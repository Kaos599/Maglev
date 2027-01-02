#!/usr/bin/env node
const assert = require('node:assert/strict');
const { pageScript } = require('./lib/capture-page');

const source = pageScript();
assert.match(source, /window\.MaglevScan/);
assert.doesNotMatch(source, /\$(scanExtra|after|frame|max|post|PLAYER_TITLE_JS|nonce)\b/);

const path = require('node:path');
const { spawnSync } = require('node:child_process');
const cli = path.join(__dirname, 'capture-rules.js');

/** Verify exit codes and redaction on both output channels. */
function invoke(input, valid = true) {
  const child = spawnSync(process.execPath, [cli, '--stdin'], { input, encoding: 'utf8' });
  assert.doesNotMatch(child.stdout + child.stderr, /canary|example\.org|https?:|private\.m3u8/i);
  if (valid) {
    assert.equal(child.status, 0);
    return JSON.parse(child.stdout);
  }
  assert.equal(child.status, 2);
  assert.equal(child.stdout, '');
}

const replay = links => invoke(JSON.stringify(links));
const { reports, rows } = replay([
  '/private.m3u8?token=canary',
  './private.m3u8?token=canary',
  '/private.m3u8?token=canary2',
  '/preview?label=fake.pdf',
  '/photo.jpg',
  '/segment.ts',
  'blob:https://example.org/file.pdf',
  'https://example.org/path/BOOK.PDF#canary',
  '/file.mp4.html',
  'https://[canary',
  '/' + 'x'.repeat(2050) + '.pdf',
  '/installer.apk',
  '/stream.mpd',
]);
assert.equal(reports, 5);
assert.deepEqual(rows.map(r => r.reason), [
  'reported', 'duplicate', 'reported', 'query-or-fragment-only', 'excluded', 'excluded',
  'non-web', 'reported', 'unrecognized', 'invalid', 'too-long', 'reported', 'reported',
]);
assert.equal(rows[0].type, 'hls');
assert.equal(rows[1].slot, null);
assert.equal(rows[2].slot, 2);
assert.equal(rows[7].type, 'document');
assert.equal(rows[11].installer, true);
assert.equal(rows[12].type, 'dash');

const watch = replay(['/watch/m3u8?x=1', 'WATCH/m3u8/', '/a/watch/m3u8', '/?next=/watch/m3u8', '/watch/m3u8/ads', 'https://watch/m3u8']);
assert.equal(watch.reports, 3);
assert.deepEqual(watch.rows.map(row => row.type), ['hls', 'hls', 'hls', null, null, null]);

// URL normalization drops trailing spaces. Only links that passed the scanner's raw check can own a report.
const aliases = replay(['/a.pdf ', '/a.pdf', '/a.pdf ', './a.pdf']);
assert.equal(aliases.reports, 1);
assert.deepEqual(aliases.rows.map(r => [r.reason, r.slot]), [
  ['not-reported', null], ['reported', 1], ['not-reported', null], ['duplicate', null],
]);

assert.deepEqual(replay(['/manual%2epdf?label=canary', '/page?label=manual%2epdf#canary']).rows.map(r => [r.reason, r.type]), [
  ['reported', 'document'], ['query-or-fragment-only', null],
]);

const links = Array.from({ length: 500 }, (_, i) => '/file' + i + '.pdf');
const capped = replay([...links, links[0], '/other.pdf']);
assert.equal(capped.reports, 500);
assert.equal(capped.rows[499].slot, 500);
assert.equal(capped.rows[500].reason, 'duplicate');
assert.equal(capped.rows[501].reason, 'report-limit');
assert.equal(replay([...links, '/other.pdf ']).rows[500].reason, 'not-reported');
const decoys = replay([...links.map((s, i) => '/page' + i + '?filename=' + s), '/real.pdf']);
assert.equal(decoys.reports, 1);
assert.equal(decoys.rows[500].slot, 1);
assert.equal(replay([...Array(3000).fill('/news'), '/book.pdf']).rows[3000].reason, 'scan-limit');

assert.deepEqual(replay([]), { reports: 0, rows: [] });
for (const bad of ['{"canary":0}', '[true]', 'canary', JSON.stringify(Array(4097).fill('x')), JSON.stringify(['canary'.repeat(100000)])]) {
  invoke(bad, false);
}
console.log('PASS capture replay, type, exclusions, query-only decoys, duplicate and budget decisions, private output');
