#!/usr/bin/env node
// Reports docs frontmatter titles and descriptions outside the SEO width,
// exactly as the built page measures them:
//   node scripts/check-meta.mjs [lang]
// Titles include Starlight's " | Maglev Docs" suffix. CJK characters count two
// columns. Exit 1 when anything is out of range.
import fs from 'node:fs';
import path from 'node:path';
import { DOCS_OUT } from './lib.mjs';

const SUFFIX = ' | Maglev Docs';
const isWide = (cp) => (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x20000 && cp <= 0x3fffd);
const width = (s) => [...s].reduce((n, ch) => n + (isWide(ch.codePointAt(0)) ? 2 : 1), 0);

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(md|mdx)$/.test(e.name)) out.push(p);
  }
  return out.sort();
};

const wanted = process.argv[2];
const roots = wanted ? [path.join(DOCS_OUT, wanted)] : [DOCS_OUT];
let bad = 0;
for (const root of roots) {
  if (!fs.existsSync(root)) { console.error(`no folder ${path.relative(process.cwd(), root)}`); process.exit(1); }
  for (const file of walk(root)) {
    const rel = path.relative(DOCS_OUT, file).replace(/\\/g, '/');
    if (!wanted && /^(fa|hi|ur|bn|ar|pt|es|fr|zh|ja|de|ko|ru)\//.test(rel)) continue;
    const raw = fs.readFileSync(file, 'utf8');
    const fm = (raw.match(/^---\n([\s\S]*?)\n---/) || [])[1] || '';
    const title = (fm.match(/^title:\s*"?(.*?)"?\s*$/m) || [])[1] || '';
    const desc = (fm.match(/^description:\s*"?(.*?)"?\s*$/m) || [])[1] || '';
    const tw = width(title + SUFFIX);
    const dw = width(desc);
    if (tw < 30 || tw > 70) { console.log(`${rel}: title ${tw} (want 30-70): ${title}${SUFFIX}`); bad++; }
    if (desc && (dw < 120 || dw > 160)) { console.log(`${rel}: description ${dw} (want 120-160)`); bad++; }
  }
}
console.log(bad ? `\n${bad} out of range` : '\nAll titles and descriptions in range.');
process.exit(bad ? 1 : 0);
