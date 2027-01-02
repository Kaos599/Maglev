#!/usr/bin/env node
// Static checks for link-download native actions: open folder, completion "Open", notification routing.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const kt = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';

let failed = 0;
function check(name, cond) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}`); }
}

const module_ = read(kt + 'MaglevEngineModule.kt');
const host = read(kt + 'EngineHost.kt');
check("Close when done checks raw link rows, video, debrid and pending delivery",
  host.includes("autoExit.observe(torrents, downloads") && host.includes("debridState.needed") &&
  /fun checkAutoExit[\s\S]{0,900}videoBusy\(c\)[\s\S]{0,100}deliveryWork/.test(host));
check('Close when done waits for migration to the saved torrent folder',
  /moveOnStaged\(torrents, copyPoll\)[\s\S]{0,320}checkAutoExit\(torrents, downloads,/.test(host) &&
  /fun checkAutoExit[^{}]*\{\s*val pending = [^\n]*movingOn\.get\(\)/.test(host));
const owners = read(kt + 'service/NewsCompletions.kt').split('internal class CopyOwners')[1];
const removalQueue = read(kt + 'service/RemovalQueue.kt');
const files = read(kt + 'storage/FileActions.kt');
check('Open folder walks recorded names exactly, without a case-insensitive fallback',
  files.includes('exactDirectory(root, parent)') && files.includes('dir.findFile(name)') &&
  files.includes('it.name == name') && !files.includes('findInTree(context, Uri.parse(tree), parent)'));
const types = read('modules/maglev-engine/src/MaglevEngine.types.ts');
const bridge = read('modules/maglev-engine/src/MaglevNativeBridge.ts');
const mock = read('modules/maglev-engine/src/MaglevMockEngine.ts');
const intent = read('app/+native-intent.tsx');

check('module exposes openDownloadFolder', /AsyncFunction\("openDownloadFolder"\)/.test(module_));
check('host has openDownloadFolder reading the downloads list', /fun openDownloadFolder\(id: String\)/.test(host) && /openDownloadFolder[\s\S]{0,900}downloads/.test(host));
check('openDownloadFolder is not limited to finished', !/openDownloadFolder[\s\S]{0,900}state"\] != "finished"/.test(host));
check('TS type has openDownloadFolder', /openDownloadFolder\(id: string\): Promise<EngineResult>/.test(types));
check('bridge routes openDownloadFolder', /openDownloadFolder\(id: string\)[\s\S]{0,80}route\('openDownloadFolder'/.test(bridge));
check('mock has openDownloadFolder', /async openDownloadFolder\(/.test(mock));
check('link completion keeps an open action for the batch notice', /openActionFor\(c, id, name, folder, d\["sorted_into"\] as\? String\)\?\.let \{ finishOpen\[key\] = it \}/.test(host));
check('folder open has a fallback chain and plain error', /No file manager could open this folder/.test(files) && /ACTION_OPEN_DOCUMENT_TREE/.test(files));
check('native-intent routes dl_ ids to the download page', /`\/download\/\$\{dl\[1\]\}`/.test(intent));

const saf = read(kt + 'storage/SafStorageManager.kt');
const safTemp = read(kt + 'storage/SafCopyTemp.kt');
check('SAF copies stage under a .maglev.tmp name and rename only once complete (#387)',
  safTemp.includes('".maglev.tmp"')
  && saf.includes('SafCopyTemp.tempName')
  && saf.includes('DocumentsContract.renameDocument(')
  && saf.includes('FLAG_SUPPORTS_RENAME'));
check('EngineHost removes only the temp documents it recorded, in the background (#387)',
  saf.includes('fun sweepRecordedTemps(')
  && host.includes('SafStorageManager.sweepRecordedTemps(')
  && host.includes('startSafTempSweep(c)')
  && !saf.includes('fun sweepTempFiles('));
// A copy cut off at a FAT32 card's 4 GB still reports the full size, so a copy counts only when a fresh read handle
// sees the full size and its last byte: after the write, under the final name, and for an earlier run's finished copy.
const landed = saf.match(/fun landed\([\s\S]*?\n    }\n/)?.[0] ?? '';
check('a copy into the folder is checked through a fresh read handle before the phone copy is freed',
  /openFileDescriptor\(uri, "r"\)/.test(landed) && /st\.st_size != expected -> Landed\.SHORT/.test(saf)
  && /Os\.pread\(fd, ByteArray\(1\), 0, 1, expected - 1\) == 1\) Landed\.WHOLE else Landed\.SHORT/.test(saf)
  && /val found = landed\(context, doc\.uri, source\.length\(\)\)/.test(saf)
  && /val found = landed\(context, placedUri, source\.length\(\)\)/.test(saf)
  && /when \(wholeOrNull\(context, done, source\)\)/.test(saf) && /fun wholeOrNull[\s\S]*?when \(landed\(context, doc\.uri, source\.length\(\)\)\)[\s\S]*?sha256\(it\)[\s\S]*?contentEquals\(source\.inputStream\(\)\.use \{ sha256\(it\) \}\)/.test(saf)
  && /android\.system\.Os\.fsync\(fd\)/.test(saf)
  && !/doc\.length\(\) != source\.length\(\)/.test(saf));
// A folder provider can hand out a pipe for reads: its size says nothing and it can't read at an offset, so its bytes
// are counted. A copy that can't be read back may well be whole: it is never deleted and never counts as cut off.
check('a streamed folder is checked by counting its bytes, and a copy that can\'t be read back stays',
  /OsConstants\.S_ISREG\(st\.st_mode\)/.test(saf)
  && /e\.errno == android\.system\.OsConstants\.ESPIPE -> null/.test(saf)
  && /return byHandle \?: countedLength\(context, uri, expected\)/.test(landed)
  && /pfd\.checkError\(\)/.test(saf) && /total < expected -> Landed\.SHORT/.test(saf)
  && saf.includes('val removed = found == Landed.SHORT && onTarget == null && deleteDocument(context, placedUri)')
  && saf.includes('torrentProof = if (found == Landed.UNREADABLE) placed.torrentProof else null')
  && saf.includes('if (!proof.canDelete(torrentDocumentProof(context, uri, proof))) return false')
  && /if \(!written\.unreadable\) \{/.test(saf)
  && /when \(wholeOrNull\(context, done, source\)\)[\s\S]*?null -> return CopyOutcome\(unreadable\(pending\.name\), null, null\)[\s\S]*?StorageManager\.clearPendingFinal/.test(saf));
// An earlier run's copy is found by the exact document Maglev made and the folder it made it in, never by name, so a
// file of the user's with the same name, or one in a folder picked since, is never adopted or deleted.
const storageMgr = read(kt + 'storage/StorageManager.kt');
check('an earlier run\'s copy is checked only at the document Maglev made, in the same folder',
  /data class PendingFinal\(val name: String, val folder: String\?, val doc: String\?\)/.test(storageMgr)
  && /pending\.doc\?\.takeIf \{ sameFolder \}/.test(saf)
  && /markPendingFinal\(context, pendingKey, placed\.name \?: first, dir\.uri\.toString\(\), placedUri\.toString\(\)\)/.test(saf)
  && /markPendingFinal\(context, pendingKey, actualName, dir\.uri\.toString\(\), target\.uri\.toString\(\)\)/.test(saf)
  && !/findFile\(pending/.test(saf));
// A cut-off copy over 4 GB is not retried every minute (each try would write up to 4 GB to the card): it waits for the
// folder to be picked again, a remove or a download again.
check('a cut-off copy over 4 GB waits for a new pick unless freeing space can fix it',
  ['id', 'key'].every((key) => host.includes(`if (copyFailures.waiting(${key}, SystemClock.elapsedRealtime())) continue`))
  && host.includes('val waitForPick = outcome.notWhole && source.length() > FAT32_MAX_FILE && error != SafCopyTemp.NO_SPACE')
  && /val waitForPick = error == SafStorageManager\.UNPROVEN_TORRENT_COPY \|\|\s+cutOffBig && error != SafCopyTemp\.NO_SPACE/.test(host)
  && host.includes('key, SystemClock.elapsedRealtime() + COPY_RETRY_MS, if (waitForPick) tree.toString() else null,')
  && host.includes('id, SystemClock.elapsedRealtime() + COPY_RETRY_MS, if (waitForPick) treeStr else null,')
  && host.split('oneOff = StorageManager.pickedKey(c, folder) != null').length === 4
  && /short = after == Landed\.SHORT/.test(saf)
  && (read(kt + 'MaglevEngineModule.kt').match(/EngineHost\.forgetCopyNoAutoRetry\(\)/g) || []).length === 2);

check('a copy ended by a failed file call is noted by both workers, so it waits, is said, and is not started again at once',
  /admitting \{ copyOne\([^\n]*\n\s+\} catch \(e: Throwable\) \{\n\s+copyThrew\(c, id,/.test(host)
  && /copyOneDownload\(\n[\s\S]{0,260}\n\s+\} catch \(e: Throwable\) \{\n\s+copyThrew\(c, key,/.test(host)
  && /fun copyThrew\([\s\S]*?isFileFailure\(e\)\) throw e[\s\S]*?copyFailures\.note\([\s\S]*?announceCopyFailed\(/.test(host));

check('removing a download with its files asks about a moved file while the row is still there, and says when the file stays',
  /AllFilesAccess\.closed\(moved\)[\s\S]*?ALL_FILES_ACCESS_OFF[\s\S]*?nativeRemoveDownloadInstance\(id, deleteFiles, transferInstance, onlyUnfinished, deleteCurrentFile, savedElsewhere\(id\)\)[\s\S]*?cleanupConfirmed = cleanupConfirmed && auxiliaryConfirmed[\s\S]*?removalCleanupUnconfirmed\(requestedDelete\)/.test(host));

check('a file kept for another transfer does not report a confirmed deletion',
  /val shared = filesInUse\(id, saved, savedElsewhere\(id\)\)\s*\?: return@changeRows Json\.failure\("STORAGE_UNAVAILABLE", [^\n]+\s*deleteFiles = shared\.isEmpty\(\)[\s\S]*?cleanupConfirmed = deleteFiles == requestedDelete && result\["files_unconfirmed"\] != true/.test(host));

check('the engine hears about the access to all files before it starts',
  /allFilesOff\(\)[\s\S]{0,900}NativeCore\.nativeInit\(configJson/.test(host));

check('both copy workers reject a lost grant before opening the picked tree',
  host.includes('!StorageManager.pickedWritable(c, folder)') &&
  host.includes('StorageManager.deliveryTree(c, id, folder) ?: continue') &&
  /fun copyOneDownload[\s\S]*?!SafStorageManager\.hasPersistedPermission\(c, tree\)[\s\S]*?FOLDER_GONE[\s\S]*?copyNewFileIntoTree\(/.test(host));
check('one-off paths reach both add calls, are checked on add and stay out of saved folders',
  host.includes('!StorageManager.pickedWritable(c, opts["output_folder"] as String)') &&
  host.includes('!StorageManager.pickedWritable(c, rawFolder)') &&
  /!choice\.stagedLabel\) save/.test(read('components/add/useSaveTo.ts')));
check('Settings restores a confirmed matching one-off grant as well as the default',
  /if \(saves\) EngineHost\.forgetCopyNoAutoRetry\(\)\s+if \(persisted && \(saves \|\| direct \|\| stagingPath != null\)\) EngineHost\.retryPickedCopies\(tree\.toString\(\)\)/.test(module_.replace(/\/\/[^\n]*/g, '')));
check('re-picking a persisted one-off tree lifts only its own short-copy hold',
  module_.includes('EngineHost.retryPickedCopies(tree.toString())') &&
  host.includes('copyFailures.picked(tree)') && module_.includes('persisted && (saves || direct || stagingPath != null)'));
check('a running retry shows finishing progress before failure history',
  host.includes('copyFailures.showFailure(DL_PREFIX + id, retrying)') && host.includes('val retrying = id != null && copying.contains(DL_PREFIX + id)'));
check('phone recovery requires a durable destination before moving the source',
  host.includes('StorageManager.moveRecorded(') && host.includes('StorageManager.recordPhoneMove(') &&
  host.includes('StorageManager.movedTo(c, key) != null'));
const phoneMove = host.split('fun moveToPhoneStorage(')[1].split('\n    }\n')[0];
check('a phone move killed in the middle is cleared at start, before a new try and on removal',
  /putString\(MOVE_SCRATCH_PREFIX \+ id, scratch\)[\s\S]{0,40}\.commit\(\)/.test(storageMgr) &&
  /fun clearMovedTo\([\s\S]{0,80}if \(!settleCutOffMove\(context, id\)\) return/.test(storageMgr) &&
  /if \(!StorageManager\.settleCutOffMove\(c, key\)\) return Json\.failure\([\s\S]*reservePhoneFile\([\s\S]*phoneMoveDone\(c, key\)/.test(phoneMove) &&
  /cutOffMoves\(c\)[\s\S]{0,300}changeFile\([\s\S]{0,120}settleCutOffMove\(c, key\)/.test(
    host.split('private fun startSafTempSweep(')[1].split('\n    }\n')[0]));
check('a phone move saves the reserved name before the empty file exists',
  /file\.exists\(\) \|\|[\s\S]{0,200}!record\(file\)[\s\S]{0,200}createNewFile\(\)/.test(
    storageMgr.split('fun reservePhoneFile(')[1].split('\n    }\n')[0]) &&
  /reservePhoneFile\(dir, name\) \{ save\([\s\S]*catch[\s\S]{0,60}clearMovedTo\(c, key\)[\s\S]*record = save/.test(phoneMove));
check('per-row copy destinations reach both lists and torrent telemetry',
  (host.match(/it\["copy_target_path"\]/g) || []).length === 2 &&
  read('modules/maglev-engine/src/snapshotMapping.ts').includes('copyTargetPath: s.copyTargetPath'));
const publication = host.slice(host.indexOf('private fun withFileMissing('), host.indexOf('private fun ', host.indexOf('private fun withFileMissing(') + 12));
check('Settings reset leaves unpublished staged links and torrents in recoverable failure',
  !publication.includes('!hasTree') && publication.includes('StorageManager.destinationLost(DL_PREFIX + id') &&
  publication.includes('StorageManager.destinationLost(id,') &&
  publication.includes('val copyFailed = failedBefore || stuck || lostDestination') &&
  publication.includes('val copyFailed = lostDestination ||'));
check('a staged link fails for a missing name, never for time waiting on another copy',
  publication.includes('val stuck = awaitingCopy && ((d["name"] as? String).isNullOrBlank()') &&
  (publication.match(/copying\.historyUnavailable\(/g) || []).length === 2 &&
  (host.match(/if \(generations\?\.known\(id\) != true\) \{\s*copying\.missingHistory\(/g) || []).length === 2 &&
  !host.includes('copyPendingSince') && !host.includes('COPY_START_GRACE_MS'));
check('a lost destination cannot trigger a Saved notice for a link or torrent',
  /val lost = c != null && reportLostDestination[\s\S]*?if \(!lost && c != null && CompletionPolicy/.test(host) &&
  /val lost = reportLostDestination\(c, DL_PREFIX \+ id, folder, key, id, name\) \{\s+stagedDownloadTree\(c, d, id, it, downloads\)\s+\}\s+if \(lost\) continue\s+batchDoneLock.register\(key\) \{\s+noticeBatch.recordSaved/.test(host));
const poll = host.slice(host.indexOf('private fun pollLocked'), host.indexOf('private fun withFileMissing'));
const health = host.split('fun scanFileHealth()')[1].split('fun fileHealth(')[0];
const requested = host.split('private fun checkRequestedDownloads(')[1]?.split('private fun checkDownloadFiles(')[0] ?? '';
check('a file scan requests the service poll instead of reading every transfer twice',
  /val res = admit \{ NativeCore\.nativeScanFileHealth\(\) \}\s*downloadCheckPending\.set\(true\)\s*pollNow\(\)/.test(health) &&
  !health.includes('nativeListTorrents'));
check('a failed or incomplete list leaves the file check pending',
  host.includes('private val downloadCheckPending = AtomicBoolean(false)') &&
  /if \(!isOk\(raw\) \|\| rows !is List<\*>\) return[\s\S]*val started = checkDownloadFiles\(downloads, requested = true\)\s*offered = true\s*return started\s*\} finally \{\s*if \(!offered\) downloadCheckPending\.set\(true\)/.test(requested));
check('explicit checks work in the background and do not double the periodic foreground check',
  poll.includes('val checkStarted = checkFiles && checkRequestedDownloads(raw)') &&
  /if \(appInForeground && \+\+pollsSinceDownloadCheck >= DOWNLOAD_CHECK_POLLS\) \{\s*pollsSinceDownloadCheck = 0\s*val rows = raw\["downloads"\]\s*if \(!checkStarted && rows is List<\*> && rows\.size == downloads\.size\) checkDownloadFiles\(downloads\)/.test(poll));
const fileCheck = host.split('private fun checkDownloadFiles(')[1].split('private fun lookAtDownload(')[0];
check('a busy worker retains an explicit scan until a check starts, even in the background',
  poll.includes('val checkFiles = downloadCheckPending.getAndSet(false) || downloadCheckDeferred') &&
  host.includes('@Volatile private var downloadCheckDeferred = false') &&
  /synchronized\(downloadCheckLock\) \{\s*if \(checkingDownloads\) \{\s*if \(requested\) downloadCheckDeferred = true\s*return false\s*\}\s*checkingDownloads = true\s*downloadCheckDeferred = false/.test(fileCheck));
check('worker release wakes a deferred check even with unchanged telemetry',
  /finally \{\s*if \(changed\) forceEmit = true\s*val retry = synchronized\(downloadCheckLock\) \{\s*checkingDownloads = false\s*downloadCheckDeferred\s*\}\s*if \(changed \|\| retry\) pollNow\(\)/.test(fileCheck));
check('claim both copy kinds before service reconciliation and start only afterward',
  /val copyPoll = copying\.snapshot\(\)[\s\S]*copyStagedTorrents\(torrents, copyPoll\)[\s\S]*copyStagedDownloads\(downloads, copyPoll\)[\s\S]*copying\.turns\(copyPoll, candidates\.keys\)[\s\S]*driveService\([\s\S]*copies\.forEach \{ it\.start\(\) \}/.test(poll) &&
  (host.match(/ioScope\.launch\(start = CoroutineStart\.LAZY\)/g) || []).length >= 2);
check('copy work holds the service and defers auto exit',
  /val realWork = .*copying\.isNotEmpty\(\)/.test(host) && /fun checkAutoExit[\s\S]{0,180}copying\.isNotEmpty\(\)/.test(host));
check('both completion edges wait for publication even with a retained URI',
  /val finished = isFinished\(t\) && !awaitingPublication/.test(host) &&
  /st == "finished" && awaitingPublication[\s\S]*?prevDownloadState\[id\] = "copying"\s+continue/.test(host) &&
  /fun awaitingPublication[\s\S]{0,500}StorageManager\.publishedTree/.test(host));
check('a published folder wins over Settings for both telemetry and copy dispatch',
  (host.match(/StorageManager\.deliveryTree\(/g) || []).length >= 4 &&
  /fun deliveryTree[\s\S]{0,200}receiptTree\(context, id, folder\) \?: copyTree\(context, folder\)/.test(storageMgr));
check('copy progress uses the active drive, then the recorded link destination',
  /val stagingTree = progress\?\.tree \?:[^\n]+\n\s+stagedDownloadTree\(c, d, id, it, downloads\)/.test(host));
check('phone moves settle the pinned receipt under the copy lock',
  /synchronized\(downloadReceiptLock\) \{\s+tree\?\.let \{ StorageManager\.markCopied\(c, key, folder, it\)/.test(host));
const downloadTree = host.split('private fun stagedDownloadTree(')[1]?.split('\n    }')[0] ?? '';
const downloadCopies = host.split('private fun copyStagedDownloads(').at(-1).split('private fun copyOneDownload(')[0];
check('staged links preserve receipts and one-off picks, and never fall back from a missing pinned destination',
  /if \(d\["delivery_tree"\] == null\) return StorageManager\.deliveryTree\(c, key, folder\)/.test(downloadTree) &&
  /StorageManager\.publishedTree\(c, key, folder\) \?: StorageManager\.downloadTree\(c, d\)/.test(downloadTree) &&
  publication.includes('stagedDownloadTree(c, d, id, it, downloads)') &&
  downloadCopies.includes('stagedDownloadTree(c, d, id, folder, downloads) ?: continue'));
check('a debrid file goes to the folder its job was given, or beside the files its job already saved',
  /if \(d\["delivery_tree"\] == null && batch != null\) \{\s+StorageManager\.publishedTree\(c, key, folder\)\?\.let \{ return it \}\s+val saved = StorageManager\.batchBinding\(c, batch\)\s+val previous = if \(saved == null\) prior\(batch\) else null\s+val fallback = DebridDestination\.tree\(saved, StorageManager\.customUri\(c\), previous\?\.first\)\s+return StorageManager\.debridTree\(c, folder, fallback\)/.test(downloadTree) &&
  /prior: [^\n]+ = \{ batch -> priorBatchRoots\([^\n]+\)\[batch\] \}/.test(downloadTree) && /val priorRoots by lazy \{ c\?\.let \{ priorBatchRoots\(it, downloads\) \}/.test(host) &&
  downloadTree.indexOf('batch != null') < downloadTree.indexOf('StorageManager.deliveryTree('));
const openDownload = host.split('fun openDownloadFolder(')[1]?.split('\n    }')[0] ?? '';
const debridFolder = host.split('private fun debridFolder(')[1]?.split('\n    }')[0] ?? '';
check('Open folder on a staged debrid file opens the folder it was saved in or none, never another one',
  /relative != null -> debridFolder\(c, d, DL_PREFIX \+ id\) \?: return Json\.failure\("NOT_FOUND", "Folder not found"\)/.test(openDownload) &&
  /copiedRoot\([^\n]+\) \?: return null\s+val uri = StorageManager\.copiedUri\(c, key\)\?\.let \{ Uri\.parse\(it\) \} \?: return null/.test(debridFolder) &&
  debridFolder.includes('if (!SafStorageManager.hasPersistedPermission(c, tree)) return null') &&
  debridFolder.includes('if (saved != null && (saved.tree != tree.toString() || saved.document.isBlank())) return null'));
const fileActions = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/storage/FileActions.kt');
check('a deleted debrid folder is said to be gone before Downloads is tried',
  /FolderLocation\.Tree\(tree\.toString\(\), actual, saved\?\.document, own = true\)/.test(debridFolder) &&
  /if \(folderGone\(location, ::granted, ::directory\)\) return "Folder not found"\s+val opened = revealFolder\(/.test(fileActions));
const downloadAdd = host.split('fun addDownload(')[1].split('\n    }')[0];
const downloadDestination = host.split('private fun downloadDestination(')[1].split('\n    }')[0];
check('a noninteractive link add binds its staged target before native admission',
  !/duplicate_action|duplicate_ticket/.test(downloadDestination) &&
  /if \(!StorageManager\.isStagingPath\(c, folder\)\) return null/.test(downloadDestination) &&
  /target\?\.treeUri \?: StorageManager\.selectedDownloadTree\(c, folder\)/.test(downloadDestination) &&
  /opts\["duplicate_tree"\] = DownloadTree\.key\(tree\)/.test(downloadDestination) &&
  /if \(c != null && opts\["duplicate_staged"\] == true\) \{[\s\S]*?!StorageManager\.bindDownloadTree\(c, tree\)[\s\S]*?setTargetFree\(null\)[\s\S]*?nativeAddDownload/.test(downloadAdd));
check('binding a staged link does not opt it into duplicate prompts',
  !/opts\["duplicate_action"\]\s*=(?!=)/.test(downloadDestination + downloadAdd) &&
  /if \(c != null && opts\["duplicate_action"\] == "check" && opts\["duplicate_staged"\] == true\) \{[\s\S]*?checkDownload/.test(downloadAdd));
check('a checked one-off link add validates the grant before binding its duplicate plan',
  /!StorageManager\.pickedWritable[\s\S]*?return Json\.failure\("STORAGE_UNAVAILABLE"[\s\S]*?downloadDestination\(c, opts\)[\s\S]*?bindDownloadTree[\s\S]*?checkDownload\(c, url, opts, null, tree\)[\s\S]*?nativeAddDownload/.test(downloadAdd));
const transfer = read('native/maglev-core/src/http_dl/driver/transfer.rs');
const restartWhole = transfer.split('fn restart_whole(')[1].split('\n    }')[0];
check('a server-sent whole file resets the durable checkpoint and leaves removable cards unallocated',
  /let reset = tokio::task::block_in_place\(\|\| self\.restart_whole/.test(transfer) &&
  /zero\.commit\(\)[\s\S]*?rec\.held = 0;[\s\S]*?if !self\.save\(\)[\s\S]*?Some\(s\) if m\.len\(\) < s && on_removable_card\(&folder\) => Ok\(\(\)\),\s*s => file\.set_len\(s\.unwrap_or\(0\)\)[\s\S]*?rollback\.commit\(\)[\s\S]*?rec\.held = row\.held;/.test(restartWhole));
check('a stale receipt defers both kinds of copy until a fresh snapshot',
  /fun currentCopy\([^\n]+Boolean\? \{[\s\S]*?StorageManager\.clearCopied\(c, marker\)\s*copyObserved = true\s*(?:\/\/[^\n]*\s*)?redrawNow\(\)\s*return null/.test(host) &&
  /copying\.changeRows \{\s*if \(copyPoll !== copying\.snapshot\(\) \|\| id in copying\) return@changeRows null\s*synchronized\(selectionLock\) \{\s*currentCopy\(c, id, id, folder, treeStr\)\.also \{ copied ->\s*if \(copied == true\) \{\s*recordTorrentPublication\(generations, id, replay = true\)/.test(host) &&
  /copying\.changeRows \{\s*if \(copyPoll !== copying\.snapshot\(\) \|\| key in copying\) return@changeRows null\s*synchronized\(downloadReceiptLock\) \{\s*currentCopy\(c, key, id, folder, treeStr\)\.also \{ copied ->\s*if \(copied == true\) recoverLinkPublication\([^\n]+\)\s*}\s*}\s*} \?: continue/.test(host));
check('copy ownership rejects stale polls and keeps one worker until its own finish',
  /@Synchronized fun start\(\s*poll: Any, key: String, snapshot: NewsCompletions\.Snapshot\?, targets: Set<String> = emptySet\(\),\s*\): Work\? \{\s*if \(epoch !== poll \|\| active\.size >= maxActive \|\| key in this \|\| cleanups\.any \{ overlaps\(it\.targets, targets\) }\) return null\s*missingSince\.remove\(key\)\s*waiting\.remove\(key\)\s*return Work\(key, snapshot, targets\)\.also \{ active\[key\] = it }/.test(owners) &&
  /@Synchronized fun retire\(key: String, delete: Boolean, clear: \(\) -> Unit\) \{\s*epoch = Any\(\)/.test(owners) &&
  /@Synchronized fun finish\(work: Work\) \{\s*active\.remove\(work\.key, work\)/.test(owners));
check('cleanup reservation excludes stale, overlapping and in-flight work until the owner finishes',
  /fun reserveCleanup\(poll: Any\?, targets: Set<String>, awaitWork: String\? = null\): Cleanup\? \{\s*if \(\(poll != null && epoch !== poll\) \|\| cleanups\.any \{ overlaps\(it\.targets, targets\) } \|\|\s*starting\.any \{ overlaps\(it\.targets, targets\) } \|\|\s*active\.values\.any \{ it\.key != awaitWork && overlaps\(it\.targets, targets\) }\) return null\s*return Cleanup\(targets, awaitWork\?\.let\(active::get\)\)\.also \{ cleanups\.add\(it\) }/.test(owners) &&
  /fun finishCleanup\(cleanup: Cleanup\) \{\s*cleanup\.complete = true\s*if \(cleanup\.work == null \|\| active\[cleanup\.work\.key\] !== cleanup\.work\) releaseCleanup\(cleanup\)/.test(owners) &&
  /fun finish\(work: Work\) \{\s*active\.remove\(work\.key, work\)\s*cleanups\.filter \{ it\.complete && it\.work === work }\.forEach\(::releaseCleanup\)/.test(owners) &&
  /fun releaseCleanup\(cleanup: Cleanup\) \{\s*if \(cleanups\.remove\(cleanup\)\) cleanup\.signalRelease\(\)/.test(owners));
check('both UI removal paths wait on the correct folder reservation',
  module_.split('AsyncFunction("delete")')[1]?.split('AsyncFunction(')[0].includes('EngineHost.removeFromList(id, deleteFiles, transferInstance, download = false)') &&
  module_.split('AsyncFunction("removeDownload")')[1]?.split('AsyncFunction(')[0].includes('EngineHost.removeFromList(id, deleteFiles, transferInstance, download = true)') &&
  /copying\.registerRemoval\(if \(download\) DL_PREFIX \+ id else id\)\s*val removal = ioScope\.async \{\s*copying\.removeWhenAvailable\(request\)/.test(host) &&
  /fun retire\(key: String, delete: Boolean, clear: \(\) -> Unit\) \{\s*epoch = Any\(\)\s*synchronized\(pendingRemovals\) \{\s*pendingRemovals\.forEach \{ if \(it\.key == key\) it\.retired = true \}/.test(owners) &&
  host.includes('copying.reserveRemoval(request, targets, id)') && host.includes('copying.reserveRemoval(request, paths, key)'));
check('the last native-removal guards check the registered confirmation and cancellation',
  /if \(request != null && !request\.admit\(id\)\) \{\s*cleanup\?\.let\(copying::cancelCleanup\)\s*return@clearedFirst cleanupBusy\(\)\s*\}\s*val removed = call \{ NativeCore\.nativeDeleteInstance\(id, deleteFiles, transferInstance, fromNotice, savedElsewhere\(id\)\) \}/.test(host) &&
  /if \(request != null && !request\.admit\(key\)\) \{[\s\S]*?return@clearedFirst cleanupBusy\(\)[\s\S]*?NativeCore\.nativeRemoveDownloadInstance\(id, deleteFiles, transferInstance, onlyUnfinished, deleteCurrentFile, savedElsewhere\(id\)\)/.test(host) &&
  /this\.key == key && !retired && !closed && !nativeStarted && worker\?\.isActive == true && remainingMs\(\) > 0/.test(removalQueue));
check('the promise deadline reports an unconfirmed cleanup independently of the reservation holder',
  /ioScope\.launch\(Dispatchers\.Default\) \{[\s\S]*?request\.awaitResult\(removal\) \{[\s\S]*?request\.nativeRemoved -> removalCleanupUnconfirmed\(deleteFiles\)/.test(host) &&
  /withTimeoutOrNull\(remainingMs\(\)\) \{ result\.await\(\) \}[\s\S]*?finally \{\s*closeAdmission\(\)\s*\}/.test(removalQueue));
check('only confirmed direct downloads may delete a replacement at the saved name',
  /if \(deleteFiles && c != null\) \{[\s\S]*?deleteCurrentFile = request != null && !onlyUnfinished && !needsEvidence/.test(host));
check('notification Cancel queues with its original request and checks unfinished state before JNI',
  /if \(verb == "cancel"\) \{[\s\S]*?queueRemoval\(id,[\s\S]*?fromNotice = true/.test(host) &&
  /if \(fromNotice && !initialized\)/.test(host) &&
  /if \(fromNotice && !unfinishedTorrent\(id\)\) \{[\s\S]*?return@clearedFirst[\s\S]*?request\.admit\(id\)[\s\S]*?NativeCore\.nativeDelete/.test(host) &&
  /if \(onlyUnfinished && !unfinishedDownload\(id\)\) \{[\s\S]*?return@clearedFirst[\s\S]*?NativeCore\.nativeRemoveDownloadInstance\(id, deleteFiles, transferInstance, onlyUnfinished, deleteCurrentFile, savedElsewhere\(id\)\)/.test(host));
check('queued torrent removal waits for the proof-based cleanup while holding its reservation',
  /cleanup\?\.let \{ lease ->\s*try \{\s*val copiesSettled = cleanCopies\(\)(?:\s*\/\/[^\n]*)?\s*cleanupConfirmed = cleanupConfirmed && copiesSettled && \(!deleteFiles \|\| lease\.work == null\)\s*\} finally \{\s*copying\.finishCleanup\(lease\)/.test(host) &&
  /if \(cleanupConfirmed\) res else removalCleanupUnconfirmed\(deleteFiles\)/.test(host));
check('cleanup targets block overlapping writers and cover nested files and opaque providers',
  /fun <T> startRows\(targets: Set<String>, start: \(\) -> T\): T\? \{\s*val writer = synchronized\(this\) \{\s*if \(cleanups\.any \{ overlaps\(it\.targets, targets\) }\) return null\s*epoch = Any\(\)\s*Starting\(targets\)\.also \{ starting\.add\(it\) }[\s\S]*?finally \{\s*synchronized\(this\) \{\s*starting\.remove\(writer\)\s*(?:\/\/[^\n]*\s*)?epoch = Any\(\)\s*\}\s*writer\.finished\.releaseWaiters\(\)/.test(owners) &&
  /"\*" in first \|\| "\*" in second[\s\S]*?a == b[\s\S]*?a\.startsWith\(b\.trimEnd\('\/'\) \+ "\/"\) \|\| b\.startsWith\(a\.trimEnd\('\/'\) \+ "\/"\)/.test(owners) &&
  /val path = file\.canonicalPath\s*val private = privateRoots\.any \{ root ->\s*val prefix = root\.canonicalPath[\s\S]*?if \(private\) "private:\$path" else "file:\$path"\s*}\.getOrDefault\("\*"\)/.test(owners) &&
  /a\.startsWith\("opaque:"\) && \(b\.startsWith\("opaque:"\) \|\| b\.startsWith\("file:"\)\)/.test(owners) &&
  /b\.startsWith\("opaque:"\) && a\.startsWith\("file:"\)/.test(owners) &&
  /uri\.authority\?\.let \{ add\("opaque:\$it"\) } \?: add\("\*"\)/.test(host));
check('sharing selected downloads holds the same file changes as removal and releases partial selections',
  /fun shareDownloads\([\s\S]*?try \{\s*for \(id in ids\) \{\s*val change = copying\.beginFileChange\(id\) \?: return unavailableShareSelection\(\)\s*held\.add\(id to change\)\s*\}\s*shareDownloadsOwned\(c, ids, files\)\s*\} finally \{\s*held\.forEach \{ \(id, change\) -> copying\.endFileChange\(id, change\) \}/.test(host));
check('staged link cleanup reserves its targets before freeing and releases them on every exit',
  /reservation = copying\.reserveCleanup\(copyPoll, copyTargets\(folder, tree\.toString\(\)\) \+ "row:\$key", awaitWork = key\)\s*\?: return[\s\S]*?StorageManager\.copiedUri\(c, key\) != doc[\s\S]*?StorageManager\.freeStagedDownload\([\s\S]*?finally \{\s*reservation\?\.let\(copying::finishCleanup\)\s*copying\.endFileChange\(id, change\)/.test(host));
check('a late claim rechecks the durable receipt before starting another copy',
  ['key', 'id'].every(key => {
    const start = host.indexOf('val work = copying.start(copyPoll, ' + key + ', generations, copyTargets(folder, treeStr) + "row:$' + key + '") ?: return@claim null');
    if (start < 0) return false;
    const end = host.indexOf('worker.invokeOnCompletion {', start);
    if (end < 0 || !host.slice(end, host.indexOf('return jobs', end)).includes('copying.finish(work)')) return false;
    const claim = host.slice(start, end);
    const checkAt = claim.indexOf('if (StorageManager.publishedTree(c, ' + key + ', folder) != null) return@launch');
    return checkAt > 0 && checkAt < claim.indexOf('copyOne');
  }));
const torrentCopy = host.split('private fun copyOne(')[1].split('private fun copyStagedDownloads')[0];
const linkCopy = host.split('private fun copyOneDownload(')[1].split('\n    private fun ')[0];
check('torrent and link publication persist their resolved prefix with the receipt',
  torrentCopy.includes('markCopied(c, id, folder, treeStr, prefix = prefix)') &&
  /val prefix = if \(outcome.fellBackToRoot\) "" else outcome.resolvedSubfolder.orEmpty\(\)/.test(linkCopy) &&
  /markCopied\(c, key, folder, tree\.toString\(\), created\.toString\(\), prefix\)[\s\S]*recorded = recordPublication\(key, id, work\.snapshot, replay = false\)[\s\S]*freeStagedLink\(/.test(linkCopy) &&
  ![torrentCopy, linkCopy].some(body => body.includes('markCopiedPrefix(')));
const freeLink = host.split('private fun freeStagedLink(')[1].split('\n    }')[0];
check('a failed receipt commit retains the staged copy for retry',
  /if \(current && error == null\) \{\s*if \(verifyPublication\(id, id, work\.snapshot\) &&\s*StorageManager\.markCopied[^\n]+\)\) \{\s*recordTorrentPublication\(work\.snapshot, id, replay = false\)[\s\S]*?} else \{\s*error = /.test(torrentCopy) &&
  /if \(!verifyPublication\(key, id, work\.snapshot\) \|\|\s*!StorageManager\.markCopied[^\n]+\)\) \{\s*error = [^\n]+\n\s*} else \{\s*recorded = recordPublication/.test(linkCopy) &&
  /if \(error == null && created != null\) \{[\s\S]*?if \(recorded && !work\.retired && StorageManager\.copiedUri\(c, key\) == created\.toString\(\)\) \{\s*freeStagedLink\(/.test(linkCopy));
check('only the recorded document can retire the staged link and clear its pending receipt',
  /if \(StorageManager\.copiedUri\(c, key\) != doc \|\| !StorageManager\.isCopied\(c, key, folder, tree\.toString\(\)\)\) return\s*StorageManager\.freeStagedDownload\([^\n]+\)\s*if \(File\(folder, name\)\.exists\(\)\) return/.test(freeLink) &&
  /synchronized\(downloadReceiptLock\) \{\s*if \(StorageManager\.pendingFinal\(c, key\)\?\.doc == doc\) StorageManager\.clearPendingFinal\(c, key\)/.test(freeLink));
check('storage commits the prefix and exact link URI before publishing a receipt',
  /fun markCopied\([\s\S]*?prefix: String\? = null[\s\S]*?copiedUriKey\(id\)[\s\S]*?copiedPrefixKey\(id\)[\s\S]*?\.commit\(\)/.test(storageMgr));
check('folder lookup and handoff run on I/O after the engine captures the folder',
  /withContext\(Dispatchers.IO\)\s*\{\s*val err = FileActions.openFolder\(c, location\)/.test(host) &&
  ['openFolder', 'openOldFolder', 'openDefaultFolder', 'openDownloadFolder'].every(name =>
    module_.split(`AsyncFunction("${name}")`)[1]?.split('AsyncFunction(')[0].includes(`engine(promise) { EngineHost.${name}(`)));
check('link publication cannot change the receipt while the folder action captures it',
  /val ownedByWorker = copying\.commit\(work\) \{\s*synchronized\(downloadReceiptLock\) \{[\s\S]*?markCopied\(c, key, folder/.test(linkCopy) &&
  /openDownloadFolder\(id: String\)[\s\S]{0,1100}synchronized\(downloadReceiptLock\) \{[\s\S]{0,1100}FileActions.captureFolder[\s\S]{0,150}return revealFolder/.test(host));
const removeLink = host.split('private fun removeDownload(')[1].split('\n    fun ')[0];
check('link removal records unresolved output and checks the selected instance before retiring the row',
  /synchronized\(pollLock\) \{\s*copying\.changeRows \{[\s\S]*?RemovalIdentity\.matches\(transferInstance, transferInstanceOf\(id, download = true\)\)[\s\S]*?rememberCancelledCopyDelete\(c, key, copiedUri\)[\s\S]*?nativeRemoveDownloadInstance\(id, deleteFiles, transferInstance, onlyUnfinished, deleteCurrentFile, savedElsewhere\(id\)\)[\s\S]*?if \(isOk\(result\)\) copying\.retire\(key, deleteFiles\)[\s\S]*?synchronized\(downloadReceiptLock\)[\s\S]*?preservePending = deleteFiles && pending/.test(removeLink));
check('link publication checks cancellation and commits under the same lock',
  /@Synchronized fun commit\(work: Work, install: \(\) -> Unit\): Boolean \{\s*if \(work\.retired \|\| active\[work\.key\] !== work\) return false\s*install\(\)/.test(owners) &&
  /@Synchronized fun retire\(key: String, delete: Boolean, clear: \(\) -> Unit\) \{[\s\S]*?it\.retired = true[\s\S]*?clear\(\)/.test(owners) &&
  /val ownedByWorker = copying\.commit\(work\) \{\s*synchronized\(downloadReceiptLock\) \{[\s\S]*?StorageManager\.markCopied\([\s\S]*?\n {8}\}\n {8}if \(!ownedByWorker\)/.test(linkCopy));
check('ambiguous link publication leaves evidence and returns partial without deleting by location',
  /RemovalIdentity\.linkCleanupConfirmed\([\s\S]*?StorageManager\.pendingFinal/.test(removeLink) &&
  /return[\s\S]*?removalCleanupUnconfirmed\(requestedDelete\)/.test(removeLink) &&
  !/SafStorageManager\.deleteDocument\(|File\(movedPath\)\.delete\(/.test(removeLink));
check('cancelled unreadable copies retain their exact URI and only clean a document during its current attempt',
  /createdThisAttempt: Uri\? = null/.test(saf) &&
  /createdThisAttempt = currentAttemptDocument\(target\.uri, removed = !retained, deletionAttempted = !written\.unreadable\)/.test(saf) &&
  /unresolvedThisAttempt = target\.uri\.takeIf \{ retained && !written\.unreadable \}/.test(saf) &&
  /createdThisAttempt = currentAttemptDocument\(placed\.createdThisAttempt, removed, deletionAttempted = found == Landed\.SHORT\)/.test(saf) &&
  /unresolvedThisAttempt = placed\.unresolvedThisAttempt\s*\?: placed\.createdThisAttempt\.takeIf \{ found == Landed\.SHORT && !removed \}/.test(saf) &&
  /createdThisAttempt = direct\.createdThisAttempt,\s*unresolvedThisAttempt = tmp\.uri/.test(saf) &&
  /if \(!ownedByWorker\) \{[\s\S]*?outcome\.unresolvedThisAttempt \?: outcome\.createdThisAttempt[\s\S]*?rememberCancelledCopyDelete\(c, key, unresolved\?\.toString\(\), outcome\.unresolvedFallback\?\.toString\(\)\)/.test(linkCopy));
check('cancelled-copy cleanup survives failure without retrying old document IDs',
  /fun rememberCancelledCopyDelete[\s\S]*?\.commit\(\)/.test(storageMgr) &&
  !/deleteDocument\(c, android\.net\.Uri\.parse\(owned\)\)/.test(linkCopy) &&
  !/recoverCancelledCopies|cleanupCancelledCopy\(/.test(host));
check('a temp deletion consumes its durable sweep entry before calling the provider',
  /private fun removeTemp\([\s\S]*?if \(!StorageManager\.forgetTemp\(context, uriStr\)\) return false[\s\S]*?else -> deleteDocument\(context, uri\)/.test(saf) &&
  /fun forgetTemp\([^\n]+: Boolean[\s\S]{0,300}next\.remove\(uri\) &&[\s\S]{0,150}\.commit\(\)/.test(storageMgr) &&
  /if \(!canRename\) \{\s*if \(!removeTemp\(context, tmpKey\)\) return CopyOutcome\([\s\S]{0,160}unresolvedThisAttempt = tmp\.uri/.test(saf) &&
  (saf.match(/if \(!StorageManager\.forgetTemp\(context, tmpKey\)\) return@synchronized CopyOutcome\(/g) || []).length === 2);
check('a failed direct fallback preserves both unresolved documents in one durable update',
  saf.includes('unresolvedFallback = direct.unresolvedThisAttempt') &&
  linkCopy.includes('unresolved?.toString(), outcome.unresolvedFallback?.toString()') &&
  storageMgr.includes('previous + listOfNotNull(uri, fallback)'));
check('startup temp cleanup excludes documents of cancelled copies',
  /fun sweepableTemps\(/.test(storageMgr) &&
  /sweepableTemps\(.*cancelledCopyDeletes\(context\)/.test(storageMgr) &&
  /recordTemp\(context, tmpKey, pendingKey \?: StorageManager\.NO_LINK\)/.test(saf));
check('copy does not write or rename before its exact pending document is committed',
  /fun markPendingFinal\([\s\S]*?\): Boolean =\s*commitPendingFinal\(prefs\(context\)/.test(storageMgr) &&
  /fun commitPendingFinal\([\s\S]*?\.commit\(\)[\s\S]*?if \(!saved\)/.test(storageMgr) &&
  /if \(pendingKey != null && !StorageManager\.markPendingFinal\(context, pendingKey, actualName[\s\S]*?return CopyOutcome\([\s\S]*?\n {8}\}\s*val written = writeVerified/.test(saf) &&
  /if \(pendingKey != null && !StorageManager\.markPendingFinal\(context, pendingKey, target[\s\S]*?return@synchronized CopyOutcome\([\s\S]*?\n {12}\}[\s\S]*?DocumentsContract\.renameDocument/.test(saf));
const defaultFolder = host.split('suspend fun openDefaultFolder()')[1].split('\n    }')[0];
check('opening the default folder captures the selection before I/O without creating or probing it',
  /val selected = StorageManager\.customUri\(c\)\s*val location = withContext\(Dispatchers.IO\) \{\s*selected\?\.let[\s\S]*?FolderLocation\.Tree\(it, ""\)[\s\S]*?FolderLocation\.Local\(StorageManager\.publicDownloadDir\(\)\.absolutePath\)[\s\S]*?\n {8}\}\n {8}return revealFolder\(c, location\)/.test(defaultFolder) &&
  !/activeTarget|mkdir|probeWritable/.test(defaultFolder) &&
  /fun publicDownloadDir\(\): File = File\(Environment\.getExternalStoragePublicDirectory\(Environment\.DIRECTORY_DOWNLOADS\), "Maglev"\)\s*$/m.test(storageMgr));
check('old folders never borrow the current transfer receipt, prefix or default',
  host.includes('FileActions.captureFolder(c, folder, id, old)') &&
  /if \(old\) \{[\s\S]{0,260}return stagedFolder\([\s\S]{0,110}outputFolder, receipt,[\s\S]{0,90}defaultTree = \{ null \}, parent = \{ "" \}[\s\S]{0,60}val copied =/.test(files));
check('folder handoff requires an existing POSIX directory',
  /isDirectory[\s\S]{0,65}let\(localUri\)/.test(files));
check('a legacy exact document with an invalid tree falls back to Downloads',
  /getTreeDocumentId\(copied\)[\s\S]{0,100}catch \(_: IllegalArgumentException\)\s*\{\s*return null/.test(files));
check('Open folder preserves the published tree and the moved link location without merge markers',
  host.includes('FileActions.captureFolder(c, folder, id, old)') &&
  /val at = downloadFileOf\(c, id, folder,[^\n]+\n\s+val relative = if \(at == folder\) [^\n]+\n\s+when \{[\s\S]{0,600}?else -> FileActions.captureFolder\(c, at, DL_PREFIX \+ id\)/.test(host) &&
  files.includes('StorageManager.publishedTree(context, key, outputFolder)') &&
  files.includes('StorageManager.reopenedTree(context, key, outputFolder)') &&
  files.includes('exactDirectory(root, parent)') &&
  [host, files, saf].every(source => !/^(<<<<<<< |=======|>>>>>>> )/m.test(source)));

check('a copy-only service shows Finishing and keeps the last worker visible',
  host.includes('copying.isNotEmpty() && summary.active == 0') && host.includes('DownloadNoticeText.CHILD_FINISHING'));
check('torrent removal and seed cleanup keep the published folder',
  host.includes('val tree = StorageManager.deliveryTree(c, id, folder)') &&
  host.includes('if (tree != null && StorageManager.copiedFilesTree(c, id) == tree)') &&
  host.includes('if (pending?.unresolved == true) null else recorded.name(rel)') &&
  storageMgr.includes('val tree = deliveryTree(context, id, outputFolder)') &&
  storageMgr.includes('copy.tree') && storageMgr.includes('copy.name(rel)'));
const restart = host.slice(host.indexOf('private fun headlessStartLocked'), host.indexOf('// region', host.indexOf('private fun headlessStartLocked')));
check('headless restart counts both kinds of unfinished publication before the zero-work veto',
  /val counted = .*deliveryWork[\s\S]*RestartPolicy.decide\(intent.copy/.test(restart) &&
  /fun deliveryWork[\s\S]{0,900}awaitingPublication[\s\S]{0,450}DL_PREFIX/.test(host) &&
  /RestartPrefs.recordTick.*copying/.test(host));
check('a new selection retires the receipt durably before the include set changes and keeps the original tree',
  /fun changeSelection[\s\S]{0,1600}reopenPublication[\s\S]{0,400}refreshTargetSpace\(\)[\s\S]{0,150}call\(update\)/.test(host) &&
  /fun reopenPublication[\s\S]{0,700}\.commit\(\)/.test(storageMgr) && storageMgr.includes('pendingTreeKey'));
check('a stale copy cannot commit the new selection',
  /synchronized\(selectionLock\)[\s\S]{0,350}selectionVersion[\s\S]{0,300}markCopied\(c, id, folder, treeStr/.test(host));
check('the pending Saved edge survives process death and is consumed after delivery',
  /rememberDelivery[\s\S]{0,2000}noticeBatch.recordSaved/.test(host) &&
  /NoticePoster.postBatchDone\(done, open\)[\s\S]{0,200}acknowledgeDeliveries/.test(host) &&
  /fun acknowledgeDeliveries[\s\S]{0,500}forgetDelivery/.test(host) &&
  host.includes('StorageManager.deliveryPending('));
check('failed subtitle fetch waits for publication before saying Saved',
  /if \(staged && copied == null\) return[\s\S]{0,150}if \(!failed\)/.test(read(kt + 'videosites/SubtitleStaging.kt')));
for (const name of ['SubtitleStaging', 'LyricsStaging']) {
  const source = read(kt + 'videosites/' + name + '.kt');
  check(name + ' waits for the exact copied URI even without a default tree',
    !source.includes('StorageManager.customUri(context)') &&
    /StorageManager.isStagingPath\(context, folder\)[\s\S]{0,300}if \(staged && copied == null\) return/.test(source));
}
check('seed cleanup reserves only a still-published selection under the selection lock',
  /val targets = copyTargets\(folder, treeStr\) \+ "row:\$id"\s*val reserved = copying\.changeRows \{\s*if \(copyPoll !== copying\.snapshot\(\) \|\| id in copying \|\| id in awaitingPublication \|\|\s*stagedNews\?\.settled\?\.contains\(id\) != true\) return@changeRows null\s*synchronized\(selectionLock\) \{\s*if \(!StorageManager\.isCopied\(c, id, folder, treeStr\) \|\| id in seedLimitFreed\) return@changeRows null\s*if \(torrentCopyProofs\(c, id\)\.any \{ \(slot, receipt\) -> slot\.tree == treeStr && receipt\.unresolved \}\) \{\s*return@changeRows null\s*\}\s*val lease = copying\.reserveCleanup\(copyPoll, targets\) \?: return@changeRows null\s*seedLimitFreed\.add\(id\)\s*freeingAtStop\.add\(id\)\s*lease\s*}\s*} \?: continue[\s\S]*?launchCleanup\(reserved, onComplete = \{[\s\S]*?freeingAtStop\.remove\(id\)/.test(host));
check('restart bookkeeping still counts delivery while the Saved action is prepared',
  /RestartPrefs.recordTick.*pendingSaved/.test(host) && /fun pendingSaved[\s\S]{0,350}deliveryPending/.test(host));
check('a published phone recovery also gives sidecars a final path',
  (host.match(/copiedUri\(c, DL_PREFIX \+ it\) \?: StorageManager.movedTo/g) || []).length >= 2);
const linkDetect = host.split('private fun detectDownloadCompletions')[1].split('// endregion')[0];
check('headless link delivery restores an owed notice after a successful publication',
  /fun deliveryWork[\s\S]{0,1100}deliveryPending\(c, DL_PREFIX \+ id/.test(host) &&
  linkDetect.includes('StorageManager.deliveryPending(c, key, folder)') && linkDetect.includes('StorageManager.linkCompleted('));
check('link copy persists its notice before publishing and the batch acknowledges video and link keys',
  /fun copyOneDownload[\s\S]{0,900}rememberDelivery\(c, key, folder\)[\s\S]{0,260}return\s*\}[\s\S]{0,700}copyNewFileIntoTree\(/.test(host) &&
  host.includes('DL_PREFIX + item.key.removePrefix(DownloadNoticeModel.keyOfDownload(""))') &&
  host.includes('forgetDelivery(c, deliveryKey(item))'));
check('a known size limit never arms an ordinary retry on either path',
  (host.match(/val waitForPick = (?:error == SafStorageManager\.UNPROVEN_TORRENT_COPY \|\|\s+)?.*\|\| error == SafCopyTemp\.TOO_BIG/g) || []).length === 2);
check('retry timers hold the service, background restart and auto exit',
  /val realWork = [\s\S]{0,220}hasTimedRetry/.test(host) &&
  /RestartPrefs.recordTick[\s\S]{0,200}hasTimedRetry/.test(host) &&
  /fun checkAutoExit[\s\S]{0,200}hasTimedRetry/.test(host));
const healthDriver = read(kt + 'service/StorageHealthDriver.kt');
check('the space snapshot carries both drive identities and free figures across JNI',
  storageMgr.includes('mapOf("free" to free, "drives" to drives, "staging" to root,') &&
  storageMgr.includes('"published" to published.toList(), "reopened" to reopened') &&
  /val pickedJson = Json\.toJson\(StorageManager\.pickedSpaces\(c\)\)[\s\S]*?nativeSetTargetFree\(bytes \?: -3L, pickedJson\)/.test(host));
check('picked space reaches the engine before governance and on later guard polls',
  healthDriver.includes('val fs = EngineHost.refreshTargetSpace()') &&
  /nativeInit\(configJson, session, target.path\)[\s\S]*?refreshTargetSpace \{ initialized \}[\s\S]*?evaluateGovernance\(force = true\)/.test(host) &&
  host.includes('StorageManager.pickedSpaces(') && host.includes('nativeSetTargetFree(bytes ?: -3L,'));
check('default and picked cards are measured before manual and automatic resumes and retries',
  ['resumeDownload', 'resumeTorrent', 'resumeAll', 'resumeExempt', 'retryDownload', 'retryOnControl'].every(name => {
    const body = host.split('fun ' + name + '(')[1].split('\n    }')[0];
    const refreshes = name === 'retryOnControl' ? body.includes('refreshTargetSpace { releaseInputsCurrent(inputs) && shutdownEpoch.get() == epoch }') :
      body.includes('refreshTargetSpace()');
    return refreshes && !/native(?:Resume|RetryDownload)[\s\S]*refreshTargetSpace/.test(body);
  }));
const refresh = host.split('private fun refreshTargetSpace(canPublish:')[1].split('\n    }')[0];
const publish = host.split('fun setTargetFree(')[1].split('\n    }')[0];
check('manual resumes and retries pass through the restart code even if the engine stops during publication',
  ['resumeDownload', 'resumeTorrent', 'resumeAll', 'resumeExempt', 'retryDownload'].every(name => {
    const body = host.split('fun ' + name + '(')[1].split('\n    }')[0];
    return body.includes('refreshTargetSpace().let { if (!isOk(it)) return it }');
  }) &&
  refresh.includes('val sent = setTargetFree(StorageGuard.targetFreeUpdate(fs), canPublish)') &&
  refresh.includes('if (isOk(sent) && isOk(fs)) fs else sent') &&
  publish.includes('if (!initialized) return Json.failure("NOT_INITIALIZED"') &&
  publish.includes('return canPublish.admitIfReady { NativeCore.nativeSetTargetFree(bytes ?: -3L, pickedJson) }') &&
  publish.includes('?: if (!initialized) Json.failure("NOT_INITIALIZED", "The engine is not running") else rulesChanged()'));
const dispatchSource = read('native/maglev-core/src/http_dl/driver/dispatch.rs');
const startupLift = read('native/maglev-core/src/engine/tick.rs').split('fn apply_lift_admitted(')[1]?.split('\n    }')[0] ?? '';
const stagedFolder = dispatchSource.split('fn staged_folder(')[1]?.split('\n    }')[0] ?? '';
check('both startup lifts recheck picked destinations',
  /let staged_startup = startup && \{\s*let folder = h\.output_folder\(\);\s*self\.downloads\.staged_folder\(folder\)/.test(startupLift) &&
  stagedFolder.includes('Self::picked_root(folder).is_some()') &&
  stagedFolder.includes('folder.starts_with(root)') &&
  /if lifts \|\| staged_startup \{\s*self\.torrent_resume_room\(id, h\)/.test(startupLift) &&
  /let checked = \(!startup \|\| target\.is_some\(\) \|\| Self::picked_root\(folder\)\.is_some\(\)\s*\|\| self\.target_bytes\(folder\)\.is_some\(\)\) && self\.gov_allows_for\(&f\.id\)/.test(
    read('native/maglev-core/src/http_dl/driver/govern.rs')));
const posterSource = read(kt + 'service/NoticePoster.kt');
check('enqueue alone never retires Saved or removes the last service work',
  /NoticePoster.postBatchDone\(done, open\) \{[\s\S]{0,100}acknowledgeDeliveries/.test(host) &&
  /fun pendingSaved[\s\S]{0,230}pendingBatchPosts/.test(host) &&
  /Notifications.post\(c, e.id, notice\)[\s\S]{0,260}req.delivery/.test(posterSource));
check('both copy paths wait for a pick on a confirmed missing grant',
  (host.match(/val waitForPick = (?:error == SafStorageManager\.UNPROVEN_TORRENT_COPY \|\|\s+)?.*grantRevoked\(c, tree\)/g) || []).length === 2 &&
  /fun grantRevoked[\s\S]{0,200}hasPersistedPermission/.test(host));
const torrentControl = read('native/maglev-core/src/engine/control.rs');
check('completed staged selections are reserved even outside the download slots',
  torrentControl.indexOf('self.downloads.pending_copy_drive(') >= 0 &&
  torrentControl.indexOf('self.downloads.pending_copy_drive(') < torrentControl.indexOf('crate::scheduler::download_slots(') &&
  /State::Finished \| State::Verifying[\s\S]{0,120}pending_copy_drive/.test(dispatchSource) &&
  dispatchSource.includes('targets.published.contains(&key)'));
check('a batch cancellation before dispatch checks its own delivery',
  posterSource.includes('batches.cancelLatest()') && posterSource.includes('req.delivery?.cancelled == true') &&
  posterSource.includes('e.wanted?.delivery?.batch === batch'));
const copyLinks = host.split('private fun copyStagedDownloads(')[1].split('\n    private fun ')[0];
check('the poll never looks the staging folder up again for each finished link',
  copyLinks.includes('StorageManager.isStagingPath(c, folder)') && copyLinks.includes('StorageManager.stagingRoot(c)') &&
  !copyLinks.includes('stagingDir('));
const downloadGovern = read('native/maglev-core/src/http_dl/driver/govern.rs');
check('manual, startup and automatic resumes charge the whole selection to the target',
  dispatchSource.includes('self.writer_admission(id, &folder, size, held, binding.as_deref())') && dispatchSource.includes('self.resume_bound(folder, size, held, others, guard, target.as_ref())') &&
  torrentControl.includes('self.selection_room(id, h.output_folder(), total, progress)') &&
  torrentControl.includes('self.downloads.resume_bound(folder, Some(total), progress, others, guard, reopened.as_ref())') &&
  (downloadGovern.match(/self.resume_bound\(folder, f.size, f.held, others, (?:tagged|false), target.as_ref\(\)\)/g) || []).length === 2);
check('confirmed link trees reach capacity and debt checks independently of the current folder',
  storageMgr.includes('DownloadTree.resolve(key, null) { tree }?.let { "download:$key" }') &&
  storageMgr.includes('name.startsWith(DOWNLOAD_TREE_PREFIX)') &&
  storageMgr.includes('val measure = treeSpaceReader({') &&
  storageMgr.includes('val free = pickedSpaces(root, bindings, measure)') &&
  storageMgr.includes('val (expandedFree, rejected) = copySpace(root, bindings, measure)') &&
  storageMgr.includes('val copies = stagedFree(bindings, measure)') &&
  dispatchSource.includes('self.download_target(r.delivery_tree.as_deref())') &&
  dispatchSource.includes('Path::new(&r.folder), r.delivery_tree.as_deref())') &&
  downloadGovern.includes('self.download_target(f.delivery_tree.as_deref())') &&
  downloadGovern.includes('!startup || target.is_some()'));
check('both automatic and manual torrent recovery pass separate copy space',
  healthDriver.includes('targetFree = { id, folder -> targetFor(id, folder, fs) }') &&
  healthDriver.includes('reserveBlocked, targetFor(id, folder, fs)') &&
  !healthDriver.includes('minOf(free, picked)'));
check('old and partial Saved batches are edited before dispatch',
  host.includes('NoticePoster.forgetBatchItem(key)') && posterSource.includes('batches.forget(key)') &&
  posterSource.includes('val content = delivery?.content') && posterSource.includes('req.delivery?.cancelled == true || req.quiet'));
check('active writers and startup use the expanded tree and finished rows honor scoped refusals',
  torrentControl.includes('reopened_target(id, h.output_folder())') &&
  /let folder = h\.output_folder\(\);[\s\S]{0,130}\|\| self\.downloads\.reopened_target\(id, folder\).is_some\(\)/.test(startupLift) &&
  dispatchSource.includes('targets.rejected.contains('));
check('removal cannot slip between draining the open batch and tracking the poster request',
  ['observe', 'flush', 'forget'].every(method =>
    host.includes('synchronized(batchDoneLock) {\n            noticeBatch.' + method + '(')));
const selection = torrentControl.split('pub fn set_file_priorities(')[1].split('// ---- remove')[0];
check('live expansions check proposed bytes under admission before peer writes',
  [selection, torrentControl.split('pub fn set_included_files(')[1].split('fn check_expansion(')[0]].every(body =>
    /downloads.admission\(\)[\s\S]*self.check_expansion\([\s\S]*\.update_only_files[\s\S]*drop\(_?admission\)/.test(body)) &&
  /fn check_expansion\([\s\S]*included.contains[\s\S]*selection_room[\s\S]*ErrorCode::DiskFull/.test(torrentControl) &&
  /call\(update\)[\s\S]{0,300}DISK_FULL[\s\S]{0,300}restorePublication/.test(host));
check('changing Settings never clears tree-scoped size refusals',
  !storageMgr.includes('clearAllCopyTooBig') && host.includes('copyTooBigTree(c, key) != treeStr'));
check('a removed row cannot register a completion from a captured poll',
  /batchDoneLock\.beginPoll\(\)\s*val checkFiles = downloadCheckPending\.getAndSet\(false\) \|\| downloadCheckDeferred\s*val raw = call \{ NativeCore\.nativeListTorrents\(\) \}\s*val checkStarted = checkFiles && checkRequestedDownloads\(raw\)\s*val newsLoad = NewsLoad\.read\(raw\)\s*val res = flagNotStarted\(raw\)/.test(host) &&
  host.includes('batchDoneLock.invalidate(key)') &&
  (host.match(/batchDoneLock.register\(key\) [\s\S]{0,250}noticeBatch.recordSaved/g) || []).length === 2);
check('a removed row cannot recreate a missing-destination alert from the old poll',
  /batchDoneLock.register\(notice\) \{\s+if \(copyFailures.restore\(key\)\) announceCopyFailed/.test(host));
const change = host.split('private fun changeSelection(')[1].split('fun removeFiles(')[0];
check('a committed smaller selection rechecks a size refusal and retires the old worker',
  /call\(update\)[\s\S]*isOk\(result\)[\s\S]*selectionShrinks[\s\S]*selectionVersion.remove\(id\)[\s\S]*forgetCopyFailure\(id\)[\s\S]*setTargetFree/.test(change));
const removal = host.split('fun removeFiles(')[1].split('fun reannounce(')[0];
check('the poll cannot acquire a completion while removal retires its notice',
  /synchronized\(pollLock\) \{[\s\S]*nativeRemoveFiles[\s\S]*dropFinishedNotice/.test(removal));
check('only a successful reduction in largest file retires the size hold',
  /nativeRemoveFiles[\s\S]*isOk\([\s\S]*removedLargest[\s\S]*forgetCopyFailure/.test(removal));
check('both selection routes share the receipt and check current default and picked capacity',
  module_.includes('EngineHost.setIncludedFiles(id, indices)') &&
  (host.match(/changeSelection\(id,/g) || []).length === 2 &&
  /reopenPublication[\s\S]{0,450}refreshTargetSpace\(\)/.test(host) &&
  /fun refreshTargetSpace\(\): Map<String, Any\?> = refreshTargetSpace\(capacityAdmission\(\)\)[\s\S]*?private fun refreshTargetSpace\(canPublish:[^\n]*synchronized\(targetSpaceLock\)[\s\S]{0,120}freeSpace\(\)[\s\S]{0,150}targetFreeUpdate\(fs\)/.test(host));
check('removal reads the affected selection inside the lock and stale workers cannot restore its refusal',
  /synchronized\(selectionLock\)[\s\S]*nativeGetDetail[\s\S]*nativeRemoveFiles/.test(removal) &&
  /grantRevoked\(c, tree\)[\s\S]{0,170}synchronized\(selectionLock\)[\s\S]{0,180}selectionVersion\[id\] !== version[\s\S]{0,380}noteCopyFailure\(id/.test(host));
if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nAll download-native checks passed');
