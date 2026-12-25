#!/usr/bin/env node
// One job's share of the list: each link is read once by yt-dlp with the options Maglev's read uses, and the address
// chosen is asked for its first 64 KB. No cookies of anyone's, no sign-in, no impersonation, no proxy: a site that
// asks for one of those is recorded as such.
//   node probe.mjs <sites.json> <shard> <shards> <out folder> [site...]
// Env: YTDLP (the yt-dlp release file), PYTHON, QJS (optional).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chosenOption, fileAnswer, firstEntry, mediaInfo, readsPageAfter, readUrl, routeOf, ytdlpOptions } from './rules.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PLUGINS = path.join(HERE, '../../modules/maglev-engine/android/src/main/assets/yt-dlp-plugins');
const LIMIT_MS = 45_000;
const HEAD_BYTES = 64 * 1024;

const [listFile, shard, shards, outDir, ...only] = process.argv.slice(2);
const sites = JSON.parse(fs.readFileSync(listFile, 'utf8')).sites
  .filter((s, i) => (only.length ? only.includes(s.site) : i % Number(shards) === Number(shard)));
fs.mkdirSync(path.join(outDir, 'dumps'), { recursive: true });

function run(url) {
  const args = ['-I', process.env.YTDLP, '--ignore-config', '--no-cache-dir', '--ffmpeg-location', '/nonexistent',
    ...ytdlpOptions(url, { pluginDir: PLUGINS, qjs: process.env.QJS })];
  // A playlist test link would otherwise read every entry. One is enough to tell.
  if (!args.includes('--playlist-end')) args.push('--playlist-items', '1');
  args.push('--', url);
  return new Promise((resolve) => {
    const began = Date.now();
    const child = spawn(process.env.PYTHON || 'python3', args, { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    let size = 0;
    let err = '';
    let timedOut = false;
    child.stdout.on('data', (d) => { size += d.length; if (size < 40e6) out.push(d); });
    child.stderr.on('data', (d) => { err = (err + d).slice(-8000); });
    const timer = setTimeout(() => {
      timedOut = true;
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
    }, LIMIT_MS);
    child.on('close', (code) => {
      clearTimeout(timer);
      let raw = null;
      if (code === 0 && !timedOut) {
        try { raw = JSON.parse(Buffer.concat(out).toString('utf8')); } catch { err += '\nERROR: the answer was not JSON'; }
      }
      resolve({ raw, err, timedOut, ms: Date.now() - began });
    });
  });
}

/** Up to 64 KB of an address, then the connection is dropped. */
async function head(url, headers, range = `bytes=0-${HEAD_BYTES - 1}`) {
  if (!/^https?:/i.test(url ?? '')) return { ok: false, detail: 'not a web address' };
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 15_000);
  try {
    const res = await fetch(url, { headers: { ...headers, Range: range }, redirect: 'follow', signal: stop.signal });
    const chunks = [];
    let got = 0;
    const reader = res.body?.getReader();
    while (reader && got < HEAD_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
    }
    const type = res.headers.get('content-type') ?? '';
    return {
      status: res.status, type, cf: res.headers.get('cf-mitigated'), url: res.url,
      start: Buffer.concat(chunks).subarray(0, 8192).toString('utf8'),
      ok: (res.status === 200 || res.status === 206) && got > 0 && !/^text\/html/i.test(type),
      detail: `${res.status} ${type.split(';')[0]}`,
    };
  } catch (e) {
    return { ok: false, detail: stop.signal.aborted ? 'no answer in 15 s' : `can't connect (${e.cause?.code ?? e.name})` };
  } finally {
    stop.abort();
    clearTimeout(timer);
  }
}

const slim = (h) => ({ status: h.status, ok: h.ok, detail: h.detail });

/** yt-dlp's own pick from the same answer. */
function ytdlpPick(raw) {
  const top = raw.entries && !raw.formats && !raw.url ? raw.entries.find(Boolean) : raw;
  if (!top) return null;
  const f = top.requested_formats?.[0] ?? top;
  const url = f.url ?? f.manifest_url;
  if (!url) return null;
  const cookie = f.cookies ?? top.cookies;
  return { url, headers: { ...(f.http_headers ?? top.http_headers ?? {}), ...(cookie ? { Cookie: cookieHeader(cookie) } : {}) } };
}

// yt-dlp writes a format's cookies as Set-Cookie text; a request takes only the pairs.
const cookieHeader = (field) => field.split(';').map((p) => p.trim())
  .filter((p) => p.includes('=') && !/^(domain|path|expires|max-age|samesite)=/i.test(p)).join('; ');

const DROP = new Set(['automatic_captions', 'subtitles', 'heatmap', 'fragments', 'cookies', 'comments', '_format_sort_fields']);
const forDump = (raw) => JSON.parse(JSON.stringify(raw, (k, v) => (DROP.has(k) || /^(cookie|authorization)$/i.test(k) ? undefined : v)));

async function one(site, i) {
  const route = routeOf(site.url);
  const url = readUrl(site.url);
  const row = { ...site, route };
  if (route === 'share') return row;

  // A site that isn't on Maglev's list is first asked as a file, the way Add a link does it.
  if (route === 'unlisted' || route === 'stream') {
    const h = await head(url, { 'User-Agent': 'Maglev', 'Accept-Encoding': 'identity' }, 'bytes=0-0');
    row.asFile = h.status ? fileAnswer(h.status, h.type, h.cf, h.start, h.url) : 'no answer';
    row.asFileDetail = h.detail;
    row.readsPage = readsPageAfter(row.asFile, h.type, site.url);
  }

  const read = await run(url);
  row.ms = read.ms;
  row.timedOut = read.timedOut;
  row.error = read.err.split('\n').filter((l) => l.startsWith('ERROR:')).join('\n').slice(0, 600)
    || (read.raw ? '' : read.err.slice(-600));
  row.read = !!read.raw;
  const readsPage = !row.asFile || row.readsPage;
  fs.writeFileSync(path.join(outDir, 'dumps', `${shard}-${i}.json`), JSON.stringify({
    id: `${shard}-${i}`, site: site.site, url, ok: !!read.raw, stderr: read.err, raw: read.raw ? forDump(read.raw) : null,
  }));
  row.id = `${shard}-${i}`;
  if (!read.raw) return row;

  const own = ytdlpPick(read.raw);
  if (own) row.ytdlpAddress = slim(await head(own.url, own.headers));
  if (readsPage) {
    try {
      const info = mediaInfo(read.raw);
      const option = chosenOption(info);
      const part = option?.video ?? (info.photos[0] ? { url: info.photos[0].url, headers: {} } : null);
      if (part) {
        const cookie = firstEntry(read.raw).formats?.find((f) => f.url === part.url)?.cookies;
        const headers = { ...part.headers, ...(cookie ? { Cookie: cookieHeader(cookie) } : {}) };
        row.maglevAddress = part.url === own?.url ? row.ytdlpAddress : slim(await head(part.url, headers));
        row.fetchedUrl = part.url;
      }
    } catch (e) {
      row.rulesError = String(e.message ?? e).slice(0, 200);
    }
  }
  return row;
}

const rows = [];
for (let i = 0; i < sites.length; i++) {
  let row;
  try {
    row = await one(sites[i], i);
  } catch (e) {
    row = { ...sites[i], testError: String(e.message ?? e).slice(0, 300) };
  }
  rows.push(row);
  console.log(`${i + 1}/${sites.length} ${row.site}: ${row.read ? 'read' : row.route === 'share' ? 'share link' : 'failed'}`);
  fs.writeFileSync(path.join(outDir, `probe-${shard}.json`), JSON.stringify(rows));
}
