'use strict';

const assert = require('node:assert/strict');
const { createRequire } = require('node:module');

const requireFromExpo = createRequire(require.resolve('@expo/config-plugins'));
const requireFromXcode = createRequire(requireFromExpo.resolve('xcode'));
const simplePlist = requireFromXcode('simple-plist');
const requireFromSimplePlist = createRequire(requireFromXcode.resolve('simple-plist'));
const plist = requireFromSimplePlist('plist');

const value = {
  _XCCurrentVersionName: 'Model & Data.xcdatamodel',
  settings: { enabled: true, values: [1, 'Résumé <v2>'] },
  date: new Date('2026-01-02T03:04:05Z'),
};
const xml = plist.build(value);
assert.deepEqual(plist.parse(xml), value);
assert.deepEqual(simplePlist.parse(Buffer.from(xml)), value);
assert.deepEqual(simplePlist.parse(simplePlist.stringify(value)), value);
assert.deepEqual(simplePlist.parse(simplePlist.bplistCreator(value)), value);
console.log('plist parse/build and the xcode simple-plist XML and binary paths passed');
