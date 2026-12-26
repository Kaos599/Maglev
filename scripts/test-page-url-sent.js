#!/usr/bin/env node
// The app must send the page the user was on as `pageUrl` with every browser download, so the engine can keep it
// (it is what a refresh later opens). Field path: TS options.pageUrl -> MaglevNativeBridge.addDownload -> Kotlin
// MaglevEngineModule "addDownload" -> EngineHost.addDownload (Json.snakeify) -> Rust DownloadOptions.page_url.
const fs = require('fs');
const { readRustModule } = require('./lib/rust-module');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let failed = 0;
function check(name, cond) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}`); }
}

// Load a TS file; `extra` supplies its relative imports.
function load(file, extra = {}) {
  const js = ts.transpileModule(read(file), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(js, { module: mod, exports: mod.exports, require: (n) => extra[n] ?? require(n), Promise }, { filename: file });
  return mod.exports;
}

// 1. The helper: a web page is sent, anything else is not (never invent one).
const helperPath = 'components/browser/pageUrlOption.ts';
const hasHelper = fs.existsSync(path.join(__dirname, '..', helperPath));
check('pageUrlOption.ts exists', hasHelper);
let pageUrlOption = () => { throw new Error('missing'); };
let startFound = null;
if (hasHelper) {
  let privateOn = false;
  ({ pageUrlOption } = load(helperPath, { '../../utils/prefs/browser': { getBrowserPrefs: () => ({ privateBrowsing: privateOn }) } }));
  privateOn = true;
  check('nothing is sent while Private browsing is on', JSON.stringify(pageUrlOption('https://site.test/watch')) === '{}');
  privateOn = false;
  ({ startFound } = load('components/browser/startFound.ts', { './pageUrlOption': { pageUrlOption }, './defaultName': load('components/browser/defaultName.ts', { '../../utils/browser/popups.ts': require('../utils/browser/popups.ts') }) }));
}
const safe = (f) => { try { return f(); } catch { return 'threw'; } };
check('https page is sent', JSON.stringify(safe(() => pageUrlOption('https://site.test/watch?v=1'))) === '{"pageUrl":"https://site.test/watch?v=1"}');
check('empty, undefined, about: and file: are not sent', ['', undefined, null, 'about:blank', 'file:///x', 'javascript:1'].every((u) => JSON.stringify(safe(() => pageUrlOption(u))) === '{}'));

(async () => {
  // 2. startFound (found items and the batch sheet) passes it to startDownload.
  if (startFound) {
    let seen = null;
    const deps = {
      headersFor: async () => ({}),
      probeUrl: async () => ({ ok: true }),
      startDownload: async (_u, o) => { seen = o; return { ok: true, id: 'dl_1' }; },
    };
    await startFound(deps, { url: 'https://cdn.test/a.mp4', pageUrl: 'https://site.test/p', userAgent: 'ua' });
    check('startFound sends pageUrl to startDownload', !!seen && seen.pageUrl === 'https://site.test/p');
    await startFound(deps, { url: 'https://cdn.test/a.mp4', pageUrl: '', userAgent: 'ua' });
    check('startFound sends no pageUrl when it has none', !!seen && !('pageUrl' in seen));
    const item = { url: 'https://cdn.test/media.pho', pageUrl: '', userAgent: 'ua' };
    deps.probeUrl = async () => ({ ok: true, name: 'media.pho', contentType: 'video/mp4' });
    await startFound(deps, item, { name: 'Sample players.pho', queued: true });
    check('batch uses the probed media type after discovery', seen.name === 'Sample players.mp4' && seen.queued);
    await startFound(deps, item);
    check('batch preserves the media stem without title naming', seen.name === 'media.mp4');
    await startFound(deps, item, { name: 'clip.mp4.pho' });
    check('batch does not add the same extension twice', seen.name === 'clip.mp4');
    const token = 'QwErTyUioPzXcVbNma3Dc.27.PQAZXCV';
    const video = { ...item, url: 'https://cdn.test/' + token };
    deps.probeUrl = async () => ({ ok: true, name: token, contentType: 'video/mp4' });
    const { preferredFoundFileName } = load('components/browser/defaultName.ts', { '../../utils/browser/popups.ts': require('../utils/browser/popups.ts') });
    const choose = (probe) => preferredFoundFileName({
      pageTitle: 'Orchard episode 3', pageUrl: '', itemName: token, video: true,
      probeName: probe.name, mime: probe.contentType, titleFirst: true,
    });
    await startFound(deps, video, { queued: true }, choose);
    check('queued batch resolves titles after learning a video type', seen.name === 'Orchard episode 3.mp4' && seen.queued);
    deps.probeUrl = async () => ({ ok: true, name: token + '.mp4', contentType: 'video/mp4' });
    await startFound(deps, video, {}, choose);
    check('batch recognizes a token after the native probe appends the container', seen.name === 'Orchard episode 3.mp4');
    await startFound(deps, video, { name: 'Custom.mp4' }, choose);
    check('explicit name wins over a batch suggestion', seen.name === 'Custom.mp4');
    await startFound(deps, video);
    check('no automatic token title without a suggestion', !seen.name);
  } else {
    check('startFound sends pageUrl to startDownload', false);
  }

  // 3. Every other start path.
  const found = read('components/browser/FoundDownload.tsx');
  const stream = read('components/browser/StreamSheet.tsx');
  const browser = read('app/browser.tsx');
  check('FoundDownloadSheet start() sends the page (single file, long-press media menu)', /startDownload\(t\.url, \{[^}]*\(t\.isPrivate \? \{\} : pageUrlOption\(t\.pageUrl\)\)/s.test(found));
  check('StreamSheet start() sends the page (stream sheet, media-menu manifests)', /startDownload\((?:it\.url|startUrl), \{[\s\S]*?\(it\.private \? \{\} : pageUrlOption\(it\.pageUrl \|\| pageUrl\)\)/.test(stream));
  // The batch adds its files in startBatch.ts, also after a restart. The browser gives it the page once, in the plan.
  {
    const prefs = { privateBrowsing: false };
    const marks = load('components/browser/foundButtonMarks.ts', { '../../utils/browser/foundButton': await import('../utils/browser/foundButton.ts'), '../../utils/prefs/browser': { getBrowserPrefs: () => prefs } });
    const { startBatchFile } = load('components/browser/startBatch.ts', { './foundButtonMarks': marks, './startFound': { startFound }, './foundBatch': await import('../components/browser/foundBatch.ts'), '../../utils/browser/batchJournal': await import('../utils/browser/batchJournal.ts') });
    const sent = async (item, page, mark, more, id = 'dl_1') => {
      let options = null;
      const deps = { headersFor: async (t) => ({ Referer: t.pageUrl }), probeUrl: async () => ({ ok: true, name: 'a.pdf' }), startDownload: async (_u, o) => { options = o; return { ok: true, id }; } };
      await startBatchFile(deps, { queued: true, names: {}, to: { sort: false }, page, nameFilesAfterPage: false, mark, ...more }, { id: 'a', url: 'https://cdn.test/a.pdf', name: 'a.pdf', kind: 'document', ext: 'pdf', mime: null, stream: null, ...item }, false, (raw) => raw);
      return options;
    };
    const page = { url: 'https://site.test/list' };
    const own = await sent({ pageUrl: 'https://site.test/own' }, page, 'files:1');
    const none = await sent({ pageUrl: null }, page);
    check('batch sheet goes through startFound with the page: the file\'s own, else the one on screen', own.pageUrl === 'https://site.test/own' && none.pageUrl === 'https://site.test/list' && none.headers.Referer === 'https://site.test/list');
    check('a private batch sends no page, also once private browsing is off', !('pageUrl' in await sent({ pageUrl: 'https://site.test/own' }, page, undefined, { private: true })));
    // The Found button's own note of the page, in memory only.
    const list = 'https://site.test/list';
    check('the Found button follows a batch on its page', marks.isFromPage('dl_1', list));
    // The browser closes when its last screen goes, which ends a private session too.
    const closeBrowser = marks.forgetStartedPages;
    closeBrowser();
    check('and still does once the browser was closed, as a start in Add a link does while the Browser tab is hidden', marks.isFromPage('dl_1', list));
    let privateOnes = 1;
    const noted = async (visit, meanwhile = () => {}, after = () => {}) => {
      const id = `dl_private_${privateOnes++}`;
      const plan = { private: true, visit: visit() };
      meanwhile();
      await sent({ pageUrl: null }, page, undefined, plan, id);
      after();
      return marks.isFromPage(id, list);
    };
    prefs.privateBrowsing = true;
    check('a private batch too, while its private session lasts', await noted(() => marks.visitOf(true)));
    check('a private batch that is still adding when the session ends leaves no page behind, also in the next session', !(await noted(() => marks.visitOf(true), closeBrowser)));
    check('and one that was added leaves none once the session ends', !(await noted(() => marks.visitOf(true), undefined, closeBrowser)) && marks.isFromPage('dl_1', list));
    prefs.privateBrowsing = false;
    check('nor does a Retry of its files once private browsing is off', !(await noted(() => marks.visitOf(true))));
    check('nor does a file of a private page that stayed open after private browsing was turned off',
      /const visit = visitOf\(t\.isPrivate \|\| getBrowserPrefs\(\)\.privateBrowsing\);/.test(read('components/browser/FoundDownload.tsx')) && /const visit = visitOf\(it\.private === true \|\| getBrowserPrefs\(\)\.privateBrowsing\);/.test(read('components/browser/StreamSheet.tsx')) && marks.visitOf(true) === 0);
    check('and with the batch\'s mark, when it has one', own.origin === 'files:1:a' && !('origin' in none));
    check('the browser gives the batch its page', /page: \{ url: page\?\.url, /.test(browser) && /startBatchFile\(deps, plan, item, /.test(browser));
  }
  check('the media menu link and stream paths carry the page they were on', /pageUrl: d\.page\?\.url \?\? ''/.test(browser) && /pageUrl: hit\.pageUrl \|\| d\.page\?\.url/.test(browser));
  check('add-download (typed link, share) never invents a page', !/pageUrlOption/.test(read('app/add-download.tsx')));

  // 4. The native side keeps the field.
  const bridge = read('modules/maglev-engine/src/MaglevNativeBridge.ts');
  const host = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt');
  const rs = readRustModule('native/maglev-core/src/http_dl/driver.rs');
  check('bridge forwards the options object unchanged', /addDownload\(url: string, options: DownloadOptions = \{\}\)[\s\S]{0,120}route\('addDownload', url, options\)/.test(bridge));
  check('EngineHost snakeifies options (pageUrl -> page_url)', /Json\.snakeify\(options\)/.test(host.slice(host.indexOf('fun addDownload('), host.indexOf('fun pauseDownload('))));
  check('Rust DownloadOptions reads page_url', /pub page_url: Option<String>,/.test(rs));

  process.exit(failed ? 1 : 0);
})();
