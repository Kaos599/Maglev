#!/usr/bin/env node
// Exercise the same preference and locale resolver that the copy trees call at startup.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

async function main() {
  const { resolveAppLanguage, pickCatalogLocale, uiLocale, formatLocale } = await import('../utils/i18n/locale.ts');
  const available = ['en', 'es', 'zh-Hans', 'zh-Hant'];
  assert.equal(resolveAppLanguage('system', 'es_MX', available), 'es');
  assert.equal(resolveAppLanguage('en', 'es-MX', available), 'en');
  assert.equal(resolveAppLanguage('unknown', 'es-MX', available), 'es');
  assert.equal(resolveAppLanguage('system', 'es-MX'), 'en');
  assert.equal(resolveAppLanguage('system', null, available), 'en');
  assert.equal(resolveAppLanguage('system', 'x', available), 'en');
  assert.equal(pickCatalogLocale('zh-Hant-CN', available), 'zh-Hant');
  assert.equal(pickCatalogLocale('zh_Hans_TW', available), 'zh-Hans');
  assert.equal(pickCatalogLocale('zh-CN-u-nu-hanidec', available), 'zh-Hans');
  assert.equal(pickCatalogLocale('zh-SG', available), 'zh-Hans');
  assert.equal(pickCatalogLocale('zh-TW', ['en', 'zh-Hans']), 'en');
  assert.equal(pickCatalogLocale('zh-HK', available), 'zh-Hant');
  assert.equal(pickCatalogLocale('zh', available), 'en');
  assert.equal(pickCatalogLocale('es-MX', ['en', 'es', 'es-MX']), 'es-MX');
  assert.equal(uiLocale(), 'en');
  assert.equal(formatLocale(), 'en-US');
  console.log('  ok   App choice, system locale, script matching and English fallback');
  const { reviewChanges } = require('./catalog-changes.js');
  const before = { queue: { keep: 'Keep', remove: 'Remove', gone: 'Old', count_one: '{{count}} task', count_other: '{{count}} tasks' } };
  const now = { queue: { count_other: '{{count}} downloads', new: 'Start', keep: 'Keep', count_one: '{{count}} task', remove: 'Delete' } };
  const approved = { queue: { keep: 'Conservar', remove: 'Quitar', gone: 'Viejo', count_one: '{{count}} tarea', count_many: '{{count}} tareas' } };
  const delta = reviewChanges(before, now, approved);
  assert.deepEqual(delta.added, ['queue.new']);
  assert.deepEqual(delta.changed, ['queue.count', 'queue.remove']);
  assert.deepEqual(delta.retired, ['queue.gone']);
  assert.deepEqual(Object.entries(delta.reusable), [['queue.keep', 'Conservar']]);
  assert.deepEqual(reviewChanges(now, now, {}).changed, []);
  assert.deepEqual(reviewChanges({}, now, {}).added, ['queue.count', 'queue.keep', 'queue.new', 'queue.remove']);
  assert.throws(() => reviewChanges(now, now, { queue: { keep: 'Keep {{name}}' } }), /queue.keep/);
  assert.throws(() => reviewChanges(now, now, { queue: { count_other: 'Tasks' } }), /queue.count/);
  assert.throws(() => reviewChanges(now, now, { queue: { keep: 'Keep {{bad-name}}' } }), /queue.keep/);
  assert.throws(() => reviewChanges(now, now, { queue: { keep: 'Keep {{name}' } }), /queue.keep/);
  assert.equal(reviewChanges(now, now, { queue: { keep: '  ' } }).reusable['queue.keep'], undefined);
  console.log('  ok   Only unchanged reviewed messages with matching placeholders are reusable');
  execFileSync(process.execPath, [path.join(__dirname, 'export-catalog.js'), '--check'], { stdio: 'inherit' });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
