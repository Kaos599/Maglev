const assert = require('node:assert/strict');
const { createModeChange } = require('../utils/browser/modeChange.ts');

(async () => {
  let retries = 0, mode = false, ready = false, wipes = 0, pending = false;
  const events = [];
  const change = createModeChange({
    checkWipe: async () => {},
    current: () => mode,
    ready: async retry => { if (retry) retries++; return ready; },
    cleanup: async () => { wipes++; if (pending) throw Error('failed cleanup'); },
    apply: value => { mode = value; },
    delay: async () => {},
  });
  change.subscribe(() => events.push(change.snapshot()));
  change.ask(false);
  assert.equal(change.snapshot(), 'open');
  change.ask(true);
  assert.equal(change.snapshot(), 'ask');
  change.cancel();
  assert.equal(mode, false);
  assert.equal(change.snapshot(), 'open');
  change.ask(true);
  await Promise.all([change.confirm(), change.confirm()]);
  assert.equal(mode, true);
  assert.equal(wipes, 0);
  change.ask(false);
  await change.confirm();
  assert.equal(mode, true);
  assert.equal(change.snapshot(), 'failed');
  change.cancel();
  assert.equal(change.snapshot(), 'failed');
  ready = true;
  pending = true;
  await change.confirm();
  assert.equal(mode, true);
  assert.equal(change.snapshot(), 'failed');
  pending = false;
  await change.confirm();
  assert.equal(mode, false);
  assert.equal(wipes, 2);
  assert.equal(retries, 2);
  assert.deepEqual(events.slice(-3), ['reset', 'ready', 'open']);
  let finishLoad;
  const restored = new Promise(resolve => { finishLoad = resolve; });
  const cold = createModeChange({
    current: () => false,
    ready: async () => true,
    checkWipe: () => restored,
    cleanup: async () => {},
    apply: value => { mode = value; },
    delay: async () => {},
  });
  cold.ask(true);
  const start = cold.confirm();
  assert.equal(mode, false);
  assert.equal(cold.snapshot(), 'reset');
  finishLoad();
  await start;
  assert.equal(mode, true);
  const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', name), 'utf8');
  const screen = read('app/browser.tsx');
  assert.equal(screen.split('<PrivateModeDialog />').length - 1, 1, 'one dialog stays mounted across resets');
  assert.match(screen, /if \(!ready \|\| !acceptHandoff\) return;[^]*handled.current = key/);
  assert.equal(screen.match(/open: acceptHandoff \? params.open : undefined/g)?.length, 2);
  assert.match(read('components/browser/useTabs.ts'), /prepareTabSwitch[^]*?await tabStore.ensureRestored\(\);\s*await tabStore.checkWipe/);
  console.log('Private selector passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
