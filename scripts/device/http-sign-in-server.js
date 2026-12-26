#!/usr/bin/env node
// Two sites for checking the browser's HTTP sign-in prompt. Steps: check-http-sign-in.md.
//
//   node scripts/device/http-sign-in-server.js [port]      (default 18881; the protected site uses the next port)
//
// Another port is another origin, so a link from the first site to the second is a link between two sites.
// The protected site answers 401 until the user name is reader and the password is pass:
//   /empty   a 401 with no body
//   /small   a 401 with a 20 byte page
//   /slow    a 401 with that page; the page behind it takes 10 s
// wait=300 in the address is how long every answer takes, in ms.
// Every request to the protected site is one line: its number, the path, and what was sent and answered.

const http = require('http');

const port = Number(process.argv[2] || 18881);
const WANTED = 'Basic ' + Buffer.from('reader:pass').toString('base64');
const html = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
const head = '<!doctype html><meta name="viewport" content="width=device-width"><style>a,button{display:block;margin:12px;padding:16px;font-size:20px}</style>';

const links = http.createServer((req, res) => {
  const to = 'http://' + (req.headers.host || '127.0.0.1').split(':')[0] + ':' + (port + 1);
  res.writeHead(200, html);
  res.end(head + '<title>Links</title><h1>Links</h1>' +
    '<a href="' + to + '/empty">Empty 401</a><a href="' + to + '/small?wait=300">Small 401, 300 ms</a>' +
    '<a href="' + to + '/slow">Slow page</a>' +
    '<form method="post" action="' + to + '/small"><button>Form to a protected page</button></form>');
});

let count = 0;
const files = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (!['/empty', '/small', '/slow'].includes(url.pathname)) return res.writeHead(404).end();
  const sent = req.headers.authorization;
  const signedIn = sent === WANTED;
  console.log(++count + ' ' + req.method + ' ' + url.pathname + ' ' + (sent ? (signedIn ? 'right sign-in' : 'wrong sign-in') : 'no sign-in') + ' -> ' + (signedIn ? 200 : 401));
  const wait = signedIn && url.pathname === '/slow' ? 10000 : Number(url.searchParams.get('wait')) || 0;
  setTimeout(() => {
    if (signedIn) return res.writeHead(200, html).end(head + '<title>Books</title><h1>Signed in</h1>');
    const body = url.pathname === '/empty' ? '' : '<h1>No entry</h1>...';
    res.writeHead(401, { ...html, 'WWW-Authenticate': 'Basic realm="Library"', 'Content-Length': body.length });
    res.end(body);
  }, wait);
});

links.listen(port, '127.0.0.1');
files.listen(port + 1, '127.0.0.1', () => console.log('Links: http://127.0.0.1:' + port + '/  protected site: port ' + (port + 1)));
