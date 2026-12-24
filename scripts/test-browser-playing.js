#!/usr/bin/env node
// Now-playing state on detected media icons (#1063).
// Needs Node 22.18+ (runs TypeScript source directly).
process.removeAllListeners('warning');
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

let failed = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok   ${name}`);
  } catch (e) {
    failed++;
    console.error(`  FAIL ${name} (${e.message})`);
  }
}

function runSniffScript(sniffJs, els, readyState = 'complete', opts = {}) {
  const sent = [];
  const listeners = {};
  const winListeners = {};
  const observers = [];
  const timers = [];
  // Ready and gone are the frame's own channel messages. The checks below read playback reports.
  const channel = { postMessage: (m) => { const o = JSON.parse(m); if (o.t) sent.push(o); } };
  const win = {
    maglevSniff: channel,
    addEventListener(type, fn, capture) {
      assert.strictEqual(capture, true, `window listener for ${type} must use capture phase`);
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
  };
  const doc = {
    baseURI: 'https://site.test/watch/1',
    readyState,
    documentElement: opts.documentElement || {},
    addEventListener(type, fn, capture) {
      assert.strictEqual(capture, true, `listener for ${type} must use capture phase`);
      (listeners[type] = listeners[type] || []).push(fn);
    },
    querySelectorAll(sel) {
      assert.strictEqual(sel, 'video,audio');
      return els;
    },
  };
  class FakeMutationObserver {
    constructor(cb) {
      this.cb = cb;
      observers.push(this);
    }
    observe() {}
  }
  const fakeSetTimeout = (fn) => {
    timers.push(fn);
    return timers.length;
  };
  const body = sniffJs
    .replace(/\$obj/g, 'maglevSniff')
    .replace(/\$MAX_PER_FRAME/g, '50')
    .replace(/\$MAX_PROBES/g, '40')
    .replace(/\$PROBE_CONCURRENCY/g, '3')
    .replace(/\$PROBE_TIMEOUT_MS/g, '4000');
  new Function('window', 'document', 'URL', 'MutationObserver', 'PerformanceObserver', 'PerformanceResourceTiming', 'fetch', 'AbortController', 'setTimeout', 'clearTimeout', body)(
    win, doc, URL, FakeMutationObserver, undefined, undefined, undefined, undefined, fakeSetTimeout, () => {},
  );
  // The app binds each frame to its page before the frame may report.
  channel.onmessage?.({ data: 'A' });
  const fire = (type, target) => {
    for (const fn of listeners[type] || []) fn({ type, target });
  };
  const fireWindow = (type) => {
    for (const fn of winListeners[type] || []) fn({ type, isTrusted: true });
  };
  const flushTimers = () => {
    while (timers.length) timers.shift()();
  };
  const stripF = (m) => ({ t: m.t, u: m.u, b: m.b });
  return { sent, sentNoF: () => sent.map(stripF), listeners, winListeners, observers, fire, fireWindow, flushTimers };
}

async function main() {
  const { isItemPlaying } = await import('../components/browser/foundFilter.ts');

  console.log('isItemPlaying');
  check('exact match returns true', () => {
    assert.strictEqual(isItemPlaying({ url: 'https://cdn.test/video.mp4' }, ['https://cdn.test/video.mp4']), true);
  });
  check('normalizes scheme, host, fragment, range and bytes params', () => {
    assert.strictEqual(
      isItemPlaying(
        { url: 'HTTPS://CDN.Test/video.mp4?token=abc&range=0-100#t=12' },
        ['https://cdn.test/video.mp4?token=abc&bytes=0-100'],
      ),
      true,
    );
    assert.strictEqual(
      isItemPlaying(
        { url: 'https://cdn.test/video.mp4?token=abc' },
        ['https://cdn.test/video.mp4?RANGE=0-99&token=abc#frag'],
      ),
      true,
    );
  });
  check('keeps non-range query parameters distinct', () => {
    assert.strictEqual(
      isItemPlaying(
        { url: 'https://cdn.test/video.mp4?token=abc' },
        ['https://cdn.test/video.mp4?token=xyz'],
      ),
      false,
    );
  });
  check('empty list returns false', () => {
    assert.strictEqual(isItemPlaying({ url: 'https://cdn.test/video.mp4' }, []), false);
  });
  check('non-matching and non-http URLs return false', () => {
    assert.strictEqual(isItemPlaying({ url: 'https://cdn.test/a.mp4' }, ['https://cdn.test/b.mp4']), false);
    assert.strictEqual(isItemPlaying({ url: 'blob:https://cdn.test/123' }, ['blob:https://cdn.test/123']), false);
  });

  console.log('StreamSniff.SCRIPT playback tracking');
  const pageScan = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/PageScan.kt');
  const sniffJs = /private fun script\(obj: String\) = """([\s\S]*?)"""/.exec(pageScan)?.[1] ?? '';
  check('tracks play, playing, pause, ended, emptied and deduplicates state', () => {
    const video = {
      tagName: 'VIDEO',
      paused: false,
      ended: false,
      currentSrc: 'https://cdn.test/clip.mp4',
      src: '',
      getAttribute: () => null,
      querySelectorAll: () => [],
    };
    const fake = runSniffScript(sniffJs, [video]);
    for (const ev of ['play', 'playing', 'pause', 'ended', 'emptied']) {
      assert.ok((fake.listeners[ev] || []).length > 0, `missing listener for ${ev}`);
    }
    fake.fire('play', video);
    fake.fire('playing', video);
    assert.deepStrictEqual(fake.sentNoF(), [{ t: 'p', u: ['https://cdn.test/clip.mp4'], b: false }]);
    assert.ok(typeof fake.sent[0].f === 'string' && fake.sent[0].f.length > 0, 'missing frame id f');
    video.paused = true;
    fake.fire('pause', video);
    assert.deepStrictEqual(fake.sentNoF(), [
      { t: 'p', u: ['https://cdn.test/clip.mp4'], b: false },
      { t: 'p', u: [], b: false },
    ]);
    assert.strictEqual(fake.sent[0].f, fake.sent[1].f, 'frame id must stay stable within a document');
  });
  check('currentSrc takes priority over attr src and fallback <source> children', () => {
    const chosen = {
      tagName: 'VIDEO',
      paused: false,
      ended: false,
      currentSrc: 'https://cdn.test/chosen.mp4',
      src: 'https://cdn.test/attr-fallback.mp4',
      getAttribute: (a) => (a === 'src' ? 'https://cdn.test/attr-fallback.mp4' : null),
      querySelectorAll: (sel) => (sel === 'source'
        ? [
          { getAttribute: (a) => (a === 'src' ? 'https://cdn.test/chosen.mp4' : null) },
          { getAttribute: (a) => (a === 'src' ? 'https://cdn.test/unused.webm' : null) },
        ]
        : []),
    };
    const fake = runSniffScript(sniffJs, [chosen]);
    assert.deepStrictEqual(fake.sentNoF(), [{ t: 'p', u: ['https://cdn.test/chosen.mp4'], b: false }]);
  });
  check('resolves relative <source src> and detects blob playback', () => {
    const audio = {
      tagName: 'AUDIO',
      paused: false,
      ended: false,
      currentSrc: '',
      src: '',
      getAttribute: () => null,
      querySelectorAll: (sel) => (sel === 'source' ? [{ getAttribute: (a) => (a === 'src' ? '/audio/track.mp3' : null) }] : []),
    };
    const blobVideo = {
      tagName: 'VIDEO',
      paused: false,
      ended: false,
      currentSrc: 'blob:https://site.test/abc',
      src: '',
      getAttribute: () => null,
      querySelectorAll: () => [],
    };
    const fake = runSniffScript(sniffJs, [audio, blobVideo]);
    fake.fire('playing', audio);
    assert.deepStrictEqual(fake.sentNoF(), [{ t: 'p', u: ['https://site.test/audio/track.mp3'], b: true }]);
    fake.fire('ended', audio);
    assert.deepStrictEqual(fake.sentNoF()[1], { t: 'p', u: [], b: true });
  });
  check('pagehide and DOM removal clear active playback', () => {
    const video = {
      tagName: 'VIDEO',
      isConnected: true,
      paused: false,
      ended: false,
      currentSrc: 'https://cdn.test/live.mp4',
      src: '',
      getAttribute: () => null,
      querySelectorAll: () => [],
    };
    const fakeHide = runSniffScript(sniffJs, [video]);
    assert.deepStrictEqual(fakeHide.sentNoF(), [{ t: 'p', u: ['https://cdn.test/live.mp4'], b: false }]);
    fakeHide.fireWindow('pagehide');
    assert.deepStrictEqual(fakeHide.sentNoF(), [
      { t: 'p', u: ['https://cdn.test/live.mp4'], b: false },
      { t: 'p', u: [], b: false },
    ]);
    // Second pagehide while idle sends nothing extra.
    fakeHide.fireWindow('pagehide');
    assert.strictEqual(fakeHide.sent.length, 2);

    const els = [video];
    const fakeRemove = runSniffScript(sniffJs, els);
    assert.strictEqual(fakeRemove.sent.length, 1);
    els.length = 0;
    fakeRemove.observers[0].cb([{ removedNodes: [video] }]);
    fakeRemove.flushTimers();
    assert.deepStrictEqual(fakeRemove.sentNoF()[1], { t: 'p', u: [], b: false });
  });
  check('__maglev_recheck_playing forces a fresh report even when state is unchanged', () => {
    const video = {
      tagName: 'VIDEO',
      isConnected: true,
      paused: false,
      ended: false,
      currentSrc: 'https://cdn.test/spa.mp4',
      src: '',
      getAttribute: () => null,
      querySelectorAll: () => [],
    };
    const fake = runSniffScript(sniffJs, [video]);
    assert.strictEqual(fake.sent.length, 1);
    fake.fire('play', video);
    assert.strictEqual(fake.sent.length, 1, 'duplicate play should be suppressed');
    fake.fire('__maglev_recheck_playing');
    assert.strictEqual(fake.sent.length, 2, 'recheck event must force resend');
    assert.deepStrictEqual(fake.sentNoF()[1], { t: 'p', u: ['https://cdn.test/spa.mp4'], b: false });
  });
  check('caps reported URLs at 10 per frame', () => {
    const many = Array.from({ length: 14 }, (_, i) => ({
      tagName: 'VIDEO',
      paused: false,
      ended: false,
      currentSrc: `https://cdn.test/v${i}.mp4`,
      src: '',
      getAttribute: () => null,
      querySelectorAll: () => [],
    }));
    const fake = runSniffScript(sniffJs, many);
    fake.fire('play', many[0]);
    assert.strictEqual(fake.sent.length, 1);
    assert.strictEqual(fake.sent[0].u.length, 10);
  });
  check('ignores detached elements and detects already-autoplaying media', () => {
    const detached = {
      tagName: 'VIDEO',
      isConnected: false,
      paused: false,
      ended: false,
      currentSrc: 'https://cdn.test/detached.mp4',
      src: '',
      getAttribute: () => null,
      querySelectorAll: () => [],
    };
    const active = {
      tagName: 'VIDEO',
      isConnected: true,
      paused: false,
      ended: false,
      currentSrc: 'https://cdn.test/auto.mp4',
      src: '',
      getAttribute: () => null,
      querySelectorAll: () => [],
    };
    const none = runSniffScript(sniffJs, [detached], 'complete');
    assert.deepStrictEqual(none.sent, []);
    const immediate = runSniffScript(sniffJs, [detached, active], 'complete');
    assert.deepStrictEqual(immediate.sentNoF(), [{ t: 'p', u: ['https://cdn.test/auto.mp4'], b: false }]);
    const deferred = runSniffScript(sniffJs, [detached, active], 'loading');
    assert.deepStrictEqual(deferred.sent, []);
    deferred.fire('DOMContentLoaded');
    assert.deepStrictEqual(deferred.sentNoF(), [{ t: 'p', u: ['https://cdn.test/auto.mp4'], b: false }]);
  });

  console.log('contracts');
  const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  const view = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
  const binding = read('modules/maglev-engine/src/MaglevBrowser.tsx');
  const tabView = read('components/browser/TabWebView.tsx');
  const tabData = read('utils/browser/tabData.ts');
  const browser = read('app/browser.tsx');
  const tray = read('components/browser/FoundTray.tsx');
  const doc = read('handbook/engine-boundary.md');
  const copy = read('constants/copy.ts');

  check('handbook/engine-boundary.md documents onPlayingMedia', () => {
    assert.ok(doc.includes('onPlayingMedia'), 'missing onPlayingMedia');
    assert.ok(doc.includes('`{ urls: string[] }`'), 'missing payload shape');
  });
  check('PageScan.kt parses type "p" messages safely with cap and normalization', () => {
    assert.ok(/MAX_PLAYING_URLS\s*=\s*10/.test(pageScan), 'MAX_PLAYING_URLS missing');
    assert.ok(/"p"\s*->/.test(pageScan), '"p" branch missing in parse');
    assert.ok(/FoundClassifier\.normalize\(raw\)/.test(pageScan), 'normalize missing');
    assert.ok(/PageScan\.MAX_URL_CHARS/.test(pageScan), 'URL length guard missing');
    assert.ok(/val playing: Boolean = false/.test(pageScan), 'SniffMessage.playing missing');
    assert.ok(/val frameId: String\? = null/.test(pageScan), 'SniffMessage.frameId missing');
    assert.ok(/const val RECHECK_PLAYING_JS/.test(pageScan), 'RECHECK_PLAYING_JS missing');
    assert.ok(/el\.isConnected !== false/.test(pageScan), 'el.isConnected !== false check missing');
    assert.ok(/DOMContentLoaded/.test(pageScan) && /document\.readyState === 'loading'/.test(pageScan), 'initial updatePlaying() missing');
  });
  check('MaglevEngineModule.kt and MaglevBrowserView.kt wire onPlayingMedia and reset state', () => {
    assert.ok(/"onPlayingMedia"/.test(mod), 'onPlayingMedia missing in Events(...)');
    assert.ok(/private val onPlayingMedia by EventDispatcher/.test(view), 'EventDispatcher missing');
    assert.ok(/playingByFrame/.test(view) && /frameStreams/.test(view), 'frame maps missing');
    assert.ok(/instanceStreams/.test(view) && /activeStreamByOrigin/.test(view), 'instanceStreams / activeStreamByOrigin missing');
    assert.ok(/private fun normalizedOrigin\(/.test(view), 'unified normalizedOrigin missing');
    assert.ok(/playingByFrame\.clear\(\)/.test(view) && /frameStreams\.clear\(\)/.test(view), 'reset clears maps');
    assert.ok(/instanceStreams\.clear\(\)/.test(view) && /activeStreamByOrigin\.clear\(\)/.test(view), 'reset clears instanceStreams/activeStreamByOrigin');
    assert.ok(/onPlayingMedia\(mapOf\("urls" to emptyList<String>\(\)\)\)/.test(view), 'reset emits empty list');
    assert.ok(/if \(c\.stream != null\)[\s\S]*?recordFrameStream\(streamKey, null, normStream\)/.test(view), 'noteNetwork must record intercepted streams into frameStreams');
    assert.ok(/mainHandler\.post/.test(view), 'noteNetwork must post frameStreams updates to mainHandler');
    assert.ok(/doUpdateVisitedHistory[\s\S]*?RECHECK_PLAYING_JS/.test(view), 'doUpdateVisitedHistory must dispatch RECHECK_PLAYING_JS');
    assert.ok(/private fun pickStreamForBlob\(/.test(view), 'multi-stream disambiguation helper missing');
  });
  check('test-browser-playing.js is registered in package.json and scripts/run-checks.js', () => {
    const pkg = JSON.parse(read('package.json'));
    assert.ok(pkg.scripts.test.includes('node scripts/test-browser-playing.js'), 'missing from package.json test script');
    const runner = read('scripts/run-checks.js');
    assert.ok(/^test-browser-playing\|browser\|/m.test(runner), 'missing from scripts/run-checks.js DESCRIPTIONS');
  });
  check('PlayingMediaTest.kt exists', () => {
    assert.ok(fs.existsSync(path.join(root, 'modules/maglev-engine/android/src/test/java/com/maglev/engine/browser/PlayingMediaTest.kt')));
  });
  check('MaglevBrowser.tsx, TabWebView.tsx, tabData.ts and browser.tsx wire onPlayingMedia', () => {
    assert.ok(/export type BrowserPlayingMediaEvent = \{ urls: string\[\] \}/.test(binding));
    assert.ok(/onPlayingMedia\?:/.test(binding));
    assert.ok(/onPlayingMedia\(id: string, e: BrowserPlayingMediaEvent\): void/.test(tabView));
    assert.ok(/playingUrls: string\[\]/.test(tabData));
    assert.ok(/onPlayingMedia:\s*\(id, e\)/.test(browser));
    assert.ok(/playingUrls=\{data\.playingUrls\}/.test(browser));
  });
  check('FoundTray.tsx renders PlayingBars, respects reduce motion, highlights icon and announces Playing', () => {
    assert.ok(/playingUrls\?:/.test(tray));
    assert.ok(/isItemPlaying\(item, playingUrls\)/.test(tray));
    assert.ok(/function PlayingBars/.test(tray));
    assert.ok(/useMotion\(\)/.test(tray) && /m\.disabled/.test(tray));
    assert.ok(/name="play"/.test(tray));
    assert.ok(/alpha\(c\.accent/.test(tray) && /borderColor: c\.accent/.test(tray));
    assert.ok(/playing && !selecting && styles\.thumbPlaying/.test(tray));
    assert.ok(/foundTray\.playing/.test(tray) && /playing:\s*'Playing'/.test(copy));
  });

  if (failed) {
    console.error(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\nall ok');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
