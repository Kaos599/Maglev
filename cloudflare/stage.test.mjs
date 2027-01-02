import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, truncateSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync, sign } from 'node:crypto';
import { stage } from './stage.mjs';

const keys = generateKeyPairSync('ec', { namedCurve: 'P-256' });
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'maglev-cf-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const src = join(root, 'site'), dest = join(root, 'out');
  mkdirSync(join(src, 'docs'), { recursive: true });
  mkdirSync(join(src, 'lists'));
  mkdirSync(join(src, 'fdroid'));
  writeFileSync(join(src, 'index.html'), 'landing');
  writeFileSync(join(src, '404.html'), 'missing page');
  writeFileSync(join(src, 'docs', '404.html'), 'missing docs');
  writeFileSync(join(src, 'docs', 'index.html'), 'docs');
  const body = Buffer.from('{"serial":42}\n');
  writeFileSync(join(src, 'lists', 'sources.json'), body);
  writeFileSync(join(src, 'lists', 'sources.json.sig'), sign('sha256', body, keys.privateKey).toString('base64'));
  writeFileSync(join(src, 'fdroid', 'big.apk'), 'exclude');
  return { root, src, dest, key: keys.publicKey };
}

test('copies the complete site and signed bytes, excludes F-Droid, adds preview noindex', t => {
  const f = fixture(t); const result = stage(f.src, f.dest, f.key);
  assert.equal(readFileSync(join(f.dest, 'index.html'), 'utf8'), 'landing');
  assert.equal(readFileSync(join(f.dest, 'docs', 'index.html'), 'utf8'), 'docs');
  for (const name of ['sources.json', 'sources.json.sig']) assert.deepEqual(readFileSync(join(f.dest, 'lists', name)), readFileSync(join(f.src, 'lists', name)));
  assert.equal(existsSync(join(f.dest, 'fdroid')), false);
  assert.match(readFileSync(join(f.dest, '_headers'), 'utf8'), /X-Robots-Tag: noindex/);
  assert.equal(result.serial, 42);
});

test('rejects missing docs and altered signed bytes before creating output', t => {
  const f = fixture(t); rmSync(join(f.src, 'docs'), { recursive: true });
  assert.throws(() => stage(f.src, f.dest, f.key), /docs/); assert.equal(existsSync(f.dest), false);
  mkdirSync(join(f.src, 'docs')); writeFileSync(join(f.src, 'docs', 'index.html'), 'docs');
  writeFileSync(join(f.src, 'docs', '404.html'), 'missing docs');
  writeFileSync(join(f.src, 'lists', 'sources.json'), '{}');
  assert.throws(() => stage(f.src, f.dest, f.key), /signature/); assert.equal(existsSync(f.dest), false);
});

test('rejects symlinks and oversize files', t => {
  const f = fixture(t); symlinkSync('/etc/passwd', join(f.src, 'link'));
  assert.throws(() => stage(f.src, f.dest, f.key), /unsafe|symlink/i);
  rmSync(join(f.src, 'link')); writeFileSync(join(f.src, 'big'), ''); truncateSync(join(f.src, 'big'), 25 * 1024 * 1024 + 1);
  assert.throws(() => stage(f.src, f.dest, f.key), /size|large/i);
  assert.equal(existsSync(f.dest), false);
});

test('refuses existing or overlapping destinations and conflicting preview headers', t => {
  const f = fixture(t); mkdirSync(f.dest); writeFileSync(join(f.dest, 'keep'), 'keep');
  assert.throws(() => stage(f.src, f.dest, f.key));
  assert.equal(readFileSync(join(f.dest, 'keep'), 'utf8'), 'keep');
  assert.throws(() => stage(f.src, join(f.src, 'nested'), f.key), /overlap/i);
  writeFileSync(join(f.src, '_headers'), 'existing');
  assert.throws(() => stage(f.src, join(f.root, 'other'), f.key), /headers/i);
});

test('rejects more than 20,000 files', t => {
  const f = fixture(t); mkdirSync(join(f.src, 'many'));
  for (let i = 0; i < 20000; i++) writeFileSync(join(f.src, 'many', String(i)), '');
  assert.throws(() => stage(f.src, f.dest, f.key), /count|many/i);
  assert.equal(existsSync(f.dest), false);
});

test('stable assets get a bounded browser lifetime, pages and signed files revalidate', t => {
  const f = fixture(t);
  stage(f.src, f.dest, f.key, 'preview');
  const headers = readFileSync(join(f.dest, '_headers'), 'utf8');
  assert.match(headers, /\/maglev\/assets\/\*\n  Cache-Control: public, max-age=3600/);
  assert.doesNotMatch(headers, /immutable|\/maglev\/lists/);
  assert.throws(() => stage(f.src, join(f.root, 'typo'), f.key, 'prod'), /target/);
});

test('rejects production staging and asset routing files', t => {
  const f = fixture(t);
  assert.throws(() => stage(f.src, f.dest, f.key, 'production'), /preview/);
  writeFileSync(join(f.src, '_redirects'), '/maglev /other 301');
  assert.throws(() => stage(f.src, f.dest, f.key), /_redirects/);
  assert.equal(existsSync(f.dest), false);
});

test('Pages only publishes a verified preview, never a route or production upload', () => {
  const config = JSON.parse(readFileSync(new URL('wrangler.jsonc', import.meta.url), 'utf8'));
  assert.equal(config.name, 'maglev-static-preview');
  assert.equal(config.assets.base_path, '/maglev');
  assert.equal(config.assets.html_handling, 'drop-trailing-slash');
  assert.equal(config.assets.not_found_handling, '404-page');
  assert.equal(config.preview_urls, false);
  for (const field of ['route', 'routes', 'main']) assert.ok(!(field in config));
  const workflow = readFileSync(new URL('../.github/workflows/pages.yml', import.meta.url), 'utf8');
  const deploy = workflow.slice(workflow.indexOf('      - name: Stage Cloudflare preview'));
  assert.match(deploy, /github.ref == 'refs\/heads\/main'/);
  assert.match(deploy, /steps.links.outcome == 'success'/);
  assert.match(deploy, /stage.mjs _site preview[\s\S]*deploy --config cloudflare\/wrangler.jsonc[\s\S]*verify.mjs/);
  assert.doesNotMatch(deploy, /production/i);
});

test('only the public preview assets allow credential-free cross-origin reads', t => {
  const f = fixture(t);
  stage(f.src, f.dest, f.key);
  const rules = readFileSync(join(f.dest, '_headers'), 'utf8').trim().split('\n\n');
  assert.deepEqual(rules.filter(rule => /access-control/i.test(rule)), [
    '/maglev/assets/*\n  Cache-Control: public, max-age=3600\n  Access-Control-Allow-Origin: *',
  ]);
});

test('missing error templates prevent a preview with blank error pages', t => {
  const f = fixture(t);
  rmSync(join(f.src, 'docs', '404.html'));
  assert.throws(() => stage(f.src, f.dest, f.key), /docs\/404/);
  assert.equal(existsSync(f.dest), false);
});
