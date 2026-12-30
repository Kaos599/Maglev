#!/usr/bin/env node
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const mod = { exports: {} };
const { outputText } = ts.transpileModule(read('components/detail/torrentFileSharing.ts'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
});
new Function('module', 'exports', outputText)(mod, mod.exports);

const { prepareTorrentFileShare } = mod.exports;
const selected = new Set([0, 1]);
const files = new Map([
  [0, { index: 0, path: 'first/sample.txt', length: 8, progressBytes: 8, priority: 'normal', included: true }],
  [1, { index: 1, path: 'second/sample.txt', length: 9, progressBytes: 9, priority: 'first', included: true }],
  [2, { index: 2, path: 'other.bin', length: 16, progressBytes: 4, priority: 'normal', included: true }],
]);
const empty = new Set();
const ready = prepareTorrentFileShare(selected, files, empty, false);
assert.deepEqual(ready, { files: [
  { index: 0, path: 'first/sample.txt', length: 8 },
  { index: 1, path: 'second/sample.txt', length: 9 },
] });
assert.deepEqual(prepareTorrentFileShare(new Set([1]), files, empty, false), { files: [ready.files[1]] });
assert.match(prepareTorrentFileShare(new Set([0, 1, 2]), files, empty, false).reason, /unfinished/i);
assert.match(prepareTorrentFileShare(new Set([0, 3]), files, empty, false).reason, /missing/i);
assert.match(prepareTorrentFileShare(selected, files, new Set([1]), false).reason, /missing/i);
assert.match(prepareTorrentFileShare(selected, files, empty, true).reason, /mov/i);
assert.equal(prepareTorrentFileShare(empty, files, empty, false), null);
files.set(1, { ...files.get(1), priority: 'skip', included: false });
assert.match(prepareTorrentFileShare(selected, files, empty, false).reason, /skipped/i);
assert.deepEqual([...selected], [0, 1]);

const screen = read('app/torrent/[id].tsx');
const screenAst = ts.createSourceFile('torrent.tsx', screen, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TSX);
let handler;
function findHandler(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(screenAst) === 'handleShareFiles') {
    handler = node.initializer.getText(screenAst);
  }
  ts.forEachChild(node, findHandler);
}
findHandler(screenAst);
assert.ok(handler);

assert.match(screen, /accessibilityLiveRegion="polite">\s*\{fileShareMessage\}/);

async function verifyHandoff() {
  const calls = [];
  const busy = [];
  const errors = [];
  let finishShare;
  const maglevEngine = {
    shareFiles(id, files) {
      calls.push({ id, files });
      return new Promise((resolve) => { finishShare = resolve; });
    },
  };
  const makeHandler = new Function(
    'id', 'fileShare', 'fileShareInFlight', 'setFileShareBusy', 'setFileShareError', 'maglevEngine', 'selection',
    `return ${handler}`,
  );
  const onShare = makeHandler('torrent-id', ready, { current: false },
    (value) => busy.push(value), (error) => errors.push(error), maglevEngine, selected);
  const first = onShare();
  await onShare();
  assert.deepEqual(calls, [{ id: 'torrent-id', files: ready.files }]);
  assert.deepEqual(busy, [true]);
  finishShare({ ok: false, code: 'PERMISSION' });
  await first;
  assert.equal(errors[1].selection, selected);
  assert.match(errors[1].text, /can't read/);
  assert.deepEqual(busy, [true, false]);
  const retry = onShare();
  assert.equal(calls.length, 2);
  finishShare({ ok: true });
  await retry;
  assert.equal(errors.at(-1), null);
  assert.deepEqual([...selected], [0, 1]);
  console.log('Torrent file sharing selection and screen wiring passed');
}

async function verifyAccessibleRow({ width, height, fontScale, inline }) {
  const { createApp } = require('./lib/render-screen');
  const file = { ...files.get(0), path: 'sample.txt' };
  const torrent = { id: 'torrent-id', name: 'Bundle', state: 'DOWNLOADING', totalBytes: 30, progressBytes: 17, outputFolder: '/storage/emulated/0/Download/Maglev' };
  const unfinished = { ...files.get(2), path: 'unfinished.bin' };
  const detail = { snapshot: torrent, files: [file, unfinished], peers: [], trackers: [] };
  const app = createApp({
    params: { id: torrent.id },
    realUi: true,
    engine: { shareFiles: async () => ({ ok: true }) },
    stubs: {
      'components/ui/useMotion': { useMotion: () => ({ disabled: true }) },
      'components/detail/useTorrentDetail': { useTorrentDetail: () => ({ detail, status: 'ready' }) },
    },
  });
  app.setWindowDimensions({ width, height, fontScale });
  const Screen = app.use('app/torrent/[id].tsx').default;
  await app.mount(app.React.createElement(Screen));
  try {
    const row = () => app.find('Pressable', (props) => props.accessibilityLabel?.startsWith(file.path + ','));
    assert.match(row().accessibilityHint, /select/i);
    assert.ok(row().accessibilityActions.some((action) => action.name === 'selectFile'));
    await app.run(() => row().onAccessibilityAction({ nativeEvent: { actionName: 'selectFile' } }));
    assert.equal(row().accessibilityRole, 'checkbox');
    assert.equal(row().accessibilityState.checked, true);
    assert.equal(row().accessibilityActions, undefined);
    const share = () => app.find('Pressable', (props) => props.accessibilityLabel === 'Share selected files');
    const unfinishedRow = () => app.find('Pressable', (props) => props.accessibilityLabel?.startsWith(unfinished.path + ','));
    const actions = [
      ['First', 'Download these first'],
      ['Normal', 'Download these normally'],
      ['Skip', "Don't download these"],
      ['Remove', 'Delete these files from your phone'],
    ];
    const toolbar = () => app.find('View', (props) => props.accessibilityRole === 'toolbar');
    const actionRows = () => toolbar().children.map((row) => row.props.children.length);
    const action = (name) => app.find('Pressable', (props) => props.accessibilityLabel === name);
    const dock = () => app.find('ScrollView', (props) => props.testID === 'selected-files-dock');
    const selectAll = () => app.find('Pressable', (props) => props.accessibilityLabel === 'Select all files' && props.style?.[0]?.alignSelf === 'stretch');
    const { buildColors, DEFAULT_MODE, DEFAULT_ACCENT } = app.use('constants/theme.ts');
    const colors = buildColors(DEFAULT_MODE, DEFAULT_ACCENT);
    const innerStyle = (pressable) => pressable.children.props.style[0];
    const edgeBorders = (style) => Object.keys(style ?? {}).filter((key) => /^border.*(?:Color|Width)$/.test(key));
    const dockSurface = app.find('View', (props) => props.children?.props?.testID === 'selected-files-dock');
    assert.equal(dockSurface.style[0].backgroundColor, colors.surface);
    assert.deepEqual(edgeBorders(dockSurface.style[0]), ['borderWidth', 'borderColor']);
    assert.equal(dockSurface.style[0].borderColor, colors.border);
    assert.deepEqual(edgeBorders(toolbar().style), []);
    assert.equal(dock().contentContainerStyle.paddingTop, 4);
    assert.equal(dock().contentContainerStyle.gap, 4);
    assert.ok(dockSurface.style[1].paddingBottom >= 8);
    assert.ok(dock().style.maxHeight > 0);
    assert.ok(dock().style.maxHeight < height);
    assert.equal(selectAll().style[0].minHeight, 44);
    assert.equal(share().style[0].minHeight, 44);
    assert.equal(innerStyle(share()).backgroundColor, 'transparent');
    const [shareIcon] = share().children.props.children;
    assert.equal(shareIcon.props.name, 'share');
    assert.equal(shareIcon.props.color, colors.accentText);
    const shareLabel = app.find('Text', (props) => props.children === 'Share');
    assert.equal(shareLabel.style.at(-1).color, colors.accentText);
    assert.deepEqual(actionRows(), inline ? [4] : [2, 2]);
    for (const [label, name] of actions) {
      const control = action(name);
      assert.equal(control.accessibilityRole, 'button');
      assert.equal(control.style[0].minWidth, 48);
      assert.equal(control.style[0].minHeight, 60);
      assert.deepEqual(edgeBorders(innerStyle(control)), []);
      const [icon] = control.children.props.children;
      assert.equal(icon.props.size ?? 24, 24);
      const text = app.find('Text', (props) => props.children === label);
      assert.equal(text.style.at(-1).color, label === 'Remove' ? colors.danger : colors.text);
    }
    // Side-by-side controls share the available row height, including while pressed.
    const allFill = () => selectAll().style[0].flexGrow;
    assert.equal(allFill(), 1, 'Select all fills its equal-height row');
    await app.run(() => selectAll().onPressIn());
    assert.equal(allFill(), 1, 'Pressed Select all still fills the row');
    await app.run(() => selectAll().onPressOut());
    assert.equal(allFill(), 1, 'Released Select all still fills the row');
    const otherBefore = actions.map(([, name]) => ({ ...action(name).style[0] }));
    const wraps = { nativeEvent: { lines: [{}, {}] } };
    const selectLabel = () => app.find('Text', (props) => props.children === 'Select all');
    const headerPair = () => app.find('View', (props) =>
      Array.isArray(props.children) && props.children.length === 2 &&
      props.children[1]?.props?.children?.props?.accessibilityLabel === 'Share selected files');
    const pair = headerPair();
    assert.equal(pair.style[1]?.flexBasis, inline ? '60%' : undefined);
    assert.deepEqual(pair.children[0].props.style, pair.children[1].props.style);
    assert.equal(pair.children[0].props.style.flex, 1, 'The header actions split the available width');
    if (inline) {
      await app.run(() => selectLabel().onTextLayout(wraps));
      assert.equal(headerPair().style[1], false, 'A wrapped header label moves the pair below the count');
      await app.run(() => app.find('Text', (props) => props.children === 'Normal').onTextLayout(wraps));
      assert.deepEqual(actionRows(), [2, 2]);
    }
    // A second wrap moves the header pair to a column; do not grow there.
    if (headerPair().style[1]) await app.run(() => selectLabel().onTextLayout(wraps));
    await app.run(() => selectLabel().onTextLayout(wraps));
    assert.equal(headerPair().style[2]?.flexDirection, 'column');
    assert.equal(allFill(), undefined, 'Stacked Select all does not grow');
    const heightEvent = (height) => ({ nativeEvent: { layout: { height } } });
    await app.run(() => headerPair().children[0].props.onLayout(heightEvent(131 / 2.75)));
    await app.run(() => headerPair().children[1].props.onLayout(heightEvent(137 / 2.75)));
    assert.equal(selectAll().style[0].minHeight, 137 / 2.75);
    assert.equal(share().style[0].minHeight, 137 / 2.75);
    await app.run(() => headerPair().children[0].props.onLayout(heightEvent(131 / 2.75)));
    assert.equal(selectAll().style[0].minHeight, share().style[0].minHeight, 'A late shorter measurement cannot shrink the pair');
    await app.run(() => selectAll().onPressIn());
    assert.equal(allFill(), undefined, 'Pressed stacked Select all does not grow');
    await app.run(() => selectAll().onPressOut());
    assert.deepEqual(actions.map(([, name]) => ({ ...action(name).style[0] })), otherBefore,
      'Header reflow does not change priority and Remove targets');
    for (const [, name] of actions) assert.ok(action(name).onPress);
    assert.equal(share().disabled, false);
    await app.run(() => selectAll().onPress());
    assert.equal(unfinishedRow().accessibilityState.checked, true);
    assert.ok(action('Deselect all files'));
    assert.equal(share().disabled, true);
    assert.match(app.text, /Deselect unfinished files/);
    await app.run(() => unfinishedRow().onPress());
    await app.run(() => share().onPress());
    assert.deepEqual(app.calls.find(([method]) => method === 'shareFiles'),
      ['shareFiles', torrent.id, [{ index: file.index, path: file.path, length: file.length }]]);
    assert.equal(row().accessibilityState.checked, true);
    await app.run(() => row().onPress());
    assert.equal(row().accessibilityRole, 'button');
  } finally {
    await app.unmount();
  }
}
async function verifyCompletedTorrentShare() {
  const { createApp } = require('./lib/render-screen');
  const selectedFile = { ...files.get(0), path: 'selected.txt' };
  const mainFile = { ...selectedFile, index: 1, path: 'main.txt', length: 9, progressBytes: 9 };
  const torrent = { id: 'torrent-id', name: 'Bundle', state: 'SEEDING', totalBytes: 17, progressBytes: 17, outputFolder: '/storage/emulated/0/Download/Maglev' };
  const detail = { snapshot: torrent, files: [selectedFile, mainFile], peers: [], trackers: [] };
  const app = createApp({
    params: { id: torrent.id },
    realUi: true,
    engine: { shareFile: async () => ({ ok: true }), shareFiles: async () => ({ ok: true }) },
    stubs: {
      'components/ui/useMotion': { useMotion: () => ({ disabled: true }) },
      'components/detail/useTorrentDetail': { useTorrentDetail: () => ({ detail, status: 'ready' }) },
    },
  });
  const Screen = app.use('app/torrent/[id].tsx').default;
  await app.mount(app.React.createElement(Screen));
  try {
    const button = (label) => app.find('Pressable', (props) => props.accessibilityLabel === label);
    const shareButtons = () => app.all('Pressable').filter((props) => props.accessibilityLabel === 'Share');
    const shareCalls = () => app.calls.filter(([method]) => method === 'shareFile' || method === 'shareFiles');
    assert.equal(shareButtons().length, 1);
    const normalRowHeight = button('Open folder').style[0].minHeight;
    await app.run(() => button('Share').onPress());
    assert.deepEqual(shareCalls(), [['shareFile', torrent.id, mainFile.index]]);
    const row = app.find('Pressable', (props) => props.accessibilityLabel?.startsWith(selectedFile.path + ','));
    await app.run(() => row.onAccessibilityAction({ nativeEvent: { actionName: 'selectFile' } }));

    assert.equal(shareButtons().length, 0, 'The main-file Share is removed during selection');
    assert.equal(button('Open folder').style[0].minHeight, normalRowHeight);
    assert.equal(button('Open folder').style[0].alignSelf, 'stretch');
    assert.ok(button('Open folder').onPress, 'Open folder stays available');
    assert.ok(button('Open').onPress, 'Open stays available');
    await app.run(() => button('Share selected files').onPress());

    await app.run(() => button('Stop selecting').onPress());
    assert.equal(shareButtons().length, 1);
    await app.run(() => button('Share').onPress());
    assert.deepEqual(shareCalls(), [
      ['shareFile', torrent.id, mainFile.index],
      ['shareFiles', torrent.id, [{ index: selectedFile.index, path: selectedFile.path, length: selectedFile.length }]],
      ['shareFile', torrent.id, mainFile.index],
    ]);
  } finally {
    await app.unmount();
  }
}

async function verifyVideoChooser() {
  const { createApp } = require('./lib/render-screen');
  const app = createApp({
    realUi: true,
    sheets: ['Sheet'],
    stubs: { 'components/ui/useMotion': { useMotion: () => ({ disabled: true }) } },
  });
  const { DoneActions } = app.use('components/detail/DoneActions.tsx');
  const videos = [
    { index: 0, path: 'episode-one.mkv', length: 8, included: true },
    { index: 1, path: 'episode-two.mkv', length: 9, included: true },
  ];
  const actions = (selecting) => app.React.createElement(DoneActions, {
    id: 'torrent-id', files: videos, selecting, onNotice() {},
  });
  await app.mount(actions(false));
  try {
    const sheet = () => app.find('Sheet');
    const button = (label) => app.find('Pressable', (props) => props.accessibilityLabel === label);
    await app.run(() => button('Share').onPress());
    assert.equal(sheet().title, 'Share which file?');
    assert.equal(sheet().visible, true);
    await app.show(actions(true));
    assert.equal(sheet().visible, false, 'Starting selection dismisses the video Share chooser');
    await app.show(actions(false));
    assert.equal(sheet().visible, false, 'Stopping selection does not restore the old Share chooser');
    await app.show(actions(true));
    await app.run(() => button('Open').onPress());
    assert.equal(sheet().title, 'Open which file?');
    assert.equal(sheet().visible, true, 'Open stays available during selection');
    assert.equal(app.calls.some(([method]) => method === 'shareFile'), false);
  } finally {
    await app.unmount();
  }
}

/** Exercise the mounted selection controls through to the engine boundary, including both Skip refusals. */
async function verifySelectionActions(fontScale) {
  const { createApp } = require('./lib/render-screen');
  const skip = "Don't download these";
  const remove = 'Delete these files from your phone';
  const cases = [
    { label: 'Download these first', initial: 'normal', expected: 'first' },
    { label: 'Download these normally', initial: 'first', expected: 'normal' },
    { label: skip, initial: 'normal', expected: 'skip' },
    { label: skip, initial: 'normal', last: true },
    { label: skip, initial: 'normal', finished: true },
    { label: remove, initial: 'normal' },
  ];
  for (const { label, initial, expected, last, finished } of cases) {
    const chosen = { index: 0, path: 'alpha.bin', length: 16, progressBytes: finished ? 16 : 4, priority: initial, included: true };
    const other = { ...chosen, index: 1, path: 'beta.bin', priority: last ? 'skip' : initial, included: !last, progressBytes: 0 };
    const second = { ...chosen, index: 2, path: 'gamma.bin' };
    const files = last || finished ? [chosen, other] : [chosen, other, second];
    const snapshot = {
      id: 'selection-actions', transferInstance: 'instance-selection', name: 'Bundle', state: 'DOWNLOADING', outputFolder: '/storage/emulated/0/Download/Maglev',
      totalBytes: files.length * 16, progressBytes: files.reduce((sum, file) => sum + file.progressBytes, 0),
    };
    const detail = { snapshot, files, peers: [], trackers: [] };
    const app = createApp({
      params: { id: snapshot.id },
      realUi: true,
      sheets: ['Sheet'],
      engine: { setFilePriorities: async () => ({ ok: true }), removeFiles: async () => ({ ok: true, freedBytes: 8 }) },
      stubs: {
        'components/ui/useMotion': { useMotion: () => ({ disabled: true }) },
        'components/detail/useTorrentDetail': { useTorrentDetail: () => ({ detail, status: 'ready' }) },
      },
    });
    app.setWindowDimensions({ width: 360, height: 640, fontScale });
    const Screen = app.use('app/torrent/[id].tsx').default;
    const button = (name) => app.find('Pressable', (props) => props.accessibilityLabel === name);
    const row = (file) => app.find('Pressable', (props) => props.accessibilityLabel?.startsWith(file.path + ','));
    const press = (name) => app.run(() => button(name).onPress());
    const writes = () => app.calls.filter(([method]) => method === 'setFilePriorities' || method === 'removeFiles');
    const confirm = () => app.find('Sheet', (props) => props.visible && props.title === 'Remove 2 files?');
    await app.mount(app.React.createElement(Screen));
    try {
      await app.run(() => row(chosen).onAccessibilityAction({ nativeEvent: { actionName: 'selectFile' } }));
      if (files.length === 3) await app.run(() => row(second).onPress());
      await press(label);
      if (expected) {
        assert.deepEqual(writes(), [['setFilePriorities', snapshot.id, [
          { index: 0, priority: expected }, { index: 1, priority: initial }, { index: 2, priority: expected },
        ]]], label);
      } else if (last || finished) {
        assert.deepEqual(writes(), []);
        assert.match(app.text, last ? /Keep at least one file/ : /Finished files can't be skipped/);
        if (last) {
          assert.equal(row(chosen).accessibilityState.checked, true);
          await press('Stop selecting');
        }
      } else {
        assert.deepEqual(writes(), [], 'Opening Remove must not delete anything');
        assert.ok(confirm());
        await press('Cancel');
        assert.equal(confirm(), undefined);
        assert.deepEqual(writes(), []);
        assert.equal(row(chosen).accessibilityState.checked, true);
        assert.equal(row(second).accessibilityState.checked, true);
        await press(remove);
        assert.ok(confirm());
        assert.deepEqual(writes(), []);
        await press('Remove');
        assert.deepEqual(writes(), [['removeFiles', snapshot.id, [{ index: 0, path: chosen.path }, { index: 2, path: second.path }], snapshot.transferInstance]]);
        assert.equal(confirm(), undefined);
      }
      assert.equal(button('Stop selecting'), undefined);
      assert.equal(row(chosen).accessibilityRole, 'button');
    } finally {
      await app.unmount();
    }
  }
  console.log('Mounted torrent selection priorities, Skip refusals and Remove confirmation passed');
}

verifyHandoff()
  .then(() => verifySelectionActions(1))
  .then(() => verifySelectionActions(2))
  .then(verifyCompletedTorrentShare)
  .then(async () => {
    for (const dimensions of [
      { width: 360, height: 800, fontScale: 1, inline: true },
      { width: 360, height: 800, fontScale: 2, inline: false },
      { width: 320, height: 640, fontScale: 2, inline: false },
      { width: 640, height: 320, fontScale: 1.3, inline: true },
    ]) await verifyAccessibleRow(dimensions);
  })
  .then(verifyVideoChooser)
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
