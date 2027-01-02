#!/usr/bin/env node
// Browser UI logic: address bar parsing, prefs, found-files tray, and the wiring the screens need.
// Needs Node 22.18+ (runs TypeScript source directly).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function checkHttpAuthScreens({ browserTabs, historyCopy }) {
  const assert = require('node:assert/strict');
  const dialog = read('components/browser/HttpAuthDialog.tsx');
  const tab = read('components/browser/TabWebView.tsx');
  check('a prompt hidden by another app stays open', /\{auth && auth\.privateMode === !!privateMode \? \(\s*<HttpAuthDialog[^>]*visible=\{active\}/.test(tab) &&
    /<Sheet\s+variant="full"\s+scroll\s+visible=\{visible && !waiting\}/.test(dialog));
  const banner = read('components/ui/Banner.tsx');
  check('TalkBack hears a rejected sign-in and a failed save', /<Banner tone="danger" title=\{c\.box\.refused\} \/>/.test(dialog) && /<Banner tone="danger" title=\{error\} \/>/.test(dialog) &&
    /accessibilityRole=\{tone === 'danger' \|\| tone === 'warning' \? 'alert' : undefined\}[\s\S]*accessibilityLiveRegion=\{tone === 'danger' \? 'assertive' : 'polite'\}/.test(banner));
  check('a site cannot fill the dialog with its realm', /<Note lines=\{2\}>\{c\.area\(realm\)\}<\/Note>/.test(dialog) && /numberOfLines=\{lines\}/.test(dialog));
  // WebView holds a sign-in on plain http and in a private tab too. Only an https page outside private browsing can have a saved one.
  const site = read('app/browser.tsx');
  check('the site clear says on every page that a sign-in may last until a restart', browserTabs.thisPage.clearSiteLive.endsWith('until you restart Maglev.') &&
    /clearSiteBody\(pageHost\)\}\s*\{browserTabs\.thisPage\.clearSiteLive\}\s*\{\(!prefs\.privateBrowsing \|\| activeSignInSite\) && page\?\.url\.startsWith\('https:\/\/'\) \? browserTabs\.thisPage\.clearSiteSignIns : null\}/.test(site));
  // A WebView without DELETE_BROWSING_DATA keeps them when the cookies go.
  check('Clear browsing data does not promise to end every sign-in', historyCopy.sheet.dataSubtitle.includes('may stay signed in until you restart Maglev.') &&
    /subtitle=\{mode === 'range' \? copy\.rangeSubtitle : copy\.dataSubtitle\}/.test(read('components/browser/ClearHistorySheet.tsx')));
  // An ambiguous older list is never read or imported. Only a confirmed clear can remove it.
  const users = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = path.join(dir, e.name);
      if (e.isDirectory()) walk(rel);
      else if (/\.tsx?$/.test(e.name) && /browser\.httpAuth|savedSignIns/.test(read(rel))) users.push(rel);
    }
  };
  for (const dir of ['app', 'components', 'context', 'utils']) walk(dir);
  assert.deepEqual(users, ['utils/passwords/bridge.ts']);
  const move = read('utils/passwords/bridge.ts');
  check('the old sign-ins are never read and cleanup requires a confirmed clear',
    !/SecureStore\.getItemAsync|JSON\.parse/.test(move) &&
    /if \(state\?\.pending !== true\) return null/.test(move) &&
    /await SecureStore\.deleteItemAsync\(OLD_SIGN_INS\)/.test(move) &&
    /source\.passwordsMoveOld\(CLEAR_COMPLETE\)/.test(move));
  check('both clears say that saved passwords stay', historyCopy.sheet.dataSubtitle.endsWith('Saved passwords stay unless you tick them.') && browserTabs.thisPage.clearSiteSignIns === ' Saved passwords stay.');
  check('a saved sign-in is answered by Kotlin, never with a password from here', /answerHttpAuthSaved\(request\.id, entryId\)/.test(dialog) && !/\.password\b/.test(dialog));
}

async function checkBrowserFallbacks(browserCopy) {
  const ts = require('typescript');
  const { localise } = await import('../utils/i18n/defineCopy.ts');
  const wrapper = read('modules/maglev-engine/src/MaglevBrowser.tsx');
  const { outputText } = ts.transpileModule(wrapper, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React },
  });
  const load = new Function('require', 'exports', outputText);
  const mount = (platform, native, copy) => {
    const bridge = {};
    const modules = {
      react: {
        createElement: (_type, _props, ...children) => ({ children }),
        forwardRef: render => render,
        useRef: current => ({ current }),
        useImperativeHandle() {},
        useState: initial => [initial()],
        useEffect() {},
      },
      'expo-modules-core': {
        Platform: { OS: platform },
        requireNativeViewManager: () => 'NativeView',
        requireOptionalNativeModule: () => native,
      },
      'react-native': { StyleSheet: { create: styles => styles }, Text: 'Text', View: 'View' },
      '../../../constants/browserCopy.ts': { browserCopy: copy },
    };
    load(specifier => {
      if (!Object.hasOwn(modules, specifier)) throw new Error(`Unexpected browser import: ${specifier}`);
      return modules[specifier];
    }, bridge);
    return { label: bridge.MaglevBrowser({}).children[0].children[0], filters: bridge.filtersStatus() };
  };
  const englishUnavailable = mount('web', null, browserCopy);
  const englishNoWebView = mount('android', { webViewAvailable: () => false }, browserCopy);
  check('browser fallback labels retain their English copy', englishUnavailable.label === "The browser isn't available in this build." &&
    englishNoWebView.label === "Maglev's browser needs Android System WebView or Chrome.");
  const translated = localise('browser', browserCopy, {
    'browser.fallback.unavailable': 'Browser unavailable fixture',
    'browser.fallback.noWebView': 'WebView unavailable fixture',
  });
  const unavailable = mount('web', null, translated);
  const noWebView = mount('android', { webViewAvailable: () => false }, translated);
  check('the browser fallback labels use the active catalog', unavailable.label === 'Browser unavailable fixture' && noWebView.label === 'WebView unavailable fixture');
  const filterFailure = await unavailable.filters;
  check('filter availability uses the catalog message and keeps its error code',
    filterFailure.ok === false && filterFailure.code === 'ENGINE_UNAVAILABLE' && filterFailure.message === 'Browser unavailable fixture');
}

async function main() {
  const copy = await import('../constants/copy.ts');
  const browser = await import('../constants/browserCopy.ts');
  const add = await import('../constants/addCopy.ts');
  checkHttpAuthScreens(copy);
  await checkBrowserFallbacks(browser.browserCopy);
  const u = await import('../utils/browserUrl.ts');
  const prefs = await import('../utils/prefs/browser.ts');
  const f = await import('../components/browser/foundFilter.ts');

  console.log('installer warning on the save sheet');
  {
    const ts = require('typescript'), vm = require('node:vm');
    const br = read('app/browser.tsx');
    const from = br.indexOf('    onDownloadRequest: (id, e) => {');
    const handler = br.slice(from, br.indexOf('    onMagnet: (_id, e)', from));
    const code = ts.transpileModule('({' + handler + '}).onDownloadRequest', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const sheet = (event, data = { page: null }) => {
      let target;
      vm.runInNewContext(code, {
        ...f, ...u, session: { looked() {} }, getBrowserPrefs: () => ({ privateBrowsing: false, nameFilesAfterPage: false }), signInForTab: () => null,
        getData: () => data, patch() {}, opensSaveSheet: (tapped) => tapped, activeIdRef: { current: 't' },
        showNotice() {}, openStreamFor: (url, kind) => { target = { url, kind }; }, playlistKind: () => null, isSameUrl: () => false, tabIsPrivate: (_id, marked) => marked === true,
        nameFromUrl: (url) => url.split('/').pop(), openTarget: (t) => { target = t; },
      })('t', { tapped: true, referer: null, ...event });
      return target;
    };
    const url = 'https://cdn.test/watch?k=a%2Bb&k=2';
    const page = { url: 'https://site.test/player', documentId: 'active' };
    const row = { id: 'seen', url, pageUrl: page.url, name: 'film', source: 'stream-sniff', stream: 'dash' };
    const observed = { page, found: [row] };
    const tap = (extra, data = observed) => sheet({ url, mime: 'application/octet-stream', ...extra }, data);
    check('a tap on an exact observed playlist opens qualities', tap({})?.kind === 'dash');
    check('a new query, a typed URL, an ordinary file or an installer cannot inherit the stream type',
      !tap({ url: url + '0' })?.kind && !tap({ noReferer: true })?.kind && !tap({ mime: 'application/pdf' })?.kind &&
      tap({ name: 'app.apk' })?.installer === true && !tap({ handed: true })?.kind);
    const link = br.slice(br.indexOf('  const downloadLink = useCallback('), br.indexOf('  const notify = useCallback(', br.indexOf('  const downloadLink = useCallback(')));
    const longPress = (data, address = url) => {
      let target;
      const js = ts.transpileModule(link + '\ndownloadLink(address);', { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
      vm.runInNewContext(js, {
        ...f, address, getData: () => data, useCallback: fn => fn, activeIdRef: { current: 't' },
        nameFromUrl: () => 'file', getBrowserPrefs: () => ({}), openTarget: t => { target = t; },
        playlistKind: () => null, openStreamFor: (url, stream) => { target = { url, stream }; },
        setStreamItem: item => { target = item; },
      });
      return target;
    };
    check('long-press uses the confirmed playlist in this tab and leaves ordinary links alone',
      longPress(observed, url + '#start')?.stream === 'dash' && !longPress(observed, url + '1')?.stream);
    const privateTab = { private: true, session: 'active-private' };
    const privateData = { page: { ...page, ...privateTab }, found: [{ ...row, ...privateTab, stream: 'hls' }] };
    check('a confirmed private playlist stays inside its own session',
      tap(privateTab, privateData)?.kind === 'hls' && !tap({ ...privateTab, session: 'closed' }, privateData)?.kind &&
      longPress(privateData)?.session === privateTab.session && longPress(privateData)?.private === true);
    const conflict = { page, found: [row, { ...row, stream: 'hls' }] };
    check('conflicting playlist evidence leaves the save sheet in control', !tap({}, conflict)?.kind && !longPress(conflict)?.stream);
    for (const changed of [{ provisional: true }, { private: true }, { session: 'closed' }, { pageUrl: page.url + '/old' }, { installer: true }]) {
      const data = { page, found: [{ ...row, ...changed }] };
      check('tap and long-press reject stale or unsafe evidence ' + Object.keys(changed)[0], !tap({}, data)?.kind && !longPress(data)?.stream);
    }
    for (const name of ['app.apk', 'Setup.EXE']) {
      check('a tapped ' + name + ' warns', sheet({ url: 'https://a.test/get/1', name })?.installer === true);
    }
    check('an installer named only by its address warns', sheet({ url: 'https://a.test/app.apk', name: '' })?.installer === true);
    check('a file a private page asked for stays private on the save sheet',
      sheet({ url: 'https://a.test/film.mp4', name: 'film.mp4', private: true })?.isPrivate === true && sheet({ url: 'https://a.test/film.mp4', name: 'film.mp4', private: false })?.isPrivate === false);
    check('a tapped video does not warn', sheet({ url: 'https://a.test/film.mp4', name: 'film.mp4' })?.installer === false);
    check('a file the page built keeps the answer the view gave',
      sheet({ url: 'http://127.0.0.1/1', name: 'x.bin', handed: true, installer: true })?.installer === true &&
      sheet({ url: 'http://127.0.0.1/1', name: 'x.bin', handed: true })?.installer === false);
  }

  console.log('a file on the network the phone is on');
  {
    // The sheet itself, with just enough of React to run its hooks and read its buttons.
    const ts = require('typescript');
    const slots = [];
    let at = 0, dirty = false, effects = [];
    const changed = (a, b) => !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]));
    const slot = (make) => slots[at++] ?? (slots[at - 1] = make());
    const React = {
      createElement: (tag, props, ...children) => ({ tag, props: props ?? {}, children }),
      useState: (first) => { const s = slot(() => ({ v: first })); return [s.v, (n) => { const v = typeof n === 'function' ? n(s.v) : n; if (!Object.is(v, s.v)) { s.v = v; dirty = true; } }]; },
      useRef: (first) => slot(() => ({ current: first })),
      useMemo: (make, deps) => {
        const saved = slot(() => ({}));
        if (changed(saved.deps, deps)) { saved.deps = deps; saved.value = make(); }
        return saved.value;
      },
      useEffect: (run, deps) => { const s = slot(() => ({})); if (changed(s.deps, deps)) { s.deps = deps; effects.push(() => { s.stop?.(); s.stop = run() || undefined; }); } },
    };
    const any = () => new Proxy(() => '', { get: (_t, k) => (typeof k === 'symbol' || k === 'then' ? undefined : any()) });
    const probes = [], starts = [], streams = [], sortRequests = [];
    const duplicateTimers = new Map();
    const saveChoice = await import('../utils/saveChoice.ts');
    const { categoryIdForFolder } = await import('../utils/sortDestination.ts');
    const { DEFAULT_SORT_FOLDERS } = await import('../modules/maglev-engine/src/sortFolders.ts');
    const { sanitizeFileName } = await import('../modules/maglev-engine/src/downloadLink.ts');
    const sortByType = { enabled: false, folders: DEFAULT_SORT_FOLDERS };
    let answer, pickedFolder = null, field, saveCard;
    const actions = { showNotice() {},
      probeUrl: async (url, options) => { probes.push({ url, ...options }); return answer(options); },
      startDownload: async (url, options) => { starts.push({ url, ...options }); return { ok: true, id: '1' }; } };
    const modules = {
      react: { __esModule: true, default: React, ...React },
      'react-native': { StyleSheet: { create: (s) => s }, Text: 'Text', View: 'View' },
      'maglev-engine': { sanitizeFileName, maglevEngine: {
        sortPreview: (request) => new Promise(resolve => sortRequests.push({ request, resolve })),
        downloadConflict: async () => ({ ok: true, conflict: null, plan: 'fixture-plan' }),
      } },
      '../ui': { Banner: 'Banner', Button: 'Button', ButtonPair: 'ButtonPair', TextField: 'TextField' },
      '../../constants/copy': copy,
      '../../constants/browserCopy': browser,
      '../../constants/addCopy': add,
      '../../constants/format': await import('../constants/format.ts'),
      '../../context/ThemeContext': { useTheme: () => ({ colors: {} }) },
      '../../context/SettingsContext': { useSettings: () => ({ settings: { storage: { sortByType }, network: {} } }) },
      '../../context/EngineContext': {
        useEngineState: () => ({}),
        useEngineActions: () => actions,
      },
      '../../utils/useDownloadAdmission': { useDownloadAdmission: () => ({ doesntFit: false }) },
      '../../utils/downloadCopy': await import('../utils/downloadCopy.ts'),
      '../../utils/downloadDuplicate': await import('../utils/downloadDuplicate.ts'),
      '../../utils/i18n/defineCopy': await import('../utils/i18n/defineCopy.ts'),
      '../../utils/prefs/browser': { getBrowserPrefs: () => ({}) },
      '../../utils/prefs/linkDownloads': { partsSegments: () => ({}) },
      '../../utils/saveChoice': saveChoice,
      '../../utils/stats/tag': { statsOption: () => ({}), browserTag: () => '' },
      '../add/useSaveTo': { useSaveTo: ({ detectedFolder }) => ({
        detectedFolder,
        target: saveChoice.saveTarget(saveChoice.effectiveChoice(pickedFolder, sortByType.enabled),
          categoryIdForFolder(sortByType.folders, detectedFolder)),
        select(choice) { pickedFolder = choice; }, remember() {}, blocked: false,
      }) },
      '../add/SaveToCard': { SaveToCard: 'SaveToCard' },
      '../transfers/relink': { RELINK: {}, looksLikeSameFile: () => false },
      './downloadHeaders': { buildDownloadHeaders: async () => ({}) },
      './pageUrlOption': { pageUrlOption: () => ({}) },
      './defaultName': await import('../components/browser/defaultName.ts'),
      './foundFilter': await import('../components/browser/foundFilter.ts'),
    };
    const compile = file => ts.transpileModule(read(file),
      { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
    const resolve = name => modules[name] ?? any();
    const duplicate = {};
    new Function('require', 'exports', 'setTimeout', 'clearTimeout', compile('components/add/DuplicateChoices.tsx'))(
      resolve, duplicate,
      (run, delay) => {
        const timer = Symbol();
        duplicateTimers.set(timer, { run, delay });
        return timer;
      },
      timer => duplicateTimers.delete(timer),
    );
    modules['../add/DuplicateChoices'] = duplicate;
    const out = {};
    let warned = false;
    new Function('require', 'exports', compile('components/browser/FoundDownload.tsx'))(resolve, out);
    const show = async (target) => {
      let tree;
      for (let i = 0; i < 20; i++) {
        at = 0; dirty = false; effects = [];
        tree = out.FoundDownloadSheet({ target, onClose() {}, onStream: (...args) => streams.push(args) });
        for (const run of effects) run();
        for (const [timer, task] of duplicateTimers) {
          if (task.delay !== 100) continue;
          duplicateTimers.delete(timer);
          task.run();
        }
        await new Promise((done) => setImmediate(done));
        if (!dirty && !effects.length) break;
      }
      const buttons = {};
      warned = false;
      field = saveCard = null;
      const walk = (n) => {
        if (Array.isArray(n)) n.forEach(walk);
        else if (n && typeof n === 'object' && n.props) {
          if (n.tag === 'Banner' && n.props.tone === 'warning') warned = true;
          if (n.tag === 'Button' && !(n.props.disabled || n.props.held || n.props.loading)) {
            buttons[n.props.label] = n.props.onPress;
          }
          if (n.tag === 'TextField') field = n.props;
          if (n.tag === 'SaveToCard') saveCard = n.props.save;
          walk(n.children);
        }
      };
      walk(tree);
      return buttons;
    };
    const target = { url: 'http://nas.test/film.mp4', name: 'film.mp4', size: 1, pageUrl: '', userAgent: '' };
    const refuse = (o) => (o.allowLan ? { ok: true, name: 'film.mp4', size: 1 } : { ok: false, code: 'LAN_ADDRESS' });
    answer = refuse;
    let sheet = await show(target);
    check('it is asked about first, with the button to allow it', probes.length === 1 && !probes[0].allowLan &&
      !!sheet['Allow this device'] && !!sheet.Cancel && !sheet['Try again']);
    sheet['Allow this device']?.();
    sheet = await show(target);
    check('allowing it checks the same file again', probes.length === 2 && probes[1].url === target.url && probes[1].allowLan === true && !!sheet.Start);
    sheet.Start?.();
    await show(target);
    check('Start carries the permission', starts.length === 1 && starts[0].allowLan === true);
    probes.length = 0;
    await show({ ...target, url: 'http://other.test/a.mp4' });
    await show(target);
    await show(null);
    await show(target);
    check('the permission is for that file while its sheet is open', probes.length === 3 && probes.every((p) => !p.allowLan));
    await show(null);
    answer = () => ({ ok: true, name: 'app.apk', size: 1 });
    await show({ ...target, url: 'http://other.test/get', name: 'get.txt' });
    check('an installer named only by the server warns too', warned);
    answer = () => ({ ok: true, name: 'film.mp4', size: 1 });
    await show({ ...target, url: 'http://other.test/b.mp4' });
    check('any other file does not warn', !warned);
    await show(null);
    answer = () => ({ ok: false, code: 'NETWORK' });
    sheet = await show(target);
    check('any other failure still offers Try again', !!sheet['Try again'] && !sheet['Allow this device']);
    await show(null);
    answer = (o) => (o.allowLan ? { ok: false, code: 'IS_STREAM' } : refuse(o));
    sheet = await show(target);
    sheet['Allow this device']?.();
    await show(target);
    check('a playlist without type evidence is not assumed to be HLS', streams[0]?.[1] === null);
    check('a playlist takes the permission to the stream sheet', streams.length === 1 && streams[0][2] === true &&
      /onStream=\{\(t, kind, allowLan\)[\s\S]*?openStreamFor\([^\n]*allowLan/.test(read('app/browser.tsx')) &&
      /<StreamSheet\s[^>]*allowLan=\{streamItem\?\.allowLan\}/.test(read('app/browser.tsx')));

    await show(null);
    sortByType.enabled = true;
    answer = () => ({ ok: true, name: 'fixture.mp4', size: 10, contentType: 'video/mp4' });
    const video = { ...target, url: 'https://fixture.test/fixture.mp4', name: 'fixture.mp4', mime: 'video/mp4' };
    const folders = folder => ({ known: true, folder });
    await show(video);
    sortRequests.at(-1).resolve(folders('Videos'));
    await show(video);
    check('the ready found file shows its detected type', saveCard.detectedFolder === 'Videos');

    field.onChangeText('draft');
    await show(video);
    const basename = sortRequests.at(-1);
    check('a basename preview sends the server MIME used by Start',
      basename.request.name === 'draft' && basename.request.contentType === 'video/mp4');
    check('a renamed file does not inherit the previous preview while it waits', saveCard.detectedFolder == null);
    basename.resolve(folders('Videos'));
    await show(video);
    check('the renamed basename can still show Videos', saveCard.detectedFolder === 'Videos');

    field.onChangeText('draft.txt');
    await show(video);
    const document = sortRequests.at(-1);
    field.onChangeText('another-name');
    sheet = await show(video);
    check('Start is enabled after duplicate checking while the automatic preview is still pending', !!sheet.Start);
    check('a pending Start has no automatic category from the prior file name', saveCard.target.sort && !saveCard.target.category);
    document.resolve(folders('Documents'));
    sheet = await show(video);
    check('a late result cannot restore the prior preview', saveCard.detectedFolder == null);
    sheet.Start?.();
    await show(video);
    const pendingStart = starts.at(-1);
    check('Start while the preview is pending sends the renamed file and server MIME for native sorting',
      pendingStart.name === 'another-name' && pendingStart.duplicateMime === 'video/mp4' &&
      pendingStart.sort === true && pendingStart.category == null && pendingStart.duplicatePlan === 'fixture-plan');

    await show(null);
    await show(video);
    field.onChangeText(' draft.txt ');
    await show(video);
    const renamedDocument = sortRequests.at(-1);
    renamedDocument.resolve(folders('Documents'));
    sheet = await show(video);
    check('an explicitly typed suffix can change the automatic displayed category',
      renamedDocument.request.name === 'draft.txt' && renamedDocument.request.contentType === 'video/mp4' &&
      saveCard.detectedFolder === 'Documents');
    sheet.Start?.();
    await show(video);
    check('the settled preview supplies the same sanitized name and selected automatic category to Start',
      starts.at(-1).name === 'draft.txt' && starts.at(-1).category === 'documents');

    for (const choice of [{ kind: 'type', id: 'other' }, { kind: 'folder', path: 'Synthetic/Chosen' }, { kind: 'default' }]) {
      await show(null);
      await show(video);
      pickedFolder = choice;
      field.onChangeText('draft.txt');
      sheet = await show(video);
      sheet.Start?.();
      await show(video);
      const actual = starts.at(-1);
      const expected = saveChoice.saveTarget(choice, null);
      check('the explicit ' + choice.kind + ' choice wins while the automatic preview is pending',
        actual.sort === expected.sort && actual.category === expected.category && actual.folder === expected.folder);
    }

  }

  console.log('early read cap');
  const er = await import('../utils/browser/earlyRead.ts');
  // Exercise Files -> Expo params -> Add's incoming effect -> submit -> readSite, without a device.
  {
    const ts = require('typescript'), vm = require('node:vm');
    const compile = code => ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const br = read('app/browser.tsx'), add = read('app/add-download.tsx');
    const pickCode = compile(br.slice(br.indexOf('  const openFoundFile ='), br.indexOf('  const copy = async', br.indexOf('  const openFoundFile ='))) + '\npickFile(item)');
    const guardCode = compile(br.slice(br.indexOf('  const downloadHandoff ='), br.indexOf('  const targetVisit =')) + '\nafterDownloadSheet');
    const tryHandoff = (change) => {
      const state = { id: 'tab', view: 'browser', private: false, page: { url: video, documentId: 'id', session: 'browser-session' } };
      const screenUp = { current: true }, activeIdRef = { current: 'tab' }, tabs = { ref: { current: state } };
      const focused = true, refs = [];
      const waiting = [];
      const after = vm.runInNewContext(guardCode, {
        useRef: (current) => { const ref = { current }; refs.push(ref); return ref; }, useCallback: f => f, activeIdRef, screenUp, tabs, focused,
        getTabData: () => ({ page: state.page }), tabIsPrivate: () => state.private,
        instanceId: 'browser', getViewOwner: () => state.view, activeTab: (v) => ({ id: v.id }),
        afterSheetCloses: (f) => waiting.push(f),
      });
      let opened = 0;
      after(() => { opened++; });
      check('Files handoff waits for the closing window', opened === 0);
      change?.({ state, screenUp, activeIdRef, after, refs });
      for (const run of waiting) run();
      return opened;
    };
    const addCode = compile(add.slice(add.indexOf('  const showReadError ='), add.indexOf('  const updateReaderAndRetry =')) +
      add.slice(add.indexOf('  const lastIncoming ='), add.indexOf('  // Free space refreshes')));
    const link = await import('../modules/maglev-engine/src/downloadLink.ts');
    const shared = { ...er, ...link, ...await import('../utils/videoSites.ts'), ...await import('../utils/videoPlaylist.ts'),
      ...await import('../utils/linkRecognised.ts') };
    const video = 'https://www.youtube.com/watch?v=abcdefghijk';
    check('Files handoff opens from the same visit', tryHandoff() === 1);
    check('Files handoff drops a closed tab', tryHandoff(({ state }) => { state.id = 'next-tab'; }) === 0);
    check('Files handoff drops a new document at the same address', tryHandoff(({ state }) => { state.page.documentId = 'reload'; }) === 0);
    check('Files handoff drops a changed private session', tryHandoff(({ state }) => { state.page.session = 'other-session'; }) === 0);
    check('Files handoff drops a changed privacy mode', tryHandoff(({ state }) => { state.private = true; }) === 0);
    check('Files handoff drops the superseded action', tryHandoff(({ after }) => { after(() => {}); }) === 0);
    check('Files handoff drops a blurred browser even while it owns the WebView', tryHandoff(({ refs }) => { refs[1].current = false; }) === 0);
    check('Files handoff drops a previous focus session after returning', tryHandoff(({ refs }) => { refs[2].current++; }) === 0);
    check('Back cancels a pending sheet handoff', /handleBack = useCallback\(\(\): boolean => \{\s*downloadHandoff\.current\+\+/.test(br));

    const vimeo = 'https://vimeo.com/123456';
    const pick = (url, flags = {}, expectAdd = true) => {
      let route;
      vm.runInNewContext(pickCode, { ...shared, item: { kind: 'video', url }, page: { url: 'https://blog.test/' },
        earlyVisit: { visible: true, privateTab: false, privateMode: false, signingIn: false, ...flags },
        openTarget() {}, afterDownloadSheet: (go) => go(() => true), isInstaller: () => false, randomUUID: require('node:crypto').randomUUID, privateParam: () => ({}), setTrayOpen() {},
        router: { push: target => { route = target; } } });
      if (expectAdd) check('Files goes to Add', route?.pathname === '/add-download');
      return route?.params ?? {};
    };
    {
      // A player on its own page names whole files. The page itself often can't be read again.
      const tap = (item, at) => {
        let to = 'nothing';
        vm.runInNewContext(pickCode, { ...shared, item: { kind: 'video', source: 'page', ext: 'mp4', url: 'https://cdn.test/film.mp4?sig=1', pageUrl: at, ...item }, page: { url: at, title: 'Film' },
          earlyVisit: { visible: true, privateTab: false, privateMode: false, signingIn: false }, openTarget: (t) => { to = 'file ' + t.url; },
          afterDownloadSheet: (go) => go(() => true), isInstaller: () => false, isSameUrl: () => false, getBrowserPrefs: () => ({}), openTrayStream: () => { to = 'stream'; },
          randomUUID: require('node:crypto').randomUUID, privateParam: () => ({}), setTrayOpen() {}, router: { push: (t) => { to = 'page ' + t.params.url; } } });
        return to;
      };
      const player = 'https://player.vimeo.com/video/123456?token=1', file = 'https://cdn.test/film.mp4?sig=1';
      check('a file a player names on its own page opens as that file', tap({}, player) === 'file ' + file && tap({ ext: 'webm' }, player) === 'file ' + file, tap({}, player));
      check('what the player only asked for, or has no ending of a video, still goes through its page',
        tap({ source: 'network' }, player) === 'page ' + player && tap({ ext: null }, player) === 'page ' + player);
      check('a file on any other page of a video site still goes through that page', tap({}, vimeo) === 'page ' + vimeo && tap({}, video) === 'page ' + video);
      check('a video link and a stream on a player page open as before', tap({ url: vimeo }, player) === 'page ' + vimeo && tap({ stream: 'hls', ext: 'm3u8' }, player) === 'stream');
    }
    const signIn = await import('../utils/signIn.ts');
    shared.privateReadMode = signIn.privateReadMode;
    const retry = /onTryWithAccount=\{([^}]+)\}/.exec(add)[1];
    const open = async (params, needsLogin = false) => {
      const reads = [], fields = [], phases = [], options = [];
      let code, details;
      const tryWithAccount = vm.runInNewContext(addCode + '\n;(' + retry + ')', { ...shared, params,
        setSiteCode: v => { code = v; }, setSiteDetails: v => { details = v; },
        setNoVideo() {}, setNotAFile() {}, setReaderOld() {}, setErrorView() {}, cancelRead() {}, privateOpen: params.private === '1',
        useCallback: f => f, useEffect: f => f(), useRef: current => ({ current }),
        token: { current: 0 }, leftRef: { current: false }, urlRef: {}, linkHeadersRef: {}, allowLanRef: {},
        setStreamAllowLan() {}, resetState() {}, probeUrl() {}, probeStream() {}, router: {},
        getLinkHeaders: async () => ({}), privateLinkRef: { current: false }, privateAccountRef: { current: false }, setDetectedPrivate() {},
        infoHashToMagnet: () => null, consumeTrustedShare: async () => false,
        setText: field => fields.push(field), setPhase: phase => phases.push(phase), setSite: site => options.push(...site.options),
        setPageRead() {}, setPeek() {}, setSignInUse() {}, setOptionId() {}, setSoundOverride() {}, setBaseName() {},
        loadPlaybackSupport: async () => null, readIdRef: {}, streamQualityRef: { current: '720p' },
        maglevEngine: { noteNewsUse() {}, videoSitesPeek: async () => null, videoSitesResolve: async (...args) => {
          reads.push(args);
          if (needsLogin && reads.length === 1) return { ok: false, code: 'SITE_NEEDS_LOGIN', details: { site: 'youtube.com' } };
          return { ok: true, json: read('scripts/fixtures/video-sites/youtube.json') };
        } } });
      await new Promise(resolve => setImmediate(resolve));
      return { reads, fields, phases, options, code, details, tryWithAccount };
    };
    {
      const other = 'https://www.dailymotion.com/video/x8abcde';
      const { reads, fields } = await open(pick(other));
      check('a found player of an unlisted site fills Add a link and waits for Get info', !reads.length && fields.join() === other);
    }
    for (const url of [video, vimeo]) {
      const route = pick(url), { reads, phases, options } = await open(route);
      check('Files opens qualities once without account or cache bypass', reads.length === 1 &&
        reads[0][0] === url && reads[0][2] === false && reads[0][3] === 'off' && phases.at(-1) === 'ready' && options.length > 0);
      check('replaying Files params only fills the field', !(await open(route)).reads.length);
    }
    const gated = await open(pick(video), true);
    check('a login challenge never upgrades a Files tap to account use',
      gated.reads.length === 1 && gated.reads[0][3] === 'off' && gated.phases.at(-1) === 'error' && signIn.isSignInCode(gated.code));
    const block = signIn.signInBlock({ code: gated.code, details: gated.details,
      status: { known: true, browser: { available: true }, file: { covers: false } } });
    check('a sign-in challenge offers an explicit account retry', block.buttons.some(b => b.id === 'tryWithAccount'));
    gated.tryWithAccount();
    await new Promise(resolve => setImmediate(resolve));
    check('the account retry starts one fresh read of the same video and reaches qualities',
      gated.reads.length === 2 && gated.reads[1][0] === video && gated.reads[1][2] === true &&
      gated.reads[1][3] === 'on' && gated.phases.at(-1) === 'ready' && gated.options.length > 0);
    const expired = pick(video), now = Date.now;
    try {
      Date.now = () => now() + 31000;
      check('an undelivered Files ticket expires', !(await open(expired)).reads.length);
    } finally { Date.now = now; }

    for (const params of [{ url: video }, { url: video, from: 'files' }, { url: video, from: 'files-forged' },
      { url: vimeo, change: true }, { url: 'https://youtube.com.example.test/watch?v=abcdefghijk', change: true },
      { url: video, private: '1', change: true }, { source: video, change: true }]) {
      const result = await open(params.change ? { ...params, from: pick(video).from } : params);
      check('untrusted or changed route remains manual', !result.reads.length && result.fields.length === 1);
    }
    for (const bad of ['https://youtube.com.example.test/watch?v=abcdefghijk', 'https://example.test@youtube.com/watch?v=abcdefghijk',
      'https://www.youtube.com/playlist?list=test', 'https://www.youtube.com/watch?v=abcdefghijk&list=test'])
      check('a hostile or playlist entry gets no ticket', !pick(bad, {}, false).from);
    for (const flags of [{ privateTab: true }, { privateMode: true }, { signingIn: true }, { visible: false }])
      check('ineligible browser cannot authorize a lookup', !(await open(pick(video, flags))).reads.length);
    const intent = read('app/+native-intent.tsx');
    const redirect = vm.runInNewContext(compile(intent.slice(intent.indexOf('export function redirectSystemPath')).replace('export ', '')) +
      '\nredirectSystemPath', { ...u, ...link, ...await import('../utils/signIn.ts'), parsePackedShare: () => null, noteLinkArrived() {}, allFilesState: () => 'on' });
    const live = pick(video);
    const raw = 'maglev://add-download?url=' + encodeURIComponent(video) + '&from=share&%66rom=' + live.from + '&from=add-torrent';
    const external = Object.fromEntries(new URL(redirect({ path: raw, initial: false }), 'file:').searchParams);
    check('external link strips even a live Files marker and duplicated share markers',
      !external.from && external.url === video && !(await open(external)).reads.length);
    check('genuine share and Add torrent still submit', (await open({ url: video, from: 'share' })).reads.length === 1 &&
      (await open({ url: video, from: 'add-torrent' })).reads.length === 1);
  }
  // Download options opened by the share card's More options while the page was read, with the screen's own read.
  {
    const ts = require('typescript'), vm = require('node:vm');
    const opts = read('app/download-options.tsx');
    const code = ts.transpileModule(opts.slice(opts.indexOf('  const startRead ='), opts.indexOf('  // Update now:')), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const shared = { ...await import('../utils/videoSites.ts'), ...await import('../utils/linkRecognised.ts'), ...await import('../utils/downloadOptions.ts') };
    const downloadCode = ts.transpileModule(opts.slice(opts.indexOf('  const downloadItems ='), opts.indexOf('  /** `YouDownloadFromOptions`')), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const names = [...new Set([...code.matchAll(/\bset[A-Z]\w+/g)].map((m) => m[0]))];
    const one = JSON.parse(read('scripts/fixtures/video-sites/one-address.json')).tmz.read;
    const run = async (answer, file, quiet = false, privateOpen = false, url = 'https://www.lego.com/en-us/videos/themes/club/x') => {
      const s = { phase: null, code: null, readModes: [] };
      const ref = (current) => ({ current });
      const tiles = ref(null);
      const start = vm.runInNewContext(code + '\n;startRead', { ...shared, ...Object.fromEntries(names.map((n) => [n, () => {}])),
        setPhase: (p) => { s.phase = p; }, setErrorCode: (c) => { s.code = c; },
        setAccountOn: (on) => { s.accountOn = on; }, setAccountSite: (site) => { s.accountSite = site; },
        setPostGeneration: (generation) => { s.postGeneration = generation; },
        setTimeout: () => 0, clearTimeout() {}, Date, Math, JSON, Array, Promise,
        url, since: null, privateOpen, file, router: { replace: (to) => { s.to = to; } },
        useCallback: (f) => f, cancelRead() {}, dropLimit() {}, token: ref(0), readIdRef: ref(null), limitTimer: ref(null), addingRef: ref(false), refreshingRef: ref(false),
        accountModeRef: s.account = ref(privateOpen ? 'off' : null), accountAnswerRef: ref(false), startAfterReadRef: ref(false), queuedAfterReadRef: ref(false), previousTiles: tiles, nameTouchedRef: ref(false),
        modeRef: ref({ mode: 'video', touched: false }), subtitleSettingsRef: ref({}), videoPrefs: { soundLanguage: 'original', streamQuality: '720p' },
        loadPlaybackSupport: async () => null, msLeftOfReadLimit: () => 1000, privateReadMode: () => undefined, effectiveLanguages: () => [], defaultSubtitlePicks: () => [],
        maglevEngine: { noteNewsUse() {}, videoSitesCancel() {}, signInStatus: async () => ({ ok: false }), videoSitesOptions: async (...args) => {
          s.readModes.push(args[5]);
          return answer;
        } } });
      await start(false, 'options-1', quiet);
      s.refreshWithoutAccount = (plainAnswer) => {
        answer = plainAnswer;
        return start(true, null, true, true, 'off');
      };
      s.savePhotos = async () => {
        const downloadItems = vm.runInNewContext(downloadCode + '\n;downloadItems', {
          ...shared, ...s, info: { title: 'P' }, itemCount: tiles.current.length, itemTiles: tiles.current,
          photos: tiles.current, activeMode: 'photo', baseName: 'P', sanitizeFileName: (name) => name,
          url, privateOpen, accountModeRef: s.account,
          save: { queue: () => ({}), remember() {} }, haptic() {}, leave() {},
          maglevEngine: { videoQueueStart: async (queue) => { s.queue = queue; return { ok: true }; } },
        });
        await downloadItems();
      };
      return s;
    };
    const ok = (json) => ({ ok: true, json: JSON.stringify(json), readAt: 1 });
    const photo = { title: 'P', id: '1', formats: [], images: [{ position: 1, candidates: [{ url: 'https://cdn.example.com/a.jpg', width: 900, height: 900 }] }] };
    for (const [what, answer] of [['a page with no video', { ok: false, code: 'SITE_NO_VIDEO' }], ['a sign-in', { ok: false, code: 'SITE_NEEDS_LOGIN' }], ['a read cut off at its limit', { ok: false, code: 'CANCELLED' }],
      ['a video of no usable format', ok({ id: '1', title: 'T', formats: [] })], ['a playlist', ok({ _type: 'playlist', entries: [] })], ['pictures only', ok(photo)]]) {
      const kept = await run(answer, true);
      check(`More options ends on the file the server named after ${what}`, kept.to?.pathname === '/add-download' && kept.to.params.from === 'share' && kept.to.params.file === '1' && kept.phase !== 'error', JSON.stringify(kept));
      const none = await run(answer, false);
      check(`and with no file it ends as before after ${what}`, none.to?.pathname !== '/add-download', JSON.stringify(none));
    }
    const noVideo = { ok: false, code: 'SITE_NO_VIDEO' };
    const [normal, tab] = [await run(noVideo, true), await run(noVideo, true, false, true)];
    check('a file from private browsing opens Add a link as private, whatever is open by then', normal.to?.params.private === undefined && tab.to?.params.private === '1', JSON.stringify([normal, tab]));
    check('Download options knows private browsing by one name only', !/filePrivate/.test(opts) && /privateOpen=\{params\.private === '1'\}/.test(opts));
    const privateCard = signIn => run({ ...ok(one), signIn: { site: 'a.test', ...signIn } }, false, false, true);
    const asked = await privateCard({ used: true, explicit: true });
    const automatic = await privateCard({ used: true });
    const unasked = await privateCard({ used: false });
    check('an explicit private card answer opens with its account without authorizing another read',
      asked.phase === 'open' && asked.accountOn === true && unasked.phase === 'open' && unasked.accountOn === false &&
      [asked, automatic, unasked].every(({ account }) => account.current === 'off'),
      JSON.stringify([asked, automatic, unasked]));
    check('an automatic account result cannot open privately', automatic.code === 'SITE_FAILED' && automatic.phase !== 'open');
    const twoPhotos = { ...photo, images: [...photo.images, { ...photo.images[0], position: 2,
      candidates: [{ ...photo.images[0].candidates[0], url: 'https://cdn.example.com/b.jpg' }] }] };
    const privatePost = await run({ ...ok(twoPhotos), signIn: {
      site: 'instagram.com', used: true, explicit: true, postGeneration: 'approved-generation',
    } }, false, false, true, 'https://www.instagram.com/p/photo/');
    await privatePost.savePhotos();
    check('an explicitly approved private post queue can use its own grant',
      privatePost.queue?.signIn === 'auto' && privatePost.queue.useAccount === true &&
      privatePost.queue.usedSite === 'instagram.com' && privatePost.queue.postGeneration === 'approved-generation' &&
      privatePost.queue.noSite === true && privatePost.queue.entries.length === 2 && privatePost.account.current === 'off',
      JSON.stringify(privatePost.queue));
    await privatePost.refreshWithoutAccount(ok(twoPhotos));
    await privatePost.savePhotos();
    check('a new private read stays off and a refused account leaves no grant on the post queue',
      privatePost.readModes.length === 2 && privatePost.readModes.every((mode) => mode === 'off') && privatePost.queue?.signIn === 'off' &&
      !privatePost.queue.useAccount && !privatePost.queue.usedSite && !privatePost.queue.postGeneration && privatePost.queue.noSite === true,
      JSON.stringify(privatePost.queue));
    const found = await run(ok(one), true);
    check('More options shows a video that was found, file or not', !found.to && found.phase === 'open', JSON.stringify(found));
    const behind = await run({ ok: false, code: 'SITE_FAILED' }, true, true);
    check('a failed read behind the open form leaves the form', !behind.to && behind.phase === null, JSON.stringify(behind));
    check('the card says that a file is known, or still asked about, only while the page is read', /val file = \(phase == Phase\.READING \|\| phase == Phase\.SLOW\) && \(host\.knownFile\(\) != null \|\| host\.asking\(\)\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickVideoFlow.kt')));
  }
  // Add a link: exercise the screen's probe/read race on a virtual clock.
  {
    const ts = require('typescript'), vm = require('node:vm');
    const add = read('app/add-download.tsx');
    const code = ts.transpileModule(add.slice(add.indexOf('  const showReadError ='), add.indexOf('  const updateReaderAndRetry =')),
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
    const consts = ts.transpileModule((add.match(/^const (?:PAGE_READ_MS|CHECK_ALONE_MS) = .*$|^const PAGE_READ_KEEPS[\s\S]*?;$/gm) ?? []).join('\n'), {}).outputText;
    const shared = { ...await import('../modules/maglev-engine/src/downloadLink.ts'), ...await import('../utils/videoSites.ts'),
      ...await import('../utils/videoPlaylist.ts'), ...await import('../utils/linkRecognised.ts'), ...await import('../utils/signIn.ts'),
      ...await import('../utils/downloadCopy.ts'), ...await import('../utils/readerSites.ts') };
    const pageOf = JSON.stringify(JSON.parse(read('scripts/fixtures/video-sites/one-address.json')).tmz.read);
    const run = async (url, { check: [checkMs, answer], read: [readMs, found] }, handed = { url: '', page: '', file: false }) => {
      let now = 0;
      let nextTimer = 0;
      const timers = new Map();
      const schedule = (fn, ms) => {
        const id = ++nextTimer;
        timers.set(id, { fn, at: now + ms });
        return id;
      };
      const later = (ms, value) => new Promise(resolve => schedule(() => resolve(value), ms));
      class TestDate extends Date {
        static now() { return now; }
      }
      const s = { reads: 0, cancels: 0, phases: [] };
      const token = { current: 0 }, readIdRef = { current: null };
      const set = (key) => (v) => { s[key] = v; };
      const cancelRead = () => { if (readIdRef.current) s.cancels++; readIdRef.current = null; };
      const submit = vm.runInNewContext(consts + code + '\n;submit', { ...shared, token, readIdRef, cancelRead, privateOpen: false,
        setTimeout: schedule, clearTimeout: id => timers.delete(id), console, Date: TestDate, Math, JSON, Promise, Set, Array, Object,
        useCallback: (f) => f, leftRef: { current: false }, urlRef: {}, linkHeadersRef: {}, allowLanRef: {}, privateLinkRef: { current: false }, privateAccountRef: { current: false }, setDetectedPrivate() {}, handed: { current: handed }, streamQualityRef: { current: '720p' },
        resetState: () => { token.current++; }, router: { push(to) { s.pushed = to; }, replace() {} }, infoHashToMagnet: () => null, normalizeIncoming: (x) => x,
        isTorrentSource: () => false, INVALID_TEXT: '', getLinkHeaders: async () => ({}), streamKindOfLink: () => null, probeStream: async () => ({ ok: false }),
        isEngineStopped: () => false, splitName: (n) => ({ base: n }), foundOnParam: () => ({}), loadPlaybackSupport: async () => null,
        videoReadErrorTitle: () => '', setSignInLink() {},
        ...Object.fromEntries(['StreamAllowLan', 'Message', 'SiteDetails', 'StoppedProbe', 'StreamItem', 'PageRead', 'Peek', 'SignInUse', 'OptionId', 'SoundOverride', 'BaseName', 'NoVideo', 'NotAFile', 'ReaderOld']
          .map((n) => ['set' + n, () => {}])),
        setProbe: set('probe'), setSite: set('site'), setSiteCode: set('siteCode'), setErrorView: set('error'), setPhase: (p) => { s.phases.push(p); },
        probeUrl: () => later(checkMs, answer),
        maglevEngine: { noteNewsUse() {}, videoSitesPeek: async () => null, videoSitesCancel() {}, videoSitesResolve: () => { s.reads++; return later(readMs, found); } } });
      let settled = false;
      const submitted = submit(url).finally(() => { settled = true; });
      // Drain promise continuations before advancing to the next timer. A continuation
      // can cancel the timer or schedule another probe at the current virtual time.
      await new Promise(setImmediate);
      while (!settled) {
        const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) throw new Error('link submission is pending with no timer left to run');
        const [id, { fn, at }] = next;
        timers.delete(id);
        now = at;
        fn();
        await new Promise(setImmediate);
      }
      await submitted;
      return { ...s, end: s.phases.at(-1), secs: now / 1000 };
    };
    const lego = 'https://www.lego.com/en-us/videos/themes/club/blocumentary', unknown = 'https://example.com/watch/1';
    const FOUND = { ok: true, json: pageOf }, NONE = { ok: false, code: 'SITE_NO_VIDEO' }, LOGIN = { ok: false, code: 'SITE_NEEDS_LOGIN', details: { site: 'lego.com' } };
    const http = (httpStatus) => ({ ok: false, code: 'HTTP_STATUS', httpStatus }), DEAD = { ok: false, code: 'NETWORK' };
    const FILE = { ok: true, name: 'a.mp4', contentType: 'video/mp4' }, DATA = { ok: true, name: 'episode', contentType: 'application/json' };
    for (const [what, answer] of [['an error', http(500)], ['no connection', DEAD], ['JSON', DATA]]) {
      const r = await run(lego, { check: [500, answer], read: [2000, FOUND] });
      check(`Add a link reads a known site's page after ${what}`, r.reads === 1 && r.end === 'ready' && !!r.site && !r.probe, JSON.stringify(r.phases));
    }
    let r = await run(lego, { check: [500, http(500)], read: [2000, NONE] });
    check('the check\'s own error is shown when the page holds nothing', r.reads === 1 && r.end === 'error' && r.error?.body === shared.probeErrorView('HTTP_STATUS', undefined, 500, 'add', lego).body);
    r = await run(lego, { check: [500, DATA], read: [2000, NONE] });
    check('JSON is still offered as a file when the page holds nothing', r.reads === 1 && r.end === 'ready' && r.probe?.name === 'episode');
    r = await run(lego, { check: [500, http(500)], read: [2000, LOGIN] });
    check('a sign-in the read ran into is shown, not the check\'s error', r.siteCode === 'SITE_NEEDS_LOGIN' && r.end === 'error');
    r = await run(lego, { check: [500, FILE], read: [2000, FOUND] });
    check('a real file on a known site is not read as a page', r.reads === 0 && r.probe?.name === 'a.mp4');
    r = await run(lego, { check: [8000, FILE], read: [18000, FOUND] });
    check('a slow file answer wins over the read beside it and ends it', r.reads === 1 && r.cancels === 1 && r.probe?.name === 'a.mp4' && !r.site && r.secs < 14, r.secs);
    r = await run(lego, { check: [15000, DEAD], read: [60000, FOUND] });
    check('a dead check and a dead page end together after about 25 s with one read', r.reads === 1 && r.end === 'error' && r.secs >= 24 && r.secs < 34, r.secs);
    r = await run(lego, { check: [15000, DEAD], read: [3000, FOUND] });
    check('a page that answers first is shown without waiting for the check', r.reads === 1 && !!r.site && r.secs < 14, r.secs);
    r = await run(lego, { check: [15000, DEAD], read: [3000, NONE] });
    check('an empty page is not read again when the check fails later', r.reads === 1 && r.end === 'error');
    // Said by the server itself (a paywall, a closed page, a busy server) or not there at all: shown at once, no read.
    for (const status of [401, 402, 404, 407, 410, 429, 451, 503, 509, 511, 529]) {
      r = await run(lego, { check: [500, http(status)], read: [2000, FOUND] });
      check(`a ${status} is shown at once and never read past`, r.reads === 0 && r.end === 'error' && r.secs < 4, r.secs);
    }
    for (const status of [401, 429]) {
      r = await run(lego, { check: [500, { ok: false, code: 'SITE_CHECK', httpStatus: status }], read: [2000, FOUND] });
      check(`a ${status} is final with a page that checks for a person too`, r.reads === 0 && r.end === 'error');
    }
    r = await run(lego, { check: [500, { ok: false, code: 'SITE_CHECK', httpStatus: 503 }], read: [2000, FOUND] });
    check('a page that checks for a person keeps its one read with a 503', r.reads === 1 && !!r.site);
    r = await run(lego, { check: [9000, http(402)], read: [2000, FOUND] });
    check('a video found before a late paywall answer stays offered', r.reads === 1 && !!r.site && r.end === 'ready');
    // Download options read the page already and found no video: the file it came for is asked for, not the page again.
    r = await run(lego, { check: [500, DATA], read: [2000, FOUND] }, { url: lego, page: '', file: true });
    check('a file handed back by Download options is shown without a second read', r.reads === 0 && r.end === 'ready' && r.probe?.name === 'episode');
    r = await run(lego, { check: [9000, DATA], read: [2000, FOUND] }, { url: lego, page: '', file: true });
    check('also when the server takes long to name it', r.reads === 0 && r.probe?.name === 'episode');
    for (const [code, httpStatus] of [['NOT_A_FILE', 200], ['LINK_REFUSED', 403], ['SITE_CHECK', 503]]) {
      r = await run(lego, { check: [500, { ok: false, code, httpStatus }], read: [2000, FOUND] }, { url: lego, page: '', file: true });
      check('changed file response does not repeat the page read for ' + code, r.reads === 0 && r.end === 'error' && !r.site);
    }
    r = await run(lego, { check: [500, DATA], read: [2000, FOUND] }, { url: unknown, page: '', file: true });
    check('another link typed there is read as always', r.reads === 1 && !!r.site);
    r = await run(lego, { check: [8000, http(402)], read: [18000, FOUND] });
    check('a paywall said late ends the read beside it', r.reads === 1 && r.cancels === 1 && r.end === 'error' && !r.site, r.secs);
    r = await run(lego, { check: [9000, http(402)], read: [2000, LOGIN] });
    check('a paywall said late is shown, not the reader\'s own error', r.end === 'error' && r.siteCode !== 'SITE_NEEDS_LOGIN');
    r = await run(lego, { check: [500, { ok: false, code: 'LINK_REFUSED', httpStatus: 403 }], read: [2000, LOGIN] });
    check('a sign-in behind a refusal is said, not got around', r.reads === 1 && r.end === 'error' && r.siteCode === 'SITE_NEEDS_LOGIN');
    // Once the check said file, only a video or sound really found replaces it. A refusal or an error of the reader never does.
    const ZIP = { ok: true, name: 'backup', contentType: 'application/zip' };
    const says = (c) => ({ ok: false, code: c, details: { site: 'lego.com' } });
    const bad = [...['SITE_READER_FAILED', 'VIDEO_SITES_OUTDATED', 'SITE_RESTORE_PENDING', 'SITE_BLOCKS_READER', 'SITE_NEEDS_LOGIN', 'SITE_PROTECTED', 'SITE_STREAM_ONLY',
      'STREAM_LIVE', 'SITE_RATE_LIMITED', 'SIGN_IN_MISSING', 'SITE_FAILED'].map((c) => [c, says(c)]),
    ['only an http address', { ok: true, json: JSON.stringify({ id: '1', title: 'T', formats: [{ format_id: '0', url: 'http://a.test/a.mp4', ext: 'mp4', protocol: 'http' }] }) }]];
    for (const [what, answer] of bad) {
      r = await run(lego, { check: [500, DATA], read: [2000, answer] });
      check(`a JSON file is kept when the read ends on ${what}`, r.reads === 1 && r.end === 'ready' && r.probe?.name === 'episode', r.end);
      r = await run(lego, { check: [9000, ZIP], read: [2000, answer] });
      check(`a file named after the read ended on ${what} is kept`, r.reads === 1 && r.end === 'ready' && r.probe?.name === 'backup', r.end);
      r = await run(lego, { check: [9000, DATA], read: [2000, answer] });
      check(`a JSON file named after the read ended on ${what} is kept`, r.reads === 1 && r.end === 'ready' && r.probe?.name === 'episode', r.end);
    }
    r = await run(lego, { check: [8000, DATA], read: [5000, LOGIN] });
    check('a JSON file named while the read runs is kept too', r.reads === 1 && r.end === 'ready' && r.probe?.name === 'episode', r.end);
    r = await run(lego, { check: [9000, http(500)], read: [2000, LOGIN] });
    check('the reader\'s own words are shown once the check has no better answer', r.reads === 1 && r.end === 'error' && r.siteCode === 'SITE_NEEDS_LOGIN' && r.secs >= 8, r.secs);
    r = await run(lego, { check: [9000, ZIP], read: [2000, FOUND] });
    check('a video found first is shown', r.reads === 1 && r.end === 'ready' && !!r.site && !r.probe);
    const PHOTOS = { ok: true, json: JSON.stringify({ id: '1', title: 'T', images: [{ position: 1, candidates: [{ url: 'https://a.test/a.jpg', width: 10, height: 10 }] }] }) };
    r = await run(lego, { check: [500, DATA], read: [2000, PHOTOS] });
    check('pictures are no video, so the file is kept', r.end === 'ready' && r.probe?.name === 'episode', r.end);
    r = await run(lego, { check: [500, http(500)], read: [2000, PHOTOS] });
    check('pictures are still offered when the check found no file', r.reads === 1 && r.pushed?.pathname === '/download-options', r.end);
    r = await run(lego, { check: [500, { ok: false, code: 'AUTH_REQUIRED', httpStatus: 401 }], read: [2000, FOUND] });
    check('a sign-in asked for by the server is never read around', r.reads === 0 && r.end === 'error');
    for (const answer of [http(404), DEAD]) {
      r = await run(unknown, { check: [500, answer], read: [2000, FOUND] });
      check('a link of no known site keeps its error at once', r.reads === 0 && r.end === 'error');
    }
    r = await run(unknown, { check: [9000, DEAD], read: [2000, FOUND] });
    check('a slow link of no known site is not read either', r.reads === 0 && r.end === 'error');
  }
  const base = 1_000_000;
  check('early reads are capped per site in a sliding window',
    er.earlyStart([base, base + 1000], base + 2000)?.length === 3
      && er.earlyStart(Array.from({ length: 5 }, (_, i) => base + i), base + 10) === null
      && er.earlyStart([base], base + er.EARLY_WINDOW_MS + 1)?.length === 1);

  const page = 'https://www.youtube.com/watch?v=abcdefghijk';
  const visit = { url: page, allowed: 'YouTube', visible: true, privateTab: false, privateMode: false, signingIn: false };
  check('basic discovery needs no early read, and privacy always wins', er.earlySite?.(visit) === 'YouTube' &&
    [{ allowed: null }, { privateTab: true }, { privateMode: true }, { signingIn: true }, { visible: false },
      { url: 'https://www.youtube.com/watch' }, { url: 'https://www.youtube.com/playlist?list=abc' },
      { url: 'https://www.youtube.com/@channel' }, { url: 'https://blog.test/watch?v=abcdefghijk' }]
      .every(change => er.earlySite({ ...visit, ...change }) === null));
  for (const address of [
    'www.snapchat.com/@example', 'www.snapchat.com/add/example', 'www.snapchat.com/t/AbCd1234',
    'story.snapchat.com/p/abc', 'www.instagram.com/stories/example/', 'www.instagram.com/share/reel/123',
    'www.facebook.com/video.php', 'www.facebook.com/watch?v=x', 'fb.watch/redirect',
    'www.youtube.com/watch?v=x', 'www.youtube.com/watch?v=abcdefghijk&v=12345678901',
    'www.youtube.com/watch?v=abcdefghijk&list=xyz', 'www.youtube.com/shorts/x',
    'youtu.be/short', 'pin.it/abc', 'on.soundcloud.com/abcdef', 'b23.tv/abcd', 'sub.youtube.com/watch?v=abcdefghijk',
  ]) check('no speculative read for ' + address, er.earlyCandidate({ ...visit, url: 'https://' + address }) === null);
  check('direct individual videos remain eligible', [
    'www.youtube.com/shorts/abcdefghijk', 'www.snapchat.com/@example/spotlight/W7_abc',
    'www.facebook.com/video.php?v=123456', 'www.instagram.com/reel/Example123/',
    'www.tiktok.com/@example/video/123456789', 'vimeo.com/123456',
  ].every(address => er.earlyCandidate({ ...visit, url: 'https://' + address })));
  check('permission is tied to the current provider', !er.earlySite({ ...visit, allowed: 'Vimeo' }));
  if (er.scheduleEarlyRead) {
    const calls = [], cancelled = [], timers = new Map();
    const original = [global.setTimeout, global.clearTimeout];
    let current = true;
    try {
      global.setTimeout = (fn, ms) => { timers.set(fn, ms); return fn; };
      global.clearTimeout = fn => timers.delete(fn);
      const fire = () => { for (const fn of timers.keys()) { timers.delete(fn); fn(); } };
      const enter = (v = visit) => er.scheduleEarlyRead(v, () => current,
        (url, id, fresh, mode) => { calls.push({ url, id, fresh, mode }); return new Promise(() => {}); },
        async id => { cancelled.push(id); });
      enter({ ...visit, allowed: null });
      enter({ ...visit, privateTab: true });
      check('the menu can offer consent without starting a timer', !timers.size &&
        er.earlyCandidate?.({ ...visit, allowed: null }) === 'YouTube' && !er.earlyCandidate({ ...visit, signingIn: true }));
      const leave = enter();
      check('nothing runs until the two-second delay', !calls.length && [...timers.values()][0] === 2000);
      leave(); fire();
      check('leaving before the timer removes the pending read', !timers.size && !calls.length && !cancelled.length);
      enter(); current = false; fire();
      check('a stale timer cannot start a read', !calls.length);
      current = true;
      for (let i = 0; i < 6; i++) {
        const stop = enter(); fire(); stop(); stop();
      }
      check('fresh holders cancel exactly once and obey a shared cap', calls.length === 5 &&
        new Set(cancelled).size === 5 && cancelled.length === 5 &&
        calls.every((c,i) => c.id === cancelled[i] && c.url === page && c.mode === 'off' && c.fresh === false));
      enter({ ...visit, url: 'https://www.snapchat.com/t/AbCd1234', allowed: 'Snapchat' });
      enter({ ...visit, url: 'https://vimeo.com/123456' });
      check('short links and foreign consent never arm a timer', timers.size === 0);
      enter({ ...visit, allowed: 'Vimeo', url: 'https://vimeo.com/123456' }); fire();
      check('another site has an independent allowance', calls.length === 6);

      // Run the screen's real memo and effect. Native page updates can beat React's cleanup.
      const vm = require('node:vm');
      const br = read('app/browser.tsx');
      const code = br.match(/const earlyVisit = [\s\S]*?useEffect\(\(\) => scheduleEarlyRead\([\s\S]*?^  \), \[.*?\]\);/m)[0];
      const url = 'https://vimeo.com/123456';
      const data = { page: { url, committed: true } };
      let memo, memoDeps, effectDeps, cleanup;
      const changed = (before, after) => !before || after.length !== before.length ||
        after.some((value, i) => !Object.is(value, before[i]));
      const started = [], stopped = [];
      const render = () => vm.runInNewContext(code, {
        ...er, page: data.page, data, earlySites: new Set(['Vimeo']),
        activeId: 'tab', activeIdRef: { current: 'tab' }, getTabData: () => data,
        showPages: true, isOwner: true, hasPage: true, instanceId: 1, getViewOwner: () => 1,
        AppState: { currentState: 'active' }, prefs: {}, getBrowserPrefs: () => ({}),
        activeSignInSite: null, signInForTab: () => false, tab: { private: false },
        useMemo(fn, deps) {
          if (changed(memoDeps, deps)) memo = fn();
          memoDeps = deps;
          return memo;
        },
        useEffect(fn, deps) {
          if (changed(effectDeps, deps)) { cleanup?.(); cleanup = fn(); }
          effectDeps = deps;
        },
        maglevEngine: {
          videoSitesResolve: (_, id) => { started.push(id); return new Promise(() => {}); },
          videoSitesCancel: async id => { stopped.push(id); },
        },
      });
      render();
      check('an unidentified page cannot arm an automatic lookup', !timers.size);
      data.page = { url, committed: true, documentId: 'A' };
      render();
      const oldTimer = [...timers.keys()][0];
      data.page = { url, documentId: 'A', committed: false };
      fire();
      check('commitment is rechecked even before the generation changes', !!oldTimer && !started.length);
      data.page = { url, documentId: 'B', committed: true };
      render();
      check('batched same-address replacement arms a fresh delay', timers.size === 1 &&
        !timers.has(oldTimer) && [...timers.values()][0] === 2000);
      data.page = { url, documentId: 'C', committed: false };
      fire();
      check('an uncommitted same-address replacement cannot inherit the timer', !started.length);
      data.page = { ...data.page, committed: true };
      render();
      data.page = { ...data.page, documentId: 'C2' };
      fire();
      check('a committed same-address replacement rejects the old timer before render', !started.length);
      render(); fire();
      data.page = { ...data.page, documentId: 'D' };
      render();
      check('only the current document starts and replacement cancels its holder',
        started.length === 1 && stopped.length === 1 && stopped[0] === started[0] && timers.size === 1);
      cleanup();
    } finally {
      [global.setTimeout, global.clearTimeout] = original;
    }
  } else check('the early read owns a cancellable timer', false);

  console.log('toBrowserUrl');
  const t = (s, e) => u.toBrowserUrl(s, e);
  check('empty', t('  ').kind === 'empty');
  check('https as is', t('https://example.com/a?b=1').url === 'https://example.com/a?b=1');
  check('http as is', t('http://example.com').url === 'http://example.com');
  check('magnet is a marker', t('magnet:?xt=urn:btih:abc').kind === 'magnet' && t('magnet:?xt=urn:btih:abc').uri === 'magnet:?xt=urn:btih:abc');
  check('bare host gets https', t('example.com/x').url === 'https://example.com/x');
  check('bare host with port', t('example.com:8080/x').url === 'https://example.com:8080/x');
  // With "Try https first" on, a bare host goes through the view's https try, which falls back to http on a bad
  // certificate; an address typed with https:// is never downgraded.
  const tf = (s) => u.toBrowserUrl(s, 'duckduckgo', [], true);
  check('https first: a bare host is tried through the upgrade', tf('example.com').url === 'http://example.com' && tf('www.example.com/a?b=1').url === 'http://www.example.com/a?b=1');
  check('https first: a typed https:// address stays https', tf('https://example.com').url === 'https://example.com' && tf('HTTPS://example.com/x').url === 'HTTPS://example.com/x');
  check('https first: a host with a port keeps https', tf('example.com:8443/x').url === 'https://example.com:8443/x');
  check('https first: local names stay http and words still search', tf('localhost:3000').url === 'http://localhost:3000' && tf('big buck bunny').url.startsWith('https://html.duckduckgo.com/'));
  check('the address bar and incoming links pass the https-first setting', (() => {
    const src = fs.readFileSync(path.join(root, 'app', 'browser.tsx'), 'utf8');
    return (src.match(/toBrowserUrl\([^)]*prefs\.httpsFirst\)/g) || []).length === 2;
  })());
  check('localhost and IPs get http',t('localhost:3000').url === 'http://localhost:3000' && t('192.168.1.5/a').url === 'http://192.168.1.5/a');
  check('words search DuckDuckGo by default', t('big buck bunny').url === 'https://html.duckduckgo.com/html/?q=big%20buck%20bunny');
  check('single word searches', t('ubuntu').url.startsWith('https://html.duckduckgo.com/html/?q=ubuntu'));
  check('engines', t('a b', 'google').url === 'https://www.google.com/search?q=a%20b' && t('a b', 'bing').url.startsWith('https://www.bing.com/search?q=') && t('a b', 'brave').url.startsWith('https://search.brave.com/search?q='));
  check('other schemes become a search', t('javascript:alert(1)').url.startsWith('https://html.duckduckgo.com/') && t('file:///etc/passwd').url.startsWith('https://html.duckduckgo.com/') && t('intent://x#Intent;end').url.startsWith('https://html.duckduckgo.com/'));
  check('a file name with a dot and spaces searches', t('my file.txt').url.startsWith('https://html.duckduckgo.com/'));
  check('query characters are escaped', t('a&b=c').url.endsWith('a%26b%3Dc'));

  console.log('custom search engines');
  const custom = [{ id: 'k1', name: 'SearXNG', template: 'https://searx.example/search?q=%s&lang=en' }];
  check('presets are templates with the same urls', u.SEARCH_TEMPLATES.duckduckgo === 'https://html.duckduckgo.com/html/?q=%s' && t('a b', 'brave').url === 'https://search.brave.com/search?q=a%20b');
  check('custom engine fills the template', u.toBrowserUrl('a b&c', 'custom:k1', custom).url === 'https://searx.example/search?q=a%20b%26c&lang=en');
  check('every %s is filled', u.toBrowserUrl('x', 'custom:k1', [{ id: 'k1', name: 'N', template: 'https://s.test/%s/?q=%s' }]).url === 'https://s.test/x/?q=x');
  check('a removed custom engine falls back to DuckDuckGo', u.toBrowserUrl('a', 'custom:gone', custom).url === 'https://html.duckduckgo.com/html/?q=a');
  const v = (x) => u.validateSearchTemplate(x);
  check('valid template', v(' https://searx.example/search?q=%s ').ok && v('https://a.test/%s').ok);
  check('no %s is refused in plain words', !v('https://a.test/search').ok && /%s/.test(v('https://a.test/search').error));
  check('only https', !v('http://a.test/?q=%s').ok && !v('javascript:alert(%s)').ok && !v('data:text/html,%s').ok && !v('intent://x/%s').ok && !v('//a.test/?q=%s').ok);
  check('needs a real host', !v('https:///?q=%s').ok && !v('https://%s.test/').ok && !v('https://a b.test/?q=%s').ok && !v('').ok);
  check('name rules', u.validateEngineName(' Kagi ').ok && !u.validateEngineName('  ').ok && !u.validateEngineName('x'.repeat(41)).ok);
  const nc = u.normalizeCustomEngines([custom[0], custom[0], { id: 'b', name: 'Bad', template: 'http://x.test/%s' }, { id: 'c d', name: 'N', template: 'https://x.test/%s' }, 5, null]);
  check('saved list drops duplicates and broken entries', nc.length === 1 && nc[0].id === 'k1');
  check('saved list holds at most 8', u.normalizeCustomEngines(Array.from({ length: 12 }, (_, i) => ({ id: 'e' + i, name: 'E' + i, template: 'https://x.test/%s' }))).length === 8);
  const pn = prefs.normalizeBrowserPrefs({ searchEngine: 'custom:k1', customEngines: custom });
  check('selection of a saved engine is kept', pn.searchEngine === 'custom:k1' && pn.customEngines.length === 1);
  check('selection of a missing engine reads as DuckDuckGo', prefs.normalizeBrowserPrefs({ searchEngine: 'custom:zz', customEngines: custom }).searchEngine === 'duckduckgo');
  check('an old preset value keeps working', prefs.normalizeBrowserPrefs({ searchEngine: 'brave' }).searchEngine === 'brave');

  console.log('hosts');
  check('hostOf', u.hostOf('https://User:pw@Sub.Example.com:8443/a?b') === 'sub.example.com' && u.hostOf('about:blank') === '');
  check('isHttpsUrl', u.isHttpsUrl('https://x.test/hosts') && !u.isHttpsUrl('http://x.test/hosts') && !u.isHttpsUrl('https://') && !u.isHttpsUrl('x.test'));
  check('toggle adds without www', u.toggleAllowedHost([], 'www.Example.com').join() === 'example.com');
  check('toggle removes a site and its subdomain form', u.toggleAllowedHost(['example.com'], 'm.example.com').length === 0);
  check('allowed covers subdomains', u.isAllowedHost(['example.com'], 'a.b.example.com') && !u.isAllowedHost(['example.com'], 'notexample.com'));
  check('notice rate limit', u.noticeAllowed(0, 100) && !u.noticeAllowed(1000, 5999) && u.noticeAllowed(1000, 6000));

  console.log('maglev://browser');
  const r = u.browserIntentRoute;
  const NOW = 1700000000000;
  // Every deep link opens as a link (never typed) with a fresh open nonce.
  const linkRoute = (url) => '/browser?url=' + encodeURIComponent(url) + '&source=link&open=' + NOW;
  check('url opens the page as a link, with a nonce', r('/browser?url=' + encodeURIComponent('https://x.test/a'), NOW) === linkRoute('https://x.test/a'));
  check('other params are dropped', r('browser?go=1&url=https%3A%2F%2Fx.test&prefill=https%3A%2F%2Fevil.test', NOW) === linkRoute('https://x.test'));
  check('a page cannot pick its source', r('/browser?url=https%3A%2F%2Fx.test&source=typed&open=5', NOW) === linkRoute('https://x.test'));
  check('non-web url is dropped', r('/browser?url=javascript%3Aalert(1)', NOW) === '/browser' && r('/browser?url=file%3A%2F%2F%2Fa', NOW) === '/browser');
  check('each deep link gets its own nonce', r('/browser?url=https%3A%2F%2Fx.test', NOW) !== r('/browser?url=https%3A%2F%2Fx.test', NOW + 1));
  const enc = encodeURIComponent('https://x.test/a');
  check('full maglev://browser?url= opens the page', r('maglev://browser?url=' + enc, NOW) === linkRoute('https://x.test/a'));
  check('maglev:///browser?url= opens the page', r('maglev:///browser?url=' + enc, NOW) === linkRoute('https://x.test/a'));
  check('full url, no param, is the bare route', r('maglev://browser') === '/browser' && r('MAGLEV://browser/') === '/browser');
  check('full url, evil scheme dropped', r('maglev://browser?url=javascript%3Aalert(1)') === '/browser');
  check('appPath leaves other schemes', u.appPath('magnet:?xt=1') === 'magnet:?xt=1' && u.appPath('https://a.test/x') === 'https://a.test/x');
  {
    const src = read('app/+native-intent.tsx');
    check('native intent normalises the full url for dl_ too', /const plain = plainRoute\(raw\);/.test(src) && /torrent\\\/\(dl_\[0-9a-f\]\+\)\$\/i\.exec\(plain\.split/.test(src));
  }
  check('other routes are left alone', r('/add-download?url=x') === null && r('/settings/browser') === null);

  console.log('prefs');
  const d = prefs.defaultBrowserPrefs();
  const SB = 'https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts';
  const SEVEN = 'easylist,ubo-filters,easyprivacy,ubo-privacy,ubo-badware,ubo-unbreak,ubo-quick-fixes,anti-adblock,maglev-fixes';
  check('defaults', d.adBlock === true && d.desktopMode === false && d.searchEngine === 'duckduckgo' && d.allowAdsHosts.length === 0 && d.filterLists.join() === SEVEN && d.customLists.length === 0);
  const n = prefs.normalizeBrowserPrefs({ adBlock: false, allowAdsHosts: ['A.com', 'a.com', 3], filterLists: ['easylist'], customLists: ['http://x/y', 'https://x/y'], searchEngine: 'nope', desktopMode: true });
  check('normalize', n.adBlock === false && n.allowAdsHosts.join() === 'a.com' && n.filterLists.join() === 'easylist,anti-adblock,maglev-fixes' && n.customLists.join() === 'https://x/y' && n.searchEngine === 'duckduckgo' && n.desktopMode === true);
  // 1.3 and older saved list addresses: moved once, as the design's table says.
  const untouched = prefs.normalizeBrowserPrefs({ blocklistUrls: [SB], allowAdsHosts: ['shop.test'] });
  // Saved by an earlier 1.4 build: the list added since comes on once; a later "off" is kept.
  const up = prefs.normalizeBrowserPrefs({ filterLists: ['easylist'] });
  check('upgrade: a new built-in list is switched on once, other defaults stay as the user left them', up.filterLists.join() === 'easylist,anti-adblock,maglev-fixes' && !up.builtInApplied.includes('hagezi-pro') && up.builtInApplied.includes('anti-adblock') && up.builtInApplied.includes('maglev-fixes:apk'));
  check('upgrade: existing install with HaGeZi Pro already on keeps it enabled', prefs.normalizeBrowserPrefs({ filterLists: ['easylist', 'hagezi-pro'], builtInApplied: ['easylist', 'anti-adblock', 'maglev-fixes:apk'] }).filterLists.includes('hagezi-pro'));
  check('upgrade: Maglev fixes is a bundled built-in, on by default, and the user can turn it off for good', (await import('../utils/filters/catalog.ts')).FILTER_LISTS.some((l) => l.id === 'maglev-fixes' && l.bundled) && !prefs.normalizeBrowserPrefs({ ...up, filterLists: ['easylist', 'hagezi-pro'] }).filterLists.includes('maglev-fixes'));
  // Builds that tried to download Maglev fixes switched it off when the download failed: it comes on once more.
  const lost = prefs.normalizeBrowserPrefs({ filterLists: ['easylist', 'hagezi-pro'], builtInApplied: ['easylist', 'hagezi-pro', 'maglev-fixes'] });
  check('upgrade: Maglev fixes switched off by a failed download in an earlier build comes on once, then a later off is kept', lost.filterLists.includes('maglev-fixes') && !prefs.normalizeBrowserPrefs({ ...lost, filterLists: ['easylist'] }).filterLists.includes('maglev-fixes'));
  check('fresh install: every default is marked applied, so none is switched on again', prefs.normalizeBrowserPrefs(d).filterLists.join() === SEVEN && prefs.normalizeBrowserPrefs({ ...d, filterLists: ['easylist'] }).filterLists.join() === 'easylist');
  // The anti-adblock list: an install that has seen every older default gets it once; one who turned it off keeps it off.
  const seen = prefs.normalizeBrowserPrefs({ filterLists: ['easylist', 'hagezi-pro', 'maglev-fixes'], builtInApplied: ['easylist', 'hagezi-pro', 'maglev-fixes:apk'] });
  check('upgrade: the anti-adblock list comes on once for an existing install, and a later off is kept', seen.filterLists.includes('anti-adblock') && !prefs.normalizeBrowserPrefs({ ...seen, filterLists: ['easylist'] }).filterLists.includes('anti-adblock'));
  const off = prefs.normalizeBrowserPrefs({ ...up, filterLists: ['easylist'] });
  check('upgrade: turned off afterwards, it stays off', off.filterLists.join() === 'easylist');
  check('migration: the old default becomes the nine lists, StevenBlack and HaGeZi Pro off', untouched.filterLists.join() === SEVEN && untouched.customLists.length === 0);
  check('migration: sites allowed to show ads stay Allowed sites', untouched.allowAdsHosts.join() === 'shop.test');
  const changed = prefs.normalizeBrowserPrefs({ blocklistUrls: [SB, 'https://lists.test/hosts'] });
  check('migration: changed addresses stay on, StevenBlack too', changed.filterLists.includes('stevenblack') && changed.customLists.join() === 'https://lists.test/hosts' && changed.filterLists.filter((x) => x.startsWith('custom-')).length === 1);
  const removedSb = prefs.normalizeBrowserPrefs({ blocklistUrls: ['https://lists.test/hosts'] });
  check('migration: StevenBlack removed stays off', !removedSb.filterLists.includes('stevenblack') && removedSb.customLists.length === 1);
  check('no usable old list falls back to the defaults', prefs.normalizeBrowserPrefs({ blocklistUrls: ['http://x'] }).filterLists.join() === SEVEN);
  const cross = prefs.normalizeBrowserPrefs({ crossSiteAllowHosts: ['Player.Example', 'player.example', 7] });
  check('cookies from other sites: no site is on the list to start with, and a saved list is cleaned', d.crossSiteAllowHosts.length === 0 && cross.crossSiteAllowHosts.join() === 'player.example' && cross.blockThirdPartyCookies === true);
  check('garbage gives defaults', JSON.stringify(prefs.normalizeBrowserPrefs(null)) === JSON.stringify(d));

  {
    const { newestUpdate } = await import('../utils/filters/catalog.ts');
    const row = (id, updatedAt, on = true) => ({ id, on, updatedAt });
    // The quick fixes are checked every 8 hours, the rest once a day: their time must not make a week-old EasyList look new.
    check('updated line: the quick fixes never hide that the other lists are old', newestUpdate({ lists: [row('easylist', 100), row('easyprivacy', 200), row('ubo-quick-fixes', 900)] }) === 200);
    check('updated line: with only the quick fixes on, their time is the time', newestUpdate({ lists: [row('easylist', 100, false), row('ubo-quick-fixes', 900)] }) === 900);
    check('updated line: nothing known, nothing said', newestUpdate(null) === null && newestUpdate({ lists: [row('easylist', null)] }) === null);
  }

  console.log('Blocking on this site');
  {
    const { siteBlocking } = await import('../utils/browser/siteRules.ts');
    const is = (allowed, visit, on, tap) => { const b = siteBlocking(allowed, visit); return b.on === on && b.tap === tap; };
    check('blocking: on, and a tap allows the site', is(false, false, true, 'site'));
    check('blocking: off for an allowed site, and a tap takes it off the list', is(true, false, false, 'site') && is(true, true, false, 'site'));
    check('blocking: off for a visit, and a tap ends the visit instead of allowing the site for good', is(false, true, false, 'visit'));
    const screen = read('app/browser.tsx');
    check('blocking: the menu tile and Site settings show and do the same', /active: prefs\.adBlock && blockingHere\.on,/.test(screen) && /const toggleAdsFromMenu = \(\) => \{\s+if \(blockingHere\.tap === 'visit'\) return setVisitExempt\(false\);\s+toggleAds\(\);/.test(screen)
      && /const blocking = siteBlocking\(adsAllowed, visitExempt\);[\s\S]*value=\{blocking\.on\}\s+onValueChange=\{blocking\.tap === 'visit' \? onEndVisitExempt : onToggleAds\}/.test(read('components/browser/SiteSettingsSheet.tsx')));
    // One reload for both switches: the site they were flipped on is the one looked up, once the new lists reached the view.
    const close = (/const closeSiteSettings = [\s\S]*?\n  \};/.exec(screen) || [''])[0];
    check('blocking: closing Site settings reloads once for a changed ads or cookies switch, of the site it was changed on', /allowAdsHosts, r\.host\) !== r\.wasAllowed/.test(close) && /pageHost === r\.host && cookiesAllowedIn\(r\.id\) !== r\.cookies/.test(close) && /if \(!adsChanged && !cookiesChanged\) return;/.test(close) && (close.match(/\.reload\(\)/g) || []).length === 1
      && /id: activeId, host: pageHost,/.test((/const noteSiteSwitch = [\s\S]*?\n  \};/.exec(screen) || [''])[0]));
  }

  {
    // The function itself, on a page that moves on by itself while Site settings is open.
    const src = (/const noteSiteSwitch = (\(\) => \{[\s\S]*?\n  \});/.exec(read('app/browser.tsx')) || [])[1] || '() => {}';
    const ref = { current: null };
    const flip = (activeId, pageHost, cookies) => new Function('reloadAfterSiteSwitch', 'activeId', 'pageHost', 'visitExempt', 'allowedHere', 'cookiesAllowedIn', `(${src})()`)(ref, activeId, pageHost, false, false, () => cookies);
    flip('t', 'a.test', false);
    flip('t', 'a.test', true);
    check('blocking: flipping a switch back is compared with the state before the first flip', ref.current?.host === 'a.test' && ref.current.cookies === false);
    flip('t', 'b.test', true);
    check('blocking: a switch flipped on the page that came after is noted for that page, so it reloads', ref.current?.host === 'b.test' && ref.current.cookies === true);
    // The page can also come back: it was loaded with the flipped switch then, so the state before the flip is no measure.
    const moved = (/useEffect\((\(\) => \{\n    const noted = reloadAfterSiteSwitch\.current;[\s\S]*?\n  \}), \[activeId, pageHost\]\);/.exec(read('app/browser.tsx')) || [])[1] || '() => {}';
    const show = (activeId, pageHost) => new Function('reloadAfterSiteSwitch', 'activeId', 'pageHost', `(${moved})()`)(ref, activeId, pageHost);
    ref.current = null;
    flip('t', 'a.test', false);
    show('t', 'a.test');
    const stays = ref.current?.host === 'a.test';
    show('u', 'c.test');
    const otherTab = ref.current?.host === 'a.test';
    show('t', 'b.test');
    show('t', 'a.test');
    flip('t', 'a.test', true);
    check('blocking: a page that left the site and came back is compared with what it was loaded with', stays && otherTab && ref.current?.host === 'a.test' && ref.current.cookies === true);
  }

  console.log('uBlock Origin catalog');
  {
    const ubo = await import('../utils/filters/uboCatalog.ts');
    const cat = await import('../utils/filters/catalog.ts');
    const store = await import('../utils/filters/catalogStore.ts');
    const entry = (o) => ({ content: 'filters', group: 'ads', title: 'A list', contentURL: 'https://x.test/a.txt', cdnURLs: [], ...o });
    const file = {
      'good-1': entry({}),
      'Reg-0': entry({ group: 'regions', title: 'in: IndianList', lang: 'hi bn', contentURL: ['https://raw.githubusercontent.com/o/r/main/l.txt', 'assets/x.txt'] }),
      easylist: entry({ title: 'EasyList' }),
      'ublock-badware': entry({ group: 'default' }),
      'bad id!': entry({}),
      'http-one': entry({ contentURL: 'http://x.test/a.txt' }),
      'http-cdn': entry({ cdnURLs: ['https://ok.test/a', 'http://x.test/a'] }),
      'odd-group': entry({ group: 'weird' }),
      'not-filters': entry({ content: 'internal' }),
      'twin-a': entry({ contentURL: 'https://x.test/twin.txt' }),
      'twin-b': entry({ contentURL: 'https://x.test/twin.txt', preferred: true }),
      'emoji': entry({ contentURL: 'https://x.test/e.txt', title: '\u{1F1EE}\u{1F1F3}in: Flagged' }),
    };
    const r = ubo.validateCatalog(JSON.stringify(file));
    const ids = r.ok ? r.lists.map((l) => l.id).sort().join() : '';
    check('catalog: good entries kept, ids prefixed and lower-cased', r.ok && ids === 'ubo:emoji,ubo:good-1,ubo:reg-0,ubo:twin-b', ids);
    check('catalog: Maglev equivalents, bad ids, http addresses and unknown groups are skipped', !ids.includes('easylist') && !ids.includes('badware') && !ids.includes('bad') && !ids.includes('http') && !ids.includes('odd'));
    check('catalog: a GitHub raw address wins and bundled paths are ignored', r.ok && r.lists.find((l) => l.id === 'ubo:reg-0').url.startsWith('https://raw.githubusercontent.com/') && r.lists.find((l) => l.id === 'ubo:reg-0').langs.join() === 'hi,bn');
    check('catalog: flags are removed from titles', r.ok && r.lists.find((l) => l.id === 'ubo:emoji').title === 'in: Flagged' && ubo.displayName('in lk np: IndianList').codes.join() === 'IN,LK,NP');
    check('catalog: over 512 KB or not an object is refused', ubo.validateCatalog('x'.repeat(513 * 1024)).reason === 'size' && ubo.validateCatalog('[]').reason === 'shape' && ubo.validateCatalog('{').reason === 'json');
    check('catalog: no id can equal a Maglev id', ubo.withoutBuiltIns([{ id: 'ubo:hagezi-pro' }, { id: 'ubo:ok' }], new Set(['hagezi-pro'])).map((l) => l.id).join() === 'ubo:ok');

    const snap = store.getUboLists();
    const byId = new Map(snap.map((l) => [l.id, l]));
    check('snapshot: validated, small, https, prefixed', snap.length > 40 && snap.every((l) => /^ubo:[a-z0-9_-]{1,64}$/.test(l.id) && l.url.startsWith('https://')) && read('constants/uboCatalog.generated.ts').length < 24 * 1024);
    check('snapshot: hosts files are marked', byId.get('ubo:plowe-0').format === 'hosts' && byId.get('ubo:dpollock-0').format === 'hosts' && byId.get('ubo:urlhaus-1').format === 'standard');
    check('snapshot: Maglev\'s own lists are not repeated', !snap.some((l) => /^ubo:(easylist|easyprivacy|ublock-(filters|badware|privacy|unbreak|quick-fixes))$/.test(l.id)));
    check('snapshot: the eight defaults exist', ubo.DEFAULT_CATALOG_LISTS.every((id) => byId.has(id)));

    check('locale: tags parse', JSON.stringify(ubo.parseLocale('en-IN')) === '{"language":"en","country":"IN"}' && ubo.parseLocale('hi').country === null && ubo.parseLocale('zh-Hans-CN').country === 'CN' && ubo.parseLocale('').language === null);
    check('region: Hindi phone gets IndianList', ubo.regionPicks(snap, ubo.parseLocale('hi-IN')).join() === 'ubo:ind-0');
    check('region: an English phone in India gets IndianList by country', ubo.regionPicks(snap, ubo.parseLocale('en-IN')).join() === 'ubo:ind-0');
    check('region: English alone gets none', ubo.regionPicks(snap, ubo.parseLocale('en-US')).length === 0);
    check('region: German gets one list, Arabic its own and not the French one', ubo.regionPicks(snap, ubo.parseLocale('de-DE')).join() === 'ubo:deu-0' && ubo.regionPicks(snap, ubo.parseLocale('ar-EG')).join() === 'ubo:ara-0');
    check('region: never more than two', ['es', 'pl', 'ru', 'fr', 'nb'].every((l) => ubo.regionPicks(snap, { language: l, country: null }).length <= 2) && ubo.regionPicks(snap, { language: 'es', country: null }).length === 2);

    // Defaults and the region switch on once; a user's "off" is kept through every later run.
    const start = { filterLists: [...d.filterLists], filterAutoApplied: [] };
    const first = ubo.autoSwitchOn(start, snap, ubo.parseLocale('hi-IN'));
    check('auto: first run switches on the defaults and the region', first && ubo.DEFAULT_CATALOG_LISTS.every((id) => first.filterLists.includes(id)) && first.filterLists.includes('ubo:ind-0') && first.added.length === 9);
    check('auto: switching on records nothing as applied (that waits for the phone to have the list)', first.filterAutoApplied === undefined);
    // A first download that fails goes back off in the prefs; with nothing recorded, the next session offers it again.
    const reverted = { filterLists: [...d.filterLists], filterAutoApplied: [] };
    check('auto: a switch that went back is offered again next session', ubo.autoSwitchOn(reverted, snap, ubo.parseLocale('hi-IN')).added.length === 9);
    check('auto: but not again in the same session (skip set)', ubo.autoSwitchOn(reverted, snap, ubo.parseLocale('hi-IN'), new Set(first.added)) === null);
    check('auto: markApplied adds each id once', ubo.markApplied(['a'], ['a', 'b', 'b']).join() === 'a,b');
    const landed = { filterLists: first.filterLists, filterAutoApplied: ubo.markApplied([], first.added) };
    check('auto: a list that landed on the phone is done', ubo.autoSwitchOn({ ...landed, filterLists: d.filterLists }, snap, ubo.parseLocale('hi-IN')) === null);
    // The user's own switch records the decision, either way.
    const userOff = ubo.withToggle(landed, 'ubo:plowe-0', false);
    check('toggle: off removes the list and records it', !userOff.filterLists.includes('ubo:plowe-0') && userOff.filterAutoApplied.includes('ubo:plowe-0'));
    check('toggle: a list the user turned off stays off', ubo.autoSwitchOn(userOff, snap, ubo.parseLocale('hi-IN')) === null);
    const userOn = ubo.withToggle({ filterLists: d.filterLists, filterAutoApplied: [] }, 'ubo:plowe-0', true);
    check('toggle: on adds the list once and records it', userOn.filterLists.filter((x) => x === 'ubo:plowe-0').length === 1 && userOn.filterAutoApplied.includes('ubo:plowe-0'));
    check('toggle: a user switching a default off before it ever landed also keeps it off', ubo.autoSwitchOn(ubo.withToggle(reverted, 'ubo:plowe-0', false), snap, ubo.parseLocale('hi-IN')).added.every((id) => id !== 'ubo:plowe-0'));
    const moved = ubo.autoSwitchOn(userOff, snap, ubo.parseLocale('de-DE'));
    check('auto: a new region adds only that list', moved && moved.added.join() === 'ubo:deu-0' && !moved.filterLists.includes('ubo:plowe-0'));
    // A phone that already ran the first four defaults gets the four newer ones once, and nothing it turned off returns.
    const olds = ['ubo:urlhaus-1', 'ubo:plowe-0', 'ubo:adguard-mobile', 'ubo:ublock-cookies-easylist'];
    const newer = ['ubo:adguard-popup-overlays', 'ubo:adguard-mobile-app-banners', 'ubo:adguard-spyware-url', 'ubo:adguard-cookies'];
    const existing = { filterLists: [...d.filterLists, ...olds.filter((id) => id !== 'ubo:plowe-0')], filterAutoApplied: olds };
    const upgraded = ubo.autoSwitchOn(existing, snap, { language: null, country: null });
    check('auto: an existing phone gets the four new default lists once', upgraded && upgraded.added.join() === newer.join() && ubo.DEFAULT_CATALOG_LISTS.includes(newer[0]) && newer.every((id) => byId.has(id)));
    check('auto: the list an existing user turned off does not come back', upgraded && !upgraded.filterLists.includes('ubo:plowe-0'));
    // The four land on the phone, then the user turns one of them off.
    const offNew = ubo.withToggle({ filterLists: upgraded.filterLists, filterAutoApplied: ubo.markApplied(existing.filterAutoApplied, upgraded.added) }, 'ubo:adguard-popup-overlays', false);
    check('auto: a new default turned off stays off, and nothing more is added', ubo.autoSwitchOn(offNew, snap, { language: null, country: null }) === null);
    const offCookies = ubo.withToggle({ filterLists: upgraded.filterLists, filterAutoApplied: ubo.markApplied(existing.filterAutoApplied, upgraded.added) }, 'ubo:adguard-cookies', false);
    check('auto: AdGuard cookie notices turned off by the user stays off', !offCookies.filterLists.includes('ubo:adguard-cookies') && ubo.autoSwitchOn(offCookies, snap, { language: null, country: null }) === null);
    check('auto: once it landed, AdGuard cookie notices is not offered again', ubo.autoSwitchOn({ filterLists: upgraded.filterLists, filterAutoApplied: ubo.markApplied(existing.filterAutoApplied, upgraded.added) }, snap, { language: null, country: null }) === null);
    check('gpc: the pref is on by default and only an explicit off turns it off', d.globalPrivacyControl === true);
    // A default whose first download was refused never reached the phone: it is not recorded, so the next run offers it again; and a
    // fresh install ends with every default on, once each.
    const refusedState = { filterLists: ubo.DEFAULT_CATALOG_LISTS.filter((id) => id !== 'ubo:adguard-spyware-url'), filterAutoApplied: ubo.DEFAULT_CATALOG_LISTS.filter((id) => id !== 'ubo:adguard-spyware-url') };
    const again = ubo.autoSwitchOn(refusedState, snap, { language: null, country: null });
    check('auto: a default that never landed (refused first download) is offered again, alone', again && again.added.join() === 'ubo:adguard-spyware-url');
    const fresh = ubo.autoSwitchOn({ filterLists: [...d.filterLists], filterAutoApplied: [] }, snap, { language: null, country: null });
    check('auto: a fresh install gets all eight defaults exactly once, AdGuard cookie notices among them', fresh && ubo.DEFAULT_CATALOG_LISTS.length === 8 && fresh.filterLists.includes('ubo:adguard-cookies') && ubo.DEFAULT_CATALOG_LISTS.every((id) => fresh.filterLists.filter((x) => x === id).length === 1));
    check('auto: the defaults are not in the fresh prefs, they come at run time', !d.filterLists.some((id) => id.startsWith('ubo:')) && d.filterAutoApplied.length === 0);

    const cfg = cat.filterConfigOf(['easylist', 'ubo:plowe-0', 'ubo:gone', 'ubo:ind-0'], [], snap, ['ubo:plowe-0', 'easylist']);
    check('config: catalog lists carry their address and format, unknown ones are dropped', cfg.enabled.join() === 'easylist,ubo:plowe-0,ubo:ind-0' && cfg.catalog.length === 2 && cfg.catalog[0].format === 'hosts' && cfg.quiet.join() === 'ubo:plowe-0');

    // The feed: a commit at least a day old, then jsDelivr, never the raw address.
    const asked = [];
    const sha = 'a'.repeat(40);
    const fetchFn = async (url) => {
      asked.push(url);
      if (url.startsWith('https://api.github.com/')) return { ok: true, status: 200, text: async () => JSON.stringify([{ sha }]) };
      return { ok: true, status: 200, text: async () => '{}' };
    };
    const now = Date.UTC(2026, 11, 4, 12, 0, 0);
    await ubo.fetchCatalogText(fetchFn, now);
    check('feed: jsDelivr at a commit named by GitHub, until a day ago, never the raw address', asked.length === 2 && asked[0].includes('repos/gorhill/uBlock/commits') && asked[0].includes('until=2026-12-03T12%3A00%3A00Z') && asked[1] === `https://cdn.jsdelivr.net/gh/gorhill/uBlock@${sha}/assets/assets.json` && !asked.some((u) => u.includes('raw.githubusercontent.com')));
    const none = await ubo.fetchCatalogText(async (url) => ({ ok: true, status: 200, text: async () => (url.startsWith('https://api.github.com/') ? '[]' : 'x') }), now);
    check('feed: no commit a day old means no fetch', none === null);
    // limitedFeed: User-Agent, a 15 s abort, a 512 KB cap.
    {
      let seen = null;
      const base = (body, extra = {}) => async (url, init) => {
        seen = init;
        return { ok: true, status: 200, headers: { get: () => extra.length ?? null }, text: async () => body };
      };
      const ok = await ubo.limitedFeed(base('{}'))('https://x.test/a', { headers: { Accept: 'x' } });
      check('limitedFeed: sends User-Agent Maglev and keeps other headers', seen.headers['User-Agent'] === 'Maglev' && seen.headers.Accept === 'x' && (await ok.text()) === '{}');
      check('limitedFeed: constants', ubo.FEED_TIMEOUT_MS === 15000 && ubo.FEED_MAX_BYTES === 512 * 1024);
      check('limitedFeed: a stated length over the cap is refused', await ubo.limitedFeed(base('x', { length: String(600 * 1024) }))('https://x.test/').then(() => false, () => true));
      check('limitedFeed: refusing it ends the request, so nothing goes on downloading', seen.signal.aborted === true);
      check('limitedFeed: a body over the cap is refused', await ubo.limitedFeed(base('x'.repeat(512 * 1024 + 1)))('https://x.test/').then(() => false, () => true));
      const hang = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
      check('limitedFeed: a request that hangs is aborted', await ubo.limitedFeed(hang, 20)('https://x.test/').then(() => false, (e) => e.message === 'aborted'));
    }
    {
      const idx = read('utils/filters/index.ts');
      check('wiring: Update now asks native first and sends no catalog request when Wi-Fi-only or VPN-only forbids it (BLOCKED)', /const res = await filtersUpdateNow\(opts\.background === true\);\s*if \(!res\.ok && \(res\.code === 'BLOCKED' \|\| res\.code === 'WAITS_FOR_BROWSER'\)\) return res;\s*await refreshUboCatalog\(catalogFeed\)/.test(idx) && !/Promise\.all\(\[refreshUboCatalog/.test(idx));
      const kt = (f) => read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/' + f);
      check('wiring: a catalog list\'s first download may have a wider share of unreadable lines (uBO URL tracking list is 6.7%), later copies are held to the copy in use', /FIRST_CATALOG_UNREADABLE = 0\.25/.test(kt('filters/FilterStore.kt')) && /firstCatalog = old == null && list\.pinnedFirst/.test(kt('filters/FilterStore.kt')));
      {
        const store = kt('filters/FilterStore.kt');
        const cat = kt('filters/FilterCatalog.kt');
        const fixes = /FilterList\("maglev-fixes"[^\n]*/.exec(cat)?.[0] ?? '';
        check('wiring: Maglev fixes is carried by the APK only: never downloaded, so no address that does not exist yet can fail it', /refresh = false/.test(fixes) && !/raw\.githubusercontent|GitHubSource/.test(fixes));
        check('wiring: a bundled list the phone has no copy of, or one only the APK carries, is taken from the APK and never fetched', /private fun fromApk\(list: FilterList, old: Meta\?\): Boolean = list\.bundled && \(!list\.refresh \|\| old == null\)/.test(store) && /if \(fromApk\(list, old\)\) \{[^}]*copyAsset\(c, id, target\)[\s\S]{0,600}?staged\[id\] = Staged\(m\)\s*continue\s*\}\s*try \{\s*val ready = pending/.test(store) && /!fromApk\(nextList, nextOld\)[\s\S]{0,950}?FilterFetch\.prefetch\([\s\S]{0,600}?FilterFetch\.fetch\(list/.test(store));
        check('wiring: taking a list from the APK never waits for the network rules and its row never says Downloading', /val ids = \(if \(held\) local \+ setAside else all\) - later/.test(store) && /val setAside = if \(kind == "download"\) \(all - local\)\.filter \{ kept\[it\] != null \}\.toSet\(\) else emptySet\(\)/.test(store) && /val later = if \(kind == "download" && !again\) \(all - local\)/.test(store) && /downloading = downloading \+ remote/.test(store));
        check('wiring: after an app update, a list only the APK carries is taken again when its copy in use differs', /apkShaLocked\(id\)\?\.let \{ it != m\.sha \}/.test(store));
      }
      check('wiring: a frame the blocker hid gets its own display back when its src changes to an allowed address', /data-maglev-hid/.test(kt('filters/CosmeticScripts.kt')) && /removeAttribute\('data-maglev-hid'\)/.test(kt('filters/CosmeticScripts.kt')));
      const view = kt('MaglevBrowserView.kt');
      check('wiring: WebView debugging and the blocked-request log are on in pull request builds only, never in com.maglev', (() => {
        const calls = view.match(/setWebContentsDebuggingEnabled\([^)]*\)/g) || [];
        const gate = /if \(context\.packageName == PR_PACKAGE\) \{\s*prBuild = true\s*WebView\.setWebContentsDebuggingEnabled\(true\)\s*\}/.test(view);
        const pkg = /private const val PR_PACKAGE = "com\.maglev\.pr"\n/.test(view);
        const log = /private fun logBlocked\(how: String, types: List<String>, url: String, source: String, ruleHost: String\?\) \{\s*if \(!prBuild\) return/.test(view) && /"\$how \$\{types\.joinToString\("\|"\)\} \$\{u\.host\}\$\{u\.path \?: ""\} src=\$\{Uri\.parse\(source\)\.host\}"/.test(view) && /Log\.i\(BLOCK_TAG, "\$line list=\$list"\)/.test(view);
        return calls.length === 1 && gate && pkg && log && !/prBuild = true/.test(view.replace(/if \(context\.packageName == PR_PACKAGE\) \{\s*prBuild = true/, ''));
      })());
      check('wiring: a redirect target is the page address a certificate error is matched against', /redirectInFlight = request\.isRedirect\n[\s\S]{0,300}mainRequestUrl = uri\.toString\(\)/.test(view) && /if \(url != null\) mainRequestUrl = url/.test(view));
      check('wiring: a certificate error counts only for the main-frame load, and secure follows the refused address', /failed\.substringBefore\('#'\) != mainRequestUrl\?\.substringBefore\('#'\)\) return/.test(view) && /sslRefusedUrl != url/.test(view) && !/sslFailed/.test(view));
      check('wiring: the refused notice follows the view\'s own flag, not every loading event', /e\.sslRefused\) d\.refused = 'ssl'/.test(read('app/browser.tsx')));
      check('wiring: the screen toggles through toggleFilterList, which records the decision', /toggleFilterList\(id, on\)/.test(read('app/settings/browser-blocklists.tsx')) && /withToggle\(/.test(idx));
      check('wiring: applied is recorded only for lists on the phone', /l\.on && l\.onPhone && autoThisRun\.has/.test(idx) && !/filterAutoApplied: r\./.test(idx));
    }
    check('wiring: the screen groups, collapses Regions and says where lists come from', /useUboLists/.test(read('app/settings/browser-blocklists.tsx')) && /regionsOpen/.test(read('app/settings/browser-blocklists.tsx')) && /downloadedNote/.test(read('app/settings/browser-blocklists.tsx')));
  }
  prefs.updateBrowserPrefs({ desktopMode: true });
  check('update persists in the cache', prefs.getBrowserPrefs().desktopMode === true);

  console.log('found tray');
  const mk = (id, kind, over = {}) => ({ id, url: `https://x.test/${id}`, kind, mime: null, ext: null, name: id, size: null, width: null, height: null, source: 'network', stream: null, pageUrl: 'https://x.test', pageTitle: 't', ...over });
  const items = [mk('a', 'video', { size: 100 }), mk('b', 'image'), mk('c', 'video', { size: 900 }), mk('d', 'video'), mk('e', 'document'), mk('f', 'video', { size: 900 })];
  const l = await import('../components/browser/foundList.ts');
  const listOf = (files, types = []) => l.listFiles({ items: files, tiny: [], filters: { ...l.NO_FILTERS, types: new Set(types) }, sort: 'largest', hideSmall: true, showSmall: false, ctx: { sizeOf: (i) => i.size, nameOf: (i) => i.name, inTransfers: () => false }, held: null });
  const rowsOf = (...types) => listOf(items, types).shown.map((i) => i.id).join();
  const every = listOf(items);
  check('counts', every.all === 6 && every.counts.get('video') === 4 && every.counts.get('image') === 1 && every.counts.get('audio') === undefined);
  check('types with no file have no chip', every.types.join() === 'video,image,document' && listOf([]).types.length === 0);
  check('video: the largest, then unknown size, then size desc, newest first in a tie', rowsOf('video') === 'f,d,c,a', rowsOf('video'));
  check('all: size desc for every kind with unknown videos after the largest video, other unknown sizes last, newest first in a tie', rowsOf() === 'f,d,c,a,e,b', rowsOf());
  check('filter keeps one kind', rowsOf('image') === 'b');
  {
    const h = (id, path, over = {}) => mk(id, 'video', { url: 'https://s.test' + path, stream: 'hls', pageUrl: 'https://p.test', ...over });
    const m = h('m', '/x36/x36.m3u8');
    const { foldStreams } = await import('../components/browser/foundStreams.ts');
    const rows = (items) => foldStreams(items).rows;
    const of = { partOf: 'm' };
    const hid = rows([m, h('v0', '/x36/url_0/a.m3u8', of), h('v1', '/x36/url_2/b.m3u8', of), h('v2', '/x36/c.m3u8', of), mk('mp4', 'video')]);
    check('variants of a master are hidden', hid.map((i) => i.id).join() === 'm,mp4');
    check('a lone stream is kept', rows([h('v0', '/x36/url_0/a.m3u8')]).length === 1);
    check('a different page or origin is kept', rows([m, h('o', '/x36/o.m3u8', { pageUrl: 'https://q.test' }), h('p', '/x36/p.m3u8', { url: 'https://other.test/x36/p.m3u8' })]).length === 3);
    check('a playlist in a sibling folder above is kept', rows([h('a', '/x/a/m.m3u8'), h('b', '/x/b.m3u8')]).length === 2);
    check('a playlist at the server root hides nothing', rows([h('r', '/master.m3u8'), h('s', '/films/b/master.m3u8')]).length === 2);
    check('browser wires the playlist fold (through visibleFound, which also hides dismissed rows)', /const mapped = foundAll\.map\(/.test(read('app/browser.tsx')) && /visibleFound\(mapped, dismissed\)/.test(read('app/browser.tsx')) && /dedupeByUrl\(foldStreams\(items\)\.rows\)/.test(read('components/browser/foundDismiss.ts')));
  }
  check('a chosen type with no files left keeps its chip, so it can be switched off', listOf(items, ['audio']).types.join() === 'video,audio,image,document' && listOf(items, ['audio']).shown.length === 0);
  const merged = f.mergeFound(items, [mk('a', 'video'), mk('z', 'audio')]);
  check('merge skips known ids', merged.length === 7 && merged[6].id === 'z');
  const many = f.mergeFound([], Array.from({ length: 520 }, (_, i) => mk('i' + i, 'image')));
  check('merge caps at 500, newest kept', many.length === 500 && many[499].id === 'i519' && many[0].id === 'i20');
  check('installers', ['apk', 'exe', 'msi', 'dmg', 'bat', 'cmd', 'scr'].every((e) => f.isInstaller({ ext: e, name: 'x' })) && f.isInstaller({ ext: null, name: 'Setup.EXE' }) && !f.isInstaller({ ext: 'zip', name: 'a.zip' }));
  check('stream tags', f.streamTag({ stream: 'hls' }) === 'HLS' && f.streamTag({ stream: 'dash' }) === 'DASH' && f.streamTag({ stream: null }) === null);

  console.log('stream choices');
  const sc = await import('../components/browser/streamChoice.ts');
  const V = (id, height, bandwidth, estBytes, audio = 'muxed') => ({ id, height, width: null, bandwidth, codecs: null, estBytes, audio });
  const vs = [V('a', 720, 2e6, 1.5e9), V('b', 1080, 4e6, 1.2 * 1024 ** 3), V('c', 480, 1e6, null)];
  const separate = V('x', 720, 300000, 375000, 'separate');
  const audioProbe = { kind: 'smooth', durationSec: 10, audioTracks: [{ id: 'en', bandwidth: 64000 }, { id: 'de', bandwidth: 128000 }] };
  check('selected separate audio counts towards admission without counting HLS twice',
    sc.selectionBytes(separate, audioProbe, null) === 455000 &&
    sc.selectionBytes(separate, { ...audioProbe, kind: 'dash' }, 'de') === 535000 &&
    sc.selectionBytes(separate, { ...audioProbe, kind: 'hls' }, 'de') === 375000);
  const plain = V('single', null, 0, null);
  check('a playlist with no height or bandwidth has no invented quality tier', sc.qualityLabel(plain, [plain]) === 'Stream');
  const other = { ...plain, id: 'another' };
  check('unknown alternatives are numbered rather than ranked', sc.qualityLabel(other, [plain, other]) === 'Stream 2');
  const { streamBitrate } = await import('../constants/format.ts');
  check('invalid heights are unknown for labels and selection', [0, -1, NaN, Infinity].every(height => {
    const bad = V('bad', height, 0, null);
    return sc.qualityName(bad, [bad]) === 'Stream' && sc.defaultVariant([bad, vs[1]]) === vs[1]
      && sc.pickStreamVariant([bad, vs[1]], '360') === vs[1] && sc.isAudioOnly({ ...bad, codecs: 'mp4a.40.2' });
  }));
  check('unreported stream rates are unknown', [0, -1, NaN, Infinity].every(n => streamBitrate?.(n) === 'Bitrate unknown'));
  check('small positive stream rates never round to zero', streamBitrate?.(32000) === '32 kbps' && streamBitrate?.(512000) === '0.5 Mbps');
  check('the stream sheet keeps Start in a pair with Cancel, under Copy link',
    browser.browserCopy.stream.copyLink === 'Copy link' && browser.browserCopy.stream.start === 'Start' && browser.browserCopy.stream.cancel === 'Cancel' &&
    /label=\{bc\.stream\.copyLink\}[\s\S]*<ButtonPair>[\s\S]*label=\{bc\.stream\.start\}[\s\S]*label=\{bc\.stream\.cancel\}[\s\S]*<\/ButtonPair>/.test(read('components/browser/StreamSheet.tsx')));
  check('the stream sheet formats the advertised bitrate', read('components/browser/StreamSheet.tsx').includes('streamBitrate(v.bandwidth)'));
  check('default is the tallest', sc.defaultVariant(vs).id === 'b' && sc.defaultVariant([]) === null);
  check('default without heights is the biggest bandwidth', sc.defaultVariant([V('x', null, 1e6, null), V('y', null, 3e6, null)]).id === 'y');
  check('label has height and size', sc.qualityLabel(vs[1], vs) === '1080p · ~1.2 GB');
  check('label omits unknown size', sc.qualityLabel(vs[2], vs) === '480p');
  const blind = [V('x', null, 1e6, null), V('y', null, 2e6, null), V('z', null, 3e6, null)];
  {
    const au = { id: 'v9', height: null, width: null, bandwidth: 128000, codecs: 'mp4a.40.2', estBytes: 1015808, audio: 'muxed' };
    const vid = { id: 'v1', height: 720, width: 1280, bandwidth: 2000000, codecs: 'avc1.4d401f,mp4a.40.2', estBytes: null, audio: 'muxed' };
    check('audio-only variant is labelled Audio only', sc.qualityName(au, [au, vid]) === 'Audio only' && /^Audio only · ~/.test(sc.qualityLabel(au, [au, vid])));
    check('blind variant with a video codec is still tiered', sc.qualityName({ ...vid, height: null }, [{ ...vid, height: null }]) === 'Medium quality');
    check('no codecs info is not called audio only', sc.isAudioOnly({ ...au, codecs: null }) === false);
    const b1 = { ...vid, id: 'b1', height: null, bandwidth: 1 }, b2 = { ...vid, id: 'b2', height: null, bandwidth: 2 };
    check('audio-only does not shift the quality tiers', sc.qualityName(b1, [b1, b2, au]) === 'Low quality' && sc.qualityName(b2, [b1, b2, au]) === 'High quality');
  }
  const { playlistKind } = await import('../components/browser/defaultName.ts');
  for (const url of ['https://cdn.test/film.ism/Manifest?token=x', '/video.ISML/manifest#start']) {
    check('Smooth Streaming keeps its own kind for ' + url, sc.streamKindOfLink(url) === 'smooth' && playlistKind(null, url) === 'smooth');
  }
  for (const url of ['https://a.ism/Manifest', '/watch?to=/a.ism/Manifest', '/film.ism', '/film.ism/Manifest/fragment', '/film.ism/Manifestation']) {
    check('ordinary links stay ordinary ' + url, sc.streamKindOfLink(url) === null);
  }
  check('Smooth Streaming MIME supports an opaque link', playlistKind('Application/Vnd.Ms-Sstr+Xml; charset=utf-8', '/file') === 'smooth');
  check('the Found tray identifies Smooth Streaming separately', f.streamTag({ stream: 'smooth' }) === 'Smooth');
  check('Smooth Streaming picker rejects stale audio IDs', sc.buildSelection('smooth', { audioTracks: [{ id: 'en' }] },
    { id: 'v', audio: 'separate' }, 'es') === null);
  check('stream links are told by path', sc.streamKindOfLink('https://a.test/x/v.m3u8?t=1') === 'hls' && sc.streamKindOfLink('https://a.test/v.MPD#x') === 'dash' && sc.streamKindOfLink('https://a.test/v.mp4') === null && sc.streamKindOfLink('https://a.test/m3u8/file.zip') === null);
  check('add download sends an IS_STREAM answer to the stream sheet', /'IS_STREAM'/.test(read('app/add-download.tsx')));
  check('a probe answer that lands after the save sheet closed is dropped', /const mine = \+\+token\.current;\s*if \(!url \|\| !target\) \{[^}]*setPhase\('probing'\);\s*return;\s*\}/.test(read('components/browser/FoundDownload.tsx')));
  check('a playlist handed from the save sheet keeps its referer and user agent', /openStreamFor\(t\.url, kind, \{[^}]*referer: t\.referer, noReferer: t\.noReferer, userAgent: t\.userAgent/.test(read('app/browser.tsx')) && /openStreamFor\(e\.url, streamKind, \{[^}]*referer: e\.referer, noReferer: e\.noReferer, userAgent: e\.userAgent/.test(read('app/browser.tsx')));
  check('add download probes streams and opens the stream sheet', /streamKindOfLink\(input\)/.test(read('app/add-download.tsx')) && /<StreamSheet item=\{streamItem\}/.test(read('app/add-download.tsx')));
  check('no height falls back to bandwidth tiers', sc.qualityName(blind[0], blind) === 'Low quality' && sc.qualityName(blind[1], blind) === 'Medium quality' && sc.qualityName(blind[2], blind) === 'High quality' && sc.qualityName(blind[0], [blind[0]]) === 'Medium quality');
  const tr = [{ id: 't1', lang: 'en', name: 'English', bandwidth: null }, { id: 't2', lang: 'fr', name: null, bandwidth: null }, { id: 't3', lang: null, name: null, bandwidth: null }];
  check('audio label shows a known codec without printing raw codec metadata',
    sc.audioLabel({ ...tr[0], codecs: 'mp4a.40.2' }, 0) === 'English · AAC' &&
    sc.audioLabel({ ...tr[0], codecs: 'unknown' }, 0) === 'English');
  check('audio label: name, lang, Track N', sc.audioLabel(tr[0], 0) === 'English' && sc.audioLabel(tr[1], 1) === 'fr' && sc.audioLabel(tr[2], 2) === 'Track 3');
  check('audio picker only for separate audio with 2+ tracks', sc.needsAudioPicker(V('s', 1, 1, 1, 'separate'), tr) && !sc.needsAudioPicker(V('m', 1, 1, 1, 'muxed'), tr) && !sc.needsAudioPicker(V('s', 1, 1, 1, 'separate'), [tr[0]]));
  check('default audio is first, a valid pick is kept', sc.defaultAudio(tr) === 't1' && sc.defaultAudio(tr, 't2') === 't2' && sc.defaultAudio(tr, 'gone') === 't1' && sc.defaultAudio([]) === null);
  check('an unavailable DASH audio choice cannot switch language silently',
    sc.buildSelection('dash', { audioTracks: tr }, V('s', 1, 1, 1, 'separate'), 'gone') === null);
  const sel = sc.buildSelection('hls', { audioTracks: tr }, V('s', 1, 1, 1, 'separate'), 't2');
  check('selection carries audio only when separate', sel.audioId === 't2' && sel.variantId === 's' && sel.kind === 'hls' && !('audioId' in sc.buildSelection('dash', { audioTracks: tr }, V('m', 1, 1, 1, 'muxed'), 't2')));
  {
    const shared = V('v2', 480, 1e6, null, 'separate');
    const low = { ...shared, audioTrackIds: ['t2', 't3'] };
    const high = { ...shared, id: 'v5', height: 1080, audioTrackIds: ['t1', 't2'] };
    const one = { ...shared, audioTrackIds: ['t3'] };
    const tracks = (v) => sc.audioTracksFor(v, tr);
    const select = (v, id) => sc.buildSelection('hls', { audioTracks: tr }, v, id);
    check('scoped audio shows only compatible choices', tracks(low).map(t => t.id).join() === 't2,t3' &&
      sc.needsAudioPicker(low, tr) && !sc.needsAudioPicker(one, tr));
    check('quality changes keep a shared choice or select the new first track',
      sc.defaultAudio(tracks(low)) === 't2' && sc.defaultAudio(tracks(high), 't2') === 't2' &&
      sc.defaultAudio(tracks(high), 't3') === 't1' && sc.defaultAudio(tracks(one), 't1') === 't3');
    check('scoped selection preserves original quality and track IDs',
      select(low)?.audioId === 't2' && select(high, 't2')?.variantId === 'v5' && select(high, 't2')?.audioId === 't2');
    check('scoped submission rejects stale or missing tracks without substituting audio',
      select(low, 't1') === null && select(low, 'gone') === null &&
      select({ ...low, audioTrackIds: [] }) === null && select({ ...low, audioTrackIds: ['gone'] }) === null);
    const combined = { ...low, audio: 'muxed' };
    const nextAudio = tracks(combined).find(t => t.id === 't2')?.id ?? null;
    check('switching to a muxed picture clears the separate pick before saving',
      nextAudio === null && select(combined, nextAudio)?.variantId === combined.id && select(combined, 't2') === null);
    const mixed = { ...one, mixedAudio: { defaultId: null } };
    const automatic = { ...low, mixedAudio: { defaultId: 't3' } };
    check('a mixed group needs a real press even for one external alternative',
      sc.needsAudioPicker(mixed, tr) && sc.displayedAudio(mixed, tracks(mixed)) === null &&
      select(mixed) === null && select(mixed, 't3')?.audioId === 't3' && select(mixed, 't2') === null);
    check('the declared default remains automatic until a press',
      sc.displayedAudio(automatic, tracks(automatic)) === 't3' && !('audioId' in select(automatic)) &&
      select(automatic, 't2')?.audioId === 't2');
    const muxed = { ...low, audio: 'muxed', audioTrackIds: [] };
    check('a scoped muxed quality clears separate audio and rejects a stale explicit ID',
      sc.defaultAudio(tracks(muxed), 't2') === null && !('audioId' in select(muxed)) && select(muxed, 't2') === null);
    check('ask waits for a quality and a saved cap selects the surviving original ID',
      sc.pickStreamVariant([high, low], 'ask') === null && sc.pickStreamVariant([high, low], '720')?.id === 'v2');
    check('legacy HLS and DASH retain shared audio', tracks(shared).length === 3 &&
      select(shared, 't1').audioId === 't1' && sc.buildSelection('dash', { audioTracks: tr }, shared, 't3').audioId === 't3');
  }
  // MP4 is not a choice: the engine rewraps a single MPEG-TS stream by itself, so the selection never asks for it.
  const combined = V('combined', 480, 640, 700000, 'muxed');
  check('the selection has no MP4 switch', !('remuxToMp4' in sc.buildSelection('hls', { audioTracks: [] }, combined)) && !('canSaveAsMp4' in sc));
  const sheetSrc = fs.readFileSync(path.join(root, 'components/browser/StreamSheet.tsx'), 'utf8');
  // Run the synchronous start of the real layout effect as a referer update or retry would.
  {
    const begin = sheetSrc.indexOf('    const mine = ++token.current;');
    const end = sheetSrc.indexOf('    // Try again after the page has gone', begin);
    const startProbe = new Function('state', `with (state) { ${sheetSrc.slice(begin, end)} }`);
    const noop = () => {};
    const ownerBlock = sheetSrc.slice(sheetSrc.indexOf('  const selected = item as'), sheetSrc.indexOf('  // Read when each request goes out.'));
    const ownerJs = require('typescript').transpileModule(ownerBlock + '\nreturn selectionOwner;', { compilerOptions: { target: require('typescript').ScriptTarget.ES2022 } }).outputText;
    const memoOwner = new Function('item', 'useMemo', 'useRef', ownerJs);
    let lastDeps, lastOwner;
    const documentRef = { current: undefined };
    const useMemo = (make, deps) => { if (!lastDeps || deps.some((v, i) => v !== lastDeps[i])) { lastDeps = deps; lastOwner = make(); } return lastOwner; };
    const owner = (item) => memoOwner(item, useMemo, () => documentRef);
    const state = { selectionOwner: null, token: { current: 0 }, editedRef: { current: false },
      nameOwner: { current: null }, setRelinking: noop, setPhase: noop, setProbe: noop, setMessage: noop,
      setVariantId: noop, setAudioId: noop, resetSave: { current: noop }, accepted: { current: null },
      item: { id: 'one', url: 'https://cdn.test/a', pageUrl: 'https://page.test/' },
      pageTitle: 'Page', pageUrl: 'https://page.test/', preferredStreamName: () => 'Default',
      sanitizeFileName: (x) => x, value: '', setName: (x) => { state.value = x; } };
    state.selectionOwner = owner(state.item);
    startProbe(state);
    state.value = 'My name';
    state.editedRef.current = true;
    startProbe(state);
    check('restarting a stream probe preserves a user rename', state.value === 'My name' && state.editedRef.current);
    state.item = { ...state.item, id: 'two', url: 'https://cdn.test/b' };
    state.selectionOwner = owner(state.item);
    startProbe(state);
    check('a different stream gets its own default name', state.value === 'Default' && !state.editedRef.current);
    state.value = 'Kept title';
    state.editedRef.current = true;
    state.item = { ...state.item, playerTitle: 'Updated player title' };
    state.selectionOwner = owner(state.item);
    startProbe(state);
    check('a title update keeps the same selection and user rename', state.value === 'Kept title' && state.editedRef.current);
    const beforeRetire = owner({ ...state.item, selectedDocument: 'live-document' });
    check('retiring document evidence alone does not start another probe', owner({ ...state.item, selectedDocument: undefined }) === beforeRetire);
    state.selectionOwner = owner(state.item);
    startProbe(state);
    state.value = 'First occurrence';
    state.editedRef.current = true;
    state.item = { ...state.item, selectionOccurrence: {} };
    state.selectionOwner = owner(state.item);
    startProbe(state);
    check('a same-address explicit selection gets its own picker name', state.value === 'Default' && !state.editedRef.current);
    for (const [label, change] of [['document', { selectedDocument: 'new-document' }], ['session', { session: 'new-session' }]]) {
      state.value = 'Old ' + label;
      state.editedRef.current = true;
      state.item = { ...state.item, ...change };
      state.selectionOwner = owner(state.item);
      startProbe(state);
      check('a same-address selection in a different ' + label + ' clears the old rename', state.value === 'Default' && !state.editedRef.current);
    }
    check('a same-address selection from another page restarts with its own name',
      /\[url, referer, tries, item\?\.id, item\?\.pageUrl,/.test(sheetSrc));
  }
  check('typed stream preflight can open the picker without enabling fallback on automatic downloads',
    /probeStream\(input, \{ listStreamQualities: true,/.test(read('app/add-download.tsx')) &&
    !read('utils/videoSiteStream.ts').includes('listStreamQualities') &&
    !read('components/browser/useFoundSize.ts').includes('listStreamQualities'));
  check('only the interactive probe opts into quality listing',
    /probeStream\(link, \{ \.\.\.options, mediaDiagnostics, listStreamQualities: true \}\)/.test(sheetSrc) &&
    sheetSrc.split('listStreamQualities').length === 2);
  check('the sheet filters audio on initial pick, quality change and display',
    /setVariantId\(initial\?\.id \?\? null\);\s+setAudioId\(null\)/.test(sheetSrc) &&
    /const nextAudio = audioTracksFor\(v, probe\.audioTracks\)\.find/.test(sheetSrc) && /setAudioId\(nextAudio\)/.test(sheetSrc) &&
    /displayedAudio\(variant, tracks, audioId\)/.test(sheetSrc) && /setAudioId\(t\.id\)/.test(sheetSrc) &&
    /audioTracksFor\(variant, probe\.audioTracks\)/.test(sheetSrc) && /\{tracks\.map\(/.test(sheetSrc));
  check('start and queue both require a valid selection', /if \(!selection\) return;/.test(sheetSrc) &&
    /stream: selection,/.test(sheetSrc) &&
    /<Button\s+label=\{queueCopy\.addToQueue\}[^>]*disabled=\{[^}]*!selection/.test(sheetSrc) &&
    /<MorphButton\s+label=\{bc\.stream\.start\}[^>]*disabled=\{[^}]*!selection/.test(sheetSrc));
  check('captions select the exact subtitle id without audio and stay out of relinks',
    sheetSrc.includes('!waiting && !!probe.subtitleTracks?.length') &&
    sheetSrc.includes('{ kind: probe.kind, variantId: caption.id }') &&
    /setVariantId\(t.id\);\s*setAudioId\(null\)/.test(sheetSrc));
  check('the quality sheet shows no MP4 switch', !/Toggle/.test(sheetSrc) && !/saveAsMp4/i.test(sheetSrc));
  check('the quality sheet adds once, even on a double tap', /if \(phase !== 'ready' \|\| !probe \|\| \(!variant && !caption\)\) return;/.test(sheetSrc));
  check('Start and Add to queue stop reading cookies when the sheet closes',
    /const selectionChanged = \(\) => actionToken !== token\.current;/.test(sheetSrc) &&
    /await streamHeaders\(target, selectionChanged\);\s*if \(!headers \|\| selectionChanged\(\)\)/.test(sheetSrc));
  check('quality, audio and caption choices lock while the selection is submitted',
    (sheetSrc.match(/<RadioCard\s+[^>]*?disabled=\{adding \|\| relinking \|\| opening\}/g) ?? []).length === 3 &&
    /<PressableScale\s+[^>]*?disabled=\{disabled\}/.test(read('components/ui/RadioCard.tsx')));
  check('closing the sheet retires its requests before the parent renders',
    /const closeSheet = \(\) => \{\s*pendingPreview\.current\?\.\(\);\s*token\.current\+\+;\s*onClose\(\);/.test(sheetSrc) &&
    /<FloatingSheet[^>]+onClose=\{closeSheet\}/.test(sheetSrc));
  check('a replacement retires the previous probe at commit time',
    /useLayoutEffect\(\(\) => \{\s*if \(!url \|\| !item\)/.test(sheetSrc));
  check('unmounting invalidates pending stream work without waiting for a null item',
    /return \(\) => \{\s*token\.current\+\+;\s*\};/.test(sheetSrc.slice(sheetSrc.indexOf('await probeStreamWithAgents'), sheetSrc.indexOf('}, [url, referer, tries'))));

  console.log('wiring');
  const exists = (p) => fs.existsSync(path.join(root, p));
  check('screens exist', exists('app/browser.tsx') && exists('app/settings/browser.tsx') && exists('components/browser/FoundTray.tsx'));
  if (exists('app/browser.tsx')) {
    const b = read('app/browser.tsx');
    check('browser never feeds onPage.url back into the url prop', !/setUrl\(\s*e\.url|setUrl\(\s*page\.url|url=\{page\.url/.test(b));
    check('browser handles back while the page can go back', /canGoBack/.test(b) && /goBack\(\)/.test(b) && /BackHandler/.test(b));
    check('downloads send the page user agent', /User-Agent/.test(read('components/browser/FoundDownload.tsx')));
    check('streams do not say "later"', !/later version/i.test(b + read('components/browser/FoundTray.tsx') + read('constants/copy.ts')));
  }
  {
    const sheet = read('components/browser/StreamSheet.tsx');
    const footer = sheet.slice(sheet.indexOf('<View style={styles.footer}>'));
    check('playable live streams put Play live after Copy link with secondary Close',
      /live && previewUrl \? \(\s*<ButtonPair>\s*<Button label=\{streamSheet\.playLive\}[^>]*loading=\{opening\}/.test(footer) &&
      footer.indexOf('label={bc.stream.copyLink}') >= 0 &&
      footer.indexOf('streamSheet.playLive') > footer.indexOf('label={bc.stream.copyLink}') &&
      /<Button label=\{bc\.stream\.close\} variant="secondary"/.test(footer));
    const preview = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/preview/StreamPreviewActivity.kt');
    const show = preview.slice(preview.indexOf('private fun showError()'), preview.indexOf('private fun releasePlayer()'));
    const stop = preview.slice(preview.indexOf('override fun onStop()'), preview.indexOf('super.onStop()'));
    check('stream errors have a single dialog released before activity stop',
      /errorDialog != null/.test(show) && /errorDialog = AlertDialog/.test(show) &&
      /errorDialog\?\.dismiss\(\)/.test(stop) && /errorDialog = null/.test(stop));
  }
  check('stream sheet probes and starts with the stream selection', /probeStream/.test(read('components/browser/StreamSheet.tsx')) && /stream:/.test(read('components/browser/StreamSheet.tsx')) && /StreamSheet/.test(read('app/browser.tsx')));
  check('native intent routes maglev://browser', /browserIntentRoute/.test(read('app/+native-intent.tsx')));
  {
    const b = read('app/browser.tsx');
    const k = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/MaglevBrowserView.kt');
    check('a download hand-off ends loading in the screen', /onDownloadRequest: \(id, e\)[\s\S]{0,400}loading: false/.test(b));
    check('Stop always clears loading in the screen', /view\(\)\?\.stop\(\);\s*patch\(activeId, \(d\) => void \(d\.page = d\.page \? \{ \.\.\.d\.page, loading: false \}/.test(b));
    const stop = /^ {4}fun stop\(\) \{([\s\S]*?)^ {4}\}/m.exec(k)?.[1] ?? '';
    check('native download hand-off and stop emit loading false',
      /private fun onDownload[\s\S]{0,900}loading = false[\s\S]{0,40}emitPage/.test(k) &&
      /loading = false[\s\S]*?emitPage\(\)/.test(stop));
    check('Stop cancels pending loads and forgets the redirect source',
      /startToken\+\+[\s\S]*?navigationUrl = null[\s\S]*?webView\.stopLoading\(\)/.test(stop));
  }
  check('perf measure prints null percentiles when no frames', /f\+0 == 0[\s\S]{0,120}\\"p50\\":null[\s\S]{0,200}no frames \(list empty\?\)/.test(read('scripts/perf/measure.sh')));
  // 0.15: the Browser button is a compact labelled button (globe + the word) that hides when the Browser tab is on.
  const { discoveryCopy } = await import('../constants/discoveryCopy.ts');
  check('search tab has a labelled Browser button', discoveryCopy.search.browser === 'Browser' &&
    discoveryCopy.search.openBrowser === 'Open the browser' &&
    /onPress=\{\(\) => openBrowser\(router\)\}[\s\S]*?accessibilityLabel=\{discoveryCopy\.search\.openBrowser\}[\s\S]*?<Text[^>]*>\{discoveryCopy\.search\.browser\}<\/Text>/.test(read('app/(tabs)/search.tsx')));
  check('settings list has Browser row', /route: 'browser'/.test(read('app/(tabs)/settings.tsx')));
  check('add-download offers Open in browser', add.addCopy.openBrowser === 'Open in browser' &&
    /label: addCopy\.openBrowser, onPress: \(\) => openBrowser\(router, \{ url: urlRef\.current \}, 'replace'\)/.test(read('app/add-download.tsx')));

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll browser UI checks passed.');
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
