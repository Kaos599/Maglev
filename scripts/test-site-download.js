#!/usr/bin/env node
// Contract for the site's smart Download (site/assets/download.js) and the generated site/index.html.
// Plain node, no dependencies. Exits 1 on any failure.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let failed = 0;
const check = (name, cond) => {
  if (cond) console.log(`ok   ${name}`);
  else { failed++; console.log(`FAIL ${name}`); }
};

const dl = require(path.join(ROOT, 'site/assets/download.js'));
const releases = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/site/releases.json'), 'utf8'));

const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1';

// ---- pickLatest
const apk = (tag, kinds = ['universal']) => kinds.map((k) => ({ name: `Maglev-${tag}-${k}.apk`, size: 1, browser_download_url: `https://x/${tag}/${k}.apk` }));
const rel = (tag, over = {}) => ({ tag_name: tag, draft: false, prerelease: false, published_at: '2026-01-01T00:00:00Z', assets: apk(tag), ...over });

const latest = dl.pickLatest(releases);
check('pickLatest: fixture gives the newest release', latest && latest.tag_name === 'v0.25');
check('pickLatest: skips a draft', dl.pickLatest([rel('v9', { draft: true }), rel('v8')]).tag_name === 'v8');
check('pickLatest: skips a prerelease', dl.pickLatest([rel('v9', { prerelease: true }), rel('v8')]).tag_name === 'v8');
check('pickLatest: skips a release without APKs', dl.pickLatest([rel('v9', { assets: [{ name: 'Maglev-v9.apks', size: 1, browser_download_url: 'https://x' }] }), rel('v8')]).tag_name === 'v8');
check('pickLatest: skips a release with no assets at all', dl.pickLatest([rel('v9', { assets: [] }), rel('v8')]).tag_name === 'v8');
check('pickLatest: newest by published_at, whatever the order', dl.pickLatest([rel('v1', { published_at: '2026-01-01T00:00:00Z' }), rel('v2', { published_at: '2026-03-01T00:00:00Z' }), rel('v3', { published_at: '2026-02-01T00:00:00Z' })]).tag_name === 'v2');
check('pickLatest: null when nothing fits', dl.pickLatest([rel('v9', { draft: true })]) === null);
check('pickLatest: null for junk', dl.pickLatest(null) === null && dl.pickLatest({}) === null && dl.pickLatest([]) === null);

// ---- pickAsset
const kindOf = (env) => dl.pickAsset(latest, env);
const r1 = kindOf({ userAgent: ANDROID, platform: 'Linux aarch64' });
check('pickAsset: Android with aarch64 platform -> arm64', r1.kind === 'arm64' && r1.asset.name === 'Maglev-v0.25-arm64-v8a.apk');
const r1b = kindOf({ userAgent: ANDROID.replace('Linux;', 'Linux; arm64;'), platform: 'Linux armv8l' });
check('pickAsset: armv8l platform wins over an arm64 word in the UA -> universal', r1b.kind === 'universal');
const r2 = kindOf({ userAgent: ANDROID, platform: 'Linux', architecture: 'arm', bitness: '64' });
check('pickAsset: UA-CH arm + 64 -> arm64', r2.kind === 'arm64');
check('pickAsset: UA-CH arm + 32 -> universal', kindOf({ userAgent: ANDROID, platform: 'Linux', architecture: 'arm', bitness: '32' }).kind === 'universal');
const r3 = kindOf({ userAgent: ANDROID, platform: 'Linux' });
check('pickAsset: Android with no signal -> universal', r3.kind === 'universal' && r3.asset.name === 'Maglev-v0.25-universal.apk');
check('pickAsset: Android armv7l -> universal', kindOf({ userAgent: ANDROID, platform: 'Linux armv7l' }).kind === 'universal');
check('pickAsset: Android armv8l -> universal', kindOf({ userAgent: ANDROID, platform: 'Linux armv8l' }).kind === 'universal');
const r4 = kindOf({ userAgent: ANDROID, platform: 'Linux x86_64' });
check('pickAsset: Android x86_64 -> x86_64', r4.kind === 'x86_64' && r4.asset.name === 'Maglev-v0.25-x86_64.apk');
check('pickAsset: UA-CH x86 + 64 on Android -> x86_64', kindOf({ userAgent: ANDROID, platform: 'Linux', architecture: 'x86', bitness: '64' }).kind === 'x86_64');
check('pickAsset: Android via UA-CH platform only', kindOf({ userAgent: '', uaPlatform: 'Android', platform: 'Linux aarch64' }).kind === 'arm64');
const rm = kindOf({ userAgent: MAC, platform: 'MacIntel' });
check('pickAsset: Mac -> desktop with the universal file', rm.kind === 'desktop' && rm.asset.name === 'Maglev-v0.25-universal.apk');
const rw = kindOf({ userAgent: WIN, platform: 'Win32' });
check('pickAsset: Windows -> desktop with the universal file', rw.kind === 'desktop' && rw.asset.name === 'Maglev-v0.25-universal.apk');
check('pickAsset: iPhone -> desktop mode', kindOf({ userAgent: IPHONE, platform: 'iPhone' }).kind === 'desktop');
check('pickAsset: an arm64 Mac is still desktop', kindOf({ userAgent: MAC, platform: 'MacIntel', architecture: 'arm', bitness: '64' }).kind === 'desktop');
check('pickAsset: an aarch64 Linux desktop is still desktop', kindOf({ userAgent: 'Mozilla/5.0 (X11; Linux aarch64)', platform: 'Linux aarch64' }).kind === 'desktop');
check('pickAsset: empty env -> desktop', kindOf({}).kind === 'desktop' && kindOf(undefined).kind === 'desktop');
const noArm = { ...latest, assets: latest.assets.filter((a) => !/arm64/.test(a.name)) };
const rf = dl.pickAsset(noArm, { userAgent: ANDROID, platform: 'Linux aarch64' });
check('pickAsset: missing arm64 file falls back to universal', rf.kind === 'universal' && rf.asset.name === 'Maglev-v0.25-universal.apk');
check('pickAsset: never offers the .apks bundle', latest.assets.some((a) => /\.apks$/.test(a.name)) && ![r1, r2, r3, r4, rm, rw, rf].some((r) => /\.apks$/.test(r.asset.name)));
const onlyArm = { ...latest, assets: latest.assets.filter((a) => /arm64/.test(a.name)) };
check('pickAsset: no universal file -> still an APK, never the bundle', /\.apk$/.test(dl.pickAsset(onlyArm, { userAgent: MAC }).asset.name));
check('pickAsset: null release -> null', dl.pickAsset(null, {}) === null);

// ---- formatSize and label
check('formatSize: 23715651 -> 24 MB', dl.formatSize(23715651) === '24 MB');
check('formatSize: 54858588 -> 55 MB', dl.formatSize(54858588) === '55 MB');
check('formatSize: 3.5 MB keeps a decimal', dl.formatSize(3.5e6) === '3.5 MB');
check('formatSize: 500 KB', dl.formatSize(500000) === '500 KB');
check('formatSize: junk -> empty', dl.formatSize(undefined) === '' && dl.formatSize(-1) === '' && dl.formatSize(NaN) === '');
check('versionOf strips the v', dl.versionOf('v0.25') === '0.25' && dl.versionOf('v0.19-beta') === '0.19-beta');
const labelButton = (textContent) => ({
  querySelector: (selector) => selector === '[data-dl-label]' ? { textContent } : null,
});
check('buttonLabel keeps the localized words without surrounding space', dl.buttonLabel(labelButton('  نزّل الأحدث  ')) === 'نزّل الأحدث');
check('buttonLabel falls back for a blank label', dl.buttonLabel(labelButton('  ')) === 'Download latest');
check('buttonLabel falls back for a missing span', dl.buttonLabel({ querySelector: () => null }) === 'Download latest');
check('buttonLabel retains the English fallback for release data', dl.buttonLabel(latest, r1.asset) === 'Download latest');
const oldLink = 'https://github.com/Kaos599/Maglev/releases/download/v1.7/Maglev-v1.7-universal.apk';
check('a comparison link keeps its words and announces the current release',
  dl.releaseLabel('Maglev 1.7 herunterladen', oldLink, 'v1.8.2') === 'Maglev 1.8.2 herunterladen');
check('a link without a version keeps its accessible name',
  dl.releaseLabel('Maglev', oldLink, 'v1.8.2') === 'Maglev' && dl.releaseLabel(null, oldLink, 'v1.8.2') === null);
check('buttonTitle: Download Maglev 0.25, 24 MB', dl.buttonTitle(latest, r1.asset) === 'Download Maglev 0.25, 24 MB');
check('buttonTitle keeps the localized word order and current APK size',
  dl.buttonTitle(latest, r1.asset, 'Maglev 1.7 herunterladen', oldLink) === 'Maglev 0.25 herunterladen, 24 MB');
check('buttonTitle keeps an RTL title without adding a separator for an unknown size',
  dl.buttonTitle(latest, {}, 'نزّل Maglev 1.7', oldLink) === 'نزّل Maglev 0.25');
check('refreshing a tooltip replaces the previous size',
  dl.buttonTitle(latest, r1.asset, 'Maglev 1.7 herunterladen, 3.5 MB', oldLink) === 'Maglev 0.25 herunterladen, 24 MB');
check('recentReleases: at most 5, newest first, only usable', (() => { const l = dl.recentReleases(releases, 5); return l.length === 5 && l[0].tag_name === 'v0.25'; })());
check('fileLabel: plain English', /most phones/i.test(dl.fileLabel('arm64')) && /any device/i.test(dl.fileLabel('universal')));

// ---- download dialog model
const all = dl.recentReleases(releases, 5);
const dAnd = dl.buildDialog(latest, { userAgent: ANDROID, platform: 'Linux aarch64' }, all);
check('dialog: heading names the version', dAnd.heading === 'Downloading Maglev 0.25');
check('dialog: second line names the kind, file and size', dAnd.summary === 'For most phones \u00b7 arm64-v8a \u00b7 24 MB');
check('dialog: release date in words', dAnd.released === 'Released 16 Nov 2026');
check('dialog: retry link is the picked file', dAnd.retryUrl.endsWith('Maglev-v0.25-arm64-v8a.apk'));
check('dialog: 4 files, only the pick is marked "Picked for your phone"', dAnd.files.length === 4 && dAnd.files.filter((f) => f.picked).length === 1 && dAnd.files.find((f) => f.picked).part === 'arm64-v8a' && dAnd.files.find((f) => f.picked).badge === 'Picked for your phone');
check('dialog: rows carry plain name, technical name and size', dAnd.files.every((f) => f.name && f.tech && /MB$/.test(f.size) && /^https:\/\//.test(f.url)));
check('dialog: no QR on a phone', dAnd.qr === null && dAnd.desktop === false);
check('dialog: older versions exclude the latest, 4 of them, 4 files each', dAnd.older.length === 4 && dAnd.older[0].version === '0.24' && dAnd.older.every((o) => o.files.length === 4));
check('dialog: All releases link and next-step line', dAnd.allReleasesUrl === 'https://github.com/Kaos599/Maglev/releases' && /Step 2 below/.test(dAnd.next));
const dDesk = dl.buildDialog(latest, { userAgent: MAC, platform: 'MacIntel' }, all);
check('dialog desktop: heading says get it on your phone', dDesk.heading === 'Get Maglev on your phone');
check('dialog desktop: no "started", "Download again" or "tap the file" lines', dDesk.retryUrl === '' && dDesk.next === '' && dDesk.summary === '');
check('dialog desktop: QR leads with the Android-phone title and copy', dDesk.qr && dDesk.qr.title === 'Scan with your Android phone' && dDesk.qr.text === 'Maglev is an Android app. Scan this with your phone to get it.');
check('dialog desktop: "Or download a file" with universal Recommended', dDesk.pickTitle === 'Or download a file' && dDesk.files.length === 4 && dDesk.files.find((f) => f.picked).part === 'universal' && dDesk.files.find((f) => f.picked).badge === 'Recommended');
check('dialog desktop: still has older versions and All releases', dDesk.older.length === 4 && /releases$/.test(dDesk.allReleasesUrl));
check('dialog: Android with no signal -> universal line', dl.buildDialog(latest, { userAgent: ANDROID, platform: 'Linux' }, all).summary === 'For any device \u00b7 universal \u00b7 55 MB');
check('dialog: null for a release without APKs', dl.buildDialog({ tag_name: 'v1', assets: [] }, {}, []) === null);
const fb = dl.fallbackDialog('0.25', 'https://x/u.apk');
check('dialog fallback desktop: QR, no retry', dl.fallbackDialog('0.25', 'https://x/u.apk', true).qr && dl.fallbackDialog('0.25', 'https://x/u.apk', true).retryUrl === '');
check('dialog fallback: baked version heading, no files', fb.heading === 'Downloading Maglev 0.25' && fb.files.length === 0 && fb.retryUrl === 'https://x/u.apk');
check('formatDate', dl.formatDate('2026-11-16T12:32:35Z') === '16 Nov 2026' && dl.formatDate('') === '' && dl.formatDate('junk') === '');

// ---- privacy-first CTA tracking helpers
check('detectAbiFromHref: arm64-v8a', dl.detectAbiFromHref('https://github.com/Kaos599/Maglev/releases/download/v1.7/Maglev-v1.7-arm64-v8a.apk') === 'arm64-v8a');
check('detectAbiFromHref: armeabi-v7a', dl.detectAbiFromHref('Maglev-v1.7-armeabi-v7a.apk') === 'armeabi-v7a');
check('detectAbiFromHref: x86_64', dl.detectAbiFromHref('Maglev-v1.7-x86_64.apk?ref=1') === 'x86_64');
check('detectAbiFromHref: universal', dl.detectAbiFromHref('https://example.com/Maglev-v1.7-universal.apk') === 'universal');
check('detectAbiFromHref: unknown for non-matching URL', dl.detectAbiFromHref('https://example.com/Maglev-v1.7.apks') === 'unknown' && dl.detectAbiFromHref('') === 'unknown');
check('isComparePage: matches /compare and -alternative', dl.isComparePage('/maglev/compare') && dl.isComparePage('/maglev/compare/') && dl.isComparePage('/maglev/1dm-alternative') && dl.isComparePage('/maglev/1dm-alternative/'));
check('isComparePage: false for home and feature pages', !dl.isComparePage('/maglev') && !dl.isComparePage('/maglev/youtube-downloader-android'));
check('classifyCtaHref: obtainium host and scheme', dl.classifyCtaHref('https://apps.obtainium.imranr.dev/redirect?r=obtainium://add/https://github.com/Kaos599/Maglev') === 'obtainium_click' && dl.classifyCtaHref('obtainium://add/https://github.com/Kaos599/Maglev') === 'obtainium_click');
check('classifyCtaHref: orion store exact hosts', dl.classifyCtaHref('https://rookieenough.github.io/Orion-Data/redirect.html?id=maglev') === 'orion_store_click' && dl.classifyCtaHref('https://orion.store/apps/maglev') === 'orion_store_click');
check('classifyCtaHref: rejects loose obtainium/orion substrings', dl.classifyCtaHref('https://example.com/blog/obtainium-review') === null && dl.classifyCtaHref('https://example.com/orion-nebula') === null && dl.classifyCtaHref('https://rookieenough.github.io/other') === null);
check('classifyCtaHref: github releases page', dl.classifyCtaHref('https://github.com/Kaos599/Maglev/releases') === 'github_releases_click' && dl.classifyCtaHref('https://github.com/Kaos599/Maglev/releases/tag/v1.7') === 'github_releases_click');
check('classifyCtaHref: does not misclassify APK download as github_releases_click', dl.classifyCtaHref('https://github.com/Kaos599/Maglev/releases/download/v1.7/Maglev-v1.7-universal.apk') === null);
check('classifyCtaHref: null for unrelated link', dl.classifyCtaHref('https://harshdayal.dev/maglev/faq') === null && dl.classifyCtaHref('') === null);
check('isValidEndpoint: accepts relative / and https: only', dl.isValidEndpoint('/collect') && dl.isValidEndpoint('https://stats.example.com/e') && !dl.isValidEndpoint('//evil.com/e') && !dl.isValidEndpoint('http://insecure.example.com/e') && !dl.isValidEndpoint('javascript:alert(1)') && !dl.isValidEndpoint(''));
check('isChecksumDetails: matches verify and SHA-256', dl.isChecksumDetails('Verify the download (SHA-256)') && dl.isChecksumDetails('Checksums') && !dl.isChecksumDetails('Older versions'));
check('isTrackingBlocked: respects DNT and GPC', dl.isTrackingBlocked({ doNotTrack: '1' }) && dl.isTrackingBlocked({ globalPrivacyControl: true }) && !dl.isTrackingBlocked({ doNotTrack: '0', globalPrivacyControl: false }) && !dl.isTrackingBlocked({}));
check('track: safe no-op in node without window/location', typeof dl.track('apk_download_click', { abi: 'universal' }) === 'boolean');

// ---- mocked DOM/event tests for track() and init() wiring
(() => {
  const vm = require('vm');
  const dlSrc = fs.readFileSync(path.join(ROOT, 'site/assets/download.js'), 'utf8');

  function runWithMockDom({ pathname = '/maglev', doNotTrack = '0', globalPrivacyControl = false, endpoint = '' } = {}) {
    const dispatched = [];
    const beacons = [];
    const docListeners = {};
    const dlListeners = [];
    const verifyListeners = [];
    const verifyEl = {
      id: 'verify',
      open: false,
      querySelector: (s) => (s === 'summary' ? { textContent: "Check it's the real Maglev" } : null),
      textContent: "Check it's the real Maglev",
      addEventListener: (ev, fn) => { if (ev === 'toggle') verifyListeners.push(fn); },
    };
    const apkBtn = {
      href: 'https://github.com/Kaos599/Maglev/releases/download/v1.7/Maglev-v1.7-arm64-v8a.apk',
      getAttribute: (n) => (n === 'href' ? 'https://github.com/Kaos599/Maglev/releases/download/v1.7/Maglev-v1.7-arm64-v8a.apk' : null),
      hasAttribute: (n) => n === 'data-dl',
      closest: () => null,
      addEventListener: (ev, fn) => { if (ev === 'click') dlListeners.push(fn); },
    };
    const windowObj = {
      MAGLEV_ANALYTICS_ENDPOINT: endpoint,
      dispatchEvent: (ev) => dispatched.push(ev),
    };
    function MockCustomEvent(type, init) {
      this.type = type;
      this.detail = init && init.detail;
    }
    const sandbox = {
      window: windowObj,
      self: windowObj,
      location: { pathname },
      navigator: {
        userAgent: ANDROID,
        platform: 'Linux aarch64',
        doNotTrack,
        globalPrivacyControl,
        sendBeacon: (url, body) => { beacons.push({ url, body }); return true; },
      },
      CustomEvent: MockCustomEvent,
      Blob: function MockBlob(parts, opts) { this.parts = parts; this.type = opts && opts.type; },
      URL,
      HTMLDialogElement: undefined, // skip modal rendering during click test
      AbortController: undefined,
      fetch: () => Promise.reject(new Error('offline in test')),
      setTimeout,
      clearTimeout,
      document: {
        currentScript: null,
        documentElement: { lang: 'en', classList: { add: () => {}, remove: () => {} } },
        getElementById: () => null,
        querySelectorAll: (sel) => {
          if (sel === '[data-dl]') return [apkBtn];
          if (sel === 'details') return [verifyEl];
          return [];
        },
        addEventListener: (ev, fn) => { (docListeners[ev] = docListeners[ev] || []).push(fn); },
      },
    };
    vm.runInNewContext(dlSrc, sandbox);
    return { api: windowObj.MaglevDownload, dispatched, beacons, docListeners, dlListeners, verifyEl, verifyListeners, apkBtn };
  }

  const m1 = runWithMockDom({ pathname: '/maglev/fa/compare', endpoint: 'https://stats.example.com/cta' });
  m1.dlListeners.forEach((fn) => fn({ preventDefault: () => {} }));
  const e1 = m1.dispatched.map((e) => e.detail);
  check('DOM: CustomEvent maglev:cta carries event, page and abi',
    m1.dispatched.length === 2 && m1.dispatched[0].type === 'maglev:cta'
    && e1[0].event === 'apk_download_click' && e1[0].page === '/maglev/fa/compare' && e1[0].abi === 'arm64-v8a');
  check('DOM: compare_to_download_click fires on /maglev/fa/compare',
    e1[1] && e1[1].event === 'compare_to_download_click' && e1[1].abi === 'arm64-v8a');
  check('DOM: sendBeacon uses text/plain Blob for valid https endpoint',
    m1.beacons.length === 2 && m1.beacons[0].url === 'https://stats.example.com/cta' && m1.beacons[0].body.type === 'text/plain');

  // Verify non-double-firing: document click on a [data-dl] .apk link emits nothing extra.
  m1.docListeners.click.forEach((fn) => fn({ target: { closest: () => m1.apkBtn } }));
  check('DOM: document click ignores [data-dl] .apk link (no double-fire)', m1.dispatched.length === 2);

  // Checksum <details id="verify"> toggle: open fires checksum_expand, close does not.
  m1.verifyEl.open = true;
  m1.verifyListeners.forEach((fn) => fn());
  m1.verifyEl.open = false;
  m1.verifyListeners.forEach((fn) => fn());
  const verifyEvents = m1.dispatched.filter((e) => e.detail.event === 'checksum_expand');
  check('DOM: det.id === verify fires checksum_expand only on open', verifyEvents.length === 1);

  // DNT/GPC suppression blocks both CustomEvent and sendBeacon.
  const mDnt = runWithMockDom({ doNotTrack: '1', endpoint: 'https://stats.example.com/cta' });
  mDnt.api.track('apk_download_click', { abi: 'universal' });
  const mGpc = runWithMockDom({ globalPrivacyControl: true, endpoint: 'https://stats.example.com/cta' });
  mGpc.api.track('apk_download_click', { abi: 'universal' });
  check('DOM: DNT and GPC suppress CustomEvent and sendBeacon',
    mDnt.dispatched.length === 0 && mDnt.beacons.length === 0 && mGpc.dispatched.length === 0 && mGpc.beacons.length === 0);

  // Invalid endpoint sends zero beacons while still dispatching local CustomEvent.
  const mBad = runWithMockDom({ endpoint: 'http://insecure.example.com/cta' });
  mBad.api.track('obtainium_click', {});
  check('DOM: invalid http:// endpoint sends zero beacons', mBad.dispatched.length === 1 && mBad.beacons.length === 0);
})();

// ---- generated page
const html = fs.readFileSync(path.join(ROOT, 'site/index.html'), 'utf8');
const anchors = [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]);
const faqStart = html.indexOf('id="faq"');
const outsideFaq = (a) => html.indexOf(a) < faqStart || html.indexOf(a) > html.indexOf('</section>', faqStart);
const latestLinks = anchors.filter((a) => /href="[^"]*\/releases\/latest"/.test(a) && outsideFaq(a));
check('index.html: no link to releases/latest outside the FAQ prose', latestLinks.length === 0);
const dlButtons = anchors.filter((a) => /data-dl=/.test(a));
check('index.html: at least 4 smart Download buttons', dlButtons.length >= 4);
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).expo.version;
const baked = `https://github.com/Kaos599/Maglev/releases/download/v${version}/Maglev-v${version}-universal.apk`;
check('index.html: every smart button bakes the universal APK of the app.json version', dlButtons.length > 0 && dlButtons.every((a) => a.includes(`href="${baked}"`)));
check('index.html: no button text says arm64 any more', !dlButtons.some((a) => /arm64/.test(a)));
check('index.html: "All releases on GitHub" link exists', /<a[^>]*href="https:\/\/github\.com\/Kaos599\/Maglev\/releases"[^>]*>[^<]*All releases on GitHub/.test(html));
check('index.html: static fallback lists the baked version\'s four APKs', ['arm64-v8a', 'armeabi-v7a', 'x86_64', 'universal'].every((k) => html.includes(`/download/v${version}/Maglev-v${version}-${k}.apk"`)));
check('index.html: main button label is "Download latest"', /data-dl="main"[^>]*>[\s\S]*?<span data-dl-label>Download latest<\/span>/.test(html));
check('index.html: includes download.js with defer', /<script src="\/maglev\/assets\/download\.js" defer><\/script>/.test(html));
check('QR svg is committed and download.js uses it', fs.existsSync(path.join(ROOT, 'site/assets/qr-maglev.svg')) && fs.readFileSync(path.join(ROOT, 'site/assets/download.js'), 'utf8').includes('qr-maglev.svg'));
check('index.html: no Other-files block left in the install section', !html.includes('id="other-files"') && !html.includes('data-dl-versions'));
check('index.html: files and All releases still reachable without JS (noscript)', /<noscript>[\s\S]*All releases on GitHub[\s\S]*<\/noscript>/.test(html));
check('index.html: JSON-LD downloadUrl unchanged', html.includes('"downloadUrl":"https://github.com/Kaos599/Maglev/releases/latest"') || html.includes('"downloadUrl": "https://github.com/Kaos599/Maglev/releases/latest"'));

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
