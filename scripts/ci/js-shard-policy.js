'use strict';

// Docs-only dev PRs skip models, host Rust and APKs, so JS can be on the
// critical path. Other events keep one runner until measurements justify more.
function choose({ event, base, code }) {
  return event === 'pull_request' && base === 'dev' && code === 'false' ? [1, 2] : [1];
}

if (require.main === module) {
  const value = choose({ event: process.env.JS_EVENT, base: process.env.JS_BASE, code: process.env.JS_CODE });
  console.log('matrix=' + JSON.stringify(value));
}
module.exports = choose;
