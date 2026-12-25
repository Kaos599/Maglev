#!/usr/bin/env node
// Save as PDF in the browser's page menu: the row's words, what each answer shows, and that the browser view uses
// the native rules. The rules themselves (specs/save-page/) run in SavePageTest.kt.
// Needs Node 22.18+ (runs the TypeScript source directly).
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  ok   ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra ? ' (' + extra + ')' : '')); }
}
const read = (rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; } };
require('node:module').registerHooks({
  resolve(spec, ctx, next) {
    try { return next(spec, ctx); } catch (e) {
      if (spec.startsWith('.') && !/\.\w+(\?.*)?$/.test(spec)) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});

const BROWSER = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/browser';
const kt = read(BROWSER + '/SavePage.kt');
const view = read(BROWSER + '/MaglevBrowserView.kt');
const mod = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
const ts = read('modules/maglev-engine/src/MaglevBrowser.tsx');
const scr = read('app/browser.tsx');
const between = (s, a, b) => { const i = s.indexOf(a); if (i < 0) return ''; const j = s.indexOf(b, i + a.length); return s.slice(i, j < 0 ? undefined : j); };

async function main() {
  console.log('words');
  let m = {};
  try { m = await import('../utils/browser/savePage.ts'); } catch (e) { check('utils/browser/savePage.ts loads', false, e.message); }
  if (m.savePageRow) {
    const ready = m.savePageRow({ webPage: true, loading: false, failed: false });
    const loading = m.savePageRow({ webPage: true, loading: true, failed: false });
    check('a loaded page can be saved, and the row says what comes next', !ready.disabled && /Save as PDF/.test(ready.subtitle));
    check('a loading page waits, and the row says so', loading.disabled && /load/i.test(loading.subtitle));
    check('no web page or an error page: the row is off', m.savePageRow({ webPage: false, loading: false, failed: false }).disabled && m.savePageRow({ webPage: true, loading: false, failed: true }).disabled);
    const answers = ['noPage', 'loading', 'busy', 'noPrint', 'failed'];
    const said = answers.map((a) => m.savePageNotice(a));
    check('every refusal has its own words', said.every((t) => typeof t === 'string' && t.length > 0) && new Set(said).size === answers.length);
    check('an opened print screen needs no message', m.savePageNotice('opened') === null);
    check('an answer Maglev does not know reads as failed', m.savePageNotice('whatever') === m.savePageNotice('failed'));
    for (const a of answers) check('the native side answers ' + a, kt.includes('"' + a + '"'));
  }

  console.log('native rules');
  const save = between(view, 'fun savePage(', '\n    }\n');
  check('the print screen never gets the title of a private page, also one that stayed open after private browsing was turned off', /SavePage\.jobName\(name, fromPrivate\(\)\)/.test(save));
  check('a page still loading, gone or already being saved is refused before anything opens', /SavePage\.refusal\([^\n]*canScan\(webView\)[^\n]*loading[\s\S]*return[\s\S]*createPrintDocumentAdapter/.test(save));
  check('a phone without printing is told so', /FEATURE_PRINTING[\s\S]*SavePage\.NO_PRINT/.test(save));
  check('Maglev watches its own screen before the print screen opens', /val watch = SavePageWatch\(activity, save\)[\s\S]*watch\.start\(\)[\s\S]*prints\.print\(/.test(save) && /saving = saving\?\.open == true/.test(save));
  check('the print screen talks to the page through this save only', /SavePageAdapter\(webView\.createPrintDocumentAdapter\(name\), save\)/.test(save));
  check('a print screen that did not open leaves nothing held', (save.match(/watch\.stop\(\)\s*save\.ended\(\)\s*SavePage\.FAILED/g) || []).length === 2 && /catch \(e: RuntimeException\)/.test(save));
  check('a page that goes away stops answering', /saving\?\.pageGone\(\)\s*saving = null/.test(between(view, 'private fun tearDown(', '\n    }\n')));
  check('a page the site moves on to is never saved under the last one\'s name', /saving\?\.pageGone\(\)/.test(between(view, 'override fun onPageStarted(', '\n        }\n')) && /saving\?\.pageGone\(\)/.test(between(view, 'override fun onReceivedError(', '\n        }\n')));
  const look = between(view, 'private fun applyLook(', '\n    }\n');
  check('a page on its way to paper is white behind and never darkened, whatever the theme and the Dark pages setting', /val paper = saving\?\.open == true/.test(look) && /val darkens = appDark && darkPages && !paper && Build\.VERSION\.SDK_INT >= Build\.VERSION_CODES\.Q && supportsDarkPages\(\)\s*w\.setBackgroundColor\(if \(darkens\) Color\.BLACK else Color\.WHITE\)/.test(look) && /setAlgorithmicDarkeningAllowed\(w\.settings, darkPages && !paper\)/.test(look));
  check('black goes behind a page only where WebView darkens it, or its black text could not be read', !/Color\.BLACK/.test(look.replace(/if \(darkens\) Color\.BLACK/, '')) && /darkens = appDark && darkPages && /.test(look));
  check('nothing else sets that look, so a setting changed under the print screen keeps the page light', (view.match(/WebSettingsCompat\.setAlgorithmicDarkeningAllowed\(/g) || []).length === 1 && (view.match(/setBackgroundColor\(if /g) || []).length === 1 && /applyLook\(webView\)/.test(between(view, 'fun setDarkPages(', '\n    }\n')));
  check('the page is light before the print screen opens', /saving = save\b[\s\S]*applyLook\(webView\)[\s\S]*prints\.print\(/.test(save));
  check('the page looks as before once its save has ended, however it ended', /val save = PageSave \{ if \(!destroyed\) applyLook\(webView\) \}/.test(save) && /open = false\s*onEnd\(\)/.test(between(kt, 'fun ended()', '\n    }\n')));
  for (const fn of ['onLayout', 'onWrite']) {
    const body = between(kt, 'override fun ' + fn + '(', '\n    }\n');
    check(fn + ' answers "failed" for a page that has gone, and for what WebView throws', new RegExp('save\\.ask\\(\\{ callback\\.' + fn + 'Failed\\(null\\) \\}\\) \\{\\s*page\\.' + fn + '\\(').test(body));
  }

  console.log('wiring');
  check('savePage is a view command', /AsyncFunction\("savePage"\) \{ view: MaglevBrowserView -> view\.savePage\(\) \}/.test(mod));
  check('the ref has savePage and never rejects', /savePage\(\): Promise<SavePageAnswer>/.test(ts) && /savePage: async[\s\S]{0,200}catch[\s\S]{0,80}'failed'/.test(ts));
  check('the menu row runs it after the sheet has closed', /title=\{pageMenuCopy\.savePdf\}/.test(scr) && /const savePage = [\s\S]{0,120}setMenuOpen\(false\)[\s\S]{0,80}afterSheetCloses/.test(scr));

  if (failed) { console.error('\n' + failed + ' failed'); process.exit(1); }
  console.log('\nall passed');
}
main();
