#!/usr/bin/env node
// Exercises the Backup screen's real callbacks against controlled picker and backup boundaries.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const format = require('../utils/backup/format.ts');
const importBackup = require('../utils/backup/import.ts');

const source = fs.readFileSync('app/settings/backup.tsx', 'utf8');
const copySource = fs.readFileSync('constants/copy.ts', 'utf8');
const begin = copySource.indexOf('export const backupCopy =');
const end = copySource.indexOf('\n} as const;', begin) + '\n} as const;'.length;
assert(begin >= 0 && end > begin, 'backup copy exists');
const compile = (text, jsx = false) => ts.transpileModule(text, { compilerOptions: {
  module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, ...(jsx ? { jsx: ts.JsxEmit.React } : {}),
} }).outputText;
const copyExports = {};
vm.runInNewContext(compile(copySource.slice(begin, end)), { exports: copyExports });
const copy = copyExports.backupCopy;
const all = ['settings', 'browser', 'bookmarks', 'search', 'feeds', 'schedule', 'assistant', 'torrents', 'downloads', 'history'];
assert.deepEqual([...format.BACKUP_PARTS], all, 'backend and screen agree on all categories and their order');
const emptyPending = { torrentsAdded: 0, addedTorrents: [], addedDownloads: [], addedQueueIds: [] };
const standard = all.filter((p) => p !== 'history');

function screen({ storedStats = false, restore, schedule = {}, syncPeriodic = async () => {} } = {}) {
  let states = [], at = 0, tree;
  let focusSetup, focusCleanup;
  const listeners = new Set();
  let poll;
  const calls = { exports: [], restores: [], picks: 0, starts: [], haptics: [] };
  let startResult = { started: 0, torrentsNotStarted: 0, pending: emptyPending, queuesMissing: 0 };
  let saveResult = { cancelled: true }, pickResult = { cancelled: true }, applyResult = {
    settingsApplied: true, prefsApplied: [format.PREF_KEYS.bookmarks],
    torrentsAdded: 0, torrentsSkipped: 0, torrentsFailed: 0, downloadsAdded: 0, downloadsSkipped: 0, downloadsFailed: 0,
    downloadsQueued: 0, downloadsExpired: 0, debridSignIn: [], secretsRemoved: [], defaultFolderCount: 0,
    resetSortFolders: [], addedTorrents: [], addedDownloads: [], addedQueueIds: [], historyAdded: 0, historyFailed: false, statsFailed: false,
  };
  const el = (type, props, ...children) => typeof type === 'function'
    ? type({ ...props, children }) : ({ type, props: { ...props, children } });
  const hooks = {
    createElement: el,
    Fragment: 'Fragment',
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (value) => {
      const i = at++;
      if (!(i in states)) states[i] = { current: value };
      return states[i];
    },
    useState: (init) => {
      const i = at++;
      if (!(i in states)) states[i] = typeof init === 'function' ? init() : init;
      return [states[i], (next) => { states[i] = typeof next === 'function' ? next(states[i]) : next; }];
    },
  };
  const parts = Object.fromEntries(['Banner', 'Button', 'ButtonPair', 'ListRow', 'Toggle', 'SectionHeader'].map((x) => [x, x]));
  const mock = {
    react: { __esModule: true, default: hooks, ...hooks },
    '../../utils/useForegroundPoll': { useForegroundPoll: (refresh, options) => {
      poll = options.enabled ? refresh : undefined;
    } },
    'react-native': { StyleSheet: { create: (x) => x }, Text: 'Text',
      AppState: { addEventListener: (event, fn) => {
        assert.equal(event, 'change');
        listeners.add(fn);
        return { remove: () => listeners.delete(fn) };
      } } },
    'expo-router': { Stack: { Screen: 'Stack.Screen' }, useRouter: () => ({ push() {} }), useIsFocused: () => true,
      useFocusEffect: (fn) => { if (!focusSetup) { focusSetup = fn; focusCleanup = fn(); } } },
    'maglev-engine': { maglevEngine: { pickFolder: async () => ({ uri: 'content://folder', displayName: 'Copies', permissionPersisted: true }) } },
    '../../utils/backup/periodic': { periodic: async (command, args) => {
      if (command === 'configure') {
        calls.schedule = args;
        if (args.expectedRevision !== undefined && args.expectedRevision !== (schedule.revision ?? 0)) throw Error('stale configuration');
        schedule = { ...schedule, ...args, revision: (schedule.revision ?? 0) + 1 };
      }
      return schedule;
    }, syncPeriodic },
    '../../context/ThemeContext': { useTheme: () => ({ colors: { text: 'text' } }) },
    '../../constants/theme': { spacing: { xs: 1 }, type: { body: {} } },
    '../../components/ui': { ...parts, Dialog: p => p.visible ? el('Dialog', p, ...p.children) : null },
    '../../components/settings/SettingsParts': { Caption: 'Caption', Card: 'Card', SettingsPage: 'SettingsPage' },
    '../../components/settings/settingsFocus': { FocusAnchor: 'FocusAnchor', rowKey: (x) => `row:${x.toLowerCase()}` },
    '../../constants/copy': { backupCopy: copy },
    '../../constants/haptics': { haptic: (verb) => calls.haptics.push(verb) },
    '../../modules/maglev-engine/src/sortFolders': { DEFAULT_SORT_FOLDERS: {} },
    '../../utils/feeds': { relativeTime: () => 'now' },
    '../../utils/backup/io': {
      getLastBackupAt: () => 0,
      exportBackup: async (opts) => { calls.exports.push(opts); return saveResult; },
      pickBackup: async () => { calls.picks++; return pickResult; },
      applyBackup: async (b, p) => { calls.restores.push({ backup: b, parts: [...p] }); return restore ? restore(b, p) : applyResult; },
    },
    '../../utils/backup/format': {
      BACKUP_PARTS: format.BACKUP_PARTS, PART_PREFS: format.PART_PREFS, availableParts: format.availableParts,
      previewCounts: format.previewCounts, previewSentence: format.previewSentence,
    },
    '../../utils/backup/statsOption': {
      getIncludeStats: () => storedStats, setIncludeStats(on) { storedStats = on; }, exportOptions: (includeStats) => ({ includeStats }),
      hasStats: require('../utils/backup/statsOption.ts').hasStats,
      restoreParts: require('../utils/backup/statsOption.ts').restoreParts,
    },
    '../../utils/debridCopy': { DEBRID_NAMES: {} },
    '../../utils/backup/import': { hasStartTargets: importBackup.hasStartTargets, startAdded: async (result) => { calls.starts.push(result); return startResult; } },
  };
  const exports = {};
  vm.runInNewContext(compile(source, true), { exports, require: (name) => {
    if (!(name in mock)) throw new Error(`Unexpected import: ${name}`);
    return mock[name];
  }});
  const render = () => { at = 0; tree = exports.default(); return tree; };
  function nodes(node, result = []) {
    if (!node || typeof node !== 'object') return result;
    if (Array.isArray(node)) { node.forEach((x) => nodes(x, result)); return result; }
    if (node.type) result.push(node);
    if (node.props) for (const value of Object.values(node.props)) nodes(value, result);
    return result;
  }
  const find = (type, predicate) => nodes(tree).find((n) => n.type === type && predicate(n.props));
  const toggle = (label) => {
    const n = find('Toggle', (p) => p.accessibilityLabel === label);
    assert(n, `missing toggle ${label}`);
    return n;
  };
  const change = (label, value) => { toggle(label).props.onValueChange(value); render(); };
  const button = (label) => {
    const n = find('Button', (p) => p.label === label);
    assert(n, `missing button ${label}`);
    return n;
  };
  const press = async (node) => { await node.props.onPress(); await new Promise(setImmediate); render(); };
  const header = () => {
    const n = find('SectionHeader', (p) => p.title === copy.exportPartsHeader);
    assert(n, 'missing export selection header');
    return n;
  };
  render();
  return { render, find, rows: (type) => nodes(tree).filter((n) => n.type === type), toggle, change, button, press, header, calls,
    setSave: (r) => { saveResult = r; }, setPick: (r) => { pickResult = r; }, setApply: (r) => { applyResult = r; },
    setStart: (r) => { startResult = r; }, setSchedule: (next) => { schedule = next; },
    blur: () => { if (focusCleanup) focusCleanup(); },
    appState: state => listeners.forEach(fn => fn(state)),
    subscriptions: () => listeners.size,
    poll: () => poll,
    focus: () => { if (focusSetup) focusCleanup = focusSetup(); render(); } };
}

(async () => {
  for (const [parts, sentence] of [
    [['browser'], 'This backup has browser preferences.'],
    [['bookmarks'], 'This backup has 1 bookmark.'],
    [['browser', 'bookmarks'], 'This backup has 1 bookmark and browser preferences.'],
    [[], 'This backup is empty.'],
  ]) {
    const file = require('../utils/backup/migrate.ts').parseBackup(JSON.stringify({
      format: 'maglev-backup', v: 2, parts, prefs: {
        [format.PREF_KEYS.browser]: { showSiteIcons: false },
        [format.PREF_KEYS.bookmarks]: [{ id: 'one', url: 'https://example.invalid/' }],
      },
    }));
    assert.equal(file.ok, true);
    const preview = screen();
    preview.setPick({ ok: true, result: file });
    await preview.press(preview.find('ListRow', p => p.title === copy.restore.title));
    const summary = () => preview.rows('Text').flatMap(n => n.props.children).find(s => typeof s === 'string' && s.startsWith('This backup'));
    assert.equal(summary(), sentence);
    assert.deepEqual(preview.rows('Toggle').map(n => n.props.accessibilityLabel).sort(), parts.map(p => copy.parts[p]).sort());
    for (const part of parts) {
      assert.equal(preview.toggle(copy.parts[part]).props.value, true);
      preview.change(copy.parts[part], false);
      assert.equal(preview.toggle(copy.parts[part]).props.value, false);
    }
    assert.equal(summary(), sentence, 'the file summary stays fixed when changing restore choices');
    assert.equal(preview.button(copy.restoreAction).props.disabled, true);
    if (parts.length) {
      const selected = parts.at(-1);
      preview.change(copy.parts[selected], true);
      assert.equal(preview.button(copy.restoreAction).props.disabled, false);
      await preview.press(preview.button(copy.restoreAction));
      assert.deepEqual([...preview.calls.restores[0].parts], [selected]);
    }
    console.log('preview verified', parts, sentence);
  }
  {
    const preview = screen();
    const plain = JSON.stringify({ format: 'maglev-backup', v: 2, parts: ['browser'], encrypted: true,
      prefs: { [format.PREF_KEYS.browser]: { showSiteIcons: false } } });
    let contents = 'MAGLEV-AES1:fixture';
    const io = {};
    const modules = {
      'expo-document-picker': { getDocumentAsync: async () => ({ assets: [{ uri: 'content://fixture/backup' }] }) },
      'expo-file-system': { File: class { async text() { return contents; } } },
      './migrate': require('../utils/backup/migrate.ts'),
      './periodic': { periodic: async (command, { text }) => {
        if (command !== 'decrypt' || text !== 'MAGLEV-AES1:fixture') throw Error('unreadable copy');
        return plain;
      } },
    };
    vm.runInNewContext(compile(fs.readFileSync('utils/backup/io.ts', 'utf8')), {
      exports: io, require: name => modules[name] ?? {},
    });
    const pick = async () => {
      preview.setPick(await io.pickBackup());
      await preview.press(preview.find('ListRow', p => p.title === copy.restore.title));
    };
    const captions = () => preview.rows('Caption').flatMap(n => n.props.children).join(' ');
    await pick();
    preview.change(copy.parts.browser, false);
    assert.match(captions(), /is encrypted.*only.*this/i, 'the encrypted file stays identified after a selection change');
    assert.doesNotMatch(captions(), /not encrypted|anyone with the file/i);
    await preview.press(preview.button('Cancel'));
    contents = plain;
    await pick();
    assert(captions().includes(copy.fileAccess), 'plaintext cannot claim encryption in its JSON');
    await preview.press(preview.button('Cancel'));
    contents = 'MAGLEV-AES1:invalid';
    await pick();
    assert(preview.find('Banner', p => p.title === copy.readFailed), 'failed decryption stays a read error');
    assert(!preview.find('Button', p => p.label === copy.restoreAction));
  }
  {
    const twice = screen();
    let release;
    twice.setPick(new Promise((resolve) => { release = resolve; }));
    const open = twice.find('ListRow', (p) => p.title === copy.restore.title).props.onPress;
    const first = open(), second = open();
    assert.equal(twice.calls.picks, 1, 'a second tap cannot start another picker');
    release({ cancelled: true });
    await Promise.all([first, second]);
  }
  {
    const remembered = screen({ storedStats: true });
    assert.equal(remembered.toggle(copy.includeStats.restore).props.value, true, 'the existing stats preference is kept');
    assert.equal(remembered.toggle(copy.parts.history).props.value, false, 'stored stats never enables history');
    await remembered.press(remembered.button(copy.exportAction(standard.length + 1)));
    assert.equal(remembered.calls.exports[0].includeStats, true, 'the remembered stats preference reaches export');
    assert(!remembered.calls.exports[0].parts.includes('history'), 'remembered stats does not include history');
  }
  {
    const partial = screen();
    partial.setSave({ ok: false, folder: true, partialFile: true, partialFileName: 'partial-backup.json' });
    await partial.press(partial.button(copy.exportAction(standard.length)));
    const banner = partial.find('Banner', (p) => p.title === copy.exportFailed);
    assert(banner && /partial.*file|file.*partial/i.test(banner.props.body), 'warn when a partial file could not be removed');
    assert.match(banner.props.body, /folder/i, 'identify where the remaining file may be');
    assert.match(banner.props.body, /read/i, 'explain that it may contain readable data');
    assert.match(banner.props.body, /partial-backup\.json/, 'name the file that could not be removed');
  }
  for (const { omittedDownloadLinks, tone, expected } of [
    { omittedDownloadLinks: undefined, tone: 'success' },
    { omittedDownloadLinks: 1, tone: 'warning', expected: '1 download link was left out of this backup.' },
    { omittedDownloadLinks: 2, tone: 'warning', expected: '2 download links were left out of this backup.' },
  ]) {
    const complete = screen();
    const fileName = 'saved-backup.json';
    complete.setSave({ ok: true, fileName, count: 0, omittedDownloadLinks });
    await complete.press(complete.button(copy.exportAction(standard.length)));
    const banner = complete.find('Banner', (p) => p.title === copy.exportDone);
    assert(banner, 'the backup is still reported as saved');
    assert.equal(banner.props.tone, tone);
    const name = copy.exportDoneName(fileName);
    assert.equal(banner.props.body, expected ? name + '\n' + expected : name);
  }
  {
    const preparing = screen();
    let release;
    preparing.setSave(new Promise((resolve) => { release = resolve; }));
    const pending = preparing.button(copy.exportAction(standard.length)).props.onPress();
    preparing.render();
    assert(preparing.find('Caption', (p) => p.children.includes(copy.preparing)), 'export shows a preparing status');
    assert(!preparing.find('Caption', (p) => p.children.includes(copy.restoring)), 'export never says it is restoring');
    release({ cancelled: true }); await pending;
  }
  {
    const scheduled = screen();
    await new Promise(setImmediate);
    scheduled.change(copy.parts.history, true);
    scheduled.change(copy.parts.downloads, false);
    await scheduled.press(scheduled.find('ListRow', p => p.title === 'Backup folder and contents'));
    assert.equal(scheduled.calls.schedule.enabled, false, 'choosing a folder never opts in');
    assert.deepEqual([...scheduled.calls.schedule.options.parts], standard.filter(p => p !== 'downloads'));
    assert.equal(scheduled.calls.schedule.expectedRevision, 0);
    scheduled.change('Hourly backups', true);
    assert.equal(scheduled.calls.schedule.enabled, true);
  }
  {
    const saved = { revision: 4, enabled: true, failed: true, name: 'Copies', folder: 'content://folder',
      options: { parts: ['bookmarks'], includeStats: false } };
    const folderRow = ui => ui.find('ListRow', p => p.title === 'Backup folder and contents');
    const settle = async ui => { await new Promise(setImmediate); ui.render(); };
    const pin = screen({ schedule: { ...saved, safeguard: { fileName: 'old.maglev', folderName: 'Original', verifiedAt: 123 } } });
    await settle(pin);
    const details = pin.rows('Caption').map(row => String(row.props.children)).join(' ');
    assert.match(details, /safeguard/i);
    assert.match(details, /old.maglev/);
    assert.match(details, /Original/);
    assert.match(details, /uninstalling or clearing app data/);
    const foreground = screen({ schedule: saved });
    const unfinished = () => foreground.rows('Caption').some(row => String(row.props.children).includes('Backup unfinished'));
    await settle(foreground);
    assert(unfinished());
    foreground.appState('background');
    foreground.setSchedule({ ...saved, failed: false });
    foreground.appState('active');
    await settle(foreground);
    assert(!unfinished(), 'returning to the open screen must reflect a successful background retry');
    let resolveOld;
    foreground.setSchedule(new Promise(resolve => { resolveOld = resolve; }));
    foreground.appState('active');
    foreground.setSchedule(saved);
    foreground.appState('active');
    await settle(foreground);
    resolveOld({ ...saved, failed: false });
    await settle(foreground);
    assert(unfinished(), 'a late read must not hide a newer failure');
    foreground.blur();
    assert.equal(foreground.subscriptions(), 0);
    foreground.focus();
    assert.equal(foreground.subscriptions(), 1);
    const running = screen({ schedule: { ...saved, running: true } });
    await settle(running);
    assert(!running.rows('Caption').some(row => String(row.props.children).includes('Backup unfinished')),
      'a pending backup is not a failure');
    assert(running.poll(), 'track completion while the worker is writing');
    running.setSchedule({ ...saved, running: false, failed: false, current: { verifiedAt: 123 } });
    await running.poll()();
    await settle(running);
    assert.equal(running.poll(), undefined, 'stop checking once the worker finishes');
    assert.match(running.find('ListRow', p => p.title === 'Hourly backups').props.subtitle, /Last saved/);
    running.setSchedule(Promise.reject(Error('load failed')));
    running.appState('active');
    await settle(running);
    assert(running.find('Banner', p => p.title === copy.scheduleLoadFailed.text));
    running.setSchedule(saved);
    running.appState('active');
    await settle(running);
    assert(!running.find('Banner', p => p.title === copy.scheduleLoadFailed.text), 'successful reload clears the load error');
    const ui = screen({ schedule: saved, storedStats: true });
    await settle(ui);
    await ui.press(folderRow(ui));
    assert.deepEqual([...ui.calls.schedule.options.parts], ['bookmarks'], 'renewing access preserves the original scope');
    assert.equal(ui.calls.schedule.options.includeStats, false, 'remembered manual stats do not expand hourly copies');
    assert.equal(ui.calls.schedule.enabled, true);
    assert.equal(ui.calls.schedule.expectedRevision, 4);
    ui.change(copy.parts.history, true);
    ui.change(copy.parts.downloads, false);
    await ui.press(folderRow(ui));
    assert.deepEqual([...ui.calls.schedule.options.parts], ['bookmarks'], 'changing manual choices is not consent to include them');
    ui.change('Hourly backups', false);
    await settle(ui);
    const review = () => {
      ui.find('SectionHeader', p => p.actionLabel === copy.reviewHourly).props.onAction();
      ui.render();
    };
    review();
    const summary = ui.rows('Dialog')[0].props.children[0];
    assert.equal(summary.type, 'Text');
    assert.match(summary.props.children.join(' '), /Stats/);
    assert.doesNotMatch(summary.props.children.join(' '), /Browsing history|Downloads/);
    const staleApply = ui.button(copy.applyHourly).props.onPress;
    await ui.press(ui.button('Cancel'));
    staleApply(); await settle(ui);
    assert.equal(ui.calls.schedule.options, undefined, 'cancel keeps the saved choices');
    review();
    await ui.press(ui.button(copy.applyHourly));
    assert.deepEqual([...ui.calls.schedule.options.parts], standard.filter(p => p !== 'downloads'));
    assert.equal(ui.calls.schedule.options.includeStats, true);
    assert.equal(ui.calls.schedule.enabled, false, 'changing parts does not enable the schedule');
    assert.equal(ui.calls.schedule.folder, saved.folder);

    let release;
    const slow = screen({ schedule: new Promise(resolve => { release = resolve; }) });
    assert(folderRow(slow).props.disabled, 'wait for consent to load before opening the folder picker');
    slow.change('Hourly backups', true);
    assert.equal(slow.calls.schedule, undefined);
    slow.blur();
    slow.setSchedule(saved);
    slow.focus();
    await settle(slow);
    release({});
    await settle(slow);
    assert(slow.toggle('Hourly backups').props.value, 'a stale load cannot replace the active schedule');
    slow.header().props.onAction(); slow.render();
    assert(!folderRow(slow).props.disabled, 'renewal still works with no manual choices');

    let rejectRegistration;
    const resumed = screen({ schedule: { ...saved, enabled: false }, syncPeriodic: next =>
      next.enabled ? new Promise((_, reject) => { rejectRegistration = reject; }) : Promise.resolve() });
    await settle(resumed);
    resumed.change('Hourly backups', true);
    await settle(resumed);
    resumed.blur(); resumed.focus();
    await settle(resumed);
    rejectRegistration(Error('registration failed'));
    await settle(resumed);
    assert.equal(resumed.toggle('Hourly backups').props.value, false, 'returning mid-registration shows the rolled back choice');

    for (const raced of [false, true]) {
      const disabled = { ...saved, enabled: false };
      const failed = screen({ schedule: disabled, syncPeriodic: async next => {
        if (next.enabled) {
          if (raced) failed.setSchedule({ ...saved, revision: 6, options: { parts: ['browser'], includeStats: true } });
          throw Error('registration blocked');
        }
      } });
      await settle(failed);
      failed.change('Hourly backups', true);
      await settle(failed);
      assert.equal(failed.calls.schedule.expectedRevision, 5);
      assert.equal(failed.toggle('Hourly backups').props.value, raced, 'rollback must only affect the failed opt-in');
      assert(failed.find('Banner', p => p.tone === 'danger'));
    }
  }
  const s = screen();
  {
    const indexExports = {};
    vm.runInNewContext(compile(fs.readFileSync('utils/settingsIndex.ts', 'utf8')), { exports: indexExports });
    const rowSource = fs.readFileSync('components/ui/ListRow.tsx', 'utf8');
    assert(/<FocusAnchor anchorKey=\{rowKey\(props\.title\)\}>/.test(rowSource), 'ListRow registers its visible title');
    for (const p of all) {
      const title = copy.parts[p];
      const result = indexExports.searchSettings(`${title} backup`);
      const entry = result.find((x) => x.page === 'backup' && x.title === title);
      assert(entry, `search must find the backup category ${title}`);
      assert.equal(entry.section, copy.exportPartsHeader, `${title} points to the visible export section`);
      assert(s.find('ListRow', (props) => props.title === title), `${title} has a mounted row anchor`);
    }
    assert(s.find('FocusAnchor', (props) => props.anchorKey === 'row:export backup'), 'export action has a matching anchor');
    const statsEntry = indexExports.searchSettings('stats backup').find((x) => x.page === 'backup' && x.title === copy.includeStats.restore);
    assert(statsEntry && statsEntry.section === copy.exportPartsHeader, 'stats search targets the visible row');
    assert(s.find('ListRow', (props) => props.title === copy.includeStats.restore), 'stats has a mounted row anchor');
  }
  for (const p of standard) assert.equal(s.toggle(copy.parts[p]).props.value, true, `${p} starts selected`);
  assert.equal(s.toggle(copy.parts.history).props.value, false, 'history starts off');
  const exportTitles = s.rows('ListRow').map((n) => n.props.title);
  assert(exportTitles.indexOf(copy.includeStats.restore) < exportTitles.indexOf(copy.parts.history), 'history follows stats as in the approved selection');
  assert.equal(s.toggle(copy.includeStats.restore).props.value, false, 'stats starts off');
  assert.match(copy.historyNote, /sites you visited/i);
  assert.match(copy.historyNote, /anyone.*file.*read/i);
  assert.match(copy.fileAccess ?? '', /not encrypted.*anyone.*file.*read/i, 'backup explains that the file is readable');
  const historyWarning = s.find('ListRow', (p) => p.title === copy.parts.history).props.subtitle;
  assert.match(historyWarning, /normal browsing history/i);
  assert.match(historyWarning, /sites.*page paths/i);
  assert.match(historyWarning, /visit times.*counts/i);
  assert.match(historyWarning, /no page titles/i);
  assert.match(historyWarning, /anyone.*file.*read/i);
  assert.match(s.find('ListRow', (p) => p.title === copy.includeStats.restore).props.subtitle, /statistics.*names and sites/i);

  const statsNote = (view) => view.find('ListRow', (p) => p.title === copy.includeStats.restore).props.subtitle;
  assert.equal(statsNote(s), copy.includeStats.note, 'export renders the stats disclosure');
  assert.match(statsNote(s), /daily and monthly totals include private activity/i);
  assert(s.rows('Caption').some((c) => c.props.children.includes(copy.secrets)));
  assert.match(copy.secrets, /links.*(may|can|still)/i, 'links can contain secrets the app cannot spot');
  for (const [reason, words] of [['empty', /nothing.*(save|back up)|no.*data.*back up/i], ['transfers', /read.*transfer/i]]) {
    const view = screen();
    view.setSave({ ok: false, folder: false, reason });
    await view.press(view.button(copy.exportAction(standard.length)));
    const banner = view.find('Banner', (p) => p.title === copy.exportFailed);
    assert.match(banner.props.body, words);
    assert.equal(banner.props.tone, 'danger');
  }
  for (const folder of [false, true]) {
    const failed = screen();
    failed.change(copy.parts.history, true);
    failed.setSave({ ok: false, folder });
    await failed.press(failed.button(copy.exportAction(standard.length + 1)));
    const banner = failed.find('Banner', (p) => p.tone === 'danger' && p.title === copy.exportFailed);
    assert(banner, 'a failed export must be visible');
    assert.match(banner.props.body, folder ? /write.*folder/i : /prepare.*selected/i);
    assert.equal(failed.toggle(copy.parts.history).props.value, false, 'failed export forgets history consent');
  }
  {
    const thrown = screen();
    thrown.setSave(Promise.reject(new Error('failed')));
    await thrown.press(thrown.button(copy.exportAction(standard.length)));
    assert(thrown.find('Banner', (p) => p.tone === 'danger' && p.title === copy.exportFailed), 'unexpected export errors are visible');
  }

  s.header().props.onAction(); s.render();
  assert(standard.every((p) => !s.toggle(copy.parts[p]).props.value), 'select none clears categories');
  assert(s.button(copy.exportAction(0)).props.disabled, 'empty export is disabled');
  await s.press(s.button(copy.exportAction(0)));
  assert.equal(s.calls.exports.length, 0, 'empty export cannot run');
  s.header().props.onAction(); s.render();
  assert(standard.every((p) => s.toggle(copy.parts[p]).props.value), 'select standard restores standard categories');
  assert.equal(s.toggle(copy.parts.history).props.value, false, 'select standard never enables history');
  assert.equal(s.toggle(copy.includeStats.restore).props.value, false, 'select standard leaves stats off');

  s.change(copy.parts.history, true);
  await s.press(s.button(copy.exportAction(standard.length + 1)));
  assert.deepEqual([...s.calls.exports[0].parts], [...standard, 'history'], 'only selected categories are exported');
  assert.equal(s.calls.exports[0].includeStats, false);
  assert.equal(s.toggle(copy.parts.history).props.value, false, 'cancelled export forgets history consent');
  await s.press(s.button(copy.exportAction(standard.length)));
  assert(!s.calls.exports[1].parts.includes('history'), 'each export requires history consent again');

  {
    const cleared = screen();
    const staleExport = cleared.button(copy.exportAction(standard.length)).props.onPress;
    cleared.header().props.onAction(); cleared.render();
    await staleExport();
    assert.equal(cleared.calls.exports.length, 0, 'an old export callback cannot use a cleared selection');
    const stale = screen();
    stale.change(copy.parts.history, true);
    const exportAgain = stale.button(copy.exportAction(standard.length + 1)).props.onPress;
    const oldToggle = stale.toggle(copy.parts.history).props.onValueChange;
    let resolveSave;
    stale.setSave(new Promise(resolve => { resolveSave = resolve; }));
    const exporting = exportAgain();
    stale.render();
    const busyToggle = stale.toggle(copy.parts.history).props.onValueChange;
    oldToggle(true);
    resolveSave({cancelled: true});
    await exporting;
    oldToggle(true);
    busyToggle(true);
    await exportAgain();
    assert.equal(stale.calls.exports.length, 1, 'an old export button cannot launch the next picker');
    stale.render();
    assert.equal(stale.toggle(copy.parts.history).props.value, false, 'late toggle events cannot restore history consent');
    await stale.press(stale.button(copy.exportAction(standard.length)));
    assert.equal(stale.calls.exports.length, 2);
    assert(!stale.calls.exports[1].parts.includes('history'), 'an old export callback cannot reuse history consent');
  }
  {
    const stats = screen();
    stats.change(copy.includeStats.restore, true);
    await stats.press(stats.button(copy.exportAction(standard.length + 1)));
    assert.equal(stats.calls.exports[0].includeStats, true, 'stats is passed separately to export');
    assert(!stats.calls.exports[0].parts.includes('stats'), 'stats is not a backup part');
    stats.header().props.onAction(); stats.render();
    stats.change(copy.includeStats.restore, true);
    await stats.press(stats.button(copy.exportAction(1)));
    assert.deepEqual([...stats.calls.exports[1].parts], [], 'stats alone does not select other categories');
    assert.equal(stats.calls.exports[1].includeStats, true, 'stats alone is a nonempty export');
    const cancelled = screen();
    cancelled.change(copy.parts.history, true);
    await cancelled.press(cancelled.find('ListRow', (p) => p.title === copy.restore.title));
    assert.equal(cancelled.toggle(copy.parts.history).props.value, false, 'cancelled file picker resets export history');
  }
  const backup = { format: 'maglev-backup', v: 2, app: '', created: 1, settings: {},
    prefs: { [format.PREF_KEYS.bookmarks]: [] }, torrents: [], downloads: [],
    parts: ['settings', 'bookmarks', 'history'], history: [{ url: 'https://page.test/', title: '', host: 'page.test', firstVisited: 1, lastVisited: 1, visits: 1 }],
    stats: { records: [] } };
  {
    const scheduleOnly = screen();
    scheduleOnly.setPick({ok: true, result: {ok: true, backup: {
      ...backup, settings: null, prefs: {[format.PREF_KEYS.schedule]: {enabled: false, rules: []}},
      parts: ['schedule'], history: undefined, stats: undefined,
    }}});
    await scheduleOnly.press(scheduleOnly.find('ListRow', (p) => p.title === copy.restore.title));
    assert.match(scheduleOnly.find('ListRow', (p) => p.title === copy.parts.schedule).props.subtitle ?? '', /replaces.*schedule/i);
    assert.match(statsNote(s), /selected public transfers/i);
  }
  {
    const root = '/storage/emulated/0/Android/data/com.maglev/files/Download/Staging';
    const pick = root + '/.picked/tree/Film';
    const ordinary = '/storage/emulated/0/Download/Trips';
    const queueUrl = 'https://video.example/film';
    const torrent = 'a'.repeat(40);
    const run = new Function('require', 'exports', compile(fs.readFileSync('utils/backup/io.ts', 'utf8')));
    for (const [label, folder, expected] of [
      ['active', root + '/Film', 'default'], ['bound', pick, 'exact'],
      ['missing', root + '/Film', 'review'], ['stale', root + '/Film', 'review'],
      ['lost', root + '/Film', 'review'], ['uncertain', root, 'review'],
      ['revoked', pick, 'review'], ['old phone', pick, 'review'],
      ['unreadable', pick, 'review'], ['unbound', root + '/.picked/', 'review'],
      ['direct', ordinary, 'exact'], ['read only', ordinary, 'review'],
      ['gone', ordinary, 'default'],
    ]) {
      const calls = [];
      const engine = {
        listTorrents: async () => ({ok: true, torrents: [], downloads: []}),
        videoWorkList: async () => ({ok: true, queues: []}),
        getStorageStatus: async () => ({path: label === 'stale' ? ordinary : root, safLost: label === 'lost', safUnverified: label === 'uncertain'}),
        getFreeSpace: async () => ({ok: true, path: folder, mode: label === 'old phone' ? 'direct' : 'staging', stagingRoot: root}),
        folderWritable: async () => {
          if (label === 'unreadable') throw Error('provider unavailable');
          return {ok: true, writable: label !== 'revoked' && label !== 'read only'};
        },
        addTorrent: async (_, opts) => {
          calls.push(['torrent', opts.outputFolder ?? null]);
          return {ok: true, id: torrent, infoHash: torrent, backupInstanceId: 'b'.repeat(32)};
        },
        addDownload: async (_, opts) => {
          calls.push(['file', opts.folder]);
          return {ok: true, id: 'dl_' + 'c'.repeat(32), transferInstance: 'a'.repeat(32)};
        },
        videoQueueStart: async q => { calls.push(['video', q.folder ?? null]); return {ok: true, id: 'queue'}; },
      };
      const imports = {
        'maglev-engine': {maglevEngine: engine}, './format': format, './import': importBackup,
        '../prefs/browser': {getBrowserPrefs: () => ({})},
        'expo-file-system': {Directory: class { get exists() { return label !== 'gone' && label !== 'missing'; } }},
      };
      const adapter = {};
      run(id => imports[id] ?? {}, adapter);
      const ui = screen({restore: adapter.applyBackup});
      const file = {...backup, parts: ['torrents', 'downloads'], prefs: {}, settings: null, stats: undefined, history: undefined,
        torrents: [{infoHash: torrent, magnet: 'magnet:?xt=urn:btih:' + torrent, folder}],
        downloads: [{url: 'https://files.example/film', folder}, {url: queueUrl, folder, video: {kind: 'video', page: queueUrl}}],
      };
      ui.setPick({ok: true, result: {ok: true, backup: file}});
      await ui.press(ui.find('ListRow', p => p.title === copy.restore.title));
      assert(ui.find('Caption', p => p.children.some(line => /default folder/i.test(line))),
        'the restore preview explains the destination fallback before submission');
      await ui.press(ui.button(copy.restoreAction));
      const target = expected === 'exact' ? folder : null;
      assert.deepEqual(calls, expected === 'review' ? [] : [['torrent',target],['file',target],['video',target]], label);
      const text = ui.rows('Text').flatMap(n => n.props.children).join(' ');
      if (expected === 'review') {
        assert(ui.find('Banner', p => p.title === 'Restore incomplete'), label);
        assert.match(text, /pick.*folder/i, label);
        assert(!ui.find('Button', p => p.label === copy.startAll), label);
      } else {
        assert(ui.find('Button', p => p.label === copy.startAll), label);
        assert.equal(/default folder/i.test(text), expected === 'default', label);
      }
    }
  }
  {
    const browser = screen();
    const file = { ...backup, settings: null, stats: undefined, parts: ['browser'],
      prefs: { [format.PREF_KEYS.browser]: { searchEngine: 'bing' } } };
    browser.setPick({ ok: true, result: { ok: true, backup: file } });
    browser.setApply({ settingsApplied: false, prefsApplied: [], torrentsAdded: 0, torrentsSkipped: 0, torrentsFailed: 0,
      downloadsAdded: 0, downloadsSkipped: 0, downloadsFailed: 0, downloadsQueued: 0, downloadsExpired: 0,
      debridSignIn: [], secretsRemoved: [], defaultFolderCount: 0, resetSortFolders: [], addedTorrents: [],
      addedDownloads: [], addedQueueIds: [], historyAdded: 0, historyFailed: false, statsFailed: false });
    await browser.press(browser.find('ListRow', (p) => p.title === copy.restore.title));
    await browser.press(browser.button(copy.restoreAction));
    assert(browser.find('Banner', (p) => p.title === 'Restore incomplete'), 'skipped browser choices are not reported as a complete restore');
    assert(browser.find('Text', (p) => p.children.some((v) => typeof v === 'string' && /Browser preferences.*couldn't be fully restored/.test(v))));
  }
  {
    const feeds = screen();
    const file = { ...backup, settings: null, stats: undefined, history: undefined, parts: ['feeds'],
      prefs: { [format.PREF_KEYS.feedAutomation]: { rules: [{ id: 'r', enabled: true }] } } };
    feeds.setPick({ ok: true, result: { ok: true, backup: file } });
    await feeds.press(feeds.find('ListRow', (p) => p.title === copy.restore.title));
    assert.match(feeds.find('ListRow', (p) => p.title === copy.parts.feeds).props.subtitle ?? '',
      /new.*rules.*off/i, 'restore explains the default for new feed rules');
  }
  {
    const result = { settingsApplied: false, prefsApplied: [format.PREF_KEYS.bookmarks], torrentsAdded: 1, torrentsSkipped: 0, torrentsFailed: 0,
      downloadsAdded: 0, downloadsSkipped: 0, downloadsFailed: 0, downloadsQueued: 0, downloadsExpired: 0,
      debridSignIn: [], secretsRemoved: [], defaultFolderCount: 0, resetSortFolders: [], addedTorrents: [{ id: 'one', backupInstanceId: '1'.repeat(32) }],
      addedDownloads: [], addedQueueIds: [], historyAdded: 0, historyFailed: false, statsFailed: false };
    const file = { ...backup, settings: null, parts: ['bookmarks'], stats: undefined };
    const setup = async () => {
      const ui = screen();
      ui.setPick({ ok: true, result: { ok: true, backup: file } });
      ui.setApply(result);
      await ui.press(ui.find('ListRow', (p) => p.title === copy.restore.title));
      await ui.press(ui.button(copy.restoreAction));
      assert(ui.find('Button', (p) => p.label === copy.startAll));
      return ui;
    };
    {
      const ui = await setup();
      let finish;
      ui.setStart(new Promise((resolve) => { finish = resolve; }));
      const action = ui.button(copy.startAll).props.onPress;
      const first = action(); action();
      assert.equal(ui.calls.starts.length, 1, 'double tap starts the restored items once');
      ui.render();
      assert(ui.button(copy.startAll).props.disabled, 'Start all is disabled while starting');
      finish({ started: 1, torrentsNotStarted: 0, pending: emptyPending, queuesMissing: 0 }); await first; await new Promise(setImmediate); ui.render();
      action(); await new Promise(setImmediate);
      assert.equal(ui.calls.starts.length, 1, 'old Start all cannot repeat after completion');
      assert(ui.find('Caption', (p) => p.children.includes(copy.started(1))), 'the current result shows its started count');
    }
    {
      const ui = await setup();
      ui.setStart({ started: 0, torrentsNotStarted: 1, pending: emptyPending, queuesMissing: 0 });
      await ui.press(ui.button(copy.startAll));
      assert(ui.find('Caption', (p) => p.children.includes(copy.restoredTorrentsNotStarted(1))),
        'refused restored torrent is reported');
    }
    {
      const ui = await setup();
      const pending = { ...emptyPending, addedDownloads: ['refused'].map(id => ({ id, transferInstance: 'a'.repeat(32) })), addedQueueIds: ['failed'] };
      ui.setStart({ started: 1, torrentsNotStarted: 0, pending, downloadsHeld: 1, torrentsHeld: 1, queuesMissing: 1, torrentsMissing: 1, individualResume: true });
      const manual = () => ui.find('Caption', (p) => p.children.includes('Check restored downloads in Transfers. Resume them individually if needed.'));
      const old = ui.button(copy.startAll).props.onPress;
      await ui.press(ui.button(copy.startAll));
      assert(ui.find('Caption', (p) => p.children.includes('Waiting for space at Start all: 2.')));
      assert(ui.find('Caption', (p) => p.children.includes('Queues that couldn’t start: 1.')));
      assert(manual(), 'mixed outcomes explain individual resume alongside retry');
      await old();
      assert.equal(ui.calls.starts.length, 1, 'old start callback cannot replay a successful action');
      ui.setStart({ started: 2, torrentsNotStarted: 0, pending: emptyPending, queuesMissing: 0 });
      await ui.press(ui.button('Try again'));
      assert.deepEqual(ui.calls.starts[1], pending);
      assert(ui.find('Caption', (p) => p.children.includes(copy.started(3))));
      assert(ui.find('Caption', (p) => p.children.includes('Waiting for space at Start all: 2.')));
      assert(ui.find('Caption', (p) => p.children.includes('Queues no longer available: 1.')));
      assert(ui.find('Caption', (p) => p.children.includes(copy.restoredTorrentsNotStarted(1))),
        'a retired torrent is still reported after retrying other targets');
      assert(!ui.find('Button', (p) => p.label === 'Try again'));
      assert(manual(), 'retrying other items preserves the individual resume hint');
      await ui.press(ui.button(copy.done));
      await ui.press(ui.find('ListRow', (p) => p.title === copy.restore.title));
      await ui.press(ui.button(copy.restoreAction));
      await ui.press(ui.button(copy.startAll));
      assert(!manual(), 'a new restore does not inherit the hint');
    }
    {
      const ui = await setup();
      const oldAction = ui.button(copy.startAll).props.onPress;
      const oldDone = ui.button(copy.done).props.onPress;
      await ui.press(ui.button(copy.done));
      await ui.press(ui.find('ListRow', (p) => p.title === copy.restore.title));
      oldDone(); ui.render();
      assert(ui.find('Button', (p) => p.label === copy.restoreAction), 'an old Done callback cannot close the new preview');
      oldAction(); await new Promise(setImmediate); ui.render();
      assert.equal(ui.calls.starts.length, 0, 'a closed result cannot start items from an old callback');
      assert(ui.find('Button', (p) => p.label === copy.restoreAction), 'old action cannot replace a new preview');
      await ui.press(ui.button('Cancel'));
      oldAction(); await new Promise(setImmediate); ui.render();
      assert.equal(ui.calls.starts.length, 0, 'old action remains invalid after cancelling the new preview');
    }
    {
      const ui = await setup();
      let finish;
      ui.setStart(new Promise((resolve) => { finish = resolve; }));
      const pending = ui.button(copy.startAll).props.onPress();
      ui.render();
      await ui.press(ui.button(copy.done));
      await ui.press(ui.find('ListRow', (p) => p.title === copy.restore.title));
      finish({ started: 1, torrentsNotStarted: 0, pending: emptyPending, queuesMissing: 0 }); await pending; await new Promise(setImmediate); ui.render();
      assert(ui.find('Button', (p) => p.label === copy.restoreAction), 'late Start all completion cannot replace a new preview');
      assert(!ui.find('Button', (p) => p.label === copy.startAll), 'old result does not reappear');
    }
    {
      const ui = await setup();
      let finish;
      ui.setStart(new Promise((resolve) => { finish = resolve; }));
      const oldAction = ui.button(copy.startAll).props.onPress;
      const pending = oldAction(); ui.blur();
      oldAction();
      assert.equal(ui.calls.starts.length, 1, 'a blurred screen cannot start again');
      finish({ started: 1, torrentsNotStarted: 0, pending: emptyPending, queuesMissing: 0 }); await pending; await new Promise(setImmediate);
      ui.focus();
      assert(ui.find('Caption', (p) => p.children.includes(copy.started(1))), 'returning to the same result shows completion');
      oldAction(); await new Promise(setImmediate);
      assert.equal(ui.calls.starts.length, 1, 'an action from before navigation stays stale after return');
    }
    {
      const ui = await setup();
      let finish;
      ui.setStart(new Promise((resolve) => { finish = resolve; }));
      const oldAction = ui.button(copy.startAll).props.onPress;
      const pending = oldAction();
      ui.blur(); ui.focus();
      assert(ui.button(copy.startAll).props.disabled, 'returning while Start all is pending keeps it disabled');
      oldAction(); ui.button(copy.startAll).props.onPress();
      assert.equal(ui.calls.starts.length, 1, 'old and current actions cannot duplicate a pending start after navigation');
      finish({ started: 1, torrentsNotStarted: 0, pending: emptyPending, queuesMissing: 0 }); await pending; await new Promise(setImmediate); ui.render();
      assert(ui.find('Caption', (p) => p.children.includes(copy.started(1))), 'completion after return updates the current result');
    }
    {
      const ui = await setup();
      ui.setStart(Promise.reject(new Error('failed')));
      const action = ui.button(copy.startAll).props.onPress;
      await action(); await new Promise(setImmediate); ui.render();
      assert(ui.find('Banner', (p) => p.tone === 'danger' && /some may already have started/i.test(p.body)), 'unexpected start errors describe possible partial completion');
      assert(!ui.button(copy.startAll).props.disabled, 'a rejected start releases the guard');
    }
  }
  {
    const result = { settingsApplied: false, prefsApplied: [], torrentsAdded: 0, torrentsSkipped: 0, torrentsFailed: 0,
      downloadsAdded: 0, downloadsSkipped: 0, downloadsFailed: 0, downloadsQueued: 0, downloadsExpired: 0,
      debridSignIn: [], secretsRemoved: [], defaultFolderCount: 0, resetSortFolders: [],
      addedTorrents: [], addedDownloads: [], addedQueueIds: [], historyAdded: 0, historyFailed: false, statsFailed: false };
    for (const failures of [
      { historyFailed: true }, { statsFailed: true }, { historyFailed: true, statsFailed: true },
      { torrentsFailed: 1 }, { downloadsFailed: 1 },
    ]) {
      const partial = screen();
      const file = { ...backup, settings: null, prefs: {}, parts: ['history'], stats: { records: [] } };
      partial.setPick({ ok: true, result: { ok: true, backup: file } });
      partial.setApply({ ...result, ...failures });
      await partial.press(partial.find('ListRow', (p) => p.title === copy.restore.title));
      const note = partial.find('ListRow', (p) => p.title === copy.parts.history).props.subtitle;
      assert.match(note, /page paths.*visit times.*counts.*no page titles/i, 'restore repeats the history warning');
      partial.change(copy.parts.history, true);
      partial.change(copy.includeStats.restore, true);
      await partial.press(partial.button(copy.restoreAction));
      assert(partial.find('Banner', (p) => p.tone === 'warning' && /restore.*incomplete/i.test(p.title)), 'failures must not show a success banner');
      const lines = partial.rows('Text').flatMap((n) => n.props.children).join(' ');
      if (failures.historyFailed) assert.match(lines, /history.*couldn.t.*restore/i);
      if (failures.statsFailed) assert.match(lines, /stats.*couldn.t.*restore/i);
    }
    const expired = screen();
    expired.setPick({ ok: true, result: { ok: true, backup: {
      ...backup, parts: ['downloads'], downloads: [{ url: 'https://example.test/file.m3u8', video: { kind: 'video', page: null } }],
    } } });
    expired.setApply({ ...result, downloadsExpired: 1 });
    await expired.press(expired.find('ListRow', (p) => p.title === copy.restore.title));
    await expired.press(expired.button(copy.restoreAction));
    assert(expired.find('Banner', (p) => p.tone === 'warning' && p.title === 'Restore incomplete'));
    assert.match(expired.rows('Text').flatMap((n) => n.props.children).join(' '), /link expired/i);

    const complete = screen();
    const file = { ...backup, settings: null, prefs: {}, parts: ['history'], stats: undefined };
    complete.setPick({ ok: true, result: { ok: true, backup: file } });
    complete.setApply({ ...result, historyAdded: 2, historySkipped: 0 });
    await complete.press(complete.find('ListRow', (p) => p.title === copy.restore.title));
    complete.change(copy.parts.history, true);
    await complete.press(complete.button(copy.restoreAction));
    assert(complete.find('Banner', (p) => p.tone === 'success' && p.title === copy.doneTitle));
    assert.match(complete.rows('Text').flatMap((n) => n.props.children).join(' '), /history.*2.*added/i);
    const skipped = screen();
    skipped.setPick({ ok: true, result: { ok: true, backup: file } });
    skipped.setApply({ ...result, historyAdded: 2, historySkipped: 1 });
    await skipped.press(skipped.find('ListRow', (p) => p.title === copy.restore.title));
    skipped.change(copy.parts.history, true);
    await skipped.press(skipped.button(copy.restoreAction));
    const receipt = skipped.rows('Text').flatMap((n) => n.props.children).join(' ');
    assert.doesNotMatch(receipt, /already here/i);
    assert.match(receipt, /history.*2.*added.*1.*skipped.*visit/i);
    assert(skipped.find('Banner', (p) => p.tone === 'warning' && p.title === 'Restore incomplete'));
    const { parseBackup } = require('../utils/backup/migrate.ts');
    for (const prefs of [{ [format.PREF_KEYS.clipboard]: { on: true } }, {}]) {
      const incomplete = screen();
      const file = parseBackup(JSON.stringify({
        format: 'maglev-backup', v: 2, parts: ['settings'], prefs,
        settings: { version: 5, settings: { appearance: { fontStyle: 'retro' }, network: { listeningPort: 70000 } } },
      })).backup;
      incomplete.setPick({ ok: true, result: { ok: true, backup: file } });
      incomplete.setApply({ ...result, prefsApplied: Object.keys(prefs) });
      await incomplete.press(incomplete.find('ListRow', (p) => p.title === copy.restore.title));
      await incomplete.press(incomplete.button(copy.restoreAction));
      await incomplete.press(incomplete.button(copy.settingsConfirm.action));
      assert(incomplete.find('Banner', (p) => p.tone === 'warning' && p.title === 'Restore incomplete'));
      assert.match(incomplete.rows('Text').flatMap((n) => n.props.children).join(' '), /settings.*couldn.t.*restore/i);
    }
    const malformedPref = screen();
    const malformedFile = parseBackup(JSON.stringify({
      format: 'maglev-backup', v: 2, parts: ['settings'],
      prefs: { [format.PREF_KEYS.clipboard]: 'bad' },
      settings: { version: 5, settings: { appearance: { fontStyle: 'retro' } } },
    })).backup;
    malformedPref.setPick({ ok: true, result: { ok: true, backup: malformedFile } });
    malformedPref.setApply({ ...result, settingsApplied: true });
    await malformedPref.press(malformedPref.find('ListRow', (p) => p.title === copy.restore.title));
    await malformedPref.press(malformedPref.button(copy.restoreAction));
    await malformedPref.press(malformedPref.button(copy.settingsConfirm.action));
    assert(malformedPref.find('Banner', (p) => p.tone === 'warning' && p.title === 'Restore incomplete'));
    const prefsFailure = screen();
    const bookmarksOnly = { ...backup, settings: null, parts: ['bookmarks'], stats: undefined };
    prefsFailure.setPick({ ok: true, result: { ok: true, backup: bookmarksOnly } });
    prefsFailure.setApply(result);
    await prefsFailure.press(prefsFailure.find('ListRow', (p) => p.title === copy.restore.title));
    await prefsFailure.press(prefsFailure.button(copy.restoreAction));
    assert(prefsFailure.find('Banner', (p) => p.tone === 'warning'), 'failed preference must not look successful');
    assert.match(prefsFailure.rows('Text').flatMap((n) => n.props.children).join(' '), /bookmarks.*couldn.t.*restore/i);
    const thrown = screen();
    const historyOnly = { ...backup, settings: null, prefs: {}, parts: ['history'], stats: undefined };
    thrown.setPick({ ok: true, result: { ok: true, backup: historyOnly } });
    await thrown.press(thrown.find('ListRow', (p) => p.title === copy.restore.title));
    thrown.change(copy.parts.history, true);
    thrown.setApply(Promise.reject(new Error('failed')));
    await thrown.press(thrown.button(copy.restoreAction));
    const error = thrown.find('Banner', (p) => p.tone === 'danger' && p.title === copy.restoreFailed);
    assert(error && /some.*may already have been restored/i.test(error.props.body), 'unexpected restore errors warn about partial changes');
  }
  s.setPick({ ok: true, result: { ok: true, backup } });
  await s.press(s.find('ListRow', (p) => p.title === copy.restore.title));
  assert.equal(s.toggle(copy.parts.settings).props.value, true);
  assert.equal(s.toggle(copy.parts.bookmarks).props.value, true);
  assert.equal(s.toggle(copy.parts.history).props.value, false, 'restore history starts off');
  assert.equal(s.toggle(copy.includeStats.restore).props.value, false, 'restore stats starts off');
  assert.equal(statsNote(s), copy.includeStats.restoreNote, 'restore renders the stats disclosure');
  assert.match(statsNote(s), /even (?:when|if) .*downloads.*off/i);
  assert(!s.find('Toggle', (p) => p.accessibilityLabel === copy.parts.browser), 'missing parts are not offered');
  s.change(copy.parts.history, true);
  await s.press(s.button('Cancel'));
  await s.press(s.find('ListRow', (p) => p.title === copy.restore.title));
  assert.equal(s.toggle(copy.parts.history).props.value, false, 'cancelled restore forgets history consent');
  s.change(copy.parts.history, true);
  await s.press(s.button(copy.restoreAction));
  assert(s.find('Banner', (p) => p.title === copy.settingsConfirm.title), 'settings require confirmation');
  assert.deepEqual(s.calls.haptics, ['warn'], 'settings replacement warns before confirmation');
  const staleConfirm = s.button(copy.settingsConfirm.action).props.onPress;
  s.change(copy.parts.history, false);
  assert(!s.find('Banner', (p) => p.title === copy.settingsConfirm.title), 'changing selection clears confirmation');
  staleConfirm(); await Promise.resolve();
  assert.equal(s.calls.restores.length, 0, 'an old confirmation cannot restore a previous selection');
  await s.press(s.button(copy.restoreAction));
  {
    const single = screen();
    const historyOnly = { ...backup, settings: null, prefs: {}, parts: ['history'], stats: undefined };
    single.setPick({ ok: true, result: { ok: true, backup: historyOnly } });
    await single.press(single.find('ListRow', (p) => p.title === copy.restore.title));
    assert(single.button(copy.restoreAction).props.disabled, 'empty restore is disabled');
    await single.press(single.button(copy.restoreAction));
    assert.equal(single.calls.restores.length, 0, 'empty restore cannot run');
    const titles = single.rows('ListRow').map((n) => n.props.title);
    assert.deepEqual(titles, [copy.parts.history], 'only the category present in the file is offered');
    single.change(copy.parts.history, true);
    await single.press(single.button(copy.restoreAction));
    assert.deepEqual([...single.calls.restores[0].parts], ['history'], 'explicit history restore sends only history');
  }
  {
    const statsOnly = screen();
    const file = { ...backup, settings: null, prefs: {}, parts: [], history: undefined };
    statsOnly.setPick({ ok: true, result: { ok: true, backup: file } });
    await statsOnly.press(statsOnly.find('ListRow', (p) => p.title === copy.restore.title));
    assert(statsOnly.button(copy.restoreAction).props.disabled, 'stats-only restore waits for an explicit choice');
    statsOnly.change(copy.includeStats.restore, true);
    await statsOnly.press(statsOnly.button(copy.restoreAction));
    assert.deepEqual([...statsOnly.calls.restores[0].parts], ['stats'], 'stats restores independently');
  }
  {
    const pending = screen();
    const historyOnly = { ...backup, settings: null, prefs: {}, parts: ['history'], stats: undefined };
    pending.setPick({ ok: true, result: { ok: true, backup: historyOnly } });
    await pending.press(pending.find('ListRow', (p) => p.title === copy.restore.title));
    pending.change(copy.parts.history, true);
    const staleCancel = pending.button('Cancel').props.onPress;
    let release;
    pending.setApply(new Promise((resolve) => { release = resolve; }));
    pending.button(copy.restoreAction).props.onPress(); pending.render();
    staleCancel(); pending.render();
    assert(pending.find('Caption', (p) => p.children.includes(copy.restoring)), 'a stale cancel cannot hide an active restore');
    release({}); await Promise.resolve();
  }
  const confirm = s.button(copy.settingsConfirm.action).props.onPress;
  confirm(); confirm();
  await Promise.resolve(); s.render();
  assert.equal(s.calls.restores.length, 1, 'a second tap cannot apply the backup twice');
  confirm(); await Promise.resolve();
  assert.equal(s.calls.restores.length, 1, 'an old restore callback cannot run again after completion');
  assert.deepEqual([...s.calls.restores[0].parts].sort(), ['bookmarks', 'settings'], 'restore sends selected available parts only');
  console.log('backup selection UI: all checks passed');
})().catch((e) => { console.error(e); process.exitCode = 1; });
