import fs from 'node:fs';
import { appSeries, speedComparison } from './engine-matrix.mjs';
import { autoMax, autoMaxDataset } from './auto-max.mjs';
import { phoneApps } from './phone-apps.mjs';

/** These checked-in measurement files contain only simple, unquoted fields. */
function samples(file) {
  const [header, ...lines] = fs.readFileSync(new URL(file, import.meta.url), 'utf8').trim().split(/\r?\n/);
  const keys = header.split(',');
  return lines.map(line => {
    const fields = line.split(',');
    if (fields.length !== keys.length) throw Error(`Invalid measurement in ${file}`);
    return Object.fromEntries(keys.map((key, i) => [key, fields[i]]));
  });
}

/** Require complete trials so an absent result can never become a zero. */
function median(rows, field, count) {
  const v = rows.map(row => row[field] ? Number(row[field]) : NaN).sort((a, b) => a - b);
  if (v.length !== count || !v.every(x => Number.isFinite(x) && x > 0))
    throw Error(`Expected ${count} positive ${field} measurements`);
  return (v[Math.floor((count - 1) / 2)] + v[Math.floor(count / 2)]) / 2;
}

const format = (n, digits) => n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Each plot has one zero baseline. Every bar has a visible text equivalent. */
function plot(title, rows, unit, digits, id = '') {
  const max = Math.max(...rows.map(([, n]) => n));
  return `<figure class="bench-plot ${id}">
    <figcaption>${title}</figcaption>
    <dl>${rows.map(([name, n]) => `<div${name.startsWith('Maglev') ? ' class="bench-us"' : ''}>
      <dt>${name}</dt><dd><span aria-hidden="true" style="--amount:${(100 * n / max).toFixed(3)}%"></span><b>${format(n, digits)} ${unit}</b></dd>
    </div>`).join('')}</dl>
  </figure>`;
}

/** Describe only downloadable trials with methods visible on this page. */
export function datasets(url, abs, creator) {
  const nativeMetrics = ['Speed (MiB/s)','Elapsed time (ms)','CPU time (ms)','Peak RSS (MiB)','Peak senders','HTTP requests','Extra bytes'];
  return [
    autoMaxDataset,
    ...[
      ['phone-apps','Android app speed, CPU time and memory on a physical phone',
        'Maglev at four parts, Mister Download Manager and FluxDown downloading a 64 MiB file over six rounds.'],
      ['phone-parts','Maglev connection settings on Android',
        'Six transfers at each of 16 parts, 32 parts and Auto.'],
      ['phone-confirm','Android app retest with Maglev at 32 parts',
        'Six rotated 64 MiB downloads per app with MDM and FluxDown unchanged.']
    ].map(([file,name,description]) => ['phone-apps',file,name,description,
      'Time from Start dispatch to complete server byte coverage. App process CPU ticks, in-transfer Android PSS and SHA-256 of each saved file.',
      ['Speed (MiB/s)','Elapsed time (s)','CPU time (ms)','App PSS (MiB)','Peak senders','Body requests','Extra bytes']]),
    ['app-http','apps-http','Android download speed test with Maglev, ADM and 1DM',
      'Maglev, ADM and 1DM each downloaded a 32 MiB file five times at default settings on an Android emulator. Each connection was capped at 4 MiB/s.',
      'Elapsed time from first post-tap GET to full server byte coverage. Saved files verified with SHA-256.',
      ['Transfer rate (MiB/s)','Server transfer time (s)','Peak senders','Server writes (bytes)','Body requests']],
    ['phone-memory','engine-android','Maglev and aria2-next memory usage on Android',
      '32 paired native engine runs across seven local HTTP workloads on Android.',
      'Peak resident memory from Android Toybox and elapsed time from launch to exit.',
      ['Peak RSS (MiB)','Elapsed time (s)']],
    ['recovery','engine-linux-arm64','HTTP download benchmarks against aria2, aria2-next, Mister and FluxDown',
      'Nine Linux ARM64 workloads with seven rounds each, including direct and interrupted downloads.',
      'Elapsed time from process launch to exit with independent file checks.',
      nativeMetrics],
  ].map(([section,file,name,description,measurementTechnique,variableMeasured]) => ({
    '@type':'Dataset', '@id':url+'#data-'+file, url:url+'#'+section, name, description,
    creator, measurementTechnique, variableMeasured,
    distribution: { '@type':'DataDownload', encodingFormat:'text/csv', contentUrl:abs('assets/'+file+'.csv') }
  }));
}

/** The full static scene remains available without JavaScript or motion. */
export function speedHero(download, intro, icon) {
  return `<div class="bench-hero">
    <div class="bench-kicker">Android download benchmarks · Selected results</div>
    <h1 id="page-title">What makes Maglev so <strong>blazingly fast?</strong></h1>
    <div class="express">
      <img width="1024" height="576" src="/maglev/assets/benchmark-train.webp" alt="" fetchpriority="high">
      <canvas id="speed-scene" width="512" height="288" hidden aria-hidden="true"></canvas>
      <button type="button" id="speed-motion" hidden aria-controls="speed-scene" aria-label="Pause animation">
        ${icon('pause','px motion-pause')}${icon('play','px motion-play')}
      </button>
    </div>
    <p class="bench-scope">${intro}</p>
    <div class="ctas">${download}<a class="btn" href="#guide-details">See results</a></div>
    <script defer src="/maglev/assets/speed-scene.js"></script>
  </div>`;
}

function phone() {
  const data = samples('../assets/engine-android.csv').filter(r => r.case === 'archive');
  if (data.length !== 8 || data.some(r => +r.mib !== 1024 ||
      data.filter(t => t.round === r.round && t.arm !== r.arm).length !== 1))
    throw Error('Incomplete 1 GiB memory comparison');
  const peak = arm => median(data.filter(r => r.arm === arm),'peak_rss_mib',4);
  const mag = peak('dev'), aria = peak('aria');
  if (mag >= aria) throw Error('Recheck the peak memory highlight');
  return `<section class="bench" id="phone-memory">
    <div class="bench-kicker">Android · 1 GiB</div>
    <h2>${Math.round(100*(1-mag/aria))}% less peak memory than aria2-next</h2>
    <div class="bench-split"><p>Both download engines used eight parts for the same file.</p>
    ${plot('Median peak memory · four runs per engine', [['Maglev',mag],['aria2-next',aria]], 'MiB',2)}</div>
  </section>`;
}

function recovery() {
  const runs = samples('../assets/engine-linux-arm64.csv');
  if (runs.length !== 441 || runs.some(r => r.exact !== 'true')) throw Error('Incomplete ARM64 file checks');
  const names = {dev:'Maglev',split1:'aria2 (1 MiB split)',aria:'aria2-next',mister:'MDM',aria2c:'aria2 (default split)',fluxdown:'FluxDown'};
  const times = Object.entries(names).map(([arm,label]) => [label,median(runs.filter(r => r.case === 'disconnect' && r.client === arm),'elapsed_ms',7)]);
  if (!times.slice(1).every(([,time]) => time > times[0][1]))
    throw Error('Recheck the interrupted transfer ranking');
  return `<section class="bench" id="recovery">
    <div class="bench-kicker">Linux · 16 MiB</div>
    <h2>Maglev finished in ${format(times[0][1],0)} ms despite a disconnect</h2>
    <div class="bench-split"><p>Maglev had the shortest total download time, including the time to reconnect.</p>
    ${plot('Median time for the full download · seven runs',times,'ms',1)}</div>
  </section>`;
}

function apps() {
  const names = ['Maglev','ADM','1DM'];
  const rows = samples('../assets/apps-http.csv');
  const clean = rows.length === names.length * 5 && new Set(rows.map(r => r.sha256)).size === 1 &&
    rows.every(r => /^[a-f0-9]{64}$/.test(r.sha256) && +r.payload_bytes === 32*1024*1024 &&
      +r.dispatch_to_coverage_s >= +r.seconds && +r.socket_bytes >= +r.payload_bytes &&
      Math.abs(+r.MiB_per_s * +r.seconds - 32) < 0.0001);
  if (!clean || new Set(rows.map(r => [r.app, r.round].join('/'))).size !== rows.length)
    throw Error('Invalid Android default settings trial');
  const series = names.map(name => appSeries(name, rows.filter(r => r.app === name), 5,
    r => +r.MiB_per_s, r => +r.seconds));
  const lead = i => Math.round(100 * (series[0].values[0].mid / series[i].values[0].mid - 1));
  if (lead(1) <= 0 || lead(2) <= 0) throw Error('Recheck the Android defaults comparison');
  return `<section class="bench" id="app-http">
    <div class="bench-kicker">Android emulator · 32 MiB</div>
    <h2>Maglev vs 1DM and ADM</h2>
    <p>At default settings, Maglev was <strong>${lead(2)}% faster than 1DM</strong> and <strong>${lead(1)}% faster than ADM</strong>. Each connection was capped at 4 MiB/s.</p>
    ${speedComparison({label:'32 MiB file · default settings',series},5)}
    <p class="bench-note">Compare features · <a href="/maglev/1dm-alternative">1DM+</a> · <a href="/maglev/adm-alternative">ADM</a> · <a href="/maglev/compare">All apps</a></p>
  </section>`;
}

export function benchmarks() {
  return `<section class="prose-sec" id="guide-details" aria-label="Download benchmarks">
    <div class="wrap bench-wrap">
      <div class="bench-highlights">
        <a href="#app-http"><strong>23% faster</strong><span>than 1DM and 7% faster than ADM<small>Android emulator · 32 MiB · Defaults</small></span></a>
        <a href="#auto-max"><strong>46% faster</strong><span>than FluxDown<small>Android emulator · 128 MiB · Max</small></span></a>
        <a href="#phone-apps"><strong>5 of 6</strong><span>rounds won against MDM and FluxDown<small>Android phone · 64 MiB · 32 parts</small></span></a>
      </div>
      <nav class="bench-nav" aria-label="Benchmark sections">
        <a href="#app-http">1DM &amp; ADM</a><a href="#auto-max">Auto vs Max</a><a href="#phone-apps">MDM &amp; FluxDown</a><a href="#phone-memory">Memory</a><a href="#recovery">Recovery</a>
      </nav>
      ${apps()}
      ${autoMax(samples('../assets/auto-max.csv'))}
      ${phoneApps(samples('../assets/phone-apps.csv'),{followups:samples('../assets/phone-parts.csv'),confirm:samples('../assets/phone-confirm.csv')})}
      ${phone()}
      ${recovery()}
      <div class="bench">
        <details><summary>Test details and data</summary>
          <p>We measured transfers from local servers and checked every saved file. Download the individual results as CSV files.</p>
          <p>Android emulator · <a href="/maglev/assets/auto-max.csv" download>128 MiB (preview)</a> · <a href="/maglev/assets/apps-http.csv" download>32 MiB at default settings</a></p>
          <p>Android phone · <a href="/maglev/assets/phone-apps.csv" download>Initial comparison</a> · <a href="/maglev/assets/phone-parts.csv" download>Connection settings</a> · <a href="/maglev/assets/phone-confirm.csv" download>64 MiB results</a></p>
          <p>Download engines · <a href="/maglev/assets/engine-android.csv" download>Android memory</a> · <a href="/maglev/assets/engine-linux-arm64.csv" download>Linux downloads</a></p>
        </details>
      </div>
      <script defer src="/maglev/assets/speed-explorer.js"></script>
    </div>
  </section>`;
}
