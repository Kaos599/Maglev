import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MockDebrid } from '../src/MaglevMockDebrid.ts';
import { parseSource } from '../src/magnet.ts';

const services = ['torbox', 'alldebrid', 'realdebrid', 'offcloud', 'premiumize', 'debridlink'];
const magnet = 'magnet:?xt=urn:btih:' + '1'.repeat(40);
function setup() {
  const mock = new MockDebrid({ changed() {}, folder: () => '/d', removeDone: () => true, notCached: () => 'fetch' }, {
    async add() { return { ok: true, id: 'child' }; }, tagForDebrid() {}, stateOf: () => 'finished', remove() {},
  });
  return mock;
}

test('all services can save keys and Debrid-Link requires one', () => {
  const mock = setup();
  assert.deepEqual(mock.list().map(a => a.service), services);
  assert.equal(mock.connectStart('debridlink').ok, false);
  for (const service of services) assert.equal(mock.saveKey(service, 'fixture').ok, true);
  assert.equal(mock.check('debridlink', magnet).cached, 'unknown');
});

test('Debrid-Link retains the remote copy after completion and cancel', async () => {
  const mock = setup();
  mock.saveKey('debridlink', 'fixture');
  const { jobId } = mock.add(magnet, { service: 'debridlink' });
  mock.step();
  mock.chooseFiles(jobId, 'all');
  mock.step();
  await Promise.resolve();
  mock.step();
  const done = mock.snapshots()[0];
  assert.equal(done.phase, 'done');
  assert.equal(done.onService, true);
  const other = mock.add('magnet:?xt=urn:btih:' + '2'.repeat(40), { service: 'debridlink' });
  mock.step();
  mock.action(other.jobId, 'cancel');
  assert.equal(mock.snapshots().find(j => j.id === other.jobId).stillOnService, true);
});

test('only Debrid-Link accepts local torrent-file sources', () => {
  const mock = setup();
  for (const service of services) mock.saveKey(service, 'fixture');
  for (const source of ['file:///downloads/example.torrent', 'content://downloads/document/123']) {
    for (const service of services.filter(s => s !== 'debridlink')) {
      assert.equal(mock.add(source, { service }).ok, false, `${service}: ${source}`);
    }
    assert.equal(mock.add(source, { service: 'debridlink', expectedTorrentFileDigest: 'wrong' }).ok, false);
    const result = mock.add(source, { service: 'debridlink', expectedTorrentFileDigest: parseSource(source).infoHash.padEnd(64, '0') });
    assert.equal(result.ok, true, source);
    mock.step();
    assert.ok(mock.snapshots().find(j => j.id === result.jobId)?.files.length);
  }
  assert.equal(mock.add('https://example.com/example.torrent', { service: 'debridlink' }).ok, false);
});

test('mock reports no remote copy until a job is sent', () => {
  const mock = setup();
  mock.saveKey('debridlink', 'fixture');
  const { jobId } = mock.add(magnet, { service: 'debridlink' });
  const initial = mock.snapshots()[0];
  assert.equal(initial.addedByMaglev, false);
  assert.equal(initial.onService, false);
  mock.action(jobId, 'cancel');
  const cancelled = mock.snapshots()[0];
  assert.equal(cancelled.addedByMaglev, false);
  assert.equal(cancelled.stillOnService, false);
});
