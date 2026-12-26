#!/usr/bin/env node
// Snapshot GitHub release APK download counts per tag and per ABI.
// Pure Node 22+, zero dependencies.
// Usage:
//   node scripts/snapshot-release-downloads.mjs
//   node scripts/snapshot-release-downloads.mjs --file releases-with-counts.json
//   node scripts/snapshot-release-downloads.mjs --help

import fs from 'node:fs';

const API_URL = 'https://api.github.com/repos/Kaos599/Maglev/releases';
const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'universal'];

function printHelp() {
  console.log([
    'Usage: node scripts/snapshot-release-downloads.mjs [options]',
    '',
    'Prints an approximate snapshot of currently public Maglev GitHub release',
    'APK downloads as a Markdown table + JSON summary per tag and ABI.',
    'Totals include APKs with unknown ABIs and prereleases, but exclude drafts.',
    'Two GitHub scans detect differing release lists, but cannot guarantee an atomic snapshot.',
    'Duplicate releases are counted once, using the first occurrence in each input.',
    'Repeated asset IDs or filenames within a release are rejected.',
    'Local releases must include boolean draft and prerelease flags.',
    '',
    'Options:',
    '  --file <path>   Read releases JSON from a local file instead of GitHub API',
    '  --help, -h      Show this help message',
  ].join('\n'));
}

function detectAbi(name) {
  const s = String(name || '').toLowerCase();
  for (const abi of ABIS) {
    const re = new RegExp(`[-_]${abi.replace(/[-_]/g, '[-_]')}\\.apk$`, 'i');
    if (re.test(s)) return abi;
  }
  return null;
}

function summarize(releases) {
  const list = releases.filter((r) => !r.draft);

  const totals = { 'arm64-v8a': 0, 'armeabi-v7a': 0, x86_64: 0, universal: 0, total: 0 };
  const rows = [];

  for (const r of list) {
    const counts = { 'arm64-v8a': 0, 'armeabi-v7a': 0, x86_64: 0, universal: 0, total: 0 };
    let hasApk = false;
    for (const a of r.assets) {
      if (!a || typeof a.name !== 'string' || !/\.apk$/i.test(a.name)) continue;
      hasApk = true;
      const n = a.download_count;
      const abi = detectAbi(a.name);
      if (abi) {
        counts[abi] += n;
        totals[abi] += n;
      }
      counts.total += n;
      totals.total += n;
    }
    if (!hasApk) continue;
    rows.push({
      tag: String(r.tag_name || ''),
      published_at: String(r.published_at || '').slice(0, 10),
      prerelease: Boolean(r.prerelease),
      ...counts,
    });
  }

  return { generated_at: new Date().toISOString().slice(0, 10), rows, totals };
}

function renderMarkdown(summary) {
  const header = '| Tag | Published | arm64-v8a | armeabi-v7a | x86_64 | universal | Total |';
  const sep = '| --- | --- | ---: | ---: | ---: | ---: | ---: |';
  const body = summary.rows.map((r) => {
    const tag = r.prerelease ? `${r.tag} (pre)` : r.tag;
    return `| ${tag} | ${r.published_at} | ${r['arm64-v8a']} | ${r['armeabi-v7a']} | ${r.x86_64} | ${r.universal} | ${r.total} |`;
  });
  const t = summary.totals;
  const totalRow = `| **Total** | — | **${t['arm64-v8a']}** | **${t['armeabi-v7a']}** | **${t.x86_64}** | **${t.universal}** | **${t.total}** |`;
  return [header, sep, ...body, totalRow].join('\n');
}

function validateReleases(data, fromApi) {
  if (!Array.isArray(data)) throw new Error('Expected an array of releases');
  const ids = new Map();
  const tags = new Map();
  const releases = [];
  for (const release of data) {
    if (!release || typeof release.tag_name !== 'string' || !release.tag_name.trim() ||
        !Array.isArray(release.assets) ||
        (release.id != null && (!Number.isSafeInteger(release.id) || release.id <= 0)) ||
        (fromApi && release.id == null) ||
        typeof release.draft !== 'boolean' || typeof release.prerelease !== 'boolean') {
      throw new Error('Invalid release: expected a tag, assets and valid identity and visibility');
    }
    const assetIds = new Set();
    const assetNames = new Set();
    for (const asset of release.assets) {
      if (!asset || typeof asset.name !== 'string' || !asset.name ||
          (asset.id != null && (!Number.isSafeInteger(asset.id) || asset.id <= 0)) ||
          (/\.apk$/i.test(asset.name) && (!Number.isSafeInteger(asset.download_count) || asset.download_count < 0))) {
        throw new Error(`Invalid release asset or APK download count for ${release.tag_name}`);
      }
      if ((asset.id != null && assetIds.has(asset.id)) || assetNames.has(asset.name)) {
        throw new Error(`Duplicate release asset for ${release.tag_name}: ${asset.name}`);
      }
      if (asset.id != null) assetIds.add(asset.id);
      assetNames.add(asset.name);
    }
    const tag = release.tag_name;
    const id = release.id;
    if ((id != null && ids.has(id) && ids.get(id) !== tag) ||
        (tags.has(tag) && id != null && tags.get(tag) != null && tags.get(tag) !== id)) {
      throw new Error(`Conflicting release identity for ${tag}`);
    }
    if (id != null) ids.set(id, tag);
    if (tags.has(tag)) {
      if (tags.get(tag) == null && id != null) tags.set(tag, id);
      continue;
    }
    tags.set(tag, id);
    releases.push(release);
  }
  return releases;
}

async function fetchReleaseScan() {
  const releases = [];
  // Ask for the next page until GitHub returns an empty page, including after a short page.
  for (let page = 1; page <= 10000; page++) {
    const url = `${API_URL}?per_page=100&page=${page}`;
    const res = await fetch(url, {
      redirect: 'error',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'maglev-snapshot-release-downloads',
      },
    });
    if (!res.ok) throw new Error(`GitHub API returned HTTP ${res.status} on page ${page}`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error(`Expected an array of releases on page ${page}`);
    if (!data.length) return validateReleases(releases, true);
    releases.push(...data);
  }
  throw new Error('GitHub API pagination exceeded 10000 pages');
}

async function loadReleases(filePath) {
  if (filePath) return validateReleases(JSON.parse(fs.readFileSync(filePath, 'utf8')), false);
  const first = await fetchReleaseScan();
  const second = await fetchReleaseScan();
  const identity = (list) => JSON.stringify(list.map((r) => [r.id, r.tag_name, r.draft, r.prerelease]));
  if (identity(first) !== identity(second)) {
    throw new Error('GitHub release list changed during pagination; try again');
  }
  return second;
}

async function main() {
  const args = process.argv.slice(2);
  let filePath = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      printHelp();
      return;
    }
    if (arg === '--file') {
      filePath = args[++i];
      if (!filePath) throw new Error('--file requires a path');
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }

  const releases = await loadReleases(filePath);
  const summary = summarize(releases);
  console.log(renderMarkdown(summary));
  console.log('');
  console.log('```json');
  console.log(JSON.stringify(summary, null, 2));
  console.log('```');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
