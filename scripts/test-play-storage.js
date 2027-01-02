#!/usr/bin/env node
// 0.19: Play while downloading and low-storage protection.
// Needs Node 22.18+ (runs the TypeScript source directly).

process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');
const { readAndroidStrings } = require('./lib/android-strings.js');
const root = path.join(__dirname, '..');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

async function main() {
  const { pickPlayFile, playVisible, cardCanPlay, playPlan } = await import('../components/detail/play.ts');
  const { reserveBytes, nextBlocked, buildFinishedRows, selectedBytes } = await import('../components/transfers/freeSpace.ts');
  const copy = await import('../constants/copy.ts');

  const f = (index, p, length, included = true) => ({ index, path: p, length, included });

  // Which file Play picks.
  check('largest video wins', pickPlayFile([f(0, 'a/small.mp4', 10), f(1, 'a/big.mkv', 500), f(2, 'a/x.iso', 9000)])?.index === 1);
  check('a video beats a larger audio file', pickPlayFile([f(0, 'a.flac', 900), f(1, 'b.mp4', 5)])?.index === 1);
  check('audio is picked when there is no video', pickPlayFile([f(0, 'a.mp3', 5), f(1, 'b.flac', 50), f(2, 'c.txt', 999)])?.index === 1);
  check('skipped files are ignored', pickPlayFile([f(0, 'big.mkv', 900, false), f(1, 'small.mp4', 10)])?.index === 1);
  check('nothing playable gives null', pickPlayFile([f(0, 'a.zip', 5), f(1, 'b.pdf', 6)]) === null);
  check('empty gives null', pickPlayFile([]) === null);
  check('ties go to the lower index', pickPlayFile([f(3, 'a.mp4', 10), f(1, 'b.mp4', 10)])?.index === 1);
  check('zero length is ignored', pickPlayFile([f(0, 'a.mp4', 0)]) === null);

  // When Play shows.
  const file = f(0, 'a.mkv', 10);
  for (const state of ['DOWNLOADING', 'PAUSED', 'COMPLETED', 'SEEDING'])
    check(`Play shows while ${state}`, playVisible({ state, pausedBy: state === 'PAUSED' ? 'user' : null, health: null }, file));
  for (const state of ['ERROR', 'MOVING', 'INITIALIZING', 'CHECKING', 'QUEUED'])
    check(`Play hidden while ${state}`, !playVisible({ state, pausedBy: null, health: null }, file));
  check('Play hidden with no playable file', !playVisible({ state: 'DOWNLOADING', pausedBy: null, health: null }, null));
  check('Play hidden when files are missing', !playVisible({ state: 'PAUSED', pausedBy: 'files_missing', health: 'files_missing' }, file));
  check('Play shows when paused for storage', playVisible({ state: 'PAUSED', pausedBy: 'storage_full', health: null }, file));
  check('card shows Play for a single video torrent', cardCanPlay({ name: 'Movie.2024.mkv', state: 'DOWNLOADING', pausedBy: null, health: null }));
  check('card shows Play for audio', cardCanPlay({ name: 'album.flac', state: 'COMPLETED', pausedBy: null, health: null }));
  check('card hides Play for a folder name', !cardCanPlay({ name: 'Season 1', state: 'DOWNLOADING', pausedBy: null, health: null }));
  check('card hides Play for a zip', !cardCanPlay({ name: 'files.zip', state: 'DOWNLOADING', pausedBy: null, health: null }));

  // What pressing Play does.
  const half = { index: 0, path: 'a.mkv', length: 100, progressBytes: 40 };
  const whole = { index: 0, path: 'a.mkv', length: 100, progressBytes: 100 };
  check('a finished file opens', playPlan(whole, { state: 'DOWNLOADING', pausedBy: null }).kind === 'open');
  check('a finished file opens even when paused by a rule', playPlan(whole, { state: 'PAUSED', pausedBy: 'storage_full' }).kind === 'open');
  const live = playPlan(half, { state: 'DOWNLOADING', pausedBy: null });
  check('a half file streams without resuming', live.kind === 'stream' && live.resumeFirst === false);
  const user = playPlan(half, { state: 'PAUSED', pausedBy: 'user' });
  check('a user-paused torrent resumes first', user.kind === 'stream' && user.resumeFirst === true);
  check('a rule-paused torrent is not resumed by Play', playPlan(half, { state: 'PAUSED', pausedBy: 'wifi_only' }).kind === 'blocked');

  const sp = playPlan(half, { state: 'PAUSED', pausedBy: 'storage_full' });
  check('a storage-paused torrent is blocked with a storage reason', sp.kind === 'blocked' && sp.reason === 'storageFull', JSON.stringify(sp));
  check('storage-blocked Play message points to freeing space', /free up space/i.test(copy.playCopy.storageFull ?? '') && !/resume/i.test(copy.playCopy.storageFull ?? ''));
  const pa = fs.readFileSync(path.join(root, 'components/detail/playActions.ts'), 'utf8');
  check('playActions uses the storage message for a storage block', /storageFull/.test(pa));

  // Card status for "Storage full": same for a torrent and a link download.
  const model = await import('../components/transfers/model.ts');
  const dcopy = await import('../utils/downloadCopy.ts');
  const tor = { id: 'aa', name: 'x', state: 'PAUSED', pausedBy: 'storage_full', totalSizeBytes: 100, includedBytes: 100, downloadedBytes: 40, progressPercent: 40, etaSeconds: -1 };
  const ts = model.torrentStatus(tor, '—');
  const dl = { id: 'dl:1', name: 'f.pdf', urlDisplay: 'https://a.example/f.pdf', state: 'paused', pausedBy: 'storage_full', size: 13000, downloaded: 5000, downBps: 0, eta: -1, error: null };
  const ds = dcopy.downloadStatus(dl);
  check('torrent Storage full: red, phrase and percent, amount on the right, no sub-line', ts.lead === 'Storage full' && ts.pct === '40%' && ts.tone === 'danger' && ts.value === '40 B of 100 B' && !('sub' in ts), JSON.stringify(ts));
  check('download Storage full: same as the torrent', ds.lead === 'Storage full' && ds.pct === '38%' && ds.tone === 'danger' && /^\d.* of ~?\d/.test(ds.value) && !('sub' in ds), JSON.stringify(ds));
  const da = dcopy.downloadActions(dl)[0];
  const ta = model.torrentCardAction(tor);
  const dfree = dcopy.downloadActions(dl)[1];
  check('Storage full offers Resume first on both, the download also Free up space', da.kind === 'resume' && ta.kind === 'resume' && da.icon === ta.icon && dfree && dfree.kind === 'freeSpace' && dfree.label === 'Free up space', JSON.stringify([da, dfree]));
  check('freeSpace routes to /free-space', dcopy.actionRoute('freeSpace') === '/free-space');

  // Screen-reader progress for a link download uses the known size.
  const fmt = (await import('../constants/format.ts')).formatBytes;
  const fin = { ...dl, state: 'finished', pausedBy: null, downloaded: 13000 };
  check('finished download label names its size, not "size unknown"', dcopy.downloadProgressLabel(fin).includes(fmt(13000)) && !/unknown/i.test(dcopy.downloadProgressLabel(fin)), dcopy.downloadProgressLabel(fin));
  const finNoSize = { ...fin, size: null };
  check('finished download with only downloaded bytes uses them', !/unknown/i.test(dcopy.downloadProgressLabel(finNoSize)) && dcopy.downloadProgressLabel(finNoSize).includes(fmt(13000)), dcopy.downloadProgressLabel(finNoSize));

  // Reserve math and the shared vectors.
  const vectors = JSON.parse(fs.readFileSync(path.join(root, 'scripts/fixtures/storage-reserve-vectors.json'), 'utf8'));
  let vectorsOk = vectors.length >= 10;
  for (const v of vectors) {
    if (reserveBytes(v.total) !== v.reserve || nextBlocked(v.blocked, v.free, v.total) !== v.expectBlocked) {
      vectorsOk = false;
      console.error(`    vector failed: ${v.name}`);
    }
  }
  check('TypeScript reserve math matches the shared vectors', vectorsOk);

  // Free space list ordering.
  const torrents = [
    { id: 't1', name: 'Small', state: 'COMPLETED', finished: true, includedBytes: 100, totalSizeBytes: 100, downloadedBytes: 100, progressPercent: 100 },
    { id: 't2', name: 'Huge', state: 'SEEDING', finished: true, includedBytes: 9000, totalSizeBytes: 9000, downloadedBytes: 9000, progressPercent: 100 },
    { id: 't3', name: 'Busy', state: 'DOWNLOADING', finished: false, includedBytes: 99999, totalSizeBytes: 99999, downloadedBytes: 5, progressPercent: 0 },
    { id: 't4', name: 'Unknown', state: 'COMPLETED', finished: true, includedBytes: 0, totalSizeBytes: 0, downloadedBytes: 0, progressPercent: 100 },
  ];
  const downloads = [
    { id: 'dl_a', name: 'Link big', state: 'finished', size: 5000, downloaded: 5000, pausedBy: null },
    { id: 'dl_b', name: 'Link running', state: 'downloading', size: 70000, downloaded: 1, pausedBy: null },
    { id: 'dl_c', name: 'Link none', state: 'finished', size: null, downloaded: 0, pausedBy: null },
  ];
  const rows = buildFinishedRows(torrents, downloads);
  check('only finished items are listed', rows.every((r) => r.id !== 't3' && r.id !== 'dl_b') && rows.length === 5, rows.map((r) => r.id).join());
  check('largest first, then unknown sizes last', rows.map((r) => r.id).join() === 't2,dl_a,t1,dl_c,t4' || rows.map((r) => r.id).join() === 't2,dl_a,t1,t4,dl_c', rows.map((r) => r.id).join());
  check('unknown size is null, never 0', rows.filter((r) => r.id === 't4' || r.id === 'dl_c').every((r) => r.size === null));
  check('rows carry the kind', rows.find((r) => r.id === 'dl_a')?.kind === 'download' && rows.find((r) => r.id === 't2')?.kind === 'torrent');
  check('selected bytes add known sizes only', selectedBytes(rows, new Set(rows.filter((row) => ['t2', 'dl_c', 'dl_a'].includes(row.id)).map((row) => row.key))) === 14000);

  // Copy strings.
  check('paused title matches the notification', copy.storageCopy.pausedTitle === 'Paused: phone storage is almost full');
  check('free up space action', copy.storageCopy.freeUp === 'Free up space' && copy.storageCopy.removeAction === 'Remove and delete files');
  check('play label', copy.playCopy.label === 'Play');
  {
    const card = fs.readFileSync(path.join(__dirname, '..', 'components', 'TransferCard.tsx'), 'utf8');
    check('row Play uses the video icon, not the Resume triangle', /<IconButton icon="file-video"[^>]*playCopy\.a11y/.test(card) && !/<IconButton icon="play"[^>]*playCopy\.a11y/.test(card));
  }
  const serviceDir = path.join(root, 'modules/maglev-engine/android/src/main/java/com/maglev/engine/service');
  const kt = fs.readFileSync(path.join(serviceDir, 'StorageGuard.kt'), 'utf8');
  const strings = await readAndroidStrings();
  const titleId = kt.match(/val PAUSED_TITLE\s+get\(\)\s*=\s*text\(R\.string\.(\w+)\)/)?.[1];
  const bodyId = kt.match(/val PAUSED_TEXT\s+get\(\)\s*=\s*text\(R\.string\.(\w+)\)/)?.[1];
  check('Kotlin notification copy equals the app copy',
    titleId && bodyId && strings[titleId] === copy.storageCopy.pausedTitle && strings[bodyId] === copy.storageCopy.freeUp);
  const notice = fs.readFileSync(path.join(serviceDir, 'DownloadNoticeText.kt'), 'utf8');
  const stateTextAt = notice.indexOf('fun stateText(');
  check('storage pause wires the title and body to the notification',
    /rulesOnly\(s\) && s\.ruleReason == "storage_full" -> StorageGuard\.PAUSED_TITLE/.test(notice.slice(notice.indexOf('fun stateTitle('), stateTextAt)) &&
    /rulesOnly\(s\) && s\.ruleReason == "storage_full" -> StorageGuard\.PAUSED_TEXT/.test(notice.slice(stateTextAt)));
  const noBang = Object.values({ ...copy.storageCopy, ...copy.playCopy }).filter((v) => typeof v === 'string').every((s) => !/!|please|successfully/i.test(s));
  check('copy has no banned words', noBang);

  // The route exists and uses the shared pieces.
  const screen = path.join(root, 'app/free-space.tsx');
  check('route app/free-space.tsx exists', fs.existsSync(screen));
  const src = fs.existsSync(screen) ? fs.readFileSync(screen, 'utf8') : '';
  check('screen reuses DeleteSheet and real free space', /DeleteSheet/.test(src) && /getFreeSpace/.test(src) && /buildFinishedRows/.test(src));
  check('screen has no hex colours', !/#[0-9a-fA-F]{6}\b/.test(src));

  // Rust and Kotlin pieces exist.
  const rs = fs.readFileSync(path.join(root, 'native/maglev-core/src/storage_guard.rs'), 'utf8');
  check('Rust reserve constants', /500 \* 1024 \* 1024/.test(rs) && /200 \* 1024 \* 1024/.test(rs) && /RESERVE_DIVISOR: u64 = 50/.test(rs));
  check('lib.rs declares storage_guard', /pub mod storage_guard;/.test(fs.readFileSync(path.join(root, 'native/maglev-core/src/lib.rs'), 'utf8')));

  // Wiring.
  const card = fs.readFileSync(path.join(root, 'components/TransferCard.tsx'), 'utf8');
  check('transfer card has a Play button', /cardCanPlay/.test(card) && /onPlay/.test(card));
  const detail = fs.readFileSync(path.join(root, 'app/torrent/[id].tsx'), 'utf8');
  check('detail screen has Play', /pickPlayFile/.test(detail) && /playCopy/.test(detail));

  // Delete size counts skipped files too (heldBytes): deleting removes the whole folder.
  {
    const { snapshotToTelemetry } = await import('../modules/maglev-engine/src/snapshotMapping.ts');
    const base = { id: 'a'.repeat(40), name: 'Sintel', state: 'SEEDING', finished: true, progressBytes: 1600, totalBytes: 1600, uploadedBytes: 0, downBps: 0, upBps: 0, peersLive: 0, peersSeen: 0, etaSecs: -1, ratio: 0, seedingSecs: 0, pausedBy: null, error: null, outputFolder: '/x', addedAt: 0 };
    check('heldBytes reaches the app', snapshotToTelemetry({ ...base, heldBytes: 120001600 }).heldBytes === 120001600);
    check('an older engine without heldBytes falls back to the downloaded bytes', snapshotToTelemetry(base).heldBytes === 1600);
    const tabs = fs.readFileSync(path.join(root, 'app/(tabs)/index.tsx'), 'utf8');
    check('Transfers delete size uses heldBytes', /heldBytes/.test(tabs.slice(tabs.indexOf('const selectedBytes'), tabs.indexOf('const selectedBytes') + 400)));
  }

  // A torrent copied into a picked folder never replaces a file Maglev didn't write.
  {
    const kdir = path.join(root, 'modules/maglev-engine/android/src/main/java/com/maglev/engine');
    const saf = fs.readFileSync(path.join(kdir, 'storage/SafStorageManager.kt'), 'utf8');
    const sm = fs.readFileSync(path.join(kdir, 'storage/StorageManager.kt'), 'utf8');
    const host = fs.readFileSync(path.join(kdir, 'EngineHost.kt'), 'utf8');
    const driver = fs.readFileSync(path.join(kdir, 'service/StorageHealthDriver.kt'), 'utf8');
    const guard = driver.split('private fun guardReserve(')[1].split('\n    }')[0];
    check('only the phone reserve can set the global storage hold',
      /spaceOf\(c\.filesDir\.absolutePath\)/.test(guard) &&
      /StorageGuard\.next\(reserveBlocked, free, total\)/.test(guard) &&
      /if \(next == true && !reserveBlocked\)[\s\S]*?EngineHost\.setStorageReserveBlocked\(true\)/.test(guard) &&
      /if \(next == false && reserveBlocked && fs\["ok"\] == true\)[\s\S]*?EngineHost\.setStorageReserveBlocked\(false\)/.test(guard) &&
      !/stagingTargetFree|targetFreeBytes|\["freeBytes"\]/.test(guard));
    const poll = driver.split('private fun pollFreeSpace(')[1].split('\n    }')[0];
    check('storage recovery publishes the sample before clearing holds and stops on publication failure',
      /val fs = EngineHost\.refreshTargetSpace\(\)\s*if \(fs\["ok"\] != true\) return@launch\s*val ids = StorageHealth\.recoveryTargets[^\n]*targetFor\(id, folder, fs\)[\s\S]*EngineHost\.setHealth\(it, ""\)/.test(poll));
    check('a slow provider never claims lost access or refreshes the folder cache',
      host.includes('val safLost = t.treeUri != null && !unverified && folders == null') &&
      host.includes('"safUnverified" to unverified') && host.includes('if (!unverified) cachedTypeFolders ='));
    const fa = fs.readFileSync(path.join(kdir, 'storage/FileActions.kt'), 'utf8');
    const copyOne = host.slice(host.indexOf('private fun copyOne('), host.indexOf('private fun copyStagedDownloads'));
    check('torrent copy goes through copyTorrentFileIntoTree, not the replacing copyFileIntoTree', /copyTorrentFileIntoTree\(/.test(copyOne) && !/copyFileIntoTree\(/.test(copyOne));
    const place = saf.slice(saf.indexOf('private fun placeCopy('), saf.indexOf('private fun removeTemp('));
    check('torrent copies pick a free name even when an earlier path has different bytes',
      copyOne.includes('earlierProof = previous?.proof') &&
      saf.includes('context, dir, targetLeaf, source, replaceExisting = false') &&
      place.includes('cache != null -> FreeName.pick(name) { cache.hasChild(context, dir, dirKey, it) }') &&
      place.includes('else -> FreeName.pick(name) { dir.findFile(it) != null }') && !place.includes('-> ownName'));
    const proofRead = saf.slice(saf.indexOf('private fun torrentDocumentProof('), saf.indexOf('internal fun filesStillIn('));
    const provenDelete = saf.slice(saf.indexOf('fun deleteProvenTorrentDocument('), saf.indexOf('internal fun copyTorrentFileIntoTree('));
    check('a torrent path hint never authorizes replacement or deletion',
      place.includes('if (!replaceExisting) return null') &&
      saf.includes('ownEntry?.node?.uri?.toString() == proof.uri && proofHolds(context, proof)') &&
      saf.includes('proof.canDelete(torrentDocumentProof(context, Uri.parse(proof.uri), proof))') &&
      saf.includes('FileCopy(null, relOf(ownEntry.name), proof = provenOld)') &&
      saf.includes('FileCopy(null, relOf(sameEntry.name))') &&
      /if \(!hasPersistedPermission\(context, tree\)\) return false[\s\S]*?if \(uri\.authority != tree\.authority\) return false[\s\S]*?if \(!proof\.canDelete\(torrentDocumentProof\(context, uri, proof\)\)\) return false\s+return deleteDocument\(context, uri\)/.test(provenDelete));
    check('a torrent receipt authorizes deletion only after rechecking its saved content and stable metadata',
      /fun canDelete\(current: TorrentDocumentProof\?\): Boolean = contentSha256 != null && this == current/.test(saf) &&
      /if \(expectedContentOf\?\.contentSha256 == null \|\| !expectedContentOf\.sameMetadata\(before\)\) return before\s+[\s\S]*?val content = sha256\(input, before\.size\)\.proofHex\(\)\s+before\.copy\(contentSha256 = content\)\.takeIf \{ metadata\(\) == before \}/.test(proofRead));
    check('the written path is recorded before the rename', place.indexOf('onTarget?.invoke(target)') > 0 && place.indexOf('onTarget?.invoke(target)') < place.indexOf('renameDocument'));
    const tcopy = saf.slice(saf.indexOf('fun copyTorrentFileIntoTree('), saf.indexOf('data class CopyOutcome'));
    check('a file is skipped only when its bytes match, never on an equal size alone', /ownEntry != null && sameBytes\(context, ownEntry\.node, source\)/.test(tcopy) && /sameBytes\(context, sameEntry\.node, source\)/.test(tcopy) && !/\.length\(\) == source\.length\(\)/.test(tcopy) && /MessageDigest\.getInstance\("SHA-256"\)/.test(saf) && /fun copyMatches[\s\S]*?sameBytes\(/.test(saf));
    const local = host.slice(host.indexOf('private fun addLocalTorrent('), host.indexOf('private fun takeQueued('));
    const [repair, handoff] = local.split('val queued = takeQueued(opts)');
    check('bound repair sends only its preview hash and the host ticket',
      /val repair = opts\.containsKey\("repair_info_hash"\)[\s\S]*opts\.clear\(\)\s*opts\["repair_info_hash"\] = hash/.test(repair) &&
      /opts\["host_ticket"\] = ticket/.test(handoff));
    check('repairs keep their queue marks and skip the staging import',
      /val tree = if \(!repair && !explicitFolder && c != null\)/.test(handoff) &&
      /val pausedForAll = if \(repair\) \{[\s\S]*shouldPauseRestoredTorrent[\s\S]*else \{[\s\S]*NotStarted\.onAdded/.test(handoff));
    const install = handoff.indexOf('NativeCore.nativeAddTorrent(');
    const markLock = handoff.indexOf('NotStarted.held {');
    const queueMark = handoff.indexOf('NotStarted.onAdded(c, key, queued)');
    const firstFinish = handoff.indexOf('finishTorrentTicket(');
    const handoffEnds = handoff.indexOf('\n            }\n            if (!finished)', markLock);
    check('a fresh add waits outside the queue lock and publishes its mark before releasing its ticket',
      install >= 0 && install < markLock && markLock < queueMark && queueMark < firstFinish &&
      firstFinish < handoffEnds);
    check('a fresh add missed by Pause all releases its ticket paused',
      /pauseCount != pausesBefore && !queued && !userPaused/.test(handoff) &&
      /finishTorrentTicket\(ticket, pauseForAll = pausedForAll\)/.test(handoff));
    check('feed space checks for a new destination do not override a repaired torrent',
      /if \(!fits && freshTorrentAdd\(r\)\)[^\n]*setHealth\(it, "storage_full"\)/.test(host));
    check('a SAF import creates exclusively and leaves partial files for checking',
      /OsConstants\.O_CREAT or OsConstants\.O_EXCL or OsConstants\.O_NOFOLLOW/.test(saf) &&
      /if \(created\) throw IOException\("The staging import is incomplete/.test(saf) &&
      /copySafImportToStaging\(dest, doc\.length\(\)\)/.test(saf));
    check('a copy consumes its temp cleanup right before deleting',
      /if \(!StorageManager\.forgetTemp\(context, uriStr\)\) return false\s*return when/.test(saf) &&
      /fun <T> currentAttemptDocument[\s\S]*?!removed && !deletionAttempted/.test(saf));
    check('copy progress reserves space until a possible second write completes',
      /copyProgressReporter\(canRename, onProgress\)/.test(saf) &&
      /report\(written, if \(mayNeedFallback\) 0L else written\)/.test(saf) &&
      /admissionCredit\.toDouble\(\) \/ total/.test(host));
    check('a pending copy records its document before writing and stops if the commit fails',
      /!StorageManager\.markPendingFinal\(context, pendingKey, actualName, dir\.uri\.toString\(\), target\.uri\.toString\(\)\)/.test(saf) &&
      saf.indexOf('!StorageManager.markPendingFinal(context, pendingKey, actualName') < saf.indexOf('writeVerified(context, target, source, name, onProgress)'));
    check('cancelled link publication retains current attempt evidence without deleting by URI',
      /if \(!ownedByWorker\) \{[\s\S]*?val unresolved = outcome\.unresolvedThisAttempt \?: outcome\.createdThisAttempt[\s\S]*?StorageManager\.rememberCancelledCopyDelete\(c, key, unresolved/.test(host) &&
      !/owned != null && recorded && SafStorageManager\.deleteDocument/.test(host));
    check('a slow folder picker shares the status probe',
      /statusProbe\.pickerName\(treeUri\.toString\(\), treeUri\.lastPathSegment\)/.test(saf));
    check('the engine reads a staging folder\'s files in before the torrent starts, never over a staged file', /readTreeFilesIn\(/.test(host) && /if \(dest\.exists\(\)\) return false/.test(saf) && /opts\["paused"\] = true/.test(host));
    check('the record lives with the other copy markers and goes with them', /fun copiedFiles\(/.test(sm) && /fun recordCopiedFile\(/.test(sm) && /KEY_COPIED_FILES \+ id\)\) \{ ed\.remove/.test(sm));
    check('copyOne records where each file landed', /recordCopiedFile\(c, id, rel/.test(copyOne) && /copiedRels\.add\(written\)/.test(copyOne));
    check('freeing staged files uses the recorded path for each file', /written\[rel\]/.test(sm));
    check('freeing staged files only trusts a record of the folder it checks', sm.includes('val tree = deliveryTree(context, id, outputFolder)') &&
      sm.includes('val written = tree?.let { copiedFilesIn(context, id, it) }') && sm.includes('return CopyLocation(tree)') &&
      sm.includes('val tree = copy.tree?.let') && sm.includes('val destRel = copy.name(rel)') && sm.includes('copyMatches(context, tree, destRel, f, cache)'));
    const cand = host.slice(host.indexOf('private fun safRelCandidates('), host.indexOf('private fun viewUri('));
    check('readers use the recorded path and no guess when one exists', /copiedFiles\(c, key\)\?\.let \{ return listOfNotNull\(it\[rel\]\) \}/.test(cand) && /copiedUri\(c, key\) != null\) return emptyList/.test(cand));
    const rm = host.slice(host.indexOf('fun removeFiles('), host.indexOf('fun reannounce('));
    check('Remove file only deletes selected documents with proof and never guesses a path',
      /if \(!RemovalIdentity\.matches\(transferInstance, instance\)\) return@admitting before to staleTransfer\(\)\s+val result = call \{ NativeCore\.nativeRemoveFiles\(id, Json\.toJson\(files\), transferInstance, savedElsewhere\(id\)\) \}/.test(rm) &&
      rm.includes('val rels = files.mapNotNull { it["path"] as? String }') &&
      rm.includes('if (isOk(res) && c != null && folder != null && StorageManager.isStagingPath(c, folder))') &&
      rm.includes('.filterKeys { it.relativePath in rels }') &&
      rm.includes('for (proof in selected.values) SafStorageManager.deleteProvenTorrentDocument(c, treeUri, proof)') &&
      !/deleteFromTree\(|deleteDocument\(|\?: rel\b/.test(rm));
    check('Open and Share pass the recorded path and skip the bare-name lookup', /recorded\[loc\.second\]/.test(host) && /if \(treeExact\) return null/.test(fa));
    const del = host.slice(host.indexOf('fun deleteTorrent('), host.indexOf('private fun stagedFilesOf('));
    check('Delete with files only uses proven documents captured before retiring the row',
      del.includes('if (deleteFiles && recordedTree != null)') && del.includes('val recordedTree = StorageManager.copiedFilesTree(c, id)') &&
      del.includes('copies = SafStorageManager.torrentProofsInTree(receipts, recordedTree, recordedTree).values.distinct()') &&
      saf.includes('if (!hasPersistedPermission(context, tree)) return false') &&
      del.includes('val toDelete = copies') && del.includes('val copiesSettled = cleanCopies()') && del.includes('copying.finishCleanup(lease)') &&
      del.includes('for (proof in toDelete) SafStorageManager.deleteProvenTorrentDocument(c, recordedTree, proof)') &&
      !/deleteFromTree\(|deleteDocument\(/.test(del) &&
      del.indexOf('if (deleteFiles && recordedTree != null)') < del.indexOf('rowRetired = true'));
    check('files another torrent uses are taken out before the delete, in both removals',
      /val shared = keepSharedCopies\(c, id, owed\)\s*copies = copies - shared[^\n]*\s*owed = owed - shared/.test(del) &&
      del.indexOf('keepSharedCopies(') < del.indexOf('changeOwedCopyDeletes(c)') && del.indexOf('keepSharedCopies(') < del.indexOf('val toDelete = copies') &&
      /val shared = keepSharedCopies\(/.test(rm) && /\.filterKeys \{ it\.relativePath in rels \} - shared/.test(rm) &&
      rm.indexOf('keepSharedCopies(') < rm.indexOf('deleteProvenTorrentDocument('));
    check('a removal says what stayed in the folder, after the deletes',
      del.indexOf('deleteProvenTorrentDocument(') < del.indexOf('reportFilesLeft(') && rm.indexOf('deleteProvenTorrentDocument(') < rm.indexOf('reportFilesLeft(') &&
      /emit\("onFilesLeft", mapOf\("count" to count, "folder" to /.test(host));
    check('a changed identity is settled by the bytes, never refused before they are compared',
      /TorrentPublications\.earlierFile\(/.test(tcopy) && !/UNPROVEN_TORRENT_COPY/.test(tcopy) && !/previous\?\.unresolved/.test(copyOne));
    const retry = host.slice(host.indexOf('fun retryCopyDeletes('), host.indexOf('private fun saveTorrentCopyProofs('));
    check('a delete tried again leaves a file another torrent uses now',
      /keepSharedCopies\(c, "", owed\)/.test(retry) && /val proofs = \(owed - shared\.toSet\(\)\)/.test(retry) &&
      retry.indexOf('keepSharedCopies(') < retry.indexOf('deleteProvenTorrentDocument('));
    const checked = host.slice(host.indexOf('fun checkThenResume('), host.indexOf('private fun stagedImportBusy('));
    check('Resume refuses before the check when a staged file that held data is gone',
      /when \(stagedDataGone\(id\)\) \{\s*true -> return Json\.failure/.test(checked) &&
      checked.indexOf('stagedDataGone(id)') < checked.indexOf('recoverStagingCheck('));
    // A record keeps the folder it was written in; a copy, a delete or a removal never reads it against another one.
    check('the record keeps its folder and clears with the others', /KEY_COPIED_FILES_TREE = "copied_files_tree:"/.test(sm) && /fun copiedFilesTree\(/.test(sm) && /KEY_COPIED_FILES_TREE \+ id\)\) \{ ed\.remove/.test(sm) && /putString\(KEY_COPIED_FILES_TREE \+ id, tree\)/.test(sm));
    const recFn = sm.slice(sm.indexOf('fun recordCopiedFile('), sm.indexOf('/** True once a copy of [id] into the user'));
    check('recording for another folder starts a fresh record instead of mixing the two', ((u) => /recordedTree == tree/.test(u) && /else org\.json\.JSONObject\(\)\s*$/m.test(u.slice(u.indexOf('val o ='))) && /wasCopiedInTree\(\)/.test(u) && /updateCopiedFilesJson\(/.test(recFn) && /wasCopiedIn\(context, id, tree\)/.test(recFn))(sm.slice(sm.indexOf('internal fun updateCopiedFilesJson('), sm.indexOf('fun recordCopiedFile('))));
    const inFn = sm.slice(sm.indexOf('fun copiedFilesIn('), sm.indexOf('fun copiesToDelete('));
    check('a record counts for a folder only when it names it, or has no folder and a finished copy into it is on file', /recordedTree == tree/.test(inFn) && /wasCopiedIn\(context, id, tree\)/.test(inFn) && /else emptyMap\(\)/.test(inFn));
    check('wasCopiedIn matches the folder exactly', /fun wasCopiedIn\(/.test(sm) && /endsWith\("\|\$tree"\)/.test(sm));
    check('a redone copy ignores a record made for another folder', /val treeStr = tree\.toString\(\)/.test(copyOne) && /copiedFilesIn\(c, id, treeStr\)/.test(copyOne) && !/StorageManager\.copiedFiles\(c, id\)/.test(copyOne) && copyOne.includes('StorageManager.recordCopiedFile(c, id, rel, target, treeStr)') && copyOne.includes('val slot = TorrentPublicationKey(treeStr, rel)') && copyOne.includes('val previous = receipts[slot]') && /recordCopiedFile\(c, id, rel, written, treeStr\)/.test(copyOne));
    const moveVerification = host.slice(host.indexOf('private fun moveOn(c:'), host.indexOf('fun pieceBitfield('));
    check('verify the saved content once outside the cleanup reservation, then confirm the same files under it',
      moveVerification.indexOf('nativeCheckSaved(') >= 0 &&
      moveVerification.indexOf('nativeCheckSaved(') < moveVerification.indexOf('proofHolds(') &&
      moveVerification.indexOf('proofHolds(') < moveVerification.indexOf('reserveCleanup(') &&
      moveVerification.indexOf('reserveCleanup(') < moveVerification.indexOf('moveOnPlan(c, id, tree) != plan') &&
      host.includes('proofs.all { SafStorageManager.metadataHolds(c, it) }'));
    check('freeing staged files only trusts the recorded copy', /written\[rel\]/.test(sm));
    check('Remove file reads only a record of the current folder', rm.includes('val tree = StorageManager.deliveryTree(c, id, folder)') &&
      rm.includes('if (tree != null && StorageManager.copiedFilesTree(c, id) == tree)') &&
      rm.includes('SafStorageManager.torrentProofsInTree(receipts, tree, tree)') && !/StorageManager\.copiedFiles\(c, id\)/.test(rm));
    const cd = sm.slice(sm.indexOf('fun copiesToDelete('), sm.indexOf('internal fun updateCopiedFilesJson('));
    check('Delete with files uses the record\'s own folder, only while access is held, and nothing otherwise', /copiedFilesTree\(context, id\)/.test(cd) && /wasCopiedIn\(context, id, it\)/.test(cd) && /hasPersistedPermission\(context, tree\)\) return null/.test(cd) && /\?: return null/.test(cd));
    check('Delete with files no longer resolves the record in the current folder', !/customUri\(it\)/.test(del) && !/customUri\(c\)/.test(del));
    const vu = host.slice(host.indexOf('private fun viewUri('), host.indexOf('/** Summary for the Quick Settings tile'));
    check('lookup reads the copy in the folder the record names', /copiedFilesTree\(c, key\) else null\) \?: StorageManager\.copyTree\(c, folder\)/.test(vu));
    check('Open and Share resolve in the record\'s folder', /copiedFilesTree\(c, id\)/.test(host) && /treeUri: String\? = null/.test(fa) && /treeUri \?: StorageManager\.copyTree\(context, outputFolder\)/.test(fa));
    const dl = host.slice(host.indexOf('private fun copyOneDownload('), host.indexOf('/** Resolves (outputFolder, relPath, sortedInto)'));
    const binding = sm.slice(sm.indexOf('fun bindDownloadTree('), sm.indexOf('fun customName('));
    const putDefault = sm.slice(sm.indexOf('fun saveCustomFolder('), sm.indexOf('fun bindPicked('));
    check('changing or clearing Settings leaves staged link bindings and their drive measurements intact',
      /putString\(DOWNLOAD_TREE_PREFIX \+ DownloadTree\.key\(tree\), tree\)\.commit\(\)/.test(binding) &&
      /DownloadTree\.resolve\(row\["delivery_tree"\] as\? String, customUri\(context\)\)/.test(binding) &&
      !/DOWNLOAD_TREE_PREFIX|\.clear\(/.test(putDefault) &&
      /name\.startsWith\(DOWNLOAD_TREE_PREFIX\)[\s\S]*?"download:\$key"/.test(sm) &&
      /fun pickedSpaces\(root:[\s\S]*?targetBinding\(root, name, tree\)/.test(sm));
    check('link downloads already copy under a free name', /copyNewFileIntoTree\(/.test(dl) && /replaceExisting = false/.test(saf.slice(saf.indexOf('fun copyNewFileIntoTree('))));
  }

  console.log(failed ? `\n${failed} check(s) failed` : '\nAll play and storage checks passed');
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
