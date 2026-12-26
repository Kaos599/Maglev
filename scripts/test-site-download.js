#!/usr/bin/env node
// Contract for the site's smart Download (site/assets/download.js) and the generated site/index.html.
// Plain node, no dependencies. Exits 1 on any failure.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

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

// Exercise the snapshot command with local data, without network access.
const counterDir = fs.mkdtempSync(path.join(os.tmpdir(), 'maglev-count-test-'));
try {
  const input = path.join(counterDir, 'releases.json');
  const runCounter = (...args) => spawnSync(process.execPath, [path.join(__dirname, 'snapshot-release-downloads.mjs'), ...args], { encoding: 'utf8' });
  const assets = [
    { name: 'Maglev-v1.7-arm64-v8a.apk', download_count: 11 },
    { name: 'Maglev-v1.7-armeabi-v7a.apk', download_count: 2 },
    { name: 'Maglev-v1.7-x86_64.apk', download_count: 3 },
    { name: 'Maglev-v1.7-universal.apk', download_count: 4 },
    { name: 'other.apk', download_count: 5 },
    { name: 'checksums.txt', download_count: 1000 },
  ];
  fs.writeFileSync(input, JSON.stringify([
    { tag_name: 'v1.7', draft: false, prerelease: false, published_at: '2026-12-20T00:00:00Z', assets },
    { tag_name: 'beta', draft: false, prerelease: true, assets: [{ name: 'Maglev-beta-arm64-v8a.apk', download_count: 7 }] },
    { tag_name: 'draft', draft: true, prerelease: false, assets },
    { tag_name: 'no-apk', draft: false, prerelease: false, assets: [{ name: 'checksums.txt', download_count: 3 }] },
  ]));
  const result = runCounter('--file', input);
  const json = /```json\n([\s\S]*?)\n```/.exec(result.stdout);
  const summary = json && JSON.parse(json[1]);
  check('counter: offline report succeeds with Markdown and JSON', result.status === 0 && /\| Tag \| Published \|/.test(result.stdout) && !!summary);
  check('counter: counts four ABIs and includes unknown APKs', !!summary && JSON.stringify(summary.totals) === JSON.stringify({ 'arm64-v8a': 18, 'armeabi-v7a': 2, x86_64: 3, universal: 4, total: 32 }));
  check('counter: includes prereleases and excludes drafts and releases without APKs', !!summary && summary.rows.length === 2 && summary.rows[0].published_at === '2026-12-20' && summary.rows[1].prerelease && /beta \(pre\)/.test(result.stdout));
  fs.writeFileSync(input, '{"message":"API failure"}');
  const invalid = runCounter('--file', input);
  check('counter: rejects a non-array response instead of reporting zero downloads', invalid.status !== 0 && /array/i.test(invalid.stderr));
  check('counter: --file requires a path', runCounter('--file').status !== 0);
  check('counter: --help succeeds without network', runCounter('--help').status === 0);

  const localRelease = { tag_name: 'v1', draft: false, prerelease: false, assets: [{ name: 'Maglev-v1-universal.apk', download_count: 7 }] };
  for (const pair of [[localRelease, localRelease], [{ ...localRelease, id: 42 }, { ...localRelease, id: 42 }], [{ ...localRelease, id: 42 }, localRelease]]) {
    fs.writeFileSync(input, JSON.stringify(pair));
    const duplicate = runCounter('--file', input);
    const match = /```json\n([\s\S]*?)\n```/.exec(duplicate.stdout);
    const value = match && JSON.parse(match[1]);
    check('counter: local duplicate ID or tag is counted once', duplicate.status === 0 && !!value && value.rows.length === 1 && value.totals.total === 7);
  }
  for (const bad of [{ name: 'bad.apk' }, { name: 'bad.apk', download_count: -1 }, { name: 'bad.apk', download_count: 1.5 }, { name: 'bad.apk', download_count: '7' }]) {
    fs.writeFileSync(input, JSON.stringify([{ ...localRelease, assets: [bad] }]));
    const invalidCount = runCounter('--file', input);
    check('counter: invalid local APK count fails without a report', invalidCount.status !== 0 && !invalidCount.stdout.includes('```json'));
  }
  fs.writeFileSync(input, JSON.stringify([{ tag_name: 'v1', draft: false, prerelease: false }]));
  const missingAssets = runCounter('--file', input);
  check('counter: missing local assets fails without a report', missingAssets.status !== 0 && !missingAssets.stdout.includes('```json'));
  fs.writeFileSync(input, JSON.stringify([{ ...localRelease, id: 1 }, { ...localRelease, tag_name: 'v2', id: 1 }]));
  const conflictingIds = runCounter('--file', input);
  check('counter: conflicting release identities fail', conflictingIds.status !== 0 && !conflictingIds.stdout.includes('```json'));
  for (const repeatedAssets of [
    [{ id: 8, name: 'one.apk', download_count: 7 }, { id: 8, name: 'two.apk', download_count: 7 }],
    [{ id: 8, name: 'one.apk', download_count: 7 }, { id: 8, name: 'one.apk', download_count: 7 }],
    [{ name: 'one.apk', download_count: 7 }, { name: 'one.apk', download_count: 7 }],
    [{ id: 8, name: 'one.apk', download_count: 7 }, { name: 'one.apk', download_count: 7 }],
  ]) {
    fs.writeFileSync(input, JSON.stringify([{ ...localRelease, assets: repeatedAssets }]));
    const duplicateAsset = runCounter('--file', input);
    check('counter: duplicate asset ID or filename fails without a report', duplicateAsset.status !== 0 && !duplicateAsset.stdout.includes('```json'));
  }
  for (const missingFlag of [{ tag_name: 'v1', prerelease: false, assets: [] }, { tag_name: 'v1', draft: false, assets: [] }]) {
    fs.writeFileSync(input, JSON.stringify([missingFlag]));
    const invalidFlags = runCounter('--file', input);
    check('counter: local releases require both visibility flags', invalidFlags.status !== 0 && !invalidFlags.stdout.includes('```json'));
  }

  const mock = path.join(counterDir, 'mock-fetch.cjs');
  fs.writeFileSync(mock, `
    const scans = JSON.parse(process.env.MAGLEV_TEST_PAGES);
    let scan = -1;
    global.fetch = async (url, options) => {
      const u = new URL(url);
      if (u.origin !== 'https://api.github.com' || u.pathname !== '/repos/Kaos599/Maglev/releases' || u.searchParams.get('per_page') !== '100' || options.redirect !== 'error') throw Error('unexpected request: ' + url);
      const page = Number(u.searchParams.get('page') || '1');
      if (page === 1) scan++;
      const pages = scans[Math.min(scan, scans.length - 1)];
      const data = pages[page - 1] ?? [];
      return new Response(JSON.stringify(data.body ?? data), { status: data.status || 200 });
    };
  `);
  const runPages = (pages, scans = [pages]) => spawnSync(process.execPath, ['--require', mock, path.join(__dirname, 'snapshot-release-downloads.mjs')], {
    encoding: 'utf8', env: { ...process.env, MAGLEV_TEST_PAGES: JSON.stringify(scans) },
  });
  const apiRelease = (id, tag, count) => ({ id, tag_name: tag, draft: false, prerelease: false, assets: [{ name: `Maglev-${tag}-universal.apk`, download_count: count }] });
  const newer = apiRelease(10, 'v2', 4), older = apiRelease(9, 'v1', 7);
  const paged = runPages([[newer], [newer, older], []]);
  const pagedJson = /```json\n([\s\S]*?)\n```/.exec(paged.stdout);
  const pagedSummary = pagedJson && JSON.parse(pagedJson[1]);
  check('counter: fetches older pages and counts repeated releases once', paged.status === 0 && !!pagedSummary && pagedSummary.rows.length === 2 && pagedSummary.totals.total === 11);
  const hundred = Array.from({ length: 100 }, (_, i) => apiRelease(i + 1, `v${i + 1}`, 1));
  const boundary = runPages([hundred, [hundred[99], apiRelease(101, 'v101', 3)], []]);
  const boundaryJson = /```json\n([\s\S]*?)\n```/.exec(boundary.stdout);
  const boundarySummary = boundaryJson && JSON.parse(boundaryJson[1]);
  check('counter: fetches beyond 100 releases and deduplicates a shifted boundary', boundary.status === 0 && !!boundarySummary && boundarySummary.rows.length === 101 && boundarySummary.totals.total === 103);
  const missed = apiRelease(102, 'v102', 9);
  const shifted = runPages([], [[[newer], [older], []], [[newer, missed], [older], []]]);
  check('counter: detects a release shifting into an already-read page', shifted.status !== 0 && /chang|unstable/i.test(shifted.stderr) && !shifted.stdout.includes('```json'));
  const secondScanError = runPages([], [[[newer], []], [{ status: 503, body: { message: 'unavailable' } }]]);
  check('counter: a failed verification scan never prints a partial report', secondScanError.status !== 0 && /503/.test(secondScanError.stderr) && !secondScanError.stdout.includes('```json'));
  const badPage = runPages([[newer], { body: { message: 'bad response' } }]);
  check('counter: rejects a malformed later page without a partial report', badPage.status !== 0 && !badPage.stdout.includes('```json'));
  const httpError = runPages([[newer], { status: 403, body: { message: 'rate limited' } }]);
  check('counter: reports HTTP errors on later pages', httpError.status !== 0 && /403/.test(httpError.stderr) && !httpError.stdout.includes('```json'));
  const missingId = runPages([[{ tag_name: 'v1', draft: false, prerelease: false, assets: [] }]]);
  check('counter: rejects a release without an API identity', missingId.status !== 0 && !missingId.stdout.includes('```json'));
  const missingCount = runPages([[{ ...newer, assets: [{ name: 'Maglev-v2-universal.apk' }] }]]);
  check('counter: rejects an API APK without a valid download count', missingCount.status !== 0 && !missingCount.stdout.includes('```json'));
  const missingFlags = runPages([[{ id: 2, tag_name: 'v2', assets: [] }]]);
  check('counter: rejects an API release without visibility flags', missingFlags.status !== 0 && !missingFlags.stdout.includes('```json'));
  const noReleases = runPages([[]]);
  check('counter: an empty API result produces a zero total', noReleases.status === 0 && /"total": 0/.test(noReleases.stdout));
} finally {
  fs.rmSync(counterDir, { recursive: true, force: true });
}

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
