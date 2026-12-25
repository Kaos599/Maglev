#!/usr/bin/env node
/**
 * One whole list of downloads at a time travels from Kotlin to JavaScript. Each waiting list keeps all its rows in
 * memory, so with 500 files and a slow screen hundreds of them filled the memory Android allows an app.
 * JavaScript says by number which list it took; Kotlin holds the next one back until then (TelemetryGate.kt, tested in
 * TelemetryGateTest.kt; states in specs/telemetry-queue).
 *
 *   node scripts/test-telemetry-queue.js
 */
const { register } = require('node:module');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

let failed = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : '  ' + JSON.stringify(detail)}`);
  if (!ok) failed++;
}

const log = [];
const listeners = {};
const native = {
  addListener: (name, fn) => {
    listeners[name] = fn;
    return { remove() { delete listeners[name]; } };
  },
  init: async () => ({ ok: true }),
  setGovernance: async () => ({ ok: true }),
  setGlobalLimits: async () => ({ ok: true }),
  telemetryTaken: (seq) => { log.push(`taken ${seq}`); },
};
register(
  'data:text/javascript,' +
    encodeURIComponent(
      `export async function resolve(s,c,n){ if(s==='expo-modules-core') return {url:'data:text/javascript,'+encodeURIComponent('export const Platform=globalThis.__fake.Platform;export const requireOptionalNativeModule=()=>globalThis.__fake.native;'),shortCircuit:true}; return n(s,c);}`
    )
);
globalThis.__DEV__ = false;
globalThis.__fake = { Platform: { OS: 'android' }, native };

(async () => {
  const { MaglevEngineBridge } = await import('../modules/maglev-engine/src/MaglevNativeBridge.ts');
  const { DEFAULT_SETTINGS } = await import('../modules/maglev-engine/src/MaglevSettings.types.ts');
  const bridge = new MaglevEngineBridge();
  await bridge.start(DEFAULT_SETTINGS);
  let broken = false;
  bridge.onTelemetry((e) => {
    log.push(`list of ${e.downloads.length}`);
    if (broken) throw new Error('a screen failed');
  });

  listeners.onTelemetry({ torrents: [], downloads: [{ id: 'a' }], seq: 1 });
  listeners.onTelemetry({ torrents: [], downloads: [{ id: 'a' }, { id: 'b' }], seq: 2 });
  check('each list is given on first and then named as taken, once', log.join(', ') === 'list of 1, taken 1, list of 2, taken 2', log);

  log.length = 0;
  broken = true;
  let threw = false;
  try { listeners.onTelemetry({ torrents: [], downloads: [], seq: 3 }); } catch { threw = true; }
  check('a list is named as taken even when a screen fails on it, or no list would follow', log.at(-1) === 'taken 3', log);
  check('that failure still surfaces', threw);

  const kt = (file) => readFileSync(join(__dirname, '../modules/maglev-engine/android/src/main/java/com/maglev/engine', file), 'utf8');
  const host = kt('EngineHost.kt');
  const mod = kt('MaglevEngineModule.kt');
  const sends = host.split('emit("onTelemetry"').length - 1;
  const offer = /telemetryGate\.offer \{ number ->([\s\S]*?)emit\("onTelemetry", body\)/.exec(host);
  check('Kotlin sends the list in one place, through the gate', sends === 1 && !!offer, sends);
  check('the list carries its number', !!offer && offer[1].includes('body["seq"] = number'));
  check('a list held back keeps the forced and background sends due', !!offer && /forceEmit = false\s+lastEmitAt = nowMs/.test(offer[1]) && !/forceEmit = false\s+lastEmitAt/.test(host.replace(offer[1], '')));
  check('a taken list has what was held back read again', /fun telemetryTaken\(number: Long\) \{\s*if \(telemetryGate\.taken\(number\)\) redrawNow\(\)/.test(host));
  check('the module passes the number on', /Function\("telemetryTaken"\) \{ seq: Double -> EngineHost\.telemetryTaken\(seq\.toLong\(\)\) \}/.test(mod));
  check('a new listener starts afresh', /OnStartObserving\("onTelemetry"\) \{ EngineHost\.telemetryListening\(\) \}/.test(mod));

  console.log(failed ? `\n${failed} failed` : '\ntelemetry queue: all checks passed');
  process.exit(failed ? 1 : 0);
})();
