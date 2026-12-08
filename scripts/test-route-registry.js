#!/usr/bin/env node
// The route registry must match app/ exactly: every route file has one destination, no stale
// entry points at a deleted file, and the committed generated file is up to date.
// Run: node scripts/test-route-registry.js
const fs = require('fs');
const path = require('path');
const { collectRoutes, render, OUT } = require('./gen-route-registry.js');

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

  const { ROUTE_DESTINATIONS } = await import(OUT);
  check('registry loads', Array.isArray(ROUTE_DESTINATIONS) && ROUTE_DESTINATIONS.length > 0);
  check('every app/ route is mapped', ROUTE_DESTINATIONS.length === expected.length, `${ROUTE_DESTINATIONS.length} vs ${expected.length}`);

  const ids = new Set(ROUTE_DESTINATIONS.map((r) => r.id));
  check('ids are unique', ids.size === ROUTE_DESTINATIONS.length);

  const files = new Set(ROUTE_DESTINATIONS.map((r) => r.file));
  for (const r of expected) check(`mapped: ${r.file}`, files.has(r.file));

  for (const r of ROUTE_DESTINATIONS) check(`exists: ${r.file}`, fs.existsSync(path.join(__dirname, '..', r.file)));
  check('dynamic params are named', ROUTE_DESTINATIONS.filter((r) => r.id.includes('[')).every((r) => r.params.length > 0));

  if (failed) {
    console.error(`\nroute registry: ${failed} failed`);
    process.exit(1);
  }
  console.log(`\nroute registry: ${ROUTE_DESTINATIONS.length} destinations, all mapped`);
})();
