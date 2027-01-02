#!/usr/bin/env node
// Quick share: plugin manifest output, the setting round trip, link classification
// (shared fixture with the Kotlin test) and the native wiring. Needs Node 22.18+ (runs the TypeScript source directly).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { spawnSync } = require('node:child_process');
const { readAndroidStrings } = require('./lib/android-strings');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const ENGINE_KT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';

async function main() {
  const mockContract = spawnSync(process.execPath, ['--test', 'modules/maglev-engine/tests/debrid-link.test.mjs'], { cwd: root, encoding: 'utf8' });
  check('Debrid-Link mock preserves remote copies after completion and cancel', mockContract.status === 0,
    mockContract.status === 0 ? '' : (mockContract.stdout + mockContract.stderr).slice(-1200));
  const android = await readAndroidStrings();
  const cardSource = read(ENGINE_KT + 'share/QuickShareCard.kt');
  const act = read(ENGINE_KT + 'share/QuickShareActivity.kt');
  check('every Browser action has a descriptive accessible name', /accessibilityLabel\s*\?:\s*if\s*\(b\.action\s*==\s*CardAction\.OPEN_BROWSER\)/.test(cardSource));
  const localFile = read(ENGINE_KT + 'share/QuickShareAdd.kt');
  check('file handoff checks the actual path before returning it to the parser',
    localFile.includes('return readableTorrentPath(Uri.parse(source).path)') &&
    localFile.includes('readableTorrentPath(Uri.parse(source).path) != null'));
  const activity = read(ENGINE_KT + 'share/QuickShareActivity.kt');
  const quickAddBody = localFile.split('    fun add(')[1]?.split('\n    }')[0] ?? '';
  const finishAdd = activity.split('    private fun finishAdd(')[1]?.split('\n    }')[0] ?? '';
  const manualAdd = activity.split('    private fun download(')[1]?.split('\n    }')[0] ?? '';
  const automaticAdd = activity.split('    private fun addWithoutCard() {')[1]?.split('\n    }')[0] ?? '';
  check('unreadable local torrents stop before the add and open file recovery from every quick add',
    /cls\.kind == ShareKind\.TORRENT_FILE[\s\S]*?needsTorrentRepick\([\s\S]*?return Outcome\(false, "FILE_UNREADABLE"/.test(quickAddBody) &&
    quickAddBody.indexOf('"FILE_UNREADABLE"') < quickAddBody.indexOf('if (!startEngine(c))') &&
    quickAddBody.indexOf('"FILE_UNREADABLE"') < quickAddBody.indexOf('EngineHost.addTorrent(') &&
    /if \(recoveryInvalidated \|\| isFinishing \|\| isDestroyed\) return/.test(finishAdd) &&
    /out\.code == "FILE_UNREADABLE" -> \{\s*tryRepick\(addedQueued\)\s*\}\s*out\.repaired[\s\S]*?out\.ok/.test(finishAdd) &&
    /CardAction\.ADD_TO_QUEUE -> download\(queued = true\)/.test(activity) &&
    /val out = QuickShareAdd\.add\(\s*app, cls, localTorrent, signedIn = true, paused = queued, knownInfo = info,\s*repairHash = repairHash, restorePauseEpoch = restorePauseEpoch,\s*\)\s*ui\.post \{ finishAdd\(out\) \}/.test(manualAdd) &&
    /if \(paused\) mapOf\("paused" to true, "queued" to true\)/.test(quickAddBody) &&
    /val out = QuickShareAdd\.add\(app, cls, localTorrent, knownInfo = info\)[\s\S]*?if \(blocked == null\) \{\s*finishAdd\(out\)/.test(automaticAdd));
  const handoffStore = read(ENGINE_KT + 'share/ShareHandoff.kt');
  const handoffRouting = read('utils/shareHandoff.ts');
  const addScreen = read('app/add-torrent.tsx');
  const nativeIntent = read('app/+native-intent.tsx');
  const warmHandoff = read('components/ShareHandoff.tsx');
  check('repick uses a reserved one-shot command without a URI grant and retains an explicit queue choice',
    /if \(link\.startsWith\(REPICK_PREFIX, ignoreCase = true\)[\s\S]*?"\/add-torrent\?repick=download"\) return false/.test(handoffStore) &&
    /putTorrentRepick\(context: Context, queued: Boolean\)/.test(handoffStore) &&
    /maglev-internal-repick:queue/.test(handoffRouting) && /repick=queue/.test(handoffRouting) &&
    /isRepickHandoff\(shared\) \? shared : redirectSystemPath/.test(nativeIntent) &&
    nativeIntent.includes("decodeURIComponent(part.split('=')") && /!== 'repick'/.test(nativeIntent) &&
    /if \(isRepickHandoff\(link\)\) router\.push/.test(warmHandoff) &&
    /const repickQueue = params\.repick === 'queue'/.test(addScreen) &&
    /if \(repickQueue\)[\s\S]*?doAdd\(false, true\)/.test(addScreen) &&
    /unreadable -> \{\s*tryRepick\(false\)/.test(activity));
  check('queue repick uses direct file resolution and never sends to debrid',
    /submit\(decodeURI\(asset\.uri\.replace\([\s\S]*?true, repickQueue \? 'maglev' : choice\)/.test(addScreen) &&
    /if \(repickQueue\) \{\s*if \(!debridOn\) void doAdd\(false, true\);\s*return;\s*\}/.test(addScreen));
  check('a queue repick that a service answered says why it can\'t be queued', /\{debridOn && repickQueue \? <Text style=\{styles\.meta\} accessibilityLiveRegion="polite">\{debridCopy\.queueNeedsDirect\}<\/Text> : null\}/.test(addScreen));
  check('normal queued adds disable the primary action and repeated repick handoffs open a fresh screen',
    /\(queuedAdd && phase === 'adding' && !repickQueue\)/.test(addScreen) &&
    /isRepickHandoff\(link\)[\s\S]*?router\.push\(/.test(warmHandoff));
  check('a failed repick write stays visible and the failed in-memory value cannot be taken',
    /fun putTorrentRepick\(context: Context, queued: Boolean\): Boolean/.test(handoffStore) &&
    /writeGuard\.replace\([\s\S]*?clearPending\(prefs\)[\s\S]*?\.commit\(\)/.test(handoffStore) &&
    /writeGuard\.take\(candidate\)\s*\{\s*clearPending\(prefs\)/.test(handoffStore) &&
    /nextHandoffClearStamp\(prefs\.getLong\(KEY_AT, 0L\)\)/.test(handoffStore) &&
    /writeGuard\.take\(candidate\)\s*\{\s*clearPending\(prefs\)\s*\}[\s\S]*?return null[\s\S]*?TrustedShare\.record/.test(handoffStore) &&
    /if \(!writeGuard\.canTake\(\) && !writeGuard\.hasPendingTake\(\)\) return null/.test(handoffStore) &&
    /waiting = writeGuard\.hasPendingTake\(\)/.test(handoffStore) &&
    /if \(ShareHandoff\.putTorrentRepick\(applicationContext, queued\)\) launchApp\(null\)\s*else showHandoffFailure \{ tryRepick\(queued\) \}/.test(activity) &&
    /if \(link != null && !ShareHandoff\.put\(applicationContext, link, trustedUrl\)\)/.test(activity));
  check('a failed take remains available for the next warm resume and is forgotten by replacement or drop',
    /if \(!writeGuard\.canTake\(\) && !writeGuard\.hasPendingTake\(\)\) return null/.test(handoffStore) &&
    /waiting = writeGuard\.hasPendingTake\(\)/.test(handoffStore) &&
    (handoffStore.match(/writeGuard\.forgetPendingTake\(\)/g) ?? []).length >= 2 &&
    /AppState\.addEventListener\('change',[\s\S]*?next === 'active'\) open\(\)/.test(warmHandoff));

  // --- classification: fixture shared with ShareClassifyTest.kt ---
  console.log('classification');
  const { classifyShare } = await import('../modules/maglev-engine/src/shareClassify.ts');
  const vectors = JSON.parse(read('modules/maglev-engine/src/shareClassify.fixture.json'));
  check('fixture has the five kinds', ['magnet', 'torrent_file', 'file_link', 'web_page', 'none'].every((k) => vectors.some((v) => v.kind === k)));
  for (const v of vectors) {
    const got = classifyShare(v.text, v.mime);
    let ok = true;
    try {
      assert.deepStrictEqual({ kind: got.kind, source: got.source, name: got.name, infoHash: got.infoHash }, { kind: v.kind, source: v.source, name: v.name, infoHash: v.infoHash });
    } catch (e) {
      ok = false;
    }
    check(`classify: ${v.label}`, ok, JSON.stringify(got));
  }
  const kt = read(ENGINE_KT + 'share/ShareClassify.kt');
  check('Kotlin classifier exists with the same entry point', /object ShareClassify/.test(kt) && /fun classify\(text: String\?, mime: String\?\)/.test(kt));
  const ktTest = read('modules/maglev-engine/android/src/test/java/com/maglev/engine/share/ShareClassifyTest.kt');
  check('Kotlin test reads the shared fixture', /shareClassify\.fixture\.json/.test(ktTest));

  // --- the setting round trip (AGENTS.md rule 6) ---
  console.log('setting: add without asking');
  const { DEFAULT_SETTINGS } = await import('../modules/maglev-engine/src/MaglevSettings.types.ts');
  const { migrateSettings, MaglevSettingsStore } = await import('../modules/maglev-engine/src/MaglevSettingsStore.ts');
  const { toGovernance } = await import('../modules/maglev-engine/src/toNativeConfig.ts');
  check('default is off', DEFAULT_SETTINGS.storage.addWithoutAsking === false);
  check('governance carries it (off)', toGovernance(DEFAULT_SETTINGS).quickAdd === false);
  const on = migrateSettings({ version: 3, settings: { storage: { addWithoutAsking: true }, appearance: { mode: 'light' } } });
  check('migrate keeps a stored true', on.storage.addWithoutAsking === true);
  check('migrate fills an old payload with false', migrateSettings({ version: 2, settings: { storage: {} } }).storage.addWithoutAsking === false);
  check('migrate ignores a wrong type', migrateSettings({ settings: { storage: { addWithoutAsking: 'yes' } } }).storage.addWithoutAsking === false);
  check('governance carries it (on) and the appearance mode', toGovernance(on).quickAdd === true && toGovernance(on).appearanceMode === 'light');
  const store = MaglevSettingsStore.getInstance();
  store.updateSettings({ storage: { ...store.getSettings().storage, addWithoutAsking: true } });
  check('store update sticks', store.getSettings().storage.addWithoutAsking === true && toGovernance(store.getSettings()).quickAdd === true);
  store.resetToDefaults();
  const types = read('modules/maglev-engine/src/MaglevEngine.types.ts');
  check('GovernanceConfig types the new fields', /quickAdd\??: boolean/.test(types) && /appearanceMode\??: /.test(types));
  const module_ = read(ENGINE_KT + 'MaglevEngineModule.kt');
  check('setGovernance saves quick share prefs', /QuickSharePrefs\.save\(/.test(module_));
  const prefs = read(ENGINE_KT + 'share/QuickSharePrefs.kt');
  check('Quick Share caps both a pushed and a saved legacy Parts setting before starting links',
    prefs.includes('validDownloadParts(rules["downloadParts"])') && prefs.includes('validDownloadParts(saved) ?: DEFAULT_DOWNLOAD_PARTS'));
  check('null playlist and pair options do not bypass plain link limits',
    read(ENGINE_KT + 'EngineHost.kt').includes('if (opts["stream"] == null && opts["parts"] == null)'));
  check('a new direct link with its own old range count goes through the same cap',
    read(ENGINE_KT + 'EngineHost.kt').includes('QuickSharePrefs.validDownloadParts(opts["segments"])'));
  check('Kotlin reads add_without_asking, default false', /add_without_asking/.test(prefs) && /getBoolean\(KEY_ADD_WITHOUT_ASKING, false\)/.test(prefs));
  check('prefs read the keys JS sends', /"quickAdd"/.test(prefs) && /"appearanceMode"/.test(prefs));
  // --- debrid: where a shared magnet goes (no peers before the user chose) ---
  console.log('debrid default');
  const { startingChoice, peerReadAllowed, debridOn, effectiveDefault } = await import('../utils/debridAdd.ts');
  check('default setting is Maglev', DEFAULT_SETTINGS.debrid.downloadWith === 'maglev');
  check('migrate keeps a stored choice and drops a wrong one', migrateSettings({ settings: { debrid: { downloadWith: 'torbox' } } }).debrid.downloadWith === 'torbox' && migrateSettings({ settings: { debrid: { downloadWith: 'x' } } }).debrid.downloadWith === 'maglev');
  check('governance carries it to Kotlin', toGovernance(DEFAULT_SETTINGS).debridDefault === 'maglev');
  check('Use debrid starts undecided, which counts as off', DEFAULT_SETTINGS.debrid.enabled === null && !debridOn(DEFAULT_SETTINGS.debrid));
  check('migrate keeps a stored switch and reads anything else as undecided', migrateSettings({ settings: { debrid: { enabled: true } } }).debrid.enabled === true && migrateSettings({ settings: { debrid: { enabled: 'yes' } } }).debrid.enabled === null);
  const switchedOn = { ...DEFAULT_SETTINGS, debrid: { ...DEFAULT_SETTINGS.debrid, enabled: true, downloadWith: 'torbox' } };
  check('with the switch on the default reaches Kotlin; off it is direct', toGovernance(switchedOn).debridDefault === 'torbox' && toGovernance({ ...switchedOn, debrid: { ...switchedOn.debrid, enabled: false } }).debridDefault === 'maglev');
  check('with the switch off nothing starts on a service and Search reads peers at once', effectiveDefault({ enabled: false, downloadWith: 'torbox' }) === 'maglev' && peerReadAllowed('maglev', [], null, true) && effectiveDefault({ enabled: true, downloadWith: 'torbox' }) === 'torbox');
  check('Kotlin saves and reads the key', /"debridDefault"/.test(prefs) && /debrid_default/.test(prefs));
  check('no service: Maglev, whatever the setting says', startingChoice('torbox', []) === 'maglev');
  check('an old saved Ask reads as Maglev', migrateSettings({ settings: { debrid: { downloadWith: 'ask' } } }).debrid.downloadWith === 'maglev');
  check('a service starts on it only while usable', startingChoice('torbox', ['torbox']) === 'torbox' && startingChoice('torbox', []) === 'maglev');
  check('peers are read first only for Maglev', peerReadAllowed('maglev', ['torbox']) && !peerReadAllowed('torbox', ['torbox']) && peerReadAllowed('torbox', []));
  const { unusableDefault } = await import('../utils/debridAdd.ts');
  const signedOut = [{ service: 'torbox', connected: true, state: 'sign_in' }];
  check('a signed-out or unreadable default never falls back to peers', unusableDefault('torbox', signedOut, false, ['torbox']) === 'torbox' && unusableDefault('torbox', [], true, ['torbox']) === 'torbox' && !peerReadAllowed('torbox', [], 'torbox'));
  check('a disconnected default is direct; nothing is read before the accounts load', unusableDefault('torbox', [], false, ['torbox']) === null && !peerReadAllowed('maglev', [], null, false));
  // A service picked on Add torrent whose account then can't be used (signed out, or a Free TorBox plan) is kept: a
  // magnet waits on it instead of going to peers, even though the pick skips the default's question.
  const { magnetWaitsOn, checkOutcome } = await import('../utils/debridAdd.ts');
  const { MockDebrid } = await import('../modules/maglev-engine/src/MaglevMockDebrid.ts');
  const pm = new MockDebrid({ changed() {} }, {});
  const sample = 'magnet:?xt=urn:btih:' + '0'.repeat(40);
  check('Premiumize requires a key and rejects a refused key', !pm.connectStart('premiumize').ok && !pm.saveKey('premiumize', 'bad').ok);
  pm.saveKey('premiumize', 'fixture');
  const hit = checkOutcome('premiumize', pm.check('premiumize', sample));
  check('Premiumize cache answers defer file selection until download', hit.kind === 'ready' && hit.files === null);
  check('Premiumize distinguishes a miss from an unknown answer',
    checkOutcome('premiumize', pm.check('premiumize', sample.slice(0, -1) + 'f')).kind === 'notThere' &&
    checkOutcome('premiumize', { ok: true, cached: 'unknown' }).kind === 'failed');
  pm.disconnect('premiumize');
  check('a disconnected Premiumize account cannot check a magnet', !pm.check('premiumize', sample).ok);
  check('a picked service that is no longer usable asks, picked or not', magnetWaitsOn('torbox', [], true, true, null) === 'torbox' && magnetWaitsOn('alldebrid', ['torbox'], true, false, null) === 'alldebrid');
  check('a usable picked service and a picked Direct ask nothing', magnetWaitsOn('torbox', ['torbox'], true, true, null) === null && magnetWaitsOn('maglev', [], true, true, 'torbox') === null);
  check('an unusable default asks until the user picks', magnetWaitsOn('maglev', [], true, false, 'torbox') === 'torbox');
  check('with Use debrid off nothing asks', magnetWaitsOn('torbox', [], false, true, null) === null);
  const addTorrent = read('app/add-torrent.tsx');
  check('Add torrent keeps the raw choice and asks through magnetWaitsOn', /as: DownloadChoice = choice\)/.test(addTorrent) && /magnetWaitsOn\(as, usable, debridEnabled, pickedRef\.current, blocked\)/.test(addTorrent));
  check('a new shared magnet asks the default question again', /lastIncoming\.current = incoming;[\s\S]{0,400}pickedRef\.current = false;/.test(addTorrent));
  check('a waiting magnet goes to the service it waited on once usable', /const service = debridView\.service;\s*if \(!usable\.includes\(service\)\) return;/.test(addTorrent));
  check('a Free TorBox wait says the plan, not sign in', /isFreeTorBox\(waitingAccount\) \? debridErrorCopy\('DEBRID_PLAN_NO_APPS'/.test(addTorrent));
  const share = read(ENGINE_KT + 'share/ShareDebrid.kt');
  const card = read(ENGINE_KT + 'share/QuickShareActivity.kt');
  check('restricted magnets open Add before the saved service can receive them',
    card.includes('it == "x.maglev.private=1" || it == "x.maglev.private=unknown"') &&
    card.indexOf('it == "x.maglev.private=1"') < card.indexOf('ShareDebrid.routeFor') &&
    /if \(restricted\) \{\s*openMaglev\(null\)\s*return\s*\}/.test(card));
  check('the card routes a magnet before it reads anything', /ShareDebrid\.routeFor/.test(card) && card.indexOf('ShareDebrid.routeFor') < card.indexOf('if (addable) inspect()'));
  const tokenStore = read(ENGINE_KT + 'debrid/DebridTokenStore.kt');
  // utils/debridAccounts.ts imports React, so its list is read as text.
  const DEBRID_SERVICES = [...(/DEBRID_SERVICES[^=]*=\s*\[([^\]]*)\]/.exec(read('utils/debridAccounts.ts'))?.[1] ?? '').matchAll(/'(\w+)'/g)].map((x) => x[1]);
  // The Kotlin enum is the wire-name source of truth: the TS list must match it exactly, both ways.
  const kotlinServices = [...(/enum class DebridService[\s\S]*?\n\}/.exec(tokenStore)?.[0].matchAll(/\("(\w+)",\s*"([^"\n]+)"\)/g) ?? [])];
  const KOTLIN_SERVICES = kotlinServices.map((match) => match[1]);
  check(
    'every service the app offers is one Kotlin knows, and none is hidden in Kotlin alone',
    DEBRID_SERVICES.join() === 'torbox,alldebrid,realdebrid,offcloud,premiumize,debridlink' &&
      DEBRID_SERVICES.length === KOTLIN_SERVICES.length &&
      DEBRID_SERVICES.every((s) => KOTLIN_SERVICES.includes(s)) &&
      !/ALLDEBRID_SHOWN/.test(share),
  );
  // A Free TorBox account is never offered: Add torrent, Search, the card and Settings' default all skip it.
  const { TIPS } = await import('../constants/tipsCopy.ts');
  const debridTip = TIPS.find((tip) => tip.id === 'debrid');
  check('the debrid tip names every service', kotlinServices.length === 6 && kotlinServices.every((match) => debridTip?.body.includes(match[2])));
  const accountSheet = read('components/settings/DebridAccountSheet.tsx');
  check('Debrid-Link accepts a personal key without app registration or a device-code path',
    /KEY_ONLY[^=]*= new Set<DebridService>\(\[[^\]]*'debridlink'/.test(accountSheet));
  const debridCopy = read('utils/debridCopy.ts');
  const debridSettings = read('app/settings/debrid.tsx');
  const debridSheetCopy = read('constants/debridSettingsCopy.ts');
  check('debrid screens have no Experimental badge or warning while language warnings remain separate',
    !/isExperimentalService|DEBRID_EXPERIMENTAL|\bExperimental\b/.test(accountSheet + debridCopy + debridSettings + debridSheetCopy) &&
    /Experimental/.test(read('constants/languageCopy.ts')));
  check('Debrid-Link local torrent reads its files before a deliberate send with selected paths',
    /service === 'debridlink'[\s\S]{0,160}resolve\(local, service\)/.test(addScreen) &&
    /if \(fileService\) \{\s*setSizesKnown\(true\);\s*setDebridView\(\{ service: fileService, state: 'filePreview' \}\);\s*\}/.test(addScreen) &&
    /debridView\?\.state === 'filePreview'[\s\S]*?sendDebrid\(sourceRef\.current, debridView\.service, false, onlyFilesFor\(meta, selected\), meta\.torrentFileDigest\)/.test(addScreen));
  check('local torrent send and retry pin the exact previewed bytes',
    /async \(source: string, service: DebridService, approved: boolean, onlyFiles\?: string\[\], expectedTorrentFileDigest\?: string\)/.test(addScreen) &&
    /lastAdd\.current = \(\) => void sendDebrid\(source, service, approved, onlyFiles, expectedTorrentFileDigest\)/.test(addScreen) &&
    /expectedTorrentFileDigest/.test(addScreen.split('maglevEngine.addDebridTorrent(source, {')[1]?.split('});')[0] ?? '') &&
    /sendDebrid\(sourceRef\.current, debridView\.service, false, onlyFilesFor\(meta, selected\), meta\.torrentFileDigest\)/.test(addScreen));
  // Render the actual sheet callbacks with deferred native replies. Keep hooks across close and reopen.
  {
    const ts = require('typescript');
    const js = ts.transpileModule(read('components/settings/DebridAccountSheet.tsx'), { compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
    } }).outputText;
    const { debridSheetCopy: copy } = await import('../constants/debridSettingsCopy.ts');
    const theme = await import('../constants/theme.ts');
    const colors = {};
    const slots = [], events = [], notices = [], submissions = [], cancellations = [], disconnects = [], handoffs = [], replies = new Map(), screen = {};
    let cursor, nodes, writes = 0, uuid = 0, closeRequests = 0;
    const hooks = {
      useMemo(fn, deps) {
        const i = cursor++, old = slots[i];
        if (!old || deps.some((d, j) => d !== old.deps[j])) slots[i] = { value: fn(), deps };
        return slots[i].value;
      },
      useCallback(fn, deps) { return hooks.useMemo(() => fn, deps); },
      useRef: current => slots[cursor++] ??= { current },
      useState(initial) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = initial;
        return [slots[i], value => { writes++; slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
      },
      useEffect(fn, deps) {
        const i = cursor++, old = slots[i];
        if (old && deps.every((d, j) => old.deps[j] === d)) return;
        old?.cleanup?.();
        slots[i] = { deps, cleanup: fn() };
      },
    };
    hooks.useLayoutEffect = hooks.useEffect;
    const jsx = (type, props) => nodes.push({ type, ...props });
    const modules = {
      react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx },
      'react-native': { StyleSheet: { create: styles => styles }, Linking: { openURL: () => Promise.reject(new Error('no browser')) } },
      'expo-clipboard': { setStringAsync: async () => { throw new Error('clipboard denied'); } },
      'expo-crypto': { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` },
      'maglev-engine': { maglevEngine: {
        debridConnectStart: async () => ({ ok: true, userCode: 'ABCD-1234', verifyUrl: 'https://example.test/verify', intervalSec: 5, expiresInSec: 600 }),
        debridConnectPoll: async () => ({ ok: true, state: 'waiting' }),
        debridSaveKey: (service, key, attemptId) => {
          submissions.push({ service, key, attemptId });
          return new Promise(resolve => replies.set(key, resolve));
        },
        debridConnectCancel: (service, attemptId) => {
          cancellations.push({ service, attemptId });
          events.push('cancel');
        },
        debridDisconnect: service => new Promise(resolve => disconnects.push({ service, resolve })),
      } },
      '../../context/ThemeContext': { useTheme: () => ({ colors }) },
      '../../context/EngineContext': { useEngineActions: () => ({ showNotice: notice => { events.push('notice'); notices.push(notice); } }) },
      '../../constants/theme': theme,
      '../../constants/debridSettingsCopy': { debridSheetCopy: copy },
      '../../constants/decisionCopy': { decisionCopy: { confirm: { debridAccount: copy.disconnect }, cancel: { debridAccount: copy.cancel } } },
      '../../constants/haptics': { haptic: kind => { if (kind === 'fail') events.push(kind); } },
      '../../utils/debridCopy': { DEBRID_NAMES: { premiumize: 'Premiumize', torbox: 'TorBox' } },
      '../../utils/debridAccounts': { activeJobCount: async () => 0, isFreeTorBox: () => false, planText: () => null },
      '../browser/FloatingSheet': { afterSheetCloses: fn => handoffs.push(fn) },
      '../motion': { useCopied: () => [] }, '../ui': { Banner: 'Banner', Button: 'Button', ButtonPair: 'ButtonPair', Sheet: 'Sheet', TextField: 'Input' },
    };
    require('node:vm').runInNewContext(js, { exports: screen, require: id => modules[id] ?? {}, setTimeout: () => 0, clearTimeout() {} });
    const render = (visible, account = null, service = 'premiumize') => {
      cursor = 0;
      nodes = [];
      screen.DebridAccountSheet({
        visible, account, service,
        onClose: () => { closeRequests++; },
        onChanged: () => events.push('changed'),
      });
    };
    const prepareKey = key => {
      render(true);
      render(true);
      nodes.find(n => n.label === copy.pasteKeyButton).onPress();
      render(true);
      nodes.find(n => n.type === 'Input').onChangeText(key);
      render(true);
      return nodes.find(n => n.type === 'Input');
    };
    const submit = key => prepareKey(key).onSubmitEditing();
    const close = () => {
      // Use the close handler from the render showing the pending attempt.
      render(true);
      const before = closeRequests;
      nodes.find(n => n.type === 'Sheet').onClose();
      assert.strictEqual(closeRequests, before + 1, 'the sheet must request dismissal');
      render(false);
    };
    const answer = async (k, ok) => {
      const reply = replies.get(k);
      assert.ok(reply, `expected pending validation for key fixture ${k}`);
      reply({ ok, code: 'DEBRID_SIGN_IN' });
      await new Promise(resolve => setImmediate(resolve));
    };
    submit('A');
    // A queued keyboard event can still have the pre-submit closure.
    nodes.find(n => n.type === 'Input').onChangeText('queued edit');
    render(true);
    const checking = nodes.find(n => n.type === 'Input');
    checking.onChangeText('late edit');
    render(true);
    const field = nodes.find(n => n.type === 'Input');
    field.onSubmitEditing();
    const first = submissions[0];
    check('a pending key stays locked even if a late keyboard event arrives',
      checking.editable === false && field.value === 'A' && submissions.length === 1 &&
      first?.service === 'premiumize' && first.key === 'A' && !!first.attemptId);
    close();
    check('closing a pending key cancels native validation',
      !!first && events.join() === 'cancel' && cancellations.length === 1 &&
      cancellations[0].service === first.service && cancellations[0].attemptId === first.attemptId);
    events.length = 0;
    submit('B');
    await answer('B', true);
    const published = writes;
    await answer('A', true);
    check('B then A publishes only B and leaves the reopened sheet alone',
      events.join() === 'changed' && writes === published);
    close();
    submit('C');
    close();
    submit('D');
    events.length = 0;
    const pending = writes;
    await answer('C', false);
    check('a late refusal cannot clear busy or mark the next key refused', !events.length && writes === pending);
    await answer('D', false);
    check('a current refusal still shows feedback', events.join() === 'fail' && writes > pending);
    render(true);
    const refused = nodes.find(n => n.type === 'Input');
    refused.onChangeText('corrected');
    render(true);
    check('a refused key can be corrected', refused.editable !== false &&
      nodes.find(n => n.type === 'Input').value === 'corrected');
    close();
    submit('E');
    // The parent can also hide the sheet before the pending attempt has rendered.
    render(false);
    const hiddenAttempt = submissions.at(-1);
    const hiddenCancel = cancellations.at(-1);
    check('hiding the sheet cancels the pending key before it renders',
      hiddenAttempt?.key === 'E' && hiddenCancel?.service === hiddenAttempt.service &&
      hiddenCancel?.attemptId === hiddenAttempt.attemptId);
    events.length = 0;
    const closed = writes;
    await answer('E', true);
    check('a dismissed validation cannot publish to a hidden sheet', !events.length && writes === closed);

    submit('F');
    const earlyClose = nodes.find(n => n.type === 'Sheet').onClose;
    const beforeEarlyClose = closeRequests;
    const beforeEarlyCancel = cancellations.length;
    const earlyAttempt = submissions.at(-1);
    earlyClose();
    const earlyCancel = cancellations.at(-1);
    check('Close before the pending key renders cancels the exact attempt and dismisses',
      closeRequests === beforeEarlyClose + 1 && cancellations.length === beforeEarlyCancel + 1 &&
      earlyAttempt?.key === 'F' && earlyCancel?.service === earlyAttempt.service &&
      earlyCancel?.attemptId === earlyAttempt.attemptId);
    events.length = 0;
    const beforeEarlyReply = writes;
    await answer('F', true);
    check('a key reply after early Close cannot publish before the sheet hides',
      !events.length && writes === beforeEarlyReply);
    render(false);

    render(true);
    render(true);
    const idleClose = nodes.find(n => n.type === 'Sheet').onClose;
    const beforeIdleClose = closeRequests;
    const beforeIdleCancel = cancellations.length;
    render(true);
    idleClose();
    check('the current opening can close while idle after an unrelated render',
      closeRequests === beforeIdleClose + 1 && cancellations.length === beforeIdleCancel);
    render(false);
    render(true);
    const beforeReopenClose = closeRequests;
    idleClose();
    check('a Close callback from a prior opening cannot dismiss the reopened idle sheet',
      closeRequests === beforeReopenClose && cancellations.length === beforeIdleCancel);
    render(false);

    submit('G');
    const submitRenderClose = nodes.find(n => n.type === 'Sheet').onClose;
    const beforeStaleClose = closeRequests;
    const beforeStaleCancel = cancellations.length;
    earlyClose();
    check('a Close callback from the prior opening cannot cancel a replacement before it renders',
      closeRequests === beforeStaleClose && cancellations.length === beforeStaleCancel);
    render(true);
    submitRenderClose();
    check('a Close callback from the submit render is stale once the pending key has rendered',
      closeRequests === beforeStaleClose && cancellations.length === beforeStaleCancel);
    close();
    await answer('G', true);

    const queuedSubmit = prepareKey('queued').onSubmitEditing;
    const queuedBack = nodes.find(n => n.label === copy.back).onPress;
    const beforeQueuedSubmit = submissions.length;
    nodes.find(n => n.type === 'Sheet').onClose();
    queuedSubmit();
    check('a queued keyboard Submit cannot validate after Close before the sheet hides',
      submissions.length === beforeQueuedSubmit);
    render(false);
    render(true);
    render(true);
    const beforeReopenedSubmit = submissions.length;
    queuedSubmit();
    check('a queued keyboard Submit cannot validate in a reopened sheet',
      submissions.length === beforeReopenedSubmit);
    render(false);

    prepareKey('current draft');
    queuedBack();
    render(true);
    check('a queued Back cannot discard the reopened key form',
      nodes.find(n => n.type === 'Input')?.value === 'current draft');
    render(false);

    const oldKey = prepareKey('old key');
    const beforeEdit = submissions.length;
    oldKey.onChangeText('new key');
    oldKey.onSubmitEditing();
    check('a queued keyboard Submit cannot validate the old key before the edit renders',
      submissions.length === beforeEdit);
    render(true);
    oldKey.onSubmitEditing();
    check('a queued keyboard Submit cannot validate the old key after the edit renders',
      submissions.length === beforeEdit);
    nodes.find(n => n.type === 'Input').onSubmitEditing();
    check('a fresh Submit still validates the edited key',
      submissions.length === beforeEdit + 1 && submissions.at(-1)?.key === 'new key');
    render(false);

    submit('H');
    const replacedValidation = submissions.at(-1);
    const beforeAccountCancel = cancellations.length;
    const connectedAccount = { service: 'premiumize', connected: true, state: 'ok' };
    render(true, connectedAccount);
    render(true, connectedAccount);
    const accountCancel = cancellations.at(-1);
    check('a connected account update cancels the exact pending validation',
      cancellations.length === beforeAccountCancel + 1 && replacedValidation?.key === 'H' &&
      accountCancel?.service === replacedValidation.service && accountCancel?.attemptId === replacedValidation.attemptId);
    check('a connected account update clears the validation busy state',
      nodes.find(n => n.label === copy.cancel)?.disabled === false);
    events.length = 0;
    const beforeReplacedReply = writes;
    await answer('H', true);
    check('a superseded key reply cannot publish after the connected account update',
      !events.length && writes === beforeReplacedReply);

    const settle = () => new Promise(resolve => setImmediate(resolve));
    const disconnectSheet = () => nodes.find(n => n.type === 'Sheet' && n.title === copy.disconnectTitle('Premiumize'));
    const openDisconnect = async () => {
      render(true, connectedAccount);
      render(true, connectedAccount);
      nodes.find(n => n.label === copy.disconnect && n.variant === 'danger').onPress();
      await settle();
      render(true, connectedAccount);
      assert.equal(nodes.filter(n => n.type === 'Sheet' && n.visible).length, 0, 'both windows stay closed during the handoff');
      handoffs.shift()();
      render(true, connectedAccount);
      assert.ok(disconnectSheet().visible, 'the disconnect confirmation must be visible');
      return {
        press: nodes.find(n => n.label === copy.disconnect && n.variant === 'dangerFilled').onPress,
        dismiss: disconnectSheet().onClose,
      };
    };
    const dismissedConfirmation = await openDisconnect();
    dismissedConfirmation.dismiss();
    dismissedConfirmation.press();
    check('dismissal prevents a queued Disconnect before the next render', disconnects.length === 0);
    handoffs.shift()();
    disconnects.splice(0).forEach(call => call.resolve({ ok: false, code: 'CANCELLED' }));
    await settle();

    const confirmation = await openDisconnect();
    const confirmDisconnectButton = nodes.find(n => n.label === copy.disconnect && n.variant === 'dangerFilled');
    check('the Disconnect confirmation button carries guardKey and fullWidth',
      confirmDisconnectButton?.guardKey === 'premiumize:0' && confirmDisconnectButton?.fullWidth === true);
    const closeBeforeDisconnect = closeRequests;
    events.length = 0;
    notices.length = 0;
    confirmation.press();
    confirmation.press();
    render(true, connectedAccount);
    confirmation.press();
    check('queued Disconnect presses produce one native call before and after a busy render',
      disconnects.length === 1 && disconnects[0].service === 'premiumize');
    confirmation.dismiss();
    render(true, connectedAccount);
    check('a queued dismissal cannot close a confirmation while Disconnect is pending',
      disconnectSheet().visible && nodes.find(n => n.label === copy.cancel).disabled);
    const firstDisconnects = disconnects.splice(0);
    firstDisconnects[0].resolve({ ok: true });
    await settle();
    firstDisconnects.slice(1).forEach(call => call.resolve({ ok: false, code: 'CANCELLED' }));
    await settle();
    check('the winning Disconnect closes once and defers the notice until afterSheetCloses',
      events.join() === 'changed' && closeRequests === closeBeforeDisconnect + 1 && handoffs.length === 1);
    confirmation.press();
    check('the completed confirmation rejects a queued Disconnect before the next render', disconnects.length === 0);
    render(false);
    handoffs.shift()();
    check('the deferred Disconnect notice fires after the sheet closes',
      events.join() === 'changed,notice' && notices.at(-1)?.message === copy.disconnected('Premiumize'));

    const failedConfirmation = await openDisconnect();
    events.length = 0;
    notices.length = 0;
    failedConfirmation.press();
    disconnects.shift().resolve({ ok: false, code: 'INTERNAL' });
    await settle();
    failedConfirmation.press();
    check('a failed Disconnect retires callbacks from the failed confirmation', disconnects.length === 0);
    disconnects.splice(0).forEach(call => call.resolve({ ok: false, code: 'CANCELLED' }));
    await settle();
    render(true, connectedAccount);
    const disconnectBanner = nodes.find(n => n.type === 'Banner' && n.tone === 'danger');
    const retryDisconnectButton = nodes.find(n => n.label === copy.disconnect && n.variant === 'dangerFilled');
    check('a failed Disconnect shows an inline danger Banner without raising a root notice',
      !events.includes('notice') && disconnectBanner?.title === copy.disconnectFailed && retryDisconnectButton?.guardKey === 'premiumize:0');
    retryDisconnectButton.onPress();
    render(true, connectedAccount);
    check('a fresh confirmation callback can retry a failed Disconnect and clears the danger Banner',
      disconnects.length === 1 && !nodes.some(n => n.type === 'Banner' && n.tone === 'danger'));
    events.length = 0;
    disconnects.splice(0).forEach(call => call.resolve({ ok: true }));
    await settle();
    render(false);
    render(true, connectedAccount);
    handoffs.shift()();
    check('reopening a sheet before afterSheetCloses suppresses the stale Disconnect notice',
      !events.includes('notice'));
    render(false);

    // The service may have answered without settling whose key it is, and may never settle it by itself.
    const refreshes = [];
    modules['maglev-engine'].maglevEngine.debridRefreshAccount = service => new Promise(resolve => refreshes.push({ service, resolve }));
    modules['../../utils/debridCopy'].accountCheckCopy = code => ({ title: `title ${code}`, body: `body ${code}` });
    const button = label => nodes.find(n => label && n.label === label);
    const says = text => nodes.some(n => n.children === text);
    const checkingAccount = { service: 'premiumize', connected: true, state: 'checking', checkError: null };
    for (const checkError of [null, 'DEBRID_CONFIRM', 'DEBRID_UNKNOWN']) {
      render(true, { ...checkingAccount, checkError });
      render(true, { ...checkingAccount, checkError });
      check(`a check that ended with ${checkError ?? 'no answer'} offers another check, a new sign-in and Disconnect`,
        !!button(copy.checkAgain) && !!button(copy.signInAgain) && !!button(copy.disconnect));
      check(`a check that ended with ${checkError ?? 'no answer'} says what it waits for`,
        checkError ? says(`title ${checkError}`) && says(`body ${checkError}`) : says(copy.checkingBody('Premiumize')));
      render(false);
    }
    const stuck = { ...checkingAccount, checkError: 'DEBRID_CONFIRM' };
    const openStuck = () => { render(true, stuck); render(true, stuck); };
    openStuck();
    events.length = 0;
    button(copy.checkAgain)?.onPress();
    button(copy.checkAgain)?.onPress();
    render(true, stuck);
    check('Check again asks the service once and shows that it is asking',
      refreshes.length === 1 && refreshes[0].service === 'premiumize' && button(copy.checkAgain)?.loading === true);
    refreshes.splice(0).forEach(call => call.resolve({ ok: true }));
    await settle();
    render(true, stuck);
    check('the page reads the account again after the check', events.includes('changed') && button(copy.checkAgain)?.loading === false);
    button(copy.signInAgain)?.onPress();
    render(true, stuck);
    render(true, stuck);
    button(copy.pasteKeyButton)?.onPress();
    render(true, stuck);
    nodes.find(n => n.type === 'Input')?.onChangeText('second key');
    render(true, stuck);
    nodes.find(n => n.type === 'Input')?.onSubmitEditing();
    check('a new key can be used while the old one is still being checked', submissions.at(-1)?.key === 'second key');
    const secondReply = replies.get('second key');
    modules['../../utils/debridCopy'].debridErrorCopy = code => ({ title: `title ${code}`, body: 'what to do' });
    secondReply?.({ ok: false, code: 'DEBRID_CONFIRM' });
    await settle();
    render(true, stuck);
    check('a new key the service wants confirmed says so, not that the service was out of reach',
      nodes.find(n => n.type === 'Input')?.error === 'title DEBRID_CONFIRM. what to do');
    nodes.find(n => n.type === 'Input')?.onSubmitEditing();
    if (replies.has('second key')) await answer('second key', true);
    render(true, connectedAccount);
    render(true, connectedAccount);
    check('the sheet shows the account and inline success Banner once the new key works',
      !button(copy.pasteKeyButton) && !!button(copy.disconnect) && !button(copy.checkAgain) &&
      nodes.some(n => n.type === 'Banner' && n.tone === 'success' && n.title === copy.connected('Premiumize')));
    render(false);
    openStuck();
    check('a sheet opened again starts on the check, not on the last sign-in',
      !!button(copy.checkAgain) && !nodes.some(n => n.type === 'Banner'));
    render(false);

    // Code-view clipboard/open failures stay inline inside the open sheet and every ButtonPair child passes fullWidth.
    events.length = 0;
    render(true, null, 'torbox');
    render(true, null, 'torbox');
    check('start ButtonPair children pass fullWidth',
      button(copy.signInButton('TorBox'))?.fullWidth === true && button(copy.cancel)?.fullWidth === true);
    button(copy.signInButton('TorBox')).onPress();
    await settle();
    render(true, null, 'torbox');
    check('code ButtonPair children pass fullWidth',
      button(copy.openButton('TorBox'))?.fullWidth === true && button(copy.back)?.fullWidth === true);
    button(copy.copyButton(copy.codeWord.torbox)).onPress();
    await settle();
    render(true, null, 'torbox');
    check('copy failure shows an inline danger Banner instead of a root notice',
      !events.includes('notice') && nodes.some(n => n.type === 'Banner' && n.tone === 'danger' && n.title === copy.copyFailed));
    button(copy.openButton('TorBox')).onPress();
    await settle();
    render(true, null, 'torbox');
    check('open failure shows an inline danger Banner instead of a root notice',
      !events.includes('notice') && nodes.some(n => n.type === 'Banner' && n.tone === 'danger' && n.title === copy.openFailed('TorBox')));
    render(false, null, 'torbox');

    // An earlier list request may also be queued behind a completed disconnect.
    const reads = [], accountHooks = {};
    modules['maglev-engine'].maglevEngine.debridAccounts = () => new Promise(resolve => reads.push(resolve));
    const source = ts.transpileModule(read('utils/debridAccounts.ts'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    require('node:vm').runInNewContext(source, { exports: accountHooks, require: id => modules[id] ?? {} });
    slots.length = cursor = 0;
    const { reload } = accountHooks.useDebridAccounts();
    const before = reload(), after = reload();
    reads[1]({ ok: true, accounts: [] });
    await after;
    reads[0]({ ok: true, accounts: [{ service: 'premiumize', connected: true }] });
    await before;
    cursor = 0;
    check('a pre-disconnect list cannot restore the account in Settings', accountHooks.useDebridAccounts().accounts.length === 0);

    // A check that needs the user may never end: the screens must not read and draw it every 3 seconds for ever.
    {
      const timers = new Map(), listeners = new Set();
      const fast = () => [...timers.values()].filter(t => t.ms < 60000), slow = () => [...timers.values()].filter(t => t.ms >= 60000);
      let ticks = 0, asked = 0, stored = [];
      modules['react-native'].AppState = {
        addEventListener: (_, fn) => { listeners.add(fn); return { remove: () => listeners.delete(fn) }; },
      };
      modules['maglev-engine'].maglevEngine.debridAccounts = async () => { asked++; return { ok: true, accounts: structuredClone(stored) }; };
      const live = {};
      require('node:vm').runInNewContext(source, {
        exports: live, require: id => modules[id] ?? {},
        setInterval: (fn, ms) => { timers.set(++ticks, { fn, ms }); return ticks; }, clearInterval: id => timers.delete(id),
      });
      slots.length = 0;
      const draw = () => { cursor = 0; return live.useDebridAccounts(); };
      const settle = () => new Promise(resolve => setImmediate(resolve));
      const checkingAccount = { service: 'alldebrid', connected: true, state: 'checking', checkError: null };
      stored = [checkingAccount];
      await draw().reload();
      const first = draw().accounts;
      await draw().reload();
      check('an equal answer about the accounts draws nothing again', draw().accounts === first && timers.size === 1);
      stored = [{ ...checkingAccount, checkError: 'DEBRID_CONFIRM' }];
      await draw().reload();
      draw();
      check('a check that waits for you is not read every 3 seconds, only once a minute', fast().length === 0 && slow().length === 1);
      const waiting = draw().accounts;
      for (const t of slow()) t.fn();
      await settle();
      check('and an answer that says the same draws nothing again', draw().accounts === waiting);
      for (const fn of listeners) fn('background');
      check('nothing is read while Maglev is in the background', timers.size === 0);
      asked = 0;
      for (const fn of listeners) fn('active');
      await settle();
      check('coming back to Maglev reads the accounts again', asked === 1);
      for (let i = 0; i < 100 && fast().length; i++) { for (const t of fast()) t.fn(); await settle(); }
      check('and only for a short while', timers.size === 1 && slow().length === 1 && asked > 1 && asked < 20);
      // The phone asks the service again by itself, and that check can end well while the screen stays open.
      stored = [{ ...checkingAccount, state: 'ok' }];
      for (const t of slow()) t.fn();
      await settle();
      check('a check that ends while the screen stays open shows the account as working', live.usableServices(draw().accounts).join() === 'alldebrid');
      draw();
      check('an account whose check ended is left alone', timers.size === 0 && listeners.size === 0);
    }
    const host = read('native/maglev-core/src/debrid/host.rs');
    const candidates = host.split('async fn poll_candidate(')[1].split('\n#[test]')[0];
    const validation = host.split('pub fn debrid_signin_poll')[1].split('pub fn debrid_account')[0];
    check('device and pasted credentials remain candidates until the winning sign-in commits',
      candidates.includes('signin.poll(svc)') && candidates.includes('signin.check_key(svc, key)') &&
      validation.includes('poll_candidate(') && validation.includes('check_candidate(') &&
      !/\.note_(account|plan)|\.install_token\(|\.commit_account\(/.test(candidates + validation));
    const bridge = read(ENGINE_KT + 'debrid/DebridModulePart.kt');
    check('the bridge reserves the attempt before dispatch and forwards that exact ticket',
      /val ticket = reserve\(s\)\s*debrid\(promise\) \{ c -> block\(c, s, ticket\)/.test(bridge) &&
      /AsyncFunction\("debridSaveKey"\) \{ service: String, key: String, attemptId: String, promise: Promise ->\s*ordered\(promise, service, \{ DebridAccounts\.beginAttempt\(it, attemptId\) \}\) \{ c, s, attempt ->\s*DebridAccounts\.saveKey\(c, s, key, attempt\)/.test(bridge));
  }

  const cachedAccounts = read(ENGINE_KT + 'debrid/DebridAccounts.kt');
  const startup = cachedAccounts.split('fun handTokensToEngine')[1].split('private fun connect')[0];
  const connectAccount = cachedAccounts.split('private fun connect(')[1].split('fun disconnect(')[0];
  check('startup cannot use display metadata alone as proof of who owns a saved key',
    !/restoreAccountId\s*\(\s*DebridTokenStore\.account\s*\(/.test(startup));
  check('startup gates the entire Keystore result and cannot publish a validated sign-in',
    /handover\([\s\S]*DebridTokenStore\.readForRestore\(c, s\)[\s\S]*read == null \|\| !DebridTokenStore\.isCurrentRestore\(c, s, read\.pair\)[\s\S]*return@handover[\s\S]*when \(val key = read\.key\)[\s\S]*nativeRestoreDebridAccount\(s\.wire, key\.plain, read\.pair\.accountId\)/.test(startup) &&
    tokenStore.includes('if (proof != pairProof(service, sealed, json)) return null') &&
    !startup.includes('nativeSetDebridToken') && !startup.includes('nativeCommitDebridAccount') && !/validated\s*=\s*true/.test(cachedAccounts));
  const savedKeyCheck = read(ENGINE_KT + 'debrid/SavedKeyCheck.kt');
  check('a key saved without its account is checked with the service and never restored from the saved account',
    /if \(SavedKeyCheck\.hold\(c, s, sessions\.getValue\(s\)\)\) \{[\s\S]*?continue/.test(startup) &&
    savedKeyCheck.split('nativeCommitDebridAccount(').length === 2 &&
    /synchronized\(publication\)[\s\S]*nativeCommitDebridAccount\([\s\S]*account\["account_id"\] as String[\s\S]*DebridTokenStore\.proveKey\(c, service, saved, DebridAccounts\.accountJson\(account\)\)/.test(savedKeyCheck) &&
    !/DebridTokenStore\.account\(|nativeRestoreDebridAccount/.test(savedKeyCheck));
  check('only the refusal of the service marks an unchecked key',
    /REFUSALS = setOf\("DEBRID_SIGN_IN", "DEBRID_ACCOUNT_CLOSED"\)/.test(savedKeyCheck) &&
    /reply\["code"\] in REFUSALS -> refuse\(saved\.sealed\)/.test(savedKeyCheck));
  check('an account being checked is shown as such, not as signed out',
    /saved\.checking -> "checking"[\s\S]*"sign_in"/.test(cachedAccounts) &&
    /a\.state === 'checking'\) return \{ text: copy\.checkingAccount, danger: false \}/.test(read('utils/debridAccounts.ts')) &&
    /checkingAccount \? null : <Button label=\{debridCopy\.signIn\}/.test(read('app/add-torrent.tsx')));
  check('what a service said about a saved key reaches the screens',
    /"check_error" to \(if \(connected && saved\.checking\) SavedKeyCheck\.problem\(s\) else null\)/.test(cachedAccounts) &&
    /checkProblem \? checkProblem\.title/.test(read('app/add-torrent.tsx')));
  check('only a winning sign-in commits its key, account and plan together with the Keystore save',
    cachedAccounts.split('nativeCommitDebridAccount(').length === 2 &&
    /nativeCommitDebridAccount\(\s*service\.wire,\s*token\.trim\(\),\s*account\["account_id"\][^,]*,\s*account\["plan"\][^,]*,\s*BooleanSupplier \{ session\.replace \{ DebridTokenStore\.save\(c, service, token, cached\)/.test(connectAccount) &&
    connectAccount.includes('val cached = accountJson(account)') &&
    !connectAccount.includes('rememberAccount(') && !connectAccount.includes('saveAccount('));
  check('an acknowledged edit stores the sealed credential, display fields and cleared refusal together',
    tokenStore.includes('saveSealed(p, service, packed, accountJson)') &&
    tokenStore.includes('sealForSave(p, ::suspendSessions)') &&
    /seal\s*\{\s*suspendSessions\(\)\s*markResetCredentials\(p\)/.test(tokenStore) &&
    tokenStore.includes('NativeCore.nativeSuspendDebridSessions()') &&
    /synchronized\(publication\)[\s\S]*isCurrentRestore[\s\S]*nativeRestoreDebridAccount/.test(startup) &&
    /synchronized\(publication\)[\s\S]*nativeCommitDebridAccount/.test(connectAccount) &&
    /putString\(KEY_PREFIX \+ service\.wire, sealed\)\s*\.putString\(ACCOUNT_PREFIX \+ service\.wire, accountJson\)\s*\.putString\(PAIR_PREFIX \+ service\.wire, pairProof\(service, sealed, accountJson\)\)/.test(tokenStore) &&
    tokenStore.includes('if (p.edit().putPair(service, sealed, accountJson).remove(bad).commit()) return true'));
  const poll = read(ENGINE_KT + 'EngineHost.kt').split('private fun pollLocked()')[1].split('val torrents =')[0];
  check('poll captures account revisions before reading Rust and checks them before saving a refusal or plan',
    /val revisions = DebridAccounts\.captureRevisions\(\)[\s\S]*val raw = call \{ NativeCore\.nativeListTorrents\(\) \}[\s\S]*syncBadMarks\(it, res, revisions\)/.test(poll) &&
    /sessions\.getValue\(s\)\.publish\(revisions\.getValue\(s\), a\) \{[\s\S]{0,220}setBad[\s\S]{0,130}keepPlan/.test(cachedAccounts));
  check('account cache keeps both optional Premiumize limits',
    ['limit_used', 'booster_points'].every(k => cachedAccounts.includes('"' + k + '" to') && cachedAccounts.includes('cached["' + k + '"]')));
  const accountsSrc = read('utils/debridAccounts.ts');
  check('usableServices skips a Free TorBox account', /function usableServices[\s\S]*?!isFreeTorBox\(a\)/.test(accountsSrc) && /service === 'torbox' && a\.connected && a\.plan === 'free'/.test(accountsSrc));
  check('the card never sends to a Free TorBox account', /"torbox" && it\["plan"\] == "free"/.test(share));
  check('Settings default cannot pick a Free TorBox account', /!isFreeTorBox\(a\)/.test(read('app/settings/debrid.tsx')));
  const storage = read('app/settings/downloads.tsx');
  check('Downloads screen has the toggle (moved from Storage in 0.25)', /addWithoutAsking/.test(storage) && /<Toggle/.test(storage));
  const copy = read('constants/copy.ts');
  const m = /\/\/ region quick share[\s\S]*?\/\/ endregion quick share/.exec(copy);
  check('copy block is marked', !!m);
  check('copy has the card strings', m && /No link in what you shared/.test(m[0]) && /This is a web page, not a file/.test(m[0]) && /Added to Maglev/.test(m[0]));
  const text = read(ENGINE_KT + 'share/QuickShareText.kt');
  const { setting: _setting, savesTo, alreadyIn, ...quickCopy } = (await import('../constants/copy.ts')).quickShareCopy;
  function plainText(value) {
    if (typeof value === 'string') return [value];
    if (value && typeof value === 'object') return Object.values(value).flatMap(plainText);
    return [];
  }
  const strings = plainText(quickCopy);
  const nativeCopy = new Set([...text.matchAll(/R\.string\.(maglev_quick_\w+)/g)].map((match) => android[match[1]]));
  const missing = strings.filter((value) => !nativeCopy.has(value));
  check('every plain copy string is mirrored in Kotlin', strings.length > 8 && missing.length === 0, missing.join(' | '));
  const folder = 'Downloads 100%';
  check('file and video cards use the shared Saves to wording with the folder',
    [...cardSource.matchAll(/\b[sv]\.savesTo\?\.let \{[^\n]*text\(R\.string\.maglev_share_card_saves_to, it\)/g)].length === 2 &&
    android.maglev_share_card_saves_to?.replace('%1$s', () => folder) === `${savesTo} ${folder}`);
  check('duplicate toasts use the standalone wording without progress',
    act.includes('toast(QuickShareText.ALREADY_IN)') &&
    text.includes('ALREADY_IN get() = text(R.string.maglev_quick_already_in)') &&
    android.maglev_quick_already_in === alreadyIn);
  const progress = 42;
  check('the existing-transfer card uses the shared Already in Maglev wording with progress',
    /e != null -> CardState\(glyph, title, text\(R\.string\.maglev_share_card_already_in_progress, e\.percent\)/.test(act) &&
    android.maglev_share_card_already_in_progress?.replace('%1$d', String(progress)).replaceAll('%%', '%') === `${alreadyIn} · ${progress}% done`);

  // --- plugin output ---
  console.log('plugin manifest');
  const plugin = require('../plugins/withShareIntents.js');
  check('plugin exports applyQuickShareManifest', typeof plugin.applyQuickShareManifest === 'function');
  const ACT = 'com.maglev.engine.share.QuickShareActivity';
  const fromAppJson = JSON.parse(read('app.json')).expo.android.intentFilters;
  const asXml = (f) => ({
    action: [{ $: { 'android:name': `android.intent.action.${f.action}` } }],
    category: f.category.map((c) => ({ $: { 'android:name': `android.intent.category.${c}` } })),
    data: f.data.map((d) => ({ $: Object.fromEntries(Object.entries(d).map(([k, v]) => [`android:${k}`, v])) })),
  });
  const mainFilters = [
    ...fromAppJson.map(asXml),
    { action: [{ $: { 'android:name': 'android.intent.action.VIEW' } }], category: [{ $: { 'android:name': 'android.intent.category.DEFAULT' } }], data: [{ $: { 'android:scheme': 'maglev' } }] },
  ];
  const manifest = () => ({
    manifest: {
      application: [{ activity: [{ $: { 'android:name': '.MainActivity' }, 'intent-filter': JSON.parse(JSON.stringify(mainFilters)) }] }],
    },
  });
  const run = (mf) => plugin.applyQuickShareManifest(mf);
  const out = run(manifest());
  const acts = out.manifest.application[0].activity;
  const quick = acts.find((a) => a.$['android:name'] === ACT);
  const main = acts.find((a) => a.$['android:name'] === '.MainActivity');
  check('activity declared', !!quick);
  check('activity is exported, off the recents list, own affinity', quick && quick.$['android:exported'] === 'true' && quick.$['android:excludeFromRecents'] === 'true' && quick.$['android:taskAffinity'] === '');
  check('activity uses the translucent theme', quick && quick.$['android:theme'] === '@style/MaglevQuickShare');
  const flat = (a) => (a['intent-filter'] || []).map((f) => ({
    actions: (f.action || []).map((x) => x.$['android:name'].split('.').pop()),
    cats: (f.category || []).map((x) => x.$['android:name'].split('.').pop()),
    data: (f.data || []).map((x) => x.$),
  }));
  const qf = flat(quick);
  const hasAction = (n) => qf.some((f) => f.actions.includes(n));
  check('quick share gets SEND text/plain', qf.some((f) => f.actions.includes('SEND') && f.data.some((d) => d['android:mimeType'] === 'text/plain')));
  check('quick share gets SEND_MULTIPLE', hasAction('SEND_MULTIPLE'));
  check('quick share gets the magnet filter', qf.some((f) => f.actions.includes('VIEW') && f.data.some((d) => d['android:scheme'] === 'magnet')));
  check('quick share gets the torrent file filter', qf.some((f) => f.actions.includes('VIEW') && f.data.some((d) => d['android:pathPattern'] === '.*\\.torrent')));
  const isHttp = (f) => f.data.some((d) => d['android:scheme'] === 'http' || d['android:scheme'] === 'https');
  const web = qf.filter((f) => isHttp(f) && f.data.some((d) => d['android:mimeType']));
  check('one typed http(s) filter for other browsers', web.length === 1);
  const w = web[0] || { data: [], cats: [] };
  const mimes = w.data.map((d) => d['android:mimeType']).filter(Boolean);
  check('http(s) filter has both schemes', w.data.some((d) => d['android:scheme'] === 'http') && w.data.some((d) => d['android:scheme'] === 'https'));
  check('http(s) filter takes whole type families', ['application/*', 'binary/octet-stream', 'video/*', 'audio/*', 'image/*', 'font/*'].every((t) => mimes.includes(t)), mimes.join(','));
  check('http(s) filter has no text type', !mimes.some((t) => /^text\//.test(t) || t === '*/*' || t === '*'));

  // A small copy of IntentFilter.match for VIEW intents: every intent category must be in the filter, the scheme must
  // be listed, a typed filter needs a matching type (a partial "x/*" takes any subtype), an untyped one needs no type,
  // and host/path rules apply when present (pathPattern ".*\\.ext" read as a suffix test, good enough here).
  const matches = (f, intent) => {
    if (!f.actions.includes('VIEW')) return false;
    if (!intent.cats.every((c) => f.cats.includes(c))) return false;
    const u = new URL(intent.url);
    const scheme = u.protocol.slice(0, -1);
    if (!f.data.some((d) => d['android:scheme'] === scheme)) return false;
    const types = f.data.map((d) => d['android:mimeType']).filter(Boolean);
    if (types.length) {
      if (!intent.type) return false;
      const [major] = intent.type.split('/');
      if (!types.some((t) => t === intent.type || t === `${major}/*`)) return false;
    } else if (intent.type) return false;
    const pp = f.data.map((d) => d['android:pathPattern'] || d['android:pathSuffix']).filter(Boolean);
    if (pp.length && !pp.some((p) => u.pathname.endsWith(p.replace(/^(\.\*(\\\.\.\*)*)/, '').replace(/\\\./g, '.')))) return false;
    return true;
  };
  const answers = (intent) => qf.some((f) => matches(f, intent));
  // Firefox and its forks (Fennec, Iceraven, ...): "Downloads managed by another app" asks for VIEW url + Content-Type
  // + BROWSABLE, and drops any app that answers an untyped BROWSABLE VIEW of a sample page (a browser).
  const ff = (type) => ({ url: 'https://dl.example.com/get?id=1', type, cats: ['BROWSABLE'] });
  for (const t of ['application/octet-stream', 'application/vnd.android.package-archive', 'application/x-apple-diskimage', 'application/x-xz', 'application/x-rar', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'image/png', 'video/x-matroska', 'audio/mpeg', 'font/woff2', 'binary/octet-stream']) {
    check(`Firefox download prompt lists Maglev for ${t}`, answers(ff(t)));
  }
  check('a page opened with type text/html never offers Maglev', !answers(ff('text/html')));
  check('Firefox browser probe (untyped sample page) never matches: Maglev is not a browser', !answers({ url: 'http://www.mozilla.org/index.html', type: null, cats: ['BROWSABLE'] }) && !answers({ url: 'https://www.mozilla.org/index.html', type: null, cats: ['BROWSABLE'] }));
  check('a plain link tap (untyped, BROWSABLE) to a file never offers Maglev', !answers({ url: 'https://example.com/a/movie.mp4', type: null, cats: ['BROWSABLE'] }));
  check('Kiwi probe (untyped, no category) still lists Maglev', answers({ url: 'http://test.com/file.rar', type: null, cats: [] }));
  check('an untyped page link from another app never matches', !answers({ url: 'https://example.com/news/article', type: null, cats: [] }));
  check('typed http(s) filter is BROWSABLE and DEFAULT', w.cats.includes('BROWSABLE') && w.cats.includes('DEFAULT') && w.cats.length === 2);

  // Download manager pickers (issue #89). Kiwi and its forks list apps that answer
  // VIEW http://test.com/file.rar with no type, so a typed filter never shows up there.
  const hand = qf.filter((f) => isHttp(f) && !f.data.some((d) => d['android:mimeType']));
  check('one untyped http(s) filter, for download manager pickers', hand.length === 1);
  const h = hand[0] || { data: [], cats: [], actions: [] };
  const paths = h.data.map((d) => d['android:pathPattern']).filter(Boolean);
  const suffixes = h.data.map((d) => d['android:pathSuffix']).filter(Boolean);
  check('picker filter is VIEW, DEFAULT only, never BROWSABLE', h.actions.join() === 'VIEW' && h.cats.join() === 'DEFAULT');
  check('picker filter has both schemes and any host', ['http', 'https'].every((s) => h.data.some((d) => d['android:scheme'] === s)) && h.data.some((d) => d['android:host'] === '*'));
  check('picker filter never matches a bare link: every path rule ends in a file extension', paths.length > 0 && paths.every((p) => /\\\.[a-z0-9]+$/.test(p)) && suffixes.every((p) => /^\.[a-z0-9]+$/.test(p)));
  check('picker filter has no path, pathPrefix or type that would widen it', h.data.every((d) => !d['android:path'] && !d['android:pathPrefix'] && !d['android:pathAdvancedPattern']));
  const exts = new Set(suffixes.map((p) => p.slice(1)));
  check('picker filter covers rar (the Kiwi probe), zip, mp4, iso, torrent', ['rar', 'zip', 'mp4', 'iso', 'torrent'].every((e) => exts.has(e)), [...exts].join(','));
  check('picker filter has no apk', !exts.has('apk') && !paths.some((p) => /apk$/.test(p)));
  const ktExt = (read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/ShareClassify.kt').match(/FILE_EXTENSIONS = setOf\(([\s\S]*?)\)/) || [])[1] || '';
  const classifyExts = [...ktExt.matchAll(/"([a-z0-9]+)"/g)].map((m) => m[1]).filter((e) => e !== 'apk');
  check('picker extensions are the classifier list (minus apk) plus torrent', classifyExts.length > 20 && classifyExts.every((e) => exts.has(e)) && exts.size === classifyExts.length + 1, `${exts.size} vs ${classifyExts.length}`);
  // PatternMatcher's ".*" stops at the first later dot, so "/v1.2/a.rar" needs ".*\..*\.rar". pathSuffix fixes it on API 31+.
  check('picker filter repeats each pattern for paths with more dots (pre-API 31)', paths.includes('.*\\.rar') && paths.includes('.*\\..*\\.rar') && paths.includes('.*\\..*\\..*\\.rar'));

  const allHttp = qf.concat(flat(main)).filter(isHttp);
  check('every http(s) filter has a mime type or file extension paths', allHttp.length === 2 && allHttp.every((f) => f.data.some((d) => d['android:mimeType']) || f.data.some((d) => d['android:pathPattern'])));
  check('the picker filter is not BROWSABLE, the typed filter is', allHttp.every((f) => f.data.some((d) => d['android:mimeType']) ? f.cats.includes('BROWSABLE') : !f.cats.includes('BROWSABLE')));
  check('MainActivity has no http(s) filter', flat(main).filter(isHttp).length === 0);
  const mf = flat(main);
  check('MainActivity lost SEND, SEND_MULTIPLE, magnet and torrent filters', mf.every((f) => !f.actions.some((a) => /^SEND/.test(a)) && !f.data.some((d) => d['android:scheme'] === 'magnet' || /torrent/.test(d['android:mimeType'] || '') || /torrent/.test(d['android:pathPattern'] || ''))));
  check('MainActivity keeps its own scheme filter', mf.some((f) => f.data.some((d) => d['android:scheme'] === 'maglev')));
  const twice = run(out);
  check('plugin is idempotent', twice.manifest.application[0].activity.filter((a) => a.$['android:name'] === ACT).length === 1 && flat(twice.manifest.application[0].activity.find((a) => a.$['android:name'] === ACT)).length === qf.length);
  assert.throws(() => run({ manifest: { application: [{ activity: [] }] } }), /MainActivity/);

  // Open with Maglev for web links: one alias that Android counts as a browser (VIEW + BROWSABLE + http and https, no host,
  // path or type) and that can be switched off on its own. Any extra rule on it would stop Android listing Maglev.
  const aliases = out.manifest.application[0]['activity-alias'] || [];
  const alias = aliases.find((a) => a.$['android:name'] === 'com.maglev.OpenWebLink');
  check('browser alias: declared once, exported, enabled in the manifest, aimed at the card', !!alias && aliases.filter((a) => a.$['android:name'] === 'com.maglev.OpenWebLink').length === 1 && alias.$['android:exported'] === 'true' && alias.$['android:enabled'] === 'true' && alias.$['android:targetActivity'] === ACT);
  const af = alias ? flat(alias) : [];
  check('browser alias: exactly one filter, VIEW with DEFAULT and BROWSABLE', af.length === 1 && af[0].actions.join() === 'VIEW' && [...af[0].cats].sort().join() === 'BROWSABLE,DEFAULT');
  check('browser alias: http and https only, no host, path or type', af.length === 1 && af[0].data.length === 2 && af[0].data.every((d) => Object.keys(d).length === 1 && (d['android:scheme'] === 'http' || d['android:scheme'] === 'https')) && af[0].data.some((d) => d['android:scheme'] === 'http') && af[0].data.some((d) => d['android:scheme'] === 'https'));
  check('browser alias: the card keeps its own filters', flat(quick).length === qf.length && !(alias && quick['intent-filter'].includes(alias['intent-filter'][0])));
  check('browser alias: replaces only its own, keeps the app icon aliases', (() => {
    const mf = manifest();
    mf.manifest.application[0]['activity-alias'] = [{ $: { 'android:name': 'com.maglev.MaglevIcon_lime' } }];
    const both = run(run(mf)).manifest.application[0]['activity-alias'].map((a) => a.$['android:name']);
    return both.length === 2 && both.includes('com.maglev.MaglevIcon_lime') && both.includes('com.maglev.OpenWebLink');
  })());
  check('browser alias: a plain link tap is a browser link, a typed or host-bound filter would not be', af.length === 1 && matches({ ...af[0], actions: af[0].actions }, { url: 'https://example.com/news/article', type: null, cats: ['BROWSABLE', 'DEFAULT'] }));
  {
    const qa = read(ENGINE_KT + 'share/QuickShareActivity.kt');
    const ol = read(ENGINE_KT + 'share/OpenLinks.kt');
    const mod = read(ENGINE_KT + 'share/MaglevQuickShareModule.kt');
    check('alias routing: the alias name is the same in the plugin and Kotlin', plugin.OPEN_WEB_LINK === 'com.maglev.OpenWebLink' && qa.includes('"com.maglev.OpenWebLink"') && ol.includes('"com.maglev.OpenWebLink"'));
    check('alias routing: an alias link counts as from a browser (never trusted, never added unasked)', /val fromBrowser = viaAlias \|\|/.test(qa));
    check('alias routing: an alias link is judged by its path, not by text in it', /ShareClassify\.classifyWebLink\(aliasLink/.test(qa) && /fun classifyWebLink/.test(read(ENGINE_KT + 'share/ShareClassify.kt')));
    check('alias routing: a page goes straight to the browser, with no card and no request', /aliasLink != null && cls\.kind == ShareKind\.WEB_PAGE && !aliasShare\) \{\s*launchApp\("maglev:\/\/browser\?url=" \+ Uri\.encode\(aliasLink\)\)/.test(qa));
    check('alias routing: a cloud share link through Open with gets the engine check, a BROWSABLE one does not', /val aliasShare = aliasLink != null && QuickShareAdd\.isCloudShareLink\(aliasLink\)/.test(qa) && /checking = cls\.kind == ShareKind\.WEB_PAGE &&\s*\(!fromBrowser \|\| \(aliasShare && !original\.hasCategory\(Intent\.CATEGORY_BROWSABLE\)\)\)/.test(qa));
    check('alias routing: a video page gets the browser line on its card', /viaAlias = aliasLink != null/.test(qa) && /openInBrowserLine\) listOf\(VButton\(CardAction\.OPEN_BROWSER/.test(read(ENGINE_KT + 'share/QuickVideoFlow.kt')));
    check('switch: Kotlin turns the alias off with DONT_KILL_APP and skips an unchanged state', /COMPONENT_ENABLED_STATE_DISABLED/.test(ol) && /DONT_KILL_APP/.test(ol) && /if \(state != want\)/.test(ol) && !/SYNCHRONOUS/.test(ol));
    check('switch: the module exposes setOpenLinks and openLinksState', /Function\("setOpenLinks"\)/.test(mod) && /Function\("openLinksState"\)/.test(mod));
    const { normalizeBrowserPrefs, defaultBrowserPrefs } = await import('../utils/prefs/browser.ts');
    check('switch: on by default', defaultBrowserPrefs().openLinksFromApps === true);
    check('switch: a missing or non-boolean value reads as on, only false is off', normalizeBrowserPrefs({}).openLinksFromApps === true && normalizeBrowserPrefs({ openLinksFromApps: 'no' }).openLinksFromApps === true && normalizeBrowserPrefs({ openLinksFromApps: false }).openLinksFromApps === false);
    const sc = read('context/SettingsContext.tsx');
    check('switch: the alias follows the pref at start and on every change', /setOpenLinks\(on\)/.test(sc) && /subscribeBrowserPrefs\(push\)/.test(sc));
  }

  console.log('native wiring');
  {
    const qa = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareActivity.kt');
    check('VIEW hand-offs use the browser file name', /ACTION_VIEW\) found = ShareClassify\.withHandOffName\(found, handOffName\(original\)\)/.test(qa) && /"com\.android\.extra\.filename"/.test(qa));
  }
  const styles = read('modules/maglev-engine/android/src/main/res/values/quick_share.xml');
  check('theme resource', /name="MaglevQuickShare"/.test(styles) && /windowIsTranslucent/.test(styles));
  check('activity finishes without starting MainActivity for the card', !/startActivity[\s\S]{0,40}MainActivity\.class/.test(act));
  check('activity adds through EngineHost add paths', /EngineHost\.addTorrent|QuickShareAdd\.add/.test(act + read(ENGINE_KT + 'share/QuickShareAdd.kt')));
  const add = read(ENGINE_KT + 'share/QuickShareAdd.kt');
  check('a blocked torrent name gives the same local address guidance before and after Add',
    add.includes('localTorrentAddress = meta["code"] == "LAN_ADDRESS"') &&
    add.includes('!localTorrentAddress && loaded && restore == canRepair') &&
    /out.code == "LAN_ADDRESS" && cls.kind == ShareKind.TORRENT_FILE -> \{\s*if \(card == null\) attachCard\(\)\s*info = info.copy\(localTorrentAddress = true\)\s*render\(\)/.test(act) &&
    /info.localTorrentAddress -> CardState\([\s\S]{0,150}QuickShareText.LOCAL_TORRENT,[\s\S]{0,70}CardAction.PASTE_ANOTHER/.test(act) &&
    /LOCAL_TORRENT get\(\) = text\(R\.string\.maglev_quick_local_torrent\)/.test(text) &&
    /name="maglev_quick_local_torrent">[^<]*IP address or \.local name/.test(read('modules/maglev-engine/android/src/main/res/values/strings.xml')) &&
    act.includes('if (info.localTorrentAddress) "maglev://add-torrent" else "maglev://add-download"'));
  check('only matching file metadata can offer repair instead of Open',
    add.includes('cls.kind == ShareKind.TORRENT_FILE && meta["can_repair"] == true') &&
    add.includes('if (info.canRepair) return null') && act.includes('info.canRepair -> CardState'));
  check('torrent buttons and stale taps both wait for inspection and only Restore can repair',
    act.includes('addButton(CardAction.RESTORE, QuickShareText.REPAIR') &&
    act.includes('CardAction.RESTORE -> download(restore = true)') &&
    act.includes('info.allowsTorrentAction(loaded, action == CardAction.RESTORE, queued)') &&
    act.includes('!info.allowsTorrentAction(loaded, restore, queued)') &&
    add.includes('loaded && restore == canRepair && !(restore && queued)'));
  const download = act.split('private fun download(queued:')[1]?.split('\n    }')[0] ?? '';
  const [beforeWorker, inWorker] = download.split('worker.execute {');
  const repair = add.split('val res = if (repairHash != null) {')[1]?.split('} else if')[0] ?? '';
  check('the card binds the preview hash at the Restore tap and sends only that repair option',
    /val repairHash = if \(restore\) info\.infoHash \?: return else null/.test(beforeWorker) &&
    /QuickShareAdd\.add\([\s\S]*?repairHash = repairHash/.test(inWorker ?? '') &&
    /^\s*EngineHost\.addTorrent\(\s*localTorrent \?: cls\.source \?: "",\s*mapOf\("repair_info_hash" to repairHash\)(?:,\s*restorePauseEpoch = restorePauseEpoch,?)?\s*\)\s*$/.test(repair));
  check('Restore captures Pause all before the worker can start and passes that same sample to it',
    /val repairHash = .*\n\s*(?:\/\/[^\n]*\n\s*)*val restorePauseEpoch = if \(repairHash != null\) EngineHost\.pauseAllsSoFar\(\) else null\s*adding = true/.test(beforeWorker) &&
    /QuickShareAdd\.add\([\s\S]*?repairHash = repairHash,\s*restorePauseEpoch = restorePauseEpoch/.test(inWorker ?? ''));
  check('the share worker forwards the Restore sample as an internal argument outside the options map',
    /fun add\([^)]*restorePauseEpoch: Long\? = null/.test(add) &&
    /mapOf\("repair_info_hash" to repairHash\),\s*restorePauseEpoch = restorePauseEpoch/.test(repair));
  const engineHost = read(ENGINE_KT + 'EngineHost.kt');
  const trustedAdd = engineHost.split('internal fun addTorrent(')[1]?.split('\n    }')[0] ?? '';
  const localAdd = engineHost.split('private fun addLocalTorrent(')[1]?.split('\n    }')[0] ?? '';
  check('the engine uses the trusted sample for the journal and native epoch while ordinary callers still sample locally',
    /fun addTorrent\(source: String, options: Map<String, Any\?>\): Map<String, Any\?>\s*=\s*addTorrent\(source, options, restorePauseEpoch = null\)/.test(engineHost) &&
    /restorePauseEpoch: Long\?[\s\S]*?val pausesBefore = restorePauseEpoch \?: pauseAllsSoFar\(\)[\s\S]*?localizeSource\(source\)[\s\S]*?addLocalTorrent\(src, options, pausesBefore\)/.test(trustedAdd) &&
    /opts\["host_pause_epoch"\] = pausesBefore[\s\S]*?NativeCore\.nativeAddTorrent\(src, Json\.toJson\(opts\)\)[\s\S]*?val pauseCount = pauseAlls\.get\(\)[\s\S]*?shouldPauseRestoredTorrent\(pausesBefore, pauseCount, marked, snapshot\)/.test(localAdd) &&
    /if \(pausedForAll && !hostPauseAll\.remember\(setOf\(key\)\)\)[\s\S]*?finishTorrentTicket\(ticket, pauseForAll = pausedForAll\)/.test(localAdd) &&
    /if \(outcome == NativeCore\.TICKET_FINISH_PAUSE_REQUIRED\) \{\s*if \(!hostPauseAll\.remember\(setOf\(key\)\)\)[\s\S]*?return@held\s*\}\s*outcome = finishTorrentTicket\(ticket, pauseForAll = true\)/.test(localAdd));
  check('repair confirmation takes precedence over a fresh add notice',
    add.includes('res["repaired"] == true') && /out.repaired ->.*QuickShareText.REPAIRED/.test(act));

  check('add path reuses addTorrent and addDownload', /EngineHost\.addTorrent\(/.test(add) && /EngineHost\.addDownload\(/.test(add));
  check('add path starts the engine and the service', /EngineHost\.ensureStarted\(\)/.test(add) && /BackgroundStart\.start\(/.test(add));
  check('EngineHost exposes ensureStarted', /fun ensureStarted\(/.test(read(ENGINE_KT + 'EngineHost.kt')));
  check('routes: browser url and free space', /maglev:\/\/browser\?url=/.test(act) && /maglev:\/\/free-space/.test(act));
  check('successful add uses the Added to Maglev toast', /toast\([^\n]*else QuickShareText\.ADDED\)/.test(finishAdd) &&
    text.includes('val ADDED get() = text(R.string.maglev_quick_added)') && android.maglev_quick_added === 'Added to Maglev');
  check('no Compose in the share code', !/androidx\.compose/.test(act + read(ENGINE_KT + 'share/QuickShareCard.kt')));
  // Issue #162: Soul Browser's hand-off reached the card with "No link in what you shared" while the same link pasted worked.
  check('#162 text extras are read as CharSequence (styled text kept the link from getStringExtra)',
    /getCharSequenceExtra\(key\)/.test(act) && !/getStringExtra\(Intent\.EXTRA_TEXT\)/.test(act));
  check('#162 every place a link can be: stream, text, clip data, subject, originating URI, link extras',
    ['EXTRA_STREAM', 'EXTRA_TEXT', 'clipData', 'EXTRA_SUBJECT', 'EXTRA_ORIGINATING_URI', 'LINK_EXTRAS'].every((k) => act.includes(k)));
  check('#162 the first candidate with a link wins (a shared file no longer hides the URL text)', /ShareClassify\.classifyFirst\(/.test(act));
  check('#162 the No-link card offers Copy details with the hand-off shape, never values',
    /CardAction\.COPY_DETAILS, QuickShareText\.COPY_DETAILS/.test(act) && /describeHandOff\(/.test(act) && text.includes('val COPY_DETAILS get() = text(R.string.maglev_quick_copy_details)') && android.maglev_quick_copy_details === 'Copy details');
  // Download right away: one video starts at once with a bar; anything needing a choice still gets the card.
  {
    const gate = /if \(!fromBrowser && !VideoHosts\.isPlaylist\(applicationContext, link\) && QuickSharePrefs\.shareDownloads\(applicationContext\)\) \{\s*shareDirect\(link\)/;
    check('a share starts at once only with the setting on, never from a web page or for a playlist, album or set', gate.test(act));
    const direct = act.slice(act.indexOf('private fun shareDirect('), act.indexOf('private fun showBar('));
    const askAt = direct.indexOf('quality == "ask"');
    const notifAt = direct.indexOf('VideoNotices.canPost(app)');
    const writeAt = direct.indexOf('VideoJobs.createDirect(');
    check('Ask each time for video and notifications off open the card before any job is written',
      askAt > 0 && notifAt > askAt && writeAt > notifAt && /!audio && quality == "ask"/.test(direct) && /shareNote = QuickShareText\.NEEDS_NOTIFICATIONS/.test(direct));
    check('the bar shows only after the job is on disk; a failed write opens the card saying so, and a live job of the link gets Already',
      /is VideoJobs\.Direct\.Added -> showBar\(/.test(direct) && /VideoJobs\.Direct\.Already -> showBar\(QuickShareText\.BAR_ALREADY, site, null\)/.test(direct) &&
        /VideoJobs\.Direct\.Failed -> \{\s*startVideo\(url[^)]*\)\s*video\?\.writeFailed\(\)/.test(direct) && /BAR_STARTS_LATER/.test(direct));
    const show = act.slice(act.indexOf('private fun showBar('), act.indexOf('/** The title the sending app put'));
    check('the bar window wraps the bar, lets outside taps through and closes on them; Undo cancels the job, then says Cancelled',
      /setLayout\(ViewGroup\.LayoutParams\.MATCH_PARENT, ViewGroup\.LayoutParams\.WRAP_CONTENT\)/.test(show) && /FLAG_NOT_TOUCH_MODAL or WindowManager\.LayoutParams\.FLAG_WATCH_OUTSIDE_TOUCH/.test(show) &&
        /MotionEvent\.ACTION_OUTSIDE\) \{\s*finish\(\)/.test(act) && /VideoJobs\.cancel\(app, id\)/.test(show) && /BAR_CANCELLED/.test(show) && /launchApp\("maglev:\/\/from\/notification"\)/.test(show));
    const barKt = read(ENGINE_KT + 'share/QuickShareBar.kt');
    check('the bar: a Pixelarticons tile, 44 dp buttons, no progress, announced, stays at most as long as Undo can take back an add',
      /IconView\(context, Icon\.VIDEO/.test(barKt) && /minHeight = dp\(44\)/.test(barKt) && /minWidth = dp\(44\)/.test(barKt) && !/ProgressBar|animate\(\)/.test(barKt) &&
        /getRecommendedTimeoutMillis\(/.test(barKt) && /RECENT_ADD_MS - /.test(barKt) && /ACCESSIBILITY_LIVE_REGION_POLITE/.test(barKt));
    const notices = read(ENGINE_KT + 'videosites/VideoNotices.kt');
    check('the notifications check covers the app switch and a blocked Problems channel', /fun canPost\(/.test(notices) && /areNotificationsEnabled\(\)/.test(notices) && /IMPORTANCE_NONE/.test(notices));
    const flow = read(ENGINE_KT + 'share/QuickVideoFlow.kt');
    check('the card shows the Ask each time hint with Change whenever the stored quality asks, whatever path opened it', !/askHint/.test(flow) && /if \(asks\) QuickShareText\.ASK_HINT/.test(flow) && /if \(asks\) listOf\(VButton\(CardAction\.CHANGE_SETTINGS/.test(flow) && /CardAction\.CHANGE_SETTINGS, QuickShareText\.CHANGE/.test(flow) && /settings\/video-sites\?focus=video-sites-quality/.test(flow));
  }
  // Issue #309: Soul Browser sends no action, the link as data and a mime type. 1.1 closed the card on it with nothing shown.
  check('#309 only a maglev:// route closes the card silently',
    /action == null && original\.data\?\.scheme\.equals\("maglev", ignoreCase = true\)\)\s*\{\s*rejectRoute\(\)/.test(act)
      && !/action == null && original\.data != null\)\s*\{\s*rejectRoute\(\)/.test(act));
  check('#309 a no-action hand-off with data is read as a VIEW',
    /if \(original\.action == null && original\.data != null\) original\.action = Intent\.ACTION_VIEW/.test(act));
  check('no system monospace', !/Typeface\.MONOSPACE|"monospace"/.test(read(ENGINE_KT + 'share/QuickShareCard.kt')));

  // The video card: an audio-only page saves as audio, the switch needs both kinds, and Add anyway reaches the job.
  const flow = read(ENGINE_KT + 'share/QuickVideoFlow.kt');
  const jobs = read(ENGINE_KT + 'videosites/VideoJobs.kt');
  const sites = read(ENGINE_KT + 'videosites/VideoSites.kt');
  check('video card: a read without an explicit choice defaults to an available format',
    /Kind\.VIDEO !in available -> Kind\.AUDIO\s*Kind\.AUDIO !in available -> Kind\.VIDEO/.test(flow));
  check('video card: the Video | Audio switch shows only when both kinds exist', /if \(hasSwitch\(\)\) segment\(\)/.test(flow) && !/if \(hasAudio\(\)\) segment\(\)/.test(flow));
  const kindsFn = /private fun kinds\(keepPicked: Boolean = true\): List<Kind> = listOfNotNull\(([\s\S]*?)\n    \)/.exec(flow);
  check('video card: the switch lists All, Video, Audio, Photo, retaining the tapped Video or Audio if unavailable',
    !!kindsFn && /Kind\.ALL\.takeIf \{ isMixed\(\) \},\s*Kind\.VIDEO\.takeIf \{ hasVideo\(\) \|\| \(keepPicked && pickedKind == it\) \},\s*Kind\.AUDIO\.takeIf \{ hasAudio\(\) \|\| \(keepPicked && pickedKind == it\) \},\s*Kind\.PHOTO\.takeIf \{ hasPhoto\(\) \}/.test(kindsFn[1]));
  check('video card: Photo needs photos in the read (a video\'s thumbnail never counts), All needs photos and videos',
    /private fun hasPhoto\(\): Boolean = video\?\.info\?\.photos\?\.isNotEmpty\(\) == true/.test(flow) && /private fun isMixed\(\): Boolean = video\?\.info\?\.mixed == true$/m.test(flow)
      && /val mixed: Boolean get\(\) = photos\.isNotEmpty\(\) && videoItems\.isNotEmpty\(\)/.test(read(ENGINE_KT + 'videosites/VideoSiteInfo.kt')));
  check('video card: mixed posts default to All and keep a Video or Audio tap made during the read',
    /explicit != null -> explicit\s*Kind\.ALL in available -> Kind\.ALL/.test(flow) &&
    /setKind\(kindAfterRead\(pickedKind, kind\(\), kinds\(keepPicked = false\)\)\)/.test(flow));
  check('video card: tapping the selected Video still reaches the flow before Download or Add to queue',
    /private fun segmentView\([\s\S]*?setOnClickListener \{ onSegment\(i\) \}/.test(read(ENGINE_KT + 'share/QuickShareCard.kt')) &&
    act.includes('card?.onSegment = flow::pickType') &&
    /pickedKind = pickedByTap\(next, phase == Phase\.VIDEO, media\)\s*if \(next == kind\(\)\) return/.test(flow) &&
    /VideoJobs\.create\(\s*app,[^\n]*queued = queued, videoOnly = videoOnly/.test(flow));
  check('video card: "Media", tapped before anything is known, asks for no format, so a photo still downloads',
    /internal fun pickedByTap\(tapped: Kind, read: Boolean, media: Boolean\): Kind\? =\s*tapped\.takeIf \{ it == Kind\.AUDIO \|\| \(it == Kind\.VIDEO && \(read \|\| !media\)\) \}/.test(flow));
  check('video card: Video is saved before the job starts and bypasses the mixed-post queue after reload',
    /val videoOnly = kind\(\) == Kind\.VIDEO && \(phase == Phase\.VIDEO \|\| pickedKind == Kind\.VIDEO\)/.test(flow) &&
    /if \(videoOnly\) j\.put\("videoOnly", true\)[\s\S]*?VideoWork\.save\(c, j\)/.test(jobs) &&
    /val videoOnly = j\.optBoolean\("videoOnly"\)[\s\S]*?queuePost\(info, quality, videoOnly, audioOnly\)/.test(jobs) &&
    /if \(videoOnly\) return null to VideoSiteInfo\.pick\(info, quality\)\?\.takeUnless \{ it\.audioOnly \}/.test(jobs));
  check('video card: the read disables saving an unavailable explicit choice',
    /if \(phase == Phase\.VIDEO && kind\(\) !in kinds\(keepPicked = false\)\) return false/.test(flow) &&
    /if \(!downloadEnabled\(\)\) return/.test(flow) &&
    /enabled = downloadEnabled\(\)/.test(flow));
  check('video card: Audio tapped during a read remains a sound-only job after it is saved',
    /val audioOnly = pickedKind == Kind\.AUDIO/.test(flow) &&
    /VideoJobs\.create\(\s*app,[^\n]*audioOnly = audioOnly,/.test(flow) &&
    /if \(audioOnly\) j\.put\("audioOnly", true\)[\s\S]*?VideoWork\.save\(c, j\)/.test(jobs) &&
    /if \(audioOnly\) return sound to null/.test(jobs));
  check('video card: Photo and All are never "Ask each time"', /private val asks get\(\) = quality == "ask" && !audio && !photo && !all/.test(flow));
  check('video card: audio rows are not chips beside the switch', /filter \{ !hasSwitch\(\) \|\| !it\.value\.audioOnly \}/.test(flow));
  check('video card: a height the phone can\'t play is not a chip while another plays, and the card says when one was skipped',
    /\.filter \{ !\(plays && it\.value\.wontPlay\) \}/.test(flow) && /QuickShareText\.WONT_PLAY else if \(skipped\) lines \+= QuickShareText\.TALLER_WONT_PLAY/.test(flow) && /\(want == null \|\| it\.height <= want\)/.test(flow));
  check('video choices share one admission snapshot', (flow.match(/EngineHost\.admissionSnapshot\(\)/g) || []).length === 1 && flow.includes('QuickShareAdd.lowSpace(space, it, output)'));
  check('Ask quality uses the worker-computed admission result for its selected chip', /if \(!asks\) return if \(audio\) v\.lowAudio else v\.lowVideo/.test(flow) && /v\.askSpace\.getOrNull\(picked/.test(flow) && /info\.options\.map[\s\S]*?low\(.*?estBytes, .*?outputBytes\)/.test(flow));
  check('a known card size limit offers More options without a free-space or queue override',
    /val main = if \(tooBig\) more else if \(low != null\) VButton\(CardAction\.FREE_UP_SPACE/.test(flow) &&
    /val above: List<VButton> = if \(tooBig\) emptyList\(\) else if \(low != null\)/.test(flow));
  check('a stale card tap cannot bypass the selected audio or video file limit',
    /if \(phase == Phase.VIDEO && selectedSpace\(\)\?\.tooBigForCard == true\) return false/.test(flow) &&
    /if \(!asks\) return if \(audio\) v.lowAudio else v.lowVideo/.test(flow) &&
    /picked == null[\s\S]{0,100}v\.askSpace\.getOrNull\(picked/.test(flow) &&
    flow.includes('low(choice?.estBytes, choice?.outputBytes)') && flow.includes('low(audioChoice?.needBytes, audioChoice?.outputBytes)') &&
    /fun download\(anyway: Boolean = false, queued: Boolean = false\) \{\s*if \(!downloadEnabled\(\)\) return/.test(flow));
  check('video card: Add anyway passes anyway to the job, which saves it and skips only the temporary shortage, as a queued job does',
    /CardAction\.DOWNLOAD_ANYWAY -> v\.download\(anyway = true\)/.test(act)
      && /if \(anyway\) j\.put\("anyway", true\)/.test(jobs) && /val checkRoom = !j\.optBoolean\("anyway"\) && !j\.optBoolean\("queued"\)/.test(jobs)
      && /val low = QuickShareAdd.lowSpace\(need, output\)\s*if \(low != null && \(low.tooBigForCard \|\| checkRoom\)\)/.test(jobs));
  check('video card: a JioSaavn album or list is a playlist on the card and in its job (Choose videos, not the first song)',
    /isPlaylistLink get\(\) = VideoHosts\.isPlaylist\(app, url\)/.test(flow) && /if \(VideoHosts\.isPlaylist\(c, url\)\) \{ playlist\(c, id\)/.test(jobs));
  // The ordinary cards keep Close and the main button in the last row.
  const cardKt = read(ENGINE_KT + 'share/QuickShareCard.kt');
  const footer = cardKt.split('    private fun buttons(')[1]?.split('\n    }')[0] ?? '';
  check('card: the last row is Close, then the one filled button, and the rest is above it',
    /above\.forEachIndexed \{ i, b -> gap\(button\(b, primary = false/.test(footer) &&
    /if \(!closeInHeader && main\.action != CardAction\.CLOSE\) row\.addView\(button\([\s\S]*?CardAction\.CLOSE[\s\S]*?primary = false[\s\S]*?row\.addView\(last\)/.test(footer) &&
    (footer.match(/primary = true/g) || []).length === 1);
  check('browser card wraps only a short readable pair at ordinary text size and window height',
    /allowWrappedLabel = main\.action == CardAction\.OPEN_BROWSER/.test(cardKt) &&
    /allowWrappedLabel && half >= dp\(44\)[\s\S]{0,160}fontScale <= 1\.3f && resources\.configuration\.screenHeightDp >= 480/.test(cardKt) &&
    /close\.lineCount != 1 \|\| main\.lineCount > 2/.test(cardKt) &&
    /val rtl = layoutDirection == View\.LAYOUT_DIRECTION_RTL/.test(cardKt));
  check('card: the last row stays on screen while the rest scrolls, and stacks only when a label does not fit',
    /card\.addView\(scroll,[^\n]*1f\)\)\s*card\.addView\(footer/.test(cardKt) && /stackActions = childCount > 1 && [^\n]*measuredWidth > half/.test(cardKt));
  check('only may-need-account cards have a header close', /setCompactHeader\(v\.showAccountClose\)/.test(cardKt) && /private fun plainHeader\(\)[\s\S]*?setCompactHeader\(false\)/.test(cardKt));
  check('card: a button in the place of another ignores a finger that comes down in the first half second, never a click without a touch',
    /GUARD_MS = 500L/.test(cardKt) && /ACTION_DOWN\) early = tooSoon\(e\.eventTime, since\) && !touchReader\(\)/.test(cardKt) &&
    /setOnClickListener \{ if \(it\.isEnabled\) onAction\(b\.action\) \}/.test(cardKt));
  check('card: targets are 48 dp and the sides follow the reading direction',
    !/minHeight = dp\(44\)|dp\(44\), 1f/.test(cardKt) && !/leftMargin|rightMargin|setPadding\(dp\(8\), 0, 0, 0\)/.test(cardKt));
  check('card: on a nearly full phone Free up space is the main button and Add anyway is above it',
    /val free = CardButton\(CardAction\.FREE_UP_SPACE[\s\S]*?primary = if \(low\.tooBigForCard\) anyway else free,\s*secondary = if \(low\.tooBigForCard\) free else anyway/.test(act) &&
    /queueButton\(\) \+ more \+ VButton\(CardAction\.DOWNLOAD_ANYWAY/.test(flow));
  check('video card: Change, Add to queue, then More options sit above Close and Download',
    (flow.match(/changeButton\(\) \+ queueButton\(\) \+ more/g) || []).length === 2);
  check('video card: the account question is a switch that starts off and can be turned off again',
    /private var accountOn = false/.test(flow) && /SignInStore\.addSite\(app, site\)\?\.let \{ accountEntry = site to it \}/.test(flow) && /SignInStore\.takeBackSite\(app, site, it\.second\)/.test(flow) &&
    /onAction\(if \(knob\.on\) CardAction\.ASK_YES else CardAction\.ASK_NO\)/.test(cardKt) && /"android\.widget\.Switch"/.test(cardKt));
  // Off is not Stop using: a playlist already running keeps its yes, and a site listed elsewhere stays listed.
  const signInStore = read(ENGINE_KT + 'videosites/signin/SignInStore.kt');
  const takeBack = signInStore.split('    fun takeBackSite(')[1]?.split('\n    }')[0] ?? '';
  const stopUsing = signInStore.split('    fun removeSite(')[1]?.split('\n    }')[0] ?? '';
  check('video card: the account switch going off takes back only the entry it added, and no queue loses its permission',
    /removeAll \{ it\.site == site && it\.addedAt == addedAt \}/.test(takeBack) && !/SignInGrants/.test(takeBack) && !/SignInGrants|removeSite/.test(flow
      .replace('import com.maglev.engine.videosites.signin.SignInGrants', '')
      .replace('SignInGrants.postGeneration()', '')));
  const addSite = signInStore.split('    fun addSite(')[1]?.split('\n    }')[0] ?? '';
  check('video card: a yes given elsewhere while the switch is on stays when the switch goes off',
    /restamp -> maxOf\(System\.currentTimeMillis\(\), old\.addedAt \+ 1\)/.test(addSite) &&
    /AsyncFunction\("signInAddSite"\)[\s\S]{0,200}SignInStore\.addSite\(c, s, restamp = true\)/.test(read(ENGINE_KT + 'MaglevEngineModule.kt')));
  check('Settings: Stop using my account still removes the site and every permission for it in one step',
    /removeAll \{ it\.site == site \}[\s\S]*SignInGrants\.revokeLocked\(c, site\)/.test(stopUsing) &&
    /AsyncFunction\("signInRemoveSite"\)[\s\S]{0,300}SignInStore\.removeSite\(c, s\)/.test(read(ENGINE_KT + 'MaglevEngineModule.kt')));
  check('video card: Snapchat errors have their own title and body and end on Close',
    text.includes('"SITE_SNAPCHAT_DOWN" -> text(R.string.maglev_quick_error_title_site_snapchat_down)') &&
    android.maglev_quick_error_title_site_snapchat_down === 'Try Snapchat again later' &&
    text.includes('"SITE_SNAPCHAT_STORY" -> text(R.string.maglev_quick_error_body_site_snapchat_story)') &&
    android.maglev_quick_error_body_site_snapchat_story === "Snapchat stories and profiles can't be saved." &&
    /"SITE_SNAPCHAT_DOWN", "SITE_SNAPCHAT_STORY"[^\n]*-> ErrorStep\.CLOSE to null/.test(text));
  check('a job joins the live read its holder already has instead of starting a second one',
    /readsByHolder\[holder\]\?\.let \{ !it\.finished && !it\.killing \} == true/.test(sites));
  check('a cookies file domain with a leading dot or #HttpOnly_ is a site',
    /removePrefix\("#httponly_"\)\.trimStart\('\.'\)/.test(read(ENGINE_KT + 'videosites/signin/SignInSites.kt')));

  await require('./test-account-compact')({ read, check, android });
  await require('./test-media-gaps')({ read, check });
  await require('./test-queue-ui-review')();
  await require('./test-video-read-failed-layout')({ read, check });

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nquick share checks passed');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
