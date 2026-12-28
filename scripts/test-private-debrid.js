#!/usr/bin/env node
// Restricted search magnets must not be checked or sent to a debrid service.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const { privateMagnet } = await import('../utils/search/magnet.ts');
  assert.equal(typeof privateMagnet, 'function');
  const base = 'magnet:?xt=urn:btih:' + 'a'.repeat(40) + '&tr=https%3A%2F%2Ftracker.example%2Fannounce';
  assert.equal(privateMagnet(base + '&x.maglev.private=1'), true);
  assert.equal(privateMagnet(base + '&x.maglev.private=unknown'), true);
  assert.equal(privateMagnet('  ' + base + '&x.maglev.private=1  '), true);
  assert.equal(privateMagnet(base + '&x.maglev.private=0'), false);
  assert.equal(privateMagnet(base + '&x.maglev.private=UNKNOWN'), false);
  assert.equal(privateMagnet(base + '&dn=x.maglev.private=1'), false);
  assert.equal(privateMagnet(base), false);
  assert.equal(privateMagnet('https://example.org/?x.maglev.private=1'), false);

  // A private result with no tracker is a .torrent link that carries the restriction after its "#".
  const { privateFileHash, privateFileSource } = await import('../utils/search/magnet.ts');
  const hash = 'a'.repeat(40);
  const link = privateFileSource('https://example.org/dl?id=1#old', hash);
  assert.equal(link, 'https://example.org/dl?id=1#x.maglev.private=1&xt=urn:btih:' + hash);
  assert.equal(privateMagnet(link), true);
  assert.equal(privateFileHash(' ' + link + ' '), hash);
  for (const other of [undefined, 'https://example.org/a.torrent', 'https://example.org/?x.maglev.private=1&xt=urn:btih:' + hash,
    base + '&x.maglev.private=1', 'https://example.org/a#x.maglev.private=1', link.replace('=1&', '=0&'), link.slice(0, -1)]) {
    assert.equal(privateFileHash(other), null);
  }

  const source = fs.readFileSync(path.join(__dirname, '../app/add-torrent.tsx'), 'utf8');
  const send = source.split('const sendDebrid =')[1].split('const resolve =')[0];
  const check = source.split('const runDebrid =')[1].split('const submit =')[0];
  const submit = source.split('const submit =')[1].split('// A submit held')[0];
  assert.match(send, /if \(privateMagnet\(source\)\) return;/);
  assert.match(check, /if \(privateMagnet\(source\)\) return;/);
  assert.match(submit, /privateMagnet\(input\)/);
  assert.match(submit, /!restricted && service && parsed\.kind === 'magnet'/);
  assert.match(submit, /!restricted && parsed\.kind === 'magnet' && ask/);
  assert.match(submit, /const source = infoHashToMagnet\(input\) \?\? input;/);
  assert.match(source, /privateMagnet\(sourceRef\.current\)/);
  assert.match(source, /addTorrent\(sourceRef\.current,/);
  // The marked link goes straight to the torrent reader: never to a service, never to the file downloader.
  assert.match(submit, /const fileHash = privateFileHash\(input\);[\s\S]*if \(fileHash\) \{[\s\S]*void resolve\(input\);\s*return;\s*\}[\s\S]*isDownloadLink\(input\)/);
  assert.match(source, /trackerOnlyHash: privateFileHash\(sourceRef\.current\)/);
  const detail = fs.readFileSync(path.join(__dirname, '../app/debrid/[id].tsx'), 'utf8');
  assert.ok(detail.includes('if (!job || job.privateDiscovery) return;'));
  assert.ok(detail.includes('!job.privateDiscovery && <ListRow title={copy.copyMagnet}'));
  // Choosing more files is a mode of the page: Back ends it, but removing the job leaves the page itself.
  const leave = detail.slice(detail.indexOf('const leave = useCallback('), detail.indexOf('/** The header'));
  assert.ok(leave.includes('router.back()') && !leave.includes('setAddingTo'), 'leaving the page never stops at the choosing mode');
  assert.match(detail, /actions\.remove\(removeRow, deleteFiles\)\.then\(\(ok\) => \{\s*if \(ok\) leave\(\);/);
  assert.match(detail, /backEndsAdding = adding && !browser\.canGoUp;[\s\S]*?hardwareBackPress[\s\S]*?setAddingTo\(null\);\s*return true;/);
  const settings = fs.readFileSync(path.join(__dirname, '../app/settings/debrid.tsx'), 'utf8');
  assert.ok(settings.includes("job.phase === 'cancelled' && job.privateDiscovery && job.stillOnService"));
  assert.ok(settings.includes("maglevEngine.debridJobAction(job.id, 'forget')"));
  assert.ok(settings.includes('Linking.openURL(DEBRID_SITES[service])'));
  const host = fs.readFileSync(path.join(__dirname, '../native/maglev-core/src/debrid/host.rs'), 'utf8');
  const lookup = host.split('pub fn debrid_check(')[1].split('fn debrid_token(')[0];
  assert.match(lookup, /check_debrid_source\(source\)\?;[\s\S]*debrid_token[\s\S]*client\(\)\.look/);
  // The key field sits on a sheet, so it takes the sunken fill every other sheet field uses.
  const keySheet = fs.readFileSync(path.join(__dirname, '../components/settings/DebridAccountSheet.tsx'), 'utf8');
  assert.match(keySheet.slice(keySheet.indexOf('<TextField'), keySheet.indexOf('returnKeyType="done"')), /\n\s+onSurface\n/, 'the debrid key field uses onSurface');
  console.log('private debrid guards: ok');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
