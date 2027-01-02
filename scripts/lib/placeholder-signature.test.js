const assert = require('node:assert/strict');
const { reviewChanges } = require('../catalog-changes.js');

function runPlaceholderSignatureTests() {
  const source = {
    queue: {
      title: '{{name}} by {{owner}}',
      items_one: '{{name}}: {{count}} item for {{name}}',
      items_other: '{{count}} items for {{name}}',
    },
  };
  assert.deepEqual({ ...reviewChanges(source, source, source).reusable }, {
    'queue.title': source.queue.title,
    'queue.items_one': source.queue.items_one,
    'queue.items_other': source.queue.items_other,
  });

  const approved = {
    queue: {
      title: '{{ owner }}: {{name}} ({{name}})',
      items_one: '{{count}} A, {{name}}',
      items_other: '{{name}} B {{count}}, {{count}}',
      items_many: '{{name}} C {{count}}, {{name}}',
    },
  };
  assert.deepEqual({ ...reviewChanges(source, source, approved).reusable }, {
    'queue.title': approved.queue.title,
    'queue.items_one': approved.queue.items_one,
    'queue.items_other': approved.queue.items_other,
    'queue.items_many': approved.queue.items_many,
  });

  for (const invalid of ['{{name}} C {{name}}', '{{count}} C {{name}} by {{owner}}']) {
    assert.throws(() => reviewChanges(source, source, { queue: { items_many: invalid } }), /Check placeholders for queue\.items_many/);
  }
  assert.throws(() => reviewChanges(source, source, { queue: { title: '{{name}} by {{owner-name}}' } }),
    /Malformed placeholder in queue\.title/);
  assert.throws(() => reviewChanges(source, source, { queue: { items_one: '{{count}} {{name}' } }),
    /Malformed placeholder in queue\.items_one/);
}

module.exports = { runPlaceholderSignatureTests };

if (require.main === module) {
  runPlaceholderSignatureTests();
  console.log('  ok   Catalog review validates named placeholders across message forms');
}
