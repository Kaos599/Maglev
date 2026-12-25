#!/usr/bin/env node
// Local synthetic test fixture for browser filtering, cosmetic injection, and privacy descriptors.
// Binds strictly to 127.0.0.1 with zero external network requests and fake paths only.
//
//   node scripts/device/anti-adblock-fixture.js [port]     (default 18881)
//
// Routes:
//   /                      index with links to every synthetic check page
//   /adopted-sheets        reports document.adoptedStyleSheets length to spot duplicate injection
//   /style-idempotency     triggers 10 DOM mutations and inspects inline style serialization
//   /strict-csp            responds with Content-Security-Policy: script-src 'self'
//   /fetch-probe           performs a no-cors fetch() probe against /probe/pixel.js
//   /hidden-iframe         renders an iframe pointing to /frame/blocked and checks collapse state
//   /off-means-off         same page layout for verifying Allowed sites / exempt visits disable filtering
//   /descriptors           inspects WebSocket, navigator.sendBeacon, and Navigator.prototype.globalPrivacyControl
//   /probe/pixel.js        synthetic JS stub target
//   /frame/blocked         synthetic iframe target
//   /beacon/collect        synthetic POST target for sendBeacon

const http = require('http');

const port = Number(process.argv[2] || 18881);
const HOST = '127.0.0.1';

function html(title, body, headers = {}) {
  return {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
    body: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title></head><body><h1>${title}</h1>${body}</body></html>`,
  };
}

const ROUTES = {
  '/': () => html(
    'Browser Filter Fixture',
    '<ul>' + [
      ['/adopted-sheets', 'adoptedStyleSheets dedupe'],
      ['/style-idempotency', ':style() idempotency over 10 mutations'],
      ['/strict-csp', "strict CSP (script-src 'self')"],
      ['/fetch-probe', 'no-cors fetch probe'],
      ['/hidden-iframe', 'hidden iframe collapse'],
      ['/off-means-off', 'OffMeansOff check'],
      ['/descriptors', 'WebSocket / sendBeacon / GPC descriptors'],
    ].map(([href, label]) => `<li><a href="${href}">${label}</a></li>`).join('') + '</ul>',
  ),

  '/adopted-sheets': () => html(
    'adoptedStyleSheets dedupe',
    `<pre id="out">pending</pre>
<script src="/assets/adopted-sheets.js"></script>`,
  ),

  '/style-idempotency': () => html(
    ':style() idempotency',
    `<div id="target" class="synthetic-banner">sample</div>
<pre id="out">pending</pre>
<script src="/assets/style-idempotency.js"></script>`,
  ),

  '/strict-csp': () => html(
    'strict CSP',
    `<pre id="out">pending</pre>
<script src="/assets/strict-csp.js"></script>`,
    { 'Content-Security-Policy': "default-src 'self'; script-src 'self'" },
  ),

  '/fetch-probe': () => html(
    'no-cors fetch probe',
    `<pre id="out">pending</pre>
<script src="/assets/fetch-probe.js"></script>`,
  ),

  '/hidden-iframe': () => html(
    'hidden iframe',
    `<iframe id="slot" src="/frame/blocked" width="300" height="50"></iframe>
<pre id="out">pending</pre>
<script src="/assets/hidden-iframe.js"></script>`,
  ),

  '/off-means-off': () => html(
    'OffMeansOff',
    `<div id="banner" class="synthetic-banner">visible when blocking is off</div>
<iframe id="slot" src="/frame/blocked" width="300" height="50"></iframe>
<pre id="out">pending</pre>
<script src="/assets/off-means-off.js"></script>`,
  ),

  '/descriptors': () => html(
    'descriptors',
    `<pre id="out">pending</pre>
<script src="/assets/descriptors.js"></script>`,
  ),

  '/frame/blocked': () => html('synthetic frame', '<p>frame loaded</p>'),

  '/probe/pixel.js': () => ({
    status: 200,
    headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' },
    body: '/* synthetic probe target */\n',
  }),

  '/assets/adopted-sheets.js': () => js(`
function report() {
  var count = document.adoptedStyleSheets ? document.adoptedStyleSheets.length : -1;
  var styleTags = document.querySelectorAll('style').length;
  var rules = [];
  if (document.adoptedStyleSheets) {
    for (var i = 0; i < document.adoptedStyleSheets.length; i++) {
      try { rules.push(document.adoptedStyleSheets[i].cssRules.length); } catch (e) { rules.push(-1); }
    }
  }
  document.getElementById('out').textContent = JSON.stringify({ adoptedCount: count, ruleCounts: rules, styleTags: styleTags });
}
setTimeout(report, 400);
`),

  '/assets/style-idempotency.js': () => js(`
var el = document.getElementById('target');
var i = 0;
function mutate() {
  var n = document.createElement('span');
  n.setAttribute('data-tick', String(++i));
  document.body.appendChild(n);
  if (i < 10) setTimeout(mutate, 300);
  else setTimeout(function () {
    document.getElementById('out').textContent = JSON.stringify({
      mutations: i,
      cssText: el.style.cssText,
      length: el.style.cssText.length
    });
  }, 500);
}
setTimeout(mutate, 200);
`),

  '/assets/strict-csp.js': () => js(`
var cspEvent = null;
document.addEventListener('securitypolicyviolation', function (e) {
  cspEvent = { directive: e.violatedDirective, blockedURI: e.blockedURI };
});
setTimeout(function () {
  document.getElementById('out').textContent = JSON.stringify({ ok: true, cspEvent: cspEvent });
}, 400);
`),

  '/assets/fetch-probe.js': () => js(`
fetch('/probe/pixel.js?token=synthetic-redacted', { mode: 'no-cors', cache: 'no-store' })
  .then(function (r) {
    document.getElementById('out').textContent = JSON.stringify({ status: 'resolved', type: r.type });
  })
  .catch(function (err) {
    document.getElementById('out').textContent = JSON.stringify({ status: 'rejected', error: String(err) });
  });
`),

  '/assets/hidden-iframe.js': () => js(`
setTimeout(function () {
  var f = document.getElementById('slot');
  var cs = getComputedStyle(f);
  document.getElementById('out').textContent = JSON.stringify({
    display: cs.display,
    inlineDisplay: f.style.getPropertyValue('display'),
    priority: f.style.getPropertyPriority('display'),
    kept: f.getAttribute('data-maglev-hid')
  });
}, 400);
`),

  '/assets/off-means-off.js': () => js(`
setTimeout(function () {
  var b = document.getElementById('banner');
  var f = document.getElementById('slot');
  document.getElementById('out').textContent = JSON.stringify({
    bannerDisplay: getComputedStyle(b).display,
    frameDisplay: getComputedStyle(f).display,
    bridgePresent: typeof window.MaglevFilters === 'object'
  });
}, 400);
`),

  '/assets/descriptors.js': () => js(`
var gpcDesc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'globalPrivacyControl');
var out = {
  gpcValue: navigator.globalPrivacyControl,
  gpcGetterName: gpcDesc && gpcDesc.get ? gpcDesc.get.name : null,
  gpcConstructible: (function () {
    try { new gpcDesc.get(); return true; } catch (e) { return false; }
  })(),
  wsName: window.WebSocket ? window.WebSocket.name : null,
  wsOpenConst: window.WebSocket ? window.WebSocket.OPEN : null,
  beaconType: navigator.sendBeacon ? typeof navigator.sendBeacon : null,
  beaconResult: null
};
try {
  out.beaconResult = navigator.sendBeacon('/beacon/collect?q=synthetic', 'ok');
} catch (e) {
  out.beaconResult = 'error:' + e;
}
document.getElementById('out').textContent = JSON.stringify(out, null, 2);
`),
};

function js(body) {
  return {
    status: 200,
    headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' },
    body,
  };
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${port}`);
  if (url.pathname === '/beacon/collect') {
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const handler = ROUTES[url.pathname];
  if (!handler) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('not found');
    return;
  }
  const out = handler();
  res.writeHead(out.status, out.headers);
  res.end(out.body);
});

server.listen(port, HOST, () => {
  console.log(`anti-adblock fixture listening on http://${HOST}:${port}/`);
});
