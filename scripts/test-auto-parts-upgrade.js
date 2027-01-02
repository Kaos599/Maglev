#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');
const app = createApp();
const { kvSet, kvGet, kvRemove } = app.use('utils/prefs/kv');
const { existingPartsInstall, markFreshPartsInstall, claimAutoPartsRecommendation, markAutoPartsChosen } = app.use('utils/prefs/autoPartsUpgrade');

const key = 'maglev.downloadParts.upgrade.v1';
const lastSeen = 'highlights.lastSeenVersion';
const settings = 'maglev_settings';
assert.equal(existingPartsInstall(), false);
markFreshPartsInstall();
kvSet(lastSeen, '1.8');
kvSet(settings, JSON.stringify({ settings: { onboarded: true } }));
assert.equal(existingPartsInstall(), false, 'the app was installed with Auto already available');
assert.equal(claimAutoPartsRecommendation(8), false);
kvRemove(key);
assert.equal(existingPartsInstall(), true);
assert.equal(claimAutoPartsRecommendation(8), true);
assert.equal(kvGet(key), 'done', 'a dismissal or process death cannot reopen the recommendation');
assert.equal(claimAutoPartsRecommendation(8), false);
assert.equal(existingPartsInstall(), true, 'the old default survives declining');
kvRemove(key);
assert.equal(claimAutoPartsRecommendation('auto'), false);
assert.equal(claimAutoPartsRecommendation(4), false, 'a later manual choice is respected');
kvRemove(key);
kvRemove(lastSeen);
assert.equal(existingPartsInstall(), true, 'earlier onboarding works even without highlights');
markAutoPartsChosen();
assert.equal(claimAutoPartsRecommendation(16), false);
kvSet(key, 'unexpected');
assert.equal(claimAutoPartsRecommendation(16), false, 'unknown records cannot trigger a recommendation');

for (const [stored, previous] of [
  [{ onboarded: true }, null],
  [{ settings: { onboarded: true } }, null],
  [{ settings: { onboarded: false } }, '1.8'],
]) {
  const upgrade = createApp();
  const local = upgrade.use('utils/prefs/kv');
  local.kvSet(settings, JSON.stringify(stored));
  if (previous) local.kvSet(lastSeen, previous);
  const parts = upgrade.use('utils/prefs/autoPartsUpgrade');
  parts.markFreshPartsInstall();
  assert.equal(parts.existingPartsInstall(), true, 'repeat onboarding must preserve previous installation evidence');
  assert.equal(upgrade.use('utils/prefs/linkDownloads').getLinkDownloadPrefs().downloadParts, 8);
  assert.equal(parts.claimAutoPartsRecommendation(8), true);
  assert.equal(parts.claimAutoPartsRecommendation(8), false);
}
const wrapped = createApp();
wrapped.use('utils/prefs/kv').kvSet(settings, JSON.stringify({ onboarded: true, settings: { onboarded: false } }));
assert.equal(wrapped.use('utils/prefs/autoPartsUpgrade').existingPartsInstall(), false, 'wrapped settings take precedence');

const readOnly = createApp({ stubs: {
  'expo-sqlite/kv-store': {
    getItemSync: name => name === lastSeen ? '1.8' : null,
    setItemSync: () => { throw Error('storage unavailable'); },
  },
} });
const blocked = readOnly.use('utils/prefs/autoPartsUpgrade');
assert.equal(blocked.existingPartsInstall(), true);
assert.equal(blocked.claimAutoPartsRecommendation(8), false, 'a failed claim does not interrupt the add screen');

// Exercise the same gate as the ready-file screen, including an admission response that arrives late.
const add = require('node:fs').readFileSync(require('node:path').join(__dirname, '../app/add-download.tsx'), 'utf8');
const gate = add.match(/\{(!adding && !asking [^{}]+?)\? <AutoPartsDialog /)?.[1];
assert.ok(gate);
const eligible = {
  adding: false, asking: false, duplicate: { checking: false }, privatePage: false,
  linkHeadersRef: { current: {} }, space: { free: {} }, doesntFit: false,
  nameInvalid: false, save: { blocked: false }, addError: null, partsOverride: null,
  partsDecidedByFile: app.use('utils/prefs/linkDownloads').partsDecidedByFile,
  probe: { size: 100e6, resumable: true, splittable: true },
};
const offer = patch => require('node:vm').runInNewContext(gate, { ...eligible, ...patch });
assert.equal(offer({}), true);
for (const patch of [
  { space: { free: null } }, { doesntFit: true }, { partsOverride: 4 }, { partsOverride: 'auto' },
  { duplicate: { checking: true } }, { asking: true }, { adding: true }, { privatePage: true },
  { probe: { ...eligible.probe, splittable: false } }, { probe: { ...eligible.probe, size: 32 } },
]) assert.equal(offer(patch), false, JSON.stringify(patch));

async function checkOffer(action, parts) {
  const screen = createApp({ extraSlots: ['actions'] });
  const prefs = screen.use('utils/prefs/linkDownloads');
  const kv = screen.use('utils/prefs/kv');
  kv.kvSet(lastSeen, '1.8');
  prefs.updateLinkDownloadPrefs({ downloadParts: parts });
  const { AutoPartsDialog } = screen.use('components/add/AutoPartsDialog');
  const draw = () => screen.React.createElement(AutoPartsDialog, { parts });
  screen.appState.currentState = 'background';
  await screen.mount(draw());
  try {
    assert.equal(kv.kvGet(key), null, 'background work cannot claim the offer');
    await screen.run(() => {
      screen.appState.currentState = 'active';
      screen.appState.listeners.forEach(cb => cb('active'));
    });
    const choose = label => screen.find('Button', p => p.label === label).onPress;
    const accept = choose('Use Auto');
    const keep = choose(parts === 1 ? 'Keep 1 part' : 'Keep ' + parts + ' parts');
    assert.equal(kv.kvGet(key), 'done');
    assert.equal(prefs.getLinkDownloadPrefs().downloadParts, parts, 'display alone never changes the preference');
    if (action === 'leave') {
      await screen.setFront(false);
      await screen.run(accept);
      await screen.setFront(true);
      assert.doesNotMatch(screen.text, /Try Auto/, 'leaving cannot reopen the same offer');
      assert.equal(prefs.getLinkDownloadPrefs().downloadParts, parts);
      return;
    }
    if (action === 'external') {
      await screen.run(() => prefs.updateLinkDownloadPrefs({ downloadParts: 2 }));
      await screen.show(screen.React.createElement(AutoPartsDialog, { parts: 2 }));
      assert.doesNotMatch(screen.text, /Try Auto/, 'a superseded prompt cannot be attached to a new choice');
      await screen.run(accept);
      assert.equal(prefs.getLinkDownloadPrefs().downloadParts, 2);
      return;
    }
    await screen.run(action === 'keep' ? keep : action === 'back' ? screen.find('Dialog').onClose : accept);
    await screen.run(accept);
    assert.equal(prefs.getLinkDownloadPrefs().downloadParts, action === 'accept' ? 'auto' : parts);
    await screen.show(null);
    await screen.show(draw());
    assert.doesNotMatch(screen.text, /Try Auto/);
  } finally {
    await screen.unmount();
  }
}

(async () => {
  await checkOffer('keep', 1);
  await checkOffer('back', 16);
  await checkOffer('accept', 8);
  await checkOffer('external', 4);
  await checkOffer('leave', 32);
  console.log('Auto upgrade recommendation passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
