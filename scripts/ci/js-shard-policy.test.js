'use strict';
const assert = require('node:assert/strict');
const choose = require('./js-shard-policy');

assert.deepEqual(choose({ event: 'pull_request', base: 'dev', code: 'false' }), [1, 2]);
for (const context of [
  { event: 'pull_request', base: 'dev', code: 'true' },
  { event: 'pull_request', base: 'dev', code: '' },
  { event: 'pull_request', base: 'main', code: 'false' },
  { event: 'push', base: '', code: 'false' },
  { event: 'schedule', base: '', code: 'true' },
  { event: 'workflow_dispatch', base: '', code: 'false' },
]) assert.deepEqual(choose(context), [1]);
console.log('JS workers are split only when the docs-only dev PR skips native and models');
