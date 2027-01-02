#!/usr/bin/env node
// Builds the static site in site/ from site/build/content.json, site/build/compare.json and app.json.
//   node site/build/build-site.mjs
// The output (index.html, compare/index.html, brand/index.html, 404.html, sitemap.xml, brand.json, llms.txt, ...) is committed;
// GitHub Pages serves it as is. site/assets/site.css and site/assets/site.js are hand-written.
import fs from 'node:fs';
import { speedHero, benchmarks, datasets } from './benchmarks.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { I18N_DIR, lookup, fillVars, moreTemplate, readLocale, readJson } from './i18n-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, '..');
const ROOT = path.resolve(SITE, '..');

// ---------------------------------------------------------------- constants

/** The one public base URL, without a trailing slash: canonical, og:url, sitemap and JSON-LD. */
export const SITE_URL = 'https://harshdayal.dev/maglev';
/**
 * The site is served under this path (a Next.js rewrite on harshdayal.dev, which strips trailing
 * slashes). Every internal link and asset is root-absolute under it, never relative, because
 * /maglev without a slash would resolve relative paths against "/".
 */
const BASE_PATH = new URL(SITE_URL).pathname.replace(/\/$/, ''); // "/maglev"
const A = `${BASE_PATH}/`; // asset prefix
const HOME = BASE_PATH;
const COMPARE = `${BASE_PATH}/compare`;
const BRAND = `${BASE_PATH}/brand`;
const SPONSOR = `${BASE_PATH}/sponsor`;
const abs = (p = '') => (p ? `${SITE_URL}/${p}` : SITE_URL);
const REPO = 'https://github.com/Kaos599/Maglev';
const RELEASES = `${REPO}/releases/latest`;
const ALL_RELEASES = `${REPO}/releases`;
const ISSUES = `${REPO}/issues`;
const LICENSE_URL = `${REPO}/blob/main/LICENSE`;
const CLI_INSTALL = 'https://github.com/Kaos599/mgl-engine#install-maglev';
const OBTAINIUM = 'https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/Kaos599/Maglev';
const OBTAINIUM_REPO = 'https://github.com/ImranR98/Obtainium';
const MAKER = { name: 'Harsh Dayal', url: 'https://harshdayal.dev', github: 'https://github.com/Kaos599' };
/** SHA-256 of the release signing certificate (apksigner verify --print-certs). */
const FINGERPRINT = 'c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4';
const PUBLISHED = '2026-11-12';

const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).expo;
const VERSION = app.version; // "<major>.<minor>"
/** Direct link to one of the current version's APKs. The fallback for every Download button when download.js can't run. */
const apkUrl = (kind) => `${REPO}/releases/download/v${VERSION}/Maglev-v${VERSION}-${kind}.apk`;
const BAKED_APK = apkUrl('universal');
const APK_FILES = [
  { kind: 'arm64-v8a', label: 'Most phones from the last six years' },
  { kind: 'armeabi-v7a', label: 'Older 32-bit phones' },
  { kind: 'x86_64', label: 'Chromebooks and emulators' },
  { kind: 'universal', label: 'Any device, if you are not sure' },
];
// Keep the visible command intact in languages where adding the product name changes the verb.
const downloadName = (strings, key, fallback) => {
  const label = t(strings, key);
  return esc(fallback.includes(label) ? fallback : `${label}, Maglev ${VERSION} APK`);
};
/** The smart Download button. download.js points it at the right file of the newest release and adds the version and size. */
const dlButton = (strings = EN, mode = 'main') => `<a class="btn primary" href="${BAKED_APK}" data-dl="${mode}" title="${esc(t(strings, 'home.download.title', { VERSION }))}" aria-label="${downloadName(strings, 'home.download.latest', t(strings, 'home.download.aria', { VERSION }))}" rel="noopener">${icon('download')}<span data-dl-label>${esc(t(strings, 'home.download.latest'))}</span></a>`;
const UPDATED = process.env.SITE_DATE || new Date().toISOString().slice(0, 10);
const human = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const UPDATED_HUMAN = human(UPDATED);

const C = JSON.parse(fs.readFileSync(path.join(HERE, 'content.json'), 'utf8'));
/** Intent landing pages (YouTube, Instagram Reels, X, Torrents). */
const G = readJson(path.join(HERE, 'guides.json'));
// Only translated guides belong in localized routes and reciprocal hreflang sets.
const englishOnly = [
  ...readJson(path.join(HERE, 'discovery.json')).guides,
  ...readJson(path.join(HERE, 'social.json')).guides,
  ...readJson(path.join(HERE, 'social-more.json')).guides,
  ...readJson(path.join(HERE, 'social-sites.json')).guides,
  readJson(path.join(HERE, 'speed.json')),
];
const englishGuides = [...G.guides, ...englishOnly];
// Every English guide links to the directory. Keep older localized guides on their own dates.
const directoryUpdated = [UPDATED, ...englishGuides.map(g => g.published)].sort().at(-1);
const comparisonUpdated = d => [UPDATED, d.checkedOn, d.updated || ''].sort().at(-1);
/** Localized landing pages for top countries in Search Console. */
const I18N = JSON.parse(fs.readFileSync(path.join(HERE, 'i18n.json'), 'utf8'));
/** English home-page prose and chrome labels. Long-form sections still come from content.json. */
const EN = readLocale('en');
/** Development aid: I18N_ONLY=fa,es builds just those languages. verify.mjs still requires every language. */
const ONLY = process.env.I18N_ONLY ? new Set(process.env.I18N_ONLY.split(',')) : null;
const LANGS = I18N.languages.filter((l) => !ONLY || ONLY.has(l.code));
/** One translated file per language; a language in i18n.json without one stops the build. */
const LOCALES = Object.fromEntries(LANGS.map((l) => {
  const loc = readLocale(l.code);
  if (!loc) throw new Error(`i18n: ${l.code} is listed in i18n.json but site/build/i18n/${l.code}.json is missing`);
  return [l.code, loc];
}));
/** Translated intent pages, when i18n/pages/<code>.json exists. verify.mjs wants one for every language. */
function pageLocale(code) {
  const file = path.join(HERE, 'i18n', 'pages', `${code}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}
/** English compare-page strings: the template every compare translation must match (i18n/compare/en.json). */
const COMPARE_EN = readJson(path.join(I18N_DIR, 'compare', 'en.json'));
/** One translated compare page's strings, or null when that language has none yet (the English page stays). */
function compareLocale(code) {
  const file = path.join(I18N_DIR, 'compare', `${code}.json`);
  return fs.existsSync(file) ? readJson(file) : null;
}
/** The compare page path in one language ('' is English), for links and the language menu. */
const comparePath = (code = '') => (code ? `${BASE_PATH}/${code}/compare` : COMPARE);

/** English words of the app, privacy, sponsor and brand pages and the download pop-up, and each language's (i18n/more/<code>.json). */
const MORE_EN = moreTemplate(C, readJson(path.join(HERE, 'compare.json')), createRequire(import.meta.url)(path.join(SITE, 'assets/download.js')).STRINGS);
/** The pages i18n/more/ covers. */
const MORE_SLUGS = [...(readJson(path.join(HERE, 'compare.json')).alternatives || []).map((a) => a.slug), ...(C.privacy ? ['privacy'] : []), ...(C.sponsor ? ['sponsor'] : []), 'brand'];
const CMP_APPS = readJson(path.join(HERE, 'compare.json')).apps;
const moreCache = new Map();
function moreLocale(code) {
  if (!moreCache.has(code)) {
    const file = path.join(I18N_DIR, 'more', `${code}.json`);
    moreCache.set(code, fs.existsSync(file) ? readJson(file) : null);
  }
  return moreCache.get(code);
}
const DOCS_SRC = path.join(ROOT, 'docs-site/src/content/docs');
/** The translated docs page for a docs path ('' is the docs home), when that language has one. */
function docsLocalePath(code, rel) {
  const at = path.join(DOCS_SRC, code, rel);
  const files = rel ? [`${at}.md`, `${at}.mdx`, path.join(at, 'index.md'), path.join(at, 'index.mdx')] : [path.join(at, 'index.md'), path.join(at, 'index.mdx')];
  return files.some((f) => fs.existsSync(f)) ? `${BASE_PATH}/docs/${code}${rel ? `/${rel}` : ''}` : '';
}
/**
 * The last step for a translated page: a link to a page or docs page that exists in that language stays in it, the
 * download pop-up gets that language's words, and the few pieces the shared templates write in English (credits line,
 * guide names, app kinds and descriptions) are swapped. The language menu's own links carry hreflang and are left alone.
 */
function finishLocale(html, code) {
  const more = moreLocale(code);
  const translated = (slug) =>
    G.guides.some((g) => g.slug === slug) ? !!pageLocale(code)
    : slug === 'compare' ? !!compareLocale(code)
    : !!more && MORE_SLUGS.includes(slug);
  const linked = html
    .replace(/href="\/maglev\/docs(?:\/([a-z0-9/-]+))?(#[^"]*)?"(?! hreflang)/g, (m, rel = '', hash = '') => {
      const to = I18N.languages.some((l) => rel === l.code || rel.startsWith(`${l.code}/`)) ? '' : docsLocalePath(code, rel);
      return to ? `href="${to}${hash}"` : m;
    })
    .replace(/href="\/maglev\/([a-z0-9-]+)(#[^"]*)?"(?! hreflang)/g, (m, slug, hash = '') => (translated(slug) ? `href="/maglev/${code}/${slug}${hash}"` : m));
  if (!more) return linked;
  const cw = compareLocale(code);
  const pages = pageLocale(code);
  const swaps = [
    [fineLine(), fineLine(I18N.languages.find((l) => l.code === code))],
    ...(pages ? G.guides.map((g) => [` lang="en">${esc(g.h1)}<`, `>${esc(lookup(pages.strings || pages, `guide.${g.slug}.h1`))}<`]) : []),
    ...(cw ? [['Open source', 'openSource'], ['Closed source', 'closedSource']].map(([en, k]) => [`<span class="kind">${en}</span>`, `<span class="kind">${esc(lookup(cw, `compare.kind.${k}`))}</span>`]) : []),
    ...CMP_APPS.filter((a) => a.summary).map((a) => [`. ${esc(a.summary)}</li>`, `. ${esc(lookup(more, `apps.${a.id}`))}</li>`]),
    ['>Not listed<', `>${esc(lookup(more, 'apps.notListed'))}<`],
  ];
  const named = swaps.reduce((h, [en, own]) => h.replaceAll(en, () => own), linked)
    .replaceAll(`content="${esc(OG_ALT)}"`, () => `content="${esc(lookup(more, 'brand.files.social.alt'))}"`)
    .replaceAll('class="crumbs" aria-label="Breadcrumb"', () => `class="crumbs" aria-label="${esc(lookup(compareLocale(code) || COMPARE_EN, 'compare.breadcrumb'))}"`);
  const words = Object.fromEntries(Object.keys(more).filter((k) => k.startsWith('dl.')).map((k) => [k.slice(3), more[k]]));
  // In right-to-left text the plus of "1DM+" jumps to its front unless a left-to-right mark follows it.
  const shown = I18N.languages.find((l) => l.code === code).dir === 'rtl' ? named.replace(/1DM\+(?!\u{200e})/gu, '1DM+\u{200e}') : named;
  const tag = `<script src="${A}assets/download.js" defer></script>`;
  if (!shown.includes(tag)) throw new Error(`${code}: a translated page without download.js`);
  return shown.replace(tag, () => `<script type="application/json" id="dl-strings">${JSON.stringify(words).replace(/</g, '\\u' + '003c')}</script>\n${tag}`);
}
/** Locale string from a strings map, with {{PLACEHOLDER}} values filled in. */
const t = (strings, key, vars) => fillVars(lookup(strings, key), { FINGERPRINT, ...vars });
const en = (key, vars) => t(EN, key, vars);
const localeStrings = (code) => (LOCALES[code] ? LOCALES[code].strings : EN);
/** Open Graph locale names for the languages the site ships. */
const OG_LOCALE = { en: 'en_US', fa: 'fa_IR', hi: 'hi_IN', ur: 'ur_PK', bn: 'bn_BD', ar: 'ar_AR', pt: 'pt_BR', es: 'es_ES', fr: 'fr_FR', zh: 'zh_CN', ja: 'ja_JP', de: 'de_DE', ko: 'ko_KR', ru: 'ru_RU' };
/** The build date written the way each language writes it; falls back to the English form. */
const humanIn = (iso, hreflang) => {
  try {
    return new Intl.DateTimeFormat(hreflang, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)).replace(/\sг\.$/, ''); // Russian adds "г." (year), whose full stop doubles at the end of a sentence
  } catch {
    return human(iso);
  }
};
/** Alternate links for one page path ('' is the home page), shared by English and every translation. `exists` says which translations of that path are built. */
const hreflangTagsFor = (slug = '', exists = (l) => !slug || pageLocale(l.code)) => {
  const at = (code = '') => abs([code, slug].filter(Boolean).join('/'));
  return [
    `<link rel="alternate" hreflang="en" href="${at()}">`,
    ...I18N.languages.filter(exists).map((l) => `<link rel="alternate" hreflang="${l.hreflang}" href="${at(l.code)}">`),
    `<link rel="alternate" hreflang="x-default" href="${at()}">`,
  ].join('\n');
};
const hreflangTags = () => hreflangTagsFor('');

// ---------------------------------------------------------------- helpers

/** The support links come from the app (constants/aboutCopy.ts) so the site and the app can't drift. */
const aboutSrc = fs.readFileSync(path.join(ROOT, 'constants/aboutCopy.ts'), 'utf8');
const aboutConst = (name) => {
  const m = aboutSrc.match(new RegExp(`export const ${name} = '([^']+)'`));
  if (!m) throw new Error(`constants/aboutCopy.ts: no ${name}`);
  return m[1];
};
const SPONSORS_URL = aboutConst('SPONSORS_URL');
const KOFI_URL = aboutConst('KOFI_URL');
const UPI_ID = aboutConst('UPI_ID');
const REDDIT_URL = aboutConst('REDDIT_URL');
/** Same as UPI_URL in aboutCopy.ts: the ID stays literal, the name and note are escaped, no amount. */
const UPI_URL = `upi://pay?pa=${UPI_ID}&pn=${encodeURIComponent('Maglev')}&tn=${encodeURIComponent('Maglev tip')}&cu=INR`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fill = (s) => String(s).replaceAll('{{FINGERPRINT}}', FINGERPRINT);

function relFor(url) {
  if (url.startsWith(MAKER.url)) return 'author';
  if (url === MAKER.github) return 'me';
  return 'noopener';
}
/** "[text](url)" to links; everything else escaped. A relative target like "compare/" becomes /maglev/compare. */
const md = (s) =>
  fill(s)
    .split(/(\[[^\]]+\]\([^)]+\))/)
    .map((part) => {
      const m = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (!m) return esc(part);
      const href = /^(https?:|#|mailto:)/.test(m[2]) ? m[2] : `${BASE_PATH}/${m[2].replace(/^\.?\//, '').replace(/\/$/, '')}`;
      return `<a href="${esc(href)}" rel="${relFor(m[2])}">${esc(m[1])}</a>`;
    })
    .join('');
/** The same words as md(), as plain text (JSON-LD, llms.txt). */
const plain = (s) => fill(s).replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

const iconSrc = fs.readFileSync(path.join(ROOT, 'components/icons.generated.ts'), 'utf8');
const ICONS = JSON.parse(iconSrc.match(/ICON_PATHS = (\{[\s\S]*?\n\})/)[1].replace(/,\s*\}$/, '}'));
// The website also uses Pixelarticons' menu.svg, which the Android set omits.
ICONS.menu = 'M20 18H4v-2h16v2Zm0-5H4v-2h16v2Zm0-5H4V6h16v2Z';
const icon = (name, cls = 'px') => {
  if (!ICONS[name]) throw new Error(`no icon ${name}`);
  return `<svg class="${cls}" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="${ICONS[name]}"/></svg>`;
};

// Public release assets include update files as well as APKs, just like the README badge.
const downloads = readJson(path.join(HERE, 'release-downloads.json'));
// A pinned rebuild of the rest of the site can predate the public count on the homepages.
const HOME_UPDATED = [downloads.date, directoryUpdated].sort().at(-1);
const TITLE = 'Maglev APK | Fast Android Download Manager & Torrent Client';
const DESC =
  'Maglev is a free, open source all-in-one downloader for Android. Save YouTube videos, audio, photos, direct files and torrents without ads.';
/** Alt text for the mark when it stands alone. The nav link keeps alt="" because the word Maglev is written beside it. */
const MARK_ALT = 'Maglev logo, a pixel maglev train';
const OG_ALT = 'The Maglev pixel train logo next to the words: Download almost any link. One small app.';
const ldBlock = (o) => `<script type="application/ld+json">\n${JSON.stringify(o, null, 2).replace(/</g, '\\u003c')}\n</script>`;
// Same @id as the Person on harshdayal.dev, so the two graphs join.
const PERSON = { '@type': 'Person', '@id': 'https://harshdayal.dev/#person', name: MAKER.name, url: MAKER.url, sameAs: [MAKER.github] };
const PERSON_REF = { '@id': PERSON['@id'] };
/** Nodes other pages reference by @id. A page that references one also defines it, so no graph has a dangling id. */
const SITE_NODE = { '@type': 'WebSite', '@id': `${SITE_URL}#website`, url: SITE_URL, name: 'Maglev', publisher: PERSON_REF };
const APP_NODE = {
  '@type': ['SoftwareApplication', 'MobileApplication'],
  '@id': `${SITE_URL}#app`,
  name: 'Maglev',
  alternateName: ['Maglev app', 'Maglev APK', 'Maglev download manager', 'Maglev torrent client'],
  url: SITE_URL,
  applicationCategory: 'UtilitiesApplication',
  applicationSubCategory: 'Download manager',
  operatingSystem: 'Android 7.0 or later',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  isAccessibleForFree: true,
  license: LICENSE_URL,
  downloadUrl: RELEASES,
  installUrl: OBTAINIUM,
  sameAs: [REPO, REDDIT_URL],
  author: PERSON_REF,
};
const SHARED_NODES = [SITE_NODE, APP_NODE];

// ---------------------------------------------------------------- comparison data

const CELL = { yes: 'Yes', no: 'No', partial: 'Partial', 'not yet': 'Not yet' };

/** Reads and checks compare.json. Returns null when it doesn't exist yet. */
function loadCompare() {
  const file = path.join(HERE, 'compare.json');
  if (!fs.existsSync(file)) return null;
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  const need = (cond, msg) => { if (!cond) throw new Error(`compare.json: ${msg}`); };
  need(typeof d.checkedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.checkedOn), 'checkedOn must be YYYY-MM-DD');
  need(typeof d.method === 'string', 'method missing');
  need(Array.isArray(d.apps) && d.apps.length >= 2, 'apps missing');
  const ids = new Set();
  for (const a of d.apps) {
    need(a.id && a.name && a.url, `app without id/name/url: ${JSON.stringify(a).slice(0, 80)}`);
    need(!ids.has(a.id), `duplicate app id ${a.id}`);
    ids.add(a.id);
  }
  need(ids.has('maglev'), 'no app with id "maglev"');
  need(Array.isArray(d.rows) && d.rows.length, 'rows missing');
  for (const r of d.rows) {
    need(r.id && r.label && r.values, `row without id/label/values: ${JSON.stringify(r).slice(0, 80)}`);
    for (const id of Object.keys(r.values)) need(ids.has(id), `row ${r.id}: unknown app ${id}`);
  }
  need(d.page && d.page.title && d.page.description, 'page.title / page.description missing');
  return d;
}

/** One cell: Yes / No / Partial get an icon and the word; anything else is shown as text. Undocumented features stay distinct from an explicit No. */
function cellValue(row, appId, words = CELL) {
  const v = row.values[appId];
  if (v == null || !String(v).trim() || /^not listed$/i.test(String(v).trim()))
    return { kind: 'text', text: 'Not listed' };
  const key = String(v).trim().toLowerCase();
  if (!words[key]) return { kind: 'text', text: String(v) };
  return { kind: key === 'not yet' ? 'soon' : key, text: words[key] };
}
const MARK = {
  yes: icon('check', 'px s'),
  no: icon('close', 'px s'),
  soon: icon('clock', 'px s'),
  partial: '<svg class="px s" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M5 5h14v14H5zm2 2v10h5V7z"/></svg>',
};
const renderCell = (c) => (c.kind === 'text' ? `<span class="cv t">${esc(c.text)}</span>` : `<span class="cv ${c.kind}">${MARK[c.kind]}${c.text}</span>`);

/** The table, used in full on compare/ and trimmed on the home page. Every word can be overridden for a translated page. */
function compareTable(d, apps, rows, { notes = false, grouped = false, caption, words = CELL, featureHeader = 'Feature', rowLabel = (r) => r.label, rowHelp = (r) => r.help, groupLabel = (g) => g, noteText = (r, a) => r.notes[a.id], noteRefLabel = (n) => `Note ${n}`, kindLabel = (a) => a.kind } = {}) {
  const foot = [];
  const noteRef = (row, a) => {
    const n = row.notes && row.notes[a.id];
    if (!notes || !n) return '';
    foot.push({ n: foot.length + 1, app: a.name, row: rowLabel(row), text: noteText(row, a) });
    return `<sup><a href="#note-${foot.length}" id="ref-${foot.length}" aria-label="${esc(noteRefLabel(foot.length))}">${foot.length}</a></sup>`;
  };
  let lastGroup = null;
  const body = rows
    .map((r) => {
      let g = '';
      if (grouped && r.group && r.group !== lastGroup) {
        lastGroup = r.group;
        g = `          <tr class="grp"><th scope="colgroup" colspan="${apps.length + 1}">${esc(groupLabel(r.group))}</th></tr>\n`;
      }
      const help = grouped && r.help ? `<span class="help">${esc(rowHelp(r))}</span>` : '';
      return `${g}          <tr><th scope="row"><span class="rl">${esc(rowLabel(r))}</span>${help}</th>${apps
        .map((a) => `<td${a.id === 'maglev' ? ' class="me"' : ''}>${renderCell(cellValue(r, a.id, words))}${noteRef(r, a)}</td>`)
        .join('')}</tr>`;
    })
    .join('\n');
  const html = `<div class="table-scroll" role="region" aria-label="${esc(caption)}" tabindex="0">
      <table class="cmp${apps.length === 2 ? ' duo' : ''}">
        <caption class="vh">${esc(caption)}</caption>
        <thead><tr><th scope="col"><span class="vh">${esc(featureHeader)}</span></th>${apps.map((a) => `<th scope="col"${a.id === 'maglev' ? ' class="me"' : ''}><a href="${esc(a.url)}" rel="noopener">${esc(a.name).replace(/([a-z])([A-Z])/g, '$1&shy;$2')}</a>${a.kind ? `<span class="kind">${esc(kindLabel(a))}</span>` : ''}</th>`).join('')}</tr></thead>
        <tbody>
${body}
        </tbody>
      </table>
    </div>`;
  return { html, foot };
}

// ---------------------------------------------------------------- shared chrome

const head = ({ title, desc, base, canonical, noindex, lang = 'en', dir = 'ltr', alternates = '' }) => `<!doctype html>
<html lang="${lang}"${dir === 'rtl' ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${canonical}">`}
${alternates ? `${alternates}\n` : ''}<meta name="theme-color" content="#05070A">
<meta name="color-scheme" content="dark">
<meta name="author" content="${MAKER.name}">
<link rel="author" href="${MAKER.url}">
<link rel="icon" href="${base}favicon.ico" sizes="48x48">
<link rel="icon" href="${base}favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${base}apple-touch-icon.png">
<link rel="preload" href="${base}assets/fonts/inter-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${base}assets/fonts/inter-700.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="${base}assets/fonts/silkscreen-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}assets/site.css">
<link rel="alternate" type="text/plain" title="llms.txt" href="${base}llms.txt">`;

const ogTags = ({ title, desc, url, ogLocale = 'en_US' }) => `<meta property="og:type" content="website">
<meta property="og:site_name" content="Maglev">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${abs('assets/og.png')}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(OG_ALT)}">
<meta property="og:locale" content="${esc(ogLocale)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${abs('assets/og.png')}">
<meta name="twitter:image:alt" content="${esc(OG_ALT)}">`;

const header = (base, home, { landing = false, compare = true, compareHref = COMPARE, current = '', lang = 'en', strings = EN, langHref = (l) => `${BASE_PATH}/${l.code}`, enHref = HOME } = {}) => {
  const links = [
    [t(strings, 'chrome.nav.features'), `${home}#features`],
    [t(strings, 'chrome.nav.docs'), `${base}docs`, current === 'docs'],
    ...(compare ? [[t(strings, 'chrome.nav.compare'), compareHref, current === 'compare']] : []),
    [t(strings, 'chrome.nav.install'), `${home}#install`],
    [t(strings, 'chrome.nav.faq'), `${home}#faq`],
    [t(strings, 'chrome.nav.sponsor'), SPONSOR, current === 'sponsor'],
  ];
  // The menu is the whole navigation on a phone, where the footer is a long scroll away, so it also carries Privacy.
  const menuLinks = [...links, ...(C.privacy ? [[t(strings, 'chrome.nav.privacy'), `${BASE_PATH}/privacy`, current === 'privacy']] : [])];
  const a = ([label, href, cur]) => `<a href="${href}"${cur ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
  const langLabel = lang.toUpperCase();
  const langLinks = [
    `<a href="${enHref}" hreflang="en" lang="en"${lang === 'en' ? ' aria-current="page"' : ''}>English</a>`,
    ...I18N.languages.map((l) => `<a href="${langHref(l)}" hreflang="${l.hreflang}" lang="${l.hreflang}"${lang === l.code ? ' aria-current="page"' : ''}>${esc(l.label)}</a>`),
  ];
  const menu = `    <details class="menu" name="header">
      <summary aria-label="${esc(t(strings, 'chrome.menu'))}">${icon(landing ? 'menu' : 'more')}<span>${esc(t(strings, 'chrome.menu'))}</span></summary>
      <nav aria-label="${esc(t(strings, 'chrome.menu'))}">
        ${menuLinks.map(a).join('\n        ')}
      </nav>
    </details>`;
  const languages = `    <details class="lang-menu" name="header">
      <summary aria-label="${esc(langLabel)}: ${esc(t(strings, 'chrome.language'))}">${esc(langLabel)}${icon('chevron-down', 'px')}</summary>
      <nav aria-label="${esc(t(strings, 'chrome.language'))}">
        ${langLinks.join('\n        ')}
      </nav>
    </details>`;
  return `<a class="skip" href="#main">${esc(t(strings, 'chrome.skip'))}</a>
<aside aria-label="${esc(t(strings, 'chrome.moreByHarsh'))}"><a class="maker-link strip dither" href="${MAKER.url}" rel="author"><span class="wrap strip-in"><span class="plate">${icon('external')}<span>${esc(t(strings, 'chrome.moreByHarsh'))}</span><span class="strip-url">harshdayal.dev</span></span></span></a></aside>
<header class="top">
  <div class="wrap top-in">
    <a class="brand" href="${home}"><img src="${base}assets/mark.svg" width="46" height="19" alt=""><span class="word">Maglev</span></a>
    <nav class="links" aria-label="${esc(t(strings, 'chrome.nav.main'))}">
      ${links.map(a).join('\n      ')}
    </nav>
${(landing ? [languages, menu] : [menu, languages]).join('\n')}
    <a class="gh" href="${REPO}" rel="noopener" aria-label="GitHub">${icon('github')}<span>${esc(t(strings, 'chrome.github'))}</span></a>
    <a class="btn primary dl" href="${BAKED_APK}" data-dl="link" rel="noopener" aria-label="${downloadName(strings, 'chrome.download', t(strings, 'home.download.title', { VERSION }))}">${icon('download')}<span>${esc(t(strings, 'chrome.download'))}</span></a>
  </div>
</header>`;
};

/** The credits line at the foot of every page. finishLocale swaps the English one for the page's language. */
const fineLine = (meta = null, date = UPDATED, strings = EN) => `<p class="fine"${meta && meta.dir === 'rtl' ? '' : ' dir="ltr"'}>${esc(t(meta ? localeStrings(meta.code) : strings, 'chrome.footer.fine', { VERSION, DATE: meta ? humanIn(date, meta.hreflang) : human(date) })).replace('Pixelarticons', `<a href="https://github.com/halfmage/pixelarticons" rel="noopener">Pixelarticons</a>`)}</p>`;

const footer = (home, { landing = false, meta = null, compare = true, compareHref = COMPARE, strings = EN, credits = EN, updated = UPDATED } = {}) => `<footer class="foot">
  <div class="wrap foot-in">
    <p class="made">${esc(t(strings, 'chrome.footer.madeBy'))} <a href="${MAKER.url}" rel="author">${MAKER.name}</a></p>
    <ul class="foot-links">
      <li><a href="${BAKED_APK}" data-dl="link" rel="noopener" aria-label="${downloadName(strings, 'chrome.footer.download', t(strings, 'home.download.title', { VERSION }) + ' APK')}">${esc(t(strings, 'chrome.footer.download'))}</a></li>
      <li><a href="${BASE_PATH}/docs">${esc(t(strings, 'chrome.footer.docs'))}</a></li>
      <li><a href="${REPO}" rel="noopener">${esc(t(strings, 'chrome.footer.source'))}</a></li>${compare ? `\n      <li><a href="${compareHref}">${esc(t(strings, 'chrome.footer.compare'))}</a></li>` : ''}
      <li><a href="${home}#faq">${esc(t(strings, 'chrome.footer.faq'))}</a></li>
      <li><a href="${ISSUES}" rel="noopener">${esc(t(strings, 'chrome.footer.bug'))}</a></li>
      <li><a href="${REDDIT_URL}" rel="noopener">${esc(t(strings, 'chrome.footer.reddit'))}</a></li>
      <li><a href="${SPONSOR}">${esc(t(strings, 'chrome.footer.sponsor'))}</a></li>
      <li><a href="${BASE_PATH}/privacy">${esc(t(strings, 'chrome.footer.privacy'))}</a></li>
      <li><a href="${BRAND}">${esc(t(strings, 'chrome.footer.brand'))}</a></li>
      <li><a href="${LICENSE_URL}" rel="noopener">${esc(t(strings, 'chrome.footer.license'))}</a></li>
    </ul>
    ${landing ? `<details class="languages"><summary>${esc(t(strings, 'chrome.footer.languages'))}</summary><p class="fine" dir="ltr">` : `<p class="fine" dir="ltr">${esc(t(strings, 'chrome.footer.languages'))}: `}<a href="${HOME}" hreflang="en" lang="en">English</a>${I18N.languages.map((l) => ` · <a href="${BASE_PATH}/${l.code}" hreflang="${l.hreflang}" lang="${l.hreflang}">${esc(l.label)}</a>`).join('')}</p>${landing ? '</details>' : ''}
    ${landing ? `<details class="credits"><summary>${esc(t(strings, 'home.credits'))}</summary>${fineLine(meta, HOME_UPDATED)}</details>` : fineLine(meta, updated, credits)}
  </div>
</footer>`;

const faqList = (items) =>
  items
    .map(([q, a]) => `    <details>
      <summary><span class="q">${esc(q)}</span>${icon('chevron-down', 'px chev')}</summary>
      <div class="a"><p>${md(a)}</p></div>
    </details>`)
    .join('\n');
const faqLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: items.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: plain(a) } })),
});

// ---------------------------------------------------------------- index.html

function indexLd() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${SITE_URL}#website`, url: SITE_URL, name: 'Maglev', inLanguage: 'en', publisher: PERSON_REF },
      {
        '@type': 'WebPage',
        '@id': `${SITE_URL}#webpage`,
        url: SITE_URL,
        name: TITLE,
        description: DESC,
        isPartOf: { '@id': `${SITE_URL}#website` },
        about: { '@id': `${SITE_URL}#app` },
        primaryImageOfPage: { '@type': 'ImageObject', url: abs('assets/og.png'), width: 1200, height: 630 },
        datePublished: PUBLISHED,
        dateModified: HOME_UPDATED,
        author: PERSON_REF,
        inLanguage: 'en',
      },
      PERSON,
      {
        ...APP_NODE,
        description: DESC,
        softwareVersion: VERSION,
        datePublished: PUBLISHED,
        dateModified: UPDATED,
        releaseNotes: `${SITE_URL}/docs/changelog`,
        softwareHelp: { '@type': 'WebPage', name: 'Maglev Docs', url: `${SITE_URL}/docs` },
        identifier: { '@type': 'PropertyValue', propertyID: 'APK Signing Certificate SHA-256', value: FINGERPRINT },
        featureList: [
          'Video and audio downloads from YouTube, Instagram, X (Twitter), Reddit, Vimeo, TikTok and 1,000+ yt-dlp sites',
          'Magnet links and .torrent files with file selection, sequential playback in an external player, and seeding controls',
          'Multi-part HTTP file downloads (up to 32 parts) with pause, resume and automatic retry',
          'Built-in browser with ad and tracker blocking',
          'Media sniffer for HLS and DASH streams and downloadable files',
          'Boost mode combines Wi-Fi and mobile data for supported downloads',
          'Optional RSS feeds, saved search Watches, and 22 external subtitle sources',
          'Optional debrid integration (TorBox, AllDebrid, Real-Debrid, Offcloud)',
          'Open source under GPL-3.0 with no ads, no analytics and no account required',
        ],
        image: { '@type': 'ImageObject', url: abs('assets/icon-512.png'), width: 512, height: 512, caption: 'The Maglev app icon: a pixel maglev train on a deep teal tile' },
        screenshot: C.screens.map((s) => ({ '@type': 'ImageObject', url: abs(`assets/screens/${s.id}-1080.webp`), width: 1080, height: 2400, caption: s.title, description: s.description })),
      },
      { '@type': 'SiteNavigationElement', '@id': `${SITE_URL}#nav-docs`, name: 'Docs', url: `${SITE_URL}/docs` },
    ],
  };
}

const SCREENS = Object.fromEntries(C.screens.map((x) => [x.id, x]));
/** One real app screen (store/images/canon/screens) in a slim hairline frame. */
const phonePicture = (id, alt) => {
  const sc = SCREENS[id];
  if (!sc) throw new Error(`no screen ${id} in content.json`);
  const set = (ext) => `${A}assets/screens/${id}-540.${ext} 540w, ${A}assets/screens/${id}-1080.${ext} 1080w`;
  const sizes = '(min-width: 900px) 320px, 260px';
  return `<picture>
          <source type="image/avif" srcset="${set('avif')}" sizes="${sizes}">
          <source type="image/webp" srcset="${set('webp')}" sizes="${sizes}">
          <img src="${A}assets/screens/${id}-540.webp" srcset="${set('webp')}" sizes="${sizes}" width="1080" height="2400" alt="${esc(alt || sc.description)}" loading="lazy" decoding="async">
        </picture>`;
};

const phone = (id, alt) => {
  const full = `${A}assets/screens/${id}-1080.webp`;
  const picture = SCREENS[id] ? phonePicture(id, alt)
    : `<img src="${full}" width="1080" height="2400" alt="${esc(alt)}" loading="lazy" decoding="async">`;
  return `<figure class="phone"><a href="${full}">${picture}</a></figure>`;
};

const featureRow = (f, i, screenAlt, s) => {
  const title = s(`home.overview.${f.id}.title`);
  const heading = `${f.id}-title`;
  const label = `${f.id}-details`;
  const screen = f.screen || { 'open-with': 'browser', control: 'customize' }[f.id];
  const slot = galleryScreens.findIndex(([id]) => id === screen);
  if (!f.screen && slot < 0) throw new Error(`Missing feature screenshot for ${f.id}`);
  const alt = f.screen ? screenAlt(screen) : s(`home.gallery.${slot}.alt`);
  return `    <article class="ft${i % 2 ? ' flip' : ''}" id="${f.id}">
      <div class="ft-text">
        <h3 id="${heading}">${esc(title)}</h3>
        <p>${esc(s(`home.overview.${f.id}.text`))}</p>
        <details class="more-specs">
          <summary aria-labelledby="${label} ${heading}"><span id="${label}">${esc(s('home.features.details'))}</span></summary>
          <ul class="specs">
${f.specs.map(x => `            <li>${md(x)}</li>`).join('\n')}
          </ul>
        </details>
      </div>
      ${phone(screen, alt)}
    </article>`;
};

const galleryScreens = [
  ['any-link', 'transfers', true], ['quality', 'video-sites'], ['search', 'search'],
  ['browser', 'browser', true], ['ad-blocker', 'browser'], ['boost', 'boost'],
  ['share-download', 'share-download'], ['stream-sheet', 'streams'], ['photos', 'photos'],
  ['subtitles', 'subtitles'], ['feeds', 'feeds'], ['assistant', 'assistant'],
  ['customize', 'control', true], ['stats', 'control', true],
];

function galleryTemplate(s, screenAlt) {
  return `<template id="home-gallery" data-label="${esc(s('home.gallery.label'))}" data-previous="${esc(s('home.gallery.previous'))}" data-next="${esc(s('home.gallery.next'))}">
${galleryScreens.map(([screen, feature, extra], i) => {
    const key = `home.gallery.${i}`;
    const alt = extra ? s(`${key}.alt`) : screenAlt(screen);
    const href = `${A}assets/screens/${screen}-1080.webp`;
    const picture = extra
      ? `<picture><img src="${href}" width="1080" height="2400" alt="${esc(alt)}" loading="lazy" decoding="async"></picture>`
      : phonePicture(screen, alt);
    return `  <a href="${href}" tabindex="-1" aria-hidden="true" aria-label="${esc(s('home.gallery.open'))}. ${esc(alt)}" data-feature="${feature}" data-position="${i + 1}" data-caption="${esc(s(`${key}.title`))}" data-note="${esc(s(`${key}.text`))}">${picture}</a>`;
  }).join('\n')}
</template>`;
}

/** Home-page teaser: Maglev and up to four well-known apps on up to nine key rows. */
function teaser(d, strings = EN) {
  const s = (k, vars) => t(strings, k, vars);
  const prefer = ['flud', 'libretorrent', '1dm', 'seal', 'ytdlnis', 'adm', 'newpipe'];
  const others = d.apps.filter((a) => a.id !== 'maglev');
  const picked = [...prefer.map((id) => others.find((a) => a.id === id)).filter(Boolean), ...others].filter((a, i, all) => all.indexOf(a) === i).slice(0, 4);
  const apps = [d.apps.find((a) => a.id === 'maglev'), ...picked];
  const want = ['video-sites', 'plain-links', 'torrents', 'browser', 'hls', 'subtitles', 'torrent-search', 'no-ads', 'open-source'];
  const rows = want.map((id) => d.rows.find((x) => x.id === id)).filter(Boolean);
  for (const r of d.rows) if (rows.length < 9 && !rows.includes(r)) rows.push(r);
  return compareTable(d, apps, rows, {
    caption: s('home.compare.caption', { APPS: picked.map((a) => a.name).join(', ') }),
    words: { yes: s('home.compare.yes'), no: s('home.compare.no'), partial: s('home.compare.partial'), 'not yet': s('home.compare.notYet') },
    featureHeader: s('home.compare.feature'),
    rowLabel: (r) => strings[`home.compare.rows.${r.id}`] || r.label,
  }).html;
}

const DOC_CARD_LINKS = [`${BASE_PATH}/docs/start/install`, `${BASE_PATH}/docs/guides/video-and-audio`, `${BASE_PATH}/docs/guides/torrents`, `${BASE_PATH}/docs/troubleshooting`];

/** The maker card at the bottom of the landing and guide pages. */
function makerSection(strings) {
  const s = (k, vars) => t(strings, k, vars);
  return `<section id="maker" class="maker" aria-labelledby="maker-title">
  <div class="wrap narrow">
    <div class="card maker-card">
      <h2 id="maker-title" class="h3">${esc(s('home.maker.title'))}</h2>
      <p>${esc(s('home.maker.text', { MAKER: MAKER.name }))}</p>
      <p class="maker-links"><a class="btn" href="${MAKER.url}" rel="author">${icon('external')}<span>harshdayal.dev</span></a> <a class="btn" href="${MAKER.github}" rel="me">${icon('github')}<span>${esc(s('home.maker.github'))}</span></a> <a class="btn" href="${SPONSOR}">${icon('heart')}<span>${esc(s('home.maker.support'))}</span></a></p>
    </div>
  </div>
</section>`;
}

/**
 * The home-page sections, shared by the English page and every localized one.
 * strings: flat i18n map; content: features, faq, howItWorks and screenAlt already in that language.
 */
function landingMain({ strings, content, cmp, home, lang = 'en-GB', compareHref = COMPARE }) {
  const s = (k, vars) => t(strings, k, vars);
  const formatCount = new Intl.NumberFormat(lang);
  const count = new Intl.NumberFormat(lang, {
    notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 1, roundingMode: 'floor',
  });
  const month = new Intl.DateTimeFormat(lang, {
    month: 'long', year: 'numeric', calendar: 'gregory', timeZone: 'UTC',
  }).format(new Date('2026-12-01'));
  return `<main id="main">
<section class="hero" aria-labelledby="hero-title">
  <div class="grid-bg" aria-hidden="true"></div>
  <div class="wrap hero-in">
    <div class="hero-copy">
      <div class="hero-art" aria-hidden="true">
        <img class="mark" src="${A}assets/mark.svg" width="428" height="176" alt="">
        <div class="rails"><i></i><i></i><i></i></div>
      </div>
      <h1 id="hero-title">${esc(s('home.hero.title'))} <strong data-ride="${esc(s('home.hero.ride'))}">${esc(s('home.hero.speed'))}</strong></h1>
      <p class="lede">${esc(s('home.hero.lede'))}</p>
      <div class="ctas">
        ${dlButton(strings)}
        <a class="btn" href="${OBTAINIUM}" rel="noopener">${icon('retry')}<span>${esc(s('home.hero.obtainium'))}</span></a>
      </div>
      <p class="cta-note" data-dl-note>${esc(s('home.hero.note'))}</p>
      <p class="cta-note" data-dl-note-desktop hidden>${esc(s('home.hero.noteDesktop'))}</p>

      <div class="proof">
      <ul class="facts" aria-label="${esc(s('home.hero.factsLabel'))}">
        ${['heart', 'shield', 'code', 'smartphone'].map((name, i) => `<li>${icon(name)}${esc(s(`home.hero.facts.${i}`))}</li>`).join('')}
      </ul>
      <span class="download-total" title="${esc(s('home.hero.downloads', { COUNT: formatCount.format(downloads.total) }))}">${icon('download')}${esc(s('home.hero.milestone', { COUNT: count.format(downloads.total) }))}</span>
      </div>
      <div class="press">
        <a href="https://www.youtube.com/watch?v=fGkEOOmwYto&amp;t=607s" rel="noreferrer">
          <strong lang="en">HowToMen</strong>
          <span>${esc(s('home.hero.topApps'))}</span>
          <time datetime="2026-12">${esc(month)}</time>
        </a>
        <a href="https://www.androidpolice.com/maglev-downloader-open-source/" rel="noreferrer">
          <strong lang="en">Android Police</strong>
          <span>${esc(s('home.hero.featured'))}</span>
          <time datetime="2026-12">${esc(month)}</time>
        </a>
      </div>
    </div>
    <div class="hero-phones" aria-hidden="true">
      ${['any-link', 'stats'].map((screen, i) => `<img class="hero-${i ? 'back' : 'front'}" src="${A}assets/screens/${screen}-1080.webp" width="1080" height="2400" alt="" loading="lazy">`).join('\n      ')}
    </div>
  </div>
</section>
${galleryTemplate(s, content.screenAlt)}
<div class="wrap" id="screen-links" hidden>
${[[3, 'file-video'], [4, 'shield'], [5, 'speed-limit']].map(([i, glyph]) => `  <button type="button" data-show="${galleryScreens[i][0]}">${icon(glyph)}<span><strong>${esc(s(`home.gallery.${i}.title`))}</strong>${esc(s(`home.gallery.${i}.text`))}</span>${icon('chevron-right')}</button>`).join('\n')}
</div>
<section id="features" class="features" aria-labelledby="features-title">
  <div class="wrap">
    <h2 id="features-title" class="h2">${esc(s('home.features.title'))}</h2>
    <p class="section-lede">${esc(s('home.features.lede'))}</p>
    <div class="ft-list">
${content.features.map((f, i) => featureRow(f, i, content.screenAlt, s)).join('\n')}
    </div>
    <div class="feature-guides">
      <h3>${esc(s('home.features.guides'))}</h3>
      <div class="directory-links">
${(strings === EN ? englishGuides : G.guides).map((g) => `        <a href="${BASE_PATH}/${esc(g.slug)}"><span lang="en">${esc(g.h1)}</span>${icon('chevron-right')}</a>`).join('\n')}
      </div>
    </div>
  </div>
</section>

<section id="docs" class="docs" aria-labelledby="docs-title">
  <div class="wrap">
    <h2 id="docs-title" class="h2">${esc(s('home.docs.title'))}</h2>
    <div class="guide-directory">
${['download', 'file-video', 'magnet', 'warning'].map((glyph, i) => `      <a href="${DOC_CARD_LINKS[i]}" title="${esc(s(`home.docs.cards.${i}.link`))}">
        ${icon(glyph)}
        <h3>${esc(s(`home.docs.cards.${i}.title`))}</h3>
        <p>${esc(s(`home.docs.cards.${i}.text`))}</p>
        ${icon('chevron-right')}
      </a>`).join('\n')}
    </div>
    <div class="directory-actions">
      <a href="${BASE_PATH}/docs">${esc(s('home.docs.all'))}${icon('chevron-right')}</a>
      <a href="${BASE_PATH}/docs/settings">${esc(s('home.docs.settings'))}${icon('chevron-right')}</a>
    </div>
  </div>
</section>

<section class="how" aria-labelledby="how-title">
  <div class="wrap">
    <details class="more technical">
      <summary><h2 id="how-title" class="h2">${esc(s('home.how.title'))} <span>${esc(s('home.how.details'))}</span></h2></summary>
      <div class="how-grid technical-list">
${content.howItWorks.map((h) => `        <div><h3>${esc(h.title)}</h3><p>${md(h.text)}</p></div>`).join('\n')}
      </div>
    </details>
  </div>
</section>
${cmp ? `
<section id="compare" class="compare" aria-labelledby="compare-title">
  <div class="wrap">
    <h2 id="compare-title" class="h2">${esc(s('home.compare.title'))}</h2>
    <p class="section-lede">${esc(s('home.compare.lede', { DATE: humanIn(cmp.checkedOn, lang) }))}</p>
    ${teaser(cmp, strings)}
    <div class="directory-actions">
      <a href="${compareHref}">${esc(s('home.compare.full'))}${icon('chevron-right')}</a>
    </div>${(cmp.alternatives || []).length ? `
    <details class="more switch-directory">
      <summary>${esc(s('home.compare.switching'))}</summary>
      <div class="directory-links">
${cmp.alternatives.map((x) => `        <a href="${BASE_PATH}/${esc(x.slug)}">Maglev vs ${esc((cmp.apps.find((a) => a.id === x.app) || {}).name || x.app)}</a>`).join('\n')}
      </div>
    </details>` : ''}
  </div>
</section>
` : ''}

<section id="install" class="install" aria-labelledby="install-title">
  <div class="wrap">
    <h2 id="install-title" class="h2">${esc(s('home.install.title'))}</h2>
    <p class="section-lede">${esc(s('home.install.lede'))}</p>
    <ol class="steps">
      <li class="card">
        <span class="n">1</span>
        <h3>${esc(s('home.install.steps.0.title'))}</h3>
        <p>${esc(s('home.install.steps.0.text'))}</p>
        <div class="ctas">${dlButton(strings)}</div>
      </li>
      <li class="card">
        <span class="n">2</span>
        <h3>${esc(s('home.install.steps.1.title'))}</h3>
        <p>${esc(s('home.install.steps.1.text'))}</p>
      </li>
      <li class="card">
        <span class="n">3</span>
        <h3>${esc(s('home.install.steps.2.title'))}</h3>
        <p>${esc(s('home.install.steps.2.text'))}</p>
      </li>
    </ol>
    <div class="dl-row">
      <details class="more" id="verify">
        <summary>${esc(s('home.install.verifySummary'))}</summary>
        <div class="more-body">
          <p>${esc(s('home.install.verifyIntro'))}</p>
          <div class="fp"><code id="fingerprint">${FINGERPRINT}</code><button type="button" class="btn small copy" data-copy="fingerprint" hidden>${icon('copy')}<span>${esc(s('home.install.copy'))}</span></button></div>
          <p>${esc(s('home.install.verifyBefore'))} <code>${esc(s('home.install.verifyCode'))}</code> ${esc(s('home.install.verifyAfter'))}</p>
        </div>
      </details>
      <noscript><p class="nojs">${esc(s('home.install.otherFiles'))} ${APK_FILES.map((f) => `<a href="${apkUrl(f.kind)}" rel="noopener" title="${esc(s(`home.install.apk.${f.kind}`))}">${f.kind}</a>`).join(', ')}. <a href="${ALL_RELEASES}" rel="noopener">${esc(s('home.install.allReleases'))}</a></p></noscript>
      <a class="btn small" href="${OBTAINIUM}" rel="noopener" aria-label="${esc(s('home.install.obtainiumAria'))}">${icon('retry')}<span>${esc(s('home.install.addObtainium'))}</span></a>
    </div>
    <a class="cli" href="${CLI_INSTALL}" rel="noopener">
      <svg class="px shell" viewBox="0 0 24 24" width="32" height="32" aria-hidden="true" focusable="false">
        <path fill="currentColor" fill-rule="evenodd" d="M1 3h22v18H1zM3 5v14h18V5zM5 7h2v2H5zm2 2h2v2H7zm2 2h2v2H9zm-2 2h2v2H7zm-2 2h2v2H5zm7 0h6v2h-6z"/>
      </svg>
      <span>
        <span class="cli-title">${esc(s('home.cli.title'))} <span lang="en">BETA</span></span>
        <span class="cli-platforms">${esc(s('home.cli.platforms'))}</span>
      </span>
      <span class="cli-action"><span>${esc(s('home.cli.action'))}</span>${icon('external')}</span>
    </a>
  </div>
</section>

<section id="faq" class="faq" aria-labelledby="faq-title">
  <div class="wrap narrow">
    <h2 id="faq-title" class="h2">${esc(s('home.faq.title'))}</h2>
${faqList(content.faq.slice(0, 6))}
${content.faq.length > 6 ? `    <details class="faq-more">
      <summary><span class="q">${esc(s('home.faq.more'))}</span>${icon('chevron-down', 'px chev')}</summary>
${faqList(content.faq.slice(6))}
    </details>` : ''}
  </div>
</section>

${makerSection(strings)}
</main>`;
}

/** Keep the visible answers, search metadata and text export in the same order. */
function landingFaq(strings, questions) {
  const topics = ['links', 'speed', 'torrent'].map(topic =>
    ['q', 'a'].map(part => t(strings, `home.faq.${topic}.${part}`)));
  return [...questions.slice(0, 3), ...topics, ...questions.slice(3)];
}

const homeFaq = landingFaq(EN, C.faq);

function index(cmp) {
  return `${head({ title: TITLE, desc: DESC, base: A, canonical: SITE_URL, alternates: hreflangTags() })}
${ogTags({ title: TITLE, desc: DESC, url: SITE_URL })}
<script src="${A}assets/site.js" defer></script>
<script src="${A}assets/download.js" defer></script>
${ldBlock(indexLd())}
${ldBlock(faqLd(homeFaq))}
</head>
<body>
${header(A, HOME, { landing: true, compare: !!cmp })}
${landingMain({ strings: EN, content: { features: C.features, faq: homeFaq, howItWorks: C.howItWorks, screenAlt: (id) => SCREENS[id].description }, cmp, home: HOME })}
${footer(HOME, { landing: true, compare: !!cmp })}
</body>
</html>
`;
}

// ---------------------------------------------------------------- compare/index.html

/** "Where each answer comes from": one item per app, with its sources and summary. */
function sourceItems(apps, strings = COMPARE_EN) {
  const s = (k, vars) => t(strings, k, vars);
  const kind = (a) => (a.kind === 'Open source' ? s('compare.kind.openSource') : a.kind === 'Closed source' ? s('compare.kind.closedSource') : a.kind);
  return apps
    .map((a) => `      <li><b>${esc(a.name)}</b>${a.kind ? ` <span class="kind">${esc(kind(a))}</span>` : ''}: ${(a.sources && a.sources.length ? a.sources : [a.url]).map((src, i) => `<a href="${esc(src)}" rel="noopener">${i ? esc(s('compare.sources.source', { N: i + 1 })) : new URL(src).hostname.replace(/^www\./, '')}</a>`).join(', ')}${a.summary ? `. ${esc(a.summary)}` : ''}</li>`)
    .join('\n');
}

/** Collapsible sources and footnotes under a comparison table so visitors aren't forced past long link lists. */
function sourcesDrawer(foot, apps, strings = COMPARE_EN) {
  const s = (k, vars) => t(strings, k, vars);
  const parts = [];
  if (foot.length) parts.push(foot.length === 1 ? s('compare.sources.notes.one', { N: foot.length }) : s('compare.sources.notes.other', { N: foot.length }));
  parts.push(apps.length === 1 ? s('compare.sources.apps.one', { N: apps.length }) : s('compare.sources.apps.other', { N: apps.length }));
  return `    <details class="more src-toggle" id="sources">
      <summary>${esc(s('compare.sources.summary', { PARTS: parts.join(', ') }))}</summary>
      <div class="more-body">
${foot.length ? `        <ol class="notes">\n${foot.map((f) => `          <li id="note-${f.n}"><b>${esc(f.app)}, ${esc(f.row)}:</b> ${md(f.text)} <a href="#ref-${f.n}" aria-label="${esc(s('compare.sources.back'))}">↩</a></li>`).join('\n')}\n        </ol>\n` : ''}        <h3 class="src-h">${esc(s('compare.sources.where'))}</h3>
        <ul class="sources">
${sourceItems(apps, strings)}
        </ul>
      </div>
    </details>`;
}

/** The group key for a compare group heading: "Video downloading" -> "video-downloading". */
const groupKey = (g) => g.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** compareTable options with every word from one language's compare strings. */
function compareWords(strings, caption) {
  const s = (k, vars) => t(strings, k, vars);
  return {
    notes: true,
    grouped: true,
    caption,
    words: { yes: s('compare.yes'), no: s('compare.no'), partial: s('compare.partial'), 'not yet': s('compare.notYet') },
    featureHeader: s('compare.table.feature'),
    rowLabel: (r) => s(`compare.rows.${r.id}`),
    rowHelp: (r) => s(`compare.help.${r.id}`),
    groupLabel: (g) => s(`compare.groups.${groupKey(g)}`),
    noteText: (r, a) => s(`compare.footnote.${r.id}.${a.id}`),
    noteRefLabel: (n) => s('compare.note.ref', { N: n }),
    kindLabel: (a) => (a.kind === 'Open source' ? s('compare.kind.openSource') : a.kind === 'Closed source' ? s('compare.kind.closedSource') : a.kind),
  };
}

/**
 * compare/index.html. Without a locale it is the English page; with one it is
 * that language's page, with every word from i18n/compare/<code>.json
 * (the English template is i18n/compare/en.json).
 */
function comparePage(d, { meta = null, strings = COMPARE_EN, ui = EN } = {}) {
  const code = meta ? meta.code : 'en';
  const url = meta ? abs(`${code}/compare`) : abs('compare');
  const home = meta ? `${BASE_PATH}/${code}` : HOME;
  const s = (k, vars) => t(strings, k, vars);
  const date = meta ? humanIn(d.checkedOn, meta.hreflang) : human(d.checkedOn);
  const p = d.page;
  const faq = (p.faq || []).map((_, i) => [s(`compare.faq.${i}.q`), s(`compare.faq.${i}.a`)]);
  // The legend icons are markup, so its {{ICON_*}} placeholders are filled after escaping, not by t().
  const legend = esc(lookup(strings, 'compare.table.legend'))
    .replaceAll('{{ICON_YES}}', MARK.yes.replace('class="px s"', 'class="px s inl"'))
    .replaceAll('{{ICON_PARTIAL}}', MARK.partial.replace('class="px s"', 'class="px s inl"'))
    .replaceAll('{{ICON_NO}}', MARK.no.replace('class="px s"', 'class="px s inl"'))
    .replaceAll('{{ICON_NOT_YET}}', MARK.soon.replace('class="px s"', 'class="px s inl"'));
  const { html: table, foot } = compareTable(d, d.apps, d.rows, compareWords(strings, s('compare.table.caption')));
  // hreflang alternates list only the compare pages that exist. The English page
  // keeps its current bytes until the first compare translation lands.
  const alternates = meta || I18N.languages.some((l) => compareLocale(l.code)) ? hreflangTagsFor('compare', (l) => !!compareLocale(l.code)) : '';
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
    ...SHARED_NODES,
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: s('compare.title'),
        description: s('compare.description'),
        isPartOf: { '@id': `${SITE_URL}#website` },
        about: { '@id': `${SITE_URL}#app` },
        datePublished: PUBLISHED,
        dateModified: comparisonUpdated(d),
        author: PERSON_REF,
        breadcrumb: { '@id': `${url}#breadcrumb` },
        inLanguage: meta ? meta.hreflang : 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Maglev', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: s('compare.title'), item: url },
        ],
      },
      PERSON,
    ],
  };
  // The FAQ text in the markup carries the page's language too.
  const faqData = meta ? { ...faqLd(faq), inLanguage: meta.hreflang } : faqLd(faq);
  // Switching guides: one page per app people replace with Maglev, listed near the top so visitors see them.
  const appName = (id) => (d.apps.find((a) => a.id === id) || {}).name || id;
  const altList = (d.alternatives || []).length ? `
<section class="prose-sec" aria-labelledby="alt-title">
  <div class="wrap narrow prose">
    <h2 id="alt-title" class="h2">${esc(s('compare.alt.title'))}</h2>
    <p>${esc(s('compare.alt.intro'))}</p>
    <ul class="alt-list">
${d.alternatives.map((x) => `      <li><a href="${BASE_PATH}/${esc(x.slug)}">${esc(s('compare.alt.link', { APP: appName(x.app) }))}</a>. ${md(s(`compare.alt.answer.${x.app}`))}</li>`).join('\n')}
    </ul>
  </div>
</section>` : '';
  const sections = (p.sections || []).length ? `
<section class="prose-sec" aria-label="${esc(s('compare.sections.label'))}">
  <div class="wrap narrow prose">
${p.sections.map((section, i) => `    <h2 class="h2">${esc(s(`compare.sections.${i}.heading`))}</h2>\n${(section.body || []).map((_, j) => `    <p>${md(s(`compare.sections.${i}.body.${j}`))}</p>`).join('\n')}`).join('\n')}
  </div>
</section>` : '';

  return `${head({ title: s('compare.title'), desc: s('compare.description'), base: A, canonical: url, ...(meta ? { lang: meta.hreflang, dir: meta.dir } : {}), alternates })}
${ogTags({ title: s('compare.title'), desc: s('compare.description'), url, ogLocale: meta ? OG_LOCALE[meta.code] : 'en_US' })}
${ldBlock(ld)}
${faq.length ? ldBlock(faqData) : ''}
</head>
<body>
${meta
    ? header(A, home, { current: 'compare', lang: code, strings: ui, enHref: COMPARE, compareHref: comparePath(code), langHref: (l) => (compareLocale(l.code) ? comparePath(l.code) : `${BASE_PATH}/${l.code}`) })
    : header(A, HOME, { current: 'compare' })}
<script src="${A}assets/site.js" defer></script>
<script src="${A}assets/download.js" defer></script>
<main id="main">
<section class="page-head" aria-labelledby="page-title">
  <div class="grid-bg" aria-hidden="true"></div>
  <div class="wrap">
    <nav class="crumbs" aria-label="${esc(s('compare.breadcrumb'))}"><ol><li><a href="${home}">Maglev</a></li><li aria-current="page">${esc(s('compare.title'))}</li></ol></nav>
    <h1 id="page-title">${esc(s('compare.title'))}</h1>
    <p class="lede">${md(s('compare.intro'))}</p>
    <p class="meta">${esc(s('compare.checked', { DATE: date }))} · ${esc(s('compare.method'))}</p>${meta ? '' : `
    <p><a href="${BASE_PATH}/download-speed-benchmarks">See download speed benchmarks and testing methods</a></p>`}
  </div>
</section>

${altList}

<section class="cmp-full" aria-labelledby="table-title">
  <div class="wrap">
    <h2 id="table-title" class="h2">${esc(s('compare.table.title'))}</h2>
    <p class="section-lede">${legend}</p>
    ${table}
${sourcesDrawer(foot, d.apps, strings)}
  </div>
</section>
${sections}
${faq.length ? `
<section id="faq" class="faq" aria-labelledby="faq-title">
  <div class="wrap narrow">
    <h2 id="faq-title" class="h2">${esc(s('compare.faq.title'))}</h2>
${faqList(faq)}
  </div>
</section>` : ''}

<section class="maker">
  <div class="wrap narrow">
    <div class="card cta-card">
      <h2 class="h3">${esc(s('compare.cta.title'))}</h2>
      <p>${esc(s('compare.cta.text'))}</p>
      <div class="ctas">${dlButton(ui)}<a class="btn" href="${home}#install">${esc(s('compare.cta.install'))}</a></div>
    </div>
  </div>
</section>
</main>
${footer(home, { meta, strings: ui, compareHref: meta ? comparePath(code) : COMPARE, updated: comparisonUpdated(d) })}
</body>
</html>
`;
}

// ---------------------------------------------------------------- <app>-alternative/index.html

/** Rows for an alternative page: the app's home-turf section(s) in full, plus rows where the two apps differ, ordered by alt.groupOrder. */
function alternativeRows(d, alt) {
  const home = new Set(alt.homeGroups || []);
  const selected = d.rows.filter((r) => {
    if (home.has(r.group)) return true;
    const a = cellValue(r, 'maglev');
    const b = cellValue(r, alt.app);
    // Missing documentation is not evidence of a difference.
    if (b.text === 'Not listed') return false;
    return a.kind !== b.kind || a.text !== b.text;
  });
  if (!Array.isArray(alt.groupOrder) || !alt.groupOrder.length) return selected;
  const rank = new Map(alt.groupOrder.map((g, i) => [g, i]));
  const max = alt.groupOrder.length;
  return selected
    .map((r, i) => ({ r, i, g: rank.has(r.group) ? rank.get(r.group) : max }))
    .sort((x, y) => (x.g !== y.g ? x.g - y.g : x.i - y.i))
    .map((x) => x.r);
}

/**
 * What the app, privacy, sponsor and brand pages share. Without a language it is the English page; with one, every word
 * comes from that language's files and the page links to its translations.
 */
function morePage(slug, meta) {
  const code = meta ? meta.code : 'en';
  const strings = meta ? moreLocale(code) : MORE_EN;
  const ui = localeStrings(code);
  const home = meta ? `${BASE_PATH}/${code}` : HOME;
  const homeUrl = meta ? abs(code) : SITE_URL;
  const url = abs(meta ? `${code}/${slug}` : slug);
  const hasPage = (l) => !!moreLocale(l.code);
  const cmpHref = meta && compareLocale(code) ? comparePath(code) : COMPARE;
  const breadcrumb = (...trail) => ({
    '@type': 'BreadcrumbList',
    '@id': `${url}#breadcrumb`,
    itemListElement: [['Maglev', homeUrl], ...trail].map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item })),
  });
  const webPage = (extra) => ({
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    isPartOf: { '@id': `${SITE_URL}#website` },
    about: { '@id': `${SITE_URL}#app` },
    author: PERSON_REF,
    breadcrumb: { '@id': `${url}#breadcrumb` },
    inLanguage: meta ? meta.hreflang : 'en',
    ...extra,
  });
  return {
    s: (k, vars) => t(strings, k, vars),
    ui,
    home,
    url,
    cmpHref,
    cmpUrl: `${new URL(SITE_URL).origin}${cmpHref}`,
    crumbLabel: esc(t(meta && compareLocale(code) ? compareLocale(code) : COMPARE_EN, 'compare.breadcrumb')),
    date: (iso) => (meta ? humanIn(iso, meta.hreflang) : human(iso)),
    breadcrumb,
    webPage,
    top: ({ title, desc, current = '', blocks }) => `${head({ title, desc, base: A, canonical: url, ...(meta ? { lang: meta.hreflang, dir: meta.dir } : {}), alternates: I18N.languages.some(hasPage) ? hreflangTagsFor(slug, hasPage) : '' })}
${ogTags({ title, desc, url, ogLocale: OG_LOCALE[code] })}
${blocks.map(ldBlock).join('\n')}
</head>
<body>
${header(A, home, { compare: !!cmp, compareHref: cmpHref, current, lang: code, strings: ui, enHref: `${BASE_PATH}/${slug}`, langHref: (l) => `${BASE_PATH}/${l.code}${hasPage(l) ? `/${slug}` : ''}` })}
<script src="${A}assets/site.js" defer></script>
<script src="${A}assets/download.js" defer></script>
<main id="main">`,
    bottom: () => `</main>
${footer(home, { meta, compare: !!cmp, compareHref: cmpHref, strings: ui, updated: slug.endsWith('-alternative') ? comparisonUpdated(cmp) : UPDATED })}
</body>
</html>
`,
  };
}

/** One page for one app that people replace with Maglev. Its shape comes from compare.json `alternatives`, its words from morePage's strings. */
function alternativePage(d, alt, meta = null) {
  const pg = morePage(alt.slug, meta);
  const { s, home, url, cmpHref } = pg;
  const c = (meta && compareLocale(meta.code)) || COMPARE_EN;
  const maglev = d.apps.find((a) => a.id === 'maglev');
  const other = d.apps.find((a) => a.id === alt.app);
  if (!other) throw new Error(`compare.json: alternative ${alt.slug} names unknown app ${alt.app}`);
  const k = `alt.${alt.app}`;
  const APP = other.name;
  const title = s(`${k}.title`);
  const faq = alt.faq.map((_, i) => [s(`${k}.faq.${i}.q`), s(`${k}.faq.${i}.a`)]);
  const { html: table, foot } = compareTable(d, [maglev, other], alternativeRows(d, alt), compareWords(c, s('alt.caption', { APP })));
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      ...SHARED_NODES,
      pg.webPage({
        name: title,
        description: s(`${k}.description`),
        mentions: [{ '@type': 'SoftwareApplication', name: other.name, url: other.url, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Android' }],
        datePublished: PUBLISHED,
        dateModified: comparisonUpdated(d),
      }),
      pg.breadcrumb([s('alt.breadcrumb'), pg.cmpUrl], [title, url]),
      PERSON,
    ],
  };
  return `${pg.top({ title, desc: s(`${k}.description`), current: 'compare', blocks: [ld, faqLd(faq)] })}
<section class="page-head" aria-labelledby="page-title">
  <div class="grid-bg" aria-hidden="true"></div>
  <div class="wrap">
    <nav class="crumbs" aria-label="${pg.crumbLabel}"><ol><li><a href="${home}">Maglev</a></li><li><a href="${cmpHref}">${esc(s('alt.breadcrumb'))}</a></li><li aria-current="page">${esc(title)}</li></ol></nav>
    <h1 id="page-title">${esc(title)}</h1>
    <p class="lede">${md(t(c, `compare.alt.answer.${alt.app}`))}</p>
    <p class="meta">${esc(s('alt.meta', { DATE: pg.date(d.checkedOn), APP }))}</p>
  </div>
</section>

<section class="cmp-full" aria-labelledby="table-title">
  <div class="wrap">
    <h2 id="table-title" class="h2">${esc(s('alt.tableTitle'))}</h2>
    <p class="section-lede">${md(s((alt.homeGroups || []).length ? 'alt.tableIntro.home' : 'alt.tableIntro.diff', { APP }))}</p>
${!meta && ['1dm','adm'].includes(alt.app) ? `    <p><a href="${BASE_PATH}/download-speed-benchmarks#app-http">Compare Maglev, ADM and 1DM download speeds on Android</a></p>\n` : ''}    ${table}
${sourcesDrawer(foot, [maglev, other], c)}
  </div>
</section>

<section class="prose-sec" aria-label="${esc(s('alt.moreAbout', { APP }))}">
  <div class="wrap narrow prose">
${proseSections(s, k, alt.sections)}
  </div>
</section>

<section id="faq" class="faq" aria-labelledby="faq-title">
  <div class="wrap narrow">
    <h2 id="faq-title" class="h2">${esc(s('alt.faqTitle'))}</h2>
${faqList(faq)}
  </div>
</section>

<section class="maker">
  <div class="wrap narrow">
    <div class="card cta-card">
      <h2 class="h3">${esc(s('alt.cta.title'))}</h2>
      <p>${esc(s('alt.cta.text'))}</p>
      <div class="ctas">${dlButton(pg.ui)}<a class="btn" href="${cmpHref}">${esc(s('alt.cta.compare'))}</a></div>
    </div>
  </div>
</section>
${pg.bottom()}`;
}

/** Headed paragraphs of a page, from <key>.sections.<i> strings. */
const proseSections = (s, key, sections) =>
  sections.map((x, i) => `    <h2 class="h2">${esc(s(`${key}.sections.${i}.heading`))}</h2>\n${x.body.map((_, j) => `    <p>${md(s(`${key}.sections.${i}.body.${j}`))}</p>`).join('\n')}`).join('\n');

// ---------------------------------------------------------------- video-site guide pages

function guideTable({ caption, columns, rows }) {
  if (rows.some(row => row.length !== columns.length)) throw new Error(`Mismatched columns in ${caption}`);
  return `    <div class="table-scroll" role="region" aria-label="${esc(caption)}" tabindex="0">
      <table class="cmp guide-table">
        <caption class="vh">${esc(caption)}</caption>
        <thead><tr>${columns.map(label => `<th scope="col">${esc(label)}</th>`).join('')}</tr></thead>
        <tbody>
${rows.map(([label, ...values]) => `          <tr><th scope="row">${md(label)}</th>${values.map(value => `<td>${md(value)}</td>`).join('')}</tr>`).join('\n')}
        </tbody>
      </table>
    </div>`;
}

/** Reuse the same visible questions and instructions in the machine-readable answer. */
function guidePage(g) {
  const speed = g.slug === 'download-speed-benchmarks';
  const url = abs(g.slug);
  const trials = speed ? datasets(url, abs, PERSON_REF) : [];
  const strings = speed ? {
    ...EN,
    'home.download.title': 'Download Maglev',
    'home.download.aria': 'Download latest Maglev',
    'chrome.footer.fine': EN['chrome.footer.fine'].replace('Maglev v{{VERSION}}, page', 'Page'),
  } : EN;
  const download = dlButton(strings, speed ? 'link' : 'main');
  const faq = g.faq;
  const translated = G.guides.includes(g);
  const others = englishGuides.filter((x) => x.slug !== g.slug);
  const updated = g.updated || directoryUpdated;
  const app = indexLd()['@graph'].find((n) => n['@id'] === `${SITE_URL}#app`);
  const appNode = { ...app };
  delete appNode.screenshot;
  if (speed) {
    delete appNode.softwareVersion;
    appNode.operatingSystem = 'Android';
  }
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
    SITE_NODE,
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: g.title,
        description: g.description,
        isPartOf: { '@id': `${SITE_URL}#website` },
        about: { '@id': `${SITE_URL}#app` },
        ...(speed ? {
          mainEntity: { '@id': url + '#data-apps-http' },
          hasPart: trials.map(t => ({ '@id': t['@id'] })),
        } : {}),
        datePublished: g.published,
        dateModified: updated,
        author: PERSON_REF,
        breadcrumb: { '@id': `${url}#breadcrumb` },
        inLanguage: 'en',
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Maglev', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: g.h1, item: url },
        ],
      },
      ...trials,
      appNode,
      PERSON,
    ],
  };
  const howTo = speed ? null : {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: g.stepsTitle,
    description: plain(g.answer),
    step: g.steps.map(([name, text], i) => ({ '@type': 'HowToStep', position: i + 1, name, text: plain(text) })),
  };
  return `${head({ title: g.title, desc: g.description, base: A, canonical: url, alternates: translated ? hreflangTagsFor(g.slug) : '' })}
${ogTags({ title: g.title, desc: g.description, url })}
${ldBlock(ld)}
${speed ? `<link rel="stylesheet" href="${A}assets/speed.css">` : `${ldBlock(howTo)}
${ldBlock(faqLd(faq))}`}
</head>
<body>
${header(A, HOME, { strings, enHref: `${BASE_PATH}/${g.slug}`, langHref: (l) => (translated && pageLocale(l.code) ? `${BASE_PATH}/${l.code}/${g.slug}` : `${BASE_PATH}/${l.code}`) })}
<script src="${A}assets/site.js" defer></script>
<script src="${A}assets/download.js" defer></script>
<main id="main">
<section class="page-head" aria-labelledby="page-title">
  <div class="grid-bg" aria-hidden="true"></div>
  <div class="wrap">
${speed ? speedHero(download, esc(g.answer), icon) + '\n' : `    <nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="${HOME}">Maglev</a></li><li aria-current="page">${esc(g.h1)}</li></ol></nav>
    <h1 id="page-title">${esc(g.h1)}</h1>
    <p class="lede">${md(g.answer)}</p>
    <div class="ctas">${download}${g.extra.table ? `<a class="btn" href="#guide-details">${esc(g.extra.table.jump)}</a>` : `<a class="btn" href="${HOME}#install">How to install</a>`}</div>
    <p class="meta">Free, GPL-3.0, no ads, no tracking, no account. Android 7 and up. Version ${esc(VERSION)}. Guide updated <time datetime="${updated}">${esc(human(updated))}</time>.</p>
`}  </div>
</section>
${speed ? benchmarks() : `
<section class="install" aria-labelledby="steps-title">
  <div class="wrap">
    <h2 id="steps-title" class="h2">${esc(g.stepsTitle)}</h2>
    <ol class="steps">
${g.steps.map(([name, text], i) => `      <li class="card"><span class="n">${i + 1}</span><h3>${esc(name)}</h3><p>${md(text)}</p></li>`).join('\n')}
    </ol>
  </div>
</section>

<section class="prose-sec" id="guide-details" aria-label="More about ${esc(g.short)} downloads">
  <div class="wrap narrow prose">
    <h2 class="h2">${esc(g.extra.heading)}</h2>
${g.extra.body.map((b) => `    <p>${md(b)}</p>`).join('\n')}
${g.extra.table ? guideTable(g.extra.table) + '\n' : ''}${(g.extra.after || []).map(b => `    <p>${md(b)}</p>\n`).join('')}    <h2 class="h2">${esc(g.limitsHeading || "What doesn't work")}</h2>
    <ul class="specs">
${g.limits.map((x) => `      <li>${md(x)}</li>`).join('\n')}
    </ul>
    <p>${md(G.respect)}</p>
    <p><a href="${COMPARE}">Compare Maglev with other Android download apps</a>.</p>
  </div>
</section>

<section id="faq" class="faq" aria-labelledby="faq-title">
  <div class="wrap narrow">
    <h2 id="faq-title" class="h2">Questions about ${esc(g.short)} downloads</h2>
${faqList(faq)}
  </div>
</section>`}

<section class="maker">
  <div class="wrap narrow">
    <div class="card cta-card">
      <h2 class="h3">Try Maglev</h2>
      <p>${speed ? 'Free and open source for Android. No ads.' : 'Free, open source and without ads. Android 7 and up.'}</p>
      <div class="ctas">${download}<a class="btn" href="${COMPARE}">${speed ? 'Compare app features' : 'Compare apps'}</a></div>
    </div>
${speed ? '' : `    <div class="feature-guides">
      <h3>More guides</h3>
      <div class="directory-links">
${others.map(x => `        <a href="${BASE_PATH}/${esc(x.slug)}"><span>${esc(x.h1)}</span>${icon('chevron-right')}</a>`).join('\n')}
      </div>
    </div>`}
  </div>
</section>
</main>
${footer(HOME, { updated, strings, credits: strings })}
</body>
</html>
`;
}

// ---------------------------------------------------------------- privacy/index.html

function privacyPage(p, meta = null) {
  const pg = morePage('privacy', meta);
  const { s, home, url } = pg;
  const title = s('privacy.title');
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [...SHARED_NODES, pg.webPage({ name: title, description: s('privacy.description'), dateModified: p.updated }), pg.breadcrumb([title, url]), PERSON],
  };
  return `${pg.top({ title: `${title} | Maglev`, desc: s('privacy.description'), current: 'privacy', blocks: [ld] })}
<section class="page-head" aria-labelledby="page-title">
  <div class="grid-bg" aria-hidden="true"></div>
  <div class="wrap">
    <nav class="crumbs" aria-label="${pg.crumbLabel}"><ol><li><a href="${home}">Maglev</a></li><li aria-current="page">${esc(title)}</li></ol></nav>
    <h1 id="page-title">${esc(title)}</h1>
    <p class="lede">${md(s('privacy.intro'))}</p>
    <p class="meta">${esc(s('privacy.updated', { DATE: pg.date(p.updated) }))}</p>${meta ? `
    <p class="meta">${md(s('privacy.translated'))}</p>` : ''}
  </div>
</section>
<section class="prose-sec">
  <div class="wrap narrow prose">
${proseSections(s, 'privacy', p.sections)}
  </div>
</section>
${pg.bottom()}`;
}

function sponsorPage(p, meta = null) {
  const pg = morePage('sponsor', meta);
  const { s, home, url } = pg;
  const title = s('sponsor.title');
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [...SHARED_NODES, pg.webPage({ name: `${title} | Maglev`, description: s('sponsor.description') }), pg.breadcrumb([title, url]), PERSON],
  };
  const qr = (file, alt) => `<div class="dlg-qr"><img src="${A}assets/${file}" width="176" height="176" alt="${esc(alt)}"></div>`;
  return `${pg.top({ title: `${title} | Maglev`, desc: s('sponsor.description'), current: 'sponsor', blocks: [ld] })}
<section class="page-head" aria-labelledby="page-title">
  <div class="grid-bg" aria-hidden="true"></div>
  <div class="wrap">
    <nav class="crumbs" aria-label="${pg.crumbLabel}"><ol><li><a href="${home}">Maglev</a></li><li aria-current="page">${esc(title)}</li></ol></nav>
    <h1 id="page-title">${esc(title)}</h1>
    <p class="lede">${md(s('sponsor.intro'))}</p>
  </div>
</section>
<section class="support" aria-label="${esc(s('sponsor.ways'))}">
  <div class="wrap">
    <div class="support-grid">
      <div class="card support-card">
        <h2 class="h3">${icon('github')}<span>${esc(s('sponsor.cards.sponsors.title'))}</span></h2>
        <p>${esc(s('sponsor.cards.sponsors.text'))}</p>
        <div class="ctas"><a class="btn primary" href="${esc(SPONSORS_URL)}" rel="noopener">${icon('heart')}<span>${esc(s('sponsor.cards.sponsors.button'))}</span></a></div>
      </div>
      <div class="card support-card">
        <h2 class="h3">${icon('coffee')}<span>${esc(s('sponsor.cards.kofi.title'))}</span></h2>
        <p>${esc(s('sponsor.cards.kofi.text'))}</p>
        ${qr('qr-kofi.svg', s('sponsor.cards.kofi.qrAlt'))}
        <div class="ctas"><a class="btn" href="${esc(KOFI_URL)}" rel="noopener">${icon('external')}<span>${esc(s('sponsor.cards.kofi.button'))}</span></a></div>
      </div>
      <div class="card support-card">
        <h2 class="h3">${icon('upi')}<span>${esc(s('sponsor.cards.upi.title'))}</span></h2>
        <p>${esc(s('sponsor.cards.upi.text'))}</p>
        ${qr('qr-upi.svg', s('sponsor.cards.upi.qrAlt'))}
        <div class="fp"><code id="upi-id">${esc(UPI_ID)}</code><button type="button" class="btn small copy" data-copy="upi-id" hidden>${icon('copy')}<span>${esc(s('sponsor.copy'))}</span></button></div>
        <div class="ctas"><a class="btn" href="${esc(UPI_URL)}" data-upi-link hidden>${icon('upi')}<span>${esc(s('sponsor.cards.upi.button'))}</span></a></div>
        <p class="note">${esc(s('sponsor.cards.upi.note'))}</p>
      </div>
    </div>
  </div>
</section>
<section class="prose-sec" aria-labelledby="pays-title">
  <div class="wrap narrow prose">
    <h2 id="pays-title" class="h2">${esc(s('sponsor.paysForTitle'))}</h2>
${p.paysFor.map((_, i) => `    <p>${md(s(`sponsor.paysFor.${i}`))}</p>`).join('\n')}
  </div>
</section>
${pg.bottom()}`;
}

// ---------------------------------------------------------------- brand/index.html and brand.json

const BRAND_DESC = 'Maglev is a free, open source Android app that downloads almost any link: videos, files, magnets and torrents.';
const BRAND_COLOURS = [
  { name: 'App icon tile', hex: '#0B2A30' },
  { name: 'Train body', hex: '#A5FB48' },
  { name: 'Speed lines and rails', hex: '#01E5EF' },
  { name: 'App accent', hex: '#CCFF00' },
  { name: 'App background', hex: '#05070A' },
];
const fileKb = (p) => `${Math.max(1, Math.round(fs.statSync(path.join(SITE, p)).size / 1024))} KB`;
/** The logo files on this site. Sizes and formats are stated here once; the words are the brand.files.* strings. */
const BRAND_FILES = [
  { id: 'icon', file: 'assets/icon-512.png', format: 'PNG', width: 512, height: 512, dark: false },
  { id: 'mark', file: 'assets/mark.svg', format: 'SVG', width: 107, height: 44, dark: true },
  { id: 'wordmark', file: 'assets/wordmark.svg', format: 'SVG', width: 280, height: 56, dark: true },
  { id: 'social', file: 'assets/og.png', format: 'PNG', width: 1200, height: 630, dark: false },
];

function brandJson() {
  const j = {
    name: 'Maglev',
    description: BRAND_DESC,
    website: SITE_URL,
    repository: REPO,
    platform: 'Android 7.0 or later',
    license: 'GPL-3.0',
    branding: {
      page: abs('brand'),
      icon: { url: abs('assets/icon-512.png'), type: 'image/png', width: 512, height: 512 },
      mark: { url: abs('assets/mark.svg'), type: 'image/svg+xml' },
      wordmark: { url: abs('assets/wordmark.svg'), type: 'image/svg+xml' },
      socialPreview: { url: abs('assets/og.png'), type: 'image/png', width: 1200, height: 630 },
      colors: Object.fromEntries(BRAND_COLOURS.map((c) => [c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''), c.hex])),
    },
  };
  return `${JSON.stringify(j, null, 2)}\n`;
}

function brandPage(meta = null) {
  const pg = morePage('brand', meta);
  const { s, home, url } = pg;
  const title = s('brand.title');
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      ...SHARED_NODES,
      pg.webPage({
        name: title,
        description: s('brand.description'),
        primaryImageOfPage: { '@type': 'ImageObject', url: abs('assets/icon-512.png'), width: 512, height: 512 },
        dateModified: UPDATED,
      }),
      pg.breadcrumb([s('brand.breadcrumb'), url]),
      PERSON,
    ],
  };
  const fig = (f) => `    <figure class="brand-card" id="${f.id}">
      <div class="brand-art${f.dark ? ' on-dark' : ''}"><img src="${A}${f.file}" width="${f.width}" height="${f.height}" alt="${esc(s(`brand.files.${f.id}.alt`))}" loading="lazy" decoding="async"></div>
      <figcaption>
        <h3>${esc(s(`brand.files.${f.id}.title`))}</h3>
        <p>${esc(s(`brand.files.${f.id}.note`))}</p>
        <p class="brand-meta">${f.format}, ${esc(f.format === 'SVG' ? s('brand.size.any') : s('brand.size.px', { W: f.width, H: f.height }))}, ${fileKb(f.file)}</p>
        <a class="btn small" href="${A}${f.file}" download>${icon('download')}<span>${esc(s('brand.download', { FORMAT: f.format }))}</span></a>
      </figcaption>
    </figure>`;
  const swatch = (c, i) => `      <li><span class="swatch" style="background:${c.hex}" aria-hidden="true"></span><span class="sw-name">${esc(s(`brand.colours.${i}`))}</span><code>${c.hex}</code></li>`;
  return `${pg.top({ title: `${title} | Maglev`, desc: s('brand.description'), blocks: [ld] })}
<section class="page-head" aria-labelledby="page-title">
  <div class="grid-bg" aria-hidden="true"></div>
  <div class="wrap">
    <nav class="crumbs" aria-label="${pg.crumbLabel}"><ol><li><a href="${home}">Maglev</a></li><li aria-current="page">${esc(s('brand.breadcrumb'))}</li></ol></nav>
    <h1 id="page-title">${esc(title)}</h1>
    <p class="lede">${esc(s('brand.intro'))}</p>
    <p class="meta"><a href="${REPO}" rel="noopener">${esc(s('brand.source'))}</a> · <a href="${ALL_RELEASES}" rel="noopener">${esc(s('brand.releases'))}</a> · <a href="${BASE_PATH}/brand.json">brand.json</a></p>
  </div>
</section>
<section class="prose-sec" aria-labelledby="files-title">
  <div class="wrap">
    <h2 class="h2" id="files-title">${esc(s('brand.filesTitle'))}</h2>
    <div class="brand-grid">
${BRAND_FILES.map(fig).join('\n')}
    </div>
  </div>
</section>
<section class="prose-sec" aria-labelledby="colours-title">
  <div class="wrap narrow prose">
    <h2 class="h2" id="colours-title">${esc(s('brand.coloursTitle'))}</h2>
    <ul class="swatches">
${BRAND_COLOURS.map(swatch).join('\n')}
    </ul>
    <h2 class="h2">${esc(s('brand.machinesTitle'))}</h2>
    <p>${md(s('brand.machines'))}</p>
    <h2 class="h2">${esc(s('brand.usingTitle'))}</h2>
    <p>${md(s('brand.using'))}</p>
  </div>
</section>
${pg.bottom()}`;
}

// ---------------------------------------------------------------- 404.html

// GitHub Pages serves 404.html at whatever path was asked for, so relative paths would break:
// its assets and links are root-absolute under BASE_PATH like every other page.
const notFound = (cmp) => `${head({ title: 'Page not found | Maglev for Android', desc: 'This Maglev page does not exist or has moved. Return to the Maglev home page to download the Android app or browse the user documentation.', base: A, noindex: true })}
${ogTags({ title: 'Page not found | Maglev for Android', desc: 'This Maglev page does not exist or has moved. Return to the Maglev home page to download the Android app or browse the user documentation.', url: `${BASE_PATH}/404` })}
<script src="${A}assets/site.js" defer></script>
</head>
<body class="nf-body">
${header(A, HOME, { compare: !!cmp })}
<main id="main" class="nf">
  <div class="grid-bg" aria-hidden="true"></div>
  <div class="wrap nf-in">
    <img class="mark" src="${A}assets/mark.svg" width="180" height="74" alt="${esc(MARK_ALT)}">
    <h1>This page isn't here.</h1>
    <p class="lede">The link may be old, or the address has a typo.</p>
    <div class="ctas">
      <a class="btn primary" href="${HOME}">${icon('back')}<span>Go to the home page</span></a>
      <a class="btn" href="${HOME}#faq">Read the FAQ</a>
    </div>
  </div>
</main>
${footer(HOME, { compare: !!cmp })}
</body>
</html>
`;

function localizedGuidePage(meta, pl, g, cmp) {
  const strings = pl.strings;
  const ui = LOCALES[meta.code].strings;
  const s = (k, vars) => t(strings, k, vars);
  const url = abs(`${meta.code}/${g.slug}`);
  const home = `${BASE_PATH}/${meta.code}`;
  /** The compare page for this language when it exists, the English one otherwise. */
  const cmpPath = cmp && compareLocale(meta.code) ? comparePath(meta.code) : COMPARE;
  const faq = g.faq.map((_, i) => [s(`guide.${g.slug}.faq.${i}.q`), s(`guide.${g.slug}.faq.${i}.a`)]);
  const title = s(`guide.${g.slug}.title`);
  const description = s(`guide.${g.slug}.description`);
  const h1 = s(`guide.${g.slug}.h1`);
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      SITE_NODE,
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: title,
        description,
        inLanguage: meta.hreflang,
        isPartOf: { '@id': `${SITE_URL}#website` },
        about: { '@id': `${SITE_URL}#app` },
        // No datePublished: a translation goes live later than its English guide, on a day the build can't know.
        dateModified: UPDATED,
        author: PERSON_REF,
        breadcrumb: { '@id': `${url}#breadcrumb` },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Maglev', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: h1, item: url },
        ],
      },
      APP_NODE,
      PERSON,
    ],
  };
  const howTo = {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    name: s(`guide.${g.slug}.stepsTitle`),
    description: plain(s(`guide.${g.slug}.answer`)),
    step: g.steps.map((_, i) => ({ '@type': 'HowToStep', position: i + 1, name: s(`guide.${g.slug}.steps.${i}.name`), text: plain(s(`guide.${g.slug}.steps.${i}.text`)) })),
  };
  return `${head({ title, desc: description, base: A, canonical: url, lang: meta.hreflang, dir: meta.dir, alternates: hreflangTagsFor(g.slug) })}
${ogTags({ title, desc: description, url, ogLocale: OG_LOCALE[meta.code] })}
${ldBlock(ld)}
${ldBlock(howTo)}
${ldBlock(faqLd(faq))}
</head>
<body>
${header(A, home, { compare: !!cmp, compareHref: cmpPath, lang: meta.code, strings: ui, enHref: `${BASE_PATH}/${g.slug}`, langHref: (l) => (pageLocale(l.code) ? `${BASE_PATH}/${l.code}/${g.slug}` : `${BASE_PATH}/${l.code}`) })}
<script src="${A}assets/site.js" defer></script>
<script src="${A}assets/download.js" defer></script>
<main id="main">
<section class="page-head" aria-labelledby="page-title">
  <div class="grid-bg" aria-hidden="true"></div>
  <div class="wrap">
    <nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="${home}">Maglev</a></li><li aria-current="page">${esc(h1)}</li></ol></nav>
    <h1 id="page-title">${esc(h1)}</h1>
    <p class="lede">${md(s(`guide.${g.slug}.answer`))}</p>
    <div class="ctas">${dlButton(ui)}<a class="btn" href="${home}#install">${esc(s('guide.howToInstall'))}</a></div>
    <p class="meta">${esc(s('guide.meta', { VERSION, DATE: humanIn(UPDATED, meta.hreflang) }))}</p>
  </div>
</section>

<section class="install" aria-labelledby="steps-title">
  <div class="wrap">
    <h2 id="steps-title" class="h2">${esc(s(`guide.${g.slug}.stepsTitle`))}</h2>
    <ol class="steps">
${g.steps.map((_, i) => `      <li class="card"><span class="n">${i + 1}</span><h3>${esc(s(`guide.${g.slug}.steps.${i}.name`))}</h3><p>${md(s(`guide.${g.slug}.steps.${i}.text`))}</p></li>`).join('\n')}
    </ol>
  </div>
</section>

<section class="prose-sec" aria-label="${esc(s('guide.moreAbout', { SHORT: g.short }))}">
  <div class="wrap narrow prose">
    <h2 class="h2">${esc(s(`guide.${g.slug}.extra.heading`))}</h2>
${g.extra.body.map((_, i) => `    <p>${md(s(`guide.${g.slug}.extra.body.${i}`))}</p>`).join('\n')}
    <h2 class="h2">${esc(s('guide.doesntWork'))}</h2>
    <ul class="specs">
${g.limits.map((_, i) => `      <li>${md(s(`guide.${g.slug}.limits.${i}`))}</li>`).join('\n')}
    </ul>
    <p>${md(s('guide.respect'))}</p>
    <p>${md(s('guide.also'))}</p>
  </div>
</section>

<section id="faq" class="faq" aria-labelledby="faq-title">
  <div class="wrap narrow">
    <h2 id="faq-title" class="h2">${esc(s('guide.faqTitle', { SHORT: g.short }))}</h2>
${faqList(faq)}
  </div>
</section>
${makerSection(ui)}
</main>
${footer(home, { compare: !!cmp, compareHref: cmpPath, strings: ui })}
</body>
</html>
`;
}

function localizedPage(meta, cmp) {
  const loc = LOCALES[meta.code];
  const strings = loc.strings;
  const s = (k, vars) => t(strings, k, vars);
  const url = abs(meta.code);
  const home = `${BASE_PATH}/${meta.code}`;
  /** The compare page for this language when it exists, the English one otherwise. */
  const cmpPath = cmp && compareLocale(meta.code) ? comparePath(meta.code) : COMPARE;
  const content = {
    features: C.features.map((f) => ({
      id: f.id,
      screen: f.screen,
      specs: f.specs.map((_, i) => s(`content.feature.${f.id}.specs.${i}`)),
    })),
    faq: landingFaq(strings, C.faq.map((_, i) => [s(`content.faq.${i}.q`), s(`content.faq.${i}.a`)])),
    howItWorks: C.howItWorks.map((_, i) => ({ title: s(`content.how.${i}.title`), text: s(`content.how.${i}.text`) })),
    screenAlt: (id) => s(`content.screen.${id}`),
  };
  // Every @id a node points at is defined in this same graph, so no page depends on another page's graph.
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${SITE_URL}#website`, url: SITE_URL, name: 'Maglev', publisher: PERSON_REF },
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: loc.title,
        description: loc.description,
        inLanguage: meta.hreflang,
        isPartOf: { '@id': `${SITE_URL}#website` },
        about: { '@id': `${url}#app` },
        breadcrumb: { '@id': `${url}#breadcrumb` },
        primaryImageOfPage: { '@type': 'ImageObject', url: abs('assets/og.png'), width: 1200, height: 630 },
        datePublished: PUBLISHED,
        dateModified: HOME_UPDATED,
        author: PERSON_REF,
      },
      PERSON,
      {
        '@type': ['SoftwareApplication', 'MobileApplication'],
        '@id': `${url}#app`,
        name: 'Maglev',
        description: loc.description,
        url,
        applicationCategory: 'UtilitiesApplication',
        applicationSubCategory: 'Download manager',
        operatingSystem: 'Android 7.0 or later',
        softwareVersion: VERSION,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        isAccessibleForFree: true,
        license: LICENSE_URL,
        downloadUrl: RELEASES,
        installUrl: OBTAINIUM,
        inLanguage: meta.hreflang,
        author: PERSON_REF,
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Maglev', item: SITE_URL },
          { '@type': 'ListItem', position: 2, name: meta.label, item: url },
        ],
      },
    ],
  };
  return `${head({ title: loc.title, desc: loc.description, base: A, canonical: url, lang: meta.hreflang, dir: meta.dir, alternates: hreflangTags() })}
${ogTags({ title: loc.title, desc: loc.description, url, ogLocale: OG_LOCALE[meta.code] })}
${ldBlock(ld)}
${ldBlock(faqLd(content.faq))}
</head>
<body>
${header(A, home, { landing: true, compare: !!cmp, compareHref: cmpPath, lang: meta.code, strings })}
<script src="${A}assets/site.js" defer></script>
<script src="${A}assets/download.js" defer></script>
${landingMain({ strings, content, cmp, home, lang: meta.hreflang, compareHref: cmpPath })}
${footer(home, { landing: true, meta, compare: !!cmp, compareHref: cmpPath, strings })}
</body>
</html>
`;
}

// ---------------------------------------------------------------- small files

const sitemap = (cmp) => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${SITE_URL}</loc>
    <lastmod>${HOME_UPDATED}</lastmod>
  </url>${I18N.languages.map((l) => `
  <url>
    <loc>${abs(l.code)}</loc>
    <lastmod>${HOME_UPDATED}</lastmod>
  </url>`).join('')}
  <url>
    <loc>${SITE_URL}/docs</loc>
    <lastmod>${UPDATED}</lastmod>
  </url>${cmp ? `
  <url>
    <loc>${abs('compare')}</loc>
    <lastmod>${comparisonUpdated(cmp)}</lastmod>
  </url>` : ''}${cmp ? I18N.languages.filter((l) => compareLocale(l.code)).map((l) => `
  <url>
    <loc>${abs(`${l.code}/compare`)}</loc>
    <lastmod>${comparisonUpdated(cmp)}</lastmod>
  </url>`).join('') : ''}${cmp ? (cmp.alternatives || []).map((x) => `
  <url>
    <loc>${abs(x.slug)}</loc>
    <lastmod>${comparisonUpdated(cmp)}</lastmod>
  </url>`).join('') : ''}${englishGuides.map((x) => `
  <url>
    <loc>${abs(x.slug)}</loc>
    <lastmod>${x.updated || directoryUpdated}</lastmod>
  </url>`).join('')}${I18N.languages.filter((l) => pageLocale(l.code)).map((l) => G.guides.map((x) => `
  <url>
    <loc>${abs(`${l.code}/${x.slug}`)}</loc>
    <lastmod>${UPDATED}</lastmod>
  </url>`).join('')).join('')}${C.privacy ? `
  <url>
    <loc>${abs('privacy')}</loc>
    <lastmod>${C.privacy.updated}</lastmod>
  </url>` : ''}
  <url>
    <loc>${abs('sponsor')}</loc>
    <lastmod>${UPDATED}</lastmod>
  </url>
  <url>
    <loc>${abs('brand')}</loc>
    <lastmod>${UPDATED}</lastmod>
  </url>${I18N.languages.filter((l) => moreLocale(l.code)).map((l) => MORE_SLUGS.map((slug) => `
  <url>
    <loc>${abs(`${l.code}/${slug}`)}</loc>
    <lastmod>${slug === 'privacy' ? C.privacy.updated : slug.endsWith('-alternative') ? comparisonUpdated(cmp) : UPDATED}</lastmod>
  </url>`).join('')).join('')}
</urlset>
`;

/** A short index for assistants. The full text is in llms-full.txt. */
const llmsIndex = (cmp) => `# Maglev

> Maglev is a free, open source Android app for downloading almost any link: videos from YouTube, Instagram, X, Reddit, TikTok and 1,000+ yt-dlp sites, direct files, magnet links and torrents. No ads, no tracking, no account. Android 7.0 or later. Version ${VERSION}.

Made by ${MAKER.name} (${MAKER.url}, GitHub: ${MAKER.github}). License: GPL-3.0.

- [Full text for assistants](${abs('llms-full.txt')}): every feature, the comparison table and all FAQ answers.
- [Website](${SITE_URL}) · [User docs](${SITE_URL}/docs)${cmp ? ` · [Comparison](${abs('compare')})` : ''} · [Support Maglev](${abs('sponsor')})
- [Download the latest APK](${RELEASES}) · [Source code](${REPO}) · [Get updates with Obtainium](${OBTAINIUM})
- Pages: ${[...(cmp ? ['compare'] : []), ...G.guides.map((g) => g.slug), ...MORE_SLUGS].map((slug) => `[${slug}](${abs(slug)})`).join(', ')}.
- Languages: the home page, every page above and the user docs are translated. Put the language code after /maglev/ (for example ${abs('es/compare')}), or after /docs/ for the docs (${SITE_URL}/docs/es): ${I18N.languages.map((l) => `${l.label} (${abs(l.code)})`).join(', ')}.
- English guides: ${englishOnly.map(g => `[${g.h1}](${abs(g.slug)})`).join(', ')}.
`;

const llmsFull = (cmp) => `# Maglev

> Maglev is a free, open source Android app that downloads almost any link. Paste, share or select a link from YouTube, X (Twitter), Instagram, Reddit, Vimeo or TikTok, a web file, a magnet link or a .torrent file, and Maglev downloads it with a quality picker (including Audio only) for videos, multi-part HTTP acceleration, pause, resume and auto-retry. It also has a Browser tab with an ad blocker built on Brave's blocking engine and uBlock Origin's filter lists that saves HLS and DASH streams, search across 40+ torrent sources, optional debrid services (TorBox, AllDebrid, Real-Debrid and Offcloud, each needing its own paid plan; Maglev itself is free), RSS feeds, watches, subtitles from 22 sources including OpenSubtitles, and an optional assistant. No ads, no tracking, no account. Android 7 and later. Version ${VERSION}.

Made by ${MAKER.name} (${MAKER.url}, GitHub: ${MAKER.github}). License: GPL-3.0.

The home page, the YouTube, Reels, X and torrent guides, the comparison pages, the privacy, sponsor and brand pages and the user docs are also translated: ${I18N.languages.map((l) => `${l.label} (${abs(l.code)})`).join(', ')}.

## Video sites

- Maglev downloads YouTube videos and Shorts, Instagram Reels and videos, and X (Twitter) videos on Android.
- Share, paste or select a video page from YouTube, Instagram, X, TikTok and many more sites. Maglev reads the video with yt-dlp on the phone and shows up to 8 qualities, up to 4K, plus Audio only (best quality, original, Opus, M4A or MP3). You pick one, and it downloads with pause and resume into Download/Maglev.
- In Maglev's browser, long-press a video on YouTube, X or Instagram and choose Download this video.
- yt-dlp updates itself once a day on Wi-Fi with checksum verification and automatic rollback if a new build fails. In Settings > Video sites you can turn this off or allow mobile data.
- Videos that need an account (age-restricted, members-only, many Instagram posts): sign in to the site in Maglev's browser, or import a cookies.txt file, and Maglev uses it for that site only.
- Maglev never gets around DRM. Live streams and protected video can't be saved.
- Maglev is free, open source (GPL-3.0), has no ads, no tracking and no account, and needs Android 7 or later.
- Install from GitHub Releases, Obtainium or the Orion Store. Maglev is not on Google Play yet.
- Download only what you have the right to.
${G.guides.map((x) => `- [${x.h1}](${abs(x.slug)}): ${plain(x.answer)}`).join('\n')}

## More guides in English

${englishOnly.map(g => `### [${g.h1}](${abs(g.slug)})\n\n${g.slug === 'download-speed-benchmarks' ? `${g.description} [Measurements](${abs(g.slug)}#app-http)` : plain(g.answer)}${g.limits ? '\n\n' + g.limits.map(limit => `- ${plain(limit)}`).join('\n') : ''}`).join('\n\n')}

## Key facts

${C.features.map((x) => `- ${x.title}: ${plain(x.text)} ${x.specs.map(plain).join('. ')}.`).join('\n')}
- Maglev never gets around DRM. Protected video and live streams can't be saved.
- Release signing certificate SHA-256: ${FINGERPRINT}

## How it works

${C.howItWorks.map((h) => `- ${h.title}: ${plain(h.text)}`).join('\n')}

## Links

- [Website](${SITE_URL})
- [User docs and guides](${SITE_URL}/docs)${cmp ? `\n- [${cmp.page.title} (comparison with ${cmp.apps.filter((a) => a.id !== 'maglev').map((a) => a.name).join(', ')})](${abs('compare')})` : ''}
${G.guides.map((x) => `- [${x.h1}](${abs(x.slug)})`).join('\n')}
- [Support Maglev](${abs('sponsor')})
- [Download (latest release)](${RELEASES})
- [Source code](${REPO})
- [Report a bug](${ISSUES})
- [Get updates with Obtainium](${OBTAINIUM})
- [Brand: logo, icon and colours](${abs('brand')}), also as [brand.json](${abs('brand.json')}) (app icon: ${abs('assets/icon-512.png')})
- [License](${LICENSE_URL})
${cmp ? `
## Comparison (checked ${cmp.checkedOn})

Not listed means the feature could not be confirmed from the cited pages.

${cmp.rows.map((r) => `- ${r.label}: ${cmp.apps.map((a) => `${a.name} ${cellValue(r, a.id).text}`).join('; ')}`).join('\n')}
` : ''}${cmp && (cmp.alternatives || []).length ? `
## Switching from another app

${cmp.alternatives.map((x) => `- [${x.title}](${abs(x.slug)}): ${plain(x.answer)}`).join('\n')}
` : ''}
## FAQ

${homeFaq.map(([q, a]) => `### ${q}\n\n${plain(a)}`).join('\n\n')}
`;

// ---------------------------------------------------------------- write

const cmp = loadCompare();
if (!cmp) console.warn('compare.json not found: building without the comparison');
// Output from earlier versions of this build that no longer exists.
fs.rmSync(path.join(SITE, 'app-screens'), { recursive: true, force: true });

const files = {
  'index.html': index(cmp),
  '404.html': notFound(cmp),
  'sitemap.xml': sitemap(cmp),
  'brand.json': brandJson(),
  'llms.txt': llmsIndex(cmp),
  'llms-full.txt': llmsFull(cmp),
};
if (cmp) files['compare/index.html'] = comparePage(cmp);
if (cmp) for (const alt of cmp.alternatives || []) files[`${alt.slug}/index.html`] = alternativePage(cmp, alt);
for (const g of englishGuides) files[`${g.slug}/index.html`] = guidePage(g);
for (const loc of LANGS) files[`${loc.code}/index.html`] = finishLocale(localizedPage(loc, cmp), loc.code);
for (const loc of LANGS) {
  const pl = pageLocale(loc.code);
  if (pl) for (const g of G.guides) files[`${loc.code}/${g.slug}/index.html`] = finishLocale(localizedGuidePage(loc, pl, g, cmp), loc.code);
}
// A translated compare page exists only for languages with i18n/compare/<code>.json.
// A removed translation also removes its built page, so the English page shows again.
if (cmp) for (const loc of LANGS) {
  const strings = compareLocale(loc.code);
  if (strings) files[`${loc.code}/compare/index.html`] = finishLocale(comparePage(cmp, { meta: loc, strings, ui: localeStrings(loc.code) }), loc.code);
  else fs.rmSync(path.join(SITE, loc.code, 'compare'), { recursive: true, force: true });
}
files['brand/index.html'] = brandPage();
if (C.sponsor) files['sponsor/index.html'] = sponsorPage(C.sponsor);
if (C.privacy) files['privacy/index.html'] = privacyPage(C.privacy);
for (const loc of LANGS) {
  if (!moreLocale(loc.code)) continue;
  const put = (slug, html) => { files[`${loc.code}/${slug}/index.html`] = finishLocale(html, loc.code); };
  if (cmp) for (const alt of cmp.alternatives || []) put(alt.slug, alternativePage(cmp, alt, loc));
  put('brand', brandPage(loc));
  if (C.sponsor) put('sponsor', sponsorPage(C.sponsor, loc));
  if (C.privacy) put('privacy', privacyPage(C.privacy, loc));
}
if (!C.privacy) fs.rmSync(path.join(SITE, 'privacy'), { recursive: true, force: true });
if (!cmp) fs.rmSync(path.join(SITE, 'compare'), { recursive: true, force: true });
for (const [name, body] of Object.entries(files)) {
  fs.mkdirSync(path.dirname(path.join(SITE, name)), { recursive: true });
  fs.writeFileSync(path.join(SITE, name), body);
}
console.log(`built site/ for ${SITE_URL}: v${VERSION}, updated ${UPDATED}, ${homeFaq.length} FAQ items${cmp ? `, compare: ${cmp.apps.length} apps x ${cmp.rows.length} rows` : ''}`);
