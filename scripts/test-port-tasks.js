#!/usr/bin/env node
'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'port-tasks-'));
const file = path.join(dir, 'tasks.json');
const cli = (...args) =>
  execFileSync(process.execPath, [path.join(__dirname, 'port-tasks.js'), ...args], {
    env: { ...process.env, PORT_TASKS_FILE: file },
    encoding: 'utf8',
  });

function fails(fn, pattern) {
  try {
    fn();
  } catch (error) {
    const text = String(error.stderr || '') + String(error.message || '');
    assert(pattern.test(text), 'unexpected error: ' + text.trim());
    return;
  }
  assert.fail('expected the command to fail');
}

try {
  const tasks = JSON.parse(cli('list', '--json'));
  assert(tasks.length >= 40, 'the seed loads every task');
  assert(tasks.every((task) => task.status === 'todo'), 'a fresh tracker starts at todo');

  // A task is claimed once, and a dependent task waits for it.
  cli('claim', 'A1', '--agent', 'test-a');
  cli('done', 'A1', '--commit', 'aaa111', '--agent', 'test-a');
  cli('claim', 'A2', '--agent', 'test-a');
  cli('done', 'A2', '--commit', 'aaa222', '--agent', 'test-a');
  cli('claim', 'B1', '--agent', 'test-a');
  fails(() => cli('claim', 'B1', '--agent', 'test-b'), /claimed by test-a/);
  fails(() => cli('claim', 'B2', '--agent', 'test-b'), /waiting on B1/);

  // Two tasks that touch the same file cannot be claimed together.
  cli('done', 'B1', '--commit', 'bbb111', '--agent', 'test-a');
  cli('claim', 'B2', '--agent', 'test-a');
  cli('done', 'B2', '--commit', 'bbb222', '--agent', 'test-a');
  cli('claim', 'D1', '--agent', 'test-a');
  fails(() => cli('claim', 'D4', '--agent', 'test-b'), /touches files owned by D1/);

  // Finishing a dependency makes the next task ready.
  const ready = JSON.parse(cli('ready', '--json')).map((task) => task.id);
  assert(ready.includes('B3'), 'B3 is ready once B2 is done');
  assert(!ready.includes('D4'), 'D4 is not ready while D1 holds the manifest');

  // Releasing clears the owner.
  cli('release', 'D1');
  const d1 = JSON.parse(cli('show', 'D1'));
  assert.strictEqual(d1.status, 'todo');
  assert.strictEqual(d1.owner, null);

  // A blocked task keeps its reason.
  cli('claim', 'D4', '--agent', 'test-b');
  cli('block', 'D4', '--note', 'waiting on the manifest merge');
  assert.strictEqual(JSON.parse(cli('show', 'D4')).note, 'waiting on the manifest merge');

  // Reset goes back to the seed.
  cli('reset', '--yes');
  assert(JSON.parse(cli('list', '--json')).every((task) => task.status === 'todo'), 'reset restores the seed');

  console.log('PASS port-tasks');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
