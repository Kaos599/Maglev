#!/usr/bin/env node
/** Slider stops, exact values and the inline Custom control. Needs Node 22.18+. */
const path = require('path');
const { createApp } = require('./lib/render-screen');
const { pathToFileURL } = require('url');
let failed = 0;
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
};
(async () => {
  const { nearestStop } = await import(pathToFileURL(path.join(__dirname, '..', 'utils/sliderStops.ts')).href);
  const stops = [0, 10, 20, 40, Infinity];
  check('exact stop', nearestStop(stops, 20) === 2);
  check('between stops goes to the nearer', nearestStop(stops, 42) === 3 && nearestStop(stops, 12) === 1);
  check('unlimited value finds the No limit stop', nearestStop(stops, Infinity) === 4);
  check('finite value never lands on the Infinity stop', nearestStop(stops, 1e9) === 3);
  check('past the last finite stop with no unlimited stop', nearestStop([1, 2, 3], 99) === 2);
  check('below the first stop', nearestStop([5, 10], 1) === 0);
  const app = createApp();
  const { SliderSetting } = app.use('components/settings/SliderSetting');
  const { retryWaitText } = app.use('components/settings/RetrySection');
  const label = 'Retry failed downloads';
  const props = {
    label, stops: [0, 1, 5, 15, 30, 60], value: 15, format: retryWaitText, customLabel: 'Custom',
    onChange: () => {}, typing: { title: label, toText: String, parse: Number, error: 'Invalid' },
  };
  const button = () => app.find('PressableScale', p => p.accessibilityLabel === 'Custom retry failed downloads');
  try {
    await app.mount(app.React.createElement(SliderSetting, props));
    const inline = button().children;
    check('the value button has its own full touch target', button().style.minHeight >= 44 && button().style.minWidth >= 44);
    check('the value and Custom share a single inline text layout', inline.type === app.primitive('Text') &&
      inline.props.numberOfLines == null && inline.props.children[0] === '15 min' &&
      inline.props.children[2].props.children === 'Custom' && button().accessibilityValue.text === '15 min');
    await app.run(() => button().onPress());
    check('the entire value opens the retry editor', !!app.find('Sheet', p => p.title === label && p.visible));
    let opened = false;
    await app.show(app.React.createElement(SliderSetting, { ...props, typing: undefined, value: 1439, onCustom: () => { opened = true; } }));
    await app.run(() => button().onPress());
    check('long custom values stay exact and the owner can handle the tap', opened && button().accessibilityValue.text === '1439 min' && app.text.includes('1439 min'));
  } finally {
    await app.unmount();
  }
  process.exit(failed ? 1 : 0);
})();
