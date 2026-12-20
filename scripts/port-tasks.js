#!/usr/bin/env node
/**
 * Local task tracker for the Expo -> Kotlin port.
 *
 * The task list is a seed file in the repository; the live state lives in the
 * git common directory, so every worktree of this repository sees the same
 * tracker and nothing is ever pushed. Writes take a lock, so several agents can
 * claim and finish tasks at the same time.
 *
 *   node scripts/port-tasks.js status
 *   node scripts/port-tasks.js ready
 *   node scripts/port-tasks.js claim B2 --agent agent-3
 *   node scripts/port-tasks.js done B2 --commit <sha> --note "host builds"
 *   node scripts/port-tasks.js block B2 --note "waiting on CI"
 *   node scripts/port-tasks.js release B2
 *   node scripts/port-tasks.js reset --yes
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_SEED = path.join(ROOT, 'handbook', 'designs', 'expo-port-tasks.seed.json');
// PORT_TASKS_SEED lets an independent goal (the UI port) keep its own task list and state.
const SEED = process.env.PORT_TASKS_SEED ? path.resolve(process.env.PORT_TASKS_SEED) : DEFAULT_SEED;
const STATUSES = ['todo', 'claimed', 'blocked', 'done'];

function fail(message) {
  // Thrown, not exited: a failure inside withLock must still release the lock.
  throw new Error(message);
}

function now() {
  return new Date().toISOString();
}

function gitCommonDir() {
  try {
    return execFileSync('git', ['rev-parse', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return path.join(ROOT, '.port');
  }
}

function statePath() {
  if (process.env.PORT_TASKS_FILE) return path.resolve(process.env.PORT_TASKS_FILE);
  // The default goal keeps its established file name; another seed gets its own state file.
  const name = SEED === DEFAULT_SEED ? 'port-tasks.json' : path.basename(SEED).replace(/\.seed\.json$/, '.json');
  return path.join(path.resolve(ROOT, gitCommonDir()), name);
}

function normalizeTask(task) {
  return {
    id: task.id,
    track: task.track,
    title: task.title,
    depends_on: task.depends_on || [],
    files: task.files || [],
    verify: task.verify || [],
    status: STATUSES.includes(task.status) ? task.status : 'todo',
    owner: task.owner || null,
    commit: task.commit || null,
    note: task.note || '',
    updated: task.updated || null,
  };
}

function validate(state) {
  const ids = new Set();
  for (const task of state.tasks) {
    if (!task.id) fail('A task in the tracker has no id.');
    if (ids.has(task.id)) fail('Duplicate task id in the tracker: ' + task.id);
    ids.add(task.id);
  }
  for (const task of state.tasks) {
    for (const dep of task.depends_on) {
      if (!ids.has(dep)) fail(task.id + ' depends on unknown task ' + dep);
    }
  }
}

function load() {
  const file = statePath();
  if (!fs.existsSync(file)) {
    const seed = JSON.parse(fs.readFileSync(SEED, 'utf8'));
    const state = {
      ...seed,
      created: now(),
      updated: now(),
      tasks: seed.tasks.map(normalizeTask),
    };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    try {
      fs.writeFileSync(file, JSON.stringify(state, null, 2) + '\n', { flag: 'wx' });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }
  const state = JSON.parse(fs.readFileSync(file, 'utf8'));
  state.tasks = state.tasks.map(normalizeTask);
  validate(state);
  return state;
}

function withLock(fn) {
  const file = statePath();
  const lock = file + '.lock';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const started = Date.now();
  let fd = null;
  for (;;) {
    try {
      fd = fs.openSync(lock, 'wx');
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let stale = false;
      try {
        stale = Date.now() - fs.statSync(lock).mtimeMs > 30000;
      } catch {
        // The holder removed it between our open and stat: retry at once.
      }
      if (stale) {
        try {
          fs.unlinkSync(lock);
        } catch {
          // Someone else removed the stale lock first.
        }
        continue;
      }
      if (Date.now() - started > 10000) fail('The tracker is locked by another agent: ' + lock);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
  try {
    fs.writeSync(fd, String(process.pid));
    return fn();
  } finally {
    fs.closeSync(fd);
    try {
      fs.unlinkSync(lock);
    } catch {
      // Already gone.
    }
  }
}

function mutate(fn) {
  return withLock(() => {
    const state = load();
    const result = fn(state);
    state.updated = now();
    const file = statePath();
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
    fs.renameSync(tmp, file);
    return result;
  });
}

function find(state, id) {
  const task = state.tasks.find((each) => each.id === id);
  if (!task) fail('No task with id ' + id + '. Try: node scripts/port-tasks.js list');
  return task;
}

function depsLeft(state, task) {
  return task.depends_on.filter((id) => find(state, id).status !== 'done');
}

function fileConflicts(state, task) {
  return state.tasks.filter(
    (other) =>
      other.id !== task.id &&
      other.status === 'claimed' &&
      other.files.some((file) => task.files.includes(file)),
  );
}

function parse(argv) {
  const positional = [];
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        options[key] = true;
      } else {
        options[key] = next;
        i++;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, options };
}

function table(tasks) {
  if (!tasks.length) return 'No tasks.';
  const rows = tasks.map((task) => [
    task.id,
    task.status,
    task.owner || '-',
    task.track,
    task.title.length > 68 ? task.title.slice(0, 65) + '...' : task.title,
  ]);
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  return rows
    .map((row) => row.map((cell, column) => (column === row.length - 1 ? cell : cell.padEnd(widths[column]))).join('  '))
    .join('\n');
}

function list(state, options) {
  let tasks = state.tasks;
  if (options.track) tasks = tasks.filter((task) => task.track === String(options.track).toUpperCase());
  if (options.status) tasks = tasks.filter((task) => task.status === options.status);
  if (options.owner) tasks = tasks.filter((task) => task.owner === options.owner);
  if (options.ready) {
    tasks = tasks.filter(
      (task) => task.status === 'todo' && depsLeft(state, task).length === 0 && fileConflicts(state, task).length === 0,
    );
  }
  return tasks;
}

function summary(state) {
  const lines = [];
  const tracks = [...new Set(state.tasks.map((task) => task.track))];
  for (const track of tracks) {
    const tasks = state.tasks.filter((task) => task.track === track);
    const counts = STATUSES.map(
      (status) => status + ' ' + tasks.filter((task) => task.status === status).length,
    ).join('  ');
    lines.push('Track ' + track + '  ' + counts + '  / ' + tasks.length);
  }
  const active = state.tasks.filter((task) => task.status === 'claimed');
  if (active.length) {
    lines.push('');
    lines.push('In progress:');
    for (const task of active) lines.push('  ' + task.id + '  ' + task.owner + '  ' + task.title);
  }
  const blocked = state.tasks.filter((task) => task.status === 'blocked');
  if (blocked.length) {
    lines.push('');
    lines.push('Blocked:');
    for (const task of blocked) lines.push('  ' + task.id + '  ' + task.note);
  }
  return lines.join('\n');
}

function ready(state, options) {
  const tasks = list(state, { ready: true });
  if (options.json) return JSON.stringify(tasks, null, 2);
  return table(tasks);
}

function claim(state, id, options) {
  const task = find(state, id);
  const agent = options.agent;
  if (!agent) fail('claim needs --agent <name>.');
  if (task.status === 'done') fail(id + ' is already done.');
  if (task.status === 'claimed' && task.owner !== agent) fail(id + ' is claimed by ' + task.owner + '.');
  const left = depsLeft(state, task);
  if (left.length && !options.force) fail(id + ' is waiting on ' + left.join(', ') + '. Use --force to override.');
  const conflicts = fileConflicts(state, task);
  if (conflicts.length && !options.force) {
    fail(
      id +
        ' touches files owned by ' +
        conflicts.map((other) => other.id + ' (' + other.owner + ')').join(', ') +
        '. Use --force to override.',
    );
  }
  task.status = 'claimed';
  task.owner = agent;
  task.updated = now();
  return task;
}

function done(state, id, options) {
  const task = find(state, id);
  if (!options.commit) fail('done needs --commit <sha>.');
  if (task.status === 'done') fail(id + ' is already done.');
  if (task.owner && options.agent && task.owner !== options.agent) {
    fail(id + ' is owned by ' + task.owner + ', not ' + options.agent + '.');
  }
  task.status = 'done';
  task.commit = String(options.commit);
  task.updated = now();
  if (options.note) task.note = String(options.note);
  return task;
}

function block(state, id, options) {
  const task = find(state, id);
  if (!options.note) fail('block needs --note <reason>.');
  task.status = 'blocked';
  task.note = String(options.note);
  task.updated = now();
  return task;
}

function release(state, id) {
  const task = find(state, id);
  if (task.status === 'done') fail(id + ' is done; nothing to release.');
  task.status = 'todo';
  task.owner = null;
  task.updated = now();
  return task;
}

function main() {
  const { positional, options } = parse(process.argv.slice(2));
  const command = positional[0] || 'status';

  if (command === 'path') {
    process.stdout.write(statePath() + '\n');
    return;
  }
  if (command === 'reset') {
    if (!options.yes) fail('reset deletes the live tracker. Pass --yes.');
    const file = statePath();
    for (const target of [file, file + '.lock']) {
      try {
        fs.unlinkSync(target);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    process.stdout.write('Tracker reset: ' + file + '\n');
    return;
  }
  if (command === 'status') {
    process.stdout.write(summary(load()) + '\n');
    return;
  }
  if (command === 'list') {
    const state = load();
    const tasks = list(state, options);
    process.stdout.write((options.json ? JSON.stringify(tasks, null, 2) : table(tasks)) + '\n');
    return;
  }
  if (command === 'ready') {
    process.stdout.write(ready(load(), options) + '\n');
    return;
  }
  if (command === 'show') {
    const task = find(load(), positional[1]);
    process.stdout.write(JSON.stringify(task, null, 2) + '\n');
    return;
  }

  const id = positional[1];
  if (!id) fail(command + ' needs a task id.');
  const task = mutate((state) => {
    if (command === 'claim') return claim(state, id, options);
    if (command === 'done') return done(state, id, options);
    if (command === 'block') return block(state, id, options);
    if (command === 'release') return release(state, id);
    if (command === 'note') {
      const each = find(state, id);
      if (!options.note) fail('note needs --note <text>.');
      each.note = String(options.note);
      each.updated = now();
      return each;
    }
    return fail('Unknown command: ' + command);
  });
  process.stdout.write(task.id + '  ' + task.status + (task.owner ? '  ' + task.owner : '') + '  ' + task.title + '\n');
}

try {
  main();
} catch (error) {
  process.stderr.write(error.message + '\n');
  process.exit(1);
}
