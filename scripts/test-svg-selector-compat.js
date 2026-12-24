'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');

const svg = path.dirname(require.resolve('react-native-svg/package.json'));
const cssPath = path.join(svg, 'lib/commonjs/css/css.js');
const cssRequire = createRequire(cssPath);
const cssModule = { exports: {} };
// Run the actual SVG CSS inliner without importing React Native in Node.
new Function('require', 'exports', fs.readFileSync(cssPath, 'utf8'))(
  (name) => name === 'react-native-svg' ? { camelCase: (value) => value } : cssRequire(name),
  cssModule.exports,
);
function element(tag, props, children = []) {
  const node = { tag, props, children, parent: null };
  for (const child of children) if (typeof child !== 'string') child.parent = node;
  return node;
}
const active = element('path', { class: 'active' });
const other = element('path', {});
const group = element('g', { id: 'icons' }, [active, other]);
const doc = element('svg', {}, [
  element('style', {}, ['#icons > path.active { fill: red }']),
  group,
]);
assert.equal(cssModule.exports.inlineStyles(doc), doc);
assert.equal(active.style.fill, 'red');
assert.equal(other.style?.fill, undefined);

const selectRequire = createRequire(cssRequire.resolve('css-select'));
const { Element } = selectRequire('domhandler');
const leaf = new Element('path', { class: 'active' });
const sibling = new Element('path', {});
const parent = new Element('g', { id: 'icons' }, [leaf, sibling]);
leaf.parent = sibling.parent = parent;
leaf.next = sibling;
sibling.prev = leaf;
const select = cssRequire('css-select');
assert.deepEqual(select.selectAll('#icons > path.active', [parent, leaf]), [leaf]);
assert.equal(select.selectOne('path.active + path', [parent]), sibling);
console.log('SVG inline CSS and css-select default adapter passed on ' + process.version);
