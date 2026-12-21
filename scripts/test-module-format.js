#!/usr/bin/env node
// No CommonJS .js file inside a "type": "module" package.
// React Native's CLI require()s react-native.config.js. In a "type": "module" package that
// file loads as ESM, module.exports is ignored, and the native module is not autolinked.
// A config that must stay CommonJS is .cjs (the CLI looks for react-native.config.cjs too).
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === 'node_modules' || e.name === '.git') return [];
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
const esmPackages = walk(root).filter((f) => path.basename(f) === 'package.json' && JSON.parse(fs.readFileSync(f, 'utf8')).type === 'module');
for (const pkg of esmPackages) {
  for (const f of walk(path.dirname(pkg)).filter((f) => f.endsWith('.js'))) {
    const src = fs.readFileSync(f, 'utf8');
    assert(!/\bmodule\.exports\b|\bexports\.[A-Za-z_$]|\brequire\s*\(/.test(src), `${path.relative(root, f)} is CommonJS inside a "type": "module" package: rename it to .cjs`);
  }
}
console.log('module format: all assertions passed');
