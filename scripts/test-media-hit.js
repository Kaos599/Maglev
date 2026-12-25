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
  class Element extends Node {
    get tagName() { return this._tag; }
    get namespaceURI() { return this._svg ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml'; }
    get shadowRoot() { return this._root && !this._closed ? this._root : null; }
    get assignedSlot() { const r = this._parent && this._parent._root; return r && !this._parent._closed ? find(r, (n) => n._tag === 'SLOT') : null; }
    get title() { return ''; }
    get style() {
      const n = this;
      return {
        getPropertyValue: (k) => (n._inline || {})[k] || '', getPropertyPriority: () => '',
        setProperty: (k, v) => { n._inline = { ...n._inline, [k]: v }; },
        removeProperty: (k) => { delete (n._inline || {})[k]; },
      };
    }
    removeAttribute(k) { if (k === 'style') delete this._inline; else delete this._at[k]; }
    get href() { return this._at.href || ''; }
    getAttribute(k) { return this._at[k] === undefined ? null : this._at[k]; }
    getBoundingClientRect() { const [l, t, w, h] = this._box; return { left: l, top: t, width: w, height: h, right: l + w, bottom: t + h }; }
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
    querySelectorAll() { return inside(this); }
  }
  class Document extends Node {
    querySelectorAll() { return inside(this); }
    get baseURI() { return 'https://pins.test/'; }
    elementsFromPoint(x, y) { return stackFor(this, x, y); }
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
    content: 'normal', width: 'auto', height: 'auto',
  };
  const listeners = {};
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
      if (n._type === 1 && n._tag !== 'SLOT' && n._css.display !== 'none' && touchOf(n) !== 'none' && (has(n, x, y) || (n._reach && has({ _box: n._reach }, x, y)))) all.push([at, all.length, n]);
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
  const page = { el, text, shadow, listeners, width, height };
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
    new Function('window', 'document', 'location', 'setTimeout', 'clearTimeout', S.mediaHitScript(''))(page.window, page.document, { href: 'https://pins.test/' }, () => 1, () => {});
    return page;
  };
  const hold = (page, x, y) => {
    page.listeners.touchstart({ target: page.document.constructor.prototype.elementsFromPoint.call(page.document, x, y)[0], touches: [{ clientX: x, clientY: y }] });
    const raw = page.window.__maglevMediaHit();
    return raw ? M.parseMediaHit(raw) : null;
  };
  const at = (build, x = 100, y = 100, size) => { const h = hold(start(fakePage(build, size)), x, y); return h && h.kind === 'image' ? h.url : h && h.kind; };
  const none = (name, build, x, y, size) => { const got = at(build, x, y, size); check(name, got === null, got); };
  const finds = (name, want, build, x, y, size) => { const got = at(build, x, y, size); check(name, got === want, got); };

  const PIN = 'https://i.pins.test/736x/cat.jpg', DOG = 'https://i.pins.test/736x/dog.jpg';
  const FULL = [0, 0, 180, 300];
  const pic = (p, src = PIN, box = FULL, more = {}) => p.el('img', box, { at: { src }, ...more });
  const link = (p, box = FULL, more = {}, ...kids) => p.el('a', box, { at: { href: 'https://pins.test/pin/1' }, z: 1, ...more }, ...kids);
  // The picture sits in one child of the card, the empty link in the next one.
  const card = (p, over = {}, ...kids) => p.el('div', FULL, {}, p.el('div', FULL, {}, p.el('div', FULL, {}, pic(p))), link(p, FULL, over, ...kids));
  const bg = (url, more = {}) => ({ 'background-image': 'url("' + url + '")', 'background-size': 'cover', ...more });

  finds('overlay link above a picture in the next element: the picture', PIN, (p) => [card(p)]);
  finds('a slight tint does not hide it', PIN, (p) => [card(p, { css: { 'background-color': 'rgba(0, 0, 0, 0.03)' } }, p.el('div', FULL, { css: { 'background-image': 'linear-gradient(rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.6))' } }))]);
  finds('an overlay of many empty boxes', PIN, (p) => { let o = p.el('div', FULL); for (let i = 0; i < 14; i++) o = p.el('div', FULL, {}, o); return [card(p, {}, o)]; });
  finds('a link that reaches over the card with an empty ::after', PIN, (p) => [p.el('div', FULL, {}, pic(p)), link(p, [0, 310, 180, 20], { reach: FULL, css: { 'background-color': 'rgb(255, 255, 255)' }, after: { content: '""' } }, p.text('Cat', [0, 310, 30, 20]))]);

  const grid = (p) => [p.el('main', [0, 0, 400, 800], {}, card(p), p.el('div', [220, 0, 180, 300], {}, pic(p, DOG, [220, 0, 180, 300]), link(p, [220, 0, 180, 300])))];
  none('the gap between two cards: nothing', grid, 200, 100);
  finds('the first card', PIN, grid, 100, 100);
  finds('the second card', DOG, grid, 300, 100);
  none('the words under a picture in the same card', (p) => [p.el('div', [0, 0, 180, 400], {}, pic(p), link(p, [0, 0, 180, 400], {}))], 100, 350);

  const half = (p) => [card(p), p.el('div', [0, 200, 180, 100], { z: 2, css: { 'background-color': 'rgb(255, 255, 255)' } })];
  finds('partly covered: the part that shows', PIN, half, 100, 100);
  none('partly covered: the part that does not', half, 100, 250);

  none('a dialog with its own words over the picture', (p) => [card(p), p.el('div', [0, 0, 400, 800], { z: 5, css: { 'background-color': 'rgba(0, 0, 0, 0.3)' } }, p.el('div', [20, 20, 300, 300], { css: { 'background-color': 'rgb(255, 255, 255)' } }, p.el('p', [30, 90, 200, 20], {}, p.text('Log in to see more', [30, 90, 200, 20])), link(p, [30, 90, 200, 20])))]);
  none('the dark sheet behind a dialog', (p) => [card(p), p.el('div', [0, 0, 400, 800], { z: 5, css: { 'background-color': 'rgba(0, 0, 0, 0.7)' } })]);
  none('two half-dark sheets add up', (p) => [card(p), p.el('div', [0, 0, 400, 800], { z: 5, css: { 'background-color': 'rgba(0, 0, 0, 0.35)' } }, p.el('div', [0, 0, 400, 800], { css: { 'background-color': 'rgba(0, 0, 0, 0.35)' } }))]);
  none('a dialog painted by its ::before', (p) => [card(p, { before: { content: '""', 'background-color': 'rgb(255, 255, 255)' } })]);
  none('a card with an opaque gradient', (p) => [card(p, { css: { 'background-image': 'linear-gradient(rgb(255, 255, 255), rgb(240, 240, 240))' } })]);
  none('words of the link at the point', (p) => [card(p, {}, p.text('Ten easy dinners', [60, 90, 100, 20]))]);
  finds('words of the link somewhere else', PIN, (p) => [card(p, {}, p.text('Ten easy dinners', [10, 270, 100, 20]))]);
  finds('an overlay with no opacity hides nothing', PIN, (p) => [card(p), p.el('div', FULL, { z: 2, css: { opacity: '0' } }, p.el('div', FULL, { css: { 'background-color': 'rgb(255, 255, 255)' } }))]);
  for (const tag of ['iframe', 'canvas', 'input', 'video-not-one']) none('a ' + tag + ' above it, whose content nobody can tell', (p) => [card(p), p.el(tag, FULL, { z: 2 })]);
  none('an inline picture above it is what the person sees', (p) => [card(p), p.el('div', FULL, { z: 2 }, pic(p, 'data:image/png;base64,AAAA'), link(p))]);

  finds('a stretched spacer above the picture is not the picture', PIN, (p) => [card(p), p.el('img', FULL, { z: 2, at: { src: 'https://pins.test/spacer.gif' }, natural: [1, 1] })]);
  none('a see-through tracking picture', (p) => [pic(p, 'https://t.test/p.gif', FULL, { css: { opacity: '0' } }), link(p)]);
  none('a picture in a see-through part of the page', (p) => [p.el('div', FULL, { css: { opacity: '0' } }, pic(p)), link(p)]);
  none('a hidden picture', (p) => [pic(p, PIN, FULL, { css: { visibility: 'hidden' } }), link(p)]);
  none('a picture that takes no space', (p) => [pic(p, PIN, FULL, { css: { display: 'none' } }), link(p)]);
  none('an icon', (p) => [pic(p, PIN, [90, 90, 24, 24]), link(p)]);
  none('a broken picture', (p) => [pic(p, PIN, FULL, { natural: [0, 0] }), link(p)]);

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
  none('a filled SVG shape over it', (p) => [card(p), p.el('svg', FULL, { svg: true, z: 2 }, p.el('rect', FULL, { svg: true }))]);

  // ---- boxes that let touches through: the browser leaves them out of what is at a point, the person still sees them
  const through = { 'pointer-events': 'none' };
  const WHITE = 'rgb(255, 255, 255)', ADVERT = 'https://ads.test/advert.jpg';
  finds('an advert that lets touches through, over a pin: never the pin under it', ADVERT, (p) => [card(p), pic(p, ADVERT, FULL, { z: 2, css: through })]);
  none('a notice that lets touches through, over a pin', (p) => [card(p), p.el('div', FULL, { z: 2, css: { ...through, 'background-color': WHITE } })]);
  none('words in a box that lets touches through, over a pin', (p) => [card(p), p.el('div', FULL, { z: 2, css: { ...through, 'background-color': WHITE } }, p.el('p', [30, 90, 200, 20], {}, p.text('Log in to see more', [30, 90, 200, 20])))]);
  none('a notice in a component that lets touches through', (p) => [card(p), p.shadow(p.el('login-box', FULL, { z: 3, css: through }), false, p.el('div', FULL, { css: { 'background-color': WHITE } }))]);
  finds('a sharp picture that lets touches through, over its blurred copy', PIN, (p) => [pic(p, DOG, [0, 0, 400, 800]), pic(p, PIN, FULL, { z: 2, css: through }), p.el('div', FULL, { z: 3 })]);
  finds('a clear box that lets touches through hides nothing', PIN, (p) => [card(p), p.el('div', FULL, { z: 2, css: through })]);
  finds('a hidden notice that lets touches through hides nothing', PIN, (p) => [card(p), p.el('div', FULL, { z: 2, css: { ...through, 'background-color': WHITE, opacity: '0' } })]);
  let notice;
  const left = start(fakePage((p) => [card(p), (notice = p.el('div', FULL, { z: 2, css: through }))]));
  hold(left, 100, 100);
  check('the page is left as it was after a look under a box that lets touches through', !notice._inline, notice._inline);

  // ---- a small sign in the middle of a thumbnail
  finds('a play sign in the middle of a thumbnail: the thumbnail', PIN, (p) => [pic(p), pic(p, 'https://pins.test/play.png', [58, 118, 64, 64], { z: 2 }), link(p)], 90, 150);
  finds('a play sign with nothing larger under it is itself the picture', 'https://pins.test/play.png', (p) => [pic(p, 'https://pins.test/play.png', [58, 118, 64, 64])], 90, 150);
  finds('a small picture on the edge of a large one is what is held', DOG, (p) => [pic(p, PIN, [0, 0, 400, 300]), pic(p, DOG, [10, 250, 64, 64], { z: 2 })], 40, 280);

  // ---- open shadow roots
  finds('picture and overlay in an open shadow root', PIN, (p) => [p.shadow(p.el('pin-card', FULL), false, pic(p), link(p))]);
  finds('a shadow root in a shadow root', PIN, (p) => [p.shadow(p.el('pin-list', FULL), false, p.shadow(p.el('pin-card', FULL), false, pic(p)), link(p))]);
  finds('the picture handed to a component that lays its own link over it', PIN, (p) => [p.shadow(p.el('pin-card', FULL, {}, pic(p)), false, p.el('div', FULL, { css: { 'background-color': 'rgb(255, 255, 255)' } }, p.el('slot', FULL)), link(p))]);
  none('a dialog in a shadow root, over the picture', (p) => [card(p), p.shadow(p.el('login-box', FULL, { z: 3 }), false, p.el('div', FULL, { css: { 'background-color': 'rgb(255, 255, 255)' } }))]);
  none('a dialog between the two layers of a component', (p) => [p.shadow(p.el('pin-card', FULL, {}, p.el('div', FULL, { z: 1, css: { 'background-color': 'rgb(255, 255, 255)' } })), false, pic(p), p.el('slot', FULL), link(p, FULL, { z: 2 }))]);
  none('a component whose inside is closed to us', (p) => [card(p), p.shadow(p.el('login-box', FULL, { z: 3 }), true, p.el('div', FULL, { css: { 'background-color': 'rgb(255, 255, 255)' } }))]);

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
  check('hls goes to the stream path', ids(hls)[0] === 'download-stream' && hls.items[0].title === 'Download video', ids(hls));

  const blob = M.buildMediaMenu(M.parseMediaHit(payload({ kind: 'video', src: 'blob:https://example.com/u', poster: '/p.jpg' })));
  check('blob video: plain note, found tray, no download, no copy', !!blob.note && /can't save/.test(blob.note) && ids(blob).includes('show-found') && !ids(blob).includes('download-video') && !ids(blob).includes('copy'), ids(blob));
  check('blob video with poster offers the poster', ids(blob)[0] === 'save-poster' && blob.items[0].url === 'https://example.com/p.jpg');
  const noPoster = M.buildMediaMenu(M.parseMediaHit(payload({ kind: 'video', src: 'blob:https://example.com/u' })));
  check('blob video without poster is just the tray row', JSON.stringify(ids(noPoster)) === JSON.stringify(['show-found']));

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
