#!/usr/bin/env node
// Run PageScan's injected script, counting DOM reads independently of emitted report counts.
const assert = require('node:assert/strict');
const { pageScript } = require('./lib/capture-page');
const execute = new Function('window', 'document', 'MutationObserver', 'setTimeout', 'clearTimeout', 'navigator', pageScript());

/** Simulate the observer, an explicit timer tick and a main document with ordinary links and images. */
function fixture(size = 3000) {
  const items = [], events = {}, root = {}, reads = { href: 0, width: 0, shadow: 0 };
  const page = 'https://fixture.test/';
  let notify, pending, videos = [];
  const anchor = url => ({
    tagName: 'A', url, firstElementChild: null, attributes: {},
    get shadowRoot() { reads.shadow++; return null; },
    closest(sel) { return sel === 'html' ? root : this.player ? {} : null; },
    getAttribute(name) { if (name === 'href') { reads.href++; return this.url; } return this.attributes[name] ?? null; },
    hasAttribute(name) { return name === 'href' ? this.url !== null : name in this.attributes; },
  });
  const links = Array.from({ length: size }, (_, i) => anchor('/entry/' + i));
  const images = Array.from({ length: 1000 }, () => ({
    tagName: 'IMG', naturalHeight: 0, currentSrc: '/lazy.jpg',
    get naturalWidth() { reads.width++; return this.naturalHeight; },
    get shadowRoot() { reads.shadow++; return null; },
  }));
  const listen = (event, fn) => { events[event] = fn; };
  const document = {
    URL: page, baseURI: page, documentElement: root, images,
    addEventListener(name, fn, capture) {
      if (name === 'load' && capture) events.imageLoad = fn;
      else listen(name, fn);
    },
    getElementsByTagName: () => [...links, ...images],
    querySelectorAll: sel => sel === 'a[href]' ? links.filter(el => el.url !== null) : sel === 'video,audio' ? videos : [],
  };
  const win = { addEventListener: listen, MaglevScan: { report: raw => items.push(...JSON.parse(raw).items) } };
  execute(win, document, class { constructor(fn) { notify = fn; } observe() {} },
    (fn, ms) => { if (ms) { assert.ok(!pending); pending = fn; return 1; } fn(); }, () => { pending = null; }, {});
  assert.equal(reads.width, 1000);
  reads.href = reads.width = reads.shadow = 0;
  return {
    notify, items, links, reads, events, document, win, anchor,
    change(index, url) {
      const target = links[index];
      target.url = url;
      notify([{ type: 'attributes', target, attributeName: 'href' }]);
    },
    add(...nodes) {
      links.unshift(...nodes);
      notify([{ type: 'childList', target: root, addedNodes: nodes, removedNodes: [] }]);
    },
    tick() { const fn = pending; pending = null; assert.ok(fn); fn(); },
    video() {
      const target = { tagName: 'VIDEO', currentSrc: '/playing.mp4', getAttribute: () => null, querySelectorAll: () => [] };
      videos = [target];
      notify([{ type: 'attributes', target, attributeName: 'src' }]);
    },
  };
}

const big = fixture();
for (let i = 0; i < 100; i++) {
  big.change((i * 71) % 3000, '/item' + i + '.pdf');
  big.tick();
}
assert.equal(big.items.length, 100);
assert.equal(big.reads.href, 100, 'only changed anchor addresses should be read');
assert.equal(big.reads.width, 0);
assert.ok(big.reads.shadow <= 100);
console.log('PASS 100 single-link edits on 3,000 links and 1,000 images', big.reads);

const batch = fixture(3);
batch.change(2, '/later.pdf');
batch.change(0, '/old.pdf');
batch.change(0, '/first.pdf');
batch.add(batch.anchor('/insert.pdf'));
batch.tick();
assert.deepEqual(batch.items.map(i => i.u), ['insert', 'first', 'later'].map(name => 'https://fixture.test/' + name + '.pdf'));
assert.equal(batch.reads.width, 0);
assert.equal(batch.reads.href, 3);
batch.change(0, '/insert.pdf');
batch.tick();
assert.equal(batch.items.length, 3);
console.log('PASS inserted links, mutation coalescing, document order and duplicate suppression');

for (const first of [true, false]) {
  const mixed = fixture(3);
  if (first) mixed.video();
  mixed.change(0, '/update.pdf');
  if (!first) mixed.video();
  mixed.tick();
  assert.deepEqual(mixed.items.map(i => i.t), ['video', 'link']);
  assert.equal(mixed.reads.width, 1000);
}
for (const first of [true, false]) {
  const f = fixture(3);
  const target = f.document.images[0];
  target.naturalHeight = 500;
  if (first) f.events.imageLoad?.({ target });
  f.change(0, '/update.pdf');
  if (!first) f.events.imageLoad?.({ target });
  f.events.imageLoad?.({ target });
  f.tick();
  assert.deepEqual(f.items.map(i => i.t), ['image', 'link']);
  assert.equal(f.items[0].u, 'https://fixture.test/lazy.jpg');
  assert.equal(f.reads.href, 3, 'image loads coalesce into one scan');
}
const small = fixture(3);
small.change(0, '/update.pdf');
small.document.images[0].naturalHeight = 16;
small.events.imageLoad({ target: small.document.images[0] });
small.events.imageLoad({ target: { tagName: 'SCRIPT' } });
small.tick();
assert.equal(small.reads.href, 1, 'small icons and unrelated loads keep the link-only scan');
assert.deepEqual(small.items.map(i => i.t), ['link']);
small.win.__maglevAllImages = true;
small.events.imageLoad({ target: small.document.images[0] });
small.tick();
assert.equal(small.items.at(-1).t, 'more-image');
console.log('PASS late image loads coalesce with edits and respect image size preferences');

for (const uncertain of [
  f => f.events.resize(),
  f => f.events.loadedmetadata(),
  f => { f.document.baseURI = 'https://cdn.test/'; },
  f => { f.win.__maglevAllImages = true; f.document.hidden = true; },
  f => { f.links[0].player = true; },
  f => { f.links[0].firstElementChild = {}; },
  f => { f.links[0].attributes.type = 'application/pdf'; },
  f => f.notify([{ type: 'childList', target: {}, addedNodes: [], removedNodes: [{}] }]),
  f => f.notify([{ type: 'attributes', target: { tagName: 'BASE' }, attributeName: 'href' }]),
  f => { for (let i = 1; i < 66; i++) f.change(i, '/changed'); },
]) {
  const f = fixture(66);
  f.change(0, 'update.pdf');
  uncertain(f);
  f.tick();
  assert.equal(f.reads.width, f.win.__maglevAllImages ? 2000 : 1000, String(uncertain));
  assert.equal(f.items[0].u, f.document.baseURI + 'update.pdf');
}
console.log('PASS mixed batches keep media first, uncertain changes and broad events trigger full scans');

const capped = fixture(3001);
capped.change(3000, '/outside.pdf');
capped.tick();
assert.equal(capped.items.length, 0);
capped.change(2999, '/moved.pdf');
capped.add(capped.anchor('/inside.pdf'));
capped.tick();
assert.deepEqual(capped.items.map(i => i.u), ['https://fixture.test/inside.pdf']);
for (let i = 0; i < 510; i++) {
  capped.change(0, '/file' + i + '.pdf');
  capped.tick();
}
assert.equal(capped.items.length, 500);
capped.change(0, '/manual.pdf');
capped.win.__maglevScanNow(true);
assert.equal(capped.items.at(-1).u, 'https://fixture.test/manual.pdf');
console.log('PASS document and link caps, manual reset');
