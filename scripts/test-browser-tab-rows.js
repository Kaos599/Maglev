#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function run() {
  // One black pixel and one fully transparent pixel.
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4AWMAgv8AAQQBAP8H9UQAAAAASUVORK5CYII=';
  const clear = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4AWMAAQAABQABNtCI3QAAAABJRU5ErkJggg==';
  const saved = 'file:///icons/b.png?v=2&tone=0-0';
  let icons = { 'a.test': png + '?tone=0-0', 'b.test': saved };
  const requests = [];
  const visited = Date.now();
  const history = [
    { url: 'https://b.test', title: 'Book', host: 'b.test', lastVisited: visited },
    { url: 'https://a.test', title: 'Alpha', host: 'a.test', lastVisited: visited },
  ];
  const prefs = { privateBrowsing: false, showSiteIcons: true };
  const app = createApp({
    fontScale: 2,
    stubs: {
      'react-native-gesture-handler': {
        GestureDetector: props => h(app.primitive('GestureDetector'), props), usePanGesture: handlers => handlers,
      },
      'utils/browser/siteIcons': { usePageIcons(hosts) { requests.push(hosts); return hosts.length || !prefs.showSiteIcons ? icons : {}; } },
      'utils/prefs/browser': { getBrowserPrefs: () => prefs, subscribeBrowserPrefs: () => () => {}, useBrowserPrefs: () => [prefs] },
      'utils/history/index': {
        useHistoryVersion: () => 1, initHistory: async () => {},
        listHistory: async () => history,
      },
    },
    sheets: ['GroupSheet', 'GroupPicker', 'TabMenu', 'ClearHistorySheet', 'PixelIcon'],
  });
  const h = app.React.createElement;
  const { TabSwitcher } = app.use('components/browser/TabSwitcher');
  const { switcherEntries } = app.use('utils/browser/tabs');
  const tab = (id, url, title) => ({ id, url, title, group: null, private: false });
  const state = {
    activeId: 'a',
    tabs: [
      tab('a', 'https://A.test/a', 'Alpha'), { ...tab('b', 'https://b.test', 'Book'), group: 'g' },
      { ...tab('p', 'https://a.test/private', 'Private'), private: true }, tab('new', '', ''),
      tab('signin', 'https://signin.test', 'Sign in'), { ...tab('other', '', ''), group: 'g' },
    ],
    groups: [{ id: 'g', color: 'blue', name: 'Books', private: false }],
  };
  const closed = [], selected = [], edits = [], moves = [];
  const props = { state, entries: switcherEntries(state), activeId: 'a', canGroup: id => id !== 'signin',
    groups: { updateGroup: (...args) => edits.push(args), moveInGroup: (...args) => moves.push(args) }, onClose: id => closed.push(id), onSelect: id => selected.push(id) };
  await app.mount(h(TabSwitcher, props));
  assert.deepEqual(requests.at(-1), ['a.test', 'b.test'], 'only regular hosts reach the icon cache');
  const images = () => app.all('Image').map(i => i.source.uri);
  assert.equal(images().filter(uri => uri === png).length, 1, 'strip the data URI query, keep the private tab generic');
  assert.equal(app.find('PixelIcon', i => i.name === 'eye-off'), undefined);
  assert(app.find('Text', t => t.children === 'A'), 'private tabs use a local site initial');
  assert(app.find('PixelIcon', i => i.name === 'browser'));
  assert.equal(images().length, 2);
  assert(app.find('PressableScale', p => p.accessibilityLabel === 'Alpha, a.test').accessibilityState.selected);
  await app.run(() => app.find('IconButton', p => p.accessibilityLabel === 'Close Alpha').onPress());
  assert.deepEqual(closed, ['a']);
  await app.run(() => app.find('PressableScale', p => p.accessibilityLabel?.includes('Books')).onPress());
  assert.equal(images().filter(uri => uri === saved).length, 2, 'group card and member use the saved version and tone');
  const tap = label => app.run(() => app.find('PressableScale', p => p.accessibilityLabel === label).onPress());
  // An icon hook can still hold the previous map on the render that switches icons off.
  const noTiles = () => {
    assert.deepEqual(images(), []);
    assert.equal(app.find('View', v => v.accessibilityElementsHidden && v.style?.width === 32), undefined,
      'no letter or fallback tile should remain');
  };
  prefs.showSiteIcons = false;
  await app.show(h(TabSwitcher, { ...props }));
  assert.deepEqual(requests.at(-1), [], 'no tab or group hosts while icons are off');
  noTiles();
  assert.equal(app.find('PixelIcon', i => i.name === 'eye-off'), undefined);
  assert(app.find('View', v => v.style?.width === 12 && v.style?.borderRadius === 6), 'group color stays visible');
  assert(app.find('PressableScale', p => p.accessibilityLabel === 'Alpha, a.test').accessibilityState.selected);
  assert(app.find('PressableScale', p => p.accessibilityLabel === 'Book, b.test').accessibilityActions.some(a => a.name === 'remove'));
  await tap('Book, b.test');
  assert.deepEqual(selected, ['b']);
  // At double text size a 48 dp drag stays in the row. A longer one moves it exactly one slot.
  const drag = (translationY) => app.run(() => {
    const { gesture } = app.find('GestureDetector');
    gesture.onActivate();
    gesture.onUpdate({ translationY, translationX: 0, absoluteY: 100 });
    gesture.onFinalize({ canceled: false });
  });
  await drag(48);
  assert.deepEqual(moves, []);
  await drag(72);
  assert.deepEqual(moves, [['b', 1]]);
  prefs.showSiteIcons = true;
  await app.show(h(TabSwitcher, { ...props }));
  assert.deepEqual(requests.at(-1), ['a.test', 'b.test']);
  assert.equal(images().filter(uri => uri === saved).length, 2, 'group and member icons return');
  await tap('Books. Rename group');
  const field = () => app.find('TextField', p => p.accessibilityLabel === 'Group name');
  assert.equal(field().value, 'Books');
  await app.run(() => field().onChangeText('Read'));
  await app.run(() => field().onSubmitEditing());
  await tap('Color: blue. Change color');
  assert.equal(app.all('PressableScale').filter(p => p.accessibilityRole === 'radio').length, 10);
  await tap('Orange');
  assert.deepEqual(edits, [['g', { name: 'Read' }], ['g', {color: 'orange'}]]);
  prefs.privateBrowsing = true;
  await app.show(h(TabSwitcher, { ...props }));
  assert.deepEqual(requests.at(-1), []);
  assert.deepEqual(images(), []);
  prefs.privateBrowsing = false;

  const { SiteIcon } = app.use('components/browser/SiteIcon');
  await app.show(h(SiteIcon, { host: 'www.alpha.test', uri: icons['a.test'], compact: true }));
  assert.equal(app.text, 'A');
  assert.equal(app.find('View', v => v.accessibilityElementsHidden).style.width, 32);
  await app.run(() => app.find('Image').onLoad());
  assert.equal(app.text, '');
  assert(app.find('View', v => v.style?.position === 'absolute'), 'a dark in-memory icon gets a light tile');
  const previous = app.find('Image');
  await app.show(h(SiteIcon, { host: 'www.beta.test', uri: saved }));
  await app.run(() => app.find('Image').onLoad());
  await app.run(() => previous.onError());
  assert.equal(app.text, '', 'an old callback must not replace a newer image with its letter');
  await app.run(() => app.find('Image').onError());
  assert.equal(app.text, 'B');
  await app.show(h(SiteIcon, { host: 'www.beta.test', uri: 'https://b.test/icon.png' }));
  assert.deepEqual(images(), [], 'no remote icon loads');
  assert.equal(app.text, 'B');
  assert.equal(app.find('View', v => v.accessibilityElementsHidden).style.width, 44);

  await app.show(h(app.use('app/browser-history').default));
  const list = app.find('SectionList');
  const item = list.sections[0].data[0];
  await app.run(() => list.onViewableItemsChanged({ viewableItems: [{ index: null, item: list.sections[0] }, { index: 0, item }] }));
  assert.deepEqual(requests.at(-1), ['b.test']);
  prefs.showSiteIcons = false;
  await app.show(h(app.use('app/browser-history').default));
  assert.deepEqual(requests.at(-1), [], 'visible history hosts stay out of the cache when icons are off');
  const offRow = app.find('SectionList').renderItem({ item });
  prefs.showSiteIcons = true;
  await app.show(h(app.use('app/browser-history').default));
  assert.deepEqual(requests.at(-1), ['b.test'], 'enabling icons restores visible history hosts');
  await app.setFront(false);
  assert.deepEqual(requests.at(-1), [], 'covering history stops the icon subscription');
  const hiddenAt = requests.length;
  await app.run(() => list.onViewableItemsChanged({ viewableItems: [{ index: 0, item }] }));
  assert(requests.slice(hiddenAt).every(hosts => hosts.length === 0), 'no requests from hidden history rows');
  await app.setFront(true);
  assert.deepEqual(requests.at(-1), ['b.test'], 'returning to history restores visible icons');
  const originalRenderItem = app.find('SectionList').renderItem;
  const rowPair = renderItem => h(app.React.Fragment, null, ...history.map(item => (
    app.React.cloneElement(renderItem({ item }), { key: item.url })
  )));
  await app.show(originalRenderItem({ item }));
  assert.deepEqual(images(), [saved]);

  const HistoryScreen = app.use('app/browser-history').default;
  icons = { ...icons, 'a.test': 'file:///icons/alpha.png?v=2' };
  // Keep the original styles and callbacks by getting both pairs from one mounted screen.
  await app.show(h(HistoryScreen));
  const freshList = app.find('SectionList');
  const viewableItems = history.map((item, index) => ({ item, index }));
  await app.run(() => freshList.onViewableItemsChanged({ viewableItems }));
  const beforeUpdate = rowPair(app.find('SectionList').renderItem);
  icons = { ...icons, 'a.test': 'file:///icons/alpha.png?v=3' };
  await app.run(() => freshList.onViewableItemsChanged({ viewableItems }));
  const afterUpdate = rowPair(app.find('SectionList').renderItem);
  await app.show(beforeUpdate);
  const rowsDrawn = app.draws.PressableScale;
  await app.show(afterUpdate);
  assert.equal(app.draws.PressableScale - rowsDrawn, 1, 'only the row with the changed icon redraws');
  assert(images().includes('file:///icons/alpha.png?v=3'));

  await app.show(offRow);
  noTiles();
  assert(app.find('PressableScale', p => p.accessibilityLabel?.startsWith('Book, b.test,')));
  assert(app.find('IconButton', p => p.icon === 'more'));
  for (const uri of [clear + '?tone=', 'file:///icons/clear.png?v=1&tone=']) {
    await app.show(h(SiteIcon, { host: 'empty.test', uri }));
    assert.deepEqual(images(), [], 'a measured, fully transparent icon keeps its letter');
    assert.equal(app.text, 'E');
  }
  const legacy = 'file:///icons/legacy.png?v=123';
  await app.show(h(SiteIcon, { host: 'legacy.test', uri: legacy }));
  assert.deepEqual(images(), [legacy], 'an unmeasured legacy icon still loads');
  await app.unmount();
  console.log('Tab, group, history and site icon rows passed');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
