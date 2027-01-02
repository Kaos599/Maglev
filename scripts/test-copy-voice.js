#!/usr/bin/env node
// One voice for notices, banners and empty states (rules in the header of constants/copy.ts).
// Lints every string exported from constants/copy.ts, then checks the call sites read from it.
// Needs Node 22.18+ (runs the TypeScript source directly via type stripping).

process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

const words = (s) => s.trim().split(/\s+/).filter(Boolean);

/** Collects { path, kind, text } for every string under a group, calling functions with a sample. */
function collect(node, trail, kind, out) {
  if (typeof node === 'function') {
    const name = trail.join('.');
    if (['messageBarCopy.adding', 'messageBarCopy.addingAnnounce', 'messageBarCopy.arrived', 'messageBarCopy.notices.added'].includes(name)) {
      for (const noun of ['link', 'photo', 'video', 'song', 'item']) {
        const sample = name === 'messageBarCopy.adding' ? node(2, 3, noun) : node(3, noun);
        collect(sample, [...trail, noun], kind, out);
      }
      return;
    }
    return collect(node(name === 'updateCopy.managedBy' ? 'play' : '3', '3', '3'), trail, kind, out);
  }
  if (typeof node === 'string') {
    out.push({ path: trail.join('.'), kind, text: node });
    return;
  }
  for (const [k, v] of Object.entries(node)) {
    const next = [...trail, k];
    // title and body keys decide the kind inside banners and empty states.
    const sub = k === 'title' || k === 'body' ? `${kind}.${k}` : kind;
    collect(v, next, sub, out);
  }
}

function universalProblems(text, acronyms, proper, glossary) {
  const p = [];
  if (/!/.test(text)) p.push('has "!"');
  if (/successfully/i.test(text)) p.push('says "successfully"');
  if (/\b(oops|uh[ -]?oh)\b/i.test(text)) p.push('says oops/uh oh');
  if (/^\s*error\s*:/i.test(text)) p.push('starts with "Error:"');
  if (/\p{Extended_Pictographic}/u.test(text)) p.push('has an emoji');
  if (/…|\.\.\./.test(text)) p.push('has an ellipsis');
  if (/\b(could not|cannot|please)\b|^(unable to|failed to)\b/i.test(text)) p.push('uses a banned phrase (use Couldn\'t / Can\'t, no please)');
  if (/\s{2,}/.test(text) || text !== text.trim()) p.push('has stray spaces');
  if (!/^[A-Z.0-9]/.test(text)) p.push('does not start with a capital');
  const noQuotes = text.replace(/"[^"]*"/g, '');
  for (const w of noQuotes.match(/[A-Za-z][A-Za-z'-]*/g) ?? []) {
    if (w.length > 1 && w === w.toUpperCase() && /[A-Z]{2}/.test(w) && !acronyms.includes(w)) p.push(`ALL CAPS word "${w}"`);
  }
  // Sentence case: after the first word of a sentence, no capitalised word unless it is a proper word.
  for (const sentence of noQuotes.split(/(?<=[.?])\s+/)) {
    for (const w of words(sentence).slice(1)) {
      const bare = w.replace(/[^A-Za-z'-]/g, '');
      if (/^[A-Z][a-z]/.test(bare) && !proper.includes(bare)) p.push(`Title Case word "${bare}"`);
    }
  }
  for (const [term, g] of Object.entries(glossary)) {
    for (const re of g.avoid) if (re.test(text)) p.push(`glossary: use "${g.use}" (matched ${re})`);
  }
  return p;
}

async function hardcodedTextChecks() {
  console.log('\nhardcoded text');
  const { scanTs, scanKt, audit, compare, resources, suppressions } = require('./lib/i18n-guard');
  const literal = 'const a = <Text>Hello there</Text>;';
  const old = scanTs(literal, 'app/x.tsx').map((finding) => finding.id);
  const changes = (source) => compare({'app/x.tsx': scanTs(source, 'app/x.tsx')}, {'app/x.tsx': old});
  check('moving a literal does not create new debt', changes('\n' + literal).added.length === 0);
  check('replacing a literal at the same count still fails', changes(literal.replace('Hello', 'Stop')).added.length === 1);
  check('a second occurrence of a known literal fails', changes(literal + literal).added.length === 1);
  check('removing text lowers the baseline', changes('').lower.length === 1);
  check('an escape needs a reason', suppressions(literal + ' // i18n-ok:', []).bad.length === 1 && suppressions(literal + ' // i18n-ok: sample', scanTs(literal, 'app/x.tsx')).kept.length === 0);
  const n = (src, f = 'app/x.tsx', copy = false) => scanTs(src, f, copy).length;
  check('rule: <Text>Hello there</Text> is caught', n('const a = <Text>Hello there</Text>;') === 1);
  check('rule: <Text>{n} files</Text> is caught', n('const a = <Text>{n} files</Text>;') === 1);
  check('rule: a title wrapped over two lines counts once', n('const a = <Row\n  title=\n    "Speed limit"\n/>;') === 1);
  check('rule: a template accessibilityLabel is caught', n('const a = <Row accessibilityLabel={`Speed limit, ${x}`} />;') === 1);
  check('rule: { label: "mkv" } and { code: "DISK_FULL" } are not text', n("const a = { label: 'mkv', message: 'DISK_FULL' };") === 0);
  check('rule: { message: "Storage full." } is caught', n("const a = { message: 'Storage full.' };") === 1);
  check('a one-word action label in an object is still visible', n("const action = { label: 'Cancel' };") === 1);
  check("notice actions are visible text", n("showNotice({ actionLabel: 'Undo' });") === 1);
  check('errors and spoken announcements are visible', n("setError('No space left.'); AccessibilityInfo.announceForAccessibility('Done'); announce('Removed');") === 3);
  check('state codes stay data', n("const row = { label: 'DISK_FULL' }; setError(null);") === 0);
  check('rule: a plural ternary counts once', n("const a = n === 1 ? 'peer' : 'peers';") === 1);
  check('rule: toLocaleString and Intl are caught', n("const a = x.toLocaleString('en-US'); const b = new Intl.NumberFormat('en');") === 2);
  check('rule: a button label passed as submitLabel is caught', n('const a = <InputSheet submitLabel="Add" />;') === 1);
  check('rule: generic props count only on text components', n('const a = <ListRow value="Off" />; const b = <Switch value="Off" />;') === 1);
  check('rule: copy file sentence built with a template is caught', n('export const f = (n: number) => `${n} more sources are off.`;', 'constants/aCopy.ts', true) === 1);
  check('rule: copy file tree needs defineCopy', n("export const fooCopy = { a: 'Hello there' };", 'constants/fooCopy.ts', true) === 1 && n("export const fooCopy = defineCopy('foo', { a: 'Hello there' });", 'constants/fooCopy.ts', true) === 0);
  check('copy text as a bare exported constant needs a key', n("export const title = 'A heading';", 'constants/aCopy.ts', true) === 1);
  check('copy text from msg and plural through defineCopy is accepted', n("export const fooCopy = defineCopy('foo', { a: msg('Hello {{name}}'), b: plural({one: '{{count}} file', other: '{{count}} files'}) });", 'constants/fooCopy.ts', true) === 0);
  const copyRules = (src) => n(src, 'constants/addCopy.ts', true);
  check('typed messages outside a registered tree fail', copyRules("export const a = msg<{n: string}>('Hello {{n}}');") === 1);
  check('a function that makes a message later is not registered', copyRules("const tree = defineCopy('a', { say: () => msg('Word') });") === 1);
  check('inline typed messages in a copy module pass', copyRules("const tree = defineCopy('a', { say: msg<{n: string}>('Hello {{n}}') } as const);") === 0);
  check('a page cannot register messages outside catalog discovery', n("const tree = defineCopy('a', { say: 'Word' });") === 1);
  check('the old formatting helper with the same name is not a translation builder', n("const x = plural(count, 'row')") === 0);
  check('aliased imports cannot hide an unregistered message', copyRules("import { msg as m } from '../utils/i18n/messages.ts'; const y = m('Word');") > 0);
  check('a callback returning raw copy has no catalog key', copyRules("const tree = defineCopy('a', { title: (ok) => ok ? 'Done' : 'Start' });") === 2);
  check('a callback selecting registered words adds no copy', copyRules("const tree = defineCopy('a', { title: (ok) => ok ? labels.done : labels.start });") === 0);
  check('a new label in a legacy tree cannot share an old exemption', copyRules("export const old = { a: 'Old', b: 'New' };") === 2);
  check('IDs and action codes in legacy trees stay data', copyRules("export const old = [{ id: 'foo', icon: 'download', action: { route: '/settings', focus: 'tip-font' } }];") === 0);
  check('one-argument legacy plural helpers are not translation builders', n("const x = plural(n);") === 0);
  check('control identifiers from typed state functions are not copy', copyRules("function kind(): State | null { return 'waiting'; }") === 0);
  const kt = (s) => scanKt(s).length;
  check('lowercase UI literals passed straight to a text call still count', kt('b.setContentText("waiting")') === 1);
  check('rule: Kotlin setContentTitle("Hi there") is caught', kt('fun f() { builder.setContentTitle("Hi there") }') === 1);
  check('rule: Kotlin getString and codes are not text', kt('fun f() { builder.setContentTitle(getString(R.string.maglev_x)); Log.d("Maglev", "oops") }') === 0);
  check('rule: Kotlin string template and String.format are caught', kt('fun f() { b.setContentText("Done $n") ; b.setContentText(String.format("%d left", n)) }') === 2);
  check('rule: Kotlin text in a *Text object is caught, when-keys are not', kt('object FooText { const val A = "Adding…"; fun f(c: String) = when (c) { "DISK_FULL" -> x else -> y } }') === 1);
  check('rule: Kotlin comments are not text', kt('// setContentTitle("Hi there")\nfun f() {}') === 0);
  check('rule: a template with only variable names is not hardcoded', kt('b.setContentTitle("$name")') === 0);
  check('private constants used by copy functions also need keys',
    scanTs("const ERR = 'Could not open file'; export function read() { return ERR }", 'utils/fileCopy.ts', true).length === 1);
  const xml = (one, other) => `<resources><plurals name="maglev_count"><item quantity="one">${one}</item><item quantity="other">${other}</item></plurals></resources>`;
  const sample = await resources(xml('%1$.2f MB', '%1$.1f MB'));
  check('Android resources allow different width and precision for the same argument', sample.problems.length === 0);
  check('Android resource arguments preserve types', (await resources(xml('%1$d', '%1$s'))).problems.length > 0);
  check('Android resources must be well formed', (await resources('<resources><string></resources>')).problems.length > 0);
  check('Android formatted text must escape a literal percent', (await resources(xml('%1$d%', '%1$d%%'))).problems.length > 0);
  for (const invalid of ['%1$0s', '%1$0d', '%1$d\\u0025', '%1$9999999999999d']) {
    check('Android rejects invalid formatting ' + invalid, (await resources(xml(invalid, invalid))).problems.length > 0);
  }
  const singleForm = '<resources><plurals name="maglev_count"><item quantity="other">%1$d</item></plurals></resources>';
  check('English Android plurals require both forms', (await resources(singleForm)).problems.length > 0);
  check('Chinese plurals need only other', (await resources(singleForm, false)).problems.length === 0);
  await audit(check, process.argv.includes('--write-baseline'));
}

async function main() {
  await hardcodedTextChecks();
  const copy = await import('../constants/copy.ts');
  const { notices, banners, empty, glossary, ACRONYMS, PROPER_WORDS } = copy;

  const items = [];
  collect(notices, ['notices'], 'notice', items);
  collect(banners, ['banners'], 'banner', items);
  collect(empty, ['empty'], 'empty', items);
  // These titles and bodies reach the screen through conditional props and callbacks.
  const options = fs.readFileSync(path.join(root, 'app/download-options.tsx'), 'utf8');
  check('download option errors use shared confirmation and audio copy',
    options.includes('downloadOptionsNotice.soundChanged(') && options.includes('downloadOptionsNotice.soundMissing') &&
    !/Tap Download or Add to queue again|The sound track is now|confirm the sound track/.test(options));
  for (const [key, text] of Object.entries(copy.downloadOptionsNotice)) {
    collect(text, ['downloadOptionsNotice', key], key === 'title' ? 'banner.title' : 'banner.body', items);
  }
  collect(copy.sourceEditErrors, ['sourceEditErrors'], 'banner.body', items);
  collect(copy.quickShareCopy.repairNote, ['quickShareCopy', 'repairNote'], 'empty.body', items);
  for (const [key, value] of Object.entries(copy.addFlowCopy)) {
    if (key === 'repairQueueNote') {
      collect(value, ['addFlowCopy', key], 'empty.body', items);
    } else if (key === 'duplicate') {
      const titles = new Set(['fileExists', 'inTransfers', 'actionFailed', 'verifyFailed', 'replace']);
      for (const [name, text] of Object.entries(value)) {
        collect(text, ['addFlowCopy', key, name], titles.has(name) ? 'banner.title' : 'banner.body', items);
      }
    } else {
      collect(value, ['addFlowCopy', key], key === 'transfersChanged' ? 'banner.body' : 'banner.title', items);
    }
  }
  // Font setting descriptions follow the banner body rules (16 words, ends with a period).
  for (const o of copy.fontStyleCopy.options) collect(o.description, ['fontStyleCopy', o.value], 'banner.body', items);
  // In-app updates: notices and hints follow the notice and banner body rules.
  collect(copy.updateCopy.notices, ['updateCopy', 'notices'], 'notice', items);
  collect(copy.messageBarCopy.notices, ['messageBarCopy', 'notices'], 'notice', items);
  collect(copy.updateCopy.hints, ['updateCopy', 'hints'], 'banner.body', items);
  for (const m of copy.updateCopy.modes) collect(m.description, ['updateCopy', 'modes', m.value], 'banner.body', items);
  // Self-updating lists: sentences follow the banner body rules, row values the universal rules.
  collect(copy.listsCopy.hints, ['listsCopy', 'hints'], 'banner.body', items);
  collect(copy.listsCopy.values, ['listsCopy', 'values'], 'value', items);
  collect(copy.listsCopy.providers, ['listsCopy', 'providers'], 'value', items);
  collect(copy.listsCopy.browser, ['listsCopy', 'browser'], 'notice', items);
  // Stats screen: plain strings get the glossary and banned-word checks; empty states and notices sit in the groups above.
  collect(copy.statsCopy, ['statsCopy'], 'fragment', items);
  for (const k of ['statsCargo', 'statsSites', 'statsQuality', 'statsSpeed', 'statsBlocker', 'statsStreak', 'statsAll']) {
    check(`empty.${k} exists and is linted with the empty states`, !!empty[k] && !!empty[k].title && !!empty[k].body);
  }
  for (const k of ['statsForgotten', 'statsForgetFailed', 'statsTicketFailed']) check(`notices.${k} exists`, typeof notices[k] === 'string');
  check('Stats copy never says "source" (in the app it means a place Search looks in)', !items.filter((i) => i.path.startsWith('statsCopy.')).some((i) => /\bsources?\b/i.test(i.text)));
  check('copy.ts exports strings to lint', items.length > 60, String(items.length));

  const problems = [];
  for (const it of items) {
    // Stats labels are fragments ("of finished bytes", "1080p") and can start in lower case or with a space; unit names, months and the board's platform names are fine.
    const frag = it.kind.startsWith('fragment');
    const prob = universalProblems(frag ? it.text.trim() : it.text, frag ? [...ACRONYMS, 'MB', 'KB', 'GB', 'TB', 'MAGLEV'] : ACRONYMS, PROPER_WORDS, glossary).filter((x) => !(frag && /^(does not start with a capital|Title Case word)/.test(x)));
    const n = words(it.text).length;
    const endsPeriod = /\.$/.test(it.text);
    switch (it.kind) {
      case 'notice':
        if (n > 12) prob.push(`${n} words, max 12`);
        if (!endsPeriod) prob.push('does not end with a period');
        break;
      case 'banner.title':
      case 'empty.title':
        if (n > (it.kind === 'banner.title' ? 8 : 5)) prob.push(`${n} words, max ${it.kind === 'banner.title' ? 8 : 5}`);
        if (endsPeriod) prob.push('title ends with a period');
        break;
      case 'banner.body':
      case 'empty.body':
        if (n > 16) prob.push(`${n} words, max 16`);
        if (!endsPeriod) prob.push('does not end with a period');
        break;
      default:
        // A bare string inside empty (a body variant) follows the body rules.
        if (it.kind === 'empty') {
          if (n > 16) prob.push(`${n} words, max 16`);
          if (!endsPeriod) prob.push('does not end with a period');
        }
    }
    for (const x of prob) problems.push(`${it.path}: ${x} -> "${it.text}"`);
  }
  check('every copy.ts string follows the voice rules', problems.length === 0, '\n    ' + problems.join('\n    '));

  const emptyBlocks = items.filter((i) => i.kind === 'empty.title');
  const noBody = [];
  for (const group of Object.values(empty)) {
    for (const [k, v] of Object.entries(group)) {
      const r = typeof v === 'function' ? v('3') : v;
      if (r && typeof r === 'object' && r.title && !r.body) noBody.push(k);
    }
  }
  check('empty titles exist', emptyBlocks.length > 10);
  // The engine supplies error details. Search may have no recents, and Reload and Retry stand alone.
  const optionalBody = ['timedOut', 'readFailed', 'waitingForNetwork', 'deviceOnNetwork', 'badLink', 'loadFailed', 'idle', 'crashed', 'historyFailed'];
  check('only known dynamic or action-only states omit a body', noBody.every((k) => optionalBody.includes(k)), noBody.join(', '));
  const screenSource = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  check('browser failures offer recovery without repeating the action', !empty.browser.crashed.body && !empty.browser.historyFailed.body && copy.pageMenuCopy.reload === 'Reload' && /label: pageMenuCopy\.reload/.test(screenSource('app/browser.tsx')) && /label: historyCopy.retry/.test(screenSource('app/browser-history.tsx')));

  // ---- call sites ----
  const SKIP = new Set(['node_modules', '.git']);
  function walk(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, out);
      else if (/\.tsx?$/.test(e.name)) out.push(p);
    }
    return out;
  }
  const files = [...walk(path.join(root, 'app')), ...walk(path.join(root, 'components')), ...walk(path.join(root, 'context'))];
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');

  /** Source of the balanced (...) or <.../> starting at `from`. */
  function balanced(src, from, open, close) {
    let depth = 0;
    for (let i = from; i < src.length; i++) {
      if (src[i] === open) depth++;
      else if (src[i] === close && --depth === 0) return src.slice(from, i + 1);
    }
    return src.slice(from);
  }
  const hasLiteral = (s) => /(['"`])(?:(?!\1)[^\\]|\\.)*[A-Za-z](?:(?!\1)[^\\]|\\.)*\1/.test(s);

  const noticeLiterals = [];
  const emptyLiterals = [];
  const bannerLiterals = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    // showNotice( ... ) calls, not the declaration or the type.
    for (const m of src.matchAll(/\bshowNotice\(/g)) {
      const before = src.slice(Math.max(0, m.index - 16), m.index);
      if (/(?:const|function)\s+$/.test(before)) continue;
      const call = balanced(src, m.index + 'showNotice'.length, '(', ')');
      // Only the text/message values count: strip the tone and other short keys first.
      const body = call.replace(/\b(?:tone|actionLabel)\s*:\s*'[^']*'/g, '');
      if (/\b(?:message|text)\s*:\s*(?:['"`]|[^,}]*\?\s*['"`])/.test(body) || /\?\s*\{[^}]*(?:message|text)\s*:\s*['"`]/.test(body)) {
        noticeLiterals.push(`${rel(f)}: ${call.replace(/\s+/g, ' ').slice(0, 90)}`);
      }
    }
    for (const m of src.matchAll(/<EmptyBlock\b/g)) {
      const tag = balanced(src, m.index, '<', '>');
      // Walk to the end of the opening tag, treating {...} as nested.
      let depth = 0, end = m.index;
      for (let i = m.index; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        else if (depth === 0 && src[i] === '>' ) { end = i; break; }
      }
      const open = src.slice(m.index, end + 1);
      void tag;
      if (/\b(?:title|body)=["']/.test(open) || /\b(?:title|body)=\{\s*[`'"]/.test(open)) emptyLiterals.push(`${rel(f)}: ${open.replace(/\s+/g, ' ').slice(0, 90)}`);
    }
    for (const m of src.matchAll(/<Banner\b/g)) {
      let depth = 0, end = m.index;
      for (let i = m.index; i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        else if (depth === 0 && src[i] === '>') { end = i; break; }
      }
      const open = src.slice(m.index, end + 1);
      if (/\b(?:title|body)=["']/.test(open) || /\b(?:title|body)=\{\s*[`'"]/.test(open)) bannerLiterals.push(`${rel(f)}: ${open.replace(/\s+/g, ' ').slice(0, 90)}`);
    }
  }
  check('showNotice never gets an inline string', noticeLiterals.length === 0, '\n    ' + noticeLiterals.join('\n    '));
  check('EmptyBlock title and body never inline strings', emptyLiterals.length === 0, '\n    ' + emptyLiterals.join('\n    '));
  check('Banner title and body never inline strings', bannerLiterals.length === 0, '\n    ' + bannerLiterals.join('\n    '));

  const teaching = fs.readFileSync(path.join(root, 'components/transfers/TeachingEmptyState.tsx'), 'utf8');
  check('TeachingEmptyState reads its words from copy.ts', /constants\/copy/.test(teaching) && !/>\s*\n\s*Paste a magnet/.test(teaching));

  // ---- copy only from codes (video sites and sign-in) ----
  // Rule T: the engine's own text is named `debugMessage`, so the type checker finds every reader. Only the files below may
  // read it, each for a Rust or engine message in plain English (a link probe, a torrent action), never for a video-site or
  // sign-in result: those screens build their words from the code (`videoSiteErrorMessage`, `signInBlock`).
  const DEBUG_MESSAGE_ALLOWED = {
    'utils/crashLog.ts': 'the debug log, which writes it after DebugLogRedactor',
    'context/EngineContext.tsx': 'the INTERNAL wrap writes it, engineError carries it for Rust-coded failures',
    'utils/assistant/toolRunner.ts': 'an empty placeholder for the assistant when the engine call itself threw',
    'app/(tabs)/index.tsx': 'Rust message of a torrent action',
    'app/add-torrent.tsx': 'Rust message of adding a torrent',
    'app/torrent/[id].tsx': 'Rust message of a torrent action',
    'app/download/[id].tsx': 'engine message of a link download action',
    'app/add-download.tsx': 'link probe and add errors (Rust, plain English); the video-site read reads its code copy',
    'components/transfers/useDownloadActions.ts': 'Rust message of a transfer action',
    'utils/videoSiteStream.ts': 'writes a fixed debug line when no stream variant matches a row; the screen shows STREAM_UNSUPPORTED copy',
    'utils/addErrorNotice.ts': 'the stopped-engine notice reads the reason a failed restart gives (Rust, plain English)',
    'components/transfers/resumeRules.ts': 'the file-health hold shows the engine\'s own sentence',
    'components/browser/foundBatch.ts': 'carries the add error of a batch item',
    'components/browser/StreamSheet.tsx': 'stream probe and add errors (Rust)',
    'utils/browser/sessionHandOff.ts': 'the link check error of Try the download again (Rust, plain English), for the browser\'s notice',
    'components/browser/startFound.ts': 'carries the probe or add error to its caller',
    'components/browser/FoundDownload.tsx': 'link probe and add errors (Rust)',
    'components/detail/DoneActions.tsx': 'Rust message of a file action',
    'components/detail/sheets.tsx': 'Rust message of a file action',
    'components/detail/playActions.ts': 'Rust message of a play action',
    'utils/engineText.ts': 'shows it in English only; every other language gets the copy for the code',
    'components/detail/useTorrentDetail.ts': 'Rust message of a detail action',
  };
  const tsFiles = [...walk(path.join(root, 'app')), ...walk(path.join(root, 'components')), ...walk(path.join(root, 'context')), ...walk(path.join(root, 'utils'))];
  const debugReaders = tsFiles.map(rel).filter((f) => /\bdebugMessage\b/.test(fs.readFileSync(path.join(root, f), 'utf8')));
  check('rule T: only allow-listed files touch debugMessage', debugReaders.every((f) => f in DEBUG_MESSAGE_ALLOWED), debugReaders.filter((f) => !(f in DEBUG_MESSAGE_ALLOWED)).join(', '));
  check('rule T: the video-site and sign-in screens that were rewritten never read it', ['app/choose-videos.tsx', 'components/transfers/VideoWorkBanners.tsx', 'utils/videoSites.ts', 'utils/signIn.ts', 'utils/videoPlaylist.ts'].every((f) => !debugReaders.includes(f)));
  check('rule T: EngineResult names the engine text debugMessage, not message', /debugMessage: string;/.test(fs.readFileSync(path.join(root, 'modules/maglev-engine/src/MaglevEngine.types.ts'), 'utf8').split('export type EngineResult')[1].split('export type NativeEncryption')[0]));
  const bridgeSrc = fs.readFileSync(path.join(root, 'modules/maglev-engine/src/MaglevNativeBridge.ts'), 'utf8');
  check('rule T: the bridge moves Kotlin\'s message to debugMessage in one place', /function withDebugMessage/.test(bridgeSrc) && /withDebugMessage\(camelizeKeys/.test(bridgeSrc));

  // Rule C: copy holds no code, no yt-dlp text and no extractor tag.
  const CODE_RE = /\b[A-Z]+_[A-Z_]+\b/;
  const LEAK_RE = /ERROR:|\[[a-z]+(:[a-z]+)?\]/;
  const exported = [];
  for (const [name, value] of Object.entries(copy)) {
    if (value && (typeof value === 'object' || typeof value === 'function' || typeof value === 'string')) collect(value, [name], 'any', exported);
  }
  const vs = await import('../utils/videoSites.ts');
  for (const [code, text] of Object.entries(vs.VIDEO_SITE_MESSAGES)) exported.push({ path: `VIDEO_SITE_MESSAGES.${code}`, kind: 'any', text });
  const quickText = fs.readFileSync(path.join(root, 'modules/maglev-engine/android/src/main/java/com/maglev/engine/share/QuickShareText.kt'), 'utf8');
  const errFns = quickText.slice(quickText.indexOf('fun errorTitle'), quickText.indexOf('enum class ErrorStep'));
  const strings = await require('./lib/android-strings').readAndroidStrings();
  const used = new Set([...errFns.matchAll(/\bR\.string\.(maglev_\w+)/g)].map((m) => m[1]));
  check('rule C: error titles and descriptions resolve to Android resources',
    used.size > 30 && [...used].every((key) => strings[key]));
  for (const key of used) exported.push({ path: `QuickShareText.${key}`, kind: 'any', text: strings[key] });
  check('rule C: copy was collected (copy.ts, VIDEO_SITE_MESSAGES, QuickShareText)', exported.length > 400, String(exported.length));
  const leaks = exported.filter((e) => CODE_RE.test(e.text) || LEAK_RE.test(e.text));
  check('rule C: no copy string holds an error code, "ERROR:" or an extractor tag', leaks.length === 0, '\n    ' + leaks.map((l) => `${l.path}: ${l.text}`).join('\n    '));

  // Rule K: Kotlin never logs or notifies from a `.message`.
  function ktFiles(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) ktFiles(p, out);
      else if (e.name.endsWith('.kt')) out.push(p);
    }
    return out;
  }
  const KT = path.join(root, 'modules/maglev-engine/android/src/main/java/com/maglev/engine');
  const ktBad = [];
  for (const f of [...ktFiles(path.join(KT, 'videosites')), ...ktFiles(path.join(KT, 'share'))]) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\bLog\.[a-z]\(|\bsetContentTitle\(|\bsetContentText\(/g)) {
      const call = balanced(src, m.index + m[0].length - 1, '(', ')');
      if (/\.message\b/.test(call)) ktBad.push(`${path.relative(KT, f)}: ${call.replace(/\s+/g, ' ').slice(0, 100)}`);
    }
  }
  check('rule K: no Log call or notification text takes a .message', ktBad.length === 0, '\n    ' + ktBad.join('\n    '));

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nAll copy voice checks passed.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
