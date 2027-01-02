package com.maglev.engine.browser

import java.util.UUID

/**
 * Hands the text of a playlist that the page's own scripts read to [StreamSniff]. A playlist can arrive as a blob:
 * address, as the answer to a form, from a service worker or under an address that works only once. Its type can say
 * anything and the browser's list of loads names no content, so the answer the page already has is the only proof, and
 * asking again could use the address up.
 *
 * The script runs in the page's own world, because only there an answer can be read without a second request. It sends
 * nothing to the app. It fires an event with a random name on the document, and the script in Maglev's isolated world
 * picks that up, judges the text, and reports it for its own frame and document. So the page finds no object of
 * Maglev's. It could still hand over a made-up text if it ever learned the name, so nothing in it is trusted: see
 * MaglevBrowserView.onNamedPlaylist for what an address has to pass.
 *
 * What the page gets is its own: the same promise, answer object and errors. The look works on a clone, taken when the
 * page starts to read, and only when type and size allow a playlist. It stops after the first bytes unless those are a
 * playlist's, and after [MAX_TEXT] bytes in any case. An answer of unknown size that is read piece by piece is left alone.
 * Requests, what they send and their headers are never read.
 *
 * A page that looks for it can tell: a wrapped function prints as native code without its name, and an error thrown
 * in one has one more line in its trace. So it stays out of pages and frames that look like a robot check, and out of
 * sign-in tabs (MaglevBrowserView.installPageAnswers).
 */
internal object PageAnswers {
    /** The one switch. Off, nothing is put into the page and everything else works as before. */
    const val ON = true

    /** New for each start of the app, and never written anywhere a page can read. */
    val EVENT: String = "m" + UUID.randomUUID().toString().replace("-", "")

    /** Bytes read of one playlist. The qualities of a film and the proof that it is a playlist both fit. */
    const val MAX_TEXT = 65536

    /** An answer longer than this is no playlist. */
    private const val MAX_SIZE = 5242880

    /** Answers looked at, and playlists handed over, for one document. */
    private const val MAX_LOOKS = 500
    private const val MAX_GIVEN = 32

    /** Width times height, in the page's own pixels. A check box takes up to 304 by 78, the smallest player about 320 by 180. */
    private const val MIN_FRAME = 25000

    val SCRIPT = """
(function(){
  'use strict';
  try {
    // A robot check compares the browser's functions with what it knows, so the script stays out of the two places where
    // one runs: a page that was refused, and a frame too small for a picture. A frame without a size is asked again once
    // it has one, because players wait in hidden frames too.
    var way = performance.getEntriesByType('navigation')[0], answer = way ? way.responseStatus : 0;
    if (answer === 403 || answer === 429 || answer === 503) return;
    // All of it is taken before page code runs, and called in a way that later changes by the page can't reach. Strict
    // mode and objects without a prototype keep the page from getting at a function of this script through a call of its own.
    var apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, Wrap = Proxy;
    var doc = document, Fired = CustomEvent, Text = TextDecoder, Bytes = Uint8Array, wait = setTimeout, calm = clearTimeout;
    var R = Response.prototype, X = XMLHttpRequest.prototype, F = Blob.prototype;
    var fire = EventTarget.prototype.dispatchEvent, listen = EventTarget.prototype.addEventListener, unlisten = EventTarget.prototype.removeEventListener;
    var then = Promise.prototype.then, header = Headers.prototype.get, decode = Text.prototype.decode, cut = Bytes.prototype.subarray;
    var clone = R.clone, open = ReadableStream.prototype.getReader, read = ReadableStreamDefaultReader.prototype.read;
    var cancel = ReadableStreamDefaultReader.prototype.cancel, answerHeader = X.getResponseHeader, slice = F.slice, blobText = F.text;
    var seen = new WeakSet(), had = WeakSet.prototype.has, note = WeakSet.prototype.add;
    function getter(of, key){ return describe(of, key).get; }
    var rUrl = getter(R, 'url'), rOk = getter(R, 'ok'), rUsed = getter(R, 'bodyUsed'), rHeaders = getter(R, 'headers'), rBody = getter(R, 'body');
    var xUrl = getter(X, 'responseURL'), xStatus = getter(X, 'status'), xKind = getter(X, 'responseType'), xText = getter(X, 'responseText'), xBody = getter(X, 'response');
    var fSize = getter(F, 'size'), fType = getter(F, 'type');
    var looks = 0, given = 0, done = { __proto__: null }, missed = { __proto__: null };
    var NEVER = ['html', 'css', 'javascript', 'ecmascript', 'wasm', 'event-stream'], FILES = ['audio/', 'video/', 'font/', 'multipart/'];
    function nothing(){}

    // No pattern (regular expression) in here: one would change the page's own RegExp.$1 in the middle of its code.
    function web(url){ return url.slice(0, 4) === 'http'; }
    function plain(type){ return type.split(';')[0].trim().toLowerCase(); }
    function list(type){ return type.indexOf('mpegurl') >= 0 || type.indexOf('dash+xml') >= 0; }
    function never(type){
      var i;
      for (i = 0; i < NEVER.length; i++) if (type.indexOf(NEVER[i]) >= 0) return true;
      for (i = 0; i < FILES.length; i++) if (type.indexOf(FILES[i]) === 0) return true;
      return false;
    }
    // No web address this long is listed. A data: address is its own text, so its scheme is enough.
    function short(url){ return url.length <= 2048 ? url : web(url) ? '' : url.slice(0, 5); }
    // The same address, or one that differs in its numbers only, is not looked at for ever.
    function shape(type, url){
      var out = type + ' ', number = false, i, c;
      for (i = 0; i < url.length && (c = url.charCodeAt(i)) !== 63; i++) {
        if (c < 48 || c > 57) out += url.charAt(i);
        else if (!number) out += '0';
        number = c >= 48 && c <= 57;
      }
      return out;
    }
    function may(type, size, url){
      if (given >= $MAX_GIVEN || done[url]) return false;
      if (looks >= $MAX_LOOKS || size > $MAX_SIZE || missed[shape(type, url)] >= 3 || (!list(type) && never(type))) return false;
      looks++;
      return true;
    }
    function miss(type, url){
      var key = shape(type, url);
      missed[key] = (missed[key] || 0) + 1;
    }
    // 1: it starts like a playlist, 0: too short to say, -1: it doesn't.
    function starts(text){
      var at = 0, end, c, more = text.length < 2048 ? 0 : -1;
      text = text.slice(0, 2048);
      for (;;) {
        while ((c = text.charCodeAt(at)) === 32 || (c > 8 && c < 14) || c === 160 || c === 65279) at++;
        if (text.length - at < 7) return more;
        if (text.slice(at, at + 7) === '#EXTM3U') return 1;
        c = text.charCodeAt(at + 4);
        if (text.slice(at, at + 4) === '<MPD') return c === 62 || c === 32 || (c > 8 && c < 14) ? 1 : -1;
        if (text.slice(at, at + 5) === '<?xml') end = text.indexOf('?>', at);
        else if (text.slice(at, at + 4) === '<!--') end = text.indexOf('-->', at + 4);
        else return -1;
        if (end < 0) return more;
        at = end + 2;
        if (text.charCodeAt(at) === 62) at++;
      }
    }
    function give(url, text, whole){
      if (given >= $MAX_GIVEN || done[url]) return;
      given++;
      if (web(url)) done[url] = true;
      apply(fire, doc, [new Fired('$EVENT', { __proto__: null, detail: (whole ? '1' : '0') + (web(url) ? url : url.slice(0, 5)) + '\n' + text })]);
    }

    function look(answer, slow){
      if (apply(had, seen, [answer])) return;
      var url = apply(rUrl, answer, []);
      if (!url || !apply(rOk, answer, []) || apply(rUsed, answer, [])) return;
      var heads = apply(rHeaders, answer, []), type = plain(apply(header, heads, ['content-type']) || '');
      var length = Number(apply(header, heads, ['content-length'])) || 0;
      // A page that reads piece by piece sets the pace, and a copy would take that away: the browser then loads all of it
      // at once and holds it. So such an answer needs a size that is known and small, or none and a playlist's type.
      if (slow && (length > $MAX_SIZE || (!length && !list(type)))) return;
      apply(note, seen, [answer]);
      if (!(url = short(url)) || !may(type, length, url)) return;
      var body = apply(rBody, apply(clone, answer, []), []);
      if (!body) return;
      var reader = apply(open, body, []), decoder = new Text(), text = '', size = 0, over = false;
      // The page may give up on an answer that never comes. This copy must not hold the connection open.
      var timer = wait(stop, 8000);
      function stop(){
        if (over) return;
        over = true;
        calm(timer);
        apply(then, apply(cancel, reader, []), [nothing, nothing]);
      }
      function next(){
        apply(then, apply(read, reader, []), [function(part){
          try {
            if (over) return;
            if (!part.done) {
              var room = $MAX_TEXT - size;
              size += part.value.length;
              text += apply(decode, decoder, [apply(cut, part.value, [0, room]), { __proto__: null, stream: true }]);
            }
            var is = starts(text);
            if (is === 1 && (part.done || size >= $MAX_TEXT)) give(url, text, part.done && size <= $MAX_TEXT);
            else if (!part.done && size < $MAX_TEXT && is >= 0) return next();
            else miss(type, url);
          } catch (e) {}
          stop();
        }, stop]);
      }
      next();
    }
    function judge(url, type, text, whole){
      if (starts(text) === 1) give(url, text, whole);
      else miss(type, url);
    }
    function lookAtBlob(blob, type, url){
      var size = apply(fSize, blob, []);
      if (!may(type, size, url)) return;
      apply(then, apply(blobText, apply(slice, blob, [0, $MAX_TEXT]), []), [function(text){
        try { judge(url, type, text, size <= $MAX_TEXT); } catch (e) {}
      }, nothing]);
    }
    function loaded(){
      try {
        var status = apply(xStatus, this, []), url = apply(xUrl, this, []), kind = apply(xKind, this, []), body;
        if (status < 200 || status > 299 || !url) return;
        if (!(url = short(url))) return;
        var type = plain(apply(answerHeader, this, ['content-type']) || '');
        if (kind === 'blob') {
          body = apply(xBody, this, []);
          if (body) lookAtBlob(body, type, url);
        } else if (kind === '' || kind === 'text') {
          var length = Number(apply(answerHeader, this, ['content-length'])) || 0;
          if (!may(type, length, url)) return;
          body = apply(xText, this, []);
          if (body.length > $MAX_SIZE) return;
          judge(url, type, body.slice(0, $MAX_TEXT), body.length <= $MAX_TEXT);
        } else if (kind === 'arraybuffer') {
          body = apply(xBody, this, []);
          if (!body || !may(type, body.byteLength, url)) return;
          judge(url, type, apply(decode, new Text(), [new Bytes(body, 0, Math.min(body.byteLength, $MAX_TEXT))]), body.byteLength <= $MAX_TEXT);
        }
      } catch (e) {}
    }

    function wrap(of, key, part, before, after){
      var way = describe(of, key);
      if (!way || typeof way[part] !== 'function') return;
      way[part] = new Wrap(way[part], { __proto__: null, apply: function(real, self, args){
        if (before) try { before(self); } catch (e) {}
        var out = apply(real, self, args);
        if (after) try { after(args, out); } catch (e) {}
        return out;
      } });
      define(of, key, way);
    }
    function put(){
      try {
        ['text', 'json', 'arrayBuffer', 'blob', 'bytes'].forEach(function(key){ wrap(R, key, 'value', function(answer){ look(answer, false); }); });
        wrap(R, 'body', 'get', function(answer){ look(answer, true); });
        wrap(X, 'send', 'value', function(request){ apply(listen, request, ['load', loaded, { __proto__: null, once: true }]); });
        wrap(URL, 'createObjectURL', 'value', null, function(args, url){
          // The page names the type of its own blob here, and no player is given a picture.
          var type = plain(apply(fType, args[0], []));
          if (type.indexOf('image/') !== 0) lookAtBlob(args[0], type, url);
        });
      } catch (e) {}
    }
    // Width times height of a frame, and what the largest of the usual check boxes takes.
    function room(){ return innerWidth * innerHeight; }
    function sized(){
      if (!room()) return;
      apply(unlisten, window, ['resize', sized]);
      if (room() >= $MIN_FRAME) put();
    }
    if (window === window.top || room() >= $MIN_FRAME) put();
    else if (!room()) apply(listen, window, ['resize', sized]);
  } catch (e) {}
})();
"""
}
