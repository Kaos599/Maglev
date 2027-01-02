#!/usr/bin/env node
/**
 * Onboarding layout contract.
 *
 * StepLayout centres its main column (alignItems: 'center'). A child that only asks to stretch
 * (alignSelf: 'stretch', like the mobile-data options or the folder row) sits inside an animated
 * Chunk wrapper; if that wrapper has no width of its own it shrinks to its content, the rows inside
 * collapse to a sliver and wrap one letter per line, and the step renders blank (found on a device,
 * 0.12, step 5 "Download on mobile data?").
 *
 * Checks: Chunk forwards a style to its Animated.View, and the `extra` Chunk is stretched to the
 * column's full width.
 */
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');

const file = path.join(__dirname, '..', 'components', 'onboarding', 'StepLayout.tsx');
const src = fs.readFileSync(file, 'utf8');
let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}

const chunkFn = src.match(/function Chunk\(([^)]*)\)[\s\S]*?\n}\n/);
check('Chunk is defined', !!chunkFn);
check('Chunk accepts a style prop', !!chunkFn && /\bstyle\b/.test(chunkFn[1]));
check(
  'Chunk passes that style to its Animated.View',
  !!chunkFn && /<Animated\.View[\s\S]*?style=\{\[[^\]]*\bstyle\b/.test(chunkFn[0]),
);

const extraChunk = src.match(/\{extra \? <Chunk([^>]*)>\{extra\}<\/Chunk> : null\}/);
check('the extra slot is wrapped in a Chunk', !!extraChunk);
const extraStyle = extraChunk && extraChunk[1].match(/style=\{(?:styles\.)?(\w+)\}/);
const stretchKey = extraStyle && extraStyle[1];
check('the extra Chunk gets a style', !!stretchKey);
const stretchRule = stretchKey && new RegExp(`\\b${stretchKey}:\\s*\\{[^}]*alignSelf:\\s*'stretch'`).test(src);
check("that style stretches it to the column width (alignSelf: 'stretch')", !!stretchRule);

check(
  'the buttons are pinned under the scrolling text, and end it only in a low window',
  /\{pinned \? null : buttons\}\s*<\/ScrollView>\s*\{pinned \? buttons : null\}/.test(src) && /height >= MIN_PINNED_HEIGHT/.test(src),
);
check(
  'StepLayout unpins the footer when useNarrowText() is true',
  /useNarrowText\(\)/.test(src) && /height >= MIN_PINNED_HEIGHT && !narrow/.test(src),
);
check(
  'StepLayout separates content and unpinned actions with spacing.xl and narrows gutters to spacing.lg',
  /wrap:\s*\{[^}]*gap:\s*spacing\.xl/.test(src) &&
    /wrapNarrow:\s*\{[^}]*paddingHorizontal:\s*spacing\.lg/.test(src) &&
    /contentContainerStyle=\{\[styles\.wrap,\s*narrow && styles\.wrapNarrow\]\}/.test(src),
);

const onboardingSrc = fs.readFileSync(path.join(__dirname, '..', 'app', 'onboarding.tsx'), 'utf8');
check(
  'folderText wraps instead of truncating to a single line',
  /<Text style=\{styles\.folderText\}>/.test(onboardingSrc) && !/<Text style=\{styles\.folderText\}[^>]*numberOfLines/.test(onboardingSrc),
);
check(
  'folderRow keeps vertical padding and a 48 dp minimum height for wrapped paths',
  /folderRow:\s*\{[^}]*minHeight:\s*48[^}]*paddingVertical:\s*spacing\.md/.test(onboardingSrc),
);

if (failed) {
  console.error(`\n${failed} onboarding layout check(s) failed`);
  process.exit(1);
}
console.log('\nOnboarding layout: all checks pass');

async function checkReminderRecovery() {
  const { createApp } = require('./lib/render-screen');
  const sourceCopy = require('../constants/copy.ts');
  const { commonCopy } = require('../constants/commonCopy.ts');
  const { localise } = require('../utils/i18n/defineCopy.ts');
  const text = 'Vuelve a intentarlo.';
  const remindersCopy = localise('reminders', sourceCopy.remindersCopy, {
    'reminders.unavailable': text,
    'reminders.failed': text,
  }, [], 'es');
  const labels = commonCopy.onboarding;

  // Use the actual screen and providers so each test can press the recovery buttons and check persisted settings.
  for (const problem of ['load', 'save']) {
    const writes = [];
    const app = createApp({
      sheets: ['StepLayout', 'BrandMark', 'ProgressSquares'],
      extraSlots: ['extra', 'actions'],
      stubs: {
        'constants/copy': { ...sourceCopy, remindersCopy },
        'components/onboarding/StepSlide': { StepSlide: ({ children }) => children },
      },
      engine: {
        async newsState() {
          if (problem === 'load') throw new Error('Read failed');
          return { enabled: true, locked: false };
        },
        async setNewsEnabled(enabled) {
          writes.push(enabled);
          if (writes.length === 1) throw new Error('Write failed');
          return { enabled, locked: false };
        },
      },
    });
    const { settingsStore } = app.use('modules/maglev-engine/src/MaglevSettingsStore');
    const Screen = app.use('app/onboarding').default;
    const button = (label) => app.find('Button', (props) => props.label === label);
    const press = async (label) => {
      const control = button(label);
      assert.ok(control && !control.disabled, label + ' can be pressed');
      await app.run(control.onPress);
    };
    const reminderToggle = () => app.find('Toggle', (props) => props.accessibilityLabel === remindersCopy.choose);
    try {
      await app.mount(app.React.createElement(Screen));
      for (const label of [labels.getStarted, labels.notNow, labels.skip, labels.skip, labels.continue]) {
        await press(label);
      }
      if (problem === 'load') {
        assert.ok(app.text.includes(text), 'the load error is shown');
        assert.equal(reminderToggle().disabled, true, 'an unread choice cannot be edited');
        assert.equal(button(labels.retry), undefined, 'a read failure does not offer a save retry');
        await press(labels.finishSetup);
        assert.deepEqual(writes, [], 'finishing setup after a read failure does not write the reminder choice');
      } else {
        await app.run(() => reminderToggle().onValueChange(false));
        await press(labels.finishSetup);
        assert.ok(app.text.includes(text), 'the save error is shown');
        assert.equal(settingsStore.getSettings().onboarded, false, 'a save failure stays on the reminder step');
        assert.equal(reminderToggle().disabled, false, 'the user can still edit the choice after a save failure');
        assert.ok(button(labels.continueWithoutSaving), 'the user can finish without retrying');
        await press(labels.retry);
        assert.deepEqual(writes, [false, false], 'retry saves the choice that originally failed');
      }
      assert.equal(settingsStore.getSettings().onboarded, true, 'finish saves the onboarding settings');
      console.log('PASS reminder ' + problem + ' recovery with identical translated messages');
    } finally {
      await app.unmount();
    }
  }
}

async function checkNarrowLayoutAndFolderWrap() {
  const { createApp } = require('./lib/render-screen');
  const { spacing } = require('../constants/theme.ts');
  const { commonCopy } = require('../constants/commonCopy.ts');
  const labels = commonCopy.onboarding;

  const flatten = (style) => Object.assign({}, ...[style].flat(9).filter(Boolean));

  for (const fontScale of [1, 2]) {
    const app = createApp({
      fontScale,
      sheets: ['BrandMark', 'ProgressSquares'],
      stubs: {
        'components/onboarding/StepSlide': { StepSlide: ({ children }) => children },
      },
    });
    const Screen = app.use('app/onboarding').default;
    const press = async (label) => {
      const control = app.find('Button', (props) => props.label === label);
      assert.ok(control && !control.disabled, label + ' can be pressed');
      await app.run(control.onPress);
    };
    try {
      await app.mount(app.React.createElement(Screen));
      // Navigate to the folder step: welcome -> notifications -> folder
      for (const label of [labels.getStarted, labels.notNow]) {
        await press(label);
      }

      const scroll = app.find('ScrollView');
      assert.ok(scroll, 'StepLayout renders a ScrollView');
      const wrapStyle = flatten(scroll.contentContainerStyle);
      const scrollChildren = app.React.Children.toArray(scroll.children);
      if (fontScale === 2) {
        assert.equal(scrollChildren.length, 2, 'at 200% font scale, actions are rendered inside ScrollView (unpinned)');
        assert.equal(wrapStyle.gap, spacing.xl, 'unpinned ScrollView separates content and actions by spacing.xl');
        assert.equal(wrapStyle.paddingHorizontal, spacing.lg, 'narrow text uses spacing.lg horizontal gutters');
      } else {
        assert.equal(scrollChildren.length, 1, 'at 100% font scale, actions stay pinned outside ScrollView');
        assert.equal(wrapStyle.paddingHorizontal, spacing.xxl, 'standard text keeps spacing.xxl horizontal gutters');
      }

      const folderText = app.find('Text', (props) => props.children === 'Download/Maglev');
      assert.ok(folderText, 'folder step displays Download/Maglev');
      assert.equal(folderText.numberOfLines, undefined, 'folderText does not clamp to 1 line');
      assert.equal(folderText.ellipsizeMode, undefined, 'folderText does not ellipsize');

      console.log(`PASS runtime onboarding layout & folder wrapping (fontScale=${fontScale})`);
    } finally {
      await app.unmount();
    }
  }
}

Promise.resolve()
  .then(checkReminderRecovery)
  .then(checkNarrowLayoutAndFolderWrap)
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
