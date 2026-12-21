#!/usr/bin/env node
// The navigation state, against the same rules as specs/expo-port/Navigation.tla and the Kotlin
// NavigationState. Run: node scripts/test-navigation-state.js
const fs = require('fs');
const path = require('path');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

(async () => {
  const nav = await import(path.join(__dirname, '..', 'modules/maglev-engine/src/platform/navigationState.ts'));
  const { resolveHref } = await import(path.join(__dirname, '..', 'modules/maglev-engine/src/platform/nav.ts'));
  const rules = { mainOnly: new Set(['/', '/settings']), onboardingOnly: new Set(['/onboarding']) };
  const tabs = new Set(['/', '/search', '/settings']);
  const start = nav.initNavigation();
  const dests = (s) => s.stack.map((e) => e.destination);
  const stackOf = (...destinations) => ({ ...start, stack: destinations.map((destination) => ({ destination, params: {} })) });

  check('starts with one screen', start.stack.length === 1 && nav.top(start).destination === '/' && start.tab === '/');
  check('push opens on top', dests(nav.push(start, rules, '/settings')).join() === '/,/settings');
  check('guard refuses onboarding in main mode', nav.push(start, rules, '/onboarding') === null);
  const onboarding = nav.setMode(start, 'onboarding');
  check('guard refuses main screen while onboarding', nav.push(onboarding, rules, '/settings') === null);
  check('onboarding may show onboarding', nav.push(onboarding, rules, '/onboarding') !== null);
  check('back at root is null', nav.back(start) === null);
  const two = nav.push(start, rules, '/settings');
  check('back removes only the top', dests(nav.back(two)).join() === '/');
  check('replace keeps the depth', dests(nav.replace(two, rules, '/')).join() === '/,/');
  const idA = nav.push(start, rules, '/download/[id]', { id: 'a' });
  const idAReplaced = nav.replace(idA, rules, '/download/[id]', { id: 'a' });
  check(
    'a replace is a new screen even on the same pathname',
    nav.pathname(idAReplaced) === nav.pathname(idA) && idAReplaced.stack[1].key !== idA.stack[1].key,
  );
  check(
    'a key is never reused after back',
    nav.push(nav.back(idA), rules, '/download/[id]', { id: 'a' }).stack[1].key !== idA.stack[1].key,
  );
  check(
    'live entries never share a key',
    new Set(idAReplaced.stack.map((entry) => entry.key)).size === idAReplaced.stack.length,
  );
  const three = nav.push(two, rules, '/');
  check('dismissTo pops back to an existing screen', dests(nav.dismissTo(three, rules, '/settings')).join() === '/,/settings');
  check(
    'dismissTo keeps the stack up to the target',
    dests(nav.dismissTo(stackOf('/', '/settings', '/settings/about'), rules, '/settings')).join() === '/,/settings',
  );
  check(
    'dismissTo replaces only the top when the target is absent',
    dests(nav.dismissTo(stackOf('/', '/x'), rules, '/y')).join() === '/,/y',
  );
  check('switchTab leaves the stack', nav.switchTab(start, '/search').tab === '/search' && dests(nav.switchTab(start, '/search')).join() === '/');
  check(
    'syncTab follows the top tab',
    nav.syncTab(stackOf('/settings'), tabs).tab === '/settings',
  );
  check(
    'syncTab leaves a non-tab top',
    nav.syncTab({ ...stackOf('/settings/about'), tab: '/settings' }, tabs).tab === '/settings',
  );
  check('setMode resets to that root', nav.top(nav.setMode(start, 'onboarding')).destination === '/onboarding' && nav.top(nav.setMode(start, 'unavailable')).destination === '/engine-error');
  check(
    'every mode shows an allowed top',
    ['main', 'onboarding', 'unavailable'].every((m) => nav.allows(rules, m, nav.top(nav.setMode(start, m)).destination)),
  );
  const withParam = nav.push(start, rules, '/torrent/[id]', { id: 'abc' });
  check('pathname fills dynamic params', nav.pathname(withParam) === '/torrent/abc');
  check(
    'entry helpers read that entry',
    nav.entryPathname({ destination: '/download/[id]', params: { id: 'dl_1' } }) === '/download/dl_1' &&
      nav.entrySegments({ destination: '/download/[id]', params: { id: 'dl_1' } }).join() === 'download,[id]' &&
      nav.entryParams({ destination: '/download/[id]', params: { id: 'dl_1' } }).id === 'dl_1',
  );
  check('segments are the file route pattern, not the values', nav.segments(withParam).join() === 'torrent,[id]');
  check('segments keep the tab group', nav.segments(nav.push(start, rules, '/settings')).join() === '(tabs),settings');
  check('a tab index is its group alone', nav.segments(stackOf('/')).join() === '(tabs)');
  check('a nested screen has no group', nav.segments(stackOf('/settings/about')).join() === 'settings,about');
  check('local params are the top entry params', nav.localParams(withParam).id === 'abc');
  check('setParams changes the top only', nav.localParams(nav.setParams(withParam, { x: '1' })).x === '1');

  // A mounted screen's slot: the entry it was mounted for, not the current top.
  const slotA = nav.mountSlot(withParam);
  const pushed = nav.push(withParam, rules, '/download/[id]', { id: 'b' });
  check('a slot mounts at the top', slotA.index === 1 && slotA.destination === '/torrent/[id]');
  check('a retained slot keeps its entry', nav.slotEntry(pushed, slotA).params.id === 'abc');
  const paramChanged = nav.setParams(withParam, { id: 'xyz' });
  check('setParams keeps the entry identity', paramChanged.stack[1].key === withParam.stack[1].key);
  check('a param change keeps the slot on the same screen', nav.slotEntry(paramChanged, slotA).params.id === 'xyz');
  check(
    'a replace moves the slot off the replaced screen',
    nav.slotEntry(nav.replace(withParam, rules, '/torrent/[id]', { id: 'new' }), slotA).params.id === 'abc',
  );
  check('a slot is focused only on top', nav.slotFocused(withParam, slotA, tabs) && !nav.slotFocused(pushed, slotA, tabs) && nav.slotFocused(nav.back(pushed), slotA, tabs));
  const searchState = stackOf('/search');
  const searchSlot = nav.mountSlot({ ...searchState, tab: '/search' });
  check(
    'a tab slot is focused by destination',
    !nav.slotFocused(stackOf('/settings'), searchSlot, tabs) && nav.slotFocused(searchState, searchSlot, tabs),
  );

  const addHref = resolveHref('/add-torrent?source=x%20y&from=share');
  check(
    'a string href keeps its query as decoded params',
    addHref.id === '/add-torrent' && addHref.params.source === 'x y' && addHref.params.from === 'share',
  );
  check('pathname drops the search', nav.pathname(nav.push(start, rules, addHref.id, addHref.params)) === '/add-torrent');
  const downloadHref = resolveHref('/download/dl_abc');
  check(
    'a path resolves to its route pattern',
    downloadHref.id === '/download/[id]' && downloadHref.params.id === 'dl_abc',
  );
  const mounted = nav.push(start, rules, downloadHref.id, downloadHref.params);
  check('a pushed path mounts its route', nav.destinationId(mounted) === '/download/[id]');
  check('local params keep the captured path value', nav.localParams(mounted).id === 'dl_abc');
  check('local params capture a raw dynamic path', nav.localParams(nav.push(start, rules, '/download/dl_abc')).id === 'dl_abc');
  check('path and query params merge', resolveHref('/download/dl_abc?tab=files').params.tab === 'files');
  check('the path wins over a same-named query', resolveHref('/download/dl_abc?id=zzz').params.id === 'dl_abc');
  check(
    'a path segment is decoded in local params',
    nav.entryParams({ destination: '/download/[id]', params: { id: 'a%20b' } }).id === 'a b',
  );
  check(
    'a value the path does not name is not decoded twice',
    nav.entryParams({ destination: '/download/[id]', params: { id: 'dl_1', q: '100%' } }).q === '100%',
  );
  check(
    'a malformed escape stays as written',
    nav.entryParams({ destination: '/download/[id]', params: { id: 'a%2' } }).id === 'a%2',
  );
  check(
    'stored params win over the path',
    nav.entryParams({ destination: '/download/dl_abc', params: { id: 'stored' } }).id === 'stored',
  );
  check(
    'setParams wins over the captured path value',
    nav.localParams(nav.setParams(mounted, { id: 'xyz' })).id === 'xyz',
  );
  const rawPath = nav.entryParams({ destination: '/download/dl_abc', params: { q: '1' } });
  check('a path value fills a name the entry does not store', rawPath.id === 'dl_abc' && rawPath.q === '1');

  // A launch path seeds the state: a tab is the root screen, any other route sits over the anchor.
  const launchTabs = new Set(['/', '/search', '/settings']);
  const launchTab = nav.stateForLink('/search?q=expo', '/', launchTabs);
  check(
    'a launch into a tab is one root screen with its query',
    launchTab.stack.length === 1 && nav.top(launchTab).destination === '/search' && launchTab.tab === '/search' && launchTab.stack[0].params.q === 'expo',
  );
  const launchScreen = nav.stateForLink('/download/dl_abc?id=zzz&tab=files', '/', launchTabs);
  check(
    'a launch into a screen sits over the anchor',
    launchScreen.stack.length === 2 && launchScreen.stack[0].destination === '/' && nav.top(launchScreen).destination === '/download/[id]',
  );
  check(
    'a launch path value wins over a same-named query',
    nav.top(launchScreen).params.id === 'dl_abc' && nav.top(launchScreen).params.tab === 'files',
  );
  check('an unknown launch path keeps the anchor', nav.stateForLink('/no-such-route', '/', launchTabs).stack.length === 1);
  check('screenFor loads the top destination', nav.screenFor(withParam, { '/torrent/[id]': () => 'Screen' }) === 'Screen');
  check('screenFor is undefined when unmapped', nav.screenFor(withParam, {}) === undefined);
  const tabList = nav.tabDestinations([
    { id: '/', file: 'app/(tabs)/index.tsx', kind: 'screen' },
    { id: '/search', file: 'app/(tabs)/search.tsx', kind: 'screen' },
    { id: '/browser', file: 'app/browser.tsx', kind: 'screen' },
    { id: '/+native-intent', file: 'app/+native-intent.tsx', kind: 'special' },
  ]);
  check('tabDestinations keeps only the (tabs) group', JSON.stringify(tabList.map((t) => t.id)) === JSON.stringify(['/', '/search']));

  const { ROUTE_DESTINATIONS } = await import(path.join(__dirname, '..', 'modules/maglev-engine/src/platform/routeRegistry.generated.ts'));
  const tabsAll = nav.hrefsForScreen('(tabs)', ROUTE_DESTINATIONS);
  check('(tabs) covers every tab file', tabsAll.includes('/') && tabsAll.includes('/search') && tabsAll.includes('/settings'));
  check('(tabs) does not cover a non-tab screen', !tabsAll.includes('/browser'));
  check('a plain screen name covers itself', JSON.stringify(nav.hrefsForScreen('engine-error', ROUTE_DESTINATIONS)) === JSON.stringify(['/engine-error']));
  check('a dynamic name is kept', JSON.stringify(nav.hrefsForScreen('torrent/[id]', ROUTE_DESTINATIONS)) === JSON.stringify(['/torrent/[id]']));
  check('a nested name covers its subtree', nav.hrefsForScreen('settings', ROUTE_DESTINATIONS).includes('/settings/about'));
  check('an unknown name covers nothing', nav.hrefsForScreen('no-such-screen', ROUTE_DESTINATIONS).length === 0);

  // The differential contract with the Kotlin port: the committed trace must be what the TS
  // machine produces now (NavigationTraceTest.kt replays the same file), and it must keep the
  // model's invariants.
  const traces = require('./gen-navigation-traces.js');
  const trace = await traces.buildTrace();
  traces.assertInvariants(trace);
  const committedTrace = fs.existsSync(traces.TRACE_FILE) ? fs.readFileSync(traces.TRACE_FILE, 'utf8') : '';
  check(
    'the navigation trace is current',
    committedTrace === traces.renderTrace(trace),
    'regenerate: node scripts/gen-navigation-traces.js --write',
  );

  if (failed) {
    console.error(`\nnavigation state: ${failed} failed`);
    process.exit(1);
  }
  console.log('\nnavigation state: all checks passed');
})();
