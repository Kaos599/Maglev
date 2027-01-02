const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readJson, sourceMessages, SENSITIVE_FLOWS, selects } = require('../check-translation-batch');
const { liveRows, releaseFiles, draftedFrom, draftMessages, buildRelease } = require('../import-translations');

const source = {
  ui: JSON.stringify({ action: { name: 'Name {{name}}', count_one: '{{count}} file', count_other: '{{count}} files' },
    onboarding: { allFiles: { body: 'Allow?' } } }),
  android: String.raw`<resources>
    <string name="maglev_quick_access_title">Can\'t save</string>
    <string name="maglev_tag">One &amp; two</string>
    <string name="maglev_id" translatable="false">Fixed</string>
    <plurals name="maglev_count"><item quantity="one">%1$d item</item><item quantity="other">%1$d items</item></plurals>
  </resources>`,
};
const draft = {
  ui: JSON.stringify({ action: { name: '{{name}} A', count_one: '{{count}} A', count_many: '{{count}} B', count_other: '{{count}} C' },
    onboarding: { allFiles: { body: 'D' } } }),
  android: `<resources>
    <string name="maglev_quick_access_title">E</string>
    <string name="maglev_tag">F &amp; G</string>
    <plurals name="maglev_count"><item quantity="one">%1$d A</item><item quantity="many">%1$d B</item><item quantity="other">%1$d C</item></plurals>
  </resources>`,
};

function unit(id, context, source, target, language = 'es') {
  const component = context.startsWith('maglev_') ? 'android' : 'app-ui';
  return {
    id, context, source: [source].flat(), target: [target].flat(),
    translation: 'https://hosted.weblate.org/api/translations/maglev/' + component + '/' + language + '/',
    language_code: language, state: 30, approved: true, translated: true, fuzzy: false, has_failing_check: false,
  };
}

const ui = [
  unit(1, 'action.name', 'Name {{name}}', '{{name}} A'),
  unit(2, 'action.count', ['{{count}} file', '{{count}} files'], ['{{count}} A', '{{count}} B', '{{count}} C']),
  unit(3, 'onboarding.allFiles.body', 'Allow?', 'D'),
];
const android = [
  unit(4, 'maglev_quick_access_title', "Can't save", 'E'),
  unit(5, 'maglev_tag', 'One & two', 'F & G'),
  unit(6, 'maglev_count', ['%1$d item', '%1$d items'], ['%1$d A', '%1$d B', '%1$d C']),
  unit(7, 'maglev_id', 'Fixed', 'invalid'),
];

function fakeHost(units, pageSize = 2) {
  return async (url) => {
    const request = new URL(url);
    assert.equal(request.searchParams.get('q'), 'state:approved OR state:<translated OR has:check');
    const list = request.pathname.includes('app-ui') ? units.ui : units.android;
    const offset = Number(request.searchParams.get('cursor'));
    const results = list.slice(offset, offset + pageSize);
    request.searchParams.set('cursor', String(offset + pageSize));
    return Response.json({ results, next: offset + pageSize < list.length ? request.href : null });
  };
}

const english = (from) => sourceMessages(from, 'English');
const record = (from, text, before) => draftedFrom(english(from), Object.fromEntries(
  ['es', 'ko', 'zh-Hans', 'zh-Hant', 'ja'].map((locale) => [locale, draftMessages('es', english(from), text)])), before);

async function runWeblateTests() {
  const none = { approved: { ui: {}, android: {} }, held: { ui: [], android: [] } };
  const made = record(source, draft);
  const release = (live = none, { from = source, text = draft, drafted = made } = {}) => releaseFiles('es', from, text, live, drafted);
  const snapshot = (rows) => liveRows('es', fakeHost(rows));
  const live = await snapshot({ ui, android });
  const actual = release(live);
  assert.deepEqual(JSON.parse(actual.ui), JSON.parse(draft.ui));
  assert.match(actual.android, /F &amp; G/);
  assert.match(actual.android, /quantity="many">%1\$d B/);
  assert.doesNotMatch(actual.android, /maglev_id/);
  assert.equal(actual.approved, true);
  assert.deepEqual(await snapshot({ ui: ui.toReversed(), android: android.toReversed() }), live);

  // Nobody approved anything yet: the draft ships, except the sensitive group, in both catalogs.
  const drafts = release();
  assert.equal(drafts.approved, false);
  assert.deepEqual(JSON.parse(drafts.ui), { action: JSON.parse(draft.ui).action });
  assert.match(drafts.android, /maglev_tag/);
  assert.doesNotMatch(drafts.android, /maglev_quick_access_title/);
  // One approval short, in either catalog, and the whole group stays English.
  for (const rows of [{ ui: ui.slice(0, -1), android }, { ui, android: android.slice(1) }]) {
    const closed = release(await snapshot(rows));
    assert.equal(JSON.parse(closed.ui).onboarding, undefined);
    assert.doesNotMatch(closed.android, /maglev_quick_access_title/);
    assert.equal(JSON.parse(closed.ui).action.name, '{{name}} A');
    assert.equal(closed.approved, false);
  }
  // "Needs editing", empty text and a failing check keep a message out. Losing only the approval leaves it a draft.
  for (const edit of [{ state: 0 }, { state: 10 }, { fuzzy: true }, { has_failing_check: true }]) {
    const marked = release(await snapshot({ ui: [{ ...ui[0], ...edit }, ...ui.slice(1)], android }));
    assert.equal(JSON.parse(marked.ui).action.name, undefined);
    assert.equal(JSON.parse(marked.ui).action.count_many, '{{count}} B');
    assert.equal(marked.approved, false);
  }
  for (const edit of [{ state: 20, approved: false }, { pending: true }, { target: ['Edited'] }, { source: ['Different'] }]) {
    const unapproved = release(await snapshot({ ui: [{ ...ui[0], ...edit }, ...ui.slice(1)], android }));
    assert.equal(JSON.parse(unapproved.ui).action.name, '{{name}} A');
    assert.equal(unapproved.approved, false);
  }
  // A marked message takes its whole sensitive group out, approved or not.
  assert.equal(JSON.parse(release({ ...live, held: { ui: ['onboarding.allFiles.body'], android: [] } }).ui).onboarding, undefined);

  // New English keeps an old draft out until the draft changes too, or the old English comes back.
  const newer = { ...source, ui: source.ui.replace('files', 'items') };
  const outdated = record(newer, draft, made);
  assert.deepEqual(record(newer, draft, outdated), outdated);
  for (const state of [none, live]) {
    assert.deepEqual(JSON.parse(release(state, { from: newer, drafted: outdated }).ui).action, { name: '{{name}} A' });
  }
  assert.deepEqual(record(source, draft, outdated), made);
  const redone = { ...draft, ui: draft.ui.replace('{{count}} C', '{{count}} D') };
  assert.equal(JSON.parse(release(none, { from: newer, text: redone, drafted: record(newer, redone, outdated) }).ui).action.count_other, '{{count}} D');

  // A draft that drops a placeholder, a form or an escape stays out, and the rest still ships.
  for (const name of ['A', ' ']) {
    const text = { ...draft, ui: draft.ui.replace('{{name}} A', name) };
    assert.deepEqual(Object.keys(JSON.parse(release(none, { text, drafted: record(source, text) }).ui).action), ['count_one', 'count_many', 'count_other']);
  }
  const quote = { ...draft, android: draft.android.replace('F &amp; G', "it's") };
  assert.doesNotMatch(release(none, { text: quote, drafted: record(source, quote) }).android, /maglev_tag/);
  const gone = { ...source, ui: source.ui.replace('"name":"Name {{name}}",', '') };
  assert.equal(JSON.parse(release(live, { from: gone, drafted: record(gone, draft, made) }).ui).action.name, undefined);

  await assert.rejects(snapshot({ ui: [ui[0], ...ui], android }), /duplicate/i);
  await assert.rejects(snapshot({ ui: [{ ...ui[0], language_code: 'ja' }], android }), /language|locale/i);
  await assert.rejects(snapshot({ ui: [{ ...ui[0], translation: android[0].translation }], android }), /component/i);
  await assert.rejects(liveRows('es', async () => Response.json({ results: [], next: 'https://example.org/' })), /page/i);
  await assert.rejects(liveRows('es', async () => new Response('', { status: 429 })), /429/);
  await assert.rejects(liveRows('de', fakeHost({ ui, android })), /language/i);
  for (const locale of ['zh-Hans', 'zh-Hant']) {
    const translated = unit(9, 'test', 'One', 'A', locale.replace('-', '_'));
    const verified = await liveRows(locale, fakeHost({ ui: [translated], android: [] }));
    assert.ok(verified.approved.ui.test);
  }
  assert.throws(() => readJson('{"ui":{"x":{},"x":{}}}', 'receipt'), /duplicate/i);
  await assert.rejects(snapshot({ ui: [{ ...ui[0], has_failing_check: undefined }], android }), /unit/i);
  await assert.rejects(snapshot({ ui: [ui[0], { ...ui[1], id: 1 }], android }), /duplicate/i);
  await assert.rejects(liveRows('es', async () => Response.json({ results: [ui[0]], count: 2, next: null })), /incomplete/i);
  const read = (file) => fs.readFileSync(path.join(__dirname, '../..', file), 'utf8');
  const decisions = sourceMessages({ ui: read('locales/en.json'), android: read('modules/maglev-engine/android/src/main/res/values/strings.xml') }, 'English');
  // A selector that matches nothing is a renamed key whose question lost its protection.
  for (const [flow, kinds] of Object.entries(SENSITIVE_FLOWS)) {
    for (const [kind, selectors] of Object.entries(kinds)) {
      for (const selector of selectors) assert.ok([...decisions[kind].keys()].some((id) => selects(selector, id)), flow + ': ' + selector);
    }
  }
  const sensitive = new Set([...decisions.groups.values()].flat().map(({ id }) => id));
  for (const key of ['transfers.deletion.permanent', 'storage.someMayStay', 'debridDetail.removeTitle', 'debridDetail.removeDelete',
    'debridDetail.removeKeep', 'transfers.detail.fileRemoval.title', 'relink.choiceBody', 'addFlow.replaceBody',
    'privateMode.startBody', 'signIn.ytRisk', 'debridSheet.disconnectBody', 'update.unsigned.cancel', 'history.sheet.clear',
    'existingFiles.buttons.replace', 'passwordMessages.entry.deleteBody', 'passwords.export.body', 'string.maglev_password_unlock_fill',
    'backup.settingsConfirm.body', 'aboutExtras.support.upi.note', 'onboarding.allFiles.body',
    ...['cancel', 'confirm'].flatMap((part) => Object.keys(JSON.parse(read('locales/en.json')).decision[part]).map((name) => 'decision.' + part + '.' + name))]) {
    assert.ok(sensitive.has(key), key);
  }
  // Labels, lists, empty states and status lines ship from the draft. Protecting them kept a quarter of the app in English.
  for (const key of ['discovery.feeds.removeTitle', 'filterLists.remove', 'transfers.detail.trackers.removed', 'watch.delete',
    'common.assistantUi.provider.model', 'update.card.install', 'debridSettings.pageTitle', 'signIn.addSite', 'passwords.title',
    'passwords.cancel', 'subtitleSettings.account.title', 'backup.parts.torrents', 'siteSheet.title', 'string.maglev_debrid_alert_sign_in',
    'string.maglev_update_install']) {
    assert.ok((decisions.ui.has(key) || decisions.android.has(key)) && !sensitive.has(key), key);
  }
  assert.ok(sensitive.size < 450, sensitive.size + ' protected messages');
  await buildRelease('--check');
  console.log('  ok   Drafts ship without their sensitive groups, and both release catalogs are current');
}

module.exports = { runWeblateTests };
if (require.main === module) runWeblateTests().catch((error) => { console.error(error); process.exitCode = 1; });
