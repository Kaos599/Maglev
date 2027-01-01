#!/usr/bin/env node
// node scripts/import-translations.js --sync es | --check-live es | --check
// Weblate's editable files never carry reliable review state. Only the hosted
// units endpoint supplies approvals, bound to the exact English and draft pair.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { XML } = require('expo/config-plugins');
const { flattenCatalog } = require('../utils/i18n/catalogs.ts');
const { sourceMessages, readJson, androidMessages, checkTargets, TARGET_FORMS } = require('./check-translation-batch');

const ROOT = path.join(__dirname, '..');
const RES = 'modules/maglev-engine/android/src/main/res';
const FOLDERS = { es: 'values-es', ko: 'values-ko', 'zh-Hans': 'values-b+zh+Hans', 'zh-Hant': 'values-b+zh+Hant', ja: 'values-ja' };
const COMPONENTS = { ui: 'app-ui', android: 'android' };
const json = (value) => JSON.stringify(value, null, 2) + '\n';

function digest(locale, kind, key, source, target) {
  return createHash('sha256').update(JSON.stringify([locale, kind, key, source, target])).digest('hex');
}

// https://docs.weblate.org/en/latest/api.html#units
// Fetch the entire approved set on every sync, so revocations cannot linger.
async function approvedRows(locale, request = fetch) {
  if (!Object.hasOwn(FOLDERS, locale)) throw new Error('Unknown language ' + locale);
  const language = locale.replace('-', '_');
  const records = { ui: Object.create(null), android: Object.create(null) };
  const ids = new Set();
  for (const [kind, component] of Object.entries(COMPONENTS)) {
    const translation = 'https://hosted.weblate.org/api/translations/maglev/' + component + '/' + language + '/';
    const endpoint = translation + 'units/';
    const pages = new Set();
    const keys = new Set();
    let total;
    let url = endpoint + '?q=state%3Aapproved&page_size=200';
    do {
      if (typeof url !== 'string' || !url.startsWith(endpoint + '?') || pages.has(url) ||
          new URL(url).searchParams.get('q') !== 'state:approved') throw new Error('Invalid Weblate page');
      pages.add(url);
      const result = await request(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
      if (!result.ok) throw new Error('Weblate ' + component + ' ' + locale + ' HTTP ' + result.status);
      const { results, next, count } = await result.json();
      if (count !== undefined) {
        if (!Number.isSafeInteger(count) || count < 0 || total !== undefined && total !== count) {
          throw new Error('Inconsistent Weblate count');
        }
        total = count;
      }
      if (!Array.isArray(results) || (next !== null && !next)) throw new Error('Incomplete Weblate page');
      for (const row of results) {
        const { id, source, target, context } = row;
        if (row.translation !== translation || row.language_code !== language) throw new Error('Wrong Weblate component or language');
        if (!Number.isSafeInteger(id) || id < 1 || typeof context !== 'string' || !context) throw new Error('Invalid Weblate unit');
        if (!Number.isInteger(row.state) || !['approved', 'translated', 'fuzzy', 'has_failing_check'].every(
          (field) => typeof row[field] === 'boolean')) throw new Error('Missing Weblate unit state');
        if (keys.has(context) || ids.has(id)) throw new Error('Duplicate Weblate unit ' + context);
        ids.add(id);
        keys.add(context);
        if (row.state !== 30 || row.approved !== true || row.translated !== true ||
            row.pending || row.fuzzy !== false || row.has_failing_check !== false) continue;
        if (![source, target].every((forms) => Array.isArray(forms) && forms.length &&
            forms.every((form) => typeof form === 'string' && form.trim()))) continue;
        records[kind][context] = { id, digest: digest(locale, kind, context, source, target) };
      }
      url = next;
    } while (url !== null);
    if (total !== undefined && keys.size !== total) throw new Error('Incomplete Weblate result set');
    records[kind] = Object.fromEntries(Object.keys(records[kind]).sort().map((key) => [key, records[kind][key]]));
  }
  return records;
}

function put(tree, key, text) {
  const names = key.split('.');
  const last = names.pop();
  let node = tree;
  for (const name of names) node = node[name] ??= Object.create(null);
  node[last] = text;
}

function resource(id, text) {
  const escape = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const [tag, name] = id.split('.');
  const content = tag === 'string' ? escape(text) : '\n' + Object.entries(text).map(([form, s]) =>
    '        <item quantity="' + form + '">' + escape(s) + '</item>\n').join('') + '    ';
  return '    <' + tag + ' name="' + name + '">' + content + '</' + tag + '>\n';
}

/** Derive both release catalogs together. No partially reviewed sensitive decision can enable a language. */
function releaseFiles(locale, source, draft, records) {
  const english = sourceMessages(source, 'current English');
  const flat = flattenCatalog(readJson(draft.ui, 'draft UI'));
  const native = androidMessages(draft.android, 'draft Android');
  const matched = { ui: Object.create(null), android: Object.create(null) };
  const tree = Object.create(null);
  let xml = '<resources>\n';
  for (const kind of Object.keys(COMPONENTS)) {
    const android = kind === 'android';
    for (const [id, source] of english[kind]) {
      const key = android ? id.split('.')[1] : id;
      if (!Object.hasOwn(records[kind], key)) continue;
      const approval = records[kind][key];
      const plural = typeof source !== 'string';
      const forms = TARGET_FORMS[locale];
      const target = android ? native.get(id) : plural
        ? Object.fromEntries(forms.map((form) => [form, flat[id + '_' + form]])) : flat[id];
      const before = plural ? [source.one, source.other] : [source];
      const after = plural ? forms.map((form) => target?.[form]) : [target];
      if (![...before, ...after].every((text) => typeof text === 'string')) continue;
      const displayed = (values) => android ? values.map(XML.unescapeAndroidString) : values;
      if (!Number.isSafeInteger(approval.id) || approval.id < 1 ||
          approval.digest !== digest(locale, kind, key, displayed(before), displayed(after))) continue;
      matched[kind][id] = { source, target };
      if (android) xml += resource(id, target);
      else if (plural) for (const form of forms) put(tree, id + '_' + form, target[form]);
      else put(tree, id, target);
    }
  }
  const complete = [...english.groups.values()].every((members) =>
    members.every(({ kind, id }) => Object.hasOwn(matched[kind], id)));
  const enabled = complete && Object.keys(matched.ui).length > 0;
  if (!enabled) return { enabled, ui: '{}\n', android: '<resources/>\n' };
  const ui = json(tree);
  const android = xml + '</resources>\n';
  checkTargets(english, matched, locale, ui, android);
  return { enabled, ui, android };
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

/** Verify tracked release files offline, or compare/replace one complete locale with current hosted approvals. */
async function checkReviewed(mode = '--check', selected) {
  const source = { ui: read('locales/en.json'), android: read(RES + '/values/strings.xml') };
  const updates = new Map();
  const languages = [];
  const live = selected && await approvedRows(selected);
  for (const [locale, folder] of Object.entries(FOLDERS)) {
    const receipt = 'reviewed/approved/' + locale + '.json';
    const exists = fs.existsSync(path.join(ROOT, receipt));
    const records = selected === locale ? live : exists ? readJson(read(receipt), receipt) : { ui: {}, android: {} };
    const content = Object.keys(records.ui).length || Object.keys(records.android).length ? json(records) : null;
    if (exists || content) updates.set(receipt, content);
    const draft = { ui: read('locales/' + locale + '.json'), android: read(RES + '/' + folder + '/strings.xml') };
    const release = releaseFiles(locale, source, draft, records);
    if (release.enabled) languages.push(locale);
    updates.set('reviewed/locales/' + locale + '.json', release.ui);
    updates.set('reviewed/android/' + folder + '/strings.xml', release.android);
  }
  updates.set('reviewed/languages.json', json(languages));
  for (const [file, content] of updates) {
    const absolute = path.join(ROOT, file);
    if ((fs.existsSync(absolute) ? read(file) : null) === content) continue;
    if (mode !== '--sync') throw new Error('Stale reviewed translations: ' + file);
    if (content === null) fs.unlinkSync(absolute);
    else {
      fs.mkdirSync(path.dirname(absolute), { recursive: true });
      fs.writeFileSync(absolute, content);
    }
  }
  console.log('  ok   Reviewed languages: ' + (languages.join(', ') || 'English only'));
}

module.exports = { approvedRows, releaseFiles, checkReviewed };
if (require.main === module) {
  const [mode, selected, ...extra] = process.argv.slice(2);
  if (extra.length || !(mode === '--check' && !selected ||
      ['--sync', '--check-live'].includes(mode) && Object.hasOwn(FOLDERS, selected))) {
    console.error('Usage: node scripts/import-translations.js --check | --sync <locale> | --check-live <locale>');
    process.exitCode = 1;
  } else checkReviewed(mode, selected).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
