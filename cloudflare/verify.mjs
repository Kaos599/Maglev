import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const origin = new URL(process.argv[2]).origin;
assert.match(origin, /^https:\/\/maglev-static-preview\.[a-z0-9-]+\.workers\.dev$/);
const { hashes } = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const checks = Object.keys(hashes)
  .filter(file => file !== '_headers' && !/(^|\/)404\.html$/.test(file))
  .map(file => ['/maglev/' + file.replace(/(^|\/)index\.html$/, '').replace(/\.html$/, ''), file]);
for (const row of checks) row[0] = row[0].replace(/\/$/, '');
checks.push(['/maglev?utm_source=check', 'index.html'], ['/maglevx'], ['/maglev/missing-check'], ['/maglev/fdroid/repo/index-v1.jar']);

/** A new version can take a few seconds to reach the runner's nearest edge. */
async function verify(path, file) {
  const response = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
  const body = await response.arrayBuffer();
  assert.equal(response.status, file ? 200 : 404, path);
  if (!file) return;
  assert.equal(createHash('sha256').update(new Uint8Array(body)).digest('hex'), hashes[file], path);
  assert.match(response.headers.get('x-robots-tag') ?? '', /noindex/i, path);
  const policy = response.headers.get('cache-control') ?? '';
  if (file.startsWith('lists/') || file.endsWith('.html')) assert.match(policy, /max-age=0, must-revalidate/, path);
  if (file.startsWith('assets/')) assert.match(policy, /max-age=3600\b/, path);
}

for (let i = 0; i < checks.length; i += 6) {
  await Promise.all(checks.slice(i, i + 6).map(async ([path, file]) => {
    for (const wait of [0, 2000, 5000]) {
      await delay(wait);
      try { await verify(path, file); return; }
      catch (error) { if (wait === 5000) throw error; }
    }
  }));
}
console.log('Verified ' + checks.length + ' preview requests.');
