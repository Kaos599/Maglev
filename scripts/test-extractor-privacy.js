'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

const source = fs.readFileSync('modules/maglev-engine/src/MaglevCookies.ts', 'utf8');
const start = source.indexOf('export async function getLinkPrivacyStatus(');
const end = source.indexOf('\n}', start);
assert(start >= 0 && end > start, 'privacy lookup must exist');
const js = stripTypeScriptTypes(source.slice(start, end + 2).replace('export async', 'async') + '\ngetLinkPrivacyStatus', { mode: 'strip' });

function lookup(Native) { return vm.runInNewContext(js, { Native }); }

(async () => {
  const { routeReader } = await import('../utils/extractorRouting.ts');
  const eligible = { kind: 'page', publicPage: true, explicit: true, denied: false,
    installedId: 'one', indexId: 'one', match: 'specific' };
  for (const native of [null, {}, { getLinkPrivacyStatus: async () => null },
    { getLinkPrivacyStatus: async () => undefined }, { getLinkPrivacyStatus: async () => ({}) },
    { getLinkPrivacyStatus: async () => 'REGULAR' }, { getLinkPrivacyStatus: async () => false },
    { getLinkPrivacyStatus: async () => { throw Error('synthetic failure'); } }]) {
    const privacy = await lookup(native)();
    assert.equal(privacy, 'unknown');
    assert.equal(routeReader({ ...eligible, privacy }), 'blocked');
  }
  for (const status of ['regular', 'private', 'unknown']) {
    assert.equal(await lookup({ getLinkPrivacyStatus: async () => status })(), status);
  }
  console.log('extractor privacy lookup: passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
