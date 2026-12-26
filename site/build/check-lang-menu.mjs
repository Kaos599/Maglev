#!/usr/bin/env node
// Browser check for the language menu, which grows with every locale:
//   node site/build/check-lang-menu.mjs
// Serves site/ under /maglev with no-store headers, opens the menu on the
// English, Persian, Hindi and Japanese pages at desktop and phone widths, and
// checks that every language link is a single line, at least 44x44 px, inside
// the viewport, and that the phone menu is the full-width two-column grid.
// Screenshots go to $LANG_MENU_SHOTS when set. Exit 1 on failure.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, '..');
const BASE_PATH = '/maglev';
const SHOTS = process.env.LANG_MENU_SHOTS || path.join(os.tmpdir(), 'maglev-lang-menu');

function loadPlaywright() {
  if (process.env.PLAYWRIGHT_CORE) return require(process.env.PLAYWRIGHT_CORE);
  for (const name of ['playwright-core', 'playwright']) {
    try { return require(require.resolve(name, { paths: [path.resolve(HERE, '..', '..')] })); } catch { /* next */ }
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
function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = req.url.split('?')[0];
      let f = path.join(SITE, decodeURIComponent(u.slice(BASE_PATH.length)).replace(/^\//, ''));
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
      if (!u.startsWith(BASE_PATH) || !fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(fs.readFileSync(f));
    });
    srv.listen(0, () => resolve(srv));
  });
}

const problems = [];
const { chromium } = loadPlaywright();
const browser = await chromium.launch();
const srv = await serve();
const base = `http://localhost:${srv.address().port}${BASE_PATH}`;
fs.mkdirSync(SHOTS, { recursive: true });

for (const [code, dir] of [['en', 'ltr'], ['fa', 'rtl'], ['hi', 'ltr'], ['ja', 'ltr']]) {
  for (const vp of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    const url = code === 'en' ? base : `${base}/${code}`;
    const ctx = await browser.newContext({ viewport: vp });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(String(e)));
    p.on('response', (r) => { if (r.status() >= 400) errs.push(`${r.status()} ${r.url()}`); });
    await p.goto(url, { waitUntil: 'networkidle' });
    await p.locator('.lang-menu summary').click();
    await p.waitForTimeout(100);
    const info = await p.evaluate(() => {
      const menu = document.querySelector('.lang-menu nav');
      const links = [...menu.querySelectorAll('a')];
      const r = menu.getBoundingClientRect();
      const rows = new Map();
      for (const a of links) {
        const b = a.getBoundingClientRect();
        const line = Math.round(b.top);
        rows.set(line, (rows.get(line) || 0) + 1);
      }
      return {
        open: menu.closest('details').open,
        count: links.length,
        viewport: window.innerWidth,
        menu: { left: r.left, right: r.right, width: r.width },
        perRow: [...rows.values()],
        wrapped: links.filter((a) => a.scrollWidth > a.clientWidth + 1).map((a) => a.textContent.trim()),
        small: links.filter((a) => a.getBoundingClientRect().height < 44 || a.getBoundingClientRect().width < 44).map((a) => a.textContent.trim()),
        outside: links.filter((a) => { const b = a.getBoundingClientRect(); return b.left < -0.5 || b.right > window.innerWidth + 0.5; }).map((a) => a.textContent.trim()),
        overflow: document.documentElement.scrollWidth > window.innerWidth,
      };
    });
    const tag = `${code}-${vp.width}`;
    if (!info.open) problems.push(`${tag}: menu did not open`);
    if (info.count !== 14) problems.push(`${tag}: ${info.count} language links (want 14)`);
    if (info.wrapped.length) problems.push(`${tag}: wrapped links ${info.wrapped.join(', ')}`);
    if (info.small.length) problems.push(`${tag}: links under 44px ${info.small.join(', ')}`);
    if (info.outside.length) problems.push(`${tag}: links outside the viewport ${info.outside.join(', ')}`);
    if (info.overflow) problems.push(`${tag}: page scrolls sideways with the menu open`);
    if (vp.width === 390 && !(info.perRow.length >= 7 && info.perRow.every((n) => n === 2))) problems.push(`${tag}: mobile grid is not 2 columns (${info.perRow.join(',')})`);
    if (vp.width === 1280 && info.perRow.some((n) => n > 2)) problems.push(`${tag}: desktop menu shows more than 2 columns (${info.perRow.join(',')})`);
    if (errs.length) problems.push(`${tag}: ${errs.join(' | ')}`);
    await p.screenshot({ path: path.join(SHOTS, `lang-menu-${tag}.png`) });
    console.log(`lang menu: ${tag}: ${info.count} links, rows ${info.perRow.join(',')}, menu ${Math.round(info.menu.width)}px, dir ${dir}`);
    await ctx.close();
  }
}
srv.close();
await browser.close();
if (problems.length) {
  console.error(`\n${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(`\nLanguage menu OK. Screenshots: ${SHOTS}`);
