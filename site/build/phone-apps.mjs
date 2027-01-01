import { appSeries, speedComparison } from './engine-matrix.mjs';

const apps = ['Maglev','MDM','FluxDown'];
const fields = ['mib_s','seconds','cpu_ms','pss_mib','peak_senders','requests','excess_bytes'];
const rounds = 6;
const modes = ['16','32','Auto'];

/** Each app has to occupy each position twice, once per permutation. */
function rotation(rows,label) {
  const orders = new Set();
  for (let round = 1; round <= rounds; round++) {
    const trials = rows.filter(r => +r.round === round).sort((a,b) => a.order-b.order);
    if (trials.length !== apps.length || trials.some((r,i) => +r.order !== i+1) ||
        !apps.every(name => trials.some(r => r.app === name)))
      throw Error('Incomplete Android rotation in round ' + round);
    orders.add(trials.map(r => r.app).join('/'));
  }
  if (orders.size !== rounds) throw Error('Unbalanced Android app rotation');
  const series = apps.map(app => appSeries(app, rows.filter(t => t.app === app), rounds,
    r => +r.mib_s, r => +r.seconds));
  return {label,series};
}

function checkSettings(rows) {
  for (const mode of modes) {
    const trials = rows.filter(r => r.parts === mode);
    if (trials.length !== rounds || new Set(trials.map(t=>+t.round)).size !== rounds ||
        trials.some(t => t.app !== 'Maglev' || +t.order !== 1))
      throw Error('Invalid Maglev settings series for '+mode);
  }
}

/** The speed clock, Android memory and CPU window are different from native tests. */
export function phoneApps(rows,{followups,confirm}) {
  const total = apps.length*rounds;
  if ([rows,followups,confirm].some(group => group.length !== total))
    throw Error('Incomplete Android app study');
  for (const row of [...rows,...followups,...confirm]) {
    if (+row.file_mib !== 64 || row.sha256 !== rows[0].sha256 || !/^[a-f0-9]{64}$/.test(row.sha256) ||
        fields.some(field => !String(row[field] ?? '').trim() ||
          !Number.isFinite(+row[field]) || +row[field] < 0 || (field !== 'excess_bytes' && +row[field] === 0)) ||
        !['samples','round','order','requests','peak_senders','excess_bytes'].every(key => Number.isSafeInteger(+row[key])) ||
        +row.samples < 1 || +row.round < 1 || +row.round > rounds ||
        +row.peak_senders > +row.requests || Math.abs(row.mib_s * row.seconds - row.file_mib) > .01)
      throw Error('Invalid Android app measurement');
  }
  rotation(rows,'Initial settings');
  const second = rotation(confirm,'64 MiB file · 4 MiB/s per connection');
  checkSettings(followups);
  const speed = row => row.values[0].mid;
  const tested = speed(second.series[0]);
  const wins = confirm.filter(row => row.app === 'Maglev' && confirm.every(other =>
    +other.round !== +row.round || other.app === 'Maglev' || +row.seconds < +other.seconds)).length;
  if (wins !== 5 || second.series.slice(1).some(row => speed(row) >= tested))
    throw Error('Recheck the Android retest highlight');
  return `<section class="bench" id="phone-apps">
    <div class="bench-kicker">Android phone · 64 MiB</div>
    <h2>Maglev beat MDM and FluxDown in ${wins} of ${rounds} rounds</h2>
    <p>We chose 32 parts for Maglev after testing several settings. MDM and FluxDown kept their default settings. Each connection was capped at 4 MiB/s.</p>
    ${speedComparison(second,rounds)}
  </section>`;
}
