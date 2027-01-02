#!/usr/bin/env node
// Found-list lifecycle, native side: resetFound, and same-document navigation resets the tracker.
// Checks source wiring and runs the merge, row lookup and dismiss logic.
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, cond) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}`); }
}
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

async function probeOwnership() {
  const { probeStreamWithAgents } = await import('../components/browser/streamProbe.ts');
  const target = { url: 'https://cdn.test/a.m3u8', pageUrl: 'https://page.test/', referer: 'https://frame.test/',
    userAgents: ['first', 'retry'], settingsUa: 'webview', allowLan: true };
  const fresh = 'https://cdn.test/a.m3u8#renewed';
  const order = ['headers first', 'probe first', 'headers retry', 'probe retry', 'cookie', 'refresh', 'headers new', 'probe new'];
  const refused = { ok: false, code: 'LINK_REFUSED', httpStatus: 403, debugMessage: 'refused' };
  const success = { ok: true, kind: 'hls', variants: [], audioTracks: [], durationSec: 10 };

  for (const pause of ['before', ...order, 'active']) {
    const reached = Promise.withResolvers(), release = Promise.withResolvers();
    const calls = [];
    let stale = pause === 'before';
    const step = async (name, result) => {
      calls.push(name);
      if (name === pause) {
        reached.resolve();
        await release.promise;
      }
      return result;
    };
    const deps = {
      headersFor: ({ userAgent }) => step('headers ' + userAgent, { 'User-Agent': userAgent }),
      probeStream: (url, opts) => {
        const agent = opts.headers['User-Agent'];
        check('probe keeps LAN consent and the matching link', opts.allowLan && url === (agent === 'new' ? fresh : target.url));
        return step('probe ' + agent, url === fresh ? success : refused);
      },
      cookieFor: url => step('cookie', url === target.referer ? 'session' : null),
      resolveFreshStreamLink: (frame, url, ua, opts) => {
        check('refresh keeps frame, page, agent and cookie', frame === target.referer && url === target.url &&
          ua === target.settingsUa && opts.cookie === 'session' && opts.referer === target.pageUrl);
        return step('refresh', { ok: true, url: fresh, userAgent: 'new' });
      },
    };
    const pending = probeStreamWithAgents(deps, target, () => stale);
    if (order.includes(pause)) {
      await Promise.race([reached.promise, pending]);
      stale = true;
      release.resolve();
    }
    const result = await pending;
    const expected = pause === 'active' ? order : order.slice(0, order.indexOf(pause) + 1);
    check(pause === 'active' ? 'active round tries each agent before refreshing once' : 'no more calls after cancellation at ' + pause,
      calls.join() === expected.join());
    if (pause !== 'active') check('a stale generation has no probe answer at ' + pause, result === null);
    if (pause === 'active') {
      check('active probe keeps the accepted refreshed pair', result.res === success && result.url === fresh && result.userAgent === 'new');
    }
  }
  for (const [hint, expected] of [
    ['https://cdn.test/embed/episode', 'https://cdn.test/embed/episode'],
    ['https://frame.test/private?personal=1', target.referer],
    ['https://other.test/', target.referer],
    ['https://cdn.test:8443/player', target.referer],
    ['https://user@cdn.test/player', target.referer],
    ['https://cdn.test/a.m3u8', target.referer],
    ['http://cdn.test/player', target.referer],
  ]) {
    const refs = [];
    const result = await probeStreamWithAgents({
      headersFor: async t => { refs.push(t.referer); return {}; },
      cookieFor: async () => null,
      probeStream: async url => url === fresh ? success : refused,
      resolveFreshStreamLink: async () => ({ ok: true, url: fresh, userAgent: 'new', referer: hint }),
    }, target);
    check('refresh keeps the proven frame context for probe and download ' + hint,
      refs.join() === [target.referer, target.referer, expected].join() && result?.referer === expected);
  }

  // Exercise the sheet's real wrapper and builder, deferring only the WebView cookie calls.
  const { buildDownloadHeaders } = await import('../components/browser/downloadHeaders.ts');
  const ts = require('typescript');
  const wrapperSource = read('components/browser/FoundDownload.tsx').match(/export function streamHeaders\([\s\S]*?\n}/)[0];
  const wrapperJs = ts.transpileModule(wrapperSource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const hosts = [target.url, target.referer, target.pageUrl];
  const sequence = [...hosts, ...hosts, target.referer, fresh, target.referer, target.pageUrl];
  for (const stop of [0, 1, 2, 3, 4, 5, 7, 8, 9, -1]) {
    const reached = Promise.withResolvers(), release = Promise.withResolvers();
    const reads = [], probes = [];
    let stale = false;
    const getCookies = async url => {
      if (reads.push(url) - 1 === stop) {
        reached.resolve();
        await release.promise;
      }
      return 'session';
    };
    const api = {};
    require('node:vm').runInNewContext(wrapperJs, { exports: api, buildDownloadHeaders, getCookies, getDownloadCookies: async () => null });
    const pending = probeStreamWithAgents({
      headersFor: api.streamHeaders, cookieFor: getCookies,
      resolveFreshStreamLink: async () => ({ ok: true, url: fresh, userAgent: 'new' }),
      probeStream: async (url, { headers }) => {
        probes.push(headers['User-Agent']);
        check('active headers keep all three cookie hosts and origin', headers.Cookies.length === 3 && headers.Origin === new URL(target.referer).origin);
        return url === fresh ? success : refused;
      },
    }, target, () => stale);
    if (stop >= 0) {
      await Promise.race([reached.promise, pending]);
      stale = true;
      release.resolve();
    }
    const result = await pending;
    if (stop < 0) {
      check('active header builds complete through refresh', reads.join() === sequence.join() &&
        probes.join() === 'first,retry,new' && result?.res === success);
    } else {
      check('closing during cookie read ' + stop + ' prevents later lookups and probes',
        result === null && reads.join() === sequence.slice(0, stop + 1).join() && probes.length === (stop < 3 ? 0 : stop < 6 ? 1 : 2));
    }
  }

  // The page can be replaced (an advert, a timed refresh) while its stream is being read. The answer that was asked
  // for still arrives, but nothing more is tried or read for the page that has gone.
  for (const [pause, last] of [['headers first', 'probe first'], ['probe first', 'probe first'], ['headers retry', 'headers retry'],
    ['probe retry', 'probe retry'], ['cookie', 'cookie'], ['refresh', 'refresh'], ['headers new', 'headers new'], ['probe new', 'probe new'],
    ['first accepted', 'probe first']]) {
    let left = false;
    const calls = [];
    const step = (name, result) => {
      calls.push(name);
      if (name === pause) left = true;
      return Promise.resolve(result);
    };
    const accepted = pause === 'first accepted';
    if (accepted) left = true;
    const result = await probeStreamWithAgents({
      headersFor: async ({ userAgent }, stop) => {
        await step('headers ' + userAgent);
        return stop() ? null : { 'User-Agent': userAgent };
      },
      probeStream: (url, { headers }) => step('probe ' + headers['User-Agent'], accepted || url === fresh ? success : refused),
      cookieFor: () => step('cookie', null),
      resolveFreshStreamLink: () => step('refresh', { ok: true, url: fresh, userAgent: 'new' }),
    }, target, () => false, () => left);
    check('a page replaced at ' + pause + ' gets no further automatic request', calls.join() === order.slice(0, order.indexOf(last) + 1).join());
    check('a page replaced at ' + pause + ' still ends on the last answer',
      result?.res === (accepted || pause === 'probe new' ? success : refused));
  }

  {
    const original = 'https://cdn.test/manifest?channel=one';
    const other = 'https://cdn.test/manifest?channel=two';
    const requests = [];
    const result = await probeStreamWithAgents({
      headersFor: async () => ({}), cookieFor: async () => null,
      probeStream: async url => { requests.push(url); return url === original ? refused : success; },
      resolveFreshStreamLink: async () => ({ ok: true, url: other, userAgent: 'webview' }),
    }, { ...target, url: original, userAgents: ['first'] });
    check('a refreshed link selecting another channel is never probed', requests.join() === original && result?.res === refused);
  }

  {
    const calls = [];
    await probeStreamWithAgents({
      headersFor: async () => ({}), probeStream: async () => refused,
      cookieFor: async () => { calls.push('cookie'); return null; },
      resolveFreshStreamLink: async () => { calls.push('page'); return { ok: false }; },
    }, { ...target, isPrivate: true, userAgents: ['first'] });
    check('a refused private stream does not replay its player page', calls.length === 0);
  }

  {
    let probes = 0;
    await probeStreamWithAgents({
      headersFor: async () => ({}), probeStream: async () => { probes++; return refused; },
      cookieFor: async () => null, resolveFreshStreamLink: async () => ({ ok: false }),
    }, { ...target, isPrivate: true, userAgents: ['first', 'retry'] });
    check('a refused private stream is not probed again under another agent', probes === 1);
  }

  const firstHeaders = Promise.withResolvers();
  const sent = [];
  let generation = 1;
  const deps = {
    headersFor: ({ userAgent }) => userAgent === 'first' ? firstHeaders.promise : Promise.resolve({ 'User-Agent': userAgent }),
    probeStream: async (_, opts) => { sent.push(opts.headers['User-Agent']); return success; },
  };
  const old = probeStreamWithAgents(deps, target, () => generation !== 1);
  generation++;
  const current = await probeStreamWithAgents(deps, { ...target, userAgents: ['current'] }, () => generation !== 2);
  firstHeaders.resolve({ 'User-Agent': 'first' });
  await old;
  check('replacement can probe while old headers settle', current.res === success && sent.join() === 'current');
}

const view = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
const wrapper = read('modules/maglev-engine/src/MaglevBrowser.tsx');

// Body of a Kotlin block starting at the first match of `re` (brace matching).
function block(src, re) {
  const m = re.exec(src);
  if (!m) return '';
  let i = src.indexOf('{', m.index), depth = 0;
  const start = i;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
  return '';
}

console.log('doUpdateVisitedHistory');
const historyCallback = block(view, /override fun doUpdateVisitedHistory\(view: WebView, url: String\?, isReload: Boolean\)/);
const dh = block(view, /private fun updateVisitedHistory\(view: WebView, url: String\?, isReload: Boolean\)/);
check('history callback runs ordinary document handling before considering a recovery',
  /updateVisitedHistory\(view, url, isReload\)[\s\S]*if \(currentView\(view\) && !isReload && url != null\) offerInterruptedDownload\(view, url\)/.test(historyCallback));
check('a filtered archive also rechecks the actual history on the UI thread for the same navigation',
  /if \(archiveHandoff\.allowed\(navigation, url,[\s\S]{0,350}mainHandler\.post[\s\S]{0,200}mainRequests\.current === navigation[\s\S]{0,160}offerInterruptedDownload\(view,/.test(view));
const handoffTrace = block(view, /private fun traceHandoff\(/);
check('only PR builds outside private browsing log fixed handoff stages',
  /if \(prBuild && !privateMode && !privateDocument\) Log\.i\("MaglevHandoff", stage\.name\)/.test(handoffTrace) &&
  ['ARMED', 'ABORT_PENDING', 'ABORT_EXPIRED', 'FILTERED', 'MATCHED', 'OFFERED', 'RETRY'].every(stage => view.includes('traceHandoff(HandoffStage.' + stage + ')')));
check('an unresolved abort prompts another tap only on the same active document',
  view.includes('currentView(view) && active && pageCommitted && !loadFailed && epoch == docEpoch &&') &&
  view.includes('archiveHandoff.expireAbort(deadline, current, SystemClock.uptimeMillis())') &&
  view.includes('onPageNote(mapOf("note" to "archiveStopped"))'));
const beginArchive = block(view, /private fun beginLoad\(/);
check('retrying an attachment keeps the finished page eligible for the next tap until a document starts',
  /if \(retry == null\) loadedOnce = false/.test(beginArchive) &&
  (beginArchive.match(/loadedOnce\s*=/g) ?? []).length === 1 &&
  /if \(!redirectInFlight\) loadedOnce = false/.test(block(view, /override fun onPageStarted\(/)) &&
  /active && loadedOnce && pageCommitted && !loadFailed/.test(view));
check('reloads are ignored', /isReload/.test(dh));
const offer = block(view, /private fun offerInterruptedDownload\(/);
const retry = block(view, /fun retryInterruptedDownload\(/);
check('offering publishes only a native ticket and its expiry after rechecking the selected document',
  /mainHandler.post \{\s*if \(!currentView\(view\) \|\| !active \|\| docEpoch != epoch[\s\S]*archiveHandoff.offer\(recovery, SystemClock.uptimeMillis\(\)\) \?: return@post\s*onPageNote\(mapOf\(\s*"note" to "interruptedDownload",\s*"ticket" to ticket,\s*"expiresAt" to \(System.currentTimeMillis\(\) \+ ArchiveHandoff.TICKET_MS\)\.toDouble\(\),\s*\)\)/.test(offer) &&
  !/loadUrl|loadFromLink|onDownloadRequest/.test(offer));
check('retry consumes a current ticket and enters the link path after checking the address',
  /if \(!currentView\(view\) \|\| !active[\s\S]*archiveHandoff.take\(ticket, owner, url, index, SystemClock.uptimeMillis\(\)\) \?: return false\s*traceHandoff\(HandoffStage\.RETRY\)\s*if \(!retryAddressAllowed\(link.url\)\) return false\s*return loadFromLink\(link.url, retry = link\)/.test(retry));
check('forward, reload and clear history revoke recovery before WebView can act',
  [[/fun goForward\(/, 'webView.goForward()'],
    [/fun reload\(/, 'recoverWebView()'],
    [/fun clearHistoryList\(/, 'webView.clearHistory()']].every(([method, operation]) => {
    const body = block(view, method);
    const clear = body.indexOf('archiveHandoff.clear()');
    return clear >= 0 && clear < body.indexOf(operation);
  }));
check('a download listener passes the current request owner and response address to recovery',
  /val owner = synchronized\(tracker\) \{ mainRequests.current \}\s*archiveHandoff.listener\(owner, url\)/.test(
    block(view, /private fun onDownload\(/)));
check('a download with no real type keeps the ending of its name: Android would turn app.apk into app.bin',
  /URLUtil\.guessFileName\(norm, disposition, cleanMime\)/.test(block(view, /private fun onDownload\(/)) &&
  /val cleanMime = mime\?\.takeIf \{ it\.isNotBlank\(\) && it != "application\/octet-stream" \}/.test(block(view, /private fun onDownload\(/)));
check('compares with the document comparison helper', /sameDocument\(/.test(dh));
check('a changed route invalidates buffered discoveries even before the first visible commit',
  dh.indexOf('historyChanged = true') > dh.indexOf('!sameDocument(prev, url)') &&
  dh.indexOf('historyChanged = true') < dh.indexOf('if (loading && !pageCommitted'));
check('a new document calls resetPageState', /resetPageState\(movedTo = url\)/.test(dh));
check('a new document emits onPage', /emitPage\(\)/.test(dh));
check('the scan is scheduled 600 ms later on the main thread', /mainHandler\.postDelayed\(\s*scanRunnable\s*,\s*600L?\s*\)/.test(dh));
check('a pending scan from an earlier navigation is cancelled', /mainHandler\.removeCallbacks\(\s*scanRunnable\s*\)/.test(dh));
const sd = block(view, /fun sameDocument\(/);
check('comparison covers scheme, host, path and query', /scheme/.test(sd) && /host/.test(sd) && /encodedPath/.test(sd) && /encodedQuery/.test(sd));
check('native comparison preserves encoded path and query boundaries like the top frame',
  sd.includes('x.encodedPath') && sd.includes('y.encodedPath') && sd.includes('x.encodedQuery') && sd.includes('y.encodedQuery'));
check('comparison ignores the fragment', !/fragment/i.test(sd.replace(/\/\/.*$/gm, '')));
const started = block(view, /override fun onPageStarted\(/);
const committed = block(view, /override fun onPageCommitVisible\(/);
const finished = block(view, /override fun onPageFinished\(/);
check('only the committed document or finished fallback receives the new page scan',
  !/scanScript|injectScripts\(view\)/.test(started) && /injectScripts\(view\)/.test(committed) &&
  /injectScripts\(view\)/.test(finished) && /pageCommitted \|\| loadedOnce/.test(view));
check('a stale callback cannot inject into a different document or loopback port',
  /view === webView/.test(view) && /sameDocument\(view.url, docUrl\)/.test(view) && /x.port == y.port/.test(sd) &&
  /canScan\(view\)/.test(block(view, /private fun injectScripts\(/)) && /canScan\(webView\)/.test(block(view, /fun scan\(/)));
check('manual rescan keeps page UA while a new document resets it',
  /tracker\.rescan\(\)/.test(block(view, /fun resetFound\(/)) && !/tracker\.clear/.test(block(view, /fun resetFound\(/)) &&
  /tracker\.clear\(\)/.test(block(view, /private fun resetPageState\(/)));
check('the bridge rechecks the generation at publication after parsing',
  /val page = nonce[\s\S]*PageScan.parse[\s\S]*synchronized\(tracker\)[\s\S]*page != nonce[\s\S]*tracker.add/.test(block(view, /private fun onScanReport\(/)));
check('a request delayed by filtering cannot enter the next tracker or supply its headers',
  /pageNonce = nonce[\s\S]*blockedAnswer[\s\S]*synchronized\(tracker\)[\s\S]*pageNonce == nonce[\s\S]*noteNetwork/.test(block(view, /override fun shouldInterceptRequest\(/)) &&
  /synchronized\(tracker\)[\s\S]*newNonce\(\)[\s\S]*recentHeaders.clear\(\)/.test(block(view, /private fun resetPageState\(/)));
check('both sniff listeners require the current reply channel and document',
  (view.match(/onSniffMessage\(sender, m.data, origin, main, reply\)/g) ?? []).length === 2 &&
  /sender !== webView/.test(block(view, /private fun onSniffMessage\(/)) &&
  /reply !in sniffers/.test(view) && /StreamSniff.parse\(data, documentId\)/.test(view) &&
  started.includes('sniffers.clear()') && committed.includes('bindSniffers()') && dh.includes('bindSniffers()'));
check('one identity accompanies page, tray and playback deliveries including same-address loads',
  (view.match(/"documentId" to documentId/g) ?? []).length === 3 &&
  /documentId = java.util.UUID.randomUUID/.test(block(view, /private fun newNonce\(/)) &&
  (wrapper.replace(/^type ThumbnailProps = .*$/m, '').match(/documentId\?: string/g) ?? []).length === 3);
check('main scan rejects an outgoing DOM before updating page headers',
  /PageScan.parse\(json, page, docUrl\) \?: return[\s\S]*tracker.setPageUserAgents/.test(view));
check('the document url is tracked from onPageStarted', /pageState = pageState\.starts\(pageHost, url, privateMode\)/.test(block(view, /override fun onPageStarted\(/)));
check('destroy cancels the scheduled scan', /mainHandler\.removeCallbacksAndMessages\(null\)/.test(block(view, /fun destroyBrowser\(/)));

console.log('a failed load (view)');
{
  const err = view.slice(view.indexOf('// The page that failed has no files.'), view.indexOf('onLoadError(', view.indexOf('// The page that failed has no files.')));
  // Try a delayed playlist and an unclassified request at every boundary of the
  // actual failure sequence. The tracker lock excludes both until the block ends.
  const critical = block(err, /synchronized\(tracker\)/);
  const actions = /tracker\.clear\(\)|recentHeaders\.clear\(\)|newNonce\(\)|loadFailed = true/g;
  const steps = err.replace(critical || /$^/, 'LOCK').match(new RegExp(actions.source + '|LOCK', 'g')) ?? [];
  const outcomes = steps.map((_, at) => {
    let pending = true, headers = true, current = true, failed = false;
    for (let i = 0; i < steps.length; i++) {
      if (at === i && current && !failed) pending = headers = true;
      for (const op of steps[i] === 'LOCK' ? critical.match(actions) ?? [] : [steps[i]]) {
        if (op === 'tracker.clear()') pending = false;
        if (op === 'recentHeaders.clear()') headers = false;
        if (op === 'newNonce()') current = false;
        if (op === 'loadFailed = true') failed = true;
      }
    }
    return !pending && !headers && !current && failed;
  });
  check('failure invalidates rows, headers and generation in one critical section',
    (critical.match(actions) ?? []).length === 4 && outcomes.length > 0 && outcomes.every(Boolean));
  const intercept = block(view, /override fun shouldInterceptRequest\(/);
  const reset = block(view, /private fun resetPageState\(/);
  check('incoming main requests can cross only their own page start',
    /expectMain\(url\)[\s\S]*webView\.loadUrl/.test(block(view, /private fun loadMain\(/)) &&
    started.includes('resetPageState(url') &&
    /synchronized\(tracker\)[\s\S]*newNonce\(\)[\s\S]*tracker\.clear\(\)[\s\S]*recentHeaders.clear\(\)[\s\S]*mainRequests\.start\([\s\S]*noteNetwork\(/.test(reset));
  check('failed and stopped loads retire the pending main request',
    critical.includes('mainRequests.expect(null)') && block(view, /fun stop\(\)/).includes('mainRequests.expect(null)'));
  check('main and child requests recheck ownership under the tracker lock after filtering',
    /synchronized\(tracker\)[\s\S]*pageNonce = nonce[\s\S]*navigation = mainRequests.current[\s\S]*if \(request.isForMainFrame\)[\s\S]*FilterStore.awaitPage/.test(intercept) &&
    (intercept.match(/noteNetwork\(/g) ?? []).length === 1 &&
    /} else \{\s*val page = pageHost[\s\S]*blockedAnswer[\s\S]*}\s*}\s*synchronized\(tracker\)\s*\{\s*if \(!currentView\(view\)\) return null[\s\S]*if \(request.isForMainFrame\)[\s\S]*mainRequests.filtered\(navigation, url, request.requestHeaders, pageNonce == nonce, loadFailed\)[\s\S]*else pageNonce == nonce && !loadFailed[\s\S]*if \(accepted\) \{\s*if \(navigation != null && request.isForMainFrame && request.method == "GET"\) \{[\s\S]*archiveHandoff.allowed\(navigation, url,[\s\S]*\n\s*\}\s*noteNetwork\(url, request.requestHeaders, mainFrame = request.isForMainFrame, method = request.method\)\s*\}\s*\}/.test(intercept));
  const sniff = block(view, /private fun onSniffMessage\(/);
  check('a request made before the page start is told waits for its document',
    /synchronized\(tracker\)[\s\S]*if \(request\.isForMainFrame\) earlyRequests\.asked\(url, at\)[\s\S]*blockedAnswer[\s\S]*synchronized\(tracker\)[\s\S]*!request\.isForMainFrame && \(!accepted \|\| earlyRequests\.pending\)[\s\S]*earlyRequests\.hold\(hit\)/.test(intercept) &&
    /resetPageState\(url, freshLoad\)[\s\S]*emitPage\(\)[\s\S]*synchronized\(tracker\)[\s\S]*earlyRequests\.started\(url, nonce\)[\s\S]*noteEarly\(own\)/.test(started) &&
    /if \(movedTo != null\) earlyRequests\.moved\(\) else if \(startingUrl == null\) earlyRequests\.clear\(\)/.test(reset) && critical.includes('earlyRequests.clear()'));
  check('a page given up for another one, or stopped, is not taken for the one on its way',
    /earlyRequests\.began\(word\.began, System\.currentTimeMillis\(\), nonce, word\.address\)/.test(view) &&
    /mainRequests\.expect\(null\)[\s\S]*earlyRequests\.asked\(null, /.test(block(view, /fun stop\(\)/)));
  check('a document that speaks before its start is told keeps its frames, and is bound only after it',
    /if \(!ahead\) \{\s*frameScanners\.clear\(\)\s*sniffers\.clear\(\)\s*\}/.test(started) &&
    /if \(isMainFrame\) documentBegan\(began\)[\s\S]*if \(loadFailed && !ahead\) return[\s\S]*if \(!ahead && canScan\(sender\)\) bindSniffer[\s\S]*if \(loadFailed\) return/.test(sniff) &&
    /earlyRequests\.began\([\s\S]*if \(ahead\) \{\s*frameScanners\.clear\(\)\s*sniffers\.clear\(\)/.test(block(view, /private fun documentBegan\(/)));
  check('callbacks from a replaced view cannot invalidate or authorize the current document',
    [started, committed, finished, dh, block(view, /override fun onReceivedError\(/)].every(body =>
      /if \(!currentView\(view\)\) return/.test(body)) &&
    /fun currentView\(view: WebView\) = view === requestView && !destroyed && !pageForgotten/.test(view));
  const failedPage = block(view, /override fun onReceivedError\(/);
  const guarded = (body, guard, effect) => body.includes(guard) && body.indexOf(guard) < body.indexOf(effect);
  check('explicit visit changes and request ownership advance together',
    /synchronized\(tracker\)\s*\{\s*pageCallbacks.begin\(url\)\s*mainRequests.expect\(url\)/.test(block(view, /private fun expectMain\(/)) &&
    view.includes('pageCallbacks.armArchive(shown, history.currentIndex)'));
  check('a stale progress URL cannot clear a refusal on the browser screen',
    guarded(block(view, /private fun emitPage\(/), 'if (!pageCallbacks.canReportPage(url)) return', 'onPage('));
  const reopen = block(view, /fun openAnyway\(/);
  const retryVisit = block(view, /private fun reloadMainFrame\(/);
  check('Open anyway reloads the refused GET even with a fragment, scoped to that request',
    guarded(reopen, 'pageCallbacks.canReopen', 'reloadMainFrame(approved =') &&
    !reopen.includes('loadTyped(') && !view.includes('allowOnceUrl') &&
    guarded(retryVisit, 'expectMain(webView.url)', 'mainRequests.allowReload(approved)') &&
    guarded(retryVisit, 'mainRequests.allowReload(approved)', 'webView.reload()') &&
    guarded(intercept, 'mainRequests.consumeReload(navigation, url)', 'FilterStore.awaitPage(context)') &&
    intercept.includes('!approvedReload && FilterStore.check(url, url, "document", "GET")'));
  const refusal = block(view, /private fun postBlockedPage\(/);
  check('deferred forms recheck ownership after the page-start event and Back precedes retry eligibility',
    refusal.includes('pageCallbacks.deferForm(visit, url) { mainHandler.post { publish() } }') &&
    guarded(block(view, /private fun offerInterruptedDownload\(/), 'pageCallbacks.archiveHistory(url, index)', '!pageCommitted'));
  check('both filter refusals belong to the visit captured before filtering and rechecked on the main queue',
    guarded(intercept, 'pageCallbacks.captureFilter(url)', 'FilterStore.awaitPage(context)') &&
    ['couldntStart', 'list'].every(reason =>
      intercept.includes('postBlockedPage(view, visit, url, request.isRedirect, "' + reason + '"')) &&
    /mainHandler\.post\s*\{[\s\S]*!currentView\(view\)[\s\S]*!pageCallbacks\.acceptsRefusal\(visit, url, view\.url, view\.originalUrl, redirected,\s*form, view\.copyBackForwardList\(\)\.currentIndex\)\) return\s+pageCallbacks\.refused\(url\)\s+onBlockedPage\(/.test(refusal));
  check('same-view callbacks cannot change another navigation before checking its address',
    guarded(started, 'if (!pageCallbacks.start(url)) return', 'pageHost =') &&
    block(view, /private fun expectMain\(/).includes('pageCallbacks.begin(url)') &&
    block(view, /fun stop\(\)/).includes('pageCallbacks.stop()') &&
    [committed, finished].every(body => body.includes('if (!loadFailed) pageCallbacks.commit()')) &&
    guarded(failedPage, 'if (!pageCallbacks.owns(failed) && !pageCallbacks.matchesRedirect(failed, view.url, view.originalUrl, request.isRedirect)) return', 'fallBackToHttp(') &&
    guarded(committed, 'if (!acceptDocument(view, url)) return', 'pageCommitted = true') &&
    guarded(finished, 'if (!acceptDocument(view, url)) return', 'loading = false') &&
    guarded(dh, 'if (!pageCallbacks.history(url, view.url)) return', 'recordHistory('));
  const acceptDocument = block(view, /private fun acceptDocument\(/);
  check('a confirmed redirect binds discovery to its visible destination before commit or finish',
    guarded(acceptDocument, 'if (!pageCallbacks.confirmRedirect(url, view.url, view.originalUrl)) return pageCallbacks.owns(url)', 'pageState = pageState.shows(url?.let { Uri.parse(it).host?.lowercase() }, url)') &&
    !acceptDocument.includes('if (pageCallbacks.owns(url)) return true') &&
    [committed, finished].every(body => guarded(body, 'if (!acceptDocument(view, url)) return', 'bindSniffers()')));
  check('a replacement or forgotten WebView cannot publish late network headers',
    /requestView = w/.test(block(view, /private fun configureWebView\(/)) &&
    /requestView = null/.test(block(view, /private fun tearDown\(/)) &&
    /pageForgotten = true/.test(block(view, /fun forgetPage\(/)));
  check('a failed load forgets what the last page found and refuses its late reports', /tracker\.clear\(\)/.test(err) && /sniffed\.clear\(\)/.test(err) && /removeCallbacks\(scanRunnable\)/.test(err) && /newNonce\(\)/.test(err) && /loadFailed = true/.test(err));
  check('nothing is added while the error page shows: scan reports, sniffed streams, the last page\'s requests', /PageScan\.parse\(json, page, docUrl\) \?: return\s+\/\/[^\n]*\n\s+if \(loadFailed\) return/.test(view) && /stream found by type[^\n]*\n\s+if \(loadFailed\) return/.test(view) && /if \(loadFailed && !mainFrame\) return/.test(view));
  check('the flag is read from bridge threads, so it is volatile', /@Volatile private var loadFailed/.test(view));
}

console.log('resetFound (view)');
const rf = block(view, /fun resetFound\(/);
check('view has resetFound', rf.length > 0);
check('rejects a destroyed view with VIEW_GONE', /VIEW_GONE/.test(view) && /destroyed/.test(rf));
check('sends every row again even without sniffed or DOM hits, and forgets none',
  /if \(tracker\.rescan\(\)\) scheduleFlush\(\)/.test(rf) &&
  /bindFrameScanners\(rescan = true\)/.test(rf));
check('runs the page scan', /scan\(\)|scanNow\(\)/.test(rf));
check('a loading page is scanned after the load ends', /scanAfterLoad/.test(rf) && /scanAfterLoad/.test(block(view, /override fun onPageFinished\(/)));

console.log('resetFound (module and wrapper)');
const reg = block(mod, /View\(MaglevBrowserView::class\)/);
check('module registers resetFound on the browser view', /AsyncFunction\("resetFound"\)/.test(reg));
check('registration takes a Promise', /AsyncFunction\("resetFound"\)\s*\{\s*view: MaglevBrowserView,\s*promise: Promise/.test(reg));
check('TS ref types resetFound as a Promise<void>', /resetFound\(\): Promise<void>/.test(wrapper));
check('TS handle forwards resetFound', /resetFound:\s*\(\)\s*=>/.test(wrapper) && /nativeRef\.current\?\.resetFound\(\)/.test(wrapper));

// Run the row hook with stable dependencies so a flag-only change has to wake the effect.
async function provisionalRows(mk) {
  const ts = require('typescript');
  const { mergeFound } = await import('../components/browser/foundFilter.ts');
  const sizes = await import('../utils/foundSize.ts');
  const calls = [];
  let lookup;
  let previous;
  const imports = {
    '../../utils/prefs/browser': { getBrowserPrefs: () => ({ streamQuality: '1080' }), subscribeBrowserPrefs() {} },
    react: {
      useState: init => [init(), () => {}],
      useRef: current => ({ current }),
      useSyncExternalStore: (_, get) => get(),
      useEffect(effect, deps) {
        if (!previous || deps.some((value, i) => !Object.is(previous[i], value))) effect();
        previous = deps;
      },
    },
    '../../utils/videoSites': { isVideoSiteUrl: () => false, isEmbeddedVideoPage: url => url === 'https://www.dailymotion.com/video/x8' },
    '../../utils/foundSize': {
      ...sizes,
      createSizeProber: () => ({
        peek: () => ({ size: 123, estimate: true, height: 720 }),
        run: (_, task) => {
          calls.push('queue');
          lookup = task();
          return lookup;
        },
      }),
      fetchFileInfo: async () => { calls.push('file'); return {}; },
    },
    './FoundDownload': { downloadHeaders: async () => { calls.push('headers'); return {}; } },
  };
  const file = 'components/browser/useFoundSize.ts';
  const js = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const hook = {};
  require('node:vm').runInNewContext(js, { exports: hook, require: name => imports[name] }, { filename: file });
  const probe = async () => { calls.push('stream'); return { ok: true }; };
  check('the browser bridge accepts an optional provisional flag', /provisional\?: boolean/.test(block(wrapper, /export type FoundItem =/)));
  for (const stream of ['hls', 'dash']) {
    const ext = stream === 'hls' ? 'm3u8' : 'mpd';
    const observed = mk(stream, { stream, ext, url: `https://cdn.test/master.${ext}`, mime: null });
    const declared = { ...observed, source: 'page', provisional: true };
    const [idle] = mergeFound([], [declared, declared]);
    check(stream + ' repeated declarations stay provisional', idle.provisional === true);
    const [confirmed] = mergeFound([idle], [observed]);
    check(stream + ' identical headers still confirm the row without mutating it', !confirmed.provisional && idle.provisional === true);
    check(stream + ' explicit false also confirms', !mergeFound([idle], [{ ...observed, provisional: false }])[0].provisional);
    check(stream + ' a later declaration cannot downgrade an observation',
      !mergeFound([], [observed, { ...declared, referer: 'https://frame.test/' }])[0].provisional);
    check(stream + ' stale evidence cannot confirm a new visit', mergeFound([idle], [observed], [], idle.pageUrl, 'new', 'old')[0].provisional);
    check(stream + ' withdrawal and redeclaration start fresh', mergeFound([confirmed], [declared], [idle.id])[0].provisional);
    lookup = undefined;
    calls.length = 0;
    const result = hook.useFoundSize(idle, 'ua', probe);
    await lookup;
    check(stream + ' a provisional row never queues a lookup or reads headers', calls.length === 0);
    check(stream + ' cached quality and size stay hidden until confirmation',
      result.height === null && result.size === null && hook.knownSizeOf(idle) === null);
    calls.length = 0;
    const row = hook.useFoundSize(confirmed, 'ua', probe);
    await lookup;
    if (stream === 'dash') {
      check('DASH waits for a tap without a pending size or a cached estimate', calls.length === 0 &&
        !row.pending && row.size === null && hook.knownSizeOf(confirmed) === null && hook.sizeSettled(confirmed));
      await hook.lookUpSize(confirmed, 'ua', probe, () => true);
      check('background list lookups never read a DASH manifest', calls.length === 0);
    } else {
      check('HLS confirmation still enables the normal stream probe', calls.join() === 'queue,headers,stream');
    }
    calls.length = 0;
    previous = undefined;
    hook.useFoundSize(mk('embed', { url: 'https://www.dailymotion.com/video/x8', ext: null }), 'ua', probe);
    check(stream + ' a player page is never looked up as a file, which would hide its row', calls.length === 0);
  }
}

async function screen() {
  await probeOwnership();
  const d = await import('../components/browser/foundDismiss.ts');
  const mk = (id, over = {}) => ({ id, url: `https://cdn.test/${id}.mp4`, kind: 'video', mime: 'video/mp4', ext: 'mp4', name: `${id}.mp4`, size: null, width: null, height: null, source: 'network', stream: null, pageUrl: 'https://site.test/a', pageTitle: 'A', ...over });
  const items = [mk('a'), mk('b'), mk('c')];
  await provisionalRows(mk);

  console.log('dismiss helpers');
  check('nothing dismissed shows everything', d.visibleFound(items, new Set()).length === 3);
  const one = d.dismissIds(new Set(), d.visibleFound(items, new Set()), ['b']);
  check('dismissing one hides it', d.visibleFound(items, one.next).map((i) => i.id).join() === 'a,c');
  check('dismiss does not touch the source list', items.length === 3);
  check('dismiss reports what it added', one.added.join() === 'b');
  const again = d.dismissIds(one.next, d.visibleFound(items, one.next), ['b']);
  check('dismissing a hidden id adds nothing to undo', again.added.length === 0);
  const all = d.dismissAllVisible(one.next, d.visibleFound(items, one.next));
  check('clear hides every visible row', d.visibleFound(items, all.next).length === 0);
  check('clear undoes only what it hid', all.added.join() === 'a,c');
  check('undo restores the ids', d.visibleFound(items, d.restoreIds(all.next, all.added)).map((i) => i.id).join() === 'a,c');
  check('undo of a clear keeps an earlier remove hidden', d.visibleFound(items, d.restoreIds(all.next, all.added)).every((i) => i.id !== 'b'));
  check('helpers return new sets', one.next !== all.next && d.restoreIds(all.next, []) !== all.next);
  const hlsA = mk('m', { stream: 'hls', url: 'https://cdn.test/v/master.m3u8' });
  const hlsB = mk('v', { stream: 'hls', url: 'https://cdn.test/v/720/index.m3u8', partOf: 'm' });
  check('a hidden variant stays hidden after its master is dismissed', d.visibleFound([hlsA, hlsB], d.dismissIds(new Set(), [hlsA], ['m']).next).length === 0);
  {
    const f = await import('../components/browser/foundFilter.ts');
    const a = mk('x', { url: 'https://cdn.test/v/film.webm' });
    const b = mk('y', { url: 'https://CDN.test/v/film.webm#t=10' });
    const c = mk('z', { url: 'https://cdn.test/v/film.webm?utm_source=site&utm_content=original' });
    const other = mk('w', { url: 'https://cdn.test/v/film.webm?part=2' });
    check('one address is listed once: fragment, host case and sharing parameters aside', d.visibleFound([a, b, c, other], new Set()).map((i) => i.id).join() === 'x,w');
    check('the first one found stays', f.dedupeByUrl([b, a])[0].id === 'y');
    check('removing a file does not bring back its second copy', d.visibleFound([a, b], d.dismissIds(new Set(), [a], ['x']).next).length === 0);
    check('a list with no repeats is handed back as is', f.dedupeByUrl([a, other]).length === 2);
  }

  console.log('screen wiring (app/browser.tsx, FoundTray)');
  const scr = read('app/browser.tsx');
  check('closed tray ignores global keyboard events, open tray reads current visibility',
    read('components/browser/FoundTray.tsx').includes('visible ? subscribeKeyboard : skipKeyboard') &&
    read('components/browser/FoundTray.tsx').includes('Keyboard.isVisible()'));
  const tray = ['FoundTray.tsx', 'FoundRows.tsx', 'FoundRow.tsx', 'FoundChips.tsx', 'FoundFilterSheet.tsx', 'useFoundList.ts'].map((n) => read('components/browser/' + n)).join('\n');
  {
    const { navigationAddress } = await import('../components/browser/foundFilter.ts');
    const action = scr.match(/const openBlockedAnyway = ([\s\S]*?\n  \});/)?.[1];
    const exercise = async (accepted, replaced) => {
      const original = { url: 'https://example.org/blocked#section' };
      const state = { blockedPage: original };
      const replacement = { ...original };
      const act = require('node:vm').runInNewContext('(' + action + ')', {
        blockedPage: original, activeIdRef: { current: 'one' }, haptic() {},
        patch: (_, update) => update(state),
        view: () => ({ openAnyway: async () => {
          if (replaced) state.blockedPage = replacement;
          return accepted;
        } }),
      });
      await act();
      return state.blockedPage === (replaced ? replacement : accepted ? null : original);
    };
    check('an early rejected tap keeps the refusal, and an accepted tap clears only its own overlay',
      await exercise(false, false) && await exercise(true, false) && await exercise(true, true));
    const handler = block(scr, /onPage: \(id, e\) =>/);
    const clear = handler.match(/if \(d\.blockedPage &&[\s\S]*?d\.blockedPage = null;/)?.[0];
    const blockedPage = { url: 'https://example.org/Blocked?part=1' };
    const kept = (url, event = {}) => {
      const d = { blockedPage };
      if (!clear) return false;
      require('node:vm').runInNewContext(clear, { d, e: { url, ...event }, committedNow: false, navigationAddress });
      return d.blockedPage === blockedPage;
    };
    check('page progress preserves a refusal across fragments, host case and the default port',
      kept('https://example.org/Blocked?part=1#section') && kept('https://EXAMPLE.org:443/Blocked?part=1'));
    const changes = handler.match(/const previousId = d\.page\?\.documentId;[\s\S]*?d\.page = e;/)?.[0];
    const state = { blockedPage, page: { documentId: 'old', committed: true } };
    const sequence = [['old', true], ['next', false], ['next', true]].map(([documentId, committed]) => {
      const e = { documentId, committed, visitExempt: true, url: blockedPage.url };
      require('node:vm').runInNewContext(changes + '\n' + clear, { d: state, e, navigationAddress });
      return !!state.blockedPage;
    });
    check('the initial exemption and pending start keep the refusal until its replacement commits',
      sequence.join() === 'true,true,false');
    check('another path or query clears the refusal', !!clear &&
      !kept('https://example.org/blocked?part=1') && !kept('https://example.org/Blocked?part=2'));
  }
  {
    // Run the screen's own page handler against an open quality sheet.
    const f = await import('../components/browser/foundFilter.ts');
    const { newFilesView } = await import('../components/browser/foundList.ts');
    const vm = require('node:vm');
    const handler = block(scr, /onPage: \(id, e\) =>/);
    const item = { id: 'v', url: 'https://cdn.test/v/master.m3u8', kind: 'video', stream: 'hls', name: 'master.m3u8',
      pageUrl: 'https://site.test/watch?v=1', pageTitle: '', referer: 'https://player.test/', userAgents: ['frame agent'] };
    const first = { documentId: 'A', url: item.pageUrl, title: '', loading: true, committed: true, userAgent: 'mobile' };
    const open = (allImages) => {
      const tab = { allImages, page: first, found: [item], dismissed: new Set(), notes: new Set(), lastUrl: first.url, hint: 'idle', files: { ...newFilesView(allImages), searching: true, picked: new Set(['v']) } };
      let selected = f.selectStream?.(item, 'one', first, 'one') ?? null;
      const page = (id, e) => vm.runInNewContext('(() => ' + handler + ')()', {
        ...f, newFilesView, id, e, patch: (_, update) => update(tab), initialReferrers: new Map(), findTab: {}, activeIdRef: { current: 'one' },
        maglevEngine: { noteNewsUse() {} }, closeFind() {}, setUndo() {}, getBrowserPrefs: () => ({}), signInForTab: () => false, privateSession: { note() {} },
        pendingBegin: { current: new Set() }, session: { looked() {} }, recordVisit: async () => {}, tabs: { ref: {} }, Set,
        setStreamItem: update => { selected = update(selected); },
      });
      return { page, selected: () => selected, files: () => tab.files, hideSmall: () => { tab.files = { ...tab.files, showSmall: false }; } };
    };
    const sheet = open();
    sheet.page('one', { ...first, title: 'Orchard walk' });
    const named = sheet.selected();
    check('news about the same page keeps the search and the ticks of the list', sheet.files().searching && sheet.files().picked?.has('v'));
    check('a late page title still names the open sheet', named?.page?.title === 'Orchard walk' && !named.pageLeft);
    sheet.page('two', { ...first, documentId: 'Z', title: 'Another tab' });
    check('another tab cannot change the open sheet', !!named && sheet.selected() === named);
    sheet.page('one', { documentId: 'B', url: 'https://site.test/watch?v=2', title: 'Advert', loading: false, committed: true, userAgent: 'desktop' });
    const kept = sheet.selected();
    check('another page ends the search and the ticks of the list', !sheet.files().searching && sheet.files().picked === null);
    check('small files hide again on the next page', sheet.files().showSmall === false);
    const all = open(true);
    all.page('one', { documentId: 'B', url: 'https://site.test/watch?v=2', title: '', loading: false, committed: true, userAgent: 'mobile' });
    check('unless Show all images is on, which stays on for the tab', all.files().showSmall === true && !all.files().searching);
    all.hideSmall();
    all.page('one', { documentId: 'C', url: 'https://site.test/watch?v=3', title: '', loading: false, committed: true, userAgent: 'mobile' });
    check('small files hidden again by hand stay hidden on the next page', all.files().showSmall === false);
    check('replacing the page keeps the stream that was picked', kept?.id === 'v' && kept.referer === item.referer && kept.pageUrl === item.pageUrl);
    check('the sheet keeps the title, address and user agent of the page the stream came from',
      kept?.page?.title === 'Orchard walk' && kept.page.url === item.pageUrl && kept.page.userAgent === 'mobile' && kept.diagnosticTab === 'one');
    check('the sheet knows its page has gone', kept?.pageLeft === true);
    sheet.page('one', { documentId: 'C', url: item.pageUrl, title: 'Same address, new visit', loading: false, committed: true, userAgent: 'mobile' });
    check('a later visit to the same address is not the same page', !!kept && sheet.selected() === kept);
    const closed = f.selectStream?.(item, 'one', { ...first, url: 'https://site.test/watch?v=2', title: 'Advert' });
    check('a stream handed over after its page left never takes the new page title', !!closed && !closed.page.title && !closed.selectedDocument);
  }
  {
    const use = scr.match(/<StreamSheet[\s\S]*?\/>/)?.[0] ?? '';
    check('the sheet reads page details from the selection, never from the page now showing', !/page\?\./.test(use.replace(/streamItem\?\.page\?\./g, '')) &&
      /pageLeft=\{streamItem\?\.pageLeft\}/.test(use));
    // Run the sheet's own probe effect: which changes start another round, and what each round may still do.
    const sheet = read('components/browser/StreamSheet.tsx');
    const effect = sheet.match(/useLayoutEffect\(\(\) => \{[\s\S]*?\n  \}, \[(.*?)\]\);/);
    check('a tab or privacy change does not start another read of an open stream', !!effect && !effect[1].includes('iagnostic'));
    check('an automatic round stops with its page, and Try again starts a full one',
      /const alreadyLeft = pageLeftNow\.current;/.test(effect?.[0]) && /\(\) => pageLeftNow\.current && !alreadyLeft/.test(effect?.[0]) &&
      /pageLeftNow\.current = pageLeft;/.test(sheet));
  }
  check('screen keeps a dismissed set', /useState<ReadonlySet<string>>|useState<Set<string>>|dismissed: ReadonlySet<string>/.test(scr + read('utils/browser/tabData.ts')) && /dismissed/.test(scr));
  check('the tray list hides dismissed ids', /visibleFound\(/.test(scr));
  check('Remove dismisses instead of deleting from the list', !/removeFound\(/.test(scr) && /dismissIds\(/.test(scr));
  check('Clear dismisses instead of emptying the list', !/clearFound\(/.test(scr) && /dismissAllVisible\(/.test(scr));
  check('the dismissed set resets on a new document', /d\.dismissed = new Set\(\)/.test(block(scr, /onPage: \(id, e\) =>/)));
  {
    const le = block(scr, /onLoadError: \(id, e\) =>/);
    check('a failed load empties the found list, so the button and the note stop counting the last page', /d\.found = \[\]/.test(le) && /d\.dismissed = new Set\(\)/.test(le) && /d\.hint = 'idle'/.test(le) && /d\.loadError = e/.test(le));
    check('players of one video are mapped before the list is built, so they make one row', /const list = visibleFound\(mapped, dismissed\)/.test(scr));
  }
  check('Undo lasts 5 seconds', /UNDO_MS\s*=\s*5000/.test(scr) && /UNDO_MS/.test(scr.replace(/UNDO_MS\s*=\s*5000/, '')));
  check('Undo restores the ids', /restoreIds\(/.test(scr));
  check('Scan again keeps the list, brings removed files back only when it is empty, then calls resetFound', /scanAgain/.test(scr) && /if \(!listed\) \{[^}]*d\.dismissed = new Set\(\)/.test(block(scr, /const scanAgain = useCallback/)) && !/d\.found = /.test(block(scr, /const scanAgain = useCallback/)) && /resetFound\(\)/.test(block(scr, /const scanAgain = useCallback/)));
  check('a VIEW_GONE rejection is ignored', /resetFound\(\)[\s\S]{0,80}\.catch\(/.test(scr));
  check('Scan again is the first button of the header, not while selecting', /onScanAgain/.test(tray) && /testing \? null : !selecting \? \(\s*<IconButton icon="retry" accessibilityLabel=\{foundTray\.scanAgainLabel\}/.test(tray));
  check('the list raises no notice, which would sit behind it', !/showNotice/.test(tray));
  check('the empty tray offers Scan again too', /<EmptyBlock [^\n]*empty\.browser\.noFiles\.title[^\n]*onPress: scanAgain \}/.test(tray) && /const scanAgain = \(\) => \{\s*onScanAgain\(\);/.test(tray));
  check('Undo sits in the line that is always there, so no row moves when it comes or goes', /text: undo\.message,\s*live: true,\s*end: \{ label: foundTray\.undo, onPress: undoNow/.test(tray) && !/undoRow/.test(tray));
  check('Undo stays longer when Android asks for it', /setTimeout\(\(\) => setUndo\(\(current\) => current === next \? null : current\), undoWindowMs\(undoTimeout\.current, UNDO_MS\)\)/.test(scr) && /getRecommendedTimeoutMillis\(UNDO_MS\)/.test(scr));
  check('Scan again asks again for sizes nobody would tell', /forgetUnknownSizes\(\)/.test(block(scr, /const scanAgain = useCallback/)));
  check('a new page starts the list afresh: filters, search and ticks', /if \(movedDocument\) d\.files = newFilesView\(d\.allImages && d\.files\.showSmall\)/.test(block(scr, /onPage: \(id, e\) =>/)) && /d\.files = newFilesView\(d\.allImages && d\.files\.showSmall\)/.test(block(scr, /onLoadError: \(id, e\) =>/)));
  check('the end of private browsing forgets every address whose size was looked up', (scr.match(/endPrivateSiteChoices\(\);\s*clearFoundSizes\(\);/g) ?? []).length === 2 && (scr.match(/endPrivateSiteChoices\(\);/g) ?? []).length === 2);
  check('the screen passes the new props', /onScanAgain=/.test(scr) && /onUndo=/.test(scr));
  const copy = await import('../constants/copy.ts');
  check('copy: scanAgain and undo exist', typeof copy.foundTray.scanAgain === 'string' && typeof copy.foundTray.undo === 'string' && typeof copy.foundTray.removed === 'function' && typeof copy.foundTray.cleared === 'function');
}

screen().then(() => {
  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  console.log('\nall ok');
}, (e) => { console.error(e); process.exit(1); });
