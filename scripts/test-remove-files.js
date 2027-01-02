#!/usr/bin/env node
// Remove files machine. One assertion per row of the transition table, on {kind, effects}.
// Needs Node 22.18+ (runs the TypeScript sources directly via type stripping).
process.removeAllListeners('warning');

let passed = 0;
let failed = 0;

function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

async function main() {
  const m = await import('../components/detail/removeFilesMachine.ts');
  const idle = m.REMOVE_FILES_INITIAL;
  const selection = { id: 'original', transferInstance: 'instance-1', files: [
    { index: 1, path: 'original/one' },
    { index: 2, path: 'original/two' },
  ] };
  const confirming = { kind: 'confirming', target: selection, bytes: 1024 };
  const removing = { kind: 'removing', target: selection, bytes: 1024 };
  const failedState = { kind: 'failed', target: selection, bytes: 1024, error: 'x' };
  const done = { kind: 'done', target: null, bytes: 0, freed: 1 };
  const req = (indices) => ({ type: 'REQUEST', target: { ...selection, files: indices.map((index) => ({ index, path: `original/${index}` })) }, bytes: 1024 });
  // Compare only {kind, effects}, as the spec's tests require.
  const snap = (state, event) => {
    const r = m.removeFilesStep(state, event);
    return JSON.stringify({ kind: r.state.kind, effects: r.effects });
  };
  const expectStep = (name, state, event, kind, effects) =>
    check(name, snap(state, event) === JSON.stringify({ kind, effects }), snap(state, event));

  expectStep('idle + REQUEST with no indices stays idle', idle, req([]), 'idle', []);
  // Every included file may be removed: the torrent stays with all files skipped, so the sheet opens as usual.
  expectStep('idle + REQUEST covering every included file opens the confirm sheet', idle, req([1, 2, 3]), 'confirming', [{ type: 'openSheet' }]);
  expectStep('idle + REQUEST opens the confirm sheet', idle, req([1, 2]), 'confirming', [{ type: 'openSheet' }]);

  // A skipped file that still holds bytes on disk is removable; one with nothing on disk gets a notice.
  const files = [
    { index: 0, path: 'folder/0', progressBytes: 100, priority: 'normal' },
    { index: 1, path: 'folder/1', progressBytes: 100, priority: 'normal' },
    { index: 2, path: 'folder/2', progressBytes: 0, onDiskBytes: 5535040, priority: 'skip' }, // preallocated .ogg
    { index: 3, path: 'folder/3', progressBytes: 0, onDiskBytes: 0, priority: 'skip' },
  ];
  const skippedWithData = m.buildRemoveRequest(selection, files, [2]);
  check('skipped file with bytes on disk is requested', skippedWithData.target?.files.map((f) => f.index).join() === '2' && skippedWithData.bytes === 5535040);
  expectStep('idle + REQUEST for a preallocated skipped file opens the sheet', idle, skippedWithData, 'confirming', [{ type: 'openSheet' }]);
  const skippedEmpty = m.buildRemoveRequest(selection, files, [3]);
  check('skipped file with nothing on disk is dropped', skippedEmpty.target?.files.length === 0 && skippedEmpty.requested === 1);
  expectStep('idle + REQUEST with only empty skipped files shows a notice', idle, skippedEmpty, 'idle', [
    { type: 'notice', text: m.NOTHING_TO_REMOVE, tone: 'info' },
  ]);
  const mixed = m.buildRemoveRequest(selection, files, [0, 2, 3]);
  check('mixed pick keeps the included file and the skipped one with data', mixed.target?.files.map((f) => f.index).join() === '0,2');
  expectStep('removing both included files and a skipped one opens the sheet', idle, m.buildRemoveRequest(selection, files, [0, 1, 2]), 'confirming', [
    { type: 'openSheet' },
  ]);
  expectStep('removing a skipped file plus one of two included files is fine', idle, m.buildRemoveRequest(selection, files, [0, 2]), 'confirming', [
    { type: 'openSheet' },
  ]);

  const staleNotice = { type: 'notice', text: m.STALE_FILE_SELECTION, tone: 'danger' };
  expectStep('a missing instance cannot open a destructive confirmation', idle,
    m.buildRemoveRequest({ id: 'original' }, files, [1]), 'idle', [staleNotice]);
  expectStep('one missing file refuses the whole selection', idle,
    m.buildRemoveRequest(selection, files, [0, 99]), 'idle', [staleNotice]);
  const originalReq = m.buildRemoveRequest(selection, files, [1]);
  const opened = m.removeFilesStep(idle, originalReq).state;
  files[1].path = 'new/path';
  selection.transferInstance = 'replacement-instance';
  check('confirmation keeps the original path and instance across detail refresh',
    m.removeFilesStep(opened, { type: 'CONFIRM', target: opened.target }).effects[0]?.target?.files[0]?.path === 'folder/1' &&
    m.removeFilesStep(opened, { type: 'CONFIRM', target: opened.target }).effects[0]?.target?.transferInstance === 'instance-1');
  selection.transferInstance = 'instance-1';

  expectStep('confirming + CANCEL closes to idle', confirming, { type: 'CANCEL' }, 'idle', [{ type: 'closeSheet' }]);
  expectStep('confirming + CONFIRM calls removeFiles', confirming, { type: 'CONFIRM', target: selection }, 'removing', [
    { type: 'call', fn: 'removeFiles', target: selection },
  ]);

  expectStep('a delayed confirmation cannot approve a new selection', confirming,
    { type: 'CONFIRM', target: { ...selection } }, 'confirming', []);
  expectStep('removing + CANCEL is ignored', removing, { type: 'CANCEL' }, 'removing', []);
  expectStep('removing + RESULT_OK shows the freed notice', removing, { type: 'RESULT_OK', freedBytes: 1.2 * 1024 ** 3 }, 'done', [
    { type: 'closeSheet' },
    { type: 'clearSelection' },
    { type: 'notice', text: 'Freed 1.2 GB.', tone: 'info' },
    { type: 'haptic', style: 'success' },
  ]);
  expectStep('removing + RESULT_ERR shows the failed state', removing, { type: 'RESULT_ERR', code: 'INVALID_STATE', message: 'busy' }, 'failed', [
    { type: 'haptic', style: 'warning' },
  ]);
  check(
    'removing + RESULT_ERR INVALID_STATE stores the mapped copy',
    m.removeFilesStep(removing, { type: 'RESULT_ERR', code: 'INVALID_STATE', message: 'busy' }).state.error ===
      'Wait until the move or check finishes.',
  );

  expectStep('failed + CONFIRM calls removeFiles again', failedState, { type: 'CONFIRM', target: selection }, 'removing', [
    { type: 'call', fn: 'removeFiles', target: selection },
  ]);
  expectStep('failed + CANCEL closes to idle', failedState, { type: 'CANCEL' }, 'idle', [{ type: 'closeSheet' }]);

  expectStep('done + NOTICE_SHOWN returns to idle', done, { type: 'NOTICE_SHOWN' }, 'idle', []);

  check('IO_ERROR copy', m.removeErrorCopy('IO_ERROR', 'x') === "Couldn't delete the files. Check the folder still exists.");
  check('NOT_FOUND copy', m.removeErrorCopy('NOT_FOUND', 'x') === 'This torrent is gone.');
  const some = 'Maglev deleted some of these files, but needs access to all files for the rest.';
  check('a whole torrent that was refused says what the engine says', m.refusedRemoval({ ok: false, code: 'ALL_FILES_ACCESS_OFF', message: some }) === some);
  check('any other failure keeps the usual text', m.refusedRemoval({ ok: false, code: 'IO_ERROR', message: 'x' }) === null && m.refusedRemoval({ ok: true }) === null);
  check('other codes show the native message', m.removeErrorCopy('UNSUPPORTED', 'Native text') === 'Native text');

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main();
