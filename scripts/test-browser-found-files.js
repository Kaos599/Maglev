#!/usr/bin/env node
// Browser found-files list: sizes, Clear, per-item remove, reset on navigation, and the size probe's limits.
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
// Expand the shared title function before extracting either Kotlin script template.
function pageScanSource() {
  const source = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/PageScan.kt');
  const title = /const val PLAYER_TITLE_JS = """([\s\S]*?)"""/.exec(source)[1].split("${'$'}").join('$');
  return source.replaceAll('$PLAYER_TITLE_JS', () => title);
}
const mk = (id, over = {}) => ({
  id, url: `https://cdn.test/${id}.mp4`, kind: 'video', mime: 'video/mp4', ext: 'mp4', name: `${id}.mp4`,
  size: null, width: null, height: null, source: 'network', stream: null, pageUrl: 'https://site.test/a', pageTitle: 'A', ...over,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  await require('./test-browser-found-identity.js')();
  const f = await import('../components/browser/foundFilter.ts');
  const s = await import('../utils/foundSize.ts');
  const { streamKindOfLink } = await import('../components/browser/streamChoice.ts');
  const d = await import('../components/browser/defaultName.ts');
  for (const path of ['https://a.test/watch/m3u8?x=1', '/api/WATCH/M3U8/#x', 'watch/m3u8']) {
    check('watch path is a playlist candidate ' + path, streamKindOfLink(path) === 'hls' && d.playlistKind('application/octet-stream', path) === 'hls');
    check('specific response type overrides a watch path ' + path, d.playlistKind('text/html', path) === null && d.playlistKind('video/mp4', path) === null && d.playlistKind('application/dash+xml', path) === 'dash');
  }
  for (const path of ['https://watch/m3u8', '/x?next=/watch/m3u8', '/watch/m3u8/no', '/notwatch/m3u8', 'ftp://x/watch/m3u8']) {
    check('watch decoy ignored ' + path, streamKindOfLink(path) === null && d.playlistKind(null, path) === null);
  }
  check('Smooth MIME overrides the HLS watch path',
    d.playlistKind('application/vnd.ms-sstr+xml', 'https://cdn.test/watch/m3u8') === 'smooth');
  check('Smooth and watch candidates require a real manifest path',
    streamKindOfLink('https://movie.test/movie.ism/Manifest') === 'smooth' &&
    streamKindOfLink('https://movie.ism/Manifest') === null &&
    streamKindOfLink('ftp://movie.test/movie.ism/Manifest') === null);
  const { formatBytes } = await import('../constants/format.ts');

  console.log('size label');
  check('exact size uses the shared formatter', f.foundSizeLabel({ size: 5 * 1024 * 1024 }) === formatBytes(5 * 1024 * 1024));
  check('unknown shows an em dash', f.foundSizeLabel({ size: null }) === '—' && f.foundSizeLabel({}) === '—');
  check('zero or junk is unknown, never "0 B"', f.foundSizeLabel({ size: 0 }) === '—' && f.foundSizeLabel({ size: NaN }) === '—' && f.foundSizeLabel({ size: -4 }) === '—');
  check('estimate gets a tilde', f.foundSizeLabel({ size: 1.2 * 1024 ** 3, estimate: true }) === '~' + formatBytes(1.2 * 1024 ** 3));
  check('an unknown estimate is still an em dash', f.foundSizeLabel({ size: null, estimate: true }) === '—');
  check('quality and type', f.foundDetail(mk('a', { height: 1080 })) === '1080p' && f.foundDetail(mk('b')) === 'MP4' && f.foundDetail(mk('c', { stream: 'hls', ext: 'm3u8' })) === 'HLS');
  check('no type, no quality: nothing invented', f.foundDetail(mk('d', { ext: null, mime: null, name: 'file' })) === null);
  {
    const src = read('components/browser/foundRowText.ts');
    check('tray shows size through foundSizeLabel, not its own math', /foundSizeLabel\(/.test(src) && !/item\.size != null \? formatBytes/.test(src));
  }

  console.log('clear and remove');
  const items = [mk('a'), mk('b'), mk('c')];
  check('clearFound empties the list', Array.isArray(f.clearFound()) && f.clearFound().length === 0);
  const { visibleFound } = await import('../components/browser/foundDismiss.ts');
  {
    const master = mk('m', { url: 'https://cdn.test/v/master.m3u8', stream: 'hls', ext: 'm3u8' });
    const variant = mk('v', { url: 'https://cdn.test/v/720/index.m3u8', stream: 'hls', ext: 'm3u8', partOf: 'm' });
    const all = [master, variant];
    check('premise: the variant is hidden behind its master', visibleFound(all, new Set()).length === 1);
    check('dismissing a master does not surface its variants', visibleFound(all, new Set(['m'])).length === 0);
  }
  console.log('playlists found by type');
  {
    const sniff = (id, url, over = {}) => mk(id, {
      url, name: url.split('?')[0].split('/').pop(), kind: 'video', mime: 'application/vnd.apple.mpegurl', ext: 'm3u8', stream: 'hls',
      source: 'stream-sniff', pageUrl: 'https://animex.test/watch/dandadan-1', pageTitle: 'Dandadan Episode 1 - AnimeX', ...over,
    });
    const guessed = sniff('same', 'https://cdn.test/play', { source: 'page' });
    const corrected = { ...guessed, stream: 'dash', ext: 'mpd', mime: 'application/dash+xml' };
    const verified = { ...guessed, source: 'stream-sniff' };
    check('a newer player type corrects a page hint until the response confirms the stream',
      f.mergeFound([guessed], [corrected])[0].stream === 'dash' &&
      f.mergeFound([corrected], [verified, corrected])[0].stream === 'hls' &&
      f.mergeFound([guessed], [verified, corrected])[0].source === 'stream-sniff');
    const network = sniff('a', 'https://cdn.test/v/master.m3u8', { pageTitle: 'Video Player' });
    const player = { ...network, source: 'page', playerTitle: 'Orchard reel' };
    for (const hits of [[network, player], [player, network]]) {
      const rows = f.mergeFound([], hits);
      check('one stream keeps its player title regardless of discovery order',
        rows.length === 1 && rows[0].playerTitle === 'Orchard reel' && rows[0].name === 'master.m3u8');
    }
    check('the player identifies the video even on a generic page',
      d.preferredStreamName({ playerTitle: player.playerTitle, itemPageTitle: 'Video Player' }) === 'Orchard reel');
    check('a URL or generic player label cannot replace the actual page title',
      ['Video Player', 'https://cdn.test/secret', 'Play video'].every(playerTitle =>
        d.preferredStreamName({ playerTitle, itemPageTitle: 'Orchard' }) === 'Orchard'));
    check('a removed item leaves no stale player title',
      !f.mergeFound([player], [network], ['a'])[0].playerTitle);
    const selected = { ...network, selectedTab: 'a', selectedDocument: 'doc1', referer: 'kept' };
    const refresh = (tab, doc, item = selected) => f.withPlayerTitle?.(item, tab, doc, [player]);
    check('only the selected document and tab supply a late title',
      refresh('a', 'doc1')?.playerTitle === 'Orchard reel' && refresh('a', 'doc1')?.referer === 'kept'
        && refresh('b', 'doc1') === selected && refresh('a', 'doc2') === selected
        && refresh('a', undefined) === selected && !refresh('a', 'doc1', { ...selected, id: 'other' }).playerTitle);
    for (const batch of [[], [player]]) {
      const retired = f.withPlayerTitle(selected, 'a', 'doc1', batch, [selected.id]);
      check('a replacement frame cannot rename an earlier selection, even within one batch',
        !retired.playerTitle && !refresh('a', 'doc1', retired).playerTitle && retired.referer === 'kept');
    }
    check('a competing name cannot overwrite an accepted title',
      refresh('a', 'doc1', { ...selected, playerTitle: 'Original' })?.playerTitle === 'Original');
    check('a placeholder gives way to a later title',
      f.mergeFound([{ ...network, playerTitle: 'Video Player' }], [player])[0].playerTitle === 'Orchard reel');
    const megaMaster = sniff('mm', 'https://s-91.megavid.test/i/a/b/s/deeznuts.txt');
    const megaVariant = sniff('mv', 'https://s-91.megavid.test/i/a/b/s/1080p/nut-1.txt');
    const opaque = sniff('cx', 'https://cdnx.test/uwu/v1.FuVKDycOKxSMSkIRF6xJFDEISycpGjupGjVOKSgsQxuSKkV');
    const merged = f.mergeFound([], [megaMaster, megaVariant, opaque]);
    check('a fake-extension playlist is named from the page title', merged[0].name === 'Dandadan Episode 1 - AnimeX', merged[0].name);
    check('an opaque v1.<token> playlist is named from the page title', merged[2].name === 'Dandadan Episode 1 - AnimeX', merged[2].name);
    check('master and variant on one player show as one video once the master names it', visibleFound(merged.map((i) => (i.id === 'mv' ? { ...i, partOf: 'mm' } : i)), new Set()).map((i) => i.id).join() === 'mm,cx');
    {
      const tok = sniff;
      const renew = f.mergeFound([], [tok('a', 'https://cdnx.test/uwu/v1.AAAAAAAA'), tok('b', 'https://cdnx.test/uwu/v1.BBBBBBBB'), tok('c', 'https://cdnx.test/s/x.txt?t=1'), tok('d', 'https://cdnx.test/s/x.txt?t=2')]);
      check('opaque paths and query-selected playlists stay separate', visibleFound(renew, new Set()).map((i) => i.id).join() === 'a,b,c,d');
      check('dismissing one opaque path keeps the other', visibleFound(renew, new Set(['b'])).some((i) => i.id === 'a'));
      const apart = f.mergeFound([], [tok('a', 'https://cdnx.test/video-a/TOKENAAAAAAA'), tok('b', 'https://cdnx.test/video-b/TOKENBBBBBBB')]);
      check('different paths on one CDN stay two videos', visibleFound(apart, new Set()).length === 2);
      const two = f.mergeFound([], [tok('a', 'https://cdnx.test/v1.AAAAAAAA'), tok('b', 'https://cdnx.test/v1.BBBBBBBB', { pageUrl: 'https://animex.test/watch/other', pageTitle: 'Other Show' })]);
      check('another page keeps its own row', visibleFound(two, new Set()).length === 2);
      const named = [mk('p', { url: 'https://cdn.test/a.m3u8', stream: 'hls', ext: 'm3u8', name: 'a.m3u8' }), mk('q', { url: 'https://cdn.test2/a.m3u8', stream: 'hls', ext: 'm3u8', name: 'a.m3u8' })];
      check('playlists with their own name on other hosts stay', visibleFound(named, new Set()).length === 2);
    }
    check('a real playlist name is kept', f.mergeFound([], [sniff('r', 'https://cdn.test/v/master.m3u8')])[0].name === 'master.m3u8');
    check('no usable title falls back to the site, not the token', f.mergeFound([], [sniff('t', 'https://cdnx.test/uwu/v1.abc', { pageTitle: 'https://animex.test/watch/dandadan-1' })])[0].name === 'animex.test');
    check('files are never renamed', f.mergeFound([], [mk('plain')])[0].name === 'plain.mp4');
    {
      const link = mk('cx', { url: 'https://cdnx.test/s/deeznuts.txt', kind: 'document', ext: 'txt', mime: null, name: 'deeznuts.txt', source: 'page' });
      const up = f.mergeFound([link], [sniff('cx', 'https://cdnx.test/s/deeznuts.txt')]);
      check('a playlist response turns an earlier file row into a named stream', up.length === 1 && up[0].kind === 'video' && up[0].stream === 'hls' && up[0].name === 'Dandadan Episode 1 - AnimeX');
      check('a later file hit never turns a stream back into a file', f.mergeFound(up, [link])[0].stream === 'hls');
    }
    check('the found name feeds the stream sheet default', d.preferredStreamName({ itemPageTitle: merged[0].pageTitle, itemName: merged[0].name, itemPageUrl: merged[0].pageUrl }) === 'Dandadan Episode 1');
  }
  {
    const scanKt = pageScanSource();
    const viewKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
    check('whole ranges do not prove a transport-stream request is standalone',
      /c\.ext != "ts" && FoundClassifier\.asksForAll\(range\) && tracker\.loadedAlone\(url\)/.test(viewKt));


    const sniffJs = /private fun script\(obj: String\) = """([\s\S]*?)"""/.exec(scanKt)?.[1] ?? '';
    check('the sniff reads resource timing, buffered, and never wraps fetch or XHR',
      /new PerformanceObserver\(/.test(sniffJs) && /buffered: first/.test(sniffJs) && /contentType/.test(sniffJs)
        && !/window\.fetch\s*=|XMLHttpRequest\.prototype/.test(sniffJs));
    check('the sniff caps what one frame sends', /n >= \$MAX_PER_FRAME/.test(sniffJs));
    {
      const pageObject = /const val PAGE_OBJECT = "([^"]+)"/.exec(scanKt)[1];
      const playingJs = /private const val PLAYING_JS = """([\s\S]*?)"""/.exec(scanKt)?.[1] ?? '';
      const dashRootJs = /private const val DASH_ROOT_JS = """([\s\S]*?)"""/.exec(scanKt)?.[1] ?? '';
      const textJs = (/internal const val PLAYLIST_TEXT_JS = """([\s\S]*?)"""/.exec(scanKt)?.[1] ?? '').replace('$DASH_ROOT_JS', () => dashRootJs);
      const assembleSniff = (objName) => sniffJs.replace('$DASH_ROOT_JS', () => dashRootJs).replace('${playing(obj)}', () => (objName === 'maglevSniff' ? playingJs : ''))
        .replace('$PLAYLIST_TEXT_JS', () => textJs)
        .replace(/\$MAX_PLAYING_URLS/g, '10').replace(/\$MAX_PLAYING_CHARS/g, '7168').replace(/\$PLAYING_WAIT_MS/g, '1000').replace(/\$INSPECTION_ACCEPT/g, /const val INSPECTION_ACCEPT = "([^"]+)"/.exec(scanKt)[1])
        .replace(/\$PAGE_OBJECT/g, pageObject).replace(/\$obj/g, objName).replace(/\$MAX_PER_FRAME/g, '50').replace(/\$MAX_PROBES/g, '40')
        .replace(/\$MAX_NAMES/g, '64').replace(/\$MAX_NAME_READS/g, '32').replace(/\$PROBE_CONCURRENCY/g, '3').replace(/\$PROBE_TIMEOUT_MS/g, '4000');
      {
        const grant = '12345678-0000-4000-8000-000000000001';
        const declare = 'declare:A:' + grant;
        const player = (tagName, attrs, sources = []) => ({
          tagName, getAttribute: k => attrs[k] ?? null, hidden: !!attrs.hidden, offsetWidth: 320, offsetHeight: 180,
          currentSrc: 'https://ignored.test/current.m3u8',
          querySelectorAll: selector => selector === 'source' ? sources.map(src => ({ getAttribute: k => k === 'src' ? src : null })) : [],
        });
        const frame = (name = pageObject, top = false) => {
          const sent = [], players = [], events = {}, timers = new Map();
          let observer, reads = 0, fetches = 0, bindings = 0, id = 0;
          const channel = { postMessage: raw => sent.push(JSON.parse(raw)) };
          const win = { [name]: channel, innerWidth: 640, innerHeight: 360,
            addEventListener(k, fn) { events[k] = fn; }, removeEventListener(k, fn) { if (events[k] === fn) delete events[k]; } };
          win.top = top ? win : {};
          const doc = { baseURI: 'https://player.test/path/', addEventListener() {},
            querySelectorAll(selector) { reads++; return selector === 'video,audio' ? players : []; } };
          class Mutations {
            constructor(fn) { this.fn = fn; }
            observe() { observer = this; }
            disconnect() { if (observer === this) observer = null; }
          }
          class Timing { observe() { bindings++; } disconnect() {} }
          new Function('window', 'document', 'PerformanceObserver', 'MutationObserver', 'setTimeout', 'clearTimeout', 'fetch', assembleSniff(name))(
            win, doc, Timing, Mutations, (fn, ms) => { timers.set(++id, { fn, ms }); return id; }, key => timers.delete(key), () => { fetches++; });
          const bind = data => channel.onmessage({ data });
          const flush = () => { const batch = [...timers.values()]; timers.clear(); batch.forEach(t => t.fn()); };
          bind('A');
          return { win, players, timers, events, bind, flush, mutate: () => observer?.fn([]),
            reports: () => sent.filter(m => m.declarations), reads: () => reads, bindings: () => bindings,
            watching: () => !!observer, fetches: () => fetches };
        };
        for (const blocked of [frame('maglevSniff'), frame(pageObject, true)]) {
          blocked.bind(declare);
          check('legacy DOM ignores top and isolated grants without rebinding', !blocked.watching() && !blocked.reads() && blocked.bindings() === 1);
        }
        {
          const watch = frame();
          watch.players.push(player('VIDEO', { src: '/watch/m3u8?film=1' }, ['/watch/m3u8/end', '/page?next=/watch/m3u8']));
          watch.bind(declare);
          const rows = watch.reports().at(-1)?.items;
          check('legacy child accepts an exact watch endpoint', rows?.length === 1 && rows[0].url.endsWith('/watch/m3u8?film=1'));
          const late = frame();
          const attrs = { src: '/reel.m3u8', title: 'Video Player' };
          late.players.push(player('VIDEO', attrs));
          late.bind(declare);
          const original = late.reports().at(-1).items[0];
          check('legacy iframe leaves room for a real title after a generic control', original.title === '');
          for (const label of ['Loading…', 'play audio', 'player.test', 'index.m3u8', 'https://host.test/title']) {
            attrs.title = label;
            late.mutate(); late.flush();
          }
          check('placeholder changes do not send new playlist declarations', late.reports().length === 1);
          attrs.title = '  Orchard   at Sunrise  ';
          late.mutate(); late.flush();
          const update = late.reports().at(-1).items[0];
          check('a late iframe title keeps its URL and requires no network read',
            update.url === original.url && update.title === 'Orchard at Sunrise' && !late.fetches());
        }
        {
          const dup = frame();
          dup.players.push(player('VIDEO', { src: '/same.m3u8', title: 'Video Player' }),
            player('VIDEO', { hidden: true, class: 'ad', src: '/same.m3u8', title: 'Advertisement' }),
            player('VIDEO', { src: '/same.m3u8', title: 'Episode 3' }),
            player('VIDEO', { src: '/same.m3u8', title: 'Episode 4' }));
          dup.bind(declare);
          const rows = dup.reports().at(-1).items;
          check('duplicate iframe sources keep the first usable non-ad title in one row',
            rows.length === 1 && rows[0].title === 'Episode 3' && !dup.fetches());
        }
        {
          const full = frame();
          for (let i = 0; i < 9; i++) full.players.push(player('VIDEO', { src: '/' + i + '.mpd' }));
          full.players.push(player('VIDEO', { src: '/7.mpd', title: 'Final chapter' }));
          full.bind(declare);
          const rows = full.reports().at(-1).items;
          check('a full iframe snapshot accepts a title for the eighth URL without adding a ninth',
            rows.length === 8 && rows[7].url.endsWith('/7.mpd') && rows[7].title === 'Final chapter');
        }
        const f = frame();
        f.bind('declare:old:' + grant);
        f.bind('declare:A:invalid');
        f.bind('withdraw:old');
        check('legacy DOM waits for the current owner and a UUID', !f.watching() && !f.reads() && f.bindings() === 1);
        f.bind(declare);
        f.players.push(player('VIDEO', { src: 'main.M3U8?x=1', title: 'Film' }, ['main.M3U8?x=1', '/alt.mpd']),
          player('AUDIO', { src: '/sound.mpd', title: 'Radio' }, ['//cdn.test/s.m3u8']),
          player('VIDEO', { src: 'blob:https://player.test/a.mpd' }, ['movie.mp4?x=.mpd', 'data:,a.mpd', 'opaque', 'https://user@cdn.test/private.mpd']),
          player('VIDEO', { hidden: true, class: 'ad', src: 'ad.m3u8' }),
          player('AUDIO', { 'data-maglev-hid': '1' }, ['hidden.mpd']));
        for (let i = 0; i < 100; i++) f.mutate();
        check('legacy DOM coalesces delayed mutations', f.timers.size === 1 && [...f.timers.values()][0].ms > 0 && f.reads() === 1);
        f.flush();
        const expected = ['https://player.test/path/main.M3U8?x=1', 'https://player.test/alt.mpd', 'https://player.test/sound.mpd', 'https://cdn.test/s.m3u8'];
        check('legacy DOM reports unique explicit child playlists and player titles only', JSON.stringify(f.reports().at(-1)) ===
          JSON.stringify({ declarations: grant, items: expected.map((url, i) => ({ url, title: i < 2 ? 'Film' : 'Radio' })) }));
        const count = f.reports().length;
        f.bind(declare);
        check('legacy DOM repeats the full snapshot on Scan again', f.reports().length === count + 1 && f.reports().at(-1)?.items.length === 4);
        f.bind('withdraw:old');
        f.players.length = 0;
        f.mutate(); f.flush();
        check('legacy DOM removal sends an empty snapshot', f.reports().length === count + 2 && f.reports().at(-1)?.items.length === 0);
        f.players.push(player('VIDEO', { src: '/' + 'x'.repeat(2040) + '.mpd', title: 'x'.repeat(150) },
          Array.from({ length: 12 }, (_, i) => i + '.mpd')));
        f.mutate(); f.flush();
        const rows = f.reports().at(-1)?.items;
        check('legacy DOM bounds absolute URLs, titles and rows without fetching', rows?.length === 8 &&
          rows.every((row, i) => row.url === 'https://player.test/path/' + i + '.mpd' && row.title.length === 120) && !f.fetches());
        f.win.innerWidth = 1;
        f.events.resize?.(); f.flush();
        check('legacy DOM withdraws rows in a tiny frame', f.reports().at(-1)?.items.length === 0);
        const rotated = frame();
        rotated.bind(declare);
        rotated.mutate();
        const stale = [...rotated.timers.values()][0];
        const nextGrant = grant.slice(0, -1) + '2';
        rotated.bind('declare:A:' + nextGrant);
        stale?.fn();
        check('legacy DOM a fresh grant invalidates pending scans', rotated.reads() === 2 &&
          rotated.reports().length === 2 && rotated.reports().at(-1).declarations === nextGrant);
        rotated.mutate(); rotated.flush();
        check('legacy DOM unchanged mutations do not repeat the snapshot', rotated.reads() === 3 && rotated.reports().length === 2);
        for (const stop of ['withdraw:A', 'B', 'pagehide']) {
          const session = frame();
          session.bind(declare);
          session.mutate();
          const pending = [...session.timers.values()][0];
          if (stop === 'pagehide') session.events.pagehide({ isTrusted: true });
          else session.bind(stop);
          const before = session.reads();
          pending?.fn();
          session.mutate(); session.flush();
          check('legacy DOM cancels pending work on ' + stop, !!pending && !session.watching() && !session.events.resize &&
            session.reads() === before && session.bindings() === (stop === 'B' ? 2 : 1));
        }
      }
      // Runs the real script against a fake page whose WebView leaves contentType off resource timing, so every
      // fetched address is probed with a header-only fetch.
      const run = async (typeFor, hang, objName = 'maglevSniff') => {
        const sent = [];
        let observer = null, started = 0, live = 0, peak = 0;
        const timers = [];
        const buffering = [];
        class Observer { constructor(cb) { observer = cb; } observe(opts) { buffering.push(opts.buffered); } disconnect() {} }
        function Timing() {}
        const fetchFake = (u, init) => new Promise((resolve, reject) => {
          started++; live++; peak = Math.max(peak, live);
          const end = () => { live--; };
          if (hang) { init.signal.addEventListener('abort', () => { end(); reject(new Error('aborted')); }); return; }
          end();
          resolve({ headers: { get: () => typeFor(u) } });
        });
        class Abort { constructor() { const l = []; this.signal = { addEventListener: (_, f) => l.push(f) }; this.abort = () => l.splice(0).forEach((f) => f()); } }
        const channel = { postMessage: (m) => sent.push(JSON.parse(m)) };
        const events = {};
        const win = { [objName]: channel, addEventListener(k, fn) { events[k] = fn; } };
        const doc = { addEventListener(k, fn) { events[k] = fn; } };
        const fakeTimeout = (fn, ms) => { timers.push({ fn, ms }); return timers.length; };
        const body = assembleSniff(objName);
        new Function('window', 'document', 'PerformanceObserver', 'PerformanceResourceTiming', 'fetch', 'AbortController', 'setTimeout', 'clearTimeout', body)(
          win, doc, Observer, Timing, fetchFake, Abort, fakeTimeout, () => {});
        const bind = data => channel.onmessage?.({ data });
        const ready = sent[0]?.ready;
        if (ready) { sent.shift(); bind('A'); }
        const feed = (names) => observer(({ getEntries: () => names.map(name => ({ name, initiatorType: 'fetch' })) }));
        return { win, sent, timers, bind, ready, buffering,
          blob: (tagName = 'VIDEO') => events.play({ target: { tagName, src: 'blob:local' } }), fire: key => events[key]?.({ isTrusted: true, persisted: true }),
          capture: () => observer, started: () => started, peak: () => peak, feed };
      };
      {
        // Playlists the page carries as text: what the reader takes from a script, and when it reads.
        const inside = new Function(textJs + '; return inside;')();
        const page = 'https://site.test/watch/1';
        const at = (text) => inside(text, page).map(r => r.u);
        const master = ['#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"', 'low/list.txt?a=1',
          '#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720', 'https://cdn.test/mid', '#EXT-X-STREAM-INF:BANDWIDTH=2900000,RESOLUTION=1280x720', 'https://cdn.test/mid2', ''].join('\n');
        const wanted = ['https://site.test/watch/low/list.txt?a=1', 'https://cdn.test/mid2'];
        const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
        check('a main playlist in a script gives the best address of each height, with its size',
          same(at('var a = ' + JSON.stringify(master) + ';'), wanted) && same(inside(JSON.stringify(master), page).map(r => [r.w, r.h]), [[640, 360], [1280, 720]]));
        check('any quotes will do, JSON kept as text too', same(at('x(' + JSON.stringify(JSON.stringify({ p: master })) + ')'), wanted)
          && same(at('var a = `' + master + '`;'), wanted) && same(at("var a = '" + master.replace(/\n/g, '\\n') + "'"), wanted) && same(at('\n' + master), wanted));
        const b64 = Buffer.from(master).toString('base64');
        check('base64 reads the same, alone or in a data: address', same(at('var a="' + b64 + '"'), wanted) && same(at('data:application/x-mpegurl;base64,' + b64), wanted)
          && same(at('v.src="data:application/vnd.apple.mpegurl,' + encodeURIComponent(master) + '"'), wanted));
        check('a data: address can hold text that names a playlist', same(at('"data:application/json;base64,' + Buffer.from('{"src":"https://cdn.test/a.m3u8?t=1"}').toString('base64') + '"'), ['https://cdn.test/a.m3u8?t=1']));
        check('the pieces of a playlist are no files', at(JSON.stringify('#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nhttps://cdn.test/1.ts\n#EXT-X-ENDLIST')).length === 0);
        const one = (attrs, uri, before = '') => at(JSON.stringify('#EXTM3U\n' + before + '#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=640x360' + attrs + '\n' + uri + '\n'));
        check('a quality whose sound is a list of its own is left out, one with its own sound is not',
          one(',AUDIO="s"', 'https://cdn.test/v', '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="s",NAME="a",URI="a.m3u8"\n').length === 0
          && one(',AUDIO="s"', 'https://cdn.test/v', '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="s",NAME="a"\n').length === 1);
        check('only whole web addresses count', ['${base}/v', '{$host}/v', 'ftp://cdn.test/v', 'https://me:pw@cdn.test/v', 'javascript:1', 'https://cdn.test/ads/v'].every(u => one('', u).length === 0));
        check('a DASH list counts by the address it says it has', same(at(JSON.stringify('<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"><Location>https://cdn.test/live?a=1&amp;b=2</Location><Period/></MPD>')), ['https://cdn.test/live?a=1&b=2'])
          && at('"<MPD><Period/></MPD>"').length === 0);
        check('a script with many pictures or markers stays cheap', (() => {
          const t = Date.now();
          const none = at('"data:image/png;base64,AAAA",'.repeat(40000)).length + at('#EXTM3U '.repeat(120000)).length + at('\\'.repeat(900000) + '"#EXTM3U').length;
          return none === 0 && Date.now() - t < 1500;
        })());
        check('a playlist that is mostly spaces or open tags stays cheap, and spaces around its address are fine', (() => {
          const t = Date.now();
          const none = ['<Location>' + ' '.repeat(3000), '<Location>' + ' '.repeat(200000) + 'x', '<Location '.repeat(20000)].flatMap(part => at('"<MPD>' + part + '</MPD>"'));
          return none.length === 0 && Date.now() - t < 1500 && same(at('"<MPD><Location a=\'1\'>\\n https://cdn.test/live \\n</Location></MPD>"'), ['https://cdn.test/live']);
        })());

        const written = (objName, state = 'complete') => {
          const sent = [], events = {}, timers = [], eyes = [];
          const script = (text, src = null) => ({ textContent: text, isConnected: true, reads: 0, getAttribute: k => (k === 'src' ? src : null) });
          const tags = { script: [script('var a = ' + JSON.stringify(master)), script('', '/app.js')], video: [], audio: [], source: [] };
          const channel = { postMessage: m => { if (m[0] === '{') sent.push(JSON.parse(m)); } };
          const win = { [objName]: channel, addEventListener() {} };
          const doc = { baseURI: page, readyState: state, addEventListener(k, fn) { (events[k] ||= []).push(fn); }, getElementsByTagName: t => tags[t] || [] };
          class Eyes { constructor(cb) { eyes.push(cb); } observe() {} }
          new Function('window', 'document', 'PerformanceObserver', 'PerformanceResourceTiming', 'fetch', 'MutationObserver', 'setTimeout', 'clearTimeout', assembleSniff(objName))(
            win, doc, class { observe() {} disconnect() {} }, class {}, () => { throw new Error('asked'); }, Eyes, fn => timers.push(fn), () => {});
          const lists = () => sent.splice(0).filter(m => m.i === 1);
          return { tags, script, lists, eyes, events, run: () => timers.splice(0).forEach(fn => fn()), bind: data => channel.onmessage({ data }) };
        };
        const w = written('maglevSniff');
        w.run();
        check('nothing is told before the app answered', w.lists().length === 0);
        w.bind('one');
        const first = w.lists();
        check('the written playlist is told for the bound document', same(first.map(m => m.u), wanted) && first.every(m => m.t === 'm' && m.n === 'one') && first[1].h === 720);
        w.tags.script.push(w.script(JSON.stringify(master.replace(/cdn\.test/g, 'two.test'))));
        w.eyes[0]([{ addedNodes: [1] }]);
        w.run();
        check('a script added later is read, the others are not read or told again', same(w.lists().map(m => m.u), ['https://two.test/mid2']));
        w.tags.script[0].isConnected = false;
        w.bind('two');
        check('after an address change only what the page still holds is told again', same(w.lists().map(m => [m.n, m.u]), [['two', wanted[0]], ['two', 'https://two.test/mid2']]));
        const early = written('maglevSniff', 'loading');
        early.bind('one');
        early.run();
        check('a page that is still being written is not read', early.lists().length === 0);
        early.events.DOMContentLoaded.forEach(fn => fn());
        early.run();
        check('it is read when it is complete', early.lists().length === 2);
        const old = written(pageObject);
        old.bind('one');
        old.run();
        check("the page's own world never reads it", old.lists().length === 0 && old.eyes.length === 0);
      }
      {
        // What the page's own scripts read: the real script, against Node's own Response and a small server.
        const answersKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/PageAnswers.kt');
        const num = (name) => new RegExp('const val ' + name + ' = (\\d+)').exec(answersKt)[1];
        const hook = /val SCRIPT = """([\s\S]*?)"""/.exec(answersKt)[1].replace(/\$EVENT/g, 'answer')
          .replace(/\$(M(?:AX|IN)_[A-Z]+)/g, (_, name) => num(name));
        const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=640x360\n/low\n#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720\n/high\n';
        const commentedDash = '<?xml version="1.0"?>\n<!-- <MPD><Location>https://cdn.test/decoy</Location> --><!-- hi -->\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"><Location>https://cdn.test/actual</Location><Period/></MPD>';
        let handedDash;
        const long = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n' + '#EXTINF:4,\n/piece?token=abcdefghijklmnop\n'.repeat(4000);
        const sent = { '/json': ['application/json', master], '/long': ['text/plain', long], '/talk': ['application/json', '{"a":1}'], '/page': ['text/html', master], '/clip': ['video/mp4', master] };
        const server = require('http').createServer((q, r) => {
          const [type, body] = sent[q.url.split('?')[0]] ?? ['text/plain', 'x'];
          r.writeHead(q.url === '/gone' ? 404 : 200, { 'content-type': type });
          r.end(body);
        });
        await new Promise((done) => server.listen(0, '127.0.0.1', done));
        const base = 'http://127.0.0.1:' + server.address().port;
        const ways = [Response.prototype, URL].flatMap((of) => ['text', 'json', 'arrayBuffer', 'blob', 'bytes', 'body', 'createObjectURL']
          .map((key) => [of, key, Object.getOwnPropertyDescriptor(of, key)]).filter((w) => w[2]));
        class Xhr extends EventTarget {
          get responseURL() { return base + (this.path ?? '/form'); } get status() { return 200; } get responseType() { return this.kind ?? ''; }
          get responseText() { return master; } get response() { return this.kind ? new TextEncoder().encode(master).buffer : master; }
          getResponseHeader(k) { return k === 'content-type' ? 'application/json' : null; }
          send() { this.dispatchEvent(new Event('load')); }
        }
        const doc = new EventTarget();
        const heard = [];
        doc.addEventListener('answer', (e) => heard.push(e.detail));
        const told = async () => { await new Promise((done) => setTimeout(done, 60)); return heard.splice(0); };
        try {
          const named = () => ways.filter((w) => w[1] !== 'body').map(([of, key]) => [of[key].name, of[key].length]).join();
          const names = named();
          const put = (win = {}, status = 200, gone = null) => {
            const view = { innerWidth: 360, innerHeight: 640, ...win };
            view.top = win.top ?? view;
            const clock = { getEntriesByType: () => [{ responseStatus: status }] };
            new Function('document', 'XMLHttpRequest', 'window', 'innerWidth', 'innerHeight', 'performance', ...(gone ? [gone] : []), hook)(
              doc, Xhr, view, view.innerWidth, view.innerHeight, clock);
          };
          const touched = () => Response.prototype.text !== ways[0][2].value || Response.prototype.json !== ways[1][2].value;
          for (const status of [403, 429, 503]) put({}, status);
          check('a page that was refused is left alone', !touched());
          for (const [w, h] of [[304, 78], [300, 65], [150, 140], [1, 1]]) put({ top: {}, innerWidth: w, innerHeight: h });
          check('a frame too small for a picture is left alone', !touched());
          for (const gone of ['ReadableStreamDefaultReader', 'Proxy', 'Reflect', 'WeakSet', 'TextDecoder', 'Headers']) put({}, 200, gone);
          check('a browser that lacks a part of it gets nothing, and no error', !touched());
          put();
          check('the wrapped functions keep their name and length', named() === names && Response.prototype.text !== ways[0][2].value);
          const json = await fetch(base + '/json');
          check('an answer nobody read is not read', (await told()).length === 0 && !json.bodyUsed);
          check('the page gets its own answer', await json.text() === master && json.bodyUsed);
          check('a playlist the page reads is handed over with its address, whatever its type', JSON.stringify(await told()) === JSON.stringify(['1' + base + '/json\n' + master]));
          await (await fetch(base + '/json')).text();
          check('the same address is handed over once', (await told()).length === 0);
          await (await fetch(base + '/long')).arrayBuffer();
          const cut = await told();
          check('a long one is cut and says so', cut.length === 1 && cut[0][0] === '0' && cut[0].length < 70000 && cut[0].length > 60000);
          const other = [];
          for (const u of ['/talk', '/page', '/clip', '/gone']) other.push((await (await fetch(base + u)).text()).length);
          check('other data, pages, videos and errors are not handed over', (await told()).length === 0 && other.join() === [7, master.length, master.length, 1].join());
          const slow = await fetch(base + '/json?slow=1');
          const reader = slow.body.getReader();
          check('an answer of unknown size that is read piece by piece is left alone', (await reader.read()).value.length > 0 && (await told()).length === 0);
          await reader.cancel();
          URL.revokeObjectURL(URL.createObjectURL(new Blob([master])));
          const blob = await told();
          check('a blob: address made from a playlist is handed over by its scheme alone', blob.length === 1 && blob[0] === '1blob:\n' + master);
          for (const kind of ['', 'arraybuffer', 'json']) {
            const x = new Xhr();
            x.kind = kind;
            x.send();
          }
          check('an XMLHttpRequest is read after it ended, as text or bytes', JSON.stringify(await told()) === JSON.stringify(['1' + base + '/form\n' + master]));
          const tail = '<!---->'.repeat(200);
          sent['/notes'] = ['text/plain', tail + '<div>'];
          sent['/dash'] = ['text/plain', commentedDash];
          const from = Date.now();
          const notes = (await (await fetch(base + '/notes')).text()).length;
          check('a text that starts with many comments costs nothing and is no playlist', notes === tail.length + 5 && (await told()).length === 0 && Date.now() - from < 1500);
          await (await fetch(base + '/dash')).text();
          handedDash = (await told())[0];
          check('a DASH list after comments is one', handedDash === '1' + base + '/dash\n' + commentedDash);
          const tooLarge = new Blob([master, new Uint8Array(Number(num('MAX_SIZE')))], { type: 'application/vnd.apple.mpegurl' });
          URL.revokeObjectURL(URL.createObjectURL(tooLarge));
          check('a playlist type does not bypass the size limit', (await told()).length === 0);
          for (let i = 0; i < 8; i++) {
            sent['/typed' + i] = ['application/vnd.apple.mpegurl', 'not a playlist'];
            await (await fetch(base + '/typed' + i)).text();
          }
          sent['/typed9'] = ['application/vnd.apple.mpegurl', master];
          await (await fetch(base + '/typed9')).text();
          check('playlist types obey the repeated miss limit', (await told()).length === 0);
          const sync = new Xhr();
          sync.path = '/other/7';
          /(\d+)/.exec('a42');
          sync.send();
          check("the page's own last match stays", RegExp.$1 === '42' && (await told()).length === 1);
          const real = String.prototype.slice, callers = [];
          // eslint-disable-next-line no-extend-native
          String.prototype.slice = new Function('real', 'callers', 'return function spy(){ callers.push(spy.caller); return real.apply(this, arguments); }')(real, callers);
          try { await (await fetch(base + '/json?spy')).text(); await told(); } finally { String.prototype.slice = real; }
          check("the page can't get at the script through a function of its own that it calls", callers.length > 0 && !callers.some(f => f && /answer/.test(String(f))));
          check('a wrong receiver fails as before', await Response.prototype.text.call({}).then(() => false, (e) => e instanceof TypeError));
        } finally {
          for (const [of, key, way] of ways) Object.defineProperty(of, key, way);
          server.close();
          server.closeAllConnections?.();
        }

        const hear = () => {
          const out = [], events = {}, timers = [], loads = [], hooks = {};
          const channel = { postMessage: m => { if (m.startsWith('confirm:')) channel.onmessage({ data: m }); else out.push(JSON.parse(m)); } };
          const win = { maglevSniff: channel, addEventListener() {}, location: { href: 'https://site.test/a' }, navigation: { addEventListener(k, fn) { hooks[k] = fn; } } };
          win.top = win;
          const clock = { t: 0, now: () => clock.t, getEntriesByName: u => loads.filter(l => l.name === u), getEntriesByType: () => [] };
          win.performance = clock;
          const page = { baseURI: 'https://site.test/a', readyState: 'loading', addEventListener(k, fn) { events[k] = fn; } };
          new Function('window', 'document', 'PerformanceObserver', 'PerformanceResourceTiming', 'performance', 'MutationObserver', 'setTimeout', 'clearTimeout',
            assembleSniff('maglevSniff').split('$' + '{PageAnswers.EVENT}').join('answer'))(
            win, page, class { observe() {} disconnect() {} }, class {}, clock, class { observe() {} }, fn => timers.push(fn), () => {});
          return { clock, loads, lists: () => out.splice(0).filter(m => m.i), bind: d => channel.onmessage({ data: 'bind:' + d + ':' + new URL(win.location.href).pathname }),
            go: path => { const from = { url: win.location.href }; win.location.href = 'https://site.test' + path; hooks.currententrychange({ from }); },
            give: (url, text, whole = 1) => { events.answer({ detail: whole + url + '\n' + text, stopImmediatePropagation() {} }); timers.splice(0).forEach(fn => fn()); } };
        };
        const brief = (l) => l.map(m => [m.i, m.u.replace('https://', ''), m.h ?? 0, m.o ? 1 : 0].join(' ')).join();
        const a = hear();
        a.give('https://cdn.test/one', master);
        check('an answer waits until the app said which page it is', a.lists().length === 0);
        a.bind('one');
        const got = a.lists();
        check('it is then told with its address, and its qualities with where they come from',
          brief(got) === '2 cdn.test/one 0 0,1 cdn.test/low 360 1,1 cdn.test/high 720 1' && got.every(m => m.n === 'one') && got[1].o === 'https://cdn.test/one');
        a.give('https://cdn.test/commented', handedDash.slice(handedDash.indexOf('\n') + 1));
        check('a commented DASH answer passes both scripts with its actual location', brief(a.lists()) === '2 cdn.test/commented 0 0,1 cdn.test/actual 0 1');
        a.give('https://cdn.test/bad', '<!-- unclosed <MPD xmlns="urn:mpeg:dash:schema:mpd:2011"><Period/></MPD>');
        check('an unterminated comment is not a DASH answer', a.lists().length === 0);
        a.give('blob:', master);
        check('a blob has only its qualities, seen from the page', brief(a.lists()) === '1 site.test/low 360 0,1 site.test/high 720 0');
        a.give('https://cdn.test/fake', 'EXTM3U is a word');
        a.give('https://cdn.test/fake', '#EXTM3U\nno playlist');
        a.give('ftp://cdn.test/fake', 'x');
        check('a text that is no playlist says nothing', a.lists().length === 0);
        a.clock.t = 10;
        a.go('/b');
        a.clock.t = 20;
        a.loads.push({ name: 'https://cdn.test/old', startTime: 5 }, { name: 'https://cdn.test/new', startTime: 15 });
        const pieces = long.slice(0, 2000);
        a.give('https://cdn.test/old', pieces);
        a.give('https://cdn.test/new', pieces, 0);
        a.give('https://cdn.test/missing-timing', pieces);
        a.loads.push({ name: 'https://cdn.test/reused', startTime: 5 }, { name: 'https://cdn.test/reused', startTime: 15 });
        a.give('https://cdn.test/reused', pieces);
        a.bind('two');
        check('after an address change only what the new view asked for is told', a.lists().map(m => m.n + m.u).join() === 'twohttps://cdn.test/new');
        const zero = hear();
        zero.bind('one');
        zero.go('/b');
        zero.give('https://cdn.test/unknown-at-zero', pieces);
        zero.bind('two');
        check('missing timing is rejected when navigation happens at time zero', zero.lists().length === 0);
      }
      // Modern resource timing can be present and still describe a playlist as CSS or plain text.
      const masked = async (objName, beforePlay, afterPlay, response, changePage = false, legacy = false, after = null, page = 'https://site.test/a', workerCache = null) => {
        const sent = [], calls = [], events = {};
        let observe;
        class Observer { constructor(cb) { observe = cb; } observe() {} disconnect() {} }
        class Timing { get contentType() { return ''; } }
        const channel = { postMessage: raw => {
          if (raw.startsWith('confirm:')) {
            if (raw.startsWith('confirm:two:')) channel.onmessage({ data: raw });
            return;
          }
          sent.push(JSON.parse(raw));
        } };
        const win = { navigation: { addEventListener(k, fn) { events[k] = fn; } }, [objName]: channel, addEventListener(k, fn) { events[k] = fn; } };
        win.top = ['child', 'lateChild'].includes(changePage) ? {} : win;
        win.location = { href: page };
        if (workerCache) {
          win.navigator = { serviceWorker: { controller: {} } };
          win.caches = { match: workerCache };
        }
        const buffered = [];
        win.performance = { getEntriesByType: () => buffered };
        const doc = { addEventListener(k, fn) { events[k] = fn; } };
        const get = async (url, init) => {
          calls.push({ url, init });
          const data = response(url, init);
          if (data instanceof Response) return data;
          return new Response(data, { headers: { 'content-type': 'text/plain' } });
        };
        const body = assembleSniff(objName);
        new Function('window', 'document', 'PerformanceObserver', 'PerformanceResourceTiming', 'fetch', body)(
          win, doc, Observer, legacy ? class {} : Timing, get);
        const play = () => events.play({ target: { tagName: 'VIDEO', currentSrc: 'blob:player' } });
        if (changePage === 'early') play();
        if (['lateChild', 'lateTop'].includes(changePage)) {
          play();
          channel.onmessage({ data: changePage === 'lateTop' ? 'history:bind:two:/a' : 'history:two' });
          observe({ getEntries: () => [{name:'https://cdn.test/old.mpd', contentType:'application/dash+xml', startTime:0}] });
          observe({ getEntries: () => [{name:'https://cdn.test/new.mpd', contentType:'application/dash+xml', startTime:performance.now()}] });
          return { sent, hits: sent.filter(m => m.t === 'm') };
        }
        if (changePage === 'initial') {
          channel.onmessage({ data: 'bind:old:/a' });
          const old = { name: 'https://cdn.test/old.mpd', contentType: 'application/dash+xml', startTime: 0 };
          win.location.href = 'https://site.test/b';
          events.currententrychange({ from: { url: 'https://site.test/a' } });
          win.location.href = 'https://site.test/a';
          events.currententrychange({ from: { url: 'https://site.test/b' } });
          buffered.push(old, { ...old, name: 'https://cdn.test/new.mpd', startTime: performance.now() });
          channel.onmessage({ data: 'confirm:old:0' });
          observe?.({ getEntries: () => buffered });
          channel.onmessage({ data: 'bind:two:/a' });
          observe({ getEntries: () => buffered });
          return { hits: sent.filter(m => m.t === 'm') };
        }
        channel.onmessage({ data: 'one' });
        const feed = list => observe({ getEntries: () => list.map(([name, contentType, initiatorType = 'xmlhttprequest', startTime, more]) =>
          ({ name, contentType, initiatorType, startTime, responseStatus: 200, ...more })) });
        if (changePage === 'before') channel.onmessage({ data: 'two' });
        feed(beforePlay);
        check('only the existing header check can run before a blob appears', calls.length === (legacy ? Math.min(3, beforePlay.length) : 0) && calls.every(c => !c.init.headers.Range && c.init.headers.Accept.startsWith('application/vnd.apple.mpegurl')));
        if (['route', 'gap', 'full', 'rapid', 'child'].includes(changePage)) {
          const from = { url: win.location.href };
          win.location.href = 'https://site.test/b';
          events.currententrychange?.({from});
          if (changePage === 'rapid') {
            win.location.href = 'https://site.test/c?q=a%2Fb';
            events.currententrychange({ from: { url: 'https://site.test/b' } });
            channel.onmessage({ data: 'bind:old:/c?q=a%2Fb' });
            win.location.href = 'https://site.test/b';
            events.currententrychange({ from: { url: 'https://site.test/c?q=a%2Fb' } });
            win.location.href = 'https://site.test/c?q=a%2Fb';
            events.currententrychange({ from: { url: 'https://site.test/b' } });
          }
          const started = performance.now();
          // The browser's own list is full, so only an observer that is listening hears of these loads.
          if (changePage === 'full') {
            observe({ getEntries: () => afterPlay.map(([name, contentType], i) => ({ name, contentType, startTime: i ? started : 0, initiatorType: 'fetch' })) });
            afterPlay = [];
          }
          if (changePage === 'gap' || changePage === 'rapid') {
            buffered.push(...afterPlay.map(([name, contentType]) => ({name, contentType, startTime: started, initiatorType: 'fetch'})));
            observe({ getEntries: () => buffered });
            afterPlay = [];
          }
          await new Promise(r => setTimeout(r, 4));
          if (changePage === 'rapid') {
            channel.onmessage({ data: 'confirm:old:2' });
            channel.onmessage({ data: 'bind:old:/c?q=a%2Fb' });
            channel.onmessage({ data: 'bind:stale:/b' });
            channel.onmessage({ data: 'bind:decoded:/c?q=a/b' });
            channel.onmessage({ data: 'bind:two:/c?q=a%2Fb' });
          } else channel.onmessage({ data: 'two' });
          afterPlay = afterPlay.map(([name, type]) => [name, type, 'fetch', started]);
        }
        if (changePage !== 'early') play();
        channel.onmessage({ data: ['before', 'route', 'gap', 'full', 'rapid', 'child'].includes(changePage) ? 'inspect:two' : 'inspect:one' });
        if (changePage === 'hide') channel.onmessage({ data: 'suspend:one' });
        feed(afterPlay);
        if (changePage === 'hide') {
          const hidden = calls.length;
          channel.onmessage({ data: 'inspect:one' });
          feed([['https://cdn.test/overflow.txt', 'text/plain']]);
          await new Promise(r => setTimeout(r, 30));
          return { hidden, calls, hits: sent.filter(m => m.t === 'm') };
        }
        if (changePage === true) channel.onmessage({ data: 'two' });
        await new Promise(r => setTimeout(r, 25));
        if (after) {
          await after({ feed, suspend: () => channel.onmessage({ data: 'suspend:one' }), fire: name => events[name]?.({ target: {} }) });
          await new Promise(r => setTimeout(r, 25));
        }
        return { calls, sent, hits: sent.filter(m => m.t === 'm') };
      };
      for (const world of ['maglevSniff', '_mgq7Zk3x9']) {
        const css = ['https://static.test/master.css', 'text/css'];
        const txt = ['https://static.test/variant.txt', 'text/plain', 'fetch'];
        const html = ['https://static.test/other', 'text/html'];
        const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=600000\nvariant.txt\n';
        const checkBody = url => url === css[0] ? master : url === txt[0]
          ? '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nsegment.jpg\n' : '<html>#EXTM3U</html>';
        const r = await masked(world, [css], [txt, html, css, ['https://static.test/style.css', 'text/css', 'link']], checkBody);
        check(world + ' discovers masked master before play and variant after play without accepting HTML',
          r.hits.length === 2 && [css, txt].every(([url]) => r.hits.some(m => m.u === url && m.m === 'application/vnd.apple.mpegurl')));
        check(world + ' bounded probes omit credentials, redirects, ordinary stylesheets and duplicate requests',
          r.calls.length === 3 && r.calls.every(({ init }) => init.credentials === 'omit' && init.redirect === 'error' && init.referrerPolicy === 'no-referrer' && init.headers.Range === 'bytes=0-4095' && init.headers.Accept.startsWith('application/vnd.apple.mpegurl') && init.signal));
        for (const origin of ['http://192.168.1.4:8080', 'https://video.lan', 'https://site.test']) {
          const hit = await masked(world, [[origin + '/player', 'text/plain']], [], () => master, false, false, null, origin + '/watch');
          const init = hit.calls[0]?.init;
          check(world + ' reuses same-origin player cache only for ' + origin,
            hit.hits.length === 1 && hit.calls.length === 1 && init.mode === 'same-origin' &&
            init.cache === 'only-if-cached' && init.credentials === 'same-origin');
        }
        const smoothType = 'application/vnd.ms-sstr+xml';
        const smooth = await masked(world, [], [
          ['https://cdn.test/movie.ism/Manifest?id=1', 'application/xml', 'fetch'],
          ['https://cdn.test/live.ISML/manifest', 'text/plain', 'xmlhttprequest'],
          ['https://cdn.test/live.ISML/QualityLevels(64000)/Fragments(audio=17)', 'audio/mp4', 'fetch'],
          ['https://cdn.test/opaque', smoothType, 'fetch'],
          ['https://cdn.test/denied.ism/Manifest', 'text/plain', 'fetch', 0, { responseStatus: 403 }],
          ['https://cdn.test/login.ism/Manifest', 'text/html', 'fetch'],
        ], checkBody);
        check(world + ' recognizes Smooth Streaming without HLS grouping probes or error pages',
          smooth.hits.length === 3 && smooth.hits.every(m => m.m === smoothType) && !smooth.calls.length);
        const watch = 'https://cdn.test/watch/m3u8';
        const watched = await masked(world, [
          [watch + '?a', 'application/octet-stream', 'fetch'],
          [watch + '?b', 'text/plain', 'xmlhttprequest'],
          [watch + '?c', 'text/html', 'video'],
          [watch + '?d', '', 'video', undefined, { responseStatus: 404 }],
          [watch + '?e', 'application/dash+xml', 'video'],
        ], [], checkBody);
        check(world + ' watch hints need a successful generic response or playlist MIME',
          watched.hits.map(row => row.u.slice(-1)).join() === 'a,b,e' && watched.hits[2].m === 'application/dash+xml');
        const oldWatch = await masked(world, [[watch, '', 'xmlhttprequest']], [],
          () => new Response('<MPD/>', { headers: { 'content-type': 'application/dash+xml' } }), false, true);
        check(world + ' old WebViews inspect headers before assuming a watch endpoint is HLS',
          oldWatch.hits.length === 1 && oldWatch.hits[0].m === 'application/dash+xml');
        const timingStreams = [
          ['https://cdn.test/player.m3u8', 'application/octet-stream', 'video'],
          ['https://cdn.test/player.mpd', '', 'video'],
          ['https://cdn.test/next.m3u8', 'text/plain', 'audio'],
          ['https://cdn.test/denied.m3u8', '', 'audio', undefined, { responseStatus: 403 }],
          ['https://cdn.test/login.m3u8', 'text/html', 'video'],
          ['https://cdn.test/unknown.mpd', '', 'video', undefined, { responseStatus: 0 }],
          ['https://media.lan/player.m3u8', '', 'video'],
          ['http://cdn.test/player.mpd', '', 'video'],
          ['https://cdn.test:8080/player.m3u8', '', 'video'],
        ];
        const playbackTiming = await masked(world, timingStreams, [], checkBody);
        check(world + ' successful media requests identify explicit playlist URLs without replaying them',
          playbackTiming.hits.map(m => m.u).join() === timingStreams.slice(0, 3).map(r => r[0]).join() && !playbackTiming.calls.length);
        const local = 'http://192.168.1.4:8080';
        const fetched = await masked(world, [], [
          ['https://cdn.test/a.m3u8?sig=abc', 'text/plain', 'fetch'],
          ['https://cdn.test/b.mpd', 'application/xml', 'xmlhttprequest'],
          [local + '/c.m3u8', '', 'video'],
          [local + '/d.mpd', 'application/octet-stream', 'fetch'],
          [local + '/bad.mpd', 'text/html', 'fetch', 0, { workerStart: 2 }],
          [local + '/empty.m3u8', '', 'fetch', 0, { responseStatus: 204 }],
          ['http://192.168.1.5:8080/e.mpd', 'text/plain', 'fetch'],
          ['https://cdn.test/a.m3u8?sig=abc', 'text/plain', 'fetch'],
        ], checkBody, false, false, null, local + '/watch');
        check(world + ' reports only successful, compatible player playlists without a network replay',
          !fetched.calls.length && fetched.hits.map(m => m.u).join() ===
          ['https://cdn.test/a.m3u8?sig=abc', 'https://cdn.test/b.mpd', local + '/c.m3u8', local + '/d.mpd'].join());
        const cacheReads = [];
        const worker = await masked(world, [], [
          ['https://cdn.test/opaque?q=1', 'text/plain', 'fetch'],
          ['https://cdn.test/opaque?q=2', 'text/plain', 'fetch'],
          ['https://cdn.test/error', 'text/plain', 'fetch'],
          ['https://cdn.test/missing', 'text/plain', 'fetch'],
        ], checkBody, false, false, null, 'https://site.test/watch', async url => {
          cacheReads.push(url);
          if (url.endsWith('error')) throw new Error('Storage unavailable');
          if (url.endsWith('missing')) return undefined;
          return Object.defineProperty(new Response(url.endsWith('1') ? master : '<html>login</html>'), 'url', { value: url });
        });
        check(world + ' controlled pages use exact cached bodies and never replay misses through a worker',
          !worker.calls.length && cacheReads.length === 4 && worker.hits.length === 1 &&
          worker.hits[0].u === 'https://cdn.test/opaque?q=1');
        const received = url => ['https://cdn.test/' + url, 'text/plain', 'fetch', 0, { workerStart: 1 }];
        const unrelated = await masked(world, [], ['other', 'synthetic', 'redirect'].map(received),
          checkBody, false, false, null, 'https://site.test/watch', async url => Object.defineProperties(new Response(master), {
            url: { value: url.endsWith('other') ? 'https://cdn.test/else' : url.endsWith('synthetic') ? '' : url },
            redirected: { value: url.endsWith('redirect') },
          }));
        check(world + ' ignores unrelated, synthetic and redirected worker cache entries', !unrelated.hits.length && !unrelated.calls.length);
        const staleEntry = await masked(world, [], [
          ['https://cdn.test/stale', 'text/plain', 'fetch', 0, { decodedBodySize: 27 }],
        ], checkBody, false, false, null, 'https://site.test/watch', async url => Object.defineProperty(
          new Response(master, { headers: { 'Content-Length': String(master.length) } }), 'url', { value: url }));
        check(world + ' rejects a stale worker response with a different body length', !staleEntry.hits.length && !staleEntry.calls.length);
        let cancelled = false;
        const stalled = await masked(world, [], [received('stalled')], checkBody, false, false,
          ({ suspend }) => suspend(), 'https://site.test/watch', async url => Object.defineProperty(
            new Response(new ReadableStream({ cancel() { cancelled = true; } })), 'url', { value: url }));
        check(world + ' suspending a tab cancels an outstanding cache reader', cancelled && !stalled.hits.length);
        const older = await masked(world, [], [
          ...Array.from({ length: 40 }, (_, i) => ['https://cdn.test/l' + i, 'text/plain', 'fetch', 0, { decodedBodySize: 999999 }]),
          received('legacy'),
        ], checkBody, false, true, null, 'https://site.test/watch', async url =>
          Object.defineProperty(new Response(master), 'url', { value: url }));
        check(world + ' legacy worker header checks leave budget for a cached playlist',
          !older.calls.length && older.hits.length === 1 && older.hits[0].u.endsWith('/legacy'));
        const legacyWorker = await masked(world, [], [
          ['https://cdn.test/live.mpd', '', 'fetch', 0, { workerStart: 1, responseStatus: undefined }],
          ['https://cdn.test/no.mpd', '', 'fetch', 0, { workerStart: 1, responseStatus: 0 }],
        ], checkBody);
        check(world + ' preserves older worker playlist timing without admitting failed loads',
          legacyWorker.hits.length === 1 && legacyWorker.hits[0].u.endsWith('/live.mpd'));
        const missed = await masked(world, [[local + '/list', 'text/plain']], [], () => new Response('', {status: 504}), false, false, null, local + '/watch');
        check(world + ' no network fallback on LAN cache miss', missed.calls.length === 1 && !missed.hits.length);
        const scripts = Array.from({length: 8}, (_, i) => ['https://cdn.test/s' + i + '.js', 'application/javascript']);
        const priority = await masked(world, scripts, [css], checkBody);
        check(world + ' ordinary script requests leave room for later playlists', priority.hits[0]?.u === css[0]);
        const old = Array.from({length: 8}, (_, i) => ['https://cdn.test/p' + i, 'text/plain']);
        const next = await masked(world, old, [css, ['https://cdn.test/direct.mpd', 'application/dash+xml']], checkBody, 'route');
        check(world + ' a new route receives its budget and keeps requests started before native binding',
          next.calls.length === 1 && next.hits.length === 2 && next.hits.every(m => m.n === 'two'));
        const direct = await masked(world, [], [['https://cdn.test/direct.m3u8','text/plain']], checkBody);
        check(world + ' a known manifest suffix needs no extra requests', !direct.calls.length);
        const pair = [css, ['https://cdn.test/direct.mpd', 'application/dash+xml']];
        const gap = await masked(world, [], pair, checkBody, 'gap');
        check(world + ' requests completed during native rebinding belong only to the new page',
          gap.hits.length === 2 && gap.hits.every(m => m.n === 'two') && gap.calls.length === 1);
        for (const timing of ['lateChild', 'lateTop']) {
          const late = await masked(world, [], [], checkBody, timing);
          check(world + ' discards pre-route blobs and buffered media on ' + timing,
            !late.sent.some(m => m.t === 'b') && late.hits.length === 1 && late.hits[0].u.endsWith('/new.mpd') && late.hits[0].n === 'two');
        }
        const suspended = await masked(world, old.slice(0, 7), [txt], () => master, 'hide');
        check(world + ' hiding cancels queued and in-flight probes without refunding reservations',
          suspended.hidden === 3 && suspended.calls.length === 4 && suspended.calls.slice(0, 3).every(c => c.init.signal.aborted) &&
          suspended.hits.length === 1 && suspended.hits[0].u === txt[0]);
        const initial = await masked(world, [], [], checkBody, 'initial');
        check(world + ' a route change during first confirmation retires the initial timing buffer',
          initial.hits.length === 1 && initial.hits[0].n === 'two' && initial.hits[0].u.endsWith('/new.mpd'));
        const rapid = await masked(world, [], pair, checkBody, 'rapid');
        check(world + ' intermediate bindings cannot consume the latest route buffer',
          rapid.hits.length === 2 && rapid.hits.every(m => m.n === 'two') && rapid.calls.length === 1);
        for (const suffix of ['css', 'html']) {
          const emptyTypes = Array.from({length: 8}, (_, i) => ['https://cdn.test/s' + i + '.' + suffix, '']);
          const later = await masked(world, emptyTypes, [txt], checkBody);
          check(world + ' leaves room after untyped ' + suffix + ' requests', later.hits.some(m => m.u === txt[0]));
        }
        const child = await masked(world, [], pair, checkBody, 'child');
        check(world + ' a child history change is never a cutoff for an outer document', !child.hits.length && !child.calls.length);
        for (const type of ['text/html', 'text/css']) {
          const assets = Array.from({ length: 8 }, (_, i) => ['https://cdn.test/a' + i, type]);
          const later = await masked(world, assets, [txt], checkBody);
          check(world + ' leaves room after ' + type + ' bursts', later.hits.some(m => m.u === txt[0]));
        }
        const legacyHeaders = await masked(world, [txt], [], checkBody, false, true);
        check(world + ' legacy checks preserve missing referrers', legacyHeaders.calls[0]?.init.referrerPolicy === 'no-referrer');
        check(world + ' legacy network checks also omit credentials and refuse redirects',
          legacyHeaders.calls.length > 0 && legacyHeaders.calls.every(({ init }) => init.credentials === 'omit' && init.redirect === 'error'));

        const early = await masked(world, [css], [], checkBody, 'early');
        check(world + ' the first document keeps a blob signaled before binding', early.hits.length === 1);
        for (const badBody of ['#EXTM3U\n#EXT-X-TARGETDURATION:4\n', '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=10\n',
          '<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"/>', '<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"></MPD>',
          '#EXTM3U\n#EXT-X-TARGETDURATION:invalid\n', '<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" bogus>']) {
          const malformed = await masked(world, [txt], [], () => badBody);
          check(world + ' malformed tags cannot prove a playlist', !malformed.hits.length);
        }
        const full = await masked(world, Array.from({ length: 50 }, (_, i) => ['https://cdn.test/' + i, 'application/dash+xml']), [css], checkBody);
        check(world + ' no body reads when the report budget is spent', full.calls.length === 0);
        const headers = await run(u => u.endsWith('/39') ? 'application/dash+xml' : 'text/plain', false, world);
        headers.feed(Array.from({ length: 40 }, (_, i) => 'https://cdn.test/' + i));
        await new Promise(r => setTimeout(r, 20));
        check(world + ' fallback reservations preserve all forty legacy header checks', headers.started() === 40 && headers.sent.some(m => m.u.endsWith('/39')));
        const explicit = await masked(world, [css, [css[0], 'application/vnd.apple.mpegurl']], [], checkBody);
        check(world + ' explicit MIME wins over a pending check', explicit.hits.length === 1 && explicit.calls.length === 0);
        const hlsType = 'application/vnd.apple.mpegurl';
        const statuses = [404, 503, 0, 200].map(responseStatus =>
          ['https://cdn.test/list-' + responseStatus, hlsType, 'fetch', undefined, { responseStatus }]);
        const byStatus = await masked(world, statuses, [], checkBody);
        check(world + ' failed requests cannot establish a playlist by MIME, unknown status still can',
          byStatus.hits.map(m => m.u).join() === statuses.slice(2).map(([u]) => u).join() &&
          byStatus.calls.every(({ url }) => byStatus.hits.some(m => m.u === url)));
        const failedHeader = await masked(world, [txt], [], () => new Response('', {
          status: 404, headers: { 'content-type': hlsType },
        }), false, true);
        check(world + ' failed legacy header probes cannot establish a playlist', !failedHeader.hits.length);
        const oldRequest = await masked(world, [[...css, 'fetch', 0]], [], checkBody, 'before');
        check(world + ' a request started on the old route is never adopted by the new observer', !oldRequest.calls.length && !oldRequest.hits.length);
        const reuse = await masked(world, [[...css, 'fetch', 0]], [[...css, 'fetch', performance.now() + 1000]], checkBody, 'before');
        check(world + ' the same URL fetched on the new route can be discovered', reuse.calls.length === 1 && reuse.hits[0]?.n === 'two');
        for (const invalid of ['<MPD data-xmlns="urn:mpeg:dash:schema:mpd:2011">', `<MPD xmlns="urn:mpeg:dash:schema:mpd:2011'>`, `<MPD attr=' xmlns="urn:mpeg:dash:schema:mpd:2011"'>`]) {
          const bad = await masked(world, [txt], [], () => invalid);
          check(world + ' only a real DASH namespace counts', !bad.hits.length);
        }
        const mpd = '<MPD xmlns="urn:mpeg:dash:schema:mpd:2011">';
        for (const [prefix, expected] of [
          [mpd + '<x><Period/></x></MPD>', false],
          [mpd + '<Period xmlns="urn:other"/></MPD>', false],
          [mpd + '<Period bogus></Period></MPD>', false],
          [mpd + '<BaseURL>media/</BaseURL><Period id="1"><AdaptationSet/>', true],
          ['#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=9,BANDWIDTH=4\na.m3u8\n', false],
          [mpd + '<![CDATA[<Period/>]]></MPD>', false],
          [mpd + '<!-- </MPD> --><Period/></MPD>', true],
          ['#EXTM3U\n#EXT-X-I-FRAME-STREAM-INF:URI="low.m3u8",BANDWIDTH=50000\n', true],
          ['#EXTM3U\n#EXT-X-STREAM-INF:CODECS="avc1,BANDWIDTH=5,mp4a"\na.m3u8\n', false],
        ]) {
          const result = await masked(world, [txt], [], () => prefix);
          check(world + ' counts only real tags and attributes regardless of order', Boolean(result.hits.length) === expected, prefix);
        }
        const fromRange = await masked(world, [['https://static.test/unknown', 'text/plain', 'fetch', 0, { responseStatus: 206 }]], [],
          () => new Response(master, { status: 206, headers: { 'Content-Range': 'bytes 0-' + (master.length - 1) + '/9000' } }));
        check(world + ' an extensionless partial player load can prove HLS at byte zero', fromRange.hits.length === 1);
        const offset = await masked(world, [txt], [], () => new Response(master, {
          status: 206, headers: { 'Content-Range': 'bytes 1-' + master.length + '/9000' },
        }));
        check(world + ' an interior slice cannot identify a playlist', !offset.hits.length);
        const shortRange = await masked(world, [txt], [], () => new Response(master, {
          status: 206, headers: { 'Content-Range': 'bytes 0-0/9000' },
        }));
        check(world + ' an overlong range cannot prove a playlist', !shortRange.hits.length);
        const complete = await masked(world, [txt], [], () => new Response(master.trim(), {
          status: 206, headers: { 'Content-Range': 'bytes 0-' + (master.trim().length - 1) + '/' + master.trim().length },
        }));
        check(world + ' a complete range can end without a newline', complete.hits.length === 1);
        const partial = await masked(world, [txt], [], () => new Response(master.trim(), {
          status: 206, headers: { 'Content-Range': 'bytes 0-' + (master.trim().length - 1) + '/100' },
        }));
        check(world + ' partial HTTP response cannot finish an incomplete URI', !partial.hits.length);
        const renditions = '#EXTM3U\n' + Array.from({ length: 50 }, (_, i) =>
          '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="Language' + i + '",URI="captions/' + i + '.m3u8"\n').join('');
        const variant = '#EXT-X-STREAM-INF:BANDWIDTH=500000,SUBTITLES="subs"\nvideo.m3u8\n';
        const longMaster = renditions + variant;
        const large = [...txt, undefined, { decodedBodySize: longMaster.length }];
        const ranged = await masked(world, [large], [], (_, init) => {
          const bytes = longMaster.slice(0, Number(init.headers.Range.split('-')[1]) + 1);
          return new Response(bytes, { status: 206, headers: { 'Content-Range': 'bytes 0-' + (bytes.length - 1) + '/' + longMaster.length } });
        });
        check(world + ' a long subtitle list leaves room for the first variant in one bounded read',
          ranged.hits.length === 1 && ranged.calls.length === 1 && ranged.calls[0].init.headers.Range === 'bytes=0-16383');
        const fullMaster = await masked(world, [txt], [], () => new Response(new ReadableStream({
          start(controller) {
            for (const chunk of [longMaster.slice(0, 4096), longMaster.slice(4096)]) controller.enqueue(new TextEncoder().encode(chunk));
            controller.close();
          },
        })));
        check(world + ' a full reply with unknown timing size can prove a long HLS master', fullMaster.hits.length === 1);
        for (const body of [renditions, '#EXTM3U\n' + '# comment\n'.repeat(500) + variant,
          renditions + '# comment\n'.repeat(1700) + variant]) {
          const hidden = await masked(world, [large], [], () => body);
          check(world + ' only rendition prefixes can extend a read, and a complete variant must fit', !hidden.hits.length);
        }
        const typed = await masked(world, [txt], [], () => new Response(master, {
          headers: { 'content-type': 'application/vnd.apple.mpegurl' },
        }), false, true);
        check(world + ' a positive legacy header finishes before a second request starts',
          typed.hits.length === 1 && typed.calls.length === 1);
        const burst = Array.from({length: 48}, (_, i) => ['https://cdn.test/data' + i, '']);
        const proven = await masked(world, burst, [], url => new Response(master, {
          headers: { 'content-type': /data[012]$/.test(url) ? 'application/vnd.apple.mpegurl' : 'text/plain' },
        }), false, true);
        check(world + ' successful headers do not consume unused body requests',
          proven.calls.length === 40 && proven.calls.filter(c => c.init.headers.Range).length === 4);
        const busy = await masked(world, [txt, ...burst], [], checkBody, false, true);
        check(world + ' pending legacy headers leave room for authorized playlist evidence',
          busy.hits.some(m => m.u === txt[0]) && busy.calls.length === 40 && busy.calls.filter(c => c.init.headers.Range).length === 8);
        {
          // Which playlists belong together is only told by the main one's text, and only Maglev's own world may say it.
          const own = world === 'maglevSniff', M3U8 = 'application/vnd.apple.mpegurl', at = 'https://cdn.test/v/';
          const typed = (...names) => names.map(name => [at + name, M3U8, 'fetch']);
          const text = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="x,URI=no",URI="snd.m3u8"\n#EXT-X-MEDIA:TYPE=CLOSED-CAPTIONS,GROUP-ID="c",NAME="c"\n' +
            '#EXT-X-STREAM-INF:BANDWIDTH=900,AUDIO="a"\n\nhi.m3u8?t=1\n#EXT-X-STREAM-INF:BANDWIDTH=400\nhttps://other.test/lo.m3u8\n#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=9,URI="i/f.m3u8"\n';
          const piece = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-RENDITION-REPORT:URI="list?id=5"\n#EXTINF:4,\nseg.ts\n';
          const body = url => (url === at + 'list?id=5' ? text : piece);
          const said = r => r.sent.filter(m => m.t === 'l');
          const named = [at + 'snd.m3u8', at + 'hi.m3u8?t=1', 'https://other.test/lo.m3u8', at + 'i/f.m3u8'];
          const hiddenPair = await masked(world, [], ['master.m3u8', 'hi.m3u8'].map(name =>
            [at + name, '', 'fetch', 0, { responseStatus: undefined }]), () => text);
          check(world + ' keeps HLS grouping when timing status is unavailable', !own ||
            said(hiddenPair).some(m => m.u === at + 'master.m3u8' && m.l.includes(at + 'hi.m3u8?t=1')));
          const plainPair = await masked(world, [], ['master.m3u8', 'hi.m3u8'].map(name =>
            [at + name, 'text/plain', 'fetch']), () => text);
          check(world + ' generic fetch playlists retain master and child grouping', !own ||
            said(plainPair).some(m => m.u === at + 'master.m3u8' && m.l.includes(at + 'hi.m3u8?t=1')));
          for (const [when, before, after] of [['before play', typed('list?id=5', 'hi.m3u8?t=1', 'snd.m3u8'), []], ['after play', [], typed('list?id=5', 'hi.m3u8?t=1', 'snd.m3u8')]]) {
            const r = await masked(world, before, after, body);
            check(world + ' reads the first playlist once and says what it names, ' + when, own
              ? r.calls.length === 1 && !r.calls[0].init.headers.Range && r.calls[0].init.credentials === 'omit' && r.calls[0].init.cache === 'force-cache' &&
                said(r).length === 1 && said(r)[0].u === at + 'list?id=5' && said(r)[0].n === 'one' && said(r)[0].l.join() === named.join()
              : r.calls.length === 0 && !said(r).length, JSON.stringify([r.calls.length, said(r)]));
          }
          const alone = await masked(world, typed('list?id=5'), [], body);
          check(world + ' a playlist with no other beside it is not read', !alone.calls.length);
          const late = await masked(world, typed('snd.m3u8', 'list?id=5', 'hi.m3u8?t=1'), [], body);
          check(world + ' the main playlist is still read when its sound was asked for first', said(late).length === (own ? 1 : 0) && late.calls.length === (own ? 2 : 0));
          const masked1 = await masked(world, [[at + 'list.txt', 'text/plain', 'fetch']], typed('hi.m3u8?t=1'), () => text);
          check(world + ' a disguised main playlist needs no second read', masked1.calls.length === 1 && said(masked1).length === (own ? 1 : 0));
          const second = await masked(world, typed('list?id=5'), [txt], url => (url === txt[0] ? piece : text));
          check(world + ' the main playlist is read when the second one was disguised', second.hits.length === 2 && second.calls.length === (own ? 2 : 1) && said(second).length === (own ? 1 : 0), second.calls.map(c => c.url).join(' '));
          const flood = await masked(world, [], typed(...Array.from({ length: 30 }, (_, i) => 'x' + i)), () => piece);
          check(world + ' reads eight playlists of a page at most', flood.calls.length === (own ? 8 : 0) && !said(flood).length);
          // A feed asks for three playlists a video, and some players ask for the main one last.
          const films = (n, ...order) => Array.from({ length: n }, (_, i) => order.map(q => i + '/' + q + '.m3u8')).flat();
          const feedBody = url => (/main\.m3u8$/.test(url) ? '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="a",URI="snd.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=9\nhi.m3u8\n' : piece);
          for (const [when, order, reads] of [['first', ['main', 'hi', 'snd'], 10], ['after one of its qualities', ['hi', 'main', 'snd'], 20]]) {
            const feed = await masked(world, [], typed(...films(10, ...order)), feedBody);
            check(world + ' tells all ten videos of a feed apart, main playlist ' + when, feed.calls.length === (own ? reads : 0) &&
              said(feed).map(m => m.u).join() === (own ? films(10, 'main').map(u => at + u).join() : ''), feed.calls.length);
          }
          const endless = await masked(world, [], typed(...films(25, 'hi', 'main')), feedBody);
          check(world + ' a feed without end is read up to a limit', endless.calls.length === (own ? 32 : 0), endless.calls.length);
          const later = await masked(world, typed(...Array.from({ length: 10 }, (_, i) => 'x' + i)), [txt], url => (url === txt[0] ? master : piece));
          check(world + ' reading playlists for names leaves the room for disguised ones', later.hits.some(m => m.u === txt[0]) && later.calls.length === (own ? 9 : 1), later.calls.length);
          const reload = (name, n) => name + (name.includes('?') ? '&' : '?') + '_HLS_msn=' + (270 + n) + '&_HLS_part=' + n;
          const live = await masked(world, typed('list?id=5', ...[1, 2, 3].map(n => reload('hi.m3u8?t=1', n)), ...[1, 2, 3].map(n => reload('other.m3u8', n))), [], body);
          check(world + ' the reloads of a low-latency playlist are read once, and not at all when it was named', live.calls.length === (own ? 2 : 0), live.calls.map(c => c.url).join(' '));
          const single = await masked(world, typed(reload('hi.m3u8', 1), reload('hi.m3u8', 2)), [], body);
          check(world + ' a low-latency playlist alone is not read', !single.calls.length);
          const long = Array.from({ length: 60 }, (_, i) => '#EXT-X-STREAM-INF:BANDWIDTH=9\nq' + i + '.m3u8?t=' + 'x'.repeat(400) + '\n').join('');
          const many = await masked(world, typed('list?id=5', 'hi.m3u8'), [], url => (url.endsWith('list?id=5') ? '#EXTM3U\n' + long : piece));
          check(world + ' a long list of names is sent in parts the app accepts', !own || (said(many).length > 1 && said(many).flatMap(m => m.l).length === 60 && said(many).every(m => JSON.stringify(m).length <= 8192)));
          const gone = await masked(world, typed('list?id=5', 'hi.m3u8'), [], body, true);
          check(world + ' names read for the page before are dropped', !said(gone).length);
          // A DASH list can play from whole files of one track each. Each of those alone is a film with no sound.
          const DASH = 'application/dash+xml', mpd = [at + 'dash.mpd', DASH, 'fetch'], track = [at + 'v576.mp4', 'video/mp4', 'fetch'];
          const rep = base => '<Representation id="1" bandwidth="9"><BaseURL>' + base + '</BaseURL><SegmentBase indexRange="8-99"><Initialization range="0-7"/></SegmentBase></Representation>';
          const xml = (inner, head = 'type="static" mediaPresentationDuration="PT9S"', more = '') =>
            '<?xml version="1.0"?>\n<!-- made > here -->\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" ' + head + '>' + more + '<Period id="0">' + inner + '</Period></MPD>\n';
          const sets = '<AdaptationSet contentType="video">' + rep('v576.mp4') + rep('v720.webm') + '</AdaptationSet><AdaptationSet contentType="audio"><BaseURL>en/</BaseURL>' + rep('a.mp4?x=1&amp;y=2') + rep('en.vtt') + '</AdaptationSet>';
          const reads = async (list, loads = [mpd, track]) => masked(world, loads, [], () => list);
          const told = r => said(r).map(m => m.u + ' ' + m.l.join()).join();
          const good = await reads(xml(sets));
          check(world + ' tells which files a DASH list plays its tracks from', good.calls.length === (own ? 1 : 0) && told(good) === (own
            ? mpd[0] + ' ' + [at + 'v576.mp4', at + 'v720.webm', at + 'en/a.mp4?x=1&y=2'].join() : ''), told(good));
          const twoServers = await reads(xml(sets, undefined, '<BaseURL>https://one.test/f/</BaseURL><BaseURL>https://two.test/f/</BaseURL>'));
          check(world + ' a DASH list on two servers names the tracks on both', !own || (said(twoServers)[0].l.length === 6 && said(twoServers)[0].l.includes('https://two.test/f/en/a.mp4?x=1&y=2')));
          check(world + ' a DASH list is not read when nothing it could name was asked for', !(await reads(xml(sets), [mpd])).calls.length
            && !(await reads(xml(sets), [mpd, [at + 'seg-1.m4s', 'video/mp4', 'fetch'], [at + 'seg-2.m4s', 'video/mp4', 'fetch']])).calls.length);
          for (const [what, list] of [
            ['live', xml(sets, 'type="dynamic" mediaPresentationDuration="PT9S"')], ['protected', xml(sets.replace('<Rep', '<ContentProtection schemeIdUri="urn:x"/><Rep'))],
            ['endless', xml(sets, 'type="static"')], ['in several parts', xml(sets + '</Period><Period id="1">' + sets)], ['of pieces', xml(sets.replace(/<SegmentBase.*?<\/SegmentBase>/, '<SegmentTemplate media="$Number$.m4s"/>'))],
            ['broken', xml(sets.replace('</AdaptationSet>', ''))], ['cut short', xml(sets).slice(0, -30)], ['longer than what is read', xml(sets + ' '.repeat(70000))],
            ['of one file', xml('<AdaptationSet contentType="video">' + rep('v576.mp4') + '</AdaptationSet>')], ['with a folder for a file', xml('<AdaptationSet contentType="video">' + rep('v/') + rep('a/') + '</AdaptationSet>')],
            ['of one file on two servers', xml('<AdaptationSet contentType="video">' + rep('v576.mp4') + '</AdaptationSet>', undefined, '<BaseURL>https://one.test/f/</BaseURL><BaseURL>https://two.test/f/</BaseURL>')],
            // The engine refuses these, so the files are all that can be saved.
            ['with a length of zero', xml(sets, 'type="static" mediaPresentationDuration="PT0H0M0.000S"')], ['with an empty period', xml(sets).replace('<Period ', '<Period duration="PT0S" ')],
            ['whose only sound cannot be joined to its picture', xml(sets.replace('"audio"', '"audio" codecs="opus"'))], ['with a bare & in an address', xml(sets.replace('&amp;', '&'))],
            ['with a track that has no address', xml(sets.replace('<BaseURL>en/</BaseURL>', '') + '<AdaptationSet contentType="audio"><Representation id="9"/></AdaptationSet>')],
            ['that does not say what its tracks are', xml(sets.replace(' contentType="video"', ''))],
          ]) {
            const r = await reads(list);
            check(world + ' a DASH list ' + what + ' claims no file', !said(r).length, told(r));
          }
          const both = await reads(xml(sets.replace('"audio"', '"audio" codecs="opus"') + '<AdaptationSet contentType="audio" codecs="mp4a.40.2">' + rep('aac.m4a') + '</AdaptationSet>'));
          check(world + ' sound that can be joined beside sound that cannot is enough', !own || said(both)[0].l.length === 4, told(both));
          const posing = await reads(xml(sets + '<AdaptationSet mimeType="text/vtt">' + rep('film.mp4') + '</AdaptationSet><Extra>' + rep('film2.mp4') + '</Extra>'));
          check(world + ' a file the download of the list would skip is not claimed', !own || (said(posing)[0].l.length === 3 && !/film/.test(told(posing))), told(posing));
          const three = await masked(world, [1, 2, 3].map(i => [at + i + '/dash.mpd', DASH, 'fetch']).concat([track]), [], () => xml(sets));
          check(world + ' two DASH lists of a page are read at most', three.calls.length === (own ? 2 : 0));
          const generic = await reads(xml(sets), [[at + 'dash.mpd', 'application/octet-stream', 'fetch'], track]);
          check(world + ' a DASH list known by its ending alone is read too', told(generic) === told(good));
          const secret = await masked(world, [['http://cdn.test/v/a.m3u8', M3U8, 'fetch'], ['https://192.168.1.4/a.m3u8', M3U8, 'fetch'], ['https://cdn.test:8443/a.m3u8', M3U8, 'fetch']], [], body);
          check(world + ' only a public https address is read', !secret.calls.length);
        }
        {
          // A script can load whole files for a player from addresses with no ending.
          const ascii = (...parts) => Uint8Array.from(parts.flatMap(p => (typeof p === 'string' ? [...p].map(c => c.charCodeAt(0)) : p)));
          const box = (type, size, body = '') => [[0, 0, size >> 8, size & 255], type, body, Array(Math.max(0, size - 8 - body.length)).fill(0)];
          const film = ascii(...box('ftyp', 24, 'isom'), ...box('moov', 900, 'mvhd trak hdlr vide stsd avc1'));
          const song = ascii(...box('ftyp', 24, 'M4A '), ...box('moov', 900, 'mvhd trak hdlr soun stsd mp4a'));
          const piece = ascii(...box('styp', 24, 'msdh'), ...box('sidx', 44), ...box('moof', 300));
          // An EBML head, then a segment that states its own length, with a track list in it.
          const matroska = (total, inside = 'V_VP9', kind = 'webm') => {
            const head = [0x1a, 0x45, 0xdf, 0xa3, 0x87, 0x42, 0x82, 0x84, ...[...kind].map(c => c.charCodeAt(0))].concat([0x18, 0x53, 0x80, 0x67]);
            const rest = total === null ? [0x01, ...Array(7).fill(255)] : [0x08, ...[24, 16, 8, 0].map(b => ((total - head.length - 5) >>> b) & 255)];
            return ascii(head, rest, [0x16, 0x54, 0xae, 0x6b, 0x99], inside, Array(20).fill(0));
          };
          const webm = matroska(900000);
          const answer = (bytes, total = 5e6) => () => new Response(bytes, { status: 206, headers: { 'Content-Range': 'bytes 0-' + (bytes.length - 1) + '/' + total } });
          const big = { decodedBodySize: 900000 };
          const load = (name, type = 'video/mp4', more = big) => ['https://cdn.test/' + name, type, 'fetch', undefined, more];
          const files = r => r.sent.filter(m => m.t === 'f');
          const localFilm = await masked(world, [], [[local + '/play', 'video/mp4', 'fetch', undefined, big]],
            answer(film), false, false, null, local + '/watch');
          check(world + ' a local whole file stays cache-only', files(localFilm).length === 1 &&
            localFilm.calls.length === 1 && localFilm.calls[0].init.cache === 'only-if-cached');
          const both = await masked(world, [], [load('rawn/9v'), load('rawn/9a', 'audio/mp4')], u => answer(u.endsWith('9a') ? song : film)());
          check(world + ' finds the picture and the sound a script loads for the player', files(both).map(m => m.u + ' ' + m.m + ' ' + m.z + ' ' + m.n).join() ===
            'https://cdn.test/rawn/9v video/mp4 900000 one,https://cdn.test/rawn/9a audio/mp4 900000 one', JSON.stringify(files(both)));
          check(world + ' looks at a file the way it looks at a playlist: a few bytes, no cookies, no redirect',
            both.calls.length === 2 && both.calls.every(({ init }) => init.headers.Range === 'bytes=0-4095' && init.credentials === 'omit' && init.redirect === 'error'));
          const early = await masked(world, [load('file/551')], [], answer(film));
          check(world + ' finds a whole file loaded before it became a blob', files(early).length === 1);
          for (const [bytes, type, expected] of [[webm, 'video/webm', 'video/webm'], [webm, 'audio/webm', 'audio/webm'], [ascii('ID3', Array(40).fill(0)), 'audio/mpeg', 'audio/mpeg'],
            [ascii('fLaC', Array(40).fill(0)), '', 'audio/flac'], [film, 'application/octet-stream', 'video/mp4'], [film, '', 'video/mp4']]) {
            const r = await masked(world, [], [load('get/1', type)], answer(bytes));
            check(world + ' names a file by its bytes: ' + expected + ' sent as ' + (type || 'nothing'), files(r)[0]?.m === expected, JSON.stringify(files(r)));
          }
          const locked = ascii(...box('ftyp', 24, 'isom'), ...box('moov', 900, 'mvhd trak encv pssh'));
          const picture = ascii(...box('ftyp', 24, 'avif'), ...box('meta', 200));
          const stamp = ascii('ID3', Array(8).fill(0), 'PRIV com.apple.streaming.transportStreamTimestamp', Array(40).fill(0));
          for (const [what, bytes] of [['a protected film', locked], ['a picture', picture], ['a piece of a sound stream', stamp], ['a page', ascii('<!doctype html><title>x</title>')], ['a stream piece', piece]]) {
            const r = await masked(world, [], [load('get/1')], answer(bytes));
            check(world + ' ' + what + ' is no file', !files(r).length && r.calls.length === 1);
          }
          // The bytes can't show that this is all of it, so the app decides by what the player asked for.
          const begun = ascii(...box('ftyp', 24, 'isom'), ...box('moov', 900, 'mvhd trak hdlr vide stsd avc1 mvex trex'));
          const both2 = ascii(...box('ftyp', 24, 'isom'), ...box('moov', 900, 'mvhd trak hdlr vide stsd avc1'), ...box('moof', 300));
          const indexed = ascii(...box('ftyp', 24, 'isom'), ...box('sidx', 44), ...box('moov', 900, 'mvhd trak hdlr vide stsd avc1'));
          const bare = ascii([0xff, 0xfb, 0x90, 0x64], Array(60).fill(0));
          const wave = ascii('RIFF', [0, 0, 1, 0], 'WAVEfmt ', Array(40).fill(0));
          for (const [what, bytes, type] of [['a piece with the start of a stream', begun], ['a start with a piece behind it', both2], ['a stream with an index', indexed], ['sound with no tag', bare, 'audio/mpeg'],
            ['a WebM of no stated length', matroska(null), 'video/webm'], ['a WebM longer than what was loaded', matroska(5e6), 'video/webm'], ['a WAV of another length', wave, 'audio/wav'], ['Ogg', ascii('OggS', Array(60).fill(0)), 'audio/ogg']]) {
            const r = await masked(world, [], [load('s/one', type)], answer(bytes));
            check(world + ' ' + what + ' is not called whole', files(r).length === 1 && files(r)[0].z === 0, JSON.stringify(files(r)));
          }
          for (const [what, bytes, type] of [['a protected WebM', matroska(900000, 'V_VP9 \x6d\x80\x8a\x62\x40\x87\x50\x35\x84'), 'video/webm'], ['a WebM that does not reach its tracks', ascii(matroska(900000).slice(0, 24)), 'video/webm'],
            ['a film with its description at the end', ascii(...box('ftyp', 24, 'isom'), ...box('mdat', 900)), 'video/mp4'], ['a description that does not reach the codec', ascii(...box('ftyp', 24, 'isom'), ...box('moov', 900, 'mvhd trak')), 'video/mp4']]) {
            const r = await masked(world, [], [load('s/one', type)], answer(bytes));
            check(world + ' ' + what + ' is left out, as nothing shows it is free to save', !files(r).length && r.calls.length === 1, JSON.stringify(files(r)));
          }
          const taken = r => r.sent.filter(m => m.t === 'd').length;
          const turned = await masked(world, [], [load('s/one')], u => answer(u.endsWith('two') ? piece : film)(), false, false, ({ feed }) => feed([load('s/two')]));
          check(world + ' a piece found later takes the file back', files(turned).length === 1 && taken(turned) === 1 && turned.sent.at(-1).n === 'one');
          const locks = await masked(world, [], [load('s/one')], answer(film), false, false, async ({ feed, fire }) => { fire('encrypted'); feed([load('s/two')]); });
          check(world + ' a protected player in the frame takes its files back and lists no more', world !== 'maglevSniff' || (files(locks).length === 1 && locks.sent.some(m => m.t === 'd' && m.x === 1) && locks.calls.length === 1));
          const oneUse = await masked(world, [], ['get/1?ticket=a', 'get/2?x=1&nonce=5', 'once/3', 'get/4?sid=8'].map(p => load(p)), answer(film));
          check(world + ' an address good for one use is never asked for again', !oneUse.calls.length, oneUse.calls.map(c => c.url).join());
          const init = await masked(world, [], [load('i', 'video/mp4', { decodedBodySize: 1200 }), load('j', 'video/mp4', {})], answer(film, 1200));
          check(world + ' the short start of a stream is no file, whoever tells its size', !files(init).length && init.calls.length === 2);
          {
            // Any small reply can hide a playlist, whatever type the server gives it, and the likeliest are read first.
            const small = (path, type) => ['https://cdn.test/' + path, type, 'fetch'];
            for (const type of ['image/gif', 'image/webp', 'video/mp4', 'application/octet-stream', 'font/woff2']) {
              const r = await masked(world, [small('pl/abc', type)], [], () => master);
              check(world + ' finds a playlist served as ' + type, r.hits.length === 1 && r.hits[0].u === 'https://cdn.test/pl/abc');
            }
            const crowded = await masked(world, [], [small('old/master.m3u8', 'application/vnd.apple.mpegurl'), small('new/master.m3u8', 'application/vnd.apple.mpegurl')], () => master, 'full');
            check(world + ' a full list of loads hides no playlist of the new view', crowded.hits.length === 1 && crowded.hits[0].u === 'https://cdn.test/new/master.m3u8', JSON.stringify(crowded.hits));
            const own = path => ['https://site.test/' + path, 'application/json', 'fetch'];
            const data = await masked(world, [own('pl/abc')], [], () => master);
            check(world + ' finds a playlist served as data in the page\'s own cache', data.hits.length === 1 && data.calls.length === 1 && data.calls[0].init.cache === 'only-if-cached');
            const miss = await masked(world, [own('api/feed'), own('get/playlist'), small('api/state', 'application/json'), small('get/playlist', 'application/problem+json')], [], () => new Response('', { status: 504 }));
            check(world + ' data is never asked for over the network', !miss.hits.length && miss.calls.length === 2 && miss.calls.every(c => c.init.cache === 'only-if-cached' && c.init.mode === 'same-origin'), miss.calls.map(c => c.url + ' ' + c.init.cache).join());
            const long = '#EXTM3U\n#EXT-X-TARGETDURATION:6\n' + '#EXTINF:6.0,\nhttps://cdn.test/v/piece.jpg?sig=abcdefghijklmnop\n'.repeat(3000);
            for (const [path, type] of [['watch/list.txt', 'text/plain'], ['watch/list', 'text/plain'], ['watch/list', 'application/octet-stream'], ['watch/list', '']]) {
              const size = { decodedBodySize: long.length };
              let pulled = 0, stopped = false;
              // A server that ignores Range and sends all of it, in pieces of 16 KB.
              const endless = () => new Response(new ReadableStream({
                pull(c) { c.enqueue(new TextEncoder().encode(long.slice(pulled * 16384, ++pulled * 16384))); if (pulled * 16384 >= long.length) c.close(); },
                cancel() { stopped = true; },
              }));
              const r = await masked(world, [['https://site.test/' + path, type, 'fetch', undefined, size]], [], endless);
              check(world + ' finds a long disguised playlist: ' + path + ' ' + type, r.hits.length === 1, JSON.stringify(r.sent));
              check(world + ' and reads no more of it than its start', stopped && pulled <= 3, pulled);
            }
            const text = await masked(world, [['https://site.test/book.txt', 'text/plain', 'fetch', undefined, { decodedBodySize: 1 << 20 }]], [], () => 'word '.repeat(200000));
            check(world + ' a long text is no playlist', !text.hits.length && text.calls.length === 1);
            const json = await masked(world, [['https://site.test/big', 'application/json', 'fetch', undefined, { decodedBodySize: 190000 }], ['https://cdn.test/big.js', 'text/javascript', 'fetch', undefined, { decodedBodySize: 190000 }]], [], () => master);
            check(world + ' long data and scripts are not read', !json.calls.length);
            const texts = [...Array(9).keys()].map(i => ['https://cdn.test/t/' + 'abcdefghi'[i] + '.txt', 'text/plain', 'fetch', undefined, { decodedBodySize: 1 << 20 }]);
            const after = await masked(world, [], [...texts, small('pl/abc', 'text/plain')], url => /abc$/.test(url) ? master : 'word');
            check(world + ' long texts come after short replies and get three places', after.hits.length === 1 && after.calls.length === 4 && /abc$/.test(after.calls[0].url), after.calls.map(c => c.url).join());
            const mpd = '<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"><Period></Period></MPD>';
            const xml = await masked(world, [small('get/a', 'application/xml'), small('get/b', 'application/xml')], [], url => /a$/.test(url) ? mpd : '<rss version="2.0"></rss>');
            check(world + ' plain XML is DASH only when its text says so', xml.hits.length === 1 && xml.hits[0].m === 'application/dash+xml' && /a$/.test(xml.hits[0].u));
            const hinted = await masked(world, [], [...Array(12).keys()].map(i => small('playlist/' + 'abcdefghijkl'[i], 'image/jpeg')), () => 'ok');
            check(world + ' pictures never get all the places, whatever their address says', hinted.calls.length === 6, hinted.calls.length);
            const among = async (rows, last) => {
              const r = await masked(world, [], [...rows, last], url => url === last[0] ? master : 'ok');
              return r.hits.length === 1 && r.hits[0].u === last[0] && r.calls.filter(c => c.init.headers.Range).length <= 8;
            };
            check(world + ' numbered pictures leave room for a playlist', await among([0, 1, 2].map(i => small('i/' + i + '.jpg', 'image/jpeg')), small('pl/abc.jpg', 'image/jpeg')));
            check(world + ' numbered data leaves room for a playlist', await among([...Array(9).keys()].map(i => small('api/' + i, 'text/plain')), small('pl/abc', 'text/plain')));
            check(world + ' an address that says playlist is read before other data', await among([...Array(20).keys()].map(i => own('api/x' + 'abcdefghijklmnopqrst'[i])), own('get/playlist')));
            const quiet = await masked(world, [small('h/seg-1.ts', 'video/mp2t'), small('h/seg-2.ts', 'video/mp2t')], []);
            check(world + ' two pieces of a stream tell of a player', quiet.sent.filter(m => m.t === 'b' && m.p === 1).length === 1 && !quiet.calls.length);
            const one = await masked(world, [small('h/seg-1.ts', 'video/mp2t')], []);
            check(world + ' one piece does not', !one.sent.some(m => m.p === 1));
          }
          const unknown = await masked(world, [], [load('j', 'video/mp4', {})], () => new Response(film, { status: 206 }));
          check(world + ' leaves a file of unknown size to the app', files(unknown)[0]?.z === 0);
          const seg = await masked(world, [], [load('s/one')], answer(piece), false, false, ({ feed }) => feed(Array.from({ length: 9 }, (_, i) => load('t/' + i))));
          check(world + ' the first stream piece ends the looks for files', seg.calls.length === 1 && !files(seg).length, seg.calls.length);
          check(world + ' with no file told there is nothing to take back', !taken(seg));
          const wall = await masked(world, [], Array.from({ length: 9 }, (_, i) => load('w/' + i)), answer(film));
          check(world + ' looks at three files of a page at most', wall.calls.length === 3 && files(wall).length === 3);
          const list = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=600000\nv.txt\n';
          const room = await masked(world, [], [...Array.from({ length: 9 }, (_, i) => load('w/' + i)), txt], u => (u === txt[0] ? list : answer(film)()));
          check(world + ' looks at files leave room for a playlist', room.hits.length === 1 && room.calls.length <= 8);
          const streamed = await masked(world, [['https://cdn.test/list', 'application/vnd.apple.mpegurl', 'fetch']], [load('s/1'), load('s/2')], answer(film));
          check(world + ' with a playlist on the page nothing is taken for a file', !files(streamed).length && !streamed.calls.length);
          const named = await masked(world, [], [load('a.mp4'), load('b.m4s'), load('c.ts', 'video/mp2t'), load('d.wasm', ''), load('e', 'application/json'), load('f', 'video/mp4', { ...big, responseStatus: 404 })], answer(film));
          check(world + ' an ending, another type or an error is no reason to look', !named.calls.length);
          const quiet = await masked(world, [load('file/551')], [], answer(film), 'hide');
          check(world + ' hiding the tab stops a look at a file', quiet.hidden === 1 && quiet.calls.length === 2 && quiet.calls[0].init.signal.aborted && quiet.calls[1].url.endsWith('/overflow.txt'));
          const old = await masked(world, [], [load('file/551')], answer(film), true);
          check(world + ' a file of the page before is dropped', !files(old).length);
        }
        {
          // What a service worker answered never passes the app, so the page's own list has to tell it.
          const list = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=600000\nv.txt\n', at = 'https://cdn.test/w/';
          const worked = await masked(world, [], [[at + 'v.m3u8', 'text/plain', 'fetch', undefined, { workerStart: 5 }], [at + 'v.m3u8', 'text/plain', 'fetch', undefined, { workerStart: 9 }], [at + 'm.mpd?a=1', '', 'xmlhttprequest', undefined, { workerStart: 5 }]], () => list);
          check(world + ' a playlist the site\'s service worker answered for is reported by its ending', !worked.calls.length &&
            worked.hits.map(m => m.u + ' ' + m.m).join() === at + 'v.m3u8 application/vnd.apple.mpegurl,' + at + 'm.mpd?a=1 application/dash+xml', JSON.stringify(worked.hits));
          const failed = await masked(world, [], [[at + 'v.m3u8', 'text/plain', 'fetch', undefined, { workerStart: 5, responseStatus: 404 }]], () => list);
          check(world + ' a refused playlist is not reported', !failed.hits.length);
        }
        const legacy = await masked(world, [txt], [], checkBody, false, true);
        check(world + ' a WebView missing timing types recognizes a mislabeled text playlist', legacy.hits.length === 1);
        const stale = await masked(world, [css], [], checkBody, true);
        check(world + ' old body evidence is discarded on a history change', stale.calls.length === 1 && !stale.hits.length);
        const many = Array.from({ length: 60 }, (_, i) => ['https://static.test/f' + i, 'text/plain']);
        const flood = await masked(world, [], many, () => ' '.repeat(5000) + master);
        check(world + ' caps reads and ignores markers outside the prefix', flood.calls.length > 0 && flood.calls.length <= 8 && !flood.hits.length);
        const dash = await masked(world, [txt], [], () => '<?xml version="1.0"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011"><Period/></MPD>');
        check(world + ' accepts a DASH root and namespace', dash.hits[0]?.m === 'application/dash+xml');
        // Newer WebViews name every XML answer application/xml, a DASH list included.
        const xml = (path, type = 'application/xml') => ['https://cdn.test/' + path, type, 'fetch'];
        const list = '<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011"><Period/></MPD>';
        const feed = '<?xml version="1.0"?><rss version="2.0"><channel><item><enclosure url="/a.mp3"/></item></channel></rss>';
        for (const type of ['application/xml', 'text/xml']) {
          const found = await masked(world, [xml('manifest', type)], [], () => list);
          check(world + ' finds a DASH list reported as ' + type, found.hits.length === 1 && found.hits[0].m === 'application/dash+xml');
        }
        const feeds = await masked(world, Array.from({ length: 20 }, (_, i) => xml('feed' + i)), [txt], url => url === txt[0] ? master : feed);
        check(world + ' ordinary XML adds no row, costs two reads at most and leaves room for a playlist',
          feeds.calls.filter(c => c.url.includes('/feed')).length === 2 && feeds.hits.length === 1 && feeds.hits[0].u === txt[0]);
        {
          const page = await run(() => 'text/plain', false, world);
          const load = entries => page.capture()({ getEntries: () => entries.map(([name, initiatorType, contentType = '']) => ({ name, initiatorType, contentType })) });
          const sent = () => page.sent.filter(m => m.t === 'a' || m.t === 'v').map(m => m.t + ' ' + m.u);
          const song = ['https://cdn.test/stream/77', 'audio'], clip = ['https://cdn.test/media/9', 'video'];
          load([song, clip, song]);
          check(world + ' reports media an element loaded off the page, once each',
            sent().join() === 'a https://cdn.test/stream/77,v https://cdn.test/media/9' && page.sent.every(m => m.n === 'A'));
          load([['https://cdn.test/a.mp3', 'audio'], ['https://cdn.test/poster.jpg', 'video'], ['https://cdn.test/cover', 'video', 'image/webp'],
            ['https://cdn.test/subs', 'track'], ['https://cdn.test/data', 'fetch'], ['blob:https://cdn.test/1', 'video']]);
          check(world + ' leaves out posters, captions and script fetches, and names a file beside a stream',
            sent().slice(2).join() === 'a https://cdn.test/a.mp3');
          load(Array.from({ length: 80 }, (_, i) => ['https://cdn.test/v/ep-' + i + '.mp4', 'video']));
          check(world + ' files with a known ending have a cap of their own', sent().length === 52);
          page.sent.length = 0;
          load([song, clip]);
          const before = page.started();
          load(Array.from({ length: 80 }, (_, i) => ['https://cdn.test/s/' + i, 'audio']));
          check(world + ' reported media has its own cap and reads nothing', sent().length === 48 && page.started() === before);
          load([['https://cdn.test/late', 'fetch', 'application/dash+xml']]);
          check(world + ' a page full of media still reports a playlist', page.sent.at(-1).m === 'application/dash+xml');
          page.bind('B');
          check(world + ' media reports stay with the page that loaded them', !page.sent.some(m => m.n === 'B'));
          page.capture()({ getEntries: () => [{ name: 'https://cdn.test/next', initiatorType: 'audio', contentType: '' }] });
          check(world + ' a new page in the same tab gets its own allowance of media', page.sent.at(-1).n === 'B' && page.sent.at(-1).u === 'https://cdn.test/next');
        }
      }
      const one = await run((u) => (u.endsWith('.txt') ? 'application/vnd.apple.mpegurl; charset=utf-8' : 'text/plain'), false);
      one.feed(['https://cdnx.test/s/deeznuts.txt', 'https://cdnx.test/s/other.bin']);
      await new Promise((r) => setTimeout(r, 0));
      check('without resource-timing types, a .txt answering as a playlist is reported once',
        one.sent.length === 1 && one.sent[0].u === 'https://cdnx.test/s/deeznuts.txt' && one.sent[0].m === 'application/vnd.apple.mpegurl');
      {
        // The page-world copy: the script takes the message object into its closure and removes the global, so
        // page code that runs later finds nothing to call, and the script still reports.
        const page = await run((u) => 'application/vnd.apple.mpegurl', false, '_mgq7Zk3x9');
        check('the page-world script removes its message object from the global', page.win._mgq7Zk3x9 === undefined);
        page.feed(['https://cdnx.test/s/deeznuts.txt']);
        await new Promise((r) => setTimeout(r, 0));
        check('the page-world script still reports after the global is removed', page.sent.length === 1 && page.sent[0].u === 'https://cdnx.test/s/deeznuts.txt');
      }
      for (const world of ['maglevSniff', '_mgq7Zk3x9']) {
        const player = await run(() => 'application/dash+xml', false, world);
        const oldObserver = player.capture();
        const same = 'https://cdn.test/shared';
        player.feed([same, 'https://cdn.test/old']);
        player.bind('B');
        check(world + ' only the initial observer consumes buffered resource timing',
          player.buffering.join() === 'true,false');
        oldObserver({ getEntries: () => [{ name: 'https://cdn.test/stale', initiatorType: 'fetch' }] });
        await sleep(0);
        check(world + ' late probe and observer cannot publish across history', player.ready && player.sent.length === 0);
        player.feed([same]);
        await sleep(0);
        check(world + ' renewed request for same playlist reports once under B',
          player.sent.length === 1 && player.sent[0].n === 'B' && player.sent[0].u === same);
        player.blob();
        check(world + ' blob notes carry the binding', player.sent.at(-1)?.t === 'b' && player.sent.at(-1).n === 'B');
        player.feed(['https://cdn.test/hide']);
        player.fire('pagehide');
        await sleep(0);
        check(world + ' departing page drops outstanding probes', player.sent.at(-1)?.gone === true && !player.sent.some(m => m.u?.endsWith('/hide')));
        player.fire('pageshow');
        player.bind('A2');
        player.feed([same]);
        await sleep(0);
        check(world + ' cached document can bind again', player.sent.at(-1)?.n === 'A2');
        player.blob('AUDIO');
        check(world + ' audio blob triggers inspection after rebind', player.sent.at(-1)?.t === 'b' && player.sent.at(-1).n === 'A2');
      }
      const queued = await run(() => '', true);
      queued.feed(Array.from({ length: 8 }, (_, i) => 'https://cdn.test/pending/' + i));
      queued.bind('B');
      queued.feed(['https://cdn.test/current']);
      check('a new binding frees slots without launching queued old probes', queued.started() === 4 && queued.peak() === 3);
      const slow = await run(() => '', true);
      slow.feed(Array.from({ length: 10 }, (_, i) => 'https://cdnx.test/s/' + i));
      check('at most 3 probes are in flight at once', slow.started() === 3 && slow.peak() === 3);
      slow.timers.splice(0, 3).forEach((t) => t.fn());
      await new Promise((r) => setTimeout(r, 0));
      check('a probe that never answers is aborted after its timeout and the next one starts', slow.started() === 6 && slow.timers.every((t) => t.ms === 4000));
    }
    check('the sniff runs in every frame: in the isolated world where it exists, else in the page world with a document-start script',
      /JS_INJECTION_IN_FRAME_AND_WORLD/.test(viewKt) && /addJavaScriptOnEvent\(w, StreamSniff\.SCRIPT, WebViewCompat\.INJECTION_EVENT_DOCUMENT_START, rules, world\)/.test(viewKt)
        && /addWebMessageListener\(w, StreamSniff\.WORLD_OBJECT, rules, world\)/.test(viewKt)
        && /WEB_MESSAGE_LISTENER/.test(viewKt) && /addWebMessageListener\(w, StreamSniff\.PAGE_OBJECT, rules\)/.test(viewKt)
        && /addDocumentStartJavaScript\(w, StreamSniff\.PAGE_SCRIPT, rules\)/.test(viewKt));
    check('leaving private mode cannot grant an old child a scan until a fresh public navigation',
      // The page counts as private from the change until the next page start: PageState's steps, run by PageStateTest.
      /private val privateDocument: Boolean get\(\) = pageState\.privatePage/.test(viewKt) &&
      /pageState = pageState\.privateChanged\(value\)\s+syncInspections\(\)/.test(viewKt) &&
      /pageCommitted = false[\s\S]{0,600}?pageState = pageState\.starts\(pageHost, url, privateMode\)/.test(viewKt) &&
      /legacySniff && sniffers\[reply\] == false && active && mediaInspection && !privateMode && !privateDocument/.test(viewKt));
    const mediaLogs = viewKt.split('\n').filter(line => line.includes('Log.i("MaglevMedia"'));
    check('PR reports identify the source and stream type without logging even a partial playback URL',
      /"stream-sniff"/.test(viewKt) && mediaLogs.some(line => line.includes('stream found by type')) &&
      mediaLogs.every(line => /prBuild/.test(line) && !/url|origin|referer|header|\.message/i.test(line)) &&
      /mediaInspection && !privateMode && !privateDocument && inspections\.size < 2 && inspections\.add\(reply\)\) \{\s*if \(active\) syncInspections/.test(viewKt) &&
      /active && mediaInspection && !privateMode && !privateDocument\) \{\s*runCatching \{ reply.postMessage\("inspect:\$documentId"\)/.test(viewKt));
    check('visibility changes suspend pending inspections before delayed WebView pause',
      /active = value\s*if \(!value && AppUpdater\.inForeground\) cancelHttpAuth\(\)\s*archiveHandoff.clear\(\)\s*if \(destroyed\) return\s*syncInspections\(\)\s*applyActive/.test(viewKt) &&
      viewKt.includes('reply.postMessage("suspend:$documentId")') && viewKt.includes('if (historyChanged) "history:$message"'));
    check('inspection requests do not overwrite the player request or add a missing referrer',
      /accept == StreamSniff.INSPECTION_ACCEPT/.test(viewKt) && /noReferer = seen != null && referer == null/.test(viewKt));
    check('media an element loaded with no Referer gets none made up later',
      /referer = seen\.referer, userAgent = ua, noReferer = seen\.referer == null/.test(viewKt.slice(viewKt.indexOf('fun onMediaLoaded'))));
    check('a live browser handoff belongs to the current public tab and document',
      /const canPlayLive = canExplainMedia && streamItem\?\.selectedTab === activeId && streamItem\?\.selectedDocument === page\?\.documentId;/.test(read('app/browser.tsx')) &&
      /allowLivePlayback=\{canPlayLive\}/.test(read('app/browser.tsx')));
    check('only a stream selected from an ordinary tab opts into probe diagnostics',
      /mediaDiagnostics=\{streamItem\?\.diagnosticTab === activeId && canExplainMedia\}/.test(read('app/browser.tsx')));
    const engine = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt');
    check('unrequested probes drop both diagnostic fields before crossing the Android bridge',
      engine.includes('if (options["mediaDiagnostics"] != true) return result - "media_stage" - "media_reason"'));
    const probeLog = engine.split('\n').find(line => line.includes('Log.i("MaglevMedia", "probe '));
    check('PR probe reports contain outcome and numeric status only',
      /ctx\?\.packageName == "com\.maglev\.pr" && options\["mediaDiagnostics"\] == true/.test(engine) &&
      !!probeLog && /probe ok=\$ok status=\$status/.test(probeLog) && !/url|message|headers|options/i.test(probeLog));
  }

  {
    // The every-frame scan: the real script text, assembled the way Kotlin assembles it, run against a fake page.
    const scanKt = pageScanSource();
    const frameKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/FrameScan.kt');
    const viewKt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
    const sourcesTpl = /internal fun sources\(max: Int[\s\S]*?return """([\s\S]*?)"""/.exec(scanKt)?.[1] ?? '';
    const wrapper = /private fun script\(obj: String\) = """([\s\S]*?)"""/.exec(frameKt)?.[1] ?? '';
    // Kotlin writes a JS `$` as ${'$'} inside its raw strings.
    const unescape = (s) => s.split("${'$'}").join('$');
    const assemble = (objName) => {
      const sources = unescape(sourcesTpl)
        .replace(/\$max/g, '100')
        .replace('$post', /post = "(function post.*)"/.exec(wrapper)[1])
        .replace('$scanExtra', '')
        .replace('$after', '')
        .replace(/\$frame/g, 'true');
      // A function as the replacement: the sources hold JS `$` regex ends, which a replacement string would read.
      return unescape(wrapper).replace(/^\$\{PageScan\.sources\(.*\)\}$/m, () => sources).replace(/\$obj/g, objName);
    };
    const el = (tag, attrs = {}, text = '') => ({
      tagName: tag.toUpperCase(), textContent: text, currentSrc: attrs.currentSrc ?? '',
      naturalWidth: attrs.naturalWidth ?? 0, naturalHeight: attrs.naturalHeight ?? 0, srcset: attrs.srcset ?? '', src: attrs.src ?? '',
      getAttribute: (k) => (k in attrs ? attrs[k] : null),
      querySelectorAll: () => [],
    });
    const query = (selectors, s) => {
      if (s === 'script:not([src])') return (selectors.script ?? []).filter(script => script.getAttribute('src') === null);
      if (s.startsWith('video[data-src]') && selectors.lazy) {
        return selectors.lazy.filter(element => s.split(',').some(selector => {
          const [, parent, tag, attribute] = /^(?:(video|audio) > )?(video|audio|source)\[([\w-]+)\]$/.exec(selector);
          return (!parent || element.parentElement?.tagName === parent.toUpperCase()) &&
            element.tagName === tag.toUpperCase() && element.getAttribute(attribute) !== null;
        }));
      }
      return selectors[s] ?? [];
    };
    const run = (objName = 'maglevFrameScan', { mainFrame = false, width = 800, height = 600, page = 'https://blog.test/post', selectors = {}, images = [], elements = [] } = {}) => {
      const sent = [], watched = [];
      const events = {}, pending = [];
      const win = { innerWidth: width, innerHeight: height, addEventListener(k, cb) { events[k] = cb; } };
      win[objName] = { postMessage: (m) => sent.push(JSON.parse(m)) };
      win.top = mainFrame ? win : {};
      const doc = { baseURI: page, documentElement: elements.length ? {} : null, images, addEventListener() {}, querySelectorAll: (s) => query(selectors, s), getElementsByTagName: () => elements };
      new Function('window', 'document', 'MutationObserver', 'setTimeout', assemble(objName))(
        win, doc, class { observe(node) { watched.push(node); } }, fn => pending.push(fn));
      const bind = nonce => win[objName].onmessage?.({ data: nonce });
      if (sent[0]?.ready) { sent.shift(); bind('docA'); }
      return { win, doc, sent, bind, watched, fire: (event, detail) => events[event]?.(detail), rescan: () => { events.resize(); pending.splice(0).forEach(fn => fn()); } };
    };
    const items = (r) => r.sent.flatMap((m) => m.items);
    const video = (attrs) => el('video', attrs);
    {
      for (const title of ['Ep.12', 'S01.E02', 'Part.2', '第十二集']) {
        const row = run(undefined, { selectors: { 'video,audio': [video({ src: '/a/master.m3u8', title })] } });
        check('episode titles remain usable: ' + title, items(row)[0].pt === title);
      }
      for (const title of ['…', 'Blog', 'www.blog', 'Video Player\u200B', '192.0.2.1/watch', '.Video Player.', 'blog.test', 'blog.test/path', 'Loading...', 'Video Player', 'blob:https://blog.test/id']) {
        const attrs = { src: '/a/master.m3u8', title };
        const row = run(undefined, { selectors: { 'video,audio': [video(attrs)] } });
        attrs.title = 'Episode 12';
        row.rescan();
        check('ignored hint does not consume a title slot: ' + title,
          !items(row)[0].pt && items(row)[1]?.pt === 'Episode 12');
      }
      const attrs = { src: '/a/master.m3u8', title: 'Video Player' };
      const player = video(attrs);
      const row = run(undefined, { selectors: { 'video,audio': [player] } });
      attrs.title = 'Orchard reel';
      row.rescan();
      attrs.title = 'Competitor';
      row.rescan();
      check('a late player title reuses the slot and is sent once',
        items(row).length === 2 && !items(row)[0].pt && items(row)[1].pt === 'Orchard reel' && items(row)[0].slot === items(row)[1].slot);
      const source = el('source', { src: '/b/master.m3u8' });
      source.parentElement = player;
      player.querySelectorAll = () => [source];
      row.rescan();
      check('a source inherits the owning player title', items(row).at(-1).pt === attrs.title);
      const ld = el('script', { type: 'application/ld+json' }, JSON.stringify({ '@type': 'VideoObject', name: 'Night walk', contentUrl: '/c/index.m3u8' }));
      const structured = run(undefined, { selectors: { script: [ld] } });
      check('structured video names stay on their content URL', items(structured)[0]?.pt === 'Night walk');
    }


    {
      // A load can start while evaluateJavascript still sees the outgoing DOM.
      const mainScan = (page, selectors, nonce, kept) => {
        const template = /private fun mainScript\(nonce: String\): String = """([\s\S]*?)"""/.exec(scanKt)[1];
        const [, extra, after] = /scanExtra = "(.*)", after = "(.*)"\)}/.exec(template);
        const sources = unescape(sourcesTpl).replace(/\$max/g, '500').replace(/\$frame/g, 'false')
          .replace('$post', /post: String = "(function post.*)"/.exec(scanKt)[1])
          .replace('$scanExtra', extra).replace('$after', after.replaceAll('\\n', '\n'));
        const script = template.replace('$nonce', nonce).replace(/^\$\{sources\(.*\)\}$/m, () => sources);
        const reports = [];
        const win = kept?.win ?? { ...kept, addEventListener() {} };
        win.MaglevScan = { report: m => reports.push(JSON.parse(m)) };
        const doc = { URL: page, baseURI: page, images: [], addEventListener() {}, ...kept?.doc, querySelectorAll: s => selectors[s] ?? [] };
        new Function('window', 'document', 'setTimeout', script)(win, doc, () => {});
        return reports.flatMap(r => r.items.map(item => ({ ...item, documentUrl: r.documentUrl })));
      };
      {
        const live = [];
        const target = {
          addEventListener: (type, run, capture) => live.push([type, run, !!capture]),
          removeEventListener: (type, run, capture) => { const at = live.findIndex(x => x[0] === type && x[1] === run && x[2] === !!capture); if (at >= 0) live.splice(at, 1); },
        };
        const kept = { win: { ...target }, doc: target };
        mainScan('https://blog.test/0', {}, 'n0', kept);
        const one = live.length;
        for (let i = 1; i <= 30; i++) mainScan('https://blog.test/' + i, {}, 'n' + i, kept);
        check('thirty address changes leave one scan listening, not thirty', one > 4 && live.length === one, one + ' then ' + live.length);
      }
      const opaqueUrl = 'https://cdn.test/p/8?x=a%2Fb&x=2';
      const playingBlob = video({ currentSrc: 'blob:https://blog.test/id' });
      Object.assign(playingBlob, { paused: false, readyState: 3 });
      const activeSource = (status = 200, url = opaqueUrl, extra = {}) =>
        mainScan('https://blog.test/post', { 'video,audio': [playingBlob] }, 'player', {
          win: { addEventListener() {}, performance: { getEntriesByName: name => name === url ? [{ name, initiatorType: 'fetch', responseStatus: status }] : [] }, ...extra },
        });
      const shaka = {
        getMediaElement: () => playingBlob, getAssetUri: () => opaqueUrl,
        getManifestType: () => 'DASH', drmInfo: () => null,
      };
      playingBlob.ui = { getControls: () => ({ getPlayer: () => ({}), getLocalPlayer: () => shaka }) };
      check('Shaka identifies a no-store DASH source on the active element',
        activeSource()[0]?.m === 'application/dash+xml' && activeSource()[0]?.u === opaqueUrl);
      check('a failed or different request cannot confirm a player URL',
        !activeSource(403).length && !activeSource(0).length && !activeSource(200, opaqueUrl + '1').length);
      playingBlob.mediaKeys = {};
      check('encrypted player metadata is ignored', !activeSource().length);
      playingBlob.mediaKeys = null;
      shaka.getMediaElement = () => video({});
      check('another element cannot supply a manifest', !activeSource().length);
      delete playingBlob.ui;
      const container = { id: 'watch', querySelector: () => playingBlob };
      playingBlob.closest = selector => selector === '.video-js' ? container : null;
      const vjs = { getPlayer: id => id === 'watch' && ({
        el: () => container, currentSource: () => ({ src: opaqueUrl, type: 'application/x-mpegURL; label=dash' }),
      }) };
      check('Video.js identifies the exact observed extensionless HLS request',
        activeSource(206, opaqueUrl, { videojs: vjs })[0]?.m === 'application/vnd.apple.mpegurl');
      container.querySelector = () => video({});
      check('a nested preview cannot use the main player source', !activeSource(200, opaqueUrl, { videojs: vjs }).length);
      check('a throwing player is ignored', !activeSource(200, opaqueUrl, { videojs: { getPlayer() { throw Error(); } } }).length);
      const trackPlayer = video({});
      const tracks = [el('track', { src: '/en.vtt', kind: 'captions' }), el('track', { src: '/fr.ttml' }), el('track', { src: '/ar.ssa' }),
        el('track', { src: '/de.dfxp', kind: 'subtitles' }), el('track', { src: '/chapters.vtt', kind: 'chapters' }),
        el('track', { src: 'data:text/vtt,WEBVTT', kind: 'captions' }),
        el('track', { src: '/installer.apk?name=caption.vtt' }), el('track', { src: '/opaque?file=caption.ttml' })];
      trackPlayer.querySelectorAll = selector => selector === 'track[src]' ? tracks : [];
      const observedTracks = mainScan('https://blog.test/post', { 'video track[src],audio track[src]': [
        el('track', { src: '/sub?id=1' }), el('track', { src: '/sub?id=2' }), el('track', { src: '/sub?id=3' }),
        el('track', { src: '/setup.apk' }), el('track', { src: '/sub?id=4', kind: 'metadata' }),
      ] }, 'subtitles', { performance: { getEntriesByName: name => [{
        contentType: name.endsWith('2') ? 'text/html' : 'text/vtt', responseStatus: name.endsWith('3') ? 403 : 200,
      }] } });
      check('an extensionless caption needs a successful subtitle response for that exact address',
        observedTracks.length === 1 && observedTracks[0].u === 'https://blog.test/sub?id=1' &&
        observedTracks[0].m === 'text/vtt' && observedTracks[0].t === 'caption');
      const trackRows = mainScan('https://blog.test/post', { 'video,audio': [trackPlayer] }, 'tracks');
      check('explicit caption tracks use the ordinary file path',
        trackRows.length === 4 && trackRows.every(row => row.t === 'link') &&
        trackRows.map(row => row.u).join(',') === 'https://blog.test/en.vtt,https://blog.test/fr.ttml,https://blog.test/ar.ssa,https://blog.test/de.dfxp');
      check('subtitle extensions are excluded from manifest probes',
        /NOT_LIST = .*vtt\|srt\|ttml\|dfxp/.test(scanKt));
      const root = 'http://127.0.0.1:8765/', history = root + 'history/';
      const outgoing = { 'video,audio': [video({ src: 'media.pho' })] };
      const links = { 'a[href]': Array.from({ length: 100 }, (_, i) => el('a', { href: 'history-' + i + '.txt' })) };
      const oldLinks = { 'a[href]': links['a[href]'].slice(0, 25) };
      const stale = mainScan(root, oldLinks, 'next');
      check('all 25 outgoing documents identify their actual DOM even under a new token',
        stale.length === 25 && stale.every(e => e.documentUrl === root));
      const start = viewKt.split('override fun onPageStarted(')[1].split('override fun onPageCommitVisible(')[0];
      const atStart = start.includes('injectScripts(view)') ? mainScan(root, outgoing, 'next') : [];
      const atCommit = mainScan(history, links, 'next');
      check('previous document really reports the disguised video', mainScan(root, outgoing, 'old')[0]?.u === root + 'media.pho');
      check('history gets exactly its 100 documents without the outgoing video',
        atStart.length === 0 && atCommit.length === 100 && atCommit.every(e => e.u.startsWith(history)));
      const lateItem = mk('pho', { pageUrl: root, url: root + 'media.pho', source: 'page' });
      check('late previous-page rows cannot refill the history tray', f.mergeFound([], [lateItem], [], history).length === 0);
      check('a current fragment and a direct playlist arriving before navigation survive',
        f.mergeFound([], [mk('doc', { pageUrl: history + '#part' }), mk('pl', { pageUrl: root + 'a.m3u8', url: root + 'a.m3u8', stream: 'hls' })], [], history).length === 2);
      const { buildDownloadHeaders } = await import('../components/browser/downloadHeaders.ts');
      const old = mk('shared', { referer: 'https://left.test/', source: 'page' });
      const replacement = { ...old, referer: 'https://replacement.test/' };
      for (const flushed of [false, true]) {
        const rows = f.mergeFound(flushed ? [old] : [], flushed ? [replacement] : [old, replacement]);
        const headers = await buildDownloadHeaders(rows[0], async () => null, { stream: true });
        check('surviving Referer and Origin ' + (flushed ? 'after flush' : 'before flush'),
          rows.length === 1 && headers.Referer === replacement.referer && headers.Origin === 'https://replacement.test');
      }
      check('explicit null clears the frame origin, omitted fields preserve it',
        f.mergeFound([old], [{ ...old, referer: null }])[0].referer === null &&
        f.mergeFound([old], [mk('shared')])[0].referer === old.referer);
    }
    const main = run('maglevFrameScan', { mainFrame: true, selectors: { 'video,audio': [video({ src: 'https://cdn.test/a.mp4' })] } });
    check('the frame scan stays out of the main frame', main.sent.length === 0);
    const swapping = [video({ src: '/a.mp4' })];
    const late = run('maglevFrameScan', { selectors: { 'video,audio': swapping } });
    const visible = nonce => {
      const rows = new Map();
      for (const msg of late.sent.filter(m => m.n === nonce)) {
        msg.items.forEach(i => rows.set(i.slot ?? i.u, new URL(i.u).pathname));
        if (msg.live) for (const key of rows.keys()) if (!msg.live.includes(key)) rows.delete(key);
      }
      return [...rows.values()].join();
    };
    for (const [route, path] of [['B', '/b.mp4'], ['A2', '/a.mp4']]) {
      late.bind(route);
      swapping[0] = video({ src: path });
      late.rescan();
      check('rebind before DOM replacement keeps only the live video on ' + route, visible(route) === path);
    }
    swapping.length = 0;
    late.rescan();
    check('an empty frame withdraws the last declaration', visible('A2') === '');
    // Use the actual observers and their filters. Replay one animation tick per timer window.
    const checkPlayers = (label, script, frame) => {
      const sent = [], timers = [];
      const report = m => sent.push(JSON.parse(m));
      const win = { innerWidth: 640, innerHeight: 360, addEventListener() {}, top: {},
        MaglevScan: { report }, maglevFrameScan: { postMessage: report } };
      const poster = Object.assign(video({ src: '/feature.mp4' }), { hidden: true, offsetWidth: 0, offsetHeight: 0 });
      poster.querySelectorAll = () => [
        { ...el('source', { src: '/alternate.mp4' }), parentElement: poster },
        { ...el('source', { src: '/ads/explicit.mp4' }), parentElement: poster },
      ];
      const small = Object.assign(video({ src: '/film.mp4' }), { offsetWidth: 1, offsetHeight: 1 });
      const advert = Object.assign(video({ id: 'ad-player' }), { hidden: true });
      const child = (parentElement, url) => ({ ...el('source', { 'data-src': url }), parentElement });
      const players = [poster, small, advert, { ...video({ src: '/pixel-phone.mp4?ad=false' }), hidden: true }];
      const lazy = [child(poster, '/later.mp4'), child(advert, '/promo.mp4'), child(poster, '/beacon.mp4')];
      players.push({ ...video({ src: 'spot.mp4' }), hidden: true });
      lazy.push(child(poster, './lazy.mp4?slot=1'), child(poster, '../shows/main.mp4?part=/ads/'));
      let scans = 0, mutate;
      const doc = { URL: 'https://blog.test/', baseURI: 'https://blog.test/ads/', documentElement: {}, images: [],
        addEventListener() {}, querySelectorAll(selector) {
          if (selector === 'video,audio') { scans++; return players; }
          return selector.startsWith('video[data-src]') ? lazy : [];
        } };
      class Observer {
        constructor(cb) { this.cb = cb; }
        observe(root, opts) {
          mutate = name => {
            if (opts.attributes && opts.attributeFilter.includes(name)) this.cb([{ type: 'attributes', attributeName: name }]);
          };
        }
      }
      new Function('window', 'document', 'MutationObserver', 'setTimeout', script)(
        win, doc, Observer, fn => timers.push(fn));
      if (frame) win.maglevFrameScan.onmessage({ data: 'docA' });
      const urls = () => sent.flatMap(m => m.items ?? []).map(m => new URL(m.u).pathname);
      check(label + ' finds poster-hidden, source, lazy and tiny video before Play',
        ['/feature.mp4', '/alternate.mp4', '/later.mp4', '/film.mp4'].every(path => urls().includes(path)));
      check(label + ' skips a hidden ad player’s lazy source', !urls().includes('/promo.mp4'));
      check(label + ' a hidden source can be an ad without hiding its siblings',
        !urls().includes('/ads/explicit.mp4') && !urls().includes('/beacon.mp4') && urls().includes('/alternate.mp4'));
      check(label + ' skips hidden relative video and lazy ads under the document base',
        !urls().includes('/ads/spot.mp4') && !urls().includes('/ads/lazy.mp4'));
      check(label + ' a relative source outside the ad directory survives', urls().includes('/shows/main.mp4'));
      check(label + ' a title or query mentioning ads is not an ad marker', urls().includes('/pixel-phone.mp4'));
      timers.length = 0; // Ignore the main frame's initial user agent callback.
      const before = scans;
      for (let i = 0; i < 20; i++) {
        mutate('style'); mutate('class');
        timers.splice(0).forEach(fn => fn());
      }
      check(label + ' decoration churn schedules no scan', scans === before);
      lazy.push(child(poster, '/attached.mp4'));
      const deferred = { 'data-lazy-src': '/vod/play?id=1&sig=x%2By+Z&id=2', type: 'application/x-mpegURL; charset=utf-8' };
      lazy.push({ ...el('source', deferred), parentElement: poster },
        { ...el('source', { 'data-lazy-src': '/picture.jpg' }), parentElement: el('picture') },
        { ...el('source', deferred), parentElement: advert });
      mutate('data-lazy-src'); mutate('data-src'); mutate('src');
      check(label + ' source changes share one timer', timers.length === 1);
      timers.splice(0).forEach(fn => fn());
      check(label + ' a new lazy declaration still arrives', urls().includes('/attached.mp4'));
      check(label + ' lazy source keeps its type and signed query and skips picture sources',
        sent.flatMap(m => m.items ?? []).some(i => i.u === 'https://blog.test/vod/play?id=1&sig=x%2By+Z&id=2' &&
          i.m === 'application/x-mpegurl') && !urls().includes('/picture.jpg'));
    };
    checkPlayers('subframe', assemble('maglevFrameScan'), true);
    const pixel = Object.assign(video({ src: '/pixel.mp4' }), { offsetWidth: 1, offsetHeight: 1 });
    const masked = video({ src: '/masked.mp4', 'data-maglev-hid': '1' });
    const lazySource = Object.assign(el('source', { 'data-src': '/masked.mp4' }), { parentElement: masked });
    const hidden = run('maglevFrameScan', { selectors: {
      'video,audio': [masked, pixel],
      lazy: [lazySource],
    } });
    check('tiny and hidden video players including lazy children stay out', items(hidden).length === 0);
    pixel.offsetWidth = pixel.offsetHeight = 200;
    hidden.rescan();
    check('a revealed player becomes discoverable', items(hidden).length === 1 && items(hidden)[0].u.endsWith('/pixel.mp4'));
    check('the tray processes withdrawal even without additions',
      f.mergeFound([mk('a'), mk('b')], [], ['a']).map(i => i.id).join() === 'b');
    check('the view forwards frame ownership and removal ids to the tray',
      viewKt.includes('tracker.add(declaration, frame, e.slot)') && viewKt.includes('tracker.reconcile(frame, it)') &&
      viewKt.includes('"removedIds" to removed') && read('app/browser.tsx').includes('mergeFound(d.found, e.items, e.removedIds, d.lastUrl, d.page?.documentId, e.documentId)'));
    const changes = [video({ src: '/a.mp4' })];
    const returning = run('maglevFrameScan', { selectors: { 'video,audio': changes } });
    changes.length = 0;
    returning.bind('B');
    changes.push(video({ src: '/b.mp4' }));
    returning.rescan();
    changes.length = 0;
    returning.bind('A2');
    changes.push(video({ src: '/a.mp4' }));
    returning.rescan();
    returning.rescan();
    check('A -> B -> A restores a returning player exactly once per route',
      items(returning).map(x => new URL(x.u).pathname).join() === '/a.mp4,/b.mp4,/a.mp4');
    returning.bind('A3');
    returning.bind('A3');
    check('a player still in the DOM repopulates a cleared tracker once',
      returning.sent.filter(x => x.n === 'A3').length === 1);
    const media = [video({ src: '/first.mp4' })];
    const live = run('maglevFrameScan', { selectors: { 'video,audio': media } });
    const delayed = live.sent[0];
    media.length = 0;
    live.bind('spaB');
    media.push(video({ src: '/second.mp4' }));
    live.rescan();
    check('a pending frame report retains its old document identity after a history change',
      delayed?.n === 'docA' && live.sent.length === 2 && live.sent[1].n === 'spaB' &&
      live.sent[1].items.length === 1 && live.sent[1].items[0].u.endsWith('/second.mp4'));
    const withdrawn = [video({ src: '/withdrawn.mp4' })];
    const resetRace = run('maglevFrameScan', { selectors: { 'video,audio': withdrawn } });
    const held = resetRace.sent.shift();
    withdrawn.length = 0;
    resetRace.bind('rescan:docA');
    resetRace.rescan();
    check('a manual reset corrects a held report even with no live media',
      held.n === 'docA' && held.items[0].u.endsWith('/withdrawn.mp4') && resetRace.sent.length === 1 &&
      resetRace.sent[0].n === held.n && resetRace.sent[0].items.length === 0 && resetRace.sent[0].live?.length === 0);
    resetRace.win.innerWidth = 1;
    resetRace.bind('rescan:docA');
    check('a manual reset of a tiny frame also reconciles once',
      resetRace.sent.length === 2 && resetRace.sent[1].live?.length === 0);
    const frameWith = src => run('maglevFrameScan', { selectors: { 'video,audio': [video({ src })] } });
    const captions = run('maglevFrameScan', { selectors: { 'video track[src],audio track[src]': [
      el('track', { src: '/fr.ttml', kind: 'captions' }), el('track', { src: '/en.dfxp' }),
      el('track', { src: '/chapters.vtt', kind: 'chapters' }), el('track', { src: '/bad.apk' }),
    ] } });
    check('only caption tracks become subtitle files in a player frame',
      items(captions).map(x => x.t + new URL(x.u).pathname).join() === 'caption/fr.ttml,caption/en.dfxp');
    const departing = frameWith('/departing.mp4');
    departing.fire('pagehide', { isTrusted: false });
    check('synthetic lifecycle events cannot disconnect a live player', departing.sent.length === 1);
    departing.fire('pagehide', { isTrusted: true });
    departing.bind('rescan:docA');
    departing.bind('B');
    departing.rescan();
    check('removing the whole iframe releases its channel once and silences pending scans',
      departing.sent.length === 2 && departing.sent[1].gone === true);
    const replacement = frameWith('/replacement.mp4');
    check('a replacement document has its own declaration even under the same page nonce',
      departing.sent[1]?.gone && replacement.sent[0].n === departing.sent[0].n &&
      items(replacement).length === 1 && items(replacement)[0].u.endsWith('/replacement.mp4'));
    const cachedFrame = frameWith('/cached.mp4');
    cachedFrame.fire('pagehide', { isTrusted: true, persisted: true });
    cachedFrame.fire('pageshow', { isTrusted: true, persisted: true });
    cachedFrame.bind('docA');
    check('a restored document requests a new binding and can report the same video',
      cachedFrame.sent.length === 4 && cachedFrame.sent[1].gone && cachedFrame.sent[2].ready &&
      cachedFrame.sent[3].items[0].u.endsWith('/cached.mp4'));
    check('the native listener rejects unregistered replies and flushes withdrawals',
      viewKt.includes('frameScanners.detach(reply)') && viewKt.includes('reply in frameScanners') &&
      viewKt.includes('if (frameScanners.detach(reply)) scheduleFlush()'));
    const lone = [video({ src: '/only.mp4' })];
    const only = run('maglevFrameScan', { selectors: { 'video,audio': lone } });
    only.bind('rescan:docA');
    only.rescan();
    check('Scan again restores one frame-only video without a resize duplicate',
      only.sent.length === 2 && only.sent[1].n === 'docA' && only.sent[1].items[0].u.endsWith('/only.mp4'));
    check('resetFound asks committed subframes to scan again',
      viewKt.split('fun resetFound(')[1].split('promise.resolve')[0].includes('bindFrameScanners(rescan = true)'));
    lone.length = 0;
    only.bind('spaB');
    check('a pending manual replay cannot carry removed media across history', only.sent.length === 2);
    const moving = [video({ src: '/old.mp4' })];
    const race = run('maglevFrameScan', { selectors: { 'video,audio': moving } });
    moving.push(video({ src: '/new.mp4' }), video({ src: '/gone.mp4' }));
    race.rescan();
    moving.pop();
    moving.shift();
    race.bind('spaB');
    race.bind('spaB');
    race.rescan();
    check('history change retries only still-present media once',
      race.sent.length === 3 && race.sent[1].n === 'docA' && race.sent[2].n === 'spaB' &&
      race.sent[2].items.length === 1 && race.sent[2].items[0].u.endsWith('/new.mp4'));
    race.bind('rescan:docA');
    race.bind('spaC');
    check('an expired reset cannot consume a later retry',
      race.sent.length === 4 && race.sent[3].n === 'spaC' && race.sent[3].items[0].u.endsWith('/new.mp4'));
    const inline = el('script', {}, 'var src = "https://cdn.test/first.mp4"');
    const player = run('maglevFrameScan', { selectors: { script: [inline] } });
    inline.textContent = inline.textContent.replace('first', 'later');
    player.rescan();
    player.bind('spaB');
    player.bind('rescan:docA');
    check('script-only updates survive rebind and ignore an expired reset',
      player.sent.length === 3 && player.sent[2].n === 'spaB' && player.sent[2].items[0].u.endsWith('/later.mp4'));
    check('native delivery compares the captured frame nonce before adding to the current page',
      viewKt.includes('FrameScan.parse(data, nonce)') && !frameKt.includes('pending[') &&
      /o\.optString\("n"\) != nonce\) return null[\s\S]*PageScan.entriesOf/.test(frameKt));
    const tiny = run('maglevFrameScan', { width: 1, selectors: { 'video,audio': [video({ src: 'https://cdn.test/a.mp4' })] } });
    check('the frame scan skips a frame too small to show a player', tiny.sent.length === 0);

    tiny.win.innerWidth = 640;
    tiny.rescan(); tiny.rescan();
    check('a resized frame can declare its video exactly once', items(tiny).length === 1);
    tiny.win.innerWidth = 1;
    tiny.rescan();
    check('shrinking a frame withdraws its former declarations', tiny.sent.at(-1).live?.length === 0);
    const cached = [el('script', {}, 'var src = "https://cdn.test/keep.mp4"')];
    const cachedPlayer = run('maglevFrameScan', { selectors: { script: cached } });
    cachedPlayer.rescan();
    check('unchanged scripts keep their live slot without duplicates', cachedPlayer.sent.length === 1);
    cached.length = 0;
    cachedPlayer.rescan();
    check('removing an inline script withdraws its last slot', cachedPlayer.sent.at(-1).live?.length === 0);
    const changed = el('script', {}, 'var src = "https://cdn.test/one.mp4"');
    const updated = run('maglevFrameScan', { selectors: { script: [changed] } });
    changed.textContent = changed.textContent.replace('one', 'two');
    updated.rescan();
    check('same-length script edits are visible', items(updated).length === 2);
    const budget = run('maglevFrameScan', { selectors: { script: [
      ...Array.from({ length: 10 }, () => el('script', {}, 'x'.repeat(20000))),
      el('script', {}, 'var src = "https://cdn.test/late.mp4"'),
    ] } });
    budget.rescan();
    check('a mutation does not refill the document script budget', items(budget).length === 0);
    budget.bind('rescan:docA');
    check('manual frame scan cannot refill the document script budget', items(budget).length === 0);
    const lazy = video({ 'data-src': 'https://cdn.test/lazy.mp4' });
    const rich = run('maglevFrameScan', {
      selectors: {
        'video,audio': [lazy],
        lazy: [lazy],
        'meta[name="twitter:player:stream"]': [el('meta', { content: 'https://cdn.test/twitter.mp4' })],
        'script': [
          el('script', { type: 'application/ld+json' }, JSON.stringify({ '@context': 'https://schema.org', '@graph': [{ '@type': ['VideoObject'], contentUrl: 'https://cdn.test/ld.mp4', embedUrl: 'https://www.youtube.com/embed/aaaaaaaaaaa', name: 'LD video' }] })),
          el('script', {}, String.raw`["/a.mp4","https:\/\/cdn.test\/v.mpd","sample.mp4"]`),
          el('script', {}, 'var player = { src: "https://cdn.test/from-script.m3u8?token=1" };'),
          el('script', { src: 'https://cdn.test/app.js' }, 'var x = "https://cdn.test/not-read.mp4";'),
        ],
        'iframe[src],embed[src]': [
          el('iframe', { src: 'https://www.youtube.com/embed/bbbbbbbbbbb', title: 'A video' }),
          el('iframe', { src: 'https://player.vimeo.com/video/123456' }),
          el('iframe', { src: 'https://www.youtube.com/embed/videoseries?list=PL123456' }),
          { ...el('iframe', { src: 'https://player.vimeo.com/video/991' }), offsetWidth: 1 },
          el('iframe', { src: 'https://player.vimeo.com/video/992', 'data-maglev-hid': '1' }),
          el('iframe', { src: 'https://ads.test/banner.html' }),
        ],
      },
    });
    const got = items(rich);
    const has = (u, over = {}) => got.some((i) => i.u === u && Object.entries(over).every(([k, v]) => i[k] === v));
    check('a frame lists lazy media, player meta and script addresses',
      has('https://cdn.test/lazy.mp4') && has('https://cdn.test/twitter.mp4') && has('https://cdn.test/from-script.m3u8?token=1'));
    check('short and slash-escaped paths work without accepting bare filenames',
      has('https://blog.test/a.mp4') && has('https://cdn.test/v.mpd') && !has('https://blog.test/sample.mp4'));
    check('hidden and tiny players contribute no watch links', !has('https://vimeo.com/991') && !has('https://vimeo.com/992'));
    check('JSON-LD VideoObject gives its file and its player page',
      has('https://cdn.test/ld.mp4') && has('https://www.youtube.com/watch?v=aaaaaaaaaaa', { nm: 'LD video' }));
    const audio = items(run('maglevFrameScan', { selectors: {
      'meta[property="og:audio"],meta[property="og:audio:url"],meta[property="og:audio:secure_url"]': [
        el('meta', { content: '/podcast/bonus' }),
        el('meta', { content: 'javascript:alert(1)' }),
      ],
      script: [
        el('script', { type: 'application/ld+json' }, JSON.stringify({ '@graph': [
          { '@type': ['CreativeWork', 'https://schema.org/AudioObject'], name: 'The episode', contentUrl: { url: 'https://cdn.test/player/episode' } },
        ] })),
        el('script', {}, String.raw`["/clip.mp3?token=1","sample.opus","https://cdn.test/art.jpg?name=/clip.wav","/live.m3u8"]`),
        el('script', {}, 'x'.repeat(24000) + ' const player = { src: "https://cdn.test/song.m4a" };'),
      ],
    } }));
    const byUrl = new Map(audio.map(row => [row.u, row]));
    check('structured audio names opaque files and Open Graph can declare a second audio address',
      byUrl.get('https://cdn.test/player/episode')?.pt === 'The episode' &&
      byUrl.get('https://cdn.test/player/episode')?.t === 'audio' &&
      byUrl.get('https://blog.test/podcast/bonus')?.t === 'audio' &&
      !audio.some(row => row.u.startsWith('javascript:')));
    const mediaGraph = items(run('maglevFrameScan', { selectors: {
      script: [el('script', { type: 'application/ld+json' }, JSON.stringify({ '@graph': [
        { '@type': ['CreativeWork', 'https://schema.org/MediaObject'], contentUrl: '/watch?a=1', encodingFormat: 'video/mp4', name: 'Short film' },
        { '@type': 'PodcastEpisode', name: 'Part one', url: '/show', associatedMedia: [
          { '@type': 'MediaObject', contentUrl: { url: '/play' }, encodingFormat: 'audio/mpeg; codecs=mp3' },
          { '@type': 'MediaObject', contentUrl: '/cover.jpg', encodingFormat: 'image/jpeg' },
        ] },
        { '@type': 'PodcastEpisode', contentUrl: '/two.mp3?key=2', name: 'Part two' },
        { '@type': 'PodcastEpisode', contentUrl: '/three.webm', name: 'On camera' },
        { '@type': 'MediaObject', contentUrl: '/article.html', encodingFormat: 'audio/mpeg' },
        { '@type': 'MediaObject', contentUrl: '/art.jpg?src=/sound.mp3', encodingFormat: 'audio/mpeg' },
        { '@type': 'MediaObject', contentUrl: '/cover', encodingFormat: 'image/png' },
        { '@type': 'MediaObject', contentUrl: '/player', encodingFormat: 'audio/mpegurl' },
        { '@type': 'MediaObject', contentUrl: '/fake.m3u8', encodingFormat: 'audio/mpeg' },
        { '@type': 'MediaObject', contentUrl: 'https://user@cdn.test/file.mp3' },
        { '@type': 'MediaObject', contentUrl: '/art%2Ejpg', encodingFormat: 'audio/mpeg' },
        { '@type': 'PodcastEpisode', contentUrl: '/article', url: '/other.mp3' },
        { '@type': 'Article', contentUrl: '/page.mp4' },
      ] }))],
    } }));
    check('generic media and podcast files require a direct media path or an explicit encoding on an opaque file',
      mediaGraph.map(row => [row.t, row.u, row.pt].join(' ')).join('|') === [
        'video https://blog.test/watch?a=1 Short film', 'audio https://blog.test/play Part one',
        'audio https://blog.test/two.mp3?key=2 Part two', 'video https://blog.test/three.webm On camera',
      ].join('|'), JSON.stringify(mediaGraph));
    check('direct audio is found alongside an HLS manifest without accepting a query-only extension or a bare filename',
      byUrl.get('https://blog.test/clip.mp3?token=1')?.t === 'audio' &&
      byUrl.get('https://blog.test/live.m3u8')?.t === 'video' &&
      byUrl.get('https://cdn.test/song.m4a')?.t === 'audio' &&
      !audio.some(row => row.u.includes('sample.opus') || row.u.includes('art.jpg')));
    check('a YouTube or Vimeo embed becomes the video\'s own page, named by its title',
      has('https://www.youtube.com/watch?v=bbbbbbbbbbb', { nm: 'A video' }) && has('https://vimeo.com/123456'));
    check('a script with a src is not read as the page\'s own words', !got.some((i) => i.u.includes('not-read')));
    check('an ad frame\'s iframe adds nothing', !got.some((i) => i.u.includes('ads.test')));
    check('a playlist embed is not one video', !got.some((i) => i.u.includes('videoseries')));

    {
      const HLS = 'application/vnd.apple.mpegurl', DASH = 'application/dash+xml';
      const page = selectors => items(run('maglevFrameScan', { selectors }));
      const inScript = text => page({ script: [el('script', {}, text)] });
      const urls = rows => rows.map(i => i.u).join();
      check('unicode, hex and repeated escapes in page data are read',
        urls(inScript(String.raw`{"u":"https:\u002F\u002Fcdn.test\u002Fa.m3u8?x=1\u0026y=2"}`)) === 'https://cdn.test/a.m3u8?x=1&y=2'
        && urls(inScript(String.raw`u='https:\x2F\x2Fcdn.test\x2Fb.mp4'`)) === 'https://cdn.test/b.mp4'
        && urls(inScript(String.raw`push([1,"{\"hls\":\"https:\\/\\/cdn.test\\/c.m3u8\"}"])`)) === 'https://cdn.test/c.m3u8');
      check('script Smooth sources require a manifest path or explicit format',
        urls(inScript('u="/movie.ism/Manifest?token=a",v="/movie.ism/QualityLevels(1)/Fragments(video=0)"')) === 'https://blog.test/movie.ism/Manifest?token=a' &&
        inScript('{type:"application/vnd.ms-sstr+xml",src:"/play/3"}')[0]?.m === 'application/vnd.ms-sstr+xml');
      check('inline sources resolve watch endpoints and ignore nested path decoys',
        urls(inScript(String.raw`["watch/m3u8","https:\/\/cdn.test\/watch\/m3u8?t=1","/a?next=/watch/m3u8","/watch/m3u8/x"]`)) === 'https://blog.test/watch/m3u8,https://cdn.test/watch/m3u8?t=1');
      check('a WebM address in a script is a video', urls(inScript('u="https://cdn.test/a.webm"')) === 'https://cdn.test/a.webm');
      check('a template is not an address', inScript('u="{base}/x.mp4",v="/a/{id}.mp4",w="/a/b.mp4?t={token}"').length === 0);
      for (const [text, mime] of [['{file:"https://cdn.test/9921",type:"hls"}', HLS], ['{"type":"application/x-mpegURL","src":"/9921"}', HLS], ["{src:'/9921',type:'application/dash+xml'}", DASH]]) {
        const rows = inScript('setup({sources:[' + text + ']})');
        check('a source with no ending is a playlist when its type says so: ' + mime, rows.length === 1 && rows[0].m === mime && rows[0].u.endsWith('/9921'));
      }
      check('a type on another entry says nothing', inScript('[{file:"/a"},{type:"hls"},{src:"/b",type:"image/png"}]').length === 0);
      const typed = text => inScript(text).map(i => i.u.replace(/^https:\/\/[a-z.]+/, '') + (i.m ? ' ' + (i.m === DASH ? 'dash' : 'hls') : '')).join();
      check('MIME aliases and parameters identify opaque sources only on the same entry',
        typed('[{mimeType:"application/dash+xml; charset=utf-8",src:"./play/7"},{type:"audio/x-mpegurl",file:"/play/8"},{mimeType:"video/mp4",src:"/other"}]') === '/play/7 dash,/play/8 hls');
      check('inline player hints exclude ad paths, keys and fragmented media even with a playlist type',
        typed('[{type:"hls",file:"/part.m4s"},{type:"dash",src:"/init.cmfv"},{type:"hls",src:"/v.key"},"/ads/pre.m3u8","/show/seg-007.mp4","/show/master.m3u8?ref=/ads/"]') === '/show/master.m3u8?ref=/ads/');
      check('an explicitly typed child cannot turn the player page into a playlist',
        typed('{type:"hls",url:"/watch",sources:[{src:"/play",mimeType:"application/dash+xml"}]}') === '/play dash');
      check('an uninformative MIME leaves the explicit player format intact',
        typed('{type:"hls",mimeType:"application/octet-stream",src:"/film"}') === '/film hls');
      for (const first of ['hls', 'dash']) {
        const scripts = [first, first === 'hls' ? 'dash' : 'hls'].map(type =>
          el('script', {}, JSON.stringify({ type, src: '/film' })));
        const pair = run(undefined, { selectors: { script: scripts } });
        pair.rescan();
        scripts.shift();
        pair.rescan();
        pair.rescan();
        check('cached scripts restore the surviving type after removing ' + first,
          items(pair).map(i => i.m).join() === (first === 'hls' ? [HLS, DASH] : [DASH, HLS]).join());
      }
      check('a bounded run of ad pieces leaves space for a real playlist',
        typed(JSON.stringify([...Array.from({ length: 20 }, (_, i) => '/ads/seg-' + i + '.mp4'), '/real.m3u8'])) === '/real.m3u8');
      const swap = el('script', {}, '{type:"hls",src:"./film"}');
      const swappingType = run(undefined, { selectors: { script: [swap] } });
      swap.textContent = '{type:"dash",src:"./film"}';
      swappingType.rescan();
      swappingType.rescan();
      check('a change of stream type reports the same slot once more',
        items(swappingType).map(i => i.m).join() === [HLS, DASH].join() && items(swappingType)[1].slot === 1);
      swappingType.doc.baseURI = 'https://blog.test/next/';
      swappingType.rescan();
      check('a new base URL resolves cached relative sources again and replaces the old frame slot',
        items(swappingType).at(-1).u === 'https://blog.test/next/film' && swappingType.sent.at(-1).live.join() === '2');
      check('lazy addresses cannot list obvious segments as videos',
        page({ lazy: ['/show/seg-007.mp4', '/show/part.m4s'].map(url => video({ 'data-lazy-src': url })) }).length === 0);
      check('relative child sources inherit the type without relabelling the watch page',
        typed('{type:"hls",sources:[{src:"./play/1"},{file:"../play/2"}],url:"/watch"}') === '/play/1 hls,/play/2 hls');
      check('a typed caption cannot become a stream',
        typed('{mimeType:"application/dash+xml",src:"/show.dfxp"}') === '');
      const pictures = Array.from({ length: 100 }, () => ({
        ...el('source', { 'data-lazy-src': '/still.jpg' }), parentElement: el('picture'),
      }));
      check('picture elements do not use the lazy player allowance',
        urls(page({ lazy: [...pictures, video({ 'data-src': '/keep.mp4' })] })) === 'https://blog.test/keep.mp4');
      const external = Array.from({ length: 512 }, () => el('script', { src: '/external.js' }));
      check('external scripts do not use the inline script allowance',
        urls(page({ script: [...external, el('script', {}, 'src="/keep.mp4"')] })) === 'https://blog.test/keep.mp4');
      check('a playlist type does not reach a file in a nested object',
        typed('{"type":"hls","qualities":[{"url":"https://cdn.test/720.mp4"}]}') === '/720.mp4'
        && typed('{"qualities":[{"url":"https://cdn.test/720.mp4"}],"type":"hls"}') === '/720.mp4');
      check('a nested poster does not hide the playlist beside it',
        typed('{"poster":{"url":"https://cdn.test/t.jpg"},"type":"hls","src":"https://cdn.test/play/9921"}') === '/play/9921 hls'
        && typed('{"type":"dash","poster":{"url":"https://cdn.test/t.jpg"},"file":"https://cdn.test/play/9921"}') === '/play/9921 dash');
      check('the page address of a typed entry is not its playlist',
        typed('{"title":"Ep","url":"/watch/12","type":"hls","src":"https://cdn.test/x.m3u8"}') === '/x.m3u8'
        && typed('{"url":"/watch/12","type":"hls","file":"/play/9"}') === '/play/9 hls');
      check('a playlist type never covers an address with another known ending',
        typed('[{"type":"hls","src":"/a.mp4"},{"type":"hls","src":"/b.jpg"},{"type":"hls","url":"/watch/3.html"},{"type":"hls","src":"/c.vtt?v=1"}]') === '/a.mp4');
      check('braces and quotes inside text do not end an entry',
        typed('{"title":"a } b {","type":"hls","src":"/play/1"}') === '/play/1 hls'
        && typed("{title:\"it's } here\",type:'hls',src:'/play/2'}") === '/play/2 hls'
        && typed(String.raw`{"config":"{\"type\":\"hls\",\"poster\":{\"url\":\"\/t.jpg\"},\"src\":\"\/play\/3\"}"}`) === '/play/3 hls');
      check('keys are read whatever their case', typed('{"Type":"HLS","Url":"/play/4"}') === '/play/4 hls');
      check('a type on the player covers its sources, unless a source says otherwise',
        typed('{"type":"hls","source":{"src":"/play/5"}}') === '/play/5 hls'
        && typed('{"sources":[{"file":"/play/6"},{"file":"/play/7","label":"SD"}],"type":"dash"}') === '/play/6 dash,/play/7 dash'
        && typed('{"type":"hls","url":"/watch/1","sources":[{"src":"/play/8"}]}') === '/play/8 hls'
        && typed('{"type":"hls","sources":[{"src":"/a.mp4"},{"src":"/play/9","type":"video/mp4"},{"src":"/t.jpg"}],"tracks":[{"src":"/subs/1"}]}') === '/a.mp4');
      check('a source that only names who published it leaves the address of the player alone',
        typed('{"type":"hls","url":"/play/1","source":{"name":"cdn1"}}') === '/play/1 hls'
        && typed('{"type":"hls","url":"/play/1","source":{"url":"https://news.test/about"}}') === '/play/1 hls'
        && typed('{"type":"hls","src":"/play/1","source":{"url":"https://news.test/"}}') === '/play/1 hls'
        && typed('{"type":"hls","url":"/play/1","source":{"src":"cdn1"}}') === '/play/1 hls');
      check('a brace in a comment does not end an entry',
        typed('{type:"hls", // the player } here\n src:"/play/1"}') === '/play/1 hls'
        && typed('{type:"hls", /* } */ src:"/play/2"}') === '/play/2 hls'
        && typed('x=["a // b"];y={img:"//cdn.test/i",type:"hls",src:"//cdn.test/play/3"}') === '/play/3 hls');
      check('a playlist served as text keeps its type', typed('{"type":"hls","src":"/play/9.txt"}') === '/play/9.txt hls');
      const slashes = Array.from({ length: 10 }, () => el('script', {}, '\\'.repeat(20000))), began = Date.now();
      page({ script: slashes });
      check('a long run of backslashes costs no more than other text', Date.now() - began < 300);
      check('an ordinary address carries no type', inScript('u="/a.m3u8"')[0].m === undefined);

      const state = 'x '.repeat(200000);
      check('a typed source with parameters is found deep in the same long script',
        typed(state + '{"mimeType":"application/dash+xml; charset=utf-8","src":"./play/16"}') === '/play/16 dash');
      check('an address deep in a long page state is found', urls(inScript(state + '{"u":"https://cdn.test/deep.m3u8"}' + state)) === 'https://cdn.test/deep.m3u8');
      const signed = 'https://cdn.test/' + 'p'.repeat(700) + '/s.mp4?k=' + 'q'.repeat(1200);
      check('a long signed address survives in a long script', urls(inScript(state + '"' + signed + '"' + state)) === signed);
      check('looking through long scripts stops at two million characters',
        page({ script: [el('script', {}, 'x '.repeat(1000000)), el('script', {}, state + '"/late.mp4"')] }).length === 0);
      const long = Array.from({ length: 11 }, (_, i) => el('script', {}, state.slice(0, 30000) + '"/v' + i + '.mp4"'));
      check('a long script spends the text budget only on what surrounds an address', page({ script: long }).length === 11);
      check('a type with an escaped slash is found deep in a long script',
        typed(state + String.raw`{"type":"application\u002Fvnd.apple.mpegurl","src":"\u002Fplay\u002F8"}`) === '/play/8 hls');
      const wide = Array.from({ length: 40 }, () => '{"type":"application/json","v":"' + 'y'.repeat(1500) + '"}').join();
      check('other types do not use up the text kept from a long script', urls(inScript(wide + state + '{"type":"hls","src":"https://cdn.test/play/7"}')) === 'https://cdn.test/play/7');
      const editing = el('script', {}, state + '"/one.mp4"');
      const edited = run('maglevFrameScan', { selectors: { script: [editing] } });
      editing.textContent = state + '"/two.mp4"';
      edited.rescan();
      check('an edited long script withdraws its old address', urls(items(edited)).endsWith('/two.mp4') && edited.sent.at(-1).live.length === 1);

      const settings = '[data-setup],[data-config],[data-player],[data-stream],[data-sources],[data-video],[data-video-url],[data-video-src],[data-file],[data-hls],[data-dash],[data-mp4]';
      const holder = (tag, attrs, over = {}) => ({ ...el(tag, attrs), offsetWidth: 300, offsetHeight: 200, closest: () => null, ...over });
      const set = list => page({ [settings]: list });
      check('DASH data attributes resolve relative to the player frame',
        set([holder('div', { 'data-dash': './stream/7' })])[0]?.m === DASH);
      const signedLive = 'https://cdn.test/play?id=7&sig=a%2Fb+Z&id=8';
      const opaque = set([holder('div', { 'data-hls': signedLive }), holder('div', { 'data-hls': 'true' }),
        holder('div', { 'data-hls': '/ads/play' }), holder('div', { 'data-hls': '/stream/segment-24' })]);
      check('an explicit HLS setting can name an opaque stream without guessing from an id or a piece',
        urls(opaque) === signedLive && opaque[0].m === HLS);
      check('player settings in data attributes are read',
        urls(set([holder('video', { 'data-setup': '{"sources":[{"src":"https://cdn.test/vjs.m3u8","type":"application/x-mpegURL"}]}' })])) === 'https://cdn.test/vjs.m3u8'
        && urls(set([holder('div', { 'data-video-url': ' https://cdn.test/plain.mp4 ' })])) === 'https://cdn.test/plain.mp4');
      check('a setting that is an id or a bare filename adds nothing', set([holder('div', { 'data-video': 'dQw4w9WgXcQ', 'data-file': 'clip.mp4' })]).length === 0);
      check('a preview on a link, a blocked element and a hidden ad add nothing', set([
        holder('div', { 'data-mp4': '/thumb.mp4' }, { closest: s => (s.includes('a[href]') ? {} : null) }),
        holder('div', { 'data-mp4': '/blocked.mp4', 'data-maglev-hid': '1' }),
        holder('div', { 'data-mp4': '/promo.mp4', class: 'ad' }, { offsetWidth: 0 }),
      ]).length === 0);
      check('at most sixty elements are read for settings', set(Array.from({ length: 90 }, (_, i) => holder('div', { 'data-hls': '/h' + i + '.m3u8' }))).length === 60);
      const links = (...hrefs) => ({ querySelector: s => (s.startsWith('a[href]') && hrefs.find(href => !/^(?:#|javascript:)/.test(href)) ? {} : null), querySelectorAll: s => (s.startsWith('a[href]') ? hrefs.map(href => el('a', { href })) : []) });
      const card = href => links(...(href ? ['/watch/1'] : []));
      const vjs = setup => holder('video', { id: 'my-video', class: 'video-js', controls: '', preload: 'auto', width: '640', height: '264', poster: 'MY_VIDEO_POSTER.jpg', 'data-setup': setup },
        links('https://videojs.com/html5-video-support/'));
      check('the standard Video.js embed keeps its settings whatever its fallback text links to',
        urls(set([vjs('{"sources":[{"src":"https://cdn.test/play/5","type":"application/x-mpegURL"}]}')])) === 'https://cdn.test/play/5'
        && urls(set([holder('video', { 'data-hls': '/own.m3u8' }, links('/watch/1'))])) === 'https://blog.test/own.m3u8');
      check('a player with a link to another site, to its own page or to a part of it is still a player',
        urls(set([holder('div', { 'data-config': '{"file":"/a.m3u8"}' }, links('https://help.example/player', '#help', 'javascript:void(0)', '/post', '/post#more', 'mailto:a@blog.test'))])) === 'https://blog.test/a.m3u8');
      check('a card that links to the same site by its full address is a preview',
        set([holder('div', { 'data-video': '/p.mp4' }, links('https://www.blog.test/watch/2'))]).length === 0);
      check('preview clips on cards that hold a link add nothing',
        set(Array.from({ length: 80 }, (_, i) => holder('div', { 'data-video': '/preview' + i + '.mp4' }, card(true)))).length === 0
        && set([holder('div', { 'data-video': '/main.mp4' }, card(false))]).length === 1);
      const setup = '{"src":"/play/1","type":"hls"}';
      const both = holder('video', { 'data-video-src': '/play/1', 'data-setup': setup });
      const enriched = run('maglevFrameScan', { selectors: { lazy: [both], [settings]: [both, holder('div', { 'data-config': setup })] } });
      const sentAs = () => items(enriched).map(i => i.m || 'video').join();
      check('a playlist type found after the plain address reaches the same row, once',
        sentAs() === 'video,' + HLS && new Set(items(enriched).map(i => i.slot)).size === 1);
      enriched.rescan();
      check('a rescan does not send that row again', sentAs() === 'video,' + HLS);
      enriched.bind('next');
      enriched.bind('rescan:next');
      check('a reset sends the plain row and its type again', sentAs().endsWith(',video,' + HLS + ',video,' + HLS));

      const spent = page({ script: Array.from({ length: 10 }, () => el('script', {}, 'x'.repeat(20000))), [settings]: [holder('div', { 'data-hls': '/h.m3u8' })] });
      check('settings share the text budget of the page', spent.length === 0);

      const frames = list => page({ 'iframe[src],embed[src]': list.map(src => ({ ...el('iframe', { src, title: 'Clip' }), offsetWidth: 300, offsetHeight: 200 })) });
      const dm = 'https://www.dailymotion.com/video/x8abcde';
      for (const src of ['https://www.dailymotion.com/embed/video/x8abcde?autoplay=1', 'https://geo.dailymotion.com/player/xk1.html?mute=1&video=x8abcde', '//geo.dailymotion.com/player.html?video=x8abcde']) {
        const rows = frames([src]);
        check('a Dailymotion player becomes its video page: ' + src, urls(rows) === dm && rows[0].nm === 'Clip' && rows[0].embed.includes('dailymotion.com/'));
      }
      check('a Dailymotion playlist or another site is not one video',
        frames(['https://geo.dailymotion.com/player.html?playlist=x5abc', 'https://www.dailymotion.com/embed/playlist/x5', 'https://x.test/embed/video/x8']).length === 0);
      const lazyFrames = 'iframe[data-src],iframe[data-lazy-src],div[data-src]';
      const waiting = page({ [lazyFrames]: [
        holder('div', { 'data-src': 'https://www.youtube.com/embed/ccccccccccc', title: 'Later' }, { offsetHeight: 0 }),
        holder('iframe', { src: 'about:blank', 'data-lazy-src': 'https://www.youtube-nocookie.com/embed/ddddddddddd' }),
        holder('iframe', { 'data-src': 'https://www.youtube.com/embed/eeeeeeeeeee', 'data-maglev-hid': '1' }),
        holder('div', { 'data-src': '/photo.jpg' }),
      ] });
      check('an embed that waits for a tap or a scroll is listed with its own address for the blocker',
        urls(waiting) === 'https://www.youtube.com/watch?v=ccccccccccc,https://www.youtube.com/watch?v=ddddddddddd'
        && waiting[0].nm === 'Later' && waiting[0].embed === 'https://www.youtube.com/embed/ccccccccccc');
    }

    const many = run('maglevFrameScan', { selectors: { 'video,audio': Array.from({ length: 150 }, (_, i) => video({ src: `https://cdn.test/v${i}.mp4` })) } });
    check('one frame reports at most its cap', items(many).length === 100);
    check('only the final batch reconciles all slots',
      many.sent.length === 2 && many.sent[0].live === undefined && many.sent[1].live?.length === 100);
    many.bind('spaB');
    const retry = many.sent.filter(m => m.n === 'spaB').flatMap(m => m.items);
    check('a new tracker gets both live batches at the frame limit',
      retry.length === 100 && retry[0].u.endsWith('/v0.mp4') && retry[50].u.endsWith('/v50.mp4') && retry[99].u.endsWith('/v99.mp4'));
    many.bind('rescan:spaB');
    check('a frame reset restores known media without extending the lifetime allowance',
      items(many).length === 300 && new Set(items(many).map(i => i.u)).size === 100);
    const twice = run('maglevFrameScan', { selectors: { 'video,audio': [video({ src: 'https://cdn.test/same.mp4' }), video({ src: 'https://cdn.test/same.mp4' })] } });
    check('the same address from one frame is sent once', items(twice).length === 1);
    const quiet = run('maglevFrameScan', {
      images: [el('img', { src: 'https://cdn.test/big.png', naturalWidth: 300, naturalHeight: 300 })],
      selectors: { 'a[href]': [el('a', { href: 'https://cdn.test/file.mp4' })] },
    });
    check('a frame declares media only, never its images or file links', items(quiet).length === 0);

    {
      // An open web component keeps its player out of the document's own searches.
      const component = (selectors, { attrs = {}, inside = [], link = null } = {}) => {
        const host = { ...el('film-player', attrs), closest: (s) => (s.includes('a[href]') && link ? link : null) };
        host.shadowRoot = { nodeType: 11, host, querySelectorAll: (s) => (s === '*' ? inside : query(selectors, s)) };
        return host;
      };
      const urls = (r) => items(r).map((i) => i.u).join();
      const clip = (src) => ({ 'video,audio': [video({ src, preload: 'none' })] });
      const shadow = component(clip('https://cdn.test/media/Zt4mWq81'));
      const open = run('maglevFrameScan', { elements: [el('p'), shadow] });
      check('a player in an open component is found before play', urls(open) === 'https://cdn.test/media/Zt4mWq81', urls(open));
      check('the component is watched for a later source, once', open.watched.filter((n) => n === shadow.shadowRoot).length === 1 && (open.rescan(), open.watched.filter((n) => n === shadow.shadowRoot).length === 1));
      const nested = run('maglevFrameScan', { elements: [component({}, { inside: [component({ lazy: [video({ 'data-src': '/deep.mp4' })] })] })] });
      check('a component inside a component counts too', urls(nested) === 'https://blog.test/deep.mp4', urls(nested));
      const state = el('script', { type: 'application/json' }, '{"src":"/initial","type":"hls"}');
      const nestedState = run('maglevFrameScan', { elements: [component({}, { inside: [component({ script: [state] })] })] });
      state.textContent = '{"src":"/changed","type":"dash"}';
      nestedState.rescan();
      check('a nested component updates its typed player script and withdraws the previous slot',
        urls(nestedState) === 'https://blog.test/initial,https://blog.test/changed' &&
        nestedState.sent.at(-1).live.join() === '2');
      const deferredEmbed = component({ 'iframe[data-src],iframe[data-lazy-src],div[data-src]': [
        el('iframe', { 'data-lazy-src': 'https://player.vimeo.com/video/123' }),
      ] });
      check('a deferred frame inside a component identifies its own player page',
        urls(run('maglevFrameScan', { elements: [deferredEmbed] })) === 'https://vimeo.com/123');
      const lite = run('maglevFrameScan', { elements: [component({ 'iframe[src],embed[src]': [{ ...el('iframe', { src: 'https://www.youtube.com/embed/abcdefghijk' }), offsetWidth: 400, offsetHeight: 300 }] })] });
      check('so does a known embed in a component', urls(lite) === 'https://www.youtube.com/watch?v=abcdefghijk', urls(lite));
      const quiet = run('maglevFrameScan', { elements: [component(clip('/blocked.mp4'), { attrs: { 'data-maglev-hid': '' } }), component(clip('/card.mp4'), { link: {} }),
        { ...el('x-odd'), shadowRoot: { nodeType: 1 } }, { ...el('x-bad'), get shadowRoot() { throw new Error('no'); } }] });
      check('a blocked component, a card that links elsewhere and a fake one add nothing', items(quiet).length === 0);
      const inner = { ...video({ src: '/preview.mp4' }), closest: (s) => (s.includes('a[href]') ? {} : null) };
      check('a clip inside a link of a component is a preview', items(run('maglevFrameScan', { elements: [component({ 'video,audio': [inner] })] })).length === 0);
      const many = run('maglevFrameScan', { elements: Array.from({ length: 60 }, (_, i) => component(clip('/c' + i + '.mp4'))) });
      check('twenty components are read at most', items(many).length === 20, items(many).length);
      const far = run('maglevFrameScan', { elements: [...Array.from({ length: 4000 }, () => el('p')), component(clip('/far.mp4'))] });
      check('a very long page is searched up to a limit', items(far).length === 0);
    }
    {
      // Some pages keep the address of their stream in base64 until play.
      const b64 = (s) => Buffer.from(s).toString('base64');
      const from = (text) => items(run('maglevFrameScan', { selectors: { script: [el('script', {}, text)] } })).map((i) => i.u).join();
      const stream = 'https://cdn.test/v/cmaf/master.m3u8?token=a%2Fb~c&e=1';
      check('a base64 address in a script is found before play', from('window.enc = "' + b64(stream) + '"') === stream, from('window.enc = "' + b64(stream) + '"'));
      check('with no padding, with escaped slashes and in the form links use', [b64(stream).replace(/=+$/, ''), b64(stream).replace(/\//g, '\\/'), b64(stream).replace(/\+/g, '-').replace(/\//g, '_')].every((t) => from('x("' + t + '")') === stream));
      check('an http address counts too', from("a='" + b64('http://cdn.test/a.mp4') + "'") === 'http://cdn.test/a.mp4');
      check('a page, a picture, broken text and an address with quotes stay out', from([b64('https://cdn.test/watch/77'), b64('https://cdn.test/a.jpg'), 'aHR0cHM6Ly9' + '%%%', b64('https://cdn.test/"onx".mp4'), b64('https://cdn.test/{id}.mp4')].map((t) => 'p("' + t + '");').join('')) === '');
      check('part of another address is not an address: a picture service names its picture that way', from(['https://img.test/rs:fill:300/' + b64('https://cdn.test/other-film.mp4') + '.jpg', 'https://img.test/x/' + b64('https://cdn.test/b.mp4')].map((t) => 'p("' + t + '");').join('')) === '');
      check('quoted, given to a key or in brackets it is one', ['e="' + b64(stream) + '"', "e='" + b64(stream) + "'", 'e=`' + b64(stream) + '`', 'e(' + b64(stream) + ')', 'e: ' + b64(stream) + '\n', '{\\"e\\":\\"' + b64(stream) + '\\"}'].every((t) => from(t) === stream));
      check('found deep in a long script', from('/*' + 'lorem ipsum '.repeat(9000) + '*/ q("' + b64(stream) + '");' + 'dolor sit '.repeat(9000)) === stream);
      const flood = from(Array.from({ length: 200 }, (_, i) => '"' + b64('https://cdn.test/f' + i + '.mp4') + '"').join(','));
      check('ten a script at most', flood.split(',').length === 10, flood.split(',').length);
    }
    const plain = run('maglevFrameScan', { selectors: { 'video,audio': [video({ src: '/movie.mp4', preload: 'none' })] } });
    check('basic discovery needs no playback or quality lookup', items(plain)[0]?.u === 'https://blog.test/movie.mp4');
    const duplicate = run('maglevFrameScan', { selectors: {
      'video,audio': [video({ src: '/movie.mp4' })],
      'meta[name="twitter:player:stream"]': [el('meta', { content: '/movie.mp4' })],
    } });
    check('meta and media reports share the same frame allowance', items(duplicate).length === 1);
    const large = run('maglevFrameScan', { selectors: { script: [el('script', { type: 'application/ld+json' },
      JSON.stringify({ '@type': 'VideoObject', description: 'x'.repeat(21000), contentUrl: '/ld.mp4' }))] } });
    check('JSON-LD within the document budget stays parseable', items(large)[0]?.u === 'https://blog.test/ld.mp4');
    const invalid = run('maglevFrameScan', { selectors: { 'video,audio': [video({ src: '/'+ 'x'.repeat(2050) }), video({ src: '/ok.mp4' })] } });
    check('oversize URLs never consume the frame cap', items(invalid).length === 1 && items(invalid)[0].u.endsWith('/ok.mp4'));
    {
      // The main-frame wrapper around the same sources: it still reports through the nonce bridge.
      const mainTpl = /private fun mainScript\(nonce: String\): String = """([\s\S]*?)"""/.exec(scanKt)?.[1] ?? '';
      const mainSources = unescape(sourcesTpl)
        .replace(/\$max/g, '500')
        .replace('$post', 'function post(o){ try { o.n = N; B.report(JSON.stringify(o)); } catch (e) {} }')
        .replace('$scanExtra', () => /sources\(max = 500, scanExtra = "([^"]*)"/.exec(scanKt)[1])
        .replace('$after', '    var blob = blobSeen && !blobSent;\n    if (blob) blobSent = true;\n    if (list.length || blob) post({ items: list, blob: blob });')
        .replace(/\$frame/g, 'false');
      const mainJs = unescape(mainTpl).replace(/\$nonce/g, 'n1').replace(/^\$\{sources\(max = 500.*\)\}$/m, () => mainSources);
      checkPlayers('main', mainJs, false);
      {
        // A wiki's page about a file has an address that ends like the file.
        const wiki = (links, { at = 'https://wiki.test/wiki/File:A_film.webm', made = 'MediaWiki 1.44.2' } = {}) => {
          const told = [];
          let asked = 0;
          const own = { MaglevScan: { report: (m) => told.push(JSON.parse(m)) }, addEventListener() {} };
          const dom = {
            URL: at, baseURI: at, documentElement: null, images: [], addEventListener() {},
            querySelector: (s) => (s === 'meta[name="generator"]' && ++asked && made ? el('meta', { content: made }) : null),
            querySelectorAll: (s) => (s === 'a[href]' ? links.map((a) => el('a', typeof a === 'string' ? { href: a } : a)) : []),
          };
          new Function('window', 'document', 'navigator', 'MutationObserver', 'setTimeout', require('./lib/capture-page').pageScript())(own, dom, {}, class { observe() {} }, () => 0);
          return { urls: told.flatMap((m) => m.items).map((i) => i.u.replace('https://wiki.test', '')).join(), page: told.filter((m) => m.wikiPage).length, asked };
        };
        const pages = ['/wiki/File:A_film.webm', '/wiki/File:A_film.webm#filehistory', '/wiki/TimedText:A_film.webm.de.srt', '/wiki/Datei%3AHeft.pdf',
          '/wiki/Talk:Notes.pdf', 'https://other.test/wiki/File:B.webm', { href: 'https://wiki.test/wiki/File:C.webm', class: 'external text' }];
        check('a wiki page about a file is no file', wiki(pages).urls === '', wiki(pages).urls);
        check('the page a wiki gives a file says what it is, once', wiki(pages).page === 1 && wiki([], { at: 'https://wiki.test/wiki/A_film' }).page === 0);
        const files = ['https://files.test/c/c0/A_film.webm', '/images/a/a1/Heft.pdf', '/wiki/Special:FilePath/A_film.webm', '/wiki/Spezial:Dateipfad/Datei:A_film.webm'];
        check('the files themselves stay, also through a special page', wiki(files).urls.split(',').length === files.length, wiki(files).urls);
        const named = [{ href: '/wiki/File:D.webm', download: '' }, { href: '/reports/Plan:2024.pdf', class: 'external' }, 'https://other.test/reports/Plan:2024.pdf'];
        check('a download link and a file elsewhere with a colon in its name stay', wiki(named).urls.split(',').length === 3, wiki(named).urls);
        const root = wiki(['/File:E.webm', 'https://files.test/Plan:2024.pdf'], { at: 'https://wiki.test/Main_Page' });
        check('a wiki at the top of its site says nothing about the top of another', root.urls === 'https://files.test/Plan:2024.pdf', root.urls);
        const logs = wiki(Array.from({ length: 400 }, (_, i) => '/logs/10:' + i + '.csv'), { at: 'https://wiki.test/logs/', made: '' });
        check('a long list of names with colons asks once what made the page', logs.urls.split(',').length === 400 && logs.asked <= 1, logs.asked);
        check('a colon means nothing on a page that is no wiki', wiki(pages.slice(0, 1), { made: 'Other 2.0' }).urls !== '' && wiki(pages.slice(0, 1), { made: '' }).page === 0);
      }
      const reports = [];
      const win = { MaglevScan: { report: (m) => reports.push(JSON.parse(m)) }, addEventListener() {} };
      const doc = {
        baseURI: 'https://site.test/a', documentElement: null, images: [], addEventListener() {},
        querySelectorAll: (s) => (s === 'video,audio' ? [video({ src: 'https://cdn.test/main.mp4' })] : []),
      };
      new Function('window', 'document', 'MutationObserver', 'setTimeout', mainJs)(win, doc, class { observe() {} }, () => 0);
      {
        // Asking which protection the phone has is no protected playback: many players ask before they load anything.
        const page = (videos = []) => {
          const told = [], heard = {}, nav = { requestMediaKeySystemAccess: () => 'answer' };
          const own = { MaglevScan: { report: (m) => told.push(JSON.parse(m)) }, addEventListener() {} };
          const at = { ...doc, addEventListener: (k, cb) => { heard[k] = cb; }, querySelectorAll: (s) => (s === 'video,audio' ? videos : []) };
          new Function('window', 'document', 'navigator', 'MutationObserver', 'setTimeout', mainJs)(own, at, nav, class { observe() {} }, () => 0);
          return { told, nav, heard };
        };
        const asks = page();
        check('a capability query reports no locked player', asks.nav.requestMediaKeySystemAccess('com.widevine.alpha', []) === 'answer' &&
          asks.told.length === 1 && asks.told[0].eme === true && !asks.told[0].locked, JSON.stringify(asks.told));
        asks.heard.encrypted({});
        asks.heard.encrypted({});
        check('protected playback after that is told once', asks.told.length === 2 && asks.told[1].locked === true && asks.told[1].eme === true, JSON.stringify(asks.told));
        const keyed = page([{ ...video({ src: 'https://cdn.test/k.mp4' }), mediaKeys: {} }]);
        check('so is a player that holds keys', keyed.told.filter((m) => m.locked && m.eme).length === 1, JSON.stringify(keyed.told));
      }
      check('the main-frame scan reports through its nonce bridge', reports.length === 1 && reports[0].n === 'n1' && reports[0].items[0].u === 'https://cdn.test/main.mp4');
      // Without isolated injection the parent can rediscover only its own media.
      const root = 'http://127.0.0.1:8080/';
      doc.baseURI = root;
      const parent = {
        'iframe[src],embed[src]': [el('iframe', { src: 'player.html' })],
        'a[href]': [el('a', { href: 'media.pho' })],
        'video,audio': [video({ src: 'media.pho' })],
      };
      doc.querySelectorAll = s => parent[s] ?? [];
      reports.length = 0;
      win.__maglevScanNow(true);
      check('the parent alone rescans the direct video without loading the iframe playlist',
        items({ sent: reports }).map(i => i.u).join() === root + 'media.pho');
      const child = frameWith(root + 'master.m3u8');
      child.sent.length = 0;
      child.bind('rescan:docA');
      check('an isolated player can independently redeclare the same playlist',
        items(child).map(i => i.u).join() === root + 'master.m3u8');
      doc.baseURI = 'https://site.test/a';
      const only = el('script', { type: 'application/ld+json' }, '{"@type":"VideoObject","contentUrl":"/declared.mp4"}');
      doc.querySelectorAll = s => s === 'script:not([src])' ? [only] : [];
      win.__maglevScanNow(false);
      check('a JSON-LD only page lists the video without a media element', reports.at(-1).items[0].u === 'https://site.test/declared.mp4');
      reports.length = 0;
      doc.images = Array.from({ length: 500 }, (_, i) => el('img', { src: '/pic'+i+'.jpg', naturalWidth: 500, naturalHeight: 500 }));
      win.__maglevScanNow(true);
      check('a large gallery cannot crowd out a declared video on rescan', items({ sent: reports }).some(i => i.u.endsWith('/declared.mp4')));
      check('reports stay within the native limits', reports.every(r => r.items.length <= 300 && JSON.stringify(r).length <= 256 * 1024));

    }

    check('the frame scan is registered in every frame: isolated world only',
      /installFrameScan\(w\)/.test(viewKt)
        && /addJavaScriptOnEvent\(w, FrameScan\.SCRIPT, WebViewCompat\.INJECTION_EVENT_DOCUMENT_START, rules, world\)/.test(viewKt)
        && /addWebMessageListener\(w, FrameScan\.WORLD_OBJECT, rules, world\)/.test(viewKt)
        && !/FrameScan\.PAGE_OBJECT/.test(viewKt)
        && !/FrameScan\.PAGE_SCRIPT/.test(viewKt));
    check('private frame declarations require a matching live profile and stay provisional',
      /session == profileName && session == privateSession && DownloadCookies.sessionOpen\(session\)/.test(viewKt) &&
      /if \(privateMode\) item.copy\(provisional = true\)/.test(viewKt) &&
      /if \(destroyed \|\| pageForgotten \|\| !frameSessionAllowed\(\)/.test(viewKt));
    check('frame reports reject blocked origins and blocked embeds',
      /privateMode/.test(viewKt.split('private fun onFrameScanMessage')[1]?.split('private fun onSniffMessage')[0] ?? '') &&
      /FilterStore.check\(referer, curUrl, "subdocument"/.test(viewKt) && /e.embedUrl/.test(viewKt));
    {
      const body = (name) => new RegExp('\\n( +)private fun ' + name + '\\([\\s\\S]*?\\n\\1\\}\\n').exec(viewKt)?.[0] ?? '';
      check('only a locked player triggers the protection warning',
        /if \(report\.locked\) \{\s+lockedSeen = true\s+takeBack\(scripted\.keys\.toSet\(\)\)\s+onPageNote\(mapOf\("note" to "drm"\)\)\s+\}/.test(body('onScanReport')));
      check('a protected page and a request that sent something list no file', /if \(lockedSeen\) return/.test(body('onWholeFile')) && /if \(!seen\.byGet/.test(body('onWholeFile')) && /if \(report\.locked\) \{\s+lockedSeen = true\s+takeBack\(scripted\.keys\.toSet\(\)\)/.test(viewKt) && (viewKt.match(/lockedSeen = true/g) ?? []).length === 1);
      const branches = [...(scanKt.split('fun parse(data: String?, documentId: String)')[1]?.split('private fun addresses')[0] ?? '').matchAll(/^ +((?:"\w", )*"\w") -> /gm)].flatMap((m) => m[1].match(/\w/g));
      const letters = [...new Set([...scanKt.matchAll(/send\(\{ t: ([^,]+),/g)].flatMap((m) => m[1].match(/'\w'/g)).map((l) => l[1]))];
      check('every message of a frame has a letter of its own that the app reads', letters.length >= 7 && new Set(branches).size === branches.length && letters.every((l) => branches.includes(l)), letters.join() + ' read as ' + branches.join());
      check('a piece found later takes back what was only guessed', /if \(m\.piece\) \{\s+dropFiles\(reply, m\.locked\)/.test(viewKt) && /scripted\[item\.id\] = ScriptedFile\(reply, seen\.whole\)/.test(body('onWholeFile')) && /filterValues \{ it\.frame === reply && \(locked \|\| !it\.whole\) \}/.test(body('dropFiles')));
      check('the note that a player can\'t be saved is held back by a file, not lost with it', /if \(!blobOwed \|\| streamFound \|\| scripted\.isNotEmpty\(\) \|\| !carried\.isEmpty\(\)\) return\s+blobOwed = false\s+onPageNote\(mapOf\("note" to "blob"\)\)/.test(body('noteBlob')) &&
        /takeBack\([^\n]*\)\s+noteBlob\(\)/.test(body('dropFiles')) && /blobOwed = true\s+noteBlob\(\)[\s\S]*?BLOB_NOTE_WAIT_MS\)/.test(body('oweBlobNote')) && /oweBlobNote\(nonce\)/.test(body('onSniffMessage')) && (viewKt.match(/blobOwed = false/g) ?? []).length === 3);
      check('a player on the page itself waits the same way, so the note never shows beside its file or playlist',
        /if \(report\.blob\) oweBlobNote\(page\)/.test(body('onScanReport')) && (viewKt.match(/"note" to "blob"/g) ?? []).length === 1);
      check('a file taken back that stays listed still holds the note back', /if \(tracker\.takeBack\(ids\)\) scheduleFlush\(\)[\s\S]*?scripted\.keys\.removeAll \{ it in ids && it !in tracker \}/.test(body('takeBack')) && !/scripted\.keys\.removeAll\(/.test(viewKt));
      check('a playlist the page had to send something for is no row, by address or by type', /if \(c\.stream == "hls" && !guessed\) hlsSeen = true[\s\S]*?if \(c\.stream != null && !method\.equals\("GET", ignoreCase = true\)\) return[\s\S]*?addStream\(item\)/.test(body('noteNetwork')) && /if \(url in posted && seen\?\.byGet != true\) return[\s\S]*?addStream\(item\)/.test(body('onSniffMessage')));
      check('and the script\'s own look at it is refused before it is sent', /if \(repeatsPost\(url, request\.requestHeaders\)\) return refusedLook\(\)\s+if \(accepted\) posted\.note/.test(viewKt) && /INSPECTION_ACCEPT \} &&\s+url in posted && recentHeaders\.get\(url\)\?\.byGet != true/.test(viewKt));
      check('a sign-in tab gets no script in the page, and every other tab gets it before its first page', /if \(!PageAnswers\.ON \|\| !sniffInWorld \|\| answersIn \|\| !\(mediaInspection \|\| privateMode\)\) return/.test(body('installPageAnswers')) && /fun applyProps\(\) \{[^}]*\}[^}]*installPageAnswers\(webView\)\s+requestThumbnail\(\)\s+val u = pendingUrl/.test(viewKt));
      check('the app keeps which requests were a GET', /byGet = method == "GET"\)/.test(body('noteNetwork')) && /noteNetwork\(url, request\.requestHeaders, mainFrame = request\.isForMainFrame, method = request\.method\)/.test(viewKt));
      check('mixed pages require whole-file evidence beyond a playlist',
        /if \(streamFound && \(!seen\.whole \|\| size == 0L \|\| !StreamPieces\.independent\(url\)\)\) return/.test(body('onWholeFile')) &&
        /classifyLoaded\(url, media, streamFound, seen\.whole && seen\.byGet\)/.test(body('onMediaLoaded')));
      check('a whole file needs a request of this page', /return\s+val seen = recentHeaders\.get\(url\) \?: return\s+if \(!seen\.byGet \|\| \(size == 0L && !seen\.whole && !complete\)\) return/.test(body('onWholeFile')));
    }
    check('a frame\'s items carry that frame\'s origin as Referer',
      /val referer = origin\?\.toString\(\)/.test(viewKt) && /PageScan\.toItem\(e, curUrl, curTitle, referer\)/.test(viewKt));
  }

  {
    const tray = ['FoundTray.tsx', 'FoundRows.tsx', 'FoundRow.tsx', 'FoundChips.tsx', 'FoundFilterSheet.tsx', 'useFoundList.ts'].map((n) => read('components/browser/' + n)).join('\n');
    const br = read('app/browser.tsx');
    check('tray has a Clear action wired to the screen', /onClear/.test(tray) && /onClear=\{/.test(br));
    check('tray has a per-item remove wired to the screen', /onRemove/.test(tray) && /onRemove=\{/.test(br));
    check('remove button has a 44px target', /hitSlop/.test(tray) && /44|touch\.min/.test(tray));
    check('Clear label comes from copy', /foundTray\./.test(tray) && /foundTray/.test(read('constants/copy.ts')));
    const rowSrc = read('components/browser/FoundRow.tsx');
    const rowsSrc = read('components/browser/FoundRows.tsx');
    check('the tint of a new row reaches past its icon tile on both sides, and the list leaves room for it', /tint: \{ \.\.\.StyleSheet\.absoluteFill, left: -spacing\.sm, right: -spacing\.sm,/.test(rowSrc)
      && /list: \{[^}]*marginHorizontal: -spacing\.sm/.test(rowsSrc) && /inner: \{ paddingHorizontal: spacing\.sm \}/.test(rowsSrc) && /contentContainerStyle=\{styles\.inner\}/.test(rowsSrc));
    const { foundTray: words } = await import('../constants/copy.ts');
    check('Show says how many new files it cleared the filters for', words.shownCleared?.(1) === 'Filters cleared to show the new file.' && words.shownCleared?.(2) === 'Filters cleared to show the new files.');
  }

  console.log('navigation resets the list');
  const onA = [mk('a'), mk('b')];
  const onB = [mk('c', { pageUrl: 'https://site.test/b' })];
  const reloaded = mk('same', { referer: 'https://old.test/', userAgents: ['old'] });
  check('a genuine same-address reload clears old rows and headers',
    f.pruneToPage([reloaded], reloaded.pageUrl, 'A', 'B').length === 0);
  check('progress at the same address retains current rows', f.pruneToPage([reloaded], reloaded.pageUrl, 'B', 'B')[0] === reloaded);
  const current = mk('same', { referer: 'https://new.test/' });
  check('delayed additions and withdrawals cannot touch the replacement document',
    f.mergeFound([current], [reloaded], ['same'], current.pageUrl, 'B', 'A')[0] === current);
  check('the new document can discover the same id', f.mergeFound([], [current], [], current.pageUrl, 'B', 'B')[0] === current);
  check('a new document drops the old page’s files', f.pruneToPage([...onA, ...onB], 'https://site.test/b').map((i) => i.id).join() === 'c');
  check('same document keeps everything', f.pruneToPage(onA, 'https://site.test/a').length === 2);
  check('a hash change is the same document', f.pruneToPage(onA, 'https://site.test/a#part2').length === 2);
  check('a query change is a new document', f.pruneToPage(onA, 'https://site.test/a?p=2').length === 0);
  check('about:blank clears nothing mid-load', f.pruneToPage(onA, 'about:blank').length === 2 && f.pruneToPage(onA, '').length === 2);
  {
    const br = read('app/browser.tsx');
    check('the tray cannot keep a selection or header test panel across visits',
      br.includes('<FoundTray key={page?.documentId ?? activeId}'));
    check('the screen prunes on page change and same-address replacement',
      br.includes('const previousId = d.page?.documentId') && br.includes('if (replaced || e.url !== d.lastUrl)') &&
      br.includes('pruneToPage(d.found, e.url, previousId, e.documentId)'));
    check('Clear survives a #fragment change', f.isNewDocument('https://site.test/a', 'https://site.test/a#t=5') === false);
    check('Clear survives the blank gap during a load', f.isNewDocument('https://site.test/a', 'about:blank') === false && f.isNewDocument('https://site.test/a', '') === false);
    check('another path or query is a new document', f.isNewDocument('https://site.test/a', 'https://site.test/b') && f.isNewDocument('https://site.test/a', 'https://site.test/a?ep=2'));
    check('the screen forgets cleared files only on a new document', /if \(movedDocument\) d\.dismissed = new Set\(\)/.test(br));
  }

  console.log('page titles');
  {
    const direct = mk('pl', { stream: 'hls', ext: 'm3u8', name: 'x.m3u8', url: 'https://mux.test/x/x.m3u8', pageUrl: 'https://mux.test/x/x.m3u8', pageTitle: '' });
    const other = mk('o', { pageUrl: 'https://old.test/ep2', pageTitle: 'Old Episode 2' });
    const filled = f.fillPageTitle([direct, other], 'https://mux.test/x/x.m3u8', 'Mux test stream');
    check('a late title names the files of that page', filled[0].pageTitle === 'Mux test stream');
    const sn = f.mergeFound([], [mk('sn', { stream: 'hls', ext: 'txt', name: 'deeznuts.txt', kind: 'video', url: 'https://cdnx.test/s/deeznuts.txt', pageUrl: 'https://animex.test/watch/1', pageTitle: '', source: 'stream-sniff' })]);
    check('a stream named after the site takes the title when it arrives', sn[0].name === 'animex.test' && f.fillPageTitle(sn, 'https://animex.test/watch/1', 'Dandadan Episode 3 - AnimeX')[0].name === 'Dandadan Episode 3 - AnimeX');
    check('a real playlist name survives a late title', f.fillPageTitle([direct], direct.pageUrl, 'Mux test stream')[0].name === 'x.m3u8');
    check('another page\'s files keep their own title', filled[1].pageTitle === 'Old Episode 2');
    check('a title never replaces a usable one', f.fillPageTitle([other], 'https://old.test/ep2', 'Something else')[0].pageTitle === 'Old Episode 2');
    check('an address-like title is not used', f.fillPageTitle([direct], direct.pageUrl, direct.pageUrl)[0].pageTitle === '');
    const same = [other];
    check('nothing to fill returns the same list', f.fillPageTitle(same, 'https://old.test/ep2', 'x y') === same);
    check('the screen fills titles when a load ends', /fillPageTitle\(/.test(read('app/browser.tsx')));
    const kt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
    check('a playlist opened directly is its own page, with no inherited title', /val pageUrl = if \(mainFrame\) url else curUrl/.test(kt) && /val pageTitle = if \(mainFrame\) "" else curTitle/.test(kt));
    check('the old page\'s title is not used until the new one arrives', /curTitle = if \(titleStale\) "" else liveTitle/.test(kt));
  }

  console.log('rows that look alike');
  {
    const hls = (over) => mk('h', { stream: 'hls', ext: 'm3u8', url: 'https://cdnx.test/uwu/v1.abc', height: null, ...over });
    check('an unknown-quality stream shows its host', f.streamHostLabel(hls({})) === 'cdnx.test');
    check('a stream with a quality does not', f.streamHostLabel(hls({ height: 1080 })) === '');
    check('a file never shows a host', f.streamHostLabel(mk('m', { url: 'https://cdn.test/a.mp4' })) === '');
  }

  console.log('size probe');
  check('timeout is short and set', s.PROBE_TIMEOUT_MS > 0 && s.PROBE_TIMEOUT_MS <= 10000);
  check('concurrency is capped at a small number', s.PROBE_CONCURRENCY >= 1 && s.PROBE_CONCURRENCY <= 4);
  check('probe skips local network hosts', !s.isProbeable('http://192.168.1.4/x.mp4') && !s.isProbeable('http://localhost/x') && !s.isProbeable('http://10.0.0.2/x') && !s.isProbeable('ftp://a.test/x') && s.isProbeable('https://cdn.test/x.mp4'));

  const resp = (status, headers = {}) => ({ ok: status >= 200 && status < 300, status, headers: { get: (k) => headers[k.toLowerCase()] ?? null } });
  {
    const calls = [];
    const fetchImpl = async (url, init) => { calls.push(init.method + (init.headers.Range ? ' ' + init.headers.Range : '')); return resp(200, { 'content-length': '4096' }); };
    check('HEAD content-length', (await s.fetchContentLength('https://cdn.test/a.mp4', {}, fetchImpl)) === 4096 && calls.join() === 'HEAD');
  }
  {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push(init.method);
      return init.method === 'HEAD' ? resp(405) : resp(206, { 'content-range': 'bytes 0-0/9000', 'content-length': '1' });
    };
    check('HEAD fails, ranged GET reads the total from Content-Range', (await s.fetchContentLength('https://cdn.test/a.mp4', {}, fetchImpl)) === 9000 && calls.join() === 'HEAD,GET');
  }
  {
    const fetchImpl = async (url, init) => (init.method === 'HEAD' ? resp(405) : resp(200, { 'content-length': '777' }));
    check('a 200 to a ranged GET means no range support: never the body length of one byte', (await s.fetchContentLength('https://cdn.test/a.mp4', {}, fetchImpl)) === 777);
  }
  {
    const fetchImpl = async () => resp(200, {});
    check('no length anywhere is null, not 0', (await s.fetchContentLength('https://cdn.test/a.mp4', {}, fetchImpl)) === null);
  }
  {
    const fetchImpl = async () => resp(200, { 'content-length': '0' });
    check('zero length is unknown', (await s.fetchContentLength('https://cdn.test/a.mp4', {}, fetchImpl)) === null);
  }
  {
    const fetchImpl = async () => { throw new Error('network'); };
    check('network error is null', (await s.fetchContentLength('https://cdn.test/a.mp4', {}, fetchImpl)) === null);
  }
  {
    const answer = (status, h) => async () => ({ ok: status < 300, status, headers: { get: (k) => h[k.toLowerCase()] ?? null } });
    const wiki = await s.fetchFileInfo('https://commons.test/wiki/File:Clip.webm', {}, answer(200, { 'content-type': 'text/html; charset=UTF-8' }));
    check('a link answered with a web page says so, with no size made up', wiki.page === true && wiki.size === null);
    const sized = await s.fetchFileInfo('https://commons.test/wiki/File:Clip.webm', {}, answer(200, { 'content-type': 'text/html', 'content-length': '15000' }));
    check('a web page answer keeps its real length', sized.page === true && sized.size === 15000);
    const film = await s.fetchFileInfo('https://cdn.test/clip.webm', {}, answer(200, { 'content-type': 'video/webm', 'content-length': '9000' }));
    check('a real file is not a page', film.page === false && film.size === 9000);
    check('page types', s.isPageType('application/xhtml+xml') && !s.isPageType('video/mp4') && !s.isPageType(null));
  }
  {
    const fetchImpl = (url, init) => new Promise((_, reject) => { init.signal.addEventListener('abort', () => reject(new Error('aborted'))); });
    const t0 = Date.now();
    const p = s.createSizeProber({ timeoutMs: 60 });
    const v = await p.run('k', () => s.fetchContentLength('https://cdn.test/slow.mp4', {}, fetchImpl, 60));
    check('a hanging request gives up at the timeout', v === null && Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
  }
  {
    let live = 0, peak = 0;
    const p = s.createSizeProber({ concurrency: 2, timeoutMs: 1000 });
    const task = async () => { live++; peak = Math.max(peak, live); await sleep(15); live--; return 10; };
    await Promise.all(Array.from({ length: 8 }, (_, i) => p.run('u' + i, task)));
    check('never more than the cap in flight', peak === 2, `peak ${peak}`);
  }
  {
    let n = 0;
    const p = s.createSizeProber({ concurrency: 2, timeoutMs: 1000 });
    const task = async () => { n++; return 42; };
    const [a, b] = await Promise.all([p.run('same', task), p.run('same', task)]);
    const c = await p.run('same', task);
    check('one request per URL, shared and cached', n === 1 && a === 42 && b === 42 && c === 42);
    check('cache is readable without a request', p.peek('same') === 42 && p.peek('other') === undefined);
  }
  {
    const p = s.createSizeProber({ concurrency: 2, timeoutMs: 1000 });
    let calls = 0;
    const off = p.subscribe(() => { calls++; });
    const v0 = p.version();
    await Promise.all([p.run('n1', async () => 10), p.run('n2', async () => 20)]);
    await sleep(250);
    check('answers that land together tell the list once', calls === 1 && p.version() === v0 + 1, `${calls} calls`);
    off();
    await p.run('n3', async () => 30);
    await sleep(250);
    check('an unsubscribed list is not told', calls === 1);
  }
  {
    const p = s.createSizeProber({ concurrency: 1, timeoutMs: 1000 });
    await p.run('bad', async () => null);
    let n = 0;
    await p.run('bad', async () => { n++; return null; });
    check('an unknown answer is cached too (no hammering a server that will not say)', n === 0);
  }

  console.log('a server that asks for a break');
  {
    const seen = [];
    const answers = (status, h = {}) => async (url, init) => { seen.push(init.method); return resp(status, h); };
    for (const status of [429, 503]) {
      seen.length = 0;
      const info = await s.fetchFileInfo('https://busy.test/a.mp4', {}, answers(status, { 'retry-after': '30' }));
      check(status + ' to HEAD is not followed by a GET', seen.join() === 'HEAD' && info.size === null && info.page === false && info.restMs === 30_000, seen.join() + ' ' + info.restMs);
    }
    const onGet = await s.fetchFileInfo('https://busy.test/a.mp4', {}, async (url, init) => (init.method === 'HEAD' ? resp(405) : resp(429)));
    check('a 429 to the ranged GET asks for a break too', onGet.size === null && onGet.restMs === s.REST_MS);
    check('other refusals ask for none', (await s.fetchFileInfo('https://busy.test/a.mp4', {}, answers(404, { 'retry-after': '30' }))).restMs === undefined);
    const now = Date.parse('2030-01-01T00:00:00Z');
    const wait = (after) => s.restAfter(resp(429, after === undefined ? {} : { 'retry-after': after }), now);
    check('Retry-After can be a date', wait('Tue, 01 Jan 2030 00:02:00 GMT') === 120_000, wait('Tue, 01 Jan 2030 00:02:00 GMT'));
    check('missing, unreadable, zero or past: the usual break', [undefined, 'soon', '0', '-5', 'Tue, 01 Jan 2019 00:00:00 GMT'].every((v) => wait(v) === s.REST_MS) && s.REST_MS >= 10_000);
    check('a huge one is cut', wait('999999999') === s.REST_MAX_MS && wait('Tue, 01 Jan 2080 00:00:00 GMT') === s.REST_MAX_MS && s.REST_MAX_MS > s.REST_MS && s.REST_MAX_MS <= 3_600_000);

    // The lookups of the Found list, with the real request rules, a clock moved by hand and one busy server.
    const ts = require('typescript');
    const js = ts.transpileModule(read('components/browser/useFoundSize.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
    const asks = [];
    let clock = 0, busy = true, after = '30', refuses = () => busy;
    const net = async (url, init) => { asks.push(init.method + ' ' + url); return url.includes('busy.test') && refuses() ? resp(429, { 'retry-after': after }) : resp(200, { 'content-length': '500' }); };
    let setting = '1080', onSetting;
    const modules = {
      react: {},
      '../../utils/prefs/browser': { getBrowserPrefs: () => ({ streamQuality: setting }), subscribeBrowserPrefs: (run) => { onSetting = run; } },
      '../../utils/videoSites': { isVideoSiteUrl: () => false, isEmbeddedVideoPage: () => false },
      '../../utils/foundSize': { ...s, createHostRests: () => s.createHostRests(() => clock), fetchFileInfo: (url, headers) => s.fetchFileInfo(url, headers, net) },
      './FoundDownload': { downloadHeaders: async () => ({}) },
      './foundFilter': f,
    };
    const lib = {};
    new Function('require', 'exports', js)((name) => modules[name], lib);
    const file = (id, host) => mk(id, { url: 'https://' + host + '/' + id + '.mp4', size: null });
    const [a, b2, other, live] = [file('a', 'busy.test'), file('b', 'busy.test'), file('c', 'cdn.test'), mk('l', { url: 'https://busy.test/l.m3u8', stream: 'hls', ext: 'm3u8', size: null })];
    let wants = 0, probes = 0;
    const look = (i) => lib.lookUpSize(i, 'ua', async () => { probes++; return { ok: true }; }, () => { wants++; return true; });
    {
      const film = mk('film', { url: 'https://cdn.test/film.m3u8', stream: 'hls', ext: 'm3u8', size: null });
      const variant = (id, height, estBytes) => ({ id, height, width: null, bandwidth: height, codecs: null, estBytes, audio: 'muxed' });
      const size = async () => (await lib.lookUpSize(film, 'ua', async () => { probes++; return { ok: true, variants: [variant('a', 1080, 5000), variant('b', 720, 3000)] }; }, () => true)).size;
      const first = await size();
      onSetting();
      const same = await size();
      const before = probes;
      setting = '720';
      onSetting();
      check('a new quality setting drops the size of the old one', first === 5000 && same === 5000 && before === 1 && lib.knownSizeOf(film) === null && (await size()) === 3000, [first, same, before].join());
      probes = 0;
    }
    await look(a);
    check('one refusal stops every lookup at that server', (await look(b2)) === undefined && (await look(live)) === undefined && asks.join() === 'HEAD https://busy.test/a.mp4' && probes === 0, asks.join());
    check('and they do not count as asked', wants === 1, wants);
    check('other servers are still asked', (await look(other))?.size === 500);
    check('nobody waits for those sizes meanwhile', lib.sizeSettled(a) && lib.sizeSettled(b2) && lib.restLeft(b2) === 30_000 && lib.restLeft(other) === 0);
    clock = 30_000;
    busy = false;
    check('after the break the sizes are missing again, the refused one too', !lib.sizeSettled(a) && !lib.sizeSettled(b2) && lib.restLeft(a) === 0);
    check('and are asked for', (await look(a))?.size === 500 && (await look(b2))?.size === 500);
    busy = true;
    await look(file('d', 'busy.test'));
    lib.clearFoundSizes();
    check('the end of private browsing forgets which server that was', lib.restLeft(file('e', 'busy.test')) === 0);

    // A server that answers 429 with Retry-After: 1 every time. The open list waits each break out and asks again.
    asks.length = 0;
    clock = 0;
    after = '1';
    const files = ['g', 'h', 'i', 'j', 'k'].map((id) => file(id, 'busy.test'));
    const rounds = async () => {
      const at = [];
      for (let n = 0; n < 50; n++) {
        const before = asks.length;
        await Promise.all(files.map(look));
        if (asks.length > before) at.push(clock);
        const waits = files.map(lib.restLeft).filter((ms) => ms > 0);
        if (!waits.length) break;
        clock += Math.min(...waits);
      }
      return at;
    };
    const at = await rounds();
    check('a server that always refuses is asked three times, with a longer break each time', at.join() === '0,1000,3000', at.join());
    check('files refused together count as one refusal', asks.length <= 3 * s.PROBE_CONCURRENCY, asks.length);
    check('its sizes are unknown from then on, and nobody waits', files.every((i) => lib.sizeSettled(i) && lib.restLeft(i) === 0) && (await look(files[4]))?.size === null);
    clock += 3_600_000;
    const asked = asks.length;
    const late = file('m', 'busy.test');
    check('also for a file found later', (await look(late))?.size === null && lib.sizeSettled(late) && asks.length === asked);
    lib.forgetUnknownSizes();
    check('Scan again asks afresh', (await rounds()).length === 3 && asks.length > asked);
    lib.forgetUnknownSizes();
    check('but not before the break that server asked for last is over', lib.restLeft(files[0]) === 4000, lib.restLeft(files[0]));
    // One that answers between its refusals is not given up: every round brings sizes.
    clock += 4000;
    let turn = 0;
    refuses = () => ++turn % 2 === 0;
    check('a server that answers now and then is asked until every size is there', (await rounds()).length > 0 && files.every((i) => lib.knownSizeOf(i) === 500), files.map(lib.knownSizeOf).join());
  }

  console.log('stream estimate');
  const v = (o) => ({ id: 'x', height: null, width: null, bandwidth: 0, codecs: null, estBytes: null, audio: 'muxed', ...o });
  check('largest quality estimate, flagged as an estimate', JSON.stringify(s.streamEstimate([v({ height: 480, estBytes: 100 }), v({ height: 1080, estBytes: 900 })])) === JSON.stringify({ bytes: 900, height: 1080 }));
  check('no estimate in the manifest is null', s.streamEstimate([v({ height: 480 })]) === null && s.streamEstimate([]) === null);
  {
    const { pickStreamVariant } = await import('../components/browser/streamChoice.ts');
    const { STREAM_QUALITIES } = await import('../utils/prefs/browser.ts');
    const ladder = [v({ id: 'a', height: 2160, bandwidth: 9, estBytes: 9000 }), v({ id: 'b', height: 720, bandwidth: 3, estBytes: 3000 }), v({ id: 'c', height: 1080, bandwidth: 5, estBytes: 5000 })];
    const blind = [v({ id: 'hi', bandwidth: 9, estBytes: 9000 }), v({ id: 'lo', bandwidth: 2, estBytes: 2000 })];
    check('the row shows the quality the sheet preselects, for every setting', [ladder, blind].every((all) => STREAM_QUALITIES.filter((q) => q !== 'ask').every((q) => {
      const row = s.streamEstimate(all, q), sheet = pickStreamVariant(all, q);
      return row?.bytes === sheet.estBytes && row.height === sheet.height;
    })));
    check('the saved setting counts when none is passed: 1080p by default', s.streamEstimate(ladder)?.height === 1080);
    check('"Ask for quality" preselects none, so the biggest stands for the stream', s.streamEstimate(ladder, 'ask')?.bytes === 9000);
    check('a preselected quality without an estimate never borrows another one', s.streamEstimate([ladder[0], v({ height: 1080 })], '1080') === null);
  }
  {
    const src = read('components/browser/useFoundSize.ts');
    check('streams are probed through the engine, not guessed', /probeStream/.test(src) && /streamEstimate\(/.test(src));
  }

  console.log('default filenames from webpage title');
  const U = 'https://site.test/v/1';
  const title = (t, url = U) => d.usablePageTitle(t, url);
  const found = (a) => d.preferredFoundFileName({ pageUrl: U, ...a });
  const coded = 'QwErTyUioPzXcVbNma3Dc.27.PQAZXCV';
  const player = { itemName: coded, pageTitle: 'Orchard episode 3', video: true, titleFirst: true };
  check('a segmented video identifier can show the page title before the type is known',
    d.isMeaninglessFileName(coded, true) && found(player) === coded
    && f.foundDetail(mk('token', { name: coded, ext: 'pqazxcv', mime: null })) === null);
  check('a confirmed media type supplies the label and extension instead of the last token',
    found({ ...player, mime: 'video/mp4; charset=binary' }) === 'Orchard episode 3.mp4'
    && found({ ...player, mime: 'video/webm' }) === 'Orchard episode 3.webm'
    && f.foundDetail(mk('token', { name: coded, ext: 'pqazxcv' })) === 'MP4');
  check('a native probe may append the confirmed container to the identifier',
    found({ ...player, probeName: coded + '.mp4', mime: 'video/mp4' }) === 'Orchard episode 3.mp4'
    && found({ ...player, probeName: coded + '.WEBM', mime: 'video/webm' }) === 'Orchard episode 3.webm'
    && found({ ...player, probeName: coded + '.mp4', mime: 'video/mp4', titleFirst: false }) === coded + '.mp4'
    && found({ ...player, probeName: coded + '.pdf', mime: 'video/mp4' }) === coded + '.pdf');
  check('keep meaningful names, non-video identifiers, opt-out and unrelated file types',
    !d.isMeaninglessFileName(coded)
    && found({ ...player, mime: 'video/mp4', titleFirst: false }) === coded
    && found({ ...player, mime: 'application/octet-stream' }) === coded
    && found({ ...player, mime: 'video/mp4', probeName: 'Orchard.S02.1080p.webm' }) === 'Orchard.S02.1080p.webm'
    && found({ ...player, mime: 'video/mp4', itemName: 'ConferenceProceedings2026.27.mp4' }) === 'ConferenceProceedings2026.27.mp4'
    && found({ ...player, mime: 'video/mp4', itemName: 'Concert.27.PQAZXCV' }) === 'Concert.27.PQAZXCV');
  const row = await import('../components/browser/foundRowText.ts');
  {
    const a = mk('q1', { stream: 'hls', name: 'Film', url: 'https://cdn.test/manifest?channel=one&token=secret-a' });
    const b = mk('q2', { stream: 'hls', name: 'Film', url: 'https://cdn.test/manifest?channel=two&token=secret-b' });
    const labels = row.streamRowLabels?.([a, b]);
    const unknown = { size: null, estimate: false, height: null, pending: false };
    const first = row.foundRowMeta(a, unknown, false, labels?.get('q1'));
    const second = row.foundRowMeta(b, unknown, false, labels?.get('q2'));
    check('similar streams get distinct safe visible and spoken labels', labels?.get('q1') === '1 / 2' && labels?.get('q2') === '2 / 2' && first.text !== second.text && first.spoken !== second.spoken && !JSON.stringify([first, second]).includes('secret'));
    const zero = row.streamRowLabels?.([{ ...a, height: 0 }, { ...b, height: null }]);
    check('equal rendered quality labels still distinguish zero from missing metadata', zero?.size === 2);
  }
  const named = mk('title', { name: 'videoplayback', pageTitle: 'Orchard: episode 3' });
  check('a row named after its page does not say the page again when the title has filename punctuation',
    row.foundRowName(named, true, (n) => n.replace(':', '_')) === 'Orchard_ episode 3.mp4'
    && !/Orchard|site\.test/.test(row.foundRowMeta(named, { size: null, estimate: false, height: null, pending: false }).text));
  check('mixed case inside a token is not a chapter label',
    found({ ...player, probeName: 'QwErTyzxPzxcVbNma3Dce.27.PQAZXCV', mime: 'video/mp4' }) === 'Orchard episode 3.mp4');
  check('keep descriptive chapter names even with a long uppercase edition label',
    ['Season2FinaleBehindScenes.27.FINALCUT.mp4', 'episode4DirectorCommentary.15.EXTENDED'].every(probeName =>
      found({ ...player, probeName, mime: 'video/mp4' }) === probeName));
  check('a descriptive versioned master keeps its real file name',
    found({ ...player, mime: 'video/mp4', probeName: 'Season2FinaleBehindScenes.27.MASTER' }) === 'Season2FinaleBehindScenes.27.MASTER'
    && found({ ...player, mime: 'video/mp4', probeName: 'ConferenceProceedings2026.27.MASTER' }) === 'ConferenceProceedings2026.27.MASTER'
    && found({ ...player, mime: 'video/mp4', probeName: 'Conference2026Proceedings.27.MASTER' }) === 'Conference2026Proceedings.27.MASTER');
  check('a generic late probe cannot erase an observed video container',
    found({ ...player, mime: d.foundMediaType('Application/Octet-Stream; charset=binary', 'video/webm') }) === 'Orchard episode 3.webm'
    && d.foundMediaType('video/mp4', 'video/webm') === 'video/mp4'
    && found({ ...player, mime: d.foundMediaType('application/octet-stream', null) }) === coded
    && d.foundMediaType('application/pdf', 'video/webm') === 'application/pdf'
    && d.foundMediaType('application/octet-stream', 'text/html') === 'application/octet-stream');
  const media = { itemName: 'media.pho', pageTitle: 'Sample players', mime: 'Video/MP4; charset=binary', titleFirst: true };
  check('a disguised video uses its media type with the page title', found(media) === 'Sample players.mp4');
  check('a disguised video keeps a meaningful stem', found({ ...media, probeName: 'Concert.PHO' }) === 'Concert.mp4');
  check('no title is needed for a recognized video type', found({ ...media, pageTitle: '', mime: 'video/webm' }) === 'media.webm');
  check('leave unknown types, non-video files and existing video names alone',
    found({ ...media, itemName: 'Concert.pho', mime: 'application/octet-stream', video: true }) === 'Concert.pho'
      && found({ ...media, itemName: 'Report.pho', mime: 'application/pdf' }) === 'Report.pho'
      && found({ ...media, itemName: 'Concert.m4v' }) === 'Concert.m4v');
  check(
    'usablePageTitle drops empty and raw WebView URL titles',
    title('') === '' && title(U) === '' && title('http://site.test/v/1') === '' && title('site.test/v/1') === '' && title('about:blank', 'about:blank') === '',
  );
  check(
    'usablePageTitle drops challenge, generic, host and symbol-only titles',
    title('Just a moment...') === '' && title('Attention Required! | Cloudflare') === '' && title('Checking your browser') === ''
      && title('Loading') === '' && title('Redirecting...') === '' && title('Home') === '' && title('Download') === ''
      && title('Untitled') === '' && title('site.test') === '' && title('www.site.test') === '' && title('site') === ''
      && title('\u{1F3AC}\u{1F3AC}') === '',
  );
  check(
    'usablePageTitle cleans unsafe characters and turns a " | Site" tail into " - Site"',
    title('Live: News / Ep 4?') === 'Live_ News _ Ep 4_' && title('Mountain Dawn | Site') === 'Mountain Dawn - Site',
  );
  check(
    'stream name: the captured page title wins over the current tab, the stream title and the manifest name',
    d.preferredStreamName({ pageTitle: 'Other Tab', pageUrl: 'https://b.test/', itemPageTitle: 'Sunset', itemPageUrl: 'https://a.test/w', probeTitle: 'Dash Title', itemName: 'master.m3u8' }) === 'Sunset',
  );
  check(
    'stream name: the current tab title is used only while the tab is still on the stream page',
    d.preferredStreamName({ pageTitle: 'Live Page', pageUrl: 'https://a.test/w', itemPageTitle: 'https://a.test/w', itemPageUrl: 'https://a.test/w', itemName: 'master.m3u8' }) === 'Live Page'
      && d.preferredStreamName({ pageTitle: 'Other Tab', pageUrl: 'https://b.test/', itemPageTitle: '', itemPageUrl: 'https://a.test/w', probeTitle: 'Dash Title', itemName: 'master.m3u8' }) === 'Dash Title'
      && d.preferredStreamName({ pageTitle: 'Other Tab', pageUrl: 'https://b.test/', itemPageTitle: 'a.test/w', itemPageUrl: 'https://a.test/w', itemName: 'stream.mpd' }) === 'stream',
  );
  check(
    'placeholder names take the page title and the file extension',
    found({ pageTitle: 'Mountain Dawn 4K', itemName: 'video.mp4' }) === 'video.mp4'
      && found({ pageTitle: 'Mountain Dawn 4K', itemName: 'download.mp4' }) === 'Mountain Dawn 4K.mp4'
      && found({ pageTitle: 'Mountain Dawn 4K', probeName: '550e8400-e29b-41d4-a716-446655440000.mp4' }) === 'Mountain Dawn 4K.mp4'
      && found({ pageTitle: 'Mountain Dawn 4K', probeName: 'a1b2c3d4e5f67890a1b2c3d4e5f67890.jpg' }) === 'Mountain Dawn 4K.jpg'
      && found({ pageTitle: 'Mountain Dawn 4K', probeName: '1x1.gif' }) === 'Mountain Dawn 4K.gif',
  );
  check(
    'real names are kept: dates, numbers, versions, release names and a server name',
    ['20240501.pdf', '10432.pdf', '2024-05-01.csv', '1732800000.webp', 'Setup2024Release.exe', 'ubuntu-24.04.iso', 'video.mp4', 'image.png', 'a.zip', 'Big_Buck_Bunny_360_10s_1MB.mp4']
      .every((n) => found({ pageTitle: 'Mountain Dawn 4K', probeName: n }) === n),
  );
  check(
    'extension: no doubling, no script or numeric extension, MIME fills a missing one',
    found({ pageTitle: 'report.pdf', itemName: 'download.pdf' }) === 'report.pdf'
      && found({ pageTitle: 'Annual Report', itemName: 'download.php', mime: 'application/pdf' }) === 'Annual Report.pdf'
      && found({ pageTitle: 'Annual Report', itemName: 'file.5' }) === 'Annual Report'
      && found({ pageTitle: 'Annual Report', itemName: 'download', mime: 'application/pdf; charset=binary' }) === 'Annual Report.pdf',
  );
  check(
    'a bare name that is kept takes the type\'s extension, never a second one',
    found({ probeName: 'video', mime: 'video/mp2t' }) === 'video.ts'
      && found({ probeName: 'abc123', mime: 'video/quicktime' }) === 'abc123.mov'
      && found({ probeName: '動画', mime: 'audio/aac' }) === '動画.aac'
      && found({ probeName: 'song', mime: 'audio/wav; x=1' }) === 'song.wav'
      && found({ probeName: 'a8f3k2', mime: 'image/avif' }) === 'a8f3k2.avif'
      && found({ probeName: 'video.mp4', mime: 'video/webm' }) === 'video.mp4'
      && found({ probeName: 'video', mime: 'application/octet-stream' }) === 'video'
      && found({ probeName: 'clip', mime: 'text/plain' }) === 'clip'
      && found({ probeName: 'clip', mime: 'Text/CSV; charset=utf-8' }) === 'clip'
      && found({ probeName: 'video', itemName: 'clip.mp4' }) === 'clip.mp4',
  );
  check(
    'playlists are found by type or by the end of the path',
    d.playlistKind('application/vnd.apple.mpegurl', 'https://a.test/x') === 'hls'
      && d.playlistKind('application/x-mpegURL; charset=utf-8', null) === 'hls'
      && d.playlistKind('application/dash+xml', 'https://a.test/x') === 'dash'
      && d.playlistKind(null, 'https://a.test/hls/master.m3u8?t=1') === 'hls'
      && d.playlistKind('text/plain', 'https://a.test/v/manifest.mpd#x') === 'dash'
      && d.playlistKind('video/mp4', 'https://a.test/a.mp4') === null,
  );
  check(
    'a junk title keeps the file\'s own name',
    found({ pageTitle: 'Just a moment...', itemName: 'download.mp4' }) === 'download.mp4'
      && found({ pageTitle: 'https://site.test/v/1', probeName: 'video.mp4' }) === 'video.mp4',
  );
  check(
    'isSameUrl ignores scheme, www, query and a trailing slash only',
    d.isSameUrl('https://www.a.test/f.zip/', 'http://a.test/f.zip?x=1') && !d.isSameUrl('https://a.test/1.zip', 'https://a.test/') && !d.isSameUrl('', ''),
  );

  console.log('torrent links');
  {
    const t = await import('../components/browser/torrentLink.ts');
    check(
      'a torrent is found by address, file name or type',
      t.isTorrentDownload({ url: 'https://a.test/x.iso.torrent?k=1' })
        && t.isTorrentDownload({ url: 'https://a.test/get?id=7', name: 'Ubuntu.TORRENT' })
        && t.isTorrentDownload({ url: 'https://a.test/get?id=7', mime: 'application/x-bittorrent; charset=binary' })
        && !t.isTorrentDownload({ url: 'https://a.test/page?f=x.torrent', mime: 'text/html' })
        && !t.isTorrentDownload({ url: 'https://a.test/a.zip', name: 'a.zip', mime: 'application/zip' }),
    );
    check('a sign-in page is not taken for a torrent', t.looksLikeTorrentFile(new TextEncoder().encode('d8:announce3:abce')) && !t.looksLikeTorrentFile(new TextEncoder().encode('<html>')));
    const h = t.torrentFetchHeaders({ Cookie: 'a=1', Referer: 'https://a.test/', 'User-Agent': 'UA' });
    check('the fetch carries the page cookie, referer and agent', h.Cookie === 'a=1' && h.Referer === 'https://a.test/' && h['User-Agent'] === 'UA');
    const b = read('app/browser.tsx');
    const a = read('app/add-torrent.tsx');
    check(
      'a tapped torrent opens Add torrent, falling back to the save sheet',
      /isTorrentDownload\(t\)/.test(b) && /pathname: '\/add-torrent'/.test(b) && /if \(!path\) \{\s*setTarget\(t\)/.test(b),
    );
    check(
      'Add torrent removes the cached file and offers to keep the .torrent',
      /removeCachedTorrent\(p\)/.test(a) && /torrentLinkCopy\.saveFile/.test(a),
    );
    check('the cache handoff is not in the route (no file path ownership from a link)', !/tempFile/.test(a) && !/tempFile/.test(b));
    check('leaving the browser cancels a pending torrent read and drops its file', /pendingTorrent\.current\?\.abort\(\)/.test(b) && /ctl\.signal\.aborted/.test(b) && /removeCachedTorrent\(path\)/.test(b));
    const enc = (u8) => new Uint8Array(u8);
    const stream = (chunks) => ({ body: { getReader() { let i = 0; return { read: async () => (i < chunks.length ? { done: false, value: chunks[i++] } : { done: true }), cancel: async () => { i = chunks.length; } }; } } });
    const traySrc = read('components/browser/FoundTray.tsx');
    const batchSrc = read('components/browser/BatchSheet.tsx');
    check('a search says how many files match once typing pauses', /if \(!visible \|\| !searching \|\| !filters\.query \|\| !list\.reader\) return;[\s\S]{0,160}announceForAccessibility\(foundTray\.countOf\(shownCount, totalNow\.current\)\)/.test(traySrc));
    check('a file the page adds that the search does not match is not spoken', /\[visible, searching, filters\.query, list\.reader, shownCount\]\);/.test(traySrc));
    check('Done renaming hands focus to the row it was on', (batchSrc.match(/doneRenaming\(item\.id\)/g) ?? []).length === 2 && /returnFocusTo\(/.test(batchSrc) && /pressableRef=\{/.test(batchSrc));
    check('a moved size thumb is read once', !/styles\.readout\}[^>]*accessibilityLiveRegion/.test(read('components/browser/FoundFilterSheet.tsx')));
    check('a body under the cap is read whole', (await t.readCappedBody(stream([enc([100, 1]), enc([2, 3])]), 8)).length === 4);
    check('a body over the cap is dropped without a length header', (await t.readCappedBody(stream([enc(5), enc(5)]), 8)) === null);
    check('a body that cannot be streamed is refused', (await t.readCappedBody({ body: null }, 8)) === null);
    check('only files inside the cache folder count', t.isInsideDir('/c/cache/a.torrent', '/c/cache/') && !t.isInsideDir('/c/cache/../x/a.torrent', '/c/cache') && !t.isInsideDir('/c/cache', '/c/cache') && !t.isInsideDir('/other/a', '/c/cache'));
  }

  console.log('duplicate after a removal');
  {
    const { duplicateIsPendingRemoval: dup } = await import('../utils/pendingDuplicate.ts');
    const HASH = '0123456789abcdef0123456789abcdef01234567';
    const rows = [{ id: 't1' }, { id: 'd1', urlDisplay: 'https://files.test/a.bin' }];
    check('an id of the pending row is flushed', dup('d1', null, rows) === true);
    check('an id of another row is left alone', dup('other', 'https://files.test/a.bin', rows) === false);
    check('no id: a magnet cannot match a torrent row, so the removal stays', dup(undefined, 'magnet:?xt=urn:btih:' + HASH + '&dn=x', rows) === false);
    check('no id: the pending link counts, with a query ignored by tracking', dup(undefined, 'https://files.test/a.bin?utm_source=x', rows) === true);
    check('no id: an unrelated link keeps the removal and its Undo', dup(undefined, 'https://files.test/b.bin', rows) === false);
    check('no id and no pending rows: nothing to flush', dup(undefined, 'https://files.test/a.bin', []) === false);
    const ctx = read('context/EngineContext.tsx');
    check('every add hands its source to the retry rule', (ctx.match(/addAfterPendingRemoval\((?:source|magnetUri|url), /g) || []).length === 3);
    const copy = await import('../utils/downloadCopy.ts');
    const fin = { state: 'finished', copyPending: true, fileMissing: false };
    check('no Open while the copy is finishing', copy.downloadActions(fin).length === 0, JSON.stringify(copy.downloadActions(fin)));
  }

  console.log('site suffix');
  {
    check('a dash chain keeps the title and cuts only the site', d.stripSiteSuffix('A - B - YouTube', 'https://www.youtube.com/watch?v=x') === 'A - B');
    check('a title that is only the site name stays', d.stripSiteSuffix('YouTube', 'https://www.youtube.com/watch?v=x') === 'YouTube');
    check('a short-link host does not match the site name, so the tail stays', d.stripSiteSuffix('Clip - YouTube', 'https://youtu.be/abc') === 'Clip - YouTube');
    check('a tail that is not the site stays', d.stripSiteSuffix('Show - Season 2', 'https://www.youtube.com/watch?v=x') === 'Show - Season 2');
    for (const [title, page, want] of [
      ['Queen - Live', 'https://live.example.com/w', 'Queen - Live'], ['Camp - Media', 'https://media.ccc.de/v/1', 'Camp - Media'],
      ['Camp - CCC', 'https://media.ccc.de/v/1', 'Camp'], ['News - BBC', 'https://www.bbc.co.uk/x', 'News'], ['Fish & Co - Co', 'https://www.bbc.co.uk/x', 'Fish & Co - Co'],
      ['Harbour - Films - Films', 'https://films.test/w/1', 'Harbour - Films'], ['Clip - 10', 'https://10.0.0.4/x', 'Clip - 10'],
    ]) check('only the name of the site itself is cut: ' + title, d.stripSiteSuffix(title, page) === want, d.stripSiteSuffix(title, page));
  }

  console.log('stream rows');
  {
    const { sanitizeFileName } = await import('../modules/maglev-engine/src/downloadLink.ts');
    const list = (id, url, over = {}) => mk(id, {
      url, stream: 'hls', ext: 'm3u8', mime: null, name: decodeURIComponent(url.split(/[?#]/)[0].split('/').pop()),
      pageUrl: 'https://films.test/w/1', pageTitle: 'Harbour at dawn - Films', ...over,
    });
    check('the row shows the saved name as it is', /if \(item\.stream\) return item\.name;/.test(read('components/browser/foundRowText.ts')));
    const rowName = (i) => i.name;
    const savedName = (i) => sanitizeFileName(d.preferredStreamName({ playerTitle: i.playerTitle, itemPageTitle: i.pageTitle, itemPageUrl: i.pageUrl, itemName: i.name }));
    const cases = [
      ['the page title names it', list('m', 'https://cdn.test/v/master.m3u8'), 'Harbour at dawn'],
      ['a DASH manifest too', list('d', 'https://cdn.test/v/manifest.mpd', { stream: 'dash', ext: 'mpd' }), 'Harbour at dawn'],
      ['the player title wins', list('p', 'https://cdn.test/v/index.m3u8', { playerTitle: 'Episode 2: The pier' }), 'Episode 2_ The pier'],
      ['a title that ends in the site name by itself', list('t', 'https://cdn.test/v/master.m3u8', { pageTitle: 'Harbour - Films - Films' }), 'Harbour - Films'],
      ['the same in the player title', list('u', 'https://cdn.test/v/master.m3u8', { playerTitle: 'Harbour | Films | Films' }), 'Harbour - Films'],
      ['its own name ends in the site name', list('o', 'https://cdn.test/v/Pier%20-%20Films.m3u8', { pageTitle: '' }), 'Pier - Films'],
      ['no page title keeps its own name', list('n', 'https://cdn.test/v/lecture-4.m3u8', { pageTitle: '' }), 'lecture-4'],
      ['an address for a title is not one', list('a', 'https://cdn.test/v/talk.m3u8', { pageTitle: 'https://films.test/w/1' }), 'talk'],
      ['a character a file cannot carry', list('c', 'https://cdn.test/v/master.m3u8', { pageTitle: 'Who? What: 1/2' }), 'Who_ What_ 1_2'],
    ];
    for (const [what, item, want] of cases) {
      const [row] = visibleFound([item], new Set());
      check(`a stream row shows the saved name: ${what}`, rowName(row) === want && savedName(item) === want && savedName(row) === want, `${rowName(row)} | ${savedName(item)} | ${savedName(row)}`);
    }
    const file = mk('f', { pageUrl: 'https://films.test/w/1', pageTitle: 'Harbour at dawn - Films' });
    check('a file row is left as it was', visibleFound([file], new Set())[0] === file);
    // What each file is, in the order a player asks: main playlist, its qualities, its sound. Rows can arrive in any order.
    const { foldStreams, withAsked } = await import('../components/browser/foundStreams.ts');
    const perms = (a) => (a.length < 2 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((r) => [x, ...r])));
    const ids = (rows) => rows.map((i) => i.id).join();
    const V = 'https://cdn.test/v/';
    const everyOrder = (what, items, want) => {
      const bad = perms(items).map((p) => [ids(p), visibleFound(p, new Set()).map((i) => i.id).sort().join()]).filter(([, got]) => got !== want);
      check(`any order of arrival: ${what}`, bad.length === 0, bad.slice(0, 2).map((b) => b.join(' -> ')).join('; '));
    };
    const proven = (id, url, over) => list(id, url, { partOf: 'main', ...over });
    const parts = [proven('hi', V + 'hi.m3u8', { asked: 12 }), proven('lo', V + 'lo.m3u8', { asked: 13 }), proven('snd', V + 'a/snd.m3u8', { asked: 14 })];
    everyOrder('a main playlist with no ending stands for what it names', [list('main', V + 'list?id=5', { asked: 11, source: 'stream-sniff' }), ...parts], 'main');
    everyOrder('even on another server', [list('main', V + 'list?id=5', { asked: 11 }), proven('hi', 'https://video.test/x/hi.m3u8', { asked: 12 })], 'main');
    everyOrder('one asked for after its sound', [proven('snd', V + 'snd.m3u8', { asked: 5 }), list('main', V + 'film.m3u8', { asked: 9 })], 'main');
    everyOrder('an unread master does not claim other playlists', [list('main', V + 'master.m3u8', { asked: null, source: 'page' }), ...parts.map((i) => ({ ...i, partOf: null }))], 'hi,lo,main,snd');
    everyOrder('the main playlist asked for again with a new token', [list('main', V + 'main.m3u8?t=1', { asked: 11 }), parts[0], list('main2', V + 'main.m3u8?t=2', { asked: 20 })], 'main,main2');
    {
      // A low-latency player asks for the playlist it plays again and again, with new delivery directives each time.
      const reload = (n) => V + 'lo.m3u8?t=1&_HLS_msn=' + (270 + n) + '&_HLS_part=' + n + (n % 2 ? '&_HLS_skip=YES' : '');
      const addresses = [V + 'lo.m3u8?t=1', reload(1), reload(2), reload(3), V + 'lo.m3u8?_hls_msn=9&t=1'];
      check('reloads of a low-latency playlist have one address', addresses.every((u) => f.normalizeMediaUrl(u) === addresses[0]), addresses.map(f.normalizeMediaUrl).join(' '));
      check('any other query still tells two films apart', f.normalizeMediaUrl(V + 'lo.m3u8?t=2&_HLS_msn=1') === V + 'lo.m3u8?t=2' && f.normalizeMediaUrl(V + 'lo.m3u8?_HLS_other=1') === V + 'lo.m3u8?_HLS_other=1');
      const live = [1, 2, 3].reduce((rows, n) => f.mergeFound(rows, [proven(reload(n), reload(n), { partOf: null, asked: 11 + n })]), []);
      check('different low-latency requests keep their own rows', visibleFound(live, new Set()).length === 3, live.length);
      check('playback indicators can recognize a low-latency reload', f.isItemPlaying(live[0], [reload(9)]));
      const dropped = (src, name) => [...new RegExp(name + '[^\\n]*?\\(\\[?([^)\\]]+)').exec(src)[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]).sort().join();
      const kotlin = dropped(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/FoundClassifier.kt'), 'val dropParams = setOf');
      check('the app and Android leave the same parameters out of an address', kotlin.includes('_hls_msn') && kotlin === dropped(read('components/browser/foundFilter.ts'), 'const DROP_RANGE_PARAMS = new Set'), kotlin);
    }
    everyOrder('extensionless playlists selected by query remain separate', [
      list('one', V + 'manifest?channel=one&quality=720', { asked: 1, name: 'Harbour at dawn' }),
      list('two', V + 'manifest?channel=two&quality=720', { asked: 2, name: 'Harbour at dawn' }),
      list('hi', V + 'manifest?channel=one&quality=1080', { asked: 3, name: 'Harbour at dawn' }),
    ], 'hi,one,two');
    everyOrder('extensionless DASH playlists selected by query remain separate', [
      list('dash1', V + 'dash?channel=one', { stream: 'dash', ext: 'mpd', name: 'Harbour at dawn' }),
      list('dash2', V + 'dash?channel=two', { stream: 'dash', ext: 'mpd', name: 'Harbour at dawn' }),
    ], 'dash1,dash2');
    everyOrder('an unread master does not hide an unproven stream', [
      list('main', V + 'master.m3u8', { asked: 1 }),
      list('other', V + 'independent.m3u8', { asked: 2 }),
    ], 'main,other');
    everyOrder('opaque paths can select different qualities', [
      list('low', V + 'v1.quality_low', { asked: 1, name: 'Harbour at dawn' }),
      list('high', V + 'v1.quality_high', { asked: 2, name: 'Harbour at dawn' }),
    ], 'high,low');
    // A row too many is better than a film nobody can reach, so the order of requests hides nothing.
    everyOrder('a short film asked for before the one called master', [list('main', V + 'master.m3u8', { asked: 9 }), list('ident', V + 'ident.m3u8', { asked: 5 }), { ...parts[0], asked: 12 }], 'ident,main');
    everyOrder('the same before anything was read', [list('main', V + 'master.m3u8', { asked: 9 }), list('ident', V + 'ident.m3u8', { asked: 5 })], 'ident,main');
    everyOrder('one asked for before a master in a folder below', [list('main', V + 'f1/master.m3u8', { asked: 9 }), list('ident', V + 'ident.m3u8', { asked: 5 })], 'ident,main');
    everyOrder('two films of one folder', [list('a', V + 'a.m3u8', { asked: 1 }), list('b', V + 'b.m3u8', { asked: 2 })], 'a,b');
    everyOrder('a film below a playlist that does not name it', [list('a', V + 'film.m3u8', { asked: 1 }), list('b', V + 'q/hi.m3u8', { asked: 2 })], 'a,b');
    everyOrder('qualities whose main playlist is not in the list', parts, 'hi,lo,snd');
    everyOrder('two playlists that name each other', [list('a', V + 'a.m3u8', { partOf: 'b' }), list('b', V + 'b.m3u8', { partOf: 'a' })], 'a,b');
    everyOrder('a playlist two steps below the main one', [list('main', V + 'x.m3u8'), proven('hi', V + 'hi.m3u8'), list('sub', V + 'sub.m3u8', { partOf: 'hi' })], 'main');
    everyOrder('a main playlist of another page', [list('main', V + 'list?id=5'), proven('hi', V + 'hi.m3u8', { pageUrl: 'https://films.test/w/2' })], 'hi,main');
    everyOrder('two playlists the page only names', [list('ep1', V + 'ep1.m3u8', { asked: null }), list('ep2', V + 'ep2.m3u8', { asked: null })], 'ep1,ep2');
    everyOrder('two films in folders of their own', [list('a', V + 'a/list.m3u8', { asked: 1 }), list('b', V + 'b/list.m3u8', { asked: 2 })], 'a,b');
    everyOrder('another page with the same folder', [list('a', V + 'list.m3u8', { asked: 1 }), list('b', V + 'hi.m3u8', { asked: 2, pageUrl: 'https://films.test/w/2' })], 'a,b');
    {
      const token = (id, asked) => list(id, 'https://cdn.test/uwu/v1.' + id.repeat(8), { asked, source: 'stream-sniff', name: 'Harbour at dawn' });
      const rows = perms([token('A', 1), token('B', 5), token('C', 9)]).map((p) => ids(visibleFound(p, new Set())));
      check('opaque addresses remain separate in any arrival order', rows.every((r) => r.split(',').sort().join() === 'A,B,C'), rows.join(' '));
      const { rowOf } = foldStreams([parts[0], list('main', V + 'list?id=5', { asked: 11 })]);
      check('a playing quality marks the main row', rowOf.get('hi').id === 'main');
      const named = f.mergeFound([], [list('main', V + 'film.m3u8', { asked: 11 }), list('hi', V + 'hi.m3u8', { asked: 12 })]);
      const again = [parts[0]];
      check('a quality leaves the list once the main playlist has been read', ids(visibleFound(named, new Set())) === 'main,hi' && ids(visibleFound(withAsked(f.mergeFound(named, again), again), new Set())) === 'main');
      check('a late batch of the page before changes nothing', withAsked(named, again, 'doc2', 'doc1') === named);
      const clock = (items) => {
        const runs = Array.from({ length: 15 }, () => { const t = performance.now(); visibleFound(items, new Set()); return performance.now() - t; });
        // The quickest run: the others tell how busy the computer is.
        return Math.min(...runs);
      };
      const crowd = (n, item) => Array.from({ length: n }, (_, i) => item(i));
      const shapes = [
        ['in folders of their own', (i) => list('s' + i, V + i + '/list' + i + '.m3u8', { asked: i })],
        ['named by their type', (i) => list('s' + i, V + i + '/x' + i, { asked: i, name: 'Film' })],
        ['all called master', (i) => list('s' + i, V + 'f/'.repeat(i % 40) + i + '/master.m3u8', { asked: i })],
        ['each part of the one before', (i) => list('s' + i, V + i + '.m3u8', { asked: i, partOf: i ? 's' + (i - 1) : null })],
        ['in very deep folders', (i) => list('s' + i, V + 'a/'.repeat(900) + i + '.m3u8', { asked: i })],
      ];
      for (const [what, item] of shapes) {
        const ms = clock(crowd(500, item));
        check('500 playlists ' + what + ' are listed at once', ms < 40, ms.toFixed(1) + ' ms');
      }
      const pictures = Array.from({ length: 499 }, (_, i) => mk('p' + i, { kind: 'image', asked: null }));
      const full = f.mergeFound(f.mergeFound([], [parts[0], ...pictures]), [list('main', V + 'list?id=5', { asked: 11 })], ['p0']);
      check('at 500 rows a main playlist that arrives last still takes the row', full.length === 500 && ids(visibleFound(full, new Set()).filter((i) => i.stream)) === 'main');
    }
    const two = visibleFound([list('x', 'https://a.test/v/master.m3u8'), list('y', 'https://b.test/v/master.m3u8')], new Set());
    check('two streams of one page stay two rows, told apart by their server', two.length === 2 && f.streamHostLabel(two[0]) !== f.streamHostLabel(two[1]));
  }

  if (failed) {
    console.error(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\nall ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
