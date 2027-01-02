// Gradle uses the same generator, for release and PR builds alike.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { prepare, isTranslation } = require('./prepare-language-resources');

for (const dir of ['values-es', 'values-es-rMX', 'values-b+zh+Hans', 'values-ko-night']) assert(isTranslation(dir));
for (const dir of ['values-night', 'values-v31', 'values', 'xml']) assert(!isTranslation(dir));

// Android keeps a channel's name until it is given again, so a language change goes over every file that makes one.
{
  const engine = path.join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine');
  const kotlin = (file) => fs.readFileSync(path.join(engine, file), 'utf8');
  const makers = fs.readdirSync(engine, { recursive: true }).filter((file) => file.endsWith('.kt') && /[^.\w]NotificationChannel\(/.test(kotlin(file)));
  const renames = /fun renameChannels\([\s\S]*?\n    \}/.exec(kotlin('service/Notifications.kt'))[0];
  assert.ok(makers.length >= 4, String(makers));
  for (const file of makers) {
    const name = path.basename(file, '.kt');
    assert.ok(name === 'Notifications' || renames.includes(name + '.ensureChannel(context)'), name + ' keeps its old channel name');
  }
  assert.match(/Function\("setAppLanguage"\)[\s\S]*?\n        \}/.exec(kotlin('MaglevEngineModule.kt'))[0], /AppLanguage\.set\([\s\S]*renameChannels\(/);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-language-'));
try {
  const release = path.join(tmp, 'release');
  const res = path.join(tmp, 'out');
  const read = (name) => fs.readFileSync(path.join(res, name), 'utf8');
  const tags = () => [...read('xml/maglev_locales.xml').matchAll(/android:name="([^"]+)"/g)].map(m => m[1]);
  const lists = () => read('values/maglev_languages.xml').split('</string-array>').map(part => [...part.matchAll(/<item>([^<]+)</g)].map(m => m[1]));
  // What ships today. Android's list, the names AppLanguage reads and the folders are the same languages.
  const shipped = path.join(__dirname, '../release-languages');
  const { offered, approved } = JSON.parse(fs.readFileSync(path.join(shipped, 'languages.json'), 'utf8'));
  prepare(res, shipped);
  assert.deepEqual(tags().sort(), ['en', ...offered].sort());
  assert.deepEqual(lists().slice(0, 2), [['en', ...approved], ['en', ...offered]]);
  assert.equal(fs.readdirSync(res).filter(isTranslation).length, offered.length);
  for (const dir of fs.readdirSync(res).filter(isTranslation)) {
    assert.doesNotMatch(read(dir + '/strings.xml'), /<string [^>]*>[@?]/, dir + ' has an unescaped resource reference');
  }
  // An unapproved unlock prompt never reaches Android.
  if (!approved.includes('es')) {
    assert.match(read('values-es/strings.xml'), /maglev_quick_download/);
    assert.match(read('values-es/strings.xml'), /maglev_update_install/);
    assert.doesNotMatch(read('values-es/strings.xml'), /maglev_password_unlock_/);
  }

  fs.mkdirSync(path.join(release, 'android/values-es'), { recursive: true });
  const activate = (offered, approved) => fs.writeFileSync(path.join(release, 'languages.json'), JSON.stringify({ offered, approved }));
  fs.writeFileSync(path.join(release, 'android/values-es/strings.xml'),
    '<resources><string name="maglev_process_text">A</string><string name="maglev_tag">B</string></resources>');
  activate(['es'], []);
  prepare(res, release);
  assert.doesNotMatch(read('values-es/strings.xml'), /maglev_process_text/, 'an Experimental language never labels the menu of the phone');
  activate(['es'], ['es']);
  prepare(res, release);
  assert.match(read('values-es/strings.xml'), /maglev_process_text/);
  // A withdrawn language leaves nothing behind in the same build folder.
  activate([], []);
  prepare(res, release);
  assert.deepEqual(tags(), ['en']);
  assert.deepEqual(fs.readdirSync(res).filter(isTranslation), []);
  assert.match(read('values/strings.xml'), /Download with Maglev/);
  activate(['ko'], []);
  assert.throws(() => prepare(res, release), /ENOENT/);
  for (const [a, b] of [[['fr'], []], [[], ['es']]]) {
    activate(a, b);
    assert.throws(() => prepare(res, release), /Unknown/);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
