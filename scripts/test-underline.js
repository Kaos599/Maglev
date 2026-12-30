#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

async function run() {
  const app = createApp({ fontScale: 2, sheets: ['PressableScale'] });
  const { SegmentedControl } = app.use('components/ui/SegmentedControl');
  const pressableRef = app.React.createRef();
  const options = [
    { value: 'on', label: 'On', count: 0, pressableRef },
    { value: 'off', label: 'Disabled sources', count: 12 },
    { value: 'risky', label: 'Risky', accessibilityLabel: 'Requires confirmation' },
  ];
  const changes = [];
  const draw = (value, variant = 'underline') => app.React.createElement(SegmentedControl, {
    variant, options, value, onChange: next => changes.push(next), accessibilityLabel: 'Sources',
  });
  await app.mount(draw('on'));
  const bar = app.find('ScrollView', p => p.accessibilityRole === 'tablist');
  assert(bar?.horizontal, 'Underlined sections scroll horizontally');
  assert.equal(bar.accessibilityLabel, 'Sources');
  const tabs = () => app.all('PressableScale').filter(p => p.accessibilityRole === 'tab');
  const [first, middle, last] = tabs();
  assert.equal(first.pressableRef, pressableRef);
  assert.deepEqual(tabs().map(p => p.accessibilityLabel), ['On, 0', 'Disabled sources, 12', 'Requires confirmation']);
  assert.deepEqual(tabs().map(p => p.accessibilityState.selected), [true, false, false]);
  first.onPress();
  last.onPress();
  assert.deepEqual(changes, ['risky']);
  const layout = (x, width) => ({ nativeEvent: { layout: { x, width } } });
  const offsets = [];
  bar.ref.current = { scrollTo: ({ x }) => offsets.push(x) };
  // Physical positions for a mirrored row. The first value starts at the right.
  first.onLayout(layout(290, 110));
  middle.onLayout(layout(110, 180));
  last.onLayout(layout(0, 110));
  bar.onLayout(layout(0, 200));
  bar.onContentSizeChange(400, 44);
  assert.equal(offsets.at(-1), 200);
  await app.show(draw('risky'));
  assert.equal(offsets.at(-1), 0);
  assert.equal(tabs()[2].accessibilityState.selected, true);
  await app.show(draw('off'));
  assert.equal(offsets.at(-1), 100);
  app.find('ScrollView').onLayout(layout(0, 240));
  assert.equal(offsets.at(-1), 80);
  // At an extreme font scale a label can be wider than the viewport. Keep its beginning readable.
  app.find('ScrollView').onLayout(layout(0, 150));
  assert.equal(offsets.at(-1), 110);
  await app.show(draw('on', null));
  assert(app.find('View', p => p.accessibilityRole === 'radiogroup'));
  assert.equal(tabs().length, 0);
  await app.unmount();
  console.log('Underline navigation preserves selection, focus targets, counts and mirrored scroll positions.');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
