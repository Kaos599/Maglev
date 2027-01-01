#!/usr/bin/env node
// The captured page and variants run through the same provider as a real search.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const { parse } = await import('../utils/search/providers/ext.ts');
  const ctx = { baseUrl: 'https://example.invalid/', category: 'all', hideAdult: true, limit: 100 };
  const html = fs.readFileSync(path.join(__dirname, 'fixtures/search/ext_search.html'), 'utf8');
  const baseline = parse(html, ctx);
  assert.equal(baseline.length, 50);
  assert.equal(baseline[0].infoHash, 'ext:18989911');
  assert.equal(baseline.at(-1).infoHash, 'ext:18989202');
  const title = /<a href="([^"]+)" class="torrent-title-link"/g;
  const decoy = '<tr><td><a href="/other/" class="torrent-title-link">Other</a><a class="search-magnet-btn" data-id="321"></a></td></tr>';
  const prepend = row => html.replace(/<table[^>]*search-table[^>]*>/i, tag => tag + row);
  const cases = {
    reordered: html.replace(title, '<a class="torrent-title-link" href="$1"'),
    moreClasses: html.replaceAll('class="torrent-title-link"', 'class="extra torrent-title-link alt"'),
    quotes: html.replace(title, "<a href='$1' class='torrent-title-link'"),
    attributes: html.replace(title, '<a href="$1" title="a > b" class="torrent-title-link"'),
    tableAfter: html.replace('</body>', '<table>' + decoy + '</table></body>'),
    missingId: prepend(decoy.replace('data-id="321"', '')),
    otherClass: prepend(decoy.replace('search-magnet-btn', 'search-magnet-btn-other')),
    nestedTable: prepend('<tr><td><table>' + decoy + '</table></td></tr>'),
    template: prepend('<template>' + decoy + '</template>'),
    decoys: prepend('<!--' + decoy + '--><script>' + decoy + '</script>'),
    hiddenClass: prepend(decoy.replace('class="torrent-title-link"', 'title=\' class="torrent-title-link"\'')),
    idFirst: html.replace(/class="dwn-btn search-magnet-btn" href="[^"]*" data-id="(\d+)"/g, "data-id='$1' class='search-magnet-btn other'"),
    wrappedFields: html.replaceAll('>36.25 GB</span>', '><span>36.25 GB</span></span>'),
    fields: html.replaceAll('class="add-block"', "class='label add-block other'").replaceAll('title="11 February 2026"', "title='11 February 2026'"),
  };
  for (const [name, changed] of Object.entries(cases)) {
    assert.notEqual(changed, html, name);
    assert.deepEqual(parse(changed, ctx), baseline, name);
  }
  const { extRows } = await import('../utils/search/extRows.ts');
  const recipe = { version: 1, tableClass: 'renamed', idClass: 'save', titleClass: 'name' };
  assert.equal([...extRows(html, recipe)].filter(row => row.id).length, 50, 'missing newer table uses the built-in layout');
  assert.deepEqual([...extRows(html + '<table class="renamed"></table>', recipe)], [], 'a newer table that is empty must stay empty');
  assert.throws(() => parse(html.replaceAll('torrent-title-link', 'new-title'), ctx), error => error.kind === 'parse');
  const table = row => "<table CLASS='foo search-table'><tbody>" + row + '</tbody></table>';
  const single = decoy.replace('</td>', " in <a href='/xxx/'>Adult</a></td>");
  assert.deepEqual(parse(table(single), ctx), []);
  assert.equal(parse(table(single), { ...ctx, hideAdult: false })[0].category, 'adult');
  assert.equal(parse(table(decoy), { ...ctx, category: 'books' })[0].category, 'books');
  for (const prefix of ['in&nbsp;', 'in <!-- layout -->', 'in <span></span>', 'in <a href="/movies/">Movies</a> in ']) {
    const adult = table(single.replace(' in ', prefix));
    assert.deepEqual(parse(adult, ctx), [], prefix);
    assert.equal(parse(adult, { ...ctx, hideAdult: false })[0].category, 'adult', prefix);
  }
  const navigation = single.replace(" in ", '<a href="/browse/">Browse</a> in&nbsp;').replace('/xxx/', '/movies/');
  assert.equal(parse(table(navigation), ctx)[0].category, 'movies');
  const { setAppliedFile } = await import('../utils/lists/store.ts');
  const { DEFAULT_EXT_RECIPE } = await import('../utils/search/extRecipe.ts');
  for (const [key, token] of [['titleClass', 'new-title'], ['idClass', 'new-id']]) {
    const override = { ...DEFAULT_EXT_RECIPE, [key]: token };
    setAppliedFile({ sources: { ext: { recipe: override } } });
    try {
      assert.deepEqual(parse(html, ctx), baseline, key + ' on older mirrors');
      const changed = decoy.replace(DEFAULT_EXT_RECIPE[key], token);
      assert.deepEqual(parse(prepend(changed), ctx).map(row => row.infoHash), ['ext:321'], key + ' must not mix layouts');
      assert.deepEqual(parse(table('') + html, ctx), [], key + ' must respect empty results');
    } finally {
      setAppliedFile(null);
    }
  }
  const mixed = decoy.replace('href="/other/"', 'href="/other/?a=1&amp;b=2"').replace('>Other<', '>A &amp; <b>B</b><');
  const [item] = parse(table(mixed), ctx);
  assert.equal(item.name, 'A & B');
  assert.equal(item.detailUrl, 'https://example.invalid/other/?a=1&b=2');
  for (const invalid of ['//other.invalid/', 'https://other.invalid/', 'javascript:void(0)', '/\\other.invalid/', '']) {
    assert.deepEqual(parse(table(decoy.replace('/other/', invalid)), ctx), []);
  }
  assert.deepEqual(parse(table(decoy).replace('foo search-table', 'not-search-table'), ctx), []);
  assert.deepEqual(parse(html, { ...ctx, limit: 3 }), baseline.slice(0, 3));
  assert.deepEqual(parse('<html><body>No results</body></html>', ctx), []);
  console.log('Ext selectors passed for 50 recorded rows, ' + Object.keys(cases).length + ' layout variants and row safety checks');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
