#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function run() {
  const app = createApp({ stubs: { 'components/browser/FloatingSheet': { afterSheetCloses: fn => fn() }, 'react-native-gesture-handler': {
    GestureDetector: props => h(app.primitive('GestureDetector'), props), usePanGesture: handlers => handlers,
  } }, sheets: ['PixelIcon'] });
  const h = app.React.createElement;
  const { GroupPage } = app.use('components/browser/GroupPage');
  const { tabGrid, previewTitle } = app.use('components/browser/TabPreviewCard');
  assert.equal(tabGrid(400, 1).columns, 2);
  assert.equal(tabGrid(320, 1.3).columns, 1);
  assert.equal(tabGrid(400, 2).rowHeight, 112);
  assert.notEqual(previewTitle({ url: 'not a url', title: '', private: false }), 'not a url');
  for (const title of ['https://user:pw@example.org/path?secret=1', 'example.org/path?secret=x', '//example.org/#key', 'file:///private']) {
    assert.equal(previewTitle({ title, url: 'https://user:pw@example.org/path?secret=x' }), 'example.org');
  }
  const tabs = ['a', 'b', 'c'].map(id => ({ id, title: id.toUpperCase(), url: `https://${id}.test`, group: 'g', private: false }));
  const moved = [], selected = [], closed = [], menus = [], removed = [];
  const edits = [];
  const editorBackRef = { current: null };
  let group = { id: 'g', name: 'Group', color: 'blue', private: false };
  const page = () => h(GroupPage, { group, tabs, activeId: 'a', editorBackRef, onUpdateGroup: meta => edits.push(meta),
    renderTabIcon: () => null, onSelect: id => selected.push(id), onCloseTab: id => closed.push(id),
    onTabMenu: (...args) => menus.push(args), onMove: (...args) => moved.push(args), onRemove: id => removed.push(id),
    onBack: () => {}, onNewTab: () => {}, onUngroup: () => {}, onDelete: () => {} });
  await app.mount(page());
  const tap = (kind, label) => app.run(() => {
    const button = app.find(kind, p => (p.accessibilityLabel ?? p.title) === label);
    assert(button, 'missing ' + label);
    button.onPress();
  });
  const press = label => tap('PressableScale', label);
  const radios = () => app.all('PressableScale').filter(p => p.accessibilityRole === 'radio');
  const field = () => app.find('TextField', p => p.accessibilityLabel === 'Group name');
  await press('Color: blue. Change color');
  assert.equal(radios().length, 10, 'open the palette next to the chip');
  assert.equal(radios().filter(p => p.accessibilityState.checked)[0].accessibilityLabel, 'Blue');
  assert(!field());
  assert(app.find('ScrollView').accessibilityElementsHidden, 'TalkBack avoids the covered cards');
  assert(app.find('View', p => p.accessibilityRole === 'radiogroup' && p.accessibilityLabel === 'Color'));
  await press('Orange');
  assert.deepEqual(edits, [{ color: 'orange' }]);
  assert.equal(radios().length, 0);
  group = { ...group, color: 'orange' };
  await app.show(page());
  await tap('IconButton', 'Group options');
  await tap('ListRow', 'Change color');
  assert.equal(radios().find(p => p.accessibilityState.checked).accessibilityLabel, 'Orange');
  await press('Orange');
  assert.equal(edits.length, 1, 'same colour dismisses without a write');
  await press('Color: orange. Change color');
  await app.run(() => assert(editorBackRef.current()));
  assert.equal(radios().length, 0, 'Back dismisses the palette only');
  await press('Color: orange. Change color');
  await press('Cancel');
  assert(!radios().length && edits.length === 1, 'outside tap cancels without writing');
  await tap('IconButton', 'Group options');
  await tap('ListRow', 'Rename');
  assert(field().autoFocus && field().selectTextOnFocus);
  assert.equal(field().value, 'Group');
  await app.run(() => field().onChangeText('  Trip <Tokyo> & "Kyoto"  '));
  const entry = field();
  await app.run(() => { entry.onSubmitEditing(); entry.onBlur(); });
  assert.deepEqual(edits.pop(), { name: 'Trip <Tokyo> & "Kyoto"' });
  assert.equal(edits.length, 1, 'Enter and blur save only once');
  await press('Group. Rename group');
  await app.run(() => field().onChangeText('  '));
  await app.run(() => field().onBlur());
  assert.deepEqual(edits.pop(), { name: '' }, 'empty input restores the count label');
  await press('Group. Rename group');
  await app.run(() => field().onChangeText('Discard'));
  await app.run(() => field().onKeyPress({ nativeEvent: { key: 'Escape' } }));
  assert(!field() && edits.length === 1);
  await press('Group. Rename group');
  await app.run(() => field().onChangeText('Discard'));
  const canceled = field();
  await app.run(() => assert(editorBackRef.current()));
  await app.run(() => canceled.onBlur());
  assert(!field() && edits.length === 1, 'Back discards pending name and any following blur');
  await press('Group. Rename group');
  await app.run(() => field().onChangeText('Wrong group'));
  const stale = field();
  group = { ...group, id: 'elsewhere' };
  await app.show(page());
  await app.run(() => stale.onBlur());
  assert(!field() && edits.length === 1, 'late events cannot alter a replacement group');
  group = { ...group, id: 'g' };
  await app.show(page());
  assert.equal(app.all('GestureDetector').length, 3);
  const main = app.find('PressableScale', p => p.accessibilityLabel === 'A, a.test');
  assert(main.accessibilityState.selected);
  assert(main.accessibilityActions.some(a => a.name === 'remove'));
  await app.run(() => main.onPress());
  assert.deepEqual(selected, ['a']);
  const close = app.find('IconButton', p => p.accessibilityLabel === 'Close A');
  const more = app.find('IconButton', p => p.accessibilityLabel?.includes('A') && p.icon === 'more');
  assert.equal(close.size, 24);
  assert.equal(more.size, 24);
  const { touch } = app.use('constants/theme');
  assert(touch.min >= 44);
  const dividers = app.all('View').filter(p => p.pointerEvents === 'none' && p.style?.position === 'absolute' &&
    p.style.start === touch.min && p.style.width === 1);
  assert.equal(dividers.length, tabs.length, 'one divider per card outside the touch layout');
  await app.run(() => close.onPress());
  assert.deepEqual(closed, ['a']);
  await app.run(() => more.onPress());
  assert.deepEqual(menus, [['a', 'more']]);
  await app.run(() => {
    const { gesture } = app.all('GestureDetector')[0];
    gesture.onActivate();
    gesture.onUpdate({ translationX: 200, translationY: 0, absoluteY: 100 });
    gesture.onFinalize({ canceled: false });
  });
  assert.deepEqual(moved, [['a', 1]], 'horizontal drag moves to adjacent grid slot');
  const drag = (x, y, canceled) => app.run(() => {
    const { gesture } = app.all('GestureDetector')[0];
    gesture.onActivate();
    gesture.onUpdate({ translationX: x, translationY: y, absoluteY: 100 });
    gesture.onFinalize({ canceled });
  });
  await drag(0, 220, true);
  assert.deepEqual(moved, [['a', 1]], 'canceling never changes the order');
  await drag(0, 220, false);
  assert.deepEqual(moved.at(-1), ['a', 2], 'a full row moves two slots');
  await drag(2, 3, false);
  assert.deepEqual(menus.at(-1), ['a', 'row'], 'holding without dragging opens the menu');
  await app.run(() => main.onAccessibilityAction({ nativeEvent: { actionName: 'remove' } }));
  assert.deepEqual(removed, ['a']);
  app.primitive('I18nManager').isRTL = true;
  await app.show(page());
  await drag(-200, 0, false);
  assert.deepEqual(moved.at(-1), ['a', 1], 'a left drag advances in RTL');
  app.setWindowDimensions({ width: 320, fontScale: 2 });
  await app.show(page());
  const before = moved.length;
  await drag(-200, 0, false);
  assert.equal(moved.length, before, 'horizontal drag does not reorder the large text list');
  await drag(0, 123, false);
  assert.deepEqual(moved.at(-1), ['a', 1]);
  await app.unmount();
  console.log('Group grid actions and horizontal reorder passed');
}
run().catch(e => { console.error(e); process.exitCode = 1; });
