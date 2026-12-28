#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function main() {
  const requests = [];
  const canary = 'https://secret.invalid/private?token=do-not-show';
  const failure = { ok: false, code: 'STREAM_UNSUPPORTED', mediaStage: 'quality', mediaReason: 'nested', debugMessage: canary };
  let response = failure;
  const app = createApp({
    extraSlots: ['headerActions', 'titleSlot'],
    engine: { probeStream: async (_, options) => { requests.push(options.mediaDiagnostics); return response; } },
    stubs: { 'components/browser/FoundDownload': { streamHeaders: async () => ({}), privateRefusalText: async () => null } },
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
    const sheet = (item, props = {}) => React.createElement(StreamSheet, { item, mediaDiagnostics: true, userAgent: 'test', onClose: () => {}, ...props });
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
