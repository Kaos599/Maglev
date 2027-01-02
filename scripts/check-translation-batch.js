#!/usr/bin/env node
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');
const { isDeepStrictEqual } = require('node:util');
const ts = require('typescript');
const { placeholderNames, androidTokens, unescapeAndroid } = require('./lib/placeholder-signature');
const { flattenCatalog } = require('../utils/i18n/catalogs.ts');
const { PLURAL_CATEGORIES } = require('../utils/i18n/pluralRules.ts');

// Use the strict XML parser already installed for the pinned plist package.
const { DOMParser } = createRequire(require.resolve('plist'))('@xmldom/xmldom');

const SOURCE_FILES = {
  ui: 'locales/en.json',
  android: 'modules/maglev-engine/android/src/main/res/values/strings.xml',
};
const TARGET_FORMS = { es: ['one', 'many', 'other'], ko: ['other'], 'zh-Hans': ['other'], 'zh-Hant': ['other'], ja: ['other'] };
const INVALID_TEXT_CHARACTER = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffe\uffff\p{Surrogate}]/u;
const PLURAL_SUFFIX = new RegExp(`_(${PLURAL_CATEGORIES.join('|')})$`);

// Questions where a wrong word could cost someone files, money, an account or privacy, or allow something by mistake.
// A name is a stable key, a whole subtree, or a prefix when it ends in *. Each list holds the question, every button under it
// and the lines that say what happens, so no language shows half of it. Labels, explanations, lists and status lines stay out.
const SENSITIVE_FLOWS = {
  // Files
  'clear finished transfers': {
    ui: ['transfers.transferList.clearTitle', 'transfers.transferList.clearBody', 'transfers.transferList.clear', 'decision.cancel.clearFinished'],
  },
  'remove a transfer and its files': {
    ui: ['transfers.deletion', 'storage.someMayStay', 'debridDetail.removeTitle', 'debridDetail.removeKeep', 'debridDetail.removeDelete',
      'debridDetail.removeAlso', 'debridDetail.removeStays', 'debridDetail.copyStays', 'debridDetail.premiumizeRemoveNote',
      'debridDetail.premiumizeCheckNote', 'download.removeFromList', 'download.removeKeepFile', 'download.removeDeleteFile',
      'download.removeKeepPartial', 'download.removeDeletePartial', 'download.fileGone', 'download.fileMayStay', 'download.partMayStay'],
  },
  'remove files of a torrent': { ui: ['transfers.detail.fileRemoval'] },
  'replace a download': {
    ui: ['addFlow.fileExists', 'addFlow.alreadyTransfers', 'addFlow.duplicateActions', 'addFlow.networkDuplicate', 'addFlow.duplicateNameBody',
      'addFlow.verifyDuplicate', 'addFlow.replace', 'addFlow.replaceBody', 'addFlow.progressUnchanged', 'addFlow.startOver', 'addFlow.keepOldLink',
      'addNotice.duplicate.replace', 'decision.cancel.duplicate'],
  },
  'files already in the folder': {
    ui: ['existingFile.notNow', 'existingFile.finished', 'existingFile.part', 'existingFile.details', 'existingFileMessages',
      'existingFiles.filesHere', 'existingFiles.cantUse', 'existingFiles.buttons', 'existingFilesMessages.filesHere',
      'existingFilesMessages.differ', 'existingFilesMessages.cantUse', 'decision.cancel.existingFiles'],
  },
  'start over with a new link': { ui: ['relink.keepOld', 'relink.startOver', 'relink.choiceBody', 'relink.differentFile'] },
  'replace subtitles': {
    ui: ['subtitles.nameTaken', 'subtitles.replace', 'subtitles.keepBoth', 'subtitles.keepBothNote', 'subtitles.copiesFull',
      'subtitles.cancel', 'discovery.search.keepBothSubtitle'],
  },
  'restore over settings': {
    ui: ['backup.settingsConfirm', 'backup.scheduleNote', 'backup.confirmHourly', 'backup.applyHourly', 'decision.cancel.backup'],
  },
  // Money
  'mobile data': {
    ui: ['mobileDataMessages', 'onboarding.mobileData', 'common.onboarding.wifiOnly', 'common.onboarding.waitForWifi',
      'common.onboarding.wifiMobile', 'common.onboarding.mobileDataSubtitle', 'common.onboarding.continue'],
  },
  'add anyway': {
    ui: ['discovery.search.addMobileDataTitle', 'discovery.search.addAnywaySuffix', 'discovery.search.riskyTitle', 'discovery.search.addAnyway',
      'mobileDataMessages', 'decision.cancel.addAnyway'],
  },
  'support payments': {
    ui: ['aboutExtras.support.sheetTitle', 'aboutExtras.support.intro', 'aboutExtras.support.sponsors', 'aboutExtras.support.kofi',
      'aboutExtras.support.upi'],
  },
  // Permissions
  // The notice line `maglev_notice_needs_access` is a status: it joins any notice, and the question comes once Maglev opens.
  'access to all files': {
    ui: ['onboarding.allFiles', 'allFilesAccess'],
    android: ['string.maglev_quick_held_full', 'string.maglev_quick_access_title', 'string.maglev_quick_access_body',
      'string.maglev_quick_access_try_again'],
  },
  'allow a device on the network': {
    ui: ['download.lanAddress', 'download.lanBody', 'download.allowDevice', 'addFlow.allowDevice', 'browser.download.allowDevice'],
  },
  'allow a pop-up or redirect': {
    ui: ['browserTabs.popup.windowTitle', 'browserTabs.popup.redirectTitle', 'browserTabs.popup.appTitle', 'browserTabs.popup.open',
      'browserTabs.popup.block', 'browserTabsMessages.popup', 'browserSettings.browserSettings.popupCard.block',
      'browserSettings.browserSettings.popupCard.allowOnce', 'browserSettings.browserSettings.popupCard.alwaysAllow*'],
  },
  'download an app installer': { ui: ['banners.browser.installer'] },
  'check for updates without the signature': {
    ui: ['update.unsigned.dialogTitle', 'update.unsigned.dialogBody', 'update.unsigned.confirm', 'update.unsigned.cancel'],
  },
  // Privacy
  'private browsing': { ui: ['privateMode'] },
  'what Maglev sends': {
    ui: ['subtitles.noticeTitle', 'subtitles.privacyNotice', 'subtitles.continue', 'subtitles.notNow', 'subtitles.autoTitle',
      'subtitles.autoBody', 'subtitles.autoTurnOn'],
  },
  'share the debug log': {
    ui: ['aboutExtras.debugLog.dialogTitle', 'aboutExtras.debugLog.dialogBody', 'aboutExtras.debugLog.share', 'aboutExtras.debugLog.cancel'],
  },
  'what a backup file holds': {
    ui: ['backup.fileAccess', 'backup.encryptedFileAccess', 'backup.historyNote', 'backup.secrets', 'backup.includeStats.note',
      'backup.includeStats.restoreNote', 'settingsA.backup.historyPrivacyHint', 'settingsA.backup.partialFile*'],
  },
  'clear browsing data': {
    ui: ['history.sheet', 'passwords.clear', 'browserTabs.thisPage.clearSiteTitle', 'browserTabs.thisPage.clearSiteLive',
      'browserTabs.thisPage.clearSiteSignIns', 'browserTabs.thisPage.clearSiteAction', 'browserTabsMessages.thisPage.clearSiteBody',
      'decision.cancel.clearSite'],
  },
  'forget robot checks': {
    ui: ['sourceCheck.clearTitle', 'sourceCheck.clearNote', 'sourceCheckMessages.clear', 'settingsB.searchProviders.clearPasses',
      'decision.cancel.robotChecks'],
  },
  'forget stats history': { ui: ['stats.forget'] },
  'assistant notice': { ui: ['common.assistantUi.notice'] },
  'assistant actions': { ui: ['common.assistantUi.proposal', 'decision.cancel.assistantChange'] },
  'clear the assistant chat': {
    ui: ['common.assistantUi.confirmClear', 'common.assistantUi.clearEffect', 'common.assistantUi.clearChat', 'decision.cancel.assistantChat'],
  },
  // Passwords and accounts
  'saved passwords': {
    ui: ['passwords.entry.deleteTitle', 'passwordMessages.entry.deleteBody', 'passwords.page.unreadable.askTitle', 'passwords.page.unreadable.askBody',
      'passwords.page.unreadable.action', 'passwords.page.lockLine', 'passwords.undoImport.title', 'passwords.undoImport.action',
      'passwordMessages.undoImport.added*', 'passwordMessages.undoImport.replaced', 'passwords.export.title', 'passwords.export.body',
      'passwords.export.spreadsheet', 'passwordMessages.export.lost*', 'passwords.export.action', 'settingsB.passwords.removeUnconfirmed', 'passwords.fill.otherTitle', 'passwords.fill.otherYes',
      'passwordMessages.fill.otherBody', 'decision.confirm.password', 'decision.cancel.password'],
    android: ['string.maglev_password_unlock_*'],
  },
  'save a password': {
    ui: ['passwords.offer.save', 'passwords.offer.update', 'passwords.offer.new', 'passwords.offer.pick', 'passwords.offer.otherHint',
      'passwords.offer.notNow', 'passwords.offer.yes', 'passwords.offer.updateYes', 'passwords.offer.never', 'passwords.offer.details',
      'passwords.offer.fewer', 'passwordMessages.offer'],
  },
  'delete an imported password file': {
    ui: ['passwords.import.deleteTitle', 'passwordMessages.import.deleteBody', 'passwordMessages.import.keepBody', 'passwords.import.lockLine',
      'passwords.import.keepFile', 'passwords.import.deleteFile'],
  },
  'use my account on a site': {
    ui: ['signIn.yes', 'signIn.no', 'signIn.ytRisk', 'signInMessages.askNextTime', 'signInMessages.queueUseAccount', 'signInMessages.queueNextTime'],
    android: ['string.maglev_quick_account_note', 'string.maglev_quick_yt_risk', 'string.maglev_quick_use_my_youtube_account',
      'string.maglev_quick_use_my_account'],
  },
  'stop using my account on a site': {
    ui: ['signInMessages.removeTitle', 'signInMessages.removeSignOutCaption', 'signIn.removeSignOutCaptionGoogle', 'signIn.removeKeep',
      'signIn.removeSignOut', 'signIn.removeKeepLabel', 'signIn.removeSignOutLabel', 'decision.cancel.siteAccount'],
  },
  'remove saved cookies': { ui: ['signIn.removeFileTitle', 'signIn.removeFileBody', 'decision.confirm.cookiesFile', 'decision.cancel.cookiesFile'] },
  'debrid account': {
    ui: ['debridSheet.disconnectTitle', 'debridSheet.disconnectBody', 'debridSheet.disconnectJobs', 'debridSettings.removeDoneTitle',
      'debridSettings.removeDoneSubtitle', 'debridSettings.seesNote', 'decision.confirm.debridAccount', 'decision.cancel.debridAccount'],
  },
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
    if (base && Object.hasOwn(flat, base)) fail(id + ' collides with ' + base);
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
  return unescapeAndroid(text);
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

/** An ID, a subtree of IDs, or a pattern with *, which never crosses a dot. */
function selects(selector, id) {
  if (!selector.includes('*')) return id === selector || id.startsWith(selector + '.');
  const pattern = selector.split('*').map((part) => part.replaceAll('.', '\\.')).join('[^.]*');
  return new RegExp('^' + pattern + '(\\.|$)').test(id);
}

function sensitiveGroups(source) {
  return Object.entries(SENSITIVE_FLOWS).map(([flow, selectors]) => [
    flow,
    Object.entries(selectors).flatMap(([kind, keys]) =>
      [...source[kind].keys()].filter((id) => keys.some((key) => selects(key, id)))
        .map((id) => ({ kind, id }))),
  ]);
}

function expandSensitiveScope(source, ids) {
  const untouched = [...source.groups];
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
  const signatures = (members) => members.map(({ kind, id }) => `${kind}:${id}`).sort();
  for (const [flow, members] of affected) {
    if (!isDeepStrictEqual(signatures(members), signatures(original.groups.get(flow)))) {
      fail(`${flow} group membership changed since the source revision`);
    }
  }
}

function sourceMessages(source, label) {
  const messages = {
    ui: uiMessages(flattenCatalog(readJson(source.ui, `${label} UI`, true))),
    android: androidMessages(source.android, `${label} Android`, true),
  };
  return { ...messages, groups: new Map(sensitiveGroups(messages)) };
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

function parseReview(rawReview) {
  const review = record(readJson(rawReview, 'review'), 'review', ['locale', 'sourceRevision', 'translator', 'reviewer', 'ui', 'android']);
  if (typeof review.locale !== 'string' || !Object.hasOwn(TARGET_FORMS, review.locale)) fail('Locale must be one of ' + Object.keys(TARGET_FORMS).join(', '));
  if (typeof review.sourceRevision !== 'string' || !/^[0-9a-f]{40}$/.test(review.sourceRevision)) {
    fail('Source revision must be a full Git commit ID');
  }
  for (const role of ['translator', 'reviewer']) {
    const person = record(review[role], role, ['id', 'evidence']);
    if (typeof person.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.@-]*$/.test(person.id)) fail(`${role} requires an account ID`);
    if (typeof person.evidence !== 'string' || !person.evidence.trim() || INVALID_TEXT_CHARACTER.test(person.evidence) ||
        /[\p{Cc}\p{Default_Ignorable_Code_Point}]/u.test(person.evidence)) fail(`${role} requires a visible evidence reference`);
  }
  for (const kind of Object.keys(SOURCE_FILES)) record(review[kind], kind);
  if (!Object.keys(review.ui).length && !Object.keys(review.android).length) fail('Empty batch');

  return review;
}

function addReview(english, original, review, combined) {
  for (const kind of Object.keys(SOURCE_FILES)) {
    for (const [id, row] of Object.entries(review[kind])) {
      record(row, id, ['source', 'target']);
      if (!original[kind].has(id) || !english[kind].has(id) ||
          !isDeepStrictEqual(original[kind].get(id), row.source) || !isDeepStrictEqual(english[kind].get(id), row.source)) {
        fail(`${id}: English source is unknown or differs from the review record`);
      }
      if (Object.hasOwn(combined[kind], id)) fail(`Duplicate ${kind} review for ${id}`);
      combined[kind][id] = row;
    }
  }
  // Separate reviews cannot jointly approve a decision that needs to be read as a whole.
  checkSensitiveFlows(english, original, review);
}

function checkTargets(english, combined, locale, ui, android) {
  const staged = {
    ui: new Map(Object.entries(flattenCatalog(readJson(ui, 'staged UI', true)))),
    android: androidMessages(android, 'staged Android'),
  };
  for (const kind of Object.keys(SOURCE_FILES)) {
    const isAndroid = kind === 'android';
    targetMessages(english[kind], staged[kind], combined[kind], TARGET_FORMS[locale], isAndroid);
    for (const [id, { source, target }] of Object.entries(combined[kind])) {
      const base = typeof source === 'string' ? { other: source } : source;
      const translated = typeof target === 'string' ? { other: target } : target;
      for (const [form, text] of Object.entries(translated)) {
        if (placeholderSignature(base[form] ?? base.other, id, isAndroid) !== placeholderSignature(text, id, isAndroid)) {
          fail(`${id}: ${form} placeholders differ from English`);
        }
      }
    }
  }
}

async function validateRecords({ reviews, ui, android, current, readRevision }, requiredLocale) {
  if (!reviews.length) fail('No review records supplied');
  const english = sourceMessages(current, 'current English');
  const combined = { ui: Object.create(null), android: Object.create(null) };
  const originals = new Map();
  const accounts = new Map();
  let locale = requiredLocale;
  for (const raw of reviews) {
    const review = parseReview(raw);
    for (const { id, evidence } of [review.translator, review.reviewer]) {
      const reference = evidence.trim();
      const account = id.toLowerCase();
      if (accounts.has(reference) && accounts.get(reference) !== account) {
        fail('One evidence reference identifies different accounts');
      }
      accounts.set(reference, account);
    }
    locale ??= review.locale;
    if (review.locale !== locale) fail(`Expected locale ${locale}, got ${review.locale}`);
    const revision = review.sourceRevision;
    if (!originals.has(revision)) {
      try {
        originals.set(revision, sourceMessages(await readRevision(revision), 'recorded English'));
      } catch (error) {
        fail(`Source revision ${revision}: ${error.message}`);
      }
    }
    addReview(english, originals.get(revision), review, combined);
  }
  if (requiredLocale) {
    for (const kind of Object.keys(SOURCE_FILES)) {
      for (const id of english[kind].keys()) {
        if (!Object.hasOwn(combined[kind], id)) fail(`Missing ${kind} review for ${id}`);
      }
    }
  }
  checkTargets(english, combined, locale, ui, android);
  return { locale, ui: Object.keys(combined.ui).length, android: Object.keys(combined.android).length };
}

/** Check one exact subset against its recorded English, current English and staged files. */
async function validateBatch({ review, ...input }) {
  return (await validateRecords({ ...input, reviews: [review] })).locale;
}

/** Verify every current message exactly once against the two complete target exports. */
async function validateLocale(input) {
  if (typeof input.locale !== 'string' || !Object.hasOwn(TARGET_FORMS, input.locale)) fail('Expected locale ' + Object.keys(TARGET_FORMS).join(', '));
  return validateRecords(input, input.locale);
}

function readFiles(read) {
  return Object.fromEntries(Object.entries(SOURCE_FILES).map(([kind, file]) => [kind, read(file)]));
}

async function main(args) {
  const complete = args[0] === '--complete';
  if (complete ? args.length < 5 : args.length !== 3) {
    fail('Usage: node scripts/check-translation-batch.js review.json staged-ui.json staged-android.xml\n' +
      '   or: node scripts/check-translation-batch.js --complete locale ui.json strings.xml review.json [more-reviews...]');
  }
  const root = path.resolve(__dirname, '..');
  const read = (file) => fs.readFileSync(file, 'utf8');
  const git = (...command) => execFileSync('git', command, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const input = {
    ui: read(args[complete ? 2 : 1]),
    android: read(args[complete ? 3 : 2]),
    current: readFiles((file) => read(path.join(root, file))),
    readRevision(revision) {
      if (git('cat-file', '-t', revision).trim() !== 'commit') fail('Expected a commit');
      return readFiles((file) => git('show', `${revision}:${file}`));
    },
  };
  if (complete) {
    const reviews = args.slice(4).map(read);
    const result = await validateLocale({ ...input, locale: args[1], reviews });
    console.log(`${result.locale}: ${result.ui} UI and ${result.android} Android messages match current English and ${reviews.length} review records.`);
    return;
  }
  const locale = await validateBatch({ ...input, review: read(args[0]) });
  console.log(`Translation batch for ${locale} matches its review record and current English.`);
}

module.exports = {
  missingSensitiveReviewKeys, validateBatch, validateLocale,
  sourceMessages, readJson, androidMessages, checkTargets, placeholderSignature, TARGET_FORMS, SENSITIVE_FLOWS, selects,
};

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
