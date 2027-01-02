#!/usr/bin/env node
// Now-playing state on detected media icons (#1063).
// Needs Node 22.18+ (runs TypeScript source directly).
process.removeAllListeners('warning');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { createHash } = require('node:crypto');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL ${name} (${e.message})`);
  }
}

/** One video or audio element, with the few parts of it the script reads. */
function media(tag, src, more = {}) {
  const on = {};
  return {
    tagName: tag, currentSrc: src, src: '', paused: true, ended: false, readyState: 0, isConnected: true, sources: [],
    getAttribute: () => null,
    querySelectorAll(sel) { return sel === 'source' ? this.sources.map((s) => ({ getAttribute: (a) => (a === 'src' ? s : null) })) : []; },
    addEventListener(type, fn) { (on[type] = on[type] || new Set()).add(fn); },
    removeEventListener(type, fn) { on[type]?.delete(fn); },
    on,
    ...more,
  };
}

/**
 * Runs the real script in a fake frame. `load` lists requests the frame's own scripts made, as Resource Timing does,
 * `tick` lets time pass, and `said` holds the playback messages the app would get.
 */
function openFrame(assemble, world = 'maglevSniff', bind = 'A', top = false) {
  const said = [], other = [], docOn = {}, winOn = {}, timers = [];
  let now = 1000, feed = null, id = 0, navigated = () => {};
  const channel = { postMessage: (m) => {
    if (m.startsWith('confirm:')) return tell(m);
    const o = JSON.parse(m);
    (o.t === 'p' ? said : other).push(o);
  } };
  const add = (into) => (type, fn, capture) => {
    assert.strictEqual(capture, true, 'listener for ' + type + ' must use capture phase');
    (into[type] = into[type] || []).push(fn);
  };
  const win = { [world]: channel, addEventListener: add(winOn) };
  win.top = top ? win : {};
  win.location = { href: 'https://site.test/watch/1' };
  win.navigation = { addEventListener: (_, fn) => { navigated = fn; } };
  const doc = {
    baseURI: 'https://site.test/watch/1', addEventListener: add(docOn),
    querySelectorAll() { throw new Error('the script searched the page'); },
    dispatchEvent() { throw new Error('the script sent the page an event'); },
  };
  class Observer { constructor(cb) { this.cb = cb; feed = cb; } observe() {} disconnect() { if (feed === this.cb) feed = null; } }
  class Timing { get contentType() { return ''; } }
  const names = ['window', 'document', 'PerformanceObserver', 'PerformanceResourceTiming', 'performance', 'fetch', 'MutationObserver', 'setTimeout', 'clearTimeout'];
  new Function(...names, assemble(world))(
    win, doc, Observer, Timing, { now: () => now }, undefined,
    class { constructor() { throw new Error('the script watched the whole page'); } },
    (fn, ms) => { timers.push({ id: ++id, at: now + (ms || 0), fn }); return id; },
    (key) => { const at = timers.findIndex((t) => t.id === key); if (at >= 0) timers.splice(at, 1); },
  );
  const tick = (ms) => {
    const end = now + ms;
    for (;;) {
      const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers.splice(timers.indexOf(next), 1);
      now = Math.max(now, next.at);
      next.fn();
    }
    now = end;
  };
  const tell = (data) => channel.onmessage?.({ data });
  const fire = (el, type, isTrusted = true) => {
    const ev = { type, target: el, isTrusted };
    for (const fn of el.on[type] || []) fn(ev);
    if (el.isConnected) for (const fn of docOn[type] || []) fn(ev);
  };
  const frame = {
    said, other, docOn, winOn, timers, tick, tell, fire,
    window: (type) => { for (const fn of winOn[type] || []) fn({ type, isTrusted: true, persisted: true }); },
    load: (...list) => { now += 5; feed?.({ getEntries: () => list.map(([name, contentType = '', initiatorType = 'fetch']) => ({ name, contentType, initiatorType, startTime: now })) }); now += 5; },
    play: (el) => { el.paused = false; el.ended = false; fire(el, 'play'); el.readyState = 4; fire(el, 'playing'); tick(5000); },
    pause: (el) => { el.paused = true; fire(el, 'pause'); tick(5000); },
    // A media-source player is given a new blob: address, then fills it.
    open: (el, src) => { el.currentSrc = src; el.readyState = 0; fire(el, 'loadstart'); now += 5; },
    go: (path) => {
      const from = { url: win.location.href };
      win.location.href = 'https://site.test' + path;
      navigated({ from });
    },
    last: () => { const m = said.at(-1); return m ? [m.u, m.s] : null; },
  };
  if (bind) tell(bind);
  return frame;
}

async function main() {
  const { isItemPlaying } = await import('../components/browser/foundFilter.ts');

  console.log('isItemPlaying');
  check('exact match returns true', () => {
    assert.strictEqual(isItemPlaying({ url: 'https://cdn.test/video.mp4' }, ['https://cdn.test/video.mp4']), true);
  });
  check('normalizes scheme, host, fragment, range and bytes params', () => {
    assert.strictEqual(
      isItemPlaying(
        { url: 'HTTPS://CDN.Test/video.mp4?token=abc&range=0-100#t=12' },
        ['https://cdn.test/video.mp4?token=abc&bytes=0-100'],
      ),
      true,
    );
    assert.strictEqual(
      isItemPlaying(
        { url: 'https://cdn.test/video.mp4?token=abc' },
        ['https://cdn.test/video.mp4?RANGE=0-99&token=abc#frag'],
      ),
      true,
    );
  });
  check('keeps non-range query parameters distinct', () => {
    assert.strictEqual(
      isItemPlaying(
        { url: 'https://cdn.test/video.mp4?token=abc' },
        ['https://cdn.test/video.mp4?token=xyz'],
      ),
      false,
    );
  });
  check('empty list returns false', () => {
    assert.strictEqual(isItemPlaying({ url: 'https://cdn.test/video.mp4' }, []), false);
  });
  check('non-matching and non-http URLs return false', () => {
    assert.strictEqual(isItemPlaying({ url: 'https://cdn.test/a.mp4' }, ['https://cdn.test/b.mp4']), false);
    assert.strictEqual(isItemPlaying({ url: 'blob:https://cdn.test/123' }, ['blob:https://cdn.test/123']), false);
  });

  console.log('StreamSniff.SCRIPT playback tracking');
  const pageScan = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/PageScan.kt');
  const sniffJs = /private fun script\(obj: String\) = """([\s\S]*?)"""/.exec(pageScan)?.[1] ?? '';
  const dashRootJs = /private const val DASH_ROOT_JS = """([\s\S]*?)"""/.exec(pageScan)?.[1] ?? '';
  const playingJs = /private const val PLAYING_JS = """([\s\S]*?)"""/.exec(pageScan)?.[1] ?? '';
  const pageObject = /const val PAGE_OBJECT = "([^"]+)"/.exec(pageScan)[1];
  const assemble = (obj) => sniffJs.replace('$DASH_ROOT_JS', () => dashRootJs)
    .replace('${playing(obj)}', () => (obj === 'maglevSniff' ? playingJs : ''))
    .replace('$PLAYLIST_TEXT_JS', '')
    .replace(/\$PAGE_OBJECT/g, pageObject).replace(/\$obj/g, obj)
    .replace(/\$MAX_PER_FRAME/g, '50').replace(/\$MAX_PROBES/g, '40').replace(/\$PROBE_CONCURRENCY/g, '3')
    .replace(/\$MAX_NAME_READS/g, '32').replace(/\$PROBE_TIMEOUT_MS/g, '4000')
    .replace(/\$MAX_PLAYING_URLS/g, '10').replace(/\$MAX_PLAYING_CHARS/g, '7168').replace(/\$PLAYING_WAIT_MS/g, '1000');
  const HLS = 'application/vnd.apple.mpegurl';
  const cdn = 'https://cdn.test/';

  check('tracks play, playing, pause, ended, emptied and deduplicates state', () => {
    const video = media('VIDEO', cdn + 'clip.mp4');
    const f = openFrame(assemble);
    for (const ev of ['play', 'playing', 'pause', 'ended', 'emptied']) assert.ok((f.docOn[ev] || []).length > 0, 'missing listener for ' + ev);
    f.play(video);
    f.fire(video, 'playing');
    f.tick(5000);
    assert.deepStrictEqual(f.said, [{ t: 'p', n: 'A', u: [cdn + 'clip.mp4'], s: [] }]);
    f.pause(video);
    assert.deepStrictEqual(f.said.slice(1), [{ t: 'p', n: 'A', u: [], s: [] }]);
    f.play(video);
    video.ended = true;
    f.fire(video, 'ended');
    f.tick(5000);
    assert.deepStrictEqual(f.last(), [[], []]);
    f.play(video);
    Object.assign(video, { paused: true, readyState: 0, currentSrc: '' });
    f.fire(video, 'emptied');
    f.tick(5000);
    assert.deepStrictEqual(f.last(), [[], []]);
  });
  check('a player that waits for its first data is not playing, one that buffers later still is', () => {
    const video = media('VIDEO', cdn + 'clip.mp4', { paused: false, readyState: 1 });
    const f = openFrame(assemble);
    f.fire(video, 'play');
    f.tick(5000);
    assert.deepStrictEqual(f.said, []);
    f.play(video);
    video.readyState = 2;
    f.fire(video, 'play');
    f.tick(5000);
    assert.deepStrictEqual(f.last(), [[cdn + 'clip.mp4'], []]);
    assert.strictEqual(f.said.length, 1);
  });
  check('events a page makes up are ignored', () => {
    const f = openFrame(assemble);
    f.fire(media('VIDEO', cdn + 'fake.mp4', { paused: false, readyState: 4 }), 'playing', false);
    f.tick(5000);
    assert.deepStrictEqual(f.said, []);
  });
  check('direct playback reports retain the request query across source changes', () => {
    const first = cdn + 'clip.mp4?range=1-10&bytes=5-8';
    const second = cdn + 'clip.mp4?bytes=5-8&range=1-10';
    const video = media('VIDEO', first);
    const frame = openFrame(assemble);
    frame.play(video);
    assert.deepStrictEqual(frame.last(), [[first], []]);
    frame.open(video, second);
    frame.play(video);
    assert.deepStrictEqual(frame.last(), [[second], []]);
  });
  check('currentSrc takes priority over attr src and fallback <source> children', () => {
    const chosen = media('VIDEO', cdn + 'chosen.mp4', {
      src: cdn + 'attr-fallback.mp4', getAttribute: (a) => (a === 'src' ? cdn + 'attr-fallback.mp4' : null),
      sources: [cdn + 'chosen.mp4', cdn + 'unused.webm'],
    });
    const f = openFrame(assemble);
    f.play(chosen);
    assert.deepStrictEqual(f.last(), [[cdn + 'chosen.mp4'], []]);
  });
  check('resolves relative <source src> and never names a blob: address', () => {
    const f = openFrame(assemble);
    f.play(media('AUDIO', '', { sources: ['/audio/track.mp3'] }));
    f.play(media('VIDEO', 'blob:https://site.test/abc'));
    assert.deepStrictEqual(f.last(), [['https://site.test/audio/track.mp3'], []]);
  });
  check('a player taken off the page stops being marked', () => {
    const video = media('VIDEO', cdn + 'live.mp4');
    const f = openFrame(assemble);
    f.play(video);
    video.isConnected = false;
    f.pause(video);
    assert.deepStrictEqual(f.last(), [[], []]);
  });
  check('caps reported URLs at 10 per frame', () => {
    const f = openFrame(assemble);
    for (let i = 0; i < 14; i++) f.play(media('VIDEO', cdn + 'v' + i + '.mp4'));
    assert.strictEqual(f.last()[0].length, 10);
  });
  check('media that played before the app answered is reported once it does', () => {
    const f = openFrame(assemble, 'maglevSniff', '');
    f.play(media('VIDEO', cdn + 'detached.mp4', { paused: true, isConnected: false }));
    f.play(media('VIDEO', cdn + 'auto.mp4'));
    assert.deepStrictEqual(f.said, []);
    f.tell('A');
    f.tick(5000);
    assert.deepStrictEqual(f.last()[0].includes(cdn + 'auto.mp4'), true);
  });

  console.log('streams');
  const hls = (f, name, video, blob = 'blob:https://site.test/' + name) => {
    f.open(video, blob);
    f.load([cdn + name + '/master.m3u8', HLS]);
    f.load([cdn + name + '/720/index.m3u8', HLS], [cdn + name + '/720/seg1.ts']);
  };
  check('HLS: the master is named, never its variant or a segment', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    hls(f, 'a', video);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[], [cdn + 'a/master.m3u8']]);
  });
  check('live HLS: requests while it plays send nothing and move nothing', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    hls(f, 'a', video);
    f.play(video);
    for (let i = 0; i < 30; i++) {
      f.load([cdn + 'a/1080/index.m3u8?t=' + i, HLS], [cdn + 'a/1080/seg' + i + '.ts']);
      f.tick(4000);
    }
    assert.strictEqual(f.said.length, 1);
    assert.deepStrictEqual(f.timers, []);
  });
  check('another playlist fetched ahead does not move or clear the mark', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    hls(f, 'a', video);
    f.play(video);
    f.load([cdn + 'next/master.m3u8', HLS], [cdn + 'next/720/index.m3u8', HLS], [cdn + 'next/720/seg1.ts']);
    f.pause(video);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[], [cdn + 'a/master.m3u8']]);
  });
  check('DASH: the manifest is named', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    f.open(video, 'blob:https://site.test/d');
    f.load([cdn + 'd/manifest.mpd', 'application/dash+xml'], [cdn + 'd/v/1.m4s']);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[cdn + 'd/manifest.mpd'], []]);
  });
  check('one player that moves on to another stream takes the mark with it', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    hls(f, 'a', video);
    f.play(video);
    video.paused = true;
    f.fire(video, 'emptied');
    hls(f, 'b', video);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[], [cdn + 'b/master.m3u8']]);
  });
  check('a second stream with no request of its own is not guessed', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    hls(f, 'a', video);
    f.play(video);
    f.open(video, 'blob:https://site.test/worker-made');
    f.play(video);
    assert.deepStrictEqual(f.last(), [[], []]);
  });

  check('a renewed playlist address is the one that is named', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    for (const token of ['old', 'new']) {
      f.open(video, 'blob:https://site.test/' + token);
      f.load([cdn + 'v/master.m3u8?token=' + token, HLS]);
      f.load([cdn + 'v/720/index.m3u8?token=' + token, HLS], [cdn + 'v/720/1.ts']);
      f.play(video);
      assert.deepStrictEqual(f.last(), [[], [cdn + 'v/master.m3u8?token=' + token]]);
      video.paused = true;
      f.fire(video, 'emptied');
      f.tick(3000);
    }
  });
  check('a live playlist asked for with a new query each time is one playlist', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    f.open(video, 'blob:https://site.test/live');
    for (let i = 0; i < 60; i++) f.load([cdn + 'live/index.m3u8?part=' + i, HLS], [cdn + 'live/s' + i + '.ts']);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[], [cdn + 'live/index.m3u8?part=0']]);
    video.paused = true;
    f.fire(video, 'emptied');
    hls(f, 'next', video);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[], [cdn + 'next/master.m3u8']]);
  });
  check('two videos at one path: the one fetched ahead does not take the name', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    f.open(video, 'blob:https://site.test/one');
    f.load([cdn + 'v/list.m3u8?id=1', HLS]);
    f.load([cdn + 'v/one/index.m3u8', HLS]);
    f.load([cdn + 'v/list.m3u8?id=2', HLS]);
    f.load([cdn + 'v/two/index.m3u8', HLS]);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[], [cdn + 'v/list.m3u8?id=1']]);
  });
  check('a segment after competing playlist requests does not name the last query', () => {
    for (const queries of [['?id=one', '?id=two'], ['?range=1-10', '?range=2-11'], ['?bytes=1-10', '?bytes=2-11'], ['', '?']]) {
      for (const order of [queries, [...queries].reverse()]) {
        for (const prefetched of [false, true]) {
          const frame = openFrame(assemble), video = media('VIDEO', '');
          if (prefetched) frame.load([cdn + 'v/list.m3u8' + order[0], HLS]);
          frame.open(video, 'blob:https://site.test/ambiguous');
          for (const query of prefetched ? order.slice(1) : order) frame.load([cdn + 'v/list.m3u8' + query, HLS]);
          frame.load([cdn + 'v/one/seg1.ts']);
          frame.play(video);
          assert.deepStrictEqual(frame.last() ?? [[], []], [[], []]);
        }
      }
    }
  });
  const atRoot = (playlists, requests, type = HLS) => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    f.open(video, 'blob:https://site.test/root');
    for (const name of playlists) f.load([cdn + name, type]);
    for (const name of requests) f.load([cdn + name]);
    f.play(video);
    return f.last() ?? [[], []];
  };
  check('a playlist at the root of its host is named by segments that carry its name', () => {
    for (const name of ['live0.ts', 'live_001.ts', 'live-1700000000.m4s', 'live/12.ts']) assert.deepStrictEqual(atRoot(['live.m3u8'], [name]), [[], [cdn + 'live.m3u8']], name);
    assert.deepStrictEqual(atRoot(['cam1.m3u8?t=1'], ['cam1-7.ts?t=1']), [[], [cdn + 'cam1.m3u8?t=1']]);
    assert.deepStrictEqual(atRoot(['live.mpd'], ['live_1.m4s'], 'application/dash+xml'), [[cdn + 'live.mpd'], []]);
  });
  check('at the root, what belongs to another stream or to the page proves nothing', () => {
    const others = ['other0.ts', 'other/1.ts', 'seg1.ts', 'lively1.ts', 'live-2-1.ts', 'live%20two1.ts', 'live/other/1.ts', 'live/status.json', 'live1.json', 'live.ts', 'LIVE1.ts'];
    for (const name of others) assert.deepStrictEqual(atRoot(['live.m3u8'], [name]), [[], []], name);
    assert.deepStrictEqual(atRoot(['cam1.m3u8'], ['cam123.ts']), [[], []], 'segment 3 of cam12, or 23 of cam1');
    assert.deepStrictEqual(atRoot(['.m3u8'], ['1.ts']), [[], []]);
  });
  check('asking for a playlist again is no segment of it', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    f.open(video, 'blob:https://site.test/plain');
    f.load([cdn + 'v/plain', HLS]);
    f.load([cdn + 'v/plain?again=1']);
    f.play(video);
    assert.deepStrictEqual(f.last() ?? [[], []], [[], []]);
  });
  check('two playlists at the root: neither takes a segment both could own, nor the name while the other is open', () => {
    assert.deepStrictEqual(atRoot(['live.m3u8', 'live2.m3u8'], ['live21.ts']), [[], []]);
    assert.deepStrictEqual(atRoot(['live.m3u8', 'other.m3u8'], ['live1.ts']), [[], []]);
    assert.deepStrictEqual(atRoot(['live.m3u8', 'live/master.m3u8'], ['live/1.ts']), [[], []]);
  });
  check('a playlist at the root still folds no other playlist, as in the tray', () => {
    assert.deepStrictEqual(atRoot(['live.m3u8', 'v/master.m3u8'], ['v/720/1.ts']), [[], []]);
    assert.deepStrictEqual(atRoot(['live.m3u8', 'live/1.m3u8'], []), [[], []]);
  });
  check('a playlist with no request below it is not guessed, even when it is the only one', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    f.load([cdn + 'preview/x.m3u8', HLS]);
    f.open(video, 'blob:https://site.test/other');
    f.load(['https://seg.test/1.m4s']);
    f.play(video);
    assert.deepStrictEqual(f.last() ?? [[], []], [[], []]);
  });
  check('a playlist nobody claimed leaves another one unnamed, before or after it', () => {
    for (const order of [['a', 'b'], ['b', 'a']]) {
      const f = openFrame(assemble), video = media('VIDEO', '');
      f.open(video, 'blob:https://site.test/a');
      for (const name of order) {
        f.load([cdn + name + '/master.m3u8', HLS]);
        // The segments of the first stream live somewhere else, so nothing tells it apart from one fetched ahead.
        f.load(name === 'a' ? ['https://seg.test/1.jpg'] : [cdn + 'b/720/index.m3u8', HLS]);
      }
      f.play(video);
      f.load([cdn + 'b/720/1.ts']);
      f.pause(video);
      f.play(video);
      assert.deepStrictEqual(f.last() ?? [[], []], [[], []]);
    }
  });
  check('a stream given up before it played does not block the next one', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    hls(f, 'a', video);
    f.fire(video, 'emptied');
    hls(f, 'b', video);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[], [cdn + 'b/master.m3u8']]);
  });
  check('a player is named at its first play, so what the page fetched before its own playlist is no name', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    f.open(video, 'blob:https://site.test/main');
    f.load([cdn + 'preview/master.m3u8', HLS]);
    f.load([cdn + 'preview/360/index.m3u8', HLS]);
    f.tick(5000);
    f.load([cdn + 'main/master.m3u8', HLS]);
    f.load([cdn + 'main/720/index.m3u8', HLS]);
    f.play(video);
    assert.deepStrictEqual(f.last() ?? [[], []], [[], []]);
  });

  console.log('pages with many players');
  check('32 clips that never played leave room for the one that does, and for a stream', () => {
    const f = openFrame(assemble);
    for (let i = 0; i < 40; i++) f.fire(media('VIDEO', cdn + 'p' + i + '.mp4'), 'loadstart');
    f.play(media('VIDEO', cdn + 'main.mp4'));
    assert.deepStrictEqual(f.last(), [[cdn + 'main.mp4'], []]);
    const video = media('VIDEO', '');
    hls(f, 'a', video);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[cdn + 'main.mp4'], [cdn + 'a/master.m3u8']]);
  });
  check('clips that played and stopped make room again', () => {
    const f = openFrame(assemble);
    for (let i = 0; i < 40; i++) { const clip = media('VIDEO', cdn + 'p' + i + '.mp4'); f.play(clip); f.pause(clip); }
    const video = media('VIDEO', '');
    hls(f, 'a', video);
    f.play(video);
    assert.deepStrictEqual(f.last(), [[], [cdn + 'a/master.m3u8']]);
  });
  check('a player over the limit is marked once others go', () => {
    const f = openFrame(assemble), wall = [];
    for (let i = 0; i < 32; i++) { wall.push(media('VIDEO', 'blob:https://site.test/w' + i)); f.fire(wall[i], 'loadstart'); }
    const main = media('VIDEO', cdn + 'main.mp4');
    f.play(main);
    assert.deepStrictEqual(f.said, []);
    for (const v of wall) v.isConnected = false;
    f.fire(wall[0], 'emptied');
    f.tick(5000);
    assert.deepStrictEqual(f.last(), [[cdn + 'main.mp4'], []]);
  });
  check('a camera or worker stream is not the address its element had before', () => {
    const f = openFrame(assemble);
    const video = media('VIDEO', '', { src: cdn + 'loop.mp4', srcObject: {}, getAttribute: (a) => (a === 'src' ? cdn + 'loop.mp4' : null) });
    f.play(video);
    assert.deepStrictEqual(f.last() ?? [[], []], [[], []]);
    const stream = media('VIDEO', '');
    hls(f, 'a', stream);
    f.play(stream);
    assert.deepStrictEqual(f.last() ?? [[], []], [[], []], 'two players of unknown source');
  });

  console.log('two players');
  check('two files: only the one that plays', () => {
    const f = openFrame(assemble), one = media('VIDEO', cdn + 'one.mp4'), two = media('VIDEO', cdn + 'two.mp4');
    f.fire(one, 'loadedmetadata');
    f.fire(two, 'loadedmetadata');
    f.play(two);
    assert.deepStrictEqual(f.last(), [[cdn + 'two.mp4'], []]);
    f.play(one);
    f.pause(two);
    assert.deepStrictEqual(f.last(), [[cdn + 'one.mp4'], []]);
  });
  check('two streams loaded together: neither is named', () => {
    const f = openFrame(assemble), one = media('VIDEO', ''), two = media('VIDEO', '');
    hls(f, 'a', one);
    hls(f, 'b', two);
    f.fire(one, 'loadedmetadata');
    f.fire(two, 'loadedmetadata');
    f.play(two);
    assert.deepStrictEqual(f.last() ?? [[], []], [[], []]);
  });
  check('a stream named while alone keeps its name when a second player joins', () => {
    const f = openFrame(assemble), one = media('VIDEO', ''), two = media('VIDEO', '');
    hls(f, 'a', one);
    f.play(one);
    hls(f, 'b', two);
    f.play(two);
    assert.deepStrictEqual(f.last(), [[], [cdn + 'a/master.m3u8']]);
    f.pause(one);
    assert.deepStrictEqual(f.last(), [[], []]);
  });

  console.log('old WebViews');
  check('the script for the page\'s own world has no playback code', () => {
    assert.ok(/private fun playing\(obj: String\) = if \(obj == WORLD_OBJECT\) PLAYING_JS else ""/.test(pageScan));
    const video = media('VIDEO', cdn + 'clip.mp4');
    const f = openFrame(assemble, pageObject);
    f.play(video);
    assert.deepStrictEqual(f.said, []);
    assert.deepStrictEqual(Object.keys(f.docOn).sort(), ['loadedmetadata', 'play']);
    assert.deepStrictEqual(Object.keys(video.on), []);
  });

  console.log('address changes and frames that go');
  check('a frame whose player goes on reports again for the new address', () => {
    for (const message of ['B', 'history:B']) {
      const f = openFrame(assemble), video = media('VIDEO', '');
      hls(f, 'a', video);
      f.play(video);
      f.tell(message);
      f.tick(5000);
      assert.deepStrictEqual(f.said.map((m) => m.n), ['A', 'B']);
      assert.deepStrictEqual(f.last(), [[], [cdn + 'a/master.m3u8']]);
    }
  });
  check('the main frame reports again once it confirmed the new address', () => {
    const f = openFrame(assemble, 'maglevSniff', 'bind:A:/watch/1', true), video = media('VIDEO', cdn + 'clip.mp4');
    f.play(video);
    f.go('/watch/2');
    f.tick(5000);
    assert.strictEqual(f.said.length, 1);
    f.tell('history:bind:B:/watch/2');
    f.tick(5000);
    assert.deepStrictEqual(f.said.map((m) => [m.n, m.u]), [['A', [cdn + 'clip.mp4']], ['B', [cdn + 'clip.mp4']]]);
  });
  check('a frame with nothing playing stays quiet, and the same address asks nothing', () => {
    const f = openFrame(assemble), video = media('VIDEO', cdn + 'clip.mp4');
    f.tell('B');
    f.tick(5000);
    assert.deepStrictEqual(f.said, []);
    f.play(video);
    f.tell('B');
    f.tick(5000);
    assert.strictEqual(f.said.length, 1);
  });
  check('only the main frame says when its document began', () => {
    const from = Date.now(), { ready, began, at } = openFrame(assemble, 'maglevSniff', 'A', true).other[0];
    assert(ready === true && Number.isInteger(began) && began >= from && began <= Date.now());
    assert(/^https:\/\/[^#]+$/.test(at), 'and at which address: ' + at);
    assert.deepStrictEqual(openFrame(assemble).other[0], { ready: true });
  });
  check('a frame that goes says so, and reports again if it comes back', () => {
    const f = openFrame(assemble), video = media('VIDEO', cdn + 'clip.mp4');
    f.play(video);
    f.window('pagehide');
    f.fire(video, 'playing');
    f.tick(5000);
    assert.deepStrictEqual(f.other, [{ ready: true }, { gone: true }]);
    assert.strictEqual(f.said.length, 1);
    f.window('pageshow');
    f.tell('B');
    f.tick(5000);
    assert.deepStrictEqual(f.last(), [[cdn + 'clip.mp4'], []]);
  });

  console.log('a page that starts and stops players all the time');
  check('a burst is one message with the state it ended in', () => {
    const f = openFrame(assemble), video = media('VIDEO', cdn + 'clip.mp4', { readyState: 4 });
    for (let i = 0; i < 41; i++) { video.paused = i % 2 === 1; f.fire(video, video.paused ? 'pause' : 'play'); }
    f.tick(5000);
    assert.deepStrictEqual(f.said.map((m) => [m.u, m.s]), [[[cdn + 'clip.mp4'], []]]);
  });
  check('a player that fails loses its mark', () => {
    const f = openFrame(assemble), video = media('VIDEO', cdn + 'clip.mp4');
    f.play(video);
    video.error = { code: 2 };
    f.fire(video, 'error');
    f.tick(5000);
    assert.deepStrictEqual(f.last(), [[], []]);
  });
  check('endless toggling sends at most one message a second', () => {
    const f = openFrame(assemble), video = media('VIDEO', cdn + 'clip.mp4', { readyState: 4 });
    for (let i = 0; i < 1000; i++) { video.paused = i % 2 === 1; f.fire(video, video.paused ? 'pause' : 'play'); f.tick(7); }
    assert.ok(f.said.length >= 1 && f.said.length <= 8, f.said.length + ' messages in 7 seconds');
  });
  check('a pause that is taken back at once says nothing, and nothing runs while a video plays on', () => {
    const f = openFrame(assemble), video = media('VIDEO', '');
    hls(f, 'a', video);
    f.play(video);
    video.paused = true; f.fire(video, 'pause');
    video.paused = false; f.fire(video, 'play');
    f.tick(5000);
    assert.strictEqual(f.said.length, 1);
    for (let i = 0; i < 50; i++) f.load([cdn + 'a/720p/seg' + i + '.ts']);
    assert.strictEqual(f.timers.length, 0, 'a timer is left running');
    assert.strictEqual(f.said.length, 1);
  });
  check('a report always fits: an address with no room is left out, the others stay', () => {
    const f = openFrame(assemble);
    for (let i = 0; i < 9; i++) f.play(media('VIDEO', cdn + i + '.mp4?k=' + 'x'.repeat(i < 6 ? 1900 : 10)));
    assert.ok(f.said.every((m) => JSON.stringify(m).length <= 8 * 1024), 'a message is too big for the app');
    const names = f.last()[0].map((u) => u[cdn.length]);
    assert.deepStrictEqual(names, ['0', '1', '2', '6', '7', '8']);
  });

  console.log('the row the tray marks');
  {
    const { playingIds } = await import('../components/browser/nowPlaying.ts');
    const { visibleFound } = await import('../components/browser/foundDismiss.ts');
    const page = 'https://site.test/watch/1';
    const row = (id, url, stream = 'hls', name = url.split('/').pop()) => ({ id, url, stream, name, kind: 'video', mime: null, ext: null, size: null, width: null, height: null, source: 'network', pageUrl: page, pageTitle: '' });
    const requestId = (url) => createHash('sha256').update(url.split('#')[0]).digest('hex').slice(0, 16);
    const playback = ({ urls = [], streams = [] }) => ({
      ids: urls.map(requestId), streamIds: streams.map(requestId),
    });
    const ids = (found, playing, dismissed = new Set()) => {
      const nativeId = (item) => requestId(item.url);
      const oldIds = new Map(found.map((item) => [item.id, nativeId(item)]));
      const native = found.map((item) => ({ ...item, id: nativeId(item), partOf: oldIds.get(item.partOf) }));
      const shown = visibleFound(native, new Set([...dismissed].map((id) => oldIds.get(id))));
      return [...playingIds(native, shown, playback(playing))].map((id) => found.find((item) => nativeId(item) === id)?.id);
    };
    const master = row('m', cdn + 'v/master.m3u8'), low = { ...row('l', cdn + 'v/360/index.m3u8'), partOf: 'm' }, high = { ...row('h', cdn + 'v/1080/index.m3u8'), partOf: 'm' };
    const clip = row('c', cdn + 'clip.mp4', null), song = row('s', cdn + 'song.mp3', null);
    check('different signed requests never mark the other visible stream', () => {
      const first = row('first', cdn + 'v/list.m3u8?utm_source=one&sig=a%2Fb&&');
      const second = row('second', cdn + 'v/list.m3u8?utm_source=two&sig=a%2Fb&&');
      assert.deepStrictEqual(ids([first, second], { urls: [second.url] }), ['second']);
      assert.deepStrictEqual(ids([first, second], { urls: [first.url] }), ['first']);
      assert.deepStrictEqual(ids([first, second], { urls: [second.url.replace('%2F', '%2f')] }), []);
      assert.deepStrictEqual(ids([first, second], { urls: [second.url.replace('&&', '&')] }), []);
      assert.deepStrictEqual(ids([first, second], { urls: [second.url] }, new Set(['second'])), []);
    });
    check('delivery parameters and query order are part of the playing request', () => {
      const one = row('one', cdn + 'v/list.m3u8?channel=one&_HLS_msn=1');
      const two = row('two', cdn + 'v/list.m3u8?channel=one&_HLS_msn=2');
      assert.deepStrictEqual(ids([one, two], { urls: [two.url] }), ['two']);
      assert.deepStrictEqual(ids([one, two], { urls: [cdn + 'v/list.m3u8?_HLS_msn=2&channel=one'] }), []);
      assert.deepStrictEqual(ids([one, two], { urls: [two.url + '#section'] }), ['two']);
    });
    check('an address listed in incompatible categories is not guessed', () => {
      const stream = row('stream', cdn + 'v/list.m3u8?sig=one');
      const file = row('file', stream.url, null);
      assert.deepStrictEqual(ids([stream, file], { urls: [stream.url] }), []);
    });
    check('a master, and any variant of it, marks the one visible row', () => {
      for (const url of [master.url, low.url, high.url]) assert.deepStrictEqual(ids([master, low, high, clip], { streams: [url] }), ['m']);
      assert.deepStrictEqual(ids([master, low, high, clip], { streams: [cdn + 'v/480/index.m3u8'] }), []);
      assert.deepStrictEqual(ids([master, low, high], { urls: [low.url] }), ['m']);
    });
    check('a playlist in the folder of another film leaves both unmarked', () => {
      // The page names the first playlist of a folder for every player below it, so which film plays is a guess.
      const ident = row('i', cdn + 'v/ident.m3u8'), part = { ...high, partOf: 'm' };
      assert.deepStrictEqual(ids([ident, master, part], { streams: [ident.url] }), []);
      assert.deepStrictEqual(ids([ident, master, part], { urls: [ident.url] }), ['i']);
      assert.deepStrictEqual(ids([ident, master], { streams: [ident.url] }), []);
    });
    check('inferred playback stays unmarked when two requests share the playlist path', () => {
      for (const key of ['id', 'range', 'bytes']) {
        const first = row('a', cdn + 'v/list.m3u8?' + key + '=1');
        const second = row('b', cdn + 'v/list.m3u8?' + key + '=2');
        for (const items of [[first, second], [second, first]]) {
          assert.deepStrictEqual(ids(items, { streams: [first.url] }), []);
          assert.deepStrictEqual(ids(items, { streams: [second.url] }), []);
          assert.deepStrictEqual(ids(items, { urls: [first.url] }), ['a']);
          assert.deepStrictEqual(ids(items, { streams: [first.url] }, new Set(['b'])), []);
        }
      }
    });
    check('an unlisted master does not guess which variant plays', () => {
      assert.deepStrictEqual(ids([low], { streams: [master.url] }), []);
      const apart = [row('x', cdn + 'v/one/a.m3u8'), row('y', cdn + 'v/two/b.m3u8')];
      assert.deepStrictEqual(ids(apart, { streams: [master.url] }), []);
    });
    check('an unlisted unrelated stream never marks a row by folder', () => {
      assert.deepStrictEqual(ids([master], { streams: [cdn + 'v/other.m3u8'] }), []);
    });
    check('opaque addresses stay separate when the playing film is ambiguous', () => {
      const old = row('o', cdn + 'uwu/v1.abcdefgh', 'hls', 'Episode 1'), fresh = row('n', cdn + 'uwu/v1.ijklmnop', 'hls', 'Episode 1');
      assert.deepStrictEqual(ids([old, fresh], { streams: [old.url] }), []);
    });
    check('an unobserved file request cannot mark a similar row', () => {
      assert.deepStrictEqual(ids([clip], { urls: [clip.url + '?range=0-99'] }), []);
      const shared = row('u', clip.url + '?utm_source=x', null);
      assert.deepStrictEqual(ids([clip, shared], { urls: [shared.url] }), []);
    });
    check('a file marks its own row only, however the address was shared', () => {
      assert.deepStrictEqual(ids([clip, song, master], { urls: [clip.url + '#t=3'] }), ['c']);
      const shared = row('u', clip.url + '?utm_source=x', null);
      assert.deepStrictEqual(ids([clip, shared], { urls: [shared.url] }), []);
      assert.deepStrictEqual(ids([master], { urls: [cdn + 'v/clip.mp4'] }), []);
    });
    check('a removed row is not marked, and its mark does not move to another', () => {
      assert.deepStrictEqual(ids([master, low, clip], { streams: [low.url] }, new Set(['m'])), []);
    });
    check('range and bytes requests mark only their exact listed ID', () => {
      const requests = ['', '?range=1-10', '?range=2-11', '?bytes=1-10', '?bytes=2-11',
        '?range=1-10&bytes=4-9', '?bytes=4-9&range=1-10'];
      for (const first of requests) {
        const firstRow = row(requestId(clip.url + first), clip.url, null);
        for (const second of requests.filter((query) => query !== first)) {
          const secondRow = row(requestId(clip.url + second), clip.url, null);
          for (const found of [[firstRow], [firstRow, secondRow]]) {
            const shown = visibleFound(found, new Set());
            assert.deepStrictEqual([...playingIds(found, shown, playback({ urls: [clip.url + first] }))], [firstRow.id]);
            assert.deepStrictEqual([...playingIds(found, shown, playback({ urls: [clip.url + second] }))], []);
          }
        }
      }
    });
    check('a redirect or another path cannot alias a request with the same filename', () => {
      assert.deepStrictEqual(ids([clip], { urls: ['https://redirect.test/clip.mp4'] }), []);
      assert.deepStrictEqual(ids([clip], { urls: [cdn + 'other/clip.mp4'] }), []);
    });
    check('a long list reads each address once', () => {
      let reads = 0;
      const many = Array.from({ length: 500 }, (_, i) => {
        const url = cdn + 'f/' + i + '.mp4?tok=' + 'x'.repeat(200);
        return Object.defineProperty(row(requestId(url), url, null), 'url', { get() { reads++; return url; } });
      });
      const listed = [...many];
      const urls = Array.from({ length: 40 }, (_, i) => cdn + 'f/' + i * 10 + '.mp4?tok=' + 'x'.repeat(200));
      assert.strictEqual(playingIds(many, listed, playback({ urls, streams: urls })).size, 40);
      assert.ok(reads <= 500 * 6, reads + ' reads for 500 rows');
    });
    check('nothing playing marks nothing', () => {
      assert.deepStrictEqual(ids([master, clip], {}), []);
      assert.strictEqual(playingIds([master], [master], null).size, 0);
    });
  }

  console.log('animation');
  const nowPlaying = await import('../components/browser/nowPlaying.ts');
  check('only playing rows on screen move, and a scroll that changes none of them redraws nothing', () => {
    const { movingIds, NONE_PLAYING } = nowPlaying;
    const first = movingIds(new Set(['a', 'b']), new Set(['b', 'c']), NONE_PLAYING);
    assert.deepStrictEqual([...first], ['b']);
    assert.strictEqual(movingIds(new Set(['b', 'a']), new Set(['b', 'd']), first), first);
    assert.deepStrictEqual([...movingIds(new Set(['a', 'b']), new Set(['a', 'b']), first)].sort(), ['a', 'b']);
    assert.strictEqual(movingIds(new Set(['a']), new Set(), NONE_PLAYING), NONE_PLAYING);
    assert.strictEqual(movingIds(new Set(), new Set(['a']), first).size, 0);
  });

  console.log('contracts');
  const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  const view = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
  const binding = read('modules/maglev-engine/src/MaglevBrowser.tsx');
  const tabView = read('components/browser/TabWebView.tsx');
  const tabData = read('utils/browser/tabData.ts');
  const browser = read('app/browser.tsx');
  const tray = ['FoundTray.tsx', 'FoundRows.tsx', 'FoundRow.tsx', 'FoundChips.tsx', 'FoundFilterSheet.tsx', 'useFoundList.ts'].map((n) => read('components/browser/' + n)).join('\n');
  const doc = read('handbook/engine-boundary.md');
  const copy = read('constants/copy.ts');
  const body = (name) => view.match(new RegExp('^    private fun ' + name + '\\([\\s\\S]*?^    }', 'm'))?.[0] ?? '';

  check('handbook/engine-boundary.md documents onPlayingMedia', () => {
    assert.ok(doc.includes('onPlayingMedia'), 'missing onPlayingMedia');
    assert.ok(doc.includes('`{ documentId, ids: string[], streamIds: string[] }`'), 'missing payload shape');
  });
  check('a playback report is read with a cap and normalized addresses', () => {
    assert.ok(/MAX_PLAYING_URLS\s*=\s*10/.test(pageScan), 'MAX_PLAYING_URLS missing');
    assert.ok(/"p"\s*->/.test(pageScan), '"p" branch missing in parse');
    assert.ok(/raw\.length <= PageScan\.MAX_URL_CHARS/.test(pageScan) && /FoundClassifier\.normalize\(raw\)/.test(pageScan), 'address checks missing');
  });
  check('the bridge derives playing IDs using the full found request address', () => {
    assert.match(body('tellPlaying'), /FoundClassifier\.requestAddress[\s\S]*FoundClassifier::idOf/);
    assert.match(body('tellPlaying'), /"ids" to [^,]+now\.urls[\s\S]*"streamIds" to [^,]+now\.streams/);
  });
  check('a request never touches what plays', () => {
    assert.ok(body('noteNetwork').length > 500 && body('onSniffMessage').length > 500);
    assert.ok(!/playing/i.test(body('noteNetwork')), 'noteNetwork changes playback');
    assert.strictEqual((view.match(/playing\.report\(/g) || []).length, 1);
    assert.ok(/playing\.report\(reply, m\.playing\)/.test(body('onSniffMessage')), 'a report must belong to its own frame channel');
  });
  check('network and response reports share admission without stopping requests or playback', () => {
    const network = body('noteNetwork'), sniff = body('onSniffMessage'), reset = body('resetPageState');
    assert.ok(/if \(c\.stream != null\) \{\s+if \(synchronized\(tracker\) \{ addStream\(item\) \}\) scheduleFlush\(\)\s+return/.test(network));
    assert.ok(/sniffDocument != documentId[\s\S]*addStream\(item\)/.test(sniff) && /manifestAdmissions\.admit\(item\.url/.test(body('addStream')));
    assert.ok(sniff.indexOf('playing.report(reply, m.playing)') < sniff.indexOf('addStream(item)'));
    assert.ok(reset.indexOf('manifestAdmissions.clear()') < reset.indexOf('noteNetwork(early.url'));
    assert.ok(/noteNetwork\(url, request\.requestHeaders[\s\S]*?return null/.test(view));
  });
  check('a new document drops every report and the event names its document', () => {
    assert.ok(/"onPlayingMedia"/.test(mod) && /private val onPlayingMedia by EventDispatcher/.test(view));
    assert.ok(/playing\.clear\(\)/.test(body('newNonce')) && /playing\.clear\(\)/.test(body('tearDown')));
    assert.ok(/"documentId" to documentId/.test(body('tellPlaying')));
    assert.ok(/data\.playing\?\.documentId === page\?\.documentId/.test(browser));
  });
  check('a late report cannot replace the current document’s playback state', () => {
    const handler = /onPlayingMedia: (\(id, e\) => \{[\s\S]*?^    \}),/m.exec(browser)?.[1];
    const current = { documentId: 'new', ids: ['now'], streamIds: [] };
    const data = { page: { documentId: 'new' }, playing: null };
    const onPlayingMedia = new Function('patch', 'return ' + handler)((id, update) => update(data));
    onPlayingMedia('tab', current);
    onPlayingMedia('tab', { documentId: 'old', ids: ['then'], streamIds: [] });
    assert.strictEqual(data.playing, current);
  });
  check('the tray hears of playback at most once per wait, and never from the page itself', () => {
    assert.ok(/removeCallbacks\(playingRunnable\)\s*mainHandler\.postAtTime\(playingRunnable, playingTold \+ StreamSniff\.PLAYING_WAIT_MS\)/.test(body('schedulePlaying')));
    assert.ok(/playing\.change\(\) \?: return\s*playingTold = SystemClock\.uptimeMillis\(\)/.test(body('tellPlaying')));
    assert.strictEqual((view.match(/(?<!fun )tellPlaying\(\)/g) || []).length, 1, 'only the timer may tell the app');
    assert.ok(/if \(!legacySniff && reply in sniffers\) \{\s*playing\.report/.test(body('onSniffMessage')));
  });
  check('a crashed page has no playing media left', () => {
    assert.ok(/onCrashed: \(id\) => patch\(id, \(d\) => \{\s*d\.crashed = true;[\s\S]{0,120}?d\.playing = null;\s*\}\)/.test(browser));
  });
  check('test-browser-playing.js is registered in package.json and scripts/run-checks.js', () => {
    const pkg = JSON.parse(read('package.json'));
    assert.ok(pkg.scripts.test.includes('node scripts/test-browser-playing.js'), 'missing from package.json test script');
    assert.ok(/^test-browser-playing\|browser\|/m.test(read('scripts/run-checks.js')), 'missing from scripts/run-checks.js DESCRIPTIONS');
  });
  check('PlayingMediaTest.kt exists', () => {
    assert.ok(fs.existsSync(path.join(root, 'modules/maglev-engine/android/src/test/java/com/maglev/engine/browser/PlayingMediaTest.kt')));
  });
  check('MaglevBrowser.tsx, TabWebView.tsx, tabData.ts and browser.tsx wire onPlayingMedia', () => {
    assert.ok(/export type BrowserPlayingMediaEvent = \{ documentId\?: string; ids: string\[\]; streamIds: string\[\] \}/.test(binding));
    assert.ok(/onPlayingMedia\?:/.test(binding));
    assert.ok(/onPlayingMedia\(id: string, e: BrowserPlayingMediaEvent\): void/.test(tabView));
    assert.ok(/playing: BrowserPlayingMediaEvent \| null/.test(tabData));
    assert.ok(/onPlayingMedia:\s*\(id, e\)/.test(browser));
    assert.ok(/playingIds=\{playing\}/.test(browser));
  });
  check('FoundTray.tsx renders PlayingBars, respects reduce motion, highlights icon and announces Playing', () => {
    assert.ok(/playingIds\?:/.test(tray) && /playing=\{playingIds\.has\(item\.id\)\}/.test(tray));
    assert.ok(/function PlayingBars/.test(tray));
    assert.ok(/useMotion\(\)/.test(tray) && /m\.disabled/.test(tray));
    assert.ok(/name="play"/.test(tray));
    assert.ok(/alpha\(c\.accent/.test(tray) && /borderColor: c\.accent/.test(tray));
    assert.ok(/playing && !selecting && styles\.thumbPlaying/.test(tray));
    assert.ok(/foundTray\.playing/.test(tray) && /playing:\s*'Playing'/.test(copy));
  });
  check('Maglev leaves nothing on the page to notice', () => {
    assert.ok(!/__maglev_recheck|dispatchEvent|new (?:Custom)?Event\(/.test(playingJs + view + sniffJs), 'the page could see an event');
    assert.ok(!/setAttribute|dataset|window\.\w+ =|MutationObserver/.test(playingJs), 'the playback part must only read');
  });
  check('every frame channel is asked again, and a frame that goes takes its mark along', () => {
    assert.ok(/for \(\(reply, main\) in sniffers\) bindSniffer\(reply, main\)/.test(body('bindSniffers')));
    assert.ok(/resetPageState\(movedTo = url\)\s*emitPage\(\)[\s\S]*?bindSniffers\(\)/.test(view));
    assert.ok(/"gone":true[\s\S]{0,140}?playing\.gone\(reply\)\s*letGo\(carried\.gone\(reply\)\)\s*schedulePlaying\(\)\s*return/.test(body('onSniffMessage')));
  });

  check('bars move only in a playing row on screen, any other playing row has a still icon', () => {
    assert.ok(/playing \? \(\s*moving \? <PlayingBars[^>]*\/> : <PixelIcon name="play"/.test(tray));
    assert.ok(/moving=\{moving\.has\(item\.id\)\}/.test(tray) && /onViewableItemsChanged=\{onViewable\}/.test(tray));
    assert.ok(/const onViewable = useCallback\([\s\S]*?\[sync, firstVisible\]\)/.test(tray), 'a FlatList refuses a handler that changes');
  });

  if (failed) {
    console.error('\n' + failed + ' failed');
    process.exit(1);
  }
  console.log('\nall ok');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
