'use strict';

const assert = require('node:assert/strict');

(async () => {
  const { routeReader } = await import('../utils/extractorRouting.ts');
  const page = { kind: 'page', publicPage: true, explicit: true, privacy: 'regular', denied: false,
    installedId: 'reader-a', indexId: 'reader-a', match: 'specific' };
  assert.equal(routeReader(page), 'specific');
  assert.equal(routeReader({ ...page, match: 'unknown' }), 'blocked');
  assert.equal(routeReader({ ...page, indexId: 'reader-b' }), 'blocked');
  assert.equal(routeReader({ ...page, indexId: null }), 'blocked');
  assert.equal(routeReader({ ...page, installedId: null }), 'blocked');
  assert.equal(routeReader({ ...page, match: 'unknown', indexId: 'reader-b' }), 'blocked');
  assert.equal(routeReader({ ...page, match: undefined }), 'blocked');
  assert.equal(routeReader({ ...page, installedId: '', indexId: '' }), 'blocked');
  assert.equal(routeReader({ ...page, installedId: 7, indexId: 7 }), 'blocked');
  for (const kind of ['file', 'cloud', 'stream', 'magnet']) {
    assert.equal(routeReader({ ...page, kind }), 'existing', kind);
  }
  for (const patch of [{ publicPage: false }, { publicPage: undefined }, { explicit: false },
    { privacy: 'private' }, { privacy: 'unknown' }, { privacy: undefined }, { privacy: false },
    { denied: true }, { denied: undefined }]) {
    assert.equal(routeReader({ ...page, ...patch }), 'blocked');
  }
  console.log('extractor routing policy: passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
