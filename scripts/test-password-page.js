#!/usr/bin/env node
// The script that sees sign-in forms (browser/passwords/page/PasswordScript.kt), on small made-up pages: which boxes it
// takes for a name and a password, when it says a form was sent, when it says a sign-in worked, and what a fill may touch.
// What it can't show, a real WebView does: scripts/device/check-password-page.md. All passwords here are made up.

const fs = require('fs');
const path = require('path');
const { page } = require('./lib/page-dom.js');

const kt = fs.readFileSync(path.join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/passwords/page/PasswordScript.kt'), 'utf8');
const SCRIPT = kt.split('SCRIPT = """')[1].split('"""')[0];

let bad = 0, good = 0;
function check(name, ok) {
  if (ok) { good++; return; }
  bad++;
  console.log('FAIL ' + name);
}

// A page with the script in it. go: what Maglev answers, or null for no answer.
function open({ url = 'https://shop.test/account/login', go = { save: true }, build, ready = 'complete', frame = false } = {}) {
  const p = page(url);
  const said = [];
  p.said = said;
  p.window.maglevSignIn = { postMessage: s => said.push(JSON.parse(s)) };
  if (frame) p.window.top = {};
  p.document.ready = ready;
  if (build) build(p);
  p.run(SCRIPT);
  p.answer = m => p.window.maglevSignIn.onmessage({ data: JSON.stringify(m) });
  if (go && p.window.maglevSignIn.onmessage) p.answer({ t: 'go', watch: false, ...go });
  p.of = t => said.filter(m => m.t === t);
  p.last = t => p.of(t).pop();
  return p;
}
const login = (p, more = {}) => {
  p.name = p.make('input', { type: 'email', name: 'email', ...more.name });
  p.pw = p.make('input', { type: 'password', name: 'password', ...more.pw });
  p.button = p.make('button', { type: 'submit' }, 'Sign in');
  p.form = p.make('form', { id: 'login', ...more.form }, p.name, p.pw, p.button);
  p.body.append(p.form);
};
const typeBoth = (p, name = 'anna@example.org', pw = 'made-up-1') => { p.type(p.name, name); p.type(p.pw, pw); };

// ---- Where it runs ----
{
  check('nothing runs in a frame', open({ frame: true, build: login }).said.length === 0);
  check('nothing runs on http', open({ url: 'http://shop.test/login', build: login }).said.length === 0);
  const quiet = open({ go: null, build: login });
  typeBoth(quiet); quiet.click(quiet.button); quiet.pass(5000);
  check('without an answer from Maglev it says hello and nothing else', JSON.stringify(quiet.said) === '[{"t":"hi"}]' && quiet.counts.listeners === 0);

  const plain = open({ build: p => { for (let i = 0; i < 500; i++) p.body.append(p.make('div', {}, p.make('a', {}, 'text'))); p.q = p.make('input', { type: 'search', name: 'q' }); p.body.append(p.q); } });
  plain.pass(60000);
  check('a page nobody types on: one message, no query, no timer, two listeners',
    plain.said.length === 1 && plain.counts.queries === 0 && plain.timers.length === 0 && plain.counts.listeners === 2);
  plain.type(plain.q, 'boats');
  plain.pass(1000);
  check('a search box adds nothing', plain.said.length === 1 && plain.counts.queries === 0 && plain.counts.listeners === 2);
}

// ---- The box with the focus ----
{
  const p = open({ build: login });
  p.focus(p.pw); p.pass(100);
  check('a password box is announced with its name box', p.last('box') && p.last('box').p && p.last('box').u);
  p.focus(p.name); p.pass(100);
  check('the name box is another box', p.last('box').n === 2);
  p.document.focused = null; p.trusted(p.name, 'focusout'); p.pass(100);
  check('leaving it says so', !!p.last('blur'));

  const auto = open({ build: q => { login(q); q.document.focused = q.pw; } });
  auto.pass(100);
  check('a box that had the focus before Maglev answered counts', !!auto.last('box'));

  const away = open({ build: login });
  away.focus(away.pw); away.pass(100);
  away.trusted(away.pw, 'focusout'); away.pass(100);
  check('the unlock takes the focus of the window, not of the box', !away.last('blur'));

  p.focus(p.pw); p.pass(100);
  const before = p.last('box').n, told = p.of('box').length;
  p.answer({ t: 'who' });
  check('asked who it is, a page says hello and keeps what it knows', p.last('hi') && p.of('hi').length === 2 && p.last('box').n === before);
  p.answer({ t: 'go', save: true }); p.pass(100);
  check('and announces its box again, under the same number', p.of('box').length === told + 1 && p.last('box').n === before);

  const taken = open({ build: login });
  taken.focus(taken.pw); taken.pass(100); taken.form.remove(); taken.document.focused = null; taken.pass(1100);
  check('a box taken out without an event', !!taken.last('blur') && taken.timers.length === 0);

  const no = (name, build) => {
    const q = open({ build });
    q.focus(q.el); q.pass(100);
    check(name, !q.last('box'));
  };
  const lone = at => q => { q.el = q.make('input', at); q.body.append(q.make('form', { id: 'login' }, q.el, q.make('button', {}, 'Go'))); };
  no('a one-time code is not a password (autocomplete)', lone({ type: 'password', autocomplete: 'one-time-code' }));
  no('a one-time code is not a password (name)', lone({ type: 'password', name: 'smsOtp' }));
  no('a one-time code is not a password (words)', lone({ type: 'password', placeholder: 'Verification code' }));
  no('a one-time code is not a password (one digit a box)', lone({ type: 'password', maxlength: 1 }));
  no('a card check number is not a password', lone({ type: 'password', name: 'cardCvc' }));
  no('a card number is not a name', lone({ type: 'text', autocomplete: 'cc-number', name: 'account' }));
  no('a search box is not a name', lone({ type: 'text', name: 'q', placeholder: 'Search your account' }));
  no('a box to choose a new password gets nothing', lone({ type: 'password', autocomplete: 'new-password' }));
  no('a hidden box gets nothing', q => { lone({ type: 'password' })(q); q.el.unseen = true; });
  no('a box off the edge gets nothing', q => { lone({ type: 'password' })(q); q.el.box = { left: -9999, top: 0, width: 200, height: 40 }; });
  no('a newsletter box gets nothing', q => { q.el = q.make('input', { type: 'email', name: 'email' }); q.window.location = new URL('https://shop.test/'); q.body.append(q.make('form', { id: 'news' }, q.el)); });
  no('a sign-up form gets nothing', q => {
    q.el = q.make('input', { type: 'password', name: 'pw1' });
    q.body.append(q.make('form', {}, q.make('input', { type: 'email', name: 'email' }), q.el, q.make('input', { type: 'password', name: 'pw2' })));
  });

  const old = open({ build: q => { q.el = q.make('input', { type: 'password', name: 'current' }); q.body.append(q.make('form', {}, q.el, q.make('input', { type: 'password', name: 'new_password' }), q.make('input', { type: 'password', name: 'repeat' }))); } });
  old.focus(old.el); old.pass(100);
  check('the old password on a change form can be filled', old.last('box') && old.last('box').p && !old.last('box').u);

  const two = open({ build: q => { q.el = q.make('input', { type: 'text', name: 'identifier', autocomplete: 'username webauthn' }); q.body.append(q.make('form', {}, q.el)); } });
  two.focus(two.el); two.pass(100);
  check('a name with the password on the next page asks for no password', two.last('box') && !two.last('box').p && two.last('box').u);

  const inside = open({ build: q => {
    const wrap = at => { const host = q.make('my-field'); const el = q.make('input', at); host.attachShadow().append(el); return [host, el]; };
    const [a, name] = wrap({ type: 'text', name: 'username' }), [b, pw] = wrap({ type: 'password' });
    q.name = name; q.pw = pw;
    q.button = q.make('button', { type: 'button' }, 'Sign in');
    q.body.append(q.make('section', {}, a, b, q.button));
  } });
  inside.focus(inside.pw); inside.pass(100);
  check('boxes inside open components belong together', inside.last('box') && inside.last('box').p && inside.last('box').u);
  typeBoth(inside); inside.click(inside.button); inside.pass(10);
  check('and what is typed there is seen', inside.last('sent') && inside.last('sent').p === 'made-up-1' && inside.last('sent').u === 'anna@example.org');
}

// ---- What was sent ----
{
  const p = open({ build: login });
  typeBoth(p); p.click(p.button); p.pass(10);
  check('a sent form: one message, name and password', p.of('sent').length === 1 && p.last('sent').k === 'login' && p.last('sent').u === 'anna@example.org' && p.last('sent').p === 'made-up-1');

  const key = open({ build: login });
  typeBoth(key); key.enter(key.pw); key.pass(10);
  check('Enter sends too', key.of('sent').length === 1);

  const script = open({ build: q => { login(q); q.button.at.type = 'button'; q.button.addEventListener('click', () => { q.pw.value = ''; }); } });
  typeBoth(script); script.click(script.button); script.pass(10);
  check('a form sent by script, emptied at once', script.last('sent') && script.last('sent').p === 'made-up-1');

  const hash = open({ build: q => { login(q); q.form.addEventListener('submit', () => { q.pw.value = 'f'.repeat(64); }); } });
  typeBoth(hash); hash.pw.value = 'a'.repeat(64); hash.click(hash.button); hash.pass(10);
  check('a page that hashes the password before it sends: what was typed is kept', hash.last('sent') && hash.last('sent').p === 'made-up-1');

  const bare = open({ build: q => {
    q.name = q.make('input', { type: 'text', name: 'user' }); q.pw = q.make('input', { type: 'password' });
    q.show = q.make('button', { 'aria-label': 'Show password' }); q.lost = q.make('a', {}, 'Forgot password?'); q.button = q.make('div', { role: 'button' }, 'Continue');
    q.body.append(q.make('div', {}, q.make('div', {}, q.name), q.make('div', {}, q.pw, q.show)), q.lost, q.button);
  } });
  typeBoth(bare); bare.click(bare.show); bare.click(bare.lost); bare.pass(10);
  check('Show password and Forgot password send nothing', !bare.last('sent'));
  bare.click(bare.button); bare.pass(10);
  check('boxes without a form', bare.last('sent') && bare.last('sent').u === 'anna@example.org');

  const shown = open({ build: login });
  typeBoth(shown); shown.pw.type = 'text'; shown.click(shown.button); shown.pass(10);
  check('a password shown as text is still one', shown.last('sent') && shown.last('sent').p === 'made-up-1');

  const wrong = open({ build: q => { login(q); q.form.invalid = true; } });
  typeBoth(wrong); wrong.click(wrong.button); wrong.pass(10);
  check('a form the page itself refuses was not sent', !wrong.last('sent'));

  const priv = open({ go: { save: false }, build: login });
  typeBoth(priv); priv.click(priv.button); priv.pass(20000);
  check('with nothing to save, no typed text leaves the page', !JSON.stringify(priv.said).includes('made-up') && !JSON.stringify(priv.said).includes('anna') && !!priv.last('box'));

  const first = open({ build: q => { q.name = q.make('input', { type: 'email', name: 'login' }); q.button = q.make('button', {}, 'Next'); q.body.append(q.make('form', {}, q.name, q.button)); } });
  first.type(first.name, 'anna@example.org'); first.click(first.button); first.pass(10);
  check('the name first', first.last('named') && first.last('named').u === 'anna@example.org' && !first.last('sent'));
  first.name.remove(); first.pw = first.make('input', { type: 'password' }); first.body.append(first.make('form', {}, first.pw, first.button));
  first.type(first.pw, 'made-up-1'); first.click(first.button); first.pass(10);
  check('and the password on the next step keeps it', first.last('sent') && first.last('sent').u === 'anna@example.org');

  const kept = open({ build: q => { q.pw = q.make('input', { type: 'password' }); q.button = q.make('button', {}, 'Next'); q.body.append(q.make('form', {}, q.make('input', { type: 'hidden', name: 'username', value: 'anna' }), q.pw, q.button)); } });
  kept.type(kept.pw, 'made-up-1'); kept.click(kept.button); kept.pass(10);
  check('a name the second page carries along', kept.last('sent') && kept.last('sent').u === 'anna');

  const fresh = (name, boxes, values, want, form = {}) => {
    const q = open({ build: r => { r.els = boxes.map(b => r.make('input', b)); r.button = r.make('button', {}, 'Save'); r.body.append(r.make('form', form, ...r.els, r.button)); } });
    values.forEach((v, i) => { if (v) q.type(q.els[i], v); });
    q.click(q.button); q.pass(10);
    const got = q.last('sent');
    check(name, want ? got && got.k === want.k && got.p === want.p && got.u === (want.u || '') : !got);
  };
  const P = more => ({ type: 'password', ...more }), M = { type: 'email', name: 'email' };
  fresh('sign-up with the password twice', [M, P({ name: 'a' }), P({ name: 'b' })], ['x@y.test', 'new-1', 'new-1'], { k: 'new', p: 'new-1', u: 'x@y.test' });
  fresh('sign-up with two that differ', [M, P({ name: 'a' }), P({ name: 'confirm' })], ['x@y.test', 'new-1', 'new-2'], null);
  fresh('sign-up with one box', [M, P({ autocomplete: 'new-password' })], ['x@y.test', 'new-1'], { k: 'new', p: 'new-1', u: 'x@y.test' });
  fresh('sign-up known by its form', [M, P({ name: 'password' })], ['x@y.test', 'new-1'], { k: 'new', p: 'new-1', u: 'x@y.test' }, { action: '/register' });
  fresh('a changed password: old, new, repeat', [P({ name: 'a' }), P({ name: 'b' }), P({ name: 'c' })], ['old-1', 'new-1', 'new-1'], { k: 'new', p: 'new-1' });
  fresh('a changed password: old and new', [P({ name: 'old' }), P({ name: 'new_password' })], ['old-1', 'new-1'], { k: 'new', p: 'new-1' });
  fresh('a changed password with the new ones apart', [P({ name: 'a' }), P({ name: 'b' }), P({ name: 'c' })], ['old-1', 'new-1', 'new-2'], null);
  fresh('a half filled change form', [P({ name: 'a' }), P({ name: 'b' }), P({ name: 'c' })], ['old-1', 'new-1', ''], null);
  fresh('a code beside the password is not a password', [M, P({ name: 'password' }), P({ name: 'otp' })], ['x@y.test', 'made-up-1', '123456'], { k: 'login', p: 'made-up-1', u: 'x@y.test' });
}

// ---- Did it work? ----
{
  const sent = build => { const p = open({ build: build || login }); typeBoth(p); p.click(p.button); p.pass(10); return p; };
  const gone = sent(); gone.form.remove(); gone.pass(2000);
  check('the form went away: not at once', !gone.last('in'));
  gone.pass(1500);
  check('the form went away and stayed away', gone.of('in').length === 1 && !gone.last('no') && gone.timers.length === 0 && gone.observers.length === 0);

  const back = sent(); back.form.unseen = true; back.pass(1500); back.form.unseen = false; back.pw.value = ''; back.pass(1500);
  check('the form came back with an empty password box', back.of('no').length === 1 && !back.last('in'));

  const other = sent(); other.form.remove(); other.pass(1000); login(other); other.pass(1500);
  check('a new form in its place is the form that came back', other.last('no') && !other.last('in'));

  const busy = sent(); busy.form.remove(); busy.spin = busy.make('div', { role: 'progressbar' }); busy.body.append(busy.spin); busy.pass(9000);
  check('a page that still turns its wheel has not answered', !busy.last('in') && !busy.last('no'));
  busy.spin.remove(); busy.pass(3000);
  check('and then it has', !!busy.last('in'));

  for (const status of [400, 401, 403, 429, 500]) {
    const r = sent(); r.request('https://api.shop.test/session', status); r.form.remove(); r.pass(5000);
    check('an answer ' + status + ' to the sign-in is a no', r.last('no') && !r.last('in'));
  }
  const ad = sent(); ad.request('https://ads.other.example/x', 403); ad.request('https://shop.test/session', 200); ad.form.remove(); ad.pass(5000);
  check('a refused advert says nothing about the sign-in', !!ad.last('in'));
  const late = sent(); late.form.remove(); late.request('https://shop.test/messages', 403, 9000); late.pass(5000);
  check('nor does a later request', !!late.last('in'));

  const red = sent(); red.pw.at['aria-invalid'] = 'true'; red.pass(500);
  check('a box marked as wrong is a no', !!red.last('no'));
  const again = sent(); again.type(again.pw, 'x'); again.pass(100);
  check('typing again is a no', !!again.last('no'));
  const stays = sent(); stays.document.focused = null; stays.trusted(stays.pw, 'focusout'); stays.pass(130000);
  check('a form that just stays: nothing, and no clock left', !stays.last('in') && !stays.last('no') && stays.timers.length === 0);

  const next = (build, ready = 'complete') => { const p = open({ build, ready, go: { save: true, watch: true } }); p.pass(4000); return p; };
  check('the next page without a form is a yes', !!next(p => p.body.append(p.make('h1', {}, 'Hello'))).last('in'));
  check('the next page with the form is a no', !!next(login).last('no'));
  check('a next page that asks for a code is a yes', !!next(p => p.body.append(p.make('form', {}, p.make('input', { type: 'text', autocomplete: 'one-time-code' })))).last('in'));
  check('a hidden form on the next page says nothing', !!next(p => { login(p); p.form.unseen = true; }).last('in'));
  const slow = next(() => {}, 'loading');
  check('a page still loading has not answered', !slow.last('in'));
  login(slow); slow.document.ready = 'complete'; slow.pass(3000);
  check('its form comes late: a no', slow.last('no') && !slow.last('in'));

  const up = open({ build: q => { login(q, { pw: { autocomplete: 'new-password' } }); } });
  typeBoth(up); up.click(up.button); up.pass(20000);
  check('a new password is asked when it is sent, nothing is watched', up.last('sent').k === 'new' && !up.last('in') && !up.last('no') && up.timers.length === 0);
  up.click(up.button); up.pass(10);
  check('and only once for the same one', up.of('sent').length === 1);
}

// ---- Filling ----
{
  const ready = (build = login) => { const p = open({ build }); p.focus(p.pw); p.pass(100); p.n = p.last('box').n; return p; };
  const fill = (p, more = {}) => { p.answer({ t: 'fill', n: p.n, k: 7, u: 'anna', p: 'made-up-2', ...more }); return p.last('filled'); };
  const p = ready(), heard = [];
  for (const t of ['input', 'change']) { p.name.addEventListener(t, () => heard.push('name ' + t + ' ' + p.name.value)); p.pw.addEventListener(t, () => heard.push('pw ' + t + ' ' + p.pw.value)); }
  let submits = 0; p.form.addEventListener('submit', () => submits++);
  const done = fill(p);
  check('both boxes get their text', done.ok && done.k === 7 && p.name.value === 'anna' && p.pw.value === 'made-up-2');
  check('with the events a page listens for', heard.join() === 'name input anna,name change anna,pw input made-up-2,pw change made-up-2');
  p.pass(5000);
  check('and nothing is sent', submits === 0 && !p.last('sent'));
  check('the answer carries no password', !JSON.stringify(p.said).includes('made-up-2'));
  p.click(p.button); p.pass(10);
  check('a filled sign-in the person sends is seen', p.last('sent') && p.last('sent').p === 'made-up-2');

  // React keeps its own copy of the value with a setter on the element, in the page's world. The script's world never
  // calls that setter, so React's copy differs and its onChange runs. Here: the box's own getter and setter are the DOM's.
  const vue = ready(); let model = ''; vue.pw.addEventListener('input', e => { model = e.target.value; }); fill(vue);
  check('a page that copies the box on input has the text', model === 'made-up-2');

  const refuse = (name, change, build) => {
    const q = ready(build); change(q);
    const r = fill(q);
    check(name, r && !r.ok && q.pw.value !== 'made-up-2');
  };
  refuse('another box has the focus', q => { q.focus(q.name); });
  refuse('the page moved the focus without an event', q => { q.document.focused = q.name; });
  refuse('the box is gone', q => q.pw.remove());
  refuse('the box is hidden', q => { q.pw.unseen = true; });
  refuse('the box can no longer be typed in', q => { q.pw.readOnly = true; });
  refuse('a fake box lies over it', q => { q.document.hit = q.make('input', { type: 'text' }); });
  refuse('a frame lies over it', q => { q.document.hit = q.make('iframe'); });
  refuse('the box was made into a code box', q => { q.pw.at.autocomplete = 'one-time-code'; });
  refuse('the address changed', q => { q.window.location = new URL('https://shop.test/account/other'); });
  refuse('an older number', q => { q.n = 0; });
  refuse('Maglev is no longer in charge', q => q.answer({ t: 'stop' }));
  refuse('the page swaps the password box while the name goes in', q => q.name.addEventListener('input', () => { q.pw.remove(); q.form.append(q.make('input', { type: 'password' })); }));

  // Maglev's own prompt, list and question take the focus from the page, and give it back.
  const back = ready();
  const first = back.last('box').n;
  back.document.focused = back.body; back.pass(1100);
  check('losing the focus is told', back.last('blur'));
  check('and the tapped box can still be filled', fill(back).ok);
  back.focus(back.pw); back.pass(100);
  check('the same box keeps its number', back.last('box').n === first && back.said.filter(m => m.t === 'box').length === 2);
  back.answer({ t: 'who' }); back.answer({ t: 'go', save: true }); back.pass(100);
  check('also when Maglev comes back on screen', back.last('box').n === first && back.said.filter(m => m.t === 'box').length === 3);
  back.focus(back.name); back.pass(100);
  check('another box has another number', back.last('box').n !== first);

  const label = ready(); label.document.hit = label.make('span'); 
  check('a label drawn over the box is no reason to refuse', fill(label).ok);

  const only = open({ build: q => { q.name = q.make('input', { type: 'text', autocomplete: 'username' }); q.pw = q.make('input', { type: 'password' }); q.pw.unseen = true; q.body.append(q.make('form', {}, q.name, q.pw)); } });
  only.focus(only.name); only.pass(100);
  check('a password box nobody can see is not asked for', !only.last('box').p);
  only.answer({ t: 'fill', n: only.last('box').n, k: 1, u: 'anna', p: 'made-up-2' });
  check('and gets nothing, whatever arrives', only.pw.value === '');
}

// ---- A filled password that comes back ----
// Show in the save bar gives out what the person typed. "f" says that the text may be a saved one instead.
{
  const filled = (more = {}) => {
    const p = open({ build: q => { login(q, more); q.more = q.make('input', { type: 'password', name: 'again' }); q.go = q.make('button', {}, 'Go'); q.body.append(q.make('form', { id: 'login2' }, q.more, q.go)); } });
    p.focus(p.pw); p.pass(100);
    p.answer({ t: 'fill', n: p.last('box').n, k: 1, u: 'anna', p: 'made-up-2' });
    return p;
  };
  const says = (name, p, button, text, want = true) => {
    p.click(button); p.pass(10);
    const m = p.last('sent');
    check(name, m && m.p === text && m.f === want);
  };
  const own = open({ build: login });
  typeBoth(own); says('typed by the person', own, own.button, 'made-up-1', false);
  own.type(own.pw, 'x'); says('and typed on', own, own.button, 'made-up-1x', false);

  let p = filled(); says('filled in', p, p.button, 'made-up-2');
  p = filled(); p.type(p.name, 'x'); says('with another name', p, p.button, 'made-up-2');
  p = filled(); p.type(p.pw, 'x'); says('with a letter added', p, p.button, 'made-up-2x');
  p = filled(); p.pw.value = ''; p.type(p.pw, 'made-up-3'); says('emptied by the page and typed anew', p, p.button, 'made-up-3');
  p = filled(); p.more.value = p.pw.value; p.type(p.more, 'x'); says('copied to a second form, with a letter added', p, p.go, 'made-up-2x');
  p = filled(); p.type(p.more, 'made-up-3'); says('a second form of the page', p, p.go, 'made-up-3');
  p = filled(); { const box = p.make('input', { type: 'password' }); p.pw.remove(); p.form.append(box); box.value = 'made-up-2'; p.type(box, 'x'); } says('in a box the page put in its place', p, p.button, 'made-up-2x');
  p = filled(); p.answer({ t: 'stop' }); p.answer({ t: 'go', save: true }); p.type(p.pw, 'x'); says('after another choice of who is in charge', p, p.button, 'made-up-2x');
  p = filled(); { const e = new p.Event('pageshow', { persisted: true }); e.isTrusted = true; p.window.dispatchEvent(e); } p.answer({ t: 'go', save: true }); p.type(p.pw, 'x'); says('on a page that Back brought back', p, p.button, 'made-up-2x');
  p = open({ build: q => { login(q); q.pw.addEventListener('input', () => { if (q.pw.value === 'made-up-2') q.submit(q.form); }); } });
  p.focus(p.pw); p.pass(100); p.answer({ t: 'fill', n: p.last('box').n, k: 1, u: 'anna', p: 'made-up-2' }); p.pass(10);
  check('sent by the page while it is being filled in', p.last('sent') && p.last('sent').f === true);

  // A page can keep what was filled in and put it back after a restart of Maglev, when nobody remembers the fill.
  p = open({ build: login }); p.pw.value = 'made-up-2'; p.type(p.pw, 'x'); says('text that was in the box before the person typed', p, p.button, 'made-up-2x');
  p = open({ build: login }); p.type(p.pw, 'a'); p.pw.value = 'made-up-2'; p.type(p.pw, 'x'); says('or that the page put there in between', p, p.button, 'made-up-2x');
}

// ---- A page that wants to be in the way ----
{
  const clobber = open({ build: q => {
    login(q);
    // <input name="getAttribute"> and friends: a form's named boxes come before its real properties.
    for (const n of ['getAttribute', 'elements', 'id', 'closest', 'matches', 'parentNode', 'isConnected', 'querySelectorAll', 'nodeType', 'tagName', 'textContent'])
      Object.defineProperty(q.form, n, { value: q.make('input', { name: n }), configurable: true });
    // <img name="activeElement">: a document's named elements do the same.
    for (const n of ['activeElement', 'querySelectorAll', 'elementFromPoint', 'readyState', 'nodeType', 'addEventListener'])
      Object.defineProperty(q.document, n, { value: q.make('img', { name: n }), configurable: true });
  } });
  typeBoth(clobber); clobber.pass(100);
  check('names of elements in the way of the DOM: the box is seen', !!clobber.last('box'));
  clobber.click(clobber.button); clobber.pass(10);
  check('and the form too', clobber.last('sent') && clobber.last('sent').p === 'made-up-1');

  const fake = open({ build: login });
  fake.focus(fake.pw);
  fake.pw.value = 'planted-1';
  fake.pw.dispatchEvent(new fake.InputEvent('beforeinput', { bubbles: true, composed: true, inputType: 'insertText', data: 'x' }));
  fake.pw.dispatchEvent(new fake.InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: 'x' }));
  fake.submit(fake.form); fake.pass(10);
  check('text a script put in is not a password someone typed', !fake.last('sent'));
  fake.trusted(fake.pw, 'input', fake.InputEvent, { inputType: 'insertText', data: 'planted-1' });
  fake.submit(fake.form); fake.pass(10);
  check('nor is text from execCommand, whose input event is trusted', !fake.last('sent'));

  // A key was pressed, and the page's own handler puts something else in before the key's text arrives.
  const ride = open({ build: login });
  ride.focus(ride.pw);
  ride.trusted(ride.pw, 'beforeinput', ride.InputEvent, { inputType: 'insertText', data: 'x' });
  ride.pw.value = 'planted-1';
  ride.trusted(ride.pw, 'input', ride.InputEvent, { inputType: 'insertText', data: 'planted-1' });
  ride.submit(ride.form); ride.pass(10);
  check('nor when it rides on a key', !ride.last('sent'));

  // WebView names the pasted text in one of the two events, in both or in neither.
  for (const [a, b] of [['made-up-1', null], [null, null], ['made-up-1', 'made-up-1'], [null, 'made-up-1']]) {
    const paste = open({ build: login });
    paste.focus(paste.pw);
    paste.trusted(paste.pw, 'beforeinput', paste.InputEvent, { inputType: 'insertFromPaste', data: a });
    paste.pw.value = 'made-up-1';
    paste.trusted(paste.pw, 'input', paste.InputEvent, { inputType: 'insertFromPaste', data: b });
    paste.submit(paste.form); paste.pass(10);
    check('a pasted password counts as typed (' + a + ', ' + b + ')', paste.last('sent') && paste.last('sent').p === 'made-up-1');
  }

  const lie = open({ build: login });
  typeBoth(lie);
  lie.form.dispatchEvent(new lie.Event('submit', { bubbles: true })); lie.form.dispatchEvent(new lie.Event('formdata', { bubbles: true })); lie.pass(10);
  check('a made-up submit event sends nothing', !lie.last('sent'));

  const loop = open({ build: login });
  for (let i = 0; i < 5000; i++) { loop.focus(i % 2 ? loop.name : loop.pw); if (i % 5 === 0) loop.pass(41); }
  check('five thousand moves of the focus: at most thirty messages in ten seconds', loop.of('box').length <= 30 * 6 && loop.of('box').length > 0);
  const storm = open({ build: login });
  typeBoth(storm);
  for (let i = 0; i < 5000; i++) { storm.pw.value = 'x'; storm.type(storm.pw, String(i)); storm.submit(storm.form); }
  check('five thousand forms: at most thirty messages', storm.of('sent').length <= 30);

  const stop = open({ build: login });
  typeBoth(stop); stop.answer({ t: 'stop' }); stop.click(stop.button); stop.pass(5000);
  check('after "stop" nothing is said', !stop.last('sent') && !stop.last('in'));
}

// ---- How it is put into a page ----
{
  const dir = path.join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine/browser/');
  const read = f => fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const link = read('passwords/page/PasswordPageLink.kt'), view = read('MaglevBrowserView.kt');
  const pageKt = ['PasswordPageLink', 'PasswordPage', 'PageSays', 'PageDesk'].map(f => read('passwords/page/' + f + '.kt')).join('\n');
  check('the listener and the script are in the isolated world only',
    /addWebMessageListener\(w, PasswordScript\.WORLD_OBJECT, rules, world\)/.test(link) && /addJavaScriptOnEvent\(w, PasswordScript\.SCRIPT, [\w.]+, rules, world\)/.test(link) &&
    !/addJavascriptInterface|addDocumentStartJavaScript|evaluateJavascript|loadUrl/.test(pageKt));
  check('it goes in only while Maglev is in charge', (view.match(/passwordLink\.sync\(/g) || []).length === 4 && !/passwordLink\.sync\([^,]+, true\)/.test(view));
  check('nothing of it is logged but the kind of a failure', (pageKt.match(/Log\./g) || []).length === 1 && /Log\.w\("PasswordPage", "[^"$]*\$\{t\.javaClass\.simpleName\}"\)/.test(pageKt));
  check('and the script writes nothing to the console or the page', !/console\.|setAttribute|innerHTML|localStorage|sessionStorage|CustomEvent|postMessage\((?!JSON)/.test(SCRIPT));
  const part = (from, to) => view.slice(view.indexOf(from), view.indexOf(to, view.indexOf(from)));
  check('a page that fails ends the wait', ['onReceivedError', 'onReceivedHttpError', 'onReceivedSslError'].every(f => part('override fun ' + f, 'override fun onRender').split('override fun ')[1].includes('passwordPage.failed()')));
}

console.log(good + ' checks passed' + (bad ? ', ' + bad + ' failed' : ''));
process.exit(bad ? 1 : 0);
