'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Exercise the real CLI against a tiny package. An extra, an overlapping test and
// a new test with no timing hint catch omissions that a count alone would miss.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-checks-'));
const runner = path.join(root, 'scripts/run-checks.js');
function run(args, status = 0) {
  const result = spawnSync(process.execPath, [runner, '--no-models', ...args], { encoding: 'utf8' });
  assert.equal(result.status, status, result.stderr + result.stdout);
  return [...result.stdout.matchAll(/^PASS\s+\S+\s+(\S+)/gm)].map((m) => m[1]);
}

try {
  fs.mkdirSync(path.join(root, 'scripts/ci'), { recursive: true });
  fs.mkdirSync(path.join(root, 'node_modules/typescript/bin'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, '../run-checks.js'), runner);
  fs.copyFileSync(path.join(__dirname, 'check-shard.js'), path.join(root, 'scripts/ci/check-shard.js'));
  fs.writeFileSync(path.join(root, 'node_modules/typescript/bin/tsc'), '');
  for (const name of ['new', 'share-while-adding', 'search', 'extra']) {
    fs.writeFileSync(path.join(root, 'scripts', 'test-' + name + '.js'), '');
  }
  const scripts = {
    test: 'node scripts/test-new.js && node scripts/test-share-while-adding.js',
    'test:search': 'node scripts/test-search.js && node scripts/test-new.js',
  };
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts }));
  const expected = ['test-new', 'test-search', 'test-share-while-adding', 'tsc'];
  assert.deepEqual(run([]).sort(), expected);
  for (const total of [1, 2, 3]) {
    const shards = Array.from({ length: total }, (_, i) => run(['--shard', (i + 1) + '/' + total]));
    assert.deepEqual(shards.flat().sort(), expected);
    assert(shards[0].includes('test-share-while-adding'));
  }
  for (const bad of ['', '0/2', '2/1', '1/0', '1/5', 'abc']) run(['--shard', bad], 2);
  fs.writeFileSync(path.join(root, 'scripts/test-share-while-adding.js'), "console.error('FAIL control');");
  run(['--shard', '1/2'], 1);
  console.log('JS shard coverage and failure checks passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
