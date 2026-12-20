#!/usr/bin/env node
/**
 * Share one checkout's node_modules with another worktree, package by package.
 *
 * A whole-directory symlink is not used: node_modules contains relative links into
 * the repository (maglev-engine -> ../modules/maglev-engine), and through a symlinked
 * node_modules those resolve inside the checkout that owns the real directory. Every
 * entry is mirrored instead, so in-repo links point at the worktree that is asking.
 *
 * It never deletes anything: a real node_modules is renamed to
 * node_modules.bak.<timestamp> before the mirror is made. It refuses when
 * package-lock.json differs, because the two trees would not match.
 *
 *   node scripts/share-node-modules.js --target ../wt-1234
 *   node scripts/share-node-modules.js --target ../wt-1234 --replace
 */
'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function fail(message) {
  process.stderr.write(message + '\n');
  process.exit(1);
}

function hash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function exists(entry) {
  try {
    fs.lstatSync(entry);
    return true;
  } catch {
    return false;
  }
}

function isUnder(child, parent) {
  return child === parent || child.startsWith(parent + path.sep);
}

function parse(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      options[key] = true;
    } else {
      options[key] = next;
      i++;
    }
  }
  return options;
}

const options = parse(process.argv.slice(2));
const target = path.resolve(options.target || process.cwd());
const targetLock = path.join(target, 'package-lock.json');
if (!fs.existsSync(targetLock)) fail('No package-lock.json in ' + target + '.');

let source = options.source ? path.resolve(options.source) : null;
if (!source) {
  try {
    const listing = execFileSync('git', ['worktree', 'list', '--porcelain'], {
      cwd: target,
      encoding: 'utf8',
    });
    const first = listing.split('\n').find((line) => line.startsWith('worktree '));
    source = first.slice('worktree '.length);
  } catch {
    fail('Pass --source <checkout> when the target is not a git worktree.');
  }
}

const sourceModules = path.join(source, 'node_modules');
const targetModules = path.join(target, 'node_modules');
if (!fs.existsSync(sourceModules)) fail('No node_modules in ' + source + '.');

const sourceLock = path.join(source, 'package-lock.json');
if (fs.existsSync(sourceLock) && hash(sourceLock) !== hash(targetLock) && !options.force) {
  fail(
    'package-lock.json differs between ' + target + ' and ' + source + '.\n' +
      'Install in the worktree (its own copy), or pass --force if the trees are known compatible.',
  );
}

let stat = null;
try {
  stat = fs.lstatSync(targetModules);
} catch {
  // Missing: mirror it below.
}

if (stat) {
  if (stat.isSymbolicLink()) {
    if (!options.replace) {
      fail(
        targetModules + ' is a whole-directory symlink, which breaks in-repo links like maglev-engine.\n' +
          'Pass --replace to convert it to a per-package mirror.',
      );
    }
    fs.unlinkSync(targetModules);
  } else if (!stat.isDirectory()) {
    fail(targetModules + ' is not a directory.');
  } else {
    const entries = fs.readdirSync(targetModules);
    const links = entries.filter((entry) => {
      try {
        return fs.lstatSync(path.join(targetModules, entry)).isSymbolicLink();
      } catch {
        return false;
      }
    });
    if (entries.length && links.length < entries.length * 0.9) {
      if (!options.replace) {
        fail(targetModules + ' is a real install. Pass --replace to move it aside (it is renamed, never deleted).');
      }
      const backup = targetModules + '.bak.' + Date.now();
      fs.renameSync(targetModules, backup);
      console.log('Moved the old tree to ' + backup + '. Delete it when the mirror works.');
    }
  }
}

fs.mkdirSync(targetModules, { recursive: true });

let linked = 0;
let kept = 0;
for (const entry of fs.readdirSync(sourceModules)) {
  const from = path.join(sourceModules, entry);
  const to = path.join(targetModules, entry);
  if (exists(to)) {
    kept++;
    continue;
  }
  let real = from;
  try {
    real = fs.realpathSync(from);
  } catch {
    // A broken source link is mirrored as it is.
  }
  let linkTo = from;
  if (isUnder(real, source) && !isUnder(real, sourceModules)) {
    // An in-repo package (maglev-engine): point at this worktree's own copy.
    const inTarget = path.join(target, real.slice(source.length));
    if (fs.existsSync(inTarget)) linkTo = inTarget;
  }
  fs.symlinkSync(linkTo, to, 'dir');
  linked++;
}

console.log(
  'Shared ' + linked + ' entries into ' + targetModules + ' from ' + sourceModules +
    (kept ? ' (' + kept + ' already present)' : '') + '.',
);
