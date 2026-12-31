#!/usr/bin/env node
// Only the checked-in PageScan source is executable. Fixture entries are inert href attributes.
const { scanAnchors } = require('./lib/capture-page');
const BASE = 'https://fixture.invalid/';
const demo = ['/film.m3u8', './film.m3u8', '/photo.jpg', '/search?label=book.pdf', '/book.pdf', '/setup.apk'];

/** Read bounded synthetic data without printing input, even on JSON errors. */
async function fixture() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 256 * 1024) throw new Error();
    chunks.push(chunk);
  }
  const links = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!Array.isArray(links) || links.length > 4096 || links.some(link => typeof link !== 'string')) throw new Error();
  return links;
}

function decodedExtension(segment) {
  try {
    const tail = decodeURIComponent(segment);
    if (/[\/\\\x00-\x1f\x7f-\x9f?#]/.test(tail)) return null;
    return /\.([a-z0-9]+)$/i.exec(tail)?.[1].toLowerCase();
  } catch {
    return null;
  }
}

/** Explain production decisions with fixed labels. Never include page text or an address. */
function replay(links, rules) {
  const { max, visited, accepted, reports: emitted } = scanAnchors(links, BASE);
  const reports = new Map(emitted.map((url, i) => [url, i + 1]));
  const types = new Map(rules.flatMap(rule => rule.extensions.map(ext => [ext, rule])));
  const seen = new Set();
  const rows = links.map((href, index) => {
    const row = { row: index + 1, type: null, slot: null, installer: false };
    const result = reason => ({ ...row, reason });
    if (!visited.has(index)) return result('scan-limit');
    let url;
    try { url = new URL(href, BASE); } catch { return result('invalid'); }
    if (!['http:', 'https:'].includes(url.protocol)) return result('non-web');
    if (url.username || url.password) return result('invalid');
    if (url.href.length > 2048) return result('too-long');
    const ext = decodedExtension(url.pathname.split('/').at(-1));
    const rule = types.get(/\/watch\/m3u8\/?$/i.test(url.pathname) ? 'm3u8' : ext);
    if (rule) {
      row.type = rule.browser ?? rule.saved;
      row.installer = rule.installer === true;
    }
    if (!accepted.has(href)) {
      if (!rule) {
        let tail = url.search + url.hash;
        try { tail = decodeURIComponent(tail); } catch {}
        const suffix = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(tail)?.[1].toLowerCase();
        return result(types.get(suffix)?.anchor ? 'query-or-fragment-only' : 'unrecognized');
      }
      if (!rule.anchor) return result('excluded');
      return result('not-reported');
    }
    if (reports.has(url.href)) {
      if (seen.has(url.href)) return result('duplicate');
      seen.add(url.href);
      row.slot = reports.get(url.href);
      return result('reported');
    }
    return result(reports.size >= max ? 'report-limit' : 'not-reported');
  });
  return { reports: reports.size, rows };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--stdin')) {
    console.error('Usage: node scripts/capture-rules.js [--stdin]');
    process.exitCode = 2;
    return;
  }
  let links;
  try { links = args.length ? await fixture() : demo; } catch {
    console.error('Expected a JSON array of up to 4096 synthetic links (256 KiB maximum).');
    process.exitCode = 2;
    return;
  }
  const { FILE_RULES } = require('../constants/fileRegistry.ts');
  const report = replay(links, FILE_RULES);
  if (args.length) console.log(JSON.stringify(report));
  else console.table(report.rows);
}

main().catch(() => {
  console.error('Could not replay the checked-in scanner. Check the scanner template and file registry.');
  process.exitCode = 1;
});
