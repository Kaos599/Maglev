// A page small enough to read, for tests of scripts Maglev puts into web pages. Only what those scripts use:
// elements, open components, forms, trusted and untrusted events, sizes and a clock that moves by hand.

function page(href) {
  let clock = 0, order = 0;
  const timers = [];
  const setTimeout = (run, ms) => { timers.push({ at: clock + (ms || 0), order: ++order, run }); return order; };
  const clearTimeout = id => { const i = timers.findIndex(t => t.order === id); if (i >= 0) timers.splice(i, 1); };
  const counts = { queries: 0, listeners: 0 };

  class Event {
    constructor(type, o = {}) {
      Object.assign(this, { type, bubbles: !!o.bubbles, composed: !!o.composed, isTrusted: false, path: [], stopped: false, defaultPrevented: false });
      for (const k of ['inputType', 'data', 'key', 'persisted']) if (k in o) this[k] = o[k];
    }
    composedPath() { return this.path.slice(); }
    preventDefault() { this.defaultPrevented = true; }
    get target() { return this.path[0]; }
  }
  class InputEvent extends Event {}
  class KeyboardEvent extends Event {}

  class EventTarget {
    addEventListener(type, run, capture) { counts.listeners++; (this.heard = this.heard || []).push({ type, run, capture: !!capture }); }
    removeEventListener(type, run) { this.heard = (this.heard || []).filter(h => h.type !== type || h.run !== run); }
    dispatchEvent(e) {
      const path = [];
      for (let at = this; at; at = at.above(e.composed)) path.push(at);
      e.path = path;
      const call = (t, capture) => (t.heard || []).slice().forEach(h => { if (h.type === e.type && h.capture === capture) h.run.call(t, e); });
      path.slice().reverse().forEach(t => call(t, true));
      (e.bubbles ? path : path.slice(0, 1)).forEach(t => call(t, false));
      return !e.defaultPrevented;
    }
    above() { return null; }
  }
  class Node extends EventTarget {
    constructor() { super(); this.kids = []; this.dad = null; }
    get parentNode() { return this.dad; }
    get isConnected() { let at = this; while (at.dad || at.owner) at = at.dad || at.owner; return at === document; }
    get nodeType() { return this.kind; }
    get textContent() { return (this.words || '') + this.kids.map(k => k.textContent).join(''); }
    above(composed) { return this.dad || (this.owner ? (composed ? this.owner : null) : this === document ? window : null); }
    append(...kids) { kids.forEach(k => { k.remove(); k.dad = this; this.kids.push(k); }); return this; }
    remove() { if (this.dad) this.dad.kids = this.dad.kids.filter(k => k !== this); this.dad = null; }
    under() { return this.kids.flatMap(k => [k, ...k.under()]); }
    find(what) { counts.queries++; return this.under().filter(el => fits(el, what)); }
  }
  const one = (el, s) => {
    if (s === '*') return true;
    if (s === ':invalid') return !!el.invalid;
    const m = /^([a-z]*)(?:\[([a-z-]+)=([a-z-]+)\])?$/.exec(s);
    if (!m) throw new Error('page-dom has no selector ' + s);
    return (!m[1] || el.tag === m[1]) && (!m[2] || el.at[m[2]] === m[3]);
  };
  const fits = (el, what) => what.split(',').some(s => one(el, s.trim()));
  class Element extends Node {
    constructor(tag, at) { super(); this.kind = 1; this.tag = tag; this.at = at; this.box = { left: 10, top: 10, width: 200, height: 40 }; this.unseen = false; }
    get tagName() { return this.tag.toUpperCase(); }
    get shadowRoot() { return this.inner && this.inner.open ? this.inner : null; }
    getAttribute(n) { return n in this.at ? String(this.at[n]) : null; }
    closest(what) { for (let el = this; el && el.kind === 1; el = el.dad) if (fits(el, what)) return el; return null; }
    matches(what) { return fits(this, what); }
    querySelectorAll(what) { return this.find(what); }
    getBoundingClientRect() { const b = this.box; return { ...b, right: b.left + b.width, bottom: b.top + b.height }; }
    checkVisibility() { for (let el = this; el; el = el.dad || el.owner) if (el.unseen) return false; return this.isConnected; }
    attachShadow(open = true) { this.inner = new ShadowRoot(); this.inner.open = open; this.inner.owner = this; return this.inner; }
  }
  class HTMLFormElement extends Element {
    get elements() { return this.under().filter(el => ['input', 'button'].includes(el.tag)); }
  }
  class HTMLInputElement extends Element {
    constructor(tag, at) { super(tag, at); this.kept = at.value || ''; this.disabled = 'disabled' in at; this.readOnly = 'readonly' in at; }
    get type() { return this.at.type || 'text'; }
    set type(t) { this.at.type = t; }
    get value() { return this.kept; }
    set value(v) { this.kept = String(v); }
    get maxLength() { return this.at.maxlength === undefined ? -1 : Number(this.at.maxlength); }
    get form() { return Element.prototype.closest.call(this, 'form'); }
    get labels() { return this.label ? [{ textContent: this.label }].map(l => Object.assign(new Element('label', {}), { words: l.textContent })) : []; }
  }
  class DocumentFragment extends Node {
    constructor() { super(); this.kind = 11; }
    querySelectorAll(what) { return this.find(what); }
  }
  class ShadowRoot extends DocumentFragment {
    get host() { return this.owner; }
    get activeElement() { return this.focused || null; }
    elementFromPoint() { return this.hit || null; }
  }
  class Document extends Node {
    constructor() { super(); this.kind = 9; this.ready = 'complete'; }
    get activeElement() { return this.focused || body; }
    get readyState() { return this.ready; }
    querySelectorAll(what) { return this.find(what); }
    elementFromPoint() { return this.hit || null; }
  }

  const window = new EventTarget(), document = new Document();
  const observers = [];
  class PerformanceObserver {
    constructor(run) { this.run = run; }
    observe() { observers.push(this); }
    disconnect() { observers.splice(observers.indexOf(this), 1); }
  }
  const make = (tag, at = {}, ...kids) => {
    const el = new (tag === 'form' ? HTMLFormElement : tag === 'input' ? HTMLInputElement : Element)(tag, at);
    kids.forEach(k => { if (typeof k === 'string') el.words = (el.words || '') + k; else el.append(k); });
    return el;
  };
  const body = make('body');
  document.append(make('html', {}, body));
  Object.assign(window, { top: window, document, location: new URL(href), performance: { now: () => clock }, setTimeout, clearTimeout,
    scrollY: 0, innerWidth: 400, innerHeight: 800, PerformanceObserver });

  // What the browser does when a person does it.
  const trusted = (el, type, Kind = Event, o = {}) => { const e = new Kind(type, { bubbles: true, composed: true, ...o }); e.isTrusted = true; el.dispatchEvent(e); return e; };
  const focus = el => {
    const old = document.activeElement;
    // Every component around the box says that the focus is inside it.
    let at = el;
    for (;;) {
      let root = at;
      while (root.dad) root = root.dad;
      root.focused = at;
      if (!root.owner) break;
      at = root.owner;
    }
    if (old && old !== el) trusted(old, 'focusout');
    trusted(el, 'focusin');
  };
  const type = (el, text) => {
    focus(el);
    for (const c of text) {
      const o = { inputType: 'insertText', data: c };
      if (trusted(el, 'beforeinput', InputEvent, o).defaultPrevented) continue;
      el.value += c;
      trusted(el, 'input', InputEvent, o);
    }
  };
  const submit = form => { const e = new Event('submit', { bubbles: true }); e.isTrusted = true; form.dispatchEvent(e); return e; };
  const click = el => {
    const e = trusted(el, 'click');
    const form = el.closest('form');
    if (!e.defaultPrevented && form && (el.at.type || 'submit') === 'submit' && !form.invalid) submit(form);
  };
  const enter = el => { const e = trusted(el, 'keydown', KeyboardEvent, { key: 'Enter' }); const f = el.form; if (!e.defaultPrevented && f && !f.invalid) submit(f); };
  const pass = ms => {
    const until = clock + ms;
    for (;;) {
      const next = timers.filter(t => t.at <= until).sort((a, b) => a.at - b.at || a.order - b.order)[0];
      if (!next) break;
      timers.splice(timers.indexOf(next), 1);
      clock = Math.max(clock, next.at);
      next.run();
    }
    clock = until;
  };
  const request = (url, status, startTime = clock) => observers.slice().forEach(o =>
    o.run({ getEntries: () => [{ name: url, responseStatus: status, startTime, initiatorType: 'fetch' }] }));

  const world = { window, document, Node, Element, HTMLInputElement, HTMLFormElement, Document, DocumentFragment, ShadowRoot,
    EventTarget, Event, InputEvent, KeyboardEvent, PerformanceObserver, URL };
  return { ...world, world, body, make, counts, timers, focus, type, click, enter, submit, trusted, pass, request, observers,
    run: code => new Function(...Object.keys(world), code)(...Object.values(world)) };
}

module.exports = { page };
