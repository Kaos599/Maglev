#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function run() {
  const prefs = { showSiteIcons: false, privateBrowsing: false };
  const app = createApp({
    stubs: {
      'components/browser/FloatingSheet': { afterSheetCloses: fn => fn() },
      'react-native-gesture-handler': {
        GestureDetector: props => h(app.primitive('GestureDetector'), props), usePanGesture: handlers => handlers,
      },
      'utils/prefs/browser': { useBrowserPrefs: () => [prefs], getBrowserPrefs: () => prefs, subscribeBrowserPrefs: () => () => {} },
      'utils/browser/siteIcons': { usePageIcons: () => ({}) },
    },
    sheets: ['GroupSheet', 'GroupPicker', 'TabMenu', 'PixelIcon'],
  });
  const h = app.React.createElement;
  const { TabSwitcher } = app.use('components/browser/TabSwitcher');
  const { switcherEntries, closeAll, closeTab, createTabsState, selectTab, undoClose, toRows, restoreTabs } = app.use('utils/browser/tabs');
  const tab = (id, group, title) => ({ id, title, url: 'https://' + id + '.test/path?private=value', group });
  const state = {
    activeId: 'one',
    tabs: [tab('free', null, 'Outside'), tab('one', 'a', 'Map'), tab('two', 'a', 'Train'), tab('more', 'b', 'News')],
    groups: [{ id: 'a', name: 'Trip', color: 'blue' }, { id: 'b', name: '', color: 'green' }],
  };
  const events = [];
  const closed = [];
  const backRef = { current: null };
  let reuse;
  const useBlank = (id, candidate) => { reuse = candidate; };
  const emptied = closeAll(state, { now: 1 }).state;
  const blank = emptied.tabs[0];
  let undo;
  const requests = [];
  const props = { backRef, onPrivateChange: value => requests.push(value), onCloseAll: (scope, callback) => { closed.push(scope); undo = callback; }, state, activeId: 'one', entries: switcherEntries(state), groups: {}, canGroup: () => true,
    onSelect: id => events.push(['select', id]), onNewTab: id => events.push(['add', id]), onDismiss: () => events.push(['dismiss']) };
  const section = () => app.find('SegmentedControl');
  const field = () => app.find('TextField');
  const rows = () => app.find('FlatList').data.map(e => e.kind === 'tab' ? e.tab.id : e.group.id);
  const search = async query => {
    if (!field()) await app.run(() => app.find('IconButton', p => p.icon === 'search').onPress());
    await app.run(() => field().onChangeText(query));
  };
  const trip = () => app.find('PressableScale', p => p.accessibilityLabel?.startsWith('Trip, group'));
  // A user-created blank is a real tab. Closing it must leave no card, even across remounts.
  const single = createTabsState({ now: 1 });
  let result;
  const showTabs = state => h(TabSwitcher, { ...props, state, activeId: state.activeId, entries: switcherEntries(state),
    onClose: id => { result = closeTab(state, id, { now: 2 }); }, onNewTab: useBlank });
  await app.mount(showTabs(single));
  assert.deepEqual(rows(), [single.activeId]);
  await app.run(() => app.find('IconButton', p => p.accessibilityLabel === 'Close New tab').onPress());
  await app.show(showTabs(result.state));
  assert.deepEqual(rows(), []);
  assert.match(section().options[0].accessibilityLabel, /Open \(0\)/);
  assert.equal(app.find('EmptyBlock').title, 'No open tabs');
  const emptyRows = toRows(result.state);
  assert.deepEqual(emptyRows.rows, []);
  await app.show(showTabs(restoreTabs(emptyRows.rows, null, { now: 3 })));
  assert.deepEqual(rows(), []);
  await app.show(showTabs(result.state));
  await app.run(() => app.find('EmptyBlock').primary.onPress());
  assert.equal(reuse, result.undo.replacement);
  const claimed = selectTab(result.state, reuse.id, { now: 4 });
  await app.show(showTabs(claimed));
  assert.deepEqual(rows(), [reuse.id]);
  assert.equal(toRows(claimed).rows.length, 1);
  await app.show(showTabs(undoClose(result.state, result.undo, { now: 5 })));
  assert.deepEqual(rows(), [single.activeId]);
  await app.show(h(TabSwitcher, props));
  assert.equal(section()?.value, 'tabs');
  assert.equal(section().variant, 'underline');
  assert.deepEqual(section().options.map(o => o.label), ['Tabs', 'Groups', 'Private']);
  assert(!field());
  await app.run(() => section().onChange('private'));
  assert.deepEqual(requests, [true]);
  assert.equal(section().value, 'tabs', 'stay in regular mode until confirmation');
  await search('train');
  assert(!section() && field().autoFocus);
  await app.run(() => backRef.current());
  assert(!field() && section());
  assert.deepEqual(events, []);
  await app.run(() => app.find('PressableScale', p => p.accessibilityLabel === 'New tab').onPress());
  assert.deepEqual(events.pop(), ['add', undefined]);
  assert.deepEqual(rows(), ['b', 'a', 'free']);
  assert.equal(app.find('FlatList').numColumns, 2);
  const press = (name, match) => app.run(() => {
    const target = app.find(name, match);
    assert(target, 'Missing ' + name + ' ' + match);
    target.onPress();
  });
  const action = text => press('ListRow', p => p.title === text);
  const confirm = text => press('Button', p => p.label === text && p.variant === 'dangerFilled' && p.guardKey);
  const options = () => press('IconButton', p => p.accessibilityLabel === 'Tab options');
  await options();
  assert(!app.find('ListRow', p => ['Close menu', 'Close all groups'].includes(p.title)));
  await action('Close all');
  assert.deepEqual(closed, []);
  await press('Button', p => p.label === 'Cancel');
  assert.deepEqual(closed, []);
  await options();
  await action('Close all');
  const changedTarget = { ...state, tabs: [tab('new', null, 'New'), ...state.tabs] };
  await app.show(h(TabSwitcher, { ...props, state: changedTarget, entries: switcherEntries(changedTarget) }));
  assert(!app.find('Sheet', p => p.visible), 'a change in the target tabs invalidates confirmation');
  await app.show(h(TabSwitcher, { ...props }));
  assert(!app.find('Sheet', p => p.visible), 'a stale confirmation cannot return on Undo');
  await options();
  await action('Close all');
  await confirm('Close all');
  assert.deepEqual(closed, ['tabs']);

  await app.show(h(TabSwitcher, { ...props, state: emptied, entries: switcherEntries(emptied), onNewTab: useBlank }));
  assert.deepEqual(rows(), []);
  assert.match(section().options[0].accessibilityLabel, /Open \(0\)/);
  assert.equal(app.find('EmptyBlock').title, 'No open tabs');
  await app.run(() => app.find('EmptyBlock').primary.onPress());
  assert.equal(reuse, blank, 'New tab reuses the untouched placeholder');
  const groupBlank = [];
  await app.show(h(TabSwitcher, { ...props, groups: { moveSelected: (...args) => groupBlank.push(args) && null }, state: emptied, entries: switcherEntries(emptied) }));
  await options();
  await action('New tab group');
  await app.run(() => app.find('GroupSheet', p => p.visible).onSubmit({name:'Next'}));
  assert.deepEqual(groupBlank, [[[blank.id], {name:'Next'}]]);
  await app.run(() => undo());
  await app.show(h(TabSwitcher, props));
  const groupNode = {};
  const groupTrigger = app.find('IconButton', p => p.accessibilityLabel === 'Options for Trip');
  groupTrigger.pressableRef(groupNode);
  await app.run(() => groupTrigger.onPress());
  assert.equal(app.find('Sheet', p => p.visible).returnFocusRef.current, groupNode);
  const withoutTrip = { ...state, tabs: [state.tabs[0], state.tabs[3]], groups: [state.groups[1]], activeId: 'free' };
  await app.show(h(TabSwitcher, { ...props, state: withoutTrip, entries: switcherEntries(withoutTrip) }));
  assert(!app.find('Sheet', p => p.visible));
  await app.show(h(TabSwitcher, { ...props }));
  assert(!app.find('Sheet', p => p.visible), 'a restored group cannot resurrect a stale menu');
  await press('IconButton', p => p.accessibilityLabel === 'Options for Trip');
  assert(app.find('ListRow', p => p.title === 'Rename'));
  assert(app.find('ListRow', p => p.title === 'Close group'));
  await app.run(() => app.find('Sheet', p => p.visible).onClose());
  const opener = app.find('IconButton', p => p.accessibilityLabel === 'Options for Outside');
  const openerNode = {};
  opener.pressableRef(openerNode);
  await app.run(() => opener.onPress());
  const menu = app.find('TabMenu', p => p.visible);
  assert.equal(menu.returnFocusRef.current, openerNode, 'return focus to the menu trigger');
  await app.show(h(TabSwitcher, { ...props, state: emptied, entries: switcherEntries(emptied) }));
  await app.show(h(TabSwitcher, props));
  assert(!app.find('TabMenu', p => p.visible), 'a restored tab must not resurrect its old menu');
  app.setWindowDimensions({ width: 320, fontScale: 1.2 });
  await app.show(h(TabSwitcher, { ...props }));
  const compact = app.find('FlatList');
  assert.equal(compact.numColumns, 1);
  const groupCard = compact.renderItem({ item: compact.data[0] });
  assert(!groupCard.props.style?.height || groupCard.props.style.height >= 94, 'compact mosaic fits the group row');
  await search('  tRAin ');
  assert.deepEqual(rows(), ['a']);
  await press('IconButton', p => p.icon === 'back');
  await app.run(() => section().onChange('groups'));
  await search('train');
  assert.deepEqual(rows(), ['a']);
  assert.equal(app.find('FlatList').numColumns, 1);
  await search('outside');
  assert.deepEqual(rows(), []);
  assert(app.find('EmptyBlock'));
  await options();
  assert(!app.find('ListRow', p => p.title === 'Close all'));
  await action('Close all groups');
  await app.run(() => app.find('Sheet', p => p.visible).onClose());
  assert.deepEqual(closed, ['tabs']);
  await options();
  await action('Close all groups');
  assert.match(app.find('Sheet', p => p.visible).subtitle, /3 tabs/);
  assert(app.find('ButtonPair'), 'confirmation uses the shared action pair');
  assert(app.find('Button', p => p.label === 'Cancel' && p.variant === 'secondary'));
  await confirm('Close all groups');
  assert(!field());
  await app.run(() => section().onChange('tabs'));
  await app.run(() => undo());
  assert.equal(field().placeholder, 'Search groups and their tabs');
  assert.equal(field().value, 'outside');
  assert.deepEqual(closed, ['tabs', 'groups'], 'search with no matches still acts on the whole library');
  await search('path?private');
  assert.deepEqual(rows(), [], 'search only displayed metadata');
  await search('');
  assert.deepEqual(rows(), ['b', 'a']);
  await search('ONE.test');
  assert.deepEqual(rows(), ['a']);
  assert(trip().accessibilityState.selected);
  await app.run(() => trip().onPress());
  assert.equal(app.all('GestureDetector').length, 2, 'a matching member opens the whole group');
  assert(app.find('FlatList').accessibilityElementsHidden);
  assert.equal(app.find('FlatList').style?.display, 'none', 'covered cards must leave the keyboard tab order');
  const hiddenTools = app.all('View').filter(p => p.accessibilityElementsHidden && Array.isArray(p.style) && p.style.some(s => s?.display === 'none'));
  assert.equal(hiddenTools.length, 1, 'the covered header and search controls must also leave the keyboard tab order');
  await app.show(h(TabSwitcher, { ...props }));
  await app.run(() => backRef.current());
  assert.equal(field().placeholder, 'Search groups and their tabs');
  assert.equal(field().value, 'ONE.test');
  assert.equal(app.find('FlatList').style?.display, undefined, 'Back restores keyboard access');
  await search('trip');
  await app.run(() => trip().onPress());
  await app.run(() => app.find('IconButton', p => p.accessibilityLabel === 'New tab in Trip').onPress());
  await app.run(() => app.find('PressableScale', p => p.accessibilityLabel === 'Train, two.test').onPress());
  assert.deepEqual(events, [['add', 'a'], ['select', 'two']]);
  const changed = { ...state, groups: [], tabs: [state.tabs[0]], activeId: 'free' };
  await app.show(h(TabSwitcher, { ...props, state: changed, entries: switcherEntries(changed), activeId: 'free' }));
  assert.equal(field().placeholder, 'Search groups and their tabs');
  assert.equal(app.all('GestureDetector').length, 0);
  await search('');
  assert(app.find('EmptyBlock').primary, 'empty library offers a way to create a group');
  await options();
  assert(!app.find('ListRow', p => p.title === 'Close all groups'), 'empty library offers no destructive action');
  await app.run(() => app.find('Sheet', p => p.visible).onClose());
  await app.show(h(TabSwitcher, { ...props, key: 'strip', initialGroup: 'a' }));
  await app.run(() => app.find('IconButton', p => p.accessibilityLabel === 'Back').onPress());
  assert.deepEqual(events.at(-1), ['dismiss']);
  const saved = { group: { id:'saved', name:'Summer', color:'blue' }, tabs: [tab('s1','saved','Beach')] };
  const actions = { recent: [saved], closeGroup: id => events.push(['closeGroup', id]),
    deleteGroup: id => events.push(['deleteGroup', id]), forgetGroup: id => events.push(['forget', id]),
    reopenGroup: id => { events.push(['reopen', id]); return false; } };
  prefs.saveHistory = true;
  await app.show(h(TabSwitcher, { ...props, key: 'shelf', groups: actions }));
  assert.deepEqual(rows(), ['b','a','free']);
  await press('IconButton', p => p.accessibilityLabel === 'Close group Trip');
  assert.deepEqual(events.at(-1), ['closeGroup', 'a']);
  await app.run(() => section().onChange('groups'));
  assert.equal(section().options[1].accessibilityLabel, 'Groups (2)');
  await app.show(h(TabSwitcher, { ...props, key: 'shelf', state: changed, entries: switcherEntries(changed), groups: actions }));
  assert.deepEqual(rows(), ['saved']);
  assert.equal(app.find('FlatList').ListHeaderComponent.props.title, 'No groups open');
  await app.show(h(TabSwitcher, { ...props, key: 'shelf', groups: actions }));
  const five = { ...state, tabs: [...state.tabs, ...['x', 'y', 'z'].map(id => tab(id, 'a', 'Extra'))] };
  await app.show(h(TabSwitcher, { ...props, key: 'shelf', state: five, entries: switcherEntries(five), groups: actions }));
  assert(!app.find('Text', p => Array.isArray(p.children) && p.children[0] === '+'), 'compact rows already show a count beside the mosaic');
  await app.show(h(TabSwitcher, { ...props, key: 'shelf', groups: actions }));
  await search('beach');
  assert.deepEqual(rows(), ['saved']);
  await press('PressableScale', p => p.accessibilityLabel?.startsWith('Reopen Summer'));
  assert.deepEqual(events.at(-1), ['reopen','saved']);
  await press('IconButton', p => p.accessibilityLabel === 'Options for Summer');
  await action('Delete group');
  assert.deepEqual(events.at(-1), ['reopen','saved']);
  await confirm('Delete group');
  assert.deepEqual(events.at(-1), ['forget','saved']);
  prefs.privateBrowsing = true;
  await app.show(h(TabSwitcher, { ...props, key: 'shelf', groups: actions }));
  assert.deepEqual(rows(), []);
  await app.show(h(TabSwitcher, { ...props, key: 'private', state: emptied, entries: [], groups: actions }));
  assert.equal(section().value, 'private');
  await app.run(() => section().onChange('groups'));
  assert.equal(section().value, 'groups');
  assert.deepEqual(rows(), [], 'private groups never show regular recently closed groups');
  await app.run(() => section().onChange('private'));
  assert.equal(section().value, 'private');
  assert.deepEqual(requests, [true], 'returning from private groups keeps the current session');
  await app.run(() => section().onChange('tabs'));
  assert.deepEqual(requests, [true, false]);
  assert.equal(section().value, 'private', 'requesting regular tabs waits for confirmation');
  await app.unmount();
  console.log('Tabs, group library, search, reopening and back navigation passed');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
