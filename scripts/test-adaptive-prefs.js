#!/usr/bin/env node
// Run Parts controls, SettingsContext and MaglevEngineBridge with Android views and the native module stubbed.
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function main() {
  const prefs = await import('../utils/prefs/linkDownloads.ts');
  const kv = await import('../utils/prefs/kv.ts');
  const key = 'maglev.linkDownloads.prefs.v1';
  for (const invalid of [0, '0', false, null, 'Auto', ' auto', 3, 33, 257, 512]) {
    assert.equal(prefs.normalizeDownloadParts(invalid), 8);
    assert.equal(prefs.segmentCount(invalid), 8);
  }
  kv.kvSet(key, JSON.stringify({ downloadParts: 0, streamChunks: 9 }));
  assert.deepEqual(prefs.partsSegments(), { segments: 8 });
  prefs.updateLinkDownloadPrefs({ downloadParts: 'auto' });
  assert.equal(JSON.parse(kv.kvGet(key)).downloadParts, 'auto');
  const restarted = await import('../utils/prefs/linkDownloads.ts?after-auto');
  assert.deepEqual(restarted.getLinkDownloadPrefs(), { downloadParts: 'auto', streamChunks: 9 });
  assert.deepEqual(restarted.partsSegments(), { segments: 0 });
  const manual = [1, 2, 4, 8, 16, 32];
  for (const old of [64, 128, 256]) {
    kv.kvSet(key, JSON.stringify({ downloadParts: old, streamChunks: 12 }));
    const migrated = await import('../utils/prefs/linkDownloads.ts?migrate-' + old);
    assert.deepEqual(migrated.getLinkDownloadPrefs(), { downloadParts: 32, streamChunks: 12 });
    assert.deepEqual(migrated.partsSegments(), { segments: 32 });
  }
  for (const n of manual) {
    restarted.updateLinkDownloadPrefs({ downloadParts: n });
    assert.deepEqual(restarted.partsSegments(), { segments: n });
  }

  const { searchSettings } = await import('../utils/settingsIndex.ts');
  assert.ok(searchSettings('adaptive connections').some(row => row.id === 'downloads-parts'));

  const governance = [];
  const adds = [];
  const native = {
    addListener: () => ({ remove() {} }),
    init: async () => ({ ok: true }),
    setGlobalLimits: async () => ({ ok: true }),
    setGovernance: async config => { governance.push(config); return { ok: true }; },
    addDownload: async (_, options) => { adds.push(options); return { ok: true, id: 'file' }; },
  };
  const host = createApp({
    stubs: { 'expo-modules-core': { Platform: { OS: 'android' }, requireOptionalNativeModule: () => native } },
  });
  const { MaglevEngineBridge } = host.use('modules/maglev-engine/src/MaglevNativeBridge');
  const { DEFAULT_SETTINGS } = host.use('modules/maglev-engine/src/MaglevSettings.types');
  const bridge = new MaglevEngineBridge();
  await bridge.start(DEFAULT_SETTINGS);
  const app = createApp({
    engine: {
      setDownloadParts: n => bridge.setDownloadParts(n),
      setStreamChunks: n => bridge.setStreamChunks(n),
    },
  });
  const { PartsSection } = app.use('components/settings/PartsSection');
  const { PartsRow } = app.use('components/add/PartsRow');
  const live = app.use('utils/prefs/linkDownloads');
  const slider = label => app.find('StepSlider', s => s.label === label);
  const parts = () => slider('Parts per download');
  const choose = choice => app.run(() => parts().onChange(['auto', ...manual].indexOf(choice)));
  const latest = call => app.calls.filter(([method]) => method === call).at(-1)?.[1];
  try {
    await app.mount(app.React.createElement(PartsSection));
    assert.equal(latest('setDownloadParts'), 0);
    assert.ok(parts(), 'Parts per download uses the settings slider');
    assert.equal(app.find('Chip'), undefined);
    assert.equal(parts().steps, 7);
    assert.equal(parts().index, 0);
    assert.equal(parts().valueText(4), '8');
    assert.deepEqual(parts().stopLabels.filter(Boolean), ['Auto', '1', '2', '4', '8', '16', '32']);
    await choose(8);
    assert.equal(latest('setDownloadParts'), 8);
    await choose('auto');
    assert.equal(latest('setDownloadParts'), 0);
    assert.equal(governance.at(-1).downloadParts, 0);
    await bridge.addDownload('https://example.org/file', live.partsSegments());
    assert.deepEqual(adds, [{ segments: 0 }]);
    assert.equal(latest('setStreamChunks'), 6);
    assert.equal(parts().index, 0);
    assert.equal(parts().valueText(0), 'Auto');
    await app.run(() => slider('Video stream parts at once').onChange(2));
    assert.equal(latest('setStreamChunks'), 9);
    assert.equal(governance.at(-1).downloadParts, 0);
    assert.equal(governance.at(-1).streamChunks, 9);
    assert.equal(live.getLinkDownloadPrefs().downloadParts, 'auto');
    for (const n of manual) {
      await choose(n);
      assert.equal(parts().index, manual.indexOf(n) + 1);
      assert.equal(parts().valueText(parts().index), String(n));
      assert.equal(governance.at(-1).downloadParts, n);
      assert.equal(governance.at(-1).streamChunks, 9);
      await bridge.addDownload('https://example.org/file', live.partsSegments());
      assert.equal(adds.at(-1).segments, n);
    }
    await choose(16);
    assert.equal(latest('setDownloadParts'), 16);
    assert.equal(governance.at(-1).downloadParts, 16);

    let picked;
    const row = props => app.React.createElement(PartsRow, {
      defaultParts: live.getLinkDownloadPrefs().downloadParts, picked: null, onPick: n => { picked = n; }, ...props,
    });
    await app.show(row());
    await app.run(() => app.find('PressableScale').onPress());
    for (const large of [64, 128, 256]) assert.equal(app.find('Chip', c => c.label === String(large)), undefined);
    await app.run(() => app.find('Chip', c => c.label.startsWith('Auto')).onPress());
    assert.equal(picked, 'auto');
    assert.equal(live.segmentCount(picked), 0);
    assert.equal(live.getLinkDownloadPrefs().downloadParts, 16);
    await app.show(row({ defaultParts: 'auto' }));
    assert.match(app.text, /Auto/);
    await app.run(() => app.find('PressableScale').onPress());
    for (const n of manual) {
      await app.run(() => app.find('Chip', c => c.label === String(n)).onPress());
      assert.equal(live.segmentCount(picked), n);
      assert.equal(app.find('Chip'), undefined);
      await app.run(() => app.find('PressableScale').onPress());
    }
    await app.show(row({ defaultParts: 'auto', decided: 'small' }));
    assert.equal(app.find('PressableScale'), undefined);
    assert.doesNotMatch(app.text, /Auto/);
  } finally {
    await app.unmount();
    await host.unmount();
  }
  const large = createApp({ fontScale: 2 });
  try {
    await large.mount(large.React.createElement(large.use('components/settings/PartsSection').PartsSection));
    const control = () => large.find('StepSlider', s => s.label === 'Parts per download');
    assert.equal(control().valueText(control().index), control().index === 0 ? 'Auto' : String(manual[control().index - 1]), 'large text preserves the current value when the track hides crowded labels');
    for (const index of [0, 4, 5, 6]) {
      await large.run(() => control().onChange(index));
      assert.equal(control().index, index);
      assert.equal(control().valueText(index), index === 0 ? 'Auto' : String(manual[index - 1]));
    }
  } finally {
    await large.unmount();
  }
  console.log('PASS Auto is the fresh default, controls send the right counts, overrides and stream settings remain independent');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
