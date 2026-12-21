#!/usr/bin/env node
/**
 * Parity between the Compose Add Links screen (ui/screens/add/links) and the React Native
 * original (app/add-links.tsx plus the shared parts it reads: constants/copy.ts,
 * utils/linkBatch.ts, utils/alreadyDownloaded.ts, utils/saveChoice.ts,
 * components/add/SaveToCard.tsx, components/ui/SelectionRow.tsx and utils/addErrorNotice.ts).
 *
 * It checks the copy string by string (static strings, and every template against the RN
 * function's own output), the icon map, the cap and the byte limit, the params and states the
 * screen handles, the order of the sections, the accessibility contract and that the screen has
 * one source for links and settings: LinkFinder and the host stores, no kv read, no hex.
 *
 * Compose itself is compiled by test-compose-add-links-jvm.js against the cached artifacts; this
 * script never renders it. The pure decisions are executed by LinkBatchLogicTest under JUnit.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const LINKS = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/add/links';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const KIT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit';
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

/**
 * The Kotlin string literal starting at `from` (a quote), with `${...}` kept whole even when the
 * expression holds a nested string. Returns { text, end } or null.
 */
function kotlinString(src, from) {
  if (src[from] !== '"') return null;
  let i = from + 1;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      i += 2;
      continue;
    }
    if (c === '"') return { text: src.slice(from + 1, i), end: i + 1 };
    if (c === '$' && src[i + 1] === '{') {
      let depth = 1;
      i += 2;
      while (i < src.length && depth > 0) {
        if (src[i] === '"') {
          const inner = kotlinString(src, i);
          if (!inner) return null;
          i = inner.end;
          continue;
        }
        if (src[i] === '{') depth++;
        else if (src[i] === '}') depth--;
        i++;
      }
      continue;
    }
    i++;
  }
  return null;
}

/** A Kotlin template as the regex it describes: `$name` is anything, the one inline choice is its two words. */
function templateRegex(template) {
  let out = '';
  for (let i = 0; i < template.length; i++) {
    const c = template[i];
    if (c === '$' && template[i + 1] === '{') {
      let depth = 1;
      let j = i + 2;
      while (j < template.length && depth > 0) {
        if (template[j] === '{') depth++;
        else if (template[j] === '}') depth--;
        j++;
      }
      const expr = template.slice(i + 2, j - 1).replace(/\s/g, '');
      out += expr === 'if(n==1)"link"else"links"' ? '(?:link|links)' : '.+?';
      i = j - 1;
    } else if (c === '$') {
      let j = i + 1;
      while (j < template.length && /[A-Za-z0-9_]/.test(template[j])) j++;
      out += '.+?';
      i = j - 1;
    } else if ('\\^$.|?*+()[]{}'.includes(c)) {
      out += `\\${c}`;
    } else {
      out += c;
    }
  }
  return new RegExp(`^${out}$`);
}

/** Every `fun name(...)` whose body is one string literal, as name -> template. */
function kotlinTemplates(src) {
  const out = new Map();
  const re = /fun\s+(\w+)\s*\([^)]*\)\s*:\s*String\s*=\s*/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const lit = kotlinString(src, m.index + m[0].length);
    if (lit) out.set(m[1], lit.text);
  }
  return out;
}

(async () => {
  const rnScreen = read('app/add-links.tsx');
  const rnCopy = read('constants/copy.ts');
  const rnBatch = read('utils/linkBatch.ts');
  const rnSelection = read('components/ui/SelectionRow.tsx');
  const rnSaveCard = read('components/add/SaveToCard.tsx');
  const rnNotice = read('utils/addErrorNotice.ts');
  const rnSources = [rnScreen, rnCopy, rnBatch, rnSelection, rnSaveCard, rnNotice].join('\n');

  const ktCopy = read(`${LINKS}/AddLinksCopy.kt`);
  const ktLogic = read(`${LINKS}/LinkBatchLogic.kt`);
  const ktScreen = read(`${LINKS}/AddLinksScreen.kt`);
  const ktOptions = read(`${LINKS}/AddLinksOptions.kt`);
  const ktHost = read(`${DATA}/AddLinksHost.kt`);
  const ktAndroidHost = read(`${DATA}/AndroidAddLinksHost.kt`);
  const ktSelection = read(`${KIT}/SelectionRow.kt`);
  const ktAll = [ktCopy, ktLogic, ktScreen, ktOptions, ktHost, ktAndroidHost, ktSelection].join('\n');

  const copy = await import(pathToFileURL(path.join(ROOT, 'constants/copy.ts')).href);
  const rn = copy.linkBatchCopy;
  const playlist = copy.PLAYLIST_COPY;
  const saveCard = copy.saveToCard;

  // --- copy: static strings ------------------------------------------------------------------
  console.log('Copy: the same words');
  const statics = [
    rn.title,
    rn.filters.label,
    rn.filters.all,
    rn.filters.ticked,
    rn.filters.notTicked,
    rn.filters.selectAll,
    rn.filters.clear,
    rn.addNone,
    rn.lines.torrent,
    rn.lines.hash,
    rn.lines.hashName,
    rn.lines.serviceOn,
    rn.lines.playlist,
    rn.lines.ownNetwork,
    rn.lines.unsupported,
    rn.lines.inTransfers,
    rn.lines.later,
    rn.noneFound,
    rn.shareGone,
    rn.fileTooBig,
    rn.options.title,
    rn.options.videoPages,
    rn.options.audioNote,
    rn.options.whenAdded,
    rn.options.startNow,
    rn.options.addPaused,
    rn.options.network,
    rn.options.done,
    rn.saveFailed,
    rn.detailsTitle,
    copy.empty.engineStopped.title,
    copy.empty.engineStopped.noReason,
    'Start the downloader',
    'This waits for Wi-Fi.',
    saveCard.title,
    saveCard.chipDefault,
    saveCard.chipByType,
    saveCard.groupLabel,
    saveCard.noteDefault,
    saveCard.noteOnlyThis,
    saveCard.noteBatchByType,
    'Sorted by type',
    ...Object.values(playlist.qualities),
  ];
  const missingRn = statics.filter((s) => !rnSources.includes(s));
  const missingKt = statics.filter((s) => !ktCopy.includes(s));
  check(`every static string is in the RN source (${statics.length})${missingRn.length ? ` (not in RN: ${missingRn.join(' | ')})` : ''}`, missingRn.length === 0);
  check(`every static string is ported (${statics.length})${missingKt.length ? ` (not in Kotlin: ${missingKt.join(' | ')})` : ''}`, missingKt.length === 0);

  // The other direction: every const in the copy file is a string the RN source has.
  const consts = [...ktCopy.matchAll(/const val (\w+) = "([^"]*)"/g)].map((m) => [m[1], m[2]]);
  const strayConsts = consts.filter(([, value]) => !rnSources.includes(value));
  check(
    `every AddLinksCopy const comes from the RN source (${consts.length})${strayConsts.length ? ` (stray: ${strayConsts.map((c) => c[0]).join(', ')})` : ''}`,
    strayConsts.length === 0,
  );
  const unusedConsts = consts.filter(([name]) => {
    // The declaration itself holds the name; a use is any other mention in the screen files.
    const rest = ktAll.replace(new RegExp(`const val ${name} = "[^"]*"`), '');
    return !new RegExp(`\\b${name}\\b`).test(rest);
  });
  check(
    `every AddLinksCopy const is used by the screen${unusedConsts.length ? ` (unused: ${unusedConsts.map((c) => c[0]).join(', ')})` : ''}`,
    unusedConsts.length === 0,
  );

  // --- copy: templates against the RN functions' own output ------------------------------------
  const templates = kotlinTemplates(ktCopy);
  const pairs = [
    ['foundCount', rn.counts.found(3)],
    ['tickedCount', rn.counts.ticked(3)],
    ['inTransfersCount', rn.counts.inTransfers(2)],
    ['cantAddCount', rn.counts.cantAdd(2)],
    ['capNote', rn.capNote(500)],
    ['add', rn.add(1)],
    ['add', rn.add(3)],
    ['lineTorrentFile', rn.lines.torrentFile('e.com')],
    ['lineVideo', rn.lines.video('e.com')],
    ['lineStream', rn.lines.stream('e.com')],
    ['lineFile', rn.lines.file('e.com')],
    ['lineLink', rn.lines.link('e.com')],
    ['videoNote', rn.options.videoNote('720p')],
    ['mobileData', copy.mobileDataCountLine(true, false, 1)],
    ['mobileData', copy.mobileDataCountLine(true, false, 3)],
  ];
  const badTemplates = pairs.filter(([name, value]) => {
    const template = templates.get(name);
    return !template || !templateRegex(template).test(value);
  });
  check(
    `every Kotlin template matches the RN output (${pairs.length} pairs)${badTemplates.length ? ` (bad: ${badTemplates.map(([n, v]) => `${n}: ${v}`).join(' | ')})` : ''}`,
    badTemplates.length === 0,
  );

  // The options row is composed, not one literal: the same four parts joined the same way.
  const row = rn.options.row('Download/Maglev', 'Videos 720p', true);
  check(
    'the options row joins Options, folder, videos and when',
    row === 'Options · Download/Maglev · Videos 720p · Add paused' &&
      /listOfNotNull\("Options", folder, videos, if \(paused\) addPaused else startNow\)\.joinToString\(" · "\)/.test(ktCopy),
    row,
  );

  // --- the link model -------------------------------------------------------------------------
  console.log('Links: the same kinds, keys and limits');
  const rnKinds = [...rnScreen.matchAll(/^\s+(\w+): '([a-z-]+)',/gm)].map((m) => [m[1], m[2]]);
  const ktIcons = [];
  for (const m of ktScreen.matchAll(/((?:FoundKind\.\w+(?:,\s*)?)+)\s*->\s*"([a-z-]+)"/g)) {
    for (const k of m[1].matchAll(/FoundKind\.(\w+)/g)) ktIcons.push([k[1].toLowerCase(), m[2]]);
  }
  check(`the icon map covers every RN kind (${rnKinds.length})`, rnKinds.length === 10 && rnKinds.every(([kind, icon]) => ktIcons.some(([k, i]) => (k === kind || (kind === 'torrent_file' && k === 'torrent_file')) && i === icon)), JSON.stringify({ rnKinds, ktIcons }));
  check(
    'the cap and the text limit are the RN ones',
    /export const MAX_LINKS = 500/.test(rnBatch) &&
      /export const MAX_TEXT_BYTES = 2 \* 1024 \* 1024/.test(rnBatch) &&
      /const val MAX_LINKS = 500/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/LinkFinder.kt')) &&
      /const val MAX_TEXT_BYTES = 2 \* 1024 \* 1024/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/LinkFinder.kt')),
  );
  check(
    'the parser is the one Kotlin twin, not a second one',
    /LinkFinder\.find\(/.test(ktScreen) && !/Regex\(.*FINDER/.test(ktLogic) && /fun keys\(text: String\?\): List<String> = find\(text\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/LinkFinder.kt')),
  );
  check(
    'a magnet, a hash and a .torrent link are the torrent kinds',
    /new Set\(\['torrent', 'hash', 'torrent_file'\]\)/.test(rnScreen) &&
      /TORRENT_KINDS: Set<FoundKind> = setOf\(FoundKind\.TORRENT, FoundKind\.HASH, FoundKind\.TORRENT_FILE\)/.test(ktLogic),
  );
  check(
    'a playlist, an own-network link and an unsupported one are never ticked',
    /new Set\(\['playlist', 'own_network', 'unsupported'\]\)/.test(rnScreen) &&
      /NEVER_TICKED: Set<FoundKind> = setOf\(FoundKind\.PLAYLIST, FoundKind\.OWN_NETWORK, FoundKind\.UNSUPPORTED\)/.test(ktLogic),
  );

  // --- the screen's inputs and states -----------------------------------------------------------
  console.log('Screen: the same inputs, states and order');
  for (const param of ['batch', 'via', 'file']) {
    check(`the ${param} param is read`, new RegExp(`params\\.${param}`).test(rnScreen) && new RegExp(`params\\["${param}"\\]`).test(ktScreen));
  }
  check(
    'a second share replaces the list',
    /if \(taken\.current === token\) return/.test(rnScreen) && /if \(taken == token\) return@LaunchedEffect/.test(ktScreen),
  );
  check(
    'a shared file is read once, capped and with a reason when gone or too big',
    /linkShareTake/.test(rnScreen) && /MAX_TEXT_BYTES/.test(rnScreen) && /shareGone/.test(rnScreen) && /fileTooBig/.test(rnScreen) &&
      /takeShareText/.test(ktScreen) && /MAX_TEXT_BYTES/.test(ktScreen) && /shareGone/.test(ktScreen) && /fileTooBig/.test(ktScreen),
  );
  check('a share id is checked before it is read', /isSafeShareId\(file\)/.test(rnScreen) && /isSafeShareId\(file\)/.test(ktScreen));
  check(
    'the three states are loading, empty and the list',
    /if \(links === null\) return <Screen title=\{C\.title\}/.test(rnScreen) && /if \(!links\.length\)/.test(rnScreen) &&
      /links == null -> Unit/.test(ktScreen) && /links!!\.isEmpty\(\)/.test(ktScreen) && /EmptyBlock\(icon = "link", title = emptyWhy \?: AddLinksCopy\.noneFound\)/.test(ktScreen),
  );
  const order = [
    ['summary', 'Summary('],
    ['list', 'LazyColumn('],
    ['footer', 'Footer('],
    ['options sheet', 'AddLinksOptions('],
  ];
  const summaryOrder = [
    ['counts', 'KitText(countsLine('],
    ['filter chips', 'FilterChip(AddLinksCopy.filterAll'],
    ['select all', 'Button(AddLinksCopy.selectAll'],
    ['clear', 'Button(AddLinksCopy.clear'],
    ['cap banner', 'capNote(LinkFinder.MAX_LINKS)'],
  ];
  const footerOrder = [
    ['mobile note', 'if (mobileNote != null)'],
    ['add error', 'if (addError != null)'],
    ['options row', 'PressableScale('],
    ['add button', 'Button(addLabel'],
  ];
  const inOrder = (src, markers) => {
    let last = -1;
    for (const [, marker] of markers) {
      const at = src.indexOf(marker);
      if (at < 0 || at < last) return false;
      last = at;
    }
    return true;
  };
  check(
    `the screen has the ${order.length} sections in the RN order`,
    inOrder(ktScreen, order) && inOrder(ktScreen, summaryOrder) && inOrder(ktScreen, footerOrder),
  );
  check(
    'the summary has the counts, the filters, the pair and the cap',
    /styles\.counts/.test(rnScreen) && /Chip label=\{C\.filters\.all\}/.test(rnScreen) && /ButtonPair keepOrder/.test(rnScreen) && /C\.capNote\(MAX_LINKS\)/.test(rnScreen),
  );
  check(
    'the footer has the note, the error, the options row and Add',
    /mobileNote \? <Banner/.test(rnScreen) && /addError \?/.test(rnScreen) && /styles\.optionsRow/.test(rnScreen) && /<MorphButton/.test(rnScreen),
  );
  check(
    'a stopped engine offers Start the downloader and retries the add',
    /addStopped \?/.test(rnScreen) && /START_ENGINE_LABEL/.test(rnScreen) && /restartEngine\(\)\.then\(\(ok\) => \{ if \(ok\) void add\(\); \}\)/.test(rnScreen) &&
      /addStopped ->|if \(addStopped\)/.test(ktScreen) && /AddLinksCopy\.startEngine/.test(ktScreen) && /if \(ok\) add\(\)/.test(ktScreen),
  );
  check(
    'the options sheet is the same four parts',
    /SaveToCard save=\{save\}/.test(rnScreen) && /hasVideo \?/.test(rnScreen) && /ChipGroup label=\{C\.options\.whenAdded\}/.test(rnScreen) && /C\.options\.network/.test(rnScreen) && /C\.options\.done/.test(rnScreen) &&
      /saveDestination/.test(ktOptions) && /hasVideo/.test(ktOptions) && /AddLinksCopy\.whenAdded/.test(ktOptions) && /AddLinksCopy\.networkNote/.test(ktOptions) && /AddLinksCopy\.done/.test(ktOptions),
  );
  check(
    'the quality only matters when a video page is ticked, and starts from the saved prefs',
    /hasVideo \? \(/.test(rnScreen) && /defaultPlaylistQuality\(prefs\.streamQuality, prefs\.videoType\)/.test(rnScreen) &&
      /if \(hasVideo\)/.test(ktOptions) && /defaultPlaylistQuality\(settings\.streamQuality, settings\.videoType\)/.test(ktScreen),
  );
  check(
    'a saved service holds magnets back, the via param wins',
    /const via = typeof params\.via === 'string' && params\.via \? params\.via : null/.test(rnScreen) &&
      /via \? via !== 'maglev' : effectiveDefault\(settings\.debrid\) !== 'maglev'/.test(rnScreen) &&
      /val serviceOn = if \(via != null\) via != "maglev" else effectiveDebridDefault\(settings\.debridEnabled, settings\.debridDownloadWith\) != "maglev"/.test(ktScreen),
  );
  check(
    'one add takes the ticked rows through the engine queue and leaves for Transfers',
    /buildQueueEntries\(pickedRows\.map/.test(rnScreen) && /linkQueueStart/.test(rnScreen) && /router\.dismissTo\('\/'\)/.test(rnScreen) &&
      /buildQueueEntries\(pickedRows\.map/.test(ktScreen) && /host\.startQueue\(/.test(ktScreen) && /navigation\.dismissTo\(Href\.Path\("\/"\)\)/.test(ktScreen),
  );
  check(
    'the queue request carries the title, quality, audio, folder and pause',
    /title: C\.detailsTitle/.test(rnScreen) && /quality: chosen/.test(rnScreen) && /chosen === 'audio' \? \{ audio:/.test(rnScreen) && /folder: saveRef\.current\.queue\(\)\.folder/.test(rnScreen) && /paused,/.test(rnScreen) &&
      /spec\["title"\] = title/.test(ktLogic) && /spec\["quality"\] = quality/.test(ktLogic) && /quality == "audio"/.test(ktLogic) && /spec\["folder"\] = it/.test(ktLogic) && /spec\["paused"\] = paused/.test(ktLogic),
  );
  check(
    'a bare hash goes as a magnet and unaddable kinds are left out',
    /case 'hash':\s*\n\s*push\(l, \{ kind: 'torrent', url: `magnet:\?xt=urn:btih:/.test(rnBatch) &&
      /FoundKind\.HASH -> QueueEntry\("torrent", "magnet:\?xt=urn:btih:/.test(ktLogic) && /else -> continue/.test(ktLogic),
  );
  check(
    'what is already in Transfers is marked but stays tickable by hand',
    /matchTransfers\(links \?\? \[\], telemetry\.torrents\.map/.test(rnScreen) && /haveKeys\.has\(link\.key\)/.test(rnScreen) && /const canTick = !NEVER\.has\(link\.kind\)/.test(rnScreen) &&
      /matchTransfers\(/.test(ktScreen) && /it\.id/.test(ktScreen) && /canTick = link\.kind !in NEVER_TICKED/.test(ktLogic),
  );

  // --- accessibility ---------------------------------------------------------------------------
  console.log('Accessibility: the same roles, labels and targets');
  check(
    'the filters are a radio group labelled Show',
    /accessibilityRole="radiogroup" accessibilityLabel=\{C\.filters\.label\}/.test(rnScreen) &&
      /selectableGroup\(\)\.semantics \{ contentDescription = AddLinksCopy\.filterLabel \}/.test(ktScreen) && /role = ChipRole\.Radio|ChipRole\.Radio/.test(ktScreen),
  );
  check(
    'a row is a checkbox with its name and line, and a tickable-only control when it cannot be ticked',
    /accessibilityLabel=\{label\}/.test(rnScreen) && /hideCheckbox=\{!item\.canTick\}/.test(rnScreen) && /disabled=\{!item\.canTick\}/.test(rnScreen) &&
      /accessibilityLabel = rowA11yLabel\(row\.link, row\.line\)/.test(ktScreen) && /hideCheckbox = !row\.canTick/.test(ktScreen) && /disabled = !row\.canTick/.test(ktScreen) &&
      /role = Role\.Checkbox/.test(ktSelection) && /toggleable = checked/.test(ktSelection),
  );
  check(
    'a row title is one line of mono, middle-ellipsized',
    /titleMono/.test(rnScreen) && /titleLines=\{1\}/.test(rnScreen) && /titleEllipsizeMode="middle"/.test(rnScreen) &&
      /titleMono = true/.test(ktScreen) && /titleLines = 1/.test(ktScreen),
  );
  check('rows are at least 64 tall', /minHeight: 64/.test(rnScreen) && /heightIn\(min = 64\.dp\)/.test(ktScreen));
  check(
    'the options row is a 44 dp labelled button',
    /minHeight: touch\.min/.test(rnScreen) && /accessibilityLabel=\{optionsLine\}/.test(rnScreen) &&
      /heightIn\(min = MaglevTouch\.min\)/.test(ktScreen) && /contentDescription = optionsLine/.test(ktScreen),
  );
  check(
    'Add says how many, or asks for one, and is disabled with none',
    /label=\{n \? C\.add\(n\) : C\.addNone\}/.test(rnScreen) && /disabled=\{!n/.test(rnScreen) &&
      /if \(n > 0\) AddLinksCopy\.add\(n\) else AddLinksCopy\.addNone/.test(ktScreen) && /addEnabled = n > 0/.test(ktScreen),
  );
  check('a labelled control hides its inner text', /a11yHidden\(\)/.test(ktSelection) && /a11yHidden\(\)/.test(ktScreen));

  // --- theme and one source --------------------------------------------------------------------
  console.log('Theme only, one source');
  const noComments = strip(ktAll);
  check('no hex or rgba in the screen', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(noComments));
  check('no raw Color literal', !/Color\(0x/.test(noComments));
  check(
    'the screen takes the host stores, not its own',
    /AddLinksHost/.test(ktScreen) && /ComposeData\.hub\?\.data/.test(ktAndroidHost) && /ComposeData\.transfers\.state/.test(ktAndroidHost) && /ComposeData\.engineStatus\.storage/.test(ktAndroidHost) &&
      !/KvStore|maglev_settings/.test([ktScreen, ktOptions, ktLogic].join('\n')),
  );
  check(
    'the host calls the same Kotlin engine functions as the module',
    /PlaylistQueue\.startLinks\(app, spec\)/.test(ktAndroidHost) && /EngineHost\.restartEngine\(\)/.test(ktAndroidHost) && /LinkShare\.take\(app, id\)/.test(ktAndroidHost),
  );

  // --- files and wiring ------------------------------------------------------------------------
  console.log('Files and wiring');
  for (const [name, src] of [
    ['AddLinksCopy.kt', ktCopy],
    ['LinkBatchLogic.kt', ktLogic],
    ['AddLinksScreen.kt', ktScreen],
    ['AddLinksOptions.kt', ktOptions],
    ['AddLinksHost.kt', ktHost],
    ['SelectionRow.kt', ktSelection],
    ['LinkFinder.kt', read('modules/maglev-engine/android/src/main/java/com/maglev/engine/share/LinkFinder.kt')],
  ]) {
    check(`${name}: balanced brackets`, balanced(src));
  }
  check(
    'the screen is registered at its route',
    /"\/add-links" to ComposeScreen/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeScreens.kt')),
  );
  check(
    'the screen route exists in the registry',
    /Destination\("\/add-links"/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt')),
  );
  check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-add-links|ui|'));
  check('the parity check runs in npm test', read('package.json').includes('node scripts/test-compose-add-links.js'));
  check('the JVM suite is in npm test', read('package.json').includes('node scripts/test-compose-add-links-jvm.js'));

  console.log('The pure contract is a JUnit test');
  const testFile = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/add/links/LinkBatchLogicTest.kt';
  check('LinkBatchLogicTest.kt exists', fs.existsSync(path.join(ROOT, testFile)));
  const test = fs.existsSync(path.join(ROOT, testFile)) ? read(testFile) : '';
  for (const name of ['every fixture vector keeps its keys', 'a repeated link shows once', 'the counts line', 'queue entries map', 'Transfers marks', 'a folder name is made safe', 'a video page starts on the saved quality', 'the mobile data line']) {
    check(`the logic test covers ${name}`, test.includes(name));
  }
  check(
    'the finder fixture test still runs under Gradle',
    fs.existsSync(path.join(ROOT, 'modules/maglev-engine/android/src/test/java/com/maglev/engine/share/LinkFinderTest.kt')) &&
      /linkBatch\.fixture\.json/.test(read('modules/maglev-engine/android/src/test/java/com/maglev/engine/share/LinkFinderTest.kt')),
  );

  console.log(failed === 0 ? '\ncompose add links: all checks passed' : `\ncompose add links: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
