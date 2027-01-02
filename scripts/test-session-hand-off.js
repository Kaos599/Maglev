#!/usr/bin/env node
// A download the site stopped goes on with the browser's session (specs/link-downloads/PassedCheck.tla): what the
// page and the card say, when the browser asks again, and that it asks once per changed session and never in a loop.
// Needs Node 22.18+ (runs the TypeScript source directly).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const KT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra !== undefined ? ` (${extra})` : ''}`);
  }
}
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

/** A hand-off with a fake browser session and a fake engine whose answers the test gives by hand. */
function rig(H, over = {}) {
  const r = {
    view: { state: 'needs_link', sessionWait: 'open', tabPrivate: false },
    jar: { Cookie: 'a=1', 'User-Agent': 'UA' },
    asked: [], tapped: [], open: [], taps: [], timers: [], done: 0, noes: 0, reads: 0, ...over,
  };
  r.h = H.createSessionHandOff({
    view: () => r.view,
    readHeaders: async () => { r.reads++; if (r.failReads) throw new Error('no cookies'); return r.jar; },
    ask: (headers, tapped) => { r.asked.push(headers); r.tapped.push(tapped === true); return new Promise((resolve) => r.open.push(resolve)); },
    onTaken: () => { r.done++; },
    onNo: () => { r.noes++; },
    onTap: (t) => { r.taps.push(t); },
    ready: () => r.before,
    later: (ms, fn) => { const t = { ms, fn, off: false }; r.timers.push(t); return () => { t.off = true; }; },
  });
  r.tap = async () => { r.h.tap(); await tick(); };
  /** The time of the last timer is over. */
  r.pass = async () => { const t = r.timers.at(-1); if (t && !t.off) { t.off = true; t.fn(); } await tick(); };
  r.answer = async (res) => { r.open.shift()(res); await tick(); };
  r.load = async (page) => { r.h.looked(page); await tick(); };
  return r;
}

async function main() {
  const H = await import('../utils/browser/sessionHandOff.ts');
  const copy = await import('../utils/downloadCopy.ts');
  const { sessionCopy, queueCopy } = await import('../constants/copy.ts');
  const { browserCopy } = await import('../constants/browserCopy.ts');
  const { MockDownloads } = await import('../modules/maglev-engine/src/MaglevMockDownloads.ts');
  const REFUSED = { ok: false, code: 'SITE_CHECK' };

  console.log('one step');
  const s = { busy: false, lastSent: null, key: 'k', tabPrivate: false, state: 'needs_link', sessionWait: 'open' };
  check('a session not sent yet is asked', H.nextStep(s) === 'ask');
  check('the same session is not sent again', H.nextStep({ ...s, lastSent: 'k' }) === 'wait');
  check('never two at a time: a change meanwhile waits for the answer', H.nextStep({ ...s, busy: true }) === 'later');
  check('a private tab never starts a try', H.nextStep({ ...s, tabPrivate: true }) === 'stop' && H.nextStep({ ...s, tabPrivate: true, busy: true }) === 'stop');
  for (const w of ['over', null, undefined]) check(`sessionWait ${w} stops`, H.nextStep({ ...s, sessionWait: w }) === 'stop');
  for (const st of ['downloading', 'paused', 'error', 'finished']) check(`a download that is ${st} stops it`, H.nextStep({ ...s, state: st }) === 'stop');

  console.log('what a session is');
  const key = H.sessionKey;
  check('the cookies and the user agent', new Set([key({}), key({ Cookie: 'a' }), key({ 'User-Agent': 'a' }), key({ Cookies: [{ host: 'x', cookie: 'a' }] }), key({ Cookies: [{ host: 'y', cookie: 'a' }] })]).size === 5);
  const jar = (...c) => key({ Cookie: 'b=2; a=1', Cookies: c });
  const [one, two] = [{ host: 'x', cookie: 'a=1; b=2', path: '/' }, { host: 'y', cookie: 'c=3', hostOnly: true }];
  check('another order of the same cookies is the same session', jar(one, two) === key({ Cookie: 'a=1; b=2', Cookies: [two, { ...one, cookie: 'b=2; a=1' }] }));
  check('the scope of a cookie counts', new Set([jar(one), jar({ ...one, path: '/a' }), jar({ ...one, hostOnly: true }), jar({ ...one, secure: true })]).size === 4);
  check('not the referer or the origin', key({ Cookie: 'a', Referer: 'r', RetryOrigin: 'o', Origin: 'p' }) === key({ Cookie: 'a' }));

  console.log('asking');
  let r = rig(H);
  await r.load();
  check('the first finished load asks once, with that session', r.asked.length === 1 && r.asked[0].Cookie === 'a=1');
  await r.load(); await r.load();
  check('loads while it runs start no second one', r.asked.length === 1);
  await r.answer(REFUSED);
  check('nothing changed meanwhile: no second try after the answer', r.asked.length === 1);
  await r.load();
  check('another load with the same session asks nothing', r.asked.length === 1);
  r.jar = { ...r.jar, Cookie: 'a=2' };
  check('a change alone asks nothing: only a load does', r.asked.length === 1);
  await r.load();
  check('a load after a change asks once more', r.asked.length === 2 && r.asked[1].Cookie === 'a=2');
  r.jar = { ...r.jar, Cookie: 'a=3' };
  await r.load(); await r.load();
  check('still one at a time', r.asked.length === 2);
  await r.answer(REFUSED);
  check('a session that changed during the try is asked once when it ends', r.asked.length === 3 && r.asked[2].Cookie === 'a=3');
  await r.answer({ ok: true });
  check('taken: told once', r.done === 1);
  r.jar = { ...r.jar, Cookie: 'a=4' };
  await r.load();
  check('taken: it is over', r.asked.length === 3 && r.done === 1);

  console.log('answers that are not the file');
  for (const code of ['INVALID_STATE', 'AUTH_REQUIRED', 'LINK_REFUSED', 'PAGE_INSTEAD', 'HTTP_STATUS', 'NETWORK']) {
    r = rig(H);
    await r.load();
    await r.answer({ ok: false, code });
    const quiet = r.asked.length === 1 && r.done === 0;
    r.jar = { ...r.jar, Cookie: 'b=1' };
    await r.load();
    check(`${code}: waits for the next change`, quiet && r.asked.length === 2);
  }
  r = rig(H);
  r.h = H.createSessionHandOff({ view: () => r.view, readHeaders: async () => r.jar, ask: async () => { r.asked.push(1); throw new Error('bridge'); }, onTaken: () => { r.done++; } });
  await r.load();
  r.jar = { Cookie: 'z' };
  await r.load();
  check('a call that throws neither ends nor blocks it', r.asked.length === 2 && r.done === 0);

  console.log('a try the site never answered');
  for (const code of ['BLOCKED', 'NETWORK', 'HTTP_STATUS']) {
    r = rig(H);
    await r.load();
    await r.load();
    await r.answer({ ok: false, code });
    check(`${code}: not asked again by itself`, r.asked.length === 1);
    await r.load();
    check(`${code}: the same session is asked again at the next load`, r.asked.length === 2);
  }

  r = rig(H);
  await r.load('page-1');
  await r.answer({ ok: false, code: 'HTTP_STATUS', httpStatus: 503 });
  for (let i = 0; i < 5; i++) await r.load('page-1');
  check('a page that changes its title is no new page: a busy site is not asked at each change', r.asked.length === 1);
  await r.load('page-2');
  check('the next page asks again', r.asked.length === 2);
  r = rig(H, { view: null });
  await r.load('page-1');
  r.view = { state: 'needs_link', sessionWait: 'open', tabPrivate: false };
  r.h.known();
  await tick();
  check('a page seen before the download is known still gets its look', r.asked.length === 1);

  console.log('a sign-in finished while a busy site is left alone');
  const BUSY = (secs) => ({ ok: false, code: 'HTTP_STATUS', httpStatus: 503, retryAfterSecs: secs });
  r = rig(H);
  await r.load('page-1');
  await r.answer(BUSY(30));
  check('one look is due when the time is over, not before', r.timers.length === 1 && r.timers[0].ms === 30000 && r.asked.length === 1);
  r.jar = { ...r.jar, Cookie: 'signed=1' };
  await r.load('page-2');
  await r.answer(BUSY(15));
  check('the page you signed in on keeps its look', r.timers.filter((t) => !t.off).length === 1 && r.timers.at(-1).ms === 15000);
  await r.pass();
  check('and is asked once the time is over, with the session you have now', r.asked.length === 3 && r.asked[2].Cookie === 'signed=1');
  await r.answer(BUSY(30));
  check('busy again: no look after look', r.timers.every((t) => t.off) && r.asked.length === 3);
  await r.load('page-3');
  await r.answer(BUSY(30));
  check('the next page gets its own', r.timers.filter((t) => !t.off).length === 1);
  r.h.close();
  check('closed: nothing is due any more', r.timers.every((t) => t.off));
  r = rig(H);
  await r.load('page-1');
  await r.answer({ ok: false, code: 'NETWORK' });
  check('no network names no time: nothing is due', r.timers.length === 0);

  console.log('a sign-in that ends on the same page');
  r = rig(H);
  await r.load('page-1');
  await r.answer(REFUSED);
  await r.load('page-1');
  check('the same page with the same session is not asked', r.asked.length === 1);
  r.jar = { ...r.jar, Cookie: 'a=2' };
  await r.load('page-1');
  check('the same page with a changed session is asked once', r.asked.length === 2);
  await r.answer({ ok: false, code: 'NETWORK' });
  await r.load('page-1');
  check('and not at every change of its title', r.asked.length === 2);

  console.log('Try the download again');
  r = rig(H);
  await r.load('page-1');
  await r.answer(REFUSED);
  await r.tap();
  check('a tap asks with a session the site said no to, and says it is a tap', r.asked.length === 2 && eq(r.tapped, [false, true]) && eq(r.taps, ['asking']));
  await r.tap(); await r.tap();
  check('more taps before the answer are nothing', r.asked.length === 2 && r.taps.length === 1);
  await r.answer(REFUSED);
  check('its no is told to the strip and is not one of the automatic ones', eq(r.taps, ['asking', 'no']) && r.noes === 1 && r.asked.length === 2);
  await r.load('page-1'); await r.load('page-2');
  check('it starts nothing after it', r.asked.length === 2);
  r = rig(H, { view: { state: 'needs_link', sessionWait: 'over', tabPrivate: false, more: false } });
  await r.load('page-1');
  await r.tap();
  check('after the last no it still asks', r.asked.length === 1 && r.tapped[0]);
  await r.answer({ ok: true });
  check('and the download goes on', r.done === 1);
  r = rig(H);
  await r.load('page-1');
  await r.tap(); await r.tap();
  check('a tap during another try waits for its answer', r.asked.length === 1 && eq(r.taps, ['asking']));
  await r.answer(REFUSED);
  check('and is then one try', r.asked.length === 2 && r.tapped[1]);
  r = rig(H);
  await r.load('page-1');
  await r.tap();
  await r.answer({ ok: true });
  check('unless that answer was the file', r.asked.length === 1 && r.done === 1);
  r = rig(H);
  await r.tap();
  await r.answer(BUSY(24));
  check('a busy site: the strip hears how long', eq(r.taps[1], { wait: 24 }) && r.timers.length === 1 && r.timers[0].ms === 24000);
  await r.pass();
  check('and when that time is over the words go, with nothing asked by itself after a tap', r.taps.length === 3 && r.taps[2] === null && r.asked.length === 1);
  r = rig(H);
  await r.tap();
  await r.answer(BUSY(24));
  await r.tap();
  check('a new tap takes the old words along', r.timers[0].off && eq(r.taps[2], 'asking'));
  await r.answer(BUSY(9));
  r.h.close();
  check('closed: no words are due either', r.timers.every((t) => t.off));
  r = rig(H);
  await r.tap();
  await r.answer(BUSY(24));
  await r.load('page-1');
  await r.answer(REFUSED);
  check('a later no by itself ends them too', r.noes === 1 && r.timers[0].off);

  console.log('a try from before the page was opened again');
  let free;
  r = rig(H, { before: new Promise((ok) => { free = ok; }) });
  await r.load('page-1');
  await r.tap();
  check('a look and a tap wait for its answer, with the button busy', r.asked.length === 0 && r.reads === 0 && eq(r.taps, ['asking']));
  r.jar = { ...r.jar, Cookie: 'signed=1' };
  free(); await tick();
  check('then the look asks with the session of now', r.asked.length === 1 && r.asked[0].Cookie === 'signed=1');
  await r.answer(REFUSED);
  check('and the tap gets its own try and its answer', r.asked.length === 2 && r.tapped[1]);
  await r.answer(REFUSED);
  check('told to the strip', eq(r.taps, ['asking', 'no']));
  let endSent;
  const sent = H.sendAsk('d1', () => new Promise((ok) => { endSent = ok; }));
  let sentOver = false;
  void H.askEnded('d1').then(() => { sentOver = true; });
  let otherFree = false;
  void H.askEnded('d2').then(() => { otherFree = true; });
  await tick();
  check('a try belongs to its download', !sentOver && otherFree);
  endSent({ ok: true }); await tick();
  check('it is over with its answer, which still reaches the one who asked', sentOver && (await sent).ok);
  await H.sendAsk('d1', () => Promise.reject(new Error('x'))).catch(() => undefined);
  let failedOver = false;
  void H.askEnded('d1').then(() => { failedOver = true; });
  await tick();
  check('also when it fails', failedOver);
  r = rig(H);
  await r.tap();
  await r.answer({ ok: false, code: 'NETWORK' });
  check('no network is told as what it is', eq(r.taps[1], { failed: 'NETWORK' }));
  r = rig(H);
  await r.tap();
  await r.answer({ ok: false, code: 'LOCAL_REDIRECT', debugMessage: 'It led to a device.' });
  check('an answer with no time to wait keeps its own words', eq(r.taps[1], { failed: 'LOCAL_REDIRECT', message: 'It led to a device.' }));
  r = rig(H, { view: { state: 'needs_link', sessionWait: 'open', tabPrivate: true } });
  await r.tap();
  check('a private tab: a tap reads and asks nothing', r.reads === 0 && r.asked.length === 0 && r.taps.length === 0);
  r = rig(H, { view: { state: 'needs_link', sessionWait: null, tabPrivate: false } });
  await r.tap();
  check('nor for a download that takes no session', r.reads === 0 && r.asked.length === 0);
  r = rig(H, { failReads: true });
  await r.tap();
  check('cookies that can not be read: the tap ends and says so, and the next one is taken', r.asked.length === 0 && eq(r.taps, ['asking', {}]));
  await r.tap();
  check('so the button never stays busy', r.taps.length === 4);
  r = rig(H);
  r.h.close();
  await r.tap();
  check('closed: a tap is nothing', r.asked.length === 0);

  console.log("the site's own no, as the engine counts it");
  const no = (code, httpStatus) => H.saidNo({ code, httpStatus });
  check('a status that is no busy server is a no', no('HTTP_STATUS', 404) && no('HTTP_STATUS', 410) && ![408, 429, 500, 503, 599, null, undefined].some((n) => no('HTTP_STATUS', n)));
  const rust = read('native/maglev-core/src/http_dl/driver/session.rs');
  const names = [.../fn is_a_no[\s\S]*?=> true,/.exec(rust)[0].matchAll(/ErrorCode::(\w+)/g)].map((m) => m[1]);
  const wire = read('native/maglev-core/src/error.rs');
  const counted = names.map((n) => new RegExp(`ErrorCode::${n} => "(\\w+)"`).exec(wire)?.[1]);
  check('both sides have the same list', counted.length > 9 && eq([...H.SITE_SAID_NO].sort(), [...counted].sort()), JSON.stringify([counted, [...H.SITE_SAID_NO]]));
  r = rig(H, { view: { state: 'needs_link', sessionWait: 'over', tabPrivate: false, more: true } });
  await r.load();
  await r.answer({ ok: false, code: 'HTTP_STATUS', httpStatus: 404 });
  check('a 404 to the one more try is told to the screen', r.noes === 1);

  console.log('the page opened again after the last no');
  const over = { state: 'needs_link', sessionWait: 'over', tabPrivate: false };
  check('one more is asked only where the page was opened again', H.nextStep({ ...s, sessionWait: 'over', more: true }) === 'ask' && H.nextStep({ ...s, sessionWait: 'over', more: false }) === 'stop');
  check('never from a private tab', H.nextStep({ ...s, sessionWait: 'over', more: true, tabPrivate: true }) === 'stop');
  r = rig(H, { view: { ...over, more: true } });
  await r.load();
  await r.answer({ ok: false, code: 'INVALID_STATE' });
  check('the engine still waits for a change: nothing is used up', r.asked.length === 1 && r.noes === 0);
  r.jar = { ...r.jar, Cookie: 'a=2' };
  await r.load();
  await r.answer(REFUSED);
  check('the site said no to it, and the screen hears so', r.asked.length === 2 && r.noes === 1);

  console.log('when it stops');
  r = rig(H, { view: { state: 'needs_link', sessionWait: 'open', tabPrivate: true } });
  await r.load();
  check('a private tab: nothing is read and nothing asked', r.reads === 0 && r.asked.length === 0);
  r = rig(H);
  await r.load();
  r.h.close();
  r.jar = { Cookie: 'n' };
  await r.load();
  await r.answer(REFUSED);
  check('closed during a try: no more tries', r.asked.length === 1);
  r = rig(H);
  r.h.looked(); r.h.close();
  await tick();
  check('closed while the cookies are read: nothing is asked', r.asked.length === 0);
  r = rig(H);
  await r.load();
  r.jar = { Cookie: 'n' };
  await r.load();
  r.view = { ...r.view, sessionWait: 'over' };
  await r.answer(REFUSED);
  check('over after the last try: a waiting change is not asked', r.asked.length === 1);
  r = rig(H, { view: null });
  await r.load();
  check('a load before the download is known asks nothing yet', r.asked.length === 0);
  r.view = { state: 'needs_link', sessionWait: 'open', tabPrivate: false };
  r.h.known();
  await tick();
  check('and is looked at once the download is known', r.asked.length === 1);
  r.h.known(); await tick();
  check('a later tick of the list starts nothing', r.asked.length === 1);

  console.log('the page to open');
  const d = (over = {}) => ({
    id: 'dl1', urlDisplay: 'https://files.example/a/f.zip', name: 'f.zip', state: 'needs_link', pausedBy: null, size: 100, downloaded: 10,
    downBps: 0, eta: -1, segmentsActive: 0, resumable: true, folder: '/d', addedAt: 1, sessionWait: 'open', error: { code: 'SITE_CHECK', message: 'raw' }, ...over,
  });
  const err = (code, over) => d({ error: { code, message: 'raw' }, ...over });
  const at = (code, pageUrl) => H.sessionPage(err(code, { pageUrl }));
  check('the page it was found on', ['AUTH_REQUIRED', 'LINK_REFUSED', 'PAGE_INSTEAD'].every((code) => at(code, 'https://page.test/p') === 'https://page.test/p'));
  check('for a check, the site that has it: the page on the same site, else the link\'s own', at('SITE_CHECK', 'https://www.files.example/p') === 'https://www.files.example/p' && at('SITE_CHECK', 'https://page.test/p') === 'https://files.example/');
  check('with none, the origin of its link', H.sessionPage(d()) === 'https://files.example/' && H.sessionPage(d({ pageUrl: null })) === 'https://files.example/');
  check('never another kind of address', H.sessionPage(d({ pageUrl: 'javascript:alert(1)' })) === 'https://files.example/' && H.sessionPage(d({ urlDisplay: 'files.example' })) === null);
  const find1 = (code, over) => H.findPage(err(code, { sessionWait: 'over', ...over }));
  check('Find it on the page, after the last no: the page with the file, opened for the check only where the check is',
    eq(find1('SITE_CHECK', { pageUrl: 'https://files.example/p' }), { url: 'https://files.example/p', why: 'check' }) &&
    eq(find1('SITE_CHECK', { pageUrl: 'https://page.test/p' }), { url: 'https://page.test/p', why: 'find' }) &&
    eq(find1('AUTH_REQUIRED', { pageUrl: 'https://page.test/p' }), { url: 'https://page.test/p', why: 'signin' }));
  check('with no page, the site of its link', eq(find1('SITE_CHECK'), { url: 'https://files.example/', why: 'check' }) && find1('SITE_CHECK', { urlDisplay: 'files.example' }) === null);
  check('why it is opened', H.sessionWhy(d()) === 'check' && H.sessionWhy(err('AUTH_REQUIRED')) === 'signin' && H.sessionWhy(err('LINK_REFUSED')) === 'refused' && H.sessionWhy(err('PAGE_INSTEAD')) === 'page');
  check('a page in place of the file is often the sign-in, so it opens up like one; a plain refusal, a page opened to find the file and anything unknown keep your settings',
    ['check', 'signin', 'page'].every(H.opensUp) && !['refused', 'find', '', undefined, 'x'].some(H.opensUp));

  console.log('words while the session may be tried');
  const kinds = (x) => copy.downloadActions(x).map((a) => a.kind);
  const word = (x) => [copy.downloadStatus(x).lead, copy.linkProblem(x).title, copy.linkProblem(x).body, copy.downloadActions(x)[0].label];
  const GOES_ON = 'The download then goes on by itself.';
  check('a check', eq(word(d()), ['Waiting for you', "This site wants to check that you're a person", `Open the page and do the check. ${GOES_ON}`, 'Open page']), JSON.stringify(word(d())));
  check('a sign-in', eq(word(err('AUTH_REQUIRED')), ['Needs sign-in', 'You need to be signed in', `Sign in on the site. ${GOES_ON}`, 'Sign in']), JSON.stringify(word(err('AUTH_REQUIRED'))));
  check('a refusal', eq(word(err('LINK_REFUSED')), ['Site refused', 'Site refused', 'The site refused this link.', 'Open page']), JSON.stringify(word(err('LINK_REFUSED'))));
  check('a page in place of the file', eq(word(err('PAGE_INSTEAD')), ['Site refused', 'Site refused', 'The site sent a web page instead of the file.', 'Open page']), JSON.stringify(word(err('PAGE_INSTEAD'))));
  check('Paste new link stays, after it', eq(kinds(d()), ['openSite', 'newLink']), kinds(d()).join());
  check('the page block says it, so no second line does', copy.downloadCaption(d()) === null && copy.downloadCaption(err('AUTH_REQUIRED')) === null && copy.downloadCaption(err('LINK_REFUSED')) === null);

  console.log('words once the tries are used up');
  const NO = 'The site still says no. Paste a new link, or find the file on its page again.';
  for (const code of ['SITE_CHECK', 'AUTH_REQUIRED', 'LINK_REFUSED', 'PAGE_INSTEAD']) {
    const x = err(code, { sessionWait: 'over' });
    check(`${code}: still no, and only a new link`, copy.linkProblem(x).body === NO && eq(kinds(x), ['newLink']) && copy.downloadCaption(x) === null && /Paste new link$/.test(copy.downloadStatus(x).lead), JSON.stringify([word(x), kinds(x)]));
  }

  console.log('no session to try: as before');
  for (const w of [null, undefined]) {
    const x = (code) => err(code, { sessionWait: w });
    check(`refused (${w})`, eq(word(x('LINK_REFUSED')), ['Site refused · Paste new link', 'Site refused', 'The site refused this link. Open its page again, then retry.', 'Paste new link']));
    check(`sign-in (${w})`, copy.downloadStatus(x('AUTH_REQUIRED')).lead === 'Needs sign-in · Paste new link' && copy.linkProblem(x('AUTH_REQUIRED')).title === 'Needs sign-in');
    check(`a check and a page never offer Open page (${w})`, eq(kinds(x('SITE_CHECK')), ['newLink']) && eq(kinds(x('PAGE_INSTEAD')), ['newLink']) && copy.downloadStatus(x('SITE_CHECK')).lead === 'Site refused · Paste new link' && copy.downloadStatus(x('PAGE_INSTEAD')).lead === 'Site refused · Paste new link');
    check(`and never show the engine's words (${w})`, !/raw/.test(JSON.stringify([word(x('SITE_CHECK')), word(x('PAGE_INSTEAD'))])));
  }
  check('a debrid file never offers it', !kinds(d({ debridJobId: 'j' })).includes('openSite') && H.sessionOpen(d({ debridJobId: 'j' })) === false);

  console.log('before Start');
  const DO = "This site wants to check that you're a person. Do the check on the page, then tap the file again.";
  check('the browser sheets', copy.probeErrorView('SITE_CHECK', 'raw', 403, 'file').body === DO && copy.probeErrorView('SITE_CHECK', 'raw', 403, 'sheet').body === DO);
  const add = copy.probeErrorView('SITE_CHECK', 'raw', 403, 'add', 'https://x.test/a.zip');
  check('Add a link offers Open page', add.primary === 'openPage' && /check that you're a person/.test(add.body) && !/raw/.test(add.body));
  check('other codes keep their buttons', copy.probeErrorView('LINK_REFUSED', 'x', 403).primary === 'pasteAnother' && copy.probeErrorView('AUTH_REQUIRED', 'x', 401).primary === 'pasteAnother');

  console.log('dev simulator');
  const m = new MockDownloads({ changed() {}, blockedReason: () => null, folder: () => '/d' });
  const find = (id) => m.snapshots().find((x) => x.id === id);
  const stopped = async (url, options = {}) => {
    const { id } = await m.add(url, options);
    for (let i = 0; i < 6; i++) m.step(1);
    return id;
  };
  const a = await stopped('https://x.test/sitecheck/a.bin');
  check('a check waits, open', find(a).state === 'needs_link' && find(a).error.code === 'SITE_CHECK' && find(a).sessionWait === 'open', JSON.stringify(find(a)));
  const ses = (c) => ({ session: true, headers: { Cookie: c } });
  const still = await m.refreshUrl(a, '', ses('no=1'));
  check('an empty link with session asks its own link', still.code === 'SITE_CHECK', still.code);
  check('the same session is not asked again', (await m.refreshUrl(a, '', ses('no=1'))).code === 'INVALID_STATE');
  await m.refreshUrl(a, '', ses('no=2')); await m.refreshUrl(a, '', ses('no=3'));
  check('three tries, then over', find(a).sessionWait === 'over' && (await m.refreshUrl(a, '', ses('passed=1'))).code === 'INVALID_STATE');
  const again = (c) => m.refreshUrl(a, '', { ...ses(c), sessionOpen: 'two' });
  check('opened again: a changed session is asked once more', (await again('no=3')).code === 'INVALID_STATE' && (await again('no=4')).code === 'SITE_CHECK' && (await again('no=5')).code === 'INVALID_STATE');
  check('a tap asks after the last no with the same cookies, and costs nothing', (await m.refreshUrl(a, '', { ...ses('no=4'), sessionOpen: 'two', sessionTap: true })).code === 'SITE_CHECK' && find(a).sessionWait === 'over');
  check('and the next time the check is done', (await m.refreshUrl(a, '', { ...ses('passed=1'), sessionOpen: 'three' })).ok === true);
  const o = await stopped('https://x.test/sitecheck/o.bin');
  const other = (n) => ({ session: true, headers: { Cookie: 'no=1', Cookies: [{ host: 'ads.test', cookie: `n=${n}` }] } });
  await m.refreshUrl(o, '', other(1));
  check('a cookie of another site is no new session', (await m.refreshUrl(o, '', other(2))).code === 'INVALID_STATE');
  const b = await stopped('https://x.test/sitecheck/b.bin');
  check('a passed check goes on', (await m.refreshUrl(b, '', ses('passed=1'))).ok === true && find(b).state !== 'needs_link' && find(b).sessionWait === null);
  const p = await stopped('https://x.test/sitecheck/c.bin', { privateTab: true });
  check('a download from a private tab has no session to try', find(p).sessionWait === null && (await m.refreshUrl(p, '', ses('passed=1'))).code === 'INVALID_STATE');
  // A 401 that asks for a name and password itself (HTTP Basic or Digest): the browser keeps that password.
  const h = await stopped('https://x.test/httpauth/d.bin');
  const asksPassword = find(h);
  check('a site that asks for a password itself has no session to try', asksPassword.error.code === 'AUTH_REQUIRED' && asksPassword.error.httpStatus === 401 && asksPassword.sessionWait === null && (await m.refreshUrl(h, '', { ...ses('passed=1'), sessionTap: true })).code === 'INVALID_STATE', JSON.stringify(asksPassword));
  check('so nothing says that signing in on the page makes it go on', !JSON.stringify([word(asksPassword), copy.downloadCaption(asksPassword)]).includes(GOES_ON) && !kinds(asksPassword).includes('openSite') && kinds(asksPassword).includes('newLink'), JSON.stringify([word(asksPassword), kinds(asksPassword)]));
  check('a sign-in on a page still has one', find(await stopped('https://x.test/auth/e.bin')).sessionWait === 'open');
  check('an empty link without session is still refused', (await m.refreshUrl(b, '', {})).ok === false);

  console.log('codes and options reach every layer');
  const types = read('modules/maglev-engine/src/MaglevEngine.types.ts');
  for (const code of ['SITE_CHECK', 'PAGE_INSTEAD']) {
    check(`${code} is an engine and a download error code`, new RegExp(`\\|\\s*'${code}'`).test(types) && new RegExp(`Extract<[\\s\\S]{0,300}'${code}'`).test(types));
    check(`${code} is never retried by itself`, !new RegExp(`"${code}"`).test(read(KT + 'AutoRetryWorker.kt')) && read(KT + 'AutoRetryWorker.kt').includes(code));
    check(`the assistant has plain words for ${code}`, read('utils/assistant/toolRunner.ts').includes(`case '${code}': return '`));
  }
  check('the options and the snapshot field are typed', /\n  session\?: boolean;/.test(types) && /\n  sessionTap\?: boolean;/.test(types) && /pub session_tap: bool,/.test(read('native/maglev-core/src/http_dl/driver/options.rs')) && /\n  privateTab\?: boolean;/.test(types) && /\n  sessionWait\?: 'open' \| 'over' \| null;/.test(types));
  const card = read(KT + 'share/QuickShareAdd.kt');
  check('the share card reads a check as it read the refusal', /"LINK_REFUSED", "SITE_CHECK" -> Answer\.Forbidden/.test(card));
  check('and marks a link shared while private browsing holds the sign-in back', /val held = LinkSignIn\.heldBack\(c\)\s+EngineHost\.addDownload\(url, login \+ heldMark\(held\) \+ mapOf\(\s+"stats" to shareTag\(held\)/.test(card) && /fun heldMark\(held: Boolean\)[^=]*=\s+if \(held\) mapOf\("privateTab" to true\) else emptyMap\(\)/.test(card));
  const queue = read(KT + 'videosites/PlaylistQueue.kt');
  check('so does a batch', /"NOT_A_FILE", "LINK_REFUSED", "SITE_CHECK" ->/.test(queue));
  check('a batch from a private tab marks its downloads', /fun batchExtra[\s\S]{0,700}if \(q\.optBoolean\("noSession", false\)\) put\("privateTab", true\)/.test(queue));
  check('and so does Add a link: a page behind a check is still read for a video', (await import('../utils/readerSites.ts')).afterCheck({ ok: false, code: 'SITE_CHECK' }, false) === 'page' && /afterCheck\(res, mayBePage\)/.test(read('app/add-download.tsx')));

  console.log('wiring');
  const br = read('app/browser.tsx');
  const hook = read('components/browser/useSessionHandOff.ts');
  check('asks its own link: an empty url with session, the open it came from, a tap and the headers, nothing else', /refreshDownloadUrl\(downloadId, '', \{ session: true, sessionOpen: openId, \.\.\.\(tapped \? \{ sessionTap: true \} : \{\}\), headers \}\)/.test(hook));
  check('with the session the tab has now: the cookies of the page it shows too', /also: \[page\?\.url\]/.test(hook));
  const strip = read('components/browser/SessionBar.tsx');
  check('with private browsing on, the strip says the tab is a normal one whatever it was opened for', /privateOn && page\.phase === 'waiting' \?[^:]*signInCopy\.tabNotPrivate/.test(strip));
  check('the strip has the button while the download waits and after the last no, and only then', sessionCopy.tryAgain === 'Try the download again' && /const waits = page\.phase === 'waiting' \|\| page\.phase === 'over';/.test(strip) && /\{waits \? \(\s*<Button\s+label=\{sessionCopy\.tryAgain\}\s+icon="retry"\s+variant="secondary"\s+fullWidth\s+\/\/[^\n]*\n\s+disabled=\{page\.tap === 'asking'\}/.test(strip));
  check('its words are true in every case: no line beside the button, and a page opened to find the file never says to sign in', !('stuck' in sessionCopy) && /p\.why === 'find'\) return sessionCopy\.stripOver/.test(strip));
  check('too soon: it says how long, in words', sessionCopy.stripWait(1) === "The site can't answer yet. Try again in 1 second." && sessionCopy.stripWait(24).endsWith('in 24 seconds.') && sessionCopy.stripWait(91).endsWith('in 2 minutes.') && sessionCopy.stripWait(600).endsWith('in 10 minutes.') && /sessionCopy\.stripWait\(/.test(strip));
  check('and after the last no what still helps there', /'over'\) return sessionCopy\.stripOver/.test(strip) && /Tap the file/.test(sessionCopy.stripOver) && !/open the page/i.test(sessionCopy.stripOver));
  const tabs = read('components/browser/useTabs.ts');
  check('ads, pop-ups and other sites\' cookies are let through where a sign-in can be, as long as the download waits: a refusal half way through a sign-in changes nothing on the open page', /adBlock=\{prefs\.adBlock && !isOpenedUp\(t\.id\)\}/.test(br) && /blockThirdPartyCookies=\{prefs\.blockThirdPartyCookies && !isOpenedUp\(t\.id\)\}/.test(br)
    && /e\.gesture && isOpenedUp\(id\)\) \{\s+const r = tabs\.openFromTab/.test(br) && /e\.kind === 'window' && e\.gesture && isOpenedUp\(id\)/.test(br)
    && /openSession\(sessionId, hostOf\(t\.url\), t\.url, opensUp\(params\.why\)\)/.test(br) && /return !!t && !t\.asSet;/.test(tabs)
    && /child: true, download, asSet \}/.test(tabs)
    && /if \(phase === 'taken' \|\| phase === 'stopped'\) \{\s+h\.ask\.close\(\);\s+keepOwnSettings\(d\.id\);\s+\}/.test(hook) && (hook.match(/keepOwnSettings\(/g) ?? []).length === 1 && /function keepOwnSettings\(download: string\)[\s\S]{0,300}t\.download === download && !t\.asSet[\s\S]{0,120}asSet: true/.test(tabs));
  check('the tab stays a normal one either way', /privateMode=\{prefs\.privateBrowsing && !signInForTab\(t\.id\)\}/.test(br));
  check('a try from before the page was opened again is waited for', /ready: \(\) => askEnded\(downloadId\)/.test(hook) && /sendAsk\(downloadId, \(\) => refreshDownloadUrl\(/.test(hook));
  check('a tap that never reached the site keeps the words the engine has for it', /onTapFailed\(step\.failed, step\.message\)/.test(hook) && /probeErrorView\(code, message, null, 'sheet'\)\.body/.test(br));
  check('no timers but those after a busy site: the one look, and its words', !/setTimeout|setInterval/.test(read('utils/browser/sessionHandOff.ts')) && !/setInterval/.test(hook) && (hook.match(/setTimeout/g) ?? []).length === 1 && /later: \(ms, fn\) => \{\s+const t = setTimeout\(fn, ms\);\s+return \(\) => clearTimeout\(t\);/.test(hook));
  check('a finished load in a tab is looked at', /if \(e\.loading === false && e\.url && !e\.loadFailed\) session\.looked\(id, e\.documentId\)/.test(br));
  check('and a download that starts in it', /onDownloadRequest: \(id, e\) => \{[\s\S]{0,200}session\.looked\(id\)/.test(br));
  check('the tab is a normal one', /function openSession[\s\S]{0,900}private: false/.test(read('components/browser/useTabs.ts')));
  const screen = read('app/download/[id].tsx');
  check('after the last no the page can still be opened for one more', /const at = sessionOver\(d\) \? findPage\(d\) : null;[\s\S]{0,200}relinkResume: resumeAfter, \.\.\.\(at \? \{ session: at\.why \} : \{\}\)/.test(screen));
  check('the page draws Paste new link above the one main button', /PASTE_NEW_LINK_LABEL[\s\S]{0,400}variant="primary"[\s\S]{0,300}testID="download-open-site"/.test(screen));
  for (const [f, startLabel, startButton] of [
    ['components/browser/FoundDownload.tsx', browserCopy.download.start, /<Button\s+label=\{bc\.download\.start\}[^>]*disabled=\{[^}]*\|\| relinking\b/],
    ['components/browser/StreamSheet.tsx', browserCopy.stream.start, /<MorphButton\s+label=\{bc\.stream\.start\}[^>]*disabled=\{[^}]*\|\| relinking\b/],
  ]) {
    const src = read(f);
    check(`${f} marks a private tab's download`, /privateTab: true/.test(src));
    // Tapped before the answer, they would start a second download of what the first one just got.
    check(`${f}: Start and Add to queue are grey while the link is on its way`,
      startLabel === 'Start' && queueCopy.addToQueue === 'Add to queue' && startButton.test(src) &&
      /label=\{queueCopy\.addToQueue\}[\s\S]{0,200}?\sdisabled=\{[^}]*\|\| relinking\b/.test(src));
    check(`${f} gives a waiting download the found link`, /relinkOutcome\(/.test(src) && /RELINK\.useForThis/.test(src));
  }
  check('another stream that takes over the open sheet starts with its buttons usable', /const mine = \+\+token\.current;[\s\S]{0,200}?setRelinking\(false\);/.test(read('components/browser/StreamSheet.tsx')));
  check('a link pasted while private browsing holds the sign-in back is marked for good, also when it updates a download', /linkHeadersRef\.current = privateLink \? \{ privateTab: true \} :/.test(read('app/add-download.tsx')) && /headers=\{async \(\) => \(\{ \.\.\.linkHeadersRef\.current,/.test(read('app/add-download.tsx')));
  check('files added together are marked too', /privateTab: true/.test(read('components/browser/startFound.ts')));
  const { stripSignInParams } = await import('../utils/signIn.ts');
  check('a link from outside can not start a hand-off', stripSignInParams('/browser?url=x&relink=dl1&session=1&why=check') === '/browser?url=x&relink=dl1&why=check' && stripSignInParams('/browser?url=x&%73ession=1') === '/browser?url=x');

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall session hand-off checks passed');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
