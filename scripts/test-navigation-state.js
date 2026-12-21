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
  const rules = { mainOnly: new Set(['transfers', 'settings']), onboardingOnly: new Set(['onboarding']) };
  const start = nav.initNavigation();
  const dests = (s) => s.stack.map((e) => e.destination);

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
  check('dismissTo drops everything above', dests(nav.dismissTo(three, rules, 'settings')).join() === 'settings');
  check('switchTab leaves the stack', nav.switchTab(start, 'search').tab === 'search' && dests(nav.switchTab(start, 'search')).join() === 'transfers');
  check('setMode resets to that root', nav.top(nav.setMode(start, 'onboarding')).destination === 'onboarding' && nav.top(nav.setMode(start, 'unavailable')).destination === 'engine-error');
  check(
    'every mode shows an allowed top',
    ['main', 'onboarding', 'unavailable'].every((m) => nav.allows(rules, m, nav.top(nav.setMode(start, m)).destination)),
  );
  const withParam = nav.push(start, rules, 'torrent/[id]', { id: 'abc' });
  check('pathname fills dynamic params', nav.pathname(withParam) === '/torrent/abc');
  check('segments splits the pathname', nav.segments(withParam).join() === 'torrent,abc');
  check('local params are the top entry params', nav.localParams(withParam).id === 'abc');
  check('setParams changes the top only', nav.localParams(nav.setParams(withParam, { x: '1' })).x === '1');
  check('screenFor loads the top destination', nav.screenFor(withParam, { 'torrent/[id]': () => 'Screen' }) === 'Screen');
  check('screenFor is undefined when unmapped', nav.screenFor(withParam, {}) === undefined);
  const tabs = nav.tabDestinations([
    { id: '/', file: 'app/(tabs)/index.tsx', kind: 'screen' },
    { id: '/search', file: 'app/(tabs)/search.tsx', kind: 'screen' },
    { id: '/browser', file: 'app/browser.tsx', kind: 'screen' },
    { id: '/+native-intent', file: 'app/+native-intent.tsx', kind: 'special' },
  ]);
  check('tabDestinations keeps only the (tabs) group', JSON.stringify(tabs.map((t) => t.id)) === JSON.stringify(['/', '/search']));

  check('query values are decoded, + is a space', JSON.stringify(nav.queryOf('/x?a=1&b=two+words&b=last')) === JSON.stringify({ a: '1', b: 'last' }));
  check('a malformed query escape stays as it was', nav.queryOf('/x?a=%zz').a === '%zz');
  check('no query is no params', JSON.stringify(nav.queryOf('/x')) === '{}');
  // The registry ids are rooted ("/onboarding"), so the guard's sets are too.
  const linkRules = { mainOnly: new Set(['/transfers']), onboardingOnly: new Set(['/onboarding']) };
  const linkedTab = nav.openDeepLink(start, linkRules, '/settings');
  check('a link to a tab selects it, no stack above it', dests(linkedTab).join() === '/settings' && linkedTab.tab === '/settings');
  const linkedStack = nav.openDeepLink(start, linkRules, '/settings/tips?topic=net');
  check('a warm link pushes with its params', dests(linkedStack).join() === 'transfers,/settings/tips' && nav.localParams(linkedStack).topic === 'net');
  const linkedLaunch = nav.openDeepLink(start, linkRules, '/settings/tips', true);
  check('a launch link keeps its anchor underneath', dests(linkedLaunch).join() === 'transfers,/settings/tips');
  const linkedDynamic = nav.openDeepLink(start, linkRules, '/torrent/abc?x=1');
  check('a dynamic segment and a query both become params', nav.localParams(linkedDynamic).id === 'abc' && nav.localParams(linkedDynamic).x === '1');
  check('a link the guard refuses changes nothing', nav.openDeepLink(start, linkRules, '/onboarding') === null);
  check('a link to no screen changes nothing', nav.openDeepLink(start, linkRules, '/no-such-screen') === null);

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
