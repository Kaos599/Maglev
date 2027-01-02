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

checkReminderRecovery().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
