/**
 * Source-level checks for the headers of stream downloads.
 * Rust is never compiled locally (CI is the compiler, and runs the #[cfg(test)] tests in fetch.rs), so this reads the
 * sources: the app sends Referer, Origin, the user agent and per-host cookies; the Rust side parses them, keeps them
 * for the life of the download and applies them to every request through one function.
 *
 *   node scripts/test-stream-headers.js
 */
const assert = require('assert');
const fs = require('fs');
const { readRustModule } = require('./lib/rust-module');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let failed = 0;
const pending = [];
function check(name, fn) {
  const fail = (e) => {
    failed++;
    console.log(`FAIL ${name}\n     ${e.message}`);
  };
  try {
    const r = fn();
    if (r && typeof r.then === 'function') {
      pending.push(r.then(() => console.log(`ok   ${name}`), fail));
      return;
    }
    console.log(`ok   ${name}`);
  } catch (e) {
    fail(e);
  }
}

const found = read('components/browser/FoundDownload.tsx');
const types = read('modules/maglev-engine/src/MaglevEngine.types.ts');
const fetchRs = read('native/maglev-core/src/http_dl/stream/fetch.rs');
const driver = readRustModule('native/maglev-core/src/http_dl/driver.rs');
const run = read('native/maglev-core/src/http_dl/driver/stream_run.rs');
const sidecar = read('native/maglev-core/src/http_dl/sidecar.rs');

check('the app builds Referer, Origin (streams only), User-Agent and per-host cookies', () => {
  const fn = read('components/browser/downloadHeaders.ts');
  for (const k of ['headers.Referer', 'headers.Origin', "headers['User-Agent']", 'headers.Cookies', 'headers.Cookie ']) {
    assert(fn.includes(k), `buildDownloadHeaders does not set ${k.trim()}`);
  }
  assert(/getCookies\(u\)|cookieFor\(u\)/.test(fn), 'the page host cookie is not read');
  assert(fn.includes('[t.url, t.referer, t.pageUrl]'), 'cookies are read for url, referer and pageUrl');
  assert(/t\.referer && !isSameLink\(t\.url, t\.referer\) \? t\.referer : t\.pageUrl/.test(fn), 'Referer/Origin prefer captured request referer over pageUrl and skip self-referer');
  assert(/downloadHeaders\(t[^)]*\)[^{]*\{\s*return buildDownloadHeaders\(t, getCookies, \{ jarFor: getDownloadCookies \}\);/.test(found), 'downloadHeaders must not ask for Origin');
  assert(/buildDownloadHeaders\(t, getCookies, \{ stream: true, isStale, jarFor: getDownloadCookies \}\)/.test(found), 'streamHeaders must read each cookie with its scope');
  assert(/stream: true/.test(found), 'streamHeaders must ask for Origin');
});

check('streams use streamHeaders; direct files, batch and sizes use downloadHeaders', () => {
  const sheet = read('components/browser/StreamSheet.tsx');
  assert(!/\bdownloadHeaders\b/.test(sheet), 'StreamSheet must not use downloadHeaders');
  assert((sheet.match(/streamHeaders/g) || []).length >= 3);
  assert(/headersFor: downloadHeaders/.test(read('app/browser.tsx')), 'the batch uses downloadHeaders');
  assert(/downloadHeaders\(item\)|downloadHeaders\(\{/.test(read('components/browser/useFoundSize.ts')));
});

check('a direct file gets Referer, cookies and User-Agent but no Origin; a stream also gets Origin', async () => {
  const { buildDownloadHeaders } = await import('../components/browser/downloadHeaders.ts');
  const jar = { 'https://cdn.test/a.mp4': 'k=1', 'https://page.test/v': 'p=2', 'https://player.test/e': 'e=3' };
  const cookieFor = async (u) => jar[u];
  const t = { url: 'https://cdn.test/a.mp4', pageUrl: 'https://page.test/v', referer: 'https://player.test/e', userAgent: 'UA/1' };
  const direct = await buildDownloadHeaders(t, cookieFor);
  assert.strictEqual(direct.Referer, 'https://player.test/e');
  assert.strictEqual(direct['User-Agent'], 'UA/1');
  assert.strictEqual(direct.Cookie, 'k=1');
  assert.deepStrictEqual(direct.Cookies.map((c) => c.host), ['cdn.test', 'player.test', 'page.test']);
  assert(!('Origin' in direct), 'a direct file must not carry Origin');
  assert.strictEqual(direct.RetryOrigin, 'https://player.test', 'a direct file hands its page origin over for the retry');
  assert(!('RetryOrigin' in (await buildDownloadHeaders(t, cookieFor, { stream: true }))), 'a stream sends Origin itself, no retry value');
  const stream = await buildDownloadHeaders(t, cookieFor, { stream: true });
  assert.strictEqual(stream.Origin, 'https://player.test');
  const { RetryOrigin: _r, ...directRest } = direct;
  const { Origin: _o, ...streamRest } = stream;
  assert.deepStrictEqual(streamRest, directRest);
  const bare = await buildDownloadHeaders({ url: 'https://cdn.test/a.mp4', pageUrl: '', userAgent: '' }, async () => null);
  assert.deepStrictEqual(bare, {});
  // A direct file opened in its own tab has pageUrl (and possibly referer) equal to url: never send self-referer.
  const selfRef = await buildDownloadHeaders(
    { url: 'https://cdn.test/app.apk', pageUrl: 'https://cdn.test/app.apk', referer: 'https://cdn.test/app.apk#top', userAgent: 'UA/1' },
    async () => null,
  );
  assert.deepStrictEqual(selfRef, { 'User-Agent': 'UA/1' });
  // If t.referer is the file itself but pageUrl is the referring page, fall back to pageUrl.
  const fallbackRef = await buildDownloadHeaders(
    { url: 'https://cdn.test/app.apk', pageUrl: 'https://site.test/dl', referer: 'https://cdn.test/app.apk', userAgent: 'UA/1' },
    async () => null,
  );
  assert.strictEqual(fallbackRef.Referer, 'https://site.test/dl');
  assert.strictEqual(fallbackRef.RetryOrigin, 'https://site.test');
  // A typed address sent no Referer: the page the tab showed before must not stand in for one (anti-hotlink hosts 302 to HTML).
  const typed = await buildDownloadHeaders(
    { url: 'https://cdn.test/app.apk', pageUrl: 'https://other.test/', referer: null, noReferer: true, userAgent: 'UA/1' },
    async () => null,
  );
  assert.deepStrictEqual(typed, { 'User-Agent': 'UA/1' });
});

check('the TS options type carries Origin and Cookies', () => {
  assert(/Origin\?: string/.test(types) && /Cookies\?: \{ host: string; cookie: string; hostOnly\?: boolean; path\?: string; secure\?: boolean \}\[\]/.test(types));
});

check('the jar that knows each cookie\'s scope is used as it answers, and the plain reader is not asked', async () => {
  const { buildDownloadHeaders } = await import('../components/browser/downloadHeaders.ts');
  const t = { url: 'https://media.site.test/a.m3u8', pageUrl: 'https://www.site.test/v', referer: 'https://player.test/e', userAgent: 'UA/1', isPrivate: false };
  const cookies = [
    { host: 'site.test', cookie: 'sid=1', hostOnly: false, path: '/', secure: true },
    { host: 'www.site.test', cookie: 'only=2', hostOnly: true, path: '/', secure: false },
  ];
  const asked = [];
  const plain = [];
  const jarFor = async (urls) => { asked.push(urls); return { cookie: 'sid=1', cookies }; };
  const h = await buildDownloadHeaders(t, async (u) => { plain.push(u); return 'x=1'; }, { stream: true, jarFor });
  assert.deepStrictEqual(h.Cookies, cookies);
  assert.strictEqual(h.Cookie, 'sid=1');
  assert.deepStrictEqual(asked, [[t.url, t.referer, t.pageUrl]]);
  assert.deepStrictEqual(plain, []);
  // It knows and there is nothing (or it may not say, while private cookies may be in the jar): nothing goes.
  const none = await buildDownloadHeaders(t, async (u) => { plain.push(u); return 'x=1'; }, { jarFor: async () => ({ cookie: '', cookies: [] }) });
  assert(!('Cookie' in none) && !('Cookies' in none) && plain.length === 0);
  // A private tab asks neither.
  asked.length = 0;
  const secret = await buildDownloadHeaders({ ...t, isPrivate: true }, async (u) => { plain.push(u); return 'x=1'; }, { jarFor });
  assert(!('Cookie' in secret) && !('Cookies' in secret) && asked.length === 0 && plain.length === 0);
});

check('a stream also asks for the hosts its page really loaded media from; a direct file does not', async () => {
  const { buildDownloadHeaders } = await import('../components/browser/downloadHeaders.ts');
  const t = { url: 'https://media.site.test/a.m3u8', pageUrl: 'https://www.site.test/v', userAgent: 'UA/1', isPrivate: false };
  const pages = [];
  const jarFor = async (_urls, page) => { pages.push(page); return { cookie: '', cookies: [] }; };
  await buildDownloadHeaders(t, async () => null, { stream: true, jarFor });
  await buildDownloadHeaders(t, async () => null, { jarFor });
  await buildDownloadHeaders({ ...t, isPrivate: true }, async () => null, { stream: true, jarFor });
  assert.deepStrictEqual(pages, [t.pageUrl, undefined]);
  const K = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
  assert(/MediaHosts\.seenOn\(page/.test(read(K + 'browser/DownloadCookies.kt')) && /\(asked \+ more\.keys\)\.map \{ it to CookieManagerCompat\.getCookieInfo\(cm, it\) \}/.test(read(K + 'browser/DownloadCookies.kt')), 'the jar is not asked for the media hosts');
  assert(/if \(!mainFrame && !loadFailed && listed && MediaHosts\.isMedia\(url, hasRange, c\?\.kind\)\) \{\s*MediaHosts\.note\(curUrl, url, others = siteCookies\.lets\(curUrl\), session = session\)/.test(read(K + 'browser/MaglevBrowserView.kt')), 'the view does not note them, or notes them for a private tab outside its session');
});

check('a WebView that hides the scope: each cookie stays on the host that was asked, and off plain http', async () => {
  const { buildDownloadHeaders } = await import('../components/browser/downloadHeaders.ts');
  const t = { url: 'http://media.site.test/a.mp4', pageUrl: 'https://www.site.test/v', userAgent: 'UA/1', isPrivate: false };
  const h = await buildDownloadHeaders(t, async (u) => (u === t.url ? 'k=1' : 'p=2'), { jarFor: async () => null });
  assert.strictEqual(h.Cookie, 'k=1');
  assert.deepStrictEqual(h.Cookies, [
    { host: 'media.site.test', cookie: 'k=1', hostOnly: true, secure: false },
    { host: 'www.site.test', cookie: 'p=2', hostOnly: true, secure: true },
  ]);
});

check('the phone reads the scope of each cookie, and nothing while private cookies may be in the jar', () => {
  const K = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/';
  const jar = read(K + 'browser/DownloadCookies.kt');
  assert(/CookieManagerCompat\.getCookieInfo\(/.test(jar) && /SignInCookies\.parseCookieInfo\(/.test(jar));
  assert(/if \(c == null \|\| PrivateMarker\.isDirty\(c\)\) return answer\("", emptyList\(\)\)[\s\S]*if \(!SignInCookies\.browserSupported\(\)\) return null/.test(jar), 'the private marker is asked first');
  assert(/AsyncFunction\("getDownloadCookies"\)/.test(read(K + 'MaglevEngineModule.kt')));
});

check('a stream\'s password goes to the exact origin of its link', () => {
  assert(/if let Some\(\(u, p\)\) = &self\.auth \{\s*if self\.at_origin\(url\) \{\s*b = b\.basic_auth/.test(fetchRs));
  assert(/target\.host_str\(\)\.is_some_and\(\|host\| host\.eq_ignore_ascii_case\(&self\.origin_host\)\)\s*&& target\.scheme\(\) == if self\.origin_https \{ "https" \} else \{ "http" \}\s*&& target\.port_or_known_default\(\) == self\.origin_port/.test(fetchRs));
});

check('Rust picks by scope and scheme in one place, for a request and for every redirect', () => {
  const cookies = read('native/maglev-core/src/http_dl/cookies.rs');
  const redirect = read('native/maglev-core/src/http_dl/redirect.rs');
  const share = read('native/maglev-core/src/http_dl/share_link.rs');
  for (const f of ['host_only: Option<bool>', 'secure: bool', 'path: Option<String>', 'alias = "hostOnly"']) assert(cookies.includes(f), `HostCookie lacks ${f}`);
  for (const [name, code] of [['fetch.rs', fetchRs], ['redirect.rs', redirect], ['driver', driver]]) {
    assert(/pick_cookie\(/.test(code) && !/fn pick_cookie/.test(code), `${name} must use cookies::pick_cookie`);
  }
  assert(/picker\.for_url\(to\)/.test(redirect) && /p\.for_url\(url\)/.test(share) && !/for_host\(&(host|to)/.test(redirect + share), 'a hop is judged by its whole address');
});

check('Rust reads RetryOrigin into the retry-only origin of a direct file and never sends it first', () => {
  assert(/Origin\?: string/.test(types) && /RetryOrigin\?: string/.test(types), 'the TS options type lacks RetryOrigin');
  assert(/rename = "RetryOrigin"/.test(driver), 'Rust does not parse RetryOrigin');
  assert(/retry_origin: h\.retry_origin\.clone\(\)\.or_else\(\|\| h\.origin\.clone\(\)\)/.test(driver), 'LinkHeaders ignores RetryOrigin (options)');
  assert(/retry_origin: l\.retry_origin\.clone\(\)\.or_else\(\|\| l\.origin\.clone\(\)\)/.test(driver), 'LinkHeaders ignores RetryOrigin (stored download)');
  assert(/a_browser_found_download_whose_server_insists_on_origin_finishes/.test(driver), 'the Rust test for the browser-style add is missing');
});

check('Rust parses Origin and Cookies and keeps them in memory per download', () => {
  assert(/rename = "Origin"/.test(driver) && /rename = "Cookies"/.test(driver));
  assert(/host_cookies: Vec<HostCookie>/.test(driver), 'Live has no host_cookies');
  // The sidecar's own `origin` is the video-identity mark (which video and quality), not the Origin header; tests may name either.
  const prod = sidecar.split('#[cfg(test)]')[0].replace(/\borigin\b: Option<String>|with_origin\(mut self, origin: Option<String>\)|self\.origin = origin|origin: None|\/\/\/.*$/gm, '');
  assert(!/host_cookies|cookie|origin/i.test(prod), 'the sidecar must never store them');
});

check('every ReqCtx is built with origin and host_cookies (probe, stored download, refresh)', () => {
  const built = (code) => [...code.matchAll(/(?<!-> )ReqCtx \{\n([\s\S]*?)\n\s*\}/g)].map((m) => m[1]);
  // The app's own three pass on what the page or the download gave. The fourth is a Rust test that fetches a key from a
  // server of its own with no headers.
  const app = built(run.split(/#\[cfg\(test\)\]\s*mod tests \{/)[0]);
  assert.strictEqual(app.length, 3, `expected 3 ReqCtx builds in the app, found ${app.length}`);
  assert.strictEqual(built(run).length, 4, 'a ReqCtx build this check does not know');
  for (const ctx of built(run)) assert(/\borigin: /.test(ctx) && /\bhost_cookies\b/.test(ctx), `origin or host_cookies missing in: ${ctx}`);
  for (const ctx of app) assert(!/\borigin: None|host_cookies: Vec::new/.test(ctx), `the page's headers are dropped in: ${ctx}`);
  assert(/live\.host_cookies = host_cookies/.test(run) && /live\.origin = h\.origin/.test(run), 'refresh does not update the headers');
});

check('one function picks the cookie by host; the origin-host-only gate is gone', () => {
  assert(/pub fn cookie_for\(/.test(fetchRs));
  assert(/self\.cookie_for\(url\)/.test(fetchRs));
  assert(/ORIGIN/.test(fetchRs));
  assert(/#\[test\]\s*fn each_host_gets_its_own_cookie/.test(fetchRs));
});

check('cookies are never sent to look-alike hosts (domain boundary)', () => {
  assert(/ends_with\(&format!\("\.\{domain\}"\)\)/.test(fetchRs));
});

Promise.all(pending).then(() => {
  if (failed) {
    console.log(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall stream header checks passed');
});
