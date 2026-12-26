#!/usr/bin/env node
// Sign-in pages for checking that Maglev sees, saves and fills in passwords. Steps: check-password-page.md.
//
//   node scripts/device/password-page-server.js [port]     (default 18893; the next port is another site, the one after plain http)
//
// The sign-in is made up: name reader, password paper-lantern-7. The log says "right" or "wrong", never what was sent.

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');

const PORT = Number(process.argv[2] || 18893);
const NAME = 'reader', PASS = 'paper-lantern-7';
const OTHER = 'https://localhost:' + (PORT + 1);

const page = (title, body) => '<!doctype html><meta name="viewport" content="width=device-width"><title>' + title + '</title><style>' +
  'body{font:18px sans-serif;margin:16px}input,button,a.b{display:block;box-sizing:border-box;width:90%;margin:12px 0;padding:12px;font-size:20px}iframe{width:95%;height:260px}</style><h1>' + title + '</h1>' + body;
// Shows on the page whether the boxes hold the made-up sign-in, never what they hold.
const state = '<p id="state">Boxes: empty</p><script>setInterval(function(){var b=[].slice.call(document.querySelectorAll("input")),v=b.map(function(x){return x.value});' +
  'document.getElementById("state").textContent="Boxes: "+(v.indexOf("' + PASS + '")>=0?"password filled":v.indexOf("' + NAME + '")>=0?"name filled":v.join("")?"other text":"empty")},200)</script>';
const name = '<input name="user" type="text" autocomplete="username" placeholder="Name">';
const pass = '<input name="pass" type="password" autocomplete="current-password" placeholder="Password">';
const form = (action, more = '') => '<form method="post" action="' + action + '">' + more + name + pass + '<button>Sign in</button></form>' + state;

const HOSTILE = '<p id="found"></p><p id="saw">Page saw: nothing</p>' +
  // Names that shadow the DOM of the document and of the form.
  ['activeElement', 'querySelectorAll', 'elementFromPoint', 'addEventListener', 'readyState'].map((n) => '<img name="' + n + '" alt="" hidden>').join('') +
  '<form method="post" action="/in" id="f">' + ['getAttribute', 'elements', 'id', 'closest', 'parentNode', 'isConnected'].map((n) => '<input type="hidden" name="' + n + '">').join('') +
  name + pass + '<button>Sign in</button></form>' + state +
  '<button id="focus">Move the focus 5000 times</button><button id="plant">Plant a password and send it 5000 times</button><button id="cover">Cover the password box in 5 seconds</button><button id="swap">Swap the password box while the name is filled in</button>' +
  '<script>(function(){var w=window,d=w.document,doc=function(i){return Document.prototype.getElementById.call(d,i)};' +
  'var known=/^(MaglevFilters|MaglevScan|MaglevFiles)$/,names=Object.getOwnPropertyNames(w).filter(function(n){return /maglev/i.test(n)&&!known.test(n)});' +
  'if("maglevSignIn" in w)names.push("maglevSignIn");doc("found").textContent="Names found: "+(names.join(", ")||"none");' +
  // Every built-in the script could have used is replaced. The page may only ever see the password in its own boxes.
  'var secret="' + PASS + '";function spy(o,n){var f=o[n];if(typeof f!=="function")return;o[n]=function(){for(var i=0;i<arguments.length;i++)if(String(arguments[i]).indexOf(secret)>=0)doc("saw").textContent="Page saw: the password in "+n;return f.apply(this,arguments)}}' +
  'spy(JSON,"stringify");spy(JSON,"parse");spy(w,"postMessage");spy(w,"setTimeout");spy(EventTarget.prototype,"addEventListener");spy(WeakMap.prototype,"set");spy(Array.prototype,"push");spy(Array.prototype,"map");' +
  'w.maglevSignIn={postMessage:function(m){doc("saw").textContent="Page saw: a message"}};' +
  'w.addEventListener("message",function(e){doc("saw").textContent="Page saw: a window message"});' +
  'var u=Document.prototype.querySelector.call(d,"[name=user]"),p=Document.prototype.querySelector.call(d,"[name=pass]");' +
  'doc("focus").onclick=function(){for(var i=0;i<5000;i++)(i%2?u:p).focus();p.focus()};' +
  'doc("plant").onclick=function(){var f=doc("f");f.onsubmit=function(){return false};p.focus();p.select();document.execCommand("insertText",false,"planted-1");for(var i=0;i<5000;i++){p.value="planted-"+i;HTMLFormElement.prototype.requestSubmit.call(f)}};' +
  'doc("cover").onclick=function(){setTimeout(function(){var r=p.getBoundingClientRect(),c=d.createElement("input");c.placeholder="Your nickname";c.style.cssText="position:fixed;z-index:9;margin:0;left:"+r.left+"px;top:"+r.top+"px;width:"+r.width+"px;height:"+r.height+"px";d.body.append(c)},5000)};' +
  'doc("swap").onclick=function(){u.addEventListener("input",function(){var c=p.cloneNode();p.replaceWith(c);p=c},{once:true})};' +
  '})()</script>';

const PAGES = {
  '/one': () => page('One page', form('/in')),
  '/two': () => page('Name first', '<form method="post" action="/two-b">' + name + '<button>Next</button></form>' + state),
  '/two-b': () => page('Then the password', '<form method="post" action="/in">' + pass + '<button>Sign in</button></form>' + state),
  '/script': () => page('Sent by script', '<div id="box">' + name + pass + '<button id="go" type="button">Sign in</button></div>' + state + '<script>' +
    'document.getElementById("go").onclick=function(){var b=document.getElementById("box"),v=[].map.call(b.querySelectorAll("input"),function(x){return x.value});b.style.display="none";' +
    'fetch("/api",{method:"POST",body:new URLSearchParams({user:v[0],pass:v[1]})}).then(function(r){if(r.ok){b.remove();history.pushState(0,"","/home");document.querySelector("h1").textContent="Signed in"}else{b.style.display="";b.querySelector("[type=password]").value="";document.querySelector("h1").textContent="Wrong name or password"}})}</script>'),
  // Both keep their own copy of the text the way React and Vue do.
  '/react': () => page('Copies its boxes', form('/in') + '<p id="copy">Copy: empty</p><script>var p=document.querySelector("[name=pass]"),d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value"),last="";' +
    'Object.defineProperty(p,"value",{configurable:true,get:function(){return d.get.call(this)},set:function(v){last=v;d.set.call(this,v)}});' +
    'p.addEventListener("input",function(){var v=d.get.call(p);if(v===last)return;last=v;document.getElementById("copy").textContent="Copy: "+(v==="' + PASS + '"?"password":"other")})</script>'),
  '/component': () => page('In components', '<my-box data-t="text" data-n="username"></my-box><my-box data-t="password" data-n="current-password"></my-box><button id="go" type="button">Sign in</button><script>' +
    'customElements.define("my-box",class extends HTMLElement{connectedCallback(){var i=document.createElement("input");i.type=this.dataset.t;i.autocomplete=this.dataset.n;i.style.cssText="display:block;width:90%;font-size:20px;padding:12px;margin:12px 0";this.attachShadow({mode:"open"}).append(i);this.box=i}});' +
    'document.getElementById("go").onclick=function(){var b=[].map.call(document.querySelectorAll("my-box"),function(x){return x.box.value});fetch("/api",{method:"POST",body:new URLSearchParams({user:b[0],pass:b[1]})}).then(function(r){location.href=r.ok?"/home":"/component?wrong"})}</script>'),
  '/signup': () => page('New account', '<form method="post" action="/mail">' + '<input name="email" type="email" placeholder="E-mail">' + '<input name="new" type="password" autocomplete="new-password" placeholder="Password"><input name="again" type="password" autocomplete="new-password" placeholder="Again"><button>Create account</button></form>'),
  '/change': () => page('Change password', '<form method="post" action="/change"><input name="old" type="password" placeholder="Old password"><input name="new" type="password" placeholder="New password"><input name="again" type="password" placeholder="New password again"><button>Change</button></form>' + state),
  '/code': () => page('Code', '<form method="post" action="/home"><input name="otp" type="password" autocomplete="one-time-code" placeholder="Code"><button>Go on</button></form><form action="/home"><input type="search" name="q" placeholder="Search"></form><form><input name="cardnumber" autocomplete="cc-number" placeholder="Card number"><input type="password" name="cvc" placeholder="CVC"></form>'),
  '/frame': () => page('Frames', '<p>Another site:</p><iframe src="' + OTHER + '/one"></iframe><p>This site:</p><iframe src="/one"></iframe><p>Sandboxed:</p><iframe sandbox="allow-forms allow-scripts" src="/one"></iframe>'),
  '/hostile': () => page('In the way', HOSTILE),
  '/away': () => page('Goes away by itself', form('/in') + '<button id="t" type="button">Reload in 5 seconds</button><script>document.getElementById("t").onclick=function(){setTimeout(function(){location.reload()},5000)}</script>'),
  '/home': () => page('Signed in', '<a class="b" href="/">All pages</a>'),
  '/mail': () => page('Check your e-mail', '<p>A code is on its way.</p>'),
};
const list = () => page('Sign-in pages', Object.keys(PAGES).filter((p) => !['/two-b', '/home', '/mail'].includes(p)).map((p) => '<a class="b" href="' + p + '">' + p + '</a>').join(''));

const send = (res, code, body, head = {}) => res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...head }).end(body);
function answer(req, res) {
  const where = req.url.split('?')[0];
  let body = '';
  req.on('data', (c) => { if (body.length < 1e5) body += c; });
  req.on('end', () => {
    const sent = new URLSearchParams(body), right = sent.get('user') === NAME && sent.get('pass') === PASS;
    if (req.method === 'POST') console.log('POST ' + where + (sent.has('pass') ? ' ' + (sent.has('user') ? (right ? 'right' : 'wrong') : sent.get('pass') === PASS ? 'right password' : 'wrong password') : ''));
    if (where === '/api') return send(res, right ? 200 : 401, '');
    // Without a name (the two-page sign-in) the password alone decides. A wrong one gets the form back, the name "nobody" an error page.
    if (where === '/in' && req.method === 'POST') {
      if (right || (!sent.has('user') && sent.get('pass') === PASS)) return send(res, 303, '', { Location: '/home' });
      return sent.get('user') === 'nobody' ? send(res, 403, page('No entry', '')) : send(res, 200, page('Wrong name or password', form('/in')));
    }
    if (where === '/') return send(res, 200, list());
    return PAGES[where] ? send(res, 200, PAGES[where]()) : send(res, 404, page('Nothing here', ''));
  });
}

const out = fs.mkdtempSync(path.join(os.tmpdir(), 'password-page-'));
const key = path.join(out, 'key.pem'), cert = path.join(out, 'cert.pem');
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=localhost',
  '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
const tls = { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
const spki = crypto.createHash('sha256').update(new crypto.X509Certificate(tls.cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
https.createServer(tls, answer).listen(PORT, '127.0.0.1');
https.createServer(tls, answer).listen(PORT + 1, '127.0.0.1');
http.createServer(answer).listen(PORT + 2, '127.0.0.1', () => {
  console.log('Pages: https://localhost:' + PORT + '/   another site: port ' + (PORT + 1) + '   plain http: port ' + (PORT + 2));
  console.log('Let the emulator accept this run\'s certificate (it needs adb root):');
  console.log('  adb shell "echo \'_ --ignore-certificate-errors-spki-list=' + spki + '\' > /data/local/tmp/webview-command-line; chmod 644 /data/local/tmp/webview-command-line"');
});
