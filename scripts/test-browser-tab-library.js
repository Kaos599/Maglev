#!/usr/bin/env node
// Exercise the same store used by both browser routes, with synthetic tabs and an in-memory save log.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createTabStore } = require('../utils/browser/tabStore.ts');
const { MAX_TABS, groupTabs } = require('../utils/browser/tabs.ts');

async function setup() {
  const m = { private: false, history: true, wipe: 0, ephemeral: new Set(), saves: [] };
  const save = (tabs, activeId, groups) => m.saves.push({ tabs, activeId, groups });
  const store = createTabStore();
  store.bind({
    load: async () => ({ tabs: [], activeId: null }),
    scheduleSave: save, saveNow: save,
    flush: async () => {}, deleteSaved: async () => {},
    saveHistory: () => m.history, isPrivate: () => m.private, isEphemeral: id => m.ephemeral.has(id),
    subscribePrefs: fn => { m.change = fn; return () => {}; }, wipeCount: async () => m.wipe,
  });
  await store.ensureRestored();
  await store.checkWipe();
  // These scenarios begin with a real loose tab alongside the groups.
  store.select(store.getState().activeId);
  const group = (name = 'Work') => {
    const { groupId } = store.createGroup({ name, color: 'red' });
    store.open({ group: groupId, url: 'https://example.test/', title: 'Two' });
    return groupId;
  };
  return { store, m, group, loose: store.getState().activeId };
}
const members = (store, group) => groupTabs(store.getState(), group).map(t => t.id);
const recent = store => store.getRecent().map(r => r.group.id);
const ids = store => store.getState().tabs.map(t => t.id);

test('Close archives a whole group in memory. Reopen consumes it once and Delete does not archive.', async () => {
  const { store, m, group, loose } = await setup();
  const g = group();
  const tabs = members(store, g);
  const undo = store.closeGroup(g);
  assert.deepEqual(ids(store), [loose]);
  assert.deepEqual(recent(store), [g]);
  assert.equal(store.getRecent()[0].tabs[1].title, 'Two');
  assert.equal(store.getRecent()[0].group.color, 'red');
  assert.ok(!JSON.stringify(m.saves.at(-1)).includes(g));
  assert.equal(store.reopenGroup(g), 'ok');
  assert.deepEqual(members(store, g), tabs);
  assert.deepEqual(recent(store), []);
  assert.equal(store.reopenGroup(g), 'missing');
  const deleted = store.deleteGroup(g);
  store.undo(undo);
  assert.deepEqual(ids(store), [loose]);
  assert.deepEqual(recent(store), []);
  store.undo(deleted);
  assert.deepEqual(members(store, g), tabs);
});

test('A Back close preserves the visible Undo, while a new offered close replaces it.', async () => {
  const { store, group, loose } = await setup();
  const g = group();
  const before = members(store, g);
  const undo = store.closeGroup(g);
  store.open({ url: 'https://child.test/' });
  store.close(store.getState().activeId, { offerUndo: false });
  assert.equal(store.undo(undo), true);
  assert.deepEqual(members(store, g), before);
  assert.equal(store.undo(undo), false);
  const stale = store.closeGroup(g);
  const newer = store.close(loose);
  assert.equal(store.undo(stale), false);
  assert.equal(store.undo(newer), true);
});

test('Closing an ephemeral tab with no Undo payload preserves the existing Undo.', async () => {
  const { store, group, m } = await setup();
  const g = group();
  const before = members(store, g);
  const undo = store.closeGroup(g);
  store.open({ url: 'https://signin.test/' });
  const id = store.getState().activeId;
  m.ephemeral.add(id);
  assert.equal(store.close(id), null);
  assert.equal(store.undo(undo), true);
  assert.deepEqual(members(store, g), before);
});

test('Undo after sign-in closes removes only an untouched start page.', async () => {
  for (const claimed of [false, true]) {
    const { store, m, loose } = await setup();
    store.update(loose, { url: 'https://example.test/' });
    const undo = store.close(loose);
    const { id } = store.open({ url: 'https://signin.test/', private: false });
    m.ephemeral.add(id);
    store.resave();
    assert.equal(store.close(id), null);
    const blank = store.getState().activeId;
    if (claimed) store.select(blank);
    assert.equal(store.undo(undo), true);
    assert.deepEqual(ids(store), claimed ? [loose, blank] : [loose]);
    assert.equal(store.getState().activeId, claimed ? blank : loose);
    assert.deepEqual(m.saves.at(-1).tabs.map(t => t.id), ids(store));
  }
});

test('Forgetting a closed group invalidates the old Undo. Undo forget restores only the library entry.', async () => {
  const { store, group, loose } = await setup();
  const g = group();
  const stale = store.closeGroup(g);
  const forget = store.forgetGroup(g);
  assert.deepEqual(recent(store), []);
  store.undo(stale);
  assert.deepEqual(ids(store), [loose]);
  store.undoForget(forget);
  assert.deepEqual(recent(store), [g]);
  assert.deepEqual(ids(store), [loose]);
  store.forgetGroup(g);
  store.undoForget(forget);
  assert.deepEqual(recent(store), []);
});

test('Both bulk actions archive only whole groups. Undo restores order and active tab in one write.', async () => {
  for (const action of ['closeAll', 'closeAllGroups']) {
    const { store, group, m, loose } = await setup();
    const a = group('First'), b = group('Second');
    const old = store.getState();
    const before = m.saves.length;
    const undo = store[action]();
    assert.deepEqual(recent(store), [a, b]);
    assert.equal(m.saves.length, before + 1);
    assert.equal(ids(store).includes(loose), action === 'closeAllGroups');
    store.undo(undo);
    assert.deepEqual(recent(store), []);
    assert.deepEqual(ids(store), old.tabs.map(t => t.id));
    assert.equal(store.getState().activeId, old.activeId);
    assert.deepEqual(store.getState().groups, old.groups);
    assert.equal(m.saves.length, before + 2);
  }
});

test('Reopening is all or nothing at the cap, and never removes a used replacement tab.', async () => {
  const { store, group, loose } = await setup();
  store.close(loose);
  const g = group();
  store.closeAll();
  const blank = store.getState().activeId;
  store.update(blank, { url: 'https://edited.test/' });
  while (ids(store).length < MAX_TABS - 1) store.open({});
  assert.equal(store.reopenGroup(g), 'cap');
  assert.deepEqual(recent(store), [g]);
  assert.deepEqual(members(store, g), []);
  store.close(ids(store).at(-1));
  assert.equal(store.reopenGroup(g), 'ok');
  assert.equal(ids(store).length, MAX_TABS);
  assert.ok(ids(store).includes(blank));
  assert.equal(members(store, g).length, 2);
});

test('Repeated closes keep at most one full set of tabs, newest groups first and never split.', async () => {
  const { store, group } = await setup();
  const groups = Array.from({ length: MAX_TABS }, () => { const id = group(); store.closeGroup(id); return id; });
  assert.equal(recent(store)[0], groups.at(-1));
  assert.ok(!recent(store).includes(groups[0]));
  assert.ok(store.getRecent().every(g => g.tabs.length === 2));
  assert.ok(store.getRecent().flatMap(g => g.tabs).length <= MAX_TABS);
});

test('No private, sign-in or history-disabled group enters Recently closed. Sign-in cannot return as ordinary.', async () => {
  for (const kind of ['private', 'history', 'ephemeral']) {
    const { store, group, m } = await setup();
    m.private = kind === 'private';
    m.history = kind !== 'history';
    m.change();
    const g = group();
    const first = members(store, g)[0];
    if (kind === 'ephemeral') m.ephemeral.add(first);
    store.subscribe(() => m.ephemeral.clear());
    const undo = store.closeAll();
    assert.deepEqual(recent(store), []);
    store.undo(undo);
    assert.equal(ids(store).includes(first), kind !== 'ephemeral');
  }
});

test('History clear, native wipe and privacy changes discard the library and pending Undo.', async () => {
  for (const action of ['clear', 'wipe', 'private', 'history']) {
    const { store, group, m } = await setup();
    const g = group();
    const undo = store.closeGroup(g);
    if (action === 'clear') store.clearRecent();
    else if (action === 'wipe') { m.wipe++; await store.checkWipe(); }
    else { m[action] = !m[action]; m.change(); m[action] = !m[action]; m.change(); }
    store.undo(undo);
    assert.deepEqual(recent(store), []);
    assert.deepEqual(members(store, g), []);
  }
});

test('Selection moves into existing and new groups or out, in one write, without undoing page changes.', async () => {
  const { store, group, loose, m } = await setup();
  const a = group(), b = group('B');
  const selected = [loose, ...members(store, a)];
  const before = store.getState();
  for (const target of [b, { name: 'New' }, null]) {
    const n = m.saves.length;
    const { undo, groupId } = store.moveSelected(selected, target);
    assert.equal(m.saves.length, n + 1);
    assert.equal(groupId, typeof target === 'object' && target ? store.getState().groups.at(-1).id : target);
    assert.ok(store.getState().tabs.filter(t => selected.includes(t.id)).every(t => t.group === groupId));
    assert.deepEqual(members(store, a), []);
    store.update(loose, { title: 'New title' });
    store.undoSelected(undo);
    assert.deepEqual(store.getState().groups, before.groups);
    assert.deepEqual(store.getState().tabs.map(t => t.group), before.tabs.map(t => t.group));
    assert.equal(store.getState().tabs[0].title, 'New title');
  }
  const closed = store.closeSelected(selected);
  assert.deepEqual(ids(store), members(store, b));
  assert.deepEqual(recent(store), []);
  store.undo(closed);
  assert.deepEqual(ids(store), before.tabs.map(t => t.id));
});

test('Stale and ineligible moves are atomic. A later move invalidates an earlier Undo.', async () => {
  const { store, group, loose, m } = await setup();
  const g = group();
  const priv = store.open({ private: true }).id;
  const signIn = store.open({}).id;
  m.ephemeral.add(signIn);
  const old = store.getState();
  for (const [set, target] of [[[loose, priv], {}], [[priv], g], [[loose, signIn], g], [[loose, 'missing'], g], [[loose], 'gone'], [[], {}]]) {
    assert.equal(store.moveSelected(set, target), null);
    assert.equal(store.getState(), old);
  }
  assert.equal(store.closeSelected([loose, 'missing']), null);
  assert.equal(store.closeSelected([loose, signIn]), null);
  assert.equal(store.getState(), old);
  const first = store.moveSelected([loose], g);
  const second = store.moveSelected([loose], {});
  store.undoSelected(first.undo);
  assert.deepEqual(members(store, second.groupId), [loose]);
});

test('Opening group details keeps existing pages active and all restored tabs asleep when possible.', async () => {
  const { store, group, loose } = await setup();
  const g = group();
  store.closeGroup(g);
  store.reopenGroup(g);
  assert.equal(store.getState().activeId, loose);
  assert.ok(groupTabs(store.getState(), g).every((t) => t.state === 'asleep'));
  store.closeAll();
  const added = store.open({ url: 'https://new.test/' }).id;
  store.reopenGroup(g);
  assert.equal(store.getState().activeId, added);
  assert.ok(groupTabs(store.getState(), g).every((t) => t.state === 'asleep'));
});

test('Reopening an earlier group after closing the last loose tab leaves no extra blank', async () => {
  const { store, group, loose } = await setup();
  const id = group();
  store.closeGroup(id);
  store.close(loose);
  assert.equal(store.reopenGroup(id), 'ok');
  assert.deepEqual(ids(store), members(store, id));
  assert.equal(ids(store).length, 2);
});

test('A replacement blank tab put into another group belongs to the user and must survive reopening.', async () => {
  const { store, group } = await setup();
  const g = group();
  store.closeAll();
  const blank = store.getState().activeId;
  const other = store.addToNewGroup(blank, { name: 'Keep' }).groupId;
  store.reopenGroup(g);
  assert.deepEqual(members(store, other), [blank]);
});

test('Opening a link in a new group supersedes the earlier Ungroup Undo for that opener.', async () => {
  const { store, group } = await setup();
  const g = group();
  const [id] = members(store, g);
  const moved = store.moveSelected([id], null);
  const linked = store.openInGroup(id, 'https://link.test/');
  store.undoSelected(moved.undo);
  assert.deepEqual(members(store, linked.groupId), [id, linked.id]);
});

test('The hooks expose notices, synchronized recent groups and a history clear even when the database fails.', async () => {
  const { createApp } = require('./lib/render-screen');
  const app = createApp({
    stubs: {
      'utils/prefs/browser': { getBrowserPrefs: () => ({ saveHistory: true }), subscribeBrowserPrefs: () => () => {} },
      'utils/history/db': { openHistoryDb: async () => { throw new Error('Offline'); } },
    },
  });
  const { useTabs } = app.use('components/browser/useTabs');
  const { useGroupActions } = app.use('components/browser/useGroupActions');
  const { clearHistoryRange } = app.use('utils/history/index');
  const notices = [];
  let groups, tabs, id;
  function Presenter() {
    tabs = useTabs();
    groups = useGroupActions(tabs, n => notices.push(n), 5000);
    return null;
  }
  await app.mount(app.React.createElement(Presenter));
  try {
    await app.run(() => { id = groups.createGroup({ name: 'Club' }); });
    await app.run(() => groups.ungroup(id));
    assert.equal(tabs.state.groups.length, 0);
    assert.equal(notices.at(-1).actionLabel, 'Undo');
    await app.run(() => notices.pop().onAction());
    assert.equal(tabs.state.groups[0].id, id);
    await app.run(() => groups.closeGroup(id));
    assert.equal(groups.recent[0].group.id, id);
    assert.equal(notices.at(-1).actionLabel, 'Undo');
    await app.run(() => groups.forgetGroup(id));
    assert.deepEqual(groups.recent, []);
    await app.run(() => notices.at(-1).onAction());
    assert.equal(groups.recent[0].group.id, id);
    await app.run(async () => { await assert.rejects(clearHistoryRange('all'), /Offline/); });
    assert.deepEqual(groups.recent, []);
    await app.run(() => notices.at(-1).onAction());
    assert.deepEqual(groups.recent, []);
    assert.equal(tabs.state.groups.length, 0);
  } finally {
    await app.unmount();
  }
});

test('An untouched foreground replacement gives way to the first reopened member.', async () => {
  const { store, group } = await setup();
  const g = group();
  const original = members(store, g);
  store.closeAll();
  assert.equal(store.reopenGroup(g), 'ok');
  assert.deepEqual(ids(store), original);
  assert.equal(store.getState().activeId, original[0]);
});

test('Using and then clearing a blank replacement makes it an ordinary tab for both Reopen and Undo.', async () => {
  for (const action of ['reopen', 'undo']) {
    const { store, group } = await setup();
    const g = group();
    const undo = store.closeAll();
    const blank = store.getState().activeId;
    store.update(blank, { url: 'https://visit.test/' });
    store.update(blank, { url: '' });
    if (action === 'reopen') store.reopenGroup(g);
    else store.undo(undo);
    assert.ok(ids(store).includes(blank));
    assert.equal(members(store, g).length, 2);
  }
});

test('Using New tab after a bulk close claims the blank before Undo or Reopen.', async () => {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const ts = require('typescript');
  const filename = require.resolve('../app/browser.tsx');
  const file = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
  let reuseCallback, homepageCallback, goHomeCallback;
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && node.name?.getText(file) === 'homepageForTab') {
      homepageCallback = node.getText(file);
    } else if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'goHome') {
      goHomeCallback = node.initializer.getText(file);
    } else if (ts.isVariableDeclaration(node) && node.name.getText(file) === 'newTabIn') {
      reuseCallback = node.initializer.arguments[0].getText(file);
    } else {
      ts.forEachChild(node, visit);
    }
  }
  visit(file);
  assert.ok(reuseCallback, 'browser has a New tab handler');
  const callback = ts.transpileModule('(' + reuseCallback + ')', {}).outputText;
  const home = 'https://example.org/custom';
  let privateBrowsing = false, signingIn = false;
  const homepageForTab = vm.runInNewContext(ts.transpileModule('(' + homepageCallback + ')', {}).outputText, {
    getBrowserPrefs: () => ({ privateBrowsing, homepage: home }),
    signInForTab: () => signingIn,
  });
  const tab = { id: 'current', private: false };
  const visits = [];
  const goHome = vm.runInNewContext(ts.transpileModule('(' + goHomeCallback + ')', {}).outputText, {
    tabs: { ref: { current: { tabs: [tab], activeId: tab.id } } },
    activeId: tab.id, activeTab: require('../utils/browser/tabs.ts').activeTab, homepageForTab,
    open(url) { visits.push(url); },
    blankTab() { visits.push(''); },
  });
  goHome();
  privateBrowsing = true;
  goHome();
  privateBrowsing = false;
  tab.private = true;
  goHome();
  tab.private = false;
  signingIn = true;
  goHome();
  signingIn = false;
  assert.deepEqual(visits, [home, '', '', '']);

  for (const action of ['undo', 'reopen']) {
    const { store, group } = await setup();
    const g = group();
    const undo = store.closeAll();
    const blank = undo.replacement;
    const keepEditingOnSwitch = { current: false };
    let draft;
    const newTabIn = vm.runInNewContext(callback, {
      tabs: { ...store, ref: { get current() { return store.getState(); } } },
      openTabChecked() { assert.fail('New tab should use the existing blank'); },
      activeTab: require('../utils/browser/tabs.ts').activeTab,
      homepageForTab: () => '',
      keepEditingOnSwitch,
      setSwitcherOpen() {},
      haptic() {},
      startEditing(value) { draft = value; },
    });
    newTabIn(null, blank);
    assert.equal(draft, '');
    if (action === 'reopen') assert.equal(store.reopenGroup(g), 'ok');
    else assert.ok(store.undo(undo));
    assert.ok(ids(store).includes(blank.id), 'the blank now belongs to the user');
    assert.equal(store.getState().activeId, blank.id, 'restoration keeps the new tab selected');
    assert.equal(members(store, g).length, 2);
  }

  const { store, group } = await setup();
  const newTabIn = vm.runInNewContext(callback, {
    tabs: { ...store, ref: { get current() { return store.getState(); } } },
    activeTab: require('../utils/browser/tabs.ts').activeTab,
    homepageForTab,
    openTabChecked: (options) => store.open(options),
    keepEditingOnSwitch: { current: false },
    setSwitcherOpen() {},
    leaveEditing() {},
    haptic() {},
    startEditing() { assert.fail('a custom page should not focus the address field'); },
  });
  const groupId = group();
  newTabIn(groupId);
  assert.equal(store.getState().tabs.at(-1).group, groupId);
  assert.equal(store.getState().tabs.at(-1).url, home);
  const blank = store.closeAll().replacement;
  newTabIn(null, blank);
  assert.equal(store.getState().tabs.length, 1);
  assert.equal(store.getState().tabs[0].id, blank.id);
  assert.equal(store.getState().tabs[0].url, home);
});

test('Ungroup after a single close leaves that tab restorable outside the dissolved group.', async () => {
  const { store, group } = await setup();
  const g = group();
  const [id] = members(store, g);
  const undo = store.close(id);
  store.ungroup(g);
  store.undo(undo);
  assert.equal(store.getState().tabs.find(t => t.id === id)?.group, null);
});

test('Earlier menu callbacks cannot close new group members or move a tab that changed since review.', async () => {
  const { createApp } = require('./lib/render-screen');
  const app = createApp();
  const { useGroupActions } = app.use('components/browser/useGroupActions');
  const { store, group, loose } = await setup();
  const id = group();
  let actions;
  function Presenter() {
    actions = useGroupActions({ ...store, ref: { get current() { return store.getState(); } }, state: store.getState(), recent: store.getRecent() }, () => {}, 5000);
    return null;
  }
  await app.mount(app.React.createElement(Presenter));
  try {
    store.open({ group: id });
    store.addToGroup(loose, id);
    const changed = store.getState();
    actions.addToNewGroup(loose, { name: 'Old action' });
    actions.updateGroup(id, { name: 'Expired' });
    actions.moveInGroup(loose, 1);
    actions.closeGroup(id);
    actions.deleteGroup(id);
    assert.equal(actions.closeSelected([loose]), false);
    assert.equal(actions.moveSelected([loose], {}), false);
    assert.equal(store.getState(), changed);
    await app.show(app.React.createElement(Presenter));
    const original = store.closeGroup(id);
    store.undo(original);
    actions.deleteGroup(id);
    assert.ok(members(store, id).length);
    store.closeGroup(id);
    await app.show(app.React.createElement(Presenter));
    store.reopenGroup(id);
    store.closeGroup(id);
    actions.forgetGroup(id);
    assert.deepEqual(recent(store), [id]);
    assert.equal(actions.reopenGroup(id), false);
  } finally {
    await app.unmount();
  }
});

test('Credential addresses never enter Recently closed. The immediate Undo still restores the full group.', async () => {
  for (const opt of [
    { url: 'https://a:b@example.test/' },
    { url: 'https://example.test/?access_token=sample' },
    { url: 'https://example.test/#access_token=sample' },
    { url: 'https://example.test/?api%5Fkey=sample' },
    { url: 'https://example.test/callback?code=sample' },
    { title: 'https://a:b@example.test/' },
  ]) {
    const { store, group } = await setup();
    const id = group();
    const before = members(store, id);
    store.update(before[1], opt);
    const undo = store.closeGroup(id);
    assert.deepEqual(recent(store), []);
    assert.equal(store.undo(undo), true);
    assert.deepEqual(members(store, id), before);
  }
});

test('Ordinary percent signs in a page title still allow reopening a group.', async () => {
  const { store, group } = await setup();
  const id = group();
  store.update(members(store, id)[1], { title: 'Which routes are 50% shorter?' });
  store.closeGroup(id);
  assert.deepEqual(recent(store), [id]);
});
