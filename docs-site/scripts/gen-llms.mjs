import path from 'node:path';
import { DOCS_OUT, DOCS_SITE_ROOT, LOCALE_CODES, isLocalePath, writeOrCheck } from './lib.mjs';
import { BASE_URL, parseDoc, walk } from './markdown.mjs';

const CHECK = process.argv.includes('--check');

// Screenshots are for people: an image line (a <figure> on the page) tells a model nothing, and its path is relative.
const withoutShots = (body) => body.replace(/^[ \t]*!\[[^\]]*\]\([^)]*\)[ \t]*(?:\n|$)/gm, '').replace(/\n{3,}/g, '\n\n').trim();

// Native names for the language sections, in the order of LOCALES in astro.config.mjs.
const LOCALE_LABELS = {
  fa: 'فارسی',
  hi: 'हिन्दी',
  ur: 'اردو',
  bn: 'বাংলা',
  ar: 'العربية',
  pt: 'Português',
  es: 'Español',
  fr: 'Français',
  zh: '中文',
  ja: '日本語',
  de: 'Deutsch',
  ko: '한국어',
  ru: 'Русский',
};

// The 404 page is not documentation, so it stays out of both files.
const all = walk(DOCS_OUT)
  .map(parseDoc)
  .filter((d) => d.slug !== '404')
  .map((d) => ({ ...d, body: withoutShots(d.body) }));

// llms-full.txt is the English pages, the canonical text.
const docs = all.filter((d) => !isLocalePath(d.rel));

// Translations are indexable pages too, each with its own Markdown copy. A language
// lists only the pages it really has: every other page under its URL is English
// fallback content (noindex), so it is never listed as a translation.
const translations = [...LOCALE_CODES]
  .map((lang) => ({
    lang,
    label: LOCALE_LABELS[lang] || lang,
    docs: all.filter((d) => d.rel.startsWith(`${lang}/`)),
  }))
  .filter((t) => t.docs.length > 0);

// Build ordered groups for llms.txt
const groups = [
  { label: 'Start here', match: (d) => d.slug.startsWith('start/') },
  { label: 'Guides', match: (d) => d.slug.startsWith('guides/') },
  { label: 'Troubleshooting', match: (d) => d.slug === 'troubleshooting' || d.slug.startsWith('troubleshooting/') },
  { label: 'Error messages', match: (d) => d.slug.startsWith('errors/') },
  { label: 'FAQ', match: (d) => d.slug.startsWith('faq/') },
  { label: 'Reference', match: (d) => d.slug.startsWith('reference/') || d.slug === 'settings' || d.slug === 'changelog' },
];

const indexLines = [
  '# Maglev Docs',
  '',
  '> Documentation for Maglev, a free open-source Android app (Android 7.0+) for downloading videos, audio, photos, direct files, magnet links, and torrents. No ads, no tracking, no account required.',
  '',
  '- Website: https://harshdayal.dev/maglev',
  '- Full docs (single file): https://harshdayal.dev/maglev/docs/llms-full.txt',
  '- Source code: https://github.com/Kaos599/Maglev',
  '- Privacy policy: https://harshdayal.dev/maglev/privacy',
  '- Comparison: https://harshdayal.dev/maglev/compare',
  '',
  'How to read this site:',
  '- Every indexable page is also plain Markdown: add .md to the page URL, for example https://harshdayal.dev/maglev/docs/guides/torrents.md. The home page is https://harshdayal.dev/maglev/docs/index.md. A page that only shows English text under a language URL may have no Markdown copy.',
  '- llms-full.txt is every English page in one file, with the changelog last.',
  '- Pages are grouped below; the URL in each list item is the canonical one.',
  '- Translations come last, one section per language, and each lists only the pages that exist in that language.',
  '',
];

for (const g of groups) {
  const items = docs.filter(g.match);
  if (items.length === 0) continue;
  indexLines.push(`## ${g.label}`, '');
  for (const d of items) {
    indexLines.push(`- [${d.title}](${d.url})${d.description ? `: ${d.description}` : ''}`);
  }
  indexLines.push('');
}

// Anything outside the groups (a root page such as contribute) still gets indexed.
const grouped = new Set(groups.flatMap((g) => docs.filter(g.match)));
const rest = docs.filter((d) => d.slug !== '' && !grouped.has(d));
if (rest.length > 0) {
  indexLines.push('## More', '');
  for (const d of rest) indexLines.push(`- [${d.title}](${d.url})${d.description ? `: ${d.description}` : ''}`);
  indexLines.push('');
}

// One section per language, built from the translated pages' own entries.
if (translations.length > 0) {
  indexLines.push('## Translations', '');
  indexLines.push('Only the pages listed under a language are translated; any other page under that language URL shows English text.', '');
  for (const t of translations) {
    indexLines.push(`### ${t.label} (${t.lang})`, '');
    for (const d of t.docs) indexLines.push(`- [${d.title}](${d.url})${d.description ? `: ${d.description}` : ''}`);
    indexLines.push('');
  }
}

const fullLines = [
  '# Maglev Docs (Full Text)',
  '',
  '> Complete plain-Markdown documentation for Maglev on Android, in English.',
  `> Index: ${BASE_URL}/llms.txt`,
  '> Translated pages are listed per language in the index; this file has the English pages.',
  '',
];

for (const d of [...docs].sort((a, b) => (a.slug === 'changelog') - (b.slug === 'changelog'))) {
  // The changelog is the longest page, so it goes last in the single-file text.
  if (d.slug === '') continue;
  fullLines.push('---', '', `# ${d.title}`, '', `URL: ${d.url}`, '');
  if (d.description) fullLines.push(d.description, '');
  if (d.body) fullLines.push(d.body, '');
}

let ok = true;
ok = writeOrCheck(path.join(DOCS_SITE_ROOT, 'public', 'llms.txt'), indexLines.join('\n'), CHECK) && ok;
ok = writeOrCheck(path.join(DOCS_SITE_ROOT, 'public', 'llms-full.txt'), fullLines.join('\n'), CHECK) && ok;

const translated = translations.reduce((n, t) => n + t.docs.length, 0);
console.log(`gen-llms: ${docs.length} English pages and ${translated} translated pages indexed (llms.txt + llms-full.txt)`);
if (!ok) process.exit(1);
