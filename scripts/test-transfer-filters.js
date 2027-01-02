#!/usr/bin/env node
// Transfers filters: link downloads must show under the filter that matches their state, and be counted the same way.
// Needs Node 22.18+ (runs the TypeScript source directly via type stripping).

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { readAndroidStrings } = require('./lib/android-strings');

process.removeAllListeners('warning');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

async function main() {
  const m = await import('../components/transfers/model.ts');
  const dl = (id, state) => ({ id, state });
  const t = (id, state, pausedBy = null) => ({ id, state, pausedBy });
  const downloads = [
    dl('a', 'resolving'),
    dl('b', 'queued'),
    dl('c', 'downloading'),
    dl('d', 'verifying'),
    dl('e', 'paused'),
    dl('f', 'finished'),
    dl('g', 'error'),
    dl('h', 'needs_link'),
  ];
  const ids = (f) => downloads.filter((x) => m.downloadMatchesFilter(x, f)).map((x) => x.id).join('');

  console.log('link downloads per filter');
  check('all shows every download', ids('all') === 'abcdefgh');
  check('downloading', ids('downloading') === 'abcd');
  check('paused', ids('paused') === 'e');
  check('done', ids('done') === 'f');
  check('errors includes needs_link', ids('errors') === 'gh');
  check('seeding has no downloads', ids('seeding') === '');
  check('every download is in exactly one non-all filter', downloads.every((x) => m.FILTERS.filter((f) => f.id !== 'all' && m.downloadMatchesFilter(x, f.id)).length === 1));

  console.log('copy states');
  const fin = (id, extra) => ({ id, state: 'finished', ...extra });
  const { camelizeKeys } = await import('../modules/maglev-engine/src/snapshotMapping.ts');
  const reset = camelizeKeys({ id: 'lost', state: 'finished', folder: '/data/Staging', copy_target_path: null, copy_failed: true });
  const restored = camelizeKeys({ ...reset, id: 'retry', copy_failed: false, copy_pending: true });
  check('reset and retry stay out of Clear finished until publication',
    m.finishedTransfers([], [reset, restored, fin('published')]).downloads.join() === 'published');
  const pend = fin('p', { copyPending: true });
  const bad = fin('q', { copyFailed: true });
  check('Finishing (copy pending) shows under downloading only', m.downloadMatchesFilter(pend, 'downloading') && !m.downloadMatchesFilter(pend, 'done') && !m.downloadMatchesFilter(pend, 'errors'));
  check('copy failed shows under errors only', m.downloadMatchesFilter(bad, 'errors') && !m.downloadMatchesFilter(bad, 'done') && !m.downloadMatchesFilter(bad, 'downloading'));

  for (const [state, pausedBy] of [['COMPLETED'], ['SEEDING'], ['PAUSED', 'seed_limit'], ['PAUSED', 'seed_metered']]) {
    const base = { ...t('saved', state, pausedBy), finished: true, totalSizeBytes: 1024, downloadedBytes: 1024 };
    const pending = { ...base, id: 'pending', copyPending: true };
    const failed = { ...base, id: 'failed', copyFailed: true };
    check(state + ' Clear finished keeps both retry records', m.finishedTransfers([pending, failed, base]).torrents.join() === 'saved');
    check(state + ' copy statuses stay out of Done', !m.matchesFilter(pending, 'done') && !m.matchesFilter(failed, 'done') &&
      m.matchesFilter(pending, 'downloading') && m.matchesFilter(failed, 'errors'));
    check(state + ' card reports Finishing until published', m.torrentStatus(pending, '—').lead === 'Finishing');
  }

  console.log('counts');
  const torrents = [t('x', 'DOWNLOADING'), t('y', 'SEEDING'), t('z', 'COMPLETED')];
  const c = m.countByFilter(torrents, downloads);
  check('all adds both lists', c.all === 11);
  check('downloading adds links', c.downloading === 5);
  check('seeding counts torrents only', c.seeding === 1);
  check('paused', c.paused === 1);
  check('done includes the seeding torrent (0.14)', c.done === 3);
  check('errors', c.errors === 2);
  check('torrent-only call still works', m.countByFilter(torrents).all === 3 && m.countByFilter(torrents).done === 2);

  // ---- debrid jobs: one row per torrent, children folded in ----
  console.log('debrid rows');
  const job = (id, phase, extra = {}) => ({ id, service: 'torbox', name: `n-${id}`, phase, cloudProgress: null, noPeers: false, files: [], totalSize: null, error: null, retryAtMs: null, stillOnService: false, addedAt: 100, ...extra });
  const file = (key, size, o = {}) => ({ key, path: key, size, chosen: true, downloadId: null, ...o });
  const kid = (id, jobId, o = {}) => ({ id, debridJobId: jobId, state: 'downloading', downloaded: 0, size: 100, downBps: 0, pausedBy: null, ...o });
  const nested = fin('nested', { debridSubfolder: 'Show/B' });
  check('Open folder prefers a saved tree over a legacy child or a pending copy',
    m.debridFolderChild([fin('old'), { ...nested, copyPending: true }, nested]) === nested);
  check('Open folder requires a completed destination', !m.debridFolderChild([pend, bad, fin('gone', { fileMissing: true })]));
  const rows = (jobs, kids) => m.splitDebridChildren(jobs, kids).rows;
  const filterOf = (j, kids = []) => m.debridFilterOf({ job: j, children: kids });

  const { MockDebrid } = await import('../modules/maglev-engine/src/MaglevMockDebrid.ts');
  const { debridSheetCopy, debridSettingsCopy } = await import('../constants/debridSettingsCopy.ts');
  check('the removal setting explains how to pick more files later', /more files later/.test(debridSettingsCopy.removeDoneSubtitle));
  const starts = [];
  let removeDone = false;
  const mock = new MockDebrid({ changed() {}, folder: () => '/d', removeDone: () => removeDone }, {
    async add(url) { starts.push(url); return { ok: true, id: String(starts.length) }; },
    tagForDebrid() {}, stateOf: () => 'finished',
  });
  mock.saveKey('torbox', 'fixture');
  const { jobId } = mock.add('magnet:?xt=urn:btih:' + '1'.repeat(40), { service: 'torbox' });
  mock.step();
  const keys = mock.snapshots()[0].files.map(f => f.key);
  mock.chooseFiles(jobId, [keys[0]]);
  mock.step();
  await Promise.resolve();
  mock.step();
  check('a retained job exposes only its two remaining files', m.remainingDebridFiles(mock.snapshots()[0]).length === 2);
  check('another pick extends the same job once', mock.chooseFiles(jobId, [keys[1]]).ok && !mock.chooseFiles(jobId, [keys[1]]).ok);
  mock.step();
  await Promise.resolve();
  check('the earlier child is untouched', starts.length === 2 && mock.snapshots()[0].files[0].downloadId === '1');
  removeDone = true;
  mock.step();
  check('a later setting change leaves the retained copy alone', mock.snapshots()[0].phase === 'done');
  const partial = job('more', 'done', { canAddFiles: true, files: [
    file('Show/A/clip.mkv', 10, { downloadId: 'child' }),
    file('Show/B/clip.mkv', 12, { chosen: false }),
    file('Show/C/clip.mkv', 7, { chosen: false, downloadId: 'running' }),
  ] });
  check('filtered choices keep the original list index', m.remainingDebridFiles(partial)[0].index === 1);
  check('additional choices exclude prior picks and existing children by full path',
    m.remainingDebridFiles(partial).map(f => f.key).join() === 'Show/B/clip.mkv');
  check('old engines, removed copies and unavailable phases cannot reopen',
    [job('old', 'done'), { ...partial, canAddFiles: false }, { ...partial, phase: 'removing' }]
      .every(j => m.remainingDebridFiles(j).length === 0));
  const split = m.splitDebridChildren([job('a', 'downloading'), job('b', 'cancelled')], [kid('c1', 'a'), kid('c2', 'b'), kid('c3', undefined)]);
  check('a job keeps its children out of the plain list', split.rows.length === 1 && split.rows[0].children.length === 1 && split.rows[0].children[0].id === 'c1');
  check('children of a cancelled or missing job are ordinary rows again', split.plain.map((x) => x.id).join() === 'c2,c3');

  const phases = { checking: 'downloading', adding: 'downloading', ask: 'paused', limit: 'errors', cloud: 'downloading', choose: 'paused', ready: 'downloading', sign_in: 'errors', failed: 'errors', done: 'done', downloading: 'downloading' };
  for (const [phase, chip] of Object.entries(phases)) check(`${phase} sits under ${chip}`, filterOf(job('x', phase)) === chip);
  check('downloading with every file paused sits under paused', filterOf(job('x', 'downloading'), [kid('a', 'x', { state: 'paused' })]) === 'paused');
  check('removing with every file in reads as done, else downloading', filterOf(job('x', 'removing'), [kid('a', 'x', { state: 'finished' })]) === 'done' && filterOf(job('x', 'removing'), [kid('a', 'x')]) === 'downloading');
  check('a debrid row never seeds', !m.debridMatchesFilter({ job: job('x', 'done'), children: [] }, 'seeding'));

  const dr = rows([job('p', 'downloading'), job('q', 'done'), job('r', 'failed')], [kid('k1', 'p'), kid('k2', 'p', { state: 'finished' })]);
  const cd = m.countByFilter(torrents, downloads, dr);
  check('every job counts once, its children not at all', cd.all === 11 + 3 && cd.downloading === 5 + 1 && cd.done === 3 + 1 && cd.errors === 2 + 1);
  check('finishedTransfers lists done jobs', m.finishedTransfers(torrents, downloads, dr).debrid.join() === 'q');

  const sortDesc = { key: 'recent', dir: 'desc' };
  const merged = m.mergeTransfers([], [], sortDesc, rows([job('p', 'cloud', { addedAt: 5 }), job('q', 'cloud', { addedAt: 9 })], []));
  check('keys are b:<jobId>, newest first', merged.map((i) => i.key).join() === 'b:q,b:p' && merged.every((i) => i.kind === 'debrid'));
  const bySize = m.mergeTransfers([], [], { key: 'size', dir: 'asc' }, rows([job('big', 'ready', { totalSize: 900, files: [file('f', 900)] }), job('small', 'ready', { totalSize: 10, files: [file('g', 10)] })], []));
  check('size sort reads the job', bySize.map((i) => i.row.job.id).join() === 'small,big');

  const total = m.debridTotals(job('t', 'downloading', { files: [file('a', 60), file('b', 40), file('c', 500, { chosen: false })] }), [kid('1', 't', { downloaded: 30, downBps: 10 }), kid('2', 't', { downloaded: 20, downBps: 10 })]);
  check('totals use the chosen files and sum the downloads', total.size === 100 && total.downloaded === 50 && total.downBps === 20 && total.eta === 2.5);

  const st = (j, kids = []) => m.debridStatus({ job: j, children: kids }, '3 min', {}, { nowMs: 0 });
  for (const phase of ['done', 'removing']) {
    const row = (flags) => ({ job: job('group', phase), children: [
      kid('one', 'group', { state: 'finished' }), kid('two', 'group', { state: 'finished', ...flags }),
    ] });
    for (const flag of ['copyPending', 'copyFailed']) {
      const r = row({ [flag]: true });
      const failed = flag === 'copyFailed';
      check(phase + ' retains a group with ' + flag, !m.finishedTransfers([], [], [r]).debrid.length &&
        m.debridFilterOf(r) === (failed ? 'errors' : 'downloading') &&
        m.debridBar(r).tone === (failed ? 'error' : 'download') &&
        (failed ? m.debridStatus(r).tone === 'danger' : m.debridStatus(r).lead === 'Finishing'));
    }
    check(phase + ' clears after the last verified copy', m.finishedTransfers([], [], [row({})]).debrid[0] === 'group');
  }
  check('cloud says fetching with a percent and via', st(job('x', 'cloud', { cloudProgress: 0.42 })).text === 'TorBox is fetching it · 42% · via TorBox');
  check('cloud with no seeds says nobody shares it', st(job('x', 'cloud', { noPeers: true })).lead === "TorBox can't find anyone sharing this yet");
  check('a copy waiting for its owner to pick files says where to pick', st(job('x', 'cloud', { service: 'realdebrid', error: { code: 'DEBRID_CHOOSE_ON_SERVICE', message: '' } })).lead === 'Choose the files on Real-Debrid first');
  check('choose says Choose files', st(job('x', 'choose', { files: [file('a', 1), file('b', 1)] })).lead === 'Ready on TorBox · Choose files');
  check('a waiting job with no link yet says Getting a link', st(job('x', 'downloading')).lead === 'Getting a link from TorBox');
  check('a file waiting for a fresh link says so', st(job('x', 'downloading', { files: [file('a', 100)] }), [kid('1', 'x', { state: 'needs_link' })]).lead === 'Getting a fresh link from TorBox');
  const flowing = st(job('x', 'downloading', { files: [file('a', 100)] }), [kid('1', 'x', { downloaded: 25, downBps: 5e6 })]);
  check('downloading shows time left, percent and the speed', flowing.lead === '3 min left' && flowing.pct === '25%' && flowing.slot === 'speed' && /via TorBox/.test(flowing.amount));
  check('sign_in and limit read from the table', st(job('x', 'sign_in')).lead === 'Sign in to TorBox again' && st(job('x', 'limit')).lead === 'Your TorBox account is full');
  check('failed reads the error code', st(job('x', 'failed', { error: { code: 'DEBRID_PLAN', message: '' } })).lead === "Your TorBox plan doesn't allow this");
  check('a TorBox plan that apps cannot use has its own title, and the size cap its own', st(job('x', 'failed', { error: { code: 'DEBRID_PLAN_NO_APPS', message: '' } })).lead === "Your TorBox plan can't be used from apps" && st(job('x', 'failed', { error: { code: 'DEBRID_TOO_LARGE', message: '' } })).lead === 'Too big for your TorBox plan');
  check('a busy service says when it tries again', st(job('x', 'cloud', { error: { code: 'DEBRID_UNAVAILABLE', message: '' }, retryAtMs: 120_000 })).lead === "TorBox isn't answering. Trying again in 2 min.");
  check('done says Downloaded', st(job('x', 'done')).lead === 'Downloaded');
  check('the line never pulses or trails dots', ['checking', 'adding', 'cloud', 'ready', 'removing'].every((p) => !/…|\.\.\./.test(st(job('x', p)).text)));

  const acts = (j, kids = []) => m.debridActions({ job: j, children: kids }).map((a) => a.kind).join();
  check('ask offers fetch, maglev, remove', acts(job('x', 'ask')) === 'fetch,maglev,remove');
  for (const phase of ['limit', 'sign_in', 'failed']) {
    const interrupted = job('extended', phase, { retainedSelection: true, error: { code: 'DEBRID_GONE' } });
    check(phase + ' never offers a whole torrent over a retained selection', !acts(interrupted).includes('maglev'));
    check(phase + ' preserves a prior child even after Send again',
      !acts({ ...interrupted, retainedSelection: false }, [kid('1', 'extended', { state: 'finished' })]).includes('maglev'));
  }
  check('limit offers try again and maglev', acts(job('x', 'limit')).startsWith('retry,maglev'));
  check('cloud offers maglev and remove', acts(job('x', 'cloud')) === 'maglev,remove');
  check('choose offers choose files and download all', acts(job('x', 'choose')).startsWith('chooseFiles,downloadAll'));
  check('downloading offers pause, then resume once every file is paused', acts(job('x', 'downloading'), [kid('1', 'x')]) === 'pause,remove' && acts(job('x', 'downloading'), [kid('1', 'x', { state: 'paused' })]) === 'resume,remove');
  check('sign_in offers sign in and maglev', acts(job('x', 'sign_in')).startsWith('signIn,maglev'));
  check('a gone torrent offers send again', acts(job('x', 'failed', { error: { code: 'DEBRID_GONE', message: '' } })) === 'resend,maglev,remove');
  check('both new plan errors still offer Download directly', ['DEBRID_PLAN_NO_APPS', 'DEBRID_TOO_LARGE'].every((c) => acts(job('x', 'failed', { error: { code: c, message: '' } })) === 'maglev,remove'));
  check('a bad magnet only offers remove', acts(job('x', 'failed', { error: { code: 'INVALID_SOURCE', message: '' } })) === 'remove');
  check('done offers open and share for one file, Open folder for several, then remove', acts(job('x', 'done'), [kid('1', 'x', { state: 'finished' })]) === 'open,share,remove' && acts(job('x', 'done'), [kid('1', 'x', { state: 'finished' }), kid('2', 'x', { state: 'finished' })]) === 'openFolder,remove');
  const btn = (j, kids = []) => m.debridRowButton({ job: j, children: kids })?.kind ?? null;
  check('a row button shows while working, when a choice is due, and when done; a stopped row has none', btn(job('x', 'downloading'), [kid('1', 'x')]) === 'pause' && btn(job('x', 'choose')) === 'chooseFiles' && btn(job('x', 'done'), [kid('1', 'x', { state: 'finished' })]) === 'open' && ['ask', 'limit', 'sign_in', 'failed', 'cloud', 'removing'].every((p) => btn(job('x', p)) === null));
  check('a finished torrent of many files offers Open folder', m.debridActions({ job: job('x', 'done'), children: [kid('1', 'x', { state: 'finished' }), kid('2', 'x', { state: 'finished' })] })[0].label === 'Open folder');
  check('every debrid status line starts with the cloud', ['checking', 'cloud', 'ask', 'done', 'failed'].every((p) => st(job('x', p)).cloud === true));
  check('an offline job reads Waiting for a connection', st(job('x', 'downloading', { files: [file('a', 100)] }), [kid('1', 'x', { state: 'paused', pausedBy: 'offline' })]).lead === 'Waiting for a connection');
  const kotlin = (file) => require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine', file + '.kt'), 'utf8');
  const host = kotlin('EngineHost');
  const accounts = kotlin('debrid/DebridAccounts');
  const refresh = accounts.split('fun refreshAccount(')[1].split('fun syncBadMarks(')[0];
  check('account refresh captures the sign-in before inspecting the saved key and guards the reply',
    /sessions\.getValue\(service\)\.refresh\(\{\s*if \(!DebridTokenStore\.hasKey\(c, service\)\)[\s\S]*nativeDebridAccount\(service\.wire\)[\s\S]*\}\) \{ res ->[\s\S]*rememberAccount\(c, service, res\)[\s\S]*setBad\(c, service\)/.test(refresh) &&
    /fun <T> refresh\([^\n]+\{\s*val started = capture\(\)\s*return publish\(started, request\(\), save\)/.test(accounts) &&
    /@Synchronized\s+fun <T> publish\([^\n]+\s*if \(started != revision\) null else reply\.also\(save\)/.test(accounts));
  check('the poll guards account cache updates across native work',
    /val revisions = DebridAccounts\.captureRevisions\(\)[\s\S]{0,200}val raw = call \{ NativeCore\.nativeListTorrents\(\) \}[\s\S]*syncBadMarks\(it, res, revisions\)/.test(host) &&
    /sessions\.getValue\(s\)\.publish\(revisions\.getValue\(s\), a\) \{ account ->[\s\S]*setBad\(c, s\)[\s\S]*keepPlan\(c, s, it\)/.test(accounts));
  for (const entry of ['debrid/DebridModulePart', 'share/ShareDebrid']) {
    check(entry + ' binds the staged tree before submission',
      /StorageManager.debridFolder[\s\S]*nativeAddDebridTorrent/.test(kotlin(entry)));
  }
  check('both copy status and delivery resolve the admitted tree and delivery checks permission',
    host.split('StorageManager.debridTree(c, folder, fallback)').length === 2 &&
    /val stagingTree = progress\?\.tree \?:[^\n]+\n\s+stagedDownloadTree\(c, d, id, it, downloads\)/.test(host) &&
    host.includes('val treeStr = stagedDownloadTree(c, d, id, folder, downloads) ?: continue') &&
    /if \(!SafStorageManager\.hasPersistedPermission\(c, tree\) \|\| [^\n]+\n\s+SafStorageManager\.CopyOutcome\(SafStorageManager\.FOLDER_GONE/.test(host));
  check('a detached child keeps its destination for status, migration, retry and Open folder',
    host.includes('["debrid_batch_id"]') && (host.match(/debridBatchId\(/g) || []).length >= 6);
  const dc = await import('../utils/debridCopy.ts');
  check('recovery text never suggests restarting the whole torrent over earlier files',
    ['DEBRID_PLAN', 'DEBRID_QUOTA', 'DEBRID_REFUSED', 'DEBRID_UNKNOWN', 'DEBRID_PLAN_NO_APPS'].every(code => {
      const copy = dc.debridErrorCopy(code, 'torbox', { allowDirect: false });
      return !copy.actions.includes('downloadWithMaglev') && !/directly/.test(copy.body);
    }) && !/directly/.test(dc.debridDetailCopy.askBody('torbox', false)));
  check('local removal of an extended selection leaves the service copy alone',
    dc.debridRemoveNote({ service: 'torbox', phase: 'downloading', addedByMaglev: true, retainedSelection: true }) === 'The copy stays on TorBox.');
  check('the Remove note says whether the service keeps its copy', dc.debridRemoveNote({ service: 'torbox', phase: 'cloud', addedByMaglev: false }) === 'Maglev will leave any existing copy on TorBox.' && dc.debridRemoveNote({ service: 'torbox', phase: 'cloud', addedByMaglev: true }) === "Maglev also tries to remove it from TorBox if the account matches." && dc.debridRemoveNote({ service: 'torbox', phase: 'cloud' }) === null);
  check('Premiumize removal leaves both files and folders on the account',
    /files and folders stay/i.test(dc.debridRemoveNote({ service: 'premiumize', phase: 'cloud', addedByMaglev: true })));
  check('Premiumize leaves cloud folders alone and makes no claim about a cached copy',
    dc.debridRemoveNote({ service: 'premiumize', phase: 'ready', addedByMaglev: false }) === null &&
    /folders stay/.test(dc.debridRemoveNote({ service: 'premiumize', phase: 'cloud', addedByMaglev: true })));
  check('Premiumize cleanup is best effort and unknown ownership is explicit',
    /try/.test(dc.debridRemoveNote({ service: 'premiumize', phase: 'cloud', addedByMaglev: true })) &&
    /may/.test(dc.debridDetailCopy.stillOnService('premiumize')) &&
    /check/i.test(dc.debridRemoveNote({ service: 'premiumize', phase: 'failed', addedByMaglev: false })));
  check('Settings explains that Premiumize and Debrid-Link retain remote copies',
    /doesn't apply to Premiumize or Debrid-Link/.test(debridSettingsCopy.removeDoneSubtitle) &&
    /Copies stay in those accounts/.test(debridSettingsCopy.removeDoneSubtitle));
  check('Settings describes best-effort cleanup of owned transfers', /tries.*Maglev added/i.test(debridSettingsCopy.removeDoneSubtitle));
  check('Premiumize shows known limits including zero and omits missing values',
    debridSheetCopy.limits?.(0.42, 0) === 'Fair use 42% used · 0 booster points' &&
    debridSheetCopy.limits?.(0, null) === 'Fair use 0% used' &&
    debridSheetCopy.limits?.(undefined, 1) === '1 booster point' &&
    debridSheetCopy.limits?.(null, null) === '');
  {
    const say = (code, service = 'alldebrid') => dc.accountCheckCopy?.(code, service) ?? { title: '', body: '' };
    check('a saved key the service wants confirmed says to open the email', /confirm this sign-in/.test(say('DEBRID_CONFIRM').title) && /email/.test(say('DEBRID_CONFIRM').body));
    check('a saved key on a refused network says which network to leave', /doesn't allow this network/.test(say('DEBRID_NETWORK_REFUSED').title) && /VPN/.test(say('DEBRID_NETWORK_REFUSED').body));
    {
      const vpn = ['alldebrid', 'realdebrid'].map((s) => dc.accountCheckCopy?.('DEBRID_NETWORK_REFUSED', s, { vpnOnly: true })?.body ?? '');
      check('with VPN only on, a refused network does not ask for the VPN to be turned off', vpn.every((b) => /Only download over a VPN/.test(b) && !/turn off your VPN/i.test(b)));
      // A sign-in has nothing to download.
      check('the VPN only words for an account do not offer a download', vpn.every((b) => b && !/download it|directly/i.test(b)));
    }
    // The words for a torrent ("remove it here and add it again") make no sense for an account.
    check('any other answer about a saved key offers another check and a new sign-in', ['torbox', 'alldebrid', 'realdebrid', 'offcloud', 'premiumize', 'debridlink'].every((s) =>
      ['DEBRID_UNKNOWN', 'DEBRID_PLAN', 'SOMETHING_NEW'].every((code) => /account/.test(say(code, s).title) && /check again/i.test(say(code, s).body) && /sign in again/i.test(say(code, s).body) && !/torrent/i.test(say(code, s).body))));
  }
  check('Premiumize limits do not assume a full download queue', /fair-use/.test(dc.debridErrorCopy('DEBRID_LIMIT', 'premiumize').body));
  check('an unclear Premiumize response asks to check the account before resending',
    !dc.debridErrorCopy('DEBRID_UNKNOWN', 'premiumize').actions.includes('tryAgain') &&
    /account/.test(dc.debridErrorCopy('DEBRID_UNKNOWN', 'premiumize').body));
  check('the warning includes possible copies from earlier accounts', dc.debridDetailCopy.stillOnService('torbox') === 'A copy may still be on TorBox. Check the account you used.');
  check('a retained Premiumize selection never offers remote cleanup',
    dc.debridRemoveNote({ service: 'premiumize', phase: 'downloading', addedByMaglev: true, retainedSelection: true }) === 'The copy stays on Premiumize.');
  check('Debrid-Link Remove note depends on evidence of a remote copy',
    dc.debridRemoveNote({ service: 'debridlink', phase: 'checking', addedByMaglev: true, onService: false }) === null &&
    dc.debridRemoveNote({ service: 'debridlink', phase: 'downloading', addedByMaglev: true, onService: true }) === 'A copy may still be on Debrid-Link. Check the account you used.' &&
    dc.debridRemoveNote({ service: 'debridlink', phase: 'done', retainedSelection: true }) === 'The copy stays on Debrid-Link.');
  const uncertain = dc.debridErrorCopy('DEBRID_UNKNOWN', 'premiumize', { allowDirect: false });
  check('an uncertain Premiumize selection cannot resubmit or start a second download',
    uncertain.actions.length === 1 && uncertain.actions[0] === 'remove' && /account/.test(uncertain.body));
  check('no debrid word says Maglev for the phone path', !/Download with Maglev|Use Maglev|This phone/.test(JSON.stringify([dc.debridErrorCopy('DEBRID_PLAN', 'torbox'), dc.debridActionLabel('maglev', 'torbox'), dc.debridDetailCopy.askBody('torbox')])));
  check('the 10 GB cap is named only for a Free plan', /10 GB/.test(dc.debridErrorCopy('DEBRID_TOO_LARGE', 'torbox', { freePlan: true }).body) && !/10 GB/.test(dc.debridErrorCopy('DEBRID_TOO_LARGE', 'torbox').body) && !/10 GB/.test(dc.debridErrorCopy('DEBRID_TOO_LARGE', 'torbox', { freePlan: false }).body));
  check('the no-apps body says what to do', /directly/.test(dc.debridErrorCopy('DEBRID_PLAN_NO_APPS', 'torbox').body) && /paid/.test(dc.debridErrorCopy('DEBRID_PLAN_NO_APPS', 'torbox').body));
  check('debrid service names do not carry Experimental tags',
    ['torbox', 'alldebrid', 'realdebrid', 'offcloud', 'premiumize', 'debridlink'].every((s) =>
      !!dc.DEBRID_NAMES[s] && !/Experimental/.test(dc.DEBRID_NAMES[s])));
  for (const [svc, name] of [['alldebrid', 'AllDebrid'], ['offcloud', 'Offcloud']]) {
    const sent = job('x', 'ask', { service: svc, onService: true, addedByMaglev: false });
    const body = dc.debridDetailCopy.askBody(svc, true, true);
    check(`${name}: the question says a copy is there already and stays`,
      st(sent).lead === `${name} has this, but it isn't ready yet` && /already on your/.test(body) && /will leave it there/.test(body) && !/can fetch it for you/.test(body));
    check(`${name}: no button offers to fetch what is already there`,
      m.debridActions({ job: sent, children: [] }).map((a) => a.label).join() === `Wait for ${name},Download directly,Remove`);
    check(`${name}: Remove and Download directly say such a copy stays`,
      /will leave any existing copy/.test(dc.debridRemoveNote(sent)) && /may stay/.test(dc.debridDetailCopy.handedMayStay?.(svc)));
    check(`${name}: Remove takes off the copy Maglev added`, /tries to remove it/.test(dc.debridRemoveNote({ ...sent, addedByMaglev: true })));
  }
  check('TorBox still offers to fetch what it does not have', st(job('x', 'ask', { onService: false })).lead === "TorBox doesn't have this yet" && m.debridActions({ job: job('x', 'ask', { onService: false }), children: [] })[0].label === 'Fetch it on TorBox');
  check('Remove says nothing about a copy before anything was sent', dc.debridRemoveNote({ service: 'torbox', phase: 'ask', addedByMaglev: false, onService: false }) === null);
  check('the removal setting names the one service it does not apply to',
    /doesn't apply to Premiumize/.test(debridSettingsCopy.removeDoneSubtitle) && !/AllDebrid|Offcloud/.test(debridSettingsCopy.removeDoneSubtitle));
  check('a create without an answer says when Maglev checks',
    st(job('x', 'adding', { addCheckAtMs: 60_000, retryAtMs: 5_000, error: { code: 'DEBRID_UNAVAILABLE', message: '' } })).lead === 'Waiting to hear from TorBox. Checking in 1 min.');
  const quota = job('x', 'limit', { error: { code: 'DEBRID_QUOTA', message: '' } });
  check('a used allowance has its own words on the row, a full account keeps its own',
    st(quota).lead === "You've used today's TorBox download allowance" &&
    st(job('x', 'limit', { error: { code: 'DEBRID_LIMIT', message: '' } })).lead === 'Your TorBox account is full');
  check('a cancel that waits says for what', st(job('x', 'removing', { waitingForAnswer: true })).lead === 'Waiting for TorBox to answer before removing');
  check('an uncertain Premiumize send names steps the screen has',
    /remove it here and add it again/.test(dc.debridErrorCopy('DEBRID_UNKNOWN', 'premiumize').body) && dc.debridErrorCopy('DEBRID_UNKNOWN', 'premiumize').actions.includes('remove'));
  const ownerless = job('x', 'failed', { error: { code: 'DEBRID_ACCOUNT_UNKNOWN', message: '' } });
  check('a job from an older version admits its account is unknown and can be sent again',
    st(ownerless).lead === "Maglev can't tell which TorBox account this was sent with" && acts(ownerless) === 'resend,remove');
  const alerts = kotlin('debrid/DebridAlerts');
  const strings = await readAndroidStrings();
  const notificationCopies = [
    [
      /"ask" -> if \(onService\) text\(R\.string\.maglev_debrid_alert_not_ready, n\)/,
      strings.maglev_debrid_alert_not_ready,
      st(job('x', 'ask', { onService: true })).lead,
    ],
    [
      /"DEBRID_ACCOUNT_UNKNOWN" -> text\(R\.string\.maglev_debrid_alert_account_unknown, n\)/,
      strings.maglev_debrid_alert_account_unknown,
      st(ownerless).lead,
    ],
    [
      /"limit" -> if \(code == "DEBRID_QUOTA"\) text\(R\.string\.maglev_debrid_alert_quota, n\)/,
      strings.maglev_debrid_alert_quota,
      st(quota).lead,
    ],
  ];
  check('notifications use the same words as the row', notificationCopies.every(([usage, template, row]) =>
    usage.test(alerts) && template?.replace('%1$s', 'TorBox') === row));
  check('removing offers nothing', acts(job('x', 'removing')) === '');
  check('archives are named when a job holds them', m.debridArchiveLine(job('x', 'done', { files: [file('a.rar', 1), file('b.rar', 1), file('c.rar', 1)] })) === 'Saved as they came: 3 .rar files.');

  const modulePart = readFileSync(join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine/debrid/DebridModulePart.kt'), 'utf8');
  for (const [command, reserve] of [['Start', 'beginAttempt'], ['Poll', 'capturePoll'], ['Cancel', 'cancelSignIn']]) {
    const binding = modulePart.split('AsyncFunction("debridConnect' + command + '")')[1]?.split('AsyncFunction(')[0] ?? '';
    check('device ' + command + ' carries its pre-dispatch reservation to the worker',
      binding.includes('attemptId: String') &&
      binding.includes('ordered(promise, service, { DebridAccounts.' + reserve + '(it, attemptId) })') &&
      binding.includes('DebridAccounts.connect' + command + '(' + (command === 'Poll' ? 'c, ' : '') + 's, ticket)'));
  }

  if (failed) {
    console.error(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\ntransfer filter tests passed');
}
main();
