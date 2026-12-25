#!/usr/bin/env node
// Found-files tray, video first: default filter, page title as the source line, hide small files,
// size sort for every kind. Needs Node 22.18+ (runs TypeScript source directly).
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

// The Files list's pure rules (#1062): types, order, filters, search, Select all, late sizes and size lookups.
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
  check('largest: unknown videos and streams, then known sizes, then other unknowns; newest first in a tie', ids(l.sortFiles(files, 'largest', sizeOf, nameOf)) === 'live,clip,film,photo,doc,unknownImg');
  check('newest found first', ids(l.sortFiles(files, 'newest', sizeOf, nameOf)) === 'doc,live,film,clip,unknownImg,photo');
  check('by the shown name', ids(l.sortFiles([mk('b', { name: 'b10' }), mk('a', { name: 'B9' }), mk('c', { name: 'a' })], 'name', sizeOf, nameOf)) === 'c,a,b');
  check('0, 1 and 500 files sort', l.sortFiles([], 'largest', sizeOf, nameOf).length === 0 && l.sortFiles([mk('a')], 'largest', sizeOf, nameOf).length === 1 && l.sortFiles(many(500), 'largest', sizeOf, nameOf).length === 500);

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
  check('search helpers take the stops', size.stopLabel(1, st) === '100 KB' && size.stopLabel(3, st) === '1 MB' && size.toFilter(1, 13, st).minBytes === 100 * 1024 && size.stopsFor({ maxBytes: 5 * MB }, st).high === 4 && size.clampRange(20, 20, st).high === 13);
  check('search keeps its own stops', size.stopLabel(1) === '50 MB');

  console.log('select all');
  for (const n of [0, 1, 25, 26, 500]) {
    const list = many(n);
    const first = l.selectMore(list, new Set(), () => false);
    check(`${n} files: takes the first ${Math.min(n, 25)}`, first.size === Math.min(n, 25) && [...first].join() === ids(list.slice(0, 25)));
    check(`${n} files: then says so`, allSelected(first, list) === (n > 0));
  }
  {
    const list = many(60, (i) => ({ kind: 'image', ext: 'jpg', size: 2 * MB }));
    const first = l.selectMore(list, new Set(), () => false);
    const second = l.selectMore(list, new Set(), (i) => first.has(i.id));
    check('two rounds give 50 different files', new Set([...first, ...second]).size === 50);
    const odd = [mk('hls', { stream: 'hls' }), mk('apk', { ext: 'apk', kind: 'other', mime: null }), mk('sent'), mk('unk'), mk('ok', { size: MB })];
    check('leaves out streams, installers, files in Transfers', [...l.selectMore(odd, new Set(), (i) => i.id === 'sent')].join() === 'unk,ok');
    check('keeps hand ticks and fills up to 25', l.selectMore(many(40), new Set(['f39']), () => false).size === 25);
    const sent = new Set();
    check('a size limit leaves out unknown sizes', [...l.selectMore(odd, sent, l.notForSelectAll((i) => i.id === 'sent', sizeOf, true))].join() === 'ok');
  }

  console.log('late sizes and new files');
  {
    const sizes = new Map([['a', 3], ['b', 2], ['c', 1]]);
    const order = (items) => l.sortFiles(items, 'largest', (i) => sizes.get(i.id) ?? null, nameOf).map((i) => i.id);
    const items = ['a', 'b', 'c'].map((id) => mk(id, { kind: 'document' }));
    let held = l.holdOrder(null, order(items));
    check('opening takes the ranked order', held.view.join() === 'a,b,c' && !held.stale && held.fresh === 0);
    sizes.set('c', 10);
    held = l.holdOrder(held, order(items));
    check('a late size moves nothing and asks to sort again', held.view.join() === 'a,b,c' && held.stale && held.fresh === 0);
    held = l.holdOrder(held, order([...items, mk('d', { kind: 'document' }), mk('e')]));
    check('new files go after the rows already there', held.view.slice(0, 3).join() === 'a,b,c' && held.view.length === 5 && held.fresh === 2);
    held = l.holdOrder(held, order(items.slice(1)));
    check('a removed row drops out', held.view.join() === 'b,c');
    held = l.holdOrder(held, order(items));
    check('Undo puts it back where it was', held.view.join() === 'a,b,c');
    check('Sort again takes the ranked order', l.holdOrder(null, order(items)).view.join() === 'c,a,b');
  }

  console.log('size lookups');
  {
    const list = [...many(100, () => ({ kind: 'image', ext: 'jpg' })), ...Array.from({ length: 80 }, (_, i) => mk(`v${i}`)), mk('zip', { kind: 'other', ext: 'zip' })];
    const base = { sort: 'largest', sizeLimited: false, types: new Set(), metered: false, asked: 0 };
    const plan = l.lookupPlan(list, base);
    check('largest: no images, at most 60 a page', plan.length === 60 && plan.every((i) => i.kind !== 'image'));
    check('the cap counts what was already asked', l.lookupPlan(list, { ...base, asked: 58 }).length === 2);
    check('video before archives', l.lookupPlan([mk('z', { kind: 'other', ext: 'zip' }), mk('v')], base).map((i) => i.id).join() === 'v,z');
    check('mobile data or another sort: nothing in the background', l.lookupPlan(list, { ...base, metered: true }).length === 0 && l.lookupPlan(list, { ...base, sort: 'name' }).length === 0);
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
    prober.clear();
    check('ending private browsing forgets every address', prober.peek('c') === undefined);
  }

  console.log('nothing matches');
  check('the reason is in words', l.noMatchText({ ...l.NO_FILTERS, types: new Set(['subtitle']), size: { minBytes: 100 * MB } }) === 'No subtitles over 100 MB');
  check('a search says what it looked for', l.noMatchText({ ...l.NO_FILTERS, query: 'cat' }) === 'Nothing here is called "cat".');
}

async function main() {
  const f = await import('../components/browser/foundFilter.ts');
  const prefs = await import('../utils/prefs/browser.ts');
  const copy = await import('../constants/copy.ts');

  console.log('default filter');
  const withVideo = f.countByKind([mk('a'), mk('b', { kind: 'image' })]);
  const noVideo = f.countByKind([mk('b', { kind: 'image' })]);
  check('opens on Video when a video exists', f.defaultFilter(withVideo) === 'video');
  check('opens on All when there is no video', f.defaultFilter(noVideo) === 'all');
  const k1 = f.pageKeyOf([mk('a')]);
  check('a chosen filter is kept on the same page', f.chosenFilter({ key: k1, filter: 'image' }, k1) === 'image');
  check('a chosen filter resets on a new page', f.chosenFilter({ key: k1, filter: 'image' }, f.pageKeyOf([mk('z', { pageUrl: 'https://site.test/b' })])) === null);
  check('a #fragment is the same page', f.pageKeyOf([mk('a', { pageUrl: 'https://www.site.test/a#x' })]) === k1);
  check('no choice returns null', f.chosenFilter(null, k1) === null);

  console.log('row source line');
  check('the page title is the source', f.sourceLabel(mk('a')) === 'A film');
  check('a blank title falls back to the site host', f.sourceLabel(mk('a', { pageTitle: '  ' })) === 'site.test');
  check('the fallback is never the CDN host', f.sourceLabel(mk('a', { pageTitle: '' })) !== 'cdn.test');
  check('a two-part country suffix keeps three labels', f.sourceLabel(mk('a', { pageTitle: '', pageUrl: 'https://m.news.example.co.uk/x' })) === 'example.co.uk');
  check('a subdomain collapses to the registrable host', f.sourceLabel(mk('a', { pageTitle: '', pageUrl: 'https://video.site.test/x' })) === 'site.test');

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
  check('copy has the toggle and the count', typeof copy.foundTray.hideSmall === 'string' && copy.foundTray.hidden(3) === '3 hidden');

  console.log('size sort for every kind');
  const doc = (id, size, over = {}) => mk(id, { kind: 'document', ext: 'pdf', size, ...over });
  const sorted = f.sortFound([doc('d1', 10), doc('d2', null), doc('d3', 900), doc('d4', 500)], 'document').map((i) => i.id).join();
  check('documents: largest first, unknown last', sorted === 'd3,d4,d1,d2', sorted);
  const all = f.sortFound([mk('v1', { size: 1 * MB }), doc('d1', 5 * MB), mk('n', { size: null })], 'all').map((i) => i.id).join();
  check('All: largest first across kinds, unknown last', all === 'd1,v1,n', all);
  const ties = f.sortFound([doc('o', null), doc('n', null)], 'document').map((i) => i.id).join();
  check('ties: newest first', ties === 'n,o', ties);

  await filesListRules();

  console.log('tray wiring');
  const tray = read('components/browser/FoundTray.tsx');
  check('tray uses the default filter', /defaultFilter\(/.test(tray) && /pageKeyOf\(/.test(tray));
  check('tray shows the source label, not the CDN host', /sourceLabel\(/.test(tray) && !/hostOf\(item\.url\)/.test(tray));
  check('tray reads and writes the pref', /useBrowserPrefs/.test(tray) && /hideSmallFiles/.test(tray));
  check('tray applies splitSmall', /splitSmall\(/.test(tray));
  check('tray hides small files by what the rows looked up (sizes, web pages), not only the size the page gave', /splitSmall\(items, known\.sizeOf, known\.pageOf\)/.test(tray) && /useKnownFiles\(\)/.test(tray));
  check('tray title gives the same count as the Files button, and says small files still shown', /foundTray\.count\(countRule\)/.test(tray) && /countRule = prefs\.hideSmallFiles \? small\.shown\.length : items\.length/.test(tray) && /foundTray\.countWithSmall\(/.test(tray) && !/foundTray\.count\(items\.length\)/.test(tray));
  check('an open list keeps its rows: a file that turns out small is marked, and leaves on the next open or Hide small', /const pin = useRef/.test(tray) && /keep\.has\(i\.id\) \|\| !hiddenIds\.has\(i\.id\)/.test(tray) && /foundTray\.smallTag/.test(tray) && /foundTray\.hideNow\(/.test(tray));
  // A file that arrives after the list opened is held once listed, and TalkBack hears the Small file mark.
  check('a file that arrives while the list is open is held once listed, and the Small file mark is read aloud', /if \(pin\.current\) for \(const i of listed\) pin\.current\.ids\.add\(i\.id\)/.test(tray) && /accessibilityLabel=\{`\$\{shownName\}, \$\{meta\}\$\{small \? `, \$\{foundTray\.smallTag\}` : ''\}/.test(tray));
  check('the list draws only rows near the screen, so only those look up sizes', /windowSize=\{5\}/.test(tray) && /initialNumToRender=/.test(tray) && /maxToRenderPerBatch=/.test(tray));
  {
    const scr = read('app/browser.tsx');
    check('one count: the screen counts what the list shows by default (Hide small files, looked-up sizes)', /const foundCount = useListedCount\(found, prefs\.hideSmallFiles\)/.test(scr) && !/useKnownFiles\(\)/.test(scr));
    check('one count: the Files button, its label and the found note all use it', /Files · \$\{foundCount\}/.test(scr) && /Files, \$\{foundCount\} found/.test(scr) && /foundHintText\(foundCount\)/.test(scr) && !/found\.length/.test(scr));
    const size = read('components/browser/useFoundSize.ts');
    check('looked-up sizes re-render the list and the count', /useSyncExternalStore\(prober\.subscribe, prober\.version/.test(size) && /export function useKnownFiles/.test(size) && /export function useListedCount/.test(size) && /listedFound\(items, hideSmall, knownSizeOf, knownPageOf\)\.shown\.length/.test(size));
    check('a direct file lookup reports a web page answer', /fetchFileInfo\(/.test(size) && /page: info\.page/.test(size));
  }
  check('tray labels come from copy', /foundTray\.hideSmall/.test(tray) && /foundTray\.hidden\(/.test(tray));
  check('hidden control has a 44px target', /minHeight: (?:44|touch\.min)/.test(tray));

  if (failed) {
    console.error(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\nall ok');
}
main().catch((e) => { console.error(e); process.exit(1); });