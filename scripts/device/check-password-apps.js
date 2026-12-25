#!/usr/bin/env node
// Does the phone's password app fill in and offer to save in Maglev's browser, and does it stay silent while Maglev is
// in charge? Steps and what is still open: check-password-apps.md.
//
//   node scripts/device/check-password-apps.js --serve                       only the test pages, for doing it by hand
//   node scripts/device/check-password-apps.js --apk <Maglev PR apk> [--private] [--out <folder>]
//
// It refuses anything but a rooted emulator: it sets the emulator's password app, writes Maglev PR's choice of who is in
// charge into its settings file, and makes WebView accept this run's own certificate. It only ever touches com.maglev.pr.
// It never prints a password: pages and the test app say whether a box holds the expected text, not what it holds.

const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const PORT = 18891;
const SITE = `https://localhost:${PORT}`;
const APP = 'com.maglev.pr';
const TEST_APP = 'com.maglev.testpasswords';
// Made up. The first pair is what the test app fills in (password-app/TestPasswords.java); the second is typed.
const FILLED = ['reader', 'paper-lantern-7'];
const TYPED = ['writer', 'copper-kettle-4'];
const out = option('--out') ?? fs.mkdtempSync(path.join(os.tmpdir(), 'password-apps-'));
fs.mkdirSync(out, { recursive: true });

// ---- The site ----

function certificate() {
  const key = path.join(out, 'key.pem');
  const cert = path.join(out, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

const page = (title, body) => '<!doctype html><meta name="viewport" content="width=device-width"><title>' + title + '</title>' +
  '<style>input,button{display:block;width:80%;margin:16px;padding:12px;font-size:20px}</style>' + body;

const form = page('Sign in', `<p id="state">Boxes: empty</p><form method="post" action="/in">
<input id="pw-name" name="n" type="text" autocomplete="username"><input id="pw-pass" name="p" type="password" autocomplete="current-password">
<button id="pw-send">Sign in</button></form><script>
const n = document.getElementById('pw-name'), p = document.getElementById('pw-pass'), wanted = ${JSON.stringify(FILLED)};
setInterval(() => { document.getElementById('state').textContent = 'Boxes: ' + (n.value === wanted[0] && p.value === wanted[1] ? 'filled' : n.value || p.value ? 'typed' : 'empty'); }, 200);
</script>`);

function serve(tls) {
  const basic = 'Basic ' + Buffer.from(FILLED.join(':')).toString('base64');
  return https.createServer(tls, (req, res) => {
    const answer = (code, body, head = {}) => res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...head }).end(body);
    const where = req.url.split('?')[0];
    if (where === '/login') return answer(200, form);
    if (where === '/in') return answer(200, page('Signed in', '<h1>Signed in</h1>'));
    if (where !== '/box') return answer(404, page('Nothing', '<h1>Nothing here</h1>'));
    if (req.headers.authorization === basic) return answer(200, page('Box', '<h1>Box signed in</h1>'));
    return answer(401, page('No entry', '<h1>No entry</h1>'), { 'WWW-Authenticate': 'Basic realm="Library"' });
  }).listen(PORT, '127.0.0.1');
}

// ---- The emulator ----

const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
const shell = (command) => adb('shell', command).trim();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

function screen() {
  let xml = '';
  try { xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty'); } catch { return []; }
  return [...xml.matchAll(/<node ([^>]*)>/g)].map(([, raw]) => {
    const get = (name) => (new RegExp(`(?:^| )${name}="([^"]*)"`).exec(raw)?.[1] ?? '').replace(/&amp;/g, '&');
    const [left, top, right, bottom] = (get('bounds').match(/-?\d+/g) ?? [0, 0, 0, 0]).map(Number);
    return { text: get('text'), label: get('content-desc'), id: get('resource-id'), kind: get('class'), on: get('checked') === 'true', left, top, right, bottom };
  });
}
const says = (words) => (n) => words.test(n.text) || words.test(n.label);
const hasId = (id) => (n) => n.id === id || n.id.endsWith('/' + id);
async function wait(what, match, seconds = 20) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) {
    const node = screen().find(match);
    if (node) return node;
  }
  throw new Error(`${what} did not show`);
}
const press = (node) => shell(`input tap ${(node.left + node.right) >> 1} ${(node.top + node.bottom) >> 1}`);
// The suggestion is a window of Android's own that a dump of the screen leaves out. It hangs right under its box.
const pressSuggestion = (box) => shell(`input tap ${box.left + 80} ${box.bottom + Math.round((box.bottom - box.top) * 0.6)}`);

const clearLog = () => adb('logcat', '-c');
/** What the test app was told since clearLog(). Only lines about a password box count: every other text box of a screen may ask too. */
const told = (what) => adb('logcat', '-d', '-s', 'TestPasswords:I').split('\n').filter((l) => l.includes(`: ${what} `) && !l.includes('passwords=0'));
async function tellsWithin(what, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) if (told(what).length) return told(what).at(-1);
  return null;
}

async function start(inCharge) {
  shell(`am force-stop ${APP}`);
  // The file PasswordCharge.kt keeps. With no file nobody has picked, so the phone's app, which is set, is in charge.
  const file = `/data/data/${APP}/shared_prefs/maglev_password_charge.xml`;
  if (inCharge === 'maglev') {
    const owner = shell(`stat -c %u:%g /data/data/${APP}`);
    shell(`mkdir -p /data/data/${APP}/shared_prefs && echo '<map><string name="passwordManager">maglev</string></map>' > ${file} && chown ${owner} ${file} && chmod 660 ${file} && restorecon ${file}`);
  } else {
    shell(`rm -f ${file}`);
  }
  shell(`monkey -p ${APP} -c android.intent.category.LAUNCHER 1`);
  for (let i = 0; i < 25; i++) {
    const now = screen();
    const next = now.find(says(/^(Get started|Not now|Skip|Continue|Close|Got it)$/));
    if (next) press(next);
    else if (now.some(says(/^Transfers/))) return;
    await sleep(1500);
  }
  throw new Error('Maglev PR did not reach its first screen');
}

async function open(where) {
  shell(`am start -a android.intent.action.VIEW -d maglev://browser ${APP}`);
  press(await wait('the address bar', says(/^(Address|Search or type)/)));
  await sleep(1000);
  shell(`input text '${SITE}${where}'`);
  shell('input keyevent 66');
}

async function setPrivate(on) {
  shell(`am start -a android.intent.action.VIEW -d maglev://settings/browser-privacy ${APP}`);
  const row = await wait('the Private browsing switch', (n) => n.label === 'Private browsing');
  if (row.on !== on) press(row);
  await sleep(1000);
}

// ---- The checks ----

const results = [];
async function check(name, run) {
  try {
    await run();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (e) {
    results.push({ name, ok: false, why: e.message });
    console.log(`FAIL ${name}: ${e.message}`);
    try { fs.writeFileSync(path.join(out, `${results.length}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 64 << 20 })); } catch { /* No picture. */ }
  }
}
const must = (ok, why) => { if (!ok) throw new Error(why); };

async function phoneInCharge(tabs) {
  await check(`${tabs}: the phone's app is told the page's address and fills it in`, async () => {
    clearLog();
    await open('/login?fill');
    const box = await wait('the name box', hasId('pw-name'), 40);
    press(box);
    const line = await tellsWithin('fill', 10);
    must(line, 'the phone\'s app was never asked');
    must(line.includes('sites=[localhost]'), `it was told another address: ${line}`);
    pressSuggestion(box);
    await wait('the filled-in page', says(/^Boxes: filled$/), 10);
  });
  await check(`${tabs}: the phone's app offers to save`, async () => {
    clearLog();
    await open('/login?save');
    press(await wait('the name box', hasId('pw-name'), 40));
    shell(`input text ${TYPED[0]}`);
    press(await wait('the password box', hasId('pw-pass')));
    shell(`input text ${TYPED[1]}`);
    shell('input keyevent 66');
    press(await wait('the offer to save', hasId('autofill_save_yes'), 15));
    must((await tellsWithin('save', 10))?.includes('filled=2'), 'the save did not reach the phone\'s app with both boxes');
  });
  await check(`${tabs}: the phone's app fills in the small sign-in box`, async () => {
    clearLog();
    await open('/box');
    const box = await wait('the small box', (n) => n.label === 'Username' && /EditText/.test(n.kind), 40);
    must(!screen().some(says(/^Save sign-in$/)), 'Maglev offers to save too');
    press(box);
    const line = await tellsWithin('fill', 10);
    must(line, 'the phone\'s app was never asked');
    must(line.includes('localhost'), `it was not told the address: ${line}`);
    pressSuggestion(box);
    await sleep(1500);
    press(await wait('the Sign in button', (n) => n.label === 'Sign in' || n.text === 'Sign in'));
    await wait('the page behind the box', says(/^Box signed in$/), 20);
  });
}

async function maglevInCharge(tabs) {
  await check(`${tabs}: with Maglev in charge, the phone's app hears nothing about a page`, async () => {
    clearLog();
    await open('/login?quiet');
    press(await wait('the name box', hasId('pw-name'), 40));
    shell(`input text ${TYPED[0]}`);
    press(await wait('the password box', hasId('pw-pass')));
    shell(`input text ${TYPED[1]}`);
    must(!(await tellsWithin('fill', 5)), `it was told: ${told('fill').at(-1)}`);
    shell('input keyevent 66');
    await wait('the next page', says(/^Signed in$/), 20);
    await sleep(3000);
    must(!screen().some(hasId('autofill_save_yes')), 'the phone\'s app offers to save');
    must(!told('save').length, 'a save reached the phone\'s app');
  });
  await check(`${tabs}: with Maglev in charge, the phone's app hears nothing about the small box`, async () => {
    clearLog();
    await open('/box?quiet');
    press(await wait('the small box', (n) => n.label === 'Username' && /EditText/.test(n.kind), 40));
    must(!(await tellsWithin('fill', 5)), `it was told: ${told('fill').at(-1)}`);
    press(await wait('the Cancel button', (n) => n.label === 'Cancel' || n.text === 'Cancel'));
  });
}

async function main() {
  const tls = certificate();
  const server = serve(tls);
  if (args.includes('--serve')) {
    console.log(`${SITE}/login and ${SITE}/box. The name and password are in this file. Stop with Ctrl+C.`);
    return;
  }
  const apk = option('--apk');
  if (!apk) throw new Error('Pass --apk <Maglev PR apk> or --serve');
  must(shell('getprop ro.kernel.qemu') === '1' || shell('getprop ro.boot.qemu') === '1', 'This runs on an emulator only');
  adb('root');
  adb('wait-for-device');
  const flags = '/data/local/tmp/webview-command-line';
  const service = `${TEST_APP}/.TestPasswords`;
  try {
    adb('install', '-r', execFileSync('bash', [path.join(__dirname, 'password-app/build.sh'), path.join(out, 'app')], { encoding: 'utf8' }).trim().split('\n').at(-1));
    adb('install', '-r', apk);
    adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);
    // WebView on an emulator reads extra switches from this file, and this one accepts a certificate by its key.
    // https://chromium.googlesource.com/chromium/src/+/main/android_webview/docs/commandline-flags.md
    const spki = crypto.createHash('sha256').update(new crypto.X509Certificate(tls.cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
    shell(`echo '_ --ignore-certificate-errors-spki-list=${spki}' > ${flags} && chmod 644 ${flags}`);
    shell(`settings put secure autofill_service ${service}`);
    console.log(`Android ${shell('getprop ro.build.version.release')}, WebView ${/\(([^)]*)\)/.exec(shell('dumpsys webviewupdate | grep "Current WebView package"'))?.[1] ?? 'unknown'}`);
    for (const [who, run] of [['phone', phoneInCharge], ['maglev', maglevInCharge]]) {
      await start(who);
      await setPrivate(args.includes('--private'));
      await run(args.includes('--private') ? 'private tab' : 'normal tab');
    }
  } finally {
    for (const undo of [`settings delete secure autofill_service`, `rm -f ${flags}`]) { try { shell(undo); } catch { /* The emulator is gone. */ } }
    server.close();
  }
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  process.exitCode = results.every((r) => r.ok) ? 0 : 1;
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
