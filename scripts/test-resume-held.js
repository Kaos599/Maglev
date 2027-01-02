#!/usr/bin/env node
// A finished torrent never reads 99%, "Done · {reason}" on the card, Resume is not offered for a
// torrent held by a file health tag (card, swipe, menu, selection, Resume all, Kotlin), and a refused resume explains itself.
// Needs Node 22.18+.
process.removeAllListeners('warning');

const fs = require('fs');
const { readRustModule } = require('./lib/rust-module');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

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

const GB = 1024 * 1024 * 1024;
const row = (o = {}) => ({
  id: 'a', name: 'Season', state: 'PAUSED', pausedBy: 'files_changed', health: 'files_changed', finished: true,
  downloadSpeedBytes: 0, uploadSpeedBytes: 0, downloadedBytes: 24 * GB, totalSizeBytes: 24 * GB, includedBytes: 0,
  progressPercent: 99.6, etaSeconds: -1, error: null, ...o,
});

(async () => {
  const model = await import('../components/transfers/model.ts');
  const rules = await import('../components/transfers/resumeRules.ts');
  const { swipePlan } = await import('../components/transfers/swipe.ts');

  console.log('[card lines]');
  let s = model.torrentStatus(row(), '—');
  check('finished + files_changed: "Done · Files changed", no percent, size on the right', s.lead === 'Done · Files changed' && !s.pct && s.value === '24.0 GB' && s.slot === 'size', JSON.stringify(s));
  s = model.torrentStatus(row({ pausedBy: 'files_missing', health: 'files_missing' }), '—');
  check('files_missing never leads with Done: the card counts the missing files in the warning tone', s.lead === 'Files missing' && !s.pct && s.tone === 'warning' && s.value === '24.0 GB', JSON.stringify(s));
  check('files_missing says "1 file missing" and "N files missing"', model.torrentStatus(row({ pausedBy: 'files_missing', health: 'files_missing', missingFiles: 1 }), '—').lead === '1 file missing' && model.torrentStatus(row({ pausedBy: 'files_missing', health: 'files_missing', missingFiles: 3 }), '—').lead === '3 files missing');
  check('files_missing under a user pause is still not Done', model.torrentStatus(row({ pausedBy: 'user', health: 'files_missing', missingFiles: 2 }), '—').lead === '2 files missing');
  // A seed-limit stop keeps its pause reason and the engine reads it as COMPLETED; seeding is stopped a tick after the scan.
  for (const [state, pausedBy] of [['COMPLETED', 'seed_limit'], ['PAUSED', 'seed_limit'], ['SEEDING', null], ['COMPLETED', null]]) {
    const gone = row({ state, pausedBy, health: 'files_missing', missingFiles: 2 });
    check(`${state}/${pausedBy} with files gone: "2 files missing", Fix files, not Done, not cleared`,
      model.torrentStatus(gone, '—').lead === '2 files missing' && model.torrentCardAction(gone)?.label === 'Fix files'
        && !model.matchesFilter(gone, 'done') && !model.matchesFilter(gone, 'seeding') && model.matchesFilter(gone, 'paused')
        && model.finishedTransfers([gone]).torrents.length === 0);
  }
  const counted = row({ state: 'COMPLETED', pausedBy: 'seed_limit', health: null, missingFiles: 1 });
  check('a counted missing file alone is enough to stop reading Done', model.torrentStatus(counted, '—').lead === '1 file missing' && !model.matchesFilter(counted, 'done'));
  check('a seed-limit stop with every file in place stays Done and is cleared', model.matchesFilter(row({ state: 'COMPLETED', pausedBy: 'seed_limit', health: null }), 'done'));
  s = model.torrentStatus(row({ pausedBy: 'files_foreign', health: 'files_foreign' }), '—');
  check('finished + files_foreign: "Done · Needs your choice"', s.lead === 'Done · Needs your choice' && !s.pct, JSON.stringify(s));
  s = model.torrentStatus(row({ pausedBy: 'user', health: null }), '—');
  check('finished + user pause: "Done · Paused"', s.lead === 'Done · Paused' && !s.pct, JSON.stringify(s));
  s = model.torrentStatus(row({ finished: false, pausedBy: 'user', health: null }), '—');
  check('finished by bytes alone (no flag) is still Done', s.lead === 'Done · Paused' && !s.pct, JSON.stringify(s));
  s = model.torrentStatus(row({ finished: false, pausedBy: 'user', health: null, downloadedBytes: 12 * GB }), '—');
  check('unfinished paused keeps the percent', s.lead === 'Paused' && s.pct === '50%', JSON.stringify(s));
  s = model.torrentStatus(row({ finished: false, pausedBy: 'user', health: null, downloadedBytes: 24 * GB - 1 }), '—');
  check('unfinished never reads above 99', s.pct === '99%', JSON.stringify(s));
  check('seed lines are unchanged', model.torrentStatus(row({ pausedBy: 'seed_limit', health: null }), '—').lead.startsWith('Done'));
  check('storage_full is not turned into Done', model.torrentStatus(row({ pausedBy: 'storage_full', health: 'storage_full', finished: false, downloadedBytes: 12 * GB }), '—').pct === '50%');

  console.log('[no Resume for a held torrent]');
  check('card: files_changed has no button', model.torrentCardAction(row()) === null);
  for (const [tag, label] of [['files_missing', 'Fix files'], ['files_foreign', 'Choose folder']]) {
    const a = model.torrentCardAction(row({ pausedBy: tag, health: tag }));
    check(`card: ${tag} offers ${label}`, !!a && a.kind === 'choose' && a.label === label && a.icon === 'folder', JSON.stringify(a));
    const u = model.torrentCardAction(row({ pausedBy: 'user', health: tag }));
    check(`card: user pause over ${tag} still offers ${label}`, !!u && u.kind === 'choose' && u.label === label, JSON.stringify(u));
  }
  // Files that were there and match nothing: the card says Choose (the answer is Skip them or Replace, not a folder).
  const mm = model.torrentCardAction(row({ pausedBy: 'files_mismatch', health: 'files_mismatch' }));
  check('card: files_mismatch offers Choose', !!mm && mm.kind === 'choose' && mm.label === 'Choose', JSON.stringify(mm));
  check('files_mismatch holds the torrent and needs a choice', model.isHeldByFiles({ health: 'files_mismatch' }) && model.needsChoice({ pausedBy: 'files_mismatch' }));
  check('finished + files_mismatch: "Done · Needs your choice"', model.torrentStatus(row({ pausedBy: 'files_mismatch', health: 'files_mismatch', finished: true }), '—').lead === 'Done · Needs your choice');
  check('card: user pause over a files_changed tag has no button', model.torrentCardAction(row({ pausedBy: 'user' })) === null);
  check('card: a plain user pause still resumes', model.torrentCardAction(row({ pausedBy: 'user', health: null }))?.kind === 'resume');
  check('swipe: no right swipe for a held torrent', swipePlan({ action: model.torrentCardAction(row({ pausedBy: 'user' })), busy: false, selectionMode: false, enabled: true }).right === null);
  check('isHeldByFiles', model.isHeldByFiles(row()) && model.isHeldByFiles({ pausedBy: 'files_missing' }) && model.isHeldByFiles({ health: 'files_foreign' }) && !model.isHeldByFiles({ pausedBy: 'user', health: 'storage_full' }) && !model.isHeldByFiles({}));

  const list = [row({ id: 'h1' }), row({ id: 'h2', pausedBy: 'user' }), row({ id: 'u', pausedBy: 'user', health: null }), row({ id: 'n', pausedBy: null, health: null }), row({ id: 'w', pausedBy: 'wifi_only', health: null }), row({ id: 'd', state: 'DOWNLOADING', pausedBy: null, health: null }), row({ id: 'p', pausedBy: 'user', health: null })];
  check('Resume all and bulk Resume skip held torrents', rules.resumableIds(list, (id) => id === 'p').join() === 'u,n', rules.resumableIds(list).join());

  console.log('[the refused resume]');
  const refused = { ok: false, code: 'UNSUPPORTED', debugMessage: 'Files were changed after downloading. Recheck them first.' };
  let n = rules.resumeFailureNotice(refused, row(), 'Season');
  check('held + UNSUPPORTED: the engine message and an Open action', n.message === refused.debugMessage && n.openTorrent && rules.OPEN_TORRENT_LABEL === 'Open', JSON.stringify(n));
  n = rules.resumeFailureNotice({ ...refused, debugMessage: 'Some files are missing. Choose what to do with them first.', code: 'FILES_MISSING' }, row({ pausedBy: 'files_missing', health: 'files_missing' }), 'Season');
  check('held by files_missing: the engine message and Open', /missing/.test(n.message) && n.openTorrent);
  n = rules.resumeFailureNotice(refused, row({ pausedBy: 'user', health: null }), 'Season');
  check('UNSUPPORTED without a file hold keeps the generic text', n.message === "Couldn't resume Season. Try again." && !n.openTorrent, JSON.stringify(n));
  n = rules.resumeFailureNotice({ ok: false, code: 'FILES_MISSING', debugMessage: 'Some files are missing. Choose what to do with them first.' }, row({ pausedBy: 'user', health: null }), 'Season');
  check('FILES_MISSING before the row shows the tag: the engine message and Open', /missing/.test(n.message) && n.openTorrent, JSON.stringify(n));
  n = rules.resumeFailureNotice({ ok: false, code: 'INTERNAL', debugMessage: 'boom' }, row(), 'Season');
  check('another failure keeps the generic text', n.message === "Couldn't resume Season. Try again." && !n.openTorrent);
  n = rules.resumeFailureNotice({ ok: false, code: 'ALL_FILES_ACCESS_OFF', debugMessage: 'boom' }, row({ pausedBy: 'storage_unavailable', health: 'storage_unavailable' }), 'Season');
  check('access off: the toast names the access and leads to the page with the button', n.message === 'Maglev needs access to all files.' && n.openTorrent === true, JSON.stringify(n));
  n = rules.resumeFailureNotice(refused, undefined, 'Season');
  check('an unknown torrent keeps the generic text', !n.openTorrent);

  console.log('[which failed resume opens the choice dialog]');
  check('FILES_MISSING invites the choice', rules.resumeFailedOnFiles({ ok: false, code: 'FILES_MISSING' }, row({ pausedBy: 'user', health: null })));
  check('UNSUPPORTED on a files_foreign hold invites it', rules.resumeFailedOnFiles({ ok: false, code: 'UNSUPPORTED' }, row({ pausedBy: 'files_foreign', health: 'files_foreign' })));
  check('UNSUPPORTED on a files_changed hold does not', !rules.resumeFailedOnFiles({ ok: false, code: 'UNSUPPORTED' }, row()));
  check('an unrelated failure does not', !rules.resumeFailedOnFiles({ ok: false, code: 'INTERNAL' }, row({ pausedBy: 'files_missing', health: 'files_missing' })) && !rules.resumeFailedOnFiles({ ok: false, code: 'NETWORK' }, undefined));
  check('a resume that worked does not', !rules.resumeFailedOnFiles({ ok: true, code: 'FILES_MISSING' }, undefined));
  const page = read('app/torrent/[id].tsx');
  check('the page marks the Resume only through the files-hold callback', /resumeTorrent\(id, \(\) => \{\s*resumeTriedAt\.current = Date\.now\(\);/.test(page) && !/if \(!ok && !btnRunning\) resumeTriedAt/.test(page));

  console.log('[wiring]');
  const ctx = read('context/EngineContext.tsx');
  check('resume toast reads resumeFailureNotice and opens the torrent page', /resumeFailureNotice\(/.test(ctx) && /actionLabel: OPEN_TORRENT_LABEL/.test(ctx) && /pathname: '\/torrent\/\[id\]'/.test(ctx));
  check('resumeAll uses resumableIds', /resumableIds\(liveRef\.current\.torrents/.test(ctx));
  check('selection mode skips held torrents', /isHeldByFiles\(t\)/.test(read('app/(tabs)/index.tsx')) && /skipTorrent/.test(read('app/(tabs)/index.tsx')));
  const more = read('components/detail/TorrentMoreSheet.tsx');
  check('the ⋮ menu has no Resume row (the header button does it)', !/Resume|onTogglePause/.test(more));
  check('the detail page hides the header Resume when held', /MOVING' \|\| heldByFiles \|\| heldByAccess(?: \|\| snap\.allSkipped)?(?: \|\| doneForGood)? \? null/.test(read('app/torrent/[id].tsx')));
  const kt = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt').replace(/\r\n/g, '\n');
  // Read one block-bodied method and its lock annotation so a neighboring method cannot satisfy a check.
  const method = (name) => kt.match(new RegExp(
    `^(?:    @Synchronized\n)?    (?:private )?fun ${name}\\([\\s\\S]*?^    }`, 'm',
  ))?.[0].replace(/^[ \t]*\/\/.*\n/gm, '') ?? '';
  const ra = method('resumeAll');
  check('Kotlin resumeAll (app and notification) skips file-health holds', /heldByFiles/.test(ra) && /files_changed/.test(ra) && /files_missing/.test(ra) && /files_foreign/.test(ra) && /files_mismatch/.test(ra) && /!heldByFiles/.test(ra));

  console.log('[Pause all membership]');
  const pa = method('pauseAll');
  const add = method('addLocalTorrent');
  for (const [name, delta] of [
    ['remember', /write\(state\(\)\.copy\(keys = keys\(\) \+ added\)\)/],
    ['forget', /write\(state\(\)\.copy\(keys = keys\(\) - removed\)\)/],
  ]) {
    const update = method(name);
    check(`${name} updates saved Pause all membership under one monitor`,
      /^    @Synchronized\n/.test(update) && delta.test(update));
  }
  check('Pause all merges the keys it stopped into saved membership', /hostPauseAll\.remember\(stopped\)/.test(pa));
  const firstFinish = add.indexOf('finishTorrentTicket(');
  const beforeFinish = add.slice(0, firstFinish);
  const publishing = add.slice(firstFinish, add.indexOf('finished = outcome ==', firstFinish));
  check('a delayed ticket checks its bulk mark write before releasing the torrent paused',
    firstFinish >= 0 &&
    /if \(pausedForAll && !hostPauseAll\.remember\(setOf\(key\)\)\) \{\s*handoffError = importSaveFailure\(\)\s*return@held\s*\}/.test(beforeFinish) &&
    /^finishTorrentTicket\(ticket, pauseForAll = pausedForAll\)/.test(publishing) &&
    /if \(outcome == NativeCore\.TICKET_FINISH_PAUSE_REQUIRED\) \{\s*if \(!hostPauseAll\.remember\(setOf\(key\)\)\) \{\s*handoffError = importSaveFailure\(\)\s*return@held\s*\}\s*outcome = finishTorrentTicket\(ticket, pauseForAll = true\)\s*\}/.test(publishing));
  const [torrentResumes, downloadResumes = ''] = ra.split(/(?=^        for \(d in downloadRows\))/m);
  check('notification Resume all uses the saved membership when it contains a paused row',
    /resumeAll\(onlyPausedByAll = true\)/.test(method('resumeAllFromNotification')) &&
    /val only = if \(onlyPausedByAll && pausedByYou\.any \{ it in held \}\) held else null/.test(ra) &&
    /if \(only != null && key !in only\) continue/.test(torrentResumes) &&
    /if \(only != null && key !in only\) continue/.test(downloadResumes));
  const bulkTorrentResume = (body) =>
    /val res = withTorrentStart\(id\) \{ freedAtStopRefusal\(id\) \?: \(canResume\.admitIfReady \{ NativeCore\.nativeReleaseToHealth\(id\) \} \?: rulesChanged\(\)\) \}\s*if \(!hostPauseAll\.completeResume\(key, res, releaseToHealth = true\)\)/.test(body) &&
    /val res = withTorrentStart\(id\) \{ freedAtStopRefusal\(id\) \?: \(canResume\.admitIfReady \{ NativeCore\.nativeResume\(id\) \} \?: rulesChanged\(\)\) \}\s*if \(hostPauseAll\.completeResume\(key, res\)\)/.test(body);
  const bulkDownloadResume = (body) =>
    /val res = copying\.startRows\(transferTargets\(id, download = true\)\) \{\s*canResume\.admitIfReady \{ NativeCore\.nativeResumeDownload\(id\) \} \?: rulesChanged\(\)\s*\} \?: cleanupBusy\(\)\s*if \(hostPauseAll\.completeResume\(key, res\) && !waiting\)/.test(body);
  check('Resume all records outcomes per row and keeps failed or unvisited pause marks',
    bulkTorrentResume(torrentResumes) && bulkDownloadResume(downloadResumes) &&
    /if \(result\["ok"\] != true \|\| \(releaseToHealth && result\["value"\] != true\)\) return false\s*return forget\(setOf\(key\)\)/.test(method('completeResume')) &&
    /return firstFailure \?:/.test(ra) && !/hostPauseAll\.forget\(|savePausedByAll\(/.test(ra));
  check('a successful manual resume removes only that row from Pause all membership',
    /fun dropPausedByAll\(key: String\) = hostPauseAll\.forget\(setOf\(key\)\)/.test(kt));
  const manualResume = (body, admission) =>
    admission.test(body) &&
    /^\s*if \(isOk\(it\)\) dropPausedByAll\(key\)\s*$/m.test(body) &&
    (body.match(/(?:drop|forget)PausedByAll\(/g) || []).length === 1;
  const torrentAdmission = /return admitting \{\s*withTorrentStart\(id\) \{\s*freedAtStopRefusal\(id\) \?: clearedFirst\(key\) \{ call \{ NativeCore\.nativeResume\(id\) \} \}\s*\}\s*\}\.also \{/;
  const downloadAdmission = /return admitting \{\s*withDownloadStart\(id\) \{ clearedFirst\(key\) \{ call \{ NativeCore\.nativeResumeDownload\(id\) \} \} \}\s*\}\.also \{/;
  const exemptResume = (body) =>
    /val res = admitting \{\s*when \{\s*torrentId != null -> withTorrentStart\(torrentId\) \{ freedAtStopRefusal\(torrentId\) \?: call\(block\) \}\s*downloadId != null -> withDownloadStart\(downloadId\) \{ call\(block\) \}\s*else -> call\(block\)\s*\}\s*\}\s*if \(isOk\(res\)\) \{\s*forgetPausedByAll\(key\)\s*ctx\?\.let \{ setWanted\(it, true\) \}\s*\}\s*pollNow\(\)\s*return res/.test(body) &&
    (body.match(/(?:drop|forget)PausedByAll\(/g) || []).length === 1;
  const torrentExemptEntry = (body) =>
    /stagedImportBusy\(id\)\?\.let \{ return it \}\s*return resumeExempt\(DownloadNoticeModel\.keyOfTorrent\(id\), id\) \{ NativeCore\.nativeResumeAnyway\(id\) \}/.test(body);
  const downloadExemptEntry = (body) =>
    /return resumeExempt\(DownloadNoticeModel\.keyOfDownload\(id\), downloadId = id\) \{ NativeCore\.nativeResumeDownloadAnyway\(id\) \}/.test(body);
  const resumeTorrent = method('resumeTorrent');
  const resumeDownload = method('resumeDownload');
  const exempt = method('resumeExempt');
  const resumeAnyway = method('resumeAnyway');
  const resumeDownloadAnyway = method('resumeDownloadAnyway');
  check('the download start guard refuses its own row and destination during cleanup',
    /^    private fun withDownloadStart\(id: String, block: \(\) -> Map<String, Any\?>\): Map<String, Any\?> =\s*copying\.startRows\(transferTargets\(id, download = true\), block\) \?: cleanupBusy\(\)$/m.test(kt));
  check('manual and exempt resumes remove membership only after success',
    manualResume(resumeTorrent, torrentAdmission) && manualResume(resumeDownload, downloadAdmission) &&
    exemptResume(exempt) && torrentExemptEntry(resumeAnyway) && downloadExemptEntry(resumeDownloadAnyway));
  for (const [name, accepts, body, original, replacement] of [
    ['bulk download Resume counts a waiting link as started', bulkDownloadResume, downloadResumes,
      'hostPauseAll.completeResume(key, res) && !waiting', 'hostPauseAll.completeResume(key, res)'],
    ['bulk storage release drops membership without a confirmed handoff', bulkTorrentResume, torrentResumes,
      'hostPauseAll.completeResume(key, res, releaseToHealth = true)', 'hostPauseAll.completeResume(key, res)'],
    ['torrent Resume bypasses cleanup', (source) => manualResume(source, torrentAdmission), resumeTorrent,
      'withTorrentStart(id) {', 'run {'],
    ['torrent Resume ignores files freed at stop', (source) => manualResume(source, torrentAdmission), resumeTorrent,
      'freedAtStopRefusal(id) ?: ', ''],
    ['failed download Resume drops membership', (source) => manualResume(source, downloadAdmission), resumeDownload,
      'if (isOk(it)) dropPausedByAll(key)', 'dropPausedByAll(key)'],
    ['torrent exemption omits its cleanup target', torrentExemptEntry, resumeAnyway,
      'keyOfTorrent(id), id', 'keyOfTorrent(id)'],
    ['download exemption omits its cleanup target', downloadExemptEntry, resumeDownloadAnyway,
      ', downloadId = id', ''],
    ['failed exempt Resume drops membership', exemptResume, exempt,
      'if (isOk(res)) {', 'run {'],
    ['torrent exempt Resume bypasses cleanup', exemptResume, exempt,
      'withTorrentStart(torrentId) {', 'run {'],
  ]) {
    const broken = body.replace(original, replacement);
    check(`rejects a change where ${name}`, broken !== body && !accepts(broken));
  }
  const refreshBefore = (body, action) => {
    const at = body.indexOf(action);
    return at >= 0 && /refreshTargetSpace\(\)\.let \{ if \(!isOk\(it\)\) return it \}/.test(body.slice(0, at));
  };
  check('Resume uses fresh target space before admitting work',
    refreshBefore(resumeTorrent, 'return admitting {') &&
    refreshBefore(resumeDownload, 'return admitting {') &&
    refreshBefore(exempt, 'val res = admitting {') &&
    refreshBefore(ra, 'listWithMarks()'));
  check('Resume all samples Pause all before refreshing target space',
    /val pausesAtResume = pauseAlls\.get\(\)[\s\S]*refreshTargetSpace\(\)/.test(ra));

  console.log('[Pause all during import or Restore]');
  check('staged adds save a prepared import before release and arm it after acknowledgement',
    /if \(!hostPauseAll\.beginImport\(key, tree, pauseCount, queued \|\| userPaused, pausedForAll\)\) \{[\s\S]*?return@held\s*\}\s*importSaved = true/.test(beforeFinish) &&
    !/hostPauseAll\.confirmImport\(/.test(beforeFinish + publishing) &&
    /finished = outcome == NativeCore\.TICKET_FINISH_PUBLISHED\s*if \(finished && importSaved\) \{\s*importConfirmed = hostPauseAll\.confirmImport/.test(add) &&
    /Import\(tree, null, manualPause = paused, prepared = true\)/.test(method('beginImport')) &&
    /putStringSet\(KEY_PAUSED_BY_ALL,[\s\S]*\.putString\(KEY_STAGED_IMPORTS, Json\.toJson\(imports\)\)\.commit\(\)/.test(method('saveStagedImports')));
  check('Pause all takes over a saved pending start and commits membership together',
    /if \(hostPauseAll\.isImporting\(key\)\) \{\s*when \(hostPauseAll\.pauseImport\(key\)\)/.test(pa) &&
    /keys = current\.keys \+ key,[\s\S]*resumeAt = null/.test(method('pauseImport')));
  check('Resume all persists the pending start and schedules a retry without starting around the gate',
    /val pausesAtResume = pauseAlls\.get\(\)/.test(ra) &&
    /if \(hostPauseAll\.isImporting\(key\)\) \{[\s\S]*hostPauseAll\.resumeImport\(key, pausesAtResume\)[\s\S]*startStagedImport\(it, id, retry = true\)[\s\S]*continue/.test(ra));
  const worker = method('startStagedImport');
  check('SAF completion only resumes after checking, retiring the gate and re-reading Pause all',
    /scope\.launch settle@\{[\s\S]*if \(!isOk\(result\)\)[\s\S]*return@settle[\s\S]*val resumeEpoch = pauseAlls\.get\(\)\s*when \(hostPauseAll\.finishImport\(key, attempt, resumeEpoch, stopping\.get\(\)\)\) \{\s*true -> \{\s*if \(pauseAlls\.get\(\) != resumeEpoch \|\| stopping\.get\(\)\) \{[\s\S]*?return@held\s*\}\s*val resumed = call \{ NativeCore\.nativeResume\(id\) \}/.test(worker) &&
    /plan\.step != Step\.READY[\s\S]*resumeAt == pauseCount && !stopping[\s\S]*step = Step\.DONE[\s\S]*if \(!write\([\s\S]*return null[\s\S]*return start/.test(method('finishImport')));
  check('an overlapping Pause all is reconciled at release without delaying the tap',
    /NotStarted\.held \{[\s\S]*val pauseCount = pauseAlls\.get\(\)[\s\S]*shouldPauseRestoredTorrent\(pausesBefore, pauseCount, marked, snapshot\)/.test(beforeFinish) &&
    /opts\["host_pause_epoch"\] = pausesBefore/.test(beforeFinish) &&
    /fun pauseAllsSoFar\(\): Long = pauseAlls\.get\(\)/.test(kt) &&
    /fun addTorrent\(source: String, options: Map<String, Any\?>\): Map<String, Any\?> =\s*addTorrent\(source, options, restorePauseEpoch = null\)/.test(kt) &&
    /val pausesBefore = restorePauseEpoch \?: pauseAllsSoFar\(\)[\s\S]*localizeSource\(source\)[\s\S]*addLocalTorrent\(src, options, pausesBefore\)/.test(
      kt.match(/^    internal fun addTorrent\([^\n]+restorePauseEpoch: Long\?[^\n]+ \{[\s\S]*?^    }/m)?.[0] ?? '') &&
    /\{\s*val epoch = pauseAlls\.incrementAndGet\(\)\s*if \(NativeCore\.loaded\) NativeCore\.nativeNotifyTorrentPauseAll\(epoch\)\s*\}/.test(method('pauseAllRequested')) &&
    /pauseAllRequested\(\)\s*scope\.launch/.test(method('pauseAllFromNotification')));
  const module = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  check('app and notification Pause both cancel an import start through EngineHost',
    /AsyncFunction\("pause"\)[\s\S]*?engine\(promise\) \{ EngineHost\.pauseTorrent\(id\) \}/.test(module) &&
    /if \(torrent\) pauseTorrent\(id\) else pauseDownload\(id\)/.test(method('noticeAction')) &&
    /if \(!hostPauseAll\.pauseImportByHand\(key\)\)[\s\S]*NativeCore\.nativePauseByHand\(id\)/.test(method('pauseTorrent')));
  check('manual torrent Resume and Resume anyway stop at an outstanding import gate',
    /stagedImportBusy\(id\)[\s\S]*NativeCore\.nativeResume\(id\)/.test(resumeTorrent) &&
    /stagedImportBusy\(id\)[\s\S]*NativeCore\.nativeResumeAnyway\(id\)/.test(method('resumeAnyway')));
  // Files deleted while Maglev stays on screen (split screen, a file manager on top) show up within a minute.
  const fg = kt.slice(kt.indexOf('fun onForeground()'), kt.indexOf('fun onForeground()') + 900);
  const bg = kt.slice(kt.indexOf('fun onBackground()'), kt.indexOf('fun onBackground()') + 200);
  const loop = kt.slice(kt.indexOf('private fun startForegroundScans()'), kt.indexOf('private fun startForegroundScans()') + 700);
  check('a 45 s scan runs while the app is on screen', /FOREGROUND_SCAN_MS = 45_000L/.test(kt) && /startForegroundScans\(\)/.test(fg));
  check('the scan stops when the app leaves the screen', /stopForegroundScans\(\)/.test(bg) && /foregroundScanJob\?\.cancel\(\)/.test(kt));
  check('one loop at a time, scans in sequence, only with the engine up', /foregroundScanJob\?\.isActive == true\) return/.test(loop) && /delay\(FOREGROUND_SCAN_MS\)/.test(loop) && /if \(!appInForeground\) break/.test(loop) && /if \(!initialized \|\| scansInFlight\.get\(\) > 0 \|\| resolvesInFlight\.get\(\) > 0\) continue/.test(loop));
  // A scan is a long run of blocking disk checks: it must not run on the control thread that user actions queue on.
  check('the on-screen scans run on the IO pool, not the control thread', /foregroundScanJob = ioScope\.launch/.test(loop) && /ioScope\.launch \{ scanFileHealth\(\) \}/.test(kt));
  const heldRule = kt.slice(kt.indexOf('private fun heldByRule('), kt.indexOf('private fun heldByRule(') + 400);
  check('Pause all leaves a torrent held for a folder choice alone', /files_foreign/.test(heldRule));
  check('Rust pause keeps a held torrent\'s files_foreign tag', /let held = m\.health\.as_deref\(\) == Some\(HEALTH_FILES_FOREIGN\) && m\.pending\.is_some\(\);\s*if !held \{\s*m\.paused_by = Some\(PAUSED_BY_USER/.test(readRustModule('native/maglev-core/src/engine.rs')));

  console.log('[Rust source]');
  const fh = read('native/maglev-core/src/file_health.rs');
  const eng = readRustModule('native/maglev-core/src/engine.rs');
  check('classify_file compares size only', /Some\(s\) if finished && s\.size != now\.size => FileState::Changed/.test(fh));
  check('judge_files refreshes the snapshot mtimes', /refresh_mtimes\(&probes, stats\.finished, snap\)/.test(eng));
  const control = read('native/maglev-core/src/engine/control.rs');
  const recheck = control.slice(control.indexOf('async fn recheck_async('), control.indexOf('async fn settle_after_check('));
  const settle = control.slice(control.indexOf('async fn settle_after_check('), control.indexOf('pub fn delete('));
  const afterReplacement = recheck.match(/let \((?:added, )?replacement, provisional\) = \{[\s\S]*?^        \};([\s\S]*)/m)?.[1] ?? '';
  check('recheck waits for the replacement handle to settle',
    /self\.settle_after_check\(id, &replacement, provisional\)\.await;/.test(afterReplacement) ||
    /if let Some\(current\) = replacement \{\s*self\.settle_after_check\(id, &current, provisional\)\.await;/.test(afterReplacement));
  check('initialization precedes the finished snapshot and only the current handle settles',
    /h\.wait_until_initialized\(\)[\s\S]*finished\.then\(\|\| self\.collect_file_stamps\(h\)\)[\s\S]*self\.tick_lock\.lock\(\)\.await;\s*if !self\.find\(h\.info_hash\(\)\)\.is_some_and\(\|current\| Arc::ptr_eq\(&current, h\)\) \{\s*return;\s*\}\s*if let Some\(stamps\) = stamps \{\s*self\.save_file_snapshot\(id, &stamps\);[\s\S]*settle_recheck\(m, finished\)/.test(settle));
  check('Rust unit tests for the changed-file check exist', /fn mtime_only_change_is_not_changed_and_refreshes_the_snapshot/.test(fh) && /fn size_change_is_changed_and_is_not_refreshed/.test(fh) && /fn missing_file_is_missing_not_refreshed/.test(fh) && /fn recheck_with_good_pieces_clears_the_tag_and_asks_for_a_snapshot/.test(fh));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
  console.log('all passed');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
