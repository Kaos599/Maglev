#!/usr/bin/env node
/**
 * Add-flow wording and folder contract.
 *
 * Maglev adds torrents AND plain links, so the generic entry screen must not call itself
 * "Add torrent", the field must not hint a magnet only, add-download must let the user pick the
 * folder (DownloadOptions.folder defaults to the active target in EngineHost.addDownload), and the
 * empty Transfers screen and clipboard chip must speak about links too.
 */
const fs = require('fs');
const path = require('path');
const read = (...p) => fs.readFileSync(path.join(__dirname, '..', ...p), 'utf8');
const { readRustModule } = require('./lib/rust-module');
const { addCopy } = require('../constants/addCopy.ts');
const { commonCopy } = require('../constants/commonCopy.ts');
const { settingsACopy } = require('../constants/settingsACopy.ts');
const { transfersCopy } = require('../constants/transfersCopy.ts');
const { formatGroupedNumber } = require('../utils/i18n/locale.ts');

let failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failed++;
}

const addTorrent = read('app', 'add-torrent.tsx');
const addDownload = read('app', 'add-download.tsx');
{
  const retry = addDownload.match(/label: addCopy\.tryAgain, onPress: (\(\) => void submit\(urlRef\.current, [^}]+?\))/)?.[1];
  const calls = [];
  const allowLanRef = { current: true };
  if (retry) {
    const press = require('node:vm').runInNewContext(retry, {
      urlRef: { current: 'http://192.168.1.50/file' }, allowLanRef, submit: (...args) => calls.push(args),
    });
    press();
    allowLanRef.current = false;
    press();
  }
  check('Try again preserves the current local approval without granting a new one',
    addCopy.tryAgain === 'Try again' && JSON.stringify(calls) === JSON.stringify([['http://192.168.1.50/file', true, true],
      ['http://192.168.1.50/file', false, true]]));
}
const empty = read('components', 'transfers', 'TeachingEmptyState.tsx');
const bar = read('components', 'transfers', 'useMessageBar.ts');
const copy = read('constants', 'copy.ts');
const fab = read('components', 'FloatingActionButton.tsx');

const inputStart = addTorrent.indexOf('// ---------- Input');
const inputBlock = inputStart >= 0 ? addTorrent.slice(inputStart) : addTorrent.slice(-2500);
check('entry screen is titled "Add a link"', /<Screen title=\{params\.multiple \? addMenu\.multipleTitle : addCopy\.addLink\}/.test(inputBlock) && addCopy.addLink === 'Add a link');
check('entry screen is not titled "Add torrent"', !/<Screen title=(?:"Add torrent"|\{addCopy\.torrent\})/.test(inputBlock));
check('input label is "Link" and the help names videos, pages, files and torrents', /label=\{addCopy\.link\}/.test(inputBlock) && addCopy.link === 'Link' && inputBlock.includes(': addCopy.torrentLinkHelp}') && addCopy.torrentLinkHelp === 'A video, web page, file, magnet or .torrent link' && !addTorrent.includes('info hash"'));
check('placeholder is not a magnet URI', !/placeholder="magnet:/.test(addTorrent) && /placeholder=\{addCopy\.pasteLink\}/.test(inputBlock) && addCopy.pasteLink === 'Paste a link');
check('Open .torrent file is kept', inputBlock.includes('label={addCopy.openTorrent}') && addCopy.openTorrent === 'Open .torrent file');
const resolveProgress = read('components', 'add', 'ResolveProgress.tsx');
check('torrent discovery singles and groups the address count',
  resolveProgress.includes('addCopy.tryingAddresses(activity.peersFound, { count: formatGroupedNumber(activity.peersFound) })') &&
  addCopy.tryingAddresses(1, { count: formatGroupedNumber(1) }) === 'Looking for people sharing it · trying 1 address' &&
  addCopy.tryingAddresses(1234, { count: formatGroupedNumber(1234) }) === 'Looking for people sharing it · trying 1,234 addresses');

const blocked = addDownload.split("if (phase === 'error' && errorView?.primary === 'blocked') {")[1]?.split('</Screen>')[0];
check('blocked link keeps Network settings available while checking or resolving a duplicate',
  /\(duplicate\.checking \|\| duplicate\.recovery \|\| duplicate\.hit\)[\s\S]*label=\{addCopy\.openSettings\}[\s\S]*router\.push\('\/settings\/network'\)/.test(blocked ?? '') && addCopy.openSettings === 'Open settings');

{
  const updatingReading = addDownload.split("if (phase === 'updating' || phase === 'reading') {")[1]?.split('</Screen>')[0] ?? '';
  const probing = addDownload.split("if (phase === 'probing') {")[1]?.split('</Screen>')[0] ?? '';
  const allowDevice = addDownload.split("if (phase === 'error' && errorView?.primary === 'allowDevice') {")[1]?.split('</Screen>')[0] ?? '';
  const centeredScrollRule = addDownload.match(/centeredScroll:\s*\{[^}]+\}/)?.[0] ?? '';
  check('updating/reading, probing, and allowDevice branches scroll with flexGrow centering and no fixed flex: 1 wrapper',
    /<Screen\b[^>]*\bscroll\b[^>]*contentStyle=\{styles\.centeredScroll\}/.test(updatingReading) &&
    !/styles\.centered\b/.test(updatingReading) &&
    /<Screen\b[^>]*\bscroll\b[^>]*contentStyle=\{styles\.centeredScroll\}/.test(probing) &&
    !/styles\.centered\b/.test(probing) &&
    /<Screen\b[^>]*\bscroll\b[^>]*contentStyle=\{styles\.centeredScroll\}/.test(allowDevice) &&
    /\bflexGrow:\s*1\b/.test(centeredScrollRule) &&
    !/\bflex:\s*1\b/.test(centeredScrollRule) &&
    /alignItems:\s*'center'/.test(centeredScrollRule) &&
    /justifyContent:\s*'center'/.test(centeredScrollRule));
}
check('blocked link pushes the typed Network route so Back returns to Add a link',
  blocked?.includes("label: addCopy.openSettings, onPress: () => router.push('/settings/network')")
  && read('app', 'settings', 'network.tsx').includes('<SettingsPage title={settingsACopy.network.network}>')
  && settingsACopy.network.network === 'Network'
  && read('components', 'settings', 'SettingsParts.tsx').includes('onBack={() => router.back()}'));

check('Add anyway submits the original blocked link without reusing a stale probe name',
  blocked?.includes('label: addCopy.addAnyway, onPress: () => void start(true)') && addCopy.addAnyway === 'Add anyway'
  && addDownload.includes('const renamed = !fromError && probe')
  && addDownload.includes('await startDownload(urlRef.current, {'));

const saveToCard = read('components', 'add', 'SaveToCard.tsx');
const useSaveTo = read('components', 'add', 'useSaveTo.ts');
check('add-download has a Save to card', /<SaveToCard/.test(addDownload) && /title: 'Save to'/.test(read('constants', 'copy.ts')));
check('add-download can pick a folder from the phone', /maglevEngine\.pickFolder\(\)/.test(useSaveTo) && /Choose from phone/.test(read('constants', 'copy.ts')));
check('the Save to card keeps 44px chips and rows', /<Chip/.test(saveToCard) && /<ListRow/.test(saveToCard) && !/numberOfLines/.test(saveToCard));

check('empty state copy mentions links and torrents', /No downloads yet/.test(copy) && /link/i.test(copy.match(/none:\s*\{[^}]*\}/)[0]) && /torrent/i.test(copy.match(/none:\s*\{[^}]*\}/)[0]));  // 0.15: new title
// 0.15: Search and Browser are now always-shown tiles (required props), not optional quiet buttons.
check('empty state offers Search and Browser tiles', /onSearch:/.test(empty) && /onBrowse:/.test(empty) && empty.includes('title={transfersCopy.empty.search}') && empty.includes('title={transfersCopy.empty.browser}') && transfersCopy.empty.search === 'Search' && transfersCopy.empty.browser === 'Browser');
check('empty state tiles are wired to Search and Browser', /onPress=\{onSearch\}/.test(empty) && /onPress=\{onBrowse\}/.test(empty));
check('clipboard copy works for any link', /Add the link you copied/.test(copy) && !/Magnet link in clipboard/.test(copy));
check('the message bar offers the copied link by its name or host', /clipboardLabel\((p\.)?clip\)/.test(bar) && /new URL|host/i.test(read('constants', 'clipboardCopy.ts')));
check('FAB label mentions link and torrent', fab.includes('accessibilityLabel = commonCopy.actions.addLinkOrTorrent') &&
  fab.includes('accessibilityLabel={accessibilityLabel}') && commonCopy.actions.addLinkOrTorrent === 'Add a link or torrent');

// Add multiple links: the + menu row, the paste box and the review list.
const indexTabs = read('app', '(tabs)', 'index.tsx');
const links = read('app', 'add-links.tsx');
check('+ menu has Add multiple links and opens the paste box', /multipleTitle: 'Add multiple links'/.test(copy) && /onAddMultiple=\{\(\) => router\.push\(\{ pathname: '\/add-torrent', params: \{ multiple: '1' \} \}\)\}/.test(indexTabs));
check('paste box counts links, offers Review and Import a .txt file', /Import a \.txt file/.test(copy) && /linkBatchCopy\.review\(found\.length\)/.test(addTorrent) && /type: \['text\/plain'\]/.test(addTorrent) && /MAX_TEXT_BYTES/.test(addTorrent));
check('review list is a screen and routes engine-first', /name="add-links"/.test(read('app', '_layout.tsx')) && /AddLinksScreen/.test(links));
check('every addable kind can be ticked and the options sheet is there', !/ADDABLE/.test(links) && /linkQueueStart/.test(links) && /router\.dismissTo\('\/'\)/.test(links) && !/linkQueueUndo/.test(links) && /useSaveTo\(\{ batch: true/.test(links) && /mobileDataCountLine/.test(links));
check('the review list reads a shared list by id', /linkShareTake/.test(links) && /MAX_TEXT_BYTES/.test(links));
check('a second share while the review list is open replaces the list, not ignored', /if \(taken\.current === token\) return/.test(links) && !/if \(taken\.current\) return/.test(links) && /if \(taken\.current !== token\) return;/.test(links) && /\[params\.batch, params\.file\]\)/.test(links));
const queueKt = read('modules', 'maglev-engine', 'android', 'src', 'main', 'java', 'com', 'maglev', 'engine', 'videosites', 'PlaylistQueue.kt');
check('batch: an entry cut off at adding waits for Wi-Fi like a waiting one', /NETWORK_WAITS = setOf\("waiting", "adding"\)/.test(queueKt) && /optString\("result"\) in NETWORK_WAITS && BatchRules\.needsNetwork/.test(queueKt));
const hostKt = read('modules', 'maglev-engine', 'android', 'src', 'main', 'java', 'com', 'maglev', 'engine', 'EngineHost.kt');
check('batch: every .torrent source (http, https, content, file) is read once and that copy is hashed and added', /fun fetchTorrentOnce\(source: String\): Pair<String, Map<String, Any\?>\?> = localizeSource\(source\)/.test(hostKt) && /if \(!TorrentFetcher\.isWeb\(source\)\) return source to null/.test(hostKt) && /fun isWeb\(source: String\)[^\n]*http:\/\//.test(read('modules', 'maglev-engine', 'android', 'src', 'main', 'java', 'com', 'maglev', 'engine', 'util', 'TorrentFetcher.kt')) && /local != url && EngineHost\.isTempCopy\(url\)/.test(queueKt));
check('batch: a fetched .torrent link goes through the saved SOCKS5 proxy, and an unreadable proxy fails the fetch', /TorrentFetcher\.socksFrom\(config\["proxy_url"\] as\? String\)/.test(hostKt) && /savedConfig\(\) \?: return source to Json\.failure/.test(hostKt) && /if \(badProxy != null\) return source to badProxy/.test(hostKt) && /OwnNetwork\.open\(url, socks\?\.proxy, TIMEOUT_MS\)/.test(read('modules', 'maglev-engine', 'android', 'src', 'main', 'java', 'com', 'maglev', 'engine', 'util', 'TorrentFetcher.kt')));
check('batch: a magnet with percent-encoded colons still yields its hash', /xt=urn\(\?::\|%3A\)btih\(\?::\|%3A\)/.test(read('modules', 'maglev-engine', 'android', 'src', 'main', 'java', 'com', 'maglev', 'engine', 'share', 'ShareClassify.kt')));
check('batch: a file link is never matched against the shortened saved link', !/url_display/.test(queueKt.slice(queueKt.indexOf('private fun claimLink'), queueKt.indexOf('private fun adoptByMark'))));
check('batch: Undo deletes a torrent\'s files only when none was on disk before the add', /deleteTorrent\(target, withFiles, instance\)/.test(queueKt) && /torrentFilesOurs\(row: Map<String, Any\?>\?\): Boolean = row\?\.get\("files_were_there"\) == false/.test(queueKt) && /m\.files_were_there = Some\(were_there\)/.test(readRustModule('native/maglev-core/src/engine.rs')));
check('batch: Undo keeps a video file the engine only reused (kept, not fetched)', /removeDownload\(target, withFiles, instance\)/.test(queueKt) && /downloadFilesOurs\(row: Map<String, Any\?>\?\): Boolean = row\?\.get\("kept_existing"\) != true/.test(queueKt) && /r\.kept_existing = true;/.test(readRustModule('native/maglev-core/src/http_dl/driver/existing_run.rs')) && /"kept_existing": r\.kept_existing/.test(readRustModule('native/maglev-core/src/http_dl/driver/actions.rs')));
check('batches and failed videos are rows in the list, not boxes above it', /ListHeaderComponent=\{listHeader\}/.test(read('app', '(tabs)', 'index.tsx')) && /<WorkRows rows=/.test(read('app', '(tabs)', 'index.tsx')));
check('a finished batch row offers Remove only after Undo expires and both cleanup and retry settle', /if \(!canUndo && !q\.cleanupPending && !q\.undoRetryable\) buttons\.push\(\{ label: workRowCopy\.remove/.test(read('components', 'transfers', 'WorkRows.tsx')));
check('batch results: a link that is no file and no video says so', /code === 'NOT_A_FILE_NO_VIDEO'\) return BC\.notAFile/.test(read('app', 'choose-videos.tsx')) && /"NOT_A_FILE_NO_VIDEO"/.test(queueKt));
check('review rows are at least 64 tall and never use a side stripe', /minHeight: 64/.test(links) && !/borderLeft|borderRight|borderStart/.test(links));

async function finder() {
  const { extractLinks, linkKeys, matchTransfers, MAX_LINKS } = await import('../utils/linkBatch.ts');
  const { putLinkBatch, takeLinkBatch } = await import('../utils/linkBatchHandoff.ts');
  const assert = require('assert');
  // One fixture for both parsers: LinkFinderTest.kt reads the same file.
  const vectors = JSON.parse(read('utils', 'linkBatch.fixture.json'));
  for (const v of vectors) {
    let ok = true;
    try { assert.deepStrictEqual(linkKeys(v.text), v.keys); } catch { ok = false; }
    check(`finder: ${v.label}`, ok, JSON.stringify(linkKeys(v.text)));
  }
  check('Kotlin finder test reads the shared fixture', /linkBatch\.fixture\.json/.test(read('modules', 'maglev-engine', 'android', 'src', 'test', 'java', 'com', 'maglev', 'engine', 'share', 'LinkFinderTest.kt')));
  const kinds = (t) => extractLinks(t).map((l) => l.kind).join(',');
  check('kinds', kinds('https://www.youtube.com/watch?v=x https://192.168.1.2/a.mkv https://e.com/a.torrent https://e.com/s.m3u8 https://e.com/f.zip https://e.com/r https://www.youtube.com/playlist?list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs ftp://x/y') === 'video,own_network,torrent_file,stream,file,link,playlist,unsupported', kinds('https://www.youtube.com/watch?v=x https://192.168.1.2/a.mkv https://e.com/a.torrent https://e.com/s.m3u8 https://e.com/f.zip https://e.com/r https://www.youtube.com/playlist?list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs ftp://x/y'));
  check('local names are listed but not ticked', kinds('http://nas/a.zip https://my.lan/b http://host.home.arpa/x http://pc.localdomain/y') === 'own_network,own_network,own_network,own_network');
  check('a trailing dot, shared and multicast addresses are local too', kinds('http://nas./a.zip http://box.local./b.zip http://100.64.1.2/c.zip http://239.1.1.1/d.zip https://example.com./e.zip') === 'own_network,own_network,own_network,own_network,file', kinds('http://nas./a.zip http://box.local./b.zip http://100.64.1.2/c.zip http://239.1.1.1/d.zip https://example.com./e.zip'));
  const v6 = 'http://[::ffff:192.168.1.1]/a.zip http://[::0001]/b.zip http://[64:ff9b::a00:1]/c.zip http://[fe80::1%25wlan0]/d.zip http://192.168.1/e.zip http://3232235777/f.zip http://0x7f.1/g.zip http://%31%39%32.168.1.1/h.zip http://[::ffff:8.8.8.8]/i.zip http://[2606:4700::1111]/j.zip http://8.8.8.8/k.zip';
  check('every spelling of a local address the URL reader accepts is local', kinds(v6) === 'own_network,own_network,own_network,own_network,own_network,own_network,own_network,own_network,file,file,file', kinds(v6));
  const punctuated = extractLinks('https://x.test/File_(1).zip).], https://x.test/Page_(demo))! https://x.test/end}');
  check('trailing punctuation and extra closers leave balanced names intact',
    punctuated.map(x => x.url).join(' ') === 'https://x.test/File_(1).zip https://x.test/Page_(demo) https://x.test/end');
  const parens = `https://example.com/a${')'.repeat(200000)}`;
  const tp = Date.now();
  check('a link followed by 200,000 closing brackets is trimmed quickly', linkKeys(parens)[0] === 'example.com/a' && Date.now() - tp < 500);
  check('a service picked on the paste screen goes with the list', /const via = pickedRef\.current \|\| effChoice !== 'maglev' \? effChoice : undefined/.test(addTorrent) && /params\.via/.test(links));
  check('the review never shows a raw info hash and holds magnets back when a service is saved', !/slice\(0, 12\)/.test(links) && /serviceOn && magnet/.test(links) && /TORRENT_KINDS[^\n]*'torrent_file'/.test(links) && /extractLinks\(clip\)\.length >= 2/.test(addTorrent));
  const two = extractLinks('https://a.example/x\nhttps://a.example/x?utm_source=q');
  // A signed link's path is often a number: the row takes the kind and the name from what the link says it answers with.
  const signed = extractLinks('https://x.test/get/1?rscd=attachment; filename=My App.apk&sig=a%2Bb https://x.test/get/2?rscd=attachment; filename=a.torrent');
  check('a signed link shows its file name, and its address is kept', signed.length === 2 && signed[0].kind === 'file' && signed[0].name === 'My App.apk' && signed[0].url === 'https://x.test/get/1?rscd=attachment;%20filename=My%20App.apk&sig=a%2Bb' && signed[1].kind === 'torrent_file' && signed[1].name === 'a', JSON.stringify(signed));
  const wordy = 'https://x.test/get?d=attachment; filename=a b c d\n'.repeat(40000);
  const repeated = extractLinks(['https://a.test/a https://b.test/b', 'https://a.test/a https://b.test/b', 'https://a.test/a', 'https://a.test/a'].join('\r\n'));
  check('repeated lines preserve order and count every occurrence', repeated.length === 2 && repeated[0].times === 4 && repeated[1].times === 2);
  const tw = Date.now();
  const wordyLinks = extractLinks(wordy);
  check('2 MB of links with spaces is read in under two seconds', wordyLinks.length === 1 && wordyLinks[0].times === 40000 && Date.now() - tw < 2000, String(Date.now() - tw));
  check('a repeated link shows once with a count', two.length === 1 && two[0].times === 2);
  check('a bare hash starts unticked, a magnet ticked', extractLinks('0123456789abcdef0123456789abcdef01234567')[0].ticked === false && extractLinks('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567')[0].ticked === true);
  const f = extractLinks('magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567\nhttps://example.com/a.zip\nhttps://example.com/b.zip');
  const have = matchTransfers(f, ['0123456789ABCDEF0123456789abcdef01234567'], [{ urlDisplay: 'https://example.com/a.zip' }]);
  check('Already in Transfers matches a torrent id, never a shortened display link', have.size === 1 && have.has(f[0].key) && !have.has(f[1].key));
  const fin = extractLinks('https://example.com/10Mb.dat\nhttps://example.com/other.dat');
  const finHave = matchTransfers(fin, [], [{ state: 'finished', urlDisplay: 'https://example.com/10Mb.dat' }]);
  check('a finished download marks its link Already in Transfers', finHave.size === 1 && finHave.has(fin[0].key));
  check('an unfinished download of the same link is not marked by the finished rule', matchTransfers(fin, [], [{ state: 'downloading', urlDisplay: 'https://example.com/10Mb.dat' }]).size === 0);
  const v = extractLinks('https://youtu.be/dQw4w9WgXcQ\nhttps://www.youtube.com/watch?v=other');
  const vHave = matchTransfers(v, [], [{ pageUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', urlDisplay: 'x' }]);
  check('a video page matches a saved page link', vHave.size === 1 && vHave.has(v[0].key));
  const big = Array.from({ length: 534 }, (_, i) => `https://example.com/f${i}.zip`).join('\n');
  let displays = 0;
  const finished = Array.from({ length: 500 }, (_, i) => ({
    state: 'finished', get urlDisplay() { displays++; return `https://example.com/f${i}.zip`; },
  }));
  const matches = matchTransfers(extractLinks(big), [], finished);
  check('each saved display URL is indexed once for the entire batch', matches.size === 500 && displays === 500);
  const queryFiles = extractLinks('https://example.com/a.zip?id=1\nhttps://example.com/a.zip\nhttps://example.com/b.zip');
  const { findFinishedDownload } = await import('../utils/alreadyDownloaded.ts');
  const mixed = [
    { state: 'finished', urlDisplay: 'https://example.com/a.zip' },
    { state: 'finished', pageUrl: 'https://example.com/other', urlDisplay: 'https://example.com/b.zip' },
  ];
  const indexed = matchTransfers(queryFiles, [], mixed);
  check('batch matches the single-link rule for signed files and page-backed downloads',
    queryFiles.length === 3 && queryFiles.every(f => indexed.has(f.key) === !!findFinishedDownload(f.url, mixed)));
  const t0 = Date.now();
  check('534 links are found in well under a second', extractLinks(big).length === 534 && Date.now() - t0 < 500 && MAX_LINKS === 500);
  const { buildQueueEntries, isSafeShareId } = await import('../utils/linkBatch.ts');
  const entries = buildQueueEntries(extractLinks('0123456789abcdef0123456789abcdef01234567\nhttps://e.com/a.torrent\nmagnet:?xt=urn:btih:89abcdef0123456789abcdef0123456789abcdef\nhttps://www.youtube.com/watch?v=x\nhttps://e.com/s.m3u8\nhttps://e.com/f.zip\nhttps://e.com/r\nhttps://www.youtube.com/playlist?list=PL590L5WQmH8fJ54F369BLDSqIwcs-TCfs\nftp://x/y'));
  check('entries: a hash goes as a magnet, a .torrent link as a torrent', entries[0].kind === 'torrent' && entries[0].url === 'magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567' && entries[1].kind === 'torrent' && entries[1].url === 'https://e.com/a.torrent');
  // A private search result's file link keeps its restriction and hash after the "#". They must reach the add from this list too.
  const { privateFileSource } = await import('../utils/search/magnet.ts');
  const privateHash = '89abcdef0123456789abcdef0123456789abcdef';
  const marked = privateFileSource('https://indexer.example/download?id=7', privateHash);
  const markedVideo = privateFileSource('https://www.youtube.com/watch?v=x', privateHash);
  const pasted = extractLinks(`https://e.com/f.zip\nhttps://indexer.example/download?id=7\n${marked}\n${markedVideo}`);
  check('a private file link in a list is a torrent, whatever its address looks like', pasted.map((l) => l.kind).join(',') === 'file,torrent_file,torrent_file', JSON.stringify(pasted));
  check('a private file link keeps its restriction, also when the same address is listed without it', JSON.stringify(buildQueueEntries(pasted).slice(1)) === JSON.stringify([{ kind: 'torrent', url: marked }, { kind: 'torrent', url: markedVideo }]), JSON.stringify(buildQueueEntries(pasted)));
  const trackerOnly = /TRACKER_ONLY = Regex\("(.+)", RegexOption\.IGNORE_CASE\)/.exec(queueKt);
  const trackerOnlyRe = trackerOnly ? new RegExp(trackerOnly[1].replace(/\\\\/g, '\\'), 'i') : /$^/;
  check('batch: the queue reads the hash out of a private file link and out of nothing else', trackerOnlyRe.exec(marked)?.[1] === privateHash && !trackerOnlyRe.test('https://e.com/a.torrent') && !trackerOnlyRe.test(marked.slice(0, -1)) && !trackerOnlyRe.test(marked.replace('=1&', '=0&')));
  check('batch: a private file link is added tracker-only, and only the file its hash names', /opts\["trackerOnlyHash"\] = it/.test(queueKt) && /addTorrentEntry\([^\n]*trackerOnlyHash = wanted\)/.test(queueKt) && /wanted != null && fetched != wanted/.test(queueKt));
  check('entries: the other kinds go as they are and unaddable kinds are left out', entries.map((e) => e.kind).join(',') === 'torrent,torrent,torrent,video,stream,file,link');
  const many = Array.from({ length: 534 }, (_, i) => ({ url: `https://example.com/f${i}.zip`, key: `k${i}`, kind: 'file' }));
  const named = buildQueueEntries([{ url: 'https://e.com/f.zip', key: 'k', kind: 'file' }, { url: 'https://e.com/g.zip', key: 'g', kind: 'file' }], (l) => (l.key === 'k' ? '  f.zip ' : ''));
  check('entries: each carries the name the row shows, trimmed, and none when the name is empty', named[0].title === 'f.zip' && !('title' in named[1]) && buildQueueEntries([{ url: 'https://e.com/f.zip', key: 'k', kind: 'file' }], () => 'x'.repeat(500))[0].title.length === 200);
  check('entries: never more than 500', buildQueueEntries(many).length === 500);
  check('a share id may only hold letters, digits, - and _', isSafeShareId('ab_C-9') && !isSafeShareId('../x') && !isSafeShareId('a b') && !isSafeShareId('') && !isSafeShareId('a'.repeat(65)));

  const { batchUndoWindowMs, setRecommendedUndoTimeout, BATCH_UNDO_BASE_MS } = await import('../utils/undoWindow.ts');
  check('the batch Undo window is at least 8 s and follows a longer accessibility timeout', batchUndoWindowMs() >= 8000 && BATCH_UNDO_BASE_MS >= 8000 && (setRecommendedUndoTimeout(20000), batchUndoWindowMs() === 20000) && (setRecommendedUndoTimeout(null), batchUndoWindowMs() === 8000));

  // scripts/test-link-text.js runs the route itself, with good and bad ids.
  const intent = read('app', '+native-intent.tsx');
  check('native intent maps maglev://add-links?file=<id> to the review list, safe ids only', /return isSafeShareId\(id\) \? `\/add-links\?file=\$\{id\}` : '\/';/.test(intent) && isSafeShareId('ab12_-X') && !isSafeShareId('..%2Fx') && !isSafeShareId('a/b') && !isSafeShareId(''));

  const { MaglevMockEngine } = await import('../modules/maglev-engine/src/MaglevMockEngine.ts');
  const eng = new MaglevMockEngine();
  const started = await eng.linkQueueStart({ title: 'Links', paused: false, quality: 'best', entries: [{ kind: 'file', url: 'https://example.com/a.zip' }, { kind: 'video', url: 'https://www.youtube.com/watch?v=x' }] });
  const listed = started.ok ? (await eng.videoWorkList()).queues.find((q) => q.id === started.id) : null;
  check('mock batch adds files, counts them and lists as a batch', started.ok && listed && listed.batch === true && listed.counts.added === 1 && listed.counts.failed === 1 && listed.entries.length === 0 && eng.downloads.snapshots().length === 1 && eng.downloads.snapshots()[0].origin === `${started.id}:e0`);
  const got = started.ok ? await eng.linkQueueGet(started.id) : null;
  check('linkQueueGet returns the entries with their kinds', got && got.ok && got.queue.entries.length === 2 && got.queue.entries[0].kind === 'file' && got.queue.entries[0].result === 'added');
  const undone = started.ok ? await eng.linkQueueUndo(started.id) : null;
  const again = started.ok ? await eng.linkQueueUndo(started.id) : null;
  const after = started.ok ? await eng.linkQueueGet(started.id) : null;
  check('mock Undo removes what the batch added, twice is fine', undone.ok && again.ok && eng.downloads.snapshots().length === 0 && after.queue.state === 'undone' && after.queue.entries[0].result === 'removed');

  const magnet = 'magnet:?xt=urn:btih:abcdef0123456789abcdef0123456789abcdef01&dn=Batch';
  const torrentBatch = await eng.linkQueueStart({ title: 'Torrent', paused: true, quality: 'best', entries: [{ kind: 'torrent', url: magnet }] });
  const original = (await eng.listTorrents()).torrents.find((row) => row.name === 'Batch');
  const removedOriginal = original && (await eng.delete(original.id, false, original.transferInstance)).ok;
  const readded = await eng.addTorrent(magnet, { paused: true });
  const replacement = (await eng.listTorrents()).torrents.find((row) => row.id === original?.id);
  if (torrentBatch.ok) await eng.linkQueueUndo(torrentBatch.id);
  const afterStale = torrentBatch.ok ? await eng.linkQueueGet(torrentBatch.id) : null;
  check('mock Undo keeps a same-ID replacement and marks the original entry unconfirmed',
    removedOriginal && readded.ok && replacement?.transferInstance !== original?.transferInstance &&
    (await eng.listTorrents()).torrents.some((row) => row.transferInstance === replacement?.transferInstance) &&
    afterStale?.queue.state === 'undoIncomplete' && afterStale.queue.entries[0].undoUnconfirmed === true);

  const id = putLinkBatch(f);
  check('the handoff is one-time', takeLinkBatch(id) === f && takeLinkBatch(id) === null);
}

// Link recognised: the line under the Add a link field, from the link alone.
async function recognised() {
  const { recognisedLink, shareLinkKind, isCloudShareLink } = await import('../utils/linkRecognised.ts');
  // The engine decides which links are share links (share_link.rs); the field's copy follows the same list it is tested on.
  const rows = fs.readFileSync('native/maglev-core/src/http_dl/fixtures/share/recognise.txt', 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\s+/));
  const wrong = rows.filter(([kind, u]) => (shareLinkKind(u) ?? 'none') !== kind || isCloudShareLink(u) !== (kind !== 'none'));
  check(`recognised: share links are the engine's, row for row (${wrong.map((r) => r[1]).join(', ') || 'all match'})`, rows.length > 40 && wrong.length === 0);
  check('recognised: share links name their site', recognisedLink('https://drive.google.com/file/d/1cKSdgtWrPgvEsBGmjWALOH33taGyVXKb/view') === 'Google Drive file' && recognisedLink('https://www.mediafire.com/folder/abc123def4567/Fonts') === 'MediaFire folder' && recognisedLink('https://docs.google.com/spreadsheets/d/1h6wQX7ATSJDOSWFEjHPmv_nukJzZD_zZ30Jvy6XNiTE/edit') === 'Google Sheets file' && recognisedLink('https://m.mediafire.com/file/k4makp2pk726bmb/a.zip/file') === 'Link to mediafire.com');
  check('recognised: a YouTube watch link', recognisedLink('https://www.youtube.com/watch?v=abc123') === 'YouTube video');
  check('recognised: an Instagram post', recognisedLink('https://www.instagram.com/p/C1a2b3c4d5/') === 'Instagram post');
  check('recognised: a JioSaavn song', recognisedLink('https://www.jiosaavn.com/song/kesariya/ABC123') === 'JioSaavn song');
  check('recognised: JioSaavn names an artist, a featured page and an album, and only a song page is a song', recognisedLink('https://www.jiosaavn.com/artist/krsna-songs/rYLBEve2z3U_') === 'JioSaavn artist' && recognisedLink('https://www.jiosaavn.com/featured/taaza-tunes/Me5RridRfDk_') === 'JioSaavn playlist' && recognisedLink('https://www.jiosaavn.com/album/96/buIOjYZDrNA_') === 'JioSaavn album or playlist' && recognisedLink('https://www.jiosaavn.com/album/96') === 'Link to jiosaavn.com');
  check('recognised: any other site names its host', recognisedLink('https://releases.ubuntu.com/24.04/a.iso') === 'Link to releases.ubuntu.com');
  const linksScreen = read('app/add-links.tsx');
  check('pasted links: with large text on a narrow phone the counts and filters scroll with the list', /ListHeaderComponent=\{narrow \? summary : undefined\}/.test(linksScreen) && /\{narrow \? null : summary\}/.test(linksScreen));
  check('pasted links: the options line wraps there instead of cutting the folder and quality off', /styles\.optionsText\} numberOfLines=\{narrow \? undefined : 1\}/.test(linksScreen));
  check('recognised: a link without a scheme still counts', recognisedLink('youtu.be/dQw4w9WgXcQ') === 'YouTube video');
  check('recognised: a channel page is just a link to the site', recognisedLink('https://www.youtube.com/@someone') === 'Link to youtube.com');
  check('recognised: empty, text and magnets say nothing', recognisedLink('') === null && recognisedLink('hello world') === null && recognisedLink('magnet:?xt=urn:btih:abc') === null && recognisedLink('foo') === null);
  check('recognised: Add a link shows it as the field help', /help=\{recognised \? recognisedCopy\.line\(recognised\) : undefined\}/.test(fs.readFileSync('app/add-download.tsx', 'utf8')));
  check('recognised: Type a link (add-torrent) shows it too, with the kinds list when nothing is recognised', /help=\{params\.multiple \? addCopy\.multipleLinksHelp : recognised \? recognisedCopy\.line\(recognised\) : addCopy\.torrentLinkHelp\}/.test(addTorrent) && addCopy.multipleLinksHelp === 'One link on each line, or a block of text with links in it');
  const addLink = read('app/add-download.tsx');
  const toPhotos = addLink.slice(addLink.indexOf('if (info && info.photos.length > 0) {'), addLink.indexOf('if (info && info.options.length > 0) {'));
  check('Back from a photo post finds the link field, not a read that ended', /setPhase\('input'\);[\s\S]*router\.push\(/.test(toPhotos));
  check('Back during the button settle is not followed by a jump to Transfers', /await settleMorph\(\);\s*(?:\/\/[^\n]*\n\s*)?if \(leftRef\.current(?: \|\| mine !== token\.current)?\) return;/.test(read('app/add-download.tsx')) && /await settleMorph\(\);\s*if \(leftRef\.current\) return;/.test(read('app/download-options.tsx')));
}

// Run the screen's resolve and add handlers with controlled native answers.
async function repairFlow() {
  const { quickShareCopy, notices } = await import('../constants/copy.ts');
  const { addErrorNotice, addErrorSnackbar } = await import('../utils/addErrorNotice.ts');
  const { privateFileHash } = await import('../utils/search/magnet.ts');
  const preview = addTorrent.slice(addTorrent.indexOf('const adding = phase'), addTorrent.indexOf('const boxState ='));
  check('repair offers the same engine restart action as a new add',
    preview.includes('startEngineAndRetry()') && preview.includes('{addFailureBanner}'));
  check('the Restore button passes the preview hash explicitly',
    preview.includes('doAdd(true, false, meta.infoHash)'));
  const renderSource = preview.slice(preview.indexOf('    if (meta.canRepair) {'));
  const { transpileModule, JsxEmit } = require('typescript');
  const { outputText } = transpileModule('function render() {\n' + renderSource + '\n}', { compilerOptions: { jsx: JsxEmit.React } });
  for (const repickQueue of [false, true]) {
    const calls = [];
    const close = () => calls.push('close');
    const render = new Function('React', 'Screen', 'EmptyBlock', 'Button', 'meta', 'quickShareCopy', 'addCopy', 'close', 'styles',
      'riskyBanner', 'addFailureBanner', 'adding', 'doAdd', 'repickQueue', outputText + '\nreturn render();');
    const screen = render({ createElement: (type, props, ...children) => ({ type, props, children }) },
      'Screen', 'EmptyBlock', 'Button', { name: 'Saved', infoHash: 'match', canRepair: true },
      quickShareCopy, addCopy, close, {},
      null, null, false, (...args) => calls.push(args), repickQueue);
    const detail = screen.children.find(node => node?.type === 'EmptyBlock').props.body;
    const action = screen.children.find(node => node?.type === 'Button').props;
    check('rendering repair does not submit an add', calls.length === 0);
    check(repickQueue ? 'queue repick discloses that Restore may resume and does not queue a new torrent' : 'direct Restore keeps its existing action',
      repickQueue ? /may resume/i.test(detail) && /won.t add.*queue/i.test(detail) && /allow resume/i.test(action.label) :
        action.label === quickShareCopy.repair && detail === 'Your folder and file choices stay the same.');
    action.onPress();
    check('only the explicit repair action submits the preview hash', JSON.stringify(calls) === '[[true,false,"match"]]');
  }
  const { stripTypeScriptTypes } = require('node:module');
  const handlers = addTorrent.slice(addTorrent.indexOf('  const resolve = useCallback('), addTorrent.indexOf('  const runDebrid ='))
    + addTorrent.slice(addTorrent.indexOf('  const doAdd = async'), addTorrent.indexOf('  const startNow = async'));
  const closeHandler = addTorrent.slice(addTorrent.indexOf('  const leave = useCallback('), addTorrent.indexOf('  const finishAdded ='));
  const restartHandler = addTorrent.slice(addTorrent.indexOf('  const startEngineAndRetry ='), addTorrent.indexOf('  // `queued` adds'));
  const code = stripTypeScriptTypes(closeHandler + restartHandler + handlers);
  const noop = () => {};
  for (const mode of ['splitDns', 'duplicate', 'repair', 'queuedRepair', 'fresh', 'backBeforeRestore', 'systemBackBeforeRestore', 'restartAfterBack', 'restartWhileOpen', 'backBeforeRestart']) {
    const events = [];
    const stopped = mode === 'restartAfterBack' || mode === 'restartWhileOpen' || mode === 'backBeforeRestart';
    const repaired = mode !== 'duplicate' && mode !== 'fresh';
    let finishRestart;
    const restarting = new Promise(resolve => { finishRestart = resolve; });
    const meta = mode === 'splitDns' ? { ok: false, code: 'LAN_ADDRESS' } : { ok: true, infoHash: 'match', files: [{ index: 0 }], canRepair: repaired };
    let focused = true;
    const leftRef = { current: false };
    const inputs = {
      useCallback: f => f, useEffect: f => f(), invalidateStart: noop, startAttempt: { current: 0 },
      ownsAddRoute: () => focused && !leftRef.current, token: { current: 0 }, sourceRef: {}, setMessage: message => { if (message) events.push(message); }, setAddStopped: noop,
      navigation: { isFocused: () => focused }, inFront: () => focused, goAway: go => { if (focused) go(); }, addErrorNotice, addErrorSnackbar,
      failAdd: () => 'stopped', restartEngine: () => { events.push('restart'); return restarting; },
      setFileUnreadable: noop, setAddError: noop, setQueuedAdd: noop, setPhase: phase => events.push(phase),
      takePrefetchedMetadata: () => null, waitForPrefetchCancellation: () => null, privateFileHash, RESOLVE_TIMEOUT_MS: 10, maglevEngine: { resolveMetadata: async () => meta },
      inTransfers: (infoHash) => mode !== 'fresh' && infoHash === 'match', showDuplicate: () => events.push('duplicate'),
      latestAdd: { current: { doAdd: (_, __, hash) => events.push(hash) } }, setMeta: noop, setSelected: noop, setFirsts: noop, resetBrowser: noop, lastAdd: {}, selected: new Set([0]),
      firsts: new Set(), meta, saveOptions: () => ({}), shareStats: () => ({}), save: { remember: () => events.push('remember') },
      addTorrent: async (_, options) => {
        events.push('submitted');
        if (repaired) check(mode + ' binds only the preview hash', JSON.stringify(options) === '{"repairInfoHash":"match"}');
        if (stopped && events.filter(e => e === 'submitted').length === 1) return { ok: false, code: 'ENGINE_UNAVAILABLE' };
        return { ok: true, id: 'match', repaired };
      }, videoFiles: [0], subs: { show: true, on: true },
      buildAsk: noop, askSubtitles: () => events.push('subtitles'), settleMorph: noop, leftRef,
      haptic: noop, finishAdded: () => events.push('detail'), queuedNotice: () => ({ message: 'queued' }),
      notices: { ...notices, addTorrent: { repaired: 'repaired' } }, showNotice: n => events.push(n.message),
      router: { replace: noop, canGoBack: () => true, back: () => events.push('back') },
    };
    const screen = new Function(...Object.keys(inputs), code + '\nreturn { resolve, doAdd, close, startEngineAndRetry };')(...Object.values(inputs));
    if (mode === 'splitDns') {
      await screen.resolve('https://nas.example.org/file.torrent');
      const { notice } = addErrorNotice(meta);
      check('local torrent names keep the link editable and explain trusted local addresses',
        events.includes('invalid') && events.some(line => /IP.*\.local/.test(line))
        && /IP.*\.local/.test(addErrorSnackbar(notice)[0].message));
      continue;
    }
    await screen.resolve('/cache/match.torrent');
    if (mode === 'duplicate') {
      check('an ordinary duplicate opens the existing row', events.includes('duplicate'));
      continue;
    }
    check(mode + ' reaches confirmation', events.includes('preview') && !events.includes('duplicate'));
    if (mode === 'backBeforeRestore' || mode === 'systemBackBeforeRestore') {
      if (mode === 'backBeforeRestore') screen.close();
      else focused = false;
      await screen.doAdd(true, false, 'match');
      check(mode + ' invalidates the retained Restore callback before unmount', !events.includes('submitted'));
      continue;
    }
    if (stopped) {
      inputs.latestAdd.current.doAdd = screen.doAdd;
      await screen.doAdd(true, false, 'match');
      if (mode === 'backBeforeRestart') screen.close();
      const pending = screen.startEngineAndRetry();
      if (mode === 'restartAfterBack') screen.close();
      finishRestart(true);
      await pending;
      await Promise.resolve();
      const submitted = events.filter(e => e === 'submitted').length;
      check(mode + ' keeps repair restart consent scoped to the open screen',
        submitted === (mode === 'restartWhileOpen' ? 2 : 1) &&
        events.filter(e => e === 'restart').length === (mode === 'backBeforeRestart' ? 0 : 1));
      continue;
    }
    if (repaired) {
      await screen.doAdd(false, mode === 'queuedRepair');
      await screen.doAdd(true, true, meta.infoHash);
      await screen.doAdd(true, false, 'stale');
      check(mode + ' cannot silently promote an ordinary add or queue tap to Restore',
        !events.includes('adding') && !events.includes('repaired'));
      events.length = 0;
    }
    const adding = screen.doAdd(repaired, false, repaired ? meta.infoHash : undefined);
    const retry = inputs.lastAdd.current;
    await adding;
    if (repaired) {
      retry();
      check(mode + ' retries with the original hash', events.includes('match'));
    }
    check(mode + ' applies only its own success effects', repaired
      ? events.includes('repaired') && !events.some(e => ['remember', 'queued', 'subtitles'].includes(e))
      : ['remember', 'subtitles', 'detail'].every(e => events.includes(e)));
  }
}

// Exercise the combined screen's real Start handler with a stale probe and both duplicate decisions.
async function startNowExitFlow() {
  const { addErrorNotice, addErrorSnackbar } = await import('../utils/addErrorNotice.ts');
  const { stripTypeScriptTypes } = require('node:module');
  const handler = addTorrent.slice(addTorrent.indexOf('  const startNow = async'), addTorrent.indexOf('  latestAdd.current ='));
  const closeHandler = addTorrent.slice(addTorrent.indexOf('  const leave = useCallback('), addTorrent.indexOf('  const finishAdded ='));
  const code = stripTypeScriptTypes(closeHandler + handler);
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  };
  for (const mode of ['before', 'duringCancel', 'systemBack', 'cancelFailure', 'duringAdd', 'addFailure', 'addThrow', 'open', 'double']) {
    const events = [];
    const cancel = deferred(), add = deferred();
    const noop = () => {};
    let focused = true;
    const leftRef = { current: mode === 'before' };
    const inputs = {
      lastAdd: {}, latestAdd: {}, sourceRef: { current: 'magnet:fixture' },
      parseSource: () => ({ infoHash: 'match' }), starting: false, startingRef: { current: false },
      startGeneration: 0, startAttempt: { current: 0 }, ownsAddRoute: () => focused && !leftRef.current,
      leftRef, setStarting: noop,
      useCallback: f => f, useEffect: f => f(),
      navigation: { isFocused: () => focused }, inFront: () => focused, goAway: go => { if (focused) go(); }, addErrorNotice, addErrorSnackbar,
      maglevEngine: { cancelResolve: () => { events.push('cancel'); return cancel.promise; } },
      token: { current: 0 }, saveOptions: () => ({}), save: { target: {}, remember: noop, noteAddFailure: noop },
      shareStats: () => ({}), addTorrent: () => { events.push('add'); return add.promise; },
      haptic: noop, showNotice: n => events.push(n.message === 'added' ? 'says added' : 'says failed'), notices: { addTorrent: { addedWaiting: 'added', addFailed: 'failed' } },
      router: { replace: () => events.push('navigate'), canGoBack: () => true, back: () => events.push('back') }, showDuplicate: () => events.push('duplicate'),
      setAddError: noop, setPhase: noop, failAdd: () => 'failed',
    };
    const { startNow: start, close } = new Function(...Object.keys(inputs), code + '\nreturn { startNow, close };')(...Object.values(inputs));
    const pending = start();
    const second = mode === 'double' ? start() : null;
    if (mode === 'duringCancel' || mode === 'cancelFailure') close();
    if (mode === 'systemBack') focused = false;
    if (mode === 'cancelFailure') cancel.reject(new Error('cancel failed'));
    else cancel.resolve();
    await Promise.resolve();
    if (['duringAdd', 'addFailure', 'addThrow'].includes(mode)) close();
    if (mode === 'addThrow') add.reject(new Error('add failed'));
    else add.resolve(mode === 'addFailure' ? { ok: false, code: 'DUPLICATE' } : { ok: true });
    await pending;
    if (second) await second;
    const count = event => events.filter(e => e === event).length;
    if (mode === 'open' || mode === 'double') await start();
    check(mode + ' keeps Start now scoped to the open screen',
      count('add') === (['before', 'duringCancel', 'systemBack', 'cancelFailure'].includes(mode) ? 0 : 1) &&
      count('navigate') === (['open', 'double'].includes(mode) ? 1 : 0) && count('duplicate') === 0 &&
      count('cancel') === (mode === 'before' ? 0 : 1));
    check(mode + ' says how a Start now that went out ended',
      count('says added') === (['open', 'double'].includes(mode) ? 1 : 0) && count('says failed') === (['addFailure', 'addThrow'].includes(mode) ? 1 : 0));
  }
}

async function startNowGenerationFlow() {
  const { stripTypeScriptTypes } = require('node:module');
  const handler = addTorrent.slice(addTorrent.indexOf('  const startNow = async'), addTorrent.indexOf('  latestAdd.current ='));
  const generation = addTorrent.slice(addTorrent.indexOf('  const startGeneration ='), addTorrent.indexOf('  const startNow = async'));
  const code = stripTypeScriptTypes(generation + handler);
  const focusCode = stripTypeScriptTypes(addTorrent.slice(
    addTorrent.indexOf('  // Invalidate pending Start now work'), addTorrent.indexOf('  // The stack can commit')));
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
  };
  for (const mode of ['retained', 'replaceCancel', 'replaceAdd', 'replaceFailure', 'blurCancel', 'blurAdd', 'blurFailure', 'retry', 'retryAfterCancelBlur', 'retryAfterAddBlur']) {
    const cancel = deferred(), add = deferred(), events = [];
    const noop = () => {};
    let focused = true;
    const inputs = {
      token: { current: 1 }, startAttempt: { current: 0 }, ownsAddRoute: () => focused,
      lastAdd: {}, latestAdd: {}, sourceRef: { current: 'magnet:A' },
      parseSource: () => ({ infoHash: 'hash' }), starting: false, startingRef: { current: false },
      leftRef: { current: false }, setStarting: noop, leave: () => { events.push('leave'); return true; }, inFront: () => focused, goAway: go => go(), sayAddFailed: () => events.push('says failed'),
      maglevEngine: { cancelResolve: () => { events.push('cancel'); return cancel.promise; } },
      saveOptions: () => ({}), save: { target: {}, remember: noop, noteAddFailure: () => events.push('failure') },
      shareStats: () => ({}), addTorrent: source => { events.push('add:' + source); return add.promise; },
      haptic: noop, showNotice: () => events.push('notice'),
      notices: { addTorrent: { addedWaiting: 'added', addFailed: 'failed' } },
      router: { replace: () => events.push('navigate') }, showDuplicate: () => events.push('duplicate'),
      setAddError: () => events.push('error'), setPhase: () => events.push('phase'), failAdd: () => 'failed',
    };
    const make = () => new Function(...Object.keys(inputs), code + '\nreturn startNow;')(...Object.values(inputs));
    const old = make();
    let replacementToken;
    const replace = () => { replacementToken = ++inputs.token.current; inputs.sourceRef.current = 'magnet:B'; };
    const commitFocus = next => {
      focused = next;
      const focusInputs = {
        useCallback: f => f, useLayoutEffect: f => f(), focused, startAttempt: inputs.startAttempt,
        startingRef: inputs.startingRef, setStarting: noop,
      };
      new Function(...Object.keys(focusInputs), focusCode)(...Object.values(focusInputs));
    };
    const blur = () => { commitFocus(false); commitFocus(true); };
    if (mode === 'retained') replace();
    const pending = old();
    if (mode === 'replaceCancel') replace();
    if (mode === 'blurCancel' || mode === 'retryAfterCancelBlur') blur();
    cancel.resolve();
    await Promise.resolve();
    if (mode === 'replaceAdd' || mode === 'replaceFailure') replace();
    if (['blurAdd', 'blurFailure', 'retryAfterAddBlur'].includes(mode)) blur();
    add.resolve(mode === 'blurFailure' || mode === 'replaceFailure' ? { ok: false, code: 'DUPLICATE' } : { ok: true });
    await pending;
    if (mode.startsWith('retryAfter')) await make()();
    const stale = ['retained', 'replaceCancel', 'replaceAdd', 'replaceFailure', 'blurCancel'].includes(mode);
    const count = event => events.filter(e => e === event).length;
    // Once the add is out, a screen that came and went over this one doesn't call it off: its answer still ends the wait.
    if (mode === 'blurAdd') check('blurAdd closes the screen and says it was added', ['leave', 'navigate', 'notice'].every(e => count(e) === 1) && count('add:magnet:A') === 1);
    if (mode === 'blurFailure') check('blurFailure shows its answer on the screen and stays', count('duplicate') === 1 && !count('leave') && !count('navigate') && !count('notice'));
    if (mode === 'replaceFailure') check('replaceFailure is told although another magnet has the screen', count('says failed') === 1);
    // These two came back to the same magnet, so nothing about them is stale: the lines above say all of it.
    if (mode === 'blurAdd' || mode === 'blurFailure') continue;
    check(mode + ' ignores stale Start now work',
      (!stale || !events.some(e => ['leave', 'navigate', 'notice', 'failure', 'error', 'phase', 'duplicate'].includes(e))) &&
      (!['retained', 'replaceCancel', 'blurCancel'].includes(mode) || !events.some(e => e.startsWith('add:'))) &&
      (mode !== 'retained' || !events.includes('cancel')) &&
      (!mode.startsWith('replace') || inputs.token.current === replacementToken && inputs.sourceRef.current === 'magnet:B') &&
      (!mode.startsWith('retryAfter') || events.filter(e => e === 'navigate').length === 1) &&
      (mode !== 'retry' || events.includes('add:magnet:A') && events.includes('navigate')));
  }
}

// The router commits a route before React delivers passive focus effects. Keep those steps separate.
async function startNowRouterFlow() {
  const { addErrorNotice, addErrorSnackbar } = await import('../utils/addErrorNotice.ts');
  const { privateFileHash } = await import('../utils/search/magnet.ts');
  const { stripTypeScriptTypes } = require('node:module');
  const { StackRouter } = require('../node_modules/expo-router/build/react-navigation/routers/StackRouter');
  const between = (start, end) => addTorrent.slice(addTorrent.indexOf(start), addTorrent.indexOf(end));
  const focusCode = stripTypeScriptTypes(between('  // Invalidate pending Start now work', '  // The stack can commit'));
  const commitFocus = new Function('inputs', 'with (inputs) {\n' + focusCode + '\n}');
  const sourceCode = stripTypeScriptTypes(between(
    '  // The `source` param prefills', '  // Free space is read'));
  const commitSource = new Function('inputs', 'with (inputs) {\n' + sourceCode + '\n}');
  const code = stripTypeScriptTypes([
    between('  const leftRef = useRef(false);', '  // A choice that is no longer possible'),
    between('  // Invalidate pending Start now work', '  const finishAdded ='),
    between('  const resolve = useCallback(', '  /** Asks the service'),
    between('  const startEngineAndRetry =', '  // `queued` adds'),
    'function renderStart() {',
    between('  const startGeneration =', '  latestAdd.current ='),
    'return startNow; }',
  ].join('\n'));
  const factory = new Function('inputs', 'with (inputs) {\n' + code + '\nreturn { renderStart, resolve, close, startEngineAndRetry, leftRef }; }');
  const deferred = () => {
    let reply;
    const promise = new Promise(resolve => { reply = resolve; });
    return { promise, reply };
  };
  const stackRouter = StackRouter({ initialRouteName: 'transfers' });
  const routeNames = ['transfers', 'browser', 'add-torrent', 'repick'];
  const config = { routeNames, routeParamList: {}, routeGetIdList: {} };
  const back = { type: 'GO_BACK' };
  const success = { ok: true };

  function fixture() {
    const events = [], actions = [], cancels = [], adds = [], probes = [];
    const layoutEffects = [], passiveCleanups = [];
    let layoutCleanups = [];
    const restart = deferred();
    const noop = () => {};
    const submitAs = async (pending, result) => {
      adds.at(-1)?.reply(result);
      await pending;
    };
    let state = { type: 'stack', key: 'stack', index: 0, routeNames, routes: [{ key: 'transfers-0', name: 'transfers' }], stale: false };
    const dispatch = action => {
      const result = stackRouter.getStateForAction(state, action, config);
      if (result.state) state = result.state;
    };
    const top = () => state.routes[state.index];
    const push = (name, params) => dispatch({ type: 'PUSH', payload: { name, params } });
    push('browser');
    push('add-torrent', { source: 'A' });
    const route = top();
    const isFocused = () => top().key === route.key;
    const addRequest = (queue, name, source) => {
      events.push([name, source]);
      const request = deferred();
      queue.push(request);
      return request.promise;
    };
    const inputs = {
      route, processedRouteParams: { current: route.params }, focused: true,
      useRef: current => ({ current }), useCallback: f => f,
      useEffect: f => { const cleanup = f(); if (cleanup) passiveCleanups.push(cleanup); },
      useLayoutEffect: f => { layoutEffects.push(f); layoutCleanups.push(f()); },
      navigation: { isFocused, getState: () => state }, setSending: noop,
      // The same choice as the real one, without its wait. test-share-while-adding.js runs the real one with links.
      useLeaveScreen: () => ({ inFront: isFocused, leave: go => {
        const own = state.routes.find(r => r.key === route.key);
        if (own?.params.source !== route.params.source) return;
        if (isFocused()) go();
        else actions.push({ type: 'POP', payload: { count: 1 }, source: route.key, target: state.key });
      } }),
      addErrorNotice, addErrorSnackbar,
      router: { canGoBack: () => state.index > 0, back: () => actions.push(back),
        replace: () => actions.push({ type: 'REPLACE', payload: { name: 'transfers' } }) },
      token: { current: 0 }, sourceRef: { current: 'A' }, startingRef: { current: false },
      startAttempt: { current: 0 }, starting: false, lastAdd: {},
      parseSource: infoHash => ({ infoHash }), saveOptions: () => ({}), shareStats: () => ({}),
      save: { target: {}, remember: noop, noteAddFailure: noop },
      setStarting: noop, setPhase: phase => events.push(['phase', phase]), haptic: noop,
      showNotice: () => events.push(['notice']), showDuplicate: () => events.push(['duplicate']),
      setAddError: noop, failAdd: () => 'failed', setMessage: noop, setAddStopped: noop, setFileUnreadable: noop,
      takePrefetchedMetadata: () => null, waitForPrefetchCancellation: () => null, privateFileHash, RESOLVE_TIMEOUT_MS: 100, setMeta: row => { if (row) events.push(['meta', row.infoHash]); },
      setSelected: noop, setFirsts: noop, resetBrowser: noop, inTransfers: () => false,
      notices: { addTorrent: { addedWaiting: 'added', addFailed: 'failed' } },
      maglevEngine: { cancelResolve: hash => addRequest(cancels, 'cancel', hash),
        resolveMetadata: source => addRequest(probes, 'resolve', source) },
      addTorrent: source => addRequest(adds, 'submit', source),
      restartEngine: () => { events.push(['restart']); return restart.promise; },
    };
    const screen = factory(inputs);
    inputs.leftRef = screen.leftRef;
    const nextRoute = source => dispatch({ type: 'NAVIGATE', payload: { name: 'add-torrent', params: { source } } });
    const finishSourceEffect = async source => {
      let reading;
      commitSource({
        ...inputs, params: top().params, route: top(), choiceReady: true, invalidateStart: noop,
        pickedRef: {}, setDebridView: noop, setDupId: noop, setText: noop,
        submit: incoming => { reading = screen.resolve(incoming); },
      });
      probes.at(-1).reply({ ok: true, infoHash: source, files: [] });
      await reading;
    };
    const start = () => screen.renderStart()();
    const flush = () => actions.splice(0).forEach(dispatch);
    const commitFocusEffect = () => {
      inputs.focused = isFocused();
      commitFocus({ ...inputs, useLayoutEffect: f => { f(); } });
    };
    const hide = () => {
      layoutCleanups.forEach(cleanup => cleanup?.());
      layoutCleanups = [];
    };
    const reveal = () => {
      inputs.focused = isFocused();
      layoutCleanups = layoutEffects.map(f => f());
    };
    const unmount = () => { hide(); passiveCleanups.forEach(fn => fn()); };
    return { screen, start, cancels, adds, events, actions, restart, dispatch, push, nextRoute,
      finishSourceEffect, submitAs, flush, commitFocusEffect, top, hide, reveal, unmount,
      stack: () => state.routes.slice(0, state.index + 1).map(row => row.name) };
  }

  let app = fixture();
  let pending = app.start();
  const routeKey = app.top().key;
  app.nextRoute('B');
  app.cancels[0].reply();
  await Promise.resolve();
  await app.submitAs(pending, success);
  await app.finishSourceEffect('B');
  check('replace params on the same route vetoes submit before the source effect',
    app.top().key === routeKey && app.adds.length === 0 && app.events.some(([what, value]) => what === 'meta' && value === 'B'));

  app = fixture();
  pending = app.start();
  app.cancels[0].reply();
  await Promise.resolve();
  app.nextRoute('B');
  await app.submitAs(pending, success);
  check('replace params vetoes navigation from an add reply before the source effect',
    app.adds.length === 1 && app.actions.length === 0 && app.top().params.source === 'B');

  app = fixture();
  pending = app.start();
  app.dispatch(back);
  app.cancels[0].reply();
  await Promise.resolve();
  app.unmount();
  await app.submitAs(pending, success);
  check('real system Back vetoes an add before passive cleanup', app.adds.length === 0 && app.actions.length === 0);

  app = fixture();
  pending = app.start();
  app.cancels[0].reply();
  await Promise.resolve();
  app.push('repick');
  await app.submitAs(pending, success);
  app.flush();
  check('push keeps the new route when the old add replies before blur delivery', app.top().name === 'repick');
  check('and the finished Add torrent goes from under it', app.stack().join(',') === 'transfers,browser,repick');

  app = fixture();
  pending = app.start();
  app.cancels[0].reply();
  await Promise.resolve();
  app.screen.close();
  app.flush();
  app.unmount();
  app.push('add-torrent', { source: 'A' });
  await app.submitAs(pending, success);
  check('submitted add cannot navigate a fresh opening after Back and unmount',
    app.top().name === 'add-torrent' && app.actions.length === 0);

  const hideAndReveal = () => {
    app.push('repick');
    app.push('repick');
    app.hide();
    app.dispatch(back);
    app.dispatch(back);
    app.reveal();
  };
  app = fixture();
  pending = app.start();
  hideAndReveal();
  app.cancels[0].reply();
  await app.submitAs(pending, success);
  check('a Start now that was not out before the stack hid its Activity adds nothing after reveal',
    app.top().name === 'add-torrent' && app.adds.length === 0 && app.actions.length === 0);

  app = fixture();
  pending = app.start();
  app.cancels[0].reply();
  await Promise.resolve();
  hideAndReveal();
  await app.submitAs(pending, success);
  app.flush();
  check('an add that was out before the stack hid its Activity closes only its own screen after reveal',
    app.stack().join(',') === 'transfers,browser,transfers');

  app = fixture();
  pending = app.start();
  app.cancels[0].reply();
  await Promise.resolve();
  hideAndReveal();
  await app.submitAs(pending, { ok: false, code: 'ENGINE_UNAVAILABLE' });
  check('one that fails leaves the screen open', app.top().name === 'add-torrent' && app.actions.length === 0);
  const explicit = app.start();
  app.cancels[1]?.reply();
  await Promise.resolve();
  await app.submitAs(explicit, { ok: false, code: 'DUPLICATE' });
  check('an explicit Start now retry again works after Activity reveal',
    app.adds.length === 2 && app.events.some(([name]) => name === 'duplicate'));

  app = fixture();
  app.screen.close();
  app.screen.close();
  app.flush();
  check('two retained Back calls pop only Add torrent', app.stack().join(',') === 'transfers,browser');

  app = fixture();
  pending = app.start();
  app.cancels[0].reply();
  await Promise.resolve();
  await app.submitAs(pending, success);
  app.screen.close();
  app.flush();
  check('retained Back cannot pop the replacement after Start now succeeds',
    app.stack().join(',') === 'transfers,browser,transfers');

  for (const refocus of [false, true]) {
    app = fixture();
    pending = app.start();
    app.cancels[0].reply();
    await Promise.resolve();
    await app.submitAs(pending, { ok: false, code: 'ENGINE_UNAVAILABLE' });
    const restarting = app.screen.startEngineAndRetry();
    if (refocus) {
      app.push('repick');
      app.commitFocusEffect();
      app.dispatch(back);
      app.commitFocusEffect();
    }
    app.restart.reply(true);
    await restarting;
    app.cancels[1]?.reply();
    await Promise.resolve();
    app.adds[1]?.reply(success);
    await Promise.resolve();
    check(refocus ? 'an old restart cannot submit after blur and refocus' : 'a valid restart retries the failed add once',
      app.adds.length === (refocus ? 1 : 2));
    if (refocus) {
      await app.screen.startEngineAndRetry();
      app.cancels[1]?.reply();
      await Promise.resolve();
      app.adds[1]?.reply(success);
      await Promise.resolve();
      check('a fresh restart tap after refocus can still retry once', app.adds.length === 2);
    }
  }
}

async function blockedStartFlow() {
  const { stripTypeScriptTypes } = require('node:module');
  const handler = addDownload.slice(addDownload.indexOf('  const start = async (fromError'), addDownload.indexOf('  // A video page: add the picked quality.'));
  const code = stripTypeScriptTypes(handler);
  for (const decision of [{}, { duplicateAction: 'keep' }]) {
    const calls = [];
    const named = [];
    const noop = () => {};
    const inputs = {
      addCopy, startingRef: { current: false }, token: { current: 1 }, leftRef: { current: false },
      setQueuedAdd: noop, setPhase: noop, setAddError: noop, setAddStopped: noop,
      probe: { name: 'old-private-name.zip', contentType: 'application/zip', size: 4 },
      nameInvalid: false, fullName: 'old-private-name.zip', urlRef: { current: 'https://example.test/new.bin?token=fixture' },
      startDownload: async (url, opts) => { calls.push({ url, opts }); return { ok: true, id: 'new' }; },
      statsOption: () => ({}), shareHere: () => false, privateOpen: false,
      allowLanRef: { current: false }, linkHeadersRef: { current: {} }, duplicate: { plan: 'plan', recheck: noop },
      nameFromUrl: url => { named.push(url); return 'new.bin'; }, saveOptions: () => ({}), save: { target: {}, remember: noop }, parts: 1,
      haptic: noop, subs: { show: false }, noteAdded: noop, showNotice: noop, queuedNotice: noop, settleMorph: async () => {},
      router: { dismissTo: noop }, leave: go => go(), inFront: () => true,
    };
    const start = new Function(...Object.keys(inputs), code + '\nreturn start;')(...Object.values(inputs));
    await start(true, false, decision);
    check('an add after a failed check sends no size from an earlier link', calls[0].opts.seenSize === undefined);
    check(`blocked Add ${decision.duplicateAction ?? 'without conflict'} sends the original link and derives its name from that link`,
      calls.length === 1 && calls[0].url === inputs.urlRef.current && calls[0].opts.name === 'new.bin' &&
      named.length === 1 && named[0] === inputs.urlRef.current &&
      calls[0].opts.duplicateAction === (decision.duplicateAction ?? 'check') && calls[0].opts.duplicatePlan === 'plan');
    inputs.startingRef.current = false;
    await start(false, true, decision);
    check('Add to queue sends the size the check found', calls[1].opts.queued === true && calls[1].opts.seenSize === 4);
  }
}

finder().then(recognised).then(repairFlow).then(startNowExitFlow).then(startNowGenerationFlow).then(startNowRouterFlow).then(blockedStartFlow).then(() => {
  if (failed) {
    console.log(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\nall add-flow checks passed');
}).catch((e) => {
  console.error(e);
  process.exit(1);
});
