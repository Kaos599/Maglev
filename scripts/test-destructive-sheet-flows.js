#!/usr/bin/env node
const assert = require('node:assert/strict');
const { screen, settle } = require('./lib/screen');

const taps = [];
const modules = {
  'react-native': { View: 'View', Text: 'Text', ScrollView: 'ScrollView', StyleSheet: { create: s => s } },
  ThemeContext: { useTheme: () => ({ colors: {} }) },
  theme: { spacing: {}, radius: {}, type: { size: {} }, touch: {} },
  ui: { Button: 'Button', Banner: 'Banner', Sheet: 'Sheet', Chip: 'Chip', TextField: 'TextField',
    Dialog: 'Dialog', LoadingDots: 'LoadingDots', useNarrowText: () => true },
  haptics: { haptic: kind => taps.push(kind) },
  PressableScale: { PressableScale: 'TimeButton' },
  copy: {},
  'decisionCopy.ts': require('../constants/decisionCopy.ts'),
  decisionCopy: require('../constants/decisionCopy.ts'),
  'settingsBCopy.ts': require('../constants/settingsBCopy.ts'),
  'discoveryCopy.ts': require('../constants/discoveryCopy.ts'),
  'joinedListCopy.ts': require('../constants/joinedListCopy.ts'),
  schedule: { DAY_LABELS: ['Sun', 'Mon'], isAllDay: () => false, isOvernight: () => false },
  TimePicker: { file: 'components/schedule/TimePicker.tsx' },
  RuleRemoval: { file: 'components/settings/RuleRemoval.tsx' },
  feedRules: { isInvalidPattern: () => false, matchItem: () => ({ match: false }) },
};

function checkRule(schedule) {
  let removed = 0, closed = 0;
  const props = {
    visible: true, isNew: false, onClose: () => closed++, onDelete: () => removed++,
    rule: schedule ? { id: 'r', days: [0], start: '09:00', end: '18:00', action: 'pause' }
      : { id: 'r', name: 'Shows', include: 'show', exclude: '', feedIds: [] },
    feeds: [{ id: 'feed' }], itemsByFeed: {},
  };
  const name = schedule ? 'RuleSheet' : 'RuleEditorSheet';
  const app = screen('components/' + (schedule ? 'schedule' : 'feeds') + '/' + name + '.tsx', { modules, name, props });
  const dismiss = back => {
    const sheet = app.one('Sheet', { visible: true });
    if (schedule) {
      if (back) {
        assert.equal(sheet.onBack(), true);
        assert.equal(closed, 0);
      } else {
        sheet.onClose();
        assert.equal(closed, 1);
      }
      assert.equal(removed, 0);
      return;
    }
    if (!back || !sheet.onBack?.()) sheet.onClose();
    assert.equal(closed, 0);
    assert.equal(removed, 0);
  };
  if (schedule) {
    assert.equal(app.one('Sheet', { visible: true }).tight, true);
    assert.ok(app.one('Sheet', { visible: true }).footer);
    assert.equal(app.one('Sheet', { visible: true }).onBack(), false);
    app.one('Chip', { label: 'Sun' }).onPress();
    app.one('Banner', { title: 'Pick at least one day.' });
    app.one('TimeButton', { accessibilityLabel: 'From time 09:00' }).onPress();
    assert.ok(app.one('Sheet', { visible: true }).footer);
    app.one('Chip', { label: '10' }).onPress();
    dismiss(true);
    app.one('Banner', { title: 'Pick at least one day.' });
    app.one('TimeButton', { accessibilityLabel: 'From time 09:00' }).onPress();
    app.one('Chip', { label: '10' }).onPress();
    dismiss(false);
    closed = 0;
    app.one('Sheet', { visible: true }).onBack();
    app.one('Banner', { title: 'Pick at least one day.' });
    app.one('TimeButton', { accessibilityLabel: 'From time 09:00' }).onPress();
    app.one('Chip', { label: '10' }).onPress();
    app.one('Button', { label: 'Set 10:00' }).onPress();
    app.one('TimeButton', { accessibilityLabel: 'From time 10:00' });
  } else {
    app.one('LoadingDots');
    app.one('TextField', { label: 'Name' }).onChangeText('Edited');
  }
  const ask = () => app.one('Button', { label: 'Delete rule', variant: 'danger' }).onPress();
  ask();
  assert.equal(removed, 0);
  assert.equal(taps.pop(), 'warn');
  assert.equal(app.one('Sheet', { visible: true }).subtitle, undefined);
  if (schedule) assert.ok(app.one('Sheet', { visible: true }).footer);
  assert.ok(app.one('Button', { variant: 'dangerFilled' }).guardKey);
  dismiss(true);
  ask();
  dismiss(false);
  if (schedule) {
    closed = 0;
    app.one('Sheet', { visible: true }).onBack();
  }
  assert.ok(app.one('Button', { label: 'Save' }).guardKey);
  assert.ok(app.one('Button', { label: 'Cancel' }).guardKey);
  ask();
  app.one('Button', { label: 'Cancel' }).onPress();
  assert.equal(removed, 0);
  if (schedule) {
    app.one('TimeButton', { accessibilityLabel: 'From time 10:00' });
    assert.equal(app.one('Button', { label: 'Save' }).disabled, true);
  } else {
    assert.equal(app.one('TextField', { label: 'Name' }).value, 'Edited');
  }
  ask();
  app.one('Button', { variant: 'dangerFilled' }).onPress();
  assert.equal(removed, 1);
  app.close();
}

async function checkCookies() {
  let removed = 0, load, failRefresh = false;
  let file = { unreadable: true, importedAt: 123 };
  const app = screen('app/settings/video-sites-sign-in.tsx', { modules: {
    ...modules, 'expo-router': { Stack: {}, useLocalSearchParams: () => ({ other: '1' }), useFocusEffect: fn => { load = fn; } },
    'expo-document-picker': { getDocumentAsync: async () => ({ assets: [{ uri: 'file://replacement' }] }) }, 'maglev-engine': { maglevEngine: {
      signInSites: async () => {
        if (failRefresh) throw new Error('Offline');
        return { ok: true, sites: [], file };
      },
      signInImportCookies: async () => {
        failRefresh = true;
        file = { unreadable: true, importedAt: 125 };
        return { ok: true, sites: [] };
      },
      signInRemoveCookies: async () => {
        removed++;
        if (removed === 1) return { ok: false };
        file = null;
        return { ok: true };
      },
    } },
    copy: { signInCopy: { replace: 'Replace', imported: () => 'Imported', removeFile: 'Remove', fileUnreadable: 'Unreadable', removeFileError: 'Failed' } },
    settingsFocus: { FocusAnchor: 'FocusAnchor', rowKey: value => value },
    PixelIcon: {}, SettingsParts: {}, SiteStatusLine: {}, SignInSiteSheet: {}, AddSiteSheet: {}, signIn: {}, signInSettings: {},
  } });
  load();
  await settle();
  app.one('Banner', { title: 'Unreadable' });
  const removeButtons = () => app.all('Button', { label: 'Remove', variant: 'dangerFilled' }).filter(b => b.props.guardKey !== 'remove-cookies');
  const ask = () => {
    const buttons = removeButtons();
    assert.equal(buttons.length, 1);
    buttons[0].props.onPress();
  };
  ask();
  assert.equal(taps.pop(), 'warn');
  assert.ok(app.one('Button', { variant: 'dangerFilled', guardKey: 'remove-cookies' }).guardKey);
  app.one('Dialog', { visible: true }).onClose();
  assert.equal(removed, 0);
  ask();
  await app.one('Button', { variant: 'dangerFilled', guardKey: 'remove-cookies' }).onPress();
  assert.equal(removed, 1);
  app.one('Banner', { title: 'Failed', tone: 'danger' });
  await settle();
  ask();
  file = { unreadable: true, importedAt: 124 };
  load();
  await settle();
  app.one('Dialog', { visible: false });
  assert.equal(removed, 1);
  await app.one('Button', { label: 'Replace' }).onPress();
  await settle();
  assert.equal(removeButtons().length, 0);
  failRefresh = false;
  load();
  await settle();
  ask();
  await app.one('Button', { variant: 'dangerFilled', guardKey: 'remove-cookies' }).onPress();
  await settle();
  assert.equal(removed, 2);
  assert.equal(removeButtons().length, 0);
  app.close();
}

async function checkStopSite() {
  let release, closed = 0;
  const app = screen('components/settings/SignInSiteSheet.tsx', { name: 'SignInSiteSheet',
    props: { site: 'site.example', status: null, onClose: () => closed++, onChanged() {} },
    modules: {
      ...modules,
      'expo-router': { useRouter: () => ({}) },
      FloatingSheet: { afterSheetCloses: fn => fn() },
      EngineContext: { useEngineActions: () => ({}) },
      SiteStatusLine: {}, signIn: {}, signInSettings: {},
      copy: { signInCopy: { stopUsing: 'Stop', removeKeep: 'Remove', cancel: 'Cancel',
        removeTitle: () => 'Remove?', removeSignOutCaption: () => 'Remove site' } },
      'maglev-engine': { maglevEngine: { signInStatus: async () => ({ok: false}),
        signInRemoveSite: () => new Promise(resolve => { release = resolve; }) } },
    },
  });
  app.one('Button', { label: 'Stop' }).onPress();
  const remove = app.one('Button', { label: 'Remove' });
  assert.ok(remove.guardKey);
  const running = remove.onPress();
  assert.equal(app.one('Button', { label: 'Remove' }).loading, true);
  assert.equal(app.one('Button', { variant: 'dangerFilled' }).loading, false);
  assert.ok(app.one('Button', { label: 'Cancel' }).disabled);
  app.one('Dialog', { visible: true }).onClose();
  assert.equal(closed, 0);
  release({ ok: true });
  await running;
  assert.equal(closed, 1);
  app.close();
}

async function checkPlaylistChoice() {
  const saved = [];
  const bridge = {
    signInAddSite: async (site, first) => { saved.push([site, first]); return { ok: true, site }; },
    signInStatus: async () => ({ ok: true, status: 'signedIn', browser: { available: true }, playlistFirst: true }),
    signInPlaylistFirst: async (site, first) => { saved.push([site, first]); return { ok: true, playlistFirst: first }; },
  };
  const config = {
    ...modules,
    ui: { ...modules.ui, Toggle: 'Toggle', ListRow: 'ListRow' },
    'expo-router': { useRouter: () => ({}) },
    FloatingSheet: { afterSheetCloses: fn => fn() },
    EngineContext: { useEngineActions: () => ({}) },
    SiteStatusLine: {}, signIn: { signInStatusLabel: status => status }, signInSettings: { isSignInWarning: () => false },
    copy: { signInCopy: { add: 'Add', playlistFirst: 'Sign in first', removeTitle: () => '',
      removeSignOutCaption: () => '', signInTo: () => '' } },
    'maglev-engine': { maglevEngine: bridge },
    SignInSiteSheet: { file: 'components/settings/SignInSiteSheet.tsx' },
  };
  const add = screen('components/settings/AddSiteSheet.tsx', { name: 'AddSiteSheet', modules: config,
    props: { visible: true, listed: [], onAdded() {}, onClose() {} } });
  assert.equal(add.one('Toggle').value, false);
  add.one('TextField').onChangeText('first.example');
  add.one('Toggle').onValueChange(true);
  add.one('TextField').onChangeText('second.example');
  assert.equal(add.one('Toggle').value, false, 'consent cannot transfer to a replacement site');
  add.one('Toggle').onValueChange(true);
  await add.one('Button', { label: 'Add' }).onPress();
  assert.deepEqual(saved, [['second.example', true]]);
  add.gets({ visible: false });
  add.gets({ visible: true });
  assert.equal(add.one('Toggle').value, false);
  add.close();
  const edit = screen('components/settings/SignInSiteSheet.tsx', { name: 'SignInSiteSheet', modules: config,
    props: { site: 'second.example', status: null, onClose() {}, onChanged() {} } });
  await settle();
  assert.equal(edit.one('Toggle').value, true);
  await edit.one('Toggle').onValueChange(false);
  assert.equal(edit.one('Toggle').value, false);
  assert.deepEqual(saved[1], ['second.example', false]);
  edit.close();
}

checkRule(true);
checkRule(false);
checkCookies().then(checkStopSite).then(checkPlaylistChoice).then(() => console.log('Rule and cookie deletion, playlist consent, picker cancellation and draft preservation passed.'));
