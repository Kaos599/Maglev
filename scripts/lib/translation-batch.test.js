const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { missingSensitiveReviewKeys, validateBatch, validateLocale } = require('../check-translation-batch');

const revision = 'a'.repeat(40);
const englishUi = { list: { label: 'Label {{name}}', count_one: '{{count}} item', count_other: '{{count}} items' } };
const englishAndroid = `<resources>
  <string name="maglev_test_label">%1$s %2$d %%</string>
  <string name="maglev_test_fixed" translatable="false">Fixed</string>
  <plurals name="maglev_test_count">
    <item quantity="one">%1$d item</item>
    <item quantity="other">%1$d items</item>
  </plurals>
</resources>`;

// Synthetic strings make these tests independent of any contributor's work.
function fixture(locale = 'es') {
  const uiForms = locale === 'es' ? { one: 'A {{count}}', many: 'B {{count}}' } : {};
  const androidForms = locale === 'es' ? { one: 'A %1$d', many: 'B %1$d' } : {};
  const review = {
    locale,
    sourceRevision: revision,
    translator: { id: 'person-a', evidence: 'translation-record-42' },
    reviewer: { id: 'person-b', evidence: 'approval-record-43' },
    ui: {
      'list.label': { source: 'Label {{name}}', target: '{{name}} A' },
      'list.count': {
        source: { one: '{{count}} item', other: '{{count}} items' },
        target: { ...uiForms, other: 'C {{count}}' },
      },
    },
    android: {
      'string.maglev_test_label': { source: '%1$s %2$d %%', target: 'A %2$d %1$s %%' },
      'plurals.maglev_test_count': {
        source: { one: '%1$d item', other: '%1$d items' },
        target: { ...androidForms, other: 'C %1$d' },
      },
    },
  };
  const ui = { list: { label: '{{name}} A', ...Object.fromEntries(
    Object.entries(review.ui['list.count'].target).map(([form, value]) => [`count_${form}`, value]),
  ) } };
  const android = `<resources>
    <string name="maglev_test_label">A %2$d %1$s %%</string>
    <plurals name="maglev_test_count">${Object.entries(review.android['plurals.maglev_test_count'].target).map(
      ([form, value]) => `<item quantity="${form}">${value}</item>`).join('')}
    </plurals>
  </resources>`;
  const source = { ui: JSON.stringify(englishUi), android: englishAndroid };
  return { review, ui, android, current: { ...source }, readRevision: (id) => {
    assert.equal(id, revision);
    return source;
  } };
}

function verify(input) {
  return validateBatch({
    review: typeof input.review === 'string' ? input.review : JSON.stringify(input.review),
    ui: typeof input.ui === 'string' ? input.ui : JSON.stringify(input.ui),
    android: input.android,
    current: input.current,
    readRevision: input.readRevision,
  });
}

async function checkLiveSensitiveKeys() {
  const root = path.join(__dirname, '../..');
  const source = {
    ui: fs.readFileSync(path.join(root, 'locales/en.json'), 'utf8'),
    android: fs.readFileSync(path.join(root, 'modules/maglev-engine/android/src/main/res/values/strings.xml'), 'utf8'),
  };
  const catalog = JSON.parse(source.ui);
  const examples = {
    'clear saved folders': ['savedFolders.clearTitle', 'savedFolders.caption', 'savedFolders.keep'],
    'clear finished transfers': ['transfers.transferList.clearBody', 'transfers.transferList.clear'],
    'delete tab group': ['browserTabsMessages.groups.confirmDelete.named', 'browserTabs.groups.deleteDetail',
      'browserTabs.switcher.cancel'],
    'delete watch': ['watch.deleteBody', 'watch.deleteTitle', 'settingsB.actions.cancel'],
    'transfer deletion': ['download.fileGone', 'download.fileMayStay', 'download.partMayStay', 'debridDetail.copyStays',
      'debridDetail.premiumizeRemoveNote', 'debridDetail.premiumizeCheckNote', 'debridDetail.removeAlso', 'debridDetail.removeStays'],
    'torrent file removal': ['banners.detail.removeFailed.title'],
    'delete saved password': ['passwords.noName'],
    'clear browsing data': ['passwords.cancel', 'notices.browser.historyCleared', 'notices.browser.dataCleared',
      'notices.browser.historyClearFailed', 'notices.browser.dataClearFailed'],
    'onboarding permissions': ['reminders.title'],
    'backup privacy': ['settingsA.backup.historyPrivacyHint'],
    'forget stats history': ['stats.forget.title', 'stats.forget.body', 'stats.forget.confirm', 'stats.forget.cancel',
      'stats.privacy.forget', 'stats.privacy.title', 'notices.statsForgotten', 'notices.statsForgetFailed'],
  };
  for (const [flow, keys] of Object.entries(examples)) {
    for (const id of keys) {
      const input = fixture();
      const segments = id.split('.');
      const english = segments.reduce((branch, key) => branch[key], catalog);
      const target = 'Fixture ' + english;
      input.current = source;
      input.readRevision = () => source;
      input.ui = segments.reduceRight((child, key) => ({ [key]: child }), target);
      input.review.ui = { [id]: { source: english, target } };
      input.review.android = {};
      input.android = '<resources/>';
      await assert.rejects(() => verify(input), new RegExp(`Incomplete ${flow} group`), id);
    }
  }
}

async function checkCompleteLocale() {
  for (const locale of ['es', 'zh-Hans']) {
    const { current, review, ui, android } = fixture(locale);
    const first = { ...review, android: {} };
    const second = { ...review, ui: {} };
    let reads = 0;
    const check = (records, overrides = {}) => validateLocale({
      locale, current, ui: JSON.stringify(ui), android, reviews: records.map((r) => JSON.stringify(r)),
      readRevision: () => { reads++; return current; },
      ...overrides,
    });
    const both = [first, second];
    assert.deepEqual(await check(both), { locale, ui: 2, android: 2 });
    assert.equal(reads, 1, 'read the shared English revision once');
    await assert.rejects(check([]), /no review/i);
    await assert.rejects(check([first]), /missing.*string.maglev_test_label/i);
    await assert.rejects(check([second]), /missing.*list.label/i);
    await assert.rejects(check([...both, first]), /duplicate.*list.label/i);
    await assert.rejects(check([...both, second]), /duplicate.*string.maglev_test_label/i);
    await assert.rejects(check([first, { ...second, locale: locale === 'es' ? 'zh-Hans' : 'es' }]), /locale/i);
    // One native reviewer per language is enough, so a person may approve their own correction.
    await check([first, { ...second, reviewer: second.translator }]);
    await assert.rejects(check([first, { ...second, reviewer: { ...second.reviewer, id: 'person-c' } }]), /evidence.*account/i);
    const ambiguous = { ...current, ui: JSON.stringify({ list: { ...englishUi.list, count: 'Ambiguous' } }) };
    await assert.rejects(check(both, { current: ambiguous }), /collides.*list.count/i);
    await assert.rejects(check(both, { readRevision: () => ambiguous }), /collides.*list.count/i);
    await assert.rejects(check(both, { ui: JSON.stringify(ui).replace('{{name}} A', '{{name}} B') }), /list.label.*target/i);
    await assert.rejects(check(both, { android: android.replace('A %2$d', 'B %2$d') }), /maglev_test_label.*target/i);
    const later = { ...second, sourceRevision: 'b'.repeat(40) };
    await check([first, later]);
    await assert.rejects(check([first, later], {
      readRevision: (id) => id === revision ? current : { ...current, android: '<resources/>' },
    }), /maglev_test_label.*source/i);
    const sensitive = { ...current, ui: JSON.stringify({ ...englishUi, backup: { first: 'First', last: 'Last' } }) };
    await assert.rejects(check([
      { ...first, ui: { ...first.ui, 'backup.first': { source: 'First', target: 'A' } } },
      { ...second, ui: { 'backup.last': { source: 'Last', target: 'B' } } },
    ], {
      current: sensitive, readRevision: () => sensitive, ui: JSON.stringify({ ...ui, backup: { first: 'A', last: 'B' } }),
    }), /incomplete backup privacy/i);
  }
}

async function runTranslationBatchTests() {
  await checkCompleteLocale();
  for (const locale of ['es', 'zh-Hans']) {
    await verify(fixture(locale));
  }

  const repeated = fixture();
  repeated.review.ui['list.count'].source.one = '{{count}} item, repeat {{count}}';
  repeated.current.ui = JSON.stringify({
    list: { ...englishUi.list, count_one: repeated.review.ui['list.count'].source.one },
  });
  repeated.readRevision = () => repeated.current;
  repeated.ui.list.label = repeated.review.ui['list.label'].target = '{{name}} A {{name}}';
  await verify(repeated);

  const invalid = [
    ['invalid source revision', (f) => { f.review.sourceRevision = 'HEAD'; }, /source revision/i],
    ['unavailable source revision', (f) => { f.readRevision = () => { throw new Error('commit missing'); }; }, /source revision/i],
    ['mispaired original source', (f) => { f.readRevision = () => ({ ...f.current, ui: '{}' }); }, /list.label.*source/i],
    ['changed source', (f) => { f.current.ui = f.current.ui.replace('Label', 'Changed'); }, /list.label.*source/i],
    ['no evidence', (f) => { f.review.reviewer.evidence = ''; }, /evidence/i],
    ['invisible evidence', (f) => { f.review.reviewer.evidence = '\u200b'; }, /evidence/i],
    ['invisible difference between evidence references', (f) => {
      f.review.reviewer.evidence = f.review.translator.evidence + '\u200b';
    }, /evidence/i],
    ['one evidence reference for two accounts', (f) => { f.review.reviewer.evidence = f.review.translator.evidence; }, /evidence.*account/i],
    ['other or mixed locale', (f) => { f.review.locale = ['es', 'zh-Hans']; }, /locale/i],
    ['boolean approval', (f) => { f.review.reviewer = true; }, /reviewer/i],
    ['malformed review', (f) => { f.review = '{'; }, /review/i],
    ['duplicate review JSON key', (f) => {
      f.review = JSON.stringify(f.review).replace('"locale":"es"', '"locale":"zh-Hans","locale":"es"');
    }, /duplicate.*locale/i],
    ['malformed Android', (f) => { f.android = '<resources><string'; }, /android/i],
    ['second XML root', (f) => { f.android += '<resources/>'; }, /android/i],
    ['duplicate XML attribute', (f) => {
      f.android = f.android.replace('name="maglev_test_label"', 'name="maglev_test_label" name="other"');
    }, /android/i],
    ['duplicate Android string', (f) => {
      f.android = f.android.replace('</resources>', '<string name="maglev_test_label">A %2$d %1$s %%</string></resources>');
    }, /duplicate.*maglev_test_label/i],
    ['Android markup', (f) => { f.android = f.android.replace('A %2$d', '<b>A</b> %2$d'); }, /maglev_test_label/i],
    ['unreviewed UI key', (f) => { f.ui.extra = 'A'; }, /extra.*UI|UI.*extra/i],
    ['unreviewed empty branch', (f) => { f.ui.extra = {}; }, /extra/i],
    ['reviewed UI key absent', (f) => { delete f.ui.list.label; }, /list.label/i],
    ['different staged UI', (f) => { f.ui.list.label = '{{name}} B'; }, /list.label.*target/i],
    ['unknown source key', (f) => {
      f.review.ui['list.extra'] = { source: 'A', target: 'B' };
      f.ui.list.extra = 'B';
    }, /list.extra.*source/i],
    ['blank target', (f) => { f.ui.list.label = f.review.ui['list.label'].target = ' \t'; }, /list.label.*blank/i],
    ['control character in staged UI', (f) => {
      f.ui.list.label = f.review.ui['list.label'].target = '\u0000 {{name}}';
    }, /invalid character/i],
    ['invisible control instead of a translated label', (f) => {
      f.current.ui = f.current.ui.replace('Label {{name}}', 'Label');
      f.readRevision = () => f.current;
      f.review.ui['list.label'].source = 'Label';
      f.ui.list.label = f.review.ui['list.label'].target = '\u009f';
    }, /invalid character/i],
    ['unpaired surrogate in staged UI', (f) => {
      f.ui.list.label = f.review.ui['list.label'].target = '\ud800 {{name}}';
    }, /invalid character/i],
    ['malformed UI placeholder', (f) => { f.ui.list.label = f.review.ui['list.label'].target = '{{name} A'; }, /placeholder/i],
    ['changed UI placeholder', (f) => { f.ui.list.label = f.review.ui['list.label'].target = '{{other}} A'; }, /placeholder/i],
    ['missing UI plural form', (f) => {
      delete f.ui.list.count_many;
      delete f.review.ui['list.count'].target.many;
    }, /list.count.*many/i],
    ['extra target plural form', (f) => {
      f.ui.list.count_zero = f.review.ui['list.count'].target.zero = 'Z {{count}}';
    }, /list.count.*zero/i],
    ['unreviewed Android key', (f) => {
      f.android = f.android.replace('</resources>', '<string name="maglev_test_extra">A</string></resources>');
    }, /extra staged key string.maglev_test_extra/i],
    ['literal control character in staged Android XML', (f) => {
      const target = 'A \u0001%2$d %1$s %%';
      f.android = f.android.replace('A %2$d %1$s %%', target);
      f.review.android['string.maglev_test_label'].target = target;
    }, /invalid character/i],
    ['escaped null in staged Android XML', (f) => {
      const target = String.raw`A \u0000%2$d %1$s %%`;
      f.android = f.android.replace('A %2$d %1$s %%', target);
      f.review.android['string.maglev_test_label'].target = target;
    }, /invalid character/i],
    ['invalid Android resource reference', (f) => {
      const target = '@string/other %2$d %1$s %%';
      f.android = f.android.replace('A %2$d %1$s %%', target);
      f.review.android['string.maglev_test_label'].target = target;
    }, /resource reference/i],
    ['changed Android value', (f) => { f.android = f.android.replace('A %2$d', 'A %2$s'); }, /maglev_test_label.*target/i],
    ['changed Android placeholder', (f) => {
      f.android = f.android.replace('A %2$d', 'A %2$s');
      f.review.android['string.maglev_test_label'].target = 'A %2$s %1$s %%';
    }, /maglev_test_label.*placeholder/i],
    ['changed Android width', (f) => {
      const target = 'A %2$07d %1$s %%';
      f.android = f.android.replace('A %2$d %1$s %%', target);
      f.review.android['string.maglev_test_label'].target = target;
    }, /maglev_test_label.*placeholder/i],
    ['changed Android precision', (f) => {
      const recorded = { ...f.current };
      recorded.android = recorded.android.replace('%1$s %2$d %%', '%1$.1f %2$d %%');
      f.current = recorded;
      f.readRevision = () => recorded;
      const target = 'A %2$d %1$.0f %%';
      f.android = f.android.replace('A %2$d %1$s %%', target);
      f.review.android['string.maglev_test_label'] = { source: '%1$.1f %2$d %%', target };
    }, /maglev_test_label.*placeholder/i],
    ['duplicate Android placeholder', (f) => {
      const target = 'A %2$d %1$s %1$s %%';
      f.android = f.android.replace('A %2$d %1$s %%', target);
      f.review.android['string.maglev_test_label'].target = target;
    }, /maglev_test_label.*placeholder/i],
    ['stray Android formatter', (f) => {
      f.android = f.android.replace('A %2$d', 'A %3$ %2$d');
      f.review.android['string.maglev_test_label'].target = 'A %3$ %2$d %1$s %%';
    }, /maglev_test_label.*placeholder/i],
    ['missing Android plural form', (f) => {
      f.android = f.android.replace('<item quantity="many">B %1$d</item>', '');
      delete f.review.android['plurals.maglev_test_count'].target.many;
    }, /maglev_test_count.*many/i],
    ['nontranslatable Android line', (f) => {
      f.android = f.android.replace('</resources>', '<string name="maglev_test_fixed">A</string></resources>');
      f.review.android['string.maglev_test_fixed'] = { source: 'Fixed', target: 'A' };
    }, /maglev_test_fixed.*source/i],
    ['partial group spanning UI and Android', (f) => {
      f.current.ui = JSON.stringify({ ...englishUi, passwords: { clear: { title: 'Clear' } } });
      f.current.android = englishAndroid.replace('</resources>', '<string name="maglev_password_unlock_delete_all">Clear all</string></resources>');
      f.readRevision = () => f.current;
      f.ui.passwords = { clear: { title: 'Review A' } };
      f.review.ui['passwords.clear.title'] = { source: 'Clear', target: 'Review A' };
    }, /incomplete.*maglev_password_unlock_delete_all/i],
    ['partial sensitive group', (f) => {
      const source = { ...englishUi, transfers: { deletion: { remove: 'Remove', cancel: 'Cancel' } } };
      f.current.ui = JSON.stringify(source);
      f.readRevision = () => f.current;
      f.ui.transfers = { deletion: { remove: 'Review A' } };
      f.review.ui['transfers.deletion.remove'] = { source: 'Remove', target: 'Review A' };
    }, /incomplete.*transfers.deletion.cancel/i],
  ];
  for (const [name, change, error] of invalid) {
    const input = fixture();
    change(input);
    await assert.rejects(() => verify(input), error, name);
  }

  const complete = fixture();
  const deletion = { remove: 'Remove', cancel: 'Cancel' };
  complete.current.ui = JSON.stringify({ ...englishUi, transfers: { deletion } });
  const groupSource = { ...complete.current };
  complete.readRevision = () => groupSource;
  complete.ui.transfers = { deletion: { remove: 'Review A', cancel: 'Review B' } };
  complete.review.ui['transfers.deletion.remove'] = { source: 'Remove', target: 'Review A' };
  complete.review.ui['transfers.deletion.cancel'] = { source: 'Cancel', target: 'Review B' };
  await verify(complete);
  delete deletion.cancel;
  complete.current.ui = JSON.stringify({ ...englishUi, transfers: { deletion } });
  delete complete.ui.transfers.deletion.cancel;
  delete complete.review.ui['transfers.deletion.cancel'];
  await assert.rejects(() => verify(complete), /group membership changed/i);

  const shared = fixture();
  const sharedSource = { ...shared.current, ui: JSON.stringify({
    ...englishUi, passwords: { cancel: 'Cancel', entry: { delete: 'Delete' }, export: { action: 'Export' } },
  }) };
  const need = missingSensitiveReviewKeys(sharedSource, { ui: ['passwords.entry.delete'], android: [] });
  assert.deepEqual(need.map(({ kind, id }) => `${kind}:${id}`).sort(), ['ui:passwords.cancel', 'ui:passwords.export.action']);
  assert.throws(() => missingSensitiveReviewKeys(sharedSource, { ui: ['list.unknown'], android: [] }), /unknown.*list.unknown/i);
  shared.current = sharedSource;
  shared.readRevision = () => sharedSource;
  shared.ui.passwords = { cancel: 'Review A', entry: { delete: 'Review B' } };
  shared.review.ui['passwords.cancel'] = { source: 'Cancel', target: 'Review A' };
  shared.review.ui['passwords.entry.delete'] = { source: 'Delete', target: 'Review B' };
  await assert.rejects(() => verify(shared), /Incomplete import and export passwords group.*passwords.export.action/i);
  shared.ui.passwords.export = { action: 'Review C' };
  shared.review.ui['passwords.export.action'] = { source: 'Export', target: 'Review C' };
  await verify(shared);
  await checkLiveSensitiveKeys();

  const oneComponent = fixture();
  oneComponent.review.ui = oneComponent.ui = {};
  await verify(oneComponent);
  const empty = fixture();
  empty.review.ui = empty.ui = {};
  empty.review.android = {};
  empty.android = '<resources/>';
  await assert.rejects(() => verify(empty), /empty batch/i);
}

module.exports = { runTranslationBatchTests };

if (require.main === module) {
  runTranslationBatchTests().then(() => console.log('  ok   Translation batches match reviewed source and staged targets')).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
