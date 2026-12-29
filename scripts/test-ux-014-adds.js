#!/usr/bin/env node
/** 0.14 add-flow contract: one global notice host, mobile-data note and folder row in browser sheets,
 *  add-download keeps the pasted link when the quality sheet is dismissed, one-tap add note, titles. */
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const { addCopy } = require('../constants/addCopy.ts');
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
check(!/title="Add download"/.test(add) && /title=\{addCopy\.addLink\}/.test(add) && addCopy.addLink === 'Add a link', 'add-download title is "Add a link"');
check(/title=\{params\.multiple \? addMenu\.multipleTitle : addCopy\.addLink\}/.test(read('app/add-torrent.tsx')) && addCopy.addLink === 'Add a link', 'add-torrent entry title is "Add a link"');


// The "added" notice: a small pill that is tapped or swiped away, for about 3 seconds (longer with a screen reader).
const src = (p) => (fs.existsSync(path.join(root, p)) ? read(p) : '');
const pill = src('components/ui/ViewNotice.tsx');
const swipe = src('components/ui/SwipeNotice.tsx');
const ctx = read('context/EngineContext.tsx');
check(/notice\.brief && notice\.onAction/.test(host) && /<ViewNotice\s+key=\{notice\.id\}/.test(host), 'NoticeHost draws a brief notice as a ViewNotice, one per notice');
check(/noticeDismissAccessibility\(dismissNow\)/.test(pill) && /<SwipeNotice/.test(pill) && /usePanGesture/.test(swipe) && /useMotion\(\)/.test(swipe) && /minHeight: touch\.min/.test(pill), 'ViewNotice: swipe, TalkBack dismiss, reduced motion, 44 pt target');
check(/if \(e\.canceled \|\| !swipeDismisses\(/.test(swipe), 'ViewNotice: a drag Android cancels puts the notice back, however far it went');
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
  check(lift(80, 44, [{ low: 76, high: 120 }], 8) === 128, 'it goes above a bar at its height');
  check(lift(80, 44, [{ low: 300, high: 344 }], 8) === 80, 'a button dragged higher up moves nothing');
  check(lift(80, 44, [{ low: 0, high: 60 }], 8) === 80, 'something wholly below moves nothing');
  check(lift(80, 44, [{ low: 128, high: 172 }], 8) === 180, 'a button just above, inside the gap, is cleared too');
  check(lift(80, 90, [{ low: 160, high: 204 }], 8) === 212, 'a tall notice (large text) is measured, not assumed');
  check(lift(80, 44, [{ low: 150, high: 200 }, { low: 76, high: 120 }], 8) === 208, 'lifting past one does not land on the next');
  check(lift(80, 90, [{ low: 160, high: 204 }], 8, 250) === 160, 'a short window: the whole notice stays below the status bar');
  check(lift(80, 90, [], 8, 60) === 0, 'a window shorter than the notice keeps it at the bottom edge');
  check(/noticeBottom\([^;]*window\.height - insets\.top/.test(host), 'NoticeHost gives the window top as the limit');
  check(/const hint = notice \? null : due;/.test(read('components/browser/FilesButton.tsx')), 'the found-files hint waits while a notice shows');
  // Measuring: the old places stay until every answer is in, then change once.
  {
    const shown = [];
    let kept = [];
    const timers = [];
    const look = v?.noticeLooks?.((next) => { const k = v.keepSpans(kept, next); if (k !== kept) shown.push(k); kept = k; }, (fn) => timers.push(fn));
    const asked = [];
    const read = (report) => asked.push(report);
    const a = { low: 76, high: 120 };
    const b = { low: 200, high: 240 };
    if (look) {
      look()([read, read]);
      asked[0](a);
      check(shown.length === 0, 'one answer of two moves nothing yet');
      asked[1](b);
      check(shown.length === 1 && shown[0].length === 2, 'all answers in: the places are set once');
      look()([read, read]);
      asked[2](b);
      check(kept.length === 2, 'measuring again keeps the place meanwhile');
      asked[3](a);
      check(shown.length === 1, 'the same places in another order change nothing');
      look()([read, read]);
      asked[4](a);
      timers.at(-1)();
      check(shown.length === 2 && kept.length === 1, 'a view that never answers does not block the others');
      const old = look();
      old([read]);
      const slow = asked.at(-1);
      const beforeHost = look();
      look()([read]);
      asked.at(-1)(b);
      slow(a);
      beforeHost([read]);
      timers.forEach((t) => t());
      check(kept.length === 1 && kept[0].low === 200, 'an answer to an older look is ignored');
    } else check(false, 'noticeLooks collects the answers (re-measure, silent view, stale answer)');
  }
  check(/noticeLooks\(/.test(host) && /keepSpans\(/.test(host) && /opacity/.test(host), 'NoticeHost measures in one go and stays unseen until it has');
  check(/noticeBottom\(/.test(host) && /noticeObstacleReads\(/.test(host), 'NoticeHost asks what floats at its height');
  for (const f of ['components/transfers/BulkBar.tsx', 'app/browser-bookmarks.tsx'])
    check(/useNoticeObstacle\(/.test(read(f)), `${f} tells the notice where it is`);
  // A floating button moves up instead, so the notice keeps its place.
  const up = v?.liftOverNotice ?? (() => NaN);
  const note = { top: 700, bottom: 744 };
  check(up({ top: 688, bottom: 744 }, note, 8) === 52, 'a button beside the notice goes above it');
  check(up({ top: 688, bottom: 744 }, null, 8) === 0, 'and comes back when it goes');
  check(up({ top: 300, bottom: 348 }, note, 8) === 0 && up({ top: 760, bottom: 808 }, note, 8) === 0, 'a button higher up or lower down stays');
  check(up({ top: 646, bottom: 694 }, note, 8) === 2, 'a button just above keeps the gap');
  check(up({ top: 688, bottom: 744 }, note, 8, 660) === 28, 'it never leaves the page area');
  for (const f of ['components/browser/FilesButton.tsx', 'components/FloatingActionButton.tsx'])
    check(/useNoticeLift\(/.test(read(f)) && !/useNoticeObstacle/.test(read(f)), `${f} moves up for the notice`);
  check(/noticeIsAt\(null\)/.test(host) && /if \(!settled\) return;/.test(host), 'NoticeHost says where the notice is once its place is final');
  if (failed) { console.log(`${failed} failed`); process.exit(1); }
  console.log('all ok');
})();
