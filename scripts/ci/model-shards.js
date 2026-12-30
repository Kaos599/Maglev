// Full CI runs only. Give each feature to one runner so check-models.js can use its
// existing folder mode, including the checks of code-paths.txt and rejected designs.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { expectedForCheckout } = require('../check-models.js');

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

// A cache hit on GitHub can still be cold for TLC, for example after a
// Java upgrade. Only the checker knows which fingerprints it will accept.
function hasReusableResult(expected, state) {
  const passed = path.join(state, 'passed');
  if (!fs.statSync(passed, { throwIfNoEntry: false })?.isDirectory()) return false;
  const markers = new Set(fs.readdirSync(passed));
  if (!markers.size) return false;
  for (const { marker } of expected) {
    if (markers.has(marker)) return true;
  }
  return false;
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

function validateReports(expected, reports, identity) {
  assert(Number.isInteger(identity.shards) && identity.shards > 0, 'Invalid shard count');
  assert.equal(reports.length, identity.shards, 'Missing or extra shard report');
  const wanted = new Map(expected.map(item => [item.name, item]));
  assert.equal(wanted.size, expected.length, 'Duplicate checkout configuration');
  const seen = new Set();
  const shards = new Set();
  const timings = {};
  const markers = new Set();
  for (const report of reports) {
    for (const key of ['revision', 'runId', 'attempt', 'shards']) assert.equal(report[key], identity[key], `Wrong ${key}`);
    assert(Number.isInteger(report.shard) && report.shard >= 1 && report.shard <= identity.shards && !shards.has(report.shard), 'Duplicate or invalid shard');
    shards.add(report.shard);
    assert(Array.isArray(report.results) && report.results.length, 'Empty shard report');
    for (const item of report.results) {
      const match = wanted.get(item.name);
      assert(match && !seen.has(item.name), 'Unexpected or duplicate configuration');
      assert.equal(item.marker, match.marker, `Stale inputs or toolchain for ${item.name}`);
      assert.equal(item.expected, match.expected, `Wrong expectation for ${item.name}`);
      assert.equal(item.ok, true, `Unsuccessful result for ${item.name}`);
      assert(Number.isFinite(item.elapsed) && item.elapsed >= 0, `Invalid timing for ${item.name}`);
      seen.add(item.name);
      markers.add(item.marker);
      timings[item.name] = Math.round(item.elapsed * 10) / 10;
    }
  }
  assert.equal(seen.size, wanted.size, 'Missing configuration results');
  return { timings, markers: [...markers] };
}

function identity() {
  const { MODEL_REVISION: revision, MODEL_RUN: runId, MODEL_ATTEMPT: attempt, MODEL_SHARDS } = process.env;
  const shards = Number(MODEL_SHARDS);
  assert(revision && runId && attempt && Number.isInteger(shards) && shards > 0, 'Missing run identity');
  const actual = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' });
  assert.equal(actual.status, 0, 'Cannot resolve checkout revision');
  assert.equal(actual.stdout.trim(), revision, 'Wrong checkout revision');
  return { revision, runId, attempt, shards };
}

function writeCache(state, merged) {
  assert(!fs.existsSync(state), 'Refusing to merge over existing model cache');
  fs.mkdirSync(path.join(state, 'passed'), { recursive: true });
  fs.writeFileSync(path.join(state, 'timings.json'), JSON.stringify(merged.timings, null, 1) + '\n', { flag: 'wx' });
  for (const marker of merged.markers) fs.writeFileSync(path.join(state, 'passed', marker), '', { flag: 'wx' });
}

function run(groups, indexes) {
  assert(/^\d+(,\d+)*$/.test(indexes), 'Missing or malformed model shard');
  const ids = indexes.split(',').map(Number);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate group index');
  assert(ids.every(i => Number.isSafeInteger(i) && i >= 0 && i < groups.length), 'Invalid group index');
  const id = identity();
  const shard = Number(process.env.MODEL_SHARD);
  assert(Number.isInteger(shard) && shard >= 1 && shard <= id.shards, 'Invalid shard number');
  const dir = path.join('.cache', 'model-results', `shard-${shard}`);
  fs.mkdirSync(dir, { recursive: true });
  const reports = [];
  let failed = false;
  for (const index of ids) {
    const [target] = groups[index];
    const reportPath = path.join(dir, `group-${index}.json`);
    const result = spawnSync(process.execPath, ['scripts/check-models.js', path.join('specs', target), '--ci-report', reportPath], { stdio: 'inherit' });
    if (result.status !== 0) { failed = true; continue; }
    reports.push(...JSON.parse(fs.readFileSync(reportPath, 'utf8')));
  }
  if (!failed) fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify({ ...id, shard, results: reports }), { flag: 'wx' });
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
    const incremental = process.argv[3] === '--incremental' &&
      hasReusableResult(expectedForCheckout(), path.join('.cache', 'models'));
    console.log(JSON.stringify(incremental ? [{ shard: 0 }] : plan(targets(), timings)));
  } else if (process.argv[2] === '--merge') {
    const id = identity();
    const dir = process.argv[3];
    assert(dir, 'Missing report directory');
    const folders = fs.readdirSync(dir, { withFileTypes: true });
    assert(folders.every(entry => entry.isDirectory()), 'Unexpected artifact entry');
    const reports = folders.map(entry => JSON.parse(fs.readFileSync(path.join(dir, entry.name, 'result.json'), 'utf8')));
    const merged = validateReports([...expectedForCheckout()], reports, id);
    writeCache(path.join('.cache', 'models'), merged);
    console.log(`Verified ${Object.keys(merged.timings).length} configurations from ${id.shards} shards`);
  } else {
    run(targets(), process.argv[2]);
  }
}

module.exports = { targets, plan, hasReusableResult, validateReports, writeCache };
