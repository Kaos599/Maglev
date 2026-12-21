#!/usr/bin/env node
/**
 * Parity between the Compose Settings › Licenses screen (ui/screens/settings/licenses) and the
 * React Native original (app/settings/licenses.tsx plus the shared parts it reads:
 * constants/aboutCopy.ts, components/settings/StarTicket.tsx for REPO_URL, constants/licenses.generated.ts).
 *
 * It checks the generated Kotlin rows against the TS data field by field, that the generated
 * file is current (the staleness check), the copy string by string, the page order, the
 * accessibility contract (one button per link with its hint, plain rows without one, 44 dp
 * targets, the section header as a heading) and that no row was retyped by hand.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose. The pure decisions it relies on are executed by LicensesLogicTest
 * under JUnit.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ts = require('typescript');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/settings/licenses';
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
const NAV = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

/** The TS module's exports, so the rows are read, never copied. */
function load(paths) {
  const src = fs.readFileSync(path.join(ROOT, paths), 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const module = { exports: {} };
  new Function('exports', 'module', js)(module.exports, module);
  return module.exports;
}

/** A Kotlin string literal back to its value (the generator escapes \\, \" and \$). */
function unkotlin(lit) {
  const body = lit.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '\\') {
      out += body[i];
      continue;
    }
    const next = body[++i];
    out += next === 'n' ? '\n' : next === 't' ? '\t' : next === 'r' ? '\r' : next;
  }
  return out;
}

/** Whether every bracket, brace and paren closes, outside strings and comments. */
function balanced(src) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      if (src.startsWith('"""', i)) {
        const end = src.indexOf('"""', i + 3);
        if (end < 0) return false;
        i = end + 2;
      } else {
        for (i++; i < src.length && src[i] !== '"'; i++) if (src[i] === '\\') i++;
      }
    } else if (c === "'") {
      for (i++; i < src.length && src[i] !== "'"; i++) if (src[i] === '\\') i++;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) return false;
      i = end + 1;
    } else if ('([{'.includes(c)) {
      stack.push(c);
    } else if (')]}'.includes(c)) {
      if (stack.pop() !== pairs[c]) return false;
    }
  }
  return stack.length === 0;
}

const rnScreen = read('app/settings/licenses.tsx');
const rnCopy = read('constants/aboutCopy.ts');
const rnRepo = read('components/settings/StarTicket.tsx');
const rnSources = [rnScreen, rnCopy, rnRepo, read('constants/licenses.generated.ts')].join('\n');

const ktCopy = read(`${SCREEN}/LicensesCopy.kt`);
const ktLogic = read(`${SCREEN}/LicensesLogic.kt`);
const ktScreen = read(`${SCREEN}/LicensesScreen.kt`);
const ktData = read(`${SCREEN}/LicensesData.kt`);
const ktAll = [ktCopy, ktLogic, ktScreen, ktData].join('\n');
const handwritten = [ktCopy, ktLogic, ktScreen].join('\n');

const { LICENSES } = load('constants/licenses.generated.ts');
const tsRows = LICENSES.map((r) => [r.name, r.version, r.license, r.url]);
const ROW = /^\s*LicenseRow\(("(?:[^"\\]|\\.)*"), ("(?:[^"\\]|\\.)*"), ("(?:[^"\\]|\\.)*"), ("(?:[^"\\]|\\.)*")\),$/;
const ktRows = ktData
  .split('\n')
  .map((line) => ROW.exec(line))
  .filter(Boolean)
  .map((m) => [1, 2, 3, 4].map((i) => unkotlin(m[i])));

// --- the data: generated, never retyped -------------------------------------------------------
console.log('Data: the same rows, generated from the TS file');
check(
  `every TS row is in LicensesData.kt, field by field (${tsRows.length})`,
  JSON.stringify(tsRows) === JSON.stringify(ktRows),
  `TS ${tsRows.length} KT ${ktRows.length}`,
);
check('LicensesData.kt says it is generated and from where', ktData.startsWith('// Generated from constants/licenses.generated.ts by scripts/gen-compose-licenses.js: do not edit.'));
check('the generated rows keep the TS order', JSON.stringify(ktRows.map((r) => r[0])) === JSON.stringify(LICENSES.map((r) => r.name)));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Short crate names are whole words ("ring" must not match "String"); a package id is matched as is.
const mentions = (haystack, name) =>
  /^[\w.-]+$/.test(name) ? new RegExp(`\\b${escapeRe(name)}\\b`).test(haystack) : haystack.includes(name);
const retyped = LICENSES.map((r) => r.name).filter((name) => mentions(handwritten, name));
check(`no licence row is retyped by hand${retyped.length ? ` (${retyped.join(', ')})` : ''}`, retyped.length === 0);
check('the screen reads the generated rows', /licenseSections\(LICENSE_ROWS\)/.test(ktScreen));
check('only the generated file builds a LicenseRow', !/LicenseRow\(/.test(handwritten));
try {
  const out = execFileSync(process.execPath, [path.join(__dirname, 'gen-compose-licenses.js'), '--check'], { encoding: 'utf8' });
  check('the generated file is current (--check)', /is current/.test(out));
} catch (error) {
  check('the generated file is current (--check)', false, String(error.stderr || error.message).trim());
}

// --- copy -------------------------------------------------------------------------------------
console.log('Copy: the same words');
const inventory = [
  'Licenses',
  'Maglev is free software under the GNU General Public License v3.0.',
  'Read the license',
  'Opens the license text on GitHub',
  'Built with',
  'Opens the project page',
];
const missingRn = inventory.filter((s) => !rnSources.includes(s));
const missingKt = inventory.filter((s) => !ktAll.includes(s));
check(
  `every screen string is ported (${inventory.length})${missingRn.length ? ' (not in RN: ' + missingRn.join(' | ') + ')' : ''}${missingKt.length ? ' (not in Kotlin: ' + missingKt.join(' | ') + ')' : ''}`,
  missingRn.length === 0 && missingKt.length === 0,
);
const repoUrl = (rnRepo.match(/export const REPO_URL = '([^']+)'/) || [])[1];
check('the licence URL is the repository LICENSE', Boolean(repoUrl) && ktCopy.includes(`const val licenseUrl = "${repoUrl}/blob/main/LICENSE"`), repoUrl);
const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
const stray = consts.filter(([name, value]) =>
  name === 'licenseUrl' ? value !== `${repoUrl}/blob/main/LICENSE` : !rnSources.includes(value),
);
check(`every LicensesCopy const comes from the RN source (${consts.length})${stray.length ? ' (stray: ' + stray.map((c) => c[0]).join(', ') + ')' : ''}`, stray.length === 0);
const unused = consts.filter(([name]) => !new RegExp(`LicensesCopy\\.${name}\\b`).test(ktAll));
check(`every LicensesCopy const is used${unused.length ? ' (unused: ' + unused.map((c) => c[0]).join(', ') + ')' : ''}`, unused.length === 0);

// --- structure and order ---------------------------------------------------------------------
console.log('Layout: the same cards in the same order');
check('there is no search field to port', !/TextField|search/i.test(rnScreen) && !/TextField/.test(ktScreen));
const introAt = ktLogic.indexOf('intro = LicensesCopy.intro');
const builtAt = ktLogic.indexOf('heading = LicensesCopy.builtWith');
check('the intro card comes before the Built with card', introAt >= 0 && builtAt > introAt);
check('the read link is the intro card\'s one row', /title = LicensesCopy\.read/.test(ktLogic.slice(introAt, builtAt)));
check('the dependency rows keep the generated order', /rows\.map\(::licenseItem\)/.test(ktLogic) && /section\.rows\.forEach/.test(ktScreen));
check('the screen draws the sections in order', /sections\.forEach/.test(ktScreen));
const headingAt = ktScreen.indexOf('SectionHeader(section.heading)');
const cardAt = ktScreen.indexOf('SettingsCard {');
check('the section heading is drawn before its card', headingAt > 0 && cardAt > headingAt);
const loop = ktScreen.slice(ktScreen.indexOf('sections.forEach'), ktScreen.indexOf('section.rows.forEach'));
check('the intro is drawn inside the first card, above its row', /SettingsCard \{[\s\S]*section\.intro/.test(loop));

// --- accessibility ----------------------------------------------------------------------------
console.log('Accessibility: the same roles, labels and hints');
check('only a row with a URL is pressable', /onPress = openLink\(uriHandler, item\.url\)/.test(ktScreen) && /if \(url == null\) return null/.test(ktScreen));
check('a pressable row keeps its hint', /accessibilityHint = item\.hint/.test(ktScreen));
check('the read row opens the licence text with its hint', /url = LicensesCopy\.licenseUrl/.test(ktLogic) && /hint = LicensesCopy\.readHint/.test(ktLogic));
check('the read row keeps the RN file icon', /icon="file"/.test(rnScreen) && /icon = "file"/.test(ktLogic));
check('a row target is at least 44 dp', /heightIn\(min = 56\.dp\)/.test(read(`${KIT}/ListRow.kt`)) && !/heightIn\(min = \d+\.dp\)/.test(ktScreen));
check('the section header is a heading', /heading\(\)/.test(read(`${KIT}/SectionHeader.kt`)));
check('the intro is plain text, not a control', /KitText\(\s*section\.intro/.test(ktScreen));

// --- theme only -------------------------------------------------------------------------------
console.log('Theme only');
const screenNoComments = strip(ktAll);
check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(screenNoComments));
check('no raw Color literal', !/Color\(0x/.test(screenNoComments));

// --- files and wiring -------------------------------------------------------------------------
console.log('Files and wiring');
for (const [name, src] of [
  ['LicensesCopy.kt', ktCopy],
  ['LicensesLogic.kt', ktLogic],
  ['LicensesScreen.kt', ktScreen],
  ['LicensesData.kt', ktData],
]) {
  check(`${name}: balanced brackets`, balanced(src));
}
check('the screen is registered at its route', /"\/settings\/licenses" to ComposeScreen/.test(read(`${NAV}/ComposeScreens.kt`)));
check('the screen route exists in the registry', /Destination\("\/settings\/licenses"/.test(read(`${NAV}/RouteRegistry.kt`)));
check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-licenses|ui|'));
check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-licenses.js'));

console.log('The pure contract is a JUnit test');
const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/settings/licenses/LicensesLogicTest.kt';
check('LicensesLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
for (const name of ['the licence text link', 'in order', 'opens its page', 'stays plain', 'complete']) {
  check(`the logic test covers ${name}`, test.includes(name));
}

console.log(failed === 0 ? '\ncompose licenses: all checks passed' : `\ncompose licenses: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
