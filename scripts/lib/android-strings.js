const fs = require('node:fs/promises');
const path = require('node:path');
const { XML } = require('expo/config-plugins');

const defaults = path.join(__dirname, '../../modules/maglev-engine/android/src/main/res/values/strings.xml');

async function readResources() {
  const { resources } = await XML.parseXMLAsync(await fs.readFile(defaults, 'utf8'));
  if (!resources) throw new Error(`Missing resources element in ${defaults}`);
  return resources;
}

/** Default Android strings keyed by resource name, with Android's escapes decoded. */
async function readAndroidStrings() {
  const { string = [] } = await readResources();
  return Object.fromEntries(string.map(({ $, _ }) => [$.name, XML.unescapeAndroidString(_ ?? '')]));
}

/** Default Android plural resources keyed by resource name and quantity. */
async function readAndroidPlurals() {
  const { plurals = [] } = await readResources();
  return Object.fromEntries(plurals.map(({ $, item }) => [$.name, Object.fromEntries(
    item.map((entry) => [entry.$.quantity, XML.unescapeAndroidString(entry._ ?? '')]),
  )]));
}

module.exports = { readAndroidStrings, readAndroidPlurals };
