#!/usr/bin/env node
// Exercise the actual Appearance controls and read the saved setting from a second app.
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');
const { DEFAULT_SETTINGS, SETTINGS_SCHEMA_VERSION } = require('../modules/maglev-engine/src/MaglevSettings.types.ts');
const { migrateSettings } = require('../modules/maglev-engine/src/MaglevSettingsStore.ts');
const { parseBackup } = require('../utils/backup/migrate.ts');

assert.equal(DEFAULT_SETTINGS.appearance.appLanguage, 'system', 'new installs follow the phone');
for (const appLanguage of [undefined, null, 'zh', 'en-US', 1, true, {}, []]) {
  const { appearance } = migrateSettings({ appearance: { appLanguage, mode: 'dim' } });
  assert.equal(appearance.appLanguage, 'system', 'missing or unsupported preferences follow the phone');
  assert.equal(appearance.mode, 'dim');
}
for (const appLanguage of ['en', 'system']) {
  const settings = { version: SETTINGS_SCHEMA_VERSION, settings: { appearance: { appLanguage } } };
  assert.equal(migrateSettings(settings).appearance.appLanguage, appLanguage);
  const parsed = parseBackup(JSON.stringify({ format: 'maglev-backup', v: 2, settings }));
  assert.ok(parsed.ok);
  assert.equal(parsed.backup.settings.appearance.appLanguage, appLanguage);
}

async function main() {
  const data = new Map();
  const kv = {
    getItemSync: (key) => data.get(key) ?? null,
    setItemSync: (key, value) => data.set(key, value),
    removeItemSync: (key) => data.delete(key),
  };
  function open() {
    return createApp({
      stubs: { 'expo-sqlite/kv-store': { __esModule: true, default: kv } },
      sheets: ['AppIconSection', 'TabsSection', 'DensitySheet', 'DensityThumb'],
    });
  }
  const app = open();
  const { settingsStore } = app.use('modules/maglev-engine/src/MaglevSettingsStore');
  await app.mount(app.React.createElement(app.use('app/settings/interface').default));
  const chip = (label) => app.find('Chip', p => p.label === label && p.role === 'radio');
  const phone = "Phone's language";
  assert.equal(chip(phone).selected, true);
  assert.equal(chip('English').selected, false);
  assert.match(app.text, /English is the only language available/);
  await app.run(() => chip('English').onPress());
  assert.equal(chip(phone).selected, false);
  assert.equal(chip('English').selected, true);
  assert.equal(settingsStore.getSettings().appearance.appLanguage, 'en');
  await app.unmount();

  const restarted = open();
  const restored = restarted.use('modules/maglev-engine/src/MaglevSettingsStore').settingsStore;
  assert.equal(restored.getSettings().appearance.appLanguage, 'en', 'pin survives a fresh app');
  await restarted.mount(restarted.React.createElement(restarted.use('app/settings/interface').default));
  await restarted.run(() => restarted.find('Chip', p => p.label === phone).onPress());
  assert.equal(restored.getSettings().appearance.appLanguage, 'system');
  assert.equal(JSON.parse(data.get('maglev_settings')).settings.appearance.appLanguage, 'system');
  await restarted.unmount();
  console.log('App language preference, migration, backup, controls and restart passed.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
