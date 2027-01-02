#!/usr/bin/env node
// The Found list of the browser: order (video first), filters, search, small files, select mode, row text.
// Needs Node 22.18+ (runs TypeScript source directly).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const MB = 1024 * 1024;
const mk = (id, over = {}) => ({
  id, url: `https://cdn.test/${id}.mp4`, kind: 'video', mime: 'video/mp4', ext: 'mp4', name: `${id}.mp4`,
  size: null, width: null, height: null, source: 'network', stream: null, pageUrl: 'https://www.site.test/a', pageTitle: 'A film', ...over,
});

// The Found list's pure rules (#1062): types, order, filters, search, Select all, late sizes and size lookups.
async function filesListRules() {
  const l = await import('../components/browser/foundList.ts');
  const size = await import('../components/search/sizeRange.ts');
  const s = await import('../utils/foundSize.ts');
  const { allSelected } = await import('../components/browser/foundBatch.ts');
  const ids = (a) => a.map((i) => i.id).join();
  const many = (n, over = () => ({})) => Array.from({ length: n }, (_, i) => mk(`f${i}`, over(i)));

  console.log('types');
  const type = (ext, kind = 'other', mime = null) => l.fileTypeOf(mk('t', { ext, kind, mime, name: ext ? `t.${ext}` : 't' }));
  check('subtitles by extension or MIME, not as documents', ['srt', 'vtt', 'ass', 'sub'].every((e) => type(e, 'document') === 'subtitle') && type(null, 'other', 'text/vtt; charset=utf-8') === 'subtitle');
  check('archives by extension or MIME', ['zip', 'rar', '7z', 'gz'].every((e) => type(e) === 'archive') && type(null, 'other', 'application/zip') === 'archive');
  check('app is what the installer warning says', type('apk') === 'app' && type('exe') === 'app' && type(null, 'other', 'application/vnd.android.package-archive') === 'app');
  check('everything else keeps its kind', type('mp4', 'video') === 'video' && type('mp3', 'audio') === 'audio' && type('jpg', 'image') === 'image' && type('pdf', 'document') === 'document' && type(null) === 'other');

  console.log('sort');
  const files = [
    mk('photo', { kind: 'image', ext: 'jpg', size: 127 * 1024 }),
    mk('unknownImg', { kind: 'image', ext: 'jpg' }),
    mk('clip'),
    mk('film', { size: 4 * MB }),
    mk('live', { stream: 'hls', ext: 'm3u8' }),
    mk('doc', { kind: 'document', ext: 'pdf' }),
  ];
  const sizeOf = (i) => i.size;
  const nameOf = (i) => i.name;
  check('largest: known sizes with the unknown videos and streams right after the largest video, then other unknowns; newest first in a tie', ids(l.sortFiles(files, 'largest', sizeOf, nameOf)) === 'film,live,clip,photo,doc,unknownImg');
  {
    const big = mk('zip', { kind: 'archive', ext: 'zip', size: 900 * MB });
    const short = mk('short', { size: 2 * MB });
    const after = ids(l.sortFiles([short, ...files, big], 'largest', sizeOf, nameOf));
    check('a larger file that is no video stays above, smaller videos go below', after === 'zip,film,live,clip,short,photo,doc,unknownImg', after);
    const measured = mk('hls', { stream: 'hls', ext: 'm3u8', size: 50 * MB });
    const stream = ids(l.sortFiles([measured, ...files], 'largest', sizeOf, nameOf));
    check('a stream with a known size counts as a known video', stream === 'hls,live,clip,film,photo,doc,unknownImg', stream);
    const none = ids(l.sortFiles([...files.filter((i) => i.id !== 'film'), big], 'largest', sizeOf, nameOf));
    check('with no video of a known size the unknown ones are first', none === 'live,clip,zip,photo,doc,unknownImg', none);
    const known = ids(l.sortFiles([files[0], short, files[3]], 'largest', sizeOf, nameOf));
    check('with no unknown video the order is by size', known === 'film,short,photo', known);
  }
  check('newest found first', ids(l.sortFiles(files, 'newest', sizeOf, nameOf)) === 'doc,live,film,clip,unknownImg,photo');
  check('by the shown name', ids(l.sortFiles([mk('b', { name: 'b10' }), mk('a', { name: 'B9' }), mk('c', { name: 'a' })], 'name', sizeOf, nameOf)) === 'c,a,b');
  check('0, 1 and 500 files sort', l.sortFiles([], 'largest', sizeOf, nameOf).length === 0 && l.sortFiles([mk('a')], 'largest', sizeOf, nameOf).length === 1 && l.sortFiles(many(500), 'largest', sizeOf, nameOf).length === 500);

  {
    // 30 videos, three lookups at a time: half of them have answered when the list settles.
    const clips = many(30);
    const got = new Map(clips.slice(0, 15).map((i, n) => [i.id, (n + 1) * MB]));
    const half = l.sortFiles(clips, 'largest', (i) => got.get(i.id), nameOf, (i) => (got.has(i.id) ? 'done' : 'asking')).map((i) => i.id);
    check('not measured yet is not unknown: measured files lead, largest first', half[0] === 'f14' && half.slice(0, 15).every((id) => got.has(id)), half.join());
    check('files still waiting keep page order below them', half.slice(15).join() === clips.slice(15).map((i) => i.id).join(), half.slice(15).join());
    const state = { photo: 'done', unknownImg: 'later', clip: 'later', film: 'done', live: 'asking', doc: 'asking' };
    const mixed = ids(l.sortFiles(files, 'largest', sizeOf, nameOf, (i) => state[i.id]));
    check('a video nobody will measure goes where a stream goes; a picture nobody will measure comes last', mixed === 'film,live,clip,photo,doc,unknownImg', mixed);
    const waits = ids(l.sortFiles(files, 'largest', sizeOf, nameOf, (i) => (i.id === 'clip' ? 'asking' : state[i.id])));
    check('a video that waits for its size stays below the measured files', waits === 'film,live,photo,clip,doc,unknownImg', waits);
    const mobile = ids(l.sortFiles(files, 'largest', sizeOf, nameOf, (i) => (sizeOf(i) ? 'done' : 'later')));
    check('on mobile data, with no lookups planned, the videos are still above the other files', mobile === 'film,live,clip,photo,unknownImg,doc', mobile);
    check('before any answer the list is in page order', ids(l.sortFiles(clips, 'largest', () => null, nameOf, () => 'asking')) === ids(clips));
  }

  console.log('filters and search');
  const ctx = { sizeOf, nameOf: (i) => i.shown ?? i.name, inTransfers: (i) => i.id === 'film' };
  const run = (f) => ids(files.filter((i) => l.passes(i, { ...l.NO_FILTERS, ...f }, ctx)));
  check('types add up', run({ types: new Set(['image', 'document']) }) === 'photo,unknownImg,doc');
  check('a size limit keeps unknown sizes unless switched off', run({ size: { minBytes: MB } }) === 'unknownImg,clip,film,live,doc' && run({ size: { minBytes: MB }, unknownSize: false }) === 'film');
  check('the unknown-size switch does nothing without a limit', run({ unknownSize: false }) === ids(files));
  check('format', run({ formats: new Set(['HLS']) }) === 'live');
  check('files already in Transfers can be hidden', !run({ hideInTransfers: true }).includes('film'));
  check('search matches the shown and the file name, ignoring case and accents', l.passes(mk('e', { name: 'Show.S01.en.srt', shown: 'Été à Paris' }), { ...l.NO_FILTERS, query: 'ETE A' }, ctx) && l.passes(mk('e', { name: 'Show.S01.en.srt', shown: 'Title' }), { ...l.NO_FILTERS, query: '.en.' }, ctx));
  check('the badge counts sheet filters only', l.filterCount({ ...l.NO_FILTERS, types: new Set(['video']), query: 'x' }) === 0 && l.filterCount({ ...l.NO_FILTERS, size: { minBytes: 1 }, formats: new Set(['MP4']), hideInTransfers: true }) === 3);
  check('any filter at all', l.isFiltered({ ...l.NO_FILTERS, query: 'x' }) && l.isFiltered({ ...l.NO_FILTERS, types: new Set(['video']) }) && !l.isFiltered({ ...l.NO_FILTERS, query: '  ' }));
  check('a format the chosen types no longer have is dropped', [...l.keptFormats(new Set(['MP4', 'JPG']), new Set(['image']), files)].join() === 'JPG');
  check('images say their dimensions', (await import('../components/browser/foundFilter.ts')).foundDetail(mk('p', { kind: 'image', width: 1600, height: 1200 })) === '1600 × 1200');

  console.log('file size stops');
  const st = l.FILE_SIZE_STOPS;
  check('small stops for files', st[0] === 0 && st[1] === 100 * 1024 && st[st.length - 1] === Infinity && st.length === 14);
  const labels = size.sizeThumbLabels(size.toFilter(1, 3, st));
  check('search helpers take the stops', labels.low === '100 KB' && labels.high === '1 MB' && size.toFilter(1, 13, st).minBytes === 100 * 1024 && size.stopsFor({ maxBytes: 5 * MB }, st).high === 4 && size.clampRange(20, 20, st).high === 13);
  check('search keeps its own stops', size.sizeThumbLabels(size.toFilter(1, 3)).low === '50 MB');

  console.log('select all');
  for (const n of [0, 1, 25, 26, 500]) {
    const list = many(n);
    const first = l.selectMore(list, new Set(), () => false);
    check(`${n} files: takes all of them, in list order`, [...first].join() === ids(list));
    check(`${n} files: then says so`, allSelected(first, list) === (n > 0));
  }
  {
    const odd = [mk('hls', { stream: 'hls' }), mk('apk', { ext: 'apk', kind: 'other', mime: null }), mk('sent'), mk('unk'), mk('ok', { size: MB })];
    check('leaves out streams, installers, files in Transfers', [...l.selectMore(odd, new Set(), (i) => i.id === 'sent')].join() === 'unk,ok');
    check('keeps hand ticks', l.selectMore(odd, new Set(['apk']), () => false).has('apk'));
    {
      const why = (i) => l.whyLeftOut(i, { inTransfers: (x) => x.id === 'sent', sizeOf, sizeLimited: true });
      const left = l.leftOut(odd, new Set(['ok']), why);
      check('says how many it left out, by reason', left.total === 4 && left.reasons.map((r) => r.why + r.n).join() === 'stream1,app1,transfers1,unknown1', JSON.stringify(left));
      check('an app ticked by hand is not left out', l.leftOut(odd, new Set(['ok', 'apk']), why).total === 3);
      const began = l.afterBatch({ ...l.newFilesView(), picked: new Set(['ok']) }, [odd[4]], null);
      check('files of a batch that is still being added are not picked again, the failed ones are', began.picked === null && began.started.has('ok') && !l.afterBatch(began, [odd[4]], [odd[4]]).started.has('ok'));
    }
    const sent = new Set();
    check('a size limit leaves out unknown sizes', [...l.selectMore(odd, sent, (i) => l.whyLeftOut(i, { inTransfers: (x) => x.id === 'sent', sizeOf, sizeLimited: true }) !== null)].join() === 'ok');
  }

  console.log('late sizes and new files');
  {
    const sizes = new Map([['a', 3], ['b', 2], ['c', 1]]);
    const order = (items) => l.sortFiles(items, 'largest', (i) => sizes.get(i.id) ?? null, nameOf).map((i) => i.id);
    const items = ['a', 'b', 'c'].map((id) => mk(id, { kind: 'document' }));
    let held = l.holdOrder(null, order(items));
    check('opening takes the ranked order', held.view.join() === 'a,b,c' && !held.stale);
    sizes.set('c', 10);
    held = l.holdOrder(held, order(items));
    check('a late size moves nothing and asks to sort again', held.view.join() === 'a,b,c' && held.stale);
    held = l.holdOrder(held, order([...items, mk('d', { kind: 'document' }), mk('e')]));
    check('new files go after the rows already there', held.view.slice(0, 3).join() === 'a,b,c' && held.view.length === 5);
    held = l.holdOrder(held, order(items.slice(1)));
    check('a removed row drops out', held.view.join() === 'b,c');
    held = l.holdOrder(held, order(items));
    check('Undo puts it back where it was', held.view.join() === 'a,b,c');
    check('Sort again takes the ranked order', l.holdOrder(null, order(items)).view.join() === 'c,a,b');
  }

  console.log('size lookups');
  {
    const list = [...many(100, () => ({ kind: 'image', ext: 'jpg' })), ...Array.from({ length: 80 }, (_, i) => mk(`v${i}`)), mk('zip', { kind: 'other', ext: 'zip' })];
    const base = { sort: 'largest', sizeLimited: false, types: new Set(), metered: false };
    const plan = l.lookupsLeft(list, () => false, new Set(), base);
    check('largest: no images, at most 60 a page', plan.length === 60 && plan.every((i) => i.kind !== 'image'));
    check('the cap counts what was already asked', l.lookupsLeft(list, () => false, new Set(many(58).map((i) => i.id + '-gone')), base).length === 2);
    const streams = Array.from({ length: 40 }, (_, i) => mk('s' + i, { stream: 'hls', url: 'https://' + (i < 30 ? 'a' : 'b') + '.test/' + i + '.m3u8' }));
    const first = l.lookupsLeft(streams, () => false, new Set(), base).map((i) => i.id);
    check('streams: eight a server in the background', first.length === 16 && first[7] === 's7' && first[8] === 's30');
    check('the ones asked before count', l.lookupsLeft(streams, (i) => first.includes(i.id), new Set(first), base).length === 0);
    check('a size limit asks for every stream', l.lookupsLeft(streams, () => false, new Set(), { ...base, sizeLimited: true }).length === 40);
    check('video before archives', l.lookupPlan([mk('z', { kind: 'other', ext: 'zip' }), mk('v')], base).map((i) => i.id).join() === 'v,z');
    check('mobile data or another sort: nothing in the background', l.lookupPlan(list, { ...base, metered: true }).length === 0 && l.lookupPlan(list, { ...base, sort: 'name' }).length === 0);
    const asked = new Set(['v0', 'v1']);
    const left = l.lookupsLeft(list, (i) => i.id === 'v0', asked, base);
    check('a size that was forgotten is asked for again, over the cap or not', left[0].id === 'v1' && left.length === 59 && l.lookupsLeft(list, () => false, new Set(list.map((i) => i.id)), { ...base, sizeLimited: true }).length === list.length);
    check('nothing is asked twice while its size is known', l.lookupsLeft(list, () => true, asked, base).length === 0);
    check('with a size limit too, the likely largest are asked first', l.lookupPlan([mk('i', { kind: 'image', ext: 'jpg' }), mk('z', { kind: 'other', ext: 'zip' }), mk('v')], { ...base, sizeLimited: true }).map((i) => i.id).join() === 'v,z,i');
    check('a size limit looks up every chosen file, images too', l.lookupPlan(list, { ...base, sizeLimited: true, metered: true, types: new Set(['image']) }).length === 100);
  }
  {
    const prober = s.createSizeProber({ concurrency: 1 });
    let ran = 0;
    let open;
    const first = prober.run('a', () => new Promise((r) => { open = r; }));
    let wanted = true;
    const dropped = prober.run('b', async () => ++ran, () => wanted);
    wanted = false;
    await new Promise((r) => setImmediate(r));
    open({ size: null, page: false });
    await first;
    check('a queued lookup nobody wants any more never starts and is not cached', (await dropped) === undefined && ran === 0 && prober.peek('b') === undefined);
    await prober.run('c', async () => ({ size: 5, page: false }));
    prober.forgetUnknown();
    check('Scan again asks again only where there was no answer', prober.peek('a') === undefined && prober.peek('c').size === 5);
    const small = s.createSizeProber({ limit: 3 });
    for (const k of ['a', 'b', 'c']) await small.run(k, async () => ({ size: 1, page: false }));
    small.peek('a');
    await small.run('d', async () => ({ size: 1, page: false }));
    check('a full memory forgets the size nobody looked at longest, never one in use', small.peek('a') !== undefined && small.peek('b') === undefined && small.peek('d') !== undefined);
    let late;
    const going = prober.run('d', () => new Promise((r) => { late = r; }));
    await new Promise((r) => setImmediate(r));
    prober.clear();
    check('ending private browsing forgets every address', prober.peek('c') === undefined);
    late({ size: 7, page: false });
    await going;
    check('and an answer that comes after it is not kept', prober.peek('d') === undefined);
    await prober.run('d', async () => ({ size: 8, page: false }));
    check('the same address can be asked again', prober.peek('d').size === 8);
  }

  console.log('room for the rows');
  {
    const r = await import('../components/browser/foundRoom.ts');
    // Heights in dp measured on a 320 by 640 dp screen: the part of the sheet between its title and its buttons, then the chips and the sort line.
    check('normal text: chips and line stay above the list', !r.tooTight({ body: 326, top: 96, height: 640, fontScale: 1 }, false) && !r.tooTight({ body: 231, top: 48, height: 640, fontScale: 1 }, false));
    check('200 percent text: no room for two rows, so they scroll with it', r.tooTight({ body: 210, top: 96, height: 640, fontScale: 2 }, false));
    check('a low window does the same at normal text size', r.tooTight({ body: 112, top: 96, height: 360, fontScale: 1 }, false));
    check('large text on a tall screen keeps them fixed', !r.tooTight({ body: 520, top: 96, height: 1000, fontScale: 2 }, false));
    // Scrolling them away also gives the list the subtitle's place and a taller sheet. That room must not count as reason to put them back.
    let flips = 0;
    for (let height = 320; height <= 1000; height += 20) for (const fontScale of [0.85, 1, 1.15, 1.3, 1.5, 1.8, 2]) for (let body = 40; body < height; body += 8) {
      const title = Math.max(44, 26 * fontScale + 4);
      const gained = Math.max(44, 60 * fontScale + 4) - title + 8 + Math.max(0, height * 0.15 - 40);
      const top = 48 + 48 * Math.max(1, fontScale * 0.8);
      if (r.tooTight({ body, top, height, fontScale }, false) && !r.tooTight({ body: body + gained, top, height, fontScale }, true)) flips++;
    }
    check('the layout never flips to and fro', flips === 0, String(flips));
    // The reasons under "Why?": six of them at 200 percent are far taller than what is left.
    const open = (o) => r.reasonsRoom(o);
    check('open reasons leave the list two rows and scroll past that', 500 - 96 - 44 - open({ body: 500, top: 96, fontScale: 1 }) >= 112 && 700 - 96 - 88 - open({ body: 700, top: 96, fontScale: 2 }) >= 224);
    check('and two of them can always be read', open({ body: 200, top: 96, fontScale: 1 }) === 48 && open({ body: 210, top: 96, fontScale: 2 }) === 96);
    check('a little keyboard, then none: back to normal', !r.tooTight({ body: 331, top: 96, height: 569, fontScale: 1 }, true));
  }

  console.log('ticked files and a full list');
  {
    const full = many(500);
    const pushed = [...full.slice(2), mk('n1'), mk('n2')];
    const ticked = new Set(['f0', 'f400']);
    const kept = l.keepTicked(full, pushed, ticked);
    check('a ticked file the full page pushed out stays', kept.length === 501 && kept[0].id === 'f0' && !kept.some((i) => i.id === 'f1'));
    check('also when more files come', l.keepTicked(kept, [...pushed.slice(1), mk('n3')], ticked)[0].id === 'f0');
    check('and goes once it is not ticked', l.keepTicked(kept, pushed, new Set(['f400'])) === pushed && l.keepTicked(kept, pushed, null) === pushed);
    check('a list with room keeps nothing the page took back', l.keepTicked(many(3), many(2), new Set(['f2'])).length === 2);
    {
      const streams = many(9, () => ({ stream: 'hls', ext: 'm3u8' }));
      const left = streams.slice(1);
      const tick = new Set(['f0']);
      const held = l.keepTicked(streams, left, tick);
      check('a ticked stream the page took back stays, also in a short list', ids(held) === ids(streams), ids(held));
      check('and goes once it is not ticked', l.keepTicked(held, left, new Set(['f3'])) === left && l.keepTicked(held, left, null) === left);
      check('a stream that was not ticked goes', l.keepTicked(streams, left, new Set(['f3'])) === left);
      const back = [...left, mk('f0', { stream: 'hls', ext: 'm3u8' })];
      check('one that comes back is listed once', l.keepTicked(held, back, tick) === back);
    }
    const view = { ...l.newFilesView(), picked: new Set() };
    check('a batch that ends leaves select mode open', l.afterBatch(view, [full[0]], []).picked?.size === 0 && l.afterBatch({ ...view, picked: null }, [full[0]], []).picked === null);
  }

  console.log('nothing matches');
  check('the reason is in words', l.noMatchText({ ...l.NO_FILTERS, types: new Set(['subtitle']), size: { minBytes: 100 * MB } }) === 'No subtitles over 100 MB');
  check('a search says what it looked for', l.noMatchText({ ...l.NO_FILTERS, query: 'cat' }) === 'Nothing here is called "cat".');
}

/** The hook itself, with just enough of React to run it, a clock moved by hand and sizes that arrive when told. */
async function timedSort() {
  console.log('the one timed sort');
  const ts = require('typescript');
  const l = await import('../components/browser/foundList.ts');
  const code = ts.transpileModule(read('components/browser/useFoundList.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const ids = (list) => list.map((i) => i.id).join();
  const shared = {
    '../../constants/copy': await import('../constants/copy.ts'),
    '../search/sizeRange': await import('../components/search/sizeRange.ts'),
    './foundFilter': await import('../components/browser/foundFilter.ts'),
    './foundRowText': await import('../components/browser/foundRowText.ts'),
    './foundList': l,
  };
  const open = (items, { reader = false, metered = false, lookUpSize = () => new Promise(() => {}), restLeft = () => 0 } = {}) => {
    const sizes = new Map();
    const timers = new Map();
    const slots = [];
    let now = 0, at = 0, timerId = 0, dirty = false, effects = [], known;
    const same = (a, b) => !!a && !!b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
    const slot = (make) => slots[at++] ?? (slots[at - 1] = make());
    const useMemo = (make, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) { s.deps = deps; s.v = make(); } return s.v; };
    const React = {
      useState: (first) => { const s = slot(() => { const c = { v: typeof first === 'function' ? first() : first }; c.set = (n) => { const v = typeof n === 'function' ? n(c.v) : n; if (!Object.is(v, c.v)) { c.v = v; dirty = true; } }; return c; }); return [s.v, s.set]; },
      useRef: (first) => slot(() => ({ current: first })),
      useMemo,
      useCallback: (fn, deps) => useMemo(() => fn, deps),
      useEffect: (run, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) effects.push(() => { s.deps = deps; s.stop?.(); s.stop = run() || undefined; }); },
    };
    const learn = () => { known = { sizeOf: (i) => i.size ?? sizes.get(i.id) ?? null, pageOf: () => false }; };
    learn();
    const actions = { probeStream() {} };
    const modules = {
      ...shared,
      react: React,
      'react-native': { AccessibilityInfo: { announceForAccessibility() {} } },
      'maglev-engine': { sanitizeFileName: (n) => n },
      '../../context/EngineContext': { useEngineActions: () => actions, useEngineState: () => ({ onMeteredNetwork: metered }) },
      '../../utils/prefs/browser': { useBrowserPrefs: () => [{ filesSort: 'largest', hideSmallFiles: false, nameFilesAfterPage: false }] },
      '../ui/useScreenReader': { useScreenReader: () => reader },
      './useFoundSize': { useKnownFiles: () => known, useAskRound: () => 0, sizeSettled: (i) => i.size != null || sizes.has(i.id) || restLeft(i) > 0, lookUpSize, restLeft },
    };
    const out = {};
    new Function('require', 'exports', 'setTimeout', 'clearTimeout', code)((name) => modules[name], out,
      (fn, ms) => { timers.set(++timerId, { fn, at: now + ms }); return timerId; }, (id) => timers.delete(id));
    const props = { visible: true, items, view: l.newFilesView(), transfers: new Map(), userAgent: '' };
    let list;
    const draw = () => {
      for (let i = 0; i < 20; i++) {
        at = 0; dirty = false; effects = [];
        list = out.useFoundList(props);
        if (dirty) continue;
        for (const run of effects) run();
        if (!dirty) return;
      }
      throw new Error('the list never settles');
    };
    draw();
    return {
      order: () => ids(list.shown),
      list: () => list,
      learn: (more) => { for (const [id, size] of Object.entries(more)) sizes.set(id, size); learn(); draw(); },
      wait: (ms) => { now += ms; for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn(); } draw(); },
      set: (change) => { Object.assign(props, change); draw(); },
      view: (change) => { props.view = { ...props.view, ...change }; draw(); },
      act: (fn) => { fn(list); draw(); },
    };
  };
  const four = ['a', 'b', 'c', 'd'].map((id) => mk(id));
  {
    const s = open(four);
    check('opens in page order while no size is known', s.order() === 'a,b,c,d', s.order());
    s.learn({ b: 2 * MB, c: 3 * MB });
    check('sizes that come before it move nothing and need no button yet', s.order() === 'a,b,c,d' && !s.list().stale);
    s.wait(1500);
    check('1.5 seconds after opening the measured files take their places', s.order() === 'c,b,a,d' && !s.list().stale, s.order());
    s.learn({ d: 9 * MB });
    s.learn({ a: 5 * MB });
    s.wait(10000);
    check('the last sizes move no row: "Sort again" is offered instead', s.order() === 'c,b,a,d' && s.list().stale, s.order());
    s.act((list) => list.sortNow());
    check('Sort again puts them in order', s.order() === 'd,a,c,b' && !s.list().stale, s.order());
  }
  {
    const s = open(four);
    s.learn({ a: MB, b: 2 * MB, c: 3 * MB, d: 4 * MB });
    check('with every size in, the timed sort comes at once', s.order() === 'd,c,b,a', s.order());
    s.set({ items: [...four, mk('e', { size: 99 * MB })] });
    s.wait(10000);
    check('and is not repeated for a file that comes later', s.order() === 'd,c,b,a,e' && s.list().stale, s.order());
  }
  {
    const sized = [mk('a', { size: 9 * MB }), mk('b', { size: 5 * MB }), mk('c', { size: 2 * MB })];
    const plays = (...x) => ({ playing: new Set(x) });
    const s = open(sized);
    check('with nothing playing the largest is first', s.order() === 'a,b,c', s.order());
    s.set(plays('c'));
    check('what starts to play goes first and the others keep their order', s.order() === 'c,a,b' && !s.list().stale, s.order());
    s.set(plays());
    s.set(plays('c'));
    check('a pause moves nothing', s.order() === 'c,a,b', s.order());
    s.set(plays());
    check('nor does its end', s.order() === 'c,a,b', s.order());
    s.set({ ...plays('n'), items: [...sized, mk('n', { size: MB })] });
    check('the next video goes above it, also one that was just found', s.order() === 'n,c,a,b', s.order());
    s.view({ picked: new Set(['a']) });
    s.set(plays('b'));
    check('no row moves while files are ticked', s.order() === 'n,c,a,b', s.order());
    s.view({ picked: null });
    check('it moves when that is over', s.order() === 'b,n,c,a', s.order());
    s.set({ visible: false, ...plays() });
    s.set({ visible: true, view: l.newFilesView() });
    check('the next opening sorts afresh', s.order() === 'a,b,c,n', s.order());
    const read = open(sized, { reader: true });
    read.set(plays('c'));
    check('no row moves under a screen reader', read.order() === 'a,b,c', read.order());
    check('the playing row is first in every order', ['largest', 'newest', 'name', 'found'].every((sort) =>
      l.listFiles({ items: sized, tiny: [], filters: l.NO_FILTERS, sort, hideSmall: false, showSmall: false, ctx: { sizeOf: (i) => i.size, nameOf: (i) => i.id, inTransfers: () => false }, held: null, lead: new Set(['b']) }).shown[0].id === 'b'));
  }
  const ways = {
    'a touch or a scroll': (s) => s.act((list) => list.noteTouch()),
    Select: (s) => s.view({ picked: new Set() }),
    'opening the search': (s) => s.view({ searching: true }),
    'Show small': (s) => s.view({ showSmall: true }),
    'a type chip': (s) => s.view({ filters: { ...l.NO_FILTERS, types: new Set(['video']) } }),
    'a typed name': (s) => s.view({ filters: { ...l.NO_FILTERS, query: 'mp4' } }),
  };
  for (const [name, act] of Object.entries(ways)) {
    const s = open(four);
    act(s);
    s.learn({ b: 2 * MB, c: 3 * MB });
    s.wait(1500);
    check(`${name} before it: no row moves by itself, and "Sort again" is there`, s.order() === 'a,b,c,d' && s.list().stale, s.order());
  }
  {
    const s = open(four, { reader: true });
    s.learn({ b: 2 * MB, c: 3 * MB });
    s.wait(1500);
    check('with a screen reader on no row moves by itself', s.order() === 'a,b,c,d' && s.list().stale, s.order());
  }
  {
    const s = open(four);
    s.wait(1500);
    const listedNew = () => [...s.list().newIds].sort().join();
    check('nothing is new when the list opens', listedNew() === '' && s.list().unseen.size === 0);
    s.list().noteScan();
    s.set({ items: [...four, mk('e'), mk('f')] });
    check('Scan again: the list, its order and the new files after it', s.order() === 'a,b,c,d,e,f' && listedNew() === 'e,f' && s.list().unseen.size === 2, s.order());
    s.list().noteShown(new Set(['e', 'f']));
    s.set({});
    check('Show led to them: they stay marked, and the button is gone', listedNew() === 'e,f' && s.list().unseen.size === 0);
    s.set({ items: [...four, mk('e'), mk('f'), mk('g')] });
    check('a file the page adds by itself is new in the same way', listedNew() === 'e,f,g' && [...s.list().unseen].join() === 'g');
    s.list().noteScan();
    s.set({});
    check('the next Scan again takes the marks away', listedNew() === '');
    s.view({ filters: { ...l.NO_FILTERS, types: new Set(['audio']) } });
    s.set({ items: [...four, mk('e'), mk('f'), mk('g'), mk('h')] });
    check('a new file that a filter hides is still told', [...s.list().unseen].join() === 'h' && s.order() === '');
    const cleared = l.clearHiding(mk('h'), { ...l.NO_FILTERS, types: new Set(['audio']), formats: new Set(['MP4']), query: '' }, s.list().filterContext);
    check('Show clears only what hides it', cleared.types.size === 0 && cleared.formats.size === 1);
    s.set({ visible: false });
    s.set({ visible: true });
    s.wait(1500);
    check('closing the list takes the marks away', listedNew() === '');
  }
  {
    const s = open([]);
    s.wait(3000);
    s.set({ items: four });
    s.learn({ b: 2 * MB });
    s.wait(1500);
    check('a list that opens empty gets its timed sort after the first files', s.order() === 'b,a,c,d', s.order());
    s.set({ visible: false });
    s.learn({ c: 3 * MB });
    s.set({ visible: true });
    check('the next opening sorts afresh', s.order() === 'c,b,a,d', s.order());
  }
  {
    const asked = [];
    let rest = 0;
    const s = open(four, { restLeft: () => rest, lookUpSize: async (i) => { if (!rest) { asked.push(i.id); rest = 30000; } } });
    const settle = () => new Promise((r) => setImmediate(r));
    await settle();
    check('a server that asks for a break gets no more background lookups', asked.join() === 'a', asked.join());
    s.wait(29000);
    await settle();
    check('not before the break is over', asked.length === 1);
    rest = 0;
    s.wait(1000);
    await settle();
    check('then the lookups go on by themselves', asked.length === 2, asked.join());
    s.set({ visible: false });
    rest = 0;
    s.wait(60000);
    await settle();
    check('a closed list asks for nothing', asked.length === 2, asked.join());
  }
  {
    const s = open([mk('pic', { kind: 'image', ext: 'jpg' }), mk('clip'), mk('film', { size: 9 * MB })], { metered: true });
    check('on mobile data the video of unknown size is right after the known one, the picture at the end', s.order() === 'film,clip,pic', s.order());
  }
}

/** The same context with one file's size known. */
const ctxWith = (ctx, id, bytes) => ({ ...ctx, sizeOf: (i) => (i.id === id ? bytes : i.size) });

async function main() {
  const f = await import('../components/browser/foundFilter.ts');
  const prefs = await import('../utils/prefs/browser.ts');
  const copy = await import('../constants/copy.ts');

  console.log('what a page starts with');
  const l = await import('../components/browser/foundList.ts');
  const row = await import('../components/browser/foundRowText.ts');
  const tabs = await import('../utils/browser/tabData.ts');
  const plain = { sizeOf: (i) => i.size, nameOf: (i) => i.name, inTransfers: () => false };
  const listOf = (files, over = {}) => l.listFiles({ items: files, tiny: [], filters: l.NO_FILTERS, sort: 'largest', hideSmall: true, showSmall: false, ctx: plain, held: null, ...over });
  const idsOf = (r) => r.shown.map((i) => i.id).join();
  {
    // The list opens on All, so nothing is hidden, and the video is still first, known size or not.
    const page = [mk('b', { kind: 'image', ext: 'jpg', size: 9 * MB }), mk('a'), mk('c', { kind: 'document', ext: 'pdf' })];
    check('opens on All, with the video first when there is one', l.newFilesView().filters.types.size === 0 && idsOf(listOf(page)) === 'a,b,c');
    check('opens on All when there is no video', idsOf(listOf([page[0], page[2]])) === 'b,c');
    const tab = tabs.getTabData('one');
    let drawn = 0;
    let screen = 0;
    const stop = [tabs.subscribeFilesView(() => drawn++), tabs.subscribeTabData(() => screen++)];
    tabs.updateFilesView('one', { filters: { ...l.NO_FILTERS, types: new Set(['image']) }, picked: new Set(['b']) });
    check('a chosen type is kept with the tab, and only the list draws again', tabs.getFilesView('one').filters.types.has('image') && tab.files === tabs.getFilesView('one') && drawn === 1 && screen === 0);
    check('another tab has its own', tabs.getTabData('two').files.filters.types.size === 0 && tabs.getFilesView('two') !== tabs.getFilesView('one'));
    tab.files = l.newFilesView();
    check('a new page starts with no filter, no search and no ticks', tabs.getFilesView('one').filters === l.NO_FILTERS && tabs.getFilesView('one').picked === null && !tabs.getFilesView('one').searching);
    tabs.tabData.delete('one');
    tabs.updateFilesView('one', { searching: true });
    check('a closed tab leaves nothing behind', !tabs.tabData.has('one') && !tabs.getFilesView('one').searching);
    stop.forEach((s) => s());
  }
  check('the order is kept for every page, largest first until it is changed', prefs.defaultBrowserPrefs().filesSort === 'largest' && prefs.normalizeBrowserPrefs({ filesSort: 'name' }).filesSort === 'name' && prefs.normalizeBrowserPrefs({ filesSort: 'smallest' }).filesSort === 'largest' && prefs.normalizeBrowserPrefs({}).filesSort === 'largest');

  console.log('row text');
  const said = (item, over = {}) => row.foundRowMeta(item, { size: null, estimate: false, height: null, pending: false, ...over });
  check('the page title is not on every row: all rows are from one page', said(mk('a')).text === 'Size unknown · MP4', said(mk('a')).text);
  check('a blank title adds no site host either', !/site\.test/.test(said(mk('a', { pageTitle: '  ' })).text) && !/example/.test(said(mk('a', { pageTitle: '', pageUrl: 'https://m.news.example.co.uk/x' })).text));
  check('a file never names the CDN host', !/cdn\.test/.test(said(mk('a', { pageTitle: '' })).text));
  check('a stream of unknown quality still names its host, to tell two apart', /cdn\.test/.test(said(mk('s', { stream: 'hls', ext: 'm3u8' })).text));
  {
    const one = mk('one', { name: 'Film', stream: 'hls', ext: 'm3u8', url: 'https://one.test/master.m3u8', height: null });
    const two = mk('two', { name: 'Film', stream: 'hls', ext: 'm3u8', url: 'https://two.test/master.m3u8', height: null });
    const labels = row.streamRowLabels([one, two]);
    const details = [one, two].map(item => row.foundRowMeta(item, { size: null, estimate: false, height: 720, pending: false }, false, labels.get(item.id)));
    check('equal probed qualities keep different stream hosts on screen and spoken', details[0].text !== details[1].text && details[0].spoken !== details[1].spoken && /one\.test/.test(details[0].text) && /two\.test/.test(details[1].text));
  }
  {
    const hls = mk('hls', { name: 'Film', stream: 'hls', ext: 'm3u8', url: 'https://cdn.test/master.m3u8', height: null });
    const dash = mk('dash', { name: 'Film', stream: 'dash', ext: 'mpd', url: 'https://cdn.test/master.mpd', height: null });
    const labels = row.streamRowLabels([hls, dash]);
    const [one, two] = [hls, dash].map(item => row.foundRowMeta(item, { size: null, estimate: false, height: 720, pending: false }, false, labels.get(item.id)));
    check('same-host streams with different formats stay distinct after learning the same quality', one.text !== two.text && one.spoken !== two.spoken);
  }
  check('a dash while a size may still come, words once nobody would tell', said(mk('a'), { pending: true }).text === '— · MP4' && said(mk('a')).text.startsWith('Size unknown'));
  check('an estimate is "~" on screen and "about" aloud', /^~2\.0 MB/.test(said(mk('s', { stream: 'hls', ext: 'm3u8' }), { size: 2 * MB, estimate: true }).text) && /^about 2\.0 MB, /.test(said(mk('s', { stream: 'hls', ext: 'm3u8' }), { size: 2 * MB, estimate: true }).spoken));
  check('nothing is read for a size still on its way', said(mk('a'), { pending: true }).spoken === 'MP4');
  check('the size stays in one piece in a right-to-left language', row.foundRowMeta(mk('a'), { size: 3 * MB, estimate: false, height: null, pending: false }, true).text === '\u{2066}3.0 MB\u{2069} · MP4');
  check('naming after the page can be switched off', row.foundRowName(mk('v', { name: 'videoplayback' }), true, (n) => n).startsWith('A film') && row.foundRowName(mk('v', { name: 'videoplayback' }), false, (n) => n) === 'videoplayback');

  console.log('small and late files');
  {
    // No video has a known size, so the unknown one sorts first. Its late size would move it, unless its place is held.
    const big = mk('big', { kind: 'archive', ext: 'zip', size: 9 * MB });
    const late = mk('late');
    const icon = mk('icon', { kind: 'image', ext: 'png', size: 1024 });
    const files = [big, late, icon];
    const first = listOf(files, { tiny: [icon] });
    check('a small file is hidden and counted for "Show small"', idsOf(first) === 'late,big' && first.smallHidden === 1 && first.base.length === 2 && first.all === 2);
    const show = listOf(files, { tiny: [icon], showSmall: true });
    check('"Show small" lists it, marked', idsOf(show) === 'late,big,icon' && [...show.smallListed].join() === 'icon' && show.smallHidden === 0);
    check('with the setting off no file is called small', listOf(files, { tiny: [icon], hideSmall: false }).smallListed.size === 0);
    const tiny = { ...ctxWith(plain, 'late', 2048) };
    const later = listOf(files, { tiny: [icon, late], held: first.held, ctx: tiny });
    check('a listed file that turns out small stays where it was, marked', idsOf(later) === 'late,big' && [...later.smallListed].join() === 'late');
    check('and leaves with the next fresh sort', idsOf(listOf(files, { tiny: [icon, late], ctx: tiny })) === 'big');
    const over1 = { ...l.NO_FILTERS, size: { minBytes: MB } };
    const limited = listOf(files, { filters: over1 });
    const lateSmall = listOf(files, { filters: over1, held: limited.held, ctx: tiny });
    check('a listed file whose size comes and does not fit stays, marked', idsOf(limited) === 'late,big' && idsOf(lateSmall) === 'late,big' && [...lateSmall.outside].join() === 'late');
    const gone = listOf([big], { held: first.held });
    check('Undo puts a removed file back in its place', idsOf(gone) === 'big' && idsOf(listOf([big, late], { held: gone.held })) === 'late,big');
    const cleared = listOf([], { held: first.held });
    check('after an emptied list the next files are sorted afresh', idsOf(listOf([mk('y', { kind: 'archive', ext: 'zip', size: MB }), mk('x')], { held: cleared.held })) === 'x,y');
    {
      const twenty = Array.from({ length: 20 }, (_, i) => mk('d' + i, { size: (20 - i) * MB }));
      const news = mk('news', { size: 99 * MB });
      const empty = listOf([], { held: listOf(twenty).held });
      const one = listOf([news], { held: empty.held });
      const back = listOf([...twenty, news], { held: one.held });
      check('Clear all, a new file, then Undo: the old rows are back in place and only the new one is new', idsOf(back) === [...twenty.map((i) => i.id), 'news'].join(), idsOf(back));
      const twice = listOf([...twenty, news], { held: listOf([], { held: one.held }).held });
      check('and the same after a second Clear all', idsOf(twice) === [...twenty.map((i) => i.id), 'news'].join(), idsOf(twice));
    }
    {
      const find = (query, over = {}) => listOf(files, { tiny: [icon], filters: { ...l.NO_FILTERS, query, ...over } });
      const chip = { types: new Set(['document']) };
      check('a name hidden by a type chip or as a small file is counted, not called missing', find('big', chip).hiddenNamed === 1 && find('icon').hiddenNamed === 1 && find('nothing').hiddenNamed === 0 && find('big').hiddenNamed === 0);
      check('and said', l.noMatchText({ ...l.NO_FILTERS, query: 'big' }, 1) === '1 file with "big" in its name is hidden.' && l.noMatchText({ ...l.NO_FILTERS, query: 'i' }, 2) === '2 files with "i" in their names are hidden.' && l.noMatchText({ ...l.NO_FILTERS, query: 'zzz' }, 0) === 'Nothing here is called "zzz".');
    }
    const only = listOf(files, { filters: { ...l.NO_FILTERS, types: new Set(['video']) } });
    check('chip counts ignore the chosen types', only.counts.get('image') === 1 && only.all === 3 && idsOf(only) === 'late');
  }

  console.log('select mode and the line');
  {
    const a = mk('a', { size: 3 * MB });
    const b = mk('b', { size: 5 * MB });
    const u = mk('u');
    const size = (i) => i.size;
    check('says what to do first', l.selectedText([], 0, size) === 'Tap the files you want');
    check('count and total', l.selectedText([a, b], 0, size) === '2 selected · 8.0 MB', l.selectedText([a, b], 0, size));
    check('ticked files a filter hides are said', l.selectedText([a, b], 1, size) === '2 selected, 1 not shown · 8.0 MB');
    check('unknown sizes are not left out in silence', l.selectedText([a, u], 0, size) === '2 selected · over 3.0 MB' && l.selectedText([u], 0, size) === '1 selected · Size unknown');
    check('no limit is spoken of', /^25 selected · /.test(l.selectedText(Array.from({ length: 25 }, () => a), 0, size)));
    check('the order files were found in', l.sortFiles([b, a, u], 'found', size, (i) => i.name).map((i) => i.id).join() === [b, a, u].map((i) => i.id).join() && l.orderText('found', l.NO_FILTERS) === 'In the order found');
    check('the order and the filters in one line', l.orderText('largest', l.NO_FILTERS) === 'Largest first' && l.orderText('name', { ...l.NO_FILTERS, size: { minBytes: MB }, formats: new Set(['MP4']), hideInTransfers: true }) === 'By name · over 1 MB · MP4 · not in Transfers', l.orderText('name', { ...l.NO_FILTERS, size: { minBytes: MB }, formats: new Set(['MP4']), hideInTransfers: true }));
    const view = { ...l.newFilesView(), picked: new Set(['a', 'b', 'u']) };
    const sent = l.afterBatch(view, [a, b], null);
    check('Start unticks only what it takes', [...sent.picked].join() === 'u' && [...sent.started].join() === 'a,b');
    const done = l.afterBatch(sent, [a, b], [b]);
    check('what was added is remembered for the next Select all, what failed is not', [...done.started].join() === 'a');
    check('ticks end when nothing is left of them', l.afterBatch({ ...view, picked: new Set(['a']) }, [a], null).picked === null);
  }

  console.log('hide small files');
  const items = [
    mk('smallv', { size: 500 * 1024 }),
    mk('bigv', { size: 5 * MB }),
    mk('smalla', { kind: 'audio', ext: 'mp3', size: 900 * 1024 }),
    mk('smalli', { kind: 'image', ext: 'jpg', size: 10 * 1024 }),
    mk('bigi', { kind: 'image', ext: 'jpg', size: 60 * 1024 }),
    mk('unk', { size: null }),
    mk('unki', { kind: 'image', size: null }),
    mk('hls', { stream: 'hls', ext: 'm3u8', size: 100 }),
    mk('tinydoc', { kind: 'document', ext: 'pdf', size: 10 }),
  ];
  const r = f.splitSmall(items);
  check('hidden: small video, audio and image', r.hidden.map((i) => i.id).sort().join() === 'smalla,smalli,smallv');
  check('shown keeps unknown sizes, streams, big files and documents', r.shown.map((i) => i.id).sort().join() === 'bigi,bigv,hls,tinydoc,unk,unki');
  check('exactly 1 MB video is kept', f.splitSmall([mk('e', { size: MB })]).hidden.length === 0);
  check('exactly 50 KB image is kept', f.splitSmall([mk('e', { kind: 'image', size: 50 * 1024 })]).hidden.length === 0);
  check('input is not mutated', items.length === 9);
  check('probed size can decide', f.splitSmall([mk('p')], () => 10).hidden.length === 1);
  {
    // A wiki page linked as "File:Clip.webm" looks like a video by its address; its HEAD answer is a 14 KB page.
    const page = mk('wiki', { url: 'https://commons.test/wiki/File:Clip.webm', ext: 'webm', name: 'File:Clip.webm' });
    const film = mk('film', { size: 3 * 1024 * MB });
    const looked = (i) => (i.id === 'wiki' ? 14 * 1024 : i.size);
    check('listed: hide small off lists everything', f.listedFound([page, film], false, looked).shown.length === 2);
    check('listed: a page link whose looked-up size is small is hidden', f.listedFound([page, film], true, looked).shown.map((i) => i.id).join() === 'film');
    check('listed: an unknown size stays listed until it is known', f.listedFound([page, film], true).shown.length === 2);
    const isPage = (i) => i.id === 'wiki';
    check('listed: a link that answered with a web page is hidden even with no size', f.listedFound([page, film], true, () => null, isPage).shown.map((i) => i.id).join() === 'film');
    check('a page answer hides any kind, but never a stream or an address that names a page', f.splitSmall([mk('o', { kind: 'other', ext: 'srt' }), mk('s', { stream: 'hls', ext: 'm3u8' }), mk('h', { kind: 'document', ext: 'html' })], () => null, () => true).hidden.map((i) => i.id).join() === 'o');
  }
  check('hide small is on by default', prefs.defaultBrowserPrefs().hideSmallFiles === true);
  check('hide small can be turned off and survives a parse', prefs.normalizeBrowserPrefs({ hideSmallFiles: false }).hideSmallFiles === false);
  check('a missing value means on', prefs.normalizeBrowserPrefs({}).hideSmallFiles === true);
  check('copy has the toggle and the count', typeof copy.foundTray.hideSmall === 'string' && copy.foundTray.showSmall(3) === 'Show 3 small' && copy.foundTray.hideShownSmall(3) === 'Hide 3 small');

  console.log('size sort for every kind');
  const doc = (id, size, over = {}) => mk(id, { kind: 'document', ext: 'pdf', size, ...over });
  const sorted = idsOf(listOf([doc('d1', 10), doc('d2', null), doc('d3', 900), doc('d4', 500)], { filters: { ...l.NO_FILTERS, types: new Set(['document']) } }));
  check('documents: largest first, unknown last', sorted === 'd3,d4,d1,d2', sorted);
  const all = idsOf(listOf([mk('v1', { size: 1 * MB }), doc('d1', 5 * MB), doc('n', null)]));
  check('All: largest first across kinds, unknown last', all === 'd1,v1,n', all);
  const ties = idsOf(listOf([doc('o', null), doc('n', null)]));
  check('ties: newest first', ties === 'n,o', ties);

  await filesListRules();
  await timedSort();

  console.log('tray wiring');
  const s0 = await import('../utils/foundSize.ts');
  const src = (n) => read('components/browser/' + n);
  const tray = src('FoundTray.tsx');
  const rows = src('FoundRows.tsx');
  const rowSrc = src('FoundRow.tsx');
  const chips = src('FoundChips.tsx');
  const hook = src('useFoundList.ts');
  check('the list belongs to a tab, and what it remembers is kept with the tab', /getFilesView\(tab\)/.test(tray) && /tab=\{activeId\}/.test(read('app/browser.tsx')) && !/useState<FileFilters/.test(tray));
  check('type chips add up, so they are check boxes', /role="checkbox"/.test(chips) && !/radio/.test(chips) && /role === 'radio' \|\| role === 'checkbox' \? \{ checked: selected/.test(read('components/ui/Chip.tsx')));
  check('a row takes its words from one place, without the CDN host', /foundRowMeta\(/.test(rowSrc) && /foundRowName\(/.test(hook) && !/hostOf\(item\.url\)/.test(rowSrc + hook));
  check('tray reads and writes the pref', /useBrowserPrefs/.test(tray) && /updateBrowserPrefs\(\{ hideSmallFiles \}\)/.test(tray) && /updateBrowserPrefs\(\{ filesSort \}\)/.test(tray));
  check('tray hides small files by what the rows looked up (sizes, web pages), not only the size the page gave', /splitSmall\(items, known\.sizeOf, known\.pageOf\)/.test(hook) && /useKnownFiles\(\)/.test(hook));
  check('tray title gives the same count as the Found button, and says small files still shown', /foundTray\.count\(list\.listed\)/.test(tray) && /listed: hideSmallFiles \? small\.shown\.length : items\.length/.test(hook) && /foundTray\.countWithSmall\(list\.listed, smallShown\)/.test(tray) && !/foundTray\.count\(items\.length\)/.test(tray));
  check('small and outside marks are shown and read aloud', ['smallTag', 'outsideSize'].every((k) => (rowSrc.match(new RegExp('foundTray\\.' + k, 'g')) ?? []).length === 2) && /accessibilityLabel=\{spoken\}/.test(rowSrc));
  check('a touch on the chips, the line or a row, a scroll, focus, Sort and filter and Clear all each end the wait for the timed sort',
    /<View style=\{styles\.body\} onTouchStart=\{list\.noteTouch\} /.test(tray) && ['onScrollBeginDrag', 'onFocus'].every((k) => rows.includes(k + '={onTouch}')) &&
    (() => { const start = tray.indexOf('const openFilters ='); const body = tray.slice(start, tray.indexOf('\n  };', start));
      return body.includes('list.noteTouch();') && body.includes('setFilterOpen(true);'); })() &&
    (tray.match(/setFilterOpen\(true\)/g) ?? []).length === 1 && /const clearAll = \(\) => \{\s*list\.noteTouch\(\);/.test(tray));
  check('closing Sort and filter sorts nothing by itself', /onClose=\{\(\) => setFilterOpen\(false\)\}/.test(tray) && !/if \(list\.stale\)/.test(tray));
  check('the sort knows a size that is still being asked for from one nobody would tell', /lookup: lookupOf/.test(hook) && /sizeSettled\(i\) \? 'done' : planned\.has\(i\.id\) \? 'asking' : 'later'/.test(hook));
  {
    const sheet = read('components/ui/Sheet.tsx');
    const filterSheet = src('FoundFilterSheet.tsx');
    check('the Found sheet has one height while open, so a new file never moves the rows above it', /\bfixedHeight\b/.test(tray) && !/stableHeight/.test(tray) && (sheet.match(/fixedHeight \? \{ height: maxSheetH \}/g) ?? []).length === 2);
    check('the count under the title can wrap and unwrap without moving the rows', /\bsteadyHeader\b/.test(tray) && /steadyHeader \?/.test(sheet));
    check('where chips, line and hint go is measured, not guessed from the text size', /onLayout=\{\(e\) => measure\(\{ body: e\.nativeEvent\.layout\.height \}\)\}/.test(tray) && /onLayout=\{\(e\) => measure\(\{ top: e\.nativeEvent\.layout\.height \}\)\}/.test(tray) && /tooTight\(/.test(tray) && !/height \* 0\.85/.test(tray));
    check('with little room the hint is short, stands above the chips and scrolls with them', /const hint = tight && !searching \? /.test(tray) && /foundTray\.tapShort/.test(tray) && /subtitle=\{tight \? undefined : subtitle\}/.test(tray) && /header=\{tight \? top : undefined\}/.test(tray) && /style=\{styles\.hint\} numberOfLines=\{1\} adjustsFontSizeToFit/.test(tray));
    check('chips and the line are there from the first file, so a second file or type pushes nothing down', /\{some \? <FoundChips /.test(tray) && !/list\.types\.length > 1/.test(tray) && /: some\s*\? \{\s*text: orderText/.test(tray));
    check('late marks stand in the size line, not in a line of their own that would push the next rows', /<Text style=\{styles\.meta\}>\s*\{alone \? foundTray\.streamAlone : meta\.text\}/.test(rowSrc) && /styles\.mark/.test(rowSrc) && !/\{small \? <Text style=\{styles\.tag\}/.test(rowSrc));
    check('the size slider stays where it is when a limit brings more under it', /\bfixedHeight\b/.test(filterSheet));
    check('the size above the slider keeps to one line at any text size, so dragging never moves the slider', /style=\{styles\.readout\} numberOfLines=\{1\} adjustsFontSizeToFit/.test(filterSheet) && /\{narrow \? null : customSize\}[\s\S]*<RangeSlider[\s\S]*\{narrow \? customSize : null\}/.test(filterSheet));
  }
  check('hidden files found by name can be shown with one tap, and the search stays', /list\.hiddenNamed > 0/.test(tray) && /filters: \{ \.\.\.NO_FILTERS, query: filters\.query \}, showSmall: true/.test(tray));
  check('each opening filters by the downloads there are now, not those of the last opening', /onChange\(matches, !told\.current\)/.test(rows) && /if \(opened\) list\.sortNow\(\)/.test(tray));
  check('a picture is loaded only from where its size may be asked', /isProbeable\(item\.url\) && !thumbFailed/.test(rowSrc) && s0.isProbeable('https://cdn.test/a.jpg') && !['http://192.168.1.1/a.jpg', 'http://nas.local/a.jpg', 'http://127.0.0.1/a.jpg'].some(s0.isProbeable));
  check('closing the search gives screen reader focus back to its button', /focusOn\(\(\) => searchNode\.current\)/.test(tray) && /pressableRef=\{searchNode\}/.test(tray));
  check('the first tap on a row counts while the keyboard is up', /keyboardShouldPersistTaps="handled"/.test(rows));
  check('background lookups stop with the sheet and count against the page', /return on;/.test(hook) && /on = false/.test(hook) && /asked\.add\(id\)/.test(hook));
  {
    // The sheet moves screen reader focus to its title when the title changes, so a tick must never change it.
    check('the title says "Select files" for the whole of select mode; the count is in the line under it', /title=\{selecting \? foundTray\.selectTitle : foundTray\.title\}/.test(tray) && /selecting \? selectedText\(/.test(tray));
    const sheet = read('components/ui/Sheet.tsx');
    const back = tray.match(/onBack=\{\(\) => \{([\s\S]*?)\n {8}\}\}/)?.[1] ?? '';
    check('Back closes search, then select mode, then the sheet', /if \(!onBack\?\.\(\)\) onClose\(\);/.test(sheet) && back.indexOf('closeSearch()') > 0 && back.indexOf('closeSearch()') < back.indexOf('stopSelecting()') && /else return false;/.test(back));
    check('a search field can take the title row, and the title is still a heading', /hideTitle \|\| titleSlot \?/.test(sheet) && /\{titleSlot\}/.test(sheet));
  }
  check('the list draws only rows near the screen, so only those look up sizes', /windowSize=\{5\}/.test(rows) && /initialNumToRender=/.test(rows) && /maxToRenderPerBatch=/.test(rows));
  {
    const scr = read('app/browser.tsx');
    check('one count: the screen counts what the list shows by default (Hide small files, looked-up sizes)', /const foundCount = useListedCount\(found, prefs\.hideSmallFiles\)/.test(scr) && !/useKnownFiles\(\)/.test(scr));
    check('one count: the Found button, its label and the found note all use it', /found=\{foundCount\}/.test(scr) && /pageMenuCopy\.files\(foundCount\)/.test(scr) && /foundHintText\(foundCount\)/.test(scr) && !/found\.length/.test(scr));
    const size = read('components/browser/useFoundSize.ts');
    check('looked-up sizes re-render the list and the count', /useSyncExternalStore\(prober\.subscribe, prober\.version/.test(size) && /export function useKnownFiles/.test(size) && /export function useListedCount/.test(size) && /listedFound\(items, hideSmall, knownSizeOf, knownPageOf\)\.shown\.length/.test(size));
    check('a direct file lookup reports a web page answer', /fetchFileInfo\(/.test(size) && /page: info\.page/.test(size));
  }
  check('tray labels come from copy', /foundTray\.hideShownSmall\(/.test(tray) && /foundTray\.showSmall\(/.test(tray) && !/label="/.test(tray + chips + src('FoundFilterSheet.tsx')));
  check('the buttons in the line have a 44px target', /button: \{ minWidth: touch\.min, minHeight: touch\.min/.test(chips));

  if (failed) {
    console.error(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\nall ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
