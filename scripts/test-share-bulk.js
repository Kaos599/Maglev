#!/usr/bin/env node
// Share-intent queue parsing and the bulk-action summary line. Needs Node 22.18+ (runs TypeScript directly).
process.removeAllListeners('warning');
const assert = require('assert');

async function main() {
  const { parsePackedShare, setShareQueue, takeNextShared, sharedWaiting } = await import('../utils/shareQueue.ts');
  const { bulkSummary, selectionKey, splitSelection } = await import('../utils/bulkSummary.ts');

  const a = 'content://x/a.torrent';
  const b = 'content://x/b one.torrent';
  const packed = `maglev://share?u=${encodeURIComponent(a)}&u=${encodeURIComponent(b)}`;
  assert.deepStrictEqual(parsePackedShare(packed), [a, b]);
  assert.deepStrictEqual(parsePackedShare(`/share?u=${encodeURIComponent(a)}`), [a]);
  assert.strictEqual(parsePackedShare('magnet:?xt=urn:btih:abc'), null);

  // app/+native-intent.tsx does this: first source opens the add flow, the rest wait.
  const [first, ...rest] = parsePackedShare(packed);
  setShareQueue(rest);
  assert.strictEqual(first, a);
  assert.strictEqual(sharedWaiting(), 1);
  assert.strictEqual(takeNextShared(), b);
  assert.strictEqual(takeNextShared(), null);

  assert.strictEqual(bulkSummary('Paused', [true, true, true, true, false]), "Paused 4. Couldn't finish 1.");
  assert.strictEqual(bulkSummary('Paused', [true, true]), null);
  assert.strictEqual(bulkSummary('Deleted', [false, false]), "Couldn't delete 2.");
  assert.strictEqual(bulkSummary('Resumed', []), null);
  // A selection holds torrents (t:), link downloads (d:) and debrid jobs (b:), and the three id spaces never mix.
  assert.deepStrictEqual(splitSelection([selectionKey('t', 'x'), selectionKey('d', 'x'), selectionKey('b', 'x'), 'bare']), { torrents: ['x', 'bare'], downloads: ['x'], debrid: ['x'] });
  const { removalKey, removalSummary, removalOutcome, visibleTransfers } = await import('../utils/transferRemoval.ts');
  const aRow = { kind: 'torrent', id: 'same', transferInstance: 'a', name: 'A' };
  const bRow = { ...aRow, transferInstance: 'b' };
  assert.notEqual(removalKey(aRow), removalKey(bRow));
  assert.equal(removalKey({ ...aRow, transferInstance: undefined }), null);
  const hidden = new Set([removalKey(aRow)]);
  assert.deepEqual(visibleTransfers("torrent", [aRow, bRow], hidden), [bRow]);
  assert.equal(removalOutcome({ ok: false, details: { rowRemoved: true } }), 'partial');
  assert.equal(removalOutcome({ ok: false }), 'failed');
  assert.equal(removalOutcome({ ok: false, code: 'TIMEOUT' }), 'unconfirmed');
  assert.equal(removalOutcome({ ok: false, code: 'STORAGE_UNAVAILABLE' }), 'unconfirmed');
  assert.equal(removalOutcome({ ok: false, code: 'STORAGE_UNAVAILABLE', details: { rowRemoved: true } }), 'partial');
  assert.match(removalSummary(['removed', 'unconfirmed']), /Removed 1.*confirm removal.*Check Transfers/);
  assert.match(removalSummary(['removed', 'partial', 'failed']), /2.*1.*file/i);
  assert.match(removalSummary(['partial', 'partial']), /2.*file.*2/i);
  console.log('share + bulk summary tests passed');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
