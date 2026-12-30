#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function run() {
  const prefs = { showSiteIcons: false, privateBrowsing: false };
  let afterClose;
  const app = createApp({
    stubs: {
      'react-native-gesture-handler': { GestureDetector: ({ children }) => children, usePanGesture: h => h },
      'utils/prefs/browser': { useBrowserPrefs: () => [prefs], getBrowserPrefs: () => prefs, subscribeBrowserPrefs: () => () => {} },
      'utils/browser/siteIcons': { usePageIcons: () => ({}) },
      'components/browser/FloatingSheet': { afterSheetCloses: fn => { afterClose = fn; } },
    },
    sheets: ['GroupSheet', 'GroupPicker', 'TabMenu', 'PixelIcon'],
  });
  const { TabSwitcher } = app.use('components/browser/TabSwitcher');
  const { switcherEntries } = app.use('utils/browser/tabs');
  const tab = (id, group = null, priv = false) => ({ id, title: id, url: 'https://' + id + '.example', group, private: priv });
  const state = {
    activeId: 'Map',
    tabs: [tab('Map', 'trip'), tab('Rail', 'trip'), tab('News'), tab('Book', 'read'), tab('Private', 'incog', true), tab('Login')],
    groups: [{ id: 'trip', name: 'Japan', color: 'cyan' }, { id: 'read', name: 'Reading', color: 'blue' },
      { id: 'incog', name: 'Private', color: 'pink', private: true }],
  };
  const calls = [];
  let reject = false;
  const blocked = new Set(['Login']);
  const groups = {
    closeSelected: ids => { calls.push(['close', ids.sort()]); return !reject; },
    moveSelected: (ids, target) => {
      calls.push(['move', ids.sort(), target]);
      return reject ? false : target === null ? null : typeof target === 'string' ? target : 'read';
    },
  };
  const screen = (current = state, key = 'open') => app.React.createElement(TabSwitcher, {
    key, state: current, activeId: current.activeId, entries: switcherEntries(current), groups, canGroup: id => !blocked.has(id),
  });
  const press = (name, label) => app.run(() => {
    const node = app.find(name, p => p.accessibilityLabel === label || p.title === label);
    assert(node && !node.disabled, 'Missing enabled ' + name + ' ' + label);
    node.onPress();
  });
  const icon = label => press('IconButton', label);
  const button = label => press('Button', label);
  const picker = () => app.find('GroupPicker', p => p.visible);
  const start = async (label = 'Tab options') => {
    await icon(label);
    await press('ListRow', 'Select tabs');
  };
  const card = title => app.find('PressableScale', p => p.accessibilityLabel === 'Select ' + title);
  const pick = title => press('PressableScale', 'Select ' + title);
  const selected = () => app.all('PressableScale').filter(p => p.accessibilityState?.checked).map(p => p.accessibilityLabel).sort();
  await app.mount(screen());
  await icon('Search open tabs');
  await app.run(() => app.find('TextField').onChangeText('News'));
  await start();
  assert(card('Map') && card('News') && !card('Login'), 'all tabs outside search except sign-in');
  await icon('Select all');
  assert.deepEqual(selected(), ['Select Book', 'Select Map', 'Select News', 'Select Rail']);
  assert(card('Private').disabled);
  await icon('Deselect all');
  await pick('Private');
  assert(card('Map').disabled);
  await button('Group selected tabs');
  assert.deepEqual(picker().groups, [], 'exclude ordinary destinations and current group');
  await app.run(() => picker().onClose());
  await icon('Cancel selection');
  assert.equal(app.find('TextField').value, 'News');
  assert.deepEqual(calls, []);

  await start();
  await pick('News');
  await pick('Map');
  await button('Group selected tabs');
  assert.deepEqual(picker().groups.map(x => x.group.id).sort(), ['read', 'trip']);
  await app.run(() => picker().onPick('read'));
  assert.deepEqual(calls.pop(), ['move', ['Map', 'News'], 'read']);
  await start('Group options');
  assert(card('Book') && !card('Map'), 'group selection is confined to the detail group');
  await icon('Select all');
  await button('Ungroup selected tabs');
  assert.deepEqual(calls.pop(), ['move', ['Book'], null]);
  await icon('Back');

  await start();
  await pick('Map');
  await button('Group selected tabs');
  await app.run(() => picker().onNewGroup());
  await app.run(() => afterClose());
  const meta = { name: 'Read', color: 'purple' };
  await app.run(() => app.find('GroupSheet', p => p.visible).onSubmit(meta));
  assert.deepEqual(calls.pop(), ['move', ['Map'], meta]);
  await icon('Back');
  await start();
  await pick('Map');
  await button('Group selected tabs');
  await app.run(() => picker().onNewGroup());
  blocked.add('Map');
  await app.show(screen());
  assert(!picker() && !card('Map'));
  assert.deepEqual(calls, [], 'becoming a sign-in tab invalidates the picker');
  blocked.delete('Map');
  await app.show(screen());
  assert.deepEqual(selected(), []);
  await pick('Map');
  await app.run(() => afterClose());
  assert(!app.find('GroupSheet', p => p.visible), 'a delayed group creator cannot act on a replacement selection');
  reject = true;
  await button('Close selected tabs');
  assert.deepEqual(calls.pop(), ['close', ['Map']]);
  assert(card('Map') && !card('Map').accessibilityState.checked, 'failed action clears stale selections without leaving the screen');
  reject = false;
  await icon('Select all');
  await button('Close selected tabs');
  assert.deepEqual(calls.pop(), ['close', ['Book', 'Map', 'News', 'Rail']]);
  assert(!card('Map'));
  await app.show(screen({ ...state, activeId: 'Private' }, 'private'));
  await start();
  await icon('Select all');
  assert.deepEqual(selected(), ['Select Private']);
  await icon('Cancel selection');
  await app.run(() => app.find('SegmentedControl').onChange('groups'));
  await icon('Tab options');
  assert(!app.find('ListRow', p => p.title === 'Select tabs'));
  await app.unmount();
  console.log('Tab selection scope, privacy, stale actions, cancel, moves, group creation, ungroup and close passed');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
