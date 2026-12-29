#!/usr/bin/env node
// Open Language from Settings, change it and read the saved setting from a second app.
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
  const home = (app) => app.React.createElement(app.use('app/(tabs)/settings').default);
  const language = (app) => app.React.createElement(app.use('app/settings/language').default);
  const choices = (app) => app.all('ListRow').filter((p) => typeof p.selected === 'boolean');
  const choice = (app, label) => choices(app).find((p) => p.title === label);
  const phone = "Phone's language";
  const app = open();
  const { settingsStore } = app.use('modules/maglev-engine/src/MaglevSettingsStore');
  await app.mount(home(app));
  try {
    const rows = app.all('ListRow').filter((p) => p.title === 'Language');
    assert.equal(rows.length, 1, 'Language has one row on the Settings home');
    assert.equal(rows[0].value, phone);
    assert.equal(rows[0].icon, 'language');
    await app.run(() => rows[0].onPress());
    assert.deepEqual(app.routes.at(-1), ['push', '/settings/language']);

    await app.show(app.React.createElement(app.use('components/settings/SettingsSearch').SettingsSearchResults, { query: 'app language' }));
    const result = app.all('ListRow')[0];
    assert.equal(result.title, 'Language');
    assert.equal(result.subtitle, 'General', 'the result locates the page without repeating its title');

    await app.run(() => result.onPress());
    assert.deepEqual(app.routes.at(-1), ['push', { pathname: '/settings/language', params: { focus: 'appearance-language' } }]);

    await app.show(language(app));
    assert.equal(app.find('Screen').title, 'Language');
    assert.ok(!app.all('Text').some((p) => p.children === 'Language'), 'the screen title already names the radio group');
    assert.equal(app.all('Chip').length, 0);
    assert.equal(app.all('Toggle').length, 0);
    assert.deepEqual(choices(app).map((p) => p.title), [phone, 'English']);
    assert.equal(choice(app, phone).selected, true);
    assert.equal(choice(app, 'English').selected, false);
    assert.match(app.text, /English is the only language available right now\./);
    await app.run(() => {
      choice(app, 'English').onPress();
      choice(app, phone).onPress();
    });
    assert.equal(settingsStore.getSettings().appearance.appLanguage, 'system', 'the last tap wins within one render');
    await app.run(() => choice(app, 'English').onPress());
    assert.equal(choice(app, phone).selected, false);
    assert.equal(choice(app, 'English').selected, true);
    assert.equal(settingsStore.getSettings().appearance.appLanguage, 'en');

    await app.show(home(app));
    assert.equal(app.find('ListRow', (p) => p.title === 'Language').value, 'English');
    await app.show(app.React.createElement(app.use('app/settings/interface').default));
    assert.equal(choice(app, phone), undefined, 'Appearance has no duplicate language control');
    assert.ok(!app.all('Chip').some((p) => p.label === phone || p.label === 'English'));
    assert.equal(choice(app, 'English'), undefined);
  } finally {
    await app.unmount();
  }

  const restarted = open();
  const restored = restarted.use('modules/maglev-engine/src/MaglevSettingsStore').settingsStore;
  assert.equal(restored.getSettings().appearance.appLanguage, 'en', 'pin survives a fresh app');
  await restarted.mount(language(restarted));
  try {
    assert.equal(choice(restarted, 'English').selected, true);
    await restarted.run(() => choice(restarted, phone).onPress());
    assert.equal(restored.getSettings().appearance.appLanguage, 'system');
    assert.equal(JSON.parse(data.get('maglev_settings')).settings.appearance.appLanguage, 'system');
  } finally {
    await restarted.unmount();
  }
  const accessible = createApp({ realUi: true, fontScale: 2 });
  await accessible.mount(language(accessible));
  try {
    const radios = () => accessible.all('Pressable').filter((row) => row.accessibilityRole === 'radio');
    const selected = () => radios().filter((row) => row.accessibilityState.checked).map((row) => row.accessibilityLabel);
    assert.deepEqual(radios().map((row) => row.accessibilityLabel), [phone, 'English']);
    assert.deepEqual(selected(), [phone]);
    await accessible.run(() => radios()[1].onPress());
    assert.deepEqual(selected(), ['English']);
  } finally {
    await accessible.unmount();
  }
  console.log('App language routing, choices, migration, backup and restart passed.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
