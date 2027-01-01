'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { targets, plan, hasReusableResult, validateReports, writeCache } = require('./model-shards.js');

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

// The merge must prove exactly the checked-out configurations, including a
// deliberately rejected design, before any cache state may be published.
const expectedReports = [
  { name: 'one/Good.cfg', marker: 'cfg-aaa', expected: 'pass' },
  { name: 'one/Rejected.cfg', marker: 'cfg-bbb', expected: 'fail' },
  { name: 'two/Good.cfg', marker: 'cfg-ccc', expected: 'pass' },
];
const identity = { revision: 'abc', runId: '42', attempt: '2', shards: 2 };
const results = [
  { ...identity, shard: 1, results: expectedReports.slice(0, 2).map(x => ({ ...x, ok: true, elapsed: 1 })) },
  { ...identity, shard: 2, results: [{ ...expectedReports[2], ok: true, elapsed: 2 }] },
];
const merged = validateReports(expectedReports, results, identity);
assert.deepEqual(Object.keys(merged.timings).sort(), expectedReports.map(x => x.name).sort());
assert.deepEqual(merged.markers.sort(), expectedReports.map(x => x.marker).sort());
assert.throws(() => validateReports(expectedReports, results.slice(0, 1), identity));
assert.throws(() => validateReports(expectedReports, [results[0], { ...results[1], shard: 1 }], identity));
assert.throws(() => validateReports(expectedReports, [results[0], { ...results[1], attempt: '1' }], identity));
assert.throws(() => validateReports(expectedReports, [results[0], { ...results[1], revision: 'old' }], identity));
assert.throws(() => validateReports(expectedReports, [results[0], { ...results[1], results: [{ ...results[1].results[0], marker: 'cfg-stale' }] }], identity));
assert.throws(() => validateReports(expectedReports, [results[0], { ...results[1], results: [results[0].results[0]] }], identity));
assert.throws(() => validateReports(expectedReports, [results[0], { ...results[1], results: [{ ...results[1].results[0], elapsed: -1 }] }], identity));
assert.throws(() => validateReports(expectedReports, [results[0], { ...results[1], results: [{ ...results[1].results[0], ok: false }] }], identity));
assert.throws(() => validateReports(expectedReports, [results[0], { ...results[1], results: [] }], identity));
const temporary = fs.mkdtempSync(path.join(process.cwd(), '.model-cache-test-'));
try {
  const cache = path.join(temporary, 'models');
  function* firstOnly() {
    yield expectedReports[0];
    assert.fail('Planning continued past the first cache hit');
  }
  function* noReads() {
    assert.fail('Planning computed fingerprints without cached results');
  }
  assert.equal(hasReusableResult(noReads(), cache), false);
  const empty = path.join(temporary, 'empty');
  fs.mkdirSync(path.join(empty, 'passed'), { recursive: true });
  assert.equal(hasReusableResult(noReads(), empty), false);
  writeCache(cache, merged);
  assert.equal(hasReusableResult(firstOnly(), cache), true);
  assert.equal(hasReusableResult([{ marker: 'new' }, expectedReports[1]], cache), true);
  assert.equal(hasReusableResult([{ marker: 'old-toolchain' }], cache), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(cache, 'timings.json'))), merged.timings);
  assert.deepEqual(fs.readdirSync(path.join(cache, 'passed')).sort(), merged.markers.sort());
  // A failed or stale report cannot replace an already published cache.
  const before = fs.readFileSync(path.join(cache, 'timings.json'), 'utf8');
  const changed = expectedReports.map((x, i) => i ? x : { ...x, marker: 'cfg-new' });
  assert.throws(() => writeCache(cache, validateReports(changed, results, identity)));
  assert.throws(() => writeCache(cache, merged));
  assert.equal(fs.readFileSync(path.join(cache, 'timings.json'), 'utf8'), before);

  // Exercise the workflow's shell, including absent fields from an upstream job.
  const workflow = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
  const aggregate = workflow.split('\n  ci-result:\n')[1];
  const run = aggregate?.match(/^        run: \|\n((?: {10}[^\n]*\n)+)/m)?.[1];
  assert(run, 'CI result workflow shell was not found');
  function stepShell(name) {
    const step = workflow.split(`\n      - name: ${name}\n`)[1];
    const shell = step?.split('\n      - name: ')[0].match(/^        run: \|\n((?: {10}[^\n]*\n)+)/m)?.[1];
    assert(shell, `Workflow shell was not found for ${name}`);
    return shell;
  }
  const modelGate = stepShell('Require every model job to pass');
  const workerGate = stepShell('Require a consistent model worker mode');
  const output = path.join(temporary, 'step-summary');
  function runGate(shell, env) {
    const proc = spawnSync('bash', ['-c', shell], {
      encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: output, ...env },
    });
    assert.ifError(proc.error);
    assert.equal(proc.signal, null);
    assert.equal(proc.stderr, '');
    return proc;
  }
  const modelOutcomes = ['success', 'failure', 'cancelled', 'skipped', undefined];
  const apkGate = stepShell('Require assembly and Android checks');
  for (const assembly of modelOutcomes) {
    for (const checks of modelOutcomes) {
      const result = runGate(apkGate, { ASSEMBLY: assembly ?? '', CHECKS: checks ?? '' });
      const passed = assembly === 'success' && checks === 'success';
      assert.equal(result.status, passed ? 0 : 1, `APK result ${assembly}/${checks}`);
    }
  }
  for (const mode of ['true', 'false', '', 'maybe', 'True']) {
    for (const status of modelOutcomes) {
      const valid = (mode === 'true' || mode === 'false') && status === 'success';
      const result = runGate(modelGate, { MODEL_MODE: mode, MODEL_RESULT: status ?? '' });
      assert.equal(result.status, valid ? 0 : 1, `model result ${mode}/${status}`);
    }
  }
  for (const mode of ['true', 'false', '', 'maybe']) {
    for (const shard of ['', '0', '1', '2', '3', '4', '5', '6', '01']) {
      for (const total of ['', '1', '2', '5', '6']) {
        const valid = (mode === 'false' && shard === '0' && total === '1') ||
          (mode === 'true' && /^[1-5]$/.test(shard) && total === '5');
        const result = runGate(workerGate, { MODEL_MODE: mode, MODEL_SHARD: shard, MODEL_SHARDS: total });
        assert.equal(result.status, valid ? 0 : 1, `worker mode ${mode}/${shard}/${total}`);
      }
    }
  }
  const scopeCases = [
    { name: 'code', code: 'true' },
    { name: 'unknown scope' },
    { name: 'unverified reuse', code: 'true', reuse: { result: 'skipped', outputs: { found: 'true' } } },
    { name: 'docs only', code: 'false', intentionalSkip: true },
    { name: 'verified reuse', code: 'true', reuse: { result: 'success', outputs: { found: 'true' } }, intentionalSkip: true },
  ];
  const outcome = (result) => ({ result });
  const failures = [];
  for (const { name, code, reuse = outcome('skipped'), intentionalSkip = false } of scopeCases) {
    for (const status of modelOutcomes) {
      const needs = { changes: { result: 'success', outputs: { code } }, reuse, sign: outcome('skipped') };
      needs['apk-check'] = outcome('skipped');
      if (status !== undefined) needs.models = outcome(status);
      const expected = status === 'success' || (intentionalSkip && status === 'skipped') ? 0 : 1;
      const actual = runGate(run, { NEEDS: JSON.stringify(needs), MUST_SIGN: 'false' });
      if (actual.status !== expected) failures.push(`${name}, Models ${status ?? 'absent'}: expected ${expected}, got ${actual.status}`);
      else if (expected === 1) assert.match(actual.stdout, /Not passed:.*models/);
    }
  }
  for (const [build, reuse, allowSkip] of [
    ['true', outcome('skipped'), false],
    ['true', { result: 'skipped', outputs: { found: 'true' } }, false],
    ['true', { result: 'success', outputs: { found: 'false' } }, false],
    ['true', { result: 'success', outputs: { found: 'true' } }, true],
    ['false', outcome('skipped'), true],
  ]) {
    for (const status of modelOutcomes) {
      const needs = {
        changes: { result: 'success', outputs: { build_apk: build, code: 'true' } },
        reuse, models: outcome('success'), apk: outcome('skipped'), lint: outcome('skipped'),
      };
      if (status !== undefined) needs['apk-check'] = outcome(status);
      const expected = status === 'success' || (allowSkip && status === 'skipped') ? 0 : 1;
      const actual = runGate(run, { NEEDS: JSON.stringify(needs), MUST_SIGN: 'false' });
      assert.equal(actual.status, expected, `APK gate ${JSON.stringify(needs)}`);
      if (expected === 1) assert.match(actual.stdout, /Not passed:.*apk-check/);
    }
  }
  assert.deepEqual(failures, []);
  console.log('Models, APK and CI result gates passed');
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
console.log(`Five shards cover all ${expected.length} configurations exactly once`);
