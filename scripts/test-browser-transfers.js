#!/usr/bin/env node
// Progress and "already have it" in the browser: the Found button's sign, the
// "In Transfers" tag matched on the normalized link, and the View action on the "Added to Transfers" notice.
// The snapshot only carries urlDisplay (scheme, host, path; no query), so a link with a query never matches.
// Needs Node 22.18+ (runs TypeScript source directly).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
}
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const item = (id, url, over = {}) => ({ id, url, kind: 'video', mime: 'video/mp4', ext: 'mp4', name: `${id}.mp4`, size: null, width: null, height: null, source: 'network', stream: null, pageUrl: 'https://site.test/a', pageTitle: 'A', ...over });
const dl = (id, urlDisplay, over = {}) => ({ id, urlDisplay, name: `${id}.mp4`, state: 'downloading', size: null, downloaded: 0, addedAt: 1, ...over });

/** The Found button's sign (specs/found-button), then every path of the model walked over the real functions. */
async function foundButton(dl) {
  const b = await import('../utils/browser/foundButton.ts');
  const { foundTray } = await import('../constants/copy.ts');
  const rows = (list) => list.map((d) => ({ id: d.id, phase: b.foundPhase(d), addedAt: d.addedAt }));
  const d = (id, state, over = {}) => dl(id, 'https://x.test/' + id, { state, addedAt: 2000, ...over });
  const at = 1000 * 1000;
  const sign = (m, list, found = 3) => b.foundSign(b.foundCounts(list, m), found);

  console.log('found button: phases');
  const phases = { resolving: 'downloading', downloading: 'downloading', verifying: 'downloading', queued: 'waiting', paused: 'waiting', finished: 'finished', needs_link: 'failed', error: 'failed' };
  check('each state has its phase', Object.entries(phases).every(([s, p]) => b.foundPhase(d('a', s)) === p));
  check('a file still moving into the folder is not finished', b.foundPhase(d('a', 'finished', { copyPending: true })) === 'downloading');
  check('a failed move is a failure, a deleted file is nothing', b.foundPhase(d('a', 'finished', { copyFailed: true, copyPending: true })) === 'failed' && b.foundPhase(d('a', 'finished', { fileMissing: true })) === 'idle');
  check('a debrid link and a kept pause wait', b.foundPhase(d('a', 'needs_link', { debridJobId: 'j' })) === 'waiting' && b.foundPhase(d('a', 'needs_link', { keepsPause: true })) === 'waiting');

  console.log('found button: which sign');
  const n = (over) => ({ failed: 0, downloading: 0, waiting: 0, finished: 0, ...over });
  check('failed, downloading, waiting, finished, files, nothing: in that order', b.foundSign(n({ failed: 1, downloading: 1, waiting: 1, finished: 1 }), 3) === 'failed' && b.foundSign(n({ downloading: 1, waiting: 1, finished: 1 }), 3) === 'downloading' && b.foundSign(n({ waiting: 1, finished: 1 }), 3) === 'waiting' && b.foundSign(n({ finished: 1 }), 3) === 'finished' && b.foundSign(n(), 3) === 'found' && b.foundSign(n(), 0) === 'none');
  check('the number: none at 0, 99+ above 99', b.foundTag(0) === null && b.foundTag(3) === '3' && b.foundTag(99) === '99' && b.foundTag(100) === '99+');

  console.log('found button: progress');
  check('percent is what is in over the whole', b.foundPercent([d('a', 'downloading', { size: 100, downloaded: 50 }), d('b', 'downloading', { size: 100, downloaded: 30 }), d('c', 'paused', { size: 100, downloaded: 0 })]) === 40);
  check('no percent while a size is unknown or a download gets its info', b.foundPercent([d('a', 'downloading', { size: 100, downloaded: 50 }), d('b', 'downloading', { size: null, downloaded: 30 })]) === null && b.foundPercent([d('a', 'downloading', { size: 0 })]) === null && b.foundPercent([d('a', 'downloading', { size: 100, downloaded: 50 }), d('b', 'resolving')]) === null);
  check('no percent when nothing moves bytes, never above 100', b.foundPercent([d('a', 'verifying', { size: 10, downloaded: 10 })]) === null && b.foundPercent([d('a', 'downloading', { size: 10, downloaded: 99 })]) === 100);

  console.log('found button: what it remembers');
  const old = [d('o', 'error', { addedAt: 5 }), d('p', 'finished', { addedAt: 5 })];
  let m = b.hearDownloads(b.newMarks(at), rows(old), at);
  check('downloads of an earlier day neither warn nor get a check', sign(m, old) === 'found');
  const fast = [...old, d('a', 'finished'), d('b', 'error')];
  m = b.hearDownloads(m, rows(fast), at);
  check('one that ended before its first tick still counts', b.foundCounts(fast, m).finished === 1 && b.foundCounts(fast, m).failed === 1);
  check('the same list again changes nothing', b.hearDownloads(m, rows(fast), at + 1000) === m);
  m = b.openFound(m, () => true);
  const busy = [d('a', 'downloading', { downloaded: 1, pageUrl: 'https://site.test/a' }), d('b', 'paused')];
  const with0 = (over) => [{ ...busy[0], ...over }, busy[1]];
  check('a tick that only moves bytes is no news', b.sameDownloads(busy, busy) && b.sameDownloads(busy, with0({ downloaded: 9, state: 'verifying' })));
  check('another phase, page, download or number of downloads is', [with0({ state: 'paused' }), with0({ pageUrl: null }), with0({ id: 'c' }), busy.slice(1), []].every((l) => !b.sameDownloads(busy, l)));
  check('opening the list ends the warning', sign(m, fast) === 'finished');
  check('the check goes after a few seconds', b.nextCheckEnd(m) === at + b.FINISHED_MS && sign(b.endChecks(m, b.nextCheckEnd(m)), fast) === 'found' && b.FINISHED_MS >= 2000 && b.FINISHED_MS <= 6000);
  const again = (state) => fast.map((x) => (x.id === 'b' ? { ...x, state } : x));
  m = b.hearDownloads(b.hearDownloads(m, rows(again('downloading')), at), rows(again('error')), at);
  check('a second failure warns again', sign(m, again('error')) === 'failed');
  check('removing the download ends the warning', sign(b.hearDownloads(m, rows(old), at), old) === 'found');

  console.log('found button: pages');
  check('a page is its address without the fragment', b.foundPageKey('HTTPS://Site.Test/a?b=1#c') === 'https://site.test/a?b=1' && b.foundPageKey('https://site.test') === b.foundPageKey('https://site.test/#x') && b.foundPageKey('https://site.test/A') !== b.foundPageKey('https://site.test/a'));
  check('no page without a web address', [null, undefined, '', 'about:blank', 'data:text/html,1'].every((u) => b.foundPageKey(u) === null));

  console.log('found button: words');
  check('TalkBack hears the files and what runs', foundTray.buttonLabel(3, n({ downloading: 1 })) === 'Found, 3 files, 1 downloading' && foundTray.buttonLabel(1, n()) === 'Found, 1 file' && foundTray.buttonLabel(0, n()) === 'Found, no files');
  check('and every other sign', foundTray.buttonLabel(2, n({ failed: 1, downloading: 2, waiting: 1, finished: 1 })) === 'Found, 2 files, 1 failed, 2 downloading, 1 paused or waiting, 1 finished');

  console.log('found button: every path of the model, over the real functions');
  const walked = walk(b);
  check(`the four rules hold in all ${walked.states} states`, walked.broken === null && walked.states > 1000, walked.broken);
  check('the walk finds what Undo brought back when the button did not hear hidden downloads', walk(b, 'undoIsNew').broken !== null);
  check('and the failure that went quiet when closing the browser forgot every page', /^FailureStays/.test(walk(b, 'closeForgets').broken ?? ''));
}

/**
 * specs/found-button/FoundButton.tla with two downloads: the engine is the model's, the button is the app's own code.
 * Two rejected designs can be walked too. `undoIsNew` (UndoIsNew.cfg): a download hidden for Undo is not in the list the
 * button hears. `closeForgets` (CloseForgets.cfg): closing the browser forgets the page of every download.
 */
function walk(b, design = 'shipped') {
  const STATE = { running: 'downloading', stopped: 'paused', broken: 'error', done: 'finished' };
  const ids = ['a', 'b'];
  const flip = (list, id, on) => (on ? [...new Set([...list, id])].sort() : list.filter((x) => x !== id));
  const seen = new Set();
  const queue = [];
  const push = (s) => {
    const key = JSON.stringify([s.home, s.old, s.engine, s.hidden, s.rows, s.known, s.front, s.owed, s.fresh, [...s.m.failed].sort(), [...s.m.finished.keys()].sort()]);
    if (!seen.has(key)) { seen.add(key); queue.push(s); }
  };
  const snap = (s, from) => ids.filter((id) => STATE[from[id]]).map((id) => ({ id, state: STATE[from[id]], addedAt: s.old.includes(id) ? 1 : 2000, size: null, downloaded: 0 }));
  const kinds = ['none', 'running', 'stopped', 'broken', 'done'];
  for (const home of [{ a: 1, b: 1 }, { a: 1, b: 2 }])
    for (const ea of kinds) for (const eb of kinds) {
      const old = ids.filter((id) => (id === 'a' ? ea : eb) !== 'none');
      push({ home, old, engine: { a: ea, b: eb }, hidden: [], rows: { a: 'none', b: 'none' }, known: old, front: 1, owed: [], fresh: [], m: b.newMarks(1000 * 1000) });
    }
  for (let at = 0; at < queue.length; at++) {
    const s = queue[at];
    const mine = (id) => s.home[id] === s.front;
    const followed = (id) => mine(id) && s.known.includes(id);
    const shown = (id) => mine(id) && !s.hidden.includes(id);
    const told = Object.fromEntries(ids.map((id) => [id, design === 'undoIsNew' && s.hidden.includes(id) ? 'gone' : s.engine[id]]));
    const heard = ids.every((id) => s.rows[id] === told[id]);
    const sign = b.foundSign(b.foundCounts(snap(s, s.rows).filter((x) => shown(x.id) && followed(x.id)), s.m), 1);
    const owed = s.owed.some(shown);
    const say = (rule) => ({ states: seen.size, broken: `${rule}: ${JSON.stringify({ ...s, m: [...s.m.failed] })}` });
    if (heard && owed && sign !== 'failed') return say('FailureStays');
    if (heard && sign === 'failed' && !owed) return say('WarningIsNews');
    if (heard && sign === 'finished' && !s.fresh.some(shown)) return say('CheckIsNews');
    if (s.m.finished.size > 0 && b.endChecks(s.m, b.nextCheckEnd(s.m)).finished.size >= s.m.finished.size) return say('CheckEnds');
    const move = (id, from, to) => {
      if (s.engine[id] !== from || (s.old.includes(id) && s.rows[id] === 'none')) return;
      push({ ...s, engine: { ...s.engine, [id]: to }, hidden: to === 'gone' ? flip(s.hidden, id, false) : s.hidden, known: from === 'none' ? flip(s.known, id, true) : s.known, owed: flip(s.owed, id, to === 'broken'), fresh: flip(s.fresh, id, to === 'done') });
    };
    for (const id of ids) {
      if (mine(id)) move(id, 'none', 'running');
      move(id, 'running', 'stopped');
      move(id, 'stopped', 'running');
      move(id, 'broken', 'running');
      move(id, 'done', 'running');
      if (s.rows[id] !== 'broken') move(id, 'running', 'broken');
      if (s.rows[id] !== 'done') move(id, 'running', 'done');
      if (s.hidden.includes(id)) {
        push({ ...s, hidden: flip(s.hidden, id, false) });
        move(id, s.engine[id], 'gone');
      } else if (!['none', 'gone'].includes(s.rows[id]) && s.engine[id] !== 'gone') push({ ...s, hidden: flip(s.hidden, id, true) });
      if (s.m.finished.has(id)) {
        const finished = new Map(s.m.finished);
        finished.delete(id);
        push({ ...s, m: { ...s.m, finished }, fresh: flip(s.fresh, id, false) });
      }
    }
    if (!heard) push({ ...s, rows: told, m: b.hearDownloads(s.m, snap(s, told).map((x) => ({ id: x.id, phase: b.foundPhase(x), addedAt: x.addedAt })), 1000 * 1000) });
    if (s.front !== 0) push({ ...s, m: b.openFound(s.m, followed), owed: s.owed.filter((id) => !(mine(id) && s.m.failed.has(id))) });
    push({ ...s, front: 0, known: design === 'closeForgets' ? s.known.filter((id) => s.old.includes(id)) : s.known });
    for (const p of [0, 1, 2]) if (p !== s.front) push({ ...s, front: p });
  }
  return { states: seen.size, broken: null };
}

async function main() {
  const t = await import('../components/browser/foundTransfers.ts');

  console.log('transferKey (same rules as the native normalize, minus the query)');
  check('scheme and host are lower case', t.transferKey('HTTPS://CDN.Test/A/b.mp4') === 'https://cdn.test/A/b.mp4');
  check('fragment is dropped', t.transferKey('https://cdn.test/a.mp4#t=5') === 'https://cdn.test/a.mp4');
  check('credentials are dropped', t.transferKey('https://u:p@cdn.test/a.mp4') === 'https://cdn.test/a.mp4');
  check('an empty path is /', t.transferKey('https://cdn.test') === 'https://cdn.test/');
  check('the query is dropped (the snapshot has none)', t.transferKey('https://cdn.test/a.mp4?token=1') === 'https://cdn.test/a.mp4');
  check('blob and data are not keys', t.transferKey('blob:https://x.test/1') === null && t.transferKey('data:text/plain,1') === null);

  console.log('matchTransfers');
  const items = [item('a', 'https://cdn.test/a.mp4'), item('b', 'https://cdn.test/b.mp4'), item('c', 'https://cdn.test/c.mp4?id=7')];
  const m = t.matchTransfers(items, [dl('d1', 'https://cdn.test/a.mp4'), dl('d2', 'https://cdn.test/c.mp4')]);
  check('a row whose link is a download matches', m.get('a') === 'd1');
  check('a different path does not match', !m.has('b'));
  check('a row with a query never matches (no false "saved")', !m.has('c'));
  check('a range parameter does not change the match', t.matchTransfers([item('a', 'https://cdn.test/a.mp4?range=0-99')], [dl('d1', 'https://cdn.test/a.mp4')]).get('a') === 'd1');
  check('a finished and an errored download both match', t.matchTransfers(items, [dl('d1', 'https://cdn.test/a.mp4', { state: 'finished' })]).has('a') && t.matchTransfers(items, [dl('d1', 'https://cdn.test/a.mp4', { state: 'error' })]).has('a'));
  check('the newest download wins', t.matchTransfers(items, [dl('old', 'https://cdn.test/a.mp4', { addedAt: 1 }), dl('new', 'https://cdn.test/a.mp4', { addedAt: 9 })]).get('a') === 'new');
  check('no downloads, no tags', t.matchTransfers(items, []).size === 0);
  const streams = ['?range=one', '?range=two', '?bytes=two', ''].map((q, i) => item('s' + i, 'https://cdn.test/v/master.m3u8' + q, { stream: 'hls' }));
  streams.push(item('dash', 'https://cdn.test/v/movie.mpd', { stream: 'dash' }));
  const streamMatches = t.matchTransfers(streams, [dl('d1', 'https://cdn.test/v/master.m3u8'), dl('d2', 'https://cdn.test/v/movie.mpd')]);
  check('HLS and DASH streams never match a query-free transfer snapshot', streams.every(s => !streamMatches.has(s.id)));
  const source = read('components/browser/FoundTray.tsx');
  const press = source.match(/press: \(item: FoundItem\) => \{([\s\S]*?)\n    \},\n    hold:/)?.[1];
  const actions = [];
  if (press) for (const s of streams) require('node:vm').runInNewContext(`(item => { ${press} })(item)`, {
    item: s, picked: null, transfers: new Map(streams.map(x => [x.id, 'd1'])), onOpenTransfer: id => actions.push('transfer'),
    onPickStream: x => actions.push('picker:' + x.id), onPick: () => actions.push('file'),
  });
  check('tapping each HLS or DASH row opens its picker even with a stale transfer match', actions.join() === streams.map(s => 'picker:' + s.id).join());

  await foundButton(dl);

  console.log('wiring');
  const scr = read('app/browser.tsx');
  const button = ['FilesButton.tsx', 'useFoundButton.ts', 'FoundWatcher.tsx'].map((n) => read('components/browser/' + n)).join('\n');
  const tray = ['FoundTray.tsx', 'FoundRows.tsx', 'FoundRow.tsx', 'FoundChips.tsx', 'FoundFilterSheet.tsx', 'useFoundList.ts'].map((n) => read('components/browser/' + n)).join('\n');
  const sheet = read('components/browser/FoundDownload.tsx');
  check('BrowserScreen uses useEngineActions and does not subscribe to telemetry', /useEngineActions\(\)/.test(scr) && !/useMaglevEngine/.test(scr) && !/useEngineTelemetry/.test(scr));
  check('FoundTray reads downloads itself, and only while it is open', /useEngineTelemetry\(\)/.test(tray) && /matchTransfers\(/.test(tray));
  check('the button hears of a change, never of a plain tick, and the screen of neither', /useEngineFact\(/.test(button) && !/useEngineTelemetry|useMaglevEngine/.test(button) && !/useFoundCounts|useFoundPercent|useEngineFact/.test(scr));
  check('the percent is read by the line alone, so a new one draws nothing else', (button.match(/useFoundPercent\(pageUrl\)/g) || []).length === 1 && /function ProgressLine\([^\n]*\n(?:(?!\nfunction )[\s\S])*?useFoundPercent\(pageUrl\)/.test(read('components/browser/FilesButton.tsx')));
  check('downloads are watched on a blank tab too, and any way of opening the list counts as opened', /\n      <FoundWatcher pageUrl=\{page\?\.url\} listOpen=\{trayOpen\} \/>/.test(scr) && /if \(listOpen\) foundListOpened\(pageUrl\)/.test(button));
  check('a download hidden while Undo is up is still heard, so Undo does not bring it back as a new one', /sameDownloads\(heard, allDownloads\)/.test(button) && /telemetryValue = useMemo<EngineTelemetryValue>\(\(\) => \(\{ telemetry, downloads, allDownloads, /.test(read('context/EngineContext.tsx')));
  {
    // Every call that adds a download, in every screen and component. The next thing done with a good answer is the note.
    const files = ['app', 'components'].flatMap((dir) => fs.readdirSync(path.join(root, dir), { recursive: true }).map((f) => `${dir}/${f}`)).filter((f) => /\.tsx?$/.test(f));
    // Not started from a file of the page, or left out on purpose (README of the model). Each is one call, not its whole
    // file: another start added beside it still has to note the page.
    const LEFT_OUT = {
      // A .torrent saved as a file: torrents are not followed.
      'app/add-torrent.tsx': 'await startDownload(rawSource.url, ',
      // Gives the answer to startBatch.ts, which notes it.
      'components/browser/startFound.ts': 'await deps.startDownload(t.url, ',
      // startBatch.ts notes it.
      'components/browser/UnfinishedBatch.tsx': 'await startBatchFile({ headersFor: downloadHeaders, probeUrl, startDownload }, plan, item, ',
      'app/browser.tsx': 'await startBatchFile(deps, plan, item, ',
    };
    const START = /await (?:deps\.)?(?:startDownload|startVideoSiteStream|startFound|startBatchFile)\(/g;
    const NOTE = /if \(res\.ok\) (?:\{\s*)?(?:noteStarted|noteAdded)\(res\.id/g;
    const seen = files.map((f) => [f, read(f)]).filter(([, src]) => src.search(START) >= 0);
    // The two arms of one `stream ? … : …` are one start.
    const starts = (src) => src.replace(/\? await startVideoSiteStream\(/g, '? (').match(START)?.length ?? 0;
    const silentIn = (list) => list.filter(([f, src]) => (src.match(NOTE) || []).length !== starts(f in LEFT_OUT ? src.replace(LEFT_OUT[f], '(') : src)).map(([f]) => f);
    const silent = silentIn(seen);
    check('every way of starting a file of the page notes the page, private tabs too', silent.length === 0 && Object.entries(LEFT_OUT).every(([f, call]) => seen.some(([s, src]) => s === f && src.split(call).length === 2)) && seen.length >= 8, silent.join(', ') || String(seen.length));
    const slipped = Object.keys(LEFT_OUT).filter((f) => silentIn([[f, `${read(f)}\nconst res = await startDownload(url, {});`]]).length === 0);
    check('a start added to a file with an exception is still seen', slipped.length === 0, slipped.join(', '));
    const add = read('app/add-download.tsx');
    const options = read('app/download-options.tsx');
    check('a video handed to Add a link or Download options brings the page in front along, from every place that does it',
      (scr.match(/pathname: '\/add-download', params: \{ url: \w+, foundOn: page\?\.url/g) || []).length === (scr.match(/pathname: '\/add-download'/g) || []).length
      && (add.match(/pathname: '\/download-options'/g) || []).length === (add.match(/\.\.\.foundOnParam\(handed\.current, input\)/g) || []).length
      && /onAdded=\{noteAdded\}/.test(add) && /foundOn=\{/.test(options));
  }
  check('the pages of private downloads are forgotten with the private session', (scr.match(/clearFoundSizes\(\);\s*forgetStartedPages\(\);/g) || []).length === 2);
  check('the text beside the button is gone', !fs.existsSync(path.join(root, 'components/browser/ActiveDownloadChip.tsx')) && !/ActiveDownloadChip/.test(scr));
  check('the tray shows the tag', /foundTray\.inTransfers/.test(tray));
  check('tapping a tagged row opens that transfer', /onOpenTransfer/.test(tray) && /onOpenTransfer=/.test(scr));
  check('the notice offers View', /actionLabel:\s*foundTray\.view/.test(sheet) && /onAction/.test(sheet));
  check('the sheet is told how to open a transfer', /onView/.test(sheet) && /onView=/.test(scr));
  const copy = await import('../constants/copy.ts');
  check('copy exists', copy.foundTray.inTransfers === 'In Transfers' && copy.foundTray.view === 'View');
}

main().then(() => {
  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  console.log('\nall ok');
}, (e) => { console.error(e); process.exit(1); });
