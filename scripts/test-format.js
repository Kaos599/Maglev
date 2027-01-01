#!/usr/bin/env node
// Byte and speed formatters must be total: never "undefined" or "NaN".
// Needs Node 22.18+ (runs the TypeScript source directly via type stripping).

const { execFileSync } = require('node:child_process');
const { registerHooks } = require('node:module');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

process.removeAllListeners('warning');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

async function translatedChecks() {
  // Install a fixture catalog before the copy modules bind, leaving the English checks unmocked.
  const catalog = {
    'units.bytes.megabytes': 'Mo {{n}}',
    'units.bytes.gigabytes': 'Go {{n}}',
    'units.speed.megabytes': 'Mo/s {{n}}',
    'units.estimated': '{{n}}~',
    'units.percent': '%{{n}}',
    'units.eta.minutes_one': '{{count}} minute',
    'units.eta.minutes_other': '{{count}} minutes',
    'units.eta.hourMinutes': '{{minutes}} in {{hours}}',
  };
  const sourceUrl = (name) => pathToFileURL(path.join(__dirname, '..', 'utils', 'i18n', name)).href;
  const sources = new Map([
    [sourceUrl('locale.ts'), "export const uiLocale = () => 'en'; export const formatLocale = () => 'de-DE';"],
    [sourceUrl('catalogs.ts'), `export * from '${sourceUrl('catalogs.ts')}?source'; export const catalogFor = () => (${JSON.stringify(catalog)});`],
  ]);
  registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      const source = sources.get(result.url);
      return source ? { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` } : result;
    },
  });
  const format = await import('../constants/format.ts');
  const rates = await import('../utils/rates.ts');
  const MB = 1024 ** 2;
  check('size uses the catalog order and locale decimal', format.formatBytes(1.5 * MB) === 'Mo 1,5');
  check('estimated size can move the marker', format.sizeLabel(1.5 * MB, false) === 'Mo 1,5~');
  check('compact size combines matching units', format.formatCompactAmount(MB, 2 * MB, '~') === 'Mo 1/~2,0');
  check('compact size retains differing units', format.formatCompactAmount(MB, 2 * 1024 * MB) === 'Mo 1/Go 2,0');
  check('speed retains precision with the locale decimal', format.formatSpeed(2 * MB) === 'Mo/s 2,00');
  check('percent uses the catalog order and locale decimal', format.formatProgressPercent(0.421) === '%42,1');
  check('ETA selects the appropriate plural form', rates.formatEta(60, null) === '1 minute' && rates.formatEta(120, null) === '2 minutes');
  check('ETA can reorder the hour and minute values', rates.formatEta(4800, null) === '20 minutes in 1 h');
  check('ETA hysteresis still recognizes the translated label', rates.formatEta(5000, '20 minutes in 1 h') === '20 minutes in 1 h');
}

async function englishChecks() {
  const { formatBytes, formatDecimalBytes, formatCompactAmount, formatEta, formatProgressPercent, formatSpeed, sizeLabel, streamBitrate } = await import('../constants/format.ts');
  const odd = [0, -1, 0.0039, 0.5, 0.999, 1, 1023, 1024, 4.1 * 1024, 1e6, 5e12, 1e15, 1e30, NaN, Infinity, -Infinity, undefined, null, '12'];
  for (const v of odd) {
    for (const [name, fn] of [['formatBytes', formatBytes], ['formatSpeed', formatSpeed]]) {
      const out = fn(v);
      check(`${name}(${String(v)}) is clean`, typeof out === 'string' && !/undefined|NaN|Infinity/.test(out), out);
    }
  }
  check('sub-byte speed reads 0 B/s', formatSpeed(0.0039) === '0 B/s', formatSpeed(0.0039));
  check('1 B', formatBytes(1) === '1 B');
  check('huge values clamp to TB', /TB$/.test(formatBytes(1e30)));
  // Whole numbers from 100 up: "412 MB", not "412.0 MB". Below 100 one decimal stays useful.
  check('412 MB has no decimal', formatBytes(412 * 1024 * 1024) === '412 MB');
  check('1.2 GB keeps one decimal', formatBytes(1.2 * 1024 ** 3) === '1.2 GB');
  check('45.5 MB keeps one decimal', formatBytes(45.5 * 1024 * 1024) === '45.5 MB');
  check('999.96 MB rolls up to 1.0 GB, never 1000 MB', formatBytes(1023.96 * 1024 * 1024) === '1.0 GB');
  // Speeds: 3 significant digits, and the unit moves up at 1000, so a speed is always 7-9 characters
  // ("62.5 MB/s", "125 MB/s", "0.98 MB/s") and the status line's speed slot can be 9 wide.
  const M = 1024 * 1024;
  const sp = [
    [0, '0 B/s'], [512, '512 B/s'], [999, '999 B/s'], [1000, '0.98 KB/s'], [4.1 * 1024, '4.10 KB/s'],
    [62.5 * 1024, '62.5 KB/s'], [250 * 1024, '250 KB/s'], [999.4 * 1024, '999 KB/s'], [1000 * 1024, '0.98 MB/s'],
    [2 * M, '2.00 MB/s'], [3.2 * M, '3.20 MB/s'], [9.996 * M, '10.0 MB/s'], [62.5 * M, '62.5 MB/s'], [99.96 * M, '100 MB/s'],
    [125 * M, '125 MB/s'], [625 * M, '625 MB/s'], [999.6 * M, '0.98 GB/s'], [1.25 * 1024 * M, '1.25 GB/s'],
  ];
  for (const [bps, want] of sp) check(`speed ${bps} B/s reads ${want}`, formatSpeed(bps) === want, formatSpeed(bps));
  let widest = 0;
  for (let e = 0; e <= 40; e += 0.01) widest = Math.max(widest, formatSpeed(2 ** e).length);
  check('no speed is wider than 9 characters', widest <= 9, String(widest));
  check('sizes keep their own format', formatBytes(3.2 * M) === '3.2 MB' && formatBytes(412 * M) === '412 MB');

  check('decimal sizes drop a trailing zero', formatDecimalBytes(1e9) === '1 GB');
  check('decimal sizes roll over before 1,000 MB', formatDecimalBytes(999.6e6) === '1 GB');
  check('exact and estimated sizes retain their English markers', sizeLabel(M, true) === '1.0 MB' && sizeLabel(M, false) === '~1.0 MB');
  check('compact size uses one shared unit', formatCompactAmount(M, 2 * M, '~') === '1/~2.0 MB');
  check('compact size keeps both different units', formatCompactAmount(M, 2 * 1024 * M) === '1 MB/2.0 GB');
  check('bitrate retains the English fallback and precision', streamBitrate(0) === 'Bitrate unknown' && streamBitrate(50) === '<1 kbps' && streamBitrate(512000) === '0.5 Mbps');
  check('percent has one decimal', formatProgressPercent(0.42) === '42.0%');
  check('compact ETA retains all English shapes', formatEta(-1) === '—' && formatEta(1.5) === '1.5s' && formatEta(303) === '5m 3s' && formatEta(3630) === '1h 0m');

  // "Saved to" names the folder the person picked, also while the file still sits in Maglev's own folder.
  const { savedToFolder } = await import('../utils/savedTo.ts');
  const staging = '/storage/emulated/0/Android/data/com.maglev/files/Download/Staging';
  check('Saved to: a folder written directly shows itself', savedToFolder('/storage/emulated/0/Torrents', undefined) === '/storage/emulated/0/Torrents');
  check('Saved to: a staged download shows where it is copied', savedToFolder(staging, '/storage/emulated/0/Torrents') === '/storage/emulated/0/Torrents');
  check('Saved to: a cloud folder never shows the staging folder', savedToFolder(staging, null) === 'The folder you picked');
  for (const screen of ['app/download/[id].tsx', 'app/torrent/[id].tsx']) {
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', screen), 'utf8');
    check(`${screen}: Saved to goes through savedToFolder`, /label=\{transfersCopy\.(?:downloadPage|torrentPage)\.savedTo\}\s+value=\{friendlyPath\(savedToFolder\(/.test(src));
  }
}

async function main() {
  if (process.argv.includes('--translated')) {
    await translatedChecks();
  } else {
    await englishChecks();
    execFileSync(process.execPath, [__filename, '--translated'], { stdio: 'inherit' });
  }
  if (failed) {
    console.error(`\n${failed} failed`);
    process.exit(1);
  }
  if (!process.argv.includes('--translated')) console.log('\nformat tests passed');
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
