#!/usr/bin/env node
// Draw Download options from a saved format list and inspect the request it sends to the engine.
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

globalThis.requestAnimationFrame ??= (fn) => setTimeout(fn, 16);
globalThis.cancelAnimationFrame ??= clearTimeout;

function sound(id, abr, acodec = 'mp4a.40.2') {
  return {
    format_id: id, url: `https://cdn.test/${id}`, protocol: 'https',
    acodec, vcodec: 'none', ext: acodec === 'opus' ? 'webm' : 'm4a', abr, filesize: abr * 10000,
  };
}
const opus = sound('opus', 160, 'opus');
const video = { format_id: 'v', url: 'https://cdn.test/video', protocol: 'https', ext: 'mp4', vcodec: 'avc1.42001E', acodec: 'none', height: 720, width: 1280, filesize: 10000000 };
const mixed = [video, opus, ...[48, 96, 128].map(k => sound(`aac${k}`, k))];

async function pick(formats, select) {
  const json = JSON.stringify({ title: 'Song', duration: 80, extractor_key: 'Youtube', formats });
  const read = async () => ({ ok: true, json, readAt: Date.now() });
  const adds = [];
  const app = createApp({
    params: { url: 'https://www.youtube.com/watch?v=aqz-KE-bpK0', from: 'add-link' },
    engine: {
      videoSitesPeek: async () => null, videoSitesResolve: read, videoSitesOptions: read,
      getFreeSpace: async () => ({ ok: true, known: true, freeBytes: 9e11, totalBytes: 1e12 }),
      addDownload: (...args) => new Promise(() => adds.push(args)),
    },
  });
  try {
    await app.mount(app.React.createElement(app.use('app/download-options.tsx').default));
    const press = label => app.run(() => app.find('Chip', p => p.label.startsWith(label)).onPress());
    await select(app, press);
    const button = app.find('MorphButton');
    assert.equal(button.disabled, false);
    await app.run(() => button.onPress());
    assert.equal(adds.length, 1);
    return adds[0];
  } finally {
    await app.unmount();
  }
}

(async () => {
  const [, joined] = await pick(mixed, async (app, press) => {
    assert.match(app.text, /720p · 10\.8 MB total · AAC 128 kbps/);
    assert.match(app.text, /MP4 video uses AAC for playback compatibility\. To save Opus, choose Audio\./);
    assert.doesNotMatch(app.text, /Video \+ audio|You'll get 720p/);
    await press('AAC · 48');
    assert.equal(app.find('Chip', p => p.label.startsWith('AAC · 48')).selected, true);
    assert.match(app.text, /720p · 10\.0 MB total · AAC 48 kbps/);
    await press('AAC · 128');
    assert.match(app.text, /720p · 10\.8 MB total · AAC 128 kbps/);
    await press('AAC · 96');
    assert.match(app.text, /720p · 10\.5 MB total · AAC 96 kbps/);
  });
  assert.equal(joined.parts.audio.url, 'https://cdn.test/aac96');
  await pick([{ ...video, filesize: undefined, tbr: 1000 }, { ...sound('aac128', 128), filesize: undefined }], async app => {
    assert.match(app.text, /720p · ~10\.8 MB total/);
  });
  await pick([{ ...video, filesize: undefined }, sound('aac128', 128)], async app => {
    assert.match(app.text, /720p · total size unknown/);
    assert.doesNotMatch(app.text, /To save Opus/);
  });
  await pick([{ ...video, acodec: 'mp4a.40.2' }, sound('aac128', 128)], async app => {
    assert.match(app.text, /You'll get 720p video · 9\.5 MB/);
    assert.doesNotMatch(app.text, /Video \+ audio/);
  });
  const [url, mp3] = await pick(mixed, async (app, press) => {
    await app.run(() => app.find('SegmentedControl').onChange('audio'));
    await press('MP3');
    await press('192 kbps');
    assert.match(app.text, /MP3 audio, 192 kbps/);
    assert.match(app.text, /Higher than the source \(160 kbps\)/);
  });
  assert.equal(url, opus.url);
  assert.deepEqual([mp3.name, mp3.audioFormat, mp3.mp3Bitrate], ['Song.mp3', 'mp3', 192]);
  const [, saved] = await pick([opus], async (app, press) => {
    await press('Opus');
    assert.match(app.text, /Opus audio, 160 kbps/);
  });
  assert.deepEqual([saved.name, saved.audioFormat], ['Song.opus', 'opus']);
  console.log('Download options sent the selected AAC, MP3 and Opus requests.');
})().catch(e => { console.error(e); process.exitCode = 1; });
