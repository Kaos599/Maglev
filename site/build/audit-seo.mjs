#!/usr/bin/env node
// Audits every built HTML page for SEO/GEO basics:
//   node site/build/audit-seo.mjs
// Covers site/ (English + localized landing pages) and docs-site/dist when it exists.
// Checks lang/dir, one h1, title and description width, slashless canonical,
// JSON-LD that parses with no dangling @id, reciprocal hreflang, and a sitemap
// with no duplicate URLs where every <loc> maps to a real file. Exit 1 on failure.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SITE = path.join(ROOT, 'site');
const DOCS = path.join(ROOT, 'docs-site', 'dist');
const SITE_URL = 'https://harshdayal.dev/maglev';
const DOCS_URL = `${SITE_URL}/docs`;

const problems = [];
const fail = (page, msg) => problems.push(`${page}: ${msg}`);

const isWide = (cp) =>
  (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) ||
  (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) ||
  (cp >= 0x1f300 && cp <= 0x1f64f) || (cp >= 0x20000 && cp <= 0x3fffd);
const width = (s) => [...s].reduce((n, ch) => n + (isWide(ch.codePointAt(0)) ? 2 : 1), 0);
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (e.name.endsWith('.html')) out.push(full);
  }
  return out;
};

const pageUrl = (file, root, base) => {
  const rel = path.relative(root, file).split(path.sep).join('/');
  if (rel === 'index.html') return base;
  return `${base}/${rel.replace(/\/index\.html$/, '').replace(/\.html$/, '')}`;
};

const RTL = new Set(['fa', 'ur', 'ar']);
const LANG_BY_CODE = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(SITE, 'build', 'i18n.json'), 'utf8')).languages.map((l) => [l.code, l.hreflang]));
const pages = [];

function parse(file, root, base) {
  const html = fs.readFileSync(file, 'utf8');
  const name = path.relative(root, file).split(path.sep).join('/');
  const url = pageUrl(file, root, base);
  const htmlTag = (html.match(/<html([^>]*)>/) || [])[1] || '';
  const lang = (htmlTag.match(/\blang="([^"]+)"/) || [])[1] || '';
  const dir = (htmlTag.match(/\bdir="([^"]+)"/) || [])[1] || 'ltr';
  const title = decode((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
  const desc = decode((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '');
  const canon = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map((m) => m[1]);
  if (/404\.html$/.test(name)) {
    if (canon.length) fail(name, '404 page has a canonical');
    return null;
  }
  const alts = [...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]]);
  const h1 = (html.match(/<h1[\s>]/g) || []).length;
  const noindex = /<meta name="robots" content="[^"]*noindex/i.test(html);
  const lds = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);

  if (!lang) fail(name, 'missing <html lang>');
  const first = name.split('/')[0];
  if (LANG_BY_CODE[first] && name !== 'index.html' && lang !== LANG_BY_CODE[first]) fail(name, `html lang ${lang} does not match locale ${first} (${LANG_BY_CODE[first]})`);
  if (formatExpectedDir(lang) === 'rtl' && dir !== 'rtl') fail(name, `lang ${lang} needs dir="rtl"`);
  if (formatExpectedDir(lang) !== 'rtl' && dir === 'rtl') fail(name, `dir="rtl" on a non-RTL lang ${lang}`);
  if (h1 !== 1) fail(name, `${h1} h1 elements (want exactly 1)`);
  if (!title) fail(name, 'missing title');
  else if (width(title) < 30 || width(title) > 70) fail(name, `title width ${width(title)} outside 30-70: ${title}`);
  if (!desc) fail(name, 'missing description');
  else if (width(desc) < 120 || width(desc) > 160) fail(name, `description width ${width(desc)} outside 120-160`);
  if (canon.length !== 1) fail(name, `${canon.length} canonical links (want 1)`);
  for (const c of canon) {
    if (c.endsWith('/') || c.endsWith('.html')) fail(name, `canonical not slashless/extensionless: ${c}`);
    if (!c.startsWith(base)) fail(name, `canonical outside ${base}: ${c}`);
  }
  const defined = new Set();
  const refs = [];
  for (const [i, raw] of lds.entries()) {
    let data;
    try { data = JSON.parse(raw); } catch (e) { fail(name, `JSON-LD block ${i + 1} does not parse: ${e.message}`); continue; }
    const visit = (v) => {
      if (Array.isArray(v)) return v.forEach(visit);
      if (!v || typeof v !== 'object') return;
      if (typeof v['@id'] === 'string') {
        if (Object.keys(v).length === 1) refs.push(v['@id']); else defined.add(v['@id']);
      }
      Object.values(v).forEach(visit);
    };
    visit(data);
  }
  for (const r of new Set(refs)) if (!defined.has(r) && r.startsWith(base)) fail(name, `dangling JSON-LD @id ${r}`);
  return { name, url, lang, dir, alts, canon, noindex };
}

function formatExpectedDir(lang) {
  return RTL.has(lang.split('-')[0]) ? 'rtl' : 'ltr';
}

if (!fs.existsSync(SITE)) {
  console.error('site/ not found');
  process.exit(1);
}
for (const f of walk(SITE)) {
  const p = parse(f, SITE, SITE_URL);
  if (p) pages.push(p);
}
if (fs.existsSync(DOCS)) {
  for (const f of walk(DOCS)) {
    const p = parse(f, DOCS, DOCS_URL);
    if (p) pages.push(p);
  }
}

// hreflang reciprocity: every alternate of a page must list that page back, with x-default on the default.
const byUrl = new Map(pages.map((p) => [p.url, p]));
for (const p of pages) {
  if (p.noindex && p.canon.includes(p.url)) fail(p.name, 'noindex page canonicals to itself');
  if (!p.alts.length) continue;
  if (p.noindex) fail(p.name, `noindex page still has ${p.alts.length} hreflang alternates`);
  const set = new Set(p.alts.map(([l, h]) => `${l} ${h.replace(/\/$/, '')}`));
  for (const [l, h] of p.alts) {
    const target = byUrl.get(h.replace(/\/$/, ''));
    if (!target) { fail(p.name, `hreflang ${l} points to missing page ${h}`); continue; }
    if (target.noindex) { fail(p.name, `hreflang ${l} points to noindex page ${h}`); continue; }
    const back = new Set(target.alts.map(([tl, th]) => `${tl} ${th.replace(/\/$/, '')}`));
    for (const entry of set) if (!back.has(entry)) fail(p.name, `hreflang ${l} (${h}) does not link back to ${entry}`);
  }
}

// Sitemaps: no duplicate URLs, and every <loc> maps to a built file.
function fileFor(loc) {
  const clean = loc.replace(/\/$/, '');
  if (clean === SITE_URL) return path.join(SITE, 'index.html');
  if (clean === DOCS_URL) return path.join(DOCS, 'index.html');
  if (clean.startsWith(`${DOCS_URL}/`)) return path.join(DOCS, `${clean.slice(DOCS_URL.length + 1)}.html`);
  if (clean.startsWith(`${SITE_URL}/`)) return path.join(SITE, clean.slice(SITE_URL.length + 1), 'index.html');
  return null;
}
const sitemaps = [path.join(SITE, 'sitemap.xml'), path.join(DOCS, 'sitemap-0.xml')].filter((f) => fs.existsSync(f));
for (const sm of sitemaps) {
  const xml = fs.readFileSync(sm, 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const seen = new Set();
  for (const loc of locs) {
    if (!fs.existsSync(DOCS) && loc.startsWith(DOCS_URL)) continue;
    if (seen.has(loc)) fail(path.basename(sm), `duplicate <loc> ${loc}`);
    seen.add(loc);
    const f = fileFor(loc);
    if (!f || !fs.existsSync(f)) fail(path.basename(sm), `<loc> ${loc} has no built file${f ? ` (${path.relative(ROOT, f)})` : ''}`);
  }
}

const siteCount = pages.filter((p) => p.url.startsWith(SITE_URL) && !p.url.startsWith(DOCS_URL)).length;
const docsCount = pages.length - siteCount;
if (problems.length) {
  console.error(`${problems.length} problem(s):`);
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}
console.log(`OK: ${pages.length} pages (${siteCount} site, ${docsCount} docs), ${sitemaps.length} sitemap(s), hreflang reciprocal, JSON-LD valid, titles and descriptions in range.`);
