import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import starlightLinksValidator from 'starlight-links-validator';
import { sidebarLabels } from './src/components/sidebarLabels.ts';

/** Non-English docs languages. English is the root locale, so it has no folder. */
const LOCALES = {
  fa: { label: 'فارسی', lang: 'fa', dir: 'rtl' },
  hi: { label: 'हिन्दी', lang: 'hi' },
  ur: { label: 'اردو', lang: 'ur', dir: 'rtl' },
  bn: { label: 'বাংলা', lang: 'bn' },
  ar: { label: 'العربية', lang: 'ar', dir: 'rtl' },
  pt: { label: 'Português', lang: 'pt-BR' },
  es: { label: 'Español', lang: 'es' },
  fr: { label: 'Français', lang: 'fr' },
  zh: { label: '中文', lang: 'zh-Hans' },
  ja: { label: '日本語', lang: 'ja' },
  de: { label: 'Deutsch', lang: 'de' },
  ko: { label: '한국어', lang: 'ko' },
  ru: { label: 'Русский', lang: 'ru' },
};
const DOCS_URL = 'https://harshdayal.dev/maglev/docs';

/**
 * Normalizes built HTML and sitemap URLs to clean slashless paths without `.html`.
 * Combined with `build.format: 'file'`, GitHub Pages serves `/docs/page` from
 * `page.html` with 200 OK instead of 301-redirecting to `kaos599.github.io/Maglev/docs/page/`.
 * Also drops hreflang alternates and sitemap entries for pages that are still
 * English fallback content under a locale URL: those pages are noindex.
 */
const cleanExtensionlessUrls = {
  name: 'maglev:clean-extensionless-urls',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const { readdir, readFile, stat, writeFile } = await import('node:fs/promises');
      const path = await import('node:path');
      const { fileURLToPath } = await import('node:url');
      const distDir = fileURLToPath(dir);
      const docsRoot = path.resolve('src/content/docs');

      const walkFiles = async (d, match) => {
        const out = [];
        for (const entry of await readdir(d, { withFileTypes: true })) {
          const full = path.join(d, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === '_astro' || entry.name === 'pagefind') continue;
            out.push(...(await walkFiles(full, match)));
          } else if (match(entry.name)) {
            out.push(full);
          }
        }
        return out;
      };

      // Which pages each language really has, so fallback content is never promoted.
      const translated = new Map();
      for (const lang of Object.keys(LOCALES)) {
        const langDir = path.join(docsRoot, lang);
        const files = await walkFiles(langDir, (n) => /\.(md|mdx)$/.test(n)).catch(() => []);
        translated.set(lang, new Set(files.map((f) => path.relative(langDir, f).replace(/\\/g, '/').replace(/\.(md|mdx)$/, '').replace(/(^|\/)index$/, ''))));
      }
      const splitUrl = (url) => {
        const rel = url.startsWith(`${DOCS_URL}/`) ? url.slice(DOCS_URL.length + 1) : '';
        const [first, ...rest] = rel.split('/');
        return LOCALES[first] ? { lang: first, slug: rest.join('/') } : { lang: 'en', slug: rel };
      };
      const isFallback = (url) => {
        const { lang, slug } = splitUrl(url);
        return lang !== 'en' && !(translated.get(lang) || new Set()).has(slug);
      };

      const englishFor = (url) => {
        const { slug } = splitUrl(url);
        return slug ? `${DOCS_URL}/${slug}` : DOCS_URL;
      };
      const langOfRel = (rel) => {
        const first = rel.split('/')[0];
        return LOCALES[first] ? first : 'en';
      };
      // A translated page links to the translated copy of a docs page when one exists, and to English otherwise.
      const rewriteLocaleLinks = (html, lang) => {
        const set = translated.get(lang);
        if (!set || !set.size) return html;
        return html.replace(/href="\/maglev\/docs(\/[^"#?]*)?([^"]*)"/g, (m, p, rest) => {
          if (!p) return m;
          const slug = p.replace(/^\//, '').replace(/\/$/, '');
          if (!slug || LOCALES[slug.split('/')[0]]) return m;
          return set.has(slug) ? `href="/maglev/docs/${lang}/${slug}${rest}"` : m;
        });
      };

      const htmlFiles = await walkFiles(distDir, (n) => n.endsWith('.html'));
      await Promise.all(
        htmlFiles.map(async (file) => {
          const html = await readFile(file, 'utf8');
          const rel = path.relative(distDir, file).replace(/\\/g, '/');
          const selfUrl = `${DOCS_URL}${rel === 'index.html' ? '' : `/${rel.replace(/\.html$/, '')}`}`;
          const fallback = isFallback(selfUrl);
          let out = html
            .replace(/https:\/\/harshdayal\.dev\/maglev\/docs\/index\.html/g, 'https://harshdayal.dev/maglev/docs')
            .replace(/(https:\/\/harshdayal\.dev\/maglev\/docs\/[^"'#?\s>]*?)\.html(?=[#?"'\s>])/g, '$1')
            .replace(/\/maglev\/docs\/index\.html(?=[#?"'\s>])/g, '/maglev/docs')
            .replace(/(\/maglev\/docs\/[^"'#?\s>]*?)\.html(?=[#?"'\s>])/g, '$1');
          // The HTML is one long line, so this deliberately is not anchored.
          out = out.replace(/[ \t]*<link rel="alternate" hreflang="([^"]+)" href="([^"]+)"\s*\/?>[ \t]*\r?\n?/g, (line, hl, href) => {
            if (fallback) return '';
            if (hl === 'x-default' || href.replace(/\/$/, '') === selfUrl.replace(/\/$/, '')) return line;
            return isFallback(href) ? '' : line;
          });
          if (fallback) {
            // English fallback under a locale URL: noindex, canonical to the English page, no Markdown alternate.
            out = out
              .replace(/<link rel="canonical" href="[^"]+"\s*\/?>/, `<link rel="canonical" href="${englishFor(selfUrl)}">`)
              .replace(/[ \t]*<link rel="alternate" type="text\/markdown"[^>]*>[ \t]*\r?\n?/g, '');
          }
          if (/(^|\/)404\.html$/.test(rel)) out = out.replace(/[ \t]*<link rel="canonical"[^>]*>[ \t]*\r?\n?/g, '').replace(/[ \t]*<link rel="alternate" hreflang="[^"]+" href="[^"]+"\s*\/?>[ \t]*\r?\n?/g, '');
          if (fallback) {
            // The body is English: describe it as English even though the URL and chrome are the locale's.
            out = out
              .replace(/(<meta property="og:url" content=")[^"]+(")/, `$1${englishFor(selfUrl)}$2`)
              .replace(/"inLanguage":"[a-zA-Z-]+"/g, '"inLanguage":"en"');
          }
          // Name each language so a screen reader pronounces the label in the right voice.
          // Every locale stays listed even when its page is an English fallback: those pages
          // are noindex, and the translations below them must stay reachable from the menu.
          out = out.replace(/<option value="(\/maglev\/docs[^"]*)"([^>]*)>([\s\S]*?)<\/option>/g, (m, href, attrs, label) => {
            const url = href.replace(/\/$/, '') || '/maglev/docs';
            const first = url.replace(/^\/maglev\/docs\/?/, '').split('/')[0];
            // Keep what Starlight put on it: `selected` marks this page's own language.
            return `<option value="${href}"${attrs} lang="${LOCALES[first] ? LOCALES[first].lang : 'en'}">${label}</option>`;
          });
          const lang = langOfRel(rel);
          if (lang !== 'en') out = rewriteLocaleLinks(out, lang);
          if (out !== html) await writeFile(file, out);
        }),
      );

      const sitemapFile = path.join(distDir, 'sitemap-0.xml');
      try {
        const xml = await readFile(sitemapFile, 'utf8');
        const cleanedXml = xml
          .replace(/<loc>([^<]*?)\/index\.html<\/loc>/g, '<loc>$1</loc>')
          .replace(/<loc>([^<]*?)\.html<\/loc>/g, '<loc>$1</loc>')
          .replace(/<loc>([^<]*?)\/<\/loc>/g, '<loc>$1</loc>')
          .replace(/[ \t]*<xhtml:link[^>]*href="([^"]+)"[^>]*\/>\r?\n?/g, (line, href) => (isFallback(href) ? '' : line))
          .replace(/href="https:\/\/harshdayal\.dev\/maglev\/docs\/"/g, 'href="https://harshdayal.dev/maglev/docs"')
          .replace(/[ \t]*<url>\s*<loc>([^<]+)<\/loc>[\s\S]*?<\/url>\r?\n?/g, (block, loc) => (isFallback(loc) ? '' : block));

        // <lastmod> is the newest mtime of the .md/.mdx file that produced the page.
        // The sitemap is one long line of <url> blocks, so each block is handled on its own.
        const sourceFiles = (loc) => {
          const rel = loc === DOCS_URL ? '' : loc.startsWith(`${DOCS_URL}/`) ? loc.slice(DOCS_URL.length + 1) : null;
          if (rel === null) return [];
          const base = rel ? path.join(docsRoot, rel) : docsRoot;
          return rel
            ? [`${base}.md`, `${base}.mdx`, path.join(base, 'index.md'), path.join(base, 'index.mdx')]
            : [path.join(base, 'index.md'), path.join(base, 'index.mdx')];
        };
        const mtimeOf = async (file) => {
          try {
            return (await stat(file)).mtimeMs;
          } catch {
            return 0;
          }
        };
        const lastmods = new Map();
        const lastmodOf = (loc) => {
          if (!lastmods.has(loc)) {
            lastmods.set(
              loc,
              Promise.all(sourceFiles(loc).map(mtimeOf)).then((times) => Math.max(0, ...times)),
            );
          }
          return lastmods.get(loc);
        };
        const datedXml = (
          await Promise.all(
            cleanedXml.split(/(?=<url>)/).map(async (part) => {
              const loc = part.startsWith('<url>') ? part.match(/<loc>([^<]+)<\/loc>/)?.[1] : undefined;
              if (!loc) return part;
              const mtime = await lastmodOf(loc);
              // No source file, no date: never guess one. The day is the file's mtime in UTC.
              if (!mtime) return part;
              return part.replace('</loc>', `</loc><lastmod>${new Date(mtime).toISOString().slice(0, 10)}</lastmod>`);
            }),
          )
        ).join('');
        await writeFile(sitemapFile, datedXml);
      } catch {
        // no site configured, so no sitemap
      }
    },
  },
};

export default defineConfig({
  site: 'https://harshdayal.dev',
  base: '/maglev/docs',
  trailingSlash: 'never',
  outDir: './dist',
  build: {
    format: 'file',
  },
  integrations: [
    starlight({
      title: 'Maglev Docs',
      description: 'User guide, settings reference, troubleshooting and error messages for Maglev on Android.',
      favicon: '/favicon.svg',
      // English keeps the root URLs (/maglev/docs/...); a translation lives under its language code.
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        ...LOCALES,
      },
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/Kaos599/Maglev' },
      ],
      editLink: {
        baseUrl: 'https://github.com/Kaos599/Maglev/edit/dev/docs-site/',
      },
      lastUpdated: true,
      customCss: [
        './src/styles/custom.css',
      ],
      components: {
        Head: './src/components/Head.astro',
        Search: './src/components/Search.astro',
        SiteTitle: './src/components/SiteTitle.astro',
        Footer: './src/components/Footer.astro',
      },
      sidebar: [
        {
          label: 'Start here',
          translations: sidebarLabels['Start here'],
          items: [{ autogenerate: { directory: 'start' } }],
        },
        {
          label: 'Guides',
          translations: sidebarLabels.Guides,
          collapsed: true,
          items: [{ autogenerate: { directory: 'guides' } }],
        },
        {
          label: 'Troubleshooting',
          translations: sidebarLabels.Troubleshooting,
          items: [{ autogenerate: { directory: 'troubleshooting' } }],
        },
        {
          label: 'Error messages',
          translations: sidebarLabels['Error messages'],
          collapsed: true,
          items: [{ autogenerate: { directory: 'errors' } }],
        },
        {
          label: 'FAQ',
          translations: sidebarLabels.FAQ,
          items: [{ autogenerate: { directory: 'faq' } }],
        },
        {
          label: 'Reference',
          translations: sidebarLabels.Reference,
          items: [
            { autogenerate: { directory: 'reference' } },
            { label: 'All settings', translations: sidebarLabels['All settings'], link: '/settings' },
          ],
        },
        {
          label: 'Release notes',
          translations: sidebarLabels['Release notes'],
          link: '/changelog',
        },
        {
          label: 'For AI assistants',
          translations: sidebarLabels['For AI assistants'],
          link: '/for-ai',
        },
        {
          label: 'Contribute',
          translations: sidebarLabels.Contribute,
          link: '/contribute',
        },
      ],
      plugins: [
        starlightLinksValidator({
          errorOnRelativeLinks: false,
          errorOnLocalLinks: true,
        }),
      ],
    }),
    // After Starlight, because the sitemap integration it brings writes the file in its own build hook.
    cleanExtensionlessUrls,
  ],
});
