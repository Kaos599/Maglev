#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { isDeepStrictEqual } = require('node:util');
const ts = require('typescript');
const { XML } = require('expo/config-plugins');
const { placeholderNames, androidTokens } = require('./lib/placeholder-signature');
const { flattenCatalog } = require('../utils/i18n/catalogs.ts');
const { PLURAL_CATEGORIES } = require('../utils/i18n/pluralRules.ts');

// Use the strict XML parser already installed for the pinned plist package.
const { DOMParser } = createRequire(require.resolve('plist'))('@xmldom/xmldom');

const SOURCE_FILES = {
  ui: 'locales/en.json',
  android: 'modules/maglev-engine/android/src/main/res/values/strings.xml',
};
const TARGET_FORMS = { es: ['one', 'many', 'other'], 'zh-Hans': ['other'] };
const INVALID_TEXT_CHARACTER = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\p{Surrogate}]/u;
const PLURAL_SUFFIX = new RegExp(`_(${PLURAL_CATEGORIES.join('|')})$`);

// Stable keys and whole copy subtrees that are read together at a sensitive decision.
const SENSITIVE_FLOWS = {
  'transfer deletion': {
    ui: ['transfers.deletion', 'banners.detail.deleteFailed', 'storage.someMayStay',
      'download.removeFromList', 'download.removeKeepFile', 'download.removeDeleteFile',
      'download.removeKeepPartial', 'download.removeDeletePartial', 'download.fileGone',
      'download.fileMayStay', 'download.partMayStay', 'debridDetail.copyStays', 'debridDetail.removeAlso',
      'debridDetail.removeStays', 'debridDetail.premiumizeRemoveNote', 'debridDetail.premiumizeCheckNote'],
  },
  'torrent file removal': { ui: ['transfers.detail.fileRemoval', 'transfers.fileErrors', 'banners.detail.removeFailed'] },
  'onboarding permissions': {
    ui: ['onboarding.notifications', 'onboarding.folder', 'onboarding.background', 'onboarding.mobileData',
      'common.onboarding', 'reminders'],
  },
  'browser privacy': {
    ui: ['aboutExtras.privacy', 'aboutExtras.debugLog', 'browserSettings.browserSettings.privacy', 'history.settings',
      'signIn.privateSignInTitle', 'signIn.privateSignInBody', 'signIn.privateOffTitle', 'signIn.privateOffBody',
      'signIn.privateOffYes', 'signIn.privateOffNo', 'signIn.status.private'],
    android: ['string.maglev_quick_private_sign_in_title', 'string.maglev_quick_private_sign_in_body',
      'string.maglev_quick_error_body_sign_in_private', 'string.maglev_video_notice_private_browsing'],
  },
  'clear browsing data': {
    ui: ['history.sheet', 'browser.history.clearIncomplete', 'passwords.cancel', 'passwords.clear',
      'passwords.page.unreadable', 'settingsB.passwords.clearIncomplete', 'notices.browser.historyCleared',
      'notices.browser.dataCleared', 'notices.browser.historyClearFailed', 'notices.browser.dataClearFailed'],
    android: ['string.maglev_password_unlock_delete_all'],
  },
  'delete saved password': {
    ui: ['passwords.cancel', 'passwords.noName', 'passwords.entry.delete', 'passwords.entry.deleteTitle',
      'passwords.entry.deleted', 'passwordMessages.entry.deleteBody', 'settingsB.passwords.removeUnconfirmed'],
    android: ['string.maglev_password_unlock_delete'],
  },
  'import and export passwords': {
    ui: ['passwords.cancel', 'passwords.import', 'passwords.export', 'passwords.undoImport', 'passwordMessages.import',
      'passwordMessages.export'],
    android: ['string.maglev_password_unlock_replace', 'string.maglev_password_unlock_undo_import', 'string.maglev_password_unlock_export'],
  },
  'forget stats history': { ui: ['stats.forget', 'stats.privacy', 'notices.statsForgotten', 'notices.statsForgetFailed'] },
  'backup privacy': { ui: ['backup', 'backupFile', 'backupMessages', 'settingsA.backup'] },
  'support payments': { ui: ['aboutExtras.support'] },
};

const fail = (message) => { throw new Error(message); };

function record(value, label, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${label} must be an object`);
  if (keys && !isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort())) {
    fail(`${label} requires exactly ${keys.join(', ')}`);
  }
  return value;
}

function readJson(raw, label, rejectEmptyBranches = false) {
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    fail(`Malformed ${label} JSON`);
  }
  // JSON.parse alone silently keeps the last duplicate, including escaped spellings of the same key.
  function visit(node, trail = '') {
    if (!ts.isObjectLiteralExpression(node)) return;
    if (rejectEmptyBranches && trail && !node.properties.length) fail(`${label}: empty branch ${trail}`);
    const keys = new Set();
    for (const prop of node.properties) {
      const key = prop.name.text;
      const nested = trail ? `${trail}.${key}` : key;
      if (keys.has(key)) fail(`${label}: duplicate key ${nested}`);
      keys.add(key);
      visit(prop.initializer, nested);
    }
  }
  const tree = ts.parseJsonText(label, raw);
  visit(tree.statements[0].expression);
  return value;
}

function uiMessages(flat) {
  const messages = new Map();
  for (const [id, text] of Object.entries(flat)) {
    const suffix = PLURAL_SUFFIX.exec(id);
    const base = suffix && id.slice(0, -suffix[0].length);
    if (base && Object.hasOwn(flat, base + '_one') && Object.hasOwn(flat, base + '_other')) {
      if (!messages.has(base)) messages.set(base, {});
      messages.get(base)[suffix[1]] = text;
    } else {
      messages.set(id, text);
    }
  }
  return messages;
}

function children(element, context, textOnly = false) {
  return Array.from(element.childNodes).filter((child) => {
    if (child.nodeType === 8) return false;
    if (textOnly && [3, 4].includes(child.nodeType)) return true;
    if (!textOnly && child.nodeType === 3 && !child.data.trim()) return false;
    if (!textOnly && child.nodeType === 1) return true;
    fail(`${context}: unsupported XML content`);
  });
}

function attributes(element, allowed, label) {
  for (const { name } of Array.from(element.attributes)) {
    if (!allowed.includes(name)) fail(`${label}: unexpected attribute ${name}`);
  }
}

function androidMessages(xml, label, english = false) {
  if (INVALID_TEXT_CHARACTER.test(xml)) fail(`${label}: invalid character in XML`);
  let doc;
  try {
    const parser = new DOMParser({ onError: (_level, message) => fail(message) });
    doc = parser.parseFromString(xml, 'text/xml');
  } catch (error) {
    fail(`${label}: ${error.message}`);
  }
  const root = doc.documentElement;
  if (doc.doctype || root?.tagName !== 'resources') fail(`${label}: expected a resources element`);
  attributes(root, [], label);
  const messages = new Map();
  const seen = new Set();
  const text = (el, id) => children(el, id, true).map((node) => node.data).join('');
  for (const el of children(root, label)) {
    const name = el.getAttribute('name');
    const key = `${el.tagName}.${name}`;
    if (!['string', 'plurals'].includes(el.tagName) || !/^maglev_[a-z0-9_]+$/.test(name)) {
      fail(`${label}: unknown resource ${key}`);
    }
    if (seen.has(key)) fail(`${label}: duplicate resource ${key}`);
    seen.add(key);
    attributes(el, english ? ['name', 'translatable'] : ['name'], key);
    if (english && el.getAttribute('translatable') === 'false') continue;
    if (el.tagName === 'string') {
      messages.set(key, text(el, key));
      continue;
    }
    const forms = {};
    for (const item of children(el, key)) {
      const form = item.getAttribute('quantity');
      attributes(item, ['quantity'], key);
      if (item.tagName !== 'item' || !PLURAL_CATEGORIES.includes(form)) fail(`${key}: invalid plural form ${form}`);
      if (Object.hasOwn(forms, form)) fail(`${key}: duplicate plural form ${form}`);
      forms[form] = text(item, `${key}_${form}`);
    }
    if (!Object.hasOwn(forms, 'other')) fail(`${key}: missing plural form other`);
    messages.set(key, forms);
  }
  return messages;
}

function androidDisplay(text, id) {
  if (INVALID_TEXT_CHARACTER.test(text)) fail(`${id}: invalid character`);
  const raw = text.replace(/\\(?:[nt"'@?\\]|u[0-9a-fA-F]{4})/g, (escape) => {
    if (escape === '\\u0000') fail(`${id}: invalid character`);
    return '';
  });
  if (raw.includes('\\') || /^\s*[@?]/.test(text)) fail(`${id}: invalid Android escape or resource reference`);
  let quoted = false;
  for (const char of raw) {
    if (char === '"') quoted = !quoted;
    if (char === "'" && !quoted) fail(`${id}: unescaped Android apostrophe`);
  }
  if (quoted) fail(`${id}: unclosed Android quote`);
  return XML.unescapeAndroidString(text);
}

function placeholderSignature(text, id, android) {
  const display = android ? androidDisplay(text, id) : text;
  if (INVALID_TEXT_CHARACTER.test(display)) fail(`${id}: invalid character`);
  if (!/[^\s\p{Default_Ignorable_Code_Point}]/u.test(display)) fail(`${id}: blank value`);
  if (!android) {
    const names = placeholderNames(display);
    if (!names) fail(`${id}: malformed placeholder`);
    return names.join(',');
  }
  const tokens = androidTokens(display);
  if (!tokens) fail(`${id}: malformed placeholder`);
  return tokens.join(',');
}

function targetMessages(current, staged, reviewed, forms, android) {
  const expected = new Map();
  for (const [id, row] of Object.entries(reviewed)) {
    const source = current.get(id);
    const { target } = row;
    if (typeof source === 'string') {
      if (typeof target !== 'string') fail(`${id}: review target must be text`);
      expected.set(id, target);
      continue;
    }
    record(target, `${id} target`);
    for (const actual of Object.keys(target)) {
      if (!forms.includes(actual)) fail(`${id}: unexpected plural form ${actual}`);
    }
    for (const form of forms) {
      if (typeof target[form] !== 'string') fail(`${id}: missing text for plural form ${form}`);
      if (!android) expected.set(`${id}_${form}`, target[form]);
    }
    if (android) expected.set(id, target);
  }
  for (const [id, target] of expected) {
    if (!isDeepStrictEqual(staged.get(id), target)) fail(`${id}: staged target is missing or differs from review`);
  }
  for (const id of staged.keys()) {
    if (!expected.has(id)) fail(`${android ? 'Android' : 'UI'}: extra staged key ${id}`);
  }
}

function sensitiveGroups(source) {
  return Object.entries(SENSITIVE_FLOWS).map(([flow, selectors]) => [
    flow,
    Object.entries(selectors).flatMap(([kind, keys]) =>
      [...source[kind].keys()].filter((id) => keys.some((key) => id === key || id.startsWith(key + '.')))
        .map((id) => ({ kind, id }))),
  ]);
}

function expandSensitiveScope(source, ids) {
  const untouched = sensitiveGroups(source);
  const selected = { ui: new Set(ids.ui), android: new Set(ids.android) };
  const affected = [];
  const missing = [];
  // Adding a shared key can bring another sensitive flow into the same batch.
  for (;;) {
    const next = untouched.findIndex(([, members]) => members.some(({ kind, id }) => selected[kind].has(id)));
    if (next === -1) return { affected, missing };
    const [[flow, members]] = untouched.splice(next, 1);
    affected.push([flow, members]);
    for (const { kind, id } of members) {
      if (selected[kind].has(id)) continue;
      missing.push({ kind, id, flow });
      selected[kind].add(id);
    }
  }
}

function checkSensitiveFlows(current, original, review) {
  const ids = { ui: Object.keys(review.ui), android: Object.keys(review.android) };
  const { affected, missing } = expandSensitiveScope(current, ids);
  if (missing.length) {
    const [{ id, flow }] = missing;
    fail(`Incomplete ${flow} group: missing ${id}`);
  }
  const previous = new Map(sensitiveGroups(original));
  const signatures = (members) => members.map(({ kind, id }) => `${kind}:${id}`).sort();
  for (const [flow, members] of affected) {
    if (!isDeepStrictEqual(signatures(members), signatures(previous.get(flow)))) {
      fail(`${flow} group membership changed since the source revision`);
    }
  }
}

function sourceMessages(source, label) {
  return {
    ui: uiMessages(flattenCatalog(readJson(source.ui, `${label} UI`, true))),
    android: androidMessages(source.android, `${label} Android`, true),
  };
}

/**
 * Plan a review by stable IDs using only the English catalogs.
 * Include missing keys from every connected sensitive flow.
 */
function missingSensitiveReviewKeys(source, ids) {
  const english = sourceMessages(source, 'current English');
  for (const kind of Object.keys(SOURCE_FILES)) {
    if (!Array.isArray(ids[kind])) fail(`Expected selected ${kind} keys in an array`);
    for (const id of ids[kind]) {
      if (!english[kind].has(id)) fail(`Unknown ${kind} source key: ${id}`);
    }
  }
  return expandSensitiveScope(english, ids).missing;
}

/** Match one review record to the English it cites, current English and both staged target exports. */
async function validateBatch({ review: rawReview, ui, android, current, readRevision }) {
  const review = record(readJson(rawReview, 'review'), 'review', ['locale', 'sourceRevision', 'translator', 'reviewer', 'ui', 'android']);
  if (typeof review.locale !== 'string' || !Object.hasOwn(TARGET_FORMS, review.locale)) fail('Locale must be es or zh-Hans');
  if (typeof review.sourceRevision !== 'string' || !/^[0-9a-f]{40}$/.test(review.sourceRevision)) {
    fail('Source revision must be a full Git commit ID');
  }
  for (const role of ['translator', 'reviewer']) {
    const person = record(review[role], role, ['id', 'evidence']);
    if (typeof person.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.@-]*$/.test(person.id)) fail(`${role} requires an account ID`);
    if (typeof person.evidence !== 'string' || !person.evidence.trim() || INVALID_TEXT_CHARACTER.test(person.evidence) ||
        /[\p{Cc}\p{Default_Ignorable_Code_Point}]/u.test(person.evidence)) fail(`${role} requires a visible evidence reference`);
  }
  if (review.translator.id.toLowerCase() === review.reviewer.id.toLowerCase() ||
      review.translator.evidence.trim() === review.reviewer.evidence.trim()) {
    fail('Translator and reviewer must have different account IDs and evidence references');
  }
  for (const kind of Object.keys(SOURCE_FILES)) record(review[kind], kind);
  if (!Object.keys(review.ui).length && !Object.keys(review.android).length) fail('Empty batch');

  let original;
  try {
    original = sourceMessages(await readRevision(review.sourceRevision), 'recorded English');
  } catch (error) {
    fail(`Source revision ${review.sourceRevision}: ${error.message}`);
  }
  const english = sourceMessages(current, 'current English');
  const staged = {
    ui: new Map(Object.entries(flattenCatalog(readJson(ui, 'staged UI', true)))),
    android: androidMessages(android, 'staged Android'),
  };
  for (const kind of Object.keys(SOURCE_FILES)) {
    const isAndroid = kind === 'android';
    for (const [id, row] of Object.entries(review[kind])) {
      record(row, id, ['source', 'target']);
      if (!original[kind].has(id) || !english[kind].has(id) ||
          !isDeepStrictEqual(original[kind].get(id), row.source) || !isDeepStrictEqual(english[kind].get(id), row.source)) {
        fail(`${id}: English source is unknown or differs from the review record`);
      }
    }
    targetMessages(english[kind], staged[kind], review[kind], TARGET_FORMS[review.locale], isAndroid);
    for (const [id, { source, target }] of Object.entries(review[kind])) {
      const base = typeof source === 'string' ? { other: source } : source;
      const translated = typeof target === 'string' ? { other: target } : target;
      for (const [form, text] of Object.entries(translated)) {
        if (placeholderSignature(base[form] ?? base.other, id, isAndroid) !== placeholderSignature(text, id, isAndroid)) {
          fail(`${id}: ${form} placeholders differ from English`);
        }
      }
    }
  }
  checkSensitiveFlows(english, original, review);
  return review.locale;
}

function readFiles(read) {
  return Object.fromEntries(Object.entries(SOURCE_FILES).map(([kind, file]) => [kind, read(file)]));
}

async function main(args) {
  if (args.length !== 3) fail('Usage: node scripts/check-translation-batch.js review.json staged-ui.json staged-android.xml');
  const root = path.resolve(__dirname, '..');
  const read = (file) => fs.readFileSync(file, 'utf8');
  const git = (...command) => execFileSync('git', command, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const [review, ui, android] = args.map(read);
  const locale = await validateBatch({
    review, ui, android,
    current: readFiles((file) => read(path.join(root, file))),
    readRevision(revision) {
      if (git('cat-file', '-t', revision).trim() !== 'commit') fail('Expected a commit');
      return readFiles((file) => git('show', `${revision}:${file}`));
    },
  });
  console.log(`Translation batch for ${locale} matches its review record and current English.`);
}

module.exports = { missingSensitiveReviewKeys, validateBatch };

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
