#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 0);
globalThis.cancelAnimationFrame ??= clearTimeout;

const folder = '/storage/emulated/0/Download/Maglev';
const download = (id, name, fields = {}) => ({
  id, name, transferInstance: `instance-${id}`, state: 'finished', folder, urlDisplay: 'https://example.org/' + name,
  size: 12, downloaded: 12, downBps: 0, eta: -1, pausedBy: null, addedAt: 1, ...fields,
});
const archive = download('zip', 'archive.zip');
const video = download('vid', 'video.mp4');
const unfinished = download('incomplete', 'waiting.txt', { state: 'paused', downloaded: 0 });
const moving = download('moving', 'moving.txt', { copyPending: true });
const missing = download('missing', 'missing.txt', { fileMissing: true });
const job = { id: 'job', name: 'Collection', phase: 'done', files: [], addedAt: 1 };
const torrent = { id: 'torrent', transferInstance: 'instance-torrent', name: 'Bundle', state: 'COMPLETED', finished: true, addedAt: 1 };

(async () => {
  let settle;
  const app = createApp({
    realUi: true,
    engine: {
      listTorrents: async () => ({ ok: true, ...app.rows, debridJobs: [job] }),
      shareDownloads: () => new Promise((resolve) => { settle = resolve; }),
    },
    stubs: {
      '@shopify/flash-list': { FlashList: (props) => props.data.map((item, index) =>
        app.React.createElement(app.React.Fragment, { key: props.keyExtractor(item) }, props.renderItem({ item, index }))) },
      'components/transfers/DebridCard': { DebridCard: (props) => app.React.createElement(app.primitive('DebridCard'), props) },
      'components/transfers/DownloadCard': { DownloadCard: (props) => app.React.createElement(app.primitive('DownloadCard'), props) },
      'components/TransferCard': { CARD_GAP: 8, TransferCard: (props) => app.React.createElement(app.primitive('TransferCard'), props) },
      'components/ui/useMotion': { useMotion: () => ({ disabled: true }) },
    },
  });
  const screen = app.use('app/(tabs)/index.tsx').default;
  Object.assign(app.rows, { torrents: [torrent], downloads: [archive, video, unfinished, moving, missing] });
  const { useEngineNotice } = app.use('context/EngineContext');
  const Notice = () => app.React.createElement(app.primitive('TestNotice'), { message: useEngineNotice().notice?.message });
  await app.mount(app.React.createElement(app.React.Fragment, null, app.React.createElement(screen), app.React.createElement(Notice)));
  try {
    const card = (id) => app.find('DownloadCard', (props) => props.download.id === id);
    const action = (label) => app.find('Pressable', (props) => props.accessibilityLabel === label + ' selected');
    const shareCalls = () => app.calls.filter(([method]) => method === 'shareDownloads').map(([, files]) => files);
    const toggle = (item) => app.run(() => card(item.id).onPress(item.id, item));

    await app.run(() => card(archive.id).onLongPress(archive.id, archive));
    assert.equal(action('Share')?.disabled, false, 'Share is available for a finished ZIP');
    assert.ok(['Pause', 'Resume', 'Delete'].every((label) => action(label)));
    await app.run(() => {
      action('Share').onPress();
      action('Share').onPress();
    });
    assert.deepEqual(shareCalls(), [[{ id: archive.id, name: archive.name }]]);
    assert.equal(action('Share').disabled, true, 'Share is disabled while the handoff is pending');
    await toggle(video);
    await app.run(() => settle({ ok: true }));
    assert.equal(card(archive.id).selected, true, 'Chooser launch keeps the selection');

    assert.equal(card(video.id).selected, true, 'Changing selection while the call is pending leaves the original request intact');
    for (const invalid of [unfinished, moving, missing]) {
      await toggle(invalid);
      assert.equal(action('Share').disabled, true, invalid.id + ' gates the whole selection');
      await app.run(() => action('Share').onPress());
      assert.equal(shareCalls().length, 1);
      assert.equal(card(invalid.id).selected, true);
      await toggle(invalid);
    }
    for (const [type, id] of [['TransferCard', torrent.id], ['DebridCard', job.id]]) {
      const select = () => app.run(() => app.find(type).onPress(id, type === 'TransferCard' ? torrent : app.find(type).row));
      await select();
      assert.equal(action('Share').disabled, true, type + ' gates the whole selection');
      assert.match(app.text, /Select only individual downloads to share/);
      await app.run(() => action('Share').onPress());
      assert.equal(shareCalls().length, 1);
      await select();
    }

    await app.run(() => action('Share').onPress());
    await app.run(() => settle({ ok: false, code: 'NOT_FOUND' }));
    assert.deepEqual(shareCalls()[1], [{ id: archive.id, name: archive.name }, { id: video.id, name: video.name }]);
    assert.equal(card(archive.id).selected, true);
    assert.equal(card(video.id).selected, true);
    assert.equal(action('Share').disabled, false, 'A rejected handoff can be retried');
    assert.match(app.find('TestNotice').message, /Couldn't share/);
  } finally {
    await app.unmount();
  }
  console.log('  ok   Transfers shares the full finished-file selection and preserves it for retry');
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
