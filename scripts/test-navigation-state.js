#!/usr/bin/env node
// The navigation state, against the same rules as specs/expo-port/Navigation.tla and the Kotlin
// NavigationState. Run: node scripts/test-navigation-state.js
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
  const rules = { mainOnly: new Set(['transfers', 'settings']), onboardingOnly: new Set(['onboarding']) };
  const start = nav.initNavigation();
  const dests = (s) => s.stack.map((e) => e.destination);
  const stackOf = (...destinations) => ({ ...start, stack: destinations.map((destination) => ({ destination, params: {} })) });

  check('starts with one screen', start.stack.length === 1 && nav.top(start).destination === 'transfers');
  check('push opens on top', dests(nav.push(start, rules, 'settings')).join() === 'transfers,settings');
  check('guard refuses onboarding in main mode', nav.push(start, rules, 'onboarding') === null);
  const onboarding = nav.setMode(start, 'onboarding');
  check('guard refuses main screen while onboarding', nav.push(onboarding, rules, 'settings') === null);
  check('onboarding may show onboarding', nav.push(onboarding, rules, 'onboarding') !== null);
  check('back at root is null', nav.back(start) === null);
  const two = nav.push(start, rules, 'settings');
  check('back removes only the top', dests(nav.back(two)).join() === 'transfers');
  check('replace keeps the depth', dests(nav.replace(two, rules, 'transfers')).join() === 'transfers,transfers');
  const three = nav.push(two, rules, 'transfers');
  check('dismissTo pops back to an existing screen', dests(nav.dismissTo(three, rules, 'settings')).join() === 'transfers,settings');
  check(
    'dismissTo keeps the stack up to the target',
    dests(nav.dismissTo(stackOf('/', '/settings', '/settings/about'), rules, '/settings')).join() === '/,/settings',
  );
  check(
    'dismissTo replaces only the top when the target is absent',
    dests(nav.dismissTo(stackOf('/', '/x'), rules, '/y')).join() === '/,/y',
  );
  check('switchTab leaves the stack', nav.switchTab(start, 'search').tab === 'search' && dests(nav.switchTab(start, 'search')).join() === 'transfers');
  check('setMode resets to that root', nav.top(nav.setMode(start, 'onboarding')).destination === 'onboarding' && nav.top(nav.setMode(start, 'unavailable')).destination === 'engine-error');
  check(
    'every mode shows an allowed top',
    ['main', 'onboarding', 'unavailable'].every((m) => nav.allows(rules, m, nav.top(nav.setMode(start, m)).destination)),
  );
  const withParam = nav.push(start, rules, 'torrent/[id]', { id: 'abc' });
  check('pathname fills dynamic params', nav.pathname(withParam) === '/torrent/abc');
  check('segments are the file route pattern, not the values', nav.segments(withParam).join() === 'torrent,[id]');
  check('segments keep the tab group', nav.segments(nav.push(start, rules, '/settings')).join() === '(tabs),settings');
  check('a tab index is its group alone', nav.segments(stackOf('/')).join() === '(tabs)');
  check('a nested screen has no group', nav.segments(stackOf('/settings/about')).join() === 'settings,about');
  check('local params are the top entry params', nav.localParams(withParam).id === 'abc');
  check('setParams changes the top only', nav.localParams(nav.setParams(withParam, { x: '1' })).x === '1');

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
  check('screenFor loads the top destination', nav.screenFor(withParam, { 'torrent/[id]': () => 'Screen' }) === 'Screen');
  check('screenFor is undefined when unmapped', nav.screenFor(withParam, {}) === undefined);
  const tabs = nav.tabDestinations([
    { id: '/', file: 'app/(tabs)/index.tsx', kind: 'screen' },
    { id: '/search', file: 'app/(tabs)/search.tsx', kind: 'screen' },
    { id: '/browser', file: 'app/browser.tsx', kind: 'screen' },
    { id: '/+native-intent', file: 'app/+native-intent.tsx', kind: 'special' },
  ]);
  check('tabDestinations keeps only the (tabs) group', JSON.stringify(tabs.map((t) => t.id)) === JSON.stringify(['/', '/search']));

  const { ROUTE_DESTINATIONS } = await import(path.join(__dirname, '..', 'modules/maglev-engine/src/platform/routeRegistry.generated.ts'));
  const tabsAll = nav.hrefsForScreen('(tabs)', ROUTE_DESTINATIONS);
  check('(tabs) covers every tab file', tabsAll.includes('/') && tabsAll.includes('/search') && tabsAll.includes('/settings'));
  check('(tabs) does not cover a non-tab screen', !tabsAll.includes('/browser'));
  check('a plain screen name covers itself', JSON.stringify(nav.hrefsForScreen('engine-error', ROUTE_DESTINATIONS)) === JSON.stringify(['/engine-error']));
  check('a dynamic name is kept', JSON.stringify(nav.hrefsForScreen('torrent/[id]', ROUTE_DESTINATIONS)) === JSON.stringify(['/torrent/[id]']));
  check('a nested name covers its subtree', nav.hrefsForScreen('settings', ROUTE_DESTINATIONS).includes('/settings/about'));
  check('an unknown name covers nothing', nav.hrefsForScreen('no-such-screen', ROUTE_DESTINATIONS).length === 0);

  if (failed) {
    console.error(`\nnavigation state: ${failed} failed`);
    process.exit(1);
  }
  console.log('\nnavigation state: all checks passed');
})();
