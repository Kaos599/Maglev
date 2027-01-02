import { createHash } from 'node:crypto';
import { appSeries, speedComparison } from './engine-matrix.mjs';

const clients = [
  ['a','Maglev Auto'], ['m','Maglev Max'], ['d','MDM'], ['f','FluxDown']
];
export const autoMaxDataset = [
  'auto-max','auto-max','Maglev Auto and Max on Android',
  'Android emulator tests with Maglev, MDM and FluxDown.',
  'Transfer time from the start signal until the server sent the whole file. Each saved file passed SHA-256.',
  ['Speed (MiB/s)','Time (ms)','CPU time (ms)','CPU per GiB (ms/GiB)','Peak senders','Requests','Extra bytes (B)']
];

/** The digest binds the page to the full, independently replayed rotation, including warmups. */
export function autoMax(rows) {
  const csv = [Object.keys(rows[0] ?? {}), ...rows.map(Object.values)].map(r => r.join(',')).join('\n')+'\n';
  if (rows.length !== 114 || createHash('sha256').update(csv).digest('hex') !== '76b3d98822a2bc7869d52eb3d8fb95863fbbd7dd7527e9e2c36a5de39e654c42')
    throw Error('Recheck all Android receipts before replacing the Auto and Max results');
  const measured = rows.filter(r => r.mode === 'confirm' && r.case === 'tight');
  const series = clients.map(([key,name]) => appSeries(name, measured.filter(r => r.app === key),
    6, r => +r.mibs, r => +r.ms / 1000));
  const [auto,max,mdm,flux] = series.map(r => r.values[0].mid);
  if (max <= auto || auto <= Math.max(mdm,flux) || series.some(r => r.values[0].mid > max))
    throw Error('Recheck the 128 MiB comparison');
  const lead = Math.round(100 * (max / flux - 1));
  return `<section class="bench" id="auto-max">
    <div class="bench-kicker">Android emulator · 128 MiB</div>
    <h2>Maglev Max was ${lead}% faster than FluxDown</h2>
    <p>Auto, the default, chooses how many parts to download at once. For Max, we chose 32 parts. Each connection had a 2 MiB/s limit.</p>
    ${speedComparison({label:'128 MiB file · 2 MiB/s per connection',series},6)}
  </section>`;
}
