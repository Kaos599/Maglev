#!/usr/bin/env node
/**
 * Point a worktree at another checkout's node_modules instead of installing a
 * second copy. The default source is the repository's main worktree.
 *
 * It never deletes anything: a real node_modules is renamed to
 * node_modules.bak.<timestamp> before the link is made. It refuses when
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
  // Missing: link it below.
}

if (stat) {
  if (stat.isSymbolicLink()) {
    const current = path.resolve(target, fs.readlinkSync(targetModules));
    if (current === sourceModules) {
      console.log('Already shared: ' + targetModules + ' -> ' + sourceModules);
      process.exit(0);
    }
    if (!options.replace) fail(targetModules + ' links to ' + current + '. Pass --replace to repoint it.');
    fs.unlinkSync(targetModules);
  } else if (stat.isDirectory()) {
    // Some worktrees share package by package: node_modules/<pkg> -> main checkout.
    const entries = fs.readdirSync(targetModules);
    const links = entries.filter((entry) => {
      try {
        return fs.lstatSync(path.join(targetModules, entry)).isSymbolicLink();
      } catch {
        return false;
      }
    });
    if (entries.length && links.length >= entries.length * 0.9) {
      console.log('Already shares ' + sourceModules + ' through entry symlinks: ' + targetModules);
      process.exit(0);
    }
    if (!options.replace) {
      fail(targetModules + ' is a real directory. Pass --replace to move it aside (it is renamed, never deleted).');
    }
    const backup = targetModules + '.bak.' + Date.now();
    fs.renameSync(targetModules, backup);
    console.log('Moved the old tree to ' + backup + '. Delete it when the shared link works.');
  }
}

fs.symlinkSync(sourceModules, targetModules, 'dir');
console.log('Shared: ' + targetModules + ' -> ' + sourceModules);
