#!/usr/bin/env node
// Open Language from Settings, change it and read the saved setting from a second app.
const assert = require('node:assert/strict');
const { createApp: renderApp } = require('./lib/render-screen');

const LANGUAGES = '../../release-languages/languages.json';
const offered = ['es', 'ko', 'zh-Hans', 'zh-Hant', 'ja'];
// Every language offered and none approved, whatever the committed list says.
function createApp({ stubs, ...options } = {}) {
  return renderApp({ ...options, stubs: { [LANGUAGES]: { offered, approved: [] }, ...stubs } });
}

const { DEFAULT_SETTINGS, SETTINGS_SCHEMA_VERSION } = require('../modules/maglev-engine/src/MaglevSettings.types.ts');
const { migrateSettings } = require('../modules/maglev-engine/src/MaglevSettingsStore.ts');
const { parseBackup } = require('../utils/backup/migrate.ts');

assert.equal(DEFAULT_SETTINGS.appearance.appLanguage, 'system', 'new installs follow the phone');
for (const appLanguage of [undefined, null, 'zh', 'en-US', 1, true, {}, []]) {
  const { appearance } = migrateSettings({ appearance: { appLanguage, mode: 'dim' } });
  assert.equal(appearance.appLanguage, 'system', 'missing or unsupported preferences follow the phone');
  assert.equal(appearance.mode, 'dim');
}
for (const appLanguage of ['en', 'es', 'ko', 'zh-Hans', 'zh-Hant', 'ja', 'system']) {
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
  for (const list of [null, 'es', { offered: 'es', approved: 'es' }, { offered: [], approved: ['es'] }]) {
    const invalid = renderApp({ stubs: { [LANGUAGES]: list } });
    assert.equal(invalid.use('utils/i18n/locale').resolveAppLanguage('es', 'es-MX'), 'en', 'an unreadable list keeps English');
  }
  // A language that was withdrawn: every saved pick of it goes back to following the phone, and Android hears so.
  const withdrawn = renderApp({ stubs: { [LANGUAGES]: { offered: ['ko'], approved: [] } } });
  const locale = withdrawn.use('utils/i18n/locale');
  assert.equal(locale.resolveAppLanguage('es', 'es-MX'), 'en');
  assert.deepEqual(locale.mergeLanguage('es', null), { choice: 'system', tell: false });
  assert.deepEqual(locale.mergeLanguage('es', { android: 'es', agreed: 'es' }), { choice: 'system', tell: true });
  assert.deepEqual(locale.mergeLanguage('ja', { android: 'es', agreed: 'ja' }), { choice: 'system', tell: true });
  assert.deepEqual(locale.mergeLanguage('ko', { android: 'es', agreed: 'es' }), { choice: 'ko', tell: true });
  assert.equal(withdrawn.use('utils/i18n/catalogs').catalogFor('es'), null);
  await withdrawn.mount(language(withdrawn));
  try {
    assert.deepEqual(choices(withdrawn).map((p) => p.title), [phone, 'English', '한국어']);
  } finally {
    await withdrawn.unmount();
  }
  // A phone updated from Android 12 to 13 has no language for Maglev yet. The one picked before is told to it.
  const upgraded = createApp().use('utils/i18n/locale');
  assert.deepEqual(upgraded.mergeLanguage('es', { android: 'system', agreed: null }), { choice: 'es', tell: true });
  assert.deepEqual(upgraded.mergeLanguage('es', { android: 'ko', agreed: null }), { choice: 'ko', tell: true });
  assert.deepEqual(upgraded.mergeLanguage('system', { android: 'system', agreed: null }), { choice: 'system', tell: true });
  assert.deepEqual(upgraded.mergeLanguage('system', { android: 'system', agreed: 'system' }), { choice: 'system', tell: false });
  // Every message approved: it follows the phone and loses the label.
  const approved = renderApp({ stubs: {
    [LANGUAGES]: { offered: ['es'], approved: ['es'] },
    '../../release-languages/locales/es.json': { appLanguage: { label: 'Idioma' } },
  } });
  assert.equal(approved.use('utils/i18n/locale').resolveAppLanguage('system', 'es-MX'), 'es');
  assert.equal(approved.use('utils/i18n/catalogs').catalogFor('es')['appLanguage.label'], 'Idioma');
  const approvedCopy = approved.use('constants/languageCopy');
  assert.deepEqual(approvedCopy.languageCopy.options.map((o) => o.value), ['system', 'en', 'es']);
  assert.equal(approvedCopy.experimentalLanguages.es, false);
  const app = open();
  assert.equal(app.use('utils/i18n/locale').resolveAppLanguage('system', 'es-MX'), 'en', 'an Experimental language needs an explicit choice');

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
    assert.deepEqual(choices(app).map((p) => p.title), [phone, 'English', 'Español', '한국어', '简体中文', '繁體中文', '日本語']);
    assert.equal(choice(app, phone).selected, true);
    assert.equal(choice(app, 'English').selected, false);
    assert.deepEqual(choices(app).map((p) => p.subtitle),
      [undefined, undefined, 'Experimental', 'Experimental', 'Experimental', 'Experimental', 'Experimental']);
    assert.match(app.text, /Screens reload in the new language\. Downloads keep going\./);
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

  // A phone with Android 13 or later: its own per-app language and the app's setting end on the same choice.
  const android = { phone: 'en-GB', android: 'system', agreed: 'system' };
  const told = [];
  const steps = [];
  let reloads = 0;
  const expo = {
    __esModule: true,
    requireOptionalNativeModule: () => ({
      appLanguage: () => ({ ...android }),
      setAppLanguage: (choice) => {
        told.push(choice);
        android.android = choice;
        android.agreed = choice;
      },
      forgetStartLink: () => steps.push('forget the start link'),
    }),
    reloadAppAsync: async () => {
      steps.push('reload');
      reloads += 1;
    },
  };
  const kept = data.get('maglev_settings');
  data.delete('maglev_settings');
  const both = createApp({
    stubs: { 'expo-sqlite/kv-store': { __esModule: true, default: kv }, expo },
    sheets: ['AppIconSection', 'TabsSection', 'DensitySheet', 'DensityThumb'],
  });
  const bothStore = both.use('modules/maglev-engine/src/MaglevSettingsStore').settingsStore;
  await both.mount(language(both));
  // Expo answers a reload before the old screens are gone. `gone` is that moment, and here the same screens go on.
  const timer = global.setTimeout;
  const waiting = [];
  const gone = () => waiting.splice(0).forEach((end) => end());
  global.setTimeout = (fn, ms, ...rest) => ms === 3000 ? waiting.push(fn) : timer(fn, ms, ...rest);
  try {
    const { syncLanguage, holdLanguageReload, beforeLanguageReload } = both.use('utils/i18n/switchLanguage');
    const save = (appLanguage) => bothStore.updateSettings((prev) => ({ appearance: { ...prev.appearance, appLanguage } }));
    await both.run(() => choice(both, 'Español').onPress());
    assert.deepEqual(told, ['es'], 'Android hears the choice');
    assert.equal(reloads, 1, 'the screens reload once');
    assert.deepEqual(steps, ['forget the start link', 'reload'], 'the link that started Maglev does not open again');
    await both.run(() => choice(both, '한국어').onPress());
    assert.equal(android.android, 'ko', 'a quick second pick is saved for the screens on their way');
    assert.equal(reloads, 1, 'and starts no second reload');
    gone();
    android.android = 'ja';
    await both.run(() => syncLanguage(save));
    assert.equal(bothStore.getSettings().appearance.appLanguage, 'ja', 'a newer choice in the phone settings wins');
    assert.equal(android.agreed, 'ja');
    assert.equal(reloads, 2);
    gone();
    const release = holdLanguageReload();
    const before = reloads;
    await both.run(() => save('ko'));
    await both.run(() => syncLanguage(save));
    assert.equal(android.android, 'ko', 'a restored choice reaches Android');
    assert.equal(reloads, before, 'a restore is not cut short');
    const page = holdLanguageReload();
    await both.run(() => release());
    assert.equal(reloads, before, 'the page that shows the result still holds the screens');
    await both.run(() => page());
    assert.equal(reloads, before + 1, 'the restored language is shown once the last hold lets go');
    await both.run(() => page());
    assert.equal(reloads, before + 1, 'a hold lets go once');
    gone();

    // A removal in its Undo window ends before the reload, and a hold taken meanwhile still counts.
    steps.length = 0;
    let finish;
    const forget = beforeLanguageReload(() => new Promise((done) => { finish = done; }));
    await both.run(() => syncLanguage(save));
    assert.deepEqual(steps, [], 'the reload waits for the removal');
    const first = finish;
    await both.run(() => syncLanguage(save));
    assert.equal(finish, first, 'a second call during the wait starts nothing');
    await both.run(() => finish());
    assert.deepEqual(steps, ['forget the start link', 'reload']);
    gone();
    await both.run(() => syncLanguage(save));
    const late = holdLanguageReload();
    await both.run(() => finish());
    assert.equal(steps.length, 2, 'a hold that began during the wait keeps the screens');
    forget();
    await both.run(() => late());
    assert.equal(steps.length, 4);

    // The phone keeps its own language and region while Maglev is pinned to another.
    android.phone = 'de-AT';
    const { defaultLanguages } = both.use('utils/subtitles/languages');
    assert.deepEqual(defaultLanguages(), ['de', 'en'], 'subtitles follow the phone and not the language picked for Maglev');
    const { phoneTrackKey } = both.use('utils/videoSites');
    const track = (key, language) => ({ key, language, isDescription: false });
    assert.equal(phoneTrackKey({ audioTracks: [track('k', 'ko'), track('d', 'de')] }), 'd', 'so does the sound of a video');
  } finally {
    global.setTimeout = timer;
    await both.unmount();
  }
  // English keeps the phone's region in dates, also when Android has English picked for Maglev.
  Object.assign(android, { phone: 'en-GB', android: 'en', agreed: 'en' });
  data.set('maglev_settings', JSON.stringify({ version: SETTINGS_SCHEMA_VERSION, settings: { appearance: { appLanguage: 'en' } } }));
  const british = createApp({ stubs: { 'expo-sqlite/kv-store': { __esModule: true, default: kv }, expo } });
  const day = new Date(2026, 1, 3);
  assert.equal(british.use('utils/i18n/locale').formatDate(day), day.toLocaleDateString('en-GB'));
  // Android failing to answer leaves the saved choice in charge instead of stopping the app.
  const broken = () => { throw new Error('no service'); };
  const silent = createApp({ stubs: {
    'expo-sqlite/kv-store': { __esModule: true, default: kv },
    expo: { ...expo, requireOptionalNativeModule: () => ({ appLanguage: broken, setAppLanguage: broken }) },
  } });
  data.set('maglev_settings', JSON.stringify({ version: SETTINGS_SCHEMA_VERSION, settings: { appearance: { appLanguage: 'es' } } }));
  assert.equal(silent.use('utils/i18n/locale').uiLocale(), 'es');

  // A fresh start in each language shows that language's text, from its own bundled file.
  for (const tag of ['es', 'ko', 'zh-Hans', 'zh-Hant', 'ja']) {
    data.set('maglev_settings', JSON.stringify({ version: SETTINGS_SCHEMA_VERSION, settings: { appearance: { appLanguage: tag } } }));
    const started = open();
    await started.mount(language(started));
    try {
      assert.equal(started.use('utils/i18n/locale').uiLocale(), tag);
      const label = require('../release-languages/locales/' + tag + '.json').appLanguage.label;
      assert.notEqual(label, 'Language');
      assert.equal(started.find('Screen').title, label);
      assert.ok(choice(started, 'English'), 'a language keeps its own name');
    } finally {
      await started.unmount();
    }
  }
  // With no approval yet, a question about files or money is English down to its last button, while the rest is translated.
  data.set('maglev_settings', JSON.stringify({ version: SETTINGS_SCHEMA_VERSION, settings: { appearance: { appLanguage: 'es' } } }));
  const spanish = open();
  const question = (name, file, props) => [name, () => spanish.React.createElement(spanish.use(file)[name], props)];
  const noop = () => {};
  let mounted = false;
  const shown = spanish.use('release-languages/locales/es.json');
  const texts = [];
  (function collect(node) { for (const v of Object.values(node)) typeof v === 'string' ? texts.push(v) : collect(v); })(shown);
  const translated = new Set(texts.filter((t) => /^[¿A-ZÁÉÍÓÚÑ]/.test(t)));
  for (const [name, make] of [
    question('ClearFinishedSheet', 'components/transfers/ClearFinishedSheet', { visible: true, count: 2, onClose: noop, onConfirm: noop }),
    question('MobileDataSheet', 'components/search/MobileDataSheet', { note: 'x', onConfirm: noop, onClose: noop }),
  ]) {
    await (mounted ? spanish.show(make()) : spanish.mount(make()));
    mounted = true;
    const labels = spanish.all('Button').map((b) => b.label);
    assert.ok(labels.includes('Cancel'), name + ': ' + labels);
    for (const label of labels) assert.ok(!translated.has(label), name + ' shows ' + label);
  }
  // What a page or another copy file adds to such a question follows its language, and no reason goes missing.
  const english = renderApp();
  const pair = (file, pick) => [pick(spanish.use(file)), pick(english.use(file))];
  const { removeErrorCopy } = spanish.use('components/detail/removeFilesMachine');
  const { notices } = spanish.use('constants/copy');
  const inEnglish = english.use('constants/copy').notices;
  const ask = { visible: true, count: 1, bytes: 5, busy: false, onClose: noop, onConfirm: noop };
  const existing = { title: 'Some files differ', buttons: [] };
  const fileErrors = english.use('constants/transfersCopy').transfersCopy.fileErrors;
  for (const [[name, make], reason] of [
    [question('DeleteSheet', 'components/transfers/DeleteSheet', { ...ask, error: notices.inline.removeTorrentFailed }), inEnglish.inline.removeTorrentFailed],
    [question('DeleteSheet', 'components/transfers/DeleteSheet', { ...ask, error: notices.bulk.unconfirmedRemoval(1) }), inEnglish.bulk.unconfirmedRemoval(1)],
    [question('DeleteSheet', 'components/transfers/DeleteSheet', { ...ask, error: 'Words of the engine.' }), 'Words of the engine.'],
    [question('RemoveFilesSheet', 'components/detail/sheets', { ...ask, error: removeErrorCopy('IO_ERROR', '') }), fileErrors.deleteFailed],
    [question('RemoveFilesSheet', 'components/detail/sheets', { ...ask, error: removeErrorCopy('INTERNAL', 'Words of the engine.') }), 'Words of the engine.'],
    [question('ExistingFilesSheet', 'components/detail/ExistingFilesSheet', { sheet: existing, onClose: noop, onButton: noop, error: removeErrorCopy('INTERNAL', '') }), fileErrors.removeFailed],
  ]) {
    await spanish.show(make());
    const words = [...spanish.all('Banner').flatMap((b) => [b.title, b.body]), ...spanish.all('Sheet').flatMap((s) => [s.title, s.subtitle]),
      ...spanish.all('Button').map((b) => b.label), ...spanish.all('Text').map((t) => t.children)].filter((w) => typeof w === 'string');
    assert.ok(words.includes(reason), name + ' says why: ' + words);
    for (const w of words) assert.ok(!translated.has(w), name + ' shows ' + w);
  }
  {
    const { allowDeviceText, downloadActions, ALLOW_DEVICE_QUESTION } = spanish.use('utils/downloadCopy');
    const summary = notices.browser.batchDone(2, 1, 1, false, ALLOW_DEVICE_QUESTION) + ' ' + allowDeviceText('nas.test');
    assert.equal(summary, inEnglish.browser.batchDone(2, 1, 1) + ' ' + english.use('utils/downloadCopy').allowDeviceText('nas.test'));
    assert.notEqual(notices.browser.batchDone(2, 1, 1), inEnglish.browser.batchDone(2, 1, 1), 'without a question the summary is translated');
    assert.deepEqual(downloadActions({ state: 'error', error: { code: 'LAN_ADDRESS' } }).map((a) => a.label), ['Allow this device', 'Remove']);
    for (const [shown, source] of [
      pair('constants/copy', (m) => m.MOBILE_DATA_TITLE), pair('utils/subtitles/copy', (m) => m.NAME_TAKEN_SHEET_TITLE),
      ...['noName', 'username', 'password', 'title', 'hidden', 'showLabel', 'hideLabel'].map((k) => pair('constants/passwordCopy', (m) => m.passwordCopy.saveWords[k])),
      pair('constants/passwordCopy', (m) => m.passwordCopy.deleteWords.noName),
    ]) assert.equal(shown, source);
  }
  // Once a native speaker approved the question, the words inside it are translated with it.
  {
    const { inLanguageOf } = spanish.use('utils/i18n/defineCopy');
    const line = notices.inline.removeTorrentFailed;
    assert.equal(inLanguageOf('transfers.deletion.cancel', line), inEnglish.inline.removeTorrentFailed);
    assert.equal(inLanguageOf('appLanguage.label', line), line);
  }
  // Every question named in the code is one that waits for approval, or its words would never follow it.
  {
    const fs = require('node:fs');
    const path = require('node:path');
    const root = path.join(__dirname, '..');
    const { sourceMessages } = require('./check-translation-batch.js');
    const { groups } = sourceMessages({ ui: fs.readFileSync(path.join(root, 'locales/en.json'), 'utf8'),
      android: fs.readFileSync(path.join(root, 'modules/maglev-engine/android/src/main/res/values/strings.xml'), 'utf8') }, 'English');
    const waits = new Set([...groups.values()].flat().filter((m) => m.kind === 'ui').map((m) => m.id));
    const named = new Set();
    for (const dir of ['app', 'components', 'constants', 'context', 'utils']) {
      for (const file of fs.readdirSync(path.join(root, dir), { recursive: true })) {
        if (!/\.tsx?$/.test(file)) continue;
        const source = fs.readFileSync(path.join(root, dir, file), 'utf8');
        for (const [, key] of source.matchAll(/(?:inLanguageOf\(|_QUESTION = )'([^']+)'/g)) named.add(key);
      }
    }
    assert.ok(named.size > 8, 'found ' + named.size);
    for (const key of named) assert.ok(waits.has(key), key + ' is in no group of SENSITIVE_FLOWS');
  }
  // A question that costs nothing but a rule is translated down to its last button too.
  await spanish.show(question('RuleRemoval', 'components/settings/RuleRemoval', { target: 'x', onCancel: noop, onConfirm: noop })[1]());
  for (const { label } of spanish.all('Button')) assert.ok(translated.has(label), 'RuleRemoval shows ' + label);
  // A Spanish name too long for its stop hides only what it covers. In English a crowded slider has no names, as before.
  for (const [app, width, stops, seen] of [
    [spanish, 308, ['Automático', '1', '2', '4', '8', '16', '32'], ['Automático', '2', '4', '8', '16', '32']],
    [spanish, 308, ['Desactivado', '1 min', '5 min', '15 min', '30 min', '1 h'], ['Desactivado', '5 min', '15 min', '30 min', '1 h']],
    [spanish, 330, ['Off', '1', '2', '32'], ['Off', '1', '2', '32']],
    [spanish, 130, ['Desactivado', '1 min', 'Desactivado'], []],
    [english, 308, ['Automático', '1', '2', '4', '8', '16', '32'], []],
  ]) {
    const Slider = app.use('components/ui/StepSlider').StepSlider;
    const show = app === spanish ? spanish.show : (el) => app.mount(el);
    await show(app.React.createElement(Slider, { steps: stops.length, stopLabels: stops, index: 0, label: 'Partes', valueText: (i) => stops[i], onChange: noop }));
    await app.run(() => app.find('View', (p) => !!p.onLayout).onLayout({ nativeEvent: { layout: { width } } }));
    const names = app.all('Text').filter((p) => p.importantForAccessibility === 'no' && p.children !== ' ');
    assert.deepEqual(names.map((p) => p.children), seen, 'at ' + width);
    // No name is cut off at the edge of the strip or runs into the next one.
    const spots = names.map((p) => Object.assign({}, ...[p.style].flat(9).filter(Boolean))).filter((st) => st.left !== undefined);
    spots.forEach((st, i) => assert.ok(st.left >= 0 && st.left + st.width <= (spots[i + 1]?.left ?? width), 'name ' + i + ' at ' + width));
  }
  await english.unmount();
  await spanish.unmount();
  const { engineText } = spanish.use('utils/engineText');
  const failures = shown.linkBatch.failures;
  assert.equal(engineText({ code: 'HTTP_STATUS', message: 'The server returned an error.' }, 'F'), failures.HTTP_STATUS);
  assert.equal(engineText({ code: 'HTTP_STATUS', httpStatus: 404, debugMessage: "The file isn't there (404)." }, 'F'), shown.engineFailures.HTTP_404, 'a download is about a file, not a page');
  assert.equal(engineText({ code: 'NETWORK', debugMessage: 'Engine words' }, 'F'), shown.engineFailures.NETWORK);
  assert.equal(engineText({ code: 'INTERNAL', debugMessage: 'Engine words' }, 'F'), 'F', 'the engine speaks only English');
  for (const [code, text] of Object.entries(shown.shareLink)) {
    assert.equal(engineText({ code, message: 'Engine words' }, 'F'), text);
    assert.equal(english.use('utils/engineText').engineText({ code, message: 'Engine words' }, 'F'), 'Engine words', 'English keeps the words of the engine');
  }
  assert.equal(engineText({ code: 'INTERNAL', message: 'Engine words' }, 'F', 'transfers.deletion.cancel'), 'Engine words', 'a question in English can carry them');
  const row = { state: 'failed', error: { code: 'HTTP_STATUS', message: 'The server returned an error.' } };
  assert.equal(spanish.use('utils/downloadCopy').linkProblem(row).body, failures.HTTP_STATUS);
  const elapsed = spanish.use('components/detail/fileHealthMachine').formatElapsed;
  assert.deepEqual([elapsed(5), elapsed(303), elapsed(3720)], ['5 s', '5 min 03 s', '1 h 02 min']);

  data.set('maglev_settings', kept);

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
    assert.deepEqual(radios().map((row) => row.accessibilityLabel), [phone, 'English',
      ...['Español', '한국어', '简体中文', '繁體中文', '日本語'].map((name) => name + ', Experimental')]);
    assert.match(accessible.text, /Experimental languages are AI translations that native speakers haven't approved yet\./);
    assert.deepEqual(selected(), [phone]);
    await accessible.run(() => radios()[1].onPress());
    assert.deepEqual(selected(), ['English']);
  } finally {
    await accessible.unmount();
  }
  // A wrapping title moves its value below it in a translation. English rows keep the layout they were written for.
  for (const [tag, moves] of [['en', false], ['es', true]]) {
    data.set('maglev_settings', JSON.stringify({ version: SETTINGS_SCHEMA_VERSION, settings: { appearance: { appLanguage: tag } } }));
    const real = createApp({ realUi: true, stubs: { 'expo-sqlite/kv-store': { __esModule: true, default: kv } } });
    const { ListRow } = real.use('components/ui/ListRow');
    await real.mount(real.React.createElement(ListRow, { title: 'Speed and sharing', value: '3 at a time', onPress: noop }));
    try {
      const wrap = real.find('Text', (p) => p.children === 'Speed and sharing').onTextLayout;
      assert.equal(typeof wrap === 'function', moves, tag);
      if (wrap) await real.run(() => wrap({ nativeEvent: { lines: [{}, {}] } }));
      assert.equal(real.all('Text').filter((p) => p.children === '3 at a time' && p.numberOfLines === 3).length, moves ? 1 : 0, tag);
    } finally {
      await real.unmount();
    }
  }
  console.log('App language routing, choices, migration, backup and restart passed.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
