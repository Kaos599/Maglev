#!/usr/bin/env node
/** 0.14 add-flow contract: one global notice host, mobile-data note and folder row in browser sheets,
 *  add-download keeps the pasted link when the quality sheet is dismissed, one-tap add note, titles. */
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let failed = 0;
const check = (ok, msg) => {
  if (ok) console.log(`ok   ${msg}`);
  else { failed++; console.log(`FAIL ${msg}`); }
};

const layout = read('app/_layout.tsx');
const host = fs.existsSync(path.join(root, 'components/ui/NoticeHost.tsx')) ? read('components/ui/NoticeHost.tsx') : '';
check(/NoticeHost/.test(layout) && /<NoticeHost/.test(layout), '_layout renders <NoticeHost />');
check(/useEngineNotice/.test(host) && /<Banner/.test(host) && /dismissNotice/.test(host) && /actionLabel/.test(host) && /onAction/.test(host),
  'NoticeHost reads the engine notice and renders a Banner with action and dismiss');
check(/useSafeAreaInsets/.test(host), 'NoticeHost is safe-area aware');

check(!fs.existsSync(path.join(root, 'components/browser/SaveToRow.tsx')) && !fs.existsSync(path.join(root, 'components/add/SaveToRow.tsx')), 'the global-picker SaveToRow is gone');
for (const f of ['components/browser/FoundDownload.tsx', 'components/browser/StreamSheet.tsx']) {
  const s = read(f);
  check(/mobileDataLine/.test(s) && /onMeteredNetwork/.test(s) && /wifiOnly/.test(s), `${f} shows the mobile-data note`);
  // Both browser sheets choose a folder for this download only (the shared Save to card); neither calls the global picker.
  check(/<SaveToCard/.test(s) && !/pickDownloadFolder/.test(s), `${f} has a one-download Save to choice`);
}

const add = read('app/add-download.tsx');
const sheet = add.match(/<StreamSheet[\s\S]*?\/>\s*\n/);
check(!!sheet && !/onClose=\{[^}]*close\(\)/.test(sheet[0]), 'add-download: dismissing the quality sheet does not call close()');
check(!!sheet && /onStarted=/.test(sheet[0]), 'add-download: a started stream still leaves the screen');
check(!/title="Add download"/.test(add) && /title="Add a link"/.test(add), 'add-download title is "Add a link"');
check(/: 'Add a link'/.test(read('app/add-torrent.tsx')), 'add-torrent entry title is "Add a link"');


// The "added" notice: a small pill that is tapped or swiped away, for about 3 seconds (longer with a screen reader).
const src = (p) => (fs.existsSync(path.join(root, p)) ? read(p) : '');
const pill = src('components/ui/ViewNotice.tsx');
const ctx = read('context/EngineContext.tsx');
check(/notice\.brief && notice\.onAction/.test(host) && /<ViewNotice\s+key=\{notice\.id\}/.test(host), 'NoticeHost draws a brief notice as a ViewNotice, one per notice');
check(/accessibilityActions=/.test(pill) && /usePanGesture/.test(pill) && /useMotion\(\)/.test(pill) && /minHeight: touch\.min/.test(pill), 'ViewNotice: swipe, TalkBack dismiss, reduced motion, 44 pt target');
check(/next\.brief/.test(ctx) && /viewNoticeMs\(/.test(ctx) && /screenReaderChanged/.test(ctx), 'EngineContext times a brief notice and follows the screen reader');
check((src('utils/queueNotice.ts').match(/brief: true/g) || []).length === 2, 'the shared added and queued notices are brief');
check((read('components/browser/FoundDownload.tsx').match(/brief: true/g) || []).length === 3, 'FoundDownload: its 3 success notices are brief');
check(/showNotice\(queuedNotice\(\)\)/.test(read('components/browser/StreamSheet.tsx')) && /addedToTransfers, \.\.\.toTransfers/.test(read('components/browser/StreamSheet.tsx')), 'StreamSheet raises the shared brief notices');

(async () => {
  const v = await import('../utils/viewNotice.ts').catch(() => null);
  check(!!v && v.viewNoticeMs(3000, false) === 3000, 'a brief notice stays 3 s');
  check(!!v && v.viewNoticeMs(3000, true) === 10000, 'with a screen reader it stays 10 s');
  check(!!v && v.viewNoticeMs(30000, false) === 30000 && v.viewNoticeMs(30000, true) === 30000, "Android's own longer timeout wins");
  check(!!v && v.viewNoticeMs(undefined, false) === 3000 && v.viewNoticeMs(NaN, false) === 3000, 'an unreadable timeout gives 3 s');
  check(!!v && v.swipeDismisses(80, 0) && v.swipeDismisses(-80, 0) && v.swipeDismisses(20, 900), 'a long or quick swipe either way dismisses');
  check(!!v && !v.swipeDismisses(20, 100) && !v.swipeDismisses(20, -900), 'a short slow drag, or a flick back, stays');
  const { oneTapAddNote } = await import('../utils/addChecks.ts');
  check(oneTapAddNote({ sizeBytes: 5e9, onMetered: false, wifiOnly: false }) === null, 'oneTapAddNote: on Wi-Fi gives no note');
  check(oneTapAddNote({ sizeBytes: 5e9, onMetered: true, wifiOnly: true }) === 'This waits for Wi-Fi.', 'oneTapAddNote: metered + Wi-Fi only waits');
  check(/mobile data/.test(oneTapAddNote({ sizeBytes: 1.5e9, onMetered: true, wifiOnly: false }) || ''), 'oneTapAddNote: metered shows size line');
  check(oneTapAddNote({ sizeBytes: null, onMetered: true, wifiOnly: false }) === null, 'oneTapAddNote: unknown size gives no note');
  check(read('utils/addChecks.ts').includes('mobileDataLine'), 'oneTapAddNote reuses mobileDataLine');
  // Where the notice sits: above anything floating at its height. All in dp above the bottom of the window.
  const lift = v?.noticeBottom ?? (() => NaN);
  check(lift(80, 44, [], 8) === 80, 'nothing floating: the notice keeps its place');
  check(lift(80, 44, [{ low: 76, high: 120 }], 8) === 128, 'it goes above the Files button or add button at its height');
  check(lift(80, 44, [{ low: 300, high: 344 }], 8) === 80, 'a button dragged higher up moves nothing');
  check(lift(80, 44, [{ low: 0, high: 60 }], 8) === 80, 'something wholly below moves nothing');
  check(lift(80, 44, [{ low: 128, high: 172 }], 8) === 180, 'a button just above, inside the gap, is cleared too');
  check(lift(80, 90, [{ low: 160, high: 204 }], 8) === 212, 'a tall notice (large text) is measured, not assumed');
  check(lift(80, 44, [{ low: 150, high: 200 }, { low: 76, high: 120 }], 8) === 208, 'lifting past one does not land on the next');
  check(/noticeBottom\(/.test(host) && /readNoticeObstacles\(/.test(host), 'NoticeHost asks what floats at its height');
  for (const f of ['components/browser/FilesButton.tsx', 'components/FloatingActionButton.tsx', 'components/transfers/BulkBar.tsx'])
    check(/useNoticeObstacle\(/.test(read(f)), `${f} tells the notice where it is`);
  if (failed) { console.log(`${failed} failed`); process.exit(1); }
  console.log('all ok');
})();
