#!/usr/bin/env node
// node scripts/import-translations.js <folder> <English commit the texts were made from> [language...]
//
// Reads <language>.json (flat message IDs) and <language>-strings.xml from the folder and writes locales/<language>.json
// and the Android strings.xml. A message whose English has changed since that commit is left out, so the app shows
// English for it. It writes the same files again from the same input.
process.removeAllListeners('warning');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { XML } = require('expo/config-plugins');
const { reviewChanges } = require('./catalog-changes.js');

const root = path.join(__dirname, '..');
const RES = 'modules/maglev-engine/android/src/main/res';
const ENGLISH_XML = RES + '/values/strings.xml';
/** Language to Android resource folder. */
const FOLDERS = { es: 'values-es', ko: 'values-ko', 'zh-Hans': 'values-b+zh+Hans', 'zh-Hant': 'values-b+zh+Hant', ja: 'values-ja' };

/** Message IDs with dots, back to the nested catalog. */
function nest(flat) {
  const tree = {};
  for (const [id, text] of Object.entries(flat)) {
    const names = id.split('.');
    const last = names.pop();
    let node = tree;
    for (const name of names) node = node[name] ??= {};
    node[last] = text;
  }
  return tree;
}

/** Each string and plural element of an Android file as written, by kind and name. */
function elements(xml) {
  const found = new Map();
  for (const m of xml.matchAll(/<(string|plurals) name="([^"]+)"[^>]*>[^]*?<[/]\1>/g)) found.set(m[1] + '.' + m[2], m[0]);
  return found;
}

/** The arguments of a text in a fixed order, such as "%1$d,%2$s". */
const args = (text) => [...new Set(text.match(/%[0-9]+[$][^a-zA-Z%]*[a-zA-Z]/g) ?? [])].sort().join(',');

function currentAndroid(before, now, target) {
  const kept = [];
  for (const [id, english] of elements(now)) {
    const text = elements(target).get(id);
    if (!text || elements(before).get(id) !== english) continue;
    if (args(text) !== args(english)) throw new Error('Check the arguments of ' + id);
    kept.push('    ' + text);
  }
  return '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n' + kept.join('\n') + '\n</resources>\n';
}

async function main() {
  const [folder, commit, ...only] = process.argv.slice(2);
  if (!folder || !commit) throw new Error('Pass the folder with the texts and the English commit they were made from.');
  const old = (file) => execFileSync('git', ['show', commit + ':' + file], { cwd: root, encoding: 'utf8', maxBuffer: 1e8 });
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const englishBefore = JSON.parse(old('locales/en.json'));
  const english = JSON.parse(read('locales/en.json'));
  const xmlBefore = old(ENGLISH_XML);
  const xml = read(ENGLISH_XML);
  for (const language of only.length ? only : Object.keys(FOLDERS)) {
    if (!Object.hasOwn(FOLDERS, language)) throw new Error('Unknown language ' + language);
    const json = path.join(folder, language + '.json');
    const strings = path.join(folder, language + '-strings.xml');
    if (!fs.existsSync(json) || !fs.existsSync(strings)) {
      console.log(language + ': no texts yet, skipped');
      continue;
    }
    const { reusable } = reviewChanges(englishBefore, english, nest(JSON.parse(fs.readFileSync(json, 'utf8'))));
    const android = currentAndroid(xmlBefore, xml, fs.readFileSync(strings, 'utf8'));
    await XML.parseXMLAsync(android);
    fs.writeFileSync(path.join(root, 'locales', language + '.json'), JSON.stringify(nest(reusable), null, 2) + '\n');
    fs.mkdirSync(path.join(root, RES, FOLDERS[language]), { recursive: true });
    fs.writeFileSync(path.join(root, RES, FOLDERS[language], 'strings.xml'), android);
    console.log(language + ': ' + Object.keys(reusable).length + ' app messages, ' + elements(android).size + ' Android messages');
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
