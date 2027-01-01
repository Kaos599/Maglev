#!/usr/bin/env node
// 0.32 UI: (1) Change folder on Add download / Add torrent is for this download only, (2) "engine" is "downloader"
// in copy, (3) torrent internals live on Settings > Network > Advanced, (4) the restart banner and block list status.
// Needs Node 22.18+ (imports the TypeScript helpers directly).
process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

async function main() {
  // 1. Per-download folder
  console.log('Change folder is for this download only');
  const F = await import('../utils/downloadFolder.ts');
  const fail = () => { throw new Error('must not be called'); };
  check('cancelled pick', (await F.pickFolderForThisDownload(async () => ({ cancelled: true }))).kind === 'cancelled');
  const direct = await F.pickFolderForThisDownload(async () => ({ ok: true, uri: 'content://x', displayName: 'Movies', mode: 'direct', path: '/storage/emulated/0/Movies' }));
  check('direct folder gives its path and name', direct.kind === 'ok' && direct.path === '/storage/emulated/0/Movies' && direct.label === 'Movies');
  const picked = {ok:true, uri:'content://com.android.externalstorage.documents/tree/ABCD-1234%3AMovies', displayName:'Movies', mode:'staging', path:null, permissionPersisted:true, stagingPath:'/private/Staging/.picked/abc'};
  const card = await F.pickFolderForThisDownload(async () => picked);
  check('Android 14 card outside Download keeps its own staging path and label', card.kind === 'staging' && card.path === picked.stagingPath && card.label === 'Movies');
  check('lost grant cannot use a staging path', (await F.pickFolderForThisDownload(async () => ({...picked, permissionPersisted:false}))).kind === 'unsupported');
  const settingsPage = read('app/settings/storage.tsx');
  const moduleSource = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  const pickResult = moduleSource.slice(moduleSource.indexOf('private fun handlePickResult'));
  const save = pickResult.indexOf('StorageManager.saveCustomFolder');
  const refusal = pickResult.slice(0, save);
  check('Settings refuses a temporary tree before saving or releasing retries', save > 0 &&
    /saves && !direct && !persisted/.test(refusal) && /"permissionPersisted" to false/.test(refusal) &&
    /return@launch/.test(refusal));
  check('Settings explains lost access before updating the default', settingsPage.indexOf('defaultFolderAccessFailed(res)') >= 0 &&
    settingsPage.indexOf('defaultFolderAccessFailed(res)') < settingsPage.indexOf('updateSettings({ downloadFolder:') &&
    settingsPage.includes('notices.inline.folderNotDirect'));
  check('only a durable staging pick can replace the default', typeof F.defaultFolderAccessFailed === 'function' &&
    F.defaultFolderAccessFailed({ cancelled: true, permissionPersisted: false }) &&
    F.defaultFolderAccessFailed({ ...picked, permissionPersisted: false }) &&
    F.defaultFolderAccessFailed({ ...picked, permissionPersisted: undefined }) &&
    !F.defaultFolderAccessFailed({ cancelled: true }) && !F.defaultFolderAccessFailed(picked) &&
    !F.defaultFolderAccessFailed({ ...picked, mode: 'direct', permissionPersisted: false }));
  const onboarding = read('app/onboarding.tsx');
  check('setup explains a refused grant before dismissing the picker result',
    /if \(defaultFolderAccessFailed\(res\)\) \{[^}]*setFolderNote\(notices.inline.folderNotDirect\);[^}]*return;\s*\}\s*if \('cancelled' in res\)/.test(onboarding));
  const { saveRoot } = await import('../components/browser/saveTo.ts');
  const directPick = { ...picked, mode: 'direct' };
  const writable = { uri: picked.uri, mode: 'direct', path: '/storage/ABCD-1234/Movies' };
  const stagedStatus = { uri: picked.uri, mode: 'staging', path: '/private/Staging' };
  check('granting access makes subfolders available without picking again',
    saveRoot(writable.path, F.activeDownloadFolder(picked, writable)) === writable.path);
  check('a staged fallback hides subfolders and never exposes the private root',
    saveRoot(stagedStatus.path, F.activeDownloadFolder(directPick, stagedStatus)) === null);
  check('a late status for a different folder or an older snapshot keeps the picked mode',
    F.activeDownloadFolder(picked, { ...writable, uri: 'content://other' }).mode === 'staging' &&
    F.activeDownloadFolder(picked, { uri: picked.uri }).mode === 'staging' &&
    F.activeDownloadFolder(directPick, null).mode === 'direct' && F.activeDownloadFolder(null, writable) === null);
  check('Storage, setup and Save to use the same live mode',
    [settingsPage, onboarding, read('components/add/useSaveTo.ts')].every(source => source.includes('activeDownloadFolder(settings.downloadFolder, storageStatus)')));
  const choices = await import('../utils/saveChoice.ts');
  const choice = { kind: 'folder', path: card.path, stagedLabel: card.label };
  const preview = choices.saveCardPreview({ choice, rootDisplay: 'Download/Maglev' });
  check('the card explains staging without showing a private path',
    preview.destination === 'Movies' && /space on your phone/.test(preview.note));
  check('a one-off staged folder reaches the add with sorting off',
    choices.saveTarget(choice, null).folder === picked.stagingPath && !choices.saveTarget(choice, null).sort);
  const staged = await F.pickFolderForThisDownload(async () => ({ ok: true, uri: 'content://x', displayName: 'SD card', mode: 'staging', path: null }));
  check('a folder with neither path is unsupported, not silently the default', staged.kind === 'unsupported');
  void fail;

  const addDownload = read('app/add-download.tsx');
  const addTorrent = read('app/add-torrent.tsx');
  // The folder picker lives in one hook now (components/add/useSaveTo.ts) that every Save to card shares.
  const saveTo = read('components/add/useSaveTo.ts');
  check('Choose from phone uses pickFolder (not the default-saving pickDownloadFolder)',
    /pickFolderForThisDownload\(\(\) => maglevEngine\.pickFolder\(\)\)/.test(saveTo) && !/pickDownloadFolder/.test(saveTo));
  check('an unsupported folder shows a plain notice and is not saved', /notices\.inline\.folderNotDirect/.test(saveTo));
  for (const [name, src] of [['add-download', addDownload], ['add-torrent', addTorrent]]) {
    check(`${name}: shares the Save to card and never calls the default-saving picker`, /<SaveToCard/.test(src) && /useSaveTo\(/.test(src) && !/pickDownloadFolder/.test(src));
  }
  check('add-download passes the choice to startDownload', (addDownload.match(/\.\.\.saveOptions\(save\.target\)/g) || []).length === 2);
  check('add-torrent passes the choice as outputFolder (both add paths)',
    (addTorrent.match(/outputFolder: outputFolder \?\? null/g) || []).length === 2);
  check('Settings, Storage and onboarding still set the default', /pickDownloadFolder/.test(read('app/settings/storage.tsx')) && /pickDownloadFolder/.test(read('app/onboarding.tsx')));
  check('PickFolderResult carries the optional path', /path\?: string \| null/.test(read('modules/maglev-engine/src/MaglevEngine.types.ts')));

  // 2. "engine" -> "downloader" in copy
  console.log('Copy: engine -> downloader');
  const copy = read('constants/copy.ts');
  const { START_ENGINE_LABEL } = await import('../utils/addErrorNotice.ts');
  const { readoutCopy } = await import('../constants/readoutCopy.ts');
  check("engineError title is \"The downloader didn't start\"", /engineError: \{\s*title: "The downloader didn't start"/.test(copy));
  check("engineStopped title is 'The downloader stopped'", /title: 'The downloader stopped'/.test(copy));
  const errScreen = read('app/engine-error.tsx');
  check("button is 'Start the downloader'", START_ENGINE_LABEL === 'Start the downloader'
    && /label: START_ENGINE_LABEL/.test(errScreen));
  check('error screen messages say downloader', readoutCopy.engine.startTimeout === 'The downloader took too long to start.'
    && readoutCopy.engine.startUnknown === "The downloader didn't say why."
    && /engineStatus\.kind === 'starting'\s*\? readoutCopy\.engine\.startTimeout\s*: engineStatus\.message \|\| readoutCopy\.engine\.startUnknown/.test(errScreen));
  check("assistant NOT_READY says downloader", /The downloader isn't ready yet\./.test(read('utils/assistant/toolRunner.ts')));
  const gone = ['Engine failed to start', 'Start engine', 'The download engine'];
  const shown = ['constants/copy.ts', 'utils/addErrorNotice.ts', 'app/engine-error.tsx', 'utils/assistant/toolRunner.ts', 'modules/maglev-engine/src/MaglevNativeBridge.ts']
    .map((f) => read(f).split('\n').filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join('\n'));
  for (const s of gone) check(`no "${s}" left in user-facing copy`, shown.every((t) => !t.includes(s)));

  // 3. Advanced network page
  console.log('Network: Advanced page');
  const network = read('app/settings/network.tsx');
  // Exercise the import against real temporary directories, including cache eviction.
  {
    const { storeBlocklist, migrateBlocklist, blocklistName } = await import('../utils/ipBlocklist.ts');
    const { pathToFileURL, fileURLToPath } = require('node:url');
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'peer-list-'));
    const cache = path.join(dir, 'cache');
    const source = path.join(cache, 'DocumentPicker', 'uuid.p2p');
    const docs = path.join(dir, 'files');
    const storage = {
      documentDirectory: pathToFileURL(docs).href + '/',
      cacheDirectory: pathToFileURL(cache).href + '/',
      makeDirectoryAsync: uri => fs.promises.mkdir(fileURLToPath(uri), { recursive: true }),
      copyAsync: ({ from, to }) => fs.promises.copyFile(fileURLToPath(from), fileURLToPath(to)),
      getInfoAsync: async uri => ({ exists: true, size: fs.statSync(fileURLToPath(uri)).size }),
      deleteAsync: uri => fs.promises.rm(fileURLToPath(uri), { force: true }),
    };
    try {
      fs.mkdirSync(path.dirname(source), { recursive: true });
      fs.writeFileSync(source, 'first rule');
      const { settingsStore } = await import('../modules/maglev-engine/src/MaglevSettingsStore.ts');
      settingsStore.updateSettings({ network: { ipFilterEnabled: false, ipFilterPath: source } });
      let current;
      const publish = p => {
        const previous = settingsStore.installBlocklist(p);
        current = p;
        return previous;
      };
      await migrateBlocklist(storage, source, p => settingsStore.installBlocklist(p, source));
      current = settingsStore.getSettings().network.ipFilterPath;
      check('migration preserves the enabled switch', !settingsStore.getSettings().network.ipFilterEnabled);
      const first = current;
      fs.rmSync(cache, { recursive: true });
      check('an existing picker file survives cache eviction', fs.readFileSync(first, 'utf8') === 'first rule');
      const second = path.join(dir, 'replacement');
      const uri = pathToFileURL(second).href;
      fs.writeFileSync(second, 'next rule');
      await storeBlocklist(storage, uri, 'A # 100%.dat', publish);
      check('replacement keeps the label and changes the restart path', blocklistName(current) === 'A # 100%.dat' &&
        !fs.existsSync(first) && fs.readFileSync(current, 'utf8') === 'next rule');
      check('malformed escapes in a legacy name are safe', blocklistName('/cache/old%xy') === 'old%xy');
      const saved = current;
      await storeBlocklist(storage, uri, '../late', p => settingsStore.installBlocklist(p, source));
      const kv = settingsStore.kv;
      try {
        settingsStore.kv = { setItemSync() { throw new Error('disk full'); } };
        await require('node:assert/strict').rejects(storeBlocklist(storage, uri, 'unsaved', publish));
        check('a failed settings save keeps the active path', settingsStore.getSettings().network.ipFilterPath === saved);
      } finally { settingsStore.kv = kv; }
      fs.writeFileSync(second, '');
      await require('node:assert/strict').rejects(storeBlocklist(storage, uri, 'empty', publish));
      check('superseded or empty imports keep only the previous selection', current === saved &&
        fs.existsSync(saved) && fs.readdirSync(path.dirname(saved)).length === 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
  const advanced = read('app/settings/network-advanced.tsx');
  const { settingsACopy } = await import('../constants/settingsACopy.ts');
  const networkLabels = { wiFiOnly: 'Wi-Fi only', shareOnMobileData: 'Share on mobile data', onlyDownloadOverAVPN: 'Only download over a VPN' };
  check('Network keeps Wi-Fi only, mobile data, VPN', Object.entries(networkLabels).every(([key, title]) =>
    settingsACopy.network[key] === title && network.includes(`title={settingsACopy.network.${key}}`)));
  const advancedLabels = {
    incomingPort: 'Incoming port', upnp: 'UPnP', dht: 'DHT', localPeerDiscovery: 'Local peer discovery',
    socks5Proxy: 'SOCKS5 proxy', blockBadAddresses: 'Block bad addresses',
  };
  for (const [key, title] of Object.entries(advancedLabels)) {
    const binding = `title={settingsACopy.networkAdvanced.${key}}`;
    check(`'${title}' moved to Advanced`,
      settingsACopy.networkAdvanced[key] === title && advanced.includes(binding)
      && !network.includes(binding) && !network.includes(`title="${title}"`));
  }
  check('Network links to the Advanced page', /router\.push\('\/settings\/network-advanced'/.test(network));
  const { networkAdvancedCopy } = await import('../constants/copy.ts');
  check('Network names the SOCKS5 proxy in the Advanced row',
    network.includes('subtitle={advanced.rowSubtitle}') && networkAdvancedCopy.rowSubtitle.includes('SOCKS5 proxy'));
  check('Advanced page is registered in the layout', /settings\/network-advanced/.test(read('app/_layout.tsx')));
  const { SETTINGS_INDEX } = await import('../utils/settingsIndex.ts');
  const byId = (id) => SETTINGS_INDEX.find((e) => e.id === id);
  for (const id of ['network-port', 'network-upnp', 'network-dht', 'network-lsd', 'network-proxy-enable', 'network-proxy-host', 'network-proxy-port', 'network-proxy-user', 'network-proxy-pass', 'network-ip-blocklist']) {
    check(`search: ${id} opens network-advanced`, byId(id)?.page === 'network-advanced');
  }
  check('search: the Advanced row itself is indexed on Network', byId('network-advanced')?.page === 'network');
  check('search: Wi-Fi only still opens network', byId('network-wifi-only')?.page === 'network');

  // 4. Restart banner and block list status
  console.log('Native status UI');
  const S = await import('../utils/networkStatus.ts');
  check('reads restartPending (camel)', S.readNetworkStatus({ ok: true, restartPending: true }).restartPending === true);
  check('reads restart_pending (snake)', S.readNetworkStatus({ ok: true, restart_pending: false }).restartPending === false);
  check('missing fields stay unknown', (() => { const r = S.readNetworkStatus({ ok: true }); return r.restartPending === null && r.blocklist === null; })());
  check('reads the block list state and rules', (() => { const r = S.readNetworkStatus({ blocklist: { state: 'on', rules: 1200 } }); return r.blocklist.state === 'on' && r.blocklist.rules === 1200; })());
  check('ignores a block list state it does not know', S.readNetworkStatus({ blocklist: { state: 'weird', rules: 3 } }).blocklist === null);
  const un = S.blocklistSubtitle('list.p2p', { state: 'unreadable', rules: 0 });
  check("unreadable: danger subtitle \"Couldn't read the block list\"", un.danger === true && un.text === "Couldn't read the block list");
  const on = S.blocklistSubtitle('list.p2p', { state: 'on', rules: 1200 });
  check('on: file name and rule count', !on.danger && on.text === 'list.p2p · 1200 rules');
  check('on: one rule is singular', S.blocklistSubtitle('a', { state: 'on', rules: 1 }).text === 'a · 1 rule');
  check('no file and no status: "No file chosen"', S.blocklistSubtitle('', null).text === 'No file chosen');

  const banner = read('components/settings/NetworkRestartBanner.tsx');
  check('banner says "Restart the downloader to apply these changes" with a Restart action',
    /restartTitle: 'Restart the downloader to apply these changes'/.test(read('constants/copy.ts')) && /restartAction: 'Restart'/.test(read('constants/copy.ts')) && /copy\.restartTitle/.test(banner));
  check('restart calls the module restartEngine when present and treats ok:false as a failure', /typeof maglevEngine\.restartEngine === 'function'/.test(banner) && /ok === false/.test(banner));
  check('restart has a busy state and notices for done and error', /setBusy\(true\)/.test(banner) && /copy\.restarted/.test(banner) && /copy\.restartFailed/.test(banner));
  check('banner appears on Network and Advanced', /NetworkRestartBanner/.test(network) && /NetworkRestartBanner/.test(advanced));
  check('old "Takes effect next launch" chip is gone', !/Takes effect next launch/.test(network + advanced + banner));
  check('block list row uses the danger subtitle tone', /subtitleTone=\{blocklistLine\.danger \? 'danger' : undefined\}/.test(advanced) && /subtitleTone === 'danger'/.test(read('components/ui/ListRow.tsx')));
  const types = read('modules/maglev-engine/src/MaglevEngine.types.ts');
  check('types: EffectiveConfig carries restartPending and the blocklist status', /restartPending: boolean/.test(types) && /export type BlocklistState = 'off' \| 'on' \| 'unreadable'/.test(types) && /restartEngine\(\): Promise<EngineResult>/.test(types));

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\n0.32 UI checks passed');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
