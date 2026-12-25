#!/usr/bin/env node
// Opening the Files list on a page with 1000 files: how often it draws, how much it reads and when it asks for sizes.
// The budgets count work, never time, so a slow machine can't fail them and a fast one can't hide a slow list.
const { createApp } = require('./lib/render-screen');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra === undefined ? '' : ` (${extra})`}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const FILES = 1000;
const KINDS = [['image', 'jpg'], ['video', 'mp4'], ['document', 'pdf'], ['other', 'zip'], ['audio', 'mp3']];

async function main() {
  // Every look at a file, by whatever part of the list: sorting, naming, counting and matching all read its fields.
  let reads = 0;
  const file = (n) => {
    const [kind, ext] = KINDS[n % KINDS.length];
    return new Proxy({
      id: 'f' + n, url: `https://cdn${n % 7}.example.com/media/file-${n}.${ext}?v=${n}`, kind, mime: null, ext, name: `file-${n}.${ext}`, size: null,
      width: null, height: null, source: 'page', stream: null, pageUrl: 'https://site.example.com/a', pageTitle: 'A page - Example',
    }, { get: (t, k) => { reads++; return t[k]; } });
  };
  const asked = [];
  const sizeOf = (url) => (Number(/file-(\d+)/.exec(url)[1]) + 100) * 1024 * 1024;
  const guardedFetch = async (url) => {
    asked.push(url);
    await sleep(5);
    return { ok: true, status: 200, headers: { get: (h) => (h === 'content-length' ? String(sizeOf(url)) : null) } };
  };
  const app = createApp({ firstRows: true, stubs: { 'utils/guardedFetch': { guardedFetch } } });
  const { React } = app;
  const { FoundTray } = app.use('components/browser/FoundTray');
  app.use('utils/browser/tabData').getTabData('t');
  // A row asks for its words each time it draws.
  const text = app.use('components/browser/foundRowText');
  const rowWords = text.foundRowMeta;
  const rows = [];
  text.foundRowMeta = (item, ...rest) => { rows.push(item.id); return rowWords(item, ...rest); };
  const names = text.foundRowName;
  let named = 0;
  text.foundRowName = (...a) => { named++; return names(...a); };

  const noop = () => {};
  const props = { tab: 't', userAgent: 'UA', onClose: noop, onPick: noop, onPickStream: noop, onRemove: noop, onRemoveMany: noop, onClear: noop, onScanAgain: noop, onAllImages: noop, onDownloadSelected: noop, onQueueSelected: noop, onNoteEnd: noop };
  let items = [];
  const show = (visible) => app.show(React.createElement(FoundTray, { ...props, visible, items }));
  const sheet = () => app.find('Sheet', (p) => p.steadyHeader);
  const listed = () => app.find('FlatList').data;
  const drawn = () => ({ sheet: app.draws.Sheet ?? 0, list: app.draws.FlatList ?? 0 });
  let mark;
  const start = () => { rows.length = 0; named = 0; asked.length = 0; reads = 0; mark = drawn(); };
  // The tray draws the Sheet and the filter sheet's own one each time.
  const since = () => { const d = drawn(); return { sheet: d.sheet - mark.sheet, list: d.list - mark.list }; };

  await app.mount(React.createElement(FoundTray, { ...props, visible: false, items }));
  start();
  await show(false);
  const oneDraw = since().sheet;

  console.log('files found while the list is closed');
  start();
  items = Array.from({ length: FILES }, (_, n) => file(n));
  await show(false);
  check('cost the page nothing until it opens', reads === 0 && asked.length === 0, `${reads} reads`);

  console.log('opening with 1000 files');
  start();
  await show(true);
  check('the title and the first rows are there after one draw', since().sheet === oneDraw && since().list === 1 && !!sheet()?.title, JSON.stringify(since()));
  check('all files are in the list, ten rows are drawn, each once', listed().length === FILES && rows.length === 10 && new Set(rows).size === 10, rows.length);
  check('only the drawn rows are named', named === 10, named);
  check('no file is looked at more than 60 times', reads <= 60 * FILES, (reads / FILES).toFixed(1));
  check('no size is asked for until the sheet is on screen', asked.length === 0, asked.length);
  start();
  await show(true);
  check('drawn again with nothing new, it reads next to nothing', reads <= 6 * FILES && since().list === 0 && rows.length === 0, `${(reads / FILES).toFixed(1)} reads a file`);

  console.log('sizes coming in');
  start();
  await app.run(() => { sheet().onOpened?.(); return sleep(100); });
  check('the lookups start once the sheet is on screen', asked.length > 0);
  check('a size draws its own row and no other', since().list === 0 && rows.length > 0 && Math.max(...[...new Set(rows)].map((id) => rows.filter((r) => r === id).length)) <= 2, `${since().list} list draws, ${rows.length} row draws`);
  await app.run(() => sleep(2500));
  check('60 answers and the rows shown draw the list once, for the one timed sort', since().list === 1, since().list);
  // Answers that arrive together share a draw, so this depends a little on the machine: 8 here. One draw for each answer would be over 60.
  check('and the sheet no more than twenty times', since().sheet <= 20 * oneDraw, since().sheet / oneDraw);
  check('no file is looked at more than 35 times for each of those draws', reads <= 35 * FILES * (since().sheet / oneDraw), (reads / FILES).toFixed(1));
  {
    // The ten rows on top after that sort ask for their own size then, too late to be sorted by it.
    const known = listed().slice(10).filter((i) => asked.includes(i.url)).map((i) => sizeOf(i.url));
    check('the timed sort still puts the largest known size first', known.length > 5 && known.every((s, n) => n === 0 || known[n - 1] >= s));
  }

  console.log('files found while it is open');
  await app.run(() => sleep(500));
  const before = listed().map((i) => i.id);
  start();
  for (let batch = 0; batch < 5; batch++) {
    items = [...items, ...Array.from({ length: 5 }, (_, n) => file(FILES + batch * 5 + n))];
    await show(true);
  }
  check('each batch draws the sheet and the list once', since().sheet === 5 * oneDraw && since().list === 5, JSON.stringify(since()));
  check('and no row that was there already', rows.length === 0 && named === 0, `${rows.length} drawn, ${named} named`);
  check('no row moves', listed().slice(0, FILES).map((i) => i.id).join() === before.join() && listed().length === FILES + 25);
  check('no file is looked at more than 45 times a batch', reads <= 45 * FILES * 5, (reads / FILES / 5).toFixed(1));

  check('a picture is made small while it is read, not after', /resizeMethod="resize"/.test(require('fs').readFileSync(require('path').join(__dirname, '../components/browser/FoundRow.tsx'), 'utf8')));

  await show(false);
  await app.unmount();
  if (failed) {
    console.error(`\n${failed} failed`);
    process.exit(1);
  }
  console.log('\nthe Files list opens in one draw');
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
