// Weblate writes drafts into src/main/res. Android compiles a separate tree, with only the text that
// scripts/import-translations.js cleared for shipping. Release and PR builds get the same languages.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { DOMParser, XMLSerializer } = createRequire(require.resolve('plist'))('@xmldom/xmldom');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'modules/maglev-engine/android/src/main/res');
const parse = file => new DOMParser().parseFromString(fs.readFileSync(file, 'utf8'), 'text/xml');
const xml = doc => new XMLSerializer().serializeToString(doc);

/** Match language qualifiers while retaining independent resources such as values-night. */
function isTranslation(dir) {
  return /^values-(?:mcc\d+-)?(?:mnc\d+-)?(?:b\+|(?:[a-z]{2}|(?!car)[a-z]{3})(?:-|$))/.test(dir);
}

/** Rebuild the isolated resource tree from scratch, so a withdrawn language leaves nothing behind. */
function prepare(out, release) {
  const config = parse(path.join(source, 'xml/maglev_locales.xml'));
  const locales = Array.from(config.getElementsByTagName('locale'));
  const listed = JSON.parse(fs.readFileSync(path.join(release, 'languages.json'), 'utf8'));
  const available = ['en', ...listed.offered];
  const approved = ['en', ...listed.approved];
  const all = locales.map(node => node.getAttribute('android:name'));
  if (available.some(tag => !all.includes(tag)) || approved.some(tag => !available.includes(tag))) throw new Error('Unknown language');

  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(source, out, {
    recursive: true,
    filter: file => !isTranslation(path.basename(file)),
  });
  for (const node of locales) {
    const tag = node.getAttribute('android:name');
    if (tag === 'en') continue;
    if (!available.includes(tag)) {
      node.parentNode.removeChild(node);
      continue;
    }
    const dir = tag.includes('-') ? 'values-b+' + tag.replaceAll('-', '+') : 'values-' + tag;
    fs.mkdirSync(path.join(out, dir));
    const file = path.join(dir, 'strings.xml');
    const strings = parse(path.join(release, 'android', file));
    // Android and other apps read the text-selection label in the phone's language, which only an approved language follows.
    for (const item of approved.includes(tag) ? [] : Array.from(strings.getElementsByTagName('string'))) {
      if (item.getAttribute('name') === 'maglev_process_text') item.parentNode.removeChild(item);
    }
    fs.writeFileSync(path.join(out, file), xml(strings));
  }
  fs.writeFileSync(path.join(out, 'xml/maglev_locales.xml'), xml(config));
  const array = (name, tags) => `<string-array name="maglev_${name}_languages" translatable="false">${tags.map(t => `<item>${t}</item>`).join('')}</string-array>`;
  fs.writeFileSync(path.join(out, 'values/maglev_languages.xml'),
    `<resources>${array('approved', approved)}${array('available', available)}</resources>`);
}

if (require.main === module) {
  prepare(path.join(root, 'modules/maglev-engine/android/build/generated/maglevRes'), path.join(root, 'release-languages'));
}
module.exports = { prepare, isTranslation };
