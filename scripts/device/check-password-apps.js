#!/usr/bin/env node
// Does the phone's password app fill in and offer to save in Maglev's browser, and does it stay silent while Maglev is
// in charge? Steps and what is still open: check-password-apps.md.
//
//   node scripts/device/check-password-apps.js --serve                       only the test pages, for doing it by hand
//   node scripts/device/check-password-apps.js --apk <Maglev PR apk> [--private] [--out <folder>]
//
// It refuses anything but a rooted emulator: it sets the emulator's password app, clears Maglev PR's data, writes its
// choice of who is in charge into its settings file, and makes WebView accept this run's own certificate. It only ever
// touches com.maglev.pr. It never prints a password: pages and the test app say which text a box holds, not the text.

const { execFile, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const os = require('os');
const path = require('path');
const { promisify } = require('util');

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

// Never the blocking kind: the site below answers from this same process, and a page would wait for every adb command.
const run = promisify(execFile);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
/** The first true answer of ask, or null once the time is up. */
async function until(seconds, ask, every = 300) {
  for (const end = Date.now() + seconds * 1000; ; await sleep(every)) {
    const got = await ask();
    if (got) return got;
    if (Date.now() >= end) return null;
  }
}

// ---- The site ----

/** A certificate for localhost. Its keys are gone from the disk before this returns. */
async function certificate() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'password-apps-key-'));
  try {
    await run('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=DNS:localhost', '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem')]);
    // The name Android gives a certificate in its own store.
    const { stdout: hash } = await run('openssl', ['x509', '-in', path.join(dir, 'cert.pem'), '-noout', '-subject_hash_old']);
    return { key: fs.readFileSync(path.join(dir, 'key.pem')), cert: fs.readFileSync(path.join(dir, 'cert.pem')), storeName: `${hash.trim()}.0` };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const page = (title, body) => '<!doctype html><meta name="viewport" content="width=device-width"><title>' + title + '</title>' +
  '<style>input,button{display:block;width:80%;margin:16px;padding:12px;font-size:20px}</style>' + body;

// The page tells the server where its boxes are, which text they hold and how long it is. Reading that from the screen does not work:
// uiautomator gives nothing usable while Android's suggestion is open. Old WebViews have no visualViewport.
const form = (visit) => page('Sign in', `<p id="state">Boxes: empty</p><form method="post" action="/in?visit=${visit}">
<input id="pw-name" name="n" type="text" autocomplete="username"><input id="pw-pass" name="p" type="password" autocomplete="current-password">
<button id="pw-send">Sign in</button></form><script>
const boxes = ['pw-name', 'pw-pass'].map((id) => document.getElementById(id)), wanted = ${JSON.stringify([FILLED, TYPED])};
let last = '';
const holds = (box, i) => (!box.value ? 'empty' : box.value === wanted[0][i] ? 'filled' : box.value === wanted[1][i] ? 'typed' : 'other');
function say() {
  const now = boxes.map(holds), v = window.visualViewport || { offsetTop: 0, offsetLeft: 0, scale: 1 };
  document.getElementById('state').textContent = 'Boxes: ' + (now.every((x) => x === 'filled') ? 'filled' : now.every((x) => x === 'empty') ? 'empty' : 'typed');
  const at = boxes.map((box) => { const r = box.getBoundingClientRect(); return [(r.left - v.offsetLeft) * v.scale, (r.top - v.offsetTop) * v.scale, r.width * v.scale, r.height * v.scale]; });
  const text = JSON.stringify({ visit: '${visit}', holds: now, long: boxes.map((box) => box.value.length), at, wide: innerWidth, cursor: boxes.indexOf(document.activeElement) });
  if (text === last) return;
  last = text;
  fetch('/say', { method: 'POST', body: text }).catch(() => { last = ''; });
}
addEventListener('load', () => { say(); setInterval(say, 200); });
</script>`);

/** What the pages of this run said and sent, by the number in their address. A page of an earlier check has another number. */
const visits = new Map();
const visitOf = (id) => {
  if (!visits.has(id)) visits.set(id, { id, asked: 0, said: null, sent: null, letIn: false });
  return visits.get(id);
};

function serve(tls) {
  const basic = 'Basic ' + Buffer.from(FILLED.join(':')).toString('base64');
  return https.createServer(tls, (req, res) => {
    let body = '';
    req.setEncoding('utf8').on('data', (part) => { if (body.length < 10000) body += part; }).on('end', () => {
      const answer = (code, text, head = {}) => res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...head }).end(text);
      const url = new URL(req.url, SITE);
      const visit = visitOf(/^\d*$/.exec(url.searchParams.get('visit') ?? '')?.[0] ?? '');
      if (url.pathname === '/say') {
        try { const said = JSON.parse(body); visitOf(said.visit).said = said; } catch { /* Not from the page. */ }
        return res.writeHead(204).end();
      }
      if (url.pathname === '/login') { visit.asked++; return answer(200, form(visit.id)); }
      if (url.pathname === '/in') {
        const sent = new URLSearchParams(body);
        const held = [sent.get('n'), sent.get('p')].join('\n');
        visit.sent = held === TYPED.join('\n') ? 'typed' : held === FILLED.join('\n') ? 'filled' : 'other';
        return answer(200, page('Signed in', '<h1>Signed in</h1>'));
      }
      if (url.pathname !== '/box') return answer(404, page('Nothing', '<h1>Nothing here</h1>'));
      visit.asked++;
      if (req.headers.authorization === basic) { visit.letIn = true; return answer(200, page('Box', '<h1>Box signed in</h1>')); }
      return answer(401, page('No entry', '<h1>No entry</h1>'), { 'WWW-Authenticate': 'Basic realm="Library"' });
    });
  }).listen(PORT, '127.0.0.1');
}

// ---- The emulator ----

const adb = async (...a) => (await run('adb', a, { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 120000 })).stdout;
const shell = async (command) => (await adb('shell', command)).trim();
const tap = (x, y) => shell(`input tap ${Math.round(x)} ${Math.round(y)}`);
const middle = (at) => [(at.left + at.right) / 2, (at.top + at.bottom) / 2];
let api = 0;
let webView = 0;

/** What uiautomator said instead of a screen, for the message of a check that failed. */
let unread = '';
/**
 * Android's question about an app that hangs lies over every app. A new emulator's home screen can hang before this script
 * switches such questions off. It gets "Wait". One about Maglev is a failure and stays.
 */
async function answerHang(now) {
  const waitButton = now.find((n) => n.id === 'android:id/aerr_wait');
  if (!waitButton) return false;
  const about = now.filter((n) => n.app === waitButton.app).map((n) => n.text).filter(Boolean).join(' | ');
  must(!/maglev/i.test(about), `Android says that Maglev hangs (${about})`);
  console.log(`Answered Wait: ${about}`);
  await press(waitButton);
  return true;
}
/** What is on screen, or null when it could not be read: that is not the same as an empty screen. */
async function screen() {
  const file = '/data/local/tmp/password-apps.xml';
  const raw = await shell(`rm -f ${file}; uiautomator dump ${file} 2>&1; cat ${file} 2>/dev/null; true`);
  if (!raw.includes('</hierarchy>')) {
    unread = raw.slice(0, 200) || 'nothing';
    return null;
  }
  unread = '';
  const now = [...raw.matchAll(/<node ([^>]*)>/g)].map(([, node]) => {
    const get = (name) => (new RegExp(`(?:^| )${name}="([^"]*)"`).exec(node)?.[1] ?? '').replace(/&amp;/g, '&');
    const [left, top, right, bottom] = (get('bounds').match(/-?\d+/g) ?? [0, 0, 0, 0]).map(Number);
    return { text: get('text'), label: get('content-desc'), id: get('resource-id'), kind: get('class'), app: get('package'), on: get('checked') === 'true', cursor: get('focused') === 'true', left, top, right, bottom };
  });
  if (!(await answerHang(now))) return now;
  unread = 'a question about another app that hangs lay over it';
  return null;
}
const says = (words) => (n) => words.test(n.text) || words.test(n.label);
const typedIn = (n) => /EditText/.test(n.kind);
const offersToSave = (n) => n.id.endsWith('/autofill_save_yes');
async function wait(what, match, seconds = 20) {
  let seen = null;
  const node = await until(seconds, async () => {
    const now = await screen();
    seen = now ?? seen;
    return now?.find(match);
  });
  if (node) return node;
  // Not what a box holds: it can be a password.
  const texts = (seen ?? []).filter((n) => !typedIn(n)).map((n) => n.label || n.text).filter(Boolean).slice(0, 8);
  throw new Error(`${what} did not show (${unread ? `uiautomator: ${unread}; ` : ''}last seen: ${texts.join(' | ') || 'nothing'})`);
}
/** The screen once it can be read. "It is not there" counts only for a screen that was read. */
async function readScreen() {
  const now = await until(30, screen);
  must(now, `the screen could not be read (uiautomator: ${unread})`);
  return now;
}
const press = (node) => tap(...middle(node));

/**
 * A window of Android's own (uid 1000) that a dump of the screen leaves out, once it is drawn, stands still and takes taps.
 * Android makes a window before it draws it, and a tap sent in between lands on the page behind it.
 */
async function windowOfAndroid(match, seconds) {
  let before = '';
  let seen = false;
  const at = await until(seconds, async () => {
    const windows = (await shell('dumpsys window windows')).split(/^\s*Window #\d+ /m);
    const mine = windows.find((w) => match(w) && /\bmOwnerUid=1000\b/.test(w) && /\bmHasSurface=true\b/.test(w));
    const frame = /(?:\bmFrame|\sframe)=\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/.exec(mine ?? '');
    const still = frame && frame[0] === before && !/\bmDrawState=(?!HAS_DRAWN\b)|\bm(?:Local)?Animating=true\b/.test(mine);
    before = frame?.[0] ?? '';
    seen ||= !!frame;
    const [left, top, right, bottom] = (frame ?? []).slice(1).map(Number);
    return still && right > left && bottom > top && await takesTaps(/^Window\{(\S+) /.exec(mine)[1]) ? { left, top, right, bottom } : null;
  });
  return { at, seen };
}
/** Whether the part of Android that hands out the taps knows the window, and as one that is on screen. */
async function takesTaps(id) {
  const lines = (await shell('dumpsys input')).split('\n');
  return lines.some((l) => /\bname=/.test(l) && l.includes(id) && /\b(?:inputConfig|visible)=/.test(l) && !/\bNOT_VISIBLE\b|\bvisible=(?:false|0)\b/.test(l));
}

/** The windows Android hands a tap at this place to, the topmost first. */
async function windowsAt(x, y) {
  return (await shell('dumpsys input')).split('\n').filter((l) => /\bname=/.test(l) && !/\bNOT_VISIBLE\b|\bvisible=(?:false|0)\b/.test(l) &&
    [...(/\btouchableRegion=((?:\[-?\d+,-?\d+\])+)/.exec(l)?.[1] ?? '').matchAll(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/g)]
      .some(([, left, top, right, bottom]) => x >= +left && x < +right && y >= +top && y < +bottom))
    .map((l) => /\bname='?([^',]*)/.exec(l)[1]);
}
/**
 * Taps a window of Android's own and looks whether Android heard it. A new emulator can lose a tap: nothing hears of it and
 * the window stays as it was. Only then it is tapped again, and that is printed. What the tap has to bring about, a
 * filled box or a save, is for the check to see: this never says that it worked.
 */
async function pressWindow(what, match, place, heard) {
  let { at, seen } = await windowOfAndroid(match, 15);
  must(at, seen ? `${what} never took taps` : `${what} did not show`);
  for (let turn = 1; at; turn++) {
    const [x, y] = place(at);
    await tap(x, y);
    if (await until(5, heard)) return;
    ({ at } = await windowOfAndroid(match, 3));
    if (!at) return;
    const there = (await windowsAt(x, y)).join(' | ') || 'no window';
    must(turn < 3, `${what} is still open after ${turn} taps, and Android heard none (there: ${there})`);
    console.log(`A tap on ${what} was lost (there: ${there}). Tapping again.`);
  }
}

/** Android's suggestion. It comes a moment after the password app was asked. Android 8 gives it a popup's name. */
const pressSuggestion = () => pressWindow('the suggestion of the phone\'s app', (w) => /^Window\{\S+ \S+ (?:Autofill UI|PopupWindow:\S+)\}/.test(w), middle,
  () => /\bAutofillSession: autoFillApp\(/.test(log().slice(from)));

/**
 * Android's question whether to save. On Android 8 a dump of the screen leaves it out. There it is the only window of
 * Android's own that lies over apps (type 2038) and is no popup:
 * https://android.googlesource.com/platform/frameworks/base/+/refs/heads/oreo-release/services/autofill/java/com/android/server/autofill/ui/SaveUi.java
 */
const isSaveQuestion = (w) => /\bty=(?:2038|APPLICATION_OVERLAY)\b/.test(w) && !/^Window\{\S+ \S+ PopupWindow:/.test(w);
async function pressSave() {
  if (api >= 28) return press(await wait('the offer to save', offersToSave, 15));
  // Its Save button is the last one in the corner.
  const dp = Number(/(\d+)\s*$/.exec(await shell('wm density'))[1]) / 160;
  await pressWindow('the offer to save', isSaveQuestion, (at) => [at.right - 50 * dp, at.bottom - 40 * dp],
    () => /\bAutofillSaveUi: OneTimeListener\.onSave\(/.test(log().slice(from)));
}
async function asksToSave() {
  return api >= 28 ? (await readScreen()).some(offersToSave) : (await windowOfAndroid(isSaveQuestion, 3)).seen;
}

// Followed from the start and never cleared: clearing fails now and then on Android 8.
const logFile = path.join(out, 'log.txt');
let logcat = null;
let marks = 0;
let from = 0;
function followLog() {
  const tags = ['TestPasswords:V', 'AndroidRuntime:E', 'chromium:W', 'MaglevDebugAction:I', 'AutofillManager:V', 'AutofillManagerService:V',
    'AutofillManagerServiceImpl:V', 'AutofillSession:V', 'AutofillUI:V', 'FillUi:V', 'SaveUi:V', 'View.Autofill:V', 'cr_AutofillProvider:V',
    // What was left out of a request because it was not laid out, and whether a tap was dropped or reached the Save button of Android 8.
    'View:V', 'InputDispatcher:I', 'AutofillSaveUi:V',
    // Why a process ended: a crash in native code leaves nothing under AndroidRuntime.
    'libc:F', 'DEBUG:F', 'ActivityManager:I', 'lowmemorykiller:I', '*:S'];
  logcat = spawn('adb', ['logcat', '-v', 'threadtime', ...tags], { stdio: ['ignore', fs.openSync(logFile, 'w'), 'ignore'] });
}
const log = () => fs.readFileSync(logFile, 'utf8');
/** Writes a line to the emulator's log and waits until it is here, so everything before it is here too. Gives its place. */
async function mark() {
  const line = `mark ${++marks} of this run`;
  await shell(`log -t TestPasswords '${line}'`);
  must(await until(20, () => log().includes(line)), 'the emulator\'s log does not arrive, so nothing can be said about what the phone\'s app heard');
  return log().indexOf(line);
}
const told = (what) => log().slice(from).split('\n').filter((l) => l.includes(`TestPasswords: ${what} `)).map((l) => l.slice(l.indexOf('TestPasswords: ') + 15).trim());
/** Only lines about a password box count: every other text box of a screen may ask too. */
const aboutPasswords = (what) => told(what).filter((l) => !l.includes('passwords=0'));

/** What the phone's app was asked to fill, or a failure. page: the box is WebView's to describe, not Maglev's. */
async function asked(isPage) {
  const line = await until(10, () => aboutPasswords('fill').at(-1));
  if (line) return line;
  // Its Chromium has no AutofillProvider before 61: https://chromium.googlesource.com/chromium/src/+/refs/tags/58.0.3029.125/android_webview/java/src/org/chromium/android_webview/AwContents.java
  if (isPage && webView && webView < 61) throw new Skip(`WebView ${webView} of this image tells no password app about a page; that came with 61`);
  throw new Error(`the phone's app was never asked about a password box (${told('fill').length} requests without one)`);
}

const STORE = '/system/etc/security/cacerts';
/**
 * Puts the certificate among Android's own, for an image whose WebView is older than the switch that accepts it by its
 * key (Android 8 has WebView 58). The store is read-only, so a copy in memory lies over it until it is unmounted.
 */
async function trustInStore(tls) {
  const file = path.join(out, 'cert.pem');
  const copy = '/data/local/tmp/password-apps-store';
  fs.writeFileSync(file, tls.cert);
  await shell(`mkdir -p ${copy} && cp ${STORE}/* ${copy}/`);
  await adb('push', file, `${copy}/${tls.storeName}`);
  await shell(`mount -t tmpfs tmpfs ${STORE} && cp ${copy}/* ${STORE}/ && chown root:root ${STORE} ${STORE}/* && chmod 755 ${STORE} && chmod 644 ${STORE}/* && chcon u:object_r:system_file:s0 ${STORE} ${STORE}/*`);
}

let pid = '';
const processOf = () => shell(`pidof ${APP}; true`);
/** Why this process of Maglev ended, as Android 11 and later remember it. WebView's helper processes are in the same list. */
async function exitReason(id) {
  const record = await until(5, async () => (await shell(`dumpsys activity exit-info ${APP}`)).split('ApplicationExitInfo #').find((r) => r.includes(` pid=${id} `)));
  return record && [/ (reason=.*?) status=/, / description=(.*?) state=/].map((part) => part.exec(record)?.[1]).filter(Boolean).join(': ');
}
/** Fails when Maglev is no longer the process the check began with. */
async function stillRunning() {
  if (!pid || (await processOf()) === pid) return;
  const why = api >= 30 ? await exitReason(pid) : null;
  throw new Error(`Maglev closed by itself (${why || 'the reason is in log.txt, if Android gave one'})`);
}

/** adb drops the line while it starts again as root, and refuses that while the emulator is still coming up. */
async function becomeRoot() {
  const root = await until(120, async () => {
    try {
      await adb('root');
      await adb('wait-for-device');
      return (await shell('id -u')) === '0';
    } catch { return false; }
  }, 2000);
  must(root, 'adb did not become root on this emulator');
}

/** The answer of an action of the pull request build (DebugActionReceiver), which only the shell can send. */
async function action(name, params) {
  const id = `apps-${Date.now()}`;
  await shell(`am broadcast -a ${APP}.DEBUG_ACTION -n ${APP}/com.maglev.engine.debug.DebugActionReceiver --es action ${name} --es args '${JSON.stringify(params)}' --es id ${id}`);
  const said = await until(40, async () => {
    try {
      const now = JSON.parse(await shell(`cat /sdcard/Android/data/${APP}/files/debug/action-${id}.json 2>/dev/null; true`));
      return now.status === 'done' ? now : null;
    } catch { return null; }
  });
  return said ?? { ok: false, error: 'no answer' };
}

/**
 * Maglev as after an install, past its first-run setup. Before every check: a tab of the check before would come back with
 * the same boxes, and the typing would go there. Then who is in charge and the kind of tab. lineShown: Maglev has already
 * said which app is in charge, which it does once.
 */
async function start(inCharge, privately, lineShown) {
  pid = '';
  // A question to save that nobody answered stays over every app, and takes the taps meant for Maglev.
  await shell('cmd autofill destroy sessions; true');
  must((await shell(`pm clear ${APP}`)).includes('Success'), 'the data of Maglev PR could not be cleared');
  const permissions = api >= 33 ? ['POST_NOTIFICATIONS'] : api <= 29 ? ['READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE'] : [];
  for (const permission of permissions) await shell(`pm grant ${APP} android.permission.${permission}`);
  // The file PasswordCharge.kt keeps. With no file nobody has picked, so the phone's app, which is set, is in charge.
  const kept = [];
  if (inCharge === 'maglev') kept.push(['maglev_password_charge', '<string name="passwordManager">maglev</string>']);
  if (lineShown) kept.push(['maglev_password_switches', '<boolean name="lineShown" value="true" />']);
  for (const [name, value] of kept) {
    const dir = `/data/data/${APP}/shared_prefs`;
    const file = `${dir}/${name}.xml`;
    const owner = await shell(`stat -c %u:%g /data/data/${APP}`);
    await shell(`mkdir -p ${dir} && echo '<map>${value}</map>' > ${file} && chown ${owner} ${dir} ${file} && chmod 771 ${dir} && chmod 660 ${file} && restorecon -R ${dir}`);
  }
  let first = null;
  // Android can drop a start that comes while it still clears up the process before.
  for (let turn = 0; turn < 3 && !first; turn++) {
    // Without -W: for a dropped start that waits for minutes.
    await shell(`am start -n ${APP}/com.maglev.MainActivity`);
    first = await wait('Maglev\'s first screen', says(/^(Get started$|Transfers)/), 40).catch((e) => { if (turn === 2) throw e; return null; });
  }
  if (says(/^Get started$/)(first)) {
    await press(await wait('Skip setup', says(/^Skip setup$/)));
    await wait('Transfers', says(/^Transfers/), 40);
  }
  if (!privately) return;
  await action('open', { route: '/settings/browser-privacy' });
  const row = (on) => (n) => n.label === 'Private browsing' && n.on === on;
  await press(await wait('the Private browsing switch', row(false), 30));
  await wait('Private browsing, switched on', row(true));
}

/** Opens an address of the site in Maglev's browser, as if typed there: Maglev refuses this machine to a link of another app. */
async function open(where) {
  const visit = visitOf(String(visits.size + 1));
  const said = await action('open', { route: '/browse', params: { url: `${SITE}${where}?visit=${visit.id}`, open: `visit${visit.id}` } });
  must(await until(45, () => visit.asked), `Maglev did not ask the site for ${where} (${said.ok ? 'the browser opened' : said.error})`);
  return visit;
}

/** Opens the page with a form and waits for its script. */
async function openForm() {
  const visit = await open('/login');
  must(await until(30, () => visit.said), 'the page did not run its script');
  visit.view = await wait('the browser\'s page', (n) => n.app === APP && n.kind.endsWith('WebView') && n.right > n.left);
  return visit;
}

const NAME = 0;
const PASSWORD = 1;
/** Taps a box where the page says it is, right of its middle: a suggestion of the box above can lie over the left half. */
async function enter(visit, box) {
  for (let turn = 0; turn < 3; turn++) {
    const [x, y, w, h] = visit.said.at[box];
    const scale = (visit.view.right - visit.view.left) / visit.said.wide;
    await tap(visit.view.left + (x + w * 0.75) * scale, visit.view.top + (y + h / 2) * scale);
    if (await until(6, () => visit.said.cursor === box, 100)) return;
  }
  throw new Error(`a tap did not put the cursor into the ${box === NAME ? 'name' : 'password'} box`);
}

/** Types one letter after the other: a busy emulator loses letters of a word sent at once. One that never came is sent again. */
async function type(visit, box, text) {
  for (let i = 0; i < text.length; i++) {
    const came = () => visit.said.long[box] > i;
    for (let turn = 0; turn < 3 && !came(); turn++) {
      await shell(`input text ${text[i]}`);
      await until(5, came, 50);
    }
  }
}

/** Types the second pair into the form and sends it. between: what has to hold before it is sent. */
async function signIn(visit, between = async () => {}) {
  for (const box of [NAME, PASSWORD]) {
    await enter(visit, box);
    await type(visit, box, TYPED[box]);
    must(await until(20, () => visit.said.holds[box] === 'typed'), `the ${box === NAME ? 'name' : 'password'} box does not hold what was typed`);
  }
  await between();
  await shell('input keyevent 66');
  must(await until(20, () => visit.sent), 'the form was not sent');
  must(visit.sent === 'typed', 'the form was sent with something else than what was typed');
}

const nameOfSmallBox = (n) => n.label === 'Username' && typedIn(n);

// ---- The checks ----

class Skip extends Error {}
const must = (ok, why) => { if (!ok) throw new Error(why); };
const privately = args.includes('--private');
const tabs = privately ? 'private tab' : 'normal tab';
const results = [];
async function check(inCharge, what, steps, { lineShown = false } = {}) {
  const name = `${tabs}: ${what}`;
  try {
    await start(inCharge, privately, lineShown);
    pid = await processOf();
    from = await mark();
    await steps();
    await stillRunning();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (failure) {
    const closed = await stillRunning().then(() => null, (e) => e);
    const e = closed && closed.message !== failure.message ? new Error(`${closed.message}; ${failure.message}`) : failure;
    const skipped = e instanceof Skip;
    results.push({ name, ok: skipped, ...(skipped ? { skipped } : {}), why: e.message });
    console.log(`${skipped ? 'SKIP' : 'FAIL'} ${name}: ${e.message}`);
    try {
      const { stdout } = await run('adb', ['exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 64 << 20, timeout: 60000 });
      fs.writeFileSync(path.join(out, `${results.length}.png`), stdout);
    } catch { /* No picture. */ }
  }
}

async function phoneInCharge() {
  await check('phone', "the phone's app is told the page's address and fills it in", async () => {
    const visit = await openForm();
    await enter(visit, NAME);
    const line = await asked(true);
    must(line.includes('sites=[localhost]'), `it was told another address: ${line}`);
    await pressSuggestion();
    must(await until(10, () => visit.said.holds.every((x) => x === 'filled')), `a tap on the suggestion left the boxes ${visit.said.holds.join(' and ')}`);
  });
  await check('phone', "the phone's app offers to save", async () => {
    const visit = await openForm();
    await signIn(visit, () => asked(true));
    await pressSave();
    const line = await until(10, () => aboutPasswords('save').at(-1));
    must(line?.includes('filled=2'), `the save did not reach the phone's app with both boxes (${line ?? told('save').at(-1) ?? 'it heard of no save'})`);
  });
  const smallBox = async () => {
    const visit = await open('/box');
    // Android 8 puts the cursor into the first box of a new window, so the suggestion can open with the small box. The
    // screen can't be read under it, and there is nothing to tap first.
    const early = () => api < 28 && aboutPasswords('fill').length > 0;
    let box = null;
    await until(40, async () => early() || (box = (await screen())?.find(nameOfSmallBox)));
    must(box || early(), `the small box did not show${unread ? ` (uiautomator: ${unread})` : ''}`);
    if (box) await press(box);
    const line = await asked(false).catch((e) => { throw new Error(`${e.message}${box?.cursor ? '; the name box had the cursor before the tap' : ''}`); });
    must(line.includes('localhost'), `it was not told the address: ${line}`);
    await pressSuggestion();
    await wait('the name in the small box', (n) => nameOfSmallBox(n) && n.text === FILLED[NAME], 15);
    must(!(await readScreen()).some(says(/^Save sign-in$/)), 'Maglev offers to save too');
    await press(await wait('the Sign in button', says(/^Sign in$/)));
    must(await until(20, () => visit.letIn), 'the site was not sent the right name and password');
    await wait('the page behind the box', says(/^Box signed in$/));
  };
  await check('phone', "the phone's app fills in the small sign-in box", smallBox);
  // The first small box grows when the line about who is in charge comes in, and React Native lays it out anew. No later one does.
  await check('phone', "the phone's app fills in a small sign-in box that has nothing more to say", smallBox, { lineShown: true });
}

async function maglevInCharge() {
  const silent = async () => {
    await mark();
    for (const what of ['fill', 'save']) must(!aboutPasswords(what).length, `it was told: ${aboutPasswords(what).at(-1)}`);
  };
  await check('maglev', "with Maglev in charge, the phone's app hears nothing about a page", async () => {
    const visit = await openForm();
    await signIn(visit, async () => { await sleep(5000); await silent(); });
    await wait('the next page', says(/^Signed in$/));
    await sleep(3000);
    must(!(await asksToSave()), 'the phone\'s app offers to save');
    await silent();
  });
  await check('maglev', "with Maglev in charge, the phone's app hears nothing about the small box", async () => {
    await open('/box');
    await press(await wait('the small box', nameOfSmallBox, 40));
    await wait('the cursor in the small box', (n) => nameOfSmallBox(n) && n.cursor);
    await sleep(5000);
    await silent();
    await press(await wait('the Cancel button', says(/^Cancel$/)));
  });
}

async function main() {
  const tls = await certificate();
  const server = serve(tls);
  if (args.includes('--serve')) {
    console.log(`${SITE}/login and ${SITE}/box. The name and password are in this file. Stop with Ctrl+C.`);
    return;
  }
  const flags = '/data/local/tmp/webview-command-line';
  const undo = [];
  try {
    const apk = option('--apk');
    must(apk, 'Pass --apk <Maglev PR apk> or --serve');
    await until(60, () => shell('true').then(() => true, () => false), 2000);
    must((await shell('getprop ro.kernel.qemu')) === '1' || (await shell('getprop ro.boot.qemu')) === '1', 'This runs on an emulator only');
    undo.push('settings delete secure autofill_service', `rm -f ${flags}`, 'cmd autofill set log_level off');
    await becomeRoot();
    api = Number(await shell('getprop ro.build.version.sdk'));
    const built = await run('bash', [path.join(__dirname, 'password-app/build.sh'), path.join(out, 'app')]);
    await adb('install', '-r', built.stdout.trim().split('\n').at(-1));
    await adb('install', '-r', apk);
    await adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`);
    // WebView on an emulator reads extra switches from this file, and this one accepts a certificate by its key.
    // https://chromium.googlesource.com/chromium/src/+/main/android_webview/docs/commandline-flags.md
    const spki = crypto.createHash('sha256').update(new crypto.X509Certificate(tls.cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
    const version = /Current WebView package[^\n]*\(\S+, ([\d.]+)\)/.exec(await shell('dumpsys webviewupdate'))?.[1];
    webView = Number(version?.split('.')[0] ?? 0);
    // Before 116 WebView keeps hold of the fonts of Google's services, and Android then ends Maglev whenever those restart,
    // as they do on a new emulator: https://chromium.googlesource.com/chromium/src/+/refs/tags/109.0.5414.123/content/public/android/java/src/org/chromium/content/browser/font/AndroidFontLookupImpl.java
    const noFonts = webView < 116 ? ' --disable-features=AndroidDownloadableFontsMatching' : '';
    await shell(`echo '_ --ignore-certificate-errors-spki-list=${spki}${noFonts}' > ${flags} && chmod 644 ${flags}`);
    if (api < 28) {
      undo.push(`umount ${STORE}`);
      await trustInStore(tls);
    }
    // A slow emulator's "isn't responding" question lies over Maglev and takes the taps.
    for (const setting of ['settings put global hide_error_dialogs 1', 'svc power stayon true', 'input keyevent KEYCODE_WAKEUP', 'wm dismiss-keyguard']) await shell(setting);
    await shell(`settings put secure autofill_service ${TEST_APP}/.TestPasswords`);
    // A new emulator fetches Google's settings in its first minutes, and Android then ends every open suggestion.
    if (api >= 31) {
      undo.push('cmd device_config set_sync_disabled_for_tests none');
      await shell('cmd device_config set_sync_disabled_for_tests until_reboot');
    }
    // Android then logs why it asks a password app or not. It writes how long a value is, never the value.
    await shell('cmd autofill set log_level verbose; true');
    followLog();
    console.log(`Android ${await shell('getprop ro.build.version.release')}, WebView ${version ?? 'unknown'}`);
    await phoneInCharge();
    await maglevInCharge();
  } finally {
    for (const command of undo) { try { await shell(command); } catch { /* The emulator is gone. */ } }
    logcat?.kill();
    server.close();
    server.closeAllConnections();
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2));
  }
  process.exitCode = results.length && results.every((r) => r.ok) ? 0 : 1;
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
