const { readJson, sourceMessages } = require('../check-translation-batch');
const assert = require('node:assert/strict');
const { approvedRows, releaseFiles, checkReviewed } = require('../import-translations');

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
    assert.equal(request.searchParams.get('q'), 'state:approved');
    const list = request.pathname.includes('app-ui') ? units.ui : units.android;
    const offset = Number(request.searchParams.get('cursor'));
    const results = list.slice(offset, offset + pageSize);
    request.searchParams.set('cursor', String(offset + pageSize));
    return Response.json({ results, next: offset + pageSize < list.length ? request.href : null });
  };
}

async function runWeblateTests() {
  const snapshot = (rows) => approvedRows('es', fakeHost(rows));
  const records = await snapshot({ ui, android });
  const actual = releaseFiles('es', source, draft, records);
  assert.deepEqual(JSON.parse(actual.ui), JSON.parse(draft.ui));
  assert.match(actual.android, /F &amp; G/);
  assert.match(actual.android, /quantity="many">%1\$d B/);
  assert.doesNotMatch(actual.android, /maglev_id/);
  assert.equal(actual.enabled, true);
  assert.deepEqual(await snapshot({ ui: ui.toReversed(), android: android.toReversed() }), records);
  for (const edit of [{ state: 0 }, { state: 10 }, { state: 20 }, { fuzzy: true }, { approved: false },
    { has_failing_check: true }, { pending: true }, { target: ['Edited'] }, { source: ['Different'] }]) {
    const rows = await snapshot({ ui: [{ ...ui[0], ...edit }, ...ui.slice(1)], android });
    const next = releaseFiles('es', source, draft, rows);
    assert.equal(JSON.parse(next.ui).action.name, undefined);
    assert.equal(JSON.parse(next.ui).action.count_many, '{{count}} B');
  }
  for (const rows of [{ ui: [], android: [] }, { ui: ui.slice(0, -1), android }, { ui, android: android.slice(1) }]) {
    const closed = releaseFiles('es', source, draft, await snapshot(rows));
    assert.equal(closed.enabled, false);
    assert.deepEqual(JSON.parse(closed.ui), {});
    assert.doesNotMatch(closed.android, /maglev_/);
  }
  const edited = releaseFiles('es', { ...source, ui: source.ui.replace('files', 'items') }, draft, records);
  assert.deepEqual(JSON.parse(edited.ui).action, { name: '{{name}} A' });
  assert.equal(releaseFiles('es', source, { ...draft, android: draft.android.replace('>E<', '>Z<') }, records).enabled, false);
  await assert.rejects(snapshot({ ui: [ui[0], ...ui], android }), /duplicate/i);
  await assert.rejects(snapshot({ ui: [{ ...ui[0], language_code: 'ja' }], android }), /language|locale/i);
  await assert.rejects(snapshot({ ui: [{ ...ui[0], translation: android[0].translation }], android }), /component/i);
  await assert.rejects(approvedRows('es', async () => Response.json({ results: [], next: 'https://example.org/' })), /page/i);
  await assert.rejects(approvedRows('es', async () => new Response('', { status: 429 })), /429/);
  await assert.rejects(approvedRows('de', fakeHost({ ui, android })), /language/i);
  for (const locale of ['zh-Hans', 'zh-Hant']) {
    const translated = unit(9, 'test', 'One', 'A', locale.replace('-', '_'));
    const verified = await approvedRows(locale, fakeHost({ ui: [translated], android: [] }));
    assert.ok(verified.ui.test);
  }
  const bad = await snapshot({ ui: [unit(1, 'action.name', 'Name {{name}}', 'A'), ...ui.slice(1)], android });
  assert.throws(() => releaseFiles('es', source, { ...draft, ui: draft.ui.replace('{{name}} A', 'A') }, bad), /placeholder/i);
  const removed = releaseFiles('es', { ...source, ui: source.ui.replace('"name":"Name {{name}}",', '') }, draft, records);
  assert.equal(JSON.parse(removed.ui).action.name, undefined);
  assert.throws(() => readJson('{"ui":{"x":{},"x":{}}}', 'receipt'), /duplicate/i);
  await assert.rejects(snapshot({ ui: [{ ...ui[0], has_failing_check: undefined }], android }), /unit/i);
  await assert.rejects(snapshot({ ui: [ui[0], { ...ui[1], id: 1 }], android }), /duplicate/i);
  await assert.rejects(approvedRows('es', async () => Response.json({ results: [ui[0]], count: 2, next: null })), /incomplete/i);
  const decisions = sourceMessages({ ...source, ui: JSON.stringify(require('../../locales/en.json')) }, 'English');
  const sensitive = new Set([...decisions.groups.values()].flat().map(({ id }) => id));
  for (const key of ['storage.confirmTitle', 'storage.removeAction', 'storageMessages.confirmBody',
    'storageMessages.removeSelected', 'storage.removeFailed', 'debridDetail.removeTitle', 'debridDetail.removeDelete',
    'debridDetail.removeKeep', 'transfers.torrentPage.filesRemove', 'transfers.torrentPage.filesRemoveShort',
    'transfers.actions.delete', 'transfers.torrentMenu.delete', 'transfers.detail.downloadMore.delete']) {
    assert.ok(sensitive.has(key), key);
  }
  await checkReviewed();
  console.log('  ok   Only Weblate-approved current UI and Android messages reach the release catalogs');
}

module.exports = { runWeblateTests };
if (require.main === module) runWeblateTests().catch((error) => { console.error(error); process.exitCode = 1; });
