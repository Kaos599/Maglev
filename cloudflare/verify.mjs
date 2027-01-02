import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

/** Verify every public file, including 404 templates, separately from nonexistent URLs. */
export function previewChecks(hashes) {
  for (const file of ['index.html', '404.html', 'docs/index.html', 'docs/404.html', 'lists/sources.json', 'lists/sources.json.sig']) {
    assert.ok(hashes[file], 'missing ' + file);
  }
  const paths = new Set();
  const checks = [];
  for (const [file, sha256] of Object.entries(hashes)) {
    if (file === '_headers') continue;
    const slug = file.replace(/(^|\/)index\.html$/, '').replace(/\.html$/, '');
    const path = ('/maglev/' + slug.split('/').map(encodeURIComponent).join('/')).replace(/\/$/, '');
    assert.ok(!paths.has(path), 'duplicate public path ' + path);
    paths.add(path);
    checks.push({ path, file, status: 200, sha256 });
  }
  // Cloudflare resolves an unknown URL to the closest ancestor's 404.html.
  const errors = checks.filter(({ file }) => /(^|\/)404\.html$/.test(file));
  checks.push(
    ...errors.map(({ path, file, sha256 }) => ({ path: path.replace(/404$/, 'missing-check'), file, sha256, status: 404 })),
    { path: '/maglev?utm_source=check', file: 'index.html', status: 200, sha256: hashes['index.html'] },
    { path: '/maglev/?utm_source=check', location: '/maglev?utm_source=check', status: 307 },
    { path: '/maglev/docs/', location: '/maglev/docs', status: 307 },
    { path: '/maglevx', status: 404 },
    { path: '/maglev/fdroid/repo/index-v1.jar', status: 404, file: '404.html', sha256: hashes['404.html'] },
  );
  return checks;
}

/** A rejected redirect must never silently turn into a successful response on another host. */
export function checkResponse(check, response) {
  assert.equal(response.status, check.status, 'HTTP status');
  if (check.location) assert.equal(response.location, check.location, 'redirect location');
  assert.ok(!response.allowCredentials, 'unexpected CORS credentials');
  const publicAsset = check.file?.startsWith('assets/');
  if (!publicAsset) assert.ok(!response.allowOrigin, 'unexpected CORS outside assets');
  if (!check.file) return;
  assert.equal(response.sha256, check.sha256, 'asset hash');
  assert.match(response.robots, /\bnoindex\b/i, 'preview robots');
  if (check.file.endsWith('.html')) assert.match(response.contentType, /^text\/html\b/i, 'HTML type');
  if (check.file.startsWith('lists/') || check.file.endsWith('.html')) {
    assert.match(response.cacheControl, /max-age=0, must-revalidate/, 'revalidation');
  }
  if (publicAsset) {
    assert.match(response.cacheControl, /max-age=3600\b/, 'asset caching');
    assert.equal(response.allowOrigin, '*', 'public asset CORS');
  }
}

/** A new version can take a few seconds to reach the runner's nearest edge. */
async function verify(origin, check) {
  const waits = [0, 2000, 5000];
  for (const [index, wait] of waits.entries()) {
    if (wait) await delay(wait);
    const row = { path: check.path, file: check.file, attempts: index + 1 };
    try {
      const response = await fetch(origin + check.path, {
        headers: { Origin: 'https://harshdayal.dev' },
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      });
      row.status = response.status;
      row.location = response.headers.get('location');
      row.allowOrigin = response.headers.get('access-control-allow-origin');
      row.allowCredentials = response.headers.get('access-control-allow-credentials');
      row.cacheControl = response.headers.get('cache-control') ?? '';
      row.contentType = response.headers.get('content-type') ?? '';
      row.robots = response.headers.get('x-robots-tag') ?? '';
      row.sha256 = createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex');
      checkResponse(check, row);
      return row;
    } catch (error) {
      if (index === waits.length - 1) return { ...row, error: error.message };
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , url, manifest, report] = process.argv;
  assert.match(url, /^https:\/\/maglev-static-preview\.[a-z0-9-]+\.workers\.dev\/?$/);
  const origin = new URL(url).origin;
  const checks = previewChecks(JSON.parse(readFileSync(manifest, 'utf8')).hashes);
  if (report) writeFileSync(report, '', { flag: 'wx' });
  let failures = 0;
  for (let i = 0; i < checks.length; i += 6) {
    const rows = await Promise.all(checks.slice(i, i + 6).map(check => verify(origin, check)));
    if (report) appendFileSync(report, rows.map(row => JSON.stringify(row) + '\n').join(''));
    for (const row of rows) {
      if (!row.error) continue;
      console.error(row.path, row.status, row.error);
      failures++;
    }
    if (failures >= 20) throw new Error('Stopped after repeated preview failures');
  }
  assert.equal(failures, 0, 'failed preview checks');
  console.log('Verified ' + checks.length + ' preview requests.');
}
