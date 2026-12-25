// Run the sheet's actual callbacks with a local deferred result. No WebView or native engine is loaded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const file = 'components/search/CloudflareSolverSheet.tsx';
const js = ts.transpileModule(read(file), {
  fileName: file,
  compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

/** Minimal hook slots for explicit renders, dependency changes and synchronous unmount. */
function mount(available = true) {
  const slots = [], calls = [], effects = [];
  let index, timer, readResult = async () => null;
  const slot = init => slots[index++] ??= init();
  function memo(create, deps) {
    const s = slot(() => ({}));
    if (!s.deps || deps.some((v, i) => v !== s.deps[i])) {
      s.value = create();
      s.deps = deps;
    }
    return s.value;
  }
  function effect(fn, deps) {
    const s = slot(() => ({}));
    memo(() => effects.push(() => { s.cleanup?.(); s.cleanup = fn(); }), deps);
  }
  const react = {
    default: { createElement: (type, props, ...children) => ({ type, ...props, children }) },
    useMemo: memo, useCallback: (fn, deps) => memo(() => fn, deps),
    useState(initial) {
      const s = slot(() => ({ value: initial }));
      return [s.value, v => { s.value = typeof v === 'function' ? v(s.value) : v; }];
    },
    useRef: value => slot(() => ({ current: value })),
    useEffect: effect, useLayoutEffect: effect,
  };
  const deps = {
    '../../constants/copy': { noWebView: { solver: 'Unavailable' } },
    react, 'react-native': { StyleSheet: { create: x => x } },
    'react-native-webview': { WebView: 'web' },
    'maglev-engine': { useWebViewAvailable: () => available, getCookies: () => readResult() },
    '../../context/ThemeContext': { useTheme: () => ({ colors: {} }) },
    '../../constants/theme': { type: { size: {} }, spacing: {} },
    '../../utils/search/challenge': { clearanceValue: () => null, isCheckPageTitle: () => false, solveVerdict: () => true, hostOf: () => '' },
    '../../utils/search/clearance': { setClearance: () => calls.push('stored') },
  };
  const exports = {};
  vm.runInNewContext(js, {
    exports, __DEV__: false, require: name => deps[name] ?? {},
    setTimeout: fn => (timer = fn), clearTimeout: () => { timer = null; },
  });
  function render(visible = true, solverUrl = 'first') {
    index = 0;
    const tree = exports.CloudflareSolverSheet({
      visible, solverUrl, providerName: solverUrl,
      onClose: () => calls.push('closed'), onSolved: () => calls.push('solved'),
    });
    effects.splice(0).forEach(run => run());
    return tree;
  }
  return {
    calls, render, timeout: () => timer(), unmount: () => slots.forEach(s => s.cleanup?.()),
    defer() {
      let release;
      const pending = new Promise(resolve => { release = resolve; });
      readResult = () => pending;
      return () => { readResult = async () => null; release(null); };
    },
  };
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const message = { nativeEvent: { data: '{"ua":"fixture"}' } };
const web = tree => tree.children[0].children[0];
const buttons = tree => tree.footer.children.at(-1);

/** Resolve the old result only after the UI has moved on. */
async function scenario(action) {
  const ui = mount();
  ui.render();
  await flush();
  const tree = ui.render();
  const finish = ui.defer();
  web(tree).onMessage(message);
  if (action === 'complete') web(tree).onMessage(message);
  if (action === 'close') buttons(tree).onPress();
  if (action === 'dismiss') { tree.onClose(); ui.unmount(); }
  if (action === 'unmount') ui.unmount();
  if (action === 'hide' || action === 'reopen') ui.render(false);
  if (action === 'reopen') ui.render();
  if (action === 'replace') ui.render(true, 'second');
  if (action === 'retry') {
    ui.timeout();
    buttons(ui.render()).children[0].onPress();
    ui.render();
  }
  finish();
  await flush();
  const expected = action === 'complete' ? ['stored', 'solved'] :
    ['close', 'dismiss'].includes(action) ? ['closed'] : [];
  assert.deepEqual(ui.calls, expected, action + ': ' + ui.calls.join(','));
  if (['retry', 'replace', 'reopen'].includes(action)) {
    const current = ui.render(true, action === 'replace' ? 'second' : 'first');
    tree.onClose();
    web(tree).onMessage(message);
    await flush();
    assert.deepEqual(ui.calls, []);
    web(current).onMessage(message);
    await flush();
    assert.deepEqual(ui.calls, ['stored', 'solved']);
  }
}

(async () => {
  const unavailable = mount(false);
  const fallback = unavailable.render();
  buttons(fallback).onPress();
  fallback.onClose();
  assert.deepEqual(unavailable.calls, ['closed']);
  const opening = mount();
  const release = opening.defer();
  opening.render().onClose();
  release();
  await flush();
  assert.equal(web(opening.render()), null);
  assert.deepEqual(opening.calls, ['closed']);
  console.log('PASS close during setup and without a WebView');
  for (const action of ['complete', 'close', 'dismiss', 'unmount', 'hide', 'reopen', 'replace', 'retry']) {
    try { await scenario(action); console.log('PASS', action); }
    catch (error) { console.error('FAIL', error.message); process.exitCode = 1; }
  }
})();

/** Render the real sheet tree without a native window. The keyboard covers 200 of 360 dp. */
function sheet(variant, bottom, keyboard, reduce, order, props) {
  const source = read('components/ui/Sheet.tsx') + '\nexport {SheetContent};';
  const code = ts.transpileModule(source, {
    fileName: 'Sheet.tsx',
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const noop = () => {};
  const mock = {
    default: { createElement: (type, props, ...children) => ({ type, ...props, children }), View: 'animated' },
    useRef: current => ({ current }), useState: v => [v, noop], useCallback: f => f, useMemo: f => f(),
    useEffect: noop, useTheme: () => ({ colors: {} }), useOverlayTracking: noop,
    useSafeAreaInsets: () => ({ top: 24, bottom }), useKeyboardInset: () => ({ inset: keyboard }),
    useWindowDimensions: () => ({ height: 360, width: 320, fontScale: 2 }),
    Platform: { OS: 'android' }, useMotion: () => ({ disabled: reduce, base: 180 }),
    spacing: { xs: 4, sm: 8, md: 12, lg: 16, xl: 20 }, type: { size: {} }, radius: {},
    StyleSheet: { create: v => v }, OverlayScope: {}, ScrollView: 'scroll', Modal: 'modal',
    useAnimatedStyle: noop, useSharedValue: value => ({ value }), usePanGesture: config => config,
    shouldDismissSheet: () => true, scheduleOnRN: fn => fn(), withTiming: x => x, withSpring: x => x,
    motion: { duration: {} },
  };
  const exports = {};
  vm.runInNewContext(code, { exports, require: () => mock, setTimeout: noop });
  let closes = 0, unmounted = 0, slot = 0;
  const shared = [], effects = [];
  Object.assign(mock, {
    useSharedValue: value => shared[slot++] ??= { value },
    useEffect: effect => effects.push(effect),
    recentlyPressed: noop, overlayOpened: noop, cancelAnimation: noop,
    focusTarget: noop, returnFocusTo: noop, sheetDragOffset: y => y,
    withTiming: (target, options, finish) => ({ target, finish }),
  });
  function render(visible) {
    slot = 0;
    effects.length = 0;
    const tree = exports.SheetContent({
      visible, title: 'Title', variant, testID: 'card', children: 'body', footer: 'actions', ...props,
      onClose: () => closes++, onUnmounted: () => unmounted++,
    });
    for (const effect of effects) effect();
    return tree;
  }
  const tree = render(true);
  function nodes(node) {
    return [node, ...(node?.children ?? []).flatMap(nodes)];
  }
  const all = nodes(tree);
  if (props) return all;
  const pan = all.find(n => n?.gesture).gesture;
  if (order) {
    const cancel = () => pan.onDeactivate({ canceled: true, velocityY: 1000 });
    pan.onUpdate({ translationY: 60 });
    if (order === 'before') cancel();
    all.find(n => n?.type === 'modal').onRequestClose();
    render(false);
    // The old native gesture can report again after the owner has hidden the sheet.
    if (order === 'after') cancel();
    if (order === 'update') pan.onUpdate({ translationY: 40 });
    if (order === 'release') pan.onDeactivate({ canceled: false, velocityY: 1000 });
    for (const cell of shared) cell.value?.finish?.(true);
    assert.equal(unmounted, 1, 'exit must survive gesture callback ' + order);
    assert.equal(closes, 1, 'Back must be the only close request');
    return;
  }
  // A large title can fill the entire viewport. Swiping up there must still reach the actions.
  if (variant !== 'docked') assert.equal(pan.activeOffsetY, 8);
  pan.onDeactivate({ canceled: true, velocityY: 1000 });
  assert.equal(closes, 0);
  pan.onDeactivate({ canceled: false, velocityY: 1000 });
  assert.equal(closes, 1);
  all.find(n => n?.type === 'modal').onRequestClose();
  assert.equal(closes, 2);
  const scroll = nodes(all.find(n => n?.type === 'scroll'));
  assert.ok(scroll.includes('body'));
  assert.equal(scroll.includes('actions'), variant === 'full');
  assert.equal(scroll.includes('Title'), variant !== 'docked');
  return all.find(n => n?.testID === 'card').style[1];
}

assert.equal(sheet('floating', 32, 200, true).maxHeight, 104);
assert.equal(sheet('floating', 64, 0, false).maxHeight, 256);
assert.equal(sheet('floating', 32, 360, true).maxHeight, 0);
sheet('full', 32, 200, false);
sheet('docked', 32, 200, true);
console.log('PASS keyboard, insets, scroll boundaries, Back and drag with and without motion');

for (const order of ['before', 'after', 'update', 'release']) sheet('floating', 32, 0, false, order);
console.log('PASS Back during header drag keeps the exit animation until unmount');

{
  // Text that changes while the sheet is open: at 320 dp and 200 percent a long line must not push what is under it.
  const header = (subtitle, steadyHeader) => {
    const all = sheet('docked', 32, 0, false, undefined, { subtitle, steadyHeader, fixedHeight: true });
    const text = (words) => all.find(n => n?.children?.length === 1 && n.children[0] === words);
    const block = all.find(n => n?.children?.includes?.(text('Title')));
    return { title: text('Title'), subtitle: subtitle && text(subtitle), room: [block.style].flat(9).find(s => s?.minHeight)?.minHeight };
  };
  const short = header('2 selected', true), long = header('25 selected, 3 not shown · over 460 MB', true);
  assert.ok(short.room > 0, 'a steady header keeps room for its text');
  assert.equal(long.room, short.room);
  assert.equal(header(undefined, true).room, short.room);
  assert.deepEqual([long.title.numberOfLines, long.title.adjustsFontSizeToFit, long.subtitle.numberOfLines, long.subtitle.adjustsFontSizeToFit], [1, true, 2, true]);
  const other = header('2 selected', undefined);
  assert.deepEqual([other.room, other.title.numberOfLines, other.subtitle.numberOfLines, other.subtitle.adjustsFontSizeToFit], [undefined, undefined, undefined, undefined]);
  // Little room: the sheet takes the height there is, and only the one-line title keeps its place above the content.
  const tightSheet = (tight, keyboard = 0) => {
    const all = sheet('docked', 32, keyboard, false, undefined, { steadyHeader: true, fixedHeight: true, tight });
    const title = all.find(n => n?.children?.length === 1 && n.children[0] === 'Title');
    const block = all.find(n => n?.children?.includes?.(title));
    return { room: [block.style].flat(9).find(s => s?.minHeight).minHeight, height: all.find(n => n?.testID === 'card').style[1].height };
  };
  assert.deepEqual([tightSheet(false).height, tightSheet(true).height, tightSheet(true, 200).height], [306, 320, 120]);
  assert.equal(short.room - tightSheet(true).room, 68);
  console.log('PASS a steady header has one height for every text, and other sheets wrap as before');
}
