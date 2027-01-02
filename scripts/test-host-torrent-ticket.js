#!/usr/bin/env node
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const kotlin = 'modules/maglev-engine/android/src/main/java/com/maglev/engine';
const host = read(kotlin + '/EngineHost.kt');
const core = read(kotlin + '/NativeCore.kt');
const add = read('native/maglev-core/src/engine/add.rs');
const restore = read('native/maglev-core/src/engine/control.rs');
const localAdd = host.split('private fun addLocalTorrent(')[1].split('private fun takeQueued(')[0];

test('an unreadable add reply recovers by ticket before queue or staging work', () => {
  assert.match(localAdd, /nativeAddTorrent[\s\S]*nativeRecoverTorrentAdd\(ticket\)[\s\S]*NotStarted\.onAdded/);
  assert.match(localAdd, /receiptId\(res\)\s*\?:[\s\S]*return/);
  assert.equal((localAdd.match(/NativeCore\.nativeAddTorrent\(/g) || []).length, 1);
  assert.match(add, /pub fn recover_torrent_add[\s\S]*host_add_result/);
});

function checkGuardedInstall(source) {
  const install = source.split('fun install(): Map<String, Any?> = copying.changeRows {')[1]?.split('\n        }')[0];
  assert.ok(install, 'install must return the result of copying.changeRows');
  assert.match(install, /if \(!finished\) return@changeRows handoffError/);
  assert.equal((source.match(/\binstall\(\)/g) || []).length, 2, 'install must have exactly one caller');
  assert.match(source, /val result = try \{\s*admitting \{\s*val targets = if \(repair && expected != null\) transferTargets\(expected\)\s*else copyTargets\(opts\["output_folder"\] as\? String, tree\)\s*copying\.startRows\(targets\) \{ install\(\) \} \?: cleanupBusy\(\)\s*\}\s*\} catch/);
}

test('a failed finish fails the add, cancels the import start and abandons the owned ticket', () => {
  assert.match(core, /private external fun nativeFinishTorrentAddV3\([^\n]+\): Int/);
  assert.match(core, /fun nativeFinishTorrentAdd\([^\n]+\): Int[\s\S]*nativeFinishTorrentAddV3\(ticket, pauseForAll, abandon\)/);
  checkGuardedInstall(localAdd);
  assert.match(localAdd, /finally \{\s*if \(!finished\) \{[\s\S]*hostPauseAll\.abortImport[\s\S]*val abandoned = finishTorrentTicket\(ticket, pauseForAll = false, abandon = true\)/);
});

test('confirmed Restore keeps its gate through Pause all reconciliation and does not add queue marks', () => {
  assert.match(localAdd, /if \(repair\)[\s\S]*shouldPauseRestoredTorrent[\s\S]*else \{[\s\S]*NotStarted\.onAdded[\s\S]*finishTorrentTicket/);
  assert.match(add, /retry_saved_with_ticket\(&id, hash, Some\(resolved\.torrent_bytes\), opts\.host_ticket\.as_deref\(\)\)/);
  const handoff = restore.split('fn retry_saved_with_ticket(')[1].split('fn resume_with(')[0];
  assert.match(handoff, /row\.host_ticket = Some[\s\S]*retry_restore[\s\S]*finish_retry/);
});

test('a staged ticket is released only after a checked durable import and pause save', () => {
  assert.match(localAdd, /if \(!hostPauseAll\.beginImport\([^\n]*\)\) \{[\s\S]*?return@held[\s\S]*outcome = finishTorrentTicket/);
  assert.match(localAdd, /if \(pausedForAll && !hostPauseAll\.remember\(setOf\(key\)\)\) \{[\s\S]*?return@held/);
  assert.match(host, /putStringSet\(KEY_PAUSED_BY_ALL,[\s\S]*?putString\(KEY_STAGED_IMPORTS,[\s\S]*?\.commit\(\)/);
});

function checkManualRecheck(source) {
  assert.match(source, /^    fun recheckTorrent\(id: String\): Map<String, Any\?> = admitting \{\s*withTorrentStart\(id\) \{\s*stagedImportBusy\(id, userRecheck = true\) \?: call \{ NativeCore\.nativeRecheck\(id, true\) \}\s*\}\s*\}\.also \{ pollNow\(\) \}$/m);
  assert.match(source, /^    private fun withTorrentStart\(id: String, block: \(\) -> Map<String, Any\?>\): Map<String, Any\?> =\s*copying\.startRows\(transferTargets\(id\), block\) \?: cleanupBusy\(\)$/m);
}

test('an unfinished import gates starts and manual Recheck, and its checks are fallible', () => {
  const module = read(kotlin + '/MaglevEngineModule.kt');
  assert.match(module, /AsyncFunction\("recheck"\)[\s\S]*EngineHost\.recheckTorrent\(id\)/);
  for (const method of ['resumeTorrent', 'resumeAnyway', 'recheckTorrent']) {
    const body = host.split('fun ' + method + '(')[1]?.split('\n    }')[0] || '';
    assert.match(body, /stagedImportBusy\(id/);
  }
  assert.match(host, /if \(!stillCurrent\(\)\) return stopped\s+val checked = admit \{ NativeCore\.nativeRecheck\(id, userRecheck\) \}\s+if \(!isOk\(checked\)\) return checked\s+if \(!stillCurrent\(\)\) return stopped/);
  checkManualRecheck(host);
  assert.match(host, /if \(!isOk\(result\)\)[\s\S]*reportImportFailure/);
});

test('Resume all retains the first failure while trying later rows', () => {
  const body = host.split('fun resumeAll(')[1].split('\n    }')[0];
  assert.match(body, /var firstFailure[\s\S]*for \(t in torrentRows\)[\s\S]*for \(d in downloadRows\)[\s\S]*return firstFailure \?:/);
  assert.match(body, /if \(firstFailure == null\) firstFailure =/);
});

test('Pause all taps never wait on the ticket handoff and staged adds reconcile a later tap', () => {
  const tap = host.split('fun pauseAllRequested() {')[1].split('\n    }')[0];
  assert.match(tap, /^\s*val epoch = pauseAlls\.incrementAndGet\(\)\s*if \(NativeCore\.loaded\) NativeCore\.nativeNotifyTorrentPauseAll\(epoch\)\s*$/);
  assert.match(localAdd, /finishTorrentTicket\(ticket, pauseForAll = pausedForAll\)[\s\S]*pauseAlls\.get\(\) != pauseCount[\s\S]*hostPauseAll\.pauseImport\(key\)/);
  assert.match(localAdd, /finally \{[\s\S]*hostPauseAll\.abortImport[\s\S]*finishTorrentTicket\(ticket, pauseForAll = false, abandon = true\)/);
});

test('only the native finish acknowledgement can arm a prepared import', () => {
  assert.match(host, /data class Import\([\s\S]*?prepared: Boolean/);
  assert.match(host, /fun beginImport[\s\S]*?Import\(tree, null,[^\n]*prepared = true\)/);
  assert.match(localAdd, /finished = outcome == NativeCore\.TICKET_FINISH_PUBLISHED[\s\S]*if \(finished && importSaved\)[\s\S]*hostPauseAll\.confirmImport/);
});

test('resume and storage write disagreement are reconciled with a native pause', () => {
  const worker = host.split('private fun startStagedImport(')[1].split('private fun prepareStagedImport(')[0];
  assert.match(worker, /hostPauseAll\.finishImport[\s\S]*NativeCore\.nativeResume\(id\)[\s\S]*hostPauseAll\.completeResume\(key, resumed\)[\s\S]*if \(pauseRaced \|\| !accepted\)[\s\S]*NativeCore\.nativePause\(id\)/);
  assert.match(host, /fun finishImport[\s\S]*?write\([\s\S]*step = Step\.DONE/);
});

function checkGuardedFolderChoice(source) {
  const entry = source.split('fun resolveFiles(')[1]?.split('\n    }')[0] || '';
  const choice = source.split('private fun resolveFilesOwned(')[1]?.split('\n    }')[0] || '';
  assert.equal((source.match(/\bresolveFilesOwned\(/g) || []).length, 2, 'folder choice must have exactly one caller');
  assert.match(entry, /val extra = when \{\s*dir\.startsWith\("content:\/\/"\) -> SafStorageManager\.treeToPosixPath\(Uri\.parse\(dir\)\)\s*\?\.let \{ copyTargets\(it\) \} \?: setOf\("\*"\)\s*dir\.isNotBlank\(\) -> copyTargets\(dir\)\s*else -> emptySet\(\)\s*\}/);
  assert.match(entry, /return admitting \{\s*copying\.startRows\(transferTargets\(id\) \+ extra\) \{ resolveFilesOwned\(id, action, indices, dir, selectionJson\) \} \?: cleanupBusy\(\)\s*\}/);
  assert.match(choice, /val foreignChoice = if \(isImporting && action == "folder"\) \{[\s\S]*?snapshot\?\.get\("health"\) == "files_foreign"\s*\} else false\s*if \(isImporting && !foreignChoice\) stagedImportBusy\(id, recoverUntracked = false\)\?\.let \{ return it \}/);
  assert.match(choice, /val saved = savedElsewhere\(id\)[\s\S]*?if \(foreignChoice\) \{\s*NotStarted\.held \{\s*if \(hostPauseAll\.importIsActive\(key\)\) return@held false\s*hostPauseAll\.releaseImportForChoice\(key\)\s*\}\.let \{ allowed -> if \(!allowed\) return importSaveFailure\(\) \}\s*\}[\s\S]*?NativeCore\.nativeResolveFiles\(id, action, Json\.toJson\(indices\), target, selectionJson, saved\)/);
  assert.equal((choice.match(/\bNativeCore\.nativeResolveFiles\(/g) || []).length, 1);
}

test('Recheck on READY actually checks and a foreign-file hold can choose a folder', () => {
  assert.match(host, /step == HostPauseAllState\.Step\.CHECK \|\| userRecheck[\s\S]*NativeCore\.nativeRecheck\(id, userRecheck\)/);
  checkGuardedFolderChoice(host);
});

test('a failed initial journal write keeps a paused recovery gate and permits abandon', () => {
  assert.match(localAdd, /!hostPauseAll\.beginImport[\s\S]*hostPauseAll\.retainUnjournaledImport\(key, tree\)[\s\S]*return@held/);
  assert.match(localAdd, /handoffError = importSaveFailure\(\) \+ \("id" to newId\)/);
  assert.match(host, /fun needsStagingRecovery[\s\S]*StorageManager\.isStagingPath/);
});

test('a tap forwards its epoch without a host lock and an epoch mismatch retries after the mark commit', () => {
  const tap = host.split('fun pauseAllRequested() {')[1].split('\n    }')[0];
  assert.match(tap, /val epoch = pauseAlls\.incrementAndGet\(\)\s*if \(NativeCore\.loaded\) NativeCore\.nativeNotifyTorrentPauseAll\(epoch\)/);
  assert.doesNotMatch(tap, /synchronized|NotStarted|scope\.launch/);
  assert.match(localAdd, /opts\["host_pause_epoch"\] = pausesBefore/);
  assert.match(localAdd, /outcome == NativeCore\.TICKET_FINISH_PAUSE_REQUIRED[\s\S]*!hostPauseAll\.remember\(setOf\(key\)\)[\s\S]*finishTorrentTicket\(ticket, pauseForAll = true\)/);
});

function checkPausedAbandon(source) {
  const cleanup = source.split('} finally {')[1];
  const guarded = cleanup.match(new RegExp([
    String.raw`^\s*if \(!finished\) \{`,
    String.raw`(?<copyIndent> +)copying\.changeRows \{`,
    String.raw`\k<copyIndent>    NotStarted\.held \{`,
    String.raw`(?<heldIndent>\k<copyIndent>        )val id = installedId`,
    String.raw`\k<heldIndent>try \{`,
    String.raw`(?<rollback>[\s\S]*?)^\k<heldIndent>\} catch \(e: Exception\) \{`,
    String.raw`(?<rollbackFailure>[\s\S]*?)^\k<heldIndent>\}`,
    String.raw`(?:\k<heldIndent>//[^\n]*\n)*\k<heldIndent>val abandoned = finishTorrentTicket\(ticket, pauseForAll = false, abandon = true\)$`,
  ].join('\n'), 'm'));
  assert.ok(guarded, 'abandon must follow rollback inside the same guards, outside the receipt and rollback checks');
  const { rollback, rollbackFailure } = guarded.groups;
  assert.match(rollback, /if \(id != null\) \{\s*val key = DownloadNoticeModel\.keyOfTorrent\(id\)/);
  assert.match(rollback, /if \(importSaved && !hostPauseAll\.abortImport\(key, bulkWasMarked\)\) \{\s*cleanupError = importSaveFailure\(\)\s*\}/);
  assert.match(rollbackFailure, /cleanupError = importSaveFailure\(\) \+ \("id" to id\)/);
  assert.doesNotMatch(rollback + rollbackFailure, /\b(?:return|throw)\b/, 'rollback must fall through to abandon');
  assert.match(cleanup, /abandoned != NativeCore\.TICKET_FINISH_PUBLISHED && \(id != null \|\| addUnresolved\)[\s\S]*cleanupError = if \(id == null\) restart else/);
  assert.match(cleanup, /abandoned == NativeCore\.TICKET_FINISH_PUBLISHED && id == null\) \{\s*cleanupError = failure/);
  assert.match(cleanup, /return cleanupError \?: result/);
}

test('paused abandon runs by ticket without a receipt or a persisted rollback', () => {
  checkPausedAbandon(localAdd);
});

for (const [name, check, source, original, replacement] of [
  ['install bypasses cleanup', checkGuardedInstall, localAdd,
    'copying.startRows(targets) { install() } ?: cleanupBusy()', 'install()'],
  ['Restore reserves the new-add folder', checkGuardedInstall, localAdd,
    'transferTargets(expected)', 'copyTargets(opts["output_folder"] as? String, tree)'],
  ['failed finish returns success', checkGuardedInstall, localAdd,
    'return@changeRows handoffError', 'return@changeRows res'],
  ['Recheck ignores the import gate', checkManualRecheck, host,
    'stagedImportBusy(id, userRecheck = true) ?: call', 'call'],
  ['the torrent start helper bypasses cleanup', checkManualRecheck, host,
    'copying.startRows(transferTargets(id), block) ?: cleanupBusy()', 'block()'],
  ['folder choice omits the destination from cleanup admission', checkGuardedFolderChoice, host,
    'copying.startRows(transferTargets(id) + extra)', 'copying.startRows(transferTargets(id))'],
  ['folder choice skips cleanup checks for an opaque destination', checkGuardedFolderChoice, host,
    '?.let { copyTargets(it) } ?: setOf("*")', '?.let { copyTargets(it) } ?: emptySet()'],
  ['folder choice ignores failure to save the import gate', checkGuardedFolderChoice, host,
    '}.let { allowed -> if (!allowed) return importSaveFailure() }', '}'],
  ['abandon requires a receipt', checkPausedAbandon, localAdd,
    'val abandoned = finishTorrentTicket(ticket, pauseForAll = false, abandon = true)',
    'val abandoned = if (id != null) finishTorrentTicket(ticket, pauseForAll = false, abandon = true) else NativeCore.TICKET_FINISH_FAILED'],
  ['rollback failure skips abandon', checkPausedAbandon, localAdd,
    'cleanupError = importSaveFailure() + ("id" to id)', 'return@held'],
]) {
  test(`rejects a change where ${name}`, () => {
    const broken = source.replace(original, replacement);
    assert.notEqual(broken, source, 'mutation must change the source');
    assert.throws(() => check(broken), { code: 'ERR_ASSERTION' });
  });
}

test('a tap racing native Resume compensates and saves Resume all membership', () => {
  const worker = host.split('private fun startStagedImport(')[1].split('private fun prepareStagedImport(')[0];
  assert.match(worker, /val resumed = call \{ NativeCore\.nativeResume\(id\) \}\s*val accepted = pauseAlls\.get\(\) == resumeEpoch && !stopping\.get\(\) &&[\s\S]*?hostPauseAll\.completeResume\(key, resumed\)\s*val pauseRaced = pauseAlls\.get\(\) != resumeEpoch \|\| stopping\.get\(\)/);
  assert.match(worker, /if \(pauseRaced \|\| !accepted\) \{[\s\S]*?val paused = call \{ NativeCore\.nativePause\(id\) \}\s*val forAll = pauseRaced \|\| pauseAlls\.get\(\) != resumeEpoch \|\| stopping\.get\(\)[\s\S]*?hostPauseAll\.rememberStagedBulkPause\(key, attempt\)/);
});

test('an ambiguous compensating pause saves bulk intent after confirmed Resume without confirming Pause', () => {
  const worker = host.split('private fun startStagedImport(')[1].split('private fun prepareStagedImport(')[0];
  assert.match(worker, /val rememberPause = forAll && \(isOk\(paused\) \|\|\s*\(nativeReplyMayHaveApplied\(resumed\) && nativeReplyMayHaveApplied\(paused\)\)\)/);
  assert.match(worker, /val membershipSaved = !rememberPause \|\| hostPauseAll\.rememberStagedBulkPause\(key, attempt\)\s*if \(!isOk\(paused\)\) \{[\s\S]*?pauseConfirmed = false/);
  assert.match(host, /fun rememberStagedBulkPause[\s\S]*?plan\.manualPause[\s\S]*?return write\(current\.copy\(keys = current\.keys \+ key\)\)/);
});

test('unreadable add and recovery replies plus a refused abandon give restart guidance without an id', () => {
  assert.match(localAdd, /receiptId\(res\) \?: run \{[\s\S]*?addUnresolved = nativeReplyMayHaveApplied\(added\) &&\s*\(nativeReplyMayHaveApplied\(res\)/);
  const cleanup = localAdd.split('} finally {')[1];
  assert.match(cleanup, /abandoned != NativeCore\.TICKET_FINISH_PUBLISHED && \(id != null \|\| addUnresolved\)[\s\S]*?Restart Maglev[\s\S]*?cleanupError = if \(id == null\) restart else/);
});

test('a bulk tap retains membership when both the Resume and compensating Pause replies are ambiguous', () => {
  const worker = host.split('private fun startStagedImport(')[1].split('private fun prepareStagedImport(')[0];
  assert.match(worker, /val rememberPause = forAll && \(isOk\(paused\) \|\|\s*\(nativeReplyMayHaveApplied\(resumed\) && nativeReplyMayHaveApplied\(paused\)\)\)/);
  assert.match(worker, /hostPauseAll\.rememberStagedBulkPause\(key, attempt\)\s*if \(!isOk\(paused\)\) \{[\s\S]*?pauseConfirmed = false/);
});

test('a missing recovery receipt does not rule out a commit after an ambiguous add reply', () => {
  assert.match(localAdd, /receiptId\(res\) \?: run \{[\s\S]*?addUnresolved = nativeReplyMayHaveApplied\(added\) &&\s*\(nativeReplyMayHaveApplied\(res\) \|\| res\["code"\] == "NOT_FOUND"\)/);
  const cleanup = localAdd.split('} finally {')[1];
  assert.match(cleanup, /abandoned != NativeCore\.TICKET_FINISH_PUBLISHED && \(id != null \|\| addUnresolved\)[\s\S]*?Restart Maglev/);
});
