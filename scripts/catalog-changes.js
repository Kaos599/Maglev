#!/usr/bin/env node
// node scripts/catalog-changes.js previous-en.json [approved-target.json]
// Compare against the English source paired with an approved export, never a newer draft.
const fs = require('node:fs');
const path = require('node:path');
const { flattenCatalog } = require('../utils/i18n/catalogs.ts');

const pluralSuffix = /_(?:zero|one|two|few|many|other)$/;

/** Compare plural forms as one message. A change to any form reopens the entire translation. */
function messages(flat) {
  const groups = new Map();
  for (const id of Object.keys(flat).sort()) {
    const base = id.replace(pluralSuffix, '');
    const plural = id !== base && Object.hasOwn(flat, base + '_one') && Object.hasOwn(flat, base + '_other');
    const key = plural ? base : id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push([id, flat[id]]);
  }
  return groups;
}

/** Compare names independently of word order and reject broken markup. */
function variables(text, id) {
  const token = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;
  if (/[{}]/.test(text.replace(token, ''))) throw new Error('Malformed placeholder in ' + id);
  return [...text.matchAll(token)].map((m) => m[1]).sort().join(',');
}

/** Return work for reviewers and the still-current subset of a previously approved target. */
function reviewChanges(previous, current, approved = {}) {
  const before = messages(flattenCatalog(previous));
  const source = flattenCatalog(current);
  const after = messages(source);
  const added = [], changed = [], retired = [];
  const unchanged = new Set();
  for (const [key, forms] of after) {
    if (!before.has(key)) added.push(key);
    else if (JSON.stringify(before.get(key)) !== JSON.stringify(forms)) changed.push(key);
    else unchanged.add(key);
  }
  for (const key of before.keys()) if (!after.has(key)) retired.push(key);

  const reusable = Object.create(null);
  for (const [id, text] of Object.entries(flattenCatalog(approved))) {
    const base = id.replace(pluralSuffix, '');
    const plural = id !== base && after.get(base)?.length > 1;
    const key = plural ? base : id;
    if (!unchanged.has(key) || !text.trim()) continue;
    const english = source[plural ? base + '_other' : id];
    if (english === undefined) continue;
    if (variables(english, id) !== variables(text, id)) throw new Error('Check placeholders for ' + id);
    reusable[id] = text;
  }
  return { added, changed, retired, reusable };
}

module.exports = { reviewChanges };

if (require.main === module) {
  const [previous, approved] = process.argv.slice(2);
  if (!previous) throw new Error('Pass the previous English JSON file and optionally its approved translation.');
  const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
  const current = read(path.join(__dirname, '../locales/en.json'));
  console.log(JSON.stringify(reviewChanges(read(previous), current, approved ? read(approved) : {}), null, 2));
}
