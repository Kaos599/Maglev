#!/usr/bin/env node
// Exercise the real runner with small child processes and a synthetic check list.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const childProcess = require('child_process');

const runner = path.join(__dirname, 'run-checks.js');
const source = fs.readFileSync(runner, 'utf8');

async function runCase(program) {
  const output = [];
  let finish;
  const exited = new Promise((resolve) => { finish = resolve; });
  const mockFs = {
    ...fs,
    readFileSync(file, ...args) {
      if (file === path.join(__dirname, '..', 'package.json')) {
        return JSON.stringify({ scripts: { test: 'node scripts/test-runner-fixture.js' } });
      }
      return fs.readFileSync(file, ...args);
    },
    readdirSync(dir, ...args) {
      return dir === __dirname ? [] : fs.readdirSync(dir, ...args);
    },
  };
  const mockChildren = {
    ...childProcess,
    spawn(cmd, args, options) {
      const fixture = args[0] === 'scripts/test-runner-fixture.js';
      return childProcess.spawn(process.execPath, ['-e', fixture ? program : ''], options);
    },
  };
  const fakeProcess = {
    ...process,
    argv: [process.execPath, runner, '--no-models', '--jobs', '1'],
    exit(code) { finish(code); },
  };
  const fakeConsole = {
    log(...args) { output.push(args.join(' ')); },
    error(...args) { output.push(args.join(' ')); },
  };
  const fakeRequire = (name) => name === 'fs' ? mockFs : name === 'child_process' ? mockChildren : require(name);
  vm.runInNewContext(source, {
    require: fakeRequire, __dirname, process: fakeProcess, console: fakeConsole,
    setTimeout, clearTimeout, Buffer,
  }, { filename: runner });
  const code = await exited;
  return { code, text: output.join('\n') };
}

(async () => {
  const cases = [
    ['stdout Error with space', "console.log('Error: release check failed')", 'FAIL', 1],
    ['stderr Error with space', "console.error('Error: release check failed')", 'FAIL', 1],
    ['aggregate failure', "console.error('AggregateError [ECONNREFUSED]: down')", 'FAIL', 1],
    ['URI failure', "console.error('URIError: invalid')", 'FAIL', 1],
    ['eval failure', "console.error('EvalError: error')", 'FAIL', 1],
    ['typed failure', "console.log('TypeError: broken')", 'FAIL', 1],
    ['assertion failure', "console.error('AssertionError [ERR_ASSERTION]: broken')", 'FAIL', 1],
    ['error with no space', "console.log('Error:broken')", 'FAIL', 1],
    ['error split across chunks', "process.stdout.write('Err'); setTimeout(() => console.log('or: broken'), 40)", 'FAIL', 1],
    ['stderr error after partial stdout', "process.stdout.write('progress'); setTimeout(() => console.error('Error: release check failed'), 40)", 'FAIL', 1],
    ['stdout error after partial stderr', "process.stderr.write('progress'); setTimeout(() => console.log('Error: release check failed'), 40)", 'FAIL', 1],
    ['explicit FAIL', "console.log('  FAIL: broken')", 'FAIL', 1],
    ['explicit FAILED', "console.error('FAILED: broken')", 'FAIL', 1],
    ['failure marker split across UTF-8 chunks', "const b=Buffer.from('❌ broken\\n'); process.stdout.write(b.subarray(0,1)); setTimeout(() => process.stdout.write(b.subarray(1)), 40)", 'FAIL', 1],
    ['TAP failure', "console.log('not ok 3 - broken')", 'FAIL', 1],
    ['nonzero despite success text', "console.log('all passed'); process.exitCode = 4", 'FAIL', 1],
    ['terminated by signal', "process.kill(process.pid, 'SIGTERM')", 'FAIL', 1],
    ['skip', "console.log('⏭️  SKIP: no fixture')", 'SKIP', 0],
    ['skip marker split across UTF-8 chunks', "const b=Buffer.from('⏭️  SKIP: no fixture\\n'); process.stdout.write(b.subarray(0,1)); setTimeout(() => process.stdout.write(b.subarray(1)), 40)", 'SKIP', 0],
    ['failure takes precedence over skip', "console.log('⏭️  SKIP: no fixture\\nError: broken')", 'FAIL', 1],
    ['success can mention failure and error', "console.log('ok - error: retry after FAIL works\\nPASS - no error: none')", 'PASS', 0],
    ['success on both streams', "process.stdout.write('ok - warning'); setTimeout(() => console.error('ok - error handling passed'), 40)", 'PASS', 0],
    ['success can mention skip', "console.log('ok - skip handling works')", 'PASS', 0],
    ['normal success', "console.log('all ok')", 'PASS', 0],
  ];
  let failures = 0;
  for (const [name, program, status, code] of cases) {
    const actual = await runCase(program);
    try {
      assert.strictEqual(actual.code, code, 'runner exit code');
      assert.match(actual.text, new RegExp(`^${status}\\s+[^\\n]*test-runner-fixture\\b`, 'm'));
      if (status === 'FAIL' && /Error: release check failed/.test(program)) assert.match(actual.text, /Error: release check failed/);
      if (name === 'terminated by signal') assert.match(actual.text, /SIGTERM/);
      if (name === 'skip') assert.match(actual.text, /no fixture/);
      console.log(`ok - ${name}`);
    } catch (error) {
      failures++;
      console.error(`FAIL - ${name}: ${error.message}\n${actual.text}`);
    }
  }
  if (failures) process.exitCode = 1;
})().catch((error) => { console.error(error); process.exitCode = 1; });
