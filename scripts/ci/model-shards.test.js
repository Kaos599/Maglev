'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { targets, plan } = require('./model-shards.js');

// Discover the expected set independently, as check-models.js does when called on a folder.
function files(target) {
  if (fs.statSync(target).isFile()) return target.endsWith('.cfg') ? [target] : [];
  return fs.readdirSync(target).flatMap(name => files(path.join(target, name)));
}

const expected = files('specs').sort();
const groups = targets();
for (const timings of [undefined, Object.fromEntries(groups[0][1].map(file => [file, 120]))]) {
  const shards = plan(groups, timings);
  assert.equal(shards.length, 5);
  const actual = shards.flatMap(({ indexes }) =>
    indexes.split(',').flatMap(i => files(path.join('specs', groups[i][0]))));
  assert.deepEqual(actual.sort(), expected);
}
assert.throws(() => plan([], {}));
console.log(`Five shards cover all ${expected.length} configurations exactly once`);
