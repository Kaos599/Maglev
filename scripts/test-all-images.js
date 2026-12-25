#!/usr/bin/env node
// "Show all images" in the Files list's filters: the page's small pictures and CSS backgrounds join the list only while
// it is on. Runs the real page scan out of PageScan.kt against a fake page.
// Needs Node 22.18+ (runs the TypeScript source directly).
const fs = require('fs');
const path = require('path');
process.removeAllListeners('warning');
require('node:module').registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (spec.startsWith('.') && !/\.\w+(\?.*)?$/.test(spec)) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  ok   ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const BROWSER = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser';
const scan = read(BROWSER + '/PageScan.kt');
const dollar = (s) => s.split("${'$'}").join('$');
const titles = /const val PLAYER_TITLE_JS = """([\s\S]*?)"""/.exec(scan)[1];
const sources = /internal fun sources\([\s\S]*?return """([\s\S]*?)"""/.exec(scan)[1];

function run(all, images, elements, page = {}) {
  const found = [];
  const js = dollar(sources.replace('$PLAYER_TITLE_JS', () => titles).replace(/\$max/g, '500').replace('$post', 'function post(o){ out(o); }')
    .replace('$scanExtra', '').replace('$after', 'if (list.length) post({ items: list });').replace(/\$frame/g, 'false'));
  const doc = { URL: 'https://site.test/a', baseURI: 'https://site.test/a', documentElement: null, images, addEventListener: (name, fn) => { (page.on ??= {})[name] = fn; }, querySelectorAll: (s) => (s === 'body,body *' ? elements : []), get hidden() { return page.hidden === true; } };
  const win = { innerWidth: 800, innerHeight: 600, addEventListener() {}, __maglevAllImages: all };
  new Function('window', 'document', 'MutationObserver', 'setTimeout', 'getComputedStyle', 'out', js + '\nscan();')(
    win, doc, class { observe() {} }, (fn) => { page.next = fn; return 1; }, (e) => ({ backgroundImage: e.bg }), (o) => found.push(...o.items));
  return found;
}
const img = (src, w, h = w) => ({ src, currentSrc: src, srcset: '', naturalWidth: w, naturalHeight: h });
const images = [img('https://site.test/big.jpg', 800), img('https://site.test/icon.png', 64), img('https://site.test/dot.gif', 1), img('https://site.test/wide.png', 900, 90)];
const elements = [{ bg: 'none' }, { bg: 'linear-gradient(red, blue), url("/bg/one.jpg")' }, { bg: "url('/bg/two.webp'), url(/bg/three.png)" }, { bg: 'url("data:image/png;base64,AA")' }, { bg: 'url("https://site.test/big.jpg")' }];

console.log('the page scan');
{
  const off = run(undefined, images, elements);
  check('off: only the big picture, as before', off.map((i) => i.t + ' ' + i.u).join() === 'image https://site.test/big.jpg', JSON.stringify(off));
  const on = run(true, images, elements);
  const more = on.filter((i) => i.t === 'more-image').map((i) => i.u.replace('https://site.test', ''));
  check('on: small pictures and backgrounds too, each once', more.join() === '/icon.png,/wide.png,/bg/one.jpg,/bg/two.webp,/bg/three.png', more.join());
  check('a one-pixel tracker is no picture', !on.some((i) => /dot\.gif/.test(i.u)));
  check('a small picture keeps its size', on.some((i) => /icon/.test(i.u) && i.w === 64 && i.h === 64));
  const many = run(true, Array.from({ length: 900 }, (_, i) => img('https://site.test/i/' + i, 50)), []);
  check('a page adds at most 200 of them', many.length === 200, String(many.length));
  const stars = run(true, [...Array.from({ length: 250 }, () => img('https://site.test/star.png', 16)), img('https://site.test/last.png', 64)], [{ bg: 'url(/bg/one.jpg)' }]);
  check('copies of one icon take one place, so the pictures after them are listed', stars.map((i) => i.u.replace('https://site.test', '')).join() === '/star.png,/last.png,/bg/one.jpg', String(stars.length));
  let looks = 0;
  const page = { hidden: true };
  const away = run(true, [img('https://site.test/icon.png', 64)], [{ get bg() { looks++; return 'url(/bg/one.jpg)'; } }], page);
  check('a hidden tab does not look through every element for backgrounds', looks === 0 && away.length === 1, looks + ' looks');
  page.hidden = false;
  page.on?.visibilitychange?.();
  page.next?.();
  check('they are found once the tab is shown', away.some((i) => i.u.endsWith('/bg/one.jpg')));
}

async function list() {
  console.log('the list');
  const { mergeFound, MAX_FOUND } = await import('../components/browser/foundFilter.ts');
  const { newFilesView } = await import('../components/browser/foundList.ts');
  const row = (id, source, more = {}) => ({ id, url: 'https://site.test/' + id, kind: 'image', mime: null, ext: 'png', name: id, size: null, width: null, height: null, source, stream: null, pageUrl: 'https://site.test/a', pageTitle: '', ...more });
  const rows = (n, name, source) => Array.from({ length: n }, (_, i) => row(name + i, source));
  const film = row('film.mp4', 'page', { kind: 'video', ext: 'mp4' });
  const full = mergeFound([film, ...rows(MAX_FOUND - 1, 'f', 'page')], rows(50, 'm', 'page-more'));
  check('small pictures push no file out of a full list', full.length === MAX_FOUND && full[0].id === 'film.mp4' && !full.some((i) => i.source === 'page-more'));
  const room = mergeFound([film, ...rows(200, 'm', 'page-more'), ...rows(MAX_FOUND - 201, 'f', 'page')], rows(10, 'n', 'page'));
  check('a new file takes the place of a small picture, not of a file', room.length === MAX_FOUND && room[0].id === 'film.mp4' && room.filter((i) => i.source === 'page-more').length === 190);
  const [seen] = mergeFound([row('photo.jpg', 'page-more')], [row('photo.jpg', 'page', { width: 1600, height: 900 })]);
  check('a background the page then shows in full is a picture like any other', seen.source === 'page' && seen.width === 1600 && seen.height === 900);
  check('and stays one', mergeFound([seen], [row('photo.jpg', 'page-more')])[0].source === 'page');
  check('while it is on, the next page shows small files too', newFilesView(true).showSmall === true && newFilesView().showSmall === false && newFilesView(undefined).showSmall === false);
}

function wiring() {
console.log('wiring');
const view = read(BROWSER + '/MaglevBrowserView.kt');
const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
const scr = read('app/browser.tsx');
check('they are marked, so turning it off can hide them again', /source = if \(e\.type == "more-image"\) "page-more" else "page"|if \(e\.type == "more-image"\) "page-more" else "page"/.test(scan) && /source !== 'page-more'/.test(scr));
check('the switch reaches every scan of the page', !/scanScript\(nonce\.ifEmpty \{ newNonce\(\) \}\)/.test(view) && /Prop\("allImages"\)/.test(mod) && /allImages=\{/.test(scr));
check('turning it on also shows small files, or most of them would stay hidden', /updateFilesView\(id, \{ showSmall: on \}\)/.test(scr));

if (failed) { console.error('\n' + failed + ' failed'); process.exit(1); }
console.log('\nall passed');
}
list().then(wiring);
