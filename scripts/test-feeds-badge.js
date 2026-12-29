#!/usr/bin/env node
// Feeds tab badge: the shared "new items" store, the initial count from stored data, and the tab wiring.
// Needs Node 22.18+ (runs the TypeScript source directly via type stripping).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
}
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const store = require(path.join(root, 'utils/feedsBadge.ts'));

// Store: set / get / subscribe
check('starts at 0', store.getFeedsNewCount() === 0);
let calls = 0;
const off = store.subscribeFeedsNewCount(() => calls++);
store.setFeedsNewCount(3);
check('set then get', store.getFeedsNewCount() === 3);
check('subscriber notified once', calls === 1);
store.setFeedsNewCount(3);
check('same value does not notify', calls === 1);
store.setFeedsNewCount(-4);
check('negative clamps to 0', store.getFeedsNewCount() === 0);
store.setFeedsNewCount(2.7);
check('fraction floors', store.getFeedsNewCount() === 2);
off();
store.setFeedsNewCount(9);
check('unsubscribe stops notifications', calls === 3);

// Initial count from stored feeds + ids + seen
const feeds = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
const ids = { a: ['1', '2', '3'], b: ['x', 'y'], gone: ['q'] };
const seen = { a: ['1', '2'], b: ['x', 'y'] };
check('initial count: unseen ids of known feeds only', store.countNewFromStored(feeds, ids, seen) === 1);
check('initial count: no feeds is 0', store.countNewFromStored([], ids, seen) === 0);
check('initial count: nothing stored is 0', store.countNewFromStored(feeds, {}, {}) === 0);
check('initial count: unseen feed with no seen list counts all', store.countNewFromStored([{ id: 'a' }], ids, {}) === 3);

// Label helper
check('label 0 hidden', store.badgeLabel(0) === null);
check('label 7', store.badgeLabel(7) === '7');
check('label 99', store.badgeLabel(99) === '99');
check('label 100 is 99+', store.badgeLabel(100) === '99+');

// Static wiring
const layout = read('app/(tabs)/_layout.tsx');
check('TabButton has badge prop', /badge\?: number/.test(layout));
const { tabSpokenName } = require(path.join(root, 'components/tabs/tabPrefs.ts'));
check('badge count reaches the spoken label', layout.includes("tabSpokenName(title, rest['aria-label'], badgeText ? badge : undefined, dot)"));
for (const count of [0, 1, 17, 100]) {
  const label = tabSpokenName('Feeds', undefined, store.badgeLabel(count) ? count : undefined);
  check('a11y label includes the exact new count for ' + count, label === (count ? 'Feeds, ' + count + ' new' : 'Feeds'));
}
check('layout passes useFeedsNewCount to feeds', /useFeedsNewCount\(\)/.test(layout) && /tab\('feeds'[^\n]*feedsNew/.test(layout));
check('feeds screen publishes the count', /setFeedsNewCount\(/.test(read('app/(tabs)/feeds.tsx')));
check('feeds.ts re-exports the store', /feedsBadge/.test(read('utils/feeds.ts')));

// Several feeds load at once, and two can answer before the screen renders again: each keeps its own first "seen" list.
async function firstLoads() {
  const ts = require('typescript');
  const src = read('app/(tabs)/feeds.tsx');
  const part = src.slice(src.indexOf('const seenRef = useRef(seen);'), src.indexOf('const refreshAll = useCallback('));
  const js = ts.transpileModule(`${part}\nreturn loadOne;`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  let saved = {};
  let inFeeds = {};
  let known = true;
  const env = {
    seen: { old: ['o1'] }, states: {}, useRef: (v) => ({ current: v }), useCallback: (f) => f, setStates: () => {}, setSeen: () => {},
    saveSeen: (s) => { saved = s; known &&= Object.keys(s).every((k) => k === 'old' || inFeeds[k]); },
    loadFeedItemIds: () => inFeeds, saveFeedItemIds: (s) => { inFeeds = s; }, fetchFeed: async (url) => ({ items: [{ id: `${url}-1` }] }),
  };
  const loadOne = new Function(...Object.keys(env), js)(...Object.values(env));
  await Promise.all([loadOne({ id: 'a', url: 'a' }), loadOne({ id: 'b', url: 'b' })]);
  check('two new feeds that load together both start with nothing new', JSON.stringify(saved) === JSON.stringify({ old: ['o1'], a: ['a-1'], b: ['b-1'] }), JSON.stringify(saved));
  check('a feed\'s item ids are stored before its seen list, which keeps every id still in the feed', known, JSON.stringify(inFeeds));
}

firstLoads().catch((e) => check('first loads ran', false, String(e))).finally(() => {
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
});
