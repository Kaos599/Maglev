/** Calculate independent medians and observed ranges for transfer speed and time. */
export function appSeries(name, trials, rounds, speed, seconds) {
  if (trials.length !== rounds) throw Error('Incomplete comparison for ' + name);
  const values = [speed,seconds].map(read => {
    const v = trials.map(read).sort((a,b) => a-b);
    if (!v.every(n => Number.isFinite(n) && n > 0)) throw Error('Invalid transfer for ' + name);
    return {low:v[0], high:v.at(-1), mid:(v[Math.floor((rounds-1)/2)]+v[Math.floor(rounds/2)])/2};
  });
  return {name,values};
}

/** Each comparison uses the same units, including the CSV that records milliseconds. */
export function speedComparison({label,series}, rounds) {
  const columns = [
    ['speed','Speed','MiB/s',2,'Higher is faster'],
    ['time','Time','s',2,'Shorter is faster']
  ];
  const rows = [...series].sort((a,b) => b.values[0].mid - a.values[0].mid);
  if (!rows[0].name.startsWith('Maglev') || rows.some(r => r.values[1].mid < rows[0].values[1].mid))
    throw Error('Recheck the speed and elapsed leaders for ' + label);
  return matrix([{label,series:rows}],0,rounds,label,columns);
}

/** Expose each underlying median without requiring JS, hover or color. */
function matrix(sets, initial, n, label, columns) {
  const headings = columns.map(([,name,unit,,hint]) =>
    `<th scope="col" data-hint="${hint}" data-unit="${unit}">${name}${unit ? ' ('+unit+')' : ''}</th>`).join('');
  const tables = sets.map(({label,series}) => {
    const body = series.filter(r => r.key !== 'repeat').map(({name,values}) => {
      const cells = values.map(({low,high,mid},i) => {
        const digits = columns[i][3];
        const fmt = x => x.toLocaleString('en-US',{minimumFractionDigits:digits, maximumFractionDigits:digits});
        return `<td data-spread="${fmt(low)}–${fmt(high)}">${fmt(mid)}</td>`;
      });
      return `<tr><th scope="row">${name}</th>${cells.join('')}</tr>`;
    });
    return `<div class="table-scroll" tabindex="0" role="region" aria-label="${label}">
      <table class="cmp engine-matrix" data-benchmark-case><caption>${label} · median of ${n} runs</caption>
      <thead><tr><th scope="col">Client</th>${headings}</tr></thead>
      <tbody>${body.join('')}</tbody></table>
    </div>`;
  });
  return `<div class="explorer" data-initial="${initial}" data-rounds="${n}" aria-label="${label}" role="group">
    ${tables.join('\n')}
  </div>`;
}
