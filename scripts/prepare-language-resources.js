// Weblate writes into src/main/res. Android must compile a separate tree so it cannot
// select those files by device locale before the user chooses a preview language.
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const { DOMParser, XMLSerializer } = createRequire(require.resolve('plist'))('@xmldom/xmldom');
const { isPrBuild } = require('../plugins/withPrBuild');

const root = path.resolve(__dirname, '..');
const source = path.join(root, 'modules/maglev-engine/android/src/main/res');
const parse = file => new DOMParser().parseFromString(fs.readFileSync(file, 'utf8'), 'text/xml');
const xml = doc => new XMLSerializer().serializeToString(doc);

/** Match language qualifiers while retaining independent resources such as values-night. */
function isTranslation(dir) {
  return /^values-(?:mcc\d+-)?(?:mnc\d+-)?(?:b\+|(?:[a-z]{2}|(?!car)[a-z]{3})(?:-|$))/.test(dir);
}

/** Rebuild the isolated resource tree on a variant switch, including PR to release. */
function prepare(out, reviewed, env) {
  const config = parse(path.join(source, 'xml/maglev_locales.xml'));
  const locales = Array.from(config.getElementsByTagName('locale'));
  const approved = ['en', ...JSON.parse(fs.readFileSync(path.join(reviewed, 'languages.json'), 'utf8'))];
  const all = locales.map(node => node.getAttribute('android:name'));
  if (approved.some(tag => !all.includes(tag))) throw new Error('Unknown reviewed language');
  const available = isPrBuild(env) ? all : approved;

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
    if (approved.includes(tag)) {
      fs.copyFileSync(path.join(reviewed, 'android', file), path.join(out, file));
    } else {
      // Other apps resolve the text-selection menu's label using their own locale.
      const draft = parse(path.join(source, file));
      for (const item of Array.from(draft.getElementsByTagName('string'))) {
        if (item.getAttribute('name') === 'maglev_process_text') item.parentNode.removeChild(item);
      }
      fs.writeFileSync(path.join(out, file), xml(draft));
    }
  }
  fs.writeFileSync(path.join(out, 'xml/maglev_locales.xml'), xml(config));
  const array = (name, tags) => `<string-array name="maglev_${name}_languages" translatable="false">${tags.map(t => `<item>${t}</item>`).join('')}</string-array>`;
  fs.writeFileSync(path.join(out, 'values/maglev_languages.xml'),
    `<resources>${array('approved', approved)}${array('available', available)}</resources>`);
}

if (require.main === module) {
  prepare(path.join(root, 'modules/maglev-engine/android/build/generated/maglevRes'), path.join(root, 'reviewed'), process.env);
}
module.exports = { prepare, isTranslation };
