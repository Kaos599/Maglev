#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function main() {
  const requests = [], previews = [];
  let generation = 0, queued = null;
  const canary = 'https://secret.invalid/private?token=do-not-show';
  const failure = { ok: false, code: 'STREAM_UNSUPPORTED', mediaStage: 'quality', mediaReason: 'nested', debugMessage: canary };
  let response = failure;
  const expired = 'https://example.invalid/channel/live.m3u8?exp=1700000000&sig=aaaaaaaaaaaaaaaa';
  const renewed = 'https://example.invalid/channel/live.m3u8?exp=1800000000&sig=bbbbbbbbbbbbbbbb';
  let refreshed = renewed;
  const app = createApp({
    params: { url: 'https://example.invalid/live.m3u8', from: 'add-torrent' },
    extraSlots: ['headerActions', 'titleSlot'],
    engine: { getNetworkState: async () => ({ ok: true, connected: true, metered: true }), resolveFreshStreamLink: async () => ({ ok: true, url: refreshed, userAgent: 'test' }),
      probeStream: async (url, options) => {
        requests.push(options.mediaDiagnostics);
        return url === expired ? { ok: false, code: 'LINK_REFUSED', httpStatus: 403 } : response;
      } },
    stubs: {
      'components/browser/FoundDownload': { streamHeaders: async () => ({ Cookie: 'browser-only' }), privateRefusalText: async () => null },
      'expo-modules-core': {
        Platform: { OS: 'android' }, requireNativeViewManager: () => 'View',
        requireOptionalNativeModule: name => name === 'MaglevDebug' ? { debugLevel: () => 1 } : name === 'MaglevEngine' ? {
          getLinkHeaders: async () => ({}),
          streamPreviewToken: () => ++generation,
          previewStream: async (...args) => {
            previews.push(args);
            if (queued) await queued;
            if (args[1] === 'dash') throw Error(canary);
          },
        } : null,
      },
    },
  });
  const { React } = app;
  const { FoundTray } = app.use('components/browser/FoundTray');
  app.use('utils/browser/tabData').getTabData('t');
  const button = (label) => app.find('Button', (p) => p.label === label);
  const missing = 'Missing a video?';
  const why = 'Why did this fail?';
  const tray = (items, mediaDiagnostics) => React.createElement(FoundTray, { tab: 't', visible: true, items, mediaDiagnostics });
  const video = { id: '1', url: 'https://example.invalid/movie.m3u8', name: 'movie.m3u8', kind: 'video', ext: 'm3u8', stream: 'hls', source: 'page' };
  try {
    await app.mount(tray([], false));
    assert(!button(missing));
    await app.show(tray([], true));
    assert(button(missing), 'empty list offers local explanation');
    assert(!app.text.includes('No video link'));
    await app.run(button(missing).onPress);
    assert.match(app.text, /No video link/);
    await app.show(tray([video], true));
    assert(!button(missing));
    const doc = { ...video, id: 'doc', url: 'https://example.invalid/file.pdf', name: 'file.pdf', kind: 'document', ext: 'pdf', stream: null };
    await app.show(tray([{ ...doc, private: true }], true));
    assert(!button(missing), 'no explanations for a leftover private item');
    await app.show(tray([doc], true));
    assert(button(missing), 'a list of documents still offers video help');
    await app.show(tray([doc, video], true));
    await app.run(app.find('IconButton', p => p.icon === 'search').onPress);
    await app.run(() => app.find('TextField', p => p.leadingIcon === 'search').onChangeText('file.pdf'));
    await app.run(button(missing).onPress);
    assert.match(app.text, /video or stream is hidden/);
    assert.deepEqual(requests, []);

    const { StreamSheet } = app.use('components/browser/StreamSheet');
    const sheet = (item, props = {}) => React.createElement(StreamSheet, { item, allowLivePlayback: props.mediaDiagnostics !== false, mediaDiagnostics: true, userAgent: 'test', onClose: () => {}, ...props });
    await app.show(sheet(video));
    assert.deepEqual(requests, [true]);
    assert(button(why), 'failed playlist offers an explanation');
    assert(!app.text.includes('another quality list'));
    await app.run(button(why).onPress);
    assert.match(app.text, /Video quality.*another quality list/);
    assert(!app.text.includes(canary));
    await app.show(sheet(video, { pageLeft: true }));
    assert(!button(why));
    assert(!app.text.includes('another quality list'));
    assert.deepEqual(requests, [true]);
    for (const props of [{ private: true }, { session: 'private-session' }]) {
      await app.show(sheet({ ...video, ...props }));
      assert(!button(why));
      assert.equal(requests.at(-1), false);
    }
    response = { ...failure, mediaStage: 'root', mediaReason: 'page' };
    await app.show(sheet(video, { mediaDiagnostics: false }));
    assert(!button(why));
    assert.equal(requests.at(-1), false);
    await app.show(sheet({ ...video, id: '2' }));
    await app.run(button(why).onPress);
    assert.match(app.text, /Playlist.*web page/);
    assert(button('Close') && !button('Try again'));
    response = { ...failure, code: 'HTTP_STATUS', mediaReason: 'http', httpStatus: 503 };
    await app.show(sheet({ ...video, id: '3' }));
    assert(button('Try again'));
    await app.run(button(why).onPress);
    assert.match(app.text, /error 503/);
    // The original selection stays open when the browser loses its visible, ordinary page.
    const beforeWithdrawal = requests.length;
    await app.show(sheet({ ...video, id: '3' }, { mediaDiagnostics: false }));
    assert(!button(why) && !app.text.includes('error 503'));
    assert.equal(requests.length, beforeWithdrawal);
    await app.run(button('Try again').onPress);
    assert.equal(requests.at(-1), false, 'retry rechecks permission even for the same selected tab');
    assert(!button(why));
    await app.show(sheet({ ...video, id: '3' }));
    assert(!button(why), 'returning to the tab cannot revive a previous explanation');
    assert.equal(requests.length, beforeWithdrawal + 1);
    let finish;
    response = new Promise(resolve => { finish = resolve; });
    await app.run(button('Try again').onPress);
    assert(!button(why) && !app.text.includes('error 503'));
    await app.show(sheet({ ...video, id: '3' }, { mediaDiagnostics: false }));
    await app.show(sheet({ ...video, id: '3' }));
    const count = requests.length;
    await app.run(() => finish(failure));
    assert(!button(why), 'a pending answer cannot restore a revoked explanation');
    assert.equal(requests.length, count);
    const rejected = { ok: false, code: 'LINK_REFUSED', mediaStage: 'root', mediaReason: 'http', httpStatus: 403 };
    const back = () => button('Back to page');
    let closed = 0;
    for (const stage of ['root', 'quality']) {
      response = { ...rejected, mediaStage: stage };
      const item = { ...video, id: stage };
      await app.show(sheet(item, { onClose: () => { closed++; } }));
      assert.match(app.text, /site refused this download.*still play/i);
      assert(button('Try again') && back());
      await app.run(button(why).onPress);
      assert.match(app.text, stage === 'root' ? /Playlist.*403/ : /Video quality.*403/);
      const before = requests.length;
      await app.run(back().onPress);
      assert.equal(requests.length, before, 'returning to the page makes no request');
      await app.show(sheet(item, { pageLeft: true }));
      assert(!back() && !app.text.includes('still play'));
    }
    assert.equal(closed, 2);
    for (const [i, other] of [
      { code: 'NETWORK', mediaReason: 'network' }, { code: 'STREAM_PROTECTED', mediaReason: 'protected' },
      { httpStatus: 410 }, { mediaStage: undefined }, { mediaReason: 'network' },
    ].entries()) {
      response = { ...rejected, ...other };
      await app.show(sheet({ ...video, id: 'other-' + i }));
      assert(!back() && !app.text.includes('still play'));
    }
    response = rejected;
    await app.show(sheet({ ...video, private: true }));
    assert(!back() && !button(why) && !app.text.includes('still play'));
    const { selectStream } = app.use('components/browser/foundFilter');
    const page = { url: 'https://example.invalid/watch', documentId: 'watch', userAgent: 'mobile' };
    const preview = () => button('Preview stream');
    assert(!preview(), 'a failed probe cannot start playback');
    for (const kind of ['hls', 'smooth', 'dash']) {
      response = { ok: true, kind, variants: [{ id: 'hi', height: 720, bandwidth: 600000, audio: 'muxed' }], audioTracks: [] };
      const movie = selectStream({ ...video, pageUrl: page.url, id: kind, stream: kind, url: canary + '&signature=%2B%2F' }, 't', page, 't');
      assert.equal(movie.diagnosticTab, 't');
      const before = previews.length;
      await app.show(sheet(movie));
      assert.equal(previews.length, before, 'successful probes never auto-play');
      assert(preview(), 'a public manifest offers playback');
      const play = preview().onPress;
      await app.run(() => { play(); play(); });
      assert.deepEqual(previews.slice(before), [[movie.url, kind, generation]], 'only the signed link, kind and launch token reach the player, once');
      assert(!app.text.includes(canary));
      if (kind === 'dash') assert.match(app.text, /Couldn’t open the preview/);
      const start = app.find('MorphButton', p => p.label === 'Start');
      assert(start && !start.disabled, 'download stays available after launch or failure');
      await app.show(sheet(movie, { pageLeft: true }));
      assert(!preview());
      await app.run(play);
      assert.equal(previews.length, before + 1, 'stale presses are ignored');
      for (const props of [{ private: true }, { session: 'saved-session' }, { url: 'http://example.invalid/movie.mpd' },
        { url: 'https://user:password@example.invalid/movie.mpd' }]) {
        await app.show(sheet({ ...movie, ...props }));
        assert(!preview());
      }
      await app.show(sheet(movie, { mediaDiagnostics: false }));
      assert(!preview(), 'no ordinary Found page owns this sheet');
    }
    await app.show(sheet({ ...video, url: 'http://127.0.0.1:9012/movie.mpd' }, { allowLan: true }));
    assert(preview(), 'PR builds can exercise playback against the loopback fixture');
    await app.show(sheet({ ...video, url: 'https://192.168.1.1/movie.mpd' }));
    assert(!preview(), 'LAN links cannot enter the public player');
    await app.show(sheet(video));
    assert(preview());
    assert.match(app.text, /Preview uses mobile data/);
    for (const exit of ['Cancel', 'Back', 'page', 'unmount']) {
      await app.show(sheet({ ...video, id: exit }));
      let done;
      queued = new Promise(resolve => { done = resolve; });
      await app.run(preview().onPress);
      const ticket = generation;
      assert(app.find('MorphButton', p => p.label === 'Start').disabled);
      if (exit === 'Cancel') await app.run(button('Cancel').onPress);
      if (exit === 'Back') await app.run(app.find('Modal', p => p.visible).onRequestClose);
      if (exit === 'page') await app.show(sheet({ ...video, id: exit }, { pageLeft: true }));
      if (exit === 'unmount') await app.show(null);
      assert.notEqual(generation, ticket, exit + ' retires the queued launch before it can open');
      await app.run(done);
    }
    await app.show(sheet(video));
    let expire;
    const schedule = global.setTimeout;
    queued = new Promise(resolve => { finish = resolve; });
    try {
      global.setTimeout = (fn, ms, ...args) => {
        if (ms !== 8000) return schedule(fn, ms, ...args);
        expire = fn;
      };
      await app.run(preview().onPress);
    } finally {
      global.setTimeout = schedule;
    }
    const stalled = generation;
    await app.run(expire);
    assert.notEqual(generation, stalled, 'a timeout revokes the pending launch');
    assert(!app.find('MorphButton', p => p.label === 'Start').disabled, 'a stalled player cannot block downloads');
    await app.run(finish);
    queued = null;
    await app.show(sheet(video));
    const live = () => button('Play live');
    const station = { ...video, id: 'live', url: canary + '&signature=%2B%2F' };
    response = { ok: false, code: 'STREAM_LIVE' };
    const opaque = { ...station, url: 'https://example.invalid/opaque', stream: null, ext: null };
    response = { ...response, liveHls: true };
    await app.show(sheet(opaque));
    assert(live(), 'the native parser confirmed an extensionless live HLS response');
    response = { ...response, liveHls: false };
    await app.show(sheet(station));
    assert(!live(), 'a non-HLS live response cannot be played based on its file name');
    response = { ok: false, code: 'STREAM_LIVE' };
    await app.show(null);
    const beforeLive = previews.length;
    await app.show(sheet(station));
    assert(live(), 'confirmed HLS broadcasts offer native playback');
    assert(!preview() && !button('Add to queue') && !app.find('MorphButton', p => p.label === 'Start'));
    assert(!button(why) && !app.text.includes(canary));
    assert.equal(previews.length, beforeLive, 'no autoplay');
    const launch = live().onPress;
    await app.run(() => { launch(); launch(); });
    assert.deepEqual(previews.slice(beforeLive), [[station.url, 'hls', generation]]);
    await app.show(sheet(station, { pageLeft: true }));
    assert(!live());
    await app.run(launch);
    assert.equal(previews.length, beforeLive + 1);
    for (const props of [{ private: true }, { session: 'private-session' }, { stream: 'dash' }, { stream: 'smooth' }, { stream: null, ext: null },
      { url: 'https://192.168.1.1/live.m3u8' }, { url: 'http://example.invalid/live.m3u8' }]) {
      await app.show(sheet({ ...station, ...props }));
      assert(!live());
    }
    await app.show(sheet(station, { mediaDiagnostics: false }));
    assert(!live(), 'an inactive Found page cannot open playback');
    const handoff = { mediaDiagnostics: false, allowLivePlayback: true };
    const selected = { ...station, url: expired, pageUrl: 'https://example.invalid/player' };
    refreshed = renewed.replace('/channel/', '/other/');
    await app.show(sheet(selected, handoff));
    assert(!live(), 'a different channel cannot replace the selection');
    refreshed = renewed;
    await app.show(sheet({ ...selected, id: 'renew' }, handoff));
    assert(live(), 'the same public channel can play after a refresh');
    assert.equal(requests.at(-1), false, 'a browser handoff does not opt in to diagnostics');
    await app.run(live().onPress);
    assert.deepEqual(previews.at(-1), [renewed, 'hls', generation]);
    await app.show(React.createElement(app.use('app/add-download').default));
    await app.run(() => {});
    assert(live(), 'a pasted public live URL can play without a Found page');
    assert.equal(requests.at(-1), false, 'pasted URLs never enable browser diagnostics');
    await app.run(live().onPress);
    assert.deepEqual(previews.at(-1), ['https://example.invalid/live.m3u8', 'hls', generation]);
    await app.show(sheet(station));
    const stale = live().onPress;
    const { settingsStore } = app.use('modules/maglev-engine/src/MaglevSettingsStore');
    await app.run(() => { settingsStore.updateSettings({ network: { proxy: { enabled: true } } }); });
    assert(!live(), 'a configured proxy hides live playback');
    await app.run(stale);
    assert.equal(previews.length, beforeLive + 3, 'a proxy change also blocks a stale tap');
    response = { ok: true, kind: 'hls', variants: [{ id: 'hi', height: 720, bandwidth: 600000, audio: 'muxed' }], audioTracks: [] };
    await app.show(sheet(video));
    assert(!preview(), 'a configured proxy hides direct playback');
    const { explainStreamFailure } = app.use('constants/mediaDiagnostics');
    const reasons = {
      empty: /no playable entries/, nested: /another quality list/, changed_init: /join them/, page: /web page/,
      live: /live/, protected: /protected/, unsupported: /format/, http: /site didn’t send/,
      network: /connection/, too_large: /size/, ['__proto__']: /couldn’t read/, [canary]: /couldn’t read/,
    };
    for (const [mediaReason, expected] of Object.entries(reasons)) {
      const detail = explainStreamFailure({ mediaStage: canary, mediaReason, httpStatus: canary, debugMessage: canary });
      assert(!detail.includes(canary));
      assert.match(detail, expected);
    }
    assert.match(explainStreamFailure({ code: 'STREAM_PROTECTED' }), /protected/);
    assert.match(explainStreamFailure({ code: 'NOT_A_FILE' }), /web page/);
    console.log('Media explanations passed for Files, stream failures, navigation, private sessions and untrusted fields.');
  } finally {
    await app.unmount();
  }
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
