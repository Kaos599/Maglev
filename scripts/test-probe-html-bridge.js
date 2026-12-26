'use strict';

// Exercise the bridge's real native result conversion with synthetic JNI envelopes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');

(async () => {
  const { camelizeKeys } = await import('../modules/maglev-engine/src/snapshotMapping.ts');
  const source = fs.readFileSync('modules/maglev-engine/src/MaglevNativeBridge.ts', 'utf8');
  const slice = (start, end) => {
    const i = source.indexOf(start), j = source.indexOf(end, i);
    assert(i >= 0 && j > i, `missing bridge method ${start}`);
    return source.slice(i, j);
  };
  const helper = slice('function withDebugMessage<T>', '\n\nconst VIDEO_SITES_OFF');
  const method = slice('  private async callNative<T>', '\n\n  /** One shared restart');
  const js = stripTypeScriptTypes(`${helper}\nclass Bridge {\n${method}\n}\nBridge`, { mode: 'strip' });
  let answer;
  const native = { probeUrl: async () => answer };
  const Bridge = vm.runInNewContext(js, { NativeModule: native, camelizeKeys, unavailable: () => { throw Error('native missing'); } });
  const bridge = new Bridge();
  const send = async (wire) => { answer = wire; return bridge.callNative('probeUrl', 'https://example.test/', {}, 15000); };
  const html = await send({ ok: false, code: 'NOT_A_FILE', message: 'page', probe_html: true });
  assert.equal(html.ok, false);
  assert.equal(html.code, 'NOT_A_FILE');
  assert.equal(html.probeHtml, true);
  assert.equal(html.debugMessage, 'page');
  for (const wire of [
    { ok: false, code: 'NOT_A_FILE', message: 'page' },
    { ok: false, code: 'LINK_REFUSED', message: 'refused', http_status: 403 },
    { ok: false, code: 'IS_STREAM', message: 'stream' },
    { ok: false, code: 'SITE_CHECK', message: 'check' },
    { ok: true, name: 'file.bin', size: 4, resumable: false, url_display: 'example.test' },
  ]) {
    const result = await send(wire);
    assert.equal(result.ok, wire.ok);
    assert.equal(result.code, wire.code);
    assert(!Object.hasOwn(result, 'probeHtml'), 'the bridge must not invent HTML evidence');
  }
  console.log('file-probe HTML bridge: passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });
