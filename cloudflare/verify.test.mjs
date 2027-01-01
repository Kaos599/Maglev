import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { previewChecks, checkResponse } from './verify.mjs';

const sha = createHash('sha256').update('expected').digest('hex');
const files = ['index.html', '404.html', 'docs/index.html', 'docs/404.html', 'docs/fr/404.html', 'docs/fr/intro.html', 'llms.txt',
  'lists/sources.json', 'lists/sources.json.sig', '_headers'];
const manifest = Object.fromEntries(files.map(file => [file, sha]));

test('checks every uploaded asset, including error documents, at its mounted path', () => {
  const checks = previewChecks(manifest);
  assert.deepEqual(checks.slice(0, files.length - 1).map(check => check.path), [
    '/maglev', '/maglev/404', '/maglev/docs', '/maglev/docs/404', '/maglev/docs/fr/404', '/maglev/docs/fr/intro',
    '/maglev/llms.txt', '/maglev/lists/sources.json', '/maglev/lists/sources.json.sig',
  ]);
  assert.ok(checks.some(check => check.path === '/maglev/fdroid/repo/index-v1.jar' && check.status === 404));
  assert.ok(checks.some(check => check.path === '/maglevx' && check.status === 404));
  assert.throws(() => previewChecks({}), /missing/);
  assert.throws(() => previewChecks({ ...manifest, 'docs.html': sha }), /duplicate/);
});

test('requires the expected bytes, cache policy and noindex on preview pages', () => {
  const check = previewChecks(manifest)[0];
  const response = { status: 200, sha256: sha, robots: 'noindex', cacheControl: 'public, max-age=0, must-revalidate', contentType: 'text/html; charset=utf-8' };
  checkResponse(check, response);
  for (const override of [{ status: 301 }, { sha256: 'wrong' }, { robots: 'index' }, { cacheControl: 'max-age=900' }, { contentType: 'text/plain' }]) {
    assert.throws(() => checkResponse(check, { ...response, ...override }));
  }
});

test('rejects soft 404s, redirects to the origin hostname and lost query strings', () => {
  const checks = previewChecks(manifest);
  const missing = checks.find(check => check.status === 404);
  assert.throws(() => checkResponse(missing, { status: 200 }));
  const slash = checks.find(check => check.path === '/maglev/?utm_source=check');
  const response = { status: 307, location: '/maglev?utm_source=check' };
  checkResponse(slash, response);
  assert.throws(() => checkResponse(slash, { ...response, allowOrigin: '*' }));
  assert.throws(() => checkResponse(missing, { status: 404, allowCredentials: 'true' }));
  for (const location of ['/maglev', 'https://example.workers.dev/maglev?utm_source=check']) {
    assert.throws(() => checkResponse(slash, { ...response, location }));
  }
});

test('asset requests require anonymous CORS and signed lists stay same-origin', () => {
  const asset = { status: 200, sha256: sha, file: 'assets/fonts/inter-400.woff2' };
  const response = { status: 200, sha256: sha, robots: 'noindex', cacheControl: 'public, max-age=3600', allowOrigin: '*' };
  checkResponse(asset, response);
  assert.throws(() => checkResponse(asset, { ...response, allowOrigin: null }));
  assert.throws(() => checkResponse(asset, { ...response, allowCredentials: 'true' }));
  const list = { ...asset, file: 'lists/sources.json' };
  assert.throws(() => checkResponse(list, { ...response, cacheControl: 'public, max-age=0, must-revalidate' }));
});

test('missing pages serve their nearest noindex error document with status 404', () => {
  const checks = previewChecks(manifest);
  for (const dir of ['', 'docs/', 'docs/fr/']) {
    const check = checks.find(row => row.path === '/maglev/' + dir + 'missing-check');
    assert.equal(check.file, dir + '404.html');
    const response = { status: 404, sha256: sha, robots: 'noindex', contentType: 'text/html', cacheControl: 'public, max-age=0, must-revalidate' };
    checkResponse(check, response);
    for (const override of [{ status: 200 }, { sha256: 'empty' }, { robots: '' }, { contentType: 'text/plain' }]) {
      assert.throws(() => checkResponse(check, { ...response, ...override }));
    }
  }
});
