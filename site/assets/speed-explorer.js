// The source tables and download links remain useful without JavaScript.
(() => {
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  /** Keep the metric selected when the reader changes the file or connection count. */
  function enhance(group) {
    const tables = [...group.querySelectorAll('[data-benchmark-case]')];
    const headings = [...tables[0].querySelectorAll('th[data-unit]')];
    const controls = element('div', '', 'explorer-controls');
    const picker = element('label', 'Test');
    const select = element('select');
    tables.forEach(t => select.add(new Option(t.caption.textContent)));
    picker.append(select);
    const metrics = element('div', '', 'metric-choices');
    metrics.setAttribute('role','group');
    metrics.setAttribute('aria-label','Compare by');
    const plot = element('figure', '', 'bench-plot measured');
    plot.setAttribute('aria-live','polite');
    plot.setAttribute('aria-atomic','true');
    const spread = element('label', '', 'range-toggle');
    const check = element('input');
    check.type = 'checkbox';
    check.title = 'Minimum and maximum across runs';
    spread.append(check, 'Show range');
    let index = Number(group.dataset.initial);
    const buttons = headings.map((heading,i) => {
      const button = element('button',heading.textContent.split(' (')[0]);
      button.type = 'button';
      button.addEventListener('click',() => { index = i; render(); });
      metrics.append(button);
      return button;
    });

    function render() {
      const table = tables[select.selectedIndex];
      const {unit,hint} = headings[index].dataset;
      const caption = element('figcaption',hint+' · median of '+group.dataset.rounds+' runs');
      const list = element('dl');
      const rows = [...table.tBodies[0].rows];
      const number = row => Number(row.cells[index+1].textContent.replaceAll(',',''));
      if (tables.length === 1) {
        const direction = index === 0 || index === 4 ? -1 : 1;
        rows.sort((a,b) => direction * (number(a)-number(b)));
      }
      const values = rows.map(number);
      const maximum = Math.max(1,...values);
      buttons.forEach((b,i) => b.setAttribute('aria-pressed',String(i === index)));
      rows.forEach((row,i) => {
        const label = row.cells[0].textContent;
        const cell = row.cells[index+1];
        const item = element('div','',label.startsWith('Maglev') ? 'bench-us' : '');
        const bar = element('span');
        bar.setAttribute('aria-hidden','true');
        bar.style.setProperty('--amount',(100*values[i]/maximum)+'%');
        const value = element('dd');
        const suffix = unit ? ' '+unit : '';
        value.append(bar,element('b',cell.textContent+suffix));
        if (check.checked) value.append(element('small','Range '+cell.dataset.spread+suffix));
        item.append(element('dt',label),value);
        list.append(item);
      });
      plot.replaceChildren(caption,list);
    }

    select.addEventListener('change',render);
    check.addEventListener('change',render);
    if (tables.length > 1) controls.append(picker);
    controls.append(metrics,spread);
    render();
    group.prepend(controls,plot);
    // Only retire the fallback and its keyboard stop once the chart is usable.
    for (const table of tables) table.closest('.table-scroll').hidden = true;
  }

  document.querySelectorAll('.explorer').forEach(enhance);
})();
