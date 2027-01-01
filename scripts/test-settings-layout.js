#!/usr/bin/env node
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createApp } = require('./lib/render-screen');

async function settingsLayout(fontScale, width, expected) {
  const app = createApp({ fontScale });
  const labels = ['Off', '1 min', '5 min', '15 min', '30 min', '1 h'];
  const onChange = [];
  const slider = app.React.createElement(app.use('components/ui/StepSlider').StepSlider, {
    steps: labels.length, stopLabels: labels, index: 3, label: 'Retry',
    valueText: i => labels[i], onChange: i => onChange.push(i),
  });
  const header = app.React.createElement(app.use('components/ui/SectionHeader').SectionHeader, {
    title: 'A long section heading in settings', actionLabel: 'Restore defaults', onAction() {},
  });
  try {
    await app.mount(app.React.createElement(app.React.Fragment, null, slider, header));
    const root = app.find('View', p => !!p.onLayout);
    await app.run(() => root.onLayout({ nativeEvent: { layout: { width } } }));
    assert.equal(app.text.includes('15 min'), expected, 'hide crowded labels, keep roomy ones');
    const control = app.find('View', p => p.accessibilityRole === 'adjustable');
    assert.equal(control.accessibilityValue.text, '15 min');
    await app.run(() => control.onAccessibilityAction({nativeEvent: {actionName: 'increment'}}));
    assert.deepEqual(onChange, [4]);
    assert.equal(app.find('Text', p => p.accessibilityRole === 'header').numberOfLines, undefined);
    assert.ok(app.text.includes('Restore defaults'));
  } finally {
    await app.unmount();
  }
}

async function lists() {
  const url = 'https://one.example/list?key=notforshow';
  const other = 'https://one.example/other';
  let prefs = { filterLists: ['first', 'keep'], customLists: [url, other] };
  const app = createApp({ extraSlots: ['actions'], stubs: {
    '../../utils/prefs/browser': { useBrowserPrefs: () => [prefs, update => { prefs = update(prefs); }] },
    '../../utils/filters': {
      FILTER_LISTS: [], customListId: address => address === url ? 'first' : 'keep', useFilterStatus: () => null, useUboLists: () => [],
    },
  } });
  try {
    await app.mount(app.React.createElement(app.use('app/settings/browser-blocklists').default));
    const request = () => app.find('IconButton', p => p.accessibilityLabel === 'Remove one.example (1)').onPress();
    const pending = () => app.find('Dialog', p => p.visible);
    await app.run(request);
    assert.deepEqual(prefs.customLists, [url, other]);
    assert.ok(app.find('IconButton', p => p.accessibilityLabel === 'Remove one.example (2)'));
    assert.ok(app.find('Text', p => p.children === 'one.example (1)'));
    assert.doesNotMatch(app.text, /notforshow/);
    await app.run(() => pending().onClose());
    assert.deepEqual(prefs.filterLists, ['first', 'keep']);
    await app.run(request);
    await app.run(() => app.find('Button', p => p.variant === 'dangerFilled').onPress());
    assert.deepEqual(prefs, { customLists: [other], filterLists: ['keep'] });
  } finally {
    await app.unmount();
  }
}

async function homepage() {
  let prefs = { homepage: '', showFrequentSites: true, showBookmarksOnStart: true };
  const app = createApp({ stubs: {
    '../../utils/prefs/browser': { useBrowserPrefs: () => [prefs, patch => { prefs = { ...prefs, ...patch }; }] },
  } });
  try {
    await app.mount(app.React.createElement(app.use('app/settings/browser-start').default));
    const row = () => app.find('ListRow', p => p.title === 'Homepage');
    const field = () => app.find('TextField', p => p.label === 'Website address');
    const save = () => app.find('Button', p => p.label === 'Save');
    assert.equal(row().subtitle, 'Maglev start page');
    await app.run(() => row().onPress());
    await app.run(() => field().onChangeText('javascript:alert(1)'));
    assert.equal(save().disabled, true);
    await app.run(() => field().onChangeText('example.org/help?a=private'));
    assert.equal(prefs.homepage, '');
    await app.run(() => save().onPress());
    assert.equal(prefs.homepage, 'https://example.org/help?a=private');
    assert.equal(row().subtitle, 'example.org');
    await app.run(() => row().onPress());
    await app.run(() => field().onChangeText('different.example'));
    await app.run(() => app.find('Sheet', p => p.visible).onClose());
    assert.equal(row().subtitle, 'example.org');
    await app.run(() => row().onPress());
    assert.equal(field().value, prefs.homepage);
    await app.run(() => app.find('Button', p => p.label === 'Use start page').onPress());
    assert.equal(prefs.homepage, '');
    assert.equal(prefs.showBookmarksOnStart, true);
  } finally {
    await app.unmount();
  }
}

(async () => {
  await settingsLayout(2, 256, false);
  await settingsLayout(1, 240, false);
  await settingsLayout(1, 330, true);
  await lists();
  await homepage();
  const dialog = readFileSync('components/ui/Dialog.tsx', 'utf8');
  assert.match(dialog, /focusTitle\(100, true\)/);
  assert.match(dialog, /\[title, phaseKey, visible, focusTitle\]/);
  const mode = readFileSync('components/browser/PrivateModeDialog.tsx', 'utf8');
  assert.match(mode, /haptic\('warn'\)/);
  assert.match(mode, /<LoadingDots/);
  assert.match(mode, /<Banner tone="danger"/);
  console.log('Settings reflow, confirmation and dialog checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
