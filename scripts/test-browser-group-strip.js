#!/usr/bin/env node
// Render both strips through the real pressables and site icons. Supply Android layout events for the scroll checks.
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function run() {
  const app = createApp({ realUi: true, fontScale: 2 });
  const { GroupStrip } = app.use('components/browser/GroupStrip');
  assert.equal(app.use('constants/copy').browserTabs.groups.stripSetting, 'Site icons');
  const tabs = [
    { id: 'a', url: 'https://first.example/news', title: 'News' },
    { id: 'b', url: 'https://first.example/map', title: 'News' },
    { id: 'c', url: '', title: '' },
  ];
  const actions = [];
  const activeButtonRef = app.React.createRef();
  const { noticeObstacleReads } = app.use('components/ui/noticeObstacles');
  const strip = (props = {}) => app.React.createElement(GroupStrip, {
    group: { name: 'Travel', color: 'blue' }, tabs, activeId: 'a', activeButtonRef, icons: { 'first.example': 'file:///first.png' },
    onOpenGroup: () => actions.push('overview'),
    onNewTab: () => actions.push('add'),
    onSelect: (id) => actions.push('select:' + id),
    onClose: (id) => actions.push('close:' + id),
    ...props,
  });
  const button = (label) => app.find('Pressable', (p) => p.accessibilityLabel === label);
  const press = (label) => app.run(() => button(label).onPress({}));
  const style = (p) => Object.assign({}, ...p.style);
  await app.mount(strip());
  assert.match(app.text, /Travel.*first.example.*New tab/);
  const fades = () => app.all('View').filter((v) => v.testID === 'group-strip-fade');
  assert.equal(fades().length, 0);
  assert.equal(app.all('Image').length, 0);
  assert.equal(button('Close News'), undefined);
  await app.show(strip({ showIcons: true }));
  assert.equal(fades().length, 2);
  for (const edge of fades()) {
    assert.equal(edge.pointerEvents, 'none');
    assert.equal(edge.importantForAccessibility, 'no-hide-descendants');
  }
  assert.equal(app.find('ScrollView').contentContainerStyle.paddingHorizontal, 16);
  assert.deepEqual(app.all('Image').map((i) => i.source.uri), ['file:///first.png', 'file:///first.png']);
  assert.equal(app.all('Pressable').length, tabs.length + 2, 'one button per tab plus overview and add');
  assert.equal(app.all('View').filter((v) => v.testID === 'group-strip-close').length, 1);
  const count = app.find('Text', (t) => t.children === tabs.length);
  const { groupColors } = app.use('constants/theme');
  assert.equal([count.style].flat().at(-1).color, groupColors.blue.dark, 'readable count matches the group arrow');
  for (const p of app.all('Pressable')) {
    assert.ok(style(p).width >= 44 && style(p).height >= 44, p.accessibilityLabel);
  }
  const first = 'News, first.example, 1 of 3';
  const next = 'News, first.example, 2 of 3';
  const close = (label) => 'Close ' + label;
  const bar = app.find('View', (v) => v.testID === 'group-strip');
  bar.ref.current = { measureInWindow: (report) => report(0, 600, 320, 56) };
  const obstacles = [];
  for (const read of noticeObstacleReads()) read((edges) => obstacles.push(edges));
  assert.deepEqual(obstacles, [{ top: 600, bottom: 656 }], 'Undo must not cover the remaining group tabs');
  assert.equal(style(button(close(first))).width, 48);
  assert.equal(button(close(first)).accessibilityState.selected, true);
  assert.equal(button(next).accessibilityState.selected, false);
  await app.run(() => button(next).onFocus({}));
  assert.ok(style(button(next)).outlineOffset <= -2);
  assert.deepEqual(actions, [], 'focus does not select');
  await app.run(() => button(next).onBlur({}));
  await press('Travel group, 3 tabs. Show group');
  await press('New tab in Travel');
  await press(next);
  assert.deepEqual(actions, ['overview', 'add', 'select:b']);
  await app.show(strip({ showIcons: true, activeId: 'b' }));
  assert.equal(button(close(next)).accessibilityState.selected, true);
  assert.equal(button(close(first)), undefined);
  assert.equal(button(first).accessibilityState.selected, false);
  button(close(next)).ref('active');
  button(first).ref('inactive');
  assert.equal(activeButtonRef.current, 'active', 'close returns focus through the new active tab');
  await press(close(next));
  await press('New tab, 3 of 3');
  assert.deepEqual(actions.slice(3), ['close:b', 'select:c']);

  const scrolls = [];
  const scroll = app.find('ScrollView');
  assert.ok(scroll.horizontal && scroll.scrollsChildToFocus);
  const nativeScroll = { scrollTo: (p) => scrolls.push(p) };
  scroll.ref(nativeScroll);
  const layout = (x, width) => ({ nativeEvent: { layout: { x, width } } });
  const slot = () => app.find('Pressable', (p) => p.accessibilityState?.selected);
  slot().onLayout(layout(480, 48));
  assert.equal(scrolls.length, 0);
  scroll.onLayout(layout(0, 220));
  function visible(x, width) {
    const pos = scrolls.at(-1);
    assert.equal(pos.animated, false);
    assert.ok(pos.x >= 0 && pos.x + 16 <= x && pos.x + width - 16 >= x + 48);
  }
  visible(480, 220);
  await app.run(() => button(first).onFocus({}));
  scroll.onLayout(layout(0, 190));
  assert.equal(scrolls.length, 1, 'do not override Android scrolling to an inactive keyboard target');
  await app.run(() => button(first).onBlur({}));
  scroll.onLayout(layout(0, 124));
  visible(480, 124);
  const beforeScroll = actions.slice();
  scroll.onScroll({ nativeEvent: { contentOffset: { x: 150 } } });
  assert.deepEqual(actions, beforeScroll, 'scroll without activating a tab');
  button('New tab, 3 of 3').onLayout(layout(180, 48));
  const prior = scrolls.length;
  await app.show(strip({ showIcons: true, activeId: 'c' }));
  assert.equal(scrolls.length, prior, 'a visible selection must not shift its neighbors');
  slot().onLayout(layout(16, 48));
  visible(16, 124);
  await press('Close New tab, 3 of 3');
  assert.equal(actions.at(-1), 'close:c');
  await app.show(strip({ showIcons: true, tabs: tabs.map((t) => ({ ...t, private: true })) }));
  assert.equal(app.all('Image').length, 0, 'private group ignores cached site icons');
  scroll.ref(null);
  await app.show(strip());
  assert.equal(button('Close News'), undefined);
  const rtlTabs = Array.from({ length: 10 }, (_, i) => ({ ...tabs[0], id: String(i) }));
  const showRtl = (activeId) => app.show(strip({ showIcons: true, tabs: rtlTabs, activeId }));
  await showRtl('0');
  const rtl = app.find('ScrollView');
  scrolls.length = 0;
  rtl.ref(nativeScroll);
  rtl.onLayout(layout(0, 224));
  assert.equal(scrolls.length, 0, 'a new strip must not use coordinates from the last scroll view');
  // Physical X values of first, middle and last icons in a right-to-left row.
  slot().onLayout(layout(448, 48));
  visible(448, 224);
  await showRtl('4');
  slot().onLayout(layout(256, 48));
  visible(256, 224);
  await showRtl('9');
  slot().onLayout(layout(16, 48));
  visible(16, 224);
  for (const reverse of [false, true]) {
    app.primitive('I18nManager').isRTL = reverse;
    const row = rtlTabs;
    const ordinal = (i, n) => reverse ? n - i : i + 1;
    const show = (list, index) => app.show(strip({ showIcons: true, tabs: reverse ? [...list].reverse() : list, activeId: list[index].id }));
    await show(row, 3);
    const tile = (index) => app.find('Pressable', (p) => p.accessibilityLabel?.endsWith(', ' + ordinal(index, 10) + ' of 10'));
    const place = (list) => list.forEach((_, i) =>
      app.find('Pressable', (p) => p.accessibilityLabel?.endsWith(', ' + ordinal(i, list.length) + ' of ' + list.length))
        .onLayout(layout(16 + i * 48, 48)));
    place(row);
    rtl.onScroll({ nativeEvent: { contentOffset: { x: 0 } } });
    scrolls.length = 0;
    const remaining = row.filter((_, i) => i !== 3);
    await show(remaining, 3);
    place(remaining);
    assert.equal(scrolls.length, 0, 'closing a tab must not reveal the successor at its old position');
    await show(remaining, 7);
    visible(352, 224);
    assert.equal(scrolls.at(-1).x, 192, 'the current tab and close badge must clear the fade');

    await show(row, 0);
    place(row);
    await app.run(() => tile(1).onFocus({}));
    scrolls.length = 0;
    await show(row, 7);
    assert.equal(scrolls.length, 0);
    await app.run(() => tile(1).onBlur({}));
    visible(352, 224);
    assert.equal(scrolls.at(-1).x, 192, 'the current tab and close badge must clear the fade');
    const touch = { nativeEvent: { identifier: 1 } };
    const before = actions.length;
    await app.run(() => tile(1).onTouchStart?.(touch));
    await app.run(() => tile(1).onPressIn(touch));
    await app.run(() => tile(1).onPressOut(touch));
    await show(row, 1);
    // The same finger moves back inside. Pressability fires onPressIn again.
    await app.run(() => tile(1).onPressIn(touch));
    await app.run(() => tile(1).onPress(touch));
    assert.equal(actions.length, before, 'an inactive touch cannot turn into Close during the press');
    await app.run(() => tile(1).onTouchStart(touch));
    await app.run(() => tile(1).onPressIn(touch));
    await app.run(() => tile(1).onPress(touch));
    assert.equal(actions.at(-1), 'close:' + row[1].id);
  }
  await app.show(strip({ showIcons: true, onClose: undefined }));
  assert.equal(button(first).accessibilityState.selected, true);
  assert.equal(app.all('View').some((v) => v.testID === 'group-strip-close'), false);
  const beforeDisabled = actions.slice();
  await press(first);
  await app.show(strip());
  await press('News, first.example');
  assert.deepEqual(actions, beforeDisabled, 'no close action for default chips or an absent handler');
  await app.show(strip());
  app.primitive('I18nManager').isRTL = true;
  const restored = Array.from({ length: 12 }, (_, i) => ({ ...tabs[0], id: String(i) }));
  // Android anchors an RTL ScrollView at the right and moves it again as its
  // child grows. Keep both native views LTR and mirror only the icon layout.
  const flat = (value) => Object.assign({}, ...[value].flat(Infinity));
  for (const count of [12, 13]) {
    const row = Array.from({ length: count }, (_, i) => ({ ...tabs[0], id: String(i) }));
    for (const slotFirst of [false, true]) {
      await app.show(strip());
      await app.show(strip({ showIcons: true, tabs: row, activeId: String(count - 1) }));
      const frame = app.find('ScrollView');
      assert.equal(flat(frame.style).direction, 'ltr');
      const content = flat(frame.contentContainerStyle);
      assert.equal(content.direction, 'ltr');
      assert.equal(content.flexDirection, 'row-reverse');
      assert.equal(content.flexGrow, 1, 'short rows start at the right edge');
      assert.equal(flat(slot().style).direction, 'rtl', 'close badge keeps its logical end');
      const labels = app.all('Pressable').map((p) => p.accessibilityLabel).filter((s) => s.includes(' of '));
      assert.deepEqual(labels.map((s) => Number(s.match(/(\d+) of /)[1])), row.map((_, i) => i + 1));
      scrolls.length = 0;
      frame.ref(nativeScroll);
      if (slotFirst) slot().onLayout(layout(16, 48));
      frame.onLayout(layout(0, 224));
      if (!slotFirst) slot().onLayout(layout(16, 48));
      assert.equal(scrolls.length, 0, 'last RTL tab starts visible without a command');
      const inactive = app.find('Pressable', (p) => p.accessibilityLabel?.endsWith(', 2 of ' + count));
      await app.run(() => inactive.onFocus({}));
      slot().onLayout(layout(16, 48));
      frame.onScroll({ nativeEvent: { contentOffset: { x: 112 } } });
      assert.equal(scrolls.length, 0, 'leave keyboard focus alone');
      await app.run(() => inactive.onBlur({}));
      assert.deepEqual(scrolls, [{ x: 0, animated: false }]);
      await app.show(strip({ showIcons: true, tabs: row, activeId: '0' }));
      slot().onLayout(layout(16 + (count - 1) * 48, 48));
      assert.equal(scrolls.at(-1).x, count * 48 + 32 - 224, 'first RTL tab clears the right fade');
    }
  }
  const frames = new Map();
  let nextFrame = 0;
  global.requestAnimationFrame = (fn) => { frames.set(++nextFrame, fn); return nextFrame; };
  global.cancelAnimationFrame = (id) => frames.delete(id);
  function flushFrame() {
    const pending = [...frames.values()];
    frames.clear();
    for (const fn of pending) fn(0);
  }
  // A 1002 px viewport at 135 px per tile. Android can still see nine tiles
  // when JS receives the tenth layout, so it caps commands at the old end.
  app.primitive('I18nManager').isRTL = false;
  for (const race of ['append', 'drag', 'focus', 'select', 'detach', 'early', 'blur']) {
    await app.show(strip());
    const show = (n, i = n - 1) => app.show(strip({ showIcons: true, tabs: restored.slice(0, n), activeId: String(i) }));
    await show(9);
    const frame = app.find('ScrollView');
    const scale = 135 / 48;
    let limit = 303;
    let position = limit;
    frame.ref({ scrollTo: ({ x }) => { position = Math.min(limit, Math.round(x * scale)); } });
    frame.onLayout(layout(0, 1002 / scale));
    const report = () => frame.onScroll({ nativeEvent: { contentOffset: { x: position / scale } } });
    report();
    await show(10);
    const drag = () => {
      app.find('ScrollView').onScrollBeginDrag?.({});
      position = 156;
      report();
    };
    if (race === 'early') drag();
    slot().onLayout(layout(1260 / scale, 48));
    if (race === 'append') {
      app.find('ScrollView').onLayout(layout(0, 996 / scale));
      app.find('ScrollView').onLayout(layout(0, 1002 / scale));
    }
    limit = 438;
    const other = app.find('Pressable', (p) => p.accessibilityState?.selected === false && p.onFocus);
    if (race === 'drag') drag();
    if (race === 'focus' || race === 'blur') await app.run(() => other.onFocus({}));
    if (race === 'select') await show(10, 0);
    if (race === 'detach') frame.ref(null);
    flushFrame();
    if (race === 'blur') {
      drag();
      await app.run(() => other.onBlur({}));
      flushFrame();
    }
    const dragged = ['early', 'drag', 'blur'].includes(race);
    assert.equal(position, race === 'append' ? 438 : dragged ? 156 : 303, race);
    if (race === 'append' || race === 'drag') {
      if (race === 'append') {
        app.find('ScrollView').onScrollBeginDrag?.({});
        report();
      }
      app.find('ScrollView').onScrollEndDrag?.({});
      limit = 540;
      app.find('ScrollView').onLayout(layout(0, 900 / scale));
      flushFrame();
      assert.equal(position, dragged ? 156 : 540, 'resize preserves a manual offset or keeps a visible tab clear');
    }
    if (dragged) {
      await show(10, 0);
      slot().onLayout(layout(16, 48));
      flushFrame();
      assert.equal(position, 0, 'new selection overrides a prior drag');
    }
    if (race === 'focus') {
      await app.run(() => other.onBlur({}));
      flushFrame();
      assert.equal(position, 438, 'reveal after keyboard focus leaves');
    }
  }
  const { openTab, groupTabs } = app.use('utils/browser/tabs');
  const travel = { id: 'travel', name: 'Travel', color: 'blue', private: false };
  for (const isRTL of [false, true]) {
    for (const events of ['scn', 'csn', 'nsc', 'ncs', 'snc', 'cns']) {
      app.primitive('I18nManager').isRTL = isRTL;
      await app.show(strip());
      let state = { tabs: restored.map((t) => ({ ...t, group: travel.id })), activeId: '11', groups: [travel] };
      const showGroup = () => app.show(strip({
        group: travel, showIcons: true, tabs: groupTabs(state, travel.id), activeId: state.activeId,
        onNewTab: () => {
          actions.push('add');
          const opened = openTab(state, { group: travel.id }, { now: 1, newId: () => '12' });
          assert.equal(opened.result, 'ok');
          state = opened.state;
        },
      }));
      await showGroup();
      const frame = app.find('ScrollView');
      let physicalOffset = isRTL && flat(frame.style).direction !== 'ltr' ? 384 : 0;
      const moves = [];
      let maximum = 384;
      frame.ref({ scrollTo: ({ x }) => { moves.push(x); physicalOffset = Math.min(x, maximum); } });
      frame.onLayout(layout(0, 224));
      frame.onContentSizeChange?.(608, 48);
      slot().onLayout(layout(isRTL ? 16 : 544, 48));
      flushFrame();
      assert.equal(physicalOffset, isRTL ? 0 : 384);
      frame.onScroll({ nativeEvent: { contentOffset: { x: physicalOffset } } });
      const before = actions.length;
      await press('New tab in Travel');
      assert.deepEqual(actions.slice(before), ['add']);
      assert.equal(groupTabs(state, travel.id).length, 13);
      assert.equal(state.activeId, '12');
      await showGroup();
      const resized = app.find('ScrollView');
      moves.length = 0;
      const report = (x) => resized.onScroll({ nativeEvent: { contentOffset: { x }, contentSize: { width: 656 } } });
      // A command sent from a JS layout callback may run before Android shifts the row.
      for (const event of events) {
        if (event === 'n') maximum = 432;
        if (event === 'n' && isRTL && flat(resized.contentContainerStyle).direction !== 'ltr') {
          physicalOffset += 48;
          report(physicalOffset);
        }
        if (event === 's') slot().onLayout(layout(isRTL ? 16 : 592, 48));
        if (event === 'c') resized.onContentSizeChange?.(656, 48);
      }
      flushFrame();
      assert.equal(physicalOffset, isRTL ? 0 : 432, 'active tab clears the fades after append ' + events);
      assert.deepEqual(moves, isRTL ? [] : [physicalOffset], 'only reveal an offscreen tab ' + events);
      report(physicalOffset);
      report(112);
      resized.onContentSizeChange?.(656, 48);
      assert.equal(moves.length, isRTL ? 0 : 1, 'a later manual scroll stays put');
      assert.deepEqual(actions.slice(before), ['add'], 'scroll and layout never invoke selection or close');
    }
  }
  await app.unmount();
  console.log('Group strip defaults, icon navigation, close, keyboard focus, measured scroll and private fallback passed');
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
