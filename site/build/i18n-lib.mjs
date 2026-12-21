// Shared helpers for the localized site pages.
//
// English is the source of truth: home-page prose and chrome labels live in
// i18n/en.json, and the long-form sections (features, FAQ, How it works, screen
// alt text) come from content.json. A locale file under i18n/<code>.json has
// exactly the same flat keys, so a missing or extra key is easy to catch.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const I18N_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'i18n');

/** Rows the home-page comparison teaser shows, in order. */
export const TEASER_ROWS = ['video-sites', 'plain-links', 'torrents', 'browser', 'hls', 'subtitles', 'torrent-search', 'no-ads', 'open-source'];

export const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The ordered language menu: code, hreflang, dir and native label. */
export function languages() {
  return readJson(path.join(I18N_DIR, '..', 'i18n.json')).languages;
}

/** One locale file, or undefined when that language has not been translated yet. */
export function readLocale(code) {
  const file = path.join(I18N_DIR, `${code}.json`);
  return fs.existsSync(file) ? readJson(file) : undefined;
}

/** English strings for the long-form content sections, keyed like a locale file. */
export function contentStrings(C, cmp) {
  const out = {};
  for (const f of C.features) {
    out[`content.feature.${f.id}.title`] = f.title;
    out[`content.feature.${f.id}.text`] = f.text;
    f.specs.forEach((s, i) => { out[`content.feature.${f.id}.specs.${i}`] = s; });
  }
  (C.faq || []).forEach(([q, a], i) => {
    out[`content.faq.${i}.q`] = q;
    out[`content.faq.${i}.a`] = a;
  });
  (C.howItWorks || []).forEach((h, i) => {
    out[`content.how.${i}.title`] = h.title;
    out[`content.how.${i}.text`] = h.text;
  });
  (C.screens || []).forEach((s) => { out[`content.screen.${s.id}`] = s.description; });
  if (cmp) for (const id of TEASER_ROWS) {
    const row = cmp.rows.find((r) => r.id === id);
    if (row) out[`home.compare.rows.${id}`] = row.label;
  }
  return out;
}

/** The full English template every locale file must match, key for key. */
export function template(C, cmp) {
  return { ...readJson(path.join(I18N_DIR, 'en.json')), ...contentStrings(C, cmp) };
}

/** One translated string. Throws instead of silently shipping English. */
export function lookup(strings, key) {
  const v = strings && strings[key];
  if (typeof v !== 'string' || v.trim() === '') throw new Error(`i18n: missing "${key}"`);
  return v;
}

/** Replaces {{NAME}} placeholders; an unknown one is a build error, not output. */
export function fillVars(s, vars = {}) {
  return String(s).replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, name) => {
    if (!(name in vars)) throw new Error(`i18n: no value for ${m}`);
    return String(vars[name]);
  });
}
