#!/usr/bin/env node
// node scripts/import-translations.js --write | --check | --sync es | --check-live es
// Builds the translations the app ships, in release-languages/, from three inputs:
//   the AI draft (locales/*.json and values-*/strings.xml, which Weblate edits),
//   what Weblate says about it (release-languages/weblate/, read from its units endpoint because its files carry no state),
//   and the English each draft message was translated from (release-languages/drafted.json).
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { unescapeAndroid } = require('./lib/placeholder-signature');
const { flattenCatalog, hasVisibleText } = require('../utils/i18n/catalogs.ts');
const { sourceMessages, readJson, androidMessages, checkTargets, placeholderSignature, TARGET_FORMS } = require('./check-translation-batch');

const ROOT = path.join(__dirname, '..');
const RES = 'modules/maglev-engine/android/src/main/res';
const FOLDERS = { es: 'values-es', ko: 'values-ko', 'zh-Hans': 'values-b+zh+Hans', 'zh-Hant': 'values-b+zh+Hant', ja: 'values-ja' };
const COMPONENTS = { ui: 'app-ui', android: 'android' };
const OUT = 'release-languages';
const LOCALES = Object.keys(FOLDERS);
// A language leaves Experimental when every message is approved and someone has gone through its screens on a phone.
const CHECKED_ON_PHONE = [];
// Languages taken back from every build. A saved pick of one follows the phone again.
const WITHDRAWN = [];
// Everything approved, and everything the draft must not ship: "Needs editing", empty, or failing one of Weblate's checks.
// https://docs.weblate.org/en/latest/user/search.html
const LIVE_QUERY = 'state:approved OR state:<translated OR has:check';
const json = (value) => JSON.stringify(value, null, 2) + '\n';

function digest(locale, kind, key, source, target) {
  return createHash('sha256').update(JSON.stringify([locale, kind, key, source, target])).digest('hex');
}

// https://docs.weblate.org/en/latest/api.html#units
// Fetch the whole set on every sync, so a withdrawn approval or a cleared "Needs editing" cannot linger.
async function liveRows(locale, request = fetch) {
  if (!Object.hasOwn(FOLDERS, locale)) throw new Error('Unknown language ' + locale);
  const language = locale.replace('-', '_');
  const approved = { ui: Object.create(null), android: Object.create(null) };
  const held = { ui: [], android: [] };
  const ids = new Set();
  for (const [kind, component] of Object.entries(COMPONENTS)) {
    const translation = 'https://hosted.weblate.org/api/translations/maglev/' + component + '/' + language + '/';
    const endpoint = translation + 'units/';
    const pages = new Set();
    const keys = new Set();
    let total;
    let url = endpoint + '?' + new URLSearchParams({ q: LIVE_QUERY, page_size: '200' });
    do {
      if (typeof url !== 'string' || !url.startsWith(endpoint + '?') || pages.has(url) ||
          new URL(url).searchParams.get('q') !== LIVE_QUERY) throw new Error('Invalid Weblate page');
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
        if (row.has_failing_check || row.fuzzy || row.state < 20) {
          held[kind].push(context);
          continue;
        }
        if (row.state !== 30 || row.approved !== true || row.translated !== true ||
            row.pending || row.fuzzy !== false || row.has_failing_check !== false) continue;
        if (![source, target].every((forms) => Array.isArray(forms) && forms.length &&
            forms.every((form) => typeof form === 'string' && form.trim()))) continue;
        approved[kind][context] = { id, digest: digest(locale, kind, context, source, target) };
      }
      url = next;
    } while (url !== null);
    if (total !== undefined && keys.size !== total) throw new Error('Incomplete Weblate result set');
    approved[kind] = Object.fromEntries(Object.keys(approved[kind]).sort().map((key) => [key, approved[kind][key]]));
    held[kind].sort();
  }
  return { approved, held };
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

const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 8);
const sourceForms = (source) => typeof source === 'string' ? [source] : [source.one, source.other];

/** Every message of one draft, with its complete forms, or undefined where the draft lacks it. */
function draftMessages(locale, english, draft) {
  const flat = flattenCatalog(readJson(draft.ui, 'draft UI'));
  const native = androidMessages(draft.android, 'draft Android');
  const messages = { ui: new Map(), android: new Map() };
  for (const kind of Object.keys(COMPONENTS)) {
    for (const [id, source] of english[kind]) {
      const plural = typeof source !== 'string';
      const forms = TARGET_FORMS[locale];
      const target = kind === 'android' ? native.get(id) : plural
        ? Object.fromEntries(forms.map((form) => [form, flat[id + '_' + form]])) : flat[id];
      const texts = plural ? forms.map((form) => target?.[form]) : [target];
      if (texts.every((text) => typeof text === 'string' && hasVisibleText(text))) messages[kind].set(id, { target, texts });
    }
  }
  return messages;
}

/**
 * Remember which English each draft was made from. One row per message: the English now, then one cell per language with
 * the draft's hash. A cell that ends in !hash was made from that older English. It stays so until the draft's text changes.
 */
function draftedFrom(english, drafts, before) {
  const next = {};
  for (const kind of Object.keys(COMPONENTS)) {
    next[kind] = {};
    for (const id of [...english[kind].keys()].sort()) {
      const now = hash(sourceForms(english[kind].get(id)));
      const [was, ...old] = before?.[kind]?.[id]?.split(' ') ?? [];
      next[kind][id] = [now, ...LOCALES.map((locale, i) => {
        const texts = drafts[locale][kind].get(id)?.texts;
        if (!texts) return '-';
        const text = hash(texts);
        const [oldText, older] = (old[i] ?? '').split('!');
        if (oldText !== text) return text;
        const from = older ?? was;
        return from === now ? text : text + '!' + from;
      })].join(' ');
    }
  }
  return next;
}

/** True when the draft's placeholders and escapes hold up against the English. */
function passesChecks(source, target, id, android) {
  const base = typeof source === 'string' ? { other: source } : source;
  const translated = typeof target === 'string' ? { other: target } : target;
  try {
    return Object.entries(translated).every(([form, text]) =>
      placeholderSignature(base[form] ?? base.other, id, android) === placeholderSignature(text, id, android));
  } catch {
    return false;
  }
}

/**
 * What one language ships. Approved text wins. A draft ships when it isn't sensitive, nobody marked it, its checks pass
 * and its English is still the one it was made from. A sensitive group ships whole or not at all, in both catalogs.
 */
function releaseFiles(locale, source, draft, live, drafted) {
  const english = sourceMessages(source, 'current English');
  const messages = draftMessages(locale, english, draft);
  const matched = { ui: Object.create(null), android: Object.create(null) };
  const approved = { ui: new Set(), android: new Set() };
  const left = { missing: 0, marked: 0, failing: 0, outdated: 0, sensitive: 0 };
  const column = LOCALES.indexOf(locale) + 1;
  for (const kind of Object.keys(COMPONENTS)) {
    const android = kind === 'android';
    const held = new Set(live.held[kind]);
    for (const [id, source] of english[kind]) {
      const key = android ? id.split('.')[1] : id;
      const message = messages[kind].get(id);
      const approval = Object.hasOwn(live.approved[kind], key) ? live.approved[kind][key] : undefined;
      const displayed = (values) => android ? values.map(unescapeAndroid) : values;
      const isApproved = message && approval && Number.isSafeInteger(approval.id) && approval.id > 0 &&
        approval.digest === digest(locale, kind, key, displayed(sourceForms(source)), displayed(message.texts));
      if (!message) left.missing += 1;
      else if (held.has(key)) left.marked += 1;
      else if (!passesChecks(source, message.target, id, android)) left.failing += 1;
      else if (!isApproved && drafted[kind][id].split(' ')[column].includes('!')) left.outdated += 1;
      else {
        matched[kind][id] = { source, target: message.target };
        if (isApproved) approved[kind].add(id);
      }
    }
  }
  // Groups can share a message, so leaving one out can break the next. Repeat until nothing changes.
  for (let changed = true; changed;) {
    changed = false;
    for (const members of english.groups.values()) {
      if (members.every(({ kind, id }) => approved[kind].has(id) && Object.hasOwn(matched[kind], id))) continue;
      for (const { kind, id } of members) {
        if (!Object.hasOwn(matched[kind], id)) continue;
        delete matched[kind][id];
        left.sensitive += 1;
        changed = true;
      }
    }
  }
  const tree = Object.create(null);
  let xml = '<resources>\n';
  for (const [id, { target }] of Object.entries(matched.ui)) {
    if (typeof target === 'string') put(tree, id, target);
    else for (const [form, text] of Object.entries(target)) put(tree, id + '_' + form, text);
  }
  for (const [id, { target }] of Object.entries(matched.android)) xml += resource(id, target);
  const ui = json(tree);
  const android = xml + '</resources>\n';
  checkTargets(english, matched, locale, ui, android);
  const total = english.ui.size + english.android.size;
  return {
    ui, android, left, total,
    shown: Object.keys(matched.ui).length + Object.keys(matched.android).length,
    approved: approved.ui.size + approved.android.size === total,
  };
}

function read(file) {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

/** --check compares the committed files, --write rebuilds them. With a language, its state comes fresh from Weblate. */
async function buildRelease(mode = '--check', selected) {
  const source = { ui: read('locales/en.json'), android: read(RES + '/values/strings.xml') };
  const english = sourceMessages(source, 'current English');
  const saved = (file) => fs.existsSync(path.join(ROOT, file)) ? readJson(read(file), file) : undefined;
  const drafts = Object.fromEntries(Object.entries(FOLDERS).map(([locale, folder]) => [locale,
    { ui: read('locales/' + locale + '.json'), android: read(RES + '/' + folder + '/strings.xml') }]));
  const messages = Object.fromEntries(LOCALES.map((locale) => [locale, draftMessages(locale, english, drafts[locale])]));
  const drafted = draftedFrom(english, messages, saved(OUT + '/drafted.json'));
  const updates = new Map([[OUT + '/drafted.json', json(drafted)]]);
  const live = selected && await liveRows(selected);
  const languages = { offered: [], approved: [] };
  const lines = [];
  for (const [locale, folder] of Object.entries(FOLDERS)) {
    const receipt = OUT + '/weblate/' + locale + '.json';
    const state = selected === locale ? live : saved(receipt) ?? { approved: { ui: {}, android: {} }, held: { ui: [], android: [] } };
    updates.set(receipt, json(state));
    const release = releaseFiles(locale, source, drafts[locale], state, drafted);
    if (release.shown && !WITHDRAWN.includes(locale)) languages.offered.push(locale);
    if (release.approved && CHECKED_ON_PHONE.includes(locale) && !WITHDRAWN.includes(locale)) languages.approved.push(locale);
    updates.set(OUT + '/locales/' + locale + '.json', release.ui);
    updates.set(OUT + '/android/' + folder + '/strings.xml', release.android);
    const { left } = release;
    lines.push(`  ok   ${locale}: ${release.shown} of ${release.total} messages translated. In English: ${left.sensitive} sensitive without approval, ` +
      `${left.outdated} with newer English, ${left.marked} marked in Weblate, ${left.failing} failing a check, ${left.missing} without a draft`);
  }
  updates.set(OUT + '/languages.json', json(languages));
  for (const [file, content] of updates) {
    const absolute = path.join(ROOT, file);
    if ((fs.existsSync(absolute) ? read(file) : null) === content) continue;
    if (mode.startsWith('--check')) throw new Error('Out of date: ' + file + '. Run node scripts/import-translations.js ' + (selected ? '--sync ' + selected : '--write'));
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, content);
  }
  console.log(lines.join('\n'));
}

module.exports = { liveRows, releaseFiles, draftedFrom, draftMessages, buildRelease };
if (require.main === module) {
  const [mode, selected, ...extra] = process.argv.slice(2);
  if (extra.length || !(['--check', '--write'].includes(mode) && !selected ||
      ['--sync', '--check-live'].includes(mode) && Object.hasOwn(FOLDERS, selected))) {
    console.error('Usage: node scripts/import-translations.js --write | --check | --sync <locale> | --check-live <locale>');
    process.exitCode = 1;
  } else buildRelease(mode, selected).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
