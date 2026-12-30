#!/usr/bin/env node
const assert = require('node:assert/strict');
const { createApp } = require('./lib/render-screen');

function mountHarness(reduced, options = {}) {
  const app = createApp({ realUi: true, ...options, stubs: {
    'react-native-gesture-handler': { GestureDetector: (props) => app.React.createElement(app.primitive('NoticeGesture'), props), usePanGesture: (options) => options },
    'components/motion/useReduceMotion': { useReduceMotion: () => reduced },
    ...options.stubs,
  } });
  return app;
}

const download = (id) => ({ kind: 'download', id, name: id, state: 'finished', transferInstance: `instance-${id}` });
const gesture = (app) => app.find('NoticeGesture', (p) => p.gesture?.activeOffsetX)?.gesture;
const event = (x, y = 0, canceled = false, velocityX = 0) => ({ translationX: x, translationY: y, velocityX, velocityY: 0, canceled });
const begin = (app, pan, e) => app.run(() => pan.onUpdate(e));
const end = (app, pan, e) => app.run(() => pan.onDeactivate(e));
const pause = (app, ms = 220) => app.run(() => new Promise((resolve) => setTimeout(resolve, ms)));

/** Deliver a queued press after acceptance and replacement, then press the current Undo. */
async function runQueuedPress(reduced) {
  const app = mountHarness(reduced, { engine: { removeDownload: async () => ({ ok: true }) } });
  const { NoticeHost } = app.use('components/ui/NoticeHost');
  const { useEngineActions, useEngineNotice } = app.use('context/EngineContext');
  let actions, notice;
  const Screen = ({ hostKey }) => {
    actions = useEngineActions();
    notice = useEngineNotice().notice;
    return app.React.createElement(NoticeHost, { key: hostKey });
  };
  const press = (label) => app.find('Pressable', (p) => p.accessibilityLabel === label).onPress;
  const released = (id) => app.calls.some(([method, keys, leaving]) => method === 'setLeaving' && keys.includes('d:' + id) && !leaving);
  await app.mount(app.React.createElement(Screen));
  try {
    let retries = 0;
    await app.run(() => actions.showNotice({ message: 'Failed', actionLabel: 'Retry', onAction: () => retries++ }));
    for (const e of [event(30), event(70, 100), event(90, 0, true)]) {
      await end(app, gesture(app), e);
      await app.run(press('Retry'));
    }
    assert.equal(retries, 3, 'rejected gestures leave the button active');
    const retry = press('Retry');
    await end(app, gesture(app), event(90));
    await app.run(retry);
    assert.equal(retries, 3, 'an accepted swipe rejects a queued Retry');
    let views = 0;
    await app.run(() => actions.showNotice({ message: 'Added', brief: true, actionLabel: 'View', onAction: () => views++ }));
    const view = press('Added View');
    await end(app, gesture(app), event(-90));
    await app.run(view);
    assert.equal(views, 0, 'an exiting View pill cannot navigate');

    if (!reduced) await pause(app);
    let undos = 0;
    const hidden = () => actions.showNotice({
      message: 'Message hidden.', keep: true, actionLabel: 'Undo',
      onAction: () => { undos++; actions.dismissNotice(); },
    }, 5000);
    await app.run(hidden);
    const stale = press('Undo');
    await app.run(() => {
      actions.showNotice({ message: 'Replacement failure', error: true });
      stale();
    });
    assert.equal(undos, 0, 'a superseded handler must not dismiss the new error before commit');
    assert.equal(notice.message, 'Replacement failure');
    await app.run(() => actions.dismissNotice());
    assert.equal(notice.message, 'Message hidden.', 'the displaced Undo still gets its turn');
    await app.run(press('Undo'));
    assert.equal(undos, 1);
    if (!reduced) {
      await app.run(hidden);
      await end(app, gesture(app), event(-90));
      await app.show(app.React.createElement(Screen, { hostKey: 'again' }));
      const remounted = app.find('Pressable', (p) => p.accessibilityLabel === 'Undo');
      if (remounted) await app.run(remounted.onPress);
      assert.equal(undos, 1, 'remounting the host cannot reactivate an accepted Undo');
      await pause(app);
      assert.equal(notice, null);
    }

    const added = () => actions.showNotice({ message: 'Added', brief: true, actionLabel: 'View', onAction: () => { views++; hidden(); } });
    await app.run(added);
    const previousView = press('Added View');
    await app.run(() => { added(); previousView(); });
    assert.equal(views, 0, 'a superseded View callback cannot navigate');
    const currentView = press('Added View');
    await app.run(() => { currentView(); currentView(); });
    assert.equal(views, 1, 'dismiss before navigation, even when View is pressed twice');
    assert.equal(notice.message, 'Message hidden.', 'View leaves the notice raised by its action intact');
    await app.run(press('Undo'));
    assert.equal(undos, 2);

    const first = download('a'), second = download('b');
    await app.tick({ downloads: [first, second] });
    await app.run(() => actions.removeTransfers([first]));
    const oldUndo = press('Undo');
    const oldAction = notice.onAction;
    await end(app, gesture(app), event(90));
    await app.run(oldUndo);
    await app.run(oldAction);
    assert.equal(released('a'), false, 'an exiting Undo leaves the removal scheduled');
    if (!reduced) {
      await app.run(hidden);
      assert.equal(notice.actionLabel, 'Undo');
      assert.notEqual(notice.message, 'Message hidden.', 'a kept notice waits through the exit');
    }
    await app.run(() => actions.removeTransfers([second]));
    const current = notice.id;
    await app.run(oldUndo);
    await app.run(oldAction);
    if (!reduced) await pause(app);
    assert.equal(released('b'), false, 'a stale Undo cannot restore the replacement');
    assert.equal(notice.id, current);
    await app.run(press('Undo'));
    assert.equal(released('b'), true, 'the new Undo still works');
    if (!reduced) {
      assert.equal(notice.message, 'Message hidden.', 'the kept message follows both removals');
      await app.run(press('Undo'));
      assert.equal(undos, 3);
    }
    assert.equal(notice, null);
  } finally {
    await app.unmount();
  }
}

async function runRoot(reduced) {
  const app = mountHarness(reduced, { fontScale: reduced ? 2 : 1 });
  const { React } = app;
  const { NoticeHost } = app.use('components/ui/NoticeHost');
  const { useEngineActions } = app.use('context/EngineContext');
  let actions;
  let calls = 0;
  const Screen = () => {
    actions = useEngineActions();
    return React.createElement(NoticeHost, { stuckStart: { failed: false, onRestart: () => calls++ } });
  };
  const show = (message, extra) => actions.showNotice({ message, onAction: () => calls++, actionLabel: 'Undo', ...extra }, null);
  await app.mount(React.createElement(Screen));
  try {
    assert.equal(gesture(app), undefined, 'persistent restart has no swipe');
    await app.run(() => show('Same words'));
    const latest = gesture(app);
    assert.ok(latest, 'compact notice has a pan recognizer');
    assert.deepEqual(latest.activeOffsetX, [-12, 12]);
    assert.deepEqual(latest.failOffsetY, [-12, 12]);
    for (const e of [event(70, 100), event(30), event(100, 0, true), event(25, 0, false, -800)]) {
      await begin(app, latest, e);
      await end(app, latest, e);
      assert.match(app.text, /Same words/, 'non-horizontal, short, canceled or reversed drag stays');
    }
    const e = event(90);
    await begin(app, latest, e);
    await app.run(() => show('Same words'));
    await end(app, latest, e);
    if (!reduced) await pause(app);
    assert.match(app.text, /Same words/, 'stale release leaves the same-text replacement');
    if (!reduced) {
      await end(app, gesture(app), event(90));
      await app.run(() => show('Same words'));
      await pause(app);
      assert.match(app.text, /Same words/, 'accepted swipe cannot clear a replacement during its exit');
    }
    await app.run(() => actions.showNotice({ message: 'Waiting' }, 5000));
    const left = event(-90);
    await begin(app, gesture(app), left);
    await end(app, gesture(app), left);
    if (!reduced) await pause(app);
    assert.doesNotMatch(app.text, /Same words/);
    assert.match(app.text, /Waiting/, 'one dismissal advances the queue');
    assert.equal(calls, 0, 'swipe never invokes the notice action');

    await app.run(() => show('Accessible notice'));
    const message = app.find('Text', (p) => p.children === 'Accessible notice');
    assert.ok(message?.accessibilityActions?.some((a) => a.name === 'dismiss'), 'message exposes TalkBack dismiss');
    const queued = app.find('Pressable', (p) => p.accessibilityLabel === 'Undo').onPress;
    await app.run(() => {
      message.onAccessibilityAction({ nativeEvent: { actionName: 'dismiss' } });
      queued();
    });
    assert.doesNotMatch(app.text, /Accessible notice/);
    assert.equal(calls, 0, 'TalkBack dismiss never invokes Undo');

    await app.run(() => show('View this', { actionLabel: 'View', brief: true }));
    const view = app.find('Pressable', (p) => p.accessibilityLabel === 'View this View');
    assert.ok(view, 'the View pill stays tappable');
    await app.run(() => view.onPress());
    assert.doesNotMatch(app.text, /View this/);
    assert.equal(calls, 1, 'a deliberate tap still invokes the action');

    if (!reduced) {
      for (const kind of ['error', 'keep']) {
        await app.run(() => actions.showNotice({ message: 'Dismissed first', [kind]: true, actionLabel: 'Retry', onAction: () => calls++ }, 8000));
        await end(app, gesture(app), event(90));
        assert.match(app.text, /Dismissed first/, 'normal motion keeps the notice mounted for its exit');
        await app.run(() => actions.showNotice({ message: 'Second error', error: true }, 8000));
        await pause(app);
        assert.match(app.text, /Second error/, 'the overlapping error stays visible');
        const second = app.find('Text', (p) => p.children === 'Second error');
        await app.run(() => second.onAccessibilityAction({ nativeEvent: { actionName: 'dismiss' } }));
        assert.doesNotMatch(app.text, /Dismissed first/, 'an accepted swipe keeps the displaced notice out of the queue');
        assert.equal(calls, 1, 'neither dismissal invokes Retry');
      }
    }

    if (!reduced) {
      await app.run(() => actions.showNotice({ message: 'Displaced by removal', error: true }, 8000));
      await end(app, gesture(app), event(90));
      const target = download('link-id');
      await app.tick({ downloads: [target] });
      await app.run(() => actions.removeTransfers([target]));
      await end(app, gesture(app), event(90));
      await pause(app);
      assert.doesNotMatch(app.text, /Displaced by removal/, 'a removal arriving during exit cannot revive the swiped error');
      assert.ok(!app.calls.some(([name]) => name === 'removeDownload'), 'swiping Undo never commits a removal early');
      await pause(app, 5050);
      assert.equal(app.calls.filter(([name, id, deleteFiles, instance]) => name === 'removeDownload' && id === target.id && !deleteFiles && instance === target.transferInstance).length, 1, 'the original timer commits the removal once');
    }
  } finally {
    await app.unmount();
  }
}

async function runFound() {
  const app = mountHarness(false, { realUi: false, fontScale: 2, extraSlots: ['headerActions', 'titleSlot'], stubs: {
    'components/ui/useScreenReader': { useScreenReader: () => true },
  } });
  const { React } = app;
  const { FoundTray } = app.use('components/browser/FoundTray');
  const { useTrayNotes } = app.use('components/browser/useTrayNotes');
  app.use('utils/browser/tabData').getTabData('t');
  const { useEngineActions, useEngineNotice } = app.use('context/EngineContext');
  const noop = () => {};
  let say;
  let rootNotice;
  let rootActions;
  let actions = 0;
  const undo = { message: 'Removed from list', ids: ['id'] };
  const sameUndo = { ...undo };
  const item = { id: 'id', url: 'https://example.org/a.pdf', name: 'A.pdf', ext: 'pdf', kind: 'document', size: 100, source: 'page' };
  const Screen = ({ open, offer }) => {
    const [current, setCurrent] = React.useState(offer);
    const tray = useTrayNotes(open);
    say = tray.say;
    React.useEffect(() => setCurrent(offer), [offer]);
    return React.createElement(FoundTray, {
      tab: 't', visible: open, items: [item, { ...item, id: 'second', url: 'https://example.org/b.pdf', name: 'B.pdf' }], onClose: noop, onPick: noop, onPickStream: noop, onRemove: noop,
      onRemoveMany: noop, onClear: noop, onScanAgain: noop, onAllImages: noop, onDownloadSelected: noop,
      onQueueSelected: noop, note: tray.note, onNoteEnd: tray.end, onNoteAction: tray.act, onNoteDismiss: tray.dismiss, onNoteSeen: tray.noteSeen,
      undo: current, onUndo: () => { actions++; setCurrent(null); },
      onUndoDismiss: (expected) => setCurrent((prev) => prev === expected ? null : prev),
    });
  };
  let leaveFiles;
  const Browser = (props) => {
    const [mounted, setMounted] = React.useState(true);
    leaveFiles = () => setMounted(false);
    rootNotice = useEngineNotice().notice;
    rootActions = useEngineActions();
    return mounted ? React.createElement(Screen, props) : null;
  };
  const draw = (open, offer) => React.createElement(Browser, { open, offer });
  const checkCoveredAction = async (label) => {
    const before = actions;
    await app.run(app.find('IconButton', (p) => p.icon === 'filter').onPress);
    const sheet = app.find('Sheet', (p) => p.visible && p.title === app.use('constants/copy').foundTray.sortAndFilter);
    assert.ok(sheet, 'Filters is covering the Files message');
    const covered = app.find('PressableScale', (p) => p.accessibilityLabel === label);
    if (covered) {
      assert.equal(covered.disabled, true, 'a covered ' + label + ' must be disabled');
      assert.equal(covered.onPress, undefined);
    }
    assert.equal(actions, before, 'opening Filters must not revive an exiting ' + label);
    await app.run(sheet.onClose);
  };
  const right = event(90);
  await app.mount(draw(true, undo));
  try {
    const previous = gesture(app);
    const oldUndo = app.find('PressableScale', (p) => p.accessibilityLabel === 'Undo').onPress;
    assert.ok(previous, 'Files Undo is swipeable');
    await begin(app, previous, right);
    await app.show(draw(true, sameUndo));
    await end(app, previous, right);
    await app.run(oldUndo);
    assert.equal(actions, 0, 'a replaced Files Undo is inert');
    await pause(app);
    assert.match(app.text, /Removed from list/, 'the replacement Undo still shows');
    const undoPress = app.find('PressableScale', (p) => p.accessibilityLabel === 'Undo').onPress;
    await end(app, gesture(app), right);
    await checkCoveredAction('Undo');
    await app.show(draw(false, sameUndo));
    await app.show(draw(true, sameUndo));
    const remounted = app.find('PressableScale', (p) => p.accessibilityLabel === 'Undo');
    if (remounted) await app.run(remounted.onPress);
    assert.equal(actions, 0, 'reopening Files cannot revive an accepted Undo');
    await app.run(undoPress);
    await pause(app);
    assert.doesNotMatch(app.text, /Removed from list/);
    assert.equal(actions, 0);

    await app.show(draw(true, { ...undo }));
    await app.run(app.find('PressableScale', (p) => p.accessibilityLabel === 'Undo').onPress);
    assert.equal(actions, 1, 'the next Files Undo works even with the same text');

    const busy = { message: 'Reading page', busy: true };
    const first = { message: 'Retry download', actionLabel: 'Retry', onAction: () => actions++, keep: true };
    await app.run(() => { say(busy, 0); say(first, 8000); });
    assert.match(app.text, /Retry download/, 'a completed note takes priority over a busy note');
    assert.ok(gesture(app));
    await end(app, gesture(app), event(-100));
    await checkCoveredAction('Retry');
    await app.show(draw(false, sameUndo));
    await pause(app, 550);
    assert.equal(rootNotice, null, 'closing during the exit does not replay the dismissed note');
    assert.equal(actions, 1, 'closing with a swiped Retry must not run it');

    await app.show(draw(true, null));
    await app.run(() => say(busy, 0));
    assert.match(app.text, /Reading page/);
    assert.equal(gesture(app), undefined, 'work in progress has no swipe');

    const { foundTray } = app.use('constants/copy');
    const close = app.find('IconButton', (props) => props.accessibilityLabel === foundTray.close);
    assert.ok(close?.pressableRef, 'Files Close is a stable focus target');
    close.pressableRef.current = { nativeHandle: 42 };
    const dismissByTalkBack = async () => {
      await app.run(() => say({ ...first }, 8000));
      const message = app.find('Text', (p) => p.children === first.message);
      const queued = app.find('PressableScale', (p) => p.accessibilityLabel === 'Retry').onPress;
      await app.run(() => {
        message.onAccessibilityAction({ nativeEvent: { actionName: 'dismiss' } });
        queued();
      });
      assert.equal(actions, 1, 'a queued Files Retry is inert before React commits Dismiss');
    };
    const focused = () => app.asides.filter(([name]) => name === 'focus');
    await dismissByTalkBack();
    await pause(app);
    assert.deepEqual(focused(), [['focus', 42]], 'accessible dismissal hands focus to the sheet header');
    const search = app.find('IconButton', (props) => props.accessibilityLabel === foundTray.searchButton);
    await app.run(() => search.onPress());
    assert.equal(app.find('IconButton', (props) => props.accessibilityLabel === foundTray.close), undefined, 'the search header replaces the normal header');
    const closeSearch = app.find('IconButton', (props) => props.accessibilityLabel === foundTray.closeSearch);
    assert.ok(closeSearch?.pressableRef, 'Close search is a stable focus target');
    closeSearch.pressableRef.current = { nativeHandle: 43 };
    await dismissByTalkBack();
    await pause(app);
    assert.deepEqual(focused(), [['focus', 42], ['focus', 43]], 'accessible dismissal hands focus to Close search while searching');
    await dismissByTalkBack();
    await app.show(draw(false, null));
    await pause(app);
    assert.deepEqual(focused(), [['focus', 42], ['focus', 43]], 'a closing sheet does not reclaim focus');
    await app.show(draw(true, null));
    await app.run(() => say({ ...first }, 8000));
    await app.show(draw(false, null));
    await pause(app, 500);
    assert.equal(rootNotice?.actionLabel, 'Retry', 'untouched Files Retry transfers to the root');
    const rootRetry = rootNotice.onAction;
    await app.run(() => { rootRetry(); rootRetry(); });
    assert.equal(actions, 2, 'the handed-over Retry runs once');
    await app.run(() => rootActions.showNotice({ message: 'Another error', error: true }, 8000));
    await app.run(() => rootActions.dismissNotice(rootNotice.id));
    assert.equal(rootNotice, null, 'the used Retry cannot return from the root queue');

    await app.show(draw(true, null));
    await app.run(() => say({ ...first, onAction: () => { actions++; leaveFiles(); } }, 8000));
    const retry = app.find('PressableScale', (p) => p.accessibilityLabel === 'Retry').onPress;
    await app.run(() => { retry(); retry(); });
    assert.equal(actions, 3, 'tapping Retry twice before Files closes runs it only once');
    await pause(app, 500);
    assert.equal(rootNotice, null, 'an acted-on Files note cannot come back after closing');
  } finally {
    await app.unmount();
  }
}

async function runBrowserUndo() {
  let finishCleanup;
  const isolation = new Promise(resolve => { finishCleanup = resolve; });
  const app = mountHarness(false, {
    engine: { browserPrivateIsolation: () => isolation },
    stubs: {
      'components/browser/AddressSwipe': { AddressSwipe: ({ children }) => children },
      'components/browser/FoundTray': { FoundTray: (props) => app.React.createElement(app.primitive('FilesTray'), props) },
    },
  });
  const Browser = app.use('app/browser').default;
  const { getTabData, notifyTabData } = app.use('utils/browser/tabData');
  const tray = () => app.find('FilesTray');
  await app.mount(app.React.createElement(Browser));
  try {
    assert.equal(tray(), undefined, 'Files stays hidden while the previous browser session is being cleaned up');
    await app.run(() => finishCleanup({ ok: true, profiles: true, ready: true }));
    assert.ok(tray()?.tab, 'Files belongs to a restored tab once the native cleanup check succeeds');
    const tab = getTabData(tray().tab);
    await app.run(() => {
      tab.found = ['a', 'b', 'c'].map((id) => ({
        id, url: 'https://example.org/' + id + '.pdf', name: id + '.pdf',
        ext: 'pdf', kind: 'document', size: 100, source: 'page',
      }));
      notifyTabData();
    });
    await app.run(() => tray().onRemove(tab.found[0]));
    const oldUndo = tray().onUndo;
    assert.deepEqual(tray().undo.ids, ['a']);
    await app.run(() => {
      tray().onRemove(tab.found[1]);
      oldUndo();
    });
    assert.deepEqual([...tab.dismissed], ['a', 'b'], 'a queued Undo cannot restore an older file after replacement');
    assert.deepEqual(tray().undo.ids, ['b']);
    const currentUndo = tray().onUndo;
    await app.run(() => { currentUndo(); currentUndo(); });
    assert.deepEqual([...tab.dismissed], ['a'], 'the current Undo restores only its own file');
    assert.equal(tray().undo, null);
  } finally {
    await app.unmount();
  }
}

async function runDetail() {
  const id = 'a'.repeat(40);
  const folder = '/storage/emulated/0/Download/Maglev';
  const snap = { id, infoHash: id, name: 'Film', state: 'DOWNLOADING', progress: 0.4, totalBytes: 1000, includedBytes: 1000, downloadedBytes: 400, progressBytes: 400, uploadedBytes: 0, downloadSpeedBytes: 100, uploadSpeedBytes: 0, peersConnected: 4, peersTotal: 9, seedsConnected: 2, eta: 900, error: null, outputFolder: folder, savePath: folder, addedAt: 0, fileCount: 1, trackers: [] };
  const files = [{ index: 0, path: 'Film.mp4', name: 'Film.mp4', length: 1000, progressBytes: 0, priority: 'normal' }];
  const app = mountHarness(false, { params: { id }, engine: {
    getDetail: async () => ({ ok: true, snapshot: snap, files, peers: [], trackers: [], pieceCount: 1, pieceLength: 1000 }),
  }, stubs: {
    'components/detail/DoneActions': {
      OpenFolderButton: (props) => app.React.createElement(app.primitive('OpenFolderButton'), props),
      DoneActions: () => null,
    },
    'components/detail/sheets': {
      FileActionsSheet: (props) => app.React.createElement(app.primitive('FileActionsSheet'), props),
      RemoveFilesSheet: () => null,
      SavedTorrentSheet: () => null,
    },
  } });
  const { React } = app;
  const Detail = app.use('app/torrent/[id]').default;
  await app.mount(React.createElement(Detail));
  try {
    const fileActions = app.find('FileActionsSheet');
    assert.ok(fileActions?.onNotice, 'detail mounted with its file action sheet');
    const show = () => fileActions.onNotice('Local notice');
    await app.run(show);
    const old = gesture(app);
    assert.ok(old, 'detail notice has a pan recognizer');
    await end(app, old, event(-90));
    await app.run(show);
    await pause(app);
    assert.match(app.text, /Local notice/, 'old detail exit leaves the same-text replacement');
    await end(app, gesture(app), event(90));
    await pause(app);
    assert.doesNotMatch(app.text, /Local notice/);

    const folderAction = app.find('OpenFolderButton');
    let opened = 0;
    const offer = () => folderAction.onNotice({ tone: 'info', text: 'Saved here', actionLabel: 'Open', onAction: () => opened++ });
    const open = () => app.find('Pressable', (p) => p.accessibilityLabel === 'Open').onPress;
    for (const kind of ['accessibility', 'button']) {
      await app.run(offer);
      const message = app.find('Text', (p) => p.children === 'Saved here');
      const close = app.find('Pressable', (p) => p.accessibilityLabel === 'Dismiss');
      const queued = open();
      await app.run(() => {
        if (kind === 'button') close.onPress();
        else message.onAccessibilityAction({ nativeEvent: { actionName: 'dismiss' } });
        queued();
      });
      assert.equal(opened, 0, kind + ' Dismiss rejects a queued action in detail');
      assert.doesNotMatch(app.text, /Saved here/);
    }
    for (const replace of [show, offer]) {
      await app.run(offer);
      const stale = open();
      await app.run(() => { replace(); stale(); });
      assert.equal(opened, 0, 'replacing an offer immediately invalidates its action');
      assert.match(app.text, replace === show ? /Local notice/ : /Saved here/);
    }
    const fresh = open();
    await app.run(() => { fresh(); fresh(); });
    assert.equal(opened, 1, 'a replacement action can run only once');
    assert.doesNotMatch(app.text, /Saved here/);
  } finally {
    await app.unmount();
  }
}

(async () => {
  await runQueuedPress(false);
  await runQueuedPress(true);
  await runRoot(false);
  await runRoot(true);
  await runFound();
  await runDetail();
  await runBrowserUndo();
  console.log('PASS mounted root, detail and Files notice dismissal');
})().catch((error) => { console.error(error); process.exitCode = 1; });
