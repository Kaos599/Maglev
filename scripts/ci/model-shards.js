// Full CI runs only. Give each feature to one runner so check-models.js can use its
// existing folder mode, including the checks of code-paths.txt and rejected designs.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');

function targets() {
  const groups = new Map();
  for (const file of fs.readdirSync('specs', { recursive: true }).sort()) {
    if (!file.endsWith('.cfg') || !fs.statSync(path.join('specs', file)).isFile()) continue;
    // A .cfg directly under specs/ is a single-file target.
    const target = file.split(path.sep)[0];
    if (!groups.has(target)) groups.set(target, []);
    groups.get(target).push(file);
  }
  return [...groups];
}

function plan(groups, timings) {
  assert(groups.length, 'No model groups');
  // An unknown model expected to pass explores its whole state space. Use a
  // heavier cold-start estimate until the incremental runner records its time.
  const weighted = groups.map(([, files], index) => {
    let cost = 0;
    for (const file of files) {
      const seconds = timings?.[file];
      if (Number.isFinite(seconds) && seconds > 0) {
        cost += seconds * (seconds >= 10 ? 2 : 1); // heavy models use two TLC workers on a four-core runner
      } else {
        const text = fs.readFileSync(path.join('specs', file), 'utf8');
        cost += /^\\\*\s*expect:\s*pass/.test(text) ? 8 : 1;
      }
    }
    return { index, cost };
  });
  const bins = Array.from({ length: Math.min(5, groups.length) }, (_, i) => ({ shard: i + 1, indexes: [], cost: 0 }));
  for (const { index, cost } of weighted.sort((a, b) => b.cost - a.cost)) {
    const bin = bins.reduce((a, b) => a.cost <= b.cost ? a : b);
    bin.indexes.push(index);
    bin.cost += cost;
  }
  assert.deepEqual(bins.flatMap(b => b.indexes).sort((a, b) => a - b), groups.map((_, i) => i));
  // Only numbers cross the job boundary. All runners check out the same commit.
  return bins.map(({ shard, indexes }) => ({ shard, indexes: indexes.join(',') }));
}

function run(groups, indexes) {
  assert(/^\d+(,\d+)*$/.test(indexes), 'Missing or malformed model shard');
  let failed = false;
  for (const index of indexes.split(',')) {
    const [target] = groups[index];
    const result = spawnSync(process.execPath, ['scripts/check-models.js', path.join('specs', target)], { stdio: 'inherit' });
    if (result.status !== 0) failed = true;
  }
  process.exitCode = failed ? 1 : 0;
}

if (require.main === module) {
  if (process.argv[2] === '--plan') {
    let timings;
    try {
      timings = JSON.parse(fs.readFileSync('.cache/models/timings.json', 'utf8'));
    } catch {
      // Timings are optional. A missing or corrupt cache never skips a model.
    }
    console.log(JSON.stringify(plan(targets(), timings)));
  } else {
    run(targets(), process.argv[2]);
  }
}

module.exports = { targets, plan };
