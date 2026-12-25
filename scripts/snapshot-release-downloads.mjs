#!/usr/bin/env node
// Snapshot GitHub release APK download counts per tag and per ABI.
// Pure Node 22+, zero dependencies.
// Usage:
//   node scripts/snapshot-release-downloads.mjs
//   node scripts/snapshot-release-downloads.mjs --file scripts/fixtures/site/releases.json
//   node scripts/snapshot-release-downloads.mjs --help

import fs from 'node:fs';

const API_URL = 'https://api.github.com/repos/Kaos599/Maglev/releases?per_page=10';
const ABIS = ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'universal'];

function printHelp() {
  console.log([
    'Usage: node scripts/snapshot-release-downloads.mjs [options]',
    '',
    'Fetches Maglev GitHub releases and prints a Markdown table + JSON summary',
    'of APK download counts per release tag and per ABI.',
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
  const list = Array.isArray(releases)
    ? releases.filter((r) => r && !r.draft && Array.isArray(r.assets))
    : [];

  const totals = { 'arm64-v8a': 0, 'armeabi-v7a': 0, x86_64: 0, universal: 0, total: 0 };
  const rows = [];

  for (const r of list) {
    const counts = { 'arm64-v8a': 0, 'armeabi-v7a': 0, x86_64: 0, universal: 0, total: 0 };
    let hasApk = false;
    for (const a of r.assets) {
      if (!a || typeof a.name !== 'string' || !/\.apk$/i.test(a.name)) continue;
      hasApk = true;
      const n = typeof a.download_count === 'number' && Number.isFinite(a.download_count) && a.download_count > 0
        ? a.download_count
        : 0;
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

async function loadReleases(filePath) {
  if (filePath) {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  }
  const res = await fetch(API_URL, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'maglev-snapshot-release-downloads',
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub API returned HTTP ${res.status}`);
  }
  return res.json();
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
