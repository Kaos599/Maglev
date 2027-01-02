#!/usr/bin/env node
// Checks the built site (index.html, compare/index.html, privacy/index.html, sponsor/index.html, brand/index.html, 404.html). Exits 1 on any problem.
//   node site/build/verify.mjs                 static checks only (no browser)
//   node site/build/verify.mjs --shots <dir> [--prefix v4]   also renders index and 404 at 390x844 and 1440x900 with
//                                              Playwright, checks layout, and writes screenshots to <dir>
// Playwright is found the way store/render.js finds it (node_modules, then the npx cache, or
// PLAYWRIGHT_CORE). Nothing is added to package.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readJson, readLocale } from './i18n-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, '..');
const ROOT = path.resolve(SITE, '..');
const require = createRequire(import.meta.url);
const problems = [];
const pi = process.argv.indexOf('--prefix');
const PREFIX = pi > 0 ? process.argv[pi + 1] : 'site';
const fail = (m) => problems.push(m);

// ---------------------------------------------------------------- static checks

const decode = (s) =>
  s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const faqEntries = (html) =>
  [...html.matchAll(/<details>\s*<summary><span class="q">([\s\S]*?)<\/span>[\s\S]*?<div class="a">([\s\S]*?)<\/div>\s*<\/details>/g)]
    .map((m) => [norm(decode(m[1])), norm(decode(m[2]))]);

function checkFaq(name, html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const parsed = [];
  for (const b of blocks) {
    try { parsed.push(JSON.parse(b)); } catch (e) { fail(`${name}: JSON-LD does not parse: ${e.message}`); }
  }
  const faqLd = parsed.find((o) => o['@type'] === 'FAQPage');
  // The visible FAQ text equals the JSON-LD text, item by item.
  const visible = faqEntries(html);
  if (visible.length && !faqLd) fail(`${name}: FAQ without FAQPage JSON-LD`);
  if (faqLd) {
    if (visible.length !== faqLd.mainEntity.length) fail(`${name}: FAQ ${visible.length} visible, ${faqLd.mainEntity.length} in JSON-LD`);
    faqLd.mainEntity.forEach((q, i) => {
      if (!visible[i]) return;
      if (norm(q.name) !== visible[i][0]) fail(`${name}: FAQ question ${i + 1} differs: "${q.name}"`);
      if (norm(q.acceptedAnswer.text) !== visible[i][1]) fail(`${name}: FAQ answer ${i + 1} differs: "${q.name}"`);
    });
  }
  if (name === 'index.html') {
    for (const q of ["Which streams can't Maglev save?", 'Who makes Maglev?']) {
      if (visible.some(([question]) => question.replace(/’/g, "'") === q)) fail(`${name}: remove FAQ question "${q}"`);
    }
    const battery = visible.find(([q]) => q === 'How does Maglev save battery?')?.[1] || '';
    if (![/\bRust\b/, /battery is low/i, /charg(?:e|ing)/i].every(term => term.test(battery)))
      fail(`${name}: battery answer needs Rust and the low-battery and charging controls`);
  }
  return { blocks: blocks.length, faq: visible.length };
}

const BASE_PATH = '/maglev';
/** Maps a root-absolute site URL (/maglev, /maglev/compare, /maglev/assets/x) to a file in site/. */
function fileFor(urlPath) {
  const rest = decodeURIComponent(urlPath.split('#')[0].split('?')[0]).slice(BASE_PATH.length).replace(/^\//, '');
  let f = path.join(SITE, rest);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  return f;
}

/** True when a /maglev/docs/... link points at a docs page (docs-site/src/content/docs) or a static docs file (docs-site/public). */
function docsTarget(r) {
  const rel = decodeURIComponent(r.split('#')[0].split('?')[0]).slice(`${BASE_PATH}/docs`.length).replace(/^\/+|\/+$/g, '');
  const docs = path.join(ROOT, 'docs-site/src/content/docs');
  if (rel === '') return fs.existsSync(path.join(docs, 'index.md')) || fs.existsSync(path.join(docs, 'index.mdx'));
  return ['.md', '.mdx', '/index.md', '/index.mdx'].some((e) => fs.existsSync(path.join(docs, rel + e))) || fs.existsSync(path.join(ROOT, 'docs-site/public', rel));
}

/** Every internal href/src/srcset is root-absolute under /maglev and points at a real file. Nothing is relative. */
function checkLinks(name, html) {
  for (const [, attrs, inner] of html.matchAll(/<a\b([^>]*data-dl="(?:link|main)"[^>]*)>([\s\S]*?)<\/a>/g)) {
    const visible = norm(decode(inner));
    const spoken = norm(decode(attrs.match(/aria-label="([^"]*)"/)?.[1] ?? visible));
    if (visible && !spoken.toLowerCase().includes(visible.toLowerCase())) fail(`${name}: download name must contain ${visible}`);
  }
  const refs = [...html.matchAll(/\s(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  for (const m of html.matchAll(/\ssrcset="([^"]+)"/g)) refs.push(...m[1].split(',').map((c) => c.trim().split(/\s+/)[0]));
  for (const r of refs) {
    if (/^(https?:|mailto:|upi:|data:|#)/.test(r)) continue;
    if (r !== BASE_PATH && !r.startsWith(`${BASE_PATH}/`) && !r.startsWith(`${BASE_PATH}#`)) { fail(`${name}: not root-absolute under ${BASE_PATH}: ${r}`); continue; }
    if (/^\/maglev\/?(#|$)/.test(r) || r.startsWith(`${BASE_PATH}#`)) { if (!fs.existsSync(path.join(SITE, 'index.html'))) fail(`${name}: ${r}: no index.html`); continue; }
    // Docs pages are built from docs-site/ (after this check runs), so a link into them must match a docs page source or file.
    if (r === `${BASE_PATH}/docs` || r.startsWith(`${BASE_PATH}/docs/`)) { if (!docsTarget(r)) fail(`${name}: ${r} matches no docs page`); continue; }
    if (/\/$/.test(r.split('#')[0])) fail(`${name}: trailing slash in ${r}`);
    const target = fileFor(r);
    if (!fs.existsSync(target)) fail(`${name}: ${r} does not exist`);
    else if (!target.startsWith(SITE)) fail(`${name}: ${r} points outside site/`);
  }
  // In-page anchors exist.
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const m of html.matchAll(/\shref="#([^"]+)"/g)) if (!ids.has(m[1])) fail(`${name}: #${m[1]} has no target`);
  // Links to the home page's sections point at ids that exist there.
  const home = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
  for (const m of html.matchAll(/\shref="\/maglev#([^"]+)"/g)) if (!home.includes(`id="${m[1]}"`)) fail(`${name}: /maglev#${m[1]} has no target on the home page`);
  return refs.length;
}

/** Slugs of the one-page-per-app pages, from compare.json (their pages are <slug>/index.html). */
function altSlugs() {
  const file = path.join(HERE, 'compare.json');
  if (!fs.existsSync(file)) return [];
  return (JSON.parse(fs.readFileSync(file, 'utf8')).alternatives || []).map((a) => a.slug);
}

/** The pages translated in i18n/more/: one per app people switch from, privacy, sponsor and brand. */
const moreSlugs = () => [...altSlugs(), 'privacy', 'sponsor', 'brand'];

/** The video-site intent pages (guides.json). */
function guideList() {
  const file = path.join(HERE, 'guides.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).guides : [];
}

const discovery = [
  ...['discovery', 'social', 'social-more', 'social-sites'].flatMap(file => readJson(path.join(HERE, `${file}.json`)).guides),
  readJson(path.join(HERE, 'speed.json')),
];
const englishGuides = [...guideList(), ...discovery];

/** New English pages should stay reachable even before translations are available. */
function checkDiscovery() {
  const home = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
  const summaries = ['llms.txt', 'llms-full.txt'].map(f => fs.readFileSync(path.join(SITE, f), 'utf8'));
  for (const { slug } of discovery) {
    if (!home.includes(`href="/maglev/${slug}"`)) fail(`Missing homepage link to ${slug}`);
    if (!summaries.every(text => text.includes(`https://harshdayal.dev/maglev/${slug}`))) fail(`Missing assistant link to ${slug}`);
    const file = path.join(SITE, slug, 'index.html');
    if (!fs.existsSync(file)) { fail(`Missing page ${slug}`); continue; }
    const html = fs.readFileSync(file, 'utf8');
    if (!html.includes(`rel="canonical" href="https://harshdayal.dev/maglev/${slug}"`)) fail(`Wrong canonical for ${slug}`);
    if (/<link rel="alternate" hreflang=/.test(html)) fail(`Unexpected translations for ${slug}`);
    if (['download-speed-benchmarks', 'social-media-downloader-android', 'universal-downloader-android'].includes(slug) &&
        !html.match(/<section class="page-head"[^]*?<a class="btn" href="#guide-details">[^<]+<\/a>[^]*?<section class="prose-sec" id="guide-details"/))
      fail(`Missing jump to the decision table in ${slug}`);
    if (slug === 'download-speed-benchmarks') {
      const speed = readJson(path.join(HERE, 'speed.json'));
      const url = 'https://harshdayal.dev/maglev/' + slug;
      if (!speed.title.includes('Android download speed') || !speed.title.includes('1DM') ||
          !speed.description.includes('32 MiB') || !speed.description.includes('default settings'))
        fail('Describe the Android comparison and default settings in search results');
      for (const field of ['title','description']) {
        if (!html.includes(`property="og:${field}" content="${speed[field]}"`) ||
            !html.includes(`name="twitter:${field}" content="${speed[field]}"`))
          fail('The benchmark social previews should match the page ' + field);
      }
      if (!summaries[1].includes(speed.description) || !summaries[1].includes(url + '#app-http'))
        fail('Include the measured comparison and its anchor in llms-full.txt');
      if (html.includes('View results as a table') || (html.match(/<div class="explorer"[^>]*>\s*<div class="table-scroll"/g) || []).length !== 3)
        fail('Render the three source tables directly for browsers without JavaScript');
      const motion = html.match(/<button [^>]*id="speed-motion"[^]*?<\/button>/)?.[0] || '';
      if (!motion.includes('aria-label="Pause animation"') || !motion.includes('aria-controls="speed-scene"') ||
          (motion.match(/<svg /g) || []).length !== 2 || motion.replace(/<[^>]*>/g,'').trim())
        fail('Use one accessible, icon-only play/pause control');
      const panels = [
        ['app-http', '23% faster', '7% faster', '6.36', '5.95', '5.18', '5.03', '5.38', '6.18', '4 MiB/s', 'default settings',
          'href="/maglev/1dm-alternative">1DM+</a>', 'href="/maglev/adm-alternative">ADM</a>', 'href="/maglev/compare">All apps</a>'],
        ['auto-max', '128 MiB', '46% faster', '58.33', '49.94', '40.07', '15.81', '2 MiB/s', 'Android emulator', '32 parts'],
        ['phone-apps', '5 of 6', '29.67', '26.78', '20.17', '4 MiB/s', '32 parts', 'default settings'],
        ['phone-memory', '38% less peak memory', '13.05 MiB', '21.01 MiB', 'eight parts'],
        ['recovery', 'Linux', '16 MiB', '234 ms', '254.0 ms', '332.4 ms', '1,403.7 ms']
      ];
      const report = html.replace(/href="[^"]*"/g, '');
      if (/Prior Auto|Dev Auto|Maglev PR\b|Maglev v?\d+\.|softwareVersion|APK hash|first_arrival|app codes|HowTo|FAQPage|More guides|buffer budget|rotation|[0-9]+\.[0-9]+\.[0-9]+/i.test(report))
        fail('Keep build versions, internal controls and guide boilerplate out of the benchmark page');
      if (!html.includes('<summary>Test details and data</summary>')) fail('Keep the measurements in one disclosure');
      const highlights = html.split('<div class="bench-highlights">')[1]?.split('</div>')[0] || '';
      for (const [target, value] of [['app-http','23% faster'],['auto-max','46% faster'],['phone-apps','5 of 6']])
        if (!highlights.includes(`href="#${target}"><strong>${value}</strong>`)) fail('Check the highlight for ' + target);
      if (!/href="#app-http"[^]*?1DM[^]*?7% faster than ADM/.test(highlights))
        fail('Lead with the default comparison against 1DM and ADM');
      const actual = [...html.matchAll(/<section class="bench" id="([^"]+)">/g)].map(m => m[1]);
      if (actual.join() !== panels.map(p => p[0]).join()) fail('Show only the five selected benchmark panels');
      for (const [id,...expected] of panels) {
        const block = html.split('<section class="bench" id="'+id+'">')[1]?.split('</section>')[0] || '';
        for (const text of expected) if (!block.includes(text)) fail('Missing ' + id + ' result ' + text);
        if (!html.includes('href="#'+id+'"')) fail('Missing benchmark jump ' + id);
      }
      for (const [id, count] of [['app-http',3],['auto-max',4],['phone-apps',3]]) {
        const panel = html.split('id="'+id+'"')[1]?.split('</section>')[0] || '';
        const names = [...panel.matchAll(/<th scope="row">([^<]+)<\/th>/g)].map(m => m[1]);
        const expected = id === 'app-http' ? ['Maglev','ADM','1DM'] : id === 'auto-max' ? ['Maglev Max','Maglev Auto','FluxDown','MDM'] : ['Maglev','MDM','FluxDown'];
        if (names.join() !== expected.join() || !panel.includes('Time (s)')) fail('Wrong app or mode in ' + id);
        if ((panel.match(/data-benchmark-case/g) || []).length !== 1 ||
            (panel.match(/<th scope="row">/g) || []).length !== count ||
            (panel.match(/data-spread=/g) || []).length !== count*2)
          fail('Show the complete speed and elapsed comparison for ' + id);
      }
      for (const text of ['What makes Maglev so', 'blazingly fast?', 'Selected results', 'class="bench-highlights"',
          'speed-explorer.js', 'assets/speed.css', 'benchmark-train.webp', 'speed-scene.js', 'Pause animation'])
        if (!html.includes(text)) fail('Missing benchmark detail ' + text);
      if (/Motorola|Edge 60|Axel|Ghost Downloader|BitTorrent 8\.4\.6|As installed · first rotation|64 MiB · 48 MiB\/s shared|23 workloads|All seven metrics/i.test(html))
        fail('Unselected benchmark in the highlights, FAQ or metadata');
      const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
      if (new Set(ids).size !== ids.length) fail('Duplicate benchmark page IDs');
      for (const [,anchor] of html.matchAll(/href="#([^"]+)"/g))
        if (!ids.includes(anchor)) fail('Broken benchmark link ' + anchor);
      const graph = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
        .flatMap(m => JSON.parse(m[1])['@graph'] || []);
      const page = graph.find(n => n['@type'] === 'WebPage');
      const datasets = graph.filter(n => n['@type'] === 'Dataset');
      if (page?.mainEntity?.['@id'] !== url+'#data-apps-http' ||
          page.name !== speed.title || page.description !== speed.description ||
          page.dateModified !== speed.updated ||
          !fs.readFileSync(path.join(SITE,'sitemap.xml'),'utf8').includes(`<loc>${url}</loc>\n    <lastmod>${speed.updated}</lastmod>`) ||
          !datasets.every(d => page.hasPart?.some(ref => ref['@id'] === d['@id'])))
        fail('Link the benchmark page to the featured comparison and all source datasets');
      const files = ['auto-max','phone-apps','phone-parts','phone-confirm','apps-http','engine-android','engine-linux-arm64'];
      if (datasets.length !== files.length) fail('Dataset count should match the downloadable studies');
      for (const file of files) {
        const csv = '/maglev/assets/' + file + '.csv';
        const dataset = datasets.find(n => n.distribution?.contentUrl === 'https://harshdayal.dev'+csv);
        if (!html.includes('href="'+csv+'"') || !dataset?.name || !dataset.description ||
            !actual.includes(dataset.url.split('#').at(-1))) fail('Missing benchmark source ' + file);
      }
    }
  }
  const comparison = readJson(path.join(HERE, 'compare.json'));
  for (const row of comparison.rows) {
    if (row.id === 'batch-links' && row.values.maglev !== 'Yes') fail('Maglev can import a text file of links');
    for (const [id, value] of Object.entries(row.values)) {
      if (id !== 'maglev' && value === 'No' && !row.notes?.[id] && row.id !== 'no-iap')
        fail(`Comparison needs evidence for a negative claim about ${id} / ${row.id}`);
    }
  }
  for (const { code } of i18nList()) {
    const html = fs.readFileSync(path.join(SITE, code, 'compare/index.html'), 'utf8');
    const unlisted = readJson(path.join(HERE, 'i18n', 'more', `${code}.json`))['apps.notListed'];
    if (html.includes('>Not listed<') || !html.includes(`>${unlisted}<`)) fail(`${code}: unknown comparison values need a local label`);
  }
  const cmp = fs.readFileSync(path.join(SITE, 'compare/index.html'), 'utf8');
  const subtitleRow = cmp.match(/<tr><th scope="row"><span class="rl">Finds subtitles[^\n]+/i)?.[0];
  if (!subtitleRow?.includes('>Not listed<') || !summaries[1].split('\n').some(line => line.startsWith('- Finds subtitles for saved videos:') && line.includes('1DM+ Not listed')))
    fail('An undocumented subtitle feature must stay unlisted in the comparison and assistant summary');
}

/** The language menu and localized landing pages (i18n.json). */
function i18nList() {
  const file = path.join(HERE, 'i18n.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).languages : [];
}

const galleryOrder = ['any-link', 'quality', 'search', 'browser', 'ad-blocker', 'boost', 'share-download',
  'stream-sheet', 'photos', 'subtitles', 'feeds', 'assistant', 'customize', 'stats'];
const featuredFaq = ['links', 'speed', 'torrent'];
const landingFaqCount = readJson(path.join(HERE, 'content.json')).faq.length + featuredFaq.length;

function checkLanding(name, html, locale) {
  const source = readLocale(locale);
  const strings = source.strings || source;
  const install = html.match(/<section id="install"[^>]*>([\s\S]*?)<\/section>/)?.[1] || '';
  const cli = install.match(/<a [^>]*href="https:\/\/github\.com\/Kaos599\/mgl-engine#install-maglev"[^>]*>[\s\S]*?<\/a>/)?.[0];
  if (!cli || cli.includes('data-dl') || !cli.includes('BETA') ||
      !['title', 'platforms', 'action'].every(key => decode(cli).includes(strings['home.cli.' + key])))
    fail(name + ': Install needs a localized CLI beta link separate from the Android download');
  if (!/<span class="download-total" title="[^"]+"><svg [^>]*aria-hidden="true"/.test(html))
    fail(`${name}: missing decorative download icon beside the milestone`);
  const press = html.match(/<div class="press">([\s\S]*?)<\/div>/)?.[1] || '';
  const badges = [...press.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  if (badges.length !== 2) fail(`${name}: expected two press links`);
  for (const [link, publisher, caption] of [
    ['https://www.youtube.com/watch?v=fGkEOOmwYto&t=607s', 'HowToMen', 'home.hero.topApps'],
    ['https://www.androidpolice.com/maglev-downloader-open-source/', 'Android Police', 'home.hero.featured'],
  ]) {
    const badge = badges.find(([, href]) => decode(href) === link)?.[2];
    if (!badge?.includes(publisher) || !badge.includes(strings[caption]) ||
        !badge.includes('<time datetime="2026-12">'))
      fail(`${name}: missing dated, localized ${publisher} coverage`);
  }
  const faq = html.match(/<section id="faq"[^>]*>([\s\S]*?)<\/section>/)?.[1] || '';
  const more = decode(faq.match(/<details class="faq-more">\s*<summary><span class="q">([^<]+)<\/span>/)?.[1] || '');
  if (!more || more === strings['home.faq.title'] || more !== strings['home.faq.more'])
    fail(`${name}: the additional questions need a distinct localized control`);
  const entries = faqEntries(faq);
  const featured = faqEntries(faq.split('<details class="faq-more">')[0]);
  if (entries.length !== landingFaqCount)
    fail(`${name}: expected ${landingFaqCount} FAQ questions, found ${entries.length}`);
  if (featured.length !== 6) fail(`${name}: expected six FAQ questions before the additional questions`);
  for (const [index, topic] of featuredFaq.entries()) {
    const position = index + 4;
    const question = strings[`home.faq.${topic}.q`];
    const answer = strings[`home.faq.${topic}.a`];
    if (!question || !answer ||
        featured[position - 1]?.[0] !== norm(decode(question)) ||
        featured[position - 1]?.[1] !== norm(decode(answer)) ||
        entries.filter(([q]) => q === norm(decode(question))).length !== 1)
      fail(`${name}: expected the localized ${topic} question and answer once, at FAQ position ${position}`);
  }
  if (!/\bRust\b/.test(entries[38]?.[1] || '')) fail(`${name}: FAQ answer 39 must mention Rust`);
  checkLandingGuides(name, html, locale, strings);
  const gallery = html.match(/<template id="home-gallery"([^>]*)>([\s\S]*?)<\/template>/);
  if (!gallery) return fail(`${name}: missing gallery template`);
  const attr = (tag, key) => decode(tag.match(new RegExp(` ${key}="([^"]*)"`))?.[1] || '');
  for (const key of ['label', 'previous', 'next']) {
    if (attr(gallery[1], 'data-' + key) !== strings[`home.gallery.${key}`])
      fail(`${name}: missing localized gallery ${key}`);
  }
  const links = [...gallery[2].matchAll(/<a ([^>]+)>([\s\S]*?)<\/a>/g)];
  if (links.length !== galleryOrder.length) fail(`${name}: gallery does not have fourteen screenshots`);
  for (const [position, [, attrs, picture]] of links.entries()) {
    const i = Number(attr(' ' + attrs, 'data-position')) - 1;
    const key = `home.gallery.${i}`;
    const alt = attr(picture.match(/<img [^>]+>/)?.[0] || '', 'alt');
    const expectedAlt = strings[`${key}.alt`] || strings[`content.screen.${galleryOrder[i]}`];
    if (i !== position ||
        !attr(' ' + attrs, 'href').endsWith(`/${galleryOrder[i]}-1080.webp`) ||
        attr(' ' + attrs, 'data-caption') !== strings[`${key}.title`] ||
        attr(' ' + attrs, 'data-note') !== strings[`${key}.text`] ||
        !alt || (expectedAlt && alt !== expectedAlt) ||
        attr(' ' + attrs, 'aria-label') !== `${strings['home.gallery.open']}. ${alt}`)
      fail(`${name}: incorrect gallery screenshot or copy at position ${i + 1}`);
  }
}

function checkLandingGuides(name, html, locale, strings) {
  const group = html.match(/<div class="feature-guides">([\s\S]*?)<\/div>/)?.[1] || '';
  const heading = group.match(/<h3>([\s\S]*?)<\/h3>/)?.[1] || '';
  if (!heading || norm(decode(heading)) !== strings['home.features.guides'])
    fail(`${name}: expected the localized guide section heading`);
  const links = [...group.matchAll(/<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
  const guides = locale === 'en' ? englishGuides : guideList();
  if (links.length !== guides.length) fail(`${name}: expected ${guides.length} guide links, found ${links.length}`);
  const prefix = locale === 'en' ? BASE_PATH : `${BASE_PATH}/${locale}`;
  const pages = locale === 'en' ? null : readJson(path.join(HERE, 'i18n', 'pages', `${locale}.json`)).strings;
  for (const guide of guides) {
    const destination = `${prefix}/${guide.slug}`;
    const title = pages ? pages[`guide.${guide.slug}.h1`] : guide.h1;
    const matches = links.filter(([, href]) => href === destination);
    if (!title || matches.length !== 1 || norm(decode(matches[0][2])) !== norm(title))
      fail(`${name}: expected one guide link to ${destination} with its localized title`);
  }
}

/** A localized page: right lang/dir, its own slashless canonical, and the full reciprocal hreflang set. */
function checkLocale(l) {
  const name = `${l.code}/index.html`;
  const html = fs.readFileSync(path.join(SITE, name), 'utf8');
  const lang = (html.match(/<html lang="([^"]+)"/) || [])[1];
  if (lang !== l.hreflang) fail(`${name}: html lang ${lang} does not match hreflang ${l.hreflang}`);
  const rtl = /<html[^>]*\bdir="rtl"/.test(html);
  if ((l.dir === 'rtl') !== rtl) fail(`${name}: dir should ${l.dir === 'rtl' ? '' : 'not '}be rtl`);
  const canon = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
  if (canon !== `https://harshdayal.dev/maglev/${l.code}`) fail(`${name}: canonical is ${canon}`);
  checkAlternates(l, name, html, canon);
  checkLanding(name, html, l.code);
  const pagesFile = path.join(HERE, 'i18n', 'pages', `${l.code}.json`);
  if (!fs.existsSync(pagesFile)) return fail(`${name}: no i18n/pages/${l.code}.json`);
  const pl = JSON.parse(fs.readFileSync(pagesFile, 'utf8')).strings;
  // The pages of i18n/more/ and the compare page: same address rules, and the breadcrumb in the markup.
  for (const slug of ['compare', ...moreSlugs()]) {
    const pageName = `${l.code}/${slug}/index.html`;
    if (!fs.existsSync(path.join(SITE, pageName))) { fail(`${pageName} missing`); continue; }
    const ph = fs.readFileSync(path.join(SITE, pageName), 'utf8');
    const pcanon = `https://harshdayal.dev/maglev/${l.code}/${slug}`;
    if ((ph.match(/<link rel="canonical" href="([^"]+)"/) || [])[1] !== pcanon) fail(`${pageName}: canonical is not ${pcanon}`);
    if ((ph.match(/<html lang="([^"]+)"/) || [])[1] !== l.hreflang) fail(`${pageName}: html lang does not match ${l.hreflang}`);
    if ((l.dir === 'rtl') !== /<html[^>]*\bdir="rtl"/.test(ph)) fail(`${pageName}: wrong dir`);
    checkAlternates(l, pageName, ph, pcanon, slug);
    if (!ph.includes('"BreadcrumbList"')) fail(`${pageName}: no BreadcrumbList JSON-LD`);
    if (!ph.includes(`"inLanguage": "${l.hreflang}"`)) fail(`${pageName}: JSON-LD inLanguage is not ${l.hreflang}`);
    if (!ph.includes('id="dl-strings"')) fail(`${pageName}: the download pop-up has no ${l.code} words`);
  }
  for (const g of guideList()) {
    const guideName = `${l.code}/${g.slug}/index.html`;
    if (!fs.existsSync(path.join(SITE, guideName))) { fail(`${guideName} missing`); continue; }
    const gh = fs.readFileSync(path.join(SITE, guideName), 'utf8');
    const gcanon = `https://harshdayal.dev/maglev/${l.code}/${g.slug}`;
    if ((gh.match(/<link rel="canonical" href="([^"]+)"/) || [])[1] !== gcanon) fail(`${guideName}: canonical is not ${gcanon}`);
    if ((gh.match(/<html lang="([^"]+)"/) || [])[1] !== l.hreflang) fail(`${guideName}: html lang does not match ${l.hreflang}`);
    if ((l.dir === 'rtl') !== /<html[^>]*\bdir="rtl"/.test(gh)) fail(`${guideName}: wrong dir`);
    checkAlternates(l, guideName, gh, gcanon, g.slug);
    if (!pl[`guide.${g.slug}.h1`]) fail(`${l.code}.json: no guide.${g.slug}.h1`);
    // The HowTo markup describes the steps that are actually on the page.
    const blocks = [...gh.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => {
      try { return JSON.parse(m[1]); } catch { return {}; }
    });
    const howTo = blocks.find((o) => o['@type'] === 'HowTo');
    const visibleSteps = (gh.match(/<li class="card">/g) || []).length;
    if (!howTo) fail(`${guideName}: no HowTo JSON-LD`);
    else if (howTo.step.length !== visibleSteps) fail(`${guideName}: ${howTo.step.length} HowTo steps, ${visibleSteps} on the page`);
  }
}

/** Every language links to every other one, and x-default points at the English page. */
function checkAlternates(l, name, html, canon, slug = '') {
  const alts = new Map([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]));
  const en = `https://harshdayal.dev/maglev${slug ? `/${slug}` : ''}`;
  if (alts.get('en') !== en) fail(`${name}: no hreflang="en" for ${en}`);
  if (alts.get('x-default') !== en) fail(`${name}: no x-default for ${en}`);
  for (const other of i18nList()) {
    const want = `https://harshdayal.dev/maglev/${other.code}${slug ? `/${slug}` : ''}`;
    if (alts.get(other.hreflang) !== want) fail(`${name}: no hreflang="${other.hreflang}" for ${want}`);
  }
  if (alts.get(l.hreflang) !== canon) fail(`${name}: its own hreflang does not point at its canonical`);
}

/** Check the shared metadata and the distinct page structures for guides and benchmarks. */
function checkGuide(g) {
  const name = `${g.slug}/index.html`;
  const html = fs.readFileSync(path.join(SITE, name), 'utf8');
  const title = decode((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
  const desc = decode((html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '');
  if (title.length > 60) fail(`${name}: title is ${title.length} characters (max 60)`);
  if (desc.length > 155) fail(`${name}: description is ${desc.length} characters (max 155)`);
  const types = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => { try { return JSON.parse(m[1]); } catch { return {}; } });
  if (g.slug === 'download-speed-benchmarks') {
    if (!html.includes('<p class="bench-scope">'+g.answer+'</p>')) fail('Missing the benchmark introduction');
  } else {
    const lede = decode((html.match(/<p class="lede">([\s\S]*?)<\/p>/) || [])[1] || '');
    const words = lede.trim().split(/\s+/).length;
    if (words < 40 || words > 60) fail(`${name}: direct answer is ${words} words (want 40 to 60)`);
    const howTo = types.find((o) => o['@type'] === 'HowTo');
    if (!howTo || howTo.step.length < 3 || howTo.step.length > 5) fail(`${name}: HowTo with 3 to 5 steps missing`);
    const faq = types.find((o) => o['@type'] === 'FAQPage');
    if (!faq || faq.mainEntity.length < 4 || faq.mainEntity.length > 6) fail(`${name}: FAQPage needs 4 to 6 questions`);
    for (const other of englishGuides) if (other.slug !== g.slug && !html.includes(`href="/maglev/${other.slug}"`)) fail(`${name}: no link to ${other.slug}`);
  }
  if (!types.some((o) => (o['@graph'] || []).some((n) => [].concat(n['@type']).includes('SoftwareApplication')))) fail(`${name}: no SoftwareApplication JSON-LD`);
  if (/\balways\b|\b100%|\bbest\b|\b#1\b/i.test(decode(html.replace(/<script[\s\S]*?<\/script>/g, '')))) fail(`${name}: absolute or superlative claim`);
  if (!html.includes('href="/maglev/compare"')) fail(`${name}: no link to the compare page`);
}

/** brand.json: every URL it names is an absolute /maglev URL for a file that exists. */
function checkBrand() {
  const file = path.join(SITE, 'brand.json');
  if (!fs.existsSync(file)) return fail('brand.json missing');
  const urls = [];
  const walk = (o) => { for (const v of Object.values(o)) { if (typeof v === 'string' && /^https:\/\/harshdayal\.dev\/maglev\//.test(v)) urls.push(v); else if (v && typeof v === 'object') walk(v); } };
  try { walk(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { return fail(`brand.json does not parse: ${e.message}`); }
  for (const u of urls) if (!fs.existsSync(fileFor(new URL(u).pathname))) fail(`brand.json: ${u} does not exist`);
  if (urls.length < 5) fail(`brand.json names only ${urls.length} URLs`);
}

/**
 * The support page: the links and the ID come from constants/aboutCopy.ts, each QR code carries the SHA-256 of what it
 * encodes (qr-upi.svg: the UPI link, qr-kofi.svg: the Ko-fi address) so a changed link without a new code fails here,
 * the copy button and the pay link are there, and the visible words name no country.
 */
function checkSponsor() {
  const name = 'sponsor/index.html';
  const html = fs.readFileSync(path.join(SITE, name), 'utf8');
  const about = fs.readFileSync(path.join(ROOT, 'constants/aboutCopy.ts'), 'utf8');
  const get = (n) => (about.match(new RegExp(`export const ${n} = '([^']+)'`)) || [])[1];
  const [sponsors, kofi, upiId] = ['SPONSORS_URL', 'KOFI_URL', 'UPI_ID'].map(get);
  if (!sponsors || !kofi || !upiId) return fail('constants/aboutCopy.ts: SPONSORS_URL, KOFI_URL or UPI_ID missing');
  const upiUrl = `upi://pay?pa=${upiId}&pn=Maglev&tn=Maglev%20tip&cu=INR`;
  for (const [url, label] of [[sponsors, 'GitHub Sponsors'], [kofi, 'Ko-fi'], [upiUrl, 'UPI pay link']]) {
    if (!html.includes(`href="${url.replace(/&/g, '&amp;')}"`)) fail(`${name}: no link for ${label}`);
  }
  if (!html.includes('id="upi-id"') || !html.includes('data-copy="upi-id"')) fail(`${name}: UPI ID or its copy button missing`);
  for (const [file, data] of [['qr-upi.svg', upiUrl], ['qr-kofi.svg', kofi]]) {
    const f = path.join(SITE, 'assets', file);
    if (!fs.existsSync(f)) { fail(`${file} missing`); continue; }
    const svg = fs.readFileSync(f, 'utf8');
    const want = crypto.createHash('sha256').update(data).digest('hex');
    if ((svg.match(/data-source-sha256="(\w+)"/) || [])[1] !== want) fail(`${file} does not encode what constants/aboutCopy.ts says now: regenerate it (site/build/README.md)`);
    if (!/role="img"/.test(svg) || !/aria-label="[^"]+"/.test(svg)) fail(`${file}: role or aria-label missing`);
    if (!html.includes(`assets/${file}`)) fail(`${name}: ${file} is not on the page`);
  }
  // No country anywhere in what a visitor reads or hears (attributes such as the pay link's currency code don't count).
  const body = html.replace(/<script[\s\S]*?<\/script>/g, ' ');
  const spoken = decode(body.replace(/<[^>]*\s(?:alt|aria-label|title)="([^"]*)"[^>]*>/g, ' $1 ').replace(/<(?!\/?\s)[^>]*>/g, ' '));
  const country = spoken.match(/\b(India|Indian|INR|rupees?|Bharat)\b|₹/i);
  if (country) fail(`${name}: names a country or currency: ${country[0]}`);
}

/**
 * site.js answers a Copy button in English on every page, so it marks those words as English, and afterwards puts the
 * page's own (translated) label back. Run against a stand-in page with one Copy button labelled in Japanese.
 */
function checkCopyButton() {
  const made = [];
  const timers = [];
  let click;
  const label = { textContent: 'コピー', removeAttribute: (n) => delete label[n] };
  const btn = { dataset: { copy: 'x' }, hidden: true, querySelector: () => label, addEventListener: (_, f) => { click = f; }, parentNode: { appendChild: (e) => made.push(e) } };
  const document = { querySelectorAll: (s) => (s === '[data-copy]' ? [btn] : []), querySelector: () => null, getElementById: (id) => (id === 'x' ? { textContent: 'id' } : null), createElement: () => ({ setAttribute() {}, textContent: '', lang: '' }), addEventListener() {} };
  const now = { then: (ok) => ok() };
  vm.runInNewContext(fs.readFileSync(path.join(SITE, 'assets/site.js'), 'utf8'), { document, navigator: { userAgent: '', clipboard: { writeText: () => now } }, window: { addEventListener() {} }, location: { hash: '' }, setTimeout: (f) => timers.push(f) });
  click();
  if (label.lang !== 'en' || made[0]?.lang !== 'en') fail('site.js: the English words after Copy are not marked lang="en"');
  timers.forEach((f) => f());
  if (label.textContent !== 'コピー' || 'lang' in label) fail(`site.js: after Copy the button reads "${label.textContent}" instead of the page's own label`);
}

function staticChecks() {
  const css = fs.readFileSync(path.join(SITE, 'assets/site.css'), 'utf8');
  if (!/\.menu nav \{[^}]*border: 1px solid var\(--hairline-ui\)/.test(css)) fail('Mobile menu needs the control border');
  const durations = [...css.matchAll(/animation: current-trail ([.\d]+)s linear (\d+)/g)];
  const overrides = [...css.matchAll(/strong::after\s*\{[^}]*animation-duration: ([.\d]+)s/g)];
  for (const [, duration, count] of durations) {
    if (Math.max(+duration, ...overrides.map((match) => +match[1])) * +count > 5) fail('Hero motion exceeds five seconds');
  }
  checkDiscovery();
  checkCopyButton();
  checkLanding('index.html', fs.readFileSync(path.join(SITE, 'index.html'), 'utf8'), 'en');
  const pages = ['index.html', 'compare/index.html', 'privacy/index.html', 'sponsor/index.html', 'brand/index.html', ...altSlugs().map((s) => `${s}/index.html`), ...englishGuides.map((g) => `${g.slug}/index.html`), ...i18nList().map((l) => `${l.code}/index.html`), ...i18nList().flatMap((l) => ['compare', ...guideList().map((g) => g.slug), ...moreSlugs()].map((slug) => `${l.code}/${slug}/index.html`))].filter((p) => fs.existsSync(path.join(SITE, p)));
  if (!pages.includes('compare/index.html')) fail('compare/index.html missing (is site/build/compare.json there?)');
  if (!pages.includes('privacy/index.html')) fail('privacy/index.html missing (content.json needs a privacy section)');
  if (!pages.includes('sponsor/index.html')) fail('sponsor/index.html missing (content.json needs a sponsor section)');
  else checkSponsor();
  for (const name of pages) {
    const html = fs.readFileSync(path.join(SITE, name), 'utf8');
    const f = checkFaq(name, html);
    const n = checkLinks(name, html);
    const canon = (html.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
    if (!canon || canon.endsWith('/')) fail(`${name}: canonical missing or ends with a slash: ${canon}`);
    // The header's two panels share a name, so the browser closes one when the other opens, keyboard included.
    const panels = [...html.matchAll(/<details class="(?:menu|lang-menu)"[^>]*>/g)].map((m) => (m[0].match(/ name="([^"]+)"/) || [])[1]);
    if (panels.length === 2 && (!panels[0] || panels[0] !== panels[1])) fail(`${name}: opening one header panel must close the other (same name on both)`);
    console.log(`static: ${name}: ${f.blocks} JSON-LD blocks, ${f.faq} FAQ items, ${n} links and sources`);
  }
  for (const g of englishGuides) { if (pages.includes(`${g.slug}/index.html`)) checkGuide(g); else fail(`${g.slug}/index.html missing`); }
  for (const l of i18nList()) { if (pages.includes(`${l.code}/index.html`)) checkLocale(l); else fail(`${l.code}/index.html missing`); }
  checkLinks('404.html', fs.readFileSync(path.join(SITE, '404.html'), 'utf8'));
  // One h1 each, and every <img> has alt, width and height.
  for (const name of [...pages, '404.html']) {
    const html = fs.readFileSync(path.join(SITE, name), 'utf8');
    const h1 = (html.match(/<h1[\s>]/g) || []).length;
    if (h1 !== 1) fail(`${name}: ${h1} h1`);
    for (const img of html.match(/<img\b[^>]*>/g) || []) {
      for (const a of ['alt=', 'width=', 'height=']) if (!img.includes(a)) fail(`${name}: <img> without ${a} ${img.slice(0, 80)}`);
    }
  }
  // The sitemap lists every indexable page.
  const sm = fs.readFileSync(path.join(SITE, 'sitemap.xml'), 'utf8');
  if (pages.includes('compare/index.html') && !sm.includes('/maglev/compare</loc>')) fail('sitemap.xml lacks /maglev/compare');
  if (pages.includes('privacy/index.html') && !sm.includes('/maglev/privacy</loc>')) fail('sitemap.xml lacks /maglev/privacy');
  if (pages.includes('sponsor/index.html') && !sm.includes('/maglev/sponsor</loc>')) fail('sitemap.xml lacks /maglev/sponsor');
  if (!sm.includes('/maglev/brand</loc>')) fail('sitemap.xml lacks /maglev/brand');
  if (!sm.includes('/maglev/docs</loc>')) fail('sitemap.xml lacks /maglev/docs');
  if (!fs.readFileSync(path.join(SITE, 'llms.txt'), 'utf8').includes('/maglev/sponsor')) fail('llms.txt lacks /maglev/sponsor');
  if (fs.existsSync(path.join(SITE, 'robots.txt'))) fail('site/robots.txt exists: robots.txt is only read at the domain root, so none is built here');
  checkBrand();
  for (const s of altSlugs()) if (pages.includes(`${s}/index.html`) && !sm.includes(`/maglev/${s}</loc>`)) fail(`sitemap.xml lacks /maglev/${s}`);
  for (const g of englishGuides) if (!sm.includes(`/maglev/${g.slug}</loc>`)) fail(`sitemap.xml lacks /maglev/${g.slug}`);
  for (const l of i18nList()) if (!sm.includes(`/maglev/${l.code}</loc>`)) fail(`sitemap.xml lacks /maglev/${l.code}`);
  for (const l of i18nList()) for (const slug of ['compare', ...guideList().map((g) => g.slug), ...moreSlugs()]) if (!sm.includes(`/maglev/${l.code}/${slug}</loc>`)) fail(`sitemap.xml lacks /maglev/${l.code}/${slug}`);
  if (/<loc>[^<]*\/<\/loc>/.test(sm)) fail('sitemap.xml has a URL with a trailing slash');
}

// ---------------------------------------------------------------- browser checks

function loadPlaywright() {
  if (process.env.PLAYWRIGHT_CORE) return require(process.env.PLAYWRIGHT_CORE);
  for (const name of ['playwright-core', 'playwright']) {
    try { return require(require.resolve(name, { paths: [ROOT] })); } catch { /* next */ }
  }
  const base = path.join(os.homedir(), '.npm', '_npx');
  if (fs.existsSync(base)) {
    for (const d of fs.readdirSync(base)) {
      const dir = path.join(base, d, 'node_modules', 'playwright-core');
      try { if (require(path.join(dir, 'package.json')).version === '1.58.2') return require(dir); } catch { /* next */ }
    }
  }
  throw new Error('playwright-core not found. Run `npx --yes playwright-core@1.58.2 --version` once, or set PLAYWRIGHT_CORE.');
}

const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.xml': 'application/xml', '.json': 'application/json', '.txt': 'text/plain', '.ico': 'image/x-icon' };

/** Serves site/ under /maglev, slashless like the real host (/maglev, /maglev/compare). Unknown paths get 404.html with status 404. */
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = req.url.split('?')[0];
      const f = u === BASE_PATH || u.startsWith(`${BASE_PATH}/`) ? fileFor(u) : null;
      if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) {
        res.writeHead(404, { 'content-type': 'text/html' });
        return res.end(fs.readFileSync(path.join(SITE, '404.html')));
      }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      res.end(fs.readFileSync(f));
    });
    srv.listen(0, () => resolve(srv));
  });
}

async function browserChecks(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}${BASE_PATH}`;

  const targets = [['index', base], ['compare', `${base}/compare`], ['privacy', `${base}/privacy`], ['sponsor', `${base}/sponsor`], ['brand', `${base}/brand`], ...altSlugs().map((s) => [s, `${base}/${s}`]), ...englishGuides.map((g) => [g.slug, `${base}/${g.slug}`]), ...i18nList().map((l) => [`lang-${l.code}`, `${base}/${l.code}`]), ['404', `${base}/no/such/page`]];
  // Browse as one visitor per viewport. The download dialog caches the release
  // list per tab. A fresh tab per URL can exhaust GitHub's anonymous quota.
  for (const vp of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const ctx = await browser.newContext({ viewport: vp });
    const p = await ctx.newPage();
    let releaseReads = 0;
    const errs = [];
    p.on('pageerror', (e) => errs.push(`pageerror ${e}`));
    p.on('response', (r) => {
      if (r.url().startsWith('https://api.github.com/repos/Kaos599/Maglev/releases?')) releaseReads++;
      if (r.status() >= 400 && !r.url().includes('/no/such/')) errs.push(`${r.status()} ${r.url()}`);
    });
    for (const [name, url] of targets) {
      const tag = `${name}-${vp.width}`;
      await p.goto(url, { waitUntil: 'networkidle' });
      if (name === 'index') {
        await checkGuideLinks(p, tag);
        await p.emulateMedia({ reducedMotion: 'no-preference' });
        await checkHeadlineCurrent(p, tag, true);
        await p.emulateMedia({ reducedMotion: 'reduce' });
        await checkHeadlineCurrent(p, tag, false);
        await p.emulateMedia({ reducedMotion: 'no-preference' });
      }
      // Load lazy images so the full-page shot shows them, then check none is broken.
      await p.evaluate(async () => {
        document.querySelectorAll('img[loading=lazy]').forEach((i) => (i.loading = 'eager'));
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => (i.complete ? null : i.decode().catch(() => null))));
      });
      const broken = await p.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.currentSrc || i.src));
      if (broken.length) fail(`${name}-${vp.width}: broken images ${broken.join(', ')}`);
      await p.waitForTimeout(200);
      const info = await p.evaluate(() => ({
        docW: document.documentElement.scrollWidth,
        winW: window.innerWidth,
        fonts: [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family),
        // .btn.dl is 40px to the eye; its ::before stretches the hit area to 44px.
        small: [...document.querySelectorAll('a.btn:not(.dl), button:not([hidden]), summary, nav a, .foot-links a, .crumbs a')]
          .filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height < 44; })
          .map((e) => `${e.textContent.trim().slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}px`),
      }));
      if (info.docW > info.winW) fail(`${tag}: page scrolls sideways (${info.docW} > ${info.winW})`);
      if (info.fonts.length) fail(`${tag}: fonts failed: ${info.fonts}`);
      if (info.small.length) fail(`${tag}: touch targets under 44px: ${info.small.join(', ')}`);
      await p.screenshot({ path: path.join(outDir, `${PREFIX}-${tag}.png`), fullPage: true });
      await p.screenshot({ path: path.join(outDir, `${PREFIX}-${tag}-top.png`) });
      if (errs.length) fail(`${tag}: ${errs.splice(0).join(' | ')}`);
      console.log(`browser: ${tag} checked`);
    }
    console.log(`browser: ${vp.width}px made ${releaseReads} release API requests`);
    if (releaseReads > 1) fail(`${vp.width}px: expected the release list to be reused in this tab`);
    await ctx.close();
  }
  srv.close();
  await browser.close();
}

async function checkGuideLinks(page, tag) {
  const group = page.locator('#features > .wrap > details.topic');
  const expand = await group.count() && !await group.evaluate(el => el.open);
  if (expand) await group.evaluate(el => el.querySelector('summary').click());
  const links = await page.locator('.feature-guides a').evaluateAll(anchors => anchors.map(link => {
    const { width, height } = link.getBoundingClientRect();
    const underlined = [link, ...link.querySelectorAll('span')].some(el =>
      el.textContent.trim() && getComputedStyle(el).textDecorationLine.includes('underline'));
    return link.innerText.trim() && link.querySelector('.px')?.getBoundingClientRect().width > 0 &&
      underlined && width >= 44 && height >= 44;
  }));
  if (expand) await group.evaluate(el => el.querySelector('summary').click());
  if (links.length !== englishGuides.length || !links.every(Boolean))
    fail(tag + ': expected guide links with icons, persistent underlines and 44px targets');
}

async function checkHeadlineCurrent(page, tag, expected) {
  const animated = await page.locator('#hero-title strong').evaluate((el, expected) => {
    const motion = el.getAnimations().find(a => a.animationName === 'current-flow');
    if (!expected || !motion) return !!motion;
    const style = getComputedStyle(el);
    const { width, height } = el.getBoundingClientRect();
    return width > 0 && height > 0 && style.visibility === 'visible' && Number(style.opacity) > 0 &&
      style.backgroundImage.includes('linear-gradient(') && style.backgroundClip === 'text' &&
      style.color === 'rgba(0, 0, 0, 0)' && motion.playState === 'running' &&
      motion.effect.getTiming().iterations === Infinity;
  }, expected);
  if (animated !== expected)
    fail(tag + (expected ? ': expected an animated gradient on the headline text' : ': headline gradient moves with reduced motion'));
}

async function checkHeroProof(page, tag, strings, downloads) {
  const press = page.locator('.hero .press a:visible');
  if (await press.count() !== 2 || !await press.evaluateAll(links => links.every(link =>
    link.offsetHeight >= 44 && link.offsetWidth >= 44 && link.scrollWidth <= link.clientWidth)))
    fail(tag + ': press links must fit and be easy to tap');

  const facts = page.locator('.hero .facts');
  const labels = Array.from({ length: 4 }, (_, i) => strings[`home.hero.facts.${i}`]);
  if (await facts.getAttribute('aria-label') !== strings['home.hero.factsLabel'] ||
      JSON.stringify(await facts.locator('> li:visible').allTextContents()) !== JSON.stringify(labels))
    fail(tag + ': expected four visible localized facts');

  const lang = await page.locator('html').getAttribute('lang');
  const full = new Intl.NumberFormat(lang);
  const total = page.locator('.hero .download-total');
  const exact = strings['home.hero.downloads'].replace('{{COUNT}}', full.format(downloads.total));
  if (await total.getAttribute('title') !== exact ||
      await total.textContent() !== strings['home.hero.milestone'].replace('{{COUNT}}', new Intl.NumberFormat(lang, {
        notation: 'compact', compactDisplay: 'long', maximumFractionDigits: 1, roundingMode: 'floor',
      }).format(downloads.total)))
    fail(tag + ': expected a localized download milestone with the exact release-asset count');
}

async function checkTrainRide(page, tag, strings) {
  const ride = page.locator('#hero-title button.speed-ride');
  if (await ride.count() !== 1) return fail(tag + ': no native train button');
  if (await ride.getAttribute('aria-description') !== strings['home.hero.ride'] ||
      await ride.locator('strong').textContent() !== strings['home.hero.speed'])
    fail(tag + ': train button lost its localized label or description');
  const size = await ride.boundingBox();
  if (!size || size.width < 44 || size.height < 44 ||
      Math.abs(size.x + size.width / 2 - await page.evaluate(() => innerWidth / 2)) > 2)
    fail(tag + ': train button must be centered with a 44px target');

  await ride.scrollIntoViewIfNeeded();
  const url = page.url();
  const snapshot = () => ride.evaluate(button => ({
    boxes: [button.closest('h1'), button.closest('.hero'), document.querySelector('.hero .lede')]
      .map(el => [el.offsetTop, el.offsetHeight, el.offsetWidth]),
    scroll: scrollY,
    color: getComputedStyle(button.querySelector('strong')).color,
    motion: button.getAnimations({ subtree: true }).length,
  }));
  const before = await snapshot();
  await ride.tap();
  const after = await snapshot();
  if (page.url() !== url || after.scroll !== before.scroll ||
      JSON.stringify(after.boxes) !== JSON.stringify(before.boxes) || after.motion || after.color === before.color)
    fail(tag + ': reduced-motion train ride should provide static feedback without moving the page');
  await page.waitForFunction(color => getComputedStyle(document.querySelector('.speed-ride strong')).color === color,
    before.color, { timeout: 2500 });

  if (tag !== 'phone-360-en') return;
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const replay = await ride.evaluate(button => {
    const effects = () => button.getAnimations({ subtree: true });
    const trail = effects().find(animation => animation.animationName === 'current-trail');
    button.click();
    const rail = effects().find(animation => animation.animationName === 'rail');
    if (!rail || rail.effect.getTiming().duration > 400)
      return 'train speed bar should finish within 400ms';
    const burst = effects().find(animation => animation.effect.getTiming().iterations !== Infinity);
    if (!burst || !trail) return 'missing train burst or continuous trail';
    const halfway = burst.effect.getTiming().duration / 2;
    burst.currentTime = halfway;
    button.click();
    if (!effects().includes(trail) || !effects().some(animation =>
      animation.animationName === burst.animationName && animation.currentTime < halfway))
      return 'repeated activation should restart the train burst and keep its trail';
  });
  if (replay) fail(tag + ': ' + replay);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => !document.querySelector('.speed-ride.boosting'));
}

async function checkExplorer(page, tag) {
  const tabs = page.getByRole('tablist').getByRole('tab');
  const panels = page.getByRole('tabpanel');
  if (await tabs.count() !== 13) return fail(tag + ': missing desktop feature picker');
  const checkSelected = async expected => {
    const picked = page.getByRole('tab', { selected: true });
    if (await picked.count() !== 1 || await panels.count() !== 1 ||
        await picked.getAttribute('aria-controls') !== expected ||
        await picked.getAttribute('tabindex') !== '0' ||
        await panels.getAttribute('id') !== expected ||
        await panels.getAttribute('aria-labelledby') !== await picked.getAttribute('id') ||
        !await panels.locator('.phone a[href$="-1080.webp"] img').isVisible())
      fail(tag + ': feature picker did not show and label only the selected screenshot panel');
  };
  await checkSelected('transfers');
  await tabs.last().click();
  await checkSelected(await tabs.last().getAttribute('aria-controls'));
  await tabs.last().press('ArrowDown');
  await checkSelected(await tabs.first().getAttribute('aria-controls'));
  if (!await tabs.first().evaluate(tab => tab === document.activeElement) ||
      new URL(page.url()).hash !== '#' + await tabs.first().getAttribute('aria-controls'))
    fail(tag + ': arrow navigation lost focus, selection or the feature link');
}

/** Exercise the same generated pages as the site, without relying on GitHub. */
async function phoneChecks(outDir) {
  const browser = await loadPlaywright().chromium.launch();
  const server = await serve();
  const base = `http://localhost:${server.address().port}${BASE_PATH}`;
  fs.mkdirSync(outDir, { recursive: true });
  const downloads = readJson(path.join(HERE, 'release-downloads.json'));
  try {
    const noScript = await browser.newPage({ javaScriptEnabled: false });
    await noScript.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    await noScript.goto(base + '/ar');
    if (await noScript.locator('#hero-title button').count() ||
        !await noScript.locator('#hero-title strong').isVisible() ||
        await noScript.locator('#features .ft:visible').count() !== 13)
      fail('no JavaScript: expected text headline and all desktop features');
    const nativeDisclosures = [
      ['#transfers .more-specs summary', '#transfers .specs'],
      ['.how .more summary', '.how .how-grid'],
      ['#faq .faq-more > summary', '#faq .faq-more > details'],
    ];
    for (const [summary, content] of nativeDisclosures) {
      const view = noScript.locator(content).first();
      if (await view.isVisible()) fail(content + ': native disclosure should start closed');
      await noScript.locator(summary).press('Enter');
      if (!await view.isVisible()) fail(content + ': native disclosure failed without JavaScript');
    }
    await noScript.close();
    for (const [width, locale, zoom] of [[360, '', 1], [320, '', 2], [320, '/ar', 2], [320, '/de', 2], [390, '/ar', 1], [360, '/de', 1], [360, '/fa', 1], [360, '/ur', 1], [412, '', 1]]) {
      const page = await browser.newPage({
        viewport: { width, height: 800 }, isMobile: true, hasTouch: true,
        userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130 Mobile Safari/537.36',
        reducedMotion: 'reduce',
      });
      await page.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
      await page.goto(base + locale);
      if (zoom !== 1) await page.addStyleTag({ content: `html { font-size: ${zoom * 100}% }` });
      await page.evaluate(() => document.fonts.ready);
      const tag = `phone-${width}-${locale.slice(1) || 'en'}`;
      // Let responsive images finish selecting the source before calling decode.
      async function decodeCurrent() {
        await page.waitForFunction(() => {
          const img = document.querySelector('.reel a[aria-current] img');
          return img && img.complete && img.naturalWidth > 0;
        }, null, { timeout: 4000 });
        await page.locator('.reel a[aria-current] img').evaluate(img => img.decode());
      }
      await decodeCurrent();
      await page.screenshot({ path: path.join(outDir, tag + '.png') });
      const metrics = await page.evaluate(() => {
        const rect = s => document.querySelector(s).getBoundingClientRect();
        return {
          width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight,
          header: rect('.top').height, download: rect('.top .dl').bottom,
          tap: ['.brand', '.menu summary', '.lang-menu summary', '.top .dl'].every(s => rect(s).height >= 44 && rect(s).width >= 44),
          hamburger: rect('.menu summary span').width === 0 && rect('.menu summary svg').width >= 20,
          languageFirst: document.querySelector('.lang-menu').nextElementSibling.matches('.menu'),
          actions: [...document.querySelectorAll('.top [data-dl], .hero .btn')].filter(a => a.offsetWidth).length,
        };
      });
      console.log(tag, metrics);
      if (metrics.width > width || metrics.header > 76 || metrics.actions !== 1) fail(tag + ': compact header and single primary action');
      if (metrics.download > (zoom === 1 ? 600 : 800) || (zoom === 1 && metrics.height > 3000)) fail(tag + ': too much initial scrolling');
      if (!metrics.tap || !metrics.hamburger || !metrics.languageFirst) fail(tag + ': header controls too small or in wrong order');
      // A tap directly on either icon belongs to the whole summary, even over the gallery.
      await page.locator('.screen-nav').evaluate(el => el.scrollIntoView({ block: 'start', behavior: 'instant' }));
      for (const menu of ['.menu', '.lang-menu']) {
        const icon = await page.locator(menu + ' summary svg').boundingBox();
        const x = icon.x + icon.width / 2, y = icon.y + icon.height / 2;
        if (!await page.locator(menu + ' summary').evaluate((el, [x, y]) => document.elementFromPoint(x, y) === el, [x, y]))
          fail(tag + ': icon intercepts taps on ' + menu);
        await page.touchscreen.tap(x, y);
        const first = page.locator(menu + ' nav a').first();
        if (!await first.isVisible() || await page.locator('.top details[open]').count() !== 1)
          fail(tag + ': tap did not open just ' + menu);
        await first.click({ trial: true, timeout: 2000 });
      }
      await page.locator('.lang-menu summary').tap();
      if (await page.locator('.top details[open]').count()) fail(tag + ': second tap did not close language menu');
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
      const source = readLocale(locale.slice(1) || 'en');
      const strings = source.strings || source;
      await checkHeroProof(page, tag, strings, downloads);
      await checkTrainRide(page, tag, strings);
      if (!locale) {
        if (!/blazingly fast/i.test(await page.locator('.hero h1').innerText())) fail(tag + ': missing speed headline');
        await checkGuideLinks(page, tag);
        await checkHeadlineCurrent(page, tag, false);
        const phrase = page.locator('#hero-title strong');
        if (await phrase.evaluate(el => el.getAnimations({ subtree: true }).length))
          fail(tag + ': speed headline moves with reduced motion');
        await page.emulateMedia({ reducedMotion: 'no-preference' });
        await checkHeadlineCurrent(page, tag, true);
        const fastMark = await phrase.evaluate(async el => {
          const trail = el.getAnimations({ subtree: true }).find(a => a.animationName === 'current-trail');
          if (!trail || trail.effect.getTiming().duration > 500 ||
            trail.effect.getTiming().iterations !== Infinity) return false;
          for (const [layer, name] of [['::before', 'mark.svg'], ['::after', 'current.svg']]) {
            const art = getComputedStyle(el, layer).backgroundImage;
            if (!art.includes(name)) return false;
            const img = new Image();
            img.src = art.slice(5, -2);
            await img.decode();
          }
          return true;
        });
        if (!fastMark) fail(tag + ': expected Maglev mark and fast continuous streaks');
        const stableFlow = await phrase.evaluate(el => {
          const motion = el.getAnimations().find(a => a.animationName === 'current-flow');
          if (!motion || motion.effect.getTiming().iterations !== Infinity) return false;
          const { duration } = motion.effect.getTiming();
          const lead = document.querySelector('.hero .lede');
          motion.pause();
          const frames = [0, .25, .5, .75, 1].map(progress => {
            motion.currentTime = duration * progress;
            const rect = el.getBoundingClientRect();
            return { x: rect.left, right: rect.right, top: rect.top, lead: lead.getBoundingClientRect().top,
              light: getComputedStyle(el).backgroundPositionX };
          });
          return new Set(frames.map(f => f.light)).size > 2 &&
            frames.every(f => f.x >= 0 && f.right <= innerWidth && f.x === frames[0].x &&
              f.top === frames[0].top && f.right === frames[0].right && f.lead === frames[0].lead);
        });
        if (!stableFlow) fail(tag + ': expected continuous light on stationary, unclipped lettering');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const rows = page.locator('#features .ft');
        if (await rows.count() !== 13 || !await rows.evaluateAll(items => items.every(item => {
          const heading = item.querySelector('h3');
          const summary = item.querySelector('.ft-text > p');
          return heading.textContent.length <= 38 && summary.textContent.length <= 130 && item.querySelector('.specs').closest('details.more-specs');
        }))) fail(tag + ': expected short feature headings, summaries and optional details');
        for (const [id, labels] of [
          ['share-download', ['When you share a link', 'Download right away']],
          ['boost', ['Speed and sharing']],
          ['open-with', ['Open links from other apps']],
        ]) {
          const details = await page.locator('#' + id + ' .more-specs .specs').textContent();
          if (!labels.every(label => details.includes(label))) fail(tag + ': missing setup steps for ' + id);
        }
        if (!/pages? open.*browser/i.test(await page.locator('#open-with .ft-text > p').textContent()))
          fail(tag + ': open links summary omits browser behavior');
        if (!/fastest torrent downloader/i.test(await page.locator('#faq').textContent())) fail(tag + ': no torrent speed explanation');
      }
      if (await page.locator('.hero h1 strong').count() !== 1 ||
          await page.locator('#features .more-specs summary[aria-labelledby]').count() !== 13)
        fail(tag + ': missing speed line or labeled feature disclosures');
      if (await page.locator('.how .how-grid').isVisible() ||
          await page.locator('#faq details.faq-more').count() !== 1 ||
          await page.locator('#faq details.faq-more').getAttribute('open') !== null)
        fail(tag + ': technical details and additional questions must start collapsed');
      const shots = page.locator('.showcase .reel a');
      const heroText = await page.locator('.hero-copy').innerText();
      if (!locale && !/download almost any link on android/i.test(await page.locator('.hero h1').innerText()))
        fail(tag + ': missing any-link benefit');
      if (!locale && !['YouTube', 'direct links', 'torrents', 'fast'].every(word => heroText.includes(word)))
        fail(tag + ': missing link types or speed');
      const order = galleryOrder;
      if (await shots.count() !== order.length) {
        fail(tag + ': incomplete gallery');
      } else {
        const picked = page.locator('.showcase .reel a[aria-current="true"]');
        const checkShot = async id => {
          await page.waitForFunction(slug => {
            const a = document.querySelector('.reel a[aria-current="true"]');
            if (!a || !a.href.endsWith('/' + slug + '-1080.webp')) return false;
            const rect = a.getBoundingClientRect();
            return Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 2 && a.previousElementSibling && a.nextElementSibling;
          }, id, { timeout: 3500 }).catch(async error => {
            const selected = await picked.getAttribute('href', { timeout: 1000 });
            throw new Error(`${tag} expected ${id}, selected ${selected}`, { cause: error });
          });
          const heading = page.locator('.showcase h2');
          if (!await heading.isVisible() || await heading.innerText() !== await picked.getAttribute('data-caption')) fail(tag + ': caption and image disagree');
          const shot = picked.locator('img');
          await decodeCurrent();
          if (!await shot.getAttribute('alt') || !await shot.isVisible()) fail(tag + ': missing ' + id);
          const state = await picked.evaluate(a => ({
            visible: a.parentElement.querySelectorAll('a:not([aria-hidden=true])').length,
            active: a.getAttribute('aria-hidden') !== 'true',
            cropped: Array.from(a.querySelectorAll('img')).some(img =>
              Math.abs(img.naturalWidth / img.naturalHeight - 1080 / 2400) > .003 ||
              img.offsetHeight > img.parentElement.clientHeight || img.offsetWidth > img.parentElement.clientWidth),
          }));
          if (!state.active || state.visible !== 1 || state.cropped) fail(tag + ': cropped image or extra accessible slides at ' + id);
          const directions = await picked.evaluate(a => {
            const buttons = document.querySelectorAll('.screen-nav button');
            return [a.previousElementSibling, a.nextElementSibling].map((target, index) => {
              const label = buttons[index].getAttribute('aria-label') || '';
              return label.endsWith(target.dataset.caption) ? label.slice(0, -target.dataset.caption.length).trim() : '';
            });
          });
          if (!directions.every(Boolean) || directions[0] === directions[1])
            fail(tag + ': both gallery actions need a distinct direction and target');
          if (locale && directions.some(label => /previous|next|show screenshot/i.test(label)))
            fail(tag + ': gallery direction must match the page language');
          if (await page.locator('.showcase > p').innerText() !== await picked.getAttribute('data-note'))
            fail(tag + ': screenshot description and image disagree');
        };
        await checkShot(order[0]);
        if (!locale && width === 360) {
          await page.waitForTimeout(1200);
          await checkShot(order[0]);
        }
        const buttons = page.locator('.screen-nav button');
        if (!locale && width === 360) {
          const motion = async button => {
            // Sample after the click handler, before the animations can finish.
            await button.evaluate(control => {
              window.addEventListener('click', () => {
                const reel = document.querySelector('.reel');
                const durations = reel.getAnimations({ subtree: true })
                  .filter(animation => animation.effect.target instanceof HTMLPictureElement &&
                    animation.effect.getKeyframes().some(frame => parseFloat(frame.translate)))
                  .map(animation => animation.effect.getTiming().duration);
                control.dataset.testSlideDurations = JSON.stringify(durations);
              }, { once: true });
            });
            await button.press('Enter');
            return JSON.parse(await button.getAttribute('data-test-slide-durations'));
          };
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          for (const [button, id] of [[buttons.last(), order[1]], [buttons.first(), order[0]]]) {
            const durations = await motion(button);
            if (!durations.some(duration => duration >= 150 && duration <= 450))
              fail(tag + ': gallery navigation should briefly animate its screenshots');
            await page.locator('.reel').evaluate(reel => Promise.allSettled(
              reel.getAnimations({ subtree: true })
                .filter(animation => animation.effect.getTiming().iterations !== Infinity)
                .map(animation => animation.finished)
            ));
            await checkShot(id);
            await page.keyboard.press('Tab');
            if (id === order[0]) await page.keyboard.press('Tab');
            if (!await picked.evaluate(link => link === document.activeElement))
              fail(tag + ': keyboard focus missed the centered screenshot after navigation');
          }
          await page.emulateMedia({ reducedMotion: 'reduce' });
          if ((await motion(buttons.last())).length) fail(tag + ': gallery navigation moved with reduced motion');
          await checkShot(order[1]);
          await buttons.first().press('Enter');
          await checkShot(order[0]);
        }
        for (const id of [...order.slice(1), order[0]]) {
          await buttons.last().click();
          await checkShot(id);
        }
        await buttons.first().press('Enter');
        await checkShot(order.at(-1));
        // A real scroll must change the picture and caption across either end too.
        for (const step of [1, -1, 1]) {
          await picked.evaluate((link, dir) => {
            const neighbor = dir > 0 ? link.nextElementSibling : link.previousElementSibling;
            link.parentElement.scrollLeft += neighbor.getBoundingClientRect().left - link.getBoundingClientRect().left;
          }, step);
          await checkShot(step === 1 ? order[0] : order.at(-1));
        }
        for (const id of ['boost', 'ad-blocker', 'browser']) {
          await page.locator('[data-show="' + id + '"]').click();
          await checkShot(id);
        }
        if (!locale && width === 360) {
          // Touch after using a keyboard shortcut must move both the image and keyboard target.
          const session = await page.context().newCDPSession(page);
          const area = await picked.boundingBox();
          const touch = (type, x, y = area.y + 90) => session.send('Input.dispatchTouchEvent', {
            type, touchPoints: x == null ? [] : [{ x, y }],
          });
          // A vertical swipe over the screenshots should scroll the page, not the tilted previews.
          const top = await page.evaluate(() => window.scrollY);
          await touch('touchStart', 180, area.y + 210);
          for (let y = 194; y >= 98; y -= 16) {
            await touch('touchMove', 180, area.y + y);
            await page.waitForTimeout(26);
          }
          await page.waitForTimeout(120);
          await touch('touchEnd');
          if (!await picked.evaluate((a, start) => window.scrollY > start && a.parentElement.scrollTop === 0, top))
            fail(tag + ': vertical swipe moved the gallery instead of the page');
          await page.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), top);
          await checkShot('browser');
          await touch('touchStart', 266);
          for (let x = 250; x >= 74; x -= 16) {
            await touch('touchMove', x);
            await page.waitForTimeout(26);
          }
          await touch('touchEnd');
          await checkShot('ad-blocker');
          if (!await picked.evaluate(a => a === document.activeElement)) fail(tag + ': keyboard focus stayed behind after swipe');
          await session.detach();
          await page.evaluate(() => {
            window.addEventListener('click', e => {
              e.preventDefault();
              if (e.isTrusted) document.body.dataset.activated = e.target.closest('a')?.href || '';
            }, { once: true });
          });
          await page.keyboard.press('Enter');
          const href = await page.locator('body').getAttribute('data-activated');
          if (!href?.endsWith('/ad-blocker-1080.webp') || await page.locator('.showcase h2').innerText() !== readLocale('en')['home.gallery.4.title'])
            fail(tag + ': Enter opened the wrong screenshot after a swipe');
        }
        const intercepted = await shots.evaluateAll(links => links.some(link => [false, true].some(ctrlKey => {
          let blocked = true;
          window.addEventListener('click', event => {
            blocked = event.defaultPrevented;
            event.preventDefault();
          }, { once: true });
          link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey }));
          return blocked;
        })));
        if (intercepted) fail(tag + ': screenshot link did not open normally');
      }
      if (!locale && width === 360) {
        // A final scroll can arrive after the new layout but before the media query listener.
        await page.evaluate(() => window.addEventListener('resize', () => {
          if (innerWidth >= 720) document.querySelector('.reel')?.dispatchEvent(new Event('scroll'));
        }, { once: true }));
        for (const [selector, feature] of [['.reel [aria-current]', 'browser'], ['.screen-nav button', 'transfers'], ['[data-show="boost"]', 'boost']]) {
          await page.locator(selector).first().focus();
          await resize(1024);
          if (!await page.locator('#' + feature + ' h3').evaluate(h => h === document.activeElement))
            fail(tag + ': lost feature focus on rotation from ' + selector + ', landed on ' +
              await page.evaluate(() => document.activeElement.closest('[id]')?.id || document.activeElement.tagName));
          await resize(width);
        }
      }
      if (await page.locator('.screen-nav button').count()) {
        const next = page.locator('.screen-nav button').last();
        await next.tap();
        await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
        await resize(1024);
        if (await page.evaluate(() => window.scrollY) > 100)
          fail(tag + ': desktop resize jumped after a touch');

        await resize(width);
        await next.focus();
        await page.keyboard.press('Enter');
        await page.keyboard.press('Tab');
        const selected = page.locator('.reel a[aria-current="true"]');
        const feature = await selected.getAttribute('data-feature');
        if (!await selected.evaluate(link => link === document.activeElement && link.matches(':focus-visible')))
          fail(tag + ': selected screenshot lacks keyboard focus before rotation');
        if (width === 360 && !locale) await page.emulateMedia({ reducedMotion: 'no-preference' });
        await resize(920, 440);
        const heading = page.locator('#' + feature + ' h3');
        if (!await heading.evaluate(h => {
          const box = h.getBoundingClientRect();
          return document.activeElement === h && box.top >= document.querySelector('header.top').getBoundingClientRect().bottom &&
            box.bottom <= innerHeight;
        })) fail(tag + ': focused feature heading is outside the viewport after rotation');
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await resize(width);
      }
      await page.locator('#features-title').click();
      const widths = await page.locator('.ft > details.topic').evaluateAll(rows => rows.map(row => row.offsetWidth));
      if (widths.length !== 13 || !widths[0] || Math.max(...widths) - Math.min(...widths) > 1)
        fail(tag + ': feature rows differ in width');
      await page.locator('.menu summary').click();
      await page.locator('.menu a[href$="#install"]').click();
      if (!await page.locator('#install .steps').isVisible()) fail(tag + ': hidden install steps');
      if (!await page.locator('#install a[href$="#install-maglev"]').isVisible()) fail(tag + ': hidden CLI link');
      const sticky = page.locator('.top .dl');
      if (!await sticky.evaluate(a => a.getBoundingClientRect().top >= 0 && a.getBoundingClientRect().bottom <= 76 && a.href.includes('.apk'))) fail(tag + ': Download did not stay in reach');
      const install = page.locator('#install [data-dl]').first();
      await install.focus();
      async function resize(width, height = 800) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(narrow => !!document.querySelector('details.topic') === narrow, width < 720);
      }
      for (const size of [1024, width]) {
        await resize(size);
        if (!await install.evaluate(a => a === document.activeElement)) fail(tag + ': lost install focus on resize');
      }
      await page.goto(base + locale + '#verify');
      if (!await page.locator('#fingerprint').isVisible()) fail(tag + ': hidden fingerprint');
      if (!locale) {
        await page.goto(base + '#search');
        const search = page.locator('#search .ft-text > p');
        if (!await search.isVisible() || !/choose|select/i.test(await search.innerText()) || /40.*at once/i.test(await search.innerText()))
          fail(tag + ': distinguish available and enabled sources');
      }
      await page.goto(base + locale + '#transfers');
      if (!await page.locator('#transfers .specs').isVisible()) fail(tag + ': hidden feature');
      if (!locale && !/support|allow/i.test(await page.locator('#transfers .ft-text > p').innerText()))
        fail(tag + ': resume depends on server support');
      if (await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)) !== zoom * 16)
        fail(tag + ': text size lost');
      if (!await page.locator('.hero .lede, #features .lede').first().isVisible()) fail(tag + ': missing introduction');
      await page.locator('#transfers summary').first().focus();
      await resize(1440);
      const desktopDownload = await page.locator('.top .dl').evaluate(el => {
        const box = el.getBoundingClientRect();
        return { width: box.width, height: box.height, offsetHeight: el.offsetHeight,
          minHeight: parseFloat(getComputedStyle(el).minHeight), transform: getComputedStyle(el).transform,
          devicePixelRatio: window.devicePixelRatio };
      });
      if (locale === '/de' && zoom === 2) console.log(tag + ' desktop target', desktopDownload);
      // Chromium can report 43.9999847 for a 44px layout box at 200% text.
      const validTarget = box => box.width >= 44 - 0.0001 && box.height >= 44 - 0.0001 &&
        box.offsetHeight >= 44 && box.minHeight >= 44 && box.transform === 'none';
      if (validTarget({ ...desktopDownload, height: 43.99 }) || !validTarget(desktopDownload))
        fail(tag + ': desktop Download target under 44px: ' + JSON.stringify(desktopDownload));
      if (!await page.locator('#transfers h3').evaluate(h => document.activeElement === h)) fail(tag + ': lost feature focus');
      await page.locator('#features .ft-list').waitFor({ state: 'visible', timeout: 2500 });
      if (!await page.locator('#install .steps').isVisible() || !await page.locator('.top .links a[href$="#install"]').first().isVisible())
        fail(tag + ': desktop content or Install navigation lost');
      if (await page.locator('#screen-links').isVisible())
        fail(tag + ': screenshot shortcuts are available without the gallery on desktop');
      if (width === 360 && zoom === 1 && (!locale || locale === '/fa')) await checkExplorer(page, tag);
      const headerAction = page.locator('.top .dl');
      await headerAction.focus();
      await resize(width);
      if (!await headerAction.evaluate(a => a === document.activeElement)) fail(tag + ': lost header focus');
      await page.close();
    }
  } finally {
    server.close();
    await browser.close();
  }
}


staticChecks();
const phone = process.argv.indexOf('--mobile');
if (phone > 0) await phoneChecks(path.resolve(process.argv[phone + 1] || path.join(os.tmpdir(), 'maglev-mobile')));
const i = process.argv.indexOf('--shots');
if (i > 0) await browserChecks(path.resolve(process.argv[i + 1] || path.join(os.tmpdir(), 'maglev-site-shots')));
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('site checks passed');
