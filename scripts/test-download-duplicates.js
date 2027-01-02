// Local fixture for interactive link adds. The production lock and real files are tested in Rust.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { readAndroidStrings } = require('./lib/android-strings');
const read = name => fs.readFileSync(name, 'utf8');
/** Runs the real hook: a new name keeps the last answer on screen, but nothing can act on it until the new one is in. */
async function lookupKeepsPlace(source) {
  const ts = require('typescript');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React } }).outputText;
  const slots = [], timers = [], asked = [];
  let at = 0, effects = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const slot = make => { const i = at++; return slots[i] ??= make(); };
  const react = {
    useState: initial => { const s = slot(() => ({ v: initial })); return [s.v, next => { s.v = typeof next === 'function' ? next(s.v) : next; }]; },
    useRef: initial => slot(() => ({ current: initial })),
    useMemo: (make, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) { s.v = make(); s.deps = deps; } return s.v; },
    useEffect: (run, deps) => { const s = slot(() => ({})); if (!same(s.deps, deps)) effects.push(() => { s.off?.(); s.off = run(); s.deps = deps; }); },
  };
  const deps = {
    '../../constants/addCopy': await import('../constants/addCopy.ts'),
    react: { ...react, default: react }, '../../constants/copy': { empty: {}, notices: {} },
    '../../context/EngineContext': { useEngineActions: () => ({ restartEngine: async () => true }), useEngineState: () => state },
    'maglev-engine': { maglevEngine: { downloadConflict: (url, options) => new Promise(done => asked.push({ name: options.name, done })) } },
    '../../utils/downloadDuplicate': await import('../utils/downloadDuplicate.ts'),
  };
  const state = { removingDl: [] };
  const exports = {};
  const clock = { setTimeout: (run, ms) => timers.push({ run, ms }) , clearTimeout: id => { if (id) timers[id - 1].run = null; } };
  require('vm').runInNewContext(js, { exports, ...clock, require: key => deps[key] ?? {} });
  const target = {};
  let url = 'https://files.test/a.bin', name = 'a.bin', open = true;
  const draw = () => {
    let out;
    for (let i = 0; i < 4; i++) { at = 0; effects = []; out = exports.useDownloadConflict(url, name, target, null, open); effects.forEach(run => run()); }
    return out;
  };
  const tick = ms => timers.filter(t => t.run && t.ms === ms).forEach(t => { const run = t.run; t.run = null; run(); });
  const answer = async res => { tick(100); asked.at(-1).done(res); await new Promise(setImmediate); };
  const hit = { id: 'dl-1', ticket: 't1', state: 'paused', name: 'a.bin' };
  assert.equal(draw().checking, true, 'the first check runs');
  await answer({ ok: true, conflict: hit, plan: 'p1' });
  let seen = draw();
  assert.deepEqual([seen.checking, seen.hit, seen.plan], [false, hit, 'p1']);
  name = 'ab.bin';
  seen = draw();
  assert.deepEqual([seen.checking, seen.hit, seen.plan], [true, hit, undefined], 'the last answer stays, with no plan to act on');
  await answer({ ok: true, conflict: null, plan: 'p2' });
  seen = draw();
  assert.deepEqual([seen.checking, seen.hit, seen.plan], [false, null, 'p2']);
  name = 'abc.bin';
  seen = draw();
  assert.deepEqual([seen.checking, seen.hit, seen.slow], [true, null, false], 'a quick check says nothing');
  tick(300);
  assert.equal(draw().slow, true, 'a slow one does');
  name = 'abcd.bin';
  draw();
  assert.deepEqual([draw().checking, draw().slow], [true, false], 'each letter starts the wait again, so typing never dims');
  await answer({ ok: false, code: 'INVALID_STATE' });
  seen = draw();
  assert.equal(seen.recovery.stopped, false);
  assert.equal(seen.slow, false);
  seen.recheck();
  seen = draw();
  assert.ok(seen.checking && seen.recovery, 'the failed check stays in place while it runs again');
  url = 'https://files.test/other.bin';
  seen = draw();
  assert.ok(seen.checking && !seen.recovery && !seen.hit, 'another link starts with no answer');
  await answer({ ok: true, conflict: hit, plan: 'p3' });
  state.removingDl = ['dl-1'];
  assert.equal(draw().hit, null, 'a transfer on its way out is no match');
  assert.equal(draw().checking, true);
  await answer({ ok: true, conflict: hit, plan: 'p4' });
  draw();
  tick(300);
  assert.equal(draw().slow, true);
  tick(400);
  await answer({ ok: true, conflict: hit, plan: 'p5' });
  assert.equal(draw().slow, true, 'asking again by itself does not blink');
  state.removingDl = [];
  await answer({ ok: false, code: 'NOT_INITIALIZED' });
  assert.ok(draw().recovery);
  const link = url;
  url = '';
  open = false;
  draw();
  url = link;
  open = true;
  assert.equal(draw().recovery, null, 'the same file opened again starts with no answer');
  const foundDownload = read('components/browser/FoundDownload.tsx');
  assert.match(foundDownload, /const contentType = probe\?\.contentType;/,
    'the browser download takes its MIME from the server probe');
  const sortMemo = foundDownload.match(/const sortRequest = useMemo<SortPreviewRequest \| null>\(\s*\(\) => url && sortEnabled \? \{ name: previewName, contentType \} : null,\s*\[([^\]]*)\]/);
  assert.ok(sortMemo?.[1].split(',').map(dep => dep.trim()).includes('contentType'),
    'the browser download includes MIME in sort preview inputs and memo dependencies');
  const sortEffect = foundDownload.match(/maglevEngine\.sortPreview\(sortRequest\)[\s\S]*?^  \}, (.*)\);/m);
  assert.equal(sortEffect?.[1], '[sortRequest]',
    'the browser download sends the MIME-bearing sort request to the engine and runs when it changes');
  assert.match(foundDownload, /useDownloadConflict\([^;]*saveOptions\(save\.target\), contentType, target != null,\s*\);/,
    'the browser duplicate lookup uses the same MIME and runs only while a target is open');
  assert.match(foundDownload, /await startDownload\(t\.url, \{[^;]*\bduplicateMime: contentType,/,
    'the browser checked Start passes the same MIME');
  console.log('PASS a new name keeps the buttons and the last answer in place');
}

async function checkDuplicates() {
  const { MockDownloads, mockSizeFor } = await import('../modules/maglev-engine/src/MaglevMockDownloads.ts');
  const m = new MockDownloads({ blockedReason: () => null, folder: () => '/a', changed: () => {} });
  const saved = new MockDownloads({ blockedReason: () => null, folder: () => '/a', changed: () => {} });
  const original = await saved.add('https://files.test/a.bin', { name: 'a.bin' });
  saved.step(1);
  saved.step(100000);
  saved.step(1);
  assert.equal(saved.stateOf(original.id), 'finished');
  const refused = 'https://files.test/refused';
  const complete = saved.conflict(refused, { name: 'a.bin' });
  const attempt = await saved.add(refused, { name: 'a.bin', duplicateAction: 'replace', duplicateTicket: complete.ticket });
  saved.step(1);
  assert.equal(saved.stateOf(original.id), 'finished');
  assert.equal(complete.replaceable, false);
  assert.equal(attempt.code, 'DUPLICATE');
  const copy = await saved.add(refused, { name: 'a.bin', duplicateAction: 'keep',
    duplicatePlan: saved.plan(refused, { name: 'a.bin' }) });
  saved.step(1);
  assert.equal(saved.stateOf(copy.id), 'needs_link');
  assert.equal(saved.stateOf(original.id), 'finished');
  const retryLink = 'https://files.test/original?retry=1';
  for (const suffix of ['.part', '.maglev-dl.json']) {
    const files = new MockDownloads({ blockedReason: () => null, folder: () => '/a', changed: () => {} });
    const other = await files.add('https://files.test/other', { name: 'a.bin' + suffix });
    files.step(1);
    files.step(100000);
    files.step(1);
    assert.equal(files.stateOf(other.id), 'finished');
    const partial = await files.add('https://files.test/original', { name: 'a.bin' });
    files.step(1);
    files.pause(partial.id);
    const hit = files.conflict(retryLink, { name: 'a.bin' });
    assert.equal(files.snapshots().find(r => r.id === partial.id).downloaded, 0);
    const next = await files.add('https://files.test/reserved', { name: 'a (1).bin' + suffix });
    assert.ok(next.ok);
    const plan = files.plan(retryLink, { name: 'a.bin' });
    const update = await files.refreshUrl(partial.id, retryLink, { name: 'a.bin', duplicateTicket: hit.ticket, duplicatePlan: plan });
    const kept = await files.add(retryLink, { name: 'a.bin', duplicateAction: 'keep', duplicatePlan: plan });
    assert.ok(kept.ok);
    assert.deepEqual([hit.resumable, update.ok ? files.stateOf(partial.id) : update.code, files.snapshots().find(r => r.id === kept.id).name],
      [false, 'INVALID_STATE', 'a (2).bin'], 'protect occupied work names ' + suffix);
    assert.equal(hit.replaceable, false, 'a different download owns ' + suffix);
  }
  const partials = new MockDownloads({ blockedReason: () => null, folder: () => '/a', changed: () => {} });
  const part = await partials.add('https://files.test/start', { name: 'a.bin' });
  partials.step(1);
  partials.step(0.1);
  partials.pause(part.id);
  assert.ok(partials.snapshots()[0].downloaded > 0);
  const pausedPart = partials.conflict(refused, { name: 'a.bin' });
  assert.equal(pausedPart.replaceable, false, 'a ticket cannot prove ownership of existing partial bytes');
  assert.equal((await partials.add(refused, { name: 'a.bin', duplicateAction: 'replace',
    duplicateTicket: pausedPart.ticket })).code, 'DUPLICATE');
  const native = read('native/maglev-core/src/http_dl/driver/duplicates.rs');
  assert.ok(!native.includes('remove_file('), 'replacement must never unlink a preexisting working file');
  console.log('PASS a refused second copy leaves the original intact');
  const opts = { name: 'app.apk', duplicateAction: 'check' };
  const url = 'https://files.test/app?item=1';
  const fresh = 'https://other.test/new';
  assert.equal((await m.add(url, opts)).code, 'DUPLICATE');
  opts.duplicatePlan = m.plan(url, opts);
  for (const duplicateAction of ['check', 'keep']) {
    assert.equal((await m.add(url, { ...opts, duplicateAction, folder: '/b' })).code, 'DUPLICATE');
  }
  assert.equal(m.snapshots().length, 0);
  const first = await m.add(url, opts);
  assert.ok(first.ok);
  const hit = m.conflict(fresh, opts);
  assert.equal(hit.id, first.id);
  assert.equal(m.conflict(url, { name: 'renamed.apk', folder: '/b' }).id, first.id);
  assert.equal(m.conflict(fresh, { ...opts, folder: '/b' }), null);
  assert.equal(m.conflict('https://files.test/app?item=2', { name: 'other.apk' }), null);
  assert.equal(hit.replaceable, false);
  assert.equal(hit.resumable, false);
  assert.equal((await m.add(fresh, { ...opts, duplicatePlan: m.plan(fresh, opts) })).code, 'DUPLICATE');
  assert.equal(m.snapshots().length, 1);
  const both = await m.add(url, { ...opts, duplicateAction: 'keep' });
  assert.ok(both.ok);
  assert.equal(m.snapshots().find(d => d.id === both.id).name, 'app (1).apk');
  const rename = { ...opts, name: 'other.apk', duplicateAction: 'keep' };
  assert.equal((await m.add(url, rename)).code, 'DUPLICATE');
  assert.ok((await m.add(url, { ...rename, duplicatePlan: m.plan(url, rename) })).ok);
  assert.equal((await m.add(fresh, { ...opts, duplicateAction: 'replace', duplicateTicket: hit.ticket })).code, 'DUPLICATE');
  assert.equal(m.snapshots().length, 3);
  console.log('PASS URL, query identity, folder, filename, active protections, keep both and rename');
  const { choices, choiceRows, pendingConflict } = await import('../utils/downloadDuplicate.ts');
  assert.deepEqual(choiceRows({ ...hit, state: 'paused', replaceable: true, resumable: true }), { above: ['transfer', 'keep', 'replace'], main: 'update' });
  assert.deepEqual(choiceRows({ ...hit, state: 'finished' }), { above: ['keep'], main: 'open' });
  assert.deepEqual(choiceRows({ ...hit, state: 'staging' }), { above: [], main: 'keep' });
  assert.deepEqual(choices({ ...hit, state: 'staging' }), ['keep', 'cancel']);
  assert.equal(pendingConflict(hit, [hit.id]), true);
  assert.equal(pendingConflict(hit, ['another']), false);
  assert.equal(pendingConflict(null, [hit.id]), false);
  assert.equal(pendingConflict({ state: 'file' }, [hit.id]), false);
  assert.deepEqual(choices(pausedPart), ['update', 'transfer', 'keep', 'cancel']);
  assert.deepEqual(choices(hit), ['transfer', 'keep', 'cancel']);
  for (const state of ['paused', 'needs_link', 'error']) {
    assert.deepEqual(choices({ ...hit, state, replaceable: true, resumable: true }), ['update', 'transfer', 'keep', 'replace', 'cancel']);
  }
  for (const state of ['file', 'finished']) {
    assert.deepEqual(choices({ ...hit, state, replaceable: true }), ['open', 'keep', 'cancel']);
  }
  m.step(1);
  assert.ok(m.pause(first.id).ok);
  const paused = m.conflict(fresh, opts);
  assert.ok(paused.resumable);
  assert.equal((await m.refreshUrl(first.id, fresh, { ...opts, duplicatePlan: m.plan(fresh, opts), duplicateTicket: paused.ticket })).code, 'FILE_CHANGED');
  assert.equal(m.stateOf(first.id), 'paused');
  const changed = 'https://files.test/app?item=2';
  const refreshed = m.conflict(changed, opts);
  assert.notEqual(refreshed.ticket, paused.ticket);
  assert.equal((await m.refreshUrl(first.id, changed, { ...opts, duplicateTicket: paused.ticket })).code, 'INVALID_STATE');
  assert.equal((await m.refreshUrl(first.id, changed, { ...opts, duplicateTicket: refreshed.ticket })).code, 'INVALID_STATE');
  assert.ok((await m.refreshUrl(first.id, changed, { ...opts, duplicatePlan: m.plan(changed, opts), duplicateTicket: refreshed.ticket })).ok);
  assert.equal(m.stateOf(first.id), 'queued');
  const queued = await m.add(fresh, { name: 'wait.bin', paused: true, queued: true });
  m.step(1);
  assert.equal(m.conflict(fresh, { name: 'wait.bin' }).replaceable, false);
  assert.equal(m.stateOf(queued.id), 'paused');
  console.log('PASS mismatch preserves state, stale refresh rejected, verified update resumes, queued protected');
  const { lookupRecovery } = await import('../utils/downloadDuplicate.ts');
  const calls = [];
  let succeeds = false;
  const recover = error => lookupRecovery(error, async () => { calls.push('restart'); return succeeds; }, () => calls.push('poll'));
  const stopped = recover({ code: 'NOT_INITIALIZED' });
  assert.equal(stopped.label, 'Start the downloader');
  assert.deepEqual(calls, []);
  await Promise.all([stopped.onPress(), stopped.onPress()]);
  assert.deepEqual(calls, ['restart']);
  succeeds = true;
  await stopped.onPress();
  assert.deepEqual(calls, ['restart', 'restart', 'poll']);
  const rejected = lookupRecovery({ code: 'NOT_INITIALIZED' }, async () => { throw Error('offline'); }, () => calls.push('poll'));
  assert.equal(await rejected.onPress(), false);
  const retry = recover({ code: 'INVALID_STATE' });
  assert.equal(retry.label, 'Check Transfers again');
  await retry.onPress();
  assert.deepEqual(calls, ['restart', 'restart', 'poll', 'poll']);
  const panel = read('components/add/DuplicateChoices.tsx');
  assert.match(panel, /lookupRecovery\(kept\.error, restartEngine, recheck\)/);
  await lookupKeepsPlace(panel);
  assert.match(panel, /plan: res\.plan/);
  const panelUi = panel.slice(panel.indexOf("{step === 'ask' ? ("), panel.indexOf('/** An expired URL'));
  const askUi = panelUi.slice(0, panelUi.indexOf(') : ('));
  const confirmUi = panelUi.slice(askUi.length);
  assert.match(askUi, /above\.map\([\s\S]*?<ButtonPair>\s*\{choiceButton\(main, 'primary'\)\}\s*\{choiceButton\('cancel', 'secondary'\)\}\s*<\/ButtonPair>/,
    'the other choices sit above the last row, which is Cancel on the left and the main action on the right');
  assert.match(askUi, /above\.map\(c => choiceButton\(c, 'secondary'\)\)/, 'only the main action is filled');
  const { addCopy } = await import('../constants/addCopy.ts');
  assert.deepEqual([addCopy.startOver, addCopy.replace, addCopy.keepOldLink, addCopy.cancel], ['Start over…', 'Replace', 'Keep old link', 'Cancel']);
  assert.match(confirmUi, /<ButtonPair>[\s\S]*?label=\{step === 'mismatch' \? addCopy\.startOver : addCopy\.replace\}[\s\S]*?label=\{step === 'mismatch' \? addCopy\.keepOldLink : decisionCopy\.cancel\.duplicate\}[\s\S]*?<\/ButtonPair>/,
    'replacing is on the right and the way back on the left');
  assert.ok(panel.includes("if (!hit || hit.state === 'staging') return null"));
  assert.ok(panel.includes('pendingConflict(current?.hit, removingDl)'));
  assert.ok(panel.includes('if (!waiting) return'));
  assert.ok(panel.includes("if (choice === 'cancel') return onCancel()"));
  assert.match(panel, /if \(step !== 'confirm'\) \{\s*haptic\('warn'\);\s*return setStep\('confirm'\)/);
  assert.ok(panel.includes("duplicateAction: 'replace', duplicateTicket: hit.ticket"));
  assert.ok(panel.includes("res.code === 'FILE_CHANGED') setStep('mismatch')"));
  assert.ok(!panel.includes('restart: true') && !panel.includes('removeDownload('));
  assert.ok(panel.includes('...request.options, ...extra, duplicateTicket: hit.ticket'));
  const root = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
  const host = read(root + 'EngineHost.kt');
  assert.match(panel, /duplicateTicket: hit.ticket, duplicatePlan: plan/);
  const copies = host.slice(host.indexOf('private fun copyStagedDownloads('), host.indexOf('private fun announceCopyFailed('));
  assert.ok(copies.includes('stagedDownloadTree(c, d, id, folder, downloads)'));
  assert.ok(copies.includes('freeStagedLink(c, key, folder, name, copiedRel, tree, created.toString())'));
  assert.match(copies, /if \(StorageManager\.copiedUri\(c, key\) != doc \|\| !StorageManager\.isCopied\(c, key, folder, tree\.toString\(\)\)\) return\s*StorageManager\.freeStagedDownload\(c, folder, name, rel, tree\)/);
  assert.ok(!copies.includes('StorageManager.customUri(c)'));
  const staged = host.slice(host.indexOf('private fun stagedConflict('), host.indexOf('fun addDownload('));
  assert.match(staged, /if \(relative != null && tree != null\) \{\s*stagedConflict\(c, tree, relative, open\)/);
  assert.ok(staged.includes('SafStorageManager.findInTree('));
  assert.ok(staged.includes('"replaceable" to false') && staged.includes('FileActions.openUri('));
  assert.ok(!staged.includes('deleteFromTree'));
  assert.ok(host.includes('opts["duplicate_action"] == "check" && opts["duplicate_staged"] == true'));
  const offline = 'https://files.test/offline.bin';
  const local = { name: 'offline.bin', paused: true, queued: true, duplicateAction: 'check' };
  local.duplicatePlan = saved.plan(offline, local);
  const waiting = await saved.add(offline, local);
  assert.equal(saved.stateOf(waiting.id), 'paused');
  saved.step(1);
  assert.equal(saved.stateOf(waiting.id), 'paused');
  assert.equal((await saved.add(offline, local)).code, 'DUPLICATE');
  assert.equal((await saved.add(offline, { ...local, folder: '/b' })).code, 'DUPLICATE');
  saved.resume(waiting.id);
  saved.step(1);
  assert.equal(saved.stateOf(waiting.id), 'error');
  console.log('PASS offline queue checks the plan and defers the probe to Resume');
  // The size the screen showed stays on the queued row, is no reason to refuse another link, and goes once the link answers.
  const seen = async (url, seenSize) => {
    const opts = { name: url.slice(-5), paused: true, queued: true, duplicateAction: 'check', seenSize };
    const { id } = await sized.add(url, { ...opts, duplicatePlan: sized.plan(url, opts) });
    return { id, size: () => sized.snapshots().find(d => d.id === id).size };
  };
  const sized = new MockDownloads({ blockedReason: () => null, folder: () => '/a', changed: () => {} });
  const shown = await seen('https://files.test/a.zip', 524288);
  sized.step(1);
  assert.equal(shown.size(), 524288);
  sized.resume(shown.id);
  sized.step(1);
  assert.equal(shown.size(), mockSizeFor('https://files.test/a.zip'));
  const moved = await seen('https://files.test/b.zip', 524288);
  assert.equal((await sized.refreshUrl(moved.id, 'https://files.test/c.zip', {})).ok, true);
  assert.equal(moved.size(), null);
  for (const [i, bad] of [-1, 0, 1.5, NaN, null, undefined].entries()) {
    assert.equal((await seen(`https://files.test/${i}.bin`, bad)).size(), null);
  }
  console.log('PASS a queued row shows the size the screen showed until its link answers');
  const share = read(root + 'share/QuickShareAdd.kt');
  assert.ok(share.includes('"duplicatePlan" to file?.plan'));
  assert.ok(share.includes('knownInfo.plan != got.plan'));
  assert.match(share, /EngineHost\.downloadConflict/);
  assert.match(share, /"duplicateAction" to "check"/);
  const activity = read(root + 'share/QuickShareActivity.kt');
  assert.match(share, /EngineHost\.activeBlocksList\(\)[\s\S]*?"offline"[\s\S]*?if \(blocked\) null else EngineHost\.probeUrl/);
  assert.match(share, /probe\["code"\] == "BLOCKED"[\s\S]*?queueOnly = true/);
  assert.match(share, /paused -> knownInfo[\s\S]*?login.isNotEmpty\(\) -> .*probeUrl/);
  // Follow a direct automatic share through the worker to the same local check as the card.
  assert.match(activity, /if \(addable && !fromBrowser && QuickSharePrefs\.addWithoutAsking\(applicationContext\)\) \{\s*setContentView\(View\(this\)\)\s*addWithoutCard\(\)/);
  const automatic = activity.split('private fun addWithoutCard() {')[1].split('\n    }')[0];
  assert.match(automatic, /QuickShareAdd\.add\(app, cls, localTorrent, knownInfo = info\)/);
  assert.match(automatic, /val blocked = out\.blockedFile\s+if \(blocked != null\) settle\(cls, blocked\)\s+ui\.post/,
    'automatic offline adds must inspect the blocked file locally before rendering');
  assert.match(automatic, /if \(blocked == null\) \{\s*finishAdd\(out\)[\s\S]*?if \(isDestroyed \|\| isFinishing\) return@post\s+adding = false\s+if \(card == null\) attachCard\(\)\s+render\(\)/);
  assert.doesNotMatch(automatic, /\binspect\(|probeUrl\(|signedIn = true/);
  assert.match(share, /if \(candidate\.queueOnly && !paused\) \{\s*return Outcome\(false, "CHECK_LINK", false, false, blockedFile = candidate\)/);
  assert.equal(share.match(/blockedFile = /g)?.length, 1, 'only a network hold supplies the fallback');
  console.log('PASS automatic blocked file returns to the inspected queue card');
  assert.ok(share.includes('candidate.queueOnly && !paused'));
  assert.match(activity, /info.queueOnly -> CardState\([^)]*folderName\(\)[\s\S]*?addButton\(CardAction.ADD_TO_QUEUE/);
  assert.ok(activity.indexOf('FILE_LINK && e != null') < activity.indexOf('info.queueOnly ->'));
  assert.ok(activity.includes('QuickShareAdd.checkedFile(c, got)'));
  const settle = activity.split('private fun settle(')[1].split('\n    }')[0];
  assert.match(settle, /QuickShareAdd\.checkedFile\(c, got\)[\s\S]*?info = checked[\s\S]*?checked\.sizeBytes\?\.let \{ QuickShareAdd\.lowSpace\(it, checked\.largestFile\) \}/,
    'the share card keeps the duplicate plan and checks the largest file against the card limit');
  assert.match(share, /largestFile: Long\? = sizeBytes/);
  assert.match(share, /largestFile = Admission\.largestFile\(files\)/);
  assert.ok(activity.includes('checkLink || info.plan == null'));
  assert.ok(share.includes('if (knownInfo?.plan != null && knownInfo.plan != got.plan) return Outcome(false, "CHECK_LINK"'));
  assert.ok(host.includes('StorageManager.bindDownloadTree('));
  assert.ok(staged.includes('it + ("plan" to res["plan"])'));
  assert.ok(activity.includes('out.duplicate && cls.kind == ShareKind.FILE_LINK'));
  assert.ok(activity.includes('if (card == null) attachCard()'));
  const android = await readAndroidStrings();
  assert.ok(activity.includes('CardButton(CardAction.OPEN_IN_MAGLEV, text(R.string.maglev_share_card_review_choices))'));
  assert.equal(android.maglev_share_card_review_choices, 'Review choices');
  assert.ok(activity.includes('CardAction.OPEN_IN_MAGLEV -> openMaglev(null)'));
  const { browserCopy } = await import('../constants/browserCopy.ts');
  assert.equal(addCopy.start, 'Start');
  assert.equal(browserCopy.download.start, 'Start');
  assert.equal(addCopy.cancel, 'Cancel');
  assert.equal(browserCopy.download.cancel, 'Cancel');
  for (const file of ['app/add-download.tsx', 'components/browser/FoundDownload.tsx']) {
    const s = read(file);
    assert.ok(s.includes('useDownloadConflict(') && s.includes('<DuplicateChoices'));
    assert.ok(s.includes('duplicate.recheck()'));
    assert.ok(s.includes('duplicatePlan: duplicate.plan'));
    assert.match(s, /probeUrl\([^;]*passiveProbe: true/);
    assert.ok(s.includes('<StoppedProbe'));
    assert.ok(s.includes('<LookupRecovery recovery={duplicate.recovery}'));
    assert.doesNotMatch(s, /duplicate\.checking \?[^:]*: duplicate\.recovery/, file + ' keeps its buttons while a name is checked');
    assert.match(s, /label=\{queueCopy\.addToQueue\}[^>]*?duplicate\.checking/, file + ' waits for the answer before Add to queue');
    const start = file.startsWith('app/') ? /label=\{addCopy\.start\}[^>]*?duplicate\.checking/ : /label=\{bc\.download\.start\}[^>]*?duplicate\.checking/;
    assert.match(s, start, file + ' waits for the answer before Start');
    assert.equal(s.match(/held=\{duplicate\.checking\}/g)?.length, 2, file + ' cannot be pressed during a check');
    assert.doesNotMatch(s, /disabled=\{[^}]*duplicate\.checking/, file + ' dims only for a slow check');
    assert.equal(s.match(/disabled=\{[^}]*duplicate\.slow/g)?.length, 2);
    const cancel = s.match(/<Button label=\{(?:addCopy|bc\.download)\.cancel\}[^>]*>/g);
    assert.ok(cancel?.length && cancel.every(button => !/duplicate\.(checking|slow)/.test(button)), file + ' can always be canceled');
    assert.match(s, /<LookupRecovery recovery=\{duplicate\.recovery\}[^>]*onCancel=/, file + ' offers Cancel when the check fails');
    assert.ok(!s.includes('if (ok) void start(false, queuedAdd)'));
    assert.match(s, /await startDownload\((?:urlRef\.current|t\.url), \{[^;]*duplicateAction: 'check'/);
    assert.ok(!s.includes('maglevEngine.addDownload('));
    assert.ok(s.includes('<ExistingAfterError'));
  }
  const pair = read('components/add/DuplicateChoices.tsx');
  assert.equal(pair.match(/held=\{checking(?: && c !== 'cancel')?\}/g)?.length, 4, 'every kept answer is held during a check');
  for (const file of ['components/ui/Button.tsx', 'components/ui/MorphButton.tsx']) {
    const s = read(file);
    assert.match(s, /const inactive = disabled \|\| held \|\| (loading|morphed);/, file);
    assert.match(s, /onPress=\{inactive \? undefined : onPress\}\s*disabled=\{inactive\}/, file + ' cannot be pressed while held');
    assert.match(s, /[\[ ]disabled && (!morphed && )?styles\.disabled/, file + ' looks the same while held');
  }
  const addLink = read('app/add-download.tsx');
  const ready = addLink.slice(addLink.indexOf('// ---------- Ready ----------'));
  assert.match(ready, /addStopped \? \(\s*<StoppedProbe[^>]*reason=\{addError \?\? undefined\}[\s\S]*?duplicate\.recheck\(\);[\s\S]*?onCancel=\{close\}/,
    'a stopped downloader names itself, offers its start button and only checks again');
  assert.match(ready, /addError && !addStopped \?/, 'the reason is not a second banner');
  assert.doesNotMatch(ready.slice(ready.indexOf('<StoppedProbe'), ready.indexOf('onCancel={close}')), /start\(|startSite\(/, 'the start button never adds');
  console.log('PASS state-specific choices and Add, browser and Quick Share wiring');
}

module.exports = checkDuplicates;
if (require.main === module) checkDuplicates().catch(e => { console.error(e); process.exitCode = 1; });

const manager = read('native/maglev-core/src/http_dl/driver/manager.rs');
const restore = manager.slice(manager.indexOf('for mut rec in parsed.records'), manager.indexOf('Self::restore_keep_checkpoint(&mut rec)'));
assert.match(restore, /if rec.state != State::Finished \{\s*publication::recover_legacy_part\(&mut rec\);\s*files::recover_final_part\(&rec\);\s*\}/,
  'restart must recover interrupted file moves before trusting saved progress');

const publication = read('native/maglev-core/src/http_dl/driver/publication.rs');
assert.ok(publication.includes('create_new(true)'), 'fresh parts require exclusive creation');
assert.ok(publication.includes('identity'), 'resumes require the opened file identity');

// Explore the bounded publication model without filesystem timing assumptions.
function checkPublication(design) {
  const queue = [];
  for (const mode of ['fresh', 'resume', 'startover', 'restart']) {
    for (const entry of ['absent', 'owned']) {
      queue.push({ mode, entry, receipt: entry === 'owned', phase: 'check', effect: 'none' });
    }
  }
  const seen = new Set();
  while (queue.length) {
    const state = queue.pop();
    const key = JSON.stringify(state);
    if (seen.has(key)) continue;
    seen.add(key);
    const { mode, entry, receipt, phase, effect } = state;
    if (entry === 'foreign' && effect === 'write') return false;
    if (phase === 'done') continue;
    if (entry !== 'foreign') queue.push({ ...state, entry: 'foreign' });
    if (phase === 'check') queue.push({ ...state, phase: 'open' });
    else if (mode === 'fresh' || mode === 'startover') {
      const write = entry === 'absent' || design === 'truncate';
      queue.push({ ...state, phase: 'done', effect: write ? 'write' : 'refused',
        entry: write && entry === 'absent' ? 'owned' : entry, receipt: write || receipt });
    } else {
      const write = (entry === 'owned' && receipt) || design === 'unchecked';
      queue.push({ ...state, phase: 'done', effect: write ? 'write' : 'refused' });
    }
  }
  return true;
}
assert.equal(checkPublication('safe'), true);
assert.equal(checkPublication('truncate'), false);
assert.equal(checkPublication('unchecked'), false);
console.log('PASS publication model rejects truncation and unchecked resume');
