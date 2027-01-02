#!/usr/bin/env node
// Exercise the same preference and locale resolver that the copy trees call at startup.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

async function main() {
  const { mergeLanguage, resolveAppLanguage, pickCatalogLocale, uiLocale, formatLocale } = await import('../utils/i18n/locale.ts');
  const available = ['en', 'es', 'zh-Hans', 'zh-Hant'];
  assert.equal(resolveAppLanguage('system', 'es_MX', available), 'es');
  assert.equal(resolveAppLanguage('en', 'es-MX', available), 'en');
  assert.equal(resolveAppLanguage('unknown', 'es-MX', available), 'es');
  assert.equal(resolveAppLanguage('system', 'es-MX', ['en']), 'en');
  assert.equal(resolveAppLanguage('system', 'fr-FR'), 'en', 'a language Maglev lacks falls back to English');
  const places = (android, agreed) => ({ phone: 'en', android, agreed });
  assert.deepEqual(mergeLanguage('en', places('system', null)), { choice: 'en', tell: true }, 'an older choice reaches a phone that never heard of it');
  assert.deepEqual(mergeLanguage('en', places('system', 'en')), { choice: 'system', tell: true }, 'a change in the phone settings is newer');
  assert.deepEqual(mergeLanguage('system', places('en', 'en')), { choice: 'system', tell: true }, 'a choice cut short by a restart is finished');
  assert.deepEqual(mergeLanguage('en', places(null, 'en')), { choice: 'en', tell: false }, 'nothing to do on an older Android');
  assert.deepEqual(mergeLanguage('en', null), { choice: 'en', tell: false });
  assert.equal(resolveAppLanguage('system', null, available), 'en');
  assert.equal(resolveAppLanguage('system', 'x', available), 'en');
  assert.equal(pickCatalogLocale('zh-Hant-CN', available), 'zh-Hant');
  assert.equal(pickCatalogLocale('zh_Hans_TW', available), 'zh-Hans');
  assert.equal(pickCatalogLocale('zh-CN-u-nu-hanidec', available), 'zh-Hans');
  assert.equal(pickCatalogLocale('zh-SG', available), 'zh-Hans');
  assert.equal(pickCatalogLocale('zh-TW', ['en', 'zh-Hans']), 'en');
  assert.equal(pickCatalogLocale('zh-HK', available), 'zh-Hant');
  assert.equal(pickCatalogLocale('zh', available), 'zh-Hans');
  assert.equal(pickCatalogLocale('zh-MO', available), 'zh-Hant');
  assert.equal(pickCatalogLocale('zh-Hant-HK', available), 'zh-Hant');
  assert.equal(pickCatalogLocale('es-MX', ['en', 'es', 'es-MX']), 'es-MX');
  assert.equal(uiLocale(), 'en');
  assert.equal(formatLocale(), 'en-US');
  console.log('  ok   App choice, system locale, script matching and English fallback');
  const { formatGroupedNumber, formatDateTime, formatDate, formatTime } = await import('../utils/i18n/locale.ts');
  const expectedNumber = new Intl.NumberFormat(formatLocale());
  for (const n of [0, 1, -42, 1234, 9876543.21]) {
    assert.equal(formatGroupedNumber(n), expectedNumber.format(n));
  }
  const epoch = new Date(0);
  const sample = new Date(2026, 1, 3, 14, 5, 9);
  const invalid = new Date(NaN);
  assert.equal(formatDateTime(epoch), epoch.toLocaleString());
  assert.equal(formatDate(epoch), epoch.toLocaleDateString());
  assert.equal(formatTime(epoch), epoch.toLocaleTimeString());
  assert.equal(formatDateTime(sample, {}), sample.toLocaleString(undefined, {}));
  assert.equal(formatDate(sample, {}), sample.toLocaleDateString(undefined, {}));
  assert.equal(formatTime(sample, {}), sample.toLocaleTimeString(undefined, {}));
  const dateOpts = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' };
  const dateOptsReordered = { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short', hour: undefined };
  const timeOpts = { hour: 'numeric', minute: '2-digit' };
  const dateTimeOpts = { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' };
  assert.equal(formatDate(sample, dateOpts), sample.toLocaleDateString(undefined, dateOpts));
  assert.equal(formatDate(sample, dateOptsReordered), sample.toLocaleDateString(undefined, dateOpts));
  assert.equal(formatTime(sample, timeOpts), sample.toLocaleTimeString(undefined, timeOpts));
  assert.equal(formatDateTime(sample, dateTimeOpts), sample.toLocaleString(undefined, dateTimeOpts));
  assert.equal(formatDateTime(sample, { timeZone: 'UTC' }), sample.toLocaleString(undefined, { timeZone: 'UTC' }));
  assert.equal(formatDateTime(sample, { dateStyle: 'medium' }), sample.toLocaleString(undefined, { dateStyle: 'medium' }));
  assert.equal(formatDateTime(invalid), 'Invalid Date');
  assert.equal(formatDate(invalid), 'Invalid Date');
  assert.equal(formatTime(invalid), 'Invalid Date');
  const { createApp } = require('./lib/render-screen');
  const android = { phone: 'en-US', android: 'en', agreed: 'en' };
  const regional = createApp({
    stubs: {
      expo: {
        __esModule: true,
        requireOptionalNativeModule: () => ({
          appLanguage: () => ({ ...android }),
          setAppLanguage: () => {},
          forgetStartLink: () => {},
        }),
      },
    },
  });
  const regionalLocale = regional.use('utils/i18n/locale');
  assert.equal(regionalLocale.formatDate(sample), sample.toLocaleDateString('en-US'));
  assert.equal(regionalLocale.formatDateTime(sample), sample.toLocaleString('en-US'));
  assert.equal(regionalLocale.formatTime(sample), sample.toLocaleTimeString('en-US'));
  android.phone = 'en-GB';
  regionalLocale.readLanguagePlaces();
  assert.equal(regionalLocale.formatDate(sample), sample.toLocaleDateString('en-GB'));
  assert.equal(regionalLocale.formatDateTime(sample), sample.toLocaleString('en-GB'));
  assert.equal(regionalLocale.formatTime(sample), sample.toLocaleTimeString('en-GB'));
  const { formatPlural } = await import('../utils/i18n/format.ts');
  const items = { one: '{{count}} item', other: '{{count}} items' };
  assert.equal(formatPlural(items, 'en', 1000, { count: '1,000' }), '1,000 items');
  assert.equal(formatPlural(items, 'en', 1, { count: '01' }), '01 item');
  assert.equal(formatPlural(items, 'en', 2, { count: 1 }), '2 items');
  const { localise } = await import('../utils/i18n/defineCopy.ts');
  const { plural } = await import('../utils/i18n/messages.ts');
  const { pluralCategory } = await import('../utils/i18n/pluralRules.ts');
  const source = { items: plural(items) };
  const render = (locale, translations) => localise('test', source, translations, [], locale).items;
  assert.equal(render('zh-Hans', {})(1), '1 item');
  assert.equal(render('zh-Hans', { 'test.items_other': '{{count}} [target]' })(1), '1 [target]');
  assert.equal(render('zh-Hans', { 'test.items_other': '  ' })(1), '1 item');
  assert.equal(render('es', { 'test.items_other': '{{count}} [target]' })(1), '1 item');
  assert.equal(render('es', { 'test.items_many': '{{count}} [million]' })(1000000), '1000000 [million]');
  assert.equal(render('es', { 'test.items_one': '{{count}} [one]' })(2), '2 items');
  assert.deepEqual([0, 1, -1, 1.5, 1000000, 2000000].map(n => pluralCategory('es-MX', n)),
    ['other', 'one', 'one', 'other', 'many', 'many']);
  assert.equal(pluralCategory('zh-Hans', 1), 'other');
  assert.equal(pluralCategory('constructor', 1), 'other');
  require('./lib/placeholder-signature.test.js').runPlaceholderSignatureTests();
  await require('./lib/translation-batch.test.js').runTranslationBatchTests();
  await require('./lib/weblate.test.js').runWeblateTests();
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
  assert.equal(reviewChanges(now, now, { queue: { keep: '\u200B' } }).reusable['queue.keep'], undefined);
  assert.equal(render('zh-Hans', { 'test.items_other': '\u200B' })(1), '1 item');
  console.log('  ok   Only unchanged reviewed messages with matching placeholders are reusable');
  require('./test-language-resources');
  execFileSync(process.execPath, [path.join(__dirname, 'export-catalog.js'), '--check'], { stdio: 'inherit' });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
