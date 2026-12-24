#!/usr/bin/env node
// A page whose file menu goes back one history entry just after a tap, the way GoFile's menu does. Going back
// cancels the file request while the server is still thinking. Steps: check-interrupted-download.md.
//
//   node scripts/device/interrupted-download-server.js [port]      (default 18879)
//
// The page takes its settings from the address:
//   how=link|attribute|frame|script   a plain link, a link with the download attribute, a hidden frame, location.href
//   back=0       the menu closes without going back
//   wait=900     how long the file takes to answer, in ms
//   auto=1       the page starts by itself, with no tap
// Every file answer is one line: the name, whether the page's cookie came along, the Referer, and how it ended.

const http = require('http');
const crypto = require('crypto');

const port = Number(process.argv[2] || 18879);
const SIZE = 4 * 1024 * 1024 + 7;
const BODY = Buffer.alloc(SIZE, Buffer.from(Array.from({ length: 251 }, (_, i) => i)));
const SHA = crypto.createHash('sha256').update(BODY).digest('hex');
const NAMES = ['film.mp4', '[Group] show - 01.mkv', 'app.apk', 'disc.iso', 'paper.pdf', 'bundle.zip', 'split.7z.001', 'article.html'];

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width"><title>Shared folder</title>
<style>button{display:block;margin:12px;padding:16px;font-size:18px}#menu{position:fixed;bottom:0;right:0;background:#ccc}</style>
<h1>Shared folder</h1><div id="files"></div><div id="menu" hidden><button id="get">Download</button></div>
<script>
const q = new URLSearchParams(location.search);
const how = q.get('how') || 'link';
// The file server is a sibling name of the page's when the page has a public name.
const shared = location.hostname.endsWith('.localtest.me');
const base = shared ? 'http://cdn.localtest.me:' + location.port : location.origin;
document.cookie = 'pass=from-script; path=/' + (shared ? '; domain=localtest.me' : '');
let name;
function open(file) {
  name = file;
  history.pushState({ menu: true }, '');
  document.querySelector('#menu').hidden = false;
}
function start() {
  const url = base + '/file/' + name.replace(/ /g, '%20') + '?wait=' + (q.get('wait') || 900);
  if (how === 'script') location.href = url;
  else {
    const el = document.createElement(how === 'frame' ? 'iframe' : 'a');
    if (how === 'frame') { el.hidden = true; el.src = url; document.body.append(el); }
    else { el.href = url; if (how === 'attribute') el.download = ''; document.body.append(el); el.click(); el.remove(); }
  }
  document.querySelector('#menu').hidden = true;
  if (q.get('back') !== '0') setTimeout(() => history.back(), 150);
}
for (const file of ${JSON.stringify(NAMES)}) {
  const b = document.createElement('button');
  b.textContent = file;
  b.onclick = () => open(file);
  document.querySelector('#files').append(b);
}
document.querySelector('#get').onclick = start;
if (q.has('auto')) setTimeout(() => { open('film.mp4'); start(); }, 1500);
</script>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(PAGE);
  }
  if (!url.pathname.startsWith('/file/')) return res.writeHead(404).end();
  const name = decodeURIComponent(url.pathname.slice('/file/'.length));
  const cookie = /(?:^|; )pass=from-script/.test(req.headers.cookie || '');
  const note = (end) => console.log(JSON.stringify({ name, method: req.method, cookie, referer: req.headers.referer || null, range: req.headers.range || null, end }));
  let answered = false;
  const timer = setTimeout(() => {
    answered = true;
    if (!cookie) {
      note('refused, no cookie');
      return res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Open the folder first.');
    }
    if (name.endsWith('.html')) {
      note('page');
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>Article</title><h1>Article</h1>');
    }
    res.on('close', () => note(res.writableFinished ? 'sent' : 'cut'));
    const part = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const from = part ? Number(part[1]) : 0;
    const to = part && part[2] ? Math.min(Number(part[2]), SIZE - 1) : SIZE - 1;
    const headers = {
      'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', ETag: '"1"', 'Content-Length': to - from + 1,
      'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(name),
    };
    if (part) headers['Content-Range'] = 'bytes ' + from + '-' + to + '/' + SIZE;
    res.writeHead(part ? 206 : 200, headers);
    res.end(req.method === 'HEAD' ? undefined : BODY.subarray(from, to + 1));
  }, Number(url.searchParams.get('wait')) || 0);
  res.on('close', () => {
    if (answered) return;
    clearTimeout(timer);
    note('cancelled before the answer');
  });
});
server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/  every file: ' + SIZE + ' bytes, sha256 ' + SHA));
