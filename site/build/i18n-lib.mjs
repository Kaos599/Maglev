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

/** English strings for the intent guide pages (guides.json), keyed like pages/<code>.json. */
export function guideTemplate(G) {
  const out = {
    'guide.howToInstall': 'How to install',
    'guide.meta': 'Free, GPL-3.0, no ads, no tracking, no account. Android 7 and up. Version {{VERSION}}, updated {{DATE}}.',
    'guide.moreAbout': 'More about {{SHORT}} downloads',
    'guide.doesntWork': "What doesn't work",
    'guide.also': 'Maglev also downloads files, magnet links and torrents. See the [comparison with other Android download apps](compare).',
    'guide.faqTitle': 'Questions about {{SHORT}} downloads',
    'guide.respect': G.respect,
  };
  for (const g of G.guides) {
    const k = (s) => `guide.${g.slug}.${s}`;
    out[k('title')] = g.title;
    out[k('description')] = g.description;
    out[k('h1')] = g.h1;
    out[k('answer')] = g.answer;
    out[k('stepsTitle')] = g.stepsTitle;
    g.steps.forEach(([name, text], i) => {
      out[k(`steps.${i}.name`)] = name;
      out[k(`steps.${i}.text`)] = text;
    });
    out[k('extra.heading')] = g.extra.heading;
    g.extra.body.forEach((b, i) => { out[k(`extra.body.${i}`)] = b; });
    g.limits.forEach((x, i) => { out[k(`limits.${i}`)] = x; });
    g.faq.forEach(([q, a], i) => {
      out[k(`faq.${i}.q`)] = q;
      out[k(`faq.${i}.a`)] = a;
    });
  }
  return out;
}

/**
 * English strings for the pages in i18n/more/<code>.json: one page per app people switch from, privacy, sponsor, brand
 * and the download pop-up (assets/download.js, which holds its own English words).
 */
export function moreTemplate(C, cmp, dlStrings) {
  const out = {
    'alt.breadcrumb': 'Compare apps',
    'alt.caption': 'Maglev compared with {{APP}}',
    'alt.meta': "Checked {{DATE}} against {{APP}}'s own pages and store listing. Anything those pages don't list counts as No.",
    'alt.tableTitle': 'Side by side',
    'alt.tableIntro.home': "{{APP}}'s main area comes first, followed by where the two apps differ. The [full comparison](compare) has every row.",
    'alt.tableIntro.diff': 'Only the rows where the two apps differ. The [full comparison](compare) has every row.',
    'alt.moreAbout': 'More about {{APP}} and Maglev',
    'alt.faqTitle': 'Questions about switching',
    'alt.cta.title': 'Try Maglev',
    'alt.cta.text': 'Free, open source and without ads. Android 7 and up.',
    'alt.cta.compare': 'Compare all apps',
  };
  // The app descriptions in the sources list under each comparison table, and the cell text for an unknown version.
  for (const a of (cmp && cmp.apps) || []) if (a.summary) out[`apps.${a.id}`] = a.summary;
  out['apps.notListed'] = 'Not listed';
  const prose = (key, p) => {
    p.sections.forEach((s, i) => {
      out[`${key}.sections.${i}.heading`] = s.heading;
      s.body.forEach((b, j) => { out[`${key}.sections.${i}.body.${j}`] = b; });
    });
  };
  // The short answer on each page is compare.alt.answer.<app> in i18n/compare/, so it is not repeated here.
  for (const a of (cmp && cmp.alternatives) || []) {
    const k = `alt.${a.app}`;
    out[`${k}.title`] = a.title;
    out[`${k}.description`] = a.description;
    prose(k, a);
    a.faq.forEach((f, i) => {
      out[`${k}.faq.${i}.q`] = f.q;
      out[`${k}.faq.${i}.a`] = f.a;
    });
  }
  if (C.privacy) {
    const p = C.privacy;
    out['privacy.title'] = p.title;
    out['privacy.description'] = p.description;
    out['privacy.intro'] = p.intro;
    out['privacy.updated'] = 'Updated {{DATE}}';
    out['privacy.translated'] = 'This page is a translation. If it differs from the [English privacy policy](https://harshdayal.dev/maglev/privacy), the English one applies.';
    prose('privacy', p);
  }
  if (C.sponsor) {
    const p = C.sponsor;
    out['sponsor.title'] = p.title;
    out['sponsor.description'] = p.description;
    out['sponsor.intro'] = p.intro;
    out['sponsor.ways'] = 'Ways to support Maglev';
    out['sponsor.copy'] = 'Copy';
    for (const [card, words] of Object.entries(p.cards)) for (const [k, v] of Object.entries(words)) out[`sponsor.cards.${card}.${k}`] = v;
    out['sponsor.paysForTitle'] = p.paysForTitle;
    p.paysFor.forEach((b, i) => { out[`sponsor.paysFor.${i}`] = b; });
  }
  Object.assign(out, BRAND_WORDS);
  for (const [k, v] of Object.entries(dlStrings || {})) out[`dl.${k}`] = v;
  return out;
}

/** The brand page's words. Files, sizes and colour values stay in build-site.mjs. */
const BRAND_WORDS = {
  'brand.title': 'Maglev brand assets: logo, icon and colours',
  'brand.description': 'Download the official Maglev app icon, pixel train mark, wordmark SVG, and social preview image, along with the exact brand colour palette.',
  'brand.breadcrumb': 'Brand',
  'brand.intro': 'Maglev is a free, open source Android app that downloads almost any link: videos, files, magnets and torrents. Use these files when you write about it or link to it.',
  'brand.source': 'Source code on GitHub',
  'brand.releases': 'Releases',
  'brand.filesTitle': 'Logo files',
  'brand.download': 'Download {{FORMAT}}',
  'brand.size.px': '{{W}} by {{H}} px',
  'brand.size.any': 'scales to any size',
  'brand.files.icon.title': 'App icon',
  'brand.files.icon.alt': 'The Maglev app icon: a pixel maglev train with lime and cyan lines on a deep teal square',
  'brand.files.icon.note': 'The icon as it appears on the home screen.',
  'brand.files.mark.title': 'Mark',
  'brand.files.mark.alt': 'The Maglev mark, a pixel maglev train in lime with cyan speed lines',
  'brand.files.mark.note': 'The train on its own, without the tile.',
  'brand.files.wordmark.title': 'Wordmark',
  'brand.files.wordmark.alt': 'The word MAGLEV in light pixel letters',
  'brand.files.wordmark.note': 'The name in pixel letters. It is light grey, so use it on a dark background.',
  'brand.files.social.title': 'Social preview',
  'brand.files.social.alt': 'The Maglev pixel train logo next to the words: Download almost any link. One small app.',
  'brand.files.social.note': 'The picture shown when a Maglev link is shared.',
  'brand.coloursTitle': 'Colours',
  'brand.colours.0': 'App icon tile',
  'brand.colours.1': 'Train body',
  'brand.colours.2': 'Speed lines and rails',
  'brand.colours.3': 'App accent',
  'brand.colours.4': 'App background',
  'brand.machinesTitle': 'For machines',
  'brand.machines': 'The same names, sizes and absolute links are in [brand.json](brand.json).',
  'brand.usingTitle': 'Using the logo',
  'brand.using': "The Maglev code is open source under the [GPL-3.0 licence](https://github.com/Kaos599/Maglev/blob/main/LICENSE). That licence covers the code. The project does not give the logo a licence of its own. Please don't change the logo, and don't use it to suggest that Maglev backs something it doesn't.",
};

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
