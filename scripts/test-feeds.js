#!/usr/bin/env node
// Feed rule contract tests.
// Runs every vector in scripts/fixtures/feeds/rule-vectors.json against utils/feedRules.ts.
// Needs Node 22.18+ (runs the TypeScript sources directly via type stripping).

process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');

const vectors = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'feeds', 'rule-vectors.json'), 'utf8'));
const { matchItem, showName } = require('../utils/feedRules.ts');

let passed = 0;
let failed = 0;
for (const v of vectors) {
  const got = matchItem(v.rule, v.title, v.seenEpisodes);
  const ok = got.match === v.expect.match && got.episode === v.expect.episode &&
    (v.expect.key === undefined || got.key === v.expect.key);
  if (ok) {
    passed++;
    console.log(`  ok   ${v.note}`);
  } else {
    failed++;
    console.error(`  FAIL ${v.note}: expected ${JSON.stringify(v.expect)}, got ${JSON.stringify(got)}`);
  }
}
const names = [
  ['The.Show.2019.S01E02.1080p.WEB-DL.x264', 'the show'],
  ['The Show S01E02 720p', 'the show'],
  ['1080p.WEB-DL.Show.S01E02', 'show'],
  ['[SubsPlease] Frieren - 12v2 (1080p) [ABCD1234].mkv', 'frieren'],
  ['ubuntu-26.04-desktop-amd64.iso', ''],
  ['1923 S01E01', '1923'],
  ['Show 2024 S01E01', 'show'],
  ['2024 S01E01', '2024'],
  ['1080p.S01E02', '1080p'],
];
for (const [title, want] of names) {
  if (showName(title) === want) passed++;
  else {
    failed++;
    console.error(`  FAIL showName(${title}): expected ${JSON.stringify(want)}, got ${JSON.stringify(showName(title))}`);
  }
}
const screen = fs.readFileSync(path.join(__dirname, '..', 'app', '(tabs)', 'feeds.tsx'), 'utf8');
const gate = screen.slice(screen.indexOf('  const debridDefault ='), screen.indexOf('  const [feeds,'));
const debrid = require('../utils/debridAdd.ts');
const direct = (enabled, loaded, usable) => require('node:vm').runInNewContext(gate + '\npeersFirst', {
  ...debrid,
  settings: { debrid: { enabled, downloadWith: 'realdebrid' } },
  usableServices: () => usable, debridAccounts: [], debridFailed: [], DEBRID_SERVICES: [], debridLoaded: loaded,
});
if (direct(false, false, ['realdebrid']) === true && direct(true, false, ['realdebrid']) === false &&
    direct(true, true, ['realdebrid']) === false) passed++;
else { failed++; console.error('  FAIL Feed adds ignore debrid only when its master switch is off'); }
const nativeDir = path.join(__dirname, '..', 'modules', 'maglev-engine', 'android', 'src', 'main', 'java', 'com', 'maglev', 'engine', 'feeds');
const worker = fs.readFileSync(path.join(nativeDir, 'FeedWorker.kt'), 'utf8');
const store = fs.readFileSync(path.join(nativeDir, 'FeedStore.kt'), 'utf8');
const readBody = worker.slice(worker.indexOf('override suspend fun doWork()'), worker.indexOf('private fun startDrain('));
const commitBody = store.slice(store.indexOf('internal fun commitPoll('), store.indexOf('fun remove('));
const commitsTogether = /FeedStore\.commitPoll\(c, poll, reads\) \{ ensureActive\(\) \}/.test(readBody)
  && !/FeedStore\.(?:seen|pending)\(c/.test(readBody.slice(0, readBody.indexOf('FeedStore.commitPoll')))
  && /synchronized\(lock\)[\s\S]*config\(p\)[\s\S]*readPending\(p\)[\s\S]*seen\(p,[\s\S]*edit\.putString\(KEY_PENDING,[\s\S]*checkActive\(\)[\s\S]*edit\.apply\(\)/.test(commitBody)
  && (commitBody.match(/\.apply\(\)/g) ?? []).length === 1;
if (commitsTogether) passed++;
else { failed++; console.error('  FAIL Cancelled polls cannot mark a match seen without its pending add'); }
const host = fs.readFileSync(path.join(nativeDir, '..', 'EngineHost.kt'), 'utf8');
if (/code == "LAN_ADDRESS"[\s\S]{0,120}done.add\(p\)/.test(host)
    && /FeedStore\.remove\(c, done, localMatch/.test(host)
    && /putString\(KEY_LAST_ERROR,[^\n]*IP.*\.local/.test(store)) passed++;
else { failed++; console.error('  FAIL A refused local torrent match leaves guidance instead of retrying forever'); }
console.log(`\nfeeds: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
