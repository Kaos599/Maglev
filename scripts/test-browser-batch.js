#!/usr/bin/env node
// Batch download from the found-files tray: long-press to select, Select all
// skips streams and installers, one admission check for the summed known sizes, cap of 25, one failing item does
// not stop the rest, one summary notice. Needs Node 22.18+ (runs TypeScript source directly).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
}
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const item = (id, over = {}) => ({ id, url: `https://cdn.test/${id}.pdf`, kind: 'document', mime: 'application/pdf', ext: 'pdf', name: `${id}.pdf`, size: null, width: null, height: null, source: 'page', stream: null, pageUrl: 'https://site.test/a', pageTitle: 'A', ...over });

async function main() {
  const b = await import('../components/browser/foundBatch.ts');
  const many = (n) => Array.from({ length: n }, (_, i) => item(`f${i}`));

  console.log('what can be picked');
  const apk = item('app', { ext: 'apk', name: 'app.apk', kind: 'other' });
  const hls = item('hls', { stream: 'hls', kind: 'video', ext: 'm3u8', name: 'v.m3u8' });
  const dash = item('dash', { stream: 'dash', kind: 'video', ext: 'mpd', name: 'v.mpd' });
  check('a plain file is batchable', b.isBatchable(item('a')));
  check('an installer is not batchable', !b.isBatchable(apk));
  check('streams are not batchable', !b.isBatchable(hls) && !b.isBatchable(dash));
  check('an installer can still be ticked by hand', b.canSelect(apk));
  check('a stream cannot be ticked (it needs its quality sheet)', !b.canSelect(hls) && !b.canSelect(dash));

  console.log('Select all');
  const mixed = [item('a'), apk, hls, item('b'), dash];
  check('Select all skips streams and installers', b.selectAllIds(mixed).join() === 'a,b');
  check('Select all takes every file, 500 too', b.selectAllIds(many(500)).length === 500);
  check('Select all keeps list order', b.selectAllIds(many(30)).slice(0, 3).join() === 'f0,f1,f2');

  console.log('toggle');
  const t1 = b.toggleSelected(new Set(), 'a');
  check('ticks an id', t1.has('a'));
  check('unticks it again', !b.toggleSelected(t1, 'a').has('a'));
  check('ticks a 26th', b.toggleSelected(new Set(many(25).map((i) => i.id)), 'extra').size === 26);
  {
    let now = 0, most = 0;
    const seen = [];
    const run = await b.runBatch(many(500), async (i) => {
      most = Math.max(most, ++now);
      await null;
      now--;
      seen.push(i.id);
      if (i.id === 'f250') throw new Error('stopped');
      return i.id === 'f100' ? { ok: false, code: 'DUPLICATE' } : i.id === 'f300' ? { ok: false, code: 'NETWORK' } : { ok: true };
    });
    check('500 files: every one is tried once, three at a time', new Set(seen).size === 500 && seen.length === 500 && most === 3, most);
    check('500 files: every one is in the result, and two failures stop nothing', run.added === 497 && run.duplicate === 1 && run.failed.map((i) => i.id).join() === 'f250,f300');
    const odd = Array.from({ length: 40 }, (_, i) => item('u' + i, { kind: 'other', ext: null, mime: null, name: 'get', url: 'https://a.test/get?i=' + i }));
    const ask = b.filesToAsk([...many(100), ...odd]);
    check('a big batch asks about the files of unknown type first, then a few for their names', ask.length === 65 && ask.slice(0, 40).every((i) => i.name === 'get'));
    const name = (i) => i.name;
    check('Add to queue goes straight in for plain files, and opens the sheet for an app or an unknown type', !b.needsBatchSheet(many(30), name) && b.needsBatchSheet([...many(3), apk], name) && b.needsBatchSheet([odd[0]], name));
  }
  {
    const { createBatchJournal } = await import('../utils/browser/batchJournal.ts');
    const kept = new Map();
    const store = { getItemSync: (k) => kept.get(k) ?? null, setItemSync: (k, v) => void kept.set(k, v), removeItemSync: (k) => void kept.delete(k) };
    const plan = { queued: true, names: {}, to: { sort: false }, page: {}, nameFilesAfterPage: false };
    const files = many(60);
    const one = createBatchJournal(store).begin(files, plan, false);
    files.slice(0, 25).forEach((f) => one.added(f));
    // The app is closed here.
    const later = createBatchJournal(store);
    const [saved] = later.earlier();
    check('a closed app leaves behind every file that was not added', files.slice(25).every((f) => saved.items.some((i) => i.id === f.id)) && saved.left === saved.items.length && saved.left < 60, saved.left);
    const mine = later.begin(many(5), plan, false);
    check('a batch of this run is not called unfinished', later.earlier().length === 1);
    later.forgetEarlier();
    mine.end();
    check('a finished batch leaves nothing', kept.size === 0);
    createBatchJournal(store).begin(files, plan, true);
    check('a private tab leaves only a number', createBatchJournal(store).earlier()[0].left === 60 && ![...kept.values()].join().includes('http'));
    {
      kept.clear();
      const { notInEngine, batchMark } = await import('../utils/browser/batchJournal.ts');
      const first = createBatchJournal(store);
      const mine = { ...plan, mark: undefined };
      const run = first.begin(files, mine, false);
      // Two files are in the engine, and neither the note nor the journal's count of ten knows it yet.
      files.slice(0, 2).forEach((f) => run.added(f));
      const marks = new Set(files.slice(0, 2).map((f) => batchMark(mine.mark, f)));
      const second = createBatchJournal(store);
      const [left] = notInEngine(second.earlier(), marks);
      check('files that came in after the last note are not offered again', left.left === 58 && left.items.length === 58 && !left.items.some((i) => i.id === 'f0'), left.left);
      check('a batch the engine has all of is not offered', notInEngine(second.earlier(), new Set(files.map((f) => batchMark(mine.mark, f)))).length === 0);
      // Taken up again, and closed again before a file was added.
      second.begin(left.items, left.plan, false, left.id);
      const third = createBatchJournal(store).earlier();
      check('a batch that is taken up again and cut off again counts every file once', third.length === 1 && third[0].left === 58, third.map((n) => n.left));
      check('and its files keep their mark', third[0].plan.mark === mine.mark && !!mine.mark);
      kept.clear();
      const later = createBatchJournal(store);
      const hidden = { ...plan, mark: undefined };
      const secret = later.begin(files, hidden, true);
      secret.added(files[0]);
      check('a private tab gives its files no mark, and its number is always right', hidden.mark === undefined && createBatchJournal(store).earlier()[0].left === 59);
      secret.end();
      later.begin(files.slice(5), { ...plan, mark: undefined }, false);
      check('a Retry of private files writes no address after private browsing was turned off', ![...kept.values()].join().includes('http') && createBatchJournal(store).earlier()[0].left === 55);
    }
    kept.set('browser.batch.v1', '{broken');
    check('a broken note is read as nothing', createBatchJournal(store).earlier().length === 0);
  }
  check('allSelected is true only for every batchable row', b.allSelected(new Set(['a', 'b']), mixed) && !b.allSelected(new Set(['a']), mixed));

  console.log('totals');
  const sized = [item('a', { size: 100 }), item('b'), item('c', { size: 50 })];
  const sizeOf = (i) => i.size;
  const tot = b.batchTotals(sized, sizeOf);
  check('known sizes are summed', tot.knownBytes === 150);
  check('unknown ones are counted, not guessed', tot.unknownCount === 1 && tot.knownCount === 2);
  check('a probed size counts as known', b.batchTotals(sized, (i) => (i.id === 'b' ? 25 : i.size)).knownBytes === 175);
  check('nothing known gives zero, not NaN', b.batchTotals([item('a')], sizeOf).knownBytes === 0);

  console.log('runBatch');
  const calls = [];
  const startOk = async (i) => { calls.push(i.id); return { ok: true }; };
  const r1 = await b.runBatch(many(5), startOk);
  check('every item is tried', calls.length === 5 && r1.added === 5 && r1.failed.length === 0 && r1.duplicate === 0);
  const calls2 = [];
  const mixedStart = async (i) => {
    calls2.push(i.id);
    if (i.id === 'f1') return { ok: false, code: 'HTTP_STATUS', message: 'no' };
    if (i.id === 'f2') throw new Error('boom');
    if (i.id === 'f3') return { ok: false, code: 'DUPLICATE', message: 'dup' };
    return { ok: true };
  };
  const r2 = await b.runBatch(many(5), mixedStart);
  check('a failing item does not stop the rest', calls2.length === 5);
  check('a throw counts as a failure', r2.failed.map((i) => i.id).sort().join() === 'f1,f2');
  check('DUPLICATE is counted apart from failures', r2.duplicate === 1);
  check('added counts only the ones that went in', r2.added === 2);
  check('failed items come back for Retry, in order', r2.failed.map((i) => i.id).join() === 'f1,f2');
  check('a batch has no limit of its own', (await b.runBatch(many(30), startOk)).added === 30);
  let live = 0, peak = 0;
  await b.runBatch(many(10), async () => { live++; peak = Math.max(peak, live); await new Promise((r) => setTimeout(r, 5)); live--; return { ok: true }; });
  check('runs a few at a time, not all at once', peak > 1 && peak <= 3, `peak ${peak}`);

  {
    // A clock of its own: a break is over as soon as the batch sleeps for it.
    let clock = 0;
    const slept = [];
    const pace = { now: () => clock, sleep: async (ms) => { slept.push(ms); clock += ms; } };
    const on = (host, n) => Array.from({ length: n }, (_, i) => item(host + i, { url: `https://${host}.test/${i}.pdf` }));
    const tooMany = { ok: false, code: 'HTTP_STATUS', httpStatus: 429 };
    const tries = [];
    let room = 4;
    const limited = await b.runBatch([...on('busy', 10), ...on('free', 5)], async (i) => {
      tries.push(i.id);
      await null;
      if (i.id.startsWith('free')) return { ok: true };
      if (clock === 0 && room-- <= 0) return tooMany;
      return { ok: true };
    }, pace);
    check('a server that asks for a break gets one, and then the rest of its files go in', limited.added === 15 && limited.failed.length === 0 && slept[0] === 20000, JSON.stringify([limited.added, slept]));
    const atFirst = tries.slice(0, tries.lastIndexOf('free4') + 1).filter((id) => id.startsWith('busy'));
    check('the files of another server do not wait for it', atFirst.length <= 7, atFirst.length);
    for (const httpStatus of [429, 503]) {
      let asked = 0;
      const start = clock;
      const shut = await b.runBatch(on('shut', 100), async () => { asked++; await null; return { ok: false, code: 'HTTP_STATUS', httpStatus }; }, pace);
      check(`a server that only answers ${httpStatus} fails its files after three tries, not after a hundred requests`, shut.failed.length === 100 && asked <= 9 && clock - start === 60000, [asked, clock - start]);
    }
    let asked = 0;
    const gone = await b.runBatch(on('gone', 20), async () => { asked++; return { ok: false, code: 'HTTP_STATUS', httpStatus: 404 }; }, pace);
    check('a missing file is not a busy server', gone.failed.length === 20 && asked === 20);
    asked = 0;
    const noFolder = await b.runBatch(many(100), async () => { asked++; return { ok: false, code: 'PERMISSION' }; }, pace);
    check('a folder that refuses ends the batch, and every file is still in the result', noFolder.folderRefused && noFolder.failed.length === 100 && asked <= 3, asked);
    const answers = {};
    let looked = 0;
    await b.askServer(on('busy', 30), async () => ({}), async () => { looked++; return { ok: false, httpStatus: 429 }; }, () => true, (id, file) => { answers[id] = file; });
    check('the batch sheet stops asking a server that wants a break', looked <= 3 && Object.keys(answers).length === 30, looked);
  }

  console.log('summary copy');
  const copy = await import('../constants/copy.ts');
  const s = copy.notices.browser.batchDone;
  check('all added', s(7, 0, 0) === 'Added 7.');
  check('some failed', s(7, 0, 1) === 'Added 7. 1 failed.');
  check('some already there', s(3, 2, 0) === 'Added 3. 2 already in Transfers.');
  check('everything failed', s(0, 0, 2) === "Couldn't add 2 files.");
  check('nothing new, all duplicates', s(0, 2, 0) === '2 already in Transfers.');
  check('one failed says file, not files', s(0, 0, 1) === "Couldn't add 1 file.");

  console.log('batch naming');
  const { sanitizeFileName: clean } = await import('../modules/maglev-engine/src/downloadLink.ts');
  const genericVideo = item('vid1', {
    name: 'videoplayback.mp4',
    kind: 'video',
    mime: 'video/mp4',
    ext: 'mp4',
    pageUrl: 'https://site.test/watch?v=1',
    pageTitle: '',
  });
  check(
    'defaultBatchName keeps item name when nameFilesAfterPage is off',
    b.defaultBatchName(genericVideo, { url: 'https://site.test/watch?v=1', title: 'Cool Video' }, false, clean) === 'videoplayback.mp4',
  );
  check(
    'defaultBatchName uses current page title when url matches and nameFilesAfterPage is on',
    b.defaultBatchName(genericVideo, { url: 'https://site.test/watch?v=1', title: 'Cool Video' }, true, clean) === 'Cool Video.mp4',
  );
  check(
    'defaultBatchName ignores current page title when url differs',
    b.defaultBatchName(genericVideo, { url: 'https://other.test/page', title: 'Wrong Title' }, true, clean) === 'videoplayback.mp4',
  );
  check(
    'defaultBatchName sanitizes computed name',
    b.defaultBatchName(genericVideo, { url: 'https://site.test/watch?v=1', title: 'A:B*C' }, true, clean) === 'A_B_C.mp4',
  );
  check(
    'defaultBatchName leaves stream item name untouched',
    b.defaultBatchName(hls, { url: 'https://site.test/a', title: 'Stream Title' }, true, clean) === 'v.m3u8',
  );
  check(
    'resolveBatchName prefers sanitized custom name over default',
    b.resolveBatchName(item('a'), { a: '  dir/my:file.pdf  ' }, 'default.pdf', clean) === 'my_file.pdf',
  );
  check(
    'resolveBatchName preserves default extension when user omits extension',
    b.resolveBatchName(genericVideo, { vid1: 'my clip' }, 'Cool Video.mp4', clean) === 'my clip.mp4',
  );
  check(
    'resolveBatchName preserves item extension when default has none',
    b.resolveBatchName(item('a'), { a: 'report' }, 'doc', clean) === 'report.pdf',
  );
  check(
    'resolveBatchName preserves compound extension like .tar.gz',
    b.resolveBatchName(item('arc', { name: 'data.tar.gz', ext: 'gz' }), { arc: 'backup' }, 'data.tar.gz', clean) === 'backup.tar.gz',
  );
  check(
    'resolveBatchName keeps explicit extension typed by user',
    b.resolveBatchName(genericVideo, { vid1: 'my clip.webm' }, 'Cool Video.mp4', clean) === 'my clip.webm',
  );
  check(
    'resolveBatchName keeps long explicit extension without appending default',
    b.resolveBatchName(item('a'), { a: 'model.safetensors' }, 'a.pdf', clean) === 'model.safetensors',
  );
  check(
    'resolveBatchName preserves long extension when user omits extension',
    b.resolveBatchName(item('m', { name: 'model.safetensors', ext: 'safetensors' }), { m: 'backup' }, 'model.safetensors', clean) === 'backup.safetensors',
  );
  check(
    'resolveBatchName allows emoji-only name and preserves extension',
    b.resolveBatchName(item('a'), { a: '🎉' }, 'a.pdf', clean) === '🎉.pdf',
  );
  check(
    'resolveBatchName strips path traversal and preserves basename',
    b.resolveBatchName(genericVideo, { vid1: '../../evil.mp4' }, 'Cool Video.mp4', clean) === 'evil.mp4',
  );
  check(
    'resolveBatchName strips path traversal and appends extension when omitted',
    b.resolveBatchName(genericVideo, { vid1: '..\\..\\evil' }, 'Cool Video.mp4', clean) === 'evil.mp4',
  );
  check(
    'resolveBatchName replaces reserved characters and preserves extension',
    b.resolveBatchName(genericVideo, { vid1: 'my:bad*file?"<>|' }, 'Cool Video.mp4', clean) === 'my_bad_file_____.mp4',
  );
  check(
    'resolveBatchName falls back to default on dot-only, traversal-only, punctuation-only, or invisible input',
    ['...', '..', '. . .', '../../', 'foo/', '///', ':::*?"<>|', '***', '\u200b\u202e'].every(
      (bad) => b.resolveBatchName(item('a'), { a: bad }, 'page-title.pdf', clean) === 'page-title.pdf',
    ),
  );
  check(
    'resolveBatchName returns undefined when invalid custom name collapses and default matches item name',
    ['...', '../../', '***', '   '].every(
      (bad) => b.resolveBatchName(item('a'), { a: bad }, 'a.pdf', clean) === undefined,
    ),
  );
  check(
    'resolveBatchName keeps literal "download" when typed intentionally',
    b.resolveBatchName(item('a'), { a: 'download' }, 'a.pdf', clean) === 'download.pdf',
  );
  check(
    'resolveBatchName falls back to default when custom name is blank or whitespace',
    b.resolveBatchName(item('a'), { a: '   ' }, 'page-title.pdf', clean) === 'page-title.pdf',
  );
  check(
    'resolveBatchName returns undefined when custom name is blank and default matches item name',
    b.resolveBatchName(item('a'), { a: '  ' }, 'a.pdf', clean) === undefined,
  );
  check(
    'resolveBatchName returns undefined when no custom name and default matches item name',
    b.resolveBatchName(item('a'), undefined, 'a.pdf', clean) === undefined,
  );
  check(
    'resolveBatchName returns default when it differs from item name and no custom name is set',
    b.resolveBatchName(item('a'), {}, 'renamed.pdf', clean) === 'renamed.pdf',
  );

  console.log('batch naming: only a known file ending replaces the original');
  const mp4 = item('ep', { name: 'ep.mp4', ext: 'mp4', kind: 'video' });
  check('an episode number is not a file ending', b.resolveBatchName(mp4, { ep: 'Show.S01E02' }, 'ep.mp4', clean) === 'Show.S01E02.mp4');
  check('a version number is not a file ending', b.resolveBatchName(item('a'), { a: 'v1.2' }, 'a.pdf', clean) === 'v1.2.pdf');
  check('a known ending the person typed wins', b.resolveBatchName(item('a'), { a: 'photo.APK' }, 'photo.jpg', clean) === 'photo.APK');
  check('a subtitle ending is known', b.resolveBatchName(item('a'), { a: 'ep.vtt' }, 'a.srt', clean) === 'ep.vtt');
  check('typing the original ending again adds nothing', b.resolveBatchName(item('a'), { a: 'w.SafeTensors' }, 'model.safetensors', clean) === 'w.SafeTensors');

  console.log('batch naming: a name nobody can see counts as empty');
  const cp = String.fromCodePoint;
  const shy = cp(0xad);
  const unseen = [shy, shy + shy + '.' + shy, cp(0x200b) + cp(0x200d), cp(0x3164), cp(0x34f), cp(0x2800), cp(0x180e), ' . ' + cp(0xa0) + ' . ', shy + '.pdf'];
  for (const bad of unseen) {
    const got = b.resolveBatchName(item('a'), { a: bad }, 'a.pdf', clean);
    check(`invisible name ${[...bad].map((c) => c.codePointAt(0)).join()} falls back to the original`, got === undefined || (bad.endsWith('.pdf') && got === 'pdf.pdf'), got);
  }
  check('invisible characters around a name are trimmed off', b.resolveBatchName(item('a'), { a: shy + 'report' + shy }, 'a.pdf', clean) === 'report.pdf');
  check('a joined emoji stays whole', b.resolveBatchName(item('a'), { a: '👨‍👩‍👧' }, 'a.pdf', clean) !== undefined);

  console.log('batch naming: the name shown is the name saved');
  const dl = item('d', { name: 'download', ext: '', mime: '' });
  const server = { name: 'Report 2026.pdf', contentType: 'application/pdf' };
  const at = { url: 'https://site.test/', title: 'Site' };
  check('an unedited row takes the name the server gives', b.savedBatchName(dl, server, undefined, at, false, clean) === 'Report 2026.pdf');
  check('the same with names taken after the page', b.savedBatchName(dl, server, undefined, at, true, clean) === 'Report 2026.pdf');
  check('before the server answers the row keeps the found name', b.savedBatchName(dl, null, undefined, at, false, clean) === 'download');
  check('an edited row wins, with the ending of the server name', b.savedBatchName(dl, server, { d: 'mine' }, at, false, clean) === 'mine.pdf');
  check('a .php address does not give the edited name its ending', b.savedBatchName(item('d', { name: 'get.php' }), server, { d: 'mine' }, at, false, clean) === 'mine.pdf');
  check('an invisible edit leaves the server name', b.savedBatchName(dl, server, { d: cp(0xad) }, at, false, clean) === 'Report 2026.pdf');

  console.log('batch installer warning uses the final name');
  const ff = await import('../components/browser/foundFilter.ts');
  const jpg = item('p', { name: 'photo.jpg', ext: 'jpg', kind: 'image' });
  const typed = b.savedBatchName(jpg, null, { p: 'x.apk' }, null, false, clean);
  check('photo.jpg renamed x.apk warns', ff.warnsInstaller(ff.isInstaller(jpg), [undefined, typed]) === true);
  check('a plain rename does not warn', ff.warnsInstaller(null, [b.savedBatchName(jpg, null, { p: 'x' }, null, false, clean)]) === false);
  check('an installer only the server names warns', ff.warnsInstaller(null, ['setup.exe', 'setup']) === true);
  check('a renamed installer still warns', ff.warnsInstaller(true, ['notes.txt']) === true);
  check('the sheet and the single download share the rule', /warnsInstaller\(/.test(read('components/browser/BatchSheet.tsx')) && /warnsInstaller\(/.test(read('components/browser/FoundDownload.tsx')));

  console.log('batch installer warning uses the type the server gave');
  {
    const line = /const installers = (.*);\n/.exec(read('components/browser/BatchSheet.tsx'))[1];
    const sheetWarns = new Function('list', 'server', 'shown', 'isInstaller', 'warnsInstaller', `return ${line};`);
    const bin = item('b', { name: 'payload.bin', ext: 'bin', kind: 'other', mime: '' });
    const appType = { b: { name: 'payload.bin', contentType: 'application/vnd.android.package-archive' } };
    const warns = (server, name) => sheetWarns([bin], server, () => name, ff.isInstaller, ff.warnsInstaller);
    check('payload.bin served as an app warns', warns(appType, 'payload.bin') === true);
    check('and still warns under a typed name', warns(appType, 'holiday.jpg') === true);
    check('a plain content type does not', warns({ b: { name: 'payload.bin', contentType: 'application/octet-stream' } }, 'payload.bin') === false);
  }

  console.log('batch rename copy');
  check('rename labels come from the copy file', !/accessibilityLabel=(?:"|\{`)(?:File name|Done renaming|Rename )/.test(read('components/browser/BatchSheet.tsx')));
  check('each name field says which file it renames', copy.foundTray.nameField('a.pdf') === 'File name for a.pdf');

  console.log('batch naming: typed endings');
  const named = (typed, original) => b.resolveBatchName(item('a', { name: original }), { a: typed }, original, clean);
  const is = (typed, original, want) => check(`${typed} over ${original} is ${want}`, named(typed, original) === want, named(typed, original));
  is('report.csv', 'export.php', 'report.csv');
  is('deck.pptx', 'deck.ppt', 'deck.pptx');
  is('data.xlsx', 'data.bin', 'data.xlsx');
  is('data.xlsx', 'data.pdf', 'data.xlsx');
  is('page.html', 'a.pdf', 'page.html');
  is('net.onnx', 'a.pdf', 'net.onnx');
  for (const weak of ['export.php', 'export.bin', 'export.aspx', 'export']) is('out.newkind', weak, 'out.newkind');
  is('report', 'export.php', 'report');
  is('fw', 'fw.bin', 'fw.bin');
  is('Show.S01E02', 'ep.mp4', 'Show.S01E02.mp4');
  is('Show.S01E02', 'get.bin', 'Show.S01E02.bin');
  is('v1.2', 'a.mp4', 'v1.2.mp4');
  is('Movie.2024.1080p.x264', 'a.mp4', 'Movie.2024.1080p.x264.mp4');
  is('Movie.h265', 'a.mp4', 'Movie.h265.mp4');
  is('example.com', 'a.mp4', 'example.com.mp4');

  console.log('batch naming: what Start sends is what gets saved');
  const late = { name: 'x.pdf', contentType: 'application/pdf' };
  const q = (typed, server) => b.queuedBatchName(dl, server, { d: typed }, at, false, clean);
  check('a typed ending is final when the server answers later', q('out.newkind', late) === 'out.newkind', q('out.newkind', late));
  check('a name typed with no ending still gets the server one', q('report', late) === 'report.pdf');
  check('an episode number still gets the server ending', q('Show.S01E02', late) === 'Show.S01E02.pdf');
  check('an untouched row takes the server name', b.queuedBatchName(dl, late, {}, at, false, clean) === 'x.pdf');

  console.log('batch checks before Start');
  const sent = [];
  let open = true;
  const two = [item('one'), item('two')];
  await b.askServer(two, async () => { open = false; return {}; }, async (url) => { sent.push(url); return { ok: false }; }, () => open, () => {});
  check('closing during the cookie read sends no request', sent.length === 0, sent.length);
  const answered = [];
  await b.askServer(two, async () => ({}), async () => { throw new Error('offline'); }, () => true, (id, file) => answered.push([id, file]));
  check('a check that fails still counts as answered', answered.length === 2 && answered.every(([, f]) => f === null));
  check('Start and Add to queue are held by the gate only', (read('components/browser/BatchSheet.tsx').match(/disabled=\{[^}]*gate\.held/g) ?? []).length === 2);

  console.log('how long Start waits');
  let now = 0; // fake clock: ms since the sheet opened
  const gate = (rows, answers) => b.batchGate(rows, (i) => i.name, answers, now);
  const images = Array.from({ length: 25 }, (_, n) => item(`i${n}`, { name: `p${n}.jpg`, ext: 'jpg', kind: 'image', mime: '', url: 'https://cdn.test/x' }));
  check('25 known images start at once with no answers', gate(images, {}).held === false && gate(images, {}).unchecked === 0);
  const blind = item('u', { name: 'get', ext: '', kind: 'other', mime: '', url: 'https://cdn.test/get?f=a.jpg' });
  const known = [
    { name: 'get', kind: 'video' }, { name: 'get', kind: 'audio' }, { name: 'get', kind: 'document' },
    { name: 'a.zip' }, { url: 'https://cdn.test/a.zip?sig=1' }, { mime: 'application/zip' },
  ].map((extra) => ({ ...blind, ...extra }));
  check('a kind, an ending or a content type is enough', known.every((i) => !gate([i], {}).held));
  check('a generic content type is not', gate([{ ...blind, mime: 'application/octet-stream' }], {}).held);
  const mixed2 = [...images, blind];
  check('one unknown file holds Start', gate(mixed2, {}).held === true);
  check('its answer releases it', gate(mixed2, { u: { name: 'a.pdf' } }).held === false && gate(mixed2, { u: { name: 'a.pdf' } }).unchecked === 0);
  now = 3999;
  check('still held just before the limit', gate(mixed2, {}).held === true);
  const exe = { u: { name: 'setup.apk' } };
  check('an installer answer before the limit warns', !gate(mixed2, exe).held && ff.warnsInstaller(false, [exe.u.name, blind.name]));
  now = 4000;
  check('the limit releases Start', gate(mixed2, {}).held === false && gate(mixed2, {}).unchecked === 1);
  now = 0;
  check('a failed check releases Start and is counted', gate(mixed2, { u: null }).held === false && gate(mixed2, { u: null }).unchecked === 1);
  check('the line for it', copy.foundTray.unchecked(1) === "Couldn't check 1 file. It may be an app." && copy.foundTray.unchecked(2) === "Couldn't check 2 files. They may be apps.");
  const sh = read('components/browser/BatchSheet.tsx');
  check('the sheet times the limit and shows both lines', /setTimeout\([^;]*CHECK_LIMIT_MS\)/.test(sh) && /: pinned === 'checking' \? foundTray\.checking/.test(sh) && /gate\.held && pinned !== 'checking' \? <NoteRow text=\{foundTray\.checking\}/.test(sh) && /foundTray\.unchecked\(gate\.unchecked\)/.test(sh));

  console.log('a file of unknown type on a slow server');
  {
    const blindItem = item('z', { name: 'get', ext: '', kind: 'other', mime: '', url: 'https://slow.test/get?id=1' });
    let answerNow;
    const answers = {};
    const asking = b.askServer([blindItem], async () => ({}), () => new Promise((done) => { answerNow = done; }), () => true, (id, file) => { answers[id] = file; });
    await new Promise((done) => setImmediate(done));
    const at4 = (waited) => b.batchGate([blindItem], (i) => i.name, answers, waited);
    check('Start is held while nothing has answered', at4(0).held && at4(b.CHECK_LIMIT_MS - 1).held && b.CHECK_LIMIT_MS === 4000);
    check('and released at 4 seconds, saying so', !at4(4000).held && at4(4000).unchecked === 1);
    answerNow({ ok: true, name: 'setup.apk' });
    await asking;
    check('a late answer still warns', at4(4000).unchecked === 0 && ff.warnsInstaller(false, [answers.z.name]));
  }

  console.log('two files with one name');
  // startFound pulls in browser prefs, which Node can't load: its two imports are handed to it.
  const ts = require('typescript');
  const mod = { exports: {} };
  const code = ts.transpileModule(read('components/browser/startFound.ts'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const imports = { './defaultName': await import('../components/browser/defaultName.ts'), './pageUrlOption': { pageUrlOption: () => ({}) } };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, (n) => imports[n]);
  const { startFound } = mod.exports;
  const added = [];
  const deps = { headersFor: async () => ({}), probeUrl: async () => ({ ok: true, name: 'x.pdf' }), startDownload: async (url, o) => { added.push([url, o.name]); return { ok: true, id: url }; } };
  const both = await b.runBatch(two, (i) => startFound(deps, { url: i.url, pageUrl: '', userAgent: '' }, {}, (probe) => b.queuedBatchName(i, probe, { one: 'same', two: 'same' }, null, false, clean)));
  check('both are added under the typed name, for the engine to number', both.added === 2 && added.length === 2 && added[0][0] !== added[1][0] && added.every(([, n]) => n === 'same.pdf'), added);

  console.log('app content type and .bin');
  const app = item('x', { name: 'get', ext: '', kind: 'other', mime: 'application/vnd.android.package-archive', url: 'https://cdn.test/get' });
  check("Android's app type is an installer at once", ff.isInstaller(app) === true && !b.typeUnknown(app, 'get') && !b.isBatchable(app));
  const bin = { ...app, mime: '' };
  check('a .bin address says nothing', b.typeUnknown({ ...bin, url: 'https://cdn.test/a.bin?x=1' }, 'get'));
  check('a .bin name says nothing', b.typeUnknown(bin, 'a.bin'));

  console.log('a cleared name before the server answers');
  const php = item('d', { name: 'export.php', ext: 'php' });
  const real = { name: 'Real Report.pdf', contentType: 'application/pdf' };
  for (const cleared of ['', '  ', cp(0xad)]) {
    const sentNames = b.namesToSend([php], { d: cleared }, (i) => b.savedBatchName(i, null, { d: cleared }, null, false, clean));
    check(`cleared name ${[...cleared].map((c) => c.codePointAt(0)).join()} takes the server name`, b.queuedBatchName(php, real, sentNames, null, false, clean) === 'Real Report.pdf', sentNames);
  }
  check('a typed name is sent as shown', b.namesToSend([php], { d: 'mine' }, () => 'mine.pdf').d === 'mine.pdf');
  check('the sheet sends what every row shows', /onStart\(list,\s*queued,\s*finalNames,\s*saveOptions\(save\.target\),\s*save\.remember\)/.test(read('components/browser/BatchSheet.tsx')) && /namesToSend\(list, customNames, /.test(read('components/browser/BatchSheet.tsx')));

  console.log('the file saved has the name on screen');
  {
    // The sheet's answers, what the person typed, then what Start's own check says: the name the engine is given.
    const slowCheck = { ok: false, code: 'INTERNAL', debugMessage: 'That took too long. Try again.' };
    const save = async (row, answer, typedName, probe) => {
      const typedNames = typedName === undefined ? {} : { [row.id]: typedName };
      const shownName = b.savedBatchName(row, answer, typedNames, null, false, clean);
      const names = b.namesToSend([row], typedNames, () => shownName);
      const queue = b.queueNaming(row, names, null, false, clean);
      let given = 'not added';
      await startFound({ headersFor: async () => ({}), probeUrl: async () => probe, startDownload: async (u, o) => { given = o.name; return { ok: true, id: u }; } }, { url: row.url, pageUrl: '', userAgent: '' }, {}, queue.suggest, queue.ifSlow);
      return { shownName, given };
    };
    const real = { name: 'Report 2024.pdf', contentType: 'application/pdf' };
    const a = item('a');
    const pic = item('g', { url: 'https://cdn.test/get?id=1', name: 'get', ext: '', kind: 'image', mime: '' });
    const eq = async (what, args, want) => { const got = await save(...args); check(what, got.given === want, JSON.stringify(got)); };
    await eq("the server's name on screen is kept when Start's check times out", [a, real, undefined, slowCheck], 'Report 2024.pdf');
    await eq("the server's name on screen is kept when the server changes its mind", [a, real, undefined, { ok: true, name: 'other.pdf' }], 'Report 2024.pdf');
    await eq('the same name is still sent, so the engine cannot pick another', [a, real, undefined, { ok: true, ...real }], 'Report 2024.pdf');
    await eq('a row the server had not answered keeps the name it showed', [a, undefined, undefined, { ok: true, ...real }], 'a.pdf');
    await eq('a name with no ending is left to the engine when the check times out', [pic, undefined, undefined, slowCheck], undefined);
    await eq("a name with no ending takes the server's", [pic, undefined, undefined, { ok: true, name: 'get.jpg', contentType: 'image/jpeg' }], undefined);
    await eq('a script ending is left to the engine too', [item('p', { name: 'get.php', ext: 'php', kind: 'image' }), undefined, undefined, slowCheck], undefined);
    await eq('a typed name is final when the check times out', [a, real, 'mine', slowCheck], 'mine.pdf');
    await eq('a typed name is final when the server changes its mind', [a, real, 'mine.txt', { ok: true, name: 'other.pdf' }], 'mine.txt');
    await eq('a typed name with no ending still gets one', [pic, undefined, 'mine', { ok: true, name: 'get.jpg', contentType: 'image/jpeg' }], 'mine.jpg');
    await eq('a file of unknown type is still not added on a timeout', [item('u', { url: 'https://cdn.test/get', name: 'get', ext: '', kind: 'other', mime: '' }), undefined, undefined, slowCheck], 'not added');
    const odd = await save(item('o', { name: 'a:b.pdf' }), undefined, undefined, slowCheck);
    check('the row shows a name the phone can store', odd.shownName === 'a_b.pdf' && odd.given === 'a_b.pdf', JSON.stringify(odd));
  }

  console.log('a word after a dot on a media file');
  is('Track.Md', 'a.mp3', 'Track.Md.mp3');
  is('Notes.Doc', 'a.mp4', 'Notes.Doc.mp4');
  is('track.md', 'a.mp3', 'track.md');
  is('Cover.Png', 'a.jpg', 'Cover.Png');
  is('Game.Apk', 'a.mp4', 'Game.Apk');
  is('Track.Md', 'a.pdf', 'Track.Md');

  console.log('TalkBack hears Start come free');
  const sh5 = read('components/browser/BatchSheet.tsx');
  check('announced when the hold ends, and only when Start works', /wasHeld\.current && !gate\.held && !doesntFit && !save\.blocked\) AccessibilityInfo\.announceForAccessibility\(foundTray\.startReady\)/.test(sh5));
  check('with its own words', copy.foundTray.startReady === 'Start is ready.');

  console.log('what stays next to Start');
  const calm = { blocked: false, doesntFit: false, held: false, installers: false, unchecked: 0, mobile: false };
  const pinned = (over) => b.pinnedReason?.({ ...calm, ...over });
  check('nothing to say pins nothing', pinned({}) === null);
  check('a folder that cannot be written comes first', pinned({ blocked: true, doesntFit: true, installers: true }) === 'folder');
  check('then no space', pinned({ doesntFit: true, held: true, installers: true }) === 'space');
  check('then why Start waits', pinned({ held: true, installers: true, mobile: true }) === 'checking');
  check('then the installer warning', pinned({ installers: true, unchecked: 2, mobile: true }) === 'installer');
  check('then files nobody could check, then mobile data', pinned({ unchecked: 1, mobile: true }) === 'unchecked' && pinned({ mobile: true }) === 'mobile');
  const src = read('components/browser/BatchSheet.tsx');
  const footer = src.slice(src.indexOf('const actions = ('), src.indexOf('return (\n    <FloatingSheet'));
  check('it sits in the pinned part, above the buttons', /<NoteRow[^>]*text=\{pinnedText\}/.test(footer) && footer.indexOf('pinnedText}') < footer.indexOf('<Button'));
  for (const [kind, what] of [['checking', 'foundTray.checking'], ['unchecked', 'foundTray.unchecked'], ['mobile', 'mobileNote'], ['installer', 'banners.browser.installer']]) {
    check(`the list does not repeat the pinned ${kind} line`, new RegExp(`pinned !== '${kind}'`).test(src.slice(src.indexOf('<FloatingSheet'))), what);
  }

  console.log('the folder of a batch');
  const refusedRun = await b.runBatch(many(3), async (i) => (i.id === 'f1' ? { ok: false, code: 'PERMISSION' } : { ok: true }));
  check('a refused folder is told apart from other failures', refusedRun.folderRefused === true && (await b.runBatch(many(1), async () => ({ ok: false, code: 'NETWORK' }))).folderRefused === false);
  check('the sheet leaves remembering to whoever adds', !/save\.remember\(\)/.test(read('components/browser/BatchSheet.tsx')));
  {
    // The browser's own batch add, run with one answer for every file, then whatever its Retry does.
    const { transpileModule, ScriptTarget } = require('typescript');
    const src = read('app/browser.tsx');
    const body = src.slice(src.indexOf('  const runBatchFor = useCallback('), src.indexOf('  // Straight from the ticked rows to the queue'));
    const batchDeps = {
      runAllowingDevice: b.runAllowingDevice, foundTray: copy.foundTray, endNote() {}, openTransfers() {}, setTrayOpen() {},
      batchJournal: { begin: () => ({ added() {}, end() {} }) },
    };
    const tryBatch = async (code) => {
      const seen = { starts: 0, remembered: 0, sheet: null, names: null, notice: null };
      const deps = {
        useCallback: (f) => f, page: null, downloadHeaders: null, probeUrl: null, startDownload: null, getBrowserPrefs: () => ({}), sanitizeFileName: clean,
        ...batchDeps, say: (n) => { seen.notice = n; }, startBatchFile: async () => { seen.starts++; return code ? { ok: false, code } : { ok: true }; },
        statsOption: () => ({}), browserTag: () => '', haptic() {}, notices: copy.notices, tabData: new Map(), activeId: 't', patch() {}, noteRefused: b.noteRefused,
        allowDeviceText: () => '', ALLOW_DEVICE_LABEL: 'Allow',
        screenUp: { current: true }, setRetryNames: (n) => { seen.names = n; }, setRetryAllowed: (a) => { seen.allowed = a; }, setBatchItems: (i) => { seen.sheet = i; },
      };
      const run = new Function(...Object.keys(deps), transpileModule(body, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText + '\nreturn runBatchFor;')(...Object.values(deps));
      await run(many(2), false, { f0: 'mine.pdf' }, { folder: '/x' }, ['nas.test:8080'], () => { seen.remembered++; });
      seen.notice.onAction?.();
      await new Promise((r) => setImmediate(r));
      return seen;
    };
    // A file on a device, and a page that may be left while the batch still runs.
    const onDevice = async (leave) => {
      const { newFilesView, afterBatch } = await import('../components/browser/foundList.ts');
      const nas = item('nas', { url: 'http://nas.test:8080/a.pdf' });
      const tab = { files: newFilesView() };
      const deps = {
        useCallback: (f) => f, page: null, downloadHeaders: null, probeUrl: null, startDownload: null, getBrowserPrefs: () => ({}), sanitizeFileName: clean,
        ...batchDeps, say() {}, statsOption: () => ({}), browserTag: () => '', haptic() {}, notices: copy.notices,
        startBatchFile: async () => {
          // What the screen does when a tab shows another page.
          if (leave) Object.assign(tab, { files: newFilesView(), refusedDevices: undefined });
          return { ok: false, code: 'LAN_ADDRESS' };
        },
        tabData: new Map([['t', tab]]), activeId: 't', patch: (_, change) => change(tab), updateFilesView: (_, files) => { tab.files = files; },
        noteRefused: b.noteRefused, afterBatch, allowDeviceText: () => '', ALLOW_DEVICE_LABEL: 'Allow',
      };
      await new Function(...Object.keys(deps), transpileModule(body, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText + '\nreturn runBatchFor;')(...Object.values(deps))([nas], false, {}, {});
      return tab.refusedDevices;
    };
    check('the page keeps why a file on a device was not added', (await onDevice(false))?.['http://nas.test:8080/a.pdf'] === 'nas.test:8080');
    check('a page opened while the batch ran gets no links of the one before', (await onDevice(true)) === undefined, await onDevice(true));
    const good = await tryBatch(null);
    check('a folder is remembered once an add was accepted', good.remembered === 1, good);
    const refused = await tryBatch('PERMISSION');
    check('a refused folder is not remembered', refused.remembered === 0, refused.remembered);
    check('its Retry opens the sheet again to choose, with the names kept', refused.starts === 2 && refused.sheet?.length === 2 && refused.names?.f0 === 'mine.pdf', refused);
    check('and the devices already allowed', JSON.stringify(refused.allowed) === '["nas.test:8080"]' && /setRetryNames\(undefined\);\s*setRetryAllowed\(NO_DEVICES\);\s*setBatchItems\(items\)/.test(src) && /runBatchFor\(items, queued, names, to, retryAllowed, accepted\)/.test(src), refused.allowed);
    const offline = await tryBatch('NETWORK');
    check('another failure is not remembered and Retry runs again', offline.remembered === 0 && offline.starts === 4 && offline.sheet === null, offline);
  }

  console.log('a check that only timed out');
  const slow = { ok: false, code: 'INTERNAL', debugMessage: 'That took too long. Try again.' };
  const tryStart = async (answer, name) => {
    const calls = [];
    const res = await startFound({ headersFor: async () => ({}), probeUrl: async () => answer, startDownload: async (u, o) => { calls.push(o); return { ok: true, id: u }; } }, { url: 'https://slow.test/a.jpg', pageUrl: '', userAgent: '' }, {}, undefined, name && { name });
    return { res, calls };
  };
  const timedOut = await tryStart(slow, 'Holiday.jpg');
  check('a file of known type is added under the name shown', timedOut.res.ok && timedOut.calls.length === 1 && timedOut.calls[0].name === 'Holiday.jpg', timedOut);
  check('a file of unknown type is not', !(await tryStart(slow, undefined)).res.ok);
  for (const code of ['NETWORK', 'LINK_REFUSED', 'BLOCKED', 'AUTH_REQUIRED', 'LAN_ADDRESS', 'LOCAL_REDIRECT', 'NOT_A_FILE', 'HTTP_STATUS', 'INTERNAL']) {
    const got = await tryStart({ ok: false, code, debugMessage: 'no' }, 'Holiday.jpg');
    check(`${code} still stops the download`, !got.res.ok && got.calls.length === 0);
  }
  check('the words are the engine\'s own', read('native/maglev-core/src/engine.rs').includes('"' + slow.debugMessage + '"') && read('components/browser/startFound.ts').includes("'" + slow.debugMessage + "'"));
  check('the queue names files with the sheet\'s names', /startBatchFile\(deps, plan, item, allowLan, sanitizeFileName\)/.test(read('app/browser.tsx')) && /queueNaming\(item, plan\.names, /.test(read('components/browser/startBatch.ts')) && /naming\.suggest,\s*naming\.ifSlow,/.test(read('components/browser/startBatch.ts')));

  console.log('a batch from devices on your network');
  const nas = [1, 2, 3].map((n) => item(`n${n}`, { url: `http://nas.test:8080/f${n}.pdf` }));
  const other = item('o', { url: 'http://box.test/o.pdf' });
  const web = item('w', { url: 'https://site.test/w.pdf' });
  const down = item('x', { url: 'https://down.test/x.pdf' });
  let asked = [];
  const device = async (i, allowLan) => {
    asked.push([i.id, allowLan]);
    if (i.id === 'x') return { ok: false, code: 'NETWORK' };
    return i.id === 'w' || allowLan ? { ok: true } : { ok: false, code: 'LAN_ADDRESS' };
  };
  const allowedNow = () => asked.filter(([, lan]) => lan).map(([id]) => id).sort().join();
  const first = await b.runAllowingDevice([...nas, other, web, down], [], device);
  check('nothing is allowed before a tap', asked.length === 6 && allowedNow() === '');
  check('the first refused device is the one offered, with its port', first.deviceToAllow?.name === 'nas.test:8080', JSON.stringify(first.deviceToAllow));
  asked = [];
  const tap1 = [first.deviceToAllow.address];
  const second = await b.runAllowingDevice(first.failed, tap1, device);
  check('the tap retries every failed file and allows that device only', asked.length === 5 && allowedNow() === 'n1,n2,n3' && second.added === 3, asked);
  check('then the next refused device is offered', second.deviceToAllow?.name === 'box.test', JSON.stringify(second.deviceToAllow));
  asked = [];
  const third = await b.runAllowingDevice(second.failed, [...tap1, second.deviceToAllow.address], device);
  check('its own tap adds its files', allowedNow() === 'o' && third.added === 1 && third.deviceToAllow === null);
  check('a file that failed for another reason is still there to retry', third.failed.map((i) => i.id).join() === 'x');
  check('the first device stays allowed for the batch', await (async () => { asked = []; await b.runAllowingDevice([...nas, other], [...tap1, second.deviceToAllow.address], device); return allowedNow() === 'n1,n2,n3,o'; })());

  // The link to a device, the devices allowed so far, and whether the engine is told it may use it.
  const nameOf = async (url, allowed = []) => (await b.runAllowingDevice([item('q', { url })], allowed, async () => ({ ok: false, code: 'LAN_ADDRESS' }))).deviceToAllow?.name;
  const mayUse = async (url, tapped) => {
    const allowed = [(await b.runAllowingDevice([item('q', { url: tapped })], [], async () => ({ ok: false, code: 'LAN_ADDRESS' }))).deviceToAllow.address];
    let got = null;
    await b.runAllowingDevice([item('r', { url })], allowed, async (_, lan) => { got = lan; return { ok: true }; });
    return got;
  };
  check('another port of an allowed device is not allowed', (await mayUse('http://nas.test:9000/a', 'http://nas.test:8080/a')) === false && (await mayUse('http://nas.test/a', 'http://nas.test:8080/a')) === false);
  check('nor is its other usual port', (await mayUse('https://nas.test/a', 'http://nas.test/a')) === false);
  check('the same port written out is the same device', (await mayUse('http://NAS.test:80/b', 'http://nas.test/a')) === true);
  check('the usual port is not named', (await nameOf('http://nas.test:80/a')) === 'nas.test' && (await nameOf('https://nas.test:443/a')) === 'nas.test');
  check('a port that is usual for the other kind of link is', (await nameOf('http://nas.test:443/a')) === 'nas.test:443' && (await nameOf('https://nas.test:80/a')) === 'nas.test:80');
  check('a second port of an allowed device is always named', (await nameOf('https://nas.test/a', ['nas.test:80'])) === 'nas.test:443');
  check('an IPv6 device keeps its brackets', (await nameOf('http://[fd00::5]:8080/a')) === '[fd00::5]:8080' && (await nameOf('http://[fd00::5]/a')) === '[fd00::5]');
  check('a sign-in name in the link is not the device', (await nameOf('http://bank.test@nas.test/a')) === 'nas.test' && (await nameOf('http://u:p@x@nas.test:81/a')) === 'nas.test:81');
  check('a backslash ends the host, as it does for the engine', (await nameOf('http://nas.test\\@bank.test/a')) === 'nas.test');
  check('a device refused again is asked about again, never left unexplained', (await nameOf('http://nas.test/a', ['nas.test:80'])) === 'nas.test');
  const offline = await b.runAllowingDevice([web], [], async () => ({ ok: false, code: 'NETWORK' }));
  check('other failures offer nothing', offline.deviceToAllow === null && Object.keys(offline.refused).length === 0);
  const probes = [];
  const sends = [];
  await startFound({ headersFor: async () => ({}), probeUrl: async (u, o) => { probes.push(o); return { ok: true, name: 'f.pdf' }; }, startDownload: async (u, o) => { sends.push(o); return { ok: true, id: u }; } }, { url: nas[0].url, pageUrl: '', userAgent: '' }, { allowLan: true });
  check('the permission goes to the check and the download', probes[0].allowLan === true && sends[0].allowLan === true);
  const dc = await import('../utils/downloadCopy.ts');
  check('the question names the device', dc.allowDeviceText('nas.test:8080') === "nas.test:8080 is a device on your network. If it's your own server, allow this device. Only do this for devices you trust.");
  const scr8 = read('app/browser.tsx');
  check('one notice: the summary, the reason and the button', /\[done, allowDeviceText\(ask\.name\)\]/.test(scr8) && /message: question,/.test(scr8) && /actionLabel: ALLOW_DEVICE_LABEL/.test(scr8));
  check('the tap adds that device to the ones allowed for the batch', /runBatchFor\(result\.failed, queued, names, to, \[\.\.\.allowed, ask\.address\], accepted\)/.test(scr8));
  // The Files list clears what was allowed before it opens the sheet; only a Retry of the same batch hands it on.
  check('a new batch starts with nothing allowed', /onDownloadSelected=\{openBatch\}/.test(scr8) && (scr8.match(/setBatchItems\((?!null)/g) ?? []).length === 2 && /const NO_DEVICES: readonly string\[\] = \[\];/.test(scr8) && /allowed: readonly string\[\] = \[\]/.test(scr8));

  console.log('the reason once the question is gone');
  check('each refused file comes back with its device', first.refused[nas[0].url] === 'nas.test:8080' && first.refused[other.url] === 'box.test' && !(web.url in first.refused) && !(down.url in first.refused), JSON.stringify(first.refused));
  check('a file added after the tap has none', !(nas[0].url in second.refused) && second.refused[other.url] === 'box.test');
  const kept = b.noteRefused({ 'https://old.test/a': 'old.test', [nas[0].url]: 'nas.test:8080' }, nas, {});
  check('a new try replaces what was noted for its files only', JSON.stringify(kept) === JSON.stringify({ 'https://old.test/a': 'old.test' }), JSON.stringify(kept));
  check('the Files list says why', copy.foundTray.needsOk('nas.test:8080') === "Needs your OK. It's on nas.test:8080, a device on your network.");
  check('on the row, and to a screen reader', (read('components/browser/FoundRow.tsx').match(/foundTray\.needsOk\(device\)/g) ?? []).length === 2 && /refused=\{data\.refusedDevices\}/.test(scr8));

  console.log('wiring');
  const tray = ['FoundTray.tsx', 'FoundRows.tsx', 'FoundRow.tsx', 'FoundChips.tsx', 'FoundFilterSheet.tsx', 'useFoundList.ts'].map((n) => read('components/browser/' + n)).join('\n');
  const scr = read('app/browser.tsx');
  const sheet = read('components/browser/BatchSheet.tsx');
  check('a long press selects (it no longer copies)', /onLongPress/.test(tray) && /setPicked\(new Set\(\[item\.id\]\)\)/.test(tray) && !/copyLink\(item\)/.test(tray));
  check('the tray offers Select all and Download (N)', /foundTray\.selectAll/.test(tray) && /foundTray\.downloadN/.test(tray));
  check('the tray can copy a link from the selection bar', /foundTray\.copyLink/.test(tray));
  check('the tray hands the picked rows to the screen', /onDownloadSelected/.test(tray) && /onDownloadSelected=/.test(scr));
  check('Select all takes the next files up to the limit and leaves out what the list knows better', /selectMore\(list\.shown, picked \?\? new Set\(\), list\.skip\)/.test(tray) && /selectAllIds\(/.test(read('components/browser/foundList.ts')));
  check('ticks last until Start: the tray does not drop them, the batch does', !/onDownloadSelected\(pickedItems\);/.test(tray) && /updateFilesView\(activeId, afterBatch\(filesNow, items, null\)\)/.test(scr) && /d\.files = afterBatch\(d\.files, items, result\.failed\)/.test(scr));
  check('the batch sheet checks space once for the summed size', /useDownloadAdmission\(/.test(sheet) && /batchTotals\(/.test(sheet));
  check('the batch sheet says when sizes are unknown', /foundTray\.unknownSizes|batch\.unknown/.test(sheet));
  check('the batch sheet warns about installers', /banners\.browser\.installer/.test(sheet) && /warnsInstaller\(/.test(sheet));
  check('the installer warning in the sheet comes before the list, where Start can\'t hide it', sheet.indexOf("installers && pinned !== 'installer'") > 0 && sheet.indexOf("installers && pinned !== 'installer'") < sheet.indexOf('ListFooterComponent'));
  check('each item goes through probeUrl then addDownload', /startFound\(/.test(read('components/browser/startBatch.ts')) && /probeUrl/.test(read('components/browser/startFound.ts')) && /startDownload/.test(read('components/browser/startFound.ts')));
  check('the summary notice offers Retry for failures', /batchDone\(/.test(scr) && /actionLabel:\s*['"]Retry['"]/.test(scr));
  check('the batch sheet has a pencil rename button and inline TextField', /name="pencil"/.test(sheet) && /<TextField\b/.test(sheet) && /name="check"/.test(sheet));
  check('the list is the only scroller, and draws only the rows near the screen', /<FlatList/.test(sheet) && !/ScrollView/.test(sheet) && /scroll=\{false\}/.test(sheet));
  check('the card hands its pinned part to the sheet', /footer=\{footer\}/.test(read('components/browser/FloatingSheet.tsx')));
  check('the batch sheet asks the server for names and sends what it shows', /askServer\(/.test(sheet) && /probeUrl,/.test(sheet) && /savedBatchName\(/.test(sheet) && /onStart\(list,\s*queued,\s*finalNames,\s*saveOptions\(save\.target\),\s*save\.remember\)/.test(sheet));
  check('browser forwards page and custom names into runBatchFor', /<BatchSheet\b[^>]*page=/.test(scr) && /onStart=\{\(items,\s*queued,\s*names,\s*to,\s*accepted\)\s*=>\s*void runBatchFor\(items,\s*queued,\s*names,\s*to,\s*retryAllowed,\s*accepted\)\}/.test(scr));
  check('the batch sheet shows the one Save to card', /useSaveTo\(\{ batch: true \}\)/.test(sheet) && /<SaveToCard save=\{save\}/.test(sheet));
  check('a pick is for one batch only', /saveRef\.current\.select\(null\)/.test(sheet));
  check('a folder that can\'t be written holds Start and Add to queue', (sheet.match(/disabled=\{[^}]*save\.blocked/g) ?? []).length === 2);
  check('Start stays pinned under the card, reachable with large text', /<FloatingSheet[^\n]*footer=\{/.test(sheet));
  check('each file of the batch goes where the card said', /\{ \.\.\.plan\.to, /.test(read('components/browser/startBatch.ts')) && /queued, names, to,/.test(scr));
  check('Retry keeps the names of the sheet', /runBatchFor\(result\.failed,\s*queued,\s*names,\s*to,\s*allowed,\s*accepted\)/.test(scr));
}

main().then(() => {
  if (failed) { console.error(`\n${failed} failed`); process.exit(1); }
  console.log('\nall ok');
}, (e) => { console.error(e); process.exit(1); });
