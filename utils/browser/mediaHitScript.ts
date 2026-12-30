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
 * A picture held directly is named by Android itself, and the app takes that. The rest is found here: a picture often lies
 * under a clear link or an empty box, or inside a component. The script walks everything painted at the finger, topmost
 * first, and takes the first real picture. A thin shade or words over it are part of many cards and don't matter. Anything
 * solid at the finger ends the walk (a header, a menu, a text field, a filled box, an advert), and so does a shade as large
 * as the page, which lies behind a dialog: what the person holds is then not the picture. Where the browser names no picture
 * and no link is held, words at the finger end it too: they are there to be selected, whatever picture is behind them.
 *
 * A box that lets touches through (snow, a watermark, but also an advert) is left out by the browser's own answer, and
 * whether it is painted on top can't be read without changing the page. So it counts for nothing.
 *
 * The page is only read, never changed, and pictures are looked for only on a long press. A touch notes where the finger came
 * down and the video there, which the page may cover or take out before the press is a long one.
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
    var last = null, lastAt = 0, timer = 0, sx = 0, sy = 0, down = null, held = null;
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

    function playerSrc(v) {
      var u = s(v.currentSrc) || s(v.getAttribute('src'));
      if (!u) { var src = v.querySelector('source[src]'); if (src) u = s(src.getAttribute('src')); }
      if (!u && v.tagName === 'AUDIO') {
        var lazy = v.querySelector('source[data-src]');
        u = s(v.getAttribute('data-src')) || (lazy ? s(lazy.getAttribute('data-src')) : '');
      }
      return u ? abs(u) : '';
    }

    function isPlayer(m) { return m && (m.tagName === 'VIDEO' || m.tagName === 'AUDIO'); }

    function mediaOf(el) {
      if (!el || el.nodeType !== 1) return null;
      var m = el.closest ? el.closest('img,video,audio,picture,source') : null;
      if (!m) return null;
      if (m.tagName === 'PICTURE') m = m.querySelector('img') || m;
      else if (m.tagName === 'SOURCE') m = m.closest('video,audio') || (m.parentNode && m.parentNode.querySelector('img')) || m;
      return m && (m.tagName === 'IMG' || isPlayer(m)) ? m : null;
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
          rootOf: un(N.getRootNode), contains: un(N.contains), type: get(N, 'nodeType'), parent: get(N, 'parentNode'),
          first: get(N, 'firstChild'), next: get(N, 'nextSibling'), words: get(N, 'textContent'),
          range: un(D.createRange), select: un(w.Range.prototype.selectNodeContents), lines: un(w.Range.prototype.getClientRects),
          tag: get(E, 'tagName'), space: get(E, 'namespaceURI'), shadow: get(E, 'shadowRoot'), slot: get(E, 'assignedSlot'),
          host: get(w.ShadowRoot.prototype, 'host'), attr: un(E.getAttribute), box: un(E.getBoundingClientRect),
          current: get(I, 'currentSrc'), wide: get(I, 'naturalWidth'), high: get(I, 'naturalHeight'), done: get(I, 'complete'),
          css: function (el, which) { var st = style(w, el, which || null); return function (name) { return s(value(st, name)); }; }
        };
      } catch (e) { return null; }
    }
    var dom = natives();
    var DEEPEST = 100;    // boxes looked at under one finger
    var SMALLEST = 48;    // CSS pixels a side: smaller is an icon
    var SPACER = 8;       // image pixels a side: smaller is a stretched spacer or a tracking pixel
    var SOLID = 0.9;      // how much colour over a picture hides it, 0 to 1
    var SHEET = 0.5;      // the same for a layer as large as the page: the dark sheet behind a dialog
    var LONGEST = 4096;   // the longest address the app takes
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

    // How solid the colour of a box is, with its gradients. A gradient counts as its clearest part. Frosted glass is solid:
    // nobody can tell what is behind it.
    function paintOf(css) {
      if (/blur\((?!0px)/.test(css('backdrop-filter'))) return 1;
      if (css('background-clip') === 'text') return 0;
      var a = alphaOf(css('background-color')), image = css('background-image'), least = 1;
      if (image && image !== 'none' && image.indexOf('url(') < 0) {
        (image.match(/[a-z]+\([^()]*\)/g) || []).forEach(function (c) { least = Math.min(least, alphaOf(c)); });
        a = 1 - (1 - a) * (1 - least);
      }
      return a;
    }

    // The element this one sits in on the screen, null at the top: a component's own box counts, not only the page's.
    function outer(el) {
      var p = dom.slot(el) || dom.parent(el);
      if (p && dom.type(p) === 11) p = dom.host(p);
      return p && dom.type(p) === 1 ? p : null;
    }

    // How much of an element shows: its own opacity and that of everything it sits in.
    function shownOf(el, css) {
      if (css('visibility') !== 'visible') return 0;
      var o = 1, v;
      for (var at = el, i = 0; at && i < 300; at = outer(at), i++) {
        v = parseFloat(at === el ? css('opacity') : dom.css(at)('opacity'));
        if (v < 1) o *= v;
        if (o < 0.1) return 0;
      }
      return o;
    }

    function inLink(el) {
      for (var at = el, i = 0; at && i < 300; at = outer(at), i++) {
        if (s(dom.tag(at)).toUpperCase() === 'A' && (dom.attr(at, 'href') !== null || dom.attr(at, 'xlink:href') !== null)) return true;
      }
      return false;
    }

    // Whether the element has words of its own at the point, or is a box to write in. A few pixels around a line count too:
    // between two lines is still the text.
    function wordsAt(el, x, y) {
      var edit = dom.attr(el, 'contenteditable'), range, lines, i;
      if (edit !== null && edit !== 'false') return true;
      for (var n = dom.first(el); n; n = dom.next(n)) {
        if (dom.type(n) !== 3 || !/\S/.test(s(dom.words(n)))) continue;
        dom.select(range = range || dom.range(document), n);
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
      return (what.indexOf('url(') < 0 && css('background-image').indexOf('url(') < 0 ? paintOf(css) : 1) * (o < 1 ? o : 1);
    }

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
        if (/^(G|A|IMAGE|FOREIGNOBJECT|TEXT|TSPAN)$/.test(tag)) return 0;
        var fill = alphaOf(css('fill')) * parseFloat(css('fill-opacity')), line = alphaOf(css('stroke')) * parseFloat(css('stroke-opacity'));
        return Math.max(fill, line);
      }
      // Nobody can tell from here what these show.
      if (/^(IFRAME|FRAME|OBJECT|EMBED|CANVAS|VIDEO|AUDIO|INPUT|TEXTAREA|SELECT)$/.test(tag)) return 1;
      // A component closed to scripts, with nothing of the page at the point: what it shows is unknown as well.
      if (tag.indexOf('-') > 0 && !dom.shadow(el) && !before.some(function (b) { return dom.contains(el, b); })) return 1;
      return inBox(box, x, y, 0) ? paintOf(css) : 0;
    }

    // Everything painted at the point, topmost first, each element once.
    function layersAt(x, y) {
      var out = [];
      unfold(dom.docStack(document, x, y), document, x, y, 0).forEach(function (group) {
        group.forEach(function (el) { if (out.length < DEEPEST && out.indexOf(el) < 0) out.push(el); });
      });
      return out;
    }

    // The picture the person sees at the point, or null when that is no picture. m is the one the browser names, if any.
    function pictureAt(layers, m, x, y) {
      var left = 1, sheet = 1, linkWords = false, selects = !m && !!layers.length && !inLink(layers[0]);
      function hides(cover, box) {
        left *= 1 - cover;
        if (pageSized(box)) sheet *= 1 - cover;
        return !(left > 1 - SOLID && sheet > 1 - SHEET);
      }
      for (var i = 0; i < layers.length; i++) {
        var el = layers[i], tag = s(dom.tag(el)).toUpperCase(), svg = /svg$/.test(s(dom.space(el))), css = dom.css(el), shown = shownOf(el, css);
        if (!shown) continue;
        if (selects && wordsAt(el, x, y)) return null;
        var box = dom.box(el), src = '';
        if (hides(shown * Math.max(extraOf(el, '::before'), extraOf(el, '::after')), box)) return null;
        if (m && mediaOf(el) === m) return linkWords && pageSized(box) ? null : { el: m, src: '' };
        if (inBox(box, x, y, 0)) src = pictureOf(el, tag, svg, css, box);
        // A link with words on a picture as large as the page is a link on a background.
        if (src === STOP || (src && linkWords && pageSized(box))) return null;
        // A background over the picture the browser names may be a pattern on it or an advert, and nothing says which.
        if (src) return m && tag !== 'IMG' ? null : { el: el, src: src };
        if (hides(shown * coverOf(el, tag, svg, css, box, x, y, layers.slice(0, i)), box)) return null;
        if (tag === 'A' && /\S/.test(s(dom.words(el)))) linkWords = true;
      }
      return null;
    }

    function find(t, x, y) {
      var m = mediaOf(t);
      if (m) return m;
      // A transparent overlay often sits on top of a picture or a video: look through the stack under the finger.
      if (document.elementsFromPoint && typeof x === 'number') {
        var stack = (dom ? dom.docStack(document, x, y) : document.elementsFromPoint(x, y)) || [];
        for (var i = 0; i < stack.length && i < 8; i++) { m = mediaOf(stack[i]); if (m && m.tagName !== 'AUDIO') return m; }
      }
      return null;
    }

    // Whether the person sees the picture the browser names: not one that is hidden, a spacer or a tracking pixel.
    function seen(m) {
      var w = dom.wide(m), h = dom.high(m);
      return !!shownOf(m, dom.css(m)) && !(w > 0 && w <= SPACER && h <= SPACER && imageSrc(m) === dom.current(m));
    }

    // Whether m, which nobody can see yet, is the picture itself: still fading in over its placeholder, or laid over the shown
    // one to zoom into. It then covers all of what is shown and has more pixels. How many a background has can't be read.
    function fuller(m, shown) {
      var a = dom.box(m), b = dom.box(shown);
      return /^https?:\/\//i.test(imageSrc(m)) && dom.wide(m) > (s(dom.tag(shown)).toUpperCase() === 'IMG' ? dom.wide(shown) : SPACER) &&
        a.left <= b.left + 1 && a.top <= b.top + 1 && a.right >= b.right - 1 && a.bottom >= b.bottom - 1;
    }

    // The picture to offer, given the one the browser names (m, or null). One held directly stands. When the look can't be
    // done, nothing says that the person sees any other.
    function better(m, t, x, y) {
      var own = m ? { el: m, src: '' } : null, direct = m && m === mediaOf(t);
      try {
        var clear = m && seen(m);
        if (clear && direct) return own;
        var p = pictureAt(layersAt(x, y), clear ? m : null, x, y);
        return p && m && !clear && fuller(m, p.el) ? own : p;
      } catch (e) { return direct ? own : null; }
    }

    function hitFor(t, x, y) {
      try {
        var m = find(t, x, y), src = '';
        if (dom && typeof x === 'number' && typeof y === 'number' && !isPlayer(m)) {
          var p = better(m, t, x, y);
          if (!p) return null;
          m = p.el; src = p.src;
        } else if (!dom && m && m.tagName === 'IMG' && m !== mediaOf(t)) return null;
        return m ? hitOf(m, src) : null;
      } catch (e) { return null; }
    }

    // What the app is told about a picture or a video. src is the address the look found, '' for the element's own.
    function hitOf(m, src) {
      try {
        var link = m.closest ? m.closest('a[href]') : null;
        var o = { type: TYPE, kind: 'image', src: '', pageUrl: location.href };
        if (isPlayer(m)) {
          o.kind = m.tagName === 'AUDIO' ? 'audio' : 'video';
          o.src = playerSrc(m);
          var poster = o.kind === 'video' ? s(m.getAttribute('poster')) : '';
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

    function drop() { if (timer) { clearTimeout(timer); timer = 0; } down = held = last = null; }

    // What the touch holds: the video it came down on, or what is looked for once, when the touch has become a long press.
    function look() {
      if (down) { var t = down; down = null; held = held || hitFor(t, sx, sy); }
      return held;
    }

    Object.defineProperty(window, '__maglevMediaHit', {
      value: function () { try { last = last || look(); return last ? JSON.stringify(last) : ''; } catch (e) { return ''; } },
      enumerable: false
    });

    // Android WebView fires contextmenu on a long press on most versions; the timer covers the rest.
    document.addEventListener('contextmenu', function (e) {
      try {
        var o = hitFor(e.target, e.clientX, e.clientY) || look();
        if (!o) return;
        last = o;
        e.preventDefault();
        send(o);
      } catch (x) {}
    }, true);

    document.addEventListener('touchstart', function (e) {
      try {
        drop();
        if (!e.touches || e.touches.length !== 1) return;
        sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        down = e.target;
        timer = setTimeout(function () { timer = 0; last = last || look(); if (last) send(last); }, 550);
        var m = find(down, sx, sy);
        if (isPlayer(m)) held = hitOf(m, '');
      } catch (x) {}
    }, { capture: true, passive: true });

    document.addEventListener('touchmove', function (e) {
      try {
        var t = e.touches && e.touches[0];
        if (t && (Math.abs(t.clientX - sx) > 10 || Math.abs(t.clientY - sy) > 10)) drop();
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
