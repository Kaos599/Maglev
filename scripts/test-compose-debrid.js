#!/usr/bin/env node
/**
 * Parity between the Compose Debrid · Detail screen (ui/screens/debrid) and the React Native
 * original (app/debrid/[id].tsx plus the parts it reads: utils/debridCopy.ts, the debrid half of
 * components/transfers/model.ts, utils/fileTree.ts, the FilesBar/FolderRow/UpRow/AddFileRow/
 * Checkbox components and DeleteSheet).
 *
 * It runs the real TypeScript copy module (Node strips the types) and compares every service
 * name, every error-table entry for every service, the row lines, the detail strings and the
 * action labels with the Kotlin templates. Then it checks the screen's section order, that the
 * data layer is the one source (files and listsLive on TransfersState, no payload or kv read in
 * the screen), the accessibility contract (roles, labels, mixed state, 44 dp targets), that no
 * hex lives outside the theme, and that every new file's brackets close.
 *
 * This is a source-level contract: it never renders Compose. The pure decisions are executed by
 * the JUnit suite (scripts/test-compose-debrid-jvm.js) and the composables are compiled by
 * scripts/test-compose-debrid-ui-compile.js.
 */
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/debrid';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

/** Whether every bracket, brace and paren closes, outside strings and comments. */
function balanced(src) {
  const stack = [];
  const pairs = { ')': '(', ']': '[', '}': '{' };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') {
      if (src.startsWith('"""', i)) {
        const end = src.indexOf('"""', i + 3);
        if (end < 0) return false;
        i = end + 2;
      } else {
        for (i++; i < src.length && src[i] !== '"'; i++) if (src[i] === '\\') i++;
      }
    } else if (c === "'") {
      for (i++; i < src.length && src[i] !== "'"; i++) if (src[i] === '\\') i++;
    } else if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) return false;
      i = end + 1;
    } else if ('([{'.includes(c)) {
      stack.push(c);
    } else if (')]}'.includes(c)) {
      if (stack.pop() !== pairs[c]) return false;
    }
  }
  return stack.length === 0;
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The double-quoted literals of one Kotlin snippet, unescaped enough for the copy here. */
function kotlinStrings(src) {
  const out = [];
  for (let i = 0; i < src.length; i++) {
    if (src[i] !== '"') continue;
    let s = '';
    for (i++; i < src.length && src[i] !== '"'; i++) {
      if (src[i] === '\\') {
        s += src[i] + src[i + 1];
        i++;
      } else s += src[i];
    }
    out.push(s);
  }
  return out;
}

/** A Kotlin copy template as a matcher: $name or ${...} stands for any value. */
function templateRegex(kotlin) {
  let out = '';
  for (let i = 0; i < kotlin.length; i++) {
    if (kotlin[i] === '$') {
      if (kotlin[i + 1] === '{') {
        let depth = 0;
        let j = i + 1;
        for (; j < kotlin.length; j++) {
          if (kotlin[j] === '{') depth++;
          else if (kotlin[j] === '}' && --depth === 0) break;
        }
        i = j;
      } else {
        while (i + 1 < kotlin.length && /[A-Za-z0-9_]/.test(kotlin[i + 1])) i++;
      }
      out += '.*?';
    } else {
      out += escape(kotlin[i]);
    }
  }
  return new RegExp(`^${out}$`);
}

/** The body of a Kotlin declaration, from its name to the next declaration at the same level. */
function kotlinBody(src, name) {
  const start = src.search(new RegExp(`(?:fun|const val|val)\\s+${name}\\b`));
  if (start < 0) return '';
  const rest = src.slice(start + name.length);
  // A member declaration sits at 4 spaces (or column 0); a local val is deeper and belongs to the body.
  const end = rest.search(/\n\s{0,4}(?:@Composable|fun|const val|val|internal fun|internal object|internal enum|internal data class|})/);
  return end < 0 ? rest : rest.slice(0, end);
}

/** The body of one `internal object Name { ... }`, up to its closing brace at column 0. */
function kotlinObject(src, name) {
  const start = src.indexOf(`internal object ${name} {`);
  if (start < 0) return '';
  const rest = src.slice(start);
  const end = rest.indexOf('\n}');
  return end < 0 ? rest : rest.slice(0, end + 2);
}

/** The branch text of one `"CODE" ->` case in the Kotlin error table. */
function kotlinBranch(src, code) {
  const start = src.indexOf(`"${code}" ->`);
  if (start < 0) return '';
  const rest = src.slice(start + code.length + 5);
  const next = rest.search(/\n\s+"DEBRID_[A-Z_]+"\s*->|\n\s+else\s*->/);
  return next < 0 ? rest : rest.slice(0, next);
}

function serviceMap(src, name) {
  const body = kotlinBody(src, name);
  return Object.fromEntries([...body.matchAll(/"([\w-]+)"\s+to\s+"([^"]+)"/g)].map((m) => [m[1], m[2]]));
}

(async () => {
  // Node 23+ strips TypeScript types by itself; on an older 22 the same run needs the flag.
  let rn;
  try {
    rn = await import(pathToFileURL(path.join(ROOT, 'utils/debridCopy.ts')).href);
  } catch (error) {
    if (process.env.MAGLEV_DEBRID_TS_RETRY === '1') throw error;
    const retry = spawnSync(process.execPath, ['--experimental-strip-types', __filename], { stdio: 'inherit', env: { ...process.env, MAGLEV_DEBRID_TS_RETRY: '1' } });
    process.exit(retry.status ?? 1);
  }

  const ktCopy = read(`${SCREEN}/DebridCopy.kt`);
  const ktModel = read(`${SCREEN}/DebridModel.kt`);
  const ktTree = read(`${SCREEN}/DebridFileTree.kt`);
  const ktLogic = read(`${SCREEN}/DebridDetailLogic.kt`);
  const ktHost = read(`${SCREEN}/DebridDetailHost.kt`);
  const ktList = read(`${SCREEN}/DebridFileList.kt`);
  const ktScreen = read(`${SCREEN}/DebridDetailScreen.kt`);
  const ktAll = [ktCopy, ktModel, ktTree, ktLogic, ktHost, ktList, ktScreen].join('\n');
  const ktData = read(`${DATA}/TransfersState.kt`);

  // --- service names and sites ---------------------------------------------------------------
  console.log('Copy: service names and sites, entry by entry');
  check('the service names match DEBRID_NAMES', JSON.stringify(serviceMap(ktCopy, 'DEBRID_NAMES')) === JSON.stringify(rn.DEBRID_NAMES), JSON.stringify(serviceMap(ktCopy, 'DEBRID_NAMES')));
  check('the service sites match DEBRID_SITES', JSON.stringify(serviceMap(ktCopy, 'DEBRID_SITES')) === JSON.stringify(rn.DEBRID_SITES));
  const services = Object.keys(rn.DEBRID_NAMES);

  // --- the error table -----------------------------------------------------------------------
  console.log('Copy: the error table, every code and every service');
  const codes = [...new Set([...ktCopy.matchAll(/"(DEBRID_[A-Z_]+)"/g)].map((m) => m[1]))].filter((c) => c !== 'DEBRID_UNKNOWN');
  for (const code of codes) {
    const branch = kotlinBranch(ktCopy, code);
    const strings = kotlinStrings(branch);
    let ok = branch.length > 0;
    const detail = [];
    for (const service of services) {
      const n = rn.DEBRID_NAMES[service];
      for (const freePlan of [false, true]) {
        const want = rn.debridErrorCopy(code, service, { freePlan });
        const title = strings[0]?.replace(/\$n/g, n);
        const bodies = strings.slice(1).map((s) => s.replace(/\$n/g, n));
        if (title !== want.title || !bodies.includes(want.body)) {
          ok = false;
          detail.push(`${service}${freePlan ? ' free' : ''}: ${want.title} / ${want.body}`);
        }
      }
      // The actions, in order, as the row action names the TS list.
      const actions = /listOf\(([^)]*)\)/.exec(branch)?.[1] ?? '';
      const got = [...actions.matchAll(/DebridErrorAction\.(\w+)/g)].map((m) => m[1][0].toLowerCase() + m[1].slice(1));
      if (JSON.stringify(got) !== JSON.stringify(rn.debridErrorCopy(code, service).actions)) {
        ok = false;
        detail.push(`${service} actions ${got.join(',')} != ${rn.debridErrorCopy(code, service).actions.join(',')}`);
      }
    }
    check(`${code}: title, body and actions for all services`, ok, detail[0]);
  }
  const elseBranch = ktCopy.slice(ktCopy.indexOf('else -> DebridErrorCopy'));
  const elseStrings = kotlinStrings(elseBranch.slice(0, elseBranch.indexOf('\n') + 1));
  check(
    'the unknown fallback is the DEBRID_UNKNOWN entry',
    codes.length === 14 &&
      services.every((s) => {
        const n = rn.DEBRID_NAMES[s];
        const want = rn.debridErrorCopy('DEBRID_UNKNOWN', s);
        const bodies = elseStrings.slice(1).map((x) => x.replace(/\$n/g, n));
        return elseStrings[0]?.replace(/\$n/g, n) === want.title && bodies.includes(want.body);
      }),
  );

  // --- the row lines --------------------------------------------------------------------------
  console.log('Copy: the row lines');
  for (const name of ['via', 'checking', 'adding', 'ask', 'limit', 'fetching', 'noPeers', 'chooseOnService', 'choose', 'ready', 'signIn', 'failed', 'removing']) {
    const body = kotlinBody(ktCopy, name);
    const matchers = kotlinStrings(body).map(templateRegex);
    const ok = services.every((s) => matchers.some((m) => m.test(rn.debridRowCopy[name](s))));
    check(`DebridRowCopy.${name}`, ok, rn.debridRowCopy[name]('torbox'));
  }
  for (const [name, calls] of [
    ['freshLink', [['torbox'], [null]]],
    ['notAnswering', [['torbox', 120000, 0], ['torbox', 1, 0], ['torbox', null, 0]]],
  ]) {
    const matchers = kotlinStrings(kotlinBody(ktCopy, name)).map(templateRegex);
    check(`DebridRowCopy.${name}`, calls.every((args) => matchers.some((m) => m.test(rn.debridRowCopy[name](...args)))));
  }
  for (const [kt, ts] of [['done', 'done'], ['paused', 'paused'], ['offline', 'offline']]) {
    check(`DebridRowCopy.${ts}`, kotlinStrings(kotlinBody(ktCopy, kt)).includes(rn.debridRowCopy[ts]));
  }

  // --- the detail copy ------------------------------------------------------------------------
  console.log('Copy: the detail screen');
  const constants = [
    ['loading', 'loading'], ['missingTitle', 'missingTitle'], ['missingBody', 'missingBody'], ['back', 'back'],
    ['filesHeading', 'filesHeading'], ['noFiles', 'noFiles'], ['chooseTitle', 'chooseTitle'], ['chooseHint', 'chooseHint'],
    ['copyMagnet', 'copyMagnet'], ['magnetCopied', 'magnetCopied'], ['magnetFailed', 'magnetFailed'],
    ['removeTitle', 'removeTitle'], ['removeKeep', 'removeKeep'], ['removeDelete', 'removeDelete'],
    ['fileSkipped', 'fileSkipped'], ['fileWaiting', 'fileWaiting'], ['handedToMaglev', 'handedToMaglev'], ['actionFailed', 'actionFailed'],
  ];
  for (const [kt, ts] of constants) check(`DebridDetailCopy.${kt}`, kotlinStrings(kotlinBody(ktCopy, kt)).includes(rn.debridDetailCopy[ts]));
  for (const [name, calls] of [
    ['askBody', [['torbox'], ['alldebrid']]],
    ['chooseStart', [[0, '1 KB'], [2, '1 KB']]],
    ['removeAlso', [['torbox']]],
    ['removeStays', [['realdebrid']]],
    ['stillOnService', [['offcloud']]],
    ['openService', [['torbox']]],
    ['viaLine', [['alldebrid']]],
  ]) {
    const matchers = kotlinStrings(kotlinBody(ktCopy, name)).map(templateRegex);
    check(`DebridDetailCopy.${name}`, calls.every((args) => matchers.some((m) => m.test(rn.debridDetailCopy[name](...args)))));
  }
  // The archive line's noun is a Kotlin if/else inside a template: check its pieces and both nouns.
  const archiveBody = kotlinBody(ktCopy, 'archives');
  check('DebridDetailCopy.archives', /Saved as they came:/.test(archiveBody) && /"file"/.test(archiveBody) && /"files"/.test(archiveBody) && rn.debridDetailCopy.archives(2, '.rar') === 'Saved as they came: 2 .rar files.');
  // The Remove sheet is DeleteSheet.tsx's words. Its noFiles branch is not part of this page (a job always has a row).
  const norm = (s) => s.replace(/\$\{[^}]*\}/g, '@').replace(/\$[A-Za-z_][\w.]*/g, '@');
  const rnDelete = read('components/transfers/DeleteSheet.tsx');
  const deleteFn = rnDelete.slice(rnDelete.indexOf('export function DeleteSheet'), rnDelete.indexOf('const styles'));
  const tsWords = [
    ...deleteFn.matchAll(/`([^`]*)`/g),
    ...deleteFn.matchAll(/(?:label|title|subtitle)="([^"]+)"/g),
  ].map((m) => norm(m[1])).filter((w) => /[a-z]/i.test(w) && !w.includes('Nothing was downloaded'));
  const ktRemove = norm(kotlinStrings(kotlinObject(ktCopy, 'DebridRemoveCopy')).join('\n'));
  const missingWords = tsWords.filter((w) => !ktRemove.includes(w));
  check(`the remove sheet keeps DeleteSheet's ${tsWords.length} strings`, missingWords.length === 0, missingWords.join(' | '));
  // LongName's toggle words.
  const longNameCopy = read('constants/copy.ts');
  check('DebridLongNameCopy.more/less', longNameCopy.includes("more: 'Show more'") && longNameCopy.includes("less: 'Show less'") && /const val more = "Show more"/.test(ktCopy) && /const val less = "Show less"/.test(ktCopy));

  // --- the action labels ----------------------------------------------------------------------
  console.log('Copy: the action labels');
  const labelBranches = Object.fromEntries([...ktCopy.matchAll(/DebridActionKind\.(\w+)\s*->\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const kinds = ['fetch', 'maglev', 'remove', 'retry', 'chooseFiles', 'downloadAll', 'pause', 'resume', 'signIn', 'resend', 'disconnect', 'open', 'openFolder', 'share'];
  for (const kind of kinds) {
    const kt = labelBranches[kind[0].toUpperCase() + kind.slice(1)];
    const wanted = services.map((s) => rn.debridActionLabel(kind, s));
    const matchers = kt ? [templateRegex(kt)] : [];
    check(`debridActionLabel(${kind})`, wanted.every((w) => matchers.some((m) => m.test(w))), wanted[0]);
  }

  // --- the row model --------------------------------------------------------------------------
  console.log('Model: one list of decisions, the same as the RN');
  for (const name of ['debridTotals', 'debridProgress', 'debridBar', 'debridStatus', 'debridActions', 'debridArchiveLine']) {
    check(`${name} is ported`, new RegExp(`internal fun ${name}\\b`).test(ktModel));
  }
  const rnModel = read('components/transfers/model.ts');
  check('the phase code table matches PHASE_CODE', ['"limit" -> "DEBRID_LIMIT"', '"sign_in" -> "DEBRID_SIGN_IN"', '"failed" -> "DEBRID_FAILED"'].every((line) => ktLogic.includes(line)));
  check('the status branches read the same phases', ['checking', 'adding', 'ask', 'limit', 'cloud', 'choose', 'ready', 'downloading', 'sign_in', 'failed', 'removing', 'done'].every((p) => ktModel.includes(`"${p}"`)));
  check('a fixed percent never rounds up to 100 while running', /minOf\(99/.test(ktModel) && /Math\.min\(99/.test(rnModel));
  check('the bar tone comes from the same phases', /DebridBarTone\.Paused/.test(ktModel) && /tone: allPaused\(r\) \? 'paused' : 'download'/.test(rnModel));

  // --- the file tree --------------------------------------------------------------------------
  console.log('File tree: the same browser');
  for (const name of ['buildTree', 'buildView', 'tickState', 'tickTotals', 'toggleFiles', 'compareNames', 'parentDir', 'dirName', 'showKind']) {
    check(`${name} is ported`, new RegExp(`internal fun(?: <[^>]+>)? ${name}\\b`).test(ktTree));
  }
  const rnTree = read('utils/fileTree.ts');
  check('the one top folder is skipped the same way', /split\.all \{ it\.size >= 2 && it\[0\] == split\[0\]\[0\] \}/.test(ktTree) && /split\.every\(\(s\) => s\.length >= 2 && s\[0\] === split\[0\]\[0\]\)/.test(rnTree));
  check('a Show chip keeps the whole list\'s shape', /buildTree\(matched, keepRoot = tree\.root, keepHasFolders = true\)/.test(ktTree) && /buildTree\(matched, \{ root: tree\.root, hasFolders: true \}\)/.test(rnTree));
  check('a folder the chip emptied falls back up', /while \(want\.isNotEmpty\(\) && !shown\.dirs\.containsKey\(want\)\) want = parentDir\(want\)/.test(ktTree) && /while \(want !== '' && !shown\.dirs\.has\(want\)\) want = parentDir\(want\)/.test(rnTree));

  // --- the screen: sections, order, states -----------------------------------------------------
  console.log('Screen: the same sections in the same order');
  const order = [
    ['the page test tag', 'testID = "debrid-page"'],
    ['the name heading', 'DebridLongName('],
    ['the service line', 'DebridRowCopy.via(job.service)'],
    ['the progress card', 'DebridProgressCard('],
    ['the ask banner', 'job.phase == "ask"'],
    ['the error banner', 'errorCopy != null'],
    ['the retry hint', 'job.retryAtMs != null && job.errorCode == "DEBRID_UNAVAILABLE"'],
    ['the archive line', 'archiveLine != null'],
    ['the still-on-service banner', 'job.stillOnService'],
    ['the action buttons', 'buttons.forEachIndexed'],
    ['the done pair', 'debridActionLabel(DebridActionKind.OpenFolder'],
    ['the files header', 'SectionHeader(DebridDetailCopy.filesHeading)'],
    ['the choose hint', 'DebridDetailCopy.chooseHint'],
    ['the files bar', 'DebridFilesBar('],
    ['the job file rows', 'items(job.files'],
    ['the empty line', 'DebridDetailCopy.noFiles'],
    ['the choose footer', 'DebridDetailCopy.chooseStart('],
    ['the more sheet', 'Sheet(visible = moreOpen'],
    ['the magnet row', 'DebridDetailCopy.copyMagnet'],
    ['the remove row', 'debridActionLabel(DebridActionKind.Remove'],
    ['the remove sheet', 'DebridRemoveSheet('],
    ['the sort sheet', 'DebridFilesSortSheet('],
  ];
  let last = -1;
  for (const [name, marker] of order) {
    const at = ktScreen.indexOf(marker);
    check(`${name} comes after the one above`, at > last, at < 0 ? 'missing' : 'out of order');
    if (at >= 0) last = at;
  }
  check('the loading state waits for the first list', /DebridDetailState\.Loading/.test(ktScreen) && /is DebridDetailState\.Loading/.test(ktScreen));
  check('the missing state offers Back to transfers', /EmptyBlock\([\s\S]{0,500}DebridDetailCopy\.back/.test(ktScreen));
  check('a back press goes up a folder first while choosing', /BackHandler\(enabled = canGoUp && choosing\) \{ dir = parentDir\(dir\) \}/.test(ktScreen));
  check('the header carries Pause or Resume and More options', /IconButton\(icon = header\.icon/.test(ktScreen) && /accessibilityLabel = DebridDetailCopy\.moreOptions/.test(ktScreen));
  check('every file starts picked when the choice list arrives', /picked = job\.files\.indices\.toSet\(\)/.test(ktScreen) && /setPicked\(new Set\(job\.files\.map\(\(_, i\) => i\)\)\)/.test(read('app/debrid/[id].tsx')));
  check('Remove asks first', /removeOpen = true/.test(ktScreen) && /DebridRemoveSheet\(/.test(ktScreen));
  check('a failed action is a plain-English notice', /debridFailText\(res\.code, job\.service\)/.test(ktScreen));
  check('the host owns the engine calls', /interface DebridDetailHost/.test(ktHost) && /suspend fun runAction/.test(ktHost) && /suspend fun chooseFiles/.test(ktHost) && /suspend fun removeJob/.test(ktHost) && /suspend fun magnet/.test(ktHost));

  // --- the data layer: one source -------------------------------------------------------------
  console.log('Data: one source, the host\'s');
  check('DebridRow carries its files', /val files: List<DebridFile> = emptyList\(\)/.test(ktData));
  check('DebridFile has the five DebridJobFile fields', ['key', 'path', 'size', 'chosen', 'downloadId'].every((f) => new RegExp(`val ${f}:`).test(ktData)));
  check('an unknown size stays null and a missing chosen reads false', /size = raw\.longOrNull\("size"\)/.test(ktData) && /chosen = raw\.flag\("chosen"\)/.test(ktData));
  check('listsLive is part of the one state and set by the one store', /val listsLive: Boolean = false/.test(ktData) && /copy\(listsLive = true\)/.test(ktData));
  check('the screen reads the store, not a payload', /state\.debridJobs/.test(ktScreen) && /state\.downloads/.test(ktScreen) && /state\.listsLive/.test(ktScreen) && !/raw\[|JSONObject|KvStore|MutableStateFlow/.test(strip(ktScreen)));
  check('no screen file opens a settings or telemetry store of its own', !/MutableStateFlow|KvStore\.get|onTelemetry\(/.test(strip(ktAll)));

  // --- accessibility --------------------------------------------------------------------------
  console.log('Accessibility: the same states, spoken');
  check('the checkbox is a checkbox, mixed included', /Role\.Checkbox/.test(ktList) && /ToggleableState\.Indeterminate/.test(ktList));
  check('a folder row is one labelled button with its hint', /contentDescription = "\$accessibilityLabel\. \$\{DebridFolderCopy\.openFolder\}"/.test(ktList));
  check('a file row opens only when its child started', /line\.openId\?\.let \{ id ->/.test(ktList));
  check('the progress card is one label and the bar is decorative under it', /clearAndSetSemantics \{ contentDescription = accessibilityLabel \}/.test(ktScreen) && /decorative = accessibilityLabel\.isNotEmpty\(\)/.test(ktScreen));
  check('the banner keeps the kit live region', /liveRegion = live/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/Banner.kt')));
  check('every target is at least 44 dp', /size\(MaglevTouch\.min\)/.test(ktList) && /MaglevTouch\.min/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/Button.kt')));
  check('the sheets have titles', /Sheet\(visible = moreOpen[^)]*title =/.test(ktScreen) && /title = DebridRemoveCopy\.title\(count\)/.test(ktScreen) && /title = DebridFolderCopy\.sortTitle/.test(ktList));

  // --- theme only, kit only -------------------------------------------------------------------
  console.log('Theme: no hex, no second design system');
  const debridSources = [ktCopy, ktModel, ktTree, ktLogic, ktHost, ktList, ktScreen];
  check('no hex or rgba in the debrid sources', !debridSources.some((s) => /#[0-9a-fA-F]{3,8}\b|\brgba?\(|Color\(0x/i.test(strip(s))));
  check('the debrid sources import the kit and the theme', /import com\.maglev\.engine\.ui\.kit\./.test(ktScreen) && /import com\.maglev\.engine\.ui\.kit\./.test(ktList) && /import com\.maglev\.engine\.ui\.theme\./.test(ktScreen));
  check('no Material components', !/androidx\.compose\.material/.test(ktAll));

  // --- files and brackets ---------------------------------------------------------------------
  console.log('Files: present and balanced');
  for (const name of ['DebridCopy.kt', 'DebridFormat.kt', 'DebridFileTree.kt', 'DebridModel.kt', 'DebridDetailLogic.kt', 'DebridDetailHost.kt', 'DebridFileList.kt', 'DebridDetailScreen.kt']) {
    check(`${name} exists`, fs.existsSync(path.join(ROOT, SCREEN, name)));
  }
  for (const [name, src] of [['DebridCopy.kt', ktCopy], ['DebridFormat.kt', read(`${SCREEN}/DebridFormat.kt`)], ['DebridFileTree.kt', ktTree], ['DebridModel.kt', ktModel], ['DebridDetailLogic.kt', ktLogic], ['DebridDetailHost.kt', ktHost], ['DebridFileList.kt', ktList], ['DebridDetailScreen.kt', ktScreen]]) {
    check(`${name}: balanced brackets`, balanced(src));
  }

  console.log(failed === 0 ? '\ncompose debrid: all checks passed' : `\ncompose debrid: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
