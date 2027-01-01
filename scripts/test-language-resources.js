// Gradle uses the same generator. Run PR and release in the same directory to catch stale drafts.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepare, isTranslation } = require('./prepare-language-resources');

for (const dir of ['values-es', 'values-es-rMX', 'values-b+zh+Hans', 'values-ko-night']) assert(isTranslation(dir));
for (const dir of ['values-night', 'values-v31', 'values', 'xml']) assert(!isTranslation(dir));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-language-'));
try {
  const reviewed = path.join(tmp, 'reviewed');
  const res = path.join(tmp, 'out');
  fs.mkdirSync(path.join(reviewed, 'android/values-es'), { recursive: true });
  const activate = (tags) => fs.writeFileSync(path.join(reviewed, 'languages.json'), JSON.stringify(tags));
  const read = (name) => fs.readFileSync(path.join(res, name), 'utf8');
  const tags = () => [...read('xml/maglev_locales.xml').matchAll(/android:name="([^"]+)"/g)].map(m => m[1]);
  activate([]);
  prepare(res, reviewed, { MAGLEV_APP_VARIANT: 'pr' });
  assert(tags().includes('zh-Hant'));
  assert.match(read('values-es/strings.xml'), /maglev_quick_download/);
  assert.doesNotMatch(read('values-es/strings.xml'), /maglev_process_text/);
  assert.doesNotMatch(read('values/maglev_languages.xml').split('</string-array>')[0], />es</);
  for (const dir of fs.readdirSync(res).filter(isTranslation)) {
    assert.doesNotMatch(read(dir + '/strings.xml'), /<string [^>]*>[@?]/, dir + ' has an unescaped resource reference');
  }
  prepare(res, reviewed, {});
  assert.deepEqual(tags(), ['en']);
  assert.deepEqual(fs.readdirSync(res).filter(d => d.startsWith('values-')), []);
  assert.match(read('values/strings.xml'), /Download with Maglev/);
  activate(['es']);
  assert.throws(() => prepare(res, reviewed, {}), /ENOENT/);
  fs.writeFileSync(path.join(reviewed, 'android/values-es/strings.xml'), '<resources/>');
  for (const variant of ['release', 'pr']) {
    prepare(res, reviewed, { MAGLEV_APP_VARIANT: variant });
    assert.equal(read('values-es/strings.xml'), '<resources/>');
    assert.match(read('values/maglev_languages.xml'), />es</);
  }
  activate(['fr']);
  assert.throws(() => prepare(res, reviewed, {}), /Unknown/);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
