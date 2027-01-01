const assert = require('node:assert/strict');
const { createModeChange } = require('../utils/browser/modeChange.ts');

(async () => {
  let retries = 0, mode = false, ready = false, wipes = 0, pending = false;
  const events = [];
  let warnings = 0;
  const change = createModeChange({
    warnBeforeEnd: () => { warnings++; },
    checkWipe: async () => {},
    current: () => mode,
    ready: async retry => { if (retry) retries++; return ready; },
    cleanup: async () => { wipes++; if (pending) throw Error('failed cleanup'); },
    apply: value => { mode = value; },
    delay: async () => {},
  });
  change.subscribe(() => events.push(change.snapshot()));
  assert.equal(change.snapshot(), 'restore');
  let release;
  const startup = new Promise(resolve => { release = resolve; });
  let coldCalls = 0;
  const interrupted = createModeChange({
    current: () => true,
    ready: async retry => { coldCalls++; assert.ok(retry); return startup; },
    cleanup: async () => { throw Error('unfinished'); },
    checkWipe: async () => {},
    apply: () => assert.fail('recovery must never change the mode'),
    delay: async () => {},
  });
  const recovery = interrupted.restore();
  void interrupted.restore();
  assert.equal(interrupted.snapshot(), 'recovering');
  release(true);
  await recovery;
  assert.equal(interrupted.snapshot(), 'blocked');
  assert.equal(coldCalls, 1);
  interrupted.ask(false);
  interrupted.cancel();
  assert.equal(interrupted.snapshot(), 'blocked');
  const originalTimer = global.setTimeout;
  let timeout, late;
  const stuck = createModeChange({
    current: () => false,
    ready: () => new Promise(resolve => { late = resolve; }),
    cleanup: async () => assert.fail('a timed-out read must never trigger cleanup'),
    checkWipe: async () => {},
    apply: () => assert.fail('a timed-out read must never switch tabs'),
    delay: async () => {},
  });
  try {
    global.setTimeout = fn => { timeout = fn; return 1; };
    const hung = stuck.restore();
    assert.equal(typeof timeout, 'function');
    timeout();
    await hung;
    assert.equal(stuck.snapshot(), 'blocked');
    late(true);
    await Promise.resolve();
    assert.equal(stuck.snapshot(), 'blocked');
  } finally {
    global.setTimeout = originalTimer;
  }
  await change.restore();
  assert.equal(change.snapshot(), 'blocked');
  ready = true;
  await change.restore();
  assert.equal(change.snapshot(), 'open');
  assert.equal(retries, 2);
  assert.equal(wipes, 1);
  retries = wipes = 0;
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
  ready = false;
  assert.equal(warnings, 0);
  change.ask(false);
  change.ask(false);
  assert.equal(warnings, 1, 'warn only when opening a real exit confirmation');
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
  const cancelledLink = change.askForPrivateLink();
  assert.equal(change.snapshot(), 'ask');
  assert.equal(await change.askForPrivateLink(), false, 'ignore another press while switching');
  change.cancel();
  assert.equal(await cancelledLink, false);
  const confirmedLink = change.askForPrivateLink();
  await change.confirm();
  assert.equal(await confirmedLink, true);
  assert.equal(await change.askForPrivateLink(), true, 'reuse the accepted private session even without separate profiles');
  assert.match(require('node:fs').readFileSync('app/browser.tsx', 'utf8'), /if \(!wasPrivate\) \{\s*const isolation = await maglevEngine\.browserPrivateIsolation\(\)[^]*?!isolation\.profiles \|\| !isolation\.ready/);
  assert.equal(mode, true);
  assert.equal(change.snapshot(), 'open');
  change.ask(false);
  await change.confirm();
  let fail = true;
  const denied = createModeChange({
    current: () => mode, ready: async () => true, cleanup: async () => {},
    checkWipe: async () => { if (fail) throw Error('wipe failed'); },
    apply: v => { mode = v; }, delay: async () => {},
  });
  await denied.restore();
  const refusedLink = denied.askForPrivateLink();
  await denied.confirm();
  assert.equal(await refusedLink, false);
  fail = false;
  await denied.confirm();
  assert.equal(mode, true, 'retry changes mode but can never resurrect the failed link');
  mode = false;
  let finishLoad;
  const restored = new Promise(resolve => { finishLoad = resolve; });
  const cold = createModeChange({
    current: () => mode,
    ready: async () => true,
    checkWipe: () => restored,
    cleanup: async () => {},
    apply: value => { mode = value; },
    delay: async () => {},
  });
  await cold.restore();
  cold.ask(true);
  const start = cold.confirm();
  assert.equal(mode, false);
  assert.equal(cold.snapshot(), 'reset');
  finishLoad();
  await start;
  assert.equal(mode, true);
  cold.ask(false);
  cold.refused();
  assert.equal(cold.snapshot(), 'blocked');
  await cold.restore();
  assert.equal(cold.snapshot(), 'open');
  const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname, '..', name), 'utf8');
  const screen = read('app/browser.tsx');
  const dialog = read('components/browser/PrivateModeDialog.tsx');
  const native = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
  assert.match(screen, /e.reason === 'privateCleanup'[\s\S]*?modeChange.refused\(\)/);
  assert.match(native, /fun applyProps\(\)[\s\S]*?if \(privateRefused\)[\s\S]*?refuse\("", "privateCleanup"\)[\s\S]*?return[\s\S]*?restoreSaved\(/);
  assert.match(dialog, /onClose=\{failed \? leave : modeChange.cancel\}/);
  assert.match(dialog, /if \(!focused \|\|/);
  assert.equal(screen.split('<PrivateModeDialog />').length - 1, 1, 'one dialog stays mounted across resets');
  assert.match(screen, /if \(!ready \|\| !acceptHandoff\) return;[^]*handled.current = key/);
  assert.equal(screen.match(/open: acceptHandoff \? params.open : undefined/g)?.length, 2);
  assert.match(read('components/browser/useTabs.ts'), /prepareTabSwitch[^]*?await tabStore.ensureRestored\(\);\s*await tabStore.checkWipe/);
  const { createApp } = require('./lib/render-screen');
  const app = createApp({ stubs: {
    'components/browser/FloatingSheet': { FloatingSheet: ({ children }) => children },
    'expo-clipboard': {},
  } });
  const { LinkMenu } = app.use('components/browser/LinkMenu');
  const calls = [];
  const link = { kind: 'link', url: 'https://example.org/page' };
  const menu = (target, privateMode, openPrivate = url => calls.push(url)) => app.React.createElement(LinkMenu, {
    target, privateMode, openPrivate, onClose: () => calls.push('close'),
    openInTab: () => assert.fail('private action must never fall back to the ordinary opener'),
    openInGroup: () => {},
  });
  const row = title => app.find('ListRow', props => props.title === title);
  const action = () => row('Open in private tab');
  await app.mount(menu(link, false));
  assert(row('Open in new tab') && row('Open in background tab') && row('Open in new tab in group'));
  await app.run(() => action().onPress());
  assert.deepEqual(calls, ['close', link.url]);
  await app.show(menu(link, true));
  assert(action() && !row('Open in new tab'), 'one foreground action inside a private session');
  await app.show(menu({ kind: 'image', imageUrl: link.url }, false));
  assert(action());
  await app.show(menu({ kind: 'link', url: 'magnet:?xt=urn:btih:test' }, false));
  assert(!action());
  await app.show(menu(link, false, null));
  assert(!action(), 'a sign-in view offers no private handoff');
  await app.unmount();
  console.log('Private selector passed');
})().catch(e => { console.error(e); process.exitCode = 1; });
