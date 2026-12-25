/**
 * The script that runs inside the page and finds the image or video under a long press. Pure: a string builder,
 * so scripts/test-media-hit.js can read it. The payload shape is parsed and checked by utils/browser/mediaHit.ts
 * (parseMediaHit).
 *
 * Plain ES5 inside a string, wrapped in one function: no globals leak. The only two properties it adds to
 * `window` are non-enumerable (the install marker and `__maglevMediaHit`, which the native side can call after
 * its own long-press fires and which returns the last hit as a JSON string, or '' when there is none).
 * Injecting it twice does nothing the second time.
 *
 * A picture often lies under something else: a clear link or an empty box above it, or inside a component. The script
 * walks everything painted at the finger, topmost first, and takes the first real picture. Whatever hides the picture
 * from the person (a dialog, words, a filled box) ends the walk: what they hold is then not a picture. A picture held
 * directly is never given up for that reason: the browser itself names it.
 *
 * A box that lets touches through (snow, a watermark, but also an advert) is left out by the browser's own answer, and
 * whether it is painted on top can't be read without changing the page. So it counts for nothing, with one exception:
 * over a blurred picture, a single sharp one is what the person sees.
 *
 * The page is only read, never changed, and only once the finger has rested: a scroll or a tap costs nothing.
 *
 * Channel: `window.ReactNativeWebView.postMessage` when it exists, else the page bridge `window.MaglevScan.report`
 * with the per-page nonce (see PageScan.kt). It calls preventDefault on `contextmenu` only when it found media,
 * so selecting plain text keeps working. It never touches touch events' default action.
 */
const SOURCE = String.raw`
(function () {
  try {
    if (window.__maglevMH) return;
    Object.defineProperty(window, '__maglevMH', { value: 1, enumerable: false });
    var NONCE = "%NONCE%";
    var TYPE = 'maglev-media-hit';
    var last = null, lastAt = 0, timer = 0, at = null, held = null;
    var LAZY = ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-url'];

    function s(v) { return typeof v === 'string' ? v : ''; }
    function abs(u) { try { return new URL(u, document.baseURI).href; } catch (e) { return s(u); } }

    // The largest candidate of a srcset: by w descriptor, else by x descriptor, else the last one.
    function largest(set) {
      var best = '', bv = -1;
      s(set).split(',').forEach(function (part) {
        var a = part.trim().split(/\s+/);
        if (!a[0]) return;
        var d = a[1] || '', v = parseFloat(d) || 1;
        if (d.charAt(d.length - 1) === 'x') v = v * 1000;
        if (v >= bv) { bv = v; best = a[0]; }
      });
      return best;
    }

    function imageSrc(img) {
      var u = s(img.currentSrc);
      if (!u || /^data:/i.test(u)) u = largest(img.getAttribute('srcset')) || s(img.getAttribute('src'));
      if (!u || /^data:/i.test(u)) {
        for (var i = 0; i < LAZY.length; i++) { var l = img.getAttribute(LAZY[i]); if (l) { u = l; break; } }
      }
      if (!u) {
        var pic = img.parentNode;
        if (pic && pic.tagName === 'PICTURE') {
          var srcs = pic.querySelectorAll('source[srcset]');
          for (var j = 0; j < srcs.length && !u; j++) u = largest(srcs[j].getAttribute('srcset'));
        }
      }
      return u ? abs(u) : '';
    }

    function videoSrc(v) {
      var u = s(v.currentSrc) || s(v.getAttribute('src'));
      if (!u) { var src = v.querySelector('source[src]'); if (src) u = s(src.getAttribute('src')); }
      return u ? abs(u) : '';
    }

    function mediaOf(el) {
      if (!el || el.nodeType !== 1) return null;
      var m = el.closest ? el.closest('img,video,picture,source') : null;
      if (!m) return null;
      if (m.tagName === 'PICTURE') m = m.querySelector('img') || m;
      else if (m.tagName === 'SOURCE') m = m.closest('video') || (m.parentNode && m.parentNode.querySelector('img')) || m;
      return m && (m.tagName === 'IMG' || m.tagName === 'VIDEO') ? m : null;
    }

    // ---- The picture under the finger
    // The page shares this world and can replace any function. The ones used here are taken from the browser once, when the
    // script starts. A page that was faster can only name another address, and Kotlin checks every address again.
    function natives() {
      try {
        var w = window, N = w.Node.prototype, E = w.Element.prototype, I = w.HTMLImageElement.prototype, D = w.Document.prototype;
        var un = function (f) { return Function.prototype.call.bind(f); };
        var get = function (proto, name) { return un(Object.getOwnPropertyDescriptor(proto, name).get); };
        var style = un(w.getComputedStyle), value = un(w.CSSStyleDeclaration.prototype.getPropertyValue);
        return {
          docStack: un(D.elementsFromPoint), rootStack: un(w.ShadowRoot.prototype.elementsFromPoint),
          all: un(D.querySelectorAll),
          rootOf: un(N.getRootNode), contains: un(N.contains), type: get(N, 'nodeType'), parent: get(N, 'parentNode'),
          first: get(N, 'firstChild'), next: get(N, 'nextSibling'), data: get(N, 'nodeValue'), words: get(N, 'textContent'),
          tag: get(E, 'tagName'), space: get(E, 'namespaceURI'), shadow: get(E, 'shadowRoot'), slot: get(E, 'assignedSlot'),
          host: get(w.ShadowRoot.prototype, 'host'), attr: un(E.getAttribute), box: un(E.getBoundingClientRect),
          current: get(I, 'currentSrc'), wide: get(I, 'naturalWidth'), high: get(I, 'naturalHeight'), done: get(I, 'complete'),
          range: un(D.createRange), select: un(w.Range.prototype.selectNodeContents), lines: un(w.Range.prototype.getClientRects),
          css: function (el, which) { var st = style(w, el, which || null); return function (name) { return s(value(st, name)); }; }
        };
      } catch (e) { return null; }
    }
    var dom = natives();
    var DEEPEST = 100;    // boxes looked at under one finger
    var SMALLEST = 48;    // CSS pixels a side: smaller is an icon
    var SPACER = 8;       // image pixels a side: smaller is a stretched spacer or a tracking pixel
    var HIDDEN = 0.5;     // how much of the picture may be covered by colour before the person no longer sees it
    var LONGEST = 4096;   // the longest address the app takes
    var SIGN = 64;        // CSS pixels a side: up to this, a picture in the middle of a much larger one is a sign on it
    var PATIENCE = 20;    // milliseconds to look for a sharp picture over a blurred one
    var STOP = {};        // something other than a picture is what the person sees here

    function inBox(r, x, y, slack) { return x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack; }

    // The raw list names a component once for every layer of it that is at the point. This puts the layers of each open
    // component in its place, so the order stays the painted one also when something lies between two layers.
    function unfold(list, scope, x, y, depth) {
      var hosts = [], runs = [], out = [], i, j, k, el, root, raw, full, run;
      for (i = 0; i < list.length; i++) {
        el = list[i];
        root = dom.rootOf(el) === scope ? dom.shadow(el) : null;
        if (!root) { out.push([el]); continue; }
        k = hosts.indexOf(el);
        if (k < 0) {
          if (depth > 8) throw 0;
          raw = dom.rootStack(root, x, y);
          full = unfold(raw, root, x, y, depth + 1);
          k = hosts.push(el) - 1; runs[k] = []; run = null;
          for (j = 0; j < raw.length; j++) {
            if (raw[j] !== el && dom.rootOf(raw[j]) !== root) { run = null; continue; }
            if (!run) runs[k].push(run = []);
            run.push.apply(run, raw[j] === el ? [el] : full[j]);
          }
        }
        if (!runs[k].length) throw 0;
        out.push(runs[k].shift());
      }
      // A layer left over means the two lists disagree. Then the order is a guess, and no picture is better than a wrong one.
      for (i = 0; i < runs.length; i++) if (runs[i].length) throw 0;
      return out;
    }

    // How solid a colour is, 0 to 1. A form not known here counts as solid.
    function alphaOf(c) {
      if (!c || c === 'none' || c === 'transparent') return 0;
      if (!/^rgba\(|\//.test(c)) return 1;
      var m = /[,\/]\s*([\d.]+)(%?)\s*\)$/.exec(c);
      return m ? parseFloat(m[1]) / (m[2] ? 100 : 1) : 1;
    }

    // How solid the colour of a box is, with its gradients. A gradient counts as its clearest part.
    function paintOf(css) {
      if (css('background-clip') === 'text') return 0;
      var a = alphaOf(css('background-color')), image = css('background-image'), least = 1;
      if (image && image !== 'none' && image.indexOf('url(') < 0) {
        (image.match(/[a-z]+\([^()]*\)/g) || []).forEach(function (c) { least = Math.min(least, alphaOf(c)); });
        a = 1 - (1 - a) * (1 - least);
      }
      return a;
    }

    // How much of an element shows: its own opacity and that of everything it sits in.
    function shownOf(el, css) {
      if (css('visibility') !== 'visible') return 0;
      var o = 1, at = el, p, v;
      for (var i = 0; at && dom.type(at) === 1 && i < 300; i++) {
        v = parseFloat(at === el ? css('opacity') : dom.css(at)('opacity'));
        if (v < 1) o *= v;
        if (o < 0.1) return 0;
        p = dom.slot(at) || dom.parent(at);
        at = p && dom.type(p) === 11 ? dom.host(p) : p;
      }
      return o;
    }

    // The element's own words at the point. A few pixels around a line count too: between two lines is still the text.
    function wordsAt(el, x, y) {
      var n = dom.first(el), range = null, lines, i, seen = 0;
      for (; n; n = dom.next(n)) {
        if (++seen > 300) return true;
        if (dom.type(n) !== 3 || !/\S/.test(s(dom.data(n)))) continue;
        range = range || dom.range(document);
        dom.select(range, n);
        lines = dom.lines(range);
        for (i = 0; i < lines.length; i++) if (inBox(lines[i], x, y, 4)) return true;
      }
      return false;
    }

    // ::before and ::after are painted by the page's styles and have no box to ask for, so what they paint counts everywhere.
    function extraOf(el, which) {
      var css = dom.css(el, which), what = css('content');
      if (!what || what === 'none' || what === 'normal' || css('visibility') === 'hidden' || css('display') === 'none') return 0;
      if (parseFloat(css('width')) === 0 || parseFloat(css('height')) === 0) return 0;
      var o = parseFloat(css('opacity'));
      return (/^(""|"\s*")$/.test(what) && css('background-image').indexOf('url(') < 0 ? paintOf(css) : 1) * (o < 1 ? o : 1);
    }

    // What lies over the element's own background: words, and what its styles add.
    function overOf(el, x, y) { return wordsAt(el, x, y) ? 1 : Math.max(extraOf(el, '::before'), extraOf(el, '::after')); }

    // The address of the picture this element shows, '' when it shows none, STOP when it shows something Maglev can't offer.
    function pictureOf(el, tag, svg, css, box) {
      var src = '', m;
      if (box.width < SMALLEST || box.height < SMALLEST) return '';
      if (tag === 'IMG') {
        var w = dom.wide(el), h = dom.high(el);
        if (dom.done(el) && !(w > 0 && h > 0)) return '';
        src = imageSrc(el);
        if (w > 0 && w <= SPACER && h <= SPACER && src === dom.current(el)) return '';
      } else if (svg && tag === 'IMAGE') {
        src = s(dom.attr(el, 'href')) || s(dom.attr(el, 'xlink:href'));
        if (src) src = abs(src);
      } else {
        var image = css('background-image');
        if (image.indexOf('url(') < 0) return '';
        m = /^url\("([^"\\]+)"\)$/.exec(image);
        // Only a picture that fills its box. A sign in a corner or a pattern says nothing about what is at the point.
        if (!m || !/^(cover|contain)$|(^|\s)100%/.test(css('background-size'))) return STOP;
        // The background of the page is not what a link on it shows.
        if (tag === 'BODY' || tag === 'HTML' || css('background-attachment') === 'fixed' || pageSized(box)) return STOP;
        src = m[1];
      }
      return /^https?:\/\//i.test(src) && src.length <= LONGEST ? src : STOP;
    }

    function pageSized(box) { return box.width >= window.innerWidth * 0.9 && box.height >= window.innerHeight * 0.9; }

    // How much an element that is no picture hides of what lies below it, 0 to 1.
    function coverOf(el, tag, svg, css, box, x, y, before) {
      if (svg && tag !== 'SVG') {
        if (/^(G|A|IMAGE|FOREIGNOBJECT)$/.test(tag)) return 0;
        var fill = alphaOf(css('fill')) * parseFloat(css('fill-opacity')), line = alphaOf(css('stroke')) * parseFloat(css('stroke-opacity'));
        return Math.max(fill, line);
      }
      // Nobody can tell from here what these show.
      if (/^(IFRAME|FRAME|OBJECT|EMBED|CANVAS|VIDEO|INPUT|TEXTAREA|SELECT)$/.test(tag)) return 1;
      // A component closed to scripts, with nothing of the page at the point: what it shows is unknown as well.
      if (tag.indexOf('-') > 0 && !dom.shadow(el) && !before.some(function (b) { return dom.contains(el, b); })) return 1;
      return inBox(box, x, y, 0) ? paintOf(css) : 0;
    }

    // A play sign or a badge: small, near the middle of a picture at least four times its size, and with no link of its own,
    // which a face or a cover on a banner often has.
    function signOn(el, small, on, big) {
      if (small.width > SIGN || small.height > SIGN) return false;
      var link = el.closest ? el.closest('a[href]') : null;
      if (link && !dom.contains(link, on)) return false;
      var dx = Math.abs(small.left + small.width / 2 - big.left - big.width / 2), dy = Math.abs(small.top + small.height / 2 - big.top - big.height / 2);
      return big.width * big.height >= 4 * small.width * small.height && dx <= big.width * 0.2 && dy <= big.height * 0.2;
    }

    // Blurred by its own style or by that of a box around it.
    function blurred(el) {
      for (var i = 0; el && dom.type(el) === 1 && i < 20; i++) {
        if (dom.css(el)('filter').indexOf('blur(') >= 0) return true;
        el = dom.parent(el);
      }
      return false;
    }

    // The one sharp picture at the point that lets touches through, for when the picture found is blurred: a page lays a
    // picture over its own blurred copy that way. Null when there is none or more than one, or when it takes too long.
    function sharpAt(x, y) {
      try {
        var until = Date.now() + PATIENCE, all = dom.all(document, 'img'), one = null;
        for (var i = 0; i < all.length; i++) {
          if (Date.now() > until) return null;
          var el = all[i], box = dom.box(el);
          if (!inBox(box, x, y, 0) || pageSized(box)) continue;
          var css = dom.css(el), src;
          if (css('pointer-events') !== 'none' || !shownOf(el, css) || blurred(el)) continue;
          src = pictureOf(el, 'IMG', false, css, box);
          if (!src || src === STOP) continue;
          if (one) return null;
          one = { el: el, src: src };
        }
        return one;
      } catch (e) { return null; }
    }

    // What the person sees at the point, or null when that is no picture.
    function pictureAt(x, y) {
      var held = null; // a small picture, kept while looking for a much larger one that it sits on
      var groups = unfold(dom.docStack(document, x, y), document, x, y, 0), before = [], left = 1, linkWords = false;
      for (var g = 0; g < groups.length; g++) {
        for (var i = 0; i < groups[g].length; i++) {
          var el = groups[g][i];
          if (before.indexOf(el) >= 0) continue;
          if (before.length >= DEEPEST) return held;
          var tag = s(dom.tag(el)).toUpperCase(), svg = /svg$/.test(s(dom.space(el))), css = dom.css(el), shown = shownOf(el, css);
          if (shown) {
            var box = dom.box(el), src = '';
            left *= 1 - shown * overOf(el, x, y);
            if (left <= HIDDEN) return held;
            if (inBox(box, x, y, 0)) src = pictureOf(el, tag, svg, css, box);
            // A link with words on a picture as large as the page is a link on a background.
            if (src === STOP || (src && linkWords && pageSized(box))) return held;
            if (src && held) return signOn(held.el, held.box, el, box) ? { el: el, src: src } : held;
            if (src) {
              if (box.width > SIGN || box.height > SIGN) return { el: el, src: src };
              held = { el: el, src: src, box: box };
              before.push(el);
              continue;
            }
            left *= 1 - shown * coverOf(el, tag, svg, css, box, x, y, before);
            if (!(left > HIDDEN)) return held;
            if (tag === 'A' && /\S/.test(s(dom.words(el)))) linkWords = true;
          }
          before.push(el);
        }
      }
      return held;
    }

    function find(t, x, y) {
      var m = mediaOf(t);
      if (m) return m;
      // A transparent overlay often sits on top of a video: look through the stack under the finger.
      if (document.elementsFromPoint && typeof x === 'number') {
        var stack = document.elementsFromPoint(x, y) || [];
        for (var i = 0; i < stack.length && i < 8; i++) { m = mediaOf(stack[i]); if (m) return m; }
      }
      return null;
    }

    // Whether a picture held directly gives way to what the look found, or to nothing. Not when it is a real one the person
    // sees, unless it is a sign on the picture found.
    function givesWay(m, p) {
      var css = dom.css(m), w = dom.wide(m), h = dom.high(m);
      if (!shownOf(m, css) || (w > 0 && w <= SPACER && h <= SPACER && imageSrc(m) === dom.current(m))) return true;
      return !!p && ((dom.done(m) && !(w > 0 && h > 0)) || signOn(m, dom.box(m), p.el, dom.box(p.el)));
    }

    // The browser's own answer for the touch is m. The look may find a better one, and when it can't be done, m stands.
    function better(m, t, x, y) {
      try {
        var p = pictureAt(x, y);
        if (m && m === mediaOf(t) && (!p || p.el !== m) && !givesWay(m, p)) p = { el: m, src: '' };
        return p && blurred(p.el) ? sharpAt(x, y) || p : p;
      } catch (e) { return m ? { el: m, src: '' } : null; }
    }

    function hitFor(t, x, y) {
      try {
        var m = find(t, x, y), src = '';
        if (dom && typeof x === 'number' && typeof y === 'number' && !(m && m.tagName === 'VIDEO')) {
          var p = better(m, t, x, y);
          if (!p) return null;
          m = p.el; src = p.src;
        }
        if (!m) return null;
        var link = m.closest ? m.closest('a[href]') : null;
        var o = { type: TYPE, kind: 'image', src: '', pageUrl: location.href };
        if (m.tagName === 'VIDEO') {
          o.kind = 'video';
          o.src = videoSrc(m);
          var poster = s(m.getAttribute('poster'));
          if (poster) o.poster = abs(poster);
          o.alt = s(m.getAttribute('aria-label')) || s(m.title);
        } else {
          o.src = src || imageSrc(m);
          o.alt = s(m.getAttribute('alt')) || s(m.title);
        }
        if (!o.src && !o.poster) return null;
        if (link) o.linkHref = s(link.href);
        return o;
      } catch (e) { return null; }
    }

    function post(o) {
      try {
        var json = JSON.stringify(o);
        if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) window.ReactNativeWebView.postMessage(json);
        else if (window.MaglevScan && window.MaglevScan.report) { o.n = NONCE; window.MaglevScan.report(JSON.stringify({ n: NONCE, mediaHit: o })); }
      } catch (e) {}
    }

    function send(o) {
      var now = Date.now();
      if (now - lastAt < 800) return;
      lastAt = now;
      post(o);
    }

    function drop() { if (timer) { clearTimeout(timer); timer = 0; } held = null; last = null; }

    // The look, once for each hold: by the timer, or by the native side when its own long press comes first.
    function look() {
      if (held) { var h = held; held = null; last = hitFor(h.t, h.x, h.y); }
      return last;
    }

    Object.defineProperty(window, '__maglevMediaHit', {
      value: function () { try { var o = look(); return o ? JSON.stringify(o) : ''; } catch (e) { return ''; } },
      enumerable: false
    });

    // Android WebView fires contextmenu on a long press on most versions; the timer covers the rest.
    document.addEventListener('contextmenu', function (e) {
      try {
        var o = hitFor(e.target, e.clientX, e.clientY);
        held = null;
        if (!o) return;
        last = o;
        e.preventDefault();
        send(o);
      } catch (x) {}
    }, true);

    // A touch only notes where it is. Most of them are the start of a scroll.
    document.addEventListener('touchstart', function (e) {
      try {
        drop();
        if (!e.touches || e.touches.length !== 1) return;
        held = { t: e.target, x: e.touches[0].clientX, y: e.touches[0].clientY };
        at = held;
        timer = setTimeout(function () { timer = 0; var o = look(); if (o) send(o); }, 550);
      } catch (x) {}
    }, { capture: true, passive: true });

    document.addEventListener('touchmove', function (e) {
      try {
        var t = e.touches && e.touches[0];
        if (t && at && (Math.abs(t.clientX - at.x) > 10 || Math.abs(t.clientY - at.y) > 10)) drop();
      } catch (x) {}
    }, { capture: true, passive: true });

    document.addEventListener('touchend', drop, { capture: true, passive: true });
    document.addEventListener('touchcancel', drop, { capture: true, passive: true });
  } catch (e) {}
})();
`;

/** The script for one page load. `nonce` is the page-scan nonce, used only when the page bridge is the channel. */
export function mediaHitScript(nonce = ''): string {
  return SOURCE.replace('%NONCE%', nonce.replace(/[^A-Za-z0-9_-]/g, ''));
}
