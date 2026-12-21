#!/usr/bin/env node
// Checks the translated intent guide pages against pages/_template.json.
//   node site/build/check-i18n-pages.mjs [code...]
// Same rules as check-i18n.mjs: key parity, placeholders, link targets,
// untranslated brand tokens, title/description width, bidi and ZWNJ warnings.
import fs from 'node:fs';
import path from 'node:path';
import { I18N_DIR, languages, readJson } from './i18n-lib.mjs';

const DIR = path.join(I18N_DIR, 'pages');
const T = readJson(path.join(DIR, '_template.json'));
const KEYS = Object.keys(T).sort();
const METAS = languages();

const errors = [];
const warnings = [];
const err = (code, msg) => errors.push(`${code}: ${msg}`);
const warn = (code, msg) => warnings.push(`${code}: ${msg}`);

const isWide = (cp) => (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x20000 && cp <= 0x3fffd);
const width = (s) => [...s].reduce((n, ch) => n + (isWide(ch.codePointAt(0)) ? 2 : 1), 0);
const links = (s) => [...String(s).matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).sort();
const urls = (s) => [...String(s).matchAll(/https?:\/\/[^\s)\]"'<>]+/g)].map((m) => m[0]).sort();
const placeholders = (s) => [...String(s).matchAll(/\{\{([A-Z0-9_]+)\}\}/g)].map((m) => m[1]).sort();
const ANCHORS = ['Maglev', 'GitHub', 'Obtainium', 'yt-dlp', 'GPL-3.0', 'VLC', 'SHA-256', 'HLS', 'DASH'];
const RTL = new Set(['fa', 'ur', 'ar']);

for (const meta of METAS) {
  const file = path.join(DIR, `${meta.code}.json`);
  if (!fs.existsSync(file)) continue;
  const loc = readJson(file);
  const code = meta.code;
  if (loc.code !== code || loc.hreflang !== meta.hreflang || loc.dir !== meta.dir || loc.label !== meta.label) err(code, 'metadata does not match i18n.json');
  const S = loc.strings || {};
  for (const k of KEYS) if (!(k in S)) err(code, `missing key ${k}`);
  for (const k of Object.keys(S)) if (!(k in T)) err(code, `extra key ${k}`);
  for (const k of KEYS) {
    const v = S[k];
    if (typeof v !== 'string' || !v.trim()) { err(code, `empty value ${k}`); continue; }
    if (/\b(TODO|TBD|FIXME)\b|\uFFFD/.test(v)) err(code, `placeholder left in ${k}`);
    if (placeholders(T[k]).join() !== placeholders(v).join()) err(code, `placeholders differ in ${k}`);
    if (/\.title$/.test(k) && (width(v) < 30 || width(v) > 70)) err(code, `title width ${width(v)} outside 30-70 in ${k}`);
    if (/\.description$/.test(k) && (width(v) < 120 || width(v) > 160)) err(code, `description width ${width(v)} outside 120-160 in ${k}`);
    if (links(T[k]).join() !== links(v).join()) err(code, `markdown link targets differ in ${k}: ${links(T[k]).join()} vs ${links(v).join()}`);
    if (urls(T[k]).join() !== urls(v).join()) err(code, `URLs differ in ${k}`);
    for (const a of ANCHORS) if (T[k].includes(a) && !v.includes(a)) err(code, `"${a}" must stay untranslated in ${k}`);
    for (const n of ['1,000', '40+', '32', '4K', '16 KB', '7.0']) if (T[k].includes(n) && !v.includes(n) && !v.includes(n.replace(',', ''))) warn(code, `number ${n} missing in ${k}`);
    if (RTL.has(meta.hreflang.split('-')[0])) {
      const isolated = (s) => /\u2066[^\u2069]*\u2069/u.test(s);
      const visible = v.replace(/\]\([^)]*\)/g, ']');
      for (const m of visible.matchAll(/\(([^)]*)\)/g)) if (/[A-Za-z]/.test(m[1]) && !isolated(m[1])) warn(code, `RTL parenthesis not isolated in ${k}: ${m[0].slice(0, 50)}`);
    }
  }
  console.log(`${code}: ${KEYS.length - KEYS.filter((k) => !(k in S)).length}/${KEYS.length} keys checked`);
}

const warnLines = [...new Set(warnings)];
if (warnLines.length) {
  console.log(`\nWarnings (${warnLines.length}):`);
  for (const w of warnLines.slice(0, 60)) console.log(`  ! ${w}`);
}
if (errors.length) {
  console.error(`\nErrors (${errors.length}):`);
  for (const e of [...new Set(errors)].slice(0, 120)) console.error(`  x ${e}`);
  process.exit(1);
}
console.log('\nOK: guide page locales match the template.');
