#!/usr/bin/env node
// Search list: skeleton rows, stable order while sources answer, and the one background file-list read.
// Pure helpers run directly (Node 22.18+ type stripping); screen wiring is checked in the source.

process.removeAllListeners('warning');

const fs = require('node:fs');
const path = require('node:path');

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const tick = () => new Promise((r) => setImmediate(r));

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}

function fakeEngine() {
  const calls = [];
  const cancels = [];
  return {
    calls,
    cancels,
    resolveMetadata(source, timeoutMs) {
      const d = deferred();
      calls.push({ source, timeoutMs, d });
      return d.promise;
    },
    cancelResolve(hash) {
      cancels.push(hash);
      const c = calls.find((x) => x.source.toLowerCase().includes(hash));
      if (c) c.d.resolve({ ok: false, code: 'CANCELLED', message: 'Canceled' });
      return Promise.resolve({ ok: true });
    },
  };
}

const H1 = 'a'.repeat(40);
const H2 = 'b'.repeat(40);
const H3 = 'c'.repeat(40);
const mag = (h) => `magnet:?xt=urn:btih:${h}`;
const publicSource = mag(H1) + '&tr=https://public.example/announce';
const privateSource = mag(H1) + '&tr=https://private.example/announce';
const meta = (h) => ({ ok: true, infoHash: h, name: 'x', totalBytes: 1, files: [{ index: 0, path: 'x', length: 1 }] });

async function main() {
  const { stableOrder, seenRowCount, MIN_ROW_PX } = await import('../components/search/stableOrder.ts');
  const { MetadataPrefetcher, prefetchAllowed, PREFETCH_TIMEOUT_MS } = await import('../components/search/prefetch.ts');

  // ---- seenRowCount
  check('seen: nothing measured is 0', seenRowCount(0) === 0 && seenRowCount(NaN) === 0 && seenRowCount(-5) === 0);
  check('seen: rounds up with the shortest row', seenRowCount(MIN_ROW_PX * 8 + 1) === 9 && seenRowCount(MIN_ROW_PX * 8) === 8);

  // ---- stableOrder
  const k = (r) => r.h;
  const row = (h, s) => ({ h, s });
  const first = [row('a', 50), row('b', 40), row('c', 30)];
  check('order: nothing shown yet is the ranked list itself', stableOrder([], first, 10, k) === first);
  check('order: nothing seen is the ranked list itself', stableOrder(['a', 'b', 'c'], first, 0, k) === first);
  // A later source brings a better row and fresh copies of the shown ones.
  const second = [row('x', 99), row('a', 51), row('b', 40), row('y', 35), row('c', 30)];
  const kept = stableOrder(['a', 'b', 'c'], second, 2, k);
  check('order: seen rows keep their slots', kept[0].h === 'a' && kept[1].h === 'b', kept.map(k).join(''));
  check('order: seen rows carry the fresh data', kept[0].s === 51);
  check('order: the rest is ranked below them', kept.slice(2).map(k).join('') === 'xyc', kept.map(k).join(''));
  check('order: no row lost or doubled', kept.length === second.length && new Set(kept.map(k)).size === kept.length);
  const all = stableOrder(['a', 'b', 'c'], second, 99, k);
  check('order: pin count above what was shown pins only what was shown', all.map(k).join('') === 'abcxy', all.map(k).join(''));
  const unchanged = [row('a', 1), row('b', 1), row('n', 1)];
  check('order: when nothing moves the ranked array comes back', stableOrder(['a', 'b'], unchanged, 2, k) === unchanged);
  const gone = stableOrder(['z', 'a'], [row('b', 9), row('a', 1)], 2, k);
  check('order: a shown row that left drops out', gone.map(k).join('') === 'ab', gone.map(k).join(''));
  check('order: empty ranked stays empty', stableOrder(['a'], [], 5, k).length === 0);
  // Streaming: three sources answer in turn; the first screen (3 rows) never moves.
  let shown = [];
  const waves = [
    [row('a', 10), row('b', 9), row('c', 8), row('d', 7)],
    [row('e', 50), row('a', 10), row('b', 9), row('f', 8.5), row('c', 8), row('d', 7)],
    [row('g', 90), row('e', 50), row('a', 12), row('b', 9), row('f', 8.5), row('c', 8), row('d', 7)],
  ];
  let firstScreen = null;
  let steady = true;
  for (const ranked of waves) {
    const out = stableOrder(shown.map(k), ranked, 3, k);
    const top = out.slice(0, 3).map(k).join('');
    if (firstScreen === null) firstScreen = top;
    else if (top !== firstScreen) steady = false;
    shown = out;
  }
  check('order: streamed answers never move the first screen', steady && firstScreen === 'abc', shown.map(k).join(''));
  check('order: later better rows sit right under the seen ones, best first', shown.slice(3, 5).map(k).join('') === 'ge', shown.map(k).join(''));

  // ---- MetadataPrefetcher
  {
    const eng = fakeEngine();
    const p = new MetadataPrefetcher(eng);
    check('prefetch: a magnet starts one read', p.start(H1, mag(H1)) === true && eng.calls.length === 1);
    check('prefetch: shorter wait than the Add screen', eng.calls[0].timeoutMs === PREFETCH_TIMEOUT_MS && PREFETCH_TIMEOUT_MS < 60_000);
    check('prefetch: the same hash is not read twice', p.start(H1, mag(H1)) === false && eng.calls.length === 1);
    check('prefetch: not a magnet is skipped', p.start(H2, 'https://x.test/a.torrent') === false && p.start('', mag(H2)) === false);
    p.start(H2, mag(H2));
    await tick();
    check('prefetch: only one read at a time (the older one is cancelled)', eng.cancels.includes(H1) && p.runningHash === H2 && !p.has(H1));
    eng.calls[1].d.resolve(meta(H2));
    await tick();
    check('prefetch: a finished read is kept by hash', p.peek(H2)?.ok === true && p.runningHash === null);
    const t = p.take(H2.toUpperCase(), mag(H2));
    check('prefetch: take() finds it, any case', !!t && (await t).ok === true);
    check('prefetch: take() of an unknown hash is null', p.take(H3, mag(H3)) === null);
  }
  {
    const eng = fakeEngine();
    const p = new MetadataPrefetcher(eng);
    p.start(H1, mag(H1));
    const taken = p.take(H1, mag(H1));
    p.cancel();
    p.cancelIf(H1);
    p.start(H2, mag(H2));
    check('prefetch: a read the Add screen took is never cancelled', !eng.cancels.includes(H1));
    eng.calls[0].d.resolve(meta(H1));
    check('prefetch: the Add screen gets the running read', (await taken).ok === true);
  }
  {
    const eng = fakeEngine();
    let now = 1_000;
    const p = new MetadataPrefetcher(eng, { now: () => now, retryAfterMs: 5_000 });
    p.start(H1, mag(H1));
    eng.calls[0].d.resolve({ ok: false, code: 'METADATA_TIMEOUT', message: 'slow' });
    await tick();
    check('prefetch: a failed read is not kept', !p.has(H1) && p.take(H1, mag(H1)) === null);
    check('prefetch: a failed hash waits before another try', p.start(H1, mag(H1)) === false);
    now += 6_000;
    check('prefetch: and is tried again later', p.start(H1, mag(H1)) === true);
    p.cancelIf(H2);
    check('prefetch: cancelIf another hash leaves the read alone', p.runningHash === H1);
    p.cancelIf(H1);
    await tick();
    check('prefetch: cancelIf its hash stops it, and a cancel is not a failure', p.runningHash === null && p.start(H1, mag(H1)) === true);
  }
  {
    const eng = fakeEngine();
    const p = new MetadataPrefetcher(eng);
    p.start(H1, mag(H1));
    const taken = p.take(H1, mag(H1));
    eng.calls[0].d.reject(new Error('bridge gone'));
    let threw = false;
    try {
      await taken;
    } catch {
      threw = true;
    }
    check('prefetch: an engine error reaches the Add screen like its own call', threw && !p.has(H1));
  }
  {
    const eng = fakeEngine();
    const p = new MetadataPrefetcher(eng, { maxEntries: 2 });
    for (const h of [H1, H2, H3]) {
      p.start(h, mag(h));
      eng.calls[eng.calls.length - 1].d.resolve(meta(h));
      await tick();
    }
    check('prefetch: the session cache is capped, oldest out', !p.has(H1) && p.has(H2) && p.has(H3));
  }

  for (const completed of [false, true]) {
    const eng = fakeEngine();
    const p = new MetadataPrefetcher(eng);
    const previous = meta(H1);
    p.start(H1, publicSource);
    if (completed) {
      eng.calls[0].d.resolve(previous);
      await tick();
    }
    check(`prefetch: a ${completed ? 'completed' : 'pending'} public read cannot be claimed for the late private source`,
      p.take(H1, privateSource) === null);
    const started = p.start(H1, privateSource);
    await tick();
    check('prefetch: the replacement reads the private source', started && eng.calls[1]?.source === privateSource);
    const replacement = { ...previous, name: 'Private fixture' };
    if (eng.calls[1]) {
      eng.calls[1].d.resolve(replacement);
      await tick();
    } else {
      eng.calls[0].d.resolve(previous);
    }
    check('prefetch: only the exact replacement source can reuse the result',
      p.take(H1, publicSource) === null && await p.take(H1, privateSource) === replacement);
  }
  for (const cancelReply of [{ ok: true }, { ok: false, code: 'NOT_FOUND' }]) {
    const eng = fakeEngine();
    const cancel = deferred();
    eng.cancelResolve = (hash) => {
      eng.cancels.push(hash);
      return cancel.promise;
    };
    const p = new MetadataPrefetcher(eng);
    p.start(H1, publicSource);
    p.cancelIf(H1, publicSource);
    const replacementBarrier = p.cancellationFor(H1);
    let addMayResolve = false;
    replacementBarrier?.then(() => { addMayResolve = true; });
    p.start(H1, privateSource);
    check('prefetch: a hash-only cancellation cannot hit a replacement', eng.calls.length === 1);
    cancel.resolve(cancelReply);
    await tick();
    check(`prefetch and Add wait for the old lookup to settle after ${cancelReply.ok ? 'cancel acknowledgement' : 'early NOT_FOUND'}`,
      eng.calls.length === 1 && !!replacementBarrier && !addMayResolve);
    eng.calls[0].d.resolve(meta(H1));
    await tick();
    check('prefetch: old lookup settlement releases the exact replacement source',
      eng.calls[1]?.source === privateSource && addMayResolve);
    eng.calls[1]?.d.resolve(meta(H1));
  }
  {
    const eng = fakeEngine();
    const p = new MetadataPrefetcher(eng);
    p.start(H1, publicSource);
    p.cancelIfSourceChanged(H1, publicSource);
    check('publishing the same exact source preserves its pending lookup', eng.cancels.length === 0);
    p.cancelIfSourceChanged(H1, privateSource);
    check('publishing a new source for the same hash cancels the old lookup immediately', eng.cancels[0] === H1 && eng.calls.length === 1);
  }

  {
    const eng = fakeEngine();
    const cancel = deferred();
    eng.cancelResolve = () => cancel.promise;
    const p = new MetadataPrefetcher(eng);
    p.start(H1, publicSource);
    p.start(H1, privateSource);
    eng.calls[0].d.resolve(meta(H1));
    await tick();
    check('prefetch: settlement alone cannot release a still-pending hash-only cancel', eng.calls.length === 1);
    cancel.resolve({ ok: true });
    await tick();
    check('prefetch: the newer lookup begins after both calls settle', eng.calls[1]?.source === privateSource);
    eng.calls[1]?.d.resolve(meta(H1));
  }
  {
    const eng = fakeEngine();
    const p = new MetadataPrefetcher(eng);
    p.start(H1, publicSource);
    const claimed = p.take(H1, publicSource);
    check('prefetch: a second caller cannot claim a different source, even while the first caller owns the read',
      !!claimed && p.take(H1, privateSource) === null && eng.cancels.length === 0 && !!p.cancellationFor(H1, privateSource));
    eng.calls[0].d.resolve(meta(H1));
    await claimed;
  }

  {
    const eng = fakeEngine();
    const p = new MetadataPrefetcher(eng);
    p.start(H1, publicSource);
    eng.calls[0].d.resolve(meta(H1));
    await tick();
    p.retireSearchReads();
    check('entering a restricted search retires even an exact completed public cache match', p.take(H1, publicSource) === null);
  }
  {
    const eng = fakeEngine();
    const p = new MetadataPrefetcher(eng);
    p.start(H1, publicSource);
    const oldAdd = p.take(H1, publicSource);
    p.retireSearchReads();
    const newAdd = p.take(H1, publicSource);
    const settled = p.cancellationFor(H1, publicSource);
    check('a restricted query cannot reuse a public lookup already claimed by an earlier Add',
      !!oldAdd && newAdd === null && !!settled && eng.cancels.length === 0);
    eng.calls[0].d.resolve(meta(H1));
    await oldAdd;
    await settled;
    check('a retired lookup cannot repopulate cache when it finally resolves', p.take(H1, publicSource) === null);
  }
  {
    const eng = fakeEngine();
    eng.cancelResolve = async (hash) => {
      eng.cancels.push(hash);
      return { ok: false, code: 'NOT_FOUND' };
    };
    const p = new MetadataPrefetcher(eng);
    p.start(H1, publicSource);
    p.retireSearchReads();
    const draining = p.cancellationFor(H1, publicSource);
    let drained = false;
    draining?.then(() => { drained = true; });
    await tick();
    check('early NOT_FOUND keeps an old public lookup separate from an identical source in a restricted search',
      !!draining && !drained && p.take(H1, publicSource) === null && eng.calls.length === 1 &&
      eng.calls[0].source === publicSource);
    eng.calls[0].d.resolve(meta(H1));
    await draining;
    check('the late public reply releases the barrier without reopening the retired metadata', drained && p.take(H1, publicSource) === null);
  }

  // ---- prefetchAllowed
  check('network: Wi-Fi only off allows reads', prefetchAllowed({ wifiOnly: false, torrents: [] }));
  check('network: Wi-Fi only on with no proof says no', !prefetchAllowed({ wifiOnly: true, torrents: [] }));
  check('network: Wi-Fi only on, all paused by the user, says no', !prefetchAllowed({ wifiOnly: true, torrents: [{ state: 'PAUSED', pausedBy: 'user' }] }));
  check('network: a moving transfer proves Wi-Fi', prefetchAllowed({ wifiOnly: true, torrents: [{ state: 'SEEDING', pausedBy: null }] }));
  check('network: a link download moving proves Wi-Fi', prefetchAllowed({ wifiOnly: true, torrents: [], downloads: [{ state: 'downloading', pausedBy: null }] }));
  check(
    'network: anything waiting for Wi-Fi says no',
    !prefetchAllowed({ wifiOnly: true, torrents: [{ state: 'DOWNLOADING' }, { state: 'PAUSED', pausedBy: 'wifi_only' }] }),
  );

  // ---- wiring (source checks)
  const search = read('app/(tabs)/search.tsx');
  const transfers = read('app/(tabs)/index.tsx');
  const skeleton = read('components/search/SkeletonRows.tsx');
  const add = read('app/add-torrent.tsx');
  check('search: results use FlashList, not FlatList', /<FlashList\b/.test(search) && !/\bFlatList\b/.test(search));
  check('search: skeleton rows before the first result', /ListEmptyComponent=\{\s*searching \?\s*\(\s*<SkeletonRows count=\{SKELETON_FIRST_COUNT\}/.test(search));
  check('search: stable order applied to the shown rows', /stableOrder\(shownKeys\.current/.test(search));
  // 0.15: the scoreboard is gone; one line says how many sources have answered while results stream in.
  check('search: progress line while sources answer', /discoveryCopy\.search\.searching\(\{ answered, total: total \|\| eligible\.length \}\)/.test(search) &&
    (await import('../constants/discoveryCopy.ts')).discoveryCopy.search.searching({ answered: 2, total: 4 }) === 'Searching… 2 of 4 sources');
  check('search: the read waits for the top row to hold its place', /PREFETCH_STABLE_MS = 1500/.test(search) && /metadataPrefetch\.start\(/.test(search));
  check('search: exact-source cleanup runs when the selected magnet changes',
    /metadataPrefetch\.cancelIf\(topKey, topMagnet\)[\s\S]{0,45}\[topKey, topMagnet,/.test(search));
  check('search: a stale row callback re-reads the latest winner before Add',
    /async \(row: MergedResult\) => \{\s*const r = currentResult\(row\.infoHash\)/.test(search));
  check('add: skips the public lookup by matching its exact source',
    /metadataPrefetch\.take\(hash, source\)/.test(read('components/search/metadataCache.ts')));
  check('search: late winners invalidate pending reads at publication before updating React',
    /metadataPrefetch\.cancelIfSourceChanged\([\s\S]{0,170}setUpdate\(next\)/.test(search));
  check('search: Add revalidates the winner after the deferred read before routing',
    /await resolveResult\(r, wait\.signal[\s\S]{0,450}selectResolvedResult\(ready, currentResult\(busyKey\), r, asked, latestUpdate\.current\)/.test(search) &&
    /const asked = latestUpdate\.current;[\s\S]{0,250}const wait = new AbortController\(\)/.test(search));
  const previewSheet = read('components/search/ResultPreviewSheet.tsx');
  check('search: Share and Copy claim a permitted public link from the latest winner after the deferred read',
    /return \(\) => \{[\s\S]{0,180}return selectSearchShareLink\(ready, currentResult\(r\.infoHash\), r, latestUpdate\.current\)/.test(search) &&
    /const claimLink = await getLink\(wait\.signal\)[\s\S]{0,240}const link = claimLink\(\);\s*if \(!link\)/.test(previewSheet));
  const previewRead = search.split('const getShareLink =')[1]?.split('const opening =')[0];
  check('search: a pending public link read never adopts a new user mirror or an Add cache entry',
    previewRead?.includes('await resolveSearchShareResult(r, signal)') && !/mirrorOverride|resolvedMagnets/.test(previewRead));
  check('search: switching or reopening a preview invalidates an earlier claim even when the title or hash matches',
    /previewIntent\.current = hash === null \? null : \{ hash \}/.test(search) &&
    /previewIntent\.current !== intent \|\| reqId\.current !== request/.test(search) &&
    /if \(previewHash\) previewKey\.current = previewHash;/.test(search) && /<ResultPreviewSheet\s+key=\{previewKey\.current\}/.test(search));
  check('search: a closing preview keeps its content while it slides out',
    /if \(result\) kept\.current = \{ result, linkKind \};/.test(previewSheet) && /visible=\{!!result\}[^>]*title=\{shown\?\.name/.test(previewSheet));
  check('search: the preview can retry after a rejected share without clearing a newer attempt',
    /await Share\.share\(\{ message: link \}\);/.test(previewSheet) &&
    /finally \{[\s\S]{0,120}if \(ctl\.current === wait\)[\s\S]{0,85}inFlight\.current = false/.test(previewSheet));
  check('search: publishing a restricted query retires prior public metadata before rendering',
    /if \(next && !canPrefetchSearch\(next\)\) \{\s*metadataPrefetch\.retireSearchReads\(\)/.test(search));
  check('search: the read obeys the network rule', /prefetchAllowed\(/.test(search) && /settings\.network\.wifiOnly/.test(search));
  check('search: Add passes the exact selected source and leaves a matching read for it to take',
    /const source = selected\.magnet;[\s\S]{0,850}pathname: '\/add-torrent', params: \{ source \}/.test(search) &&
    !/cancelIf\(readHash\)/.test(search));
  check('add: route, resolve, normal and queued Add, and Start now retain the original magnet string',
    /const raw = params\.source \|\| params\.uri \|\| params\.magnet;[\s\S]{0,1000}submit\(incoming\)/.test(add) &&
    /const source = infoHashToMagnet\(input\) \?\? input;[\s\S]{0,600}void resolve\(source\)/.test(add) &&
    /sourceRef\.current = source;[\s\S]{0,750}maglevEngine\.resolveMetadata\(source, RESOLVE_TIMEOUT_MS\)/.test(add) &&
    /res = repairHash !== undefined \? await addTorrent\(sourceRef\.current, \{ repairInfoHash: repairHash \}\) : await addTorrent\(sourceRef\.current, \{[\s\S]{0,170}queued,/.test(add) &&
    /const startNow = async \([^)]*\)[^{]*=> \{[\s\S]{0,200}const source = sourceRef\.current;[\s\S]{0,950}res = await addTorrent\(source,/.test(add));
  check('transfers: list uses FlashList, not FlatList', /<FlashList\b/.test(transfers) && !/<FlatList\b/.test(transfers));
  check('transfers: steadyRow still shapes each card', /torrent=\{steadyRow\(item\.torrent\)\}/.test(transfers));
  check('transfers: no scroll anchoring on a live-sorted list', /maintainVisibleContentPosition=\{NO_ANCHOR\}/.test(transfers));
  const SK_MIN = 'SKELETON_FIRST_COUNT = ';
  const n = Number(skeleton.slice(skeleton.indexOf(SK_MIN) + SK_MIN.length).match(/^\d+/)?.[0]);
  check('skeleton: 4 to 6 rows before results', n >= 4 && n <= 6, String(n));
  check('skeleton: no loop, shimmer or pulse (AGENTS 5)', !/Animated\.loop|withRepeat|shimmer|pulse/i.test(skeleton.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
  check('skeleton: theme tokens only, no hex', !/#[0-9a-fA-F]{3,8}\b/.test(skeleton) && /useTheme\(\)/.test(skeleton));
  check('skeleton: respects reduce motion', /useReduceMotion\(\)/.test(skeleton));
  check('add: uses the background read when there is one', /takePrefetchedMetadata\(source\)/.test(add));
  check('add: a background read that gave up early is retried for the rest of the wait', /METADATA_TIMEOUT'[\s\S]{0,120}RESOLVE_TIMEOUT_MS - \(Date\.now\(\) - began\)/.test(add));

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});