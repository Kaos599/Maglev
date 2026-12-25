#!/usr/bin/env node
// A made-up site and a made-up ad server for checking the browser's blocker on an emulator. Every page works out what the
// blocker did to it and compares that with what blocking on and blocking off must give, so its first line reads
// "BLOCKING ON", "BLOCKING OFF" or "WRONG". The names end in .test, which no real site can have, and the rules are the
// few in RULES: nothing here depends on a public list or leaves this Mac.
//
//   node scripts/device/anti-adblock-fixture.js [port]          serve the pages (default 18893, on 127.0.0.1 only)
//   node scripts/device/anti-adblock-fixture.js --rules         print the rules the emulator needs
//   node scripts/device/anti-adblock-fixture.js --expected      print what each page must show
//
// The setup and the steps are in scripts/device/README.md. The server prints a REACHED line for every request to the ad
// server: with blocking on there must be none.

const crypto = require('crypto');
const http = require('http');

const SHOP = 'shop.test'; // the site whose pages are opened
const ADS = 'ads.test'; // its ad server: everything on it is blocked
const FRIEND = 'friend.test'; // another site no rule names

const RULES = [
  '! Rules of scripts/device/anti-adblock-fixture.js',
  '||' + ADS + '^',
  '||' + ADS + '^$websocket',
  '||' + ADS + '/tag^$script,redirect=noop.js',
  SHOP + '##.fixture-banner',
  SHOP + '##.fixture-styled:style(opacity: 0.5; margin: 0 0)',
];

const HIDING = {
  on: { banner: 'none', bannerRules: 1, other: 'block', opacity: '0.5', styleWrites: 1 },
  off: { banner: 'block', bannerRules: 0, other: 'block', opacity: '1', styleWrites: 0 },
};

// What each page must find. on: blocking applies to the page. off: it doesn't ("Reload without blocking", Allowed sites or
// the main switch).
const CHECKS = {
  '/hiding': { title: 'Hiding and :style()', ...HIDING },
  '/late': { title: 'Hiding after the page spent its allowance', ...HIDING },
  '/requests': {
    title: 'Scripts, XHR and frames',
    // The script's address has no ending, so its type is a guess: it gets the stand-in, which loads and does nothing. The
    // XHR to the same address must fail, not get JavaScript.
    // friendOn: asked about another site as if it were the page, Maglev must answer for this one. Otherwise a page could read
    // which sites are in Allowed sites.
    on: { script: 'loaded', scriptRan: false, xhr: 'failed', adFrame: 'none', friendFrame: 'inline', friendOn: true },
    off: { script: 'loaded', scriptRan: true, xhr: 'answered', adFrame: 'inline', friendFrame: 'inline', friendOn: false },
  },
  '/sockets': {
    title: 'Sockets and beacons',
    // homeLong, homeSpent: a page on the web must not open the home network to itself with an address too long to look up,
    // nor by spending its allowance.
    on: { socket: 'closed', beacon: false, homeFirst: false, homeLong: true, homeSpent: true },
    off: { socket: 'open', beacon: true, homeFirst: false, homeLong: false, homeSpent: false },
  },
  '/worker': { title: 'Service worker', on: { worker: 'failed' }, off: { worker: 'answered' } },
};

const args = process.argv.slice(2);
if (args.includes('--rules')) {
  console.log(RULES.join('\n'));
  process.exit(0);
}
if (args.includes('--expected')) {
  for (const [path, c] of Object.entries(CHECKS)) console.log(path + '\n  on   ' + JSON.stringify(c.on) + '\n  off  ' + JSON.stringify(c.off));
  process.exit(0);
}
const port = Number(args[0] || 18893);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('not a port: ' + args[0]);
  process.exit(2);
}
const at = (host, path) => 'http://' + host + ':' + port + path;

// Runs in every checked page, before its own part. Values are compared by name, so the order says nothing.
const REPORT = String.raw`
function report(got) {
  var c = window.FIXTURE, same = function (want) {
    return Object.keys(want).every(function (k) { return want[k] === got[k]; });
  };
  var word = same(c.on) ? 'BLOCKING ON' : same(c.off) ? 'BLOCKING OFF' : 'WRONG';
  document.getElementById('word').textContent = word;
  document.getElementById('out').textContent = JSON.stringify(got, null, 1) +
    (word === 'WRONG' ? '\n\non   ' + JSON.stringify(c.on) + '\noff  ' + JSON.stringify(c.off) : '');
}
`;

const HIDING_JS = String.raw`
var styled = document.querySelector('.fixture-styled'), writes = 0, ticks = 0;
new MutationObserver(function (l) { writes += l.length; }).observe(styled, { attributes: true, attributeFilter: ['style'] });
function bannerRules() {
  var n = 0, sheets = Array.from(document.styleSheets).concat(Array.from(document.adoptedStyleSheets || []));
  sheets.forEach(function (s) {
    try { Array.from(s.cssRules).forEach(function (r) { if (r.selectorText === '.fixture-banner') n++; }); } catch (e) {}
  });
  return n;
}
function done() {
  report({
    banner: getComputedStyle(document.querySelector('.fixture-banner')).display,
    bannerRules: bannerRules(),
    other: getComputedStyle(document.querySelector('.fixture-other')).display,
    opacity: getComputedStyle(styled).opacity,
    styleWrites: writes
  });
}
// Each change of the page makes the filters run once more. They must not write the same style again.
function tick() {
  document.body.appendChild(document.createElement('span'));
  if (++ticks < 10) setTimeout(tick, 300); else setTimeout(done, 1000);
}
setTimeout(tick, 200);
`;

// Asks for addresses of its own site until Maglev looks nothing more up for the page, then opens one it never asked for.
const SPEND_JS = String.raw`
var b = window.MaglevFilters;
if (b) for (var i = 0; i < 250; i++) b.forUrl(location.origin + '/spent/' + Date.now() + '-' + i, true);
location.replace('/late/' + Date.now());
`;

const REQUESTS_JS = String.raw`
console.error('fixture-console ' + location.origin + '/a(b)?token=fixture-secret');
var got = { friendOn: window.MaglevFilters ? MaglevFilters.forUrl(document.getElementById('friend').src, true) !== '{}' : 'no bridge' }, left = 2;
function next() {
  if (--left) return;
  setTimeout(function () {
    got.adFrame = getComputedStyle(document.getElementById('ad')).display;
    got.friendFrame = getComputedStyle(document.getElementById('friend')).display;
    report(got);
  }, 500);
}
var s = document.createElement('script');
s.onload = function () { got.script = 'loaded'; got.scriptRan = window.tagRan === true; next(); };
s.onerror = function () { got.script = 'failed'; got.scriptRan = false; next(); };
s.src = window.FIXTURE.ads + '/tag';
document.head.appendChild(s);
var x = new XMLHttpRequest();
x.open('GET', window.FIXTURE.ads + '/tag');
x.setRequestHeader('Accept', 'application/json');
x.onload = function () { got.xhr = 'answered'; next(); };
x.onerror = function () { got.xhr = 'failed'; next(); };
x.send();
`;

const SOCKETS_JS = String.raw`
var b = window.MaglevFilters, home = 'ws://192.168.77.1/';
var got = { beacon: navigator.sendBeacon(window.FIXTURE.ads + '/beacon', 'x'), homeFirst: b ? b.blockSocket(home) : 'no bridge' };
// Only questions: no socket to the home network is opened.
got.homeLong = b ? b.blockSocket(home + '?' + 'a'.repeat(9000)) : 'no bridge';
if (b) for (var i = 0; i < 250; i++) got.homeSpent = b.blockSocket(home);
var ws = new WebSocket(window.FIXTURE.ads.replace('http', 'ws') + '/socket');
ws.onopen = function () { got.socket = 'open'; ws.close(); report(got); };
ws.onclose = function () { if (!got.socket) { got.socket = 'closed'; report(got); } };
`;

const WORKER_PAGE_JS = String.raw`
if (!navigator.serviceWorker) report({ worker: 'none: the WebView flag for a secure origin is missing' });
else {
  navigator.serviceWorker.onmessage = function (e) { report({ worker: e.data }); };
  navigator.serviceWorker.register('/worker.js').then(function () { return navigator.serviceWorker.ready; })
    .then(function (r) { r.active.postMessage(window.FIXTURE.ads + '/from-worker'); })
    .catch(function (e) { report({ worker: String(e) }); });
}
`;

// Answers with the first try, then asks once a second for 20 s: long enough to close its tab and see that a worker with no
// tab is still checked.
const WORKER_JS = String.raw`
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('message', function (e) {
  var ask = function (n) {
    return fetch(e.data + '?n=' + n, { cache: 'no-store' }).then(function () { return 'answered'; }, function () { return 'failed'; });
  };
  var wait = function () { return new Promise(function (r) { setTimeout(r, 1000); }); };
  var run = ask(0).then(function (a) { e.source.postMessage(a); });
  for (var i = 1; i <= 20; i++) (function (n) { run = run.then(wait).then(function () { return ask(n); }); })(i);
  e.waitUntil(run);
});
`;

const HIDING_HTML = '<div class="fixture-banner">ad banner</div><div class="fixture-other">text</div><div class="fixture-styled">styled</div>';
const PAGES = {
  '/hiding': [HIDING_HTML, HIDING_JS],
  '/late': [HIDING_HTML, HIDING_JS],
  '/requests': ['<iframe id="ad" src="' + at(ADS, '/frame') + '" width="200" height="40"></iframe><iframe id="friend" src="' + at(FRIEND, '/frame') + '" width="200" height="40"></iframe>', REQUESTS_JS],
  '/sockets': ['', SOCKETS_JS],
  '/worker': ['', WORKER_PAGE_JS],
};

const html = (title, body) => '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>' + title + '</title><h1>' + title + '</h1>' + body;
const HTML = 'text/html; charset=utf-8';
const JS = 'application/javascript; charset=utf-8';

/** The answer for a path of the site: [type, body, more headers], or null. */
function shop(path) {
  if (path === '/') {
    const links = Object.entries(CHECKS).map(([p, c]) => '<p><a href="' + (p === '/late' ? '/spend' : p) + '">' + c.title + '</a></p>');
    return [HTML, html('Fixture', links.join(''))];
  }
  if (path === '/spend') return [HTML, html('Spending the allowance', '<script src="/js/spend"></script>')];
  if (path === '/js/spend') return [JS, SPEND_JS];
  if (path === '/worker.js') return [JS, WORKER_JS];
  // /late/<number>: the address must be a new one each time, or the answer comes from the cache.
  const page = path.startsWith('/late/') ? '/late' : path.replace(/^\/js/, '');
  if (!(page in PAGES)) return null;
  const check = CHECKS[page];
  if (path.startsWith('/js/')) {
    return [JS, 'window.FIXTURE = ' + JSON.stringify({ ads: at(ADS, ''), on: check.on, off: check.off }) + ';\n' + REPORT + PAGES[page][1]];
  }
  const body = '<h2 id="word">wait</h2><pre id="out"></pre>' + PAGES[page][0] + '<script src="/js' + page + '"></script>';
  // A strict policy must not keep the hiding styles out.
  const policy = page === '/hiding' || page === '/late' ? { 'Content-Security-Policy': "default-src 'self'" } : {};
  return [HTML, html(check.title, body), policy];
}

/** The answer of the ad server and of the other site. */
function other(path) {
  if (path === '/tag') return [JS, 'window.tagRan = true;'];
  if (path === '/frame') return [HTML, html('frame', '')];
  return ['text/plain', 'ok'];
}

const hostOf = (req) => String(req.headers.host || '').split(':')[0].toLowerCase();
const pathOf = (req) => new URL(req.url || '/', 'http://fixture.test').pathname;
const note = (req) => {
  if (hostOf(req) === ADS) console.log('REACHED ' + ADS + ' ' + req.method + ' ' + req.url);
};

const server = http.createServer((req, res) => {
  note(req);
  req.resume();
  const answer = hostOf(req) === SHOP ? shop(pathOf(req)) : other(pathOf(req));
  const [type, body, more] = answer || ['text/plain', 'not found', {}];
  res.writeHead(answer ? 200 : 404, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', ...more });
  res.end(body);
});

server.on('upgrade', (req, socket) => {
  note(req);
  socket.on('error', () => {});
  const accept = crypto.createHash('sha1').update(String(req.headers['sec-websocket-key']) + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  setTimeout(() => socket.end(), 2000);
});

server.listen(port, '127.0.0.1', () => {
  console.log('Open ' + at(SHOP, '/') + ' in the emulator. REACHED lines are requests that got to the ad server:');
});
