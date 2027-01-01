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
 * in one has one more line in its trace.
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

    val SCRIPT = """
(function(){
  try {
    // All of it is taken before page code runs, and called in a way that later changes by the page can't reach.
    var apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, Wrap = Proxy;
    var doc = document, Fired = CustomEvent, Text = TextDecoder, Bytes = Uint8Array, wait = setTimeout;
    var R = Response.prototype, X = XMLHttpRequest.prototype, F = Blob.prototype;
    var fire = EventTarget.prototype.dispatchEvent, listen = EventTarget.prototype.addEventListener;
    var then = Promise.prototype.then, header = Headers.prototype.get, decode = Text.prototype.decode, cut = Bytes.prototype.subarray;
    var clone = R.clone, open = ReadableStream.prototype.getReader, read = ReadableStreamDefaultReader.prototype.read;
    var cancel = ReadableStreamDefaultReader.prototype.cancel, answerHeader = X.getResponseHeader, slice = F.slice, blobText = F.text;
    var seen = new WeakSet(), had = WeakSet.prototype.has, note = WeakSet.prototype.add;
    function getter(of, key){ return describe(of, key).get; }
    var rUrl = getter(R, 'url'), rOk = getter(R, 'ok'), rUsed = getter(R, 'bodyUsed'), rHeaders = getter(R, 'headers'), rBody = getter(R, 'body');
    var xUrl = getter(X, 'responseURL'), xStatus = getter(X, 'status'), xKind = getter(X, 'responseType'), xText = getter(X, 'responseText'), xBody = getter(X, 'response');
    var fSize = getter(F, 'size'), fType = getter(F, 'type');
    var looks = 0, given = 0, done = Object.create(null), missed = Object.create(null);
    var LIST = /mpegurl|dash\+xml/, NEVER = /^(?:audio|video|font|multipart)\/|html|css|javascript|ecmascript|wasm|event-stream/;
    function nothing(){}

    // No web address this long is listed. A data: address is its own text, so its scheme is enough.
    function short(url){ return url.length <= 2048 ? url : /^http/.test(url) ? '' : url.slice(0, 5); }
    // The same address, or one that differs in its numbers only, is not looked at for ever.
    function shape(type, url){ return type + ' ' + url.split('?')[0].replace(/\d+/g, '0'); }
    function may(type, size, url){
      type = type.split(';')[0].trim().toLowerCase();
      if (given >= $MAX_GIVEN || done[url] || looks >= $MAX_LOOKS) return false;
      if (!LIST.test(type) && (NEVER.test(type) || size > $MAX_SIZE || missed[shape(type, url)] >= 3)) return false;
      looks++;
      return true;
    }
    function miss(type, url){
      var key = shape(type.split(';')[0].trim().toLowerCase(), url);
      missed[key] = (missed[key] || 0) + 1;
    }
    // 1: it starts like a playlist, 0: too short to say, -1: it doesn't.
    function starts(text){
      text = text.slice(0, 2048).replace(/^\s+/, '');
      if (/^#EXTM3U/.test(text) || /^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<MPD[\s>]/.test(text)) return 1;
      if (text.length < 7) return 0;
      return /^<(?:\?xml|!--)/.test(text) && text.length < 1024 ? 0 : -1;
    }
    function give(url, text, whole){
      if (given >= $MAX_GIVEN || done[url]) return;
      given++;
      if (/^http/.test(url)) done[url] = true;
      apply(fire, doc, [new Fired('$EVENT', { detail: (whole ? '1' : '0') + (/^http/.test(url) ? url : url.slice(0, 5)) + '\n' + text })]);
    }

    function look(answer, slow){
      if (apply(had, seen, [answer])) return;
      var url = apply(rUrl, answer, []);
      if (!url || !apply(rOk, answer, []) || apply(rUsed, answer, [])) return;
      var heads = apply(rHeaders, answer, []), type = apply(header, heads, ['content-type']) || '';
      var length = Number(apply(header, heads, ['content-length'])) || 0;
      // A page that reads piece by piece sets the pace, and a copy would take that away: the browser then loads all of it
      // at once and holds it. So such an answer needs a playlist's type, or a size that is known and small.
      if (slow && !length && !LIST.test(type.toLowerCase())) return;
      apply(note, seen, [answer]);
      if (!(url = short(url)) || !may(type, length, url)) return;
      var body = apply(rBody, apply(clone, answer, []), []);
      if (!body) return;
      var reader = apply(open, body, []), decoder = new Text(), text = '', size = 0, over = false;
      function stop(){
        if (over) return;
        over = true;
        apply(then, apply(cancel, reader, []), [nothing, nothing]);
      }
      // The page may give up on an answer that never comes. This copy must not hold the connection open.
      wait(stop, 8000);
      function next(){
        apply(then, apply(read, reader, []), [function(part){
          try {
            if (over) return;
            if (!part.done) {
              var room = $MAX_TEXT - size;
              size += part.value.length;
              text += apply(decode, decoder, [apply(cut, part.value, [0, room]), { stream: true }]);
            }
            var is = starts(text);
            if (is === 1 && (part.done || size >= $MAX_TEXT)) give(url, text, part.done && size <= $MAX_TEXT);
            else if (is === 1 || (is === 0 && !part.done)) return next();
            else miss(type, url);
          } catch (e) {}
          stop();
        }, nothing]);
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
        var type = apply(answerHeader, this, ['content-type']) || '';
        if (kind === 'blob') {
          body = apply(xBody, this, []);
          if (body) lookAtBlob(body, type, url);
        } else if (kind === '' || kind === 'text') {
          if (!may(type, 0, url)) return;
          body = apply(xText, this, []);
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
      way[part] = new Wrap(way[part], { apply: function(real, self, args){
        if (before) try { before(self); } catch (e) {}
        var out = apply(real, self, args);
        if (after) try { after(args, out); } catch (e) {}
        return out;
      } });
      define(of, key, way);
    }
    ['text', 'json', 'arrayBuffer', 'blob', 'bytes'].forEach(function(key){ wrap(R, key, 'value', function(answer){ look(answer, false); }); });
    wrap(R, 'body', 'get', function(answer){ look(answer, true); });
    wrap(X, 'send', 'value', function(request){ apply(listen, request, ['load', loaded, { once: true }]); });
    wrap(URL, 'createObjectURL', 'value', null, function(args, url){ lookAtBlob(args[0], apply(fType, args[0], []), url); });
  } catch (e) {}
})();
"""
}
