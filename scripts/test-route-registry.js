#!/usr/bin/env node
// The route registry must match app/ exactly: every route file has one destination, no stale
// entry points at a deleted file, and the committed generated file is up to date.
// Run: node scripts/test-route-registry.js
const fs = require('fs');
const path = require('path');
const { collectRoutes, render, renderKotlin, renderScreens, renderChains, OUT, KOTLIN_OUT, SCREENS_OUT, CHAINS_OUT } = require('./gen-route-registry.js');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

(async () => {
  const expected = collectRoutes();
  const committed = fs.readFileSync(OUT, 'utf8');
  check('generated registry is up to date', committed === render(expected), 'run node scripts/gen-route-registry.js');
  check('generated Kotlin registry is up to date', fs.readFileSync(KOTLIN_OUT, 'utf8') === renderKotlin(expected), 'run node scripts/gen-route-registry.js');
  check('generated screen registry is up to date', fs.readFileSync(SCREENS_OUT, 'utf8') === renderScreens(expected), 'run node scripts/gen-route-registry.js');
  check('generated layout chains are up to date', fs.readFileSync(CHAINS_OUT, 'utf8') === renderChains(expected), 'run node scripts/gen-route-registry.js');
  for (const r of expected.filter((x) => x.kind === 'screen')) {
    check(`screen loader: ${r.id}`, fs.readFileSync(SCREENS_OUT, 'utf8').includes(`${JSON.stringify(r.id)}: () => require(`));
  }

  const { ROUTE_DESTINATIONS } = await import(OUT);
  check('registry loads', Array.isArray(ROUTE_DESTINATIONS) && ROUTE_DESTINATIONS.length > 0);
  check('every app/ route is mapped', ROUTE_DESTINATIONS.length === expected.length, `${ROUTE_DESTINATIONS.length} vs ${expected.length}`);

  const ids = new Set(ROUTE_DESTINATIONS.map((r) => r.id));
  check('ids are unique', ids.size === ROUTE_DESTINATIONS.length);

  const files = new Set(ROUTE_DESTINATIONS.map((r) => r.file));
  for (const r of expected) check(`mapped: ${r.file}`, files.has(r.file));

  for (const r of ROUTE_DESTINATIONS) check(`exists: ${r.file}`, fs.existsSync(path.join(__dirname, '..', r.file)));
  check('dynamic params are named', ROUTE_DESTINATIONS.filter((r) => r.id.includes('[')).every((r) => r.params.length > 0));

  // The matcher (mirrored in Kotlin RouteMatcher.kt) resolves a path to one screen.
  const nav = await import(path.join(__dirname, '..', 'modules/maglev-engine/src/platform/nav.ts'));
  check('root matches Transfers', nav.matchRoute('/')?.destination.id === '/');
  check('exact path', nav.matchRoute('/settings/about')?.destination.id === '/settings/about');
  const torrent = nav.matchRoute('/torrent/abc123');
  check('dynamic segment captured', torrent?.destination.id === '/torrent/[id]' && torrent?.params.id === 'abc123');
  check('query and fragment ignored', nav.matchRoute('/download/xyz?x=1#top')?.params.id === 'xyz');
  check('trailing slash ignored', nav.matchRoute('/settings/about/')?.destination.id === '/settings/about');
  check('unknown path is null', nav.matchRoute('/no/such/screen') === null);
  check('wrong arity is null', nav.matchRoute('/torrent') === null);

  if (failed) {
    console.error(`\nroute registry: ${failed} failed`);
    process.exit(1);
  }
  console.log(`\nroute registry: ${ROUTE_DESTINATIONS.length} destinations, all mapped`);
})();
