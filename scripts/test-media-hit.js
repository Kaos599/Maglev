#!/usr/bin/env node
// Long press on an image or video: payload parsing, URL resolution, classification, menu rows, and source checks
// of the injected page script. Pure; no network. Needs Node 22.18+ (type stripping).
//   node scripts/test-media-hit.js
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  }
}
const read = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');

/**
 * A page small enough to read, with boxes and paint order, for what lies under a finger. It answers elementsFromPoint the
 * way Chromium does: topmost first, names from another shadow tree given as the host seen from here, equal neighbours
 * merged, the page's root element last. Everything the script may read sits on the prototypes, as in a browser.
 */
function fakePage(build, { width = 400, height = 800 } = {}) {
  class Node {
    get nodeType() { return this._type; }
    get parentNode() { return this._parent || null; }
    get firstChild() { return this._kids[0] || null; }
    get nextSibling() { const k = this._parent ? this._parent._kids : []; return k[k.indexOf(this) + 1] || null; }
    get nodeValue() { return this._type === 3 ? this._text : null; }
    get textContent() { return this._type === 3 ? this._text : this._kids.map((k) => k.textContent).join(''); }
    getRootNode() { let n = this; while (n._parent) n = n._parent; return n; }
    contains(o) { for (let n = o; n; n = n._parent) if (n === this) return true; return false; }
  }
  // A browser refuses to read an element's property from something else, such as the document.
  const own = (n) => { if (n._type !== 1) throw new TypeError('Illegal invocation'); return n; };
  class Element extends Node {
    get tagName() { return own(this)._tag; }
    get namespaceURI() { return this._svg ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml'; }
    get shadowRoot() { return own(this)._root && !this._closed ? this._root : null; }
    get assignedSlot() { const r = own(this)._parent && this._parent._root; return r && !this._parent._closed ? find(r, (n) => n._tag === 'SLOT') : null; }
    get title() { return ''; }
    get style() {
      const n = this;
      return {
        getPropertyValue: (k) => (n._inline || {})[k] || '', getPropertyPriority: () => '',
        setProperty: (k, v) => { page.writes++; n._inline = { ...n._inline, [k]: v }; },
        removeProperty: (k) => { delete (n._inline || {})[k]; },
      };
    }
    removeAttribute(k) { if (k === 'style') delete this._inline; else delete this._at[k]; }
    get href() { return this._at.href || ''; }
    getAttribute(k) { return own(this)._at[k] === undefined ? null : this._at[k]; }
    getBoundingClientRect() { page.boxes++; const [l, t, w, h] = own(this)._box; return { left: l, top: t, width: w, height: h, right: l + w, bottom: t + h }; }
    closest(sel) {
      const names = sel.replace(/\[href\]/g, '').toUpperCase().split(',');
      for (let n = this; n && n._type === 1; n = n._parent) if (names.includes(n._tag.toUpperCase())) return n;
      return null;
    }
    querySelector(sel) { return find(this, (n) => n !== this && n._tag === sel.toUpperCase()); }
    querySelectorAll() { return []; }
  }
  class HTMLImageElement extends Element {
    get currentSrc() { return this._at.src || ''; }
    get naturalWidth() { return this._natural[0]; }
    get naturalHeight() { return this._natural[1]; }
    get complete() { return true; }
  }
  class ShadowRoot extends Node {
    get host() { return this._host; }
    elementsFromPoint(x, y) { return stackFor(this, x, y); }
    querySelectorAll(sel) { return named(this, sel); }
  }
  class Document extends Node {
    querySelectorAll(sel) { return named(this, sel); }
    get baseURI() { return 'https://pins.test/'; }
    elementsFromPoint(x, y) { page.looks++; return stackFor(this, x, y); }
    createRange() { return new Range(); }
    addEventListener(t, f) { listeners[t] = f; }
  }
  class Range {
    selectNodeContents(n) { this._n = n; }
    getClientRects() { const [l, t, w, h] = this._n._box; return [{ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h }]; }
  }
  class CSSStyleDeclaration {
    getPropertyValue(k) { return this._v[k] === undefined ? '' : this._v[k]; }
  }
  const PLAIN = {
    opacity: '1', visibility: 'visible', 'background-color': 'rgba(0, 0, 0, 0)', 'background-image': 'none', 'background-size': 'auto',
    'background-attachment': 'scroll', 'background-clip': 'border-box', fill: 'rgb(0, 0, 0)', 'fill-opacity': '1', stroke: 'none', 'stroke-opacity': '1',
    content: 'normal', width: 'auto', height: 'auto', filter: 'none',
  };
  const listeners = {};
  const named = (n, sel) => inside(n).filter((k) => sel === '*' || k._tag === sel.toUpperCase());
  const inside = (n) => n._kids.filter((k) => k._type === 1).flatMap((k) => [k, ...inside(k)]);
  // Inherited, as in a browser: what is set on a box holds for all it holds until one says otherwise.
  const touchOf = (n) => (n && n._type === 11 ? touchOf(n._host) : n && n._type === 1 ? (n._inline || {})['pointer-events'] || n._css['pointer-events'] || touchOf(n._parent) : 'auto');
  const find = (n, ok) => { if (ok(n)) return n; for (const k of n._kids) { const f = find(k, ok); if (f) return f; } return null; };
  const has = (n, x, y) => { const [l, t, w, h] = n._box; return x >= l && x < l + w && y >= t && y < t + h; };
  // Every box in paint order, topmost first. A higher z lifts a box with all it holds.
  function painted(x, y) {
    const all = [];
    const walk = (n, z) => {
      const at = n._z === undefined ? z : n._z;
      if (n._type === 1 && n._tag !== 'SLOT' && n._css.display !== 'none' && n._css.visibility !== 'hidden' && touchOf(n) !== 'none' && (has(n, x, y) || (n._reach && has({ _box: n._reach }, x, y)))) all.push([at, all.length, n]);
      const kids = n._root ? n._root._kids : n._tag === 'SLOT' ? n.getRootNode()._host._kids : n._kids;
      for (const k of kids) walk(k, at);
    };
    walk(html, 0);
    return all.sort((a, b) => b[0] - a[0] || b[1] - a[1]).map((a) => a[2]);
  }
  function stackFor(scope, x, y) {
    const out = [];
    for (let n of painted(x, y)) {
      const chain = [];
      for (let r = scope; r; r = r._host ? r._host.getRootNode() : null) chain.push(r);
      while (!chain.includes(n.getRootNode())) n = n.getRootNode()._host;
      if (out.at(-1) !== n) out.push(n);
    }
    if (out.at(-1) !== html) out.push(html);
    return out;
  }
  const adopt = (p, kids) => { for (const k of kids) { k._parent = p; p._kids.push(k); } return p; };
  const init = (n, o) => Object.assign(n, { _kids: [], _css: {}, _at: {}, _box: [0, 0, 0, 0], ...o });
  const text = (t, box) => init(new Node(), { _type: 3, _text: t, _box: box });
  // el('div', [left, top, width, height], { css, at, z, natural }, ...children)
  const el = (tag, box, { css = {}, at = {}, z, natural = [600, 900], svg = false, before, after, reach } = {}, ...kids) =>
    adopt(init(tag === 'img' ? new HTMLImageElement() : new Element(), { _type: 1, _tag: svg ? tag : tag.toUpperCase(), _svg: svg, _box: box, _css: css, _at: at, _z: z, _natural: natural, _before: before, _after: after, _reach: reach }), kids);
  const shadow = (host, closed, ...kids) => { host._closed = closed; host._root = adopt(init(new ShadowRoot(), { _type: 11, _host: host }), kids); return host; };
  // boxes: how often a box was asked for; looks: how often the page was asked what is at a point; writes: changed styles.
  const page = { el, text, shadow, listeners, width, height, boxes: 0, looks: 0, writes: 0 };
  const body = adopt(init(new Element(), { _type: 1, _tag: 'BODY', _box: [0, 0, width, height], _css: {} }), []);
  const html = adopt(init(new Element(), { _type: 1, _tag: 'HTML', _box: [0, 0, width, height], _css: {} }), [body]);
  const doc = adopt(init(new Document(), { _type: 9 }), [html]);
  page.body = body;
  page.document = doc;
  adopt(body, build(page) || []);
  page.window = {
    Node, Element, HTMLImageElement, ShadowRoot, Document, Range, CSSStyleDeclaration, innerWidth: width, innerHeight: height,
    getComputedStyle: (n, which) => Object.assign(new CSSStyleDeclaration(), { _v: { ...PLAIN, ...(which === '::before' ? n._before : which === '::after' ? n._after : n._css), ...(which ? {} : { 'pointer-events': touchOf(n) }) } }),
  };
  return page;
}

function heldPictures(M, S) {
  // Starts a hold at a point and gives what Maglev is told: an address, or null.
  const start = (page) => {
    page.posts = [];
    page.window.ReactNativeWebView = { postMessage: (m) => page.posts.push(JSON.parse(m)) };
    new Function('window', 'document', 'location', 'setTimeout', 'clearTimeout', S.mediaHitScript(''))(page.window, page.document, { href: 'https://pins.test/' }, (f) => { page.timer = f; return 1; }, () => { page.timer = null; });
    return page;
  };
  const touch = (page, x, y) => page.listeners.touchstart({ target: page.document.constructor.prototype.elementsFromPoint.call(page.document, x, y)[0], touches: [{ clientX: x, clientY: y }] });
  const hold = (page, x, y) => {
    touch(page, x, y);
    const raw = page.window.__maglevMediaHit();
    return raw ? M.parseMediaHit(raw) : null;
  };
  const at = (build, x = 100, y = 100, size) => { const h = hold(start(fakePage(build, size)), x, y); return h && h.kind === 'image' ? h.url : h && h.kind; };
  const none = (name, build, x, y, size) => { const got = at(build, x, y, size); check(name, got === null, got); };
  const finds = (name, want, build, x, y, size) => { const got = at(build, x, y, size); check(name, got === want, got); };

  const voice = hold(start(fakePage(p => [p.el('audio', [20, 20, 200, 40], { at: { 'data-src': '/held.mp3' } })])), 40, 40);
  check('the live hit script reports a held lazy audio player as audio',
    voice?.kind === 'audio' && voice.url === 'https://pins.test/held.mp3');
  none('audio covered by a dialog is not offered', p => [
    p.el('audio', [20, 20, 200, 40], { at: { src: '/held.mp3' } }),
    p.el('div', [0, 0, 180, 100], { z: 1, at: { role: 'dialog' } }),
  ], 40, 40);

  const PIN = 'https://i.pins.test/736x/cat.jpg', DOG = 'https://i.pins.test/736x/dog.jpg';
  const FULL = [0, 0, 180, 300];
  const pic = (p, src = PIN, box = FULL, more = {}) => p.el('img', box, { at: { src }, ...more });
  const link = (p, box = FULL, more = {}, ...kids) => p.el('a', box, { at: { href: 'https://pins.test/pin/1' }, z: 1, ...more }, ...kids);
  // The picture sits in one child of the card, the empty link in the next one.
  const card = (p, over = {}, ...kids) => p.el('div', FULL, {}, p.el('div', FULL, {}, p.el('div', FULL, {}, pic(p))), link(p, FULL, over, ...kids));
  const bg = (url, more = {}) => ({ 'background-image': 'url("' + url + '")', 'background-size': 'cover', ...more });
  // The same card with a background picture, which the browser never names: only then does what lies over it decide.
  const painted = (p, over = {}, ...kids) => p.el('div', FULL, {}, p.el('div', FULL, { css: bg(PIN) }), link(p, FULL, over, ...kids));
  // What lies over a picture decides, whether the browser names the picture or only the look finds it.
  const over = (name, want, build, x, y) => {
    for (const [what, kind] of [['a picture', card], ['a background picture', painted]]) finds(name + ' over ' + what, want, (p) => build(p, kind), x, y);
  };
  const DIALOG = { role: 'dialog' }, PAGE = [0, 0, 400, 800], SOLID = { 'background-color': 'rgb(255, 255, 255)' };

  finds('overlay link above a picture in the next element: the picture', PIN, (p) => [card(p)]);
  finds('a slight tint does not hide it', PIN, (p) => [card(p, { css: { 'background-color': 'rgba(0, 0, 0, 0.03)' } }, p.el('div', FULL, { css: { 'background-image': 'linear-gradient(rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.6))' } }))]);
  finds('an overlay of many empty boxes', PIN, (p) => { let o = p.el('div', FULL); for (let i = 0; i < 14; i++) o = p.el('div', FULL, {}, o); return [card(p, {}, o)]; });
  finds('a link that reaches over the card with an empty ::after', PIN, (p) => [p.el('div', FULL, {}, pic(p)), link(p, [0, 310, 180, 20], { reach: FULL, css: { 'background-color': 'rgb(255, 255, 255)' }, after: { content: '""' } }, p.text('Cat', [0, 310, 30, 20]))]);

  const grid = (p) => [p.el('main', [0, 0, 400, 800], {}, card(p), p.el('div', [220, 0, 180, 300], {}, pic(p, DOG, [220, 0, 180, 300]), link(p, [220, 0, 180, 300])))];
  none('the gap between two cards: nothing', grid, 200, 100);
  finds('the first card', PIN, grid, 100, 100);
  finds('the second card', DOG, grid, 300, 100);
  none('the words under a picture in the same card', (p) => [p.el('div', [0, 0, 180, 400], {}, pic(p), link(p, [0, 0, 180, 400], {}))], 100, 350);

  const half = (p, kind = card) => [kind(p), p.el('div', [0, 200, 180, 100], { z: 2, css: { 'background-color': 'rgb(255, 255, 255)' } })];
  finds('partly covered: the part that shows', PIN, half, 100, 100);
  over('partly covered, the part that does not show:', null, half, 100, 250);

  none('a dialog with its own words over the picture', (p) => [card(p), p.el('div', [0, 0, 400, 800], { z: 5, at: DIALOG, css: { 'background-color': 'rgba(0, 0, 0, 0.3)' } }, p.el('div', [20, 20, 300, 300], { css: { 'background-color': 'rgb(255, 255, 255)' } }, p.el('p', [30, 90, 200, 20], {}, p.text('Log in to see more', [30, 90, 200, 20])), link(p, [30, 90, 200, 20])))]);
  over('a dark sheet', null, (p, kind) => [kind(p), p.el('div', [0, 0, 400, 800], { z: 5, css: { 'background-color': 'rgba(0, 0, 0, 0.7)' } })]);
  over('two half-dark sheets', null, (p, kind) => [kind(p), p.el('div', [0, 0, 400, 800], { z: 5, css: { 'background-color': 'rgba(0, 0, 0, 0.35)' } }, p.el('div', [0, 0, 400, 800], { css: { 'background-color': 'rgba(0, 0, 0, 0.35)' } }))]);
  over('a link painted by its ::before', null, (p, kind) => [kind(p, { before: { content: '""', 'background-color': 'rgb(255, 255, 255)' } })]);
  over('a card with an opaque gradient', null, (p, kind) => [kind(p, { css: { 'background-image': 'linear-gradient(rgb(255, 255, 255), rgb(240, 240, 240))' } })]);
  over('words of the link at the point', PIN, (p, kind) => [kind(p, {}, p.text('Ten easy dinners', [60, 90, 100, 20]))]);
  finds('words of the link somewhere else', PIN, (p) => [card(p, {}, p.text('Ten easy dinners', [10, 270, 100, 20]))]);
  finds('an overlay with no opacity hides nothing', PIN, (p) => [card(p), p.el('div', FULL, { z: 2, css: { opacity: '0' } }, p.el('div', FULL, { css: { 'background-color': 'rgb(255, 255, 255)' } }))]);
  for (const tag of ['canvas', 'input', 'video-not-one']) over('a ' + tag + ' whose content nobody can tell', null, (p, kind) => [kind(p), p.el(tag, FULL, { z: 2 })]);
  over('a shade beside the link, as in a picture grid', PIN, (p, kind) => [kind(p), p.el('div', FULL, { z: 2, css: { 'background-color': 'rgba(0, 0, 0, 0.5)' } })]);
  // With no link held the browser starts a text selection there. A background picture must not take that away; over a real
  // picture the page's own long press was already stopped before backgrounds were looked at.
  const beside = (kind) => (p) => [kind(p), p.el('div', FULL, { z: 2 }, p.text('Ten easy dinners', [60, 90, 100, 20]))];
  finds('words beside the link, as on a news card, over a picture', PIN, beside(card));
  none('words beside the link, over a background picture: the words', beside(painted));
  finds('next to those words: the background picture', PIN, beside(painted), 100, 200);
  over('a filled box with no mark of a dialog', null, (p, kind) => [kind(p), p.el('div', PAGE, { z: 5, css: SOLID })]);

  // ---- a dialog or a frame over it
  for (const [what, tag, at] of [['a <dialog>', 'dialog', {}], ['role dialog', 'div', DIALOG], ['role alertdialog', 'div', { role: 'alertdialog' }], ['aria-modal', 'div', { 'aria-modal': 'true' }]])
    none(what + ' over the picture', (p) => [card(p), p.el(tag, PAGE, { z: 5, at }, p.el('div', PAGE, { css: SOLID }))]);
  none('a dialog painted by its ::before', (p) => [card(p), p.el('div', PAGE, { z: 5, at: DIALOG, before: { content: '""', ...SOLID } })]);
  none('a dialog under a shade of its own', (p) => [card(p), p.el('div', PAGE, { z: 5, at: DIALOG, css: SOLID }), p.el('div', PAGE, { z: 6, css: { 'background-color': 'rgba(0, 0, 0, 0.6)' } })]);
  finds('beside the dialog the picture shows', PIN, (p) => [card(p), p.el('div', [0, 200, 400, 300], { z: 5, at: DIALOG, css: SOLID })]);
  finds('the clear part of a dialog', PIN, (p) => [card(p), p.el('div', PAGE, { z: 5, at: DIALOG, css: { 'background-color': 'rgba(0, 0, 0, 0.3)' } }, p.el('div', [0, 200, 400, 300], { css: SOLID }))]);
  finds('a dialog that is not shown', PIN, (p) => [card(p), p.el('div', PAGE, { z: 5, at: DIALOG, css: { ...SOLID, opacity: '0' } })]);
  finds('a picture opened in a dialog, with a shade over it', DOG, (p) => [card(p), p.el('div', PAGE, { z: 5, at: DIALOG, css: SOLID }, pic(p, DOG), p.el('div', FULL, { css: { 'background-color': 'rgba(0, 0, 0, 0.6)' } }))]);
  finds('a picture handed to a component that shows it in a dialog, with a shade over it', DOG, (p) => [card(p), p.shadow(p.el('pin-box', FULL, { z: 5 }, pic(p, DOG)), false, p.el('div', FULL, { at: DIALOG, css: SOLID }, p.el('slot', FULL), p.el('div', FULL, { css: { 'background-color': 'rgba(0, 0, 0, 0.6)' } })))]);
  none('a second dialog over a picture opened in a dialog', (p) => [p.el('div', PAGE, { z: 5, at: DIALOG, css: SOLID }, pic(p, DOG), p.el('div', FULL, { at: DIALOG, css: SOLID }))]);
  none('a frame over the picture', (p) => [card(p), p.el('iframe', FULL, { z: 2 })]);
  none('a frame over the page, under a clear layer', (p) => [card(p), p.el('iframe', PAGE, { z: 2 }), p.el('div', PAGE, { z: 3 })]);
  finds('a frame that is not shown', PIN, (p) => [card(p), p.el('iframe', FULL, { z: 2, css: { opacity: '0' } })]);
  none('a small frame on the picture, such as a button', (p) => [card(p), p.el('iframe', [80, 80, 60, 30], { z: 2 })]);
  none('an inline picture above it is what the person sees', (p) => [card(p), p.el('div', FULL, { z: 2 }, pic(p, 'data:image/png;base64,AAAA'), link(p))]);

  finds('a stretched spacer above the picture is not the picture', PIN, (p) => [card(p), p.el('img', FULL, { z: 2, at: { src: 'https://pins.test/spacer.gif' }, natural: [1, 1] })]);
  none('a see-through tracking picture', (p) => [pic(p, 'https://t.test/p.gif', FULL, { css: { opacity: '0' } }), link(p)]);
  none('a picture in a see-through part of the page', (p) => [p.el('div', FULL, { css: { opacity: '0' } }, pic(p)), link(p)]);
  const CLEAR = { css: { opacity: '0' } };
  finds('a picture still fading in over its placeholder: the picture', PIN, (p) => [p.el('div', FULL, { css: bg(DOG) }, pic(p, PIN, FULL, CLEAR)), link(p)]);
  finds('a picture fading in whose address the app cannot take', DOG, (p) => [p.el('div', FULL, { css: bg(DOG) }, pic(p, 'blob:https://pins.test/1', FULL, CLEAR)), link(p)]);
  finds('the full size copy a zoom lays over the shown one', PIN, (p) => [pic(p, DOG), pic(p, PIN, [-300, -200, 1200, 1800], { ...CLEAR, natural: [1200, 1800] }), link(p)]);
  finds('a smaller see-through picture over the shown one', DOG, (p) => [pic(p, DOG), pic(p, PIN, FULL, { ...CLEAR, natural: [60, 90] }), link(p)]);
  finds('a see-through picture somewhere on the shown one', DOG, (p) => [pic(p, DOG), pic(p, PIN, [60, 60, 100, 100], { ...CLEAR, natural: [900, 900] }), link(p)]);
  finds('a tracking picture over a background picture', DOG, (p) => [p.el('div', FULL, { css: bg(DOG) }, pic(p, PIN, FULL, { ...CLEAR, natural: [1, 1] })), link(p)]);
  finds('an icon below a clear layer', PIN, (p) => [pic(p, PIN, [90, 90, 24, 24]), link(p)]);
  finds('an icon on a larger picture, below a clear layer', DOG, (p) => [pic(p), pic(p, DOG, [90, 90, 24, 24], { z: 1 }), link(p, FULL, { z: 2 })]);
  none('an icon that is a background', (p) => [p.el('div', [90, 90, 24, 24], { css: bg(PIN) }), link(p)]);
  finds('a broken picture', PIN, (p) => [pic(p, PIN, FULL, { natural: [0, 0] }), link(p)]);

  finds('a CSS background picture', PIN, (p) => [p.el('div', FULL, { css: bg(PIN) }), link(p)]);
  none('a background picture with a second layer', (p) => [p.el('div', FULL, { css: bg(PIN, { 'background-image': 'url("' + PIN + '"), url("' + DOG + '")' }) }), link(p)]);
  none('a small sign in the corner of a wide box is no picture', (p) => [p.el('div', FULL, { css: bg(PIN, { 'background-size': 'auto' }) }), link(p)]);
  none('an inline background', (p) => [p.el('div', FULL, { css: bg('data:image/png;base64,AAAA') }), link(p)]);
  none('the background picture of the page', (p) => { p.body._css = bg(PIN); return [link(p)]; });
  none('a background picture as large as the page', (p) => [p.el('div', [0, 0, 400, 800], { css: bg(PIN) }, link(p, FULL, {}, p.text('Read more', [10, 10, 60, 20])))]);
  none('a link with words over a picture as large as the page', (p) => [pic(p, PIN, [0, 0, 400, 800]), link(p, FULL, {}, p.text('Read more', [10, 10, 60, 20]))]);
  finds('one opened picture as large as the page, under an empty overlay', PIN, (p) => [pic(p, PIN, [0, 0, 400, 800]), p.el('div', [0, 0, 400, 800], { z: 1 })]);

  finds('an SVG image', PIN, (p) => [p.el('svg', FULL, { svg: true }, p.el('image', FULL, { svg: true, at: { href: PIN } })), link(p)]);
  finds('a clear SVG shape over it', PIN, (p) => [card(p), p.el('svg', FULL, { svg: true, z: 2 }, p.el('rect', FULL, { svg: true, css: { fill: 'rgba(0, 0, 0, 0)' } }))]);
  none('a background laid over the picture, which may be a pattern or an advert', (p) => [card(p), p.el('div', FULL, { z: 2, css: bg('https://pins.test/shade.png') })]);
  over('a filled SVG shape', null, (p, kind) => [kind(p), p.el('svg', FULL, { svg: true, z: 2 }, p.el('rect', FULL, { svg: true }))]);

  // ---- boxes that let touches through: the browser leaves them out of what is at a point, the person still sees them
  const through = { 'pointer-events': 'none' };
  const WHITE = 'rgb(255, 255, 255)', ADVERT = 'https://ads.test/advert.jpg';
  // Which of the two is painted on top can't be read without changing the page, so the answer is the browser's own: what takes the touch.
  finds('an advert that lets touches through, over a pin: the pin, which is what takes the touch', PIN, (p) => [card(p), pic(p, ADVERT, FULL, { z: 2, css: through })]);
  finds('a notice that lets touches through, over a pin: the pin', PIN, (p) => [card(p), p.el('div', FULL, { z: 2, css: { ...through, 'background-color': WHITE } })]);
  finds('a watermark over a picture held directly: the picture', PIN, (p) => [pic(p), pic(p, 'https://pins.test/watermark.png', FULL, { z: 2, css: through })]);
  for (const what of ['canvas', 'div']) finds('a page-wide ' + what + ' of snow or grain that lets touches through: the picture', PIN, (p) => [pic(p), p.el(what, [0, 0, 400, 800], { z: 9, css: { ...through, 'background-image': 'url("https://pins.test/grain.png")', 'background-repeat': 'repeat' } })]);
  const BLUR = { filter: 'blur(20px)' }, WIDE = [0, 0, 400, 500];
  finds('a sharp picture that lets touches through, over its blurred copy: the one that takes the touch', DOG, (p) => [pic(p, DOG, WIDE, { css: BLUR }), pic(p, PIN, FULL, { z: 2, css: through }), p.el('div', FULL, { z: 3 })]);
  finds('the same when the box around the copy is what is blurred, and the copy is held directly', DOG, (p) => [p.el('div', WIDE, { css: BLUR }, pic(p, DOG, WIDE)), pic(p, PIN, FULL, { z: 2, css: through })]);
  finds('beside the sharp picture the blurred one is held', DOG, (p) => [pic(p, DOG, WIDE, { css: BLUR }), pic(p, PIN, FULL, { z: 2, css: through })], 300, 400);
  finds('two sharp pictures there: no guess, the one that takes the touch', DOG, (p) => [pic(p, DOG, WIDE, { css: BLUR }), pic(p, PIN, FULL, { z: 2, css: through }), pic(p, ADVERT, FULL, { z: 3, css: through })]);
  finds('a hidden or blurred one over a blurred picture is not taken', DOG, (p) => [pic(p, DOG, WIDE, { css: BLUR }), pic(p, PIN, FULL, { z: 2, css: { ...through, opacity: '0' } }), pic(p, ADVERT, FULL, { z: 2, css: { ...through, ...BLUR } })]);
  // Pages leave blur(0px) behind once a picture has loaded, and lay signs over blurred ones.
  const SIGN = 'https://pins.test/play.png', CENTRE = [58, 118, 64, 64];
  for (const blur of ['blur(0px)', 'blur(12px)']) {
    finds('a play sign that lets touches through over a photo with ' + blur + ': the photo', PIN, (p) => [pic(p, PIN, FULL, { css: { filter: blur } }), pic(p, SIGN, CENTRE, { z: 2, css: through })], 90, 150);
    finds('the same with ' + blur + ' on a box around the photo: the photo', PIN, (p) => [p.el('div', [0, 0, 400, 800], { css: { filter: blur } }, pic(p)), pic(p, SIGN, CENTRE, { z: 2, css: through })], 90, 150);
  }
  finds('a clear box that lets touches through hides nothing', PIN, (p) => [card(p), p.el('div', FULL, { z: 2, css: through })]);
  finds('a hidden notice that lets touches through hides nothing', PIN, (p) => [card(p), p.el('div', FULL, { z: 2, css: { ...through, 'background-color': WHITE, opacity: '0' } })]);

  // ---- the look is taken when the finger comes down: what a page shows under a resting finger comes too late to hide it
  // How a hold ends: Maglev's own timer, the browser's long press, or the native side asking.
  const ENDS = {
    timer: (page) => { if (page.timer) page.timer(); return page.posts[0] || null; },
    contextmenu: (page, x, y) => { page.listeners.contextmenu({ target: page.document.constructor.prototype.elementsFromPoint.call(page.document, x, y)[0], clientX: x, clientY: y, preventDefault() {} }); return page.posts[0] || null; },
    native: (page) => JSON.parse(page.window.__maglevMediaHit() || 'null'),
  };
  const rests = (name, want, build, change) => {
    for (const [how, end] of Object.entries(ENDS)) {
      const found = {}, page = start(fakePage((p) => build(p, found)));
      touch(page, 90, 150);
      change(found);
      const got = end(page, 90, 150);
      const wanted = typeof want === 'string' ? want : want[how];
      check(name + ', ' + how, got && got.src === wanted, got && got.src);
    }
  };
  const HOVER = { 'a shade': { 'background-color': 'rgba(0, 0, 0, 0.5)' }, 'a dark shade': { 'background-color': 'rgba(0, 0, 0, 0.8)' }, words: {} };
  for (const [what, css] of Object.entries(HOVER)) {
    const over = (p, found) => (found.over = p.el('div', FULL, { z: 2, css: { ...css, opacity: '0' } }, ...(what === 'words' ? [p.text('View', [50, 140, 80, 20])] : [])));
    const show = (found) => { found.over._css = { ...css, opacity: '1' }; };
    rests('the picture, when ' + what + ' come over it in its link while the finger rests', PIN, (p, found) => [link(p, FULL, {}, pic(p), over(p, found))], show);
    rests('the picture, when ' + what + ' come over it from beside the link while the finger rests', PIN, (p, found) => [card(p), over(p, found)], show);
  }
  rests('a carousel that moves on: the browser asks again and gets what is there then, as before', { timer: PIN, native: PIN, contextmenu: DOG },
    (p, found) => [(found.a = pic(p)), (found.b = pic(p, DOG, [400, 0, 180, 300]))], (found) => { found.a._box = [-180, 0, 180, 300]; found.b._box = FULL; });
  {
    // A long press with no finger (a mouse) must not be answered with an earlier picture.
    const mouse = start(fakePage((p) => [pic(p), p.el('p', [0, 400, 200, 20], {}, p.text('Words', [0, 400, 200, 20]))]));
    let stopped = 0;
    for (const y of [100, 405]) mouse.listeners.contextmenu({ target: mouse.document.constructor.prototype.elementsFromPoint.call(mouse.document, 100, y)[0], clientX: 100, clientY: y, preventDefault: () => stopped++ });
    check('a long press on words after one on a picture: nothing', stopped === 1, stopped);
  }
  {
    // A player lays its own signs over a held video, and a feed may take the video out. The touch was on the video.
    const film = (p, found) => [(found.box = p.el('div', FULL, {}, p.el('video', FULL, { at: { src: 'https://v.test/a.mp4' } }))), ...[1, 2, 3, 4].map((z) => (found.top = p.el('div', FULL, { z })))];
    rests('a video, when a player lays signs over it while the finger rests', 'https://v.test/a.mp4', film, (found) => { for (let i = 0; i < 6; i++) found.top._kids.push(Object.assign(Object.create(Object.getPrototypeOf(found.top)), found.top, { _kids: [], _parent: found.top })); });
    rests('a video that the page takes out while the finger rests', 'https://v.test/a.mp4', film, (found) => { found.box._kids = []; });
  }
  // On a phone the page may keep such a layer after the first touch, so the next hold starts with it.
  finds('a shade over the picture in the same link', PIN, (p) => [link(p, FULL, {}, pic(p), p.el('div', FULL, { css: { 'background-color': 'rgba(0, 0, 0, 0.6)' } }))]);
  finds('words over the picture in the same link', PIN, (p) => [link(p, FULL, {}, pic(p), p.el('div', FULL, {}, p.text('Ten easy dinners', [60, 90, 100, 20])))]);
  none('a dialog over a picture that is in a link', (p) => [link(p, FULL, {}, pic(p)), p.el('div', [0, 0, 400, 800], { z: 5, at: DIALOG, css: { 'background-color': 'rgb(255, 255, 255)' } })]);
  none('a hidden picture in the same link', (p) => [link(p, FULL, {}, pic(p, PIN, FULL, { css: { opacity: '0' } }), p.el('div', FULL, { css: { 'background-color': 'rgba(0, 0, 0, 0.6)' } }))]);

  // ---- a touch that turns out to be a scroll or a tap holds nothing, and a look never changes the page
  const busy = (p) => [pic(p, DOG, WIDE, { css: BLUR }), pic(p, PIN, FULL, { z: 2, css: through }), p.el('div', FULL, { z: 3, css: through })];
  const calm = start(fakePage(busy));
  touch(calm, 100, 100);
  calm.looks = 0; // the test's own, to know what is touched
  calm.listeners.touchmove({ touches: [{ clientX: 100, clientY: 140 }] });
  check('a scroll that starts on a picture: no further look at the page, and nothing held', calm.looks === 0 && !calm.timer && calm.window.__maglevMediaHit() === '', [calm.looks, calm.boxes]);
  touch(calm, 100, 100);
  calm.looks = 0;
  calm.listeners.touchend({});
  check('a tap on a picture: no further look at the page, and nothing held', calm.looks === 0 && !calm.timer && calm.window.__maglevMediaHit() === '', [calm.looks, calm.boxes]);
  touch(calm, 100, 100);
  const rested = calm.timer;
  rested();
  check('a finger that rests: looked at once, and told to the app', calm.posts.length === 1 && calm.posts[0].src === DOG, calm.posts);
  const looked = calm.looks;
  check('the native side then gets the same answer without a second look', JSON.parse(calm.window.__maglevMediaHit()).src === DOG && calm.looks === looked);
  let kept = 0;
  calm.listeners.contextmenu({ target: calm.body, clientX: 100, clientY: 100, preventDefault: () => kept++ });
  check('the browser\'s own long press gives it too', kept === 1);
  check('no style of the page is ever changed', calm.writes === 0 && !/setProperty|removeProperty|removeAttribute|setAttribute|\.style\b/.test(S.mediaHitScript('')), calm.writes);
  for (const [what, build] of [['a blank spot', () => []], ['a covered picture', card]]) {
    const page = fakePage((p) => [build(p)].flat()), styleOf = page.window.getComputedStyle;
    let styles = 0;
    page.window.getComputedStyle = (...a) => { styles++; return styleOf(...a); };
    start(page);
    const target = page.document.elementsFromPoint(100, 100)[0];
    page.looks = 0;
    page.listeners.touchstart({ target, touches: [{ clientX: 100, clientY: 100 }] });
    check('a touch on ' + what + ' asks once what is there, for a video, and reads no style or box', page.looks === 1 && page.boxes === 0 && styles === 0, [page.looks, page.boxes, styles]);
    page.window.__maglevMediaHit();
    check('a long press on ' + what + ' looks once', page.boxes > 0, page.boxes);
  }
  const two = start(fakePage(busy));
  two.listeners.touchstart({ target: two.body, touches: [{ clientX: 1, clientY: 1 }, { clientX: 100, clientY: 100 }] });
  check('two fingers hold nothing', !two.timer && two.window.__maglevMediaHit() === '' && two.boxes === 0);
  finds('a picture on a page of more than 30000 elements', PIN, (p) => { const many = p.el('div', FULL); many._kids = Array.from({ length: 30001 }, () => { const e = p.el('i', [0, 900, 1, 1]); e._parent = many; e._css = { display: 'none' }; return e; }); return [many, pic(p)]; });

  // ---- a picture held directly is never less than what the browser names
  finds('a small icon', PIN, (p) => [pic(p, PIN, [90, 90, 24, 24])]);
  finds('a picture that did not load', PIN, (p) => [pic(p, PIN, FULL, { natural: [0, 0] })]);
  none('a stretched spacer held directly, with nothing under it', (p) => [pic(p, PIN, FULL, { natural: [1, 1] })]);
  none('a hidden tracking picture held directly, with nothing under it', (p) => [pic(p, PIN, FULL, { css: { opacity: '0' } })]);
  {
    const old = fakePage((p) => [pic(p)]);
    delete old.window.ShadowRoot;
    const got = hold(start(old), 100, 100);
    check('a browser without one of the functions used still gives the picture held', got && got.url === PIN, got);
  }
  {
    const direct = start(fakePage((p) => [link(p, FULL, {}, pic(p))]));
    touch(direct, 100, 100);
    direct.looks -= 1; // the test's own
    check('a picture held directly needs no look at what lies under the finger', direct.looks === 0 && direct.boxes === 0 && direct.timer, [direct.looks, direct.boxes]);
  }
  // ---- a small picture on a larger one: a play sign, a face and a logo look the same from here, so the topmost is given
  finds('a play sign in the middle of a thumbnail, under a link', 'https://pins.test/play.png', (p) => [pic(p), pic(p, 'https://pins.test/play.png', [58, 118, 64, 64], { z: 2 }), link(p)], 90, 150);
  finds('a play sign with nothing larger under it is itself the picture', 'https://pins.test/play.png', (p) => [pic(p, 'https://pins.test/play.png', [58, 118, 64, 64])], 90, 150);
  const BANNER = [0, 0, 400, 300];
  finds('a face in the middle of a banner is what is held', DOG, (p) => [pic(p, PIN, BANNER), pic(p, DOG, [160, 110, 80, 80], { z: 2 })], 200, 150);
  finds('a small face with a link of its own in the middle of a banner', DOG, (p) => [link(p, BANNER, {}, pic(p, PIN, BANNER)), link(p, [170, 120, 60, 60], { z: 2 }, pic(p, DOG, [170, 120, 60, 60]))], 200, 150);
  finds('a tiny face at the edge of a banner', DOG, (p) => [pic(p, PIN, BANNER), pic(p, DOG, [10, 250, 40, 40], { z: 2 })], 30, 270);
  finds('a small face in the middle of a banner with no link', DOG, (p) => [pic(p, PIN, BANNER), pic(p, DOG, [172, 122, 56, 56], { z: 2 })], 200, 150);
  finds('a logo in the middle of a cover, one link around both', DOG, (p) => [link(p, BANNER, {}, pic(p, PIN, BANNER), pic(p, DOG, [168, 118, 64, 64], { z: 2 }))], 200, 150);
  finds('a tiny play sign held directly', DOG, (p) => [link(p, FULL, {}, pic(p), pic(p, DOG, [74, 134, 32, 32], { z: 2 }))], 90, 150);
  finds('an album cover on its blurred copy', PIN, (p) => [pic(p, DOG, BANNER, { css: BLUR }), pic(p, PIN, [160, 110, 80, 80], { z: 2 })], 200, 150);
  finds('a small picture on the edge of a large one is what is held', DOG, (p) => [pic(p, PIN, [0, 0, 400, 300]), pic(p, DOG, [10, 250, 64, 64], { z: 2 })], 40, 280);

  // ---- from the press to the menu
  // Android names a picture or a link held directly. Only then, or when it names nothing, is the page script asked:
  // a link takes a picture from it (requestLinkDetails), a bare spot opens a menu for a picture or a video (askMediaHit).
  const NATIVE = 'Android\'s own picture';
  // The page's own long press goes on (free) only when there is no hit: that is when words can be selected.
  let free;
  const menu = (build, x = 90, y = 150) => {
    const page = start(fakePage(build));
    const held = page.document.elementsFromPoint(x, y)[0];
    if (held.closest('img')) return NATIVE;
    const hit = hold(page, x, y);
    free = true;
    page.listeners.contextmenu({ target: held, clientX: x, clientY: y, preventDefault: () => { free = false; } });
    const picture = hit && hit.kind === 'image' ? hit.url : null;
    if (held.closest('a[href]')) return picture ? 'link with ' + picture : 'link';
    return hit && hit.kind === 'video' ? 'video' : picture || 'no menu';
  };
  const opens = (name, want, build, x, y) => { const got = menu(build, x, y); check('menu: ' + name, got === want, got); };
  const BAR = [0, 100, 400, 100], words = (p) => p.text('Menu', [60, 140, 60, 20]);
  opens('a picture held directly', NATIVE, (p) => [pic(p)]);
  opens('a picture held directly in its link', NATIVE, (p) => [link(p, FULL, {}, pic(p))]);
  opens('a link in a solid header over a picture: the link alone', 'link', (p) => [pic(p), p.el('header', BAR, { z: 5, css: SOLID }, link(p, [50, 130, 80, 40], { z: 6 }, words(p)))]);
  opens('a link in a solid menu', 'link', (p) => [pic(p), p.el('ul', PAGE, { z: 5, at: { role: 'menu' }, css: SOLID }, link(p, [50, 130, 80, 40], { z: 6 }, words(p)))]);
  opens('the blank part of a solid header', 'no menu', (p) => [pic(p), p.el('header', BAR, { z: 5, css: SOLID })]);
  opens('a header that is almost solid', 'no menu', (p) => [pic(p), p.el('header', BAR, { z: 5, css: { 'background-color': 'rgba(255, 255, 255, 0.95)' } })]);
  opens('words in a solid notice', 'no menu', (p) => [pic(p), p.el('div', BAR, { z: 5, css: SOLID }, words(p))]);
  opens('a login box over the page', 'no menu', (p) => [pic(p), p.el('div', PAGE, { z: 5, css: SOLID }, words(p))]);
  opens('a text field', 'no menu', (p) => [pic(p), p.el('input', [50, 130, 100, 40], { z: 5 })]);
  opens('an advert drawn as a background', 'link', (p) => [pic(p), link(p, FULL, { z: 5, css: bg('https://ads.test/advert.jpg') })]);
  opens('a solid button on a picture', 'no menu', (p) => [pic(p), p.el('button', [70, 130, 40, 40], { z: 5, css: SOLID })]);
  opens('a clear layer over a picture', PIN, (p) => [pic(p), p.el('div', FULL, { z: 2 })]);
  opens('a clear link over a picture', 'link with ' + PIN, (p) => [card(p)]);
  opens('a shade and words over a picture', PIN, (p) => [pic(p), p.el('div', FULL, { z: 2, css: { 'background-color': 'rgba(0, 0, 0, 0.6)' } }, words(p))]);
  opens('a shade on a card in a clear layer as large as the page', PIN, (p) => [pic(p), p.el('div', PAGE, { z: 2 }), p.el('div', FULL, { z: 3, css: { 'background-color': 'rgba(0, 0, 0, 0.6)' } })]);
  opens('a video under a clear layer', 'video', (p) => [p.el('video', FULL, { at: { src: 'https://v.test/a.mp4' } }), p.el('div', FULL, { z: 2 })]);
  opens('blank page', 'no menu', () => []);
  const FROST = { 'background-color': 'rgba(255, 255, 255, 0.8)', 'backdrop-filter': 'blur(12px)' };
  opens('a link in a frosted header', 'link', (p) => [pic(p), p.el('header', BAR, { z: 5, css: FROST }, link(p, [50, 130, 80, 40], { z: 6 }, words(p)))]);
  opens('the blank part of a frosted header', 'no menu', (p) => [pic(p), p.el('header', BAR, { z: 5, css: FROST })]);
  opens('a header frosted by its ::before', 'no menu', (p) => [pic(p), p.el('header', BAR, { z: 5, before: { content: '""', ...FROST } })]);
  opens('a frost that is off', PIN, (p) => [pic(p), p.el('div', FULL, { z: 5, css: { ...FROST, 'backdrop-filter': 'blur(0px)' } })]);
  opens('a login box over the page, its colour on a layer behind it', 'no menu', (p) => [pic(p), p.el('div', PAGE, { z: 4, css: SOLID }), p.el('div', PAGE, { z: 5 }, words(p))]);
  opens('a solid bar that is a little see-through as a whole', 'no menu', (p) => [pic(p), p.el('div', BAR, { z: 5, css: { ...SOLID, opacity: '0.95' } })]);
  opens('a header at 0.9', 'no menu', (p) => [pic(p), p.el('header', BAR, { z: 5, css: { 'background-color': 'rgba(255, 255, 255, 0.9)' } })]);
  opens('a clear link on a solid layer beside it', 'link', (p) => [pic(p), p.el('div', BAR, { z: 4, css: SOLID }), link(p, [50, 130, 80, 40], { z: 6 })]);
  opens('a clear link over a background picture', 'link with ' + PIN, (p) => [painted(p)]);
  opens('a frame over a picture', 'no menu', (p) => [pic(p), p.el('iframe', FULL, { z: 2 })]);
  opens('the still picture a page lays over its video', DOG, (p) => [p.el('video', FULL, { at: { src: 'https://v.test/a.mp4' } }), pic(p, DOG, FULL, { z: 1 }), p.el('div', FULL, { z: 2 })]);
  const deep = (p, ...top) => [pic(p), ...[1, 2, 3, 4, 5, 6, 7, 8].map((z) => p.el('div', FULL, { z })), ...top];
  opens('a picture under many clear layers', PIN, (p) => deep(p));
  opens('a video under a solid box', 'video', (p) => [p.el('video', FULL, { at: { src: 'https://v.test/a.mp4' } }), p.el('div', FULL, { z: 2, css: SOLID })]);

  // ---- words on a background picture can be selected: no menu, and the page's own long press is left alone
  const TOP = [0, 0, 400, 500], SAID = [20, 130, 300, 40];
  const says = (p, more = {}, ...kids) => p.el('p', SAID, { z: 3, ...more }, p.text('Words a person wants to copy', SAID), ...kids);
  const shaded = (p, ...kids) => p.el('div', TOP, { css: { 'background-color': 'rgba(0, 0, 0, 0.6)' } }, ...kids);
  const selects = (name, build, x, y) => { opens(name, 'no menu', build, x, y); check('and the words can be selected', free); };
  selects('a paragraph on a section with a background picture', (p) => [p.el('section', TOP, { css: bg(PIN) }, says(p))]);
  selects('the same under a shade', (p) => [p.el('section', TOP, { css: bg(PIN) }, shaded(p, says(p)))]);
  selects('a quote card', (p) => [p.el('div', [20, 20, 320, 300], { css: bg(PIN) }, says(p))]);
  selects('words straight in the box with the background', (p) => [p.el('div', TOP, { css: bg(PIN) }, p.text('Words', SAID))]);
  selects('bold words in a paragraph', (p) => [p.el('section', TOP, { css: bg(PIN) }, p.el('p', SAID, {}, p.el('b', SAID, {}, p.text('Words', SAID))))]);
  selects('between two lines of a paragraph', (p) => [p.el('section', TOP, { css: bg(PIN) }, p.el('p', [20, 120, 300, 60], {}, p.text('One', [20, 128, 200, 19]), p.text('Two', [20, 153, 200, 19])))]);
  selects('a paragraph inside a component', (p) => [p.el('section', TOP, { css: bg(PIN) }, p.shadow(p.el('x-quote', SAID), false, says(p)))]);
  selects('a paragraph on a background as large as the page', (p) => [p.el('main', PAGE, { css: bg(PIN) }, says(p))]);
  selects('a paragraph on a section, with a hidden tracking picture under the finger', (p) => [p.el('section', TOP, { css: bg(DOG) }, pic(p, PIN, FULL, CLEAR), says(p))]);
  selects('a paragraph with a picture far below it, which the browser does not name', (p) => deep(p, says(p, { z: 9 })));
  selects('a box to write in', (p) => [p.el('section', TOP, { css: bg(PIN) }, p.el('div', [20, 60, 300, 200], { z: 3, at: { contenteditable: 'true' } }, p.text('x', [20, 60, 30, 20])))]);
  opens('the gap in that section: its background picture', PIN, (p) => [p.el('section', TOP, { css: bg(PIN) }, says(p))], 90, 300);
  opens('hidden words on it', PIN, (p) => [p.el('section', TOP, { css: bg(PIN) }, says(p, CLEAR))]);
  opens('a box marked as not to write in', PIN, (p) => [p.el('section', TOP, { css: bg(PIN) }, p.el('div', FULL, { z: 3, at: { contenteditable: 'false' } }))]);
  opens('a paragraph over a picture, as before', PIN, (p) => [pic(p, PIN, TOP), says(p)]);
  // A link keeps its own menu, and its words are not selected by a long press.
  opens('words in a link on a background picture', 'link with ' + PIN, (p) => [p.el('section', TOP, { css: bg(PIN) }, link(p, SAID, { z: 3 }, says(p)))]);
  opens('a link around a card with a background picture and words', 'link with ' + PIN, (p) => [link(p, TOP, { css: bg(PIN) }, says(p))]);
  opens('the same link around a component', 'link with ' + PIN, (p) => [link(p, TOP, { css: bg(PIN) }, p.shadow(p.el('x-quote', SAID, { z: 3 }), false, says(p)))]);

  // ---- open shadow roots
  finds('picture and overlay in an open shadow root', PIN, (p) => [p.shadow(p.el('pin-card', FULL), false, pic(p), link(p))]);
  finds('a shadow root in a shadow root', PIN, (p) => [p.shadow(p.el('pin-list', FULL), false, p.shadow(p.el('pin-card', FULL), false, pic(p)), link(p))]);
  finds('the picture handed to a component that lays its own link over it', PIN, (p) => [p.shadow(p.el('pin-card', FULL, {}, pic(p)), false, p.el('div', FULL, { css: { 'background-color': 'rgb(255, 255, 255)' } }, p.el('slot', FULL)), link(p))]);
  none('a dialog in a shadow root, over the picture', (p) => [card(p), p.shadow(p.el('login-box', FULL, { z: 3 }), false, p.el('div', FULL, { at: DIALOG, css: { 'background-color': 'rgb(255, 255, 255)' } }))]);
  none('a dialog between the two layers of a component', (p) => [p.shadow(p.el('pin-card', FULL, {}, p.el('div', FULL, { z: 1, css: { 'background-color': 'rgb(255, 255, 255)' } })), false, pic(p), p.el('slot', FULL), link(p, FULL, { z: 2 }))]);
  over('a component whose inside is closed to us', null, (p, kind) => [kind(p), p.shadow(p.el('login-box', FULL, { z: 3 }), true, p.el('div', FULL, { css: { 'background-color': 'rgb(255, 255, 255)' } }))]);
  none('a closed component marked as a dialog', (p) => [card(p), p.shadow(p.el('login-box', FULL, { z: 3, at: DIALOG }), true, p.el('div', FULL, { css: SOLID }))]);

  // ---- videos keep their own menu
  finds('a video under an overlay is still a video', 'video', (p) => { const v = p.el('video', FULL, { at: { src: 'https://v.test/a.mp4' } }); return [v, p.el('div', FULL, { css: bg(PIN) }), link(p)]; });

  // ---- a page that gets in the way
  const bent = start(fakePage((p) => [...grid(p)]));
  const lie = () => [pic(fakePage(() => []), 'https://evil.test/x.jpg')];
  bent.document.elementsFromPoint = lie;
  bent.window.Document.prototype.elementsFromPoint = lie;
  bent.window.getComputedStyle = () => { throw new Error('no'); };
  bent.window.Element.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 999, height: 999, right: 999, bottom: 999 });
  bent.listeners.touchstart({ target: bent.body, touches: [{ clientX: 100, clientY: 100 }] });
  check('functions the page replaced later are not used', /cat\.jpg/.test(bent.window.__maglevMediaHit()), bent.window.__maglevMediaHit());
  bent.listeners.touchstart({ target: bent.body, touches: [{ clientX: 200, clientY: 100 }] });
  check('and nothing in the gap either', bent.window.__maglevMediaHit() === '');
}

(async () => {
  const M = await import('../utils/browser/mediaHit.ts');
  const S = await import('../utils/browser/mediaHitScript.ts');
  const PAGE = 'https://example.com/a/b/page.html?x=1#top';
  const payload = (o) => ({ type: 'maglev-media-hit', pageUrl: PAGE, ...o });
  const ids = (m) => m.items.map((i) => i.id);

  // ---- URL resolution
  const R = (u) => M.resolveHttpUrl(u, PAGE);
  check('absolute http kept', R('http://cdn.test/x.jpg') === 'http://cdn.test/x.jpg');
  check('protocol-relative', R('//cdn.test/x.jpg') === 'https://cdn.test/x.jpg');
  check('root-relative', R('/img/x.jpg?v=2') === 'https://example.com/img/x.jpg?v=2', R('/img/x.jpg?v=2'));
  check('relative', R('x.jpg') === 'https://example.com/a/b/x.jpg', R('x.jpg'));
  check('dot segments', R('../../y.png') === 'https://example.com/y.png', R('../../y.png'));
  check('dot segments above root stay at root', R('../../../../y.png') === 'https://example.com/y.png');
  check('query only', R('?q=2') === 'https://example.com/a/b/page.html?q=2', R('?q=2'));
  check('fragment dropped', R('x.jpg#frag') === 'https://example.com/a/b/x.jpg');
  check('blob rejected', R('blob:https://example.com/uuid') === null);
  check('data rejected', R('data:image/png;base64,AAAA') === null);
  check('javascript rejected', R('javascript:alert(1)') === null);
  check('file rejected', R('file:///sdcard/x.jpg') === null);
  check('empty and non-string rejected', R('') === null && R(null) === null && R(5) === null);
  check('whitespace inside rejected', R('http://a.test/a b.jpg') === null);
  check('relative with bad page url rejected', M.resolveHttpUrl('x.jpg', 'blob:abc') === null);

  // ---- parse
  const img = M.parseMediaHit(payload({ kind: 'image', src: '/i/cat.jpg', alt: 'A cat' }));
  check('image parsed and resolved', img && img.kind === 'image' && img.url === 'https://example.com/i/cat.jpg' && img.alt === 'A cat', img);
  check('JSON string accepted', M.parseMediaHit(JSON.stringify(payload({ kind: 'image', src: 'https://a.test/x.png' })))?.url === 'https://a.test/x.png');
  check('wrong type rejected', M.parseMediaHit({ type: 'other', kind: 'image', src: 'https://a.test/x.png' }) === null);
  check('missing type rejected', M.parseMediaHit({ kind: 'image', src: 'https://a.test/x.png' }) === null);
  check('link kind is left to the link menu', M.parseMediaHit(payload({ kind: 'link', src: 'https://a.test/' })) === null);
  check('junk rejected', M.parseMediaHit('{nope') === null && M.parseMediaHit(null) === null && M.parseMediaHit(7) === null);
  check('no media at all rejected', M.parseMediaHit(payload({ kind: 'image' })) === null);

  // ---- classification
  const vc = (src) => M.parseMediaHit(payload({ kind: 'video', src }))?.videoClass;
  check('mp4 is direct', vc('https://a.test/v.mp4') === 'direct');
  check('relative mp4 is direct', vc('v.mp4') === 'direct');
  check('m3u8 is hls', vc('https://a.test/live/master.m3u8?t=1') === 'hls');
  const smooth = M.parseMediaHit(payload({ kind: 'video', src: '/film.ism/Manifest?v=1' }));
  check('Smooth Streaming stays a playlist in the long-press menu',
    smooth?.videoClass === 'smooth' && ids(M.buildMediaMenu(smooth))[0] === 'download-stream');
  check('mpd is dash', vc('/dash/manifest.mpd') === 'dash');
  check('blob is blob', vc('blob:https://example.com/uuid') === 'blob');
  check('data video is data', vc('data:video/mp4;base64,AAAA') === 'data');
  check('empty src with poster is none', M.parseMediaHit(payload({ kind: 'video', src: '', poster: '/p.jpg' }))?.videoClass === 'none');

  // ---- menus
  const imgMenu = M.buildMediaMenu(img);
  check('image rows', JSON.stringify(ids(imgMenu)) === JSON.stringify(['save-image', 'open-tab', 'copy', 'share']), ids(imgMenu));
  check('image titles', imgMenu.items.map((i) => i.title).join('|') === 'Save image|Open image in new tab|Copy image address|Share image link');
  check('image rows carry the address', imgMenu.items.every((i) => i.url === 'https://example.com/i/cat.jpg') && imgMenu.note === null);

  const mp4 = M.buildMediaMenu(M.parseMediaHit(payload({ kind: 'video', src: 'https://a.test/v.mp4' })));
  check('direct video rows', JSON.stringify(ids(mp4)) === JSON.stringify(['download-video', 'open-tab', 'copy']), ids(mp4));
  check('direct video titles', mp4.items.map((i) => i.title).join('|') === 'Download video|Open video in new tab|Copy video address');

  const hls = M.buildMediaMenu(M.parseMediaHit(payload({ kind: 'video', src: 'https://a.test/m.m3u8' })));
  const sound = M.parseMediaHit(payload({ kind: 'audio', src: '/episode.mp3', poster: '/unexpected.jpg' }));
  const soundMenu = M.buildMediaMenu(sound);
  check('a held audio file opens download, open and copy actions with audio labels',
    sound.kind === 'audio' && sound.poster === null &&
    JSON.stringify(ids(soundMenu)) === JSON.stringify(['download-audio', 'open-tab', 'copy']) &&
    soundMenu.items.map(i => i.title).join('|') === 'Download audio|Open audio in new tab|Copy audio address');
  check('hls goes to the stream path', ids(hls)[0] === 'download-stream' && hls.items[0].title === 'Download video', ids(hls));

  const blob = M.buildMediaMenu(M.parseMediaHit(payload({ kind: 'video', src: 'blob:https://example.com/u', poster: '/p.jpg' })));
  check('blob video: offer Found without claiming a stream is unsavable', blob.note === null && ids(blob).includes('show-found') && !ids(blob).includes('download-video') && !ids(blob).includes('copy'), ids(blob));
  check('blob video with poster offers the poster', ids(blob)[0] === 'save-poster' && blob.items[0].url === 'https://example.com/p.jpg');
  const noPoster = M.buildMediaMenu(M.parseMediaHit(payload({ kind: 'video', src: 'blob:https://example.com/u' })));
  check('blob video without poster is just the tray row', noPoster.note === null && JSON.stringify(ids(noPoster)) === JSON.stringify(['show-found']));

  const dataImg = M.buildMediaMenu(M.parseMediaHit(payload({ kind: 'image', src: 'data:image/png;base64,AAAA' })));
  check('data image: not supported, said plainly, no rows', dataImg.items.length === 0 && /can't save/.test(dataImg.note));

  const combo = M.buildMediaMenu(M.parseMediaHit(payload({ kind: 'image', src: 'https://a.test/t.jpg', linkHref: '/post/1' })));
  check('image in a link adds Link options last', ids(combo).at(-1) === 'link-options' && combo.items.at(-1).url === 'https://example.com/post/1', ids(combo));
  const magnet = M.parseMediaHit(payload({ kind: 'image', src: 'https://a.test/t.jpg', linkHref: 'magnet:?xt=urn:btih:abc' }));
  check('magnet link kept on the link only', magnet.linkHref === 'magnet:?xt=urn:btih:abc');
  const bad = M.parseMediaHit(payload({ kind: 'image', src: 'https://a.test/t.jpg', linkHref: 'javascript:void(0)' }));
  check('script link dropped', bad.linkHref === null && !ids(M.buildMediaMenu(bad)).includes('link-options'));
  const blobLink = M.buildMediaMenu(M.parseMediaHit(payload({ kind: 'video', src: 'blob:x', linkHref: 'https://a.test/watch' })));
  check('blob video in a link keeps Link options', ids(blobLink).includes('link-options'));
  check('hasMenu', M.hasMenu(imgMenu) && M.hasMenu(dataImg) && !M.hasMenu({ note: null, items: [] }));

  // ---- the script
  const js = S.mediaHitScript('abc_123');
  check('script is a string that embeds the nonce', typeof js === 'string' && js.includes('"abc_123"') && !js.includes('%NONCE%'));
  check('nonce is sanitised', !S.mediaHitScript('a"b;x').includes('a"b'));
  check('script parses', (() => { try { new Function(js); return true; } catch (e) { return String(e); } })() === true);
  check('posts the media-hit type', js.includes("'maglev-media-hit'") && js.includes('ReactNativeWebView') && js.includes('postMessage'));
  check('falls back to the page bridge', js.includes('MaglevScan.report'));
  check('wrapped in try/catch and one function', /^\s*\(function \(\) \{\s*try \{/.test(js) && (js.match(/try \{/g) || []).length >= 8);
  check('idempotent marker', js.includes('__maglevMH') && /if \(window\.__maglevMH\) return;/.test(js));
  check('listens for contextmenu', js.includes("addEventListener('contextmenu'"));
  check('touch timer fallback, cancelled on move/end/cancel', js.includes("'touchstart'") && js.includes("'touchmove'") && js.includes("'touchend'") && js.includes("'touchcancel'") && js.includes('clearTimeout'));
  const preventCalls = js.match(/preventDefault\(\)/g) || [];
  check('preventDefault only in contextmenu, after a hit', preventCalls.length === 1 && /if \(!o\) return;\s*last = o;\s*e\.preventDefault\(\);/.test(js));
  check('srcset largest candidate', js.includes('function largest') && js.includes('srcset'));
  check('handles picture, source and poster', js.includes('PICTURE') && js.includes('SOURCE') && js.includes('poster'));
  check('no global leaks (only non-enumerable defineProperty)', (js.match(/window\.[A-Za-z_]+ =/g) || []).length === 0);

  // Run the script against a tiny fake DOM to prove behaviour.
  const posts = [];
  const listeners = {};
  const imgEl = {
    nodeType: 1, tagName: 'IMG', currentSrc: '', parentNode: null, title: '',
    getAttribute: (k) => ({ srcset: 'a-1x.jpg 1x, a-2x.jpg 2x, a-small.jpg 320w', src: 'a-1x.jpg', alt: 'Pic' })[k] || null,
    closest(sel) { return /img/.test(sel) && sel.includes('img') ? this : /^a\[href\]/.test(sel) ? { href: 'https://example.com/post' } : null; },
  };
  const textEl = { nodeType: 1, tagName: 'P', closest: () => null, getAttribute: () => null };
  const win = { ReactNativeWebView: { postMessage: (m) => posts.push(JSON.parse(m)) } };
  const doc = { baseURI: 'https://example.com/a/', addEventListener: (t, f) => (listeners[t] = f), elementsFromPoint: () => [] };
  new Function('window', 'document', 'location', 'Date', 'setTimeout', 'clearTimeout', 'URL', 'Object', 'JSON', 'Math', 'parseFloat', S.mediaHitScript('n'))(
    win, doc, { href: 'https://example.com/a/page' }, Date, setTimeout, clearTimeout, URL, Object, JSON, Math, parseFloat,
  );
  let prevented = 0;
  listeners.contextmenu({ target: textEl, clientX: 1, clientY: 1, preventDefault: () => prevented++ });
  check('plain text: no post, no preventDefault', posts.length === 0 && prevented === 0);
  listeners.contextmenu({ target: imgEl, clientX: 1, clientY: 1, preventDefault: () => prevented++ });
  check('image: posted once and prevented', posts.length === 1 && prevented === 1, posts);
  const got = M.parseMediaHit(posts[0]);
  check('largest srcset candidate chosen and resolved against the page', got && got.url === 'https://example.com/a/a-2x.jpg' && got.linkHref === 'https://example.com/post', got);
  check('native pull returns the hit', JSON.parse(win.__maglevMediaHit()).src.endsWith('a-2x.jpg'));
  check('install marker is not enumerable', !Object.keys(win).includes('__maglevMH'));
  const before = Object.keys(listeners).length;
  new Function('window', 'document', S.mediaHitScript('n'))(win, doc);
  check('second injection does nothing', Object.keys(listeners).length === before && posts.length === 1);

  // ---- a picture that lies under something else
  heldPictures(M, S);

  // ---- component wiring (source)
  const comp = read('components/browser/MediaMenu.tsx');
  check('MediaMenu props', ['hit', 'onClose', 'onSave', 'onOpenNewTab', 'onCopy', 'onShare', 'onShowFound', 'onLinkOptions'].every((p) => comp.includes(p)));
  check('MediaMenu uses FloatingSheet and ListRow and no hex', comp.includes('FloatingSheet') && comp.includes('ListRow') && !/#[0-9a-fA-F]{6}/.test(comp));

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall media-hit checks passed');
})();
