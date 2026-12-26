package com.maglev.engine.browser.passwords.page

/**
 * The script that sees sign-in forms. It runs in an isolated world of the page itself (never a frame), at document start.
 *
 * What the page can't do: the script, the object it talks through and every value it holds live in another JavaScript
 * context. Chromium creates the object in the context of that one world only and hands Maglev's messages to that
 * context, not to the DOM: JsBinding::Install and JsBinding::OnPostMessage, both through GetScriptContext(frame, world_id),
 * https://chromium.googlesource.com/chromium/src/+/refs/heads/main/components/js_injection/renderer/js_binding.cc
 * A page that replaces a prototype changes its own world's copy.
 *
 * What the page still shares with it is the DOM: elements, their real values, and events. So
 * - every property of a document or a form is read through the prototype. An image named "activeElement" or a box named
 *   "getAttribute" shadows the real one in every world.
 * - only text with a trusted beforeinput right before its trusted input counts as typed. execCommand by the page fires the
 *   second without the first (EditorCommand::Execute, EditorCommandSource::kDom).
 * - nothing about a password is written into the DOM, except the fill itself.
 *
 * Until Maglev answers "go" it does nothing. After that a page where nobody touches a text box costs one listener.
 */
internal object PasswordScript {
    /** The object in the isolated world. The world itself is the one Maglev's other page scripts use. */
    const val WORLD_OBJECT = "maglevSignIn"

    // No dollar sign followed by a letter in here: Kotlin would read it as a template.
    const val SCRIPT = """
(function () {
  'use strict';
  try {
    var w = window, d = document, port = w.maglevSignIn;
    if (!port || w.top !== w || w.__maglevSignIn || w.location.protocol !== 'https:') return;
    w.__maglevSignIn = 1;

    // ---- The DOM, past any name the page gave to an element ----
    function un(f) { return Function.prototype.call.bind(f); }
    function getter(proto, name) {
      var p = Object.getOwnPropertyDescriptor(proto, name);
      return p && p.get ? un(p.get) : function () { return null; };
    }
    var E = Element.prototype, I = HTMLInputElement.prototype;
    var attrOf = un(E.getAttribute), closest = un(E.closest), matches = un(E.matches), rectOf = un(E.getBoundingClientRect);
    var all1 = un(E.querySelectorAll), all9 = un(Document.prototype.querySelectorAll), all11 = un(DocumentFragment.prototype.querySelectorAll);
    var parentOf = getter(Node.prototype, 'parentNode'), connected = getter(Node.prototype, 'isConnected');
    var typeOfNode = getter(Node.prototype, 'nodeType'), tagOf = getter(E, 'tagName'), textOf = getter(Node.prototype, 'textContent');
    var shadowOf = getter(E, 'shadowRoot'), hostOf = getter(ShadowRoot.prototype, 'host');
    var focusOfDoc = getter(Document.prototype, 'activeElement'), focusOfRoot = getter(ShadowRoot.prototype, 'activeElement');
    var stateOfDoc = getter(Document.prototype, 'readyState'), elementsOf = getter(HTMLFormElement.prototype, 'elements');
    var pointDoc = un(Document.prototype.elementFromPoint), pointRoot = ShadowRoot.prototype.elementFromPoint ? un(ShadowRoot.prototype.elementFromPoint) : null;
    var listen = un(EventTarget.prototype.addEventListener), unlisten = un(EventTarget.prototype.removeEventListener), fire = un(EventTarget.prototype.dispatchEvent);
    function all(root, what) {
      var n = typeOfNode(root);
      return n === 9 ? all9(root, what) : n === 11 ? all11(root, what) : all1(root, what);
    }
    function attr(el, name) { return attrOf(el, name) || ''; }
    function up(node) {
      var p = parentOf(node);
      return p && typeOfNode(p) === 11 ? hostOf(p) : p;
    }
    function active() {
      var el = focusOfDoc(d);
      for (var i = 0; el && i < 20; i++) {
        var root = shadowOf(el), inner = root && focusOfRoot(root);
        if (!inner) break;
        el = inner;
      }
      return el;
    }
    function now() { return w.performance.now(); }

    // ---- What a box is for ----
    var CODE = /(^|[^a-z])(otp|totp|mfa|2fa|tan|pin ?code)([^a-z]|$)|one.?time|two.?factor|verif[a-z]*.?(code|number)|(auth[a-z]*|security|sms|login|access|e?mail|confirm[a-z]*).?code|captcha/;
    var CARD = /(^|[^a-z])(cc|cvc|cvv|csc|iban)([^a-z]|$)|card.?(num|no|holder|name|code)|credit.?card|expir/;
    var SEARCH = /(^|[^a-z])(q|s|search|query|keywords?|suche|buscar|recherche)([^a-z]|$)/;
    var NAME = /user|log.?in|sign.?in|account|member|e.?mail|identif|nick|handle|(^|[^a-z])(uid|id)([^a-z]|$)/;
    var OTHER = /(first|last|middle|full|given|family|sur).?name|city|zip|postal|address|street|coupon|promo|company|birth|amount|subject|message/;
    var FRESH = /new.?pass|create.?pass|choose.?pass|set.?pass|pass[a-z]*.?new/;
    var REPEAT = /confirm|repeat|again|re.?type|re.?enter|verify|match/;
    var SIGNUP = /sign.?up|regist|create.?account|new.?account|enrol/;
    var LOGIN = /log.?in|sign.?in|log.?on|sign.?on|sso|auth|account/;
    var ASIDE = /show|hide|toggle|reveal|(^|[^a-z])eye|forg[eo]t|reset|cancel|(^|[^a-z])back([^a-z]|$)|close|clear|help|resend|captcha|google|apple|facebook|microsoft|github/;

    function plain(s) { return s.slice(0, 200).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase(); }
    function wordsOf(el) {
      var s = [attr(el, 'name'), attr(el, 'id'), attr(el, 'placeholder'), attr(el, 'aria-label')].map(plain).join(' | ');
      var labels = el.labels;
      return labels && labels.length ? s + ' | ' + plain(textOf(labels[0]) || '') : s;
    }
    function auto(el, what) { return (' ' + attr(el, 'autocomplete').toLowerCase() + ' ').indexOf(' ' + what + ' ') >= 0; }
    // Boxes that were a password once: "show password" turns them into text.
    var secrets = new WeakSet();
    // 'password', 'name', 'code', 'card', 'search' or ''.
    function boxKind(el) {
      if (!(el instanceof HTMLInputElement)) return '';
      var type = el.type, secret = type === 'password' || secrets.has(el);
      if (!secret && type !== 'text' && type !== 'email' && type !== 'tel' && type !== 'number') return type === 'search' ? 'search' : '';
      if (auto(el, 'one-time-code') || el.maxLength === 1) return 'code';
      if (attr(el, 'autocomplete').toLowerCase().indexOf('cc-') >= 0) return 'card';
      if (secret && (auto(el, 'current-password') || auto(el, 'new-password'))) { secrets.add(el); return 'password'; }
      if (!secret && auto(el, 'username')) return 'name';
      var words = wordsOf(el);
      if (CODE.test(words)) return 'code';
      if (CARD.test(words)) return 'card';
      if (secret) { secrets.add(el); return 'password'; }
      if (SEARCH.test(words) || attr(el, 'role') === 'searchbox' || closest(el, '[role=search]')) return 'search';
      return 'name';
    }
    function nameScore(el) {
      if (auto(el, 'username')) return 100;
      if (el.type === 'email' || auto(el, 'email')) return 60;
      var words = wordsOf(el);
      if (OTHER.test(words) && !/user|log.?in|e.?mail/.test(words)) return 0;
      return NAME.test(words) ? 50 : el.type === 'tel' ? 20 : 10;
    }

    function visible(el) {
      if (!connected(el)) return false;
      if (el.checkVisibility && !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      var r = rectOf(el);
      return r.width >= 10 && r.height >= 8 && r.right > 0 && r.bottom + w.scrollY > 0;
    }
    // Another box or a frame lies over the middle of this one, so the person isn't tapping what they see.
    function covered(el) {
      var r = rectOf(el), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (x < 0 || y < 0 || x >= w.innerWidth || y >= w.innerHeight) return false;
      var hit = pointDoc(d, x, y);
      for (var i = 0; hit && pointRoot && i < 20; i++) {
        var root = shadowOf(hit), inner = root && pointRoot(root, x, y);
        if (!inner || inner === hit) break;
        hit = inner;
      }
      return !!hit && hit !== el && /^(INPUT|TEXTAREA|IFRAME|FRAME|OBJECT|EMBED)$/.test(tagOf(hit));
    }
    function usable(el) { return !el.disabled && !el.readOnly && visible(el) && !covered(el); }

    // ---- The form a box belongs to ----
    function deepInputs(root, most) {
      var out = [], left = most;
      (function walk(node) {
        var list = all(node, '*');
        for (var i = 0; i < list.length && left > 0; i++) {
          left--;
          if (list[i] instanceof HTMLInputElement) out.push(list[i]);
          var inner = shadowOf(list[i]);
          if (inner) walk(inner);
        }
      })(root);
      return out;
    }
    function inputsOf(scope) {
      if (scope instanceof HTMLFormElement) {
        var out = [], list = elementsOf(scope);
        for (var i = 0; i < list.length && out.length < 60; i++) if (list[i] instanceof HTMLInputElement) out.push(list[i]);
        if (out.length) return out;
      }
      return deepInputs(scope, 2000).slice(0, 60);
    }
    // The form, or without one the nearest part of the page that holds a second box.
    function scopeOf(el) {
      if (el.form) return el.form;
      var at = el, best = el;
      for (var i = 0; i < 12; i++) {
        at = up(at);
        if (!at || typeOfNode(at) !== 1) break;
        best = at;
        if (at instanceof HTMLFormElement || tagOf(at) === 'BODY') break;
        if (inputsOf(at).filter(function (b) { return boxKind(b); }).length > 1) break;
      }
      return best;
    }
    function isFresh(el) { return auto(el, 'new-password') || (!auto(el, 'current-password') && FRESH.test(wordsOf(el))); }
    function formWords(scope) { return [attr(scope, 'id'), attr(scope, 'name'), attr(scope, 'action'), attr(scope, 'class')].map(plain).join(' | '); }
    // The boxes of a form: every password in it, the best name, and the password box a saved sign-in goes into.
    function read(scope) {
      var list = inputsOf(scope), r = { list: list, passwords: [], name: null, target: null };
      list.forEach(function (el) { if (boxKind(el) === 'password' && (visible(el) || typed.has(el))) r.passwords.push(el); });
      var before = r.passwords.length ? list.indexOf(r.passwords[0]) : list.length, best = 0;
      list.forEach(function (el, i) {
        var score = 0;
        if (el.type === 'hidden') score = auto(el, 'username') || /^(user(.?name)?|log.?in|e?mail|identifier)$/.test(plain(attr(el, 'name'))) ? 5 : 0;
        else if (boxKind(el) === 'name') score = nameScore(el) - (visible(el) ? 0 : 5);
        // Of two equal ones the last before the password wins.
        if (score > best || (score === best && score > 0 && i < before)) { best = score; r.name = el; }
      });
      r.score = best;
      var p = r.passwords, current = p.filter(function (el) { return auto(el, 'current-password'); });
      if (current.length) r.target = current[0];
      else if (p.length === 1) r.target = isFresh(p[0]) || SIGNUP.test(formWords(scope)) ? null : p[0];
      else if (p.length > 1 && !isFresh(p[0]) && !(r.name && visible(r.name))) r.target = p[0];
      return r;
    }
    // Which password a form sends. [{v, current, fresh, repeat}] in page order, named: the form has a name box.
    // {i, fresh}, or null when the form isn't complete or its two new passwords differ.
    function chosen(list, named) {
      if (!list.length || list.some(function (b) { return !b.v; })) return null;
      if (list.length === 1) return { i: 0, fresh: list[0].fresh };
      var rest = list.slice();
      var old = rest.findIndex(function (b) { return b.current; });
      if (old < 0 && list.length > 2) old = 0;
      if (old < 0) {
        if (list[0].v === list[1].v) return { i: 0, fresh: true };
        if (list[1].repeat || list[0].fresh) return null;
        if (named && !list[1].fresh) return { i: 0, fresh: false };
        old = 0;
      }
      rest.splice(old, 1);
      if (rest.some(function (b) { return b.v !== rest[0].v; })) return null;
      return { i: list.indexOf(rest[0]), fresh: true };
    }
    // The page swapped what was typed for something else just before it sent it. Looks like a hash: the typed text is right.
    function swapped(value, text) { return value.length >= 32 && value.length > text.length && /^[A-Za-z0-9+/=_.$:-]+$/.test(value); }

    // ---- State ----
    var off = true, save = false, typed = new WeakMap(), roots = new WeakSet();
    var shown = null, last = null, count = 0, focusTimer = 0;
    var before = null, press = null, lastName = '', lastSent = '', lastNew = '', sentAt = 0;
    var watch = null, budget = {};
    // A password box of this page has had text that the person didn't type: a saved password, or whatever the page put there.
    // Later text may hold it, wherever the page copies it to, so this never goes back. The page can't reach it.
    var given = false;

    function tell(o) {
      // A page can move the focus or send its form in a loop. Thirty of a kind in ten seconds is more than a person does.
      var t = now(), b = budget[o.t];
      if (!b || t - b.at > 10000) b = budget[o.t] = { at: t, n: 0 };
      if (++b.n > 30) return;
      port.postMessage(JSON.stringify(o));
    }

    // ---- Filling ----
    // What a saved sign-in could go into when this box has the focus: {name, secret} or null.
    function fillable(el) {
      var kind = boxKind(el);
      if (kind !== 'password' && kind !== 'name') return null;
      if (el.disabled || el.readOnly || !visible(el)) return null;
      var scope = scopeOf(el), r = read(scope);
      var name = r.name && r.name.type !== 'hidden' && visible(r.name) ? r.name : null;
      if (kind === 'password') return r.target === el ? { name: name, secret: el } : null;
      if (name !== el) return null;
      if (r.passwords.length) return r.target ? { name: el, secret: r.target } : null;
      // A name with no password box. An e-mail box alone is more often a newsletter.
      if (auto(el, 'username') || auto(el, 'webauthn')) return { name: el, secret: null };
      return r.score >= 50 && LOGIN.test(formWords(scope) + ' | ' + plain(w.location.pathname)) && !SIGNUP.test(formWords(scope)) ? { name: el, secret: null } : null;
    }
    function place() { return w.location.href.split('#')[0]; }
    // The same box of the same page keeps its number, so a name tapped before the unlock still fits it afterwards.
    function numberOf(el) { return last && last.el === el && last.at === place() ? last.n : ++count; }
    function look() {
      w.clearTimeout(focusTimer);
      focusTimer = 0;
      if (off) return;
      // Another address in the same document is another page to the person, so its box is announced anew.
      var el = active(), same = shown && shown.el === el && shown.at === place() && visible(el);
      var f = !same && el instanceof HTMLInputElement ? fillable(el) : null;
      if (f) {
        shown = last = { el: el, n: numberOf(el), name: f.name, secret: f.secret, at: place() };
        tell({ t: 'box', n: shown.n, p: !!f.secret, u: !!f.name });
      }
      // A box that is taken out or hidden may leave without an event.
      if (f || same) {
        focusTimer = w.setTimeout(look, 1000);
      } else if (shown) {
        shown = null;
        tell({ t: 'blur' });
      }
    }
    var soon = false;
    function lookSoon() {
      if (soon) return;
      soon = true;
      w.setTimeout(function () { soon = false; look(); }, 40);
    }
    function put(el, text) {
      // This world's setter is the DOM's own, so a framework that keeps its own copy of the value sees a change.
      el.value = text;
      fire(el, new KeyboardEvent('keydown', { bubbles: true, composed: true, key: 'Unidentified' }));
      fire(el, new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText' }));
      fire(el, new KeyboardEvent('keyup', { bubbles: true, composed: true, key: 'Unidentified' }));
      fire(el, new Event('change', { bubbles: true }));
    }
    // The unlock and Maglev's own list take the focus from the page, so it needn't be back. No other box may have it.
    function still(s) {
      var el = active();
      return s.at === place() && (el === s.el || !(el instanceof HTMLInputElement)) && usable(s.el);
    }
    function fill(m) {
      var s = last, ok = false;
      if (!off && s && s.n === m.n && still(s)) {
        var named = false;
        if (typeof m.u === 'string' && m.u && s.name && usable(s.name)) {
          if (s.name.value !== m.u) put(s.name, m.u);
          named = true;
          lastName = m.u;
        }
        if (typeof m.p !== 'string') ok = named;
        // The page's own handlers ran just now, so everything is looked at again.
        else if (!off && last === s && still(s) && s.secret && boxKind(s.secret) === 'password' && usable(s.secret)) {
          given = true;
          typed.set(s.secret, m.p);
          put(s.secret, m.p);
          ok = true;
        }
      }
      tell({ t: 'filled', k: m.k, ok: ok });
    }

    // ---- Typing ----
    function onBefore(e) {
      var el = e.composedPath()[0];
      before = e.isTrusted ? { el: el, type: e.inputType, data: e.data, text: boxKind(el) === 'password' ? el.value : '' } : null;
    }
    function onInput(e) {
      if (!e.isTrusted || !save) return;
      var el = e.composedPath()[0], b = before;
      before = null;
      if (boxKind(el) !== 'password') return;
      // Only typed text is named alike in both events. For pasted text WebView may leave it out of one.
      if (b && b.el === el && b.type === e.inputType && (b.type !== 'insertText' || b.data === e.data)) {
        if (b.text && b.text !== typed.get(el)) given = true;
        typed.set(el, el.value);
        // A second try says that the first one failed.
        if (watch && !watch.fresh) end('no');
      } else typed.delete(el);
    }

    // ---- Sending ----
    function gather(scope) {
      var r = read(scope), name = r.name ? r.name.value : '';
      if (!r.passwords.length) return r.score >= 50 && name && r.name.type !== 'hidden' ? { named: name } : null;
      var pick = chosen(r.passwords.map(function (el) {
        return { v: el.value, current: auto(el, 'current-password'), fresh: isFresh(el), repeat: REPEAT.test(wordsOf(el)) };
      }), !!name);
      if (!pick) return null;
      var el = r.passwords[pick.i], text = typed.get(el);
      if (!text || (text !== el.value && !swapped(el.value, text))) return null;
      var fresh = pick.fresh || (r.passwords.length === 1 && !auto(el, 'current-password') && SIGNUP.test(formWords(scope)));
      return { k: fresh ? 'new' : 'login', u: name || lastName, p: text, el: el, name: r.name };
    }
    function deliver(s) {
      if (!s || !save || off) return;
      sentAt = now();
      if (press) press.done = true;
      if (s.named) {
        if (s.named !== lastName && s.named.length <= 1000) { lastName = s.named; tell({ t: 'named', u: s.named }); }
        return;
      }
      if (s.u.length > 1000 || s.p.length > 4000) return;
      var key = s.k + '\n' + s.u + '\n' + s.p, again = key === lastSent && sentAt - (watch ? watch.at : -1e9) < 3000;
      if (again || (s.k === 'new' && key === lastNew)) return;
      lastSent = key;
      if (s.k === 'new') lastNew = key;
      tell({ t: 'sent', k: s.k, u: s.u, p: s.p, f: given });
      if (s.k === 'login') follow(false, s); else end('');
    }
    function pressed(scope) {
      press = { at: now(), scope: scope, s: gather(scope), done: false };
      var p = press;
      // The page's own handlers may send the form, or not. Without a submit event this is all there is to see.
      w.setTimeout(function () {
        if (press !== p || p.done) return;
        if (scope instanceof HTMLFormElement && matches(scope, ':invalid') && attrOf(scope, 'novalidate') === null) return;
        deliver(p.s);
      }, 0);
    }
    function onClick(e) {
      if (!e.isTrusted || !save) return;
      var path = e.composedPath(), button = null;
      for (var i = 0; i < path.length && i < 12 && !button; i++) {
        if (path[i] instanceof Element && matches(path[i], 'button,a,input[type=submit],input[type=button],input[type=image],[role=button]')) button = path[i];
      }
      if (!button) return;
      var words = [attr(button, 'id'), attr(button, 'name'), attr(button, 'aria-label'), attr(button, 'title'), attr(button, 'value'), textOf(button) || ''].map(plain).join(' | ');
      if (ASIDE.test(words)) return;
      var scope = button.form || scopeNear(button);
      if (scope) pressed(scope);
    }
    // A button outside any form goes with the box that was used last.
    var lastBox = null;
    function scopeNear(button) {
      if (!lastBox || !connected(lastBox)) return null;
      var scope = scopeOf(lastBox);
      if (!(scope instanceof HTMLFormElement)) return scope;
      for (var at = button, i = 0; at && i < 40; i++, at = up(at)) if (at === scope) return scope;
      return null;
    }
    function onKey(e) {
      if (!e.isTrusted || !save || e.key !== 'Enter') return;
      var el = e.composedPath()[0], kind = boxKind(el);
      if (kind === 'password' || kind === 'name') pressed(scopeOf(el));
    }
    function onSubmit(e) {
      if (!save) return;
      var form = e.composedPath()[0], recent = press && press.scope === form && now() - press.at < 1500;
      if (!(form instanceof HTMLFormElement)) return;
      // "formdata" also comes when a page only reads its form, so it needs a press just before.
      if (!recent && (!e.isTrusted || e.type === 'formdata')) return;
      deliver(gather(form) || (recent ? press.s : null));
    }

    // ---- Did it work? ----
    // Every time is how long something has been so, in ms; 0 for "it isn't". 'in', 'no' or '' for not yet.
    function verdict(v) {
      if (v.bad) return 'no';
      if (v.fresh) return v.shown >= 600 ? 'no' : v.ready && v.gone >= (v.busy ? 15000 : 1500) ? 'in' : '';
      if (v.shown) return v.empty >= 500 ? 'no' : '';
      return v.gone >= (v.busy ? 15000 : v.moved ? 1200 : 2500) ? 'in' : '';
    }
    function failed(status) { return status >= 500 || [400, 401, 403, 419, 422, 423, 429].indexOf(status) >= 0; }
    function siteOf(host) { return host.split('.').slice(-2).join('.'); }
    function loginBox(near) {
      if (near && visible(near)) return near;
      return deepInputs(d, 5000).filter(function (el) {
        return boxKind(el) === 'password' && visible(el) && read(scopeOf(el)).target === el;
      })[0] || null;
    }
    // fresh: a new document after the form was sent. Otherwise the document that sent it.
    function follow(fresh, s) {
      end('');
      var me = watch = { fresh: fresh, at: now(), box: s && s.el, name: s && s.name, href: w.location.href, bad: false, timer: 0, seen: null };
      var shownAt = 0, goneAt = 0, emptyAt = 0;
      var wrong = s && [s.el, s.name].map(function (el) { return !!el && attr(el, 'aria-invalid') === 'true'; });
      if (!fresh && w.PerformanceObserver) {
        me.seen = new PerformanceObserver(function (list) {
          list.getEntries().forEach(function (e) {
            if (e.initiatorType !== 'fetch' && e.initiatorType !== 'xmlhttprequest') return;
            if (e.startTime < me.at - 50 || e.startTime > me.at + 2500 || !failed(e.responseStatus)) return;
            if (siteOf(new URL(e.name).hostname) === siteOf(w.location.hostname)) me.bad = true;
          });
        });
        me.seen.observe({ type: 'resource' });
      }
      (function step() {
        if (watch !== me) return;
        var t = now(), box = loginBox(me.box);
        if (box) { shownAt = shownAt || t; goneAt = 0; } else { goneAt = goneAt || t; shownAt = 0; }
        emptyAt = box && !box.value ? emptyAt || t : 0;
        var invalid = !!s && [s.el, s.name].some(function (el, i) { return !!el && !wrong[i] && connected(el) && attr(el, 'aria-invalid') === 'true'; });
        var result = verdict({
          fresh: fresh, bad: me.bad || invalid, ready: stateOfDoc(d) === 'complete' || t - me.at > 8000,
          shown: shownAt && t - shownAt + 1, gone: goneAt && t - goneAt + 1, empty: emptyAt && t - emptyAt + 1,
          moved: w.location.href !== me.href,
          busy: !box && Array.prototype.some.call(all(d, '[aria-busy=true],[role=progressbar],progress'), visible)
        });
        if (result) end(result);
        else if (t - me.at < 125000) me.timer = w.setTimeout(step, t - me.at < 10000 ? 250 : 1000);
        else end('');
      })();
    }
    function end(result) {
      var me = watch;
      watch = null;
      if (me) { w.clearTimeout(me.timer); if (me.seen) me.seen.disconnect(); }
      if (result) tell({ t: result });
    }

    // ---- Coming and going ----
    // Listeners for typing and sending come with the first box that could belong to a sign-in.
    var typing = [['beforeinput', onBefore], ['input', onInput], ['click', onClick], ['keydown', onKey], ['submit', onSubmit], ['formdata', onSubmit], ['focusout', lookSoon]];
    function arm(target) {
      if (roots.has(target)) return;
      roots.add(target);
      typing.forEach(function (x) { if (target === w || x[1] === onSubmit) listen(target, x[0], x[1], true); });
    }
    function meet(el) {
      if (!(el instanceof HTMLInputElement)) return;
      var kind = boxKind(el);
      if (kind !== 'password' && kind !== 'name') { if (shown) lookSoon(); return; }
      lastBox = el;
      arm(w);
      // submit and formdata stop at the edge of a component.
      for (var at = el, i = 0; at && i < 40; i++) {
        var p = parentOf(at);
        if (p && typeOfNode(p) === 11 && hostOf(p)) { arm(p); at = hostOf(p); } else at = p;
      }
      lookSoon();
    }
    function onFocus(e) { if (!off) meet(e.composedPath()[0]); }
    function onShow(e) { if (e.isTrusted && e.persisted) { off = true; shown = last = null; end(''); tell({ t: 'hi' }); } }

    port.onmessage = function (event) {
      try {
        var m = JSON.parse(event.data);
        if (m.t === 'who') tell({ t: 'hi' });
        else if (m.t === 'go') {
          off = false;
          save = m.save === true;
          if (!roots.has(d)) { roots.add(d); listen(w, 'focusin', onFocus, true); listen(w, 'pageshow', onShow, true); }
          // Maglev may have closed what it showed when a page started, so the box is announced again.
          shown = null;
          meet(active());
          if (m.watch === true) follow(true, null);
        } else if (m.t === 'stop') {
          off = true;
          save = false;
          shown = last = null;
          typed = new WeakMap();
          lastName = lastSent = lastNew = '';
          press = null;
          end('');
          typing.forEach(function (x) { unlisten(w, x[0], x[1], true); });
          roots.delete(w);
        } else if (m.t === 'fill') fill(m);
      } catch (e) {}
    };
    tell({ t: 'hi' });
  } catch (e) {}
})();
"""
}
