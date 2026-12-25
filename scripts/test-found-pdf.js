#!/usr/bin/env node
// A PDF a page shows without ".pdf" in its address joins the Found list: one the page declares by type (embed, object,
// a typed link) and one its own viewer fetches. Runs the real page scripts out of PageScan.kt against a fake page.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  ok   ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}
const BROWSER = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser';
const scan = fs.readFileSync(path.join(root, BROWSER, 'PageScan.kt'), 'utf8');
const view = fs.readFileSync(path.join(root, BROWSER, 'MaglevBrowserView.kt'), 'utf8');
const raw = (re) => { const m = re.exec(scan); if (!m) throw new Error('not found: ' + re); return m[1]; };
const titles = raw(/const val PLAYER_TITLE_JS = """([\s\S]*?)"""/);
// Kotlin fills in its constants and writes a JS dollar sign as a small template.
const KOTLIN_DOLLAR = "${'$'}";
const fill = (js, more = {}) => {
  let out = js.split('$PLAYER_TITLE_JS').join(titles).split(KOTLIN_DOLLAR).join('@DOLLAR@').replace('${playing(obj)}', '');
  for (const [k, v] of Object.entries(more)) out = out.split(k).join(v);
  out = out.replace(/\$([A-Z][A-Z_]+)/g, (_, n) => {
    const m = new RegExp('const val ' + n + ' = ("([^"]*)"|[0-9_L]+)').exec(scan);
    if (!m) return '100';
    return m[2] !== undefined ? m[2] : m[1].replace(/[_L]/g, '');
  });
  return out.split('@DOLLAR@').join('$');
};

const sniffJs = fill(raw(/private fun script\(obj: String\) = """([\s\S]*?)"""/), { $obj: 'chan' });
function sniffer({ typed = true, answer = 'application/pdf' } = {}) {
  const sent = [];
  let observe;
  class Observer { constructor(cb) { observe = cb; } observe() {} disconnect() {} }
  class Timing {}
  if (typed) Object.defineProperty(Timing.prototype, 'contentType', { get() { return ''; } });
  const chan = { postMessage: (m) => sent.push(JSON.parse(m)) };
  const win = { chan, addEventListener() {}, location: { href: 'https://site.test/a' } };
  win.top = win;
  const get = async () => new Response('x', { headers: { 'content-type': answer } });
  new Function('window', 'document', 'PerformanceObserver', 'PerformanceResourceTiming', 'fetch', sniffJs)(win, { addEventListener() {} }, Observer, Timing, get);
  chan.onmessage({ data: 'doc' });
  return { sent, feed: (...list) => observe({ getEntries: () => list.map(([name, contentType, initiatorType = 'fetch']) => ({ name, contentType, initiatorType, responseStatus: 200 })) }) };
}

const sourcesJs = raw(/internal fun sources\([\s\S]*?return """([\s\S]*?)"""/);
function scanPage(selectors) {
  const found = [];
  const js = fill(sourcesJs, { $max: '500', $post: 'function post(o){ out(o); }', $scanExtra: '', $after: 'if (list.length) post({ items: list });', $frame: 'false' });
  const doc = { URL: 'https://site.test/doc', baseURI: 'https://site.test/doc', documentElement: null, images: [], addEventListener() {}, querySelectorAll: (s) => selectors(s) };
  new Function('window', 'document', 'MutationObserver', 'setTimeout', 'out', js + '\nscan();')({ innerWidth: 800, innerHeight: 600, addEventListener() {} }, doc, class { observe() {} }, () => 1, (o) => found.push(...o.items));
  return found;
}
const el = (attrs) => ({ getAttribute: (k) => attrs[k] ?? null, textContent: '' });

async function main() {
  console.log('a PDF the page fetches');
  {
    const p = sniffer();
    p.feed(['https://site.test/view?id=5', 'application/pdf'], ['https://site.test/view?id=5', 'application/pdf'], ['https://site.test/list', 'application/json']);
    const hits = p.sent.filter((m) => m.t === 'c');
    check('its address is reported once, by type', hits.length === 1 && hits[0].u === 'https://site.test/view?id=5' && hits[0].n === 'doc', JSON.stringify(p.sent));
    check('it is not reported as a stream', !p.sent.some((m) => m.t === 'm'));
    p.feed(...Array.from({ length: 80 }, (_, i) => ['https://site.test/p/' + i, 'application/pdf; charset=binary']));
    check('a page can only fill the list so far', p.sent.filter((m) => m.t === 'c').length === 20, String(p.sent.length));
  }
  {
    const p = sniffer({ typed: false });
    p.feed(['https://site.test/view?id=6', undefined]);
    await new Promise((r) => setTimeout(r, 20));
    check('an older WebView learns the type from the header check it already makes', p.sent.some((m) => m.t === 'c' && m.u.endsWith('id=6')), JSON.stringify(p.sent));
  }

  console.log('a PDF the page declares');
  {
    const declared = [el({ src: '/embed/1' }), el({ data: '/object/2' }), el({ href: '/link/3' })];
    const items = scanPage((s) => (/application\/pdf/.test(s) ? declared : []));
    check('embed, object and typed link are all reported', items.map((i) => i.t + ' ' + i.u).join() === 'pdf https://site.test/embed/1,pdf https://site.test/object/2,pdf https://site.test/link/3', JSON.stringify(items));
  }

  console.log('native side');
  check('a declared PDF keeps the kind its own ending gives it', /"pdf" -> FoundClassifier\.classifyPage\(e\.url\) \?: PDF/.test(scan));
  check('a PDF fetched by a sent form is left out: asking for it again would not give the same file', /private fun onPdfLoaded\([\s\S]{0,400}url in posted[\s\S]{0,60}return/.test(view) && /posted\.note\(request\.method, url\)/.test(view));
  check('and so is one whose request Maglev never saw', /private fun onPdfLoaded\([\s\S]{0,500}recentHeaders\.get\(url\) \?: return/.test(view));

  if (failed) { console.error('\n' + failed + ' failed'); process.exit(1); }
  console.log('\nall passed');
}
main();
