#!/usr/bin/env node
// Safe-fetch helper and wrapper tests: local-host/scheme blocking, manual redirect validation,
// downgrade rejection, hop limits, cross-origin cookie/UA stripping, Torznab allowLanHost,
// feed size cap, and live loopback canary server verification.
// Needs Node 22.18+ (runs TypeScript sources directly via type stripping).

process.removeAllListeners('warning');

const http = require('node:http');

let passed = 0;
let failed = 0;

function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

async function rejects(fn) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e;
  }
}

// Stub native-only imports so utils/feeds.ts loads in Node.
const stubs = {
  'expo-sqlite/kv-store': `export default { getItemSync: () => null, setItemSync: () => {} };`,
  react: `export const useSyncExternalStore = () => null;`,
};
require('node:module').registerHooks({
  resolve(spec, ctx, next) {
    if (stubs[spec]) return { url: 'data:text/javascript,' + encodeURIComponent(stubs[spec]), shortCircuit: true, format: 'module' };
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.') && !/\.\w+(\?.*)?$/.test(spec)) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});

async function main() {
  const { safeFetch, SafeFetchError, MAX_REDIRECTS } = await import('../utils/network/safeFetch.ts');
  const { httpText, ProviderError, USER_AGENT } = await import('../utils/search/http.ts');
  const { setClearance, clearAllClearances } = await import('../utils/search/clearance.ts');
  const { fetchTorrentBytes } = await import('../utils/search/torrentFile.ts');
  const { httpBytes } = await import('../utils/subtitles/http.ts');
  const { fetchFeed } = await import('../utils/feeds.ts');
  const { createTorznabProvider } = await import('../utils/search/providers/torznab.ts');

  const realFetch = globalThis.fetch;

  // 1. Blocked IPv4, IPv6, local hostnames, and non-http(s) schemes.
  console.log('\n[blocked hosts & schemes]');
  {
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls++;
      return new Response('ok', { status: 200 });
    };

    const blockedLocal = [
      'http://127.0.0.1/a',
      'http://127.1/a',
      'http://0x7f.1/a',
      'http://2130706433/a',
      'http://0177.0.0.1/a',
      'http://10.0.0.1/a',
      'http://172.16.0.1/a',
      'http://192.168.1.1/a',
      'http://169.254.169.254/latest/meta-data/',
      'http://100.64.0.1/a',
      'http://0.0.0.0/a',
      'http://224.0.0.1/a',
      'http://[::1]/a',
      'http://[::]/a',
      'http://[::ffff:127.0.0.1]/a',
      'http://[fe80::1]/a',
      'http://[fc00::1]/a',
      'http://[ff02::1]/a',
      'http://localhost/a',
      'http://api.localhost/a',
      'http://router.local/a',
      'http://nas.lan/a',
      'http://box.home.arpa/a',
      'http://host.localdomain/a',
      'http://intranet/a',
    ];

    for (const u of blockedLocal) {
      const err = await rejects(() => safeFetch(u));
      check(`blocks local URL: ${u}`, err instanceof SafeFetchError && err.reason === 'local_host', err ? `${err.name}:${err.reason}:${err.message}` : 'did not throw');
    }

    const blockedSchemes = [
      'file:///etc/passwd',
      'ftp://example.com/file',
      'javascript:alert(1)',
      'data:text/plain,hello',
    ];
    for (const u of blockedSchemes) {
      const err = await rejects(() => safeFetch(u));
      check(`blocks scheme: ${u}`, err instanceof SafeFetchError && err.reason === 'scheme', err ? `${err.name}:${err.reason}` : 'did not throw');
    }

    const badUrlErr = await rejects(() => safeFetch('not a url'));
    check('blocks malformed URL', badUrlErr instanceof SafeFetchError && badUrlErr.reason === 'invalid_url');
    check('blocked URLs never invoke fetch', fetchCalls === 0, `fetchCalls=${fetchCalls}`);

    // Public hosts are allowed.
    for (const u of ['https://example.com/a', 'https://1.1.1.1/a', 'https://[2606:2800:220:1:248:1893:25c8:1946]/a']) {
      const res = await safeFetch(u);
      check(`allows public URL: ${u}`, res.status === 200);
    }
  }

  // 2. Manual redirect loop: statuses, relative Location, method semantics, https->http downgrade, loop cap.
  console.log('\n[redirects, downgrades & loop limits]');
  {
    const seen = [];
    globalThis.fetch = async (url, init) => {
      seen.push({ url, method: init.method, body: init.body, redirect: init.redirect, headers: { ...init.headers }, credentials: init.credentials });
      if (url === 'https://a.test/r301') return new Response(null, { status: 301, headers: { location: '/dest' } });
      if (url === 'https://a.test/r302') return new Response(null, { status: 302, headers: { location: 'https://b.test/dest' } });
      if (url === 'https://a.test/r303') return new Response(null, { status: 303, headers: { location: '/dest' } });
      if (url === 'https://a.test/r307') return new Response(null, { status: 307, headers: { location: '/dest' } });
      if (url === 'https://a.test/r308') return new Response(null, { status: 308, headers: { location: '/dest' } });
      if (url === 'https://a.test/downgrade') return new Response(null, { status: 302, headers: { location: 'http://a.test/plain' } });
      if (url === 'http://a.test/upgrade') return new Response(null, { status: 301, headers: { location: 'https://a.test/dest' } });
      if (url === 'https://a.test/to-lan') return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest' } });
      if (url.startsWith('https://a.test/hop/')) {
        const n = Number(url.slice('https://a.test/hop/'.length));
        if (n < 10) return new Response(null, { status: 302, headers: { location: `/hop/${n + 1}` } });
        return new Response('done-10', { status: 200 });
      }
      if (url.startsWith('https://a.test/loop/')) {
        const n = Number(url.slice('https://a.test/loop/'.length));
        return new Response(null, { status: 302, headers: { location: `/loop/${n + 1}` } });
      }
      return new Response('ok', { status: 200 });
    };

    // Always passes redirect: 'manual'
    seen.length = 0;
    await safeFetch('https://a.test/r301', { method: 'POST', body: 'x=1', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    check('passes redirect: manual to fetch', seen.every((s) => s.redirect === 'manual'));
    check('301 POST -> GET drops body & Content-Type and resolves relative Location', seen.length === 2 && seen[1].url === 'https://a.test/dest' && seen[1].method === 'GET' && seen[1].body === undefined && !seen[1].headers['Content-Type']);

    seen.length = 0;
    await safeFetch('https://a.test/r302', { method: 'POST', body: 'x=1', headers: { 'Content-Type': 'text/plain', Authorization: 'Bearer secret' } });
    check('302 POST -> GET drops body and cross-origin drops Authorization', seen.length === 2 && seen[1].url === 'https://b.test/dest' && seen[1].method === 'GET' && seen[1].body === undefined && !seen[1].headers.Authorization);

    seen.length = 0;
    await safeFetch('https://a.test/r303', { method: 'POST', body: 'x=1', headers: { 'Content-Type': 'text/plain' } });
    check('303 POST -> GET drops body', seen.length === 2 && seen[1].method === 'GET' && seen[1].body === undefined);

    seen.length = 0;
    await safeFetch('https://a.test/r307', { method: 'POST', body: 'x=1', headers: { 'Content-Type': 'text/plain' } });
    check('307 preserves POST and body', seen.length === 2 && seen[1].method === 'POST' && seen[1].body === 'x=1' && seen[1].headers['Content-Type'] === 'text/plain');

    seen.length = 0;
    await safeFetch('https://a.test/r308', { method: 'POST', body: 'x=1', headers: { 'Content-Type': 'text/plain' } });
    check('308 preserves POST and body', seen.length === 2 && seen[1].method === 'POST' && seen[1].body === 'x=1');

    const downErr = await rejects(() => safeFetch('https://a.test/downgrade'));
    check('rejects https -> http downgrade by default', downErr instanceof SafeFetchError && downErr.reason === 'downgrade');

    const downAllowed = await safeFetch('https://a.test/downgrade', { allowHttpsDowngrade: true });
    check('allows https -> http downgrade when explicitly permitted', downAllowed.status === 200);

    const upRes = await safeFetch('http://a.test/upgrade');
    check('allows http -> https upgrade', upRes.status === 200);

    seen.length = 0;
    const lanRedirErr = await rejects(() => safeFetch('https://a.test/to-lan'));
    check('rejects redirect to link-local IP before fetching it', lanRedirErr instanceof SafeFetchError && lanRedirErr.reason === 'local_host' && seen.length === 1);

    const tenHops = await safeFetch('https://a.test/hop/0');
    check(`follows exactly ${MAX_REDIRECTS} hops`, tenHops.status === 200 && (await tenHops.text()) === 'done-10');

    seen.length = 0;
    const loopErr = await rejects(() => safeFetch('https://a.test/loop/0'));
    check('rejects 11th redirect hop', loopErr instanceof SafeFetchError && loopErr.reason === 'too_many_redirects' && seen.length === MAX_REDIRECTS + 1);
  }

  // 3. Cross-origin cookie & UA stripping in httpText.
  console.log('\n[httpText clearance & cross-origin isolation]');
  {
    clearAllClearances();
    const CLEARED_UA = 'ClearedWebViewUA/1.0';
    setClearance('cf.test', CLEARED_UA, 1);
    setClearance('other.test', 'OtherClearedUA/1.0', 1);

    const seen = [];
    globalThis.fetch = async (url, init) => {
      seen.push({ url, ua: init.headers['User-Agent'], credentials: init.credentials });
      if (url === 'https://cf.test/same') return new Response(null, { status: 302, headers: { location: '/same-dest' } });
      if (url === 'https://cf.test/cross') return new Response(null, { status: 302, headers: { location: 'https://other.test/dest' } });
      if (url === 'https://cf.test/port') return new Response(null, { status: 302, headers: { location: 'https://cf.test:8443/dest' } });
      return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
    };

    const sig = new AbortController().signal;
    seen.length = 0;
    await httpText('https://cf.test/same', { signal: sig, accept: 'text/plain' });
    check(
      'same-origin redirect keeps credentials: include and cleared UA',
      seen.length === 2 &&
        seen[0].credentials === 'include' &&
        seen[0].ua === CLEARED_UA &&
        seen[1].credentials === 'include' &&
        seen[1].ua === CLEARED_UA,
      JSON.stringify(seen),
    );

    seen.length = 0;
    await httpText('https://cf.test/cross', { signal: sig, accept: 'text/plain' });
    check(
      'cross-origin redirect drops credentials to omit and resets UA to default even if target is cleared',
      seen.length === 2 &&
        seen[0].credentials === 'include' &&
        seen[0].ua === CLEARED_UA &&
        seen[1].credentials === 'omit' &&
        seen[1].ua === USER_AGENT,
      JSON.stringify(seen),
    );

    seen.length = 0;
    await httpText('https://cf.test/port', { signal: sig, accept: 'text/plain' });
    check(
      'different port on same host drops credentials to omit and resets UA',
      seen.length === 2 && seen[1].credentials === 'omit' && seen[1].ua === USER_AGENT,
      JSON.stringify(seen),
    );
    clearAllClearances();
  }

  // 4. Torznab allowLanHost: allows configured LAN host + same-host redirects, blocks other local hosts.
  console.log('\n[torznab allowLanHost]');
  {
    const rss = '<rss><channel><item><title>Ubuntu</title><torznab:attr name="infohash" value="' + 'a'.repeat(40) + '"/></item></channel></rss>';
    const seen = [];
    globalThis.fetch = async (url) => {
      seen.push(url);
      if (url.startsWith('http://192.168.1.50:9117/same')) return new Response(null, { status: 302, headers: { location: '/v2/api' } });
      if (url.startsWith('http://192.168.1.50:9117/evil')) return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8080/secret' } });
      if (url.startsWith('http://192.168.1.50:9117/other-lan')) return new Response(null, { status: 302, headers: { location: 'http://192.168.1.1/admin' } });
      if (url.startsWith('https://public-tz.test/')) return new Response(null, { status: 302, headers: { location: 'http://192.168.1.50:9117/api' } });
      return new Response(rss, { status: 200, headers: { 'content-type': 'application/xml' } });
    };

    const sig = new AbortController().signal;
    const pSame = createTorznabProvider({ id: 'lan1', name: 'LAN', url: 'http://192.168.1.50:9117/same', categories: ['all'] }, 'k');
    seen.length = 0;
    const rows = await pSame.search('ubuntu', 'all', 1, { baseUrl: 'http://192.168.1.50:9117/same', signal: sig, hideAdult: false, limit: 10 });
    check('torznab LAN host allows same-host redirect', rows.length === 1 && seen.length === 2);

    const pEvil = createTorznabProvider({ id: 'lan2', name: 'LAN', url: 'http://192.168.1.50:9117/evil', categories: ['all'] }, 'k');
    seen.length = 0;
    const err1 = await rejects(() => pEvil.search('ubuntu', 'all', 1, { baseUrl: 'http://192.168.1.50:9117/evil', signal: sig, hideAdult: false, limit: 10 }));
    check('torznab LAN host blocks redirect to 127.0.0.1', err1 instanceof ProviderError && err1.kind === 'network' && seen.length === 1);

    const pOther = createTorznabProvider({ id: 'lan3', name: 'LAN', url: 'http://192.168.1.50:9117/other-lan', categories: ['all'] }, 'k');
    seen.length = 0;
    const err2 = await rejects(() => pOther.search('ubuntu', 'all', 1, { baseUrl: 'http://192.168.1.50:9117/other-lan', signal: sig, hideAdult: false, limit: 10 }));
    check('torznab LAN host blocks redirect to different LAN host', err2 instanceof ProviderError && err2.kind === 'network' && seen.length === 1);

    const pPub = createTorznabProvider({ id: 'pub1', name: 'Pub', url: 'https://public-tz.test', categories: ['all'] }, 'k');
    seen.length = 0;
    const err3 = await rejects(() => pPub.search('ubuntu', 'all', 1, { baseUrl: 'https://public-tz.test', signal: sig, hideAdult: false, limit: 10 }));
    check('torznab public host still blocks redirect to LAN host', err3 instanceof ProviderError && err3.kind === 'network' && seen.length === 1);
  }

  // 5. fetchFeed wrapper: credentials: omit, local host blocking, 2 MB cap, plain Error.
  console.log('\n[fetchFeed]');
  {
    const seen = [];
    globalThis.fetch = async (url, init) => {
      seen.push({ url, credentials: init.credentials, redirect: init.redirect });
      if (url === 'https://feed.test/ok.xml') {
        return new Response('<rss><channel><title>T</title><item><title>A</title><link>magnet:?xt=urn:btih:' + 'b'.repeat(40) + '</link></item></channel></rss>', { status: 200 });
      }
      if (url === 'https://feed.test/redir-lan.xml') {
        return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/secret' } });
      }
      if (url === 'https://feed.test/big-header.xml') {
        return new Response('<rss></rss>', { status: 200, headers: { 'content-length': String(3 * 1024 * 1024) } });
      }
      if (url === 'https://feed.test/big-body.xml') {
        return new Response('<rss>' + 'x'.repeat(2 * 1024 * 1024 + 64) + '</rss>', { status: 200 });
      }
      return new Response('', { status: 404 });
    };

    const okFeed = await fetchFeed('https://feed.test/ok.xml');
    check('fetchFeed parses valid public feed with credentials: omit & redirect: manual', okFeed.items.length === 1 && seen[0].credentials === 'omit' && seen[0].redirect === 'manual');

    const localFeedErr = await rejects(() => fetchFeed('http://127.0.0.1/feed.xml'));
    check('fetchFeed rejects local URL with plain Error', localFeedErr instanceof Error && !(localFeedErr instanceof ProviderError));

    const redirFeedErr = await rejects(() => fetchFeed('https://feed.test/redir-lan.xml'));
    check('fetchFeed rejects local redirect with plain Error', redirFeedErr instanceof Error && !(redirFeedErr instanceof ProviderError));

    const bigHdrErr = await rejects(() => fetchFeed('https://feed.test/big-header.xml'));
    check('fetchFeed rejects declared > 2 MB feed', bigHdrErr instanceof Error && /too large/i.test(bigHdrErr.message));

    const bigBodyErr = await rejects(() => fetchFeed('https://feed.test/big-body.xml'));
    check('fetchFeed rejects actual > 2 MB feed', bigBodyErr instanceof Error && /too large/i.test(bigBodyErr.message));
  }

  // 6. Live loopback canary server verification (exact proof from task acceptance criteria).
  console.log('\n[live loopback canary verification]');
  globalThis.fetch = realFetch;
  const canaryHits = [];
  const canaryServer = http.createServer((req, res) => {
    canaryHits.push({ url: req.url, headers: req.headers });
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('canary-hit');
  });
  await new Promise((resolve) => canaryServer.listen(0, '127.0.0.1', resolve));
  const canaryPort = canaryServer.address().port;

  const providerServer = http.createServer((req, res) => {
    res.writeHead(302, { Location: `http://127.0.0.1:${canaryPort}/canary` });
    res.end();
  });
  await new Promise((resolve) => providerServer.listen(0, '127.0.0.1', resolve));
  const providerPort = providerServer.address().port;

  try {
    const signal = new AbortController().signal;
    setClearance('127.0.0.1', 'ClearedWebViewUA/1.0');

    const e1 = await rejects(() => httpText(`http://127.0.0.1:${providerPort}/httpText`, { signal, accept: 'text/html' }));
    const e2 = await rejects(() => fetchTorrentBytes(`http://127.0.0.1:${providerPort}/fetchTorrentBytes`, signal, USER_AGENT));
    const e3 = await rejects(() => httpBytes(`http://127.0.0.1:${providerPort}/httpBytes`, { signal }));
    const e4 = await rejects(() => fetchFeed(`http://127.0.0.1:${providerPort}/fetchFeed`));

    check('canary proof (direct loopback): httpText rejects with ProviderError', e1 instanceof ProviderError && e1.kind === 'network');
    check('canary proof (direct loopback): fetchTorrentBytes rejects with ProviderError', e2 instanceof ProviderError && e2.kind === 'network');
    check('canary proof (direct loopback): httpBytes rejects with ProviderError', e3 instanceof ProviderError && e3.kind === 'network');
    check('canary proof (direct loopback): fetchFeed rejects with plain Error', e4 instanceof Error && !(e4 instanceof ProviderError));
    check('canary proof (direct loopback): 0 canary hits', canaryHits.length === 0, `hits=${canaryHits.length}`);

    // Also test a public-origin first hop that returns a 302 to the live loopback canary server,
    // delegating any non-public fetch directly to realFetch to prove the redirect is blocked before hitting the socket.
    globalThis.fetch = async (url, init) => {
      if (typeof url === 'string' && url.startsWith('https://mock-provider.test/')) {
        return new Response(null, { status: 302, headers: { location: `http://127.0.0.1:${canaryPort}/canary` } });
      }
      return realFetch(url, init);
    };
    setClearance('mock-provider.test', 'ClearedWebViewUA/1.0');
    const r1 = await rejects(() => httpText('https://mock-provider.test/httpText', { signal, accept: 'text/html' }));
    const r2 = await rejects(() => fetchTorrentBytes('https://mock-provider.test/fetchTorrentBytes', signal, USER_AGENT));
    const r3 = await rejects(() => httpBytes('https://mock-provider.test/httpBytes', { signal }));
    const r4 = await rejects(() => fetchFeed('https://mock-provider.test/fetchFeed'));
    check('canary proof (public -> loopback 302): all 4 wrappers reject', r1 instanceof ProviderError && r2 instanceof ProviderError && r3 instanceof ProviderError && r4 instanceof Error);
    check('canary proof (public -> loopback 302): 0 canary hits', canaryHits.length === 0, `hits=${canaryHits.length}`);
  } finally {
    clearAllClearances();
    globalThis.fetch = realFetch;
    await new Promise((resolve) => providerServer.close(resolve));
    await new Promise((resolve) => canaryServer.close(resolve));
  }

  console.log(`\nsafe-fetch: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
