#!/usr/bin/env node
// Checks every translated locale against the English template.
//   node site/build/check-i18n.mjs            # all locales that exist
//   node site/build/check-i18n.mjs fa hi ru   # just these
// Exits 1 on any error. Warnings (Persian ZWNJ, bidi hints) are printed but do
// not fail the run; review them before opening a pull request.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { I18N_DIR, languages, readJson, readLocale, template } from './i18n-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, '..');
const C = readJson(path.join(HERE, 'content.json'));
const CMP = fs.existsSync(path.join(HERE, 'compare.json')) ? readJson(path.join(HERE, 'compare.json')) : null;
const T = template(C, CMP);
const KEYS = Object.keys(T).sort();

const errors = [];
const warnings = [];
const err = (code, msg) => errors.push(`${code}: ${msg}`);
const warn = (code, msg) => warnings.push(`${code}: ${msg}`);

/** Keys that stay English on purpose: code, brand names and the credits line. */
const ENGLISH_ALLOWED = new Set(['chrome.footer.fine', 'home.install.verifyCode']);

/** East Asian wide code points count as two columns, so 30-70 means the same visual room in every script. */
const isWide = (cp) =>
  (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
  (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) ||
  (cp >= 0x1f300 && cp <= 0x1f64f) || (cp >= 0x20000 && cp <= 0x3fffd);
const width = (s) => [...s].reduce((n, ch) => n + (isWide(ch.codePointAt(0)) ? 2 : 1), 0);

/** Digits are compared as ASCII so Persian ۳۲, Devanagari ३२ and Arabic ٣٢ still count as 32. */
const DIGITS = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9', '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
const asciiDigits = (s) => s.replace(/[۰-۹٠-٩०-९০-৯]/g, (d) => DIGITS[d] || d);

/** Brand and technical words that never translate. */
const ANCHORS = ['Maglev', 'GitHub', 'Obtainium', 'yt-dlp', 'GPL-3.0', 'VLC', 'SHA-256', 'HLS', 'DASH', 'TorBox', 'AllDebrid', 'Real-Debrid', 'Offcloud', 'Pixelarticons', 'Silkscreen'];
/** Facts whose number must survive translation. Checked only where the English source states them. */
const NUMBER_FACTS = [/Android 7\.0/g, /32[- ](?:part|section|connection)/gi, /40\+/g, /1,?000\+/g, /16 ?KB/g, /4K/g];

const urls = (s) => [...String(s).matchAll(/https?:\/\/[^\s)\]"'<>]+/g)].map((m) => m[0]);
const placeholders = (s) => [...String(s).matchAll(/\{\{([A-Z0-9_]+)\}\}/g)].map((m) => m[1]).sort();
const ltr = (s) => /[A-Za-z]/.test(String(s).replace(/https?:\/\/\S+/g, '').replace(/Maglev|GitHub|Obtainium|Android|APK|GPL|HLS|DASH|RSS|KB|MB|SHA|VLC|yt-dlp|Wi-Fi|Play Store|YouTube|Instagram|TikTok|Reddit|Vimeo|X/g, ''));

function checkBidi(code, key, value) {
  const isolated = (s) => /\u2066[^\u2069]*\u2069/u.test(s) || /<bdi>[\s\S]*?<\/bdi>/u.test(s);
  // Link targets are syntax, not visible text: (compare/) must stay exactly as it is.
  const visible = String(value).replace(/\]\([^)]*\)/g, ']');
  for (const m of visible.matchAll(/\(([^)]*)\)/g)) {
    if (ltr(m[1]) && !isolated(m[1])) warn(code, `RTL mixed parenthesis not isolated in ${key}: ${m[0].slice(0, 60)}`);
  }
  // A URL, version, APK name or acronym touching RTL text can drag its punctuation to the wrong side.
  const risky = (t) => /\d/.test(t) || /[-_./]/.test(t) || /^[A-Z]{2,}$/.test(t);
  for (const m of String(value).matchAll(/[A-Za-z0-9][A-Za-z0-9.+#_/-]{2,}/g)) {
    const before = value[m.index - 1] || '';
    const after = value[m.index + m[0].length] || '';
    if (risky(m[0]) && /[\u0590-\u08FF]/.test(before + after) && !isolated(value.slice(Math.max(0, m.index - 3), m.index + m[0].length + 3))) {
      warn(code, `RTL text touches LTR token "${m[0]}" in ${key}`);
      break;
    }
  }
}

// Common Persian words that contain a suffix shape but are not suffixed forms.
const FA_OK = new Set(['میان', 'میانه', 'میز', 'میزان', 'میزبان', 'میزبانی', 'میکرو', 'میلیون', 'میلیارد', 'میلی', 'میوه', 'میهن', 'میراث', 'میدان', 'تنها', 'رها', 'بها', 'انتها', 'انتهای', 'گیاه', 'نگاه', 'آگاه', 'کوتاه']);
function checkZwnj(code, key, value) {
  if (code !== 'fa') return;
  const s = String(value);
  const wordAt = (i, len) => {
    const head = s.slice(0, i + len).split(/[^\u0621-\u06CC\u200C]/).pop();
    const tail = s.slice(i + len).split(/[^\u0621-\u06CC\u200C]/)[0];
    return `${head}${tail}`;
  };
  const flags = [];
  for (const m of s.matchAll(/[\u0621-\u06CC]های/g)) {
    const word = wordAt(m.index, 3);
    if (!FA_OK.has(word)) flags.push(`"${word}" probably needs a نیم‌فاصله before های`);
  }
  for (const m of s.matchAll(/[\u0621-\u06CC]ها(?=[\s،.:;!؟»«"')]|$)/g)) {
    const word = wordAt(m.index, 2);
    if (!FA_OK.has(word)) flags.push(`"${word}" probably needs a نیم‌فاصله before ها`);
  }
  for (const m of s.matchAll(/(?:^|[\s(«"'])(می|نمی)(?=[\u0621-\u06CC])/g)) {
    const word = s.slice(m.index + m[0].indexOf(m[1])).split(/[\s،.:;!؟»«"'()]/)[0];
    if (!FA_OK.has(word)) flags.push(`"${word}" probably needs a نیم‌فاصله after ${m[1]}`);
  }
  for (const m of s.matchAll(/متنباز|جستجو(?![ی])|کتابها(?=[\s،.:;!؟»«"')]|$)/g)) flags.push(`"${m[0]}" بدون نیم‌فاصله`);
  for (const f of flags.slice(0, 4)) warn(code, f);
}

function checkLocale(meta) {
  const code = meta.code;
  const loc = readLocale(code);
  if (!loc) return err(code, 'missing file site/build/i18n/<code>.json');
  if (loc.code !== code || loc.hreflang !== meta.hreflang || loc.dir !== meta.dir || loc.label !== meta.label) err(code, 'code/hreflang/dir/label do not match i18n.json');
  if (meta.dir === 'rtl' && !['fa', 'ur', 'ar', 'he'].includes(loc.hreflang)) err(code, 'RTL language has an unexpected hreflang');

  if (typeof loc.title !== 'string' || width(loc.title) < 30 || width(loc.title) > 70) err(code, `title width ${loc.title ? width(loc.title) : 0} outside 30-70: ${loc.title || '(missing)'}`);
  if (typeof loc.description !== 'string' || width(loc.description) < 120 || width(loc.description) > 160) err(code, `description width ${loc.description ? width(loc.description) : 0} outside 120-160`);

  const S = loc.strings || {};
  const keys = Object.keys(S);
  for (const k of KEYS) if (!(k in S)) err(code, `missing key ${k}`);
  for (const k of keys) if (!(k in T)) err(code, `extra key ${k}`);

  let checked = 0;
  for (const k of KEYS) {
    const v = S[k];
    if (typeof v !== 'string' || v.trim() === '') { err(code, `empty value ${k}`); continue; }
    checked++;
    if (/\b(TODO|TBD|FIXME|XXX|TRANSLATE)\b|\[TBD\]|\uFFFD/.test(v)) err(code, `placeholder left in ${k}`);
    const ep = placeholders(T[k]).join(',');
    const gp = placeholders(v).join(',');
    if (ep !== gp) err(code, `placeholders differ in ${k}: expected ${ep || 'none'}, got ${gp || 'none'}`);
    const eu = new Set(urls(T[k]));
    const gu = new Set(urls(v));
    for (const u of eu) if (!gu.has(u)) err(code, `link missing in ${k}: ${u}`);
    for (const u of gu) if (!eu.has(u)) err(code, `invented link in ${k}: ${u}`);
    for (const a of ANCHORS) if (T[k].includes(a) && !v.includes(a)) err(code, `"${a}" must stay untranslated in ${k}`);
    const enNum = asciiDigits(T[k]);
    for (const re of NUMBER_FACTS) {
      re.lastIndex = 0;
      if (re.test(enNum)) {
        const token = enNum.match(re)[0].match(/\d+[.,]?\d*/)[0].replace(',', '');
        if (!asciiDigits(v).includes(token)) err(code, `number ${token} missing in ${k}`);
      }
    }
    if (!ENGLISH_ALLOWED.has(k) && v === T[k] && /[A-Za-z]{3} [A-Za-z]{3}/.test(T[k]) && T[k].length > 25) {
      warn(code, `same as English (check it is intentional): ${k}`);
    }
    if (meta.dir === 'rtl') checkBidi(code, k, v);
    checkZwnj(code, k, v);
  }
  const langs = languages().map((l) => l.label);
  if (!langs.includes(loc.label)) err(code, 'label is not one of the language menu labels');
  return { code, checked };
}

const wanted = process.argv.slice(2);
const metas = languages().filter((l) => !wanted.length || wanted.includes(l.code));
const ok = [];
for (const m of metas) {
  const r = checkLocale(m);
  if (r) ok.push(r);
}
const shown = (list, n = 12) => [...new Set(list)].slice(0, n).map((m) => `  - ${m}`).join('\n');
const warnLines = [...new Set(warnings)];
for (const r of ok) console.log(`${r.code}: ${r.checked}/${KEYS.length} keys checked`);
if (warnLines.length) {
  console.log(`\nWarnings (${warnLines.length}):`);
  for (const w of warnLines.slice(0, 80)) console.log(`  ! ${w}`);
  if (warnLines.length > 80) console.log(`  ... and ${warnLines.length - 80} more`);
}
if (errors.length) {
  console.error(`\nErrors (${errors.length}):`);
  for (const e of [...new Set(errors)].slice(0, 200)) console.error(`  x ${e}`);
  if (new Set(errors).size > 200) console.error(`  ... and ${new Set(errors).size - 200} more`);
  process.exit(1);
}
console.log(`\nOK: ${ok.length} locale(s), ${KEYS.length} keys each.`);
