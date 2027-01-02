package com.maglev.engine.browser.filters

/**
 * The JavaScript Maglev puts in pages for element hiding (design: handbook/designs/filter-engine.md, "Cosmetic filtering
 * and scriptlets"). Three pieces:
 *
 *  - [start]: runs at document start in every frame, in the page's world. It asks Maglev for the frame's CSS before
 *    anything else of the page runs and adds it as a constructed stylesheet (a `<style>` element is the fallback). A
 *    constructed stylesheet needs no `documentElement` yet and isn't held back by the page's Content-Security-Policy.
 *  - the hider ([HIDER_BODY]): the generic hider and the procedural filter runner. It runs in an isolated world when
 *    the WebView has one, so the page can't tamper with it, and otherwise inside [start], in the page's world.
 *  - [isolated]: the isolated world's entry, which asks for its data through `maglevHider.postMessage` and gets the
 *    answer on `onmessage`. The answer carries the styles only when [start] got none, or in a blank
 *    frame, where it may not have run. Then this world puts them in.
 *
 * Every page-facing name is short and inside a function: the page can see the bridge object either way.
 */
object CosmeticScripts {
    /** The name of the JavaScript interface on every frame, and the web-message object in the isolated world. */
    const val BRIDGE_NAME = "MaglevFilters"
    const val WORLD_OBJECT = "maglevHider"
    const val WORLD_NAME = "maglev"

    /**
     * The hider. `host` is `{ask(kind, payload, cb), hide(selectors)}`; `r` is the answer for the frame:
     * `{css, procedural, exceptions, generichide}`. `ask("ids", {classes, ids, exceptions}, cb)` calls `cb(selectors)`, or `cb(null)`
     * when the allowance for such questions is used up (model: specs/filter-lists/HiderQuestions.tla). `blankFrame` is the
     * document to work on when it isn't this script's own ([BLANK_FRAMES]).
     */
    private const val HIDER_BODY = """
  var ownDocument = document;
  function Hider(host, r, blankFrame) {
    var document = blankFrame || ownDocument;
    var exceptions = r.exceptions || [], exceptionKey = r.exceptionKey || 0;
    var seenC = {}, seenI = {}, newC = [], newI = [], gTimer = 0;
    // The longest name in the lists is half as long. A page could use one to push a whole batch over the cap on a question.
    var BATCH = 400, NAME = 128;
    // Generic hider: the class and id names the page has, asked for in batches.
    function note(el) {
      if (el.nodeType !== 1) return;
      var id = el.id;
      if (id && typeof id === 'string' && id.length <= NAME && !seenI[id]) { seenI[id] = 1; newI.push(id); }
      var cl = el.classList;
      if (cl) for (var i = 0; i < cl.length; i++) { var c = cl[i]; if (c.length <= NAME && !seenC[c]) { seenC[c] = 1; newC.push(c); } }
    }
    function scan(root) {
      note(root);
      if (root.childElementCount !== 0 && root.querySelectorAll) {
        var all = root.querySelectorAll('[class],[id]');
        for (var i = 0; i < all.length; i++) note(all[i]);
      }
    }
    function flush() {
      gTimer = 0;
      resting = false;
      var c = newC.splice(0, BATCH), n = newI.splice(0, BATCH);
      if (c.length || n.length) {
        var question = { classes: c, ids: n, exceptions: exceptions };
        if (exceptionKey) question.exceptionKey = exceptionKey;
        host.ask('ids', question, function (sel) {
          if (!sel) askLater(c, n);
          else if (sel.length) host.hide(sel);
        });
      }
      if (newC.length || newI.length) later();
    }
    // Feed updates often reuse only names already checked. No batch means no wakeup.
    function later() { if (!gTimer && (newC.length || newI.length)) gTimer = setTimeout(flush, 300); }
    // The frames in a page share an allowance, so one that asks late can find it used up. Its names go back in line, and it
    // asks nothing at all until the ten seconds the allowance is for are over. Every name gets its turn that way, and a
    // page that makes names without end is refused once in that time, not at every pass.
    var AGAIN = 11000, resting = false;
    function askLater(c, n) {
      newC = c.concat(newC);
      newI = n.concat(newI);
      if (resting) return;
      resting = true;
      if (gTimer) clearTimeout(gTimer);
      gTimer = setTimeout(flush, AGAIN);
    }

    // Procedural filters and filters with an action.
    var procs = [];
    for (var p = 0; p < (r.procedural || []).length; p++) {
      try { procs.push(JSON.parse(r.procedural[p])); } catch (e) {}
    }
    function regexOf(arg) {
      var m = /^\/(.+)\/([imsu]*)$/.exec(arg);
      try { return m ? new RegExp(m[1], m[2]) : null; } catch (e) { return null; }
    }
    function textTest(arg) {
      var re = regexOf(arg);
      return re ? function (text) { return re.test(text); } : function (text) { return text.indexOf(arg) !== -1; };
    }
    function unquote(s) { s = s.trim(); return /^(["']).*\1$/.test(s) ? s.slice(1, -1) : s; }
    function nameValue(arg) {
      var eq = arg.indexOf('=');
      return eq < 0 ? [unquote(arg), null] : [unquote(arg.slice(0, eq)), unquote(arg.slice(eq + 1))];
    }
    function globRe(s) {
      var re = regexOf(s);
      if (re) return re;
      try { return new RegExp('^' + s.replace(/[.+?^()|[\]\\{}$]/g, '\\$&').replace(/\*/g, '.*') + '$'); } catch (e) { return null; }
    }
    // Arguments are constant for the life of this filter. Compile once when a selector first has candidates.
    // regexOf accepts no global or sticky flag, so a test never carries a cursor to the next element.
    function elementTest(type, arg) {
      if (type === 'has-text') {
        var matches = textTest(arg);
        return function (el) { return matches(el.textContent || ''); };
      }
      if (type === 'matches-attr') {
        var nv = nameValue(arg), nr = globRe(nv[0]), vr = nv[1] === null ? null : globRe(nv[1]);
        return function (el) {
          var names = el.getAttributeNames();
          for (var i = 0; i < names.length; i++) {
            if (nr.test(names[i]) && (vr === null || vr.test(el.getAttribute(names[i])))) return true;
          }
          return false;
        };
      }
      var c = arg.indexOf(':');
      if (c < 0) return function () { return false; };
      var prop = arg.slice(0, c).trim(), re = globRe(arg.slice(c + 1).trim());
      var pseudo = type === 'matches-css-before' ? '::before' : type === 'matches-css-after' ? '::after' : null;
      return function (el) { return !!re && re.test(getComputedStyle(el, pseudo).getPropertyValue(prop)); };
    }
    function splitHead(s) {
      var depth = 0, quote = '';
      for (var i = 0; i < s.length; i++) {
        var ch = s.charAt(i);
        if (ch === '\\') { i++; continue; }
        if (quote) { if (ch === quote) quote = ''; continue; }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === '[' || ch === '(') { depth++; continue; }
        if (ch === ']' || ch === ')') { if (depth) depth--; continue; }
        if (!depth && (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '>' || ch === '+' || ch === '~')) {
          var tail = s.slice(i);
          return [s.slice(0, i), tail.trim() ? tail : ''];
        }
      }
      return [s, ''];
    }
    function within(els, sel) {
      if (!els.length || !sel || !sel.trim()) return [];
      var out = [], seen = new Set();
      function add(el) { if (el && !seen.has(el)) { seen.add(el); out.push(el); } }
      var parts, head, tail;
      if (/^\s*\+/.test(sel)) {
        parts = splitHead(sel.replace(/^\s*\+\s*/, ''));
        head = parts[0]; tail = parts[1];
        if (!head) return [];
        for (var i = 0; i < els.length; i++) {
          var sib = els[i].nextElementSibling;
          if (sib) { try { if (sib.matches(head)) add(sib); } catch (e) {} }
        }
        return tail && out.length ? within(out, tail) : out;
      }
      if (/^\s*~/.test(sel)) {
        parts = splitHead(sel.replace(/^\s*~\s*/, ''));
        head = parts[0]; tail = parts[1];
        if (!head) return [];
        for (var j = 0; j < els.length; j++) {
          for (var cur = els[j].nextElementSibling; cur; cur = cur.nextElementSibling) {
            try { if (cur.matches(head)) add(cur); } catch (e) {}
          }
        }
        return tail && out.length ? within(out, tail) : out;
      }
      if (/^\s*>/.test(sel) || /^\s/.test(sel)) {
        for (var k = 0; k < els.length; k++) {
          try {
            var f = els[k].querySelectorAll(':scope ' + sel);
            for (var n = 0; n < f.length; n++) add(f[n]);
          } catch (e) {}
        }
        return out;
      }
      parts = splitHead(sel);
      head = parts[0]; tail = parts[1];
      if (!head) return [];
      for (var p = 0; p < els.length; p++) {
        try { if (els[p].matches(head)) add(els[p]); } catch (e) {}
      }
      return tail && out.length ? within(out, tail) : out;
    }
    function find(f) {
      var els = null, ops = f.selector || [];
      for (var i = 0; i < ops.length; i++) {
        var t = ops[i].type, a = ops[i].arg;
        if (t === 'css-selector') {
          try {
            if (els === null) {
              a = a.trim();
              els = a ? Array.prototype.slice.call(document.querySelectorAll(a)) : [];
            } else {
              els = within(els, a);
            }
          } catch (e) { return []; }
        } else if (t === 'xpath') {
          var roots = els === null ? [document] : els, xs = [];
          for (var m = 0; m < roots.length; m++) {
            try {
              var snap = document.evaluate(a, roots[m], null, 7, null);
              for (var q = 0; q < snap.snapshotLength; q++) {
                var node = snap.snapshotItem(q);
                if (node && node.nodeType === 1) xs.push(node);
              }
            } catch (e) {}
          }
          els = xs;
        } else if (t === 'matches-path') {
          if (!ops[i].test) ops[i].test = textTest(a);
          if (!ops[i].test(location.pathname + location.search)) return [];
        } else if (els === null) return [];
        else if (t === 'has-text' || t === 'matches-attr' || t === 'matches-css' || t === 'matches-css-before' || t === 'matches-css-after') {
          if (!els.length) return [];
          if (!ops[i].test) ops[i].test = elementTest(t, a);
          els = els.filter(ops[i].test);
        } else if (t === 'min-text-length') els = els.filter(function (e) { return (e.textContent || '').length >= +a; });
        else if (t === 'upward') {
          var n = /^\d+$/.test(a) ? +a : 0, up = [];
          for (var k = 0; k < els.length; k++) {
            var u = els[k];
            if (n) { for (var s = 0; s < n && u; s++) u = u.parentElement; }
            else { try { u = els[k].parentElement && els[k].parentElement.closest(a); } catch (e) { u = null; } }
            if (u) up.push(u);
          }
          els = up;
        } else return [];
      }
      return els || [];
    }
    function sameStyle(a, b) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) {
        var p = a[i];
        if (a.getPropertyValue(p) !== b.getPropertyValue(p) || a.getPropertyPriority(p) !== b.getPropertyPriority(p)) return false;
      }
      return true;
    }
    // The browser's own parser works out what a filter's text changes, on an element that is in no page: a plain value
    // doesn't undo an !important one, and a style that is there already isn't written again on every pass, however the
    // list spells it. The parser moves a name that comes twice to the end, so two filters on one element would take turns
    // writing their own order if the texts were compared.
    var probe = null;
    function applyStyle(el, cssText) {
      if (!cssText || !el.style) return;
      if (!probe) probe = document.createElementNS('http://www.w3.org/1999/xhtml', 'div');
      probe.style.cssText = el.style.cssText + ';' + cssText;
      if (!sameStyle(probe.style, el.style)) el.style.cssText = probe.style.cssText;
    }
    function apply(f, els) {
      var act = f.action;
      for (var i = 0; i < els.length; i++) {
        var e = els[i];
        if (!act) {
          if (e.style.getPropertyValue('display') !== 'none' || e.style.getPropertyPriority('display') !== 'important') {
            e.style.setProperty('display', 'none', 'important');
          }
        }
        else if (act.type === 'remove') e.remove();
        else if (act.type === 'style') applyStyle(e, act.arg);
        else if (act.type === 'remove-attr') e.removeAttribute(act.arg);
        else if (act.type === 'remove-class') { if (e.classList.contains(act.arg)) e.classList.remove(act.arg); }
      }
    }
    // A run that is slow backs off, so a heavy page isn't made heavier by the filters.
    var pTimer = 0, pIdle = 0, gap = 250;
    function cancelProcs() {
      if (pTimer) { clearTimeout(pTimer); pTimer = 0; }
      if (pIdle) {
        if (typeof cancelIdleCallback === 'function') cancelIdleCallback(pIdle);
        pIdle = 0;
      }
    }
    function runProcs() {
      pTimer = 0;
      pIdle = 0;
      var t0 = Date.now();
      // Keep outstanding page records. Our own class and element removals must not start another pass.
      if (watcher && watcher.takeRecords) {
        var pending = watcher.takeRecords();
        if (pending.length) changed(pending);
      }
      if (watcher) watcher.disconnect();
      try {
        // A later selector can depend on what the previous one removed.
        for (var i = 0; i < procs.length; i++) {
          try { apply(procs[i], find(procs[i])); } catch (e) {}
        }
      } finally { if (watcher) observe(); }
      var spent = Date.now() - t0;
      if (spent > 40) gap = Math.min(gap * 2, 4000);
    }
    function laterProcs() {
      if (!procs.length || pTimer || pIdle) return;
      pTimer = setTimeout(function () {
        pTimer = 0;
        if (typeof requestIdleCallback === 'function') pIdle = requestIdleCallback(runProcs, { timeout: 100 });
        else runProcs();
      }, gap);
    }

    if (r.generichide && !procs.length) return;
    var watcher;
    function changed(list) {
        if (!r.generichide) {
          var roots;
          for (var i = 0; i < list.length; i++) {
            var m = list[i];
            if (m.type === 'attributes') { note(m.target); }
            else for (var j = 0; j < m.addedNodes.length; j++) {
              var added = m.addedNodes[j];
              if (added.nodeType !== 1) continue;
              if (!roots) roots = new Set();
              roots.add(added);
            }
          }
          // A parent and its new children can arrive in either order. Use the final tree so moved nodes
          // still get scanned. Very deep nesting falls back to an extra scan instead of an unbounded walk.
          if (roots) roots.forEach(function (el) {
            var parent = el.parentNode;
            for (var depth = 0; parent && depth < 32; depth++, parent = parent.parentNode) {
              if (roots.has(parent)) return;
            }
            scan(el);
          });
          later();
        }
        for (var k = 0; procs.length && k < list.length; k++) {
          var change = list[k];
          if (change.type !== 'attributes' || change.oldValue !== change.target.getAttribute(change.attributeName)) {
            laterProcs();
            break;
          }
        }
    }
    function observe() {
      var root = document.documentElement;
      if (!root) return false;
      if (!watcher) watcher = new MutationObserver(changed);
      watcher.observe(root, { childList: true, subtree: true, attributes: true, attributeOldValue: procs.length > 0, attributeFilter: ['class', 'id'] });
      return true;
    }
    // At once only when the page is parsed: before that there is little to find, and a phone has the most to do.
    function begin(parsed) {
      if (!r.generichide) {
        if (document.documentElement) scan(document.documentElement);
        later();
      }
      if (!procs.length) return;
      if (parsed) { cancelProcs(); runProcs(); } else laterProcs();
    }
    if (!observe()) {
      var w = new MutationObserver(function () { if (observe()) { w.disconnect(); begin(false); } });
      w.observe(document, { childList: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { begin(true); }, { once: true });
    else begin(true);
  }
"""

    /**
     * The address a frame is looked up with. A blank frame (`about:blank`, `srcdoc`, `blob:`) has none, so it goes by the
     * page that wrote it. The frame works that out itself: Maglev only knows the page the WebView shows, which is not the
     * parent of a frame inside an ad and may still be the page before. A sandboxed blank frame may read neither its parent
     * nor an origin of its own, but the browser names its parent in `ancestorOrigins`. A `data:` frame sends its scheme only:
     * it belongs to no site, and the whole of it can be longer than a question may be.
     */
    private const val FRAME_ADDRESS = """
  function frameAddress() {
    var web = /^https?:/i, w = window, u = location.href;
    if (web.test(u) || window.top === window) return u;
    if (!/^(about|blob):/i.test(u)) return location.protocol;
    try {
      while (!web.test(u) && w.parent !== w) { w = w.parent; u = w.location.href; }
    } catch (e) {}
    if (web.test(u)) return u;
    var o = self.origin;
    if (!web.test(o)) o = (location.ancestorOrigins || [])[0];
    return web.test(o) ? o + '/' : location.protocol;
  }
"""

    /** Adds CSS to the document, or to that of a blank frame in it: a constructed stylesheet, or a `<style>` element where those aren't available. */
    private const val SHEET = """
  var pageDocument = document;
  function adoptSheet(css, blankFrame) {
    var document = blankFrame || pageDocument;
    // A document takes only sheets made in its own window.
    var s = blankFrame ? new blankFrame.defaultView.CSSStyleSheet() : new CSSStyleSheet();
    if (css) s.replaceSync(css);
    document.adoptedStyleSheets = document.adoptedStyleSheets.concat([s]);
    return s;
  }
  function addStyle(css, document) {
    var st = document.createElement('style');
    st.textContent = css;
    var add = function () { var h = document.head || document.documentElement; if (h) { h.appendChild(st); return true; } return false; };
    if (!add()) { var w = new MutationObserver(function () { if (add()) w.disconnect(); }); w.observe(document, { childList: true }); }
    return st;
  }
  function addSheet(css, blankFrame) {
    if (!css) return;
    try { adoptSheet(css, blankFrame); }
    catch (e) { addStyle(css, blankFrame || pageDocument); }
  }
  function ruleOf(selector) { return selector + '{display:none!important}'; }
  function rulesOf(list) {
    var out = [];
    for (var i = 0; i < list.length; i++) out.push(ruleOf(list[i]));
    return out.join('\n');
  }
  function genericSheet(blankFrame) {
    var document = blankFrame || pageDocument;
    var sheet = null, style = null, applied = new Set();
    return function (selectors) {
      var fresh = selectors.filter(function (sel) {
        if (applied.has(sel)) return false;
        applied.add(sel);
        return true;
      });
      if (!fresh.length) return;
      if (!sheet && !style) {
        try { sheet = adoptSheet('', blankFrame); }
        catch (e) { style = addStyle('', document); }
      }
      if (sheet) {
        // Append only new rules. Unsupported selectors must leave the rest of the batch intact.
        for (var i = 0; i < fresh.length; i++) {
          try { sheet.insertRule(ruleOf(fresh[i]), sheet.cssRules.length); } catch (e) {}
        }
      } else {
        style.appendChild(document.createTextNode(rulesOf(fresh) + '\n'));
      }
    };
  }
"""

    /**
     * Scriptlets run first thing, in the page's world, before the page's own scripts. `eval` goes through the page's
     * Content-Security-Policy: a page that forbids it (and inline scripts) runs without scriptlets. Maglev is told then, and
     * only then the isolated world gets its copies of the storage rules: a second run would undo what the page wrote since.
     */
    private const val SCRIPTLETS = """
    if (r.script) {
      var ran = false;
      try { (0, eval)(r.script); ran = true; } catch (e) {
        try {
          var sc = document.createElement('script');
          // Emptied by its own last line, so one that the policy stopped still holds its text.
          sc.textContent = r.script + 'document.currentScript.textContent = "";';
          (document.head || document.documentElement).appendChild(sc);
          ran = !sc.textContent;
          sc.remove();
        } catch (e2) {}
      }
      if (!ran) try { b.scriptsRefused(frameAddress()); } catch (e) {}
    }
"""

    /**
     * Requests WebView never shows to `shouldInterceptRequest`: a page's own `WebSocket`, and `navigator.sendBeacon`
     * (a keep-alive load that may not pass through it either; asking costs one yes/no, so it is covered, not assumed).
     * Each asks Maglev, which answers only true or false.
     *
     * A blocked socket fails the way it does under a desktop blocker: the constructor still returns a real WebSocket, so
     * `instanceof`, `WebSocket.OPEN` and the prototype keep working, and it ends with `error` then `close`. That socket
     * is aimed at a closed local port, so nothing leaves the phone, and `url` still reads as what the page asked for.
     * A blocked beacon returns false, which is what a refused one returns.
     */
    private const val SOCKETS = """
    try {
      var NativeSocket = window.WebSocket;
      if (NativeSocket && typeof b.blockSocket === 'function') {
        window.WebSocket = new Proxy(NativeSocket, {
          construct: function (target, args, newTarget) {
            var asked = null, blocked = false;
            // A newer WebView also takes http: and relative addresses and opens them as sockets.
            try { asked = String(new URL(String(args[0]), document.baseURI)).replace(/^http/i, 'ws'); } catch (e) {}
            if (asked !== null && /^wss?:/i.test(asked)) {
              try { blocked = b.blockSocket(asked); } catch (e) {}
            }
            if (!blocked) return Reflect.construct(target, args, newTarget);
            var dead = Reflect.construct(target, ['ws://127.0.0.1:1/'].concat(args.slice(1)), newTarget);
            try { Object.defineProperty(dead, 'url', { value: asked, configurable: true }); } catch (e) {}
            return dead;
          }
        });
      }
    } catch (e) {}
    try {
      var nativeBeacon = window.Navigator && Navigator.prototype.sendBeacon;
      if (nativeBeacon && typeof b.blockBeacon === 'function') {
        Navigator.prototype.sendBeacon = new Proxy(nativeBeacon, {
          apply: function (target, self, args) {
            var blocked = false;
            try { blocked = b.blockBeacon(String(new URL(String(args[0]), document.baseURI))); } catch (e) {}
            return blocked ? false : Reflect.apply(target, self, args);
          }
        });
      }
    } catch (e) {}
"""

    /**
     * A blocked frame is answered with an empty transparent page, so no error box can show. Where the page can tell which
     * `<iframe src>` was refused, it also collapses that frame: each iframe the page has (swept once at start) or adds is
     * checked with the same yes/no as the network check. Addresses resolve against the document's base URL, as the
     * browser does.
     */
    private const val FRAMES = """
    try {
      if (typeof b.blockFrame === 'function') {
        var checkedFrames = new WeakMap();
        // A frame this script hid keeps the inline display it had (and its priority) in data-maglev-hid, so a page that
        // later points the frame at an allowed address, or drops its src, gets the frame back as the page had it.
        var collapseFrame = function (f) {
          var s = f.getAttribute('src');
          if (checkedFrames.get(f) === s) return;
          checkedFrames.set(f, s);
          var refused = false;
          try {
            if (s) {
              var u = String(new URL(s, document.baseURI));
              refused = /^https?:/i.test(u) && b.blockFrame(u);
            }
          } catch (e) {}
          var kept = f.getAttribute('data-maglev-hid');
          if (refused) {
            if (kept === null) {
              f.setAttribute('data-maglev-hid', f.style.getPropertyValue('display') + '|' + f.style.getPropertyPriority('display'));
              f.style.setProperty('display', 'none', 'important');
            }
          } else if (kept !== null) {
            var cut = kept.lastIndexOf('|');
            var was = kept.slice(0, cut);
            f.removeAttribute('data-maglev-hid');
            if (was) f.style.setProperty('display', was, kept.slice(cut + 1));
            else f.style.removeProperty('display');
          }
        };
        var sweepFrames = function (root) {
          if (root.nodeType !== 1) return;
          if (root.localName === 'iframe' || root.localName === 'frame') collapseFrame(root);
          if (!root.firstElementChild) return;
          var inner = root.querySelectorAll('iframe[src],frame[src]');
          for (var i = 0; i < inner.length; i++) collapseFrame(inner[i]);
        };
        new MutationObserver(function (list) {
          for (var i = 0; i < list.length; i++) {
            var m = list[i];
            if (m.type === 'attributes') {
              var target = m.target;
              if (target.localName === 'iframe' || target.localName === 'frame') collapseFrame(target);
            } else for (var j = 0; j < m.addedNodes.length; j++) sweepFrames(m.addedNodes[j]);
          }
        }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
        // Frames parsed before this script's observer existed are checked once now.
        if (document.documentElement) sweepFrames(document.documentElement);
      }
    } catch (e) {}
"""

    /**
     * The start script, registered with `addDocumentStartJavaScript` (or run by `evaluateJavascript` on a WebView without
     * it). [withHider] puts the hider in the page's world; it is false when an isolated world carries it instead.
     * [once] guards against running twice in one document, which only the `evaluateJavascript` route can do.
     */
    fun start(withHider: Boolean, once: Boolean): String = buildString {
        append("(function(){\n  try {\n")
        if (once) append("    if (window.__mgfOnce) return; window.__mgfOnce = 1;\n")
        append("    var b = window.$BRIDGE_NAME;\n")
        append("    if (!b || typeof b.forUrl !== 'function') return;\n")
        append("    var top = false; try { top = window.top === window; } catch (e) {}\n")
        append("  ")
        append(FRAME_ADDRESS)
        append("    var r = JSON.parse(b.forUrl(frameAddress(), top));\n")
        // An empty answer ({}: blocking is off for the page, or nothing is ready) carries no `generichide`.
        append("    if (!r || typeof r.generichide !== 'boolean') return;\n")
        append("  ")
        append(SHEET)
        append("    if (r.css && r.css.length) addSheet(rulesOf(r.css));\n")
        append(SCRIPTLETS)
        append(SOCKETS)
        append(FRAMES)
        if (withHider) {
            append(HIDER_BODY)
            append(
                """
    if ((r.procedural && r.procedural.length) || !r.generichide) Hider({
      hide: genericSheet(),
      ask: function (kind, payload, cb) {
        try { var a = JSON.parse(b.hiddenIds(JSON.stringify(payload.classes), JSON.stringify(payload.ids), JSON.stringify(payload.exceptions))); cb(a.again ? null : a.selectors || []); } catch (e) {}
      }
    }, r);
"""
            )
        }
        append("  } catch (e) {}\n})();\n")
    }

    /**
     * The blank frames in the page that neither of Maglev's scripts reaches. WebView sends the scripts to a new frame by a
     * message, and the empty document a frame begins with is there before that message; `document.open()` keeps it. In a
     * sandbox without scripts the isolated world runs, but WebView binds no message object there. So the isolated world of
     * the page around puts the styles in and runs the hider on their documents. `rules(cb)` gives the page's own rules,
     * which are a blank frame's too, and `ask` is the hider's question, counted with the frames. Scriptlets and socket
     * checks don't get in this way.
     *
     * A frame on its way to a web address is left alone, and so is one the page may not read.
     */
    private const val BLANK_FRAMES = """
  function tendBlankFrames(rules, ask) {
    var watched = new WeakSet(), dressed = new WeakSet(), styles = null;
    function dress(doc) {
      var root = doc.documentElement;
      if (!root || dressed.has(root)) return;
      dressed.add(root);
      rules(function (m) {
        // The same for every frame, and up to 4000 selectors long.
        if (styles === null) styles = rulesOf(m.css || []);
        addSheet(styles, doc);
        if ((m.procedural && m.procedural.length) || m.generichide === false) {
          Hider({ hide: genericSheet(doc), ask: ask }, m, doc);
        }
      });
    }
    // mute: a frame around this one may run no script, so this one may not either.
    function look(frame, mute) {
      var doc = null;
      try { doc = frame.contentDocument; } catch (e) {}
      if (!doc || watched.has(doc)) return;
      if (frame.hasAttribute('sandbox') && !frame.sandbox.contains('allow-scripts')) mute = true;
      if (frame.hasAttribute('srcdoc') && !mute) return;
      // document.open() gives the frame the address of the page that called it, without the part from # on.
      if (/^about:/i.test(doc.URL) || doc.URL.split('#')[0] === document.URL.split('#')[0]) watch(doc, mute);
    }
    function watch(doc, mute) {
      watched.add(doc);
      function sweep(node) {
        if (node.nodeType !== 1) return;
        if (node.firstElementChild) {
          var inner = node.querySelectorAll('iframe');
          for (var i = 0; i < inner.length; i++) checkFrame(inner[i]);
        }
        if (node.localName === 'iframe') checkFrame(node);
      }
      function checkFrame(frame) {
        var src = frame.getAttribute('src');
        if (!src || /^(about|javascript):/i.test(src)) look(frame, mute);
      }
      new MutationObserver(function (list) {
        // document.open() takes the listeners off as well. Adding one that is still there does nothing.
        if (doc !== document) { doc.addEventListener('load', onLoad, true); dress(doc); }
        for (var i = 0; i < list.length; i++) for (var j = 0; j < list[i].addedNodes.length; j++) sweep(list[i].addedNodes[j]);
      }).observe(doc, { childList: true, subtree: true });
      function onLoad(e) { if (e.target && e.target.localName === 'iframe') look(e.target, mute); }
      doc.addEventListener('load', onLoad, true);
      if (doc !== document) dress(doc);
      if (doc.documentElement) sweep(doc.documentElement);
    }
    watch(document, false);
  }
"""

    /**
     * What the isolated world runs of `script_calls`, without `eval`, so a page whose Content-Security-Policy forbids the
     * scriptlets gets these four all the same. Each does what uBO's own does for a list that isn't trusted:
     *
     *  - A call doesn't say which list it came from, so a storage item is only ever set to a value uBO lets any list write.
     *    A free value could sign someone in or change a site's settings.
     *  - `remove-attr` starts with the page, at `interactive` or at `complete`, and looks again only for `stay` and
     *    `quitAfter`. `remove-class` watches until the page has loaded, or for good with `stay`. One thing differs: a plain
     *    `remove-attr` runs a second time when the page is parsed, because the answer comes here at no fixed moment.
     *  - A storage rule with an option (`reload`) is left to the page's world.
     *
     * Adapted from uBlock Origin 1.77.4 (https://github.com/gorhill/uBlock), Copyright (C) 2019-present Raymond Hill,
     * GPL-3.0-or-later. Changed for Maglev on 2026-12-25. The values, the pattern rule and the timing are uBO's, from
     * attribute.js, cookie.js, localstorage.js and safe-self.js in src/js/resources; the code around them is Maglev's.
     */
    private const val ISOLATED_SCRIPTLETS = """
  function runIsolatedCalls(calls) {
    var REMOVE = String.fromCharCode(36) + 'remove' + String.fromCharCode(36);
    var SAFE = ['', 'undefined', 'null', '{}', '[]', '""',
      'accept', 'reject', 'accepted', 'rejected', 'notaccepted', 'allow', 'disallow', 'deny', 'allowed', 'denied',
      'approved', 'disapproved', 'checked', 'unchecked', 'dismiss', 'dismissed', 'enable', 'disable', 'enabled', 'disabled',
      'essential', 'nonessential', 'forbidden', 'forever', 'hide', 'hidden', 'necessary', 'required', 'ok', 'on', 'off',
      'true', 't', 'false', 'f', 'yes', 'y', 'no', 'n', 'all', 'none', 'functional', 'granted', 'done', 'decline',
      'declined', 'closed', 'next', 'mandatory', 'disagree', 'agree', 'set', 'unset', 'given'];
    function isSafe(value) {
      var v = value.toLowerCase();
      if (v.length > 2 && v.charAt(0) === '"' && v.charAt(v.length - 1) === '"') v = v.slice(1, -1);
      if (SAFE.indexOf(v) !== -1) return true;
      var digits = v.charAt(0) === '-' ? v.slice(1) : v;
      return digits !== '' && !/[^0-9]/.test(digits) && +digits <= 32767;
    }
    function keyTest(key) {
      var end = key.lastIndexOf('/'), flags = key.slice(end + 1);
      if (key.charAt(0) !== '/' || end < 2 || /[^gimsu]/.test(flags)) return function (k) { return k === key; };
      // Without g: it makes a test start where the last one stopped, and skip keys.
      var re = new RegExp(key.slice(1, end), flags.replace('g', ''));
      return function (k) { return re.test(k); };
    }
    function setItem(which, key, value) {
      // Reading the store throws in a frame that may have none, and so does a broken pattern: nothing is changed then.
      try {
        var store = window[which];
        if (value === REMOVE) {
          var matches = keyTest(key), gone = [];
          for (var i = 0; i < store.length; i++) if (matches(store.key(i))) gone.push(store.key(i));
          for (var j = 0; j < gone.length; j++) store.removeItem(gone[j]);
          return;
        }
        if (value === 'emptyArr') value = '[]';
        else if (value === 'emptyObj') value = '{}';
        if (isSafe(value) && store.getItem(key) !== value) store.setItem(key, value);
      } catch (e) {}
    }
    function clean(job) {
      var nodes = [];
      try { nodes = document.querySelectorAll(job.sel); } catch (e) {}
      for (var i = 0; i < nodes.length; i++) {
        // One try for each: a form with a field called removeAttribute hides its own method.
        try {
          for (var j = 0; j < job.tokens.length; j++) {
            if (job.attr) nodes[i].removeAttribute(job.tokens[j]);
            else nodes[i].classList.remove(job.tokens[j]);
          }
        } catch (e) {}
      }
    }
    var STAGES = { loading: 1, interactive: 2, complete: 3 };
    function at(stage, run) {
      if (STAGES[document.readyState] >= STAGES[stage]) { run(); return; }
      var onChange = function () {
        if (STAGES[document.readyState] < STAGES[stage]) return;
        document.removeEventListener('readystatechange', onChange, true);
        run();
      };
      document.addEventListener('readystatechange', onChange, true);
    }
    function start(job) {
      clean(job);
      if (job.attr && !job.stay && !job.quit) { at('interactive', function () { clean(job); }); return; }
      var timer = 0;
      var watch = new MutationObserver(function () {
        if (!timer) timer = setTimeout(function () { timer = 0; clean(job); }, 50);
      });
      watch.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: job.attr ? job.tokens : ['class'] });
      if (job.quit) setTimeout(function () { watch.disconnect(); }, job.quit * 1000);
      else if (!job.stay) at('complete', function () { clean(job); watch.disconnect(); });
    }
    function addJob(attr, a) {
      var tokens = a[0].split(/\s*\|\s*/).filter(Boolean), sel = a[1] || '', when = a[2] || '';
      if (!tokens.length) return;
      var quit = a.indexOf('quitAfter', 3);
      var job = {
        attr: attr, tokens: tokens, stay: /\bstay\b/.test(when), quit: quit > 0 ? +a[quit + 1] || 0 : 0,
        sel: tokens.map(function (t) {
          var part = attr ? '[' + CSS.escape(t) + ']' : '.' + CSS.escape(t);
          return attr && sel.indexOf(part) !== -1 ? sel : sel + part;
        }).join(',')
      };
      at(/\b(complete|idle)\b/.test(when) ? 'complete' : /\b(interactive|end)\b/.test(when) ? 'interactive' : 'loading', function () { start(job); });
    }
    for (var i = 0; i < calls.length; i++) {
      var a = (calls[i].args || []).map(String);
      if (!a[0]) continue;
      switch (calls[i].name) {
        case 'removeAttr': addJob(true, a); break;
        case 'removeClass': addJob(false, a); break;
        case 'setLocalStorageItem': if (a.length < 3) setItem('localStorage', a[0], a[1] || ''); break;
        case 'setSessionStorageItem': if (a.length < 3) setItem('sessionStorage', a[0], a[1] || ''); break;
      }
    }
  }
"""

    /**
     * The isolated world's script. It asks for the frame's data and builds the hider on the answer. When Maglev has none yet
     * (`again`), it asks three times more, the last time after the allowance's window has passed. Replies to `ids` carry the
     * request number `n` the question had.
     */
    fun isolated(): String = buildString {
        append("(function(){\n  try {\n    var h = window.$WORLD_OBJECT;\n    if (!h) return;\n")
        append(FRAME_ADDRESS)
        append(SHEET)
        append(HIDER_BODY)
        append(BLANK_FRAMES)
        append(ISOLATED_SCRIPTLETS)
        append(
            """
    var waiting = {}, seq = 0, started = false;
    // borrowed: a blank frame's address is that of the page that wrote it, so what Maglev noted of it says nothing of this frame.
    var page = frameAddress(), borrowed = page !== location.href, waits = [1000, 4000, 11000];
    function init() { h.postMessage(JSON.stringify({ t: 'init', borrowed: borrowed, url: page })); }
    var askIds = function (kind, data, cb) {
      var n = ++seq;
      var payload = { t: 'ids', n: n, frame: !!data.frame, classes: data.classes, ids: data.ids, exceptions: data.exceptions };
      if (data.exceptionKey) payload.exceptionKey = data.exceptionKey;
      var exceptions = payload.exceptions;
      if (payload.exceptionKey) delete payload.exceptions;
      waiting[n] = function receive(m) {
        if (m.missingExceptions && payload.exceptionKey && !payload.exceptions) {
          payload.exceptions = exceptions;
          waiting[n] = receive;
          h.postMessage(JSON.stringify(payload));
          return;
        }
        cb(m.again ? null : m.selectors || []);
      };
      h.postMessage(JSON.stringify(payload));
    };
    // WebView takes this script's questions for the page's own, so those for a blank frame say what they are.
    var askIdsForFrame = function (kind, payload, cb) { payload.frame = true; askIds(kind, payload, cb); };
    // The rules for the blank frames in this page, asked for once, when the first one is found. "borrowed" has Maglev send
    // the styles as well: what it gave this page's start script never got into those frames.
    var frameRules = null, inLine = [], frameWaits = waits.slice();
    function askFrameRules() { h.postMessage(JSON.stringify({ t: 'init', borrowed: true, url: page })); }
    var rulesForFrames = function (cb) {
      if (frameRules) { cb(frameRules); return; }
      if (inLine.push(cb) === 1) askFrameRules();
    };
    h.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.t === 'init' && started) {
        if (frameRules) return;
        if (m.again && frameWaits.length) { setTimeout(askFrameRules, frameWaits.shift()); return; }
        frameRules = m;
        inLine.splice(0).forEach(function (cb) { cb(m); });
      } else if (m.t === 'init') {
        if (m.again && waits.length) { setTimeout(init, waits.shift()); return; }
        started = true;
        if (m.css && m.css.length) addSheet(rulesOf(m.css));
        if ((m.procedural && m.procedural.length) || m.generichide === false) {
          Hider({ hide: genericSheet(), ask: askIds }, m);
        }
        // An answer without this one means that blocking is off here.
        if (typeof m.generichide === 'boolean') tendBlankFrames(rulesForFrames, askIdsForFrame);
        // Last, and on its own: whatever a page does to these, its ads are hidden.
        if (m.script_calls) { try { runIsolatedCalls(m.script_calls); } catch (e) {} }
      } else if (m.t === 'ids' && waiting[m.n]) {
        var cb = waiting[m.n]; delete waiting[m.n]; cb(m);
      }
    };
    // Longer than the part Maglev looks a page up by, and far below what a message may hold.
    page = page.slice(0, 4096);
    init();
"""
        )
        append("  } catch (e) {}\n})();\n")
    }
}
