// The fonts the app ships: registered by name in MainApplication.kt from the family XML files in
// android/app/src/main/res/font. The JS side only names them (constants/fontStyles.ts FONT_NAMES).
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const MAIN_APPLICATION = 'android/app/src/main/java/com/maglev/MainApplication.kt';
const FONT_DIR = 'android/app/src/main/res/font';

/** { "Inter": "xml_inter", ... } from the addCustomFont lines. */
function registeredFonts(root = ROOT) {
  const src = fs.readFileSync(path.join(root, MAIN_APPLICATION), 'utf8');
  const out = {};
  for (const m of src.matchAll(/addCustomFont\(this,\s*"([^"]+)",\s*R\.font\.(\w+)\)/g)) out[m[1]] = m[2];
  return out;
}

/** The ttf files a family XML file references, as resource names ("inter_400regular"). */
function familyFiles(family, root = ROOT) {
  const file = path.join(root, FONT_DIR, `${family}.xml`);
  if (!fs.existsSync(file)) return null;
  return [...fs.readFileSync(file, 'utf8').matchAll(/@font\/(\w+)/g)].map((m) => m[1]);
}

/** True when every face of every registered family exists as a ttf in the font folder. */
function fontsPresent(root = ROOT) {
  const missing = [];
  for (const [name, family] of Object.entries(registeredFonts(root))) {
    const files = familyFiles(family, root);
    if (!files || !files.length) {
      missing.push(`${name} (${family}.xml)`);
      continue;
    }
    for (const f of files) if (!fs.existsSync(path.join(root, FONT_DIR, `${f}.ttf`))) missing.push(`${name} (${f}.ttf)`);
  }
  return missing;
}

module.exports = { MAIN_APPLICATION, FONT_DIR, registeredFonts, familyFiles, fontsPresent };
