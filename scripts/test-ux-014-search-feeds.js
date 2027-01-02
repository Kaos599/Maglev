#!/usr/bin/env node
// 0.14 UX: Search rows and preview, Feeds focus refresh and "new" markers, plain settings wording.
// Static checks on the sources plus pure helpers. Needs Node 22.18+ (runs TypeScript directly).

process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

// --- Search: row, badge, preview -----------------------------------------------------------
const { discoveryCopy } = require('../constants/discoveryCopy.ts');
const { settingsBCopy } = require('../constants/settingsBCopy.ts');
const { SETTINGS_INDEX } = require('../utils/settingsIndex.ts');
const row = read('components/search/ResultRow.tsx');
const search = read('app/(tabs)/search.tsx');
check('sharing helper exists', exists('components/search/sharing.ts'));
if (exists('components/search/sharing.ts')) {
  const s = require('../components/search/sharing.ts');
  check('0 seeders reads "0 seeders"', s.sharingBadge(0) === '0 seeders');
  check('1 seeder reads "Low seeders: 1"', s.sharingBadge(1) === 'Low seeders: 1');
  check('the hint says the limit is the torrent\'s, not the app\'s', /people sharing them/.test(s.sharingHint(0)) && /people sharing them/.test(s.sharingHint(1)) && s.sharingHint(5) === null);
  check('1 seeder is flagged low', typeof s.sharingBadge(1) === 'string' && s.isLowShare(1));
  check('12 seeders has no badge', s.sharingBadge(12) === null && !s.isLowShare(12));
  check('unknown counts are not flagged', s.sharingBadge(undefined) === null && !s.isLowShare(undefined));
  check('plain words: "12 sharing"', s.sharingWords(12, 3) === '12 sharing, 3 downloading');
  check('plain words, none', s.sharingWords(0, 0) === '0 sharing, 0 downloading');
  check('plain words, unknown', /unknown/i.test(s.sharingWords(undefined, undefined)));
  check('hide-no-one filter drops 0 only', s.passesResultFilter({ seeders: 0 }, { hideDead: true, minBytes: 0 }) === false && s.passesResultFilter({ seeders: 5 }, { hideDead: true, minBytes: 0 }) === true);
  check('hide-no-one keeps unknown counts', s.passesResultFilter({ seeders: undefined }, { hideDead: true, minBytes: 0 }) === true);
  check('min size filter', s.passesResultFilter({ seeders: 5, sizeBytes: 10 }, { hideDead: false, minBytes: 100 }) === false);
  check('max size filter drops big files, keeps unknown sizes', s.passesResultFilter({ seeders: 5, sizeBytes: 200 }, { hideDead: false, minBytes: 0, maxBytes: 100 }) === false && s.passesResultFilter({ seeders: 5 }, { hideDead: false, minBytes: 0, maxBytes: 100 }) === true);
}
check('row shows the zero-seeder badge', /sharingBadge/.test(row));
check('row identifies low sharing without dimming the text', /sharingBadge\(seeders\)/.test(row) && !/styles\.dim/.test(row));
check('whole row opens the preview (onOpen)', /onOpen/.test(row) && /Pressable/.test(row));
check('row keeps the quick add', discoveryCopy.search.addResult({ name: 'Example' }) === 'Add Example' &&
  /accessibilityLabel=\{discoveryCopy\.search\.addResult\(\{ name \}\)\} onPress=\{onAdd\}/.test(row));
check('row label says sharing, not seeds', !/seeds/.test(row.replace(/\/\*[\s\S]*?\*\//g, '')));
check('preview sheet exists', exists('components/search/ResultPreviewSheet.tsx'));
if (exists('components/search/ResultPreviewSheet.tsx')) {
  const p = read('components/search/ResultPreviewSheet.tsx');
  check('preview has Add and Open page', discoveryCopy.search.add === 'Add' && discoveryCopy.search.openPage === 'Open page' &&
    /label=\{shown\?\.added \? discoveryCopy\.search\.alreadyAdded : discoveryCopy\.search\.add\}[^>]+onPress=\{onAdd\}/.test(p) &&
    /label=\{discoveryCopy\.search\.openPage\}[^>]+onPress=\{onOpenInBrowser\}/.test(p));
}
check('search wires the preview', /ResultPreviewSheet/.test(search));
check('search opens Add torrent for every torrent', /pathname: '\/add-torrent'/.test(search) && !/startTorrent|useAddedTray|MobileDataSheet|oneTapAddNote/.test(search));
const sortSheet = read('components/search/SortFilterSheet.tsx');
check('sort labels have no "seeders"', !/Most seeders|Seeders'/.test(search + sortSheet) && discoveryCopy.search.sortOptions.seeders.label === 'Most shared' &&
  /seeders: discoveryCopy\.search\.sortOptions\.seeders\.label/.test(sortSheet) &&
  Object.values(discoveryCopy.search.sortOptions).every(({ label }) => !/seeders/i.test(label)));
check('header filter is labelled Sources', discoveryCopy.search.sourcesLabel({ count: 2 }) === 'Sources, 2 on' &&
  /accessibilityLabel=\{needsCheckOn\s*\? discoveryCopy\.search\.sourcesWithChecksLabel\(/.test(search) && /: discoveryCopy\.search\.sourcesLabel\(/.test(search));
check('sort sheet has a result filter', discoveryCopy.search.hideUnshared === 'Hide torrents no one is sharing' &&
  /title=\{discoveryCopy\.search\.hideUnshared\}/.test(sortSheet) && /SortFilterSheet/.test(search));
check('mobile data sheet exists (Feeds uses it)', exists('components/search/MobileDataSheet.tsx'));

// --- Feeds ---------------------------------------------------------------------------------
const feeds = read('app/(tabs)/feeds.tsx');
check('feeds refreshes on focus (throttled)', /useFocusEffect/.test(feeds) && /REFRESH_MIN_MS/.test(feeds) && /2 \* 60/.test(feeds));
check('feeds has no Alert.alert', !/Alert\.alert/.test(feeds) && !/\bAlert\b/.test(feeds));
check('remove feed asks in a sheet', discoveryCopy.feeds.removeTitle({ name: 'Example' }) === 'Remove Example?' &&
  /<Sheet visible=\{!!removing\}[^\n]*title=\{removing \? discoveryCopy\.feeds\.removeTitle\(/.test(feeds));
check('leaving the tab no longer marks everything seen', !/Leaving the tab marks everything shown as seen/.test(feeds));
check('Mark all seen exists', discoveryCopy.feeds.markAllSeen === 'Mark all seen' && /label=\{discoveryCopy\.feeds\.markAllSeen\}/.test(feeds));
check('opening an item marks it seen', /markSeen/.test(feeds));
check('feeds uses oneTapAddNote', /oneTapAddNote/.test(feeds) && /MobileDataSheet/.test(feeds));

// --- Wording -------------------------------------------------------------------------------
const screen = read('components/ui/Screen.tsx');
check('Screen title is not upper-cased', !/textTransform/.test(screen) && !/toUpperCase/.test(screen));
const settingsDir = path.join(root, 'app/settings');
const caps = [];
for (const f of fs.readdirSync(settingsDir)) {
  const src = fs.readFileSync(path.join(settingsDir, f), 'utf8');
  for (const m of src.matchAll(/SettingsPage title="([^"]+)"/g)) if (m[1] === m[1].toUpperCase() && /[A-Z]{2}/.test(m[1])) caps.push(`${f}: ${m[1]}`);
}
for (const title of new Set(SETTINGS_INDEX.map(({ pageTitle }) => pageTitle))) {
  if (title === title.toUpperCase() && /[A-Z]{2}/.test(title)) caps.push(title);
}
check('settings page titles are sentence case', caps.length === 0, caps.join('; '));
const queue = read('components/settings/QueueSection.tsx');
check('queue: no "Active seeds" / "Seed ratio limit"', !/Active seeds|Seed ratio limit/.test(queue) && settingsBCopy.queue.activeUploads === 'Sharing at once' &&
  settingsBCopy.queue.shareRatio === 'Share until I have uploaded this many times the size' &&
  /label=\{settingsBCopy\.queue\.activeUploads\}/.test(queue) && /label=\{settingsBCopy\.queue\.shareRatio\}/.test(queue));
const copy = read('constants/copy.ts');
check('copy: empty transfers title', /none: \{ title: 'No downloads yet'/.test(copy));
check('copy: Wi-Fi wait title', /waitingForNetwork: \{ title: 'Waiting for Wi-Fi' \}/.test(copy));

// --- One toast: Search and Feeds raise the app's notice instead of a banner of their own that pushes the page down.
check('no second toast component', !exists('components/search/Notice.tsx'));
for (const [name, src] of [['Search', search], ['Feeds', feeds]]) {
  check(`${name} raises showNotice`, /showNotice\(/.test(src) && !/useNotice|NoticeBanner/.test(src));
}
check('Feeds says an add with the app notice and View', discoveryCopy.feeds.view === 'View' &&
  /showNotice\(\{ message: [^\n]*say\(notices\.browser\)\.addedToTransfers[^\n]*actionLabel: say\(discoveryCopy\.feeds\)\.view/.test(feeds));
{
  const { addErrorNotice, addErrorSnackbar } = require('../utils/addErrorNotice.ts');
  const say = (e, start) => addErrorSnackbar(addErrorNotice(e, start).notice);
  const [stopped, ms] = say({ code: 'NOT_INITIALIZED', message: "The download engine isn't running yet." }, () => {});
  check('a stopped downloader keeps its reason, its button and 12 s', stopped.message === "The downloader stopped. It couldn't be started again." && stopped.actionLabel === 'Start the downloader' && stopped.error === true && ms === 12000, JSON.stringify([stopped, ms]));
  check('a duplicate is a sentence, not an error', say({ code: 'DUPLICATE' })[0].message === 'Already in Transfers.' && !say({ code: 'DUPLICATE' })[0].error);
  check('every add notice ends its sentences', ['DUPLICATE', 'INVALID_SOURCE', 'INTERNAL'].every((code) => /[.!?]$/.test(say({ code })[0].message)));
}

// --- The app's one notice, run for real: what Feeds raises, what replaces it and what waits.
function noticeApp() {
  const { transpileModule, ScriptTarget } = require('typescript');
  const js = (src) => transpileModule(src, { compilerOptions: { target: ScriptTarget.ES2022 } }).outputText;
  const ctx = read('context/EngineContext.tsx');
  const cut = (src, from, to) => src.slice(src.indexOf(from), src.indexOf(to));
  const helpers = cut(ctx, '/** A notice with an action shows', 'type TapKind').replace(/^export /gm, '');
  // The effect reads the notice from state: here it asks for it.
  const body = cut(ctx, '  const dismissNotice = useCallback(', '  /** Every change to the pending map')
    .replace('if (notice ||', 'if (current() ||').replace('[notice, putNotice]', '[]');
  const { VIEW_NOTICE_MS, viewNoticeMs } = require('../utils/viewNotice.ts');
  const { saidLater } = require('../utils/accessRules.ts');
  const make = new Function('setTimeout', 'clearTimeout', 'setNotice', 'useEffect', 'current', 'viewNoticeMs', 'VIEW_NOTICE_MS', 'saidLater',
    js(`const ERROR_NOTICE_MS = 4000; const useCallback = (f) => f;
      const ref = (current) => ({ current });
      const pendingRemoval = ref(null);
      const noticeSeq = ref(0), noticeId = ref(null), noticeTimer = ref(null), noticeHold = ref(null), noticeQueue = ref([]), noticeShown = ref(null), noticeAction = ref(null), briefTimeout = ref(VIEW_NOTICE_MS), screenReader = ref(false);
      ${helpers}
      ${body}`) + '\nreturn { showNotice, dismissNotice, pendingRemoval };');
  let notice = null;
  let effect;
  const set = (v) => {
    const next = typeof v === 'function' ? v(notice) : v;
    if (next === notice) return;
    notice = next;
    queueMicrotask(effect);
  };
  const api = make(() => 0, () => {}, set, (f) => { effect = f; }, () => notice, viewNoticeMs, VIEW_NOTICE_MS, saidLater);
  const flush = () => new Promise((r) => setImmediate(r));

  // Feeds' own add, with the downloader stopped until `app.up`.
  const { addErrorNotice, addErrorSnackbar } = require('../utils/addErrorNotice.ts');
  const { notices } = require('../constants/copy.ts');
  const app = { ...api, flush, up: false, restarts: 0, startsOk: true, get notice() { return notice; }, remove: () => api.dismissNotice(notice?.id) };
  const deps = {
    useCallback: (f) => f, peersFirst: true, oneTapAddNote: () => null, onMeteredNetwork: false, settings: { network: { wifiOnly: false } },
    setMobileAsk() {}, setBusyId() {}, setSessionAdded() {}, markSeen() {}, router: { push() {} }, notices, discoveryCopy, addErrorNotice, addErrorSnackbar,
    showNotice: api.showNotice, dismissNotice: api.dismissNotice,
    startTorrent: async () => { if (!app.up) throw Object.assign(new Error('boom'), { code: 'NOT_INITIALIZED' }); },
    restartEngine: async () => { app.restarts++; app.up = app.startsOk; return app.startsOk; },
  };
  const add = new Function(...Object.keys(deps), js(cut(read('app/(tabs)/feeds.tsx'), '  const handleAdd = useCallback(', '  const renderItem')) + '\nreturn handleAdd;')(...Object.values(deps));
  app.add = async (id = 'a') => { await add({ id, feedId: 'f', source: 'magnet:' }); await flush(); };
  return app;
}

async function notices() {
  const added = (a) => /Added to Transfers/.test(a.notice?.message ?? '');
  const stopped = (a) => a.notice?.actionLabel === 'Start the downloader';
  let a = noticeApp();
  await a.add();
  check('a stopped downloader offers Start', stopped(a), a.notice?.message);
  const start = a.notice.onAction;
  start();
  start();
  check('the tap takes the notice down', !stopped(a), a.notice?.message);
  await a.flush();
  await a.flush();
  check('a second tap does not restart again', a.restarts === 1, String(a.restarts));
  check('the add that follows is said at once', added(a), a.notice?.message);

  a = noticeApp();
  a.startsOk = false;
  await a.add();
  a.notice.onAction();
  await a.flush();
  check('a failed start says so again, with its button', stopped(a), a.notice?.message);
  a.notice.onAction();
  await a.flush();
  check('and the button works again', a.restarts === 2, String(a.restarts));

  a = noticeApp();
  await a.add();
  a.up = true;
  await a.add('b');
  check('an add that works replaces the stopped notice', added(a), a.notice?.message);

  // A removal's Undo has no time limit of its own; a batch's ends at `expiresAt`.
  for (const [name, expiresAt, ms] of [['removal', undefined, null], ['batch', Date.now() + 8000, 8000]]) {
    a = noticeApp();
    a.up = true;
    a.showNotice({ message: 'Removed X.', actionLabel: 'Undo', onAction() {}, expiresAt }, ms);
    await a.add();
    check(`an add leaves a ${name} Undo up`, a.notice?.actionLabel === 'Undo', a.notice?.message);
    a.showNotice({ message: 'Following Y.', actionLabel: 'Open Feeds', onAction() {} });
    await a.flush();
    check(`so does any plain confirmation (${name})`, a.notice?.actionLabel === 'Undo', a.notice?.message);
    a.remove();
    await a.flush();
    check(`the add is said once the ${name} Undo ends`, added(a), a.notice?.message);
  }
  a = noticeApp();
  a.showNotice({ message: 'Removed X.', actionLabel: 'Undo', onAction() {} }, null);
  a.showNotice({ message: "Couldn't pause.", error: true });
  await a.flush();
  check('an error still shows at once', a.notice?.message === "Couldn't pause.", a.notice?.message);
  a = noticeApp();
  a.showNotice({ message: 'Removed X.', actionLabel: 'Undo', onAction() {} }, null);
  a.pendingRemoval.current = { noticeId: a.notice.id };
  a.showNotice({ message: "Couldn't remove the job.", error: true });
  await a.flush();
  check('an error waits while removal Undo is actionable', a.notice?.actionLabel === 'Undo', a.notice?.message);
  a.pendingRemoval.current = null;
  a.remove();
  await a.flush();
  check('the pending error appears when removal Undo ends', a.notice?.message === "Couldn't remove the job.", a.notice?.message);

}

notices().then(() => {
console.log(failed ? `\nux-014 search/feeds: ${failed} failed` : '\nux-014 search/feeds: all passed');
process.exit(failed ? 1 : 0);
});
