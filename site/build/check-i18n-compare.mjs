#!/usr/bin/env node
// Checks compare-page translations against the English template.
//   node site/build/check-i18n-compare.mjs          # every i18n/compare/<code>.json
//   node site/build/check-i18n-compare.mjs de       # just these (any code, so a test copy works)
// The English template (i18n/compare/en.json) is always checked first: it must be
// complete, and it must still match the English prose in compare.json.
// Rules: key parity, no empty values, placeholder parity, markdown link-target
// parity, title/description width (30-70 / 120-160 columns), unique titles and
// descriptions. Exits 1 on any error.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { I18N_DIR, languages, readJson } from './i18n-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(I18N_DIR, 'compare');
const TEMPLATE = path.join(DIR, 'en.json');
const T = readJson(TEMPLATE);
const KEYS = Object.keys(T).sort();

const errors = [];
const err = (code, msg) => errors.push(`${code}: ${msg}`);

/** East Asian wide code points count as two columns, like check-i18n.mjs. */
const isWide = (cp) =>
  (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
  (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) ||
  (cp >= 0x1f300 && cp <= 0x1f64f) || (cp >= 0x20000 && cp <= 0x3fffd);
const width = (s) => [...s].reduce((n, ch) => n + (isWide(ch.codePointAt(0)) ? 2 : 1), 0);

const placeholders = (s) => [...String(s).matchAll(/\{\{([A-Z0-9_]+)\}\}/g)].map((m) => m[1]).sort();
const links = (s) => [...String(s).matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).sort();
/** Every {{NAME}} the build knows how to fill; a typo would otherwise throw only at build time. */
const KNOWN = new Set(['APP', 'DATE', 'N', 'PARTS', 'ICON_YES', 'ICON_PARTIAL', 'ICON_NO', 'ICON_NOT_YET']);

/** One value, checked on its own: a string, filled, no leftover marker, balanced placeholders. */
function checkValue(code, key, v) {
  if (typeof v !== 'string' || !v.trim()) return err(code, `empty value ${key}`);
  if (/\b(TODO|TBD|FIXME|XXX|TRANSLATE)\b|\[TBD\]|\uFFFD/.test(v)) err(code, `placeholder left in ${key}`);
  if (v.replace(/\{\{[A-Z0-9_]+\}\}/g, '').includes('{{') || v.replace(/\{\{[A-Z0-9_]+\}\}/g, '').includes('}}')) err(code, `unbalanced {{ }} in ${key}`);
  for (const name of placeholders(v)) if (!KNOWN.has(name)) err(code, `unknown placeholder {{${name}}} in ${key}`);
}

// ---------------------------------------------------------------- the template
for (const k of KEYS) checkValue('en', k, T[k]);
for (const k of KEYS) {
  if (links(T[k]).length !== (String(T[k]).match(/\[[^\]]+\]\(/g) || []).length) err('en', `malformed markdown link in ${k}`);
}

/** The English values that come from compare.json, so a data change can't leave the template stale. */
function expectedFromData() {
  const out = {};
  const file = path.join(HERE, 'compare.json');
  if (!fs.existsSync(file)) return out;
  const d = readJson(file);
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  out['compare.title'] = d.page.title;
  out['compare.description'] = d.page.description;
  out['compare.intro'] = d.page.intro;
  out['compare.method'] = d.method;
  for (const r of d.rows) {
    out[`compare.rows.${r.id}`] = r.label;
    out[`compare.help.${r.id}`] = r.help;
    for (const [app, text] of Object.entries(r.notes || {})) out[`compare.footnote.${r.id}.${app}`] = text;
  }
  for (const g of new Set(d.rows.map((r) => r.group))) out[`compare.groups.${slug(g)}`] = g;
  d.page.sections.forEach((s, i) => {
    out[`compare.sections.${i}.heading`] = s.heading;
    s.body.forEach((b, j) => { out[`compare.sections.${i}.body.${j}`] = b; });
  });
  for (const x of d.alternatives || []) out[`compare.alt.answer.${x.app}`] = x.answer;
  d.page.faq.forEach((f, i) => {
    out[`compare.faq.${i}.q`] = f.q;
    out[`compare.faq.${i}.a`] = f.a;
  });
  return out;
}
for (const [k, v] of Object.entries(expectedFromData())) {
  if (!(k in T)) err('en', `template is missing ${k} (compare.json has it)`);
  else if (T[k] !== v) err('en', `template is stale: ${k} differs from compare.json`);
}

// ---------------------------------------------------------------- each locale
const wanted = process.argv.slice(2);
const codes = wanted.length
  ? wanted.filter((c) => c !== 'en')
  : languages().map((l) => l.code).filter((code) => fs.existsSync(path.join(DIR, `${code}.json`)));

const titles = new Map([[T['compare.title'].trim(), 'en']]);
const descriptions = new Map([[T['compare.description'].trim(), 'en']]);
const checked = [];
for (const code of codes) {
  const file = path.join(DIR, `${code}.json`);
  if (!fs.existsSync(file)) { err(code, `no ${path.relative(path.resolve(HERE, '../..'), file)}`); continue; }
  const S = readJson(file);
  if (S && typeof S === 'object' && S.strings) { err(code, 'expected a flat key map like i18n/compare/en.json, found the landing-page shape (code/strings)'); continue; }
  for (const k of KEYS) if (!(k in S)) err(code, `missing key ${k}`);
  for (const k of Object.keys(S)) if (!(k in T)) err(code, `extra key ${k}`);
  let ok = 0;
  for (const k of KEYS) {
    if (!(k in S)) continue;
    checkValue(code, k, S[k]);
    ok++;
    if (placeholders(T[k]).join() !== placeholders(S[k]).join()) err(code, `placeholders differ in ${k}: expected ${placeholders(T[k]).join(', ') || 'none'}, got ${placeholders(S[k]).join(', ') || 'none'}`);
    if (links(T[k]).join() !== links(S[k]).join()) err(code, `markdown link targets differ in ${k}: expected ${links(T[k]).join(', ') || 'none'}, got ${links(S[k]).join(', ') || 'none'}`);
  }
  const title = S['compare.title'];
  const description = S['compare.description'];
  if (typeof title === 'string' && (width(title) < 30 || width(title) > 70)) err(code, `title width ${width(title)} outside 30-70: ${title}`);
  if (typeof description === 'string' && (width(description) < 120 || width(description) > 160)) err(code, `description width ${width(description)} outside 120-160`);
  if (typeof title === 'string') {
    if (titles.has(title.trim())) err(code, `title is not unique (same as ${titles.get(title.trim())})`);
    else titles.set(title.trim(), code);
  }
  if (typeof description === 'string') {
    if (descriptions.has(description.trim())) err(code, `description is not unique (same as ${descriptions.get(description.trim())})`);
    else descriptions.set(description.trim(), code);
  }
  checked.push(`${code}: ${ok}/${KEYS.length} keys`);
}

if (checked.length) for (const line of checked) console.log(line);
if (errors.length) {
  console.error(`\nErrors (${errors.length}):`);
  for (const e of [...new Set(errors)].slice(0, 200)) console.error(`  x ${e}`);
  if (new Set(errors).size > 200) console.error(`  ... and ${new Set(errors).size - 200} more`);
  process.exit(1);
}
console.log(`en: template, ${KEYS.length} keys, complete and in sync with compare.json`);
console.log(`\nOK: ${checked.length} compare locale(s), ${KEYS.length} keys each.`);
