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

test('a failed finish fails the add, cancels the import start and abandons the owned ticket', () => {
  assert.match(core, /private external fun nativeFinishTorrentAddV3\([^\n]+\): Int/);
  assert.match(core, /fun nativeFinishTorrentAdd\([^\n]+\): Int[\s\S]*nativeFinishTorrentAddV3\(ticket, pauseForAll, abandon\)/);
  assert.match(localAdd, /if \(!finished\) return handoffError/);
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

test('an unfinished import gates starts and manual Recheck, and its checks are fallible', () => {
  const module = read(kotlin + '/MaglevEngineModule.kt');
  assert.match(module, /AsyncFunction\("recheck"\)[\s\S]*EngineHost\.recheckTorrent\(id\)/);
  for (const method of ['resumeTorrent', 'resumeAnyway', 'recheckTorrent']) {
    const body = host.split('fun ' + method + '(')[1]?.split('\n    }')[0] || '';
    assert.match(body, /stagedImportBusy\(id/);
  }
  assert.match(host, /val checked = call \{ NativeCore\.nativeRecheck\(id, userRecheck\) \}[\s\S]*if \(!isOk\(checked\)\)/);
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

test('Recheck on READY actually checks and a foreign-file hold can choose a folder', () => {
  assert.match(host, /step == HostPauseAllState\.Step\.CHECK \|\| userRecheck[\s\S]*NativeCore\.nativeRecheck\(id, userRecheck\)/);
  const choice = host.split('fun resolveFiles(')[1].split('\n    }')[0];
  assert.match(choice, /action == "folder"[\s\S]*"files_foreign"[\s\S]*releaseImportForChoice[\s\S]*NativeCore\.nativeResolveFiles/);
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

test('paused abandon runs by ticket without a receipt or a persisted rollback', () => {
  const cleanup = localAdd.split('} finally {')[1];
  assert.match(cleanup, /if \(importSaved && !hostPauseAll\.abortImport\(key, bulkWasMarked\)\) \{\s*cleanupError = importSaveFailure\(\)\s*\}/);
  assert.match(cleanup, /^ {20}val abandoned = finishTorrentTicket\(ticket, pauseForAll = false, abandon = true\)$/m);
  assert.match(cleanup, /abandoned != NativeCore\.TICKET_FINISH_PUBLISHED && \(id != null \|\| addUnresolved\)[\s\S]*cleanupError = if \(id == null\) restart else/);
  assert.match(cleanup, /abandoned == NativeCore\.TICKET_FINISH_PUBLISHED && id == null\) \{\s*cleanupError = failure/);
  assert.match(cleanup, /return cleanupError \?: result/);
});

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
