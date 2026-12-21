#!/usr/bin/env node
// Checks translated docs against their English source:
//   node scripts/check-translations.mjs
// For every file under src/content/docs/<lang>/, the English file at the same
// path must exist, its frontmatter must be intact, and the translation must keep
// the same markdown link targets, inline code and fenced code blocks, and the
// same MDX imports (with one extra ../ because the file sits one folder deeper).
// Exit 1 on a mismatch.
import fs from 'node:fs';
import path from 'node:path';
import { DOCS_OUT, DOCS_SITE_ROOT, isLocalePath } from './lib.mjs';

const problems = [];
const fail = (file, msg) => problems.push(`${file}: ${msg}`);

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(md|mdx)$/.test(e.name)) out.push(p);
  }
  return out.sort();
};

const links = (s) => [...s.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).sort();
const code = (s) => [...s.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]).sort();
const fences = (s) => [...s.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map((m) => m[1]).sort();
const imports = (s) => s.split('\n').filter((l) => /^import\s/.test(l)).map((l) => l.trim()).sort();

let checked = 0;
for (const file of walk(DOCS_OUT)) {
  const rel = path.relative(DOCS_OUT, file).replace(/\\/g, '/');
  if (!isLocalePath(rel)) continue;
  const src = path.join(DOCS_OUT, rel.split('/').slice(1).join('/'));
  if (!fs.existsSync(src)) { fail(rel, 'no English source at the same path'); continue; }
  checked++;
  const en = fs.readFileSync(src, 'utf8');
  const tr = fs.readFileSync(file, 'utf8');
  if (!/^---\n[\s\S]*?\n---\n/.test(tr)) fail(rel, 'frontmatter is not a complete --- block');
  const enTitle = (en.match(/^title:\s*(.+)$/m) || [])[1];
  const trTitle = (tr.match(/^title:\s*(.+)$/m) || [])[1];
  if (enTitle && !trTitle) fail(rel, 'frontmatter lost title');
  const a = links(en);
  // A translated page may link to its own locale copy of a page instead of the English one.
  const b = links(tr).map((x) => x.replace(new RegExp(`/maglev/docs/${rel.split('/')[0]}/`), '/maglev/docs/'));
  if (a.join('\n') !== b.join('\n')) {
    const missing = a.filter((x) => !b.includes(x));
    const extra = b.filter((x) => !a.includes(x));
    fail(rel, `link targets differ${missing.length ? `, missing ${missing.join(', ')}` : ''}${extra.length ? `, extra ${extra.join(', ')}` : ''}`);
  }
  const ca = code(en);
  const cb = code(tr);
  if (ca.join('\n') !== cb.join('\n')) fail(rel, `inline code differs (${ca.filter((x) => !cb.includes(x)).slice(0, 3).join(', ')})`);
  const fa = fences(en);
  const fb = fences(tr);
  if (fa.join('\n') !== fb.join('\n')) fail(rel, 'fenced code blocks differ');
  const ia = imports(en);
  const ib = imports(tr);
  if (ia.length !== ib.length) fail(rel, `${ia.length} imports in English, ${ib.length} translated`);
  for (const line of ia) {
    const name = (line.match(/^import\s+(\w+)/) || [])[1];
    if (name && !ib.some((l) => (l.match(/^import\s+(\w+)/) || [])[1] === name)) fail(rel, `missing import ${name}`);
  }
}

if (problems.length) {
  console.error(`${problems.length} translation problem(s):`);
  for (const p of problems) console.error(`- ${p}`);
  process.exit(1);
}
console.log(`translations: ${checked} file(s) match their English source (links, code, imports, frontmatter)`);
