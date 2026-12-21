#!/usr/bin/env node
/**
 * Parity between the Compose Choose Videos screen (ui/screens/choosevideos) and the React
 * Native original (app/choose-videos.tsx and what it reads: constants/copy.ts, utils/
 * videoPlaylist.ts, utils/videoSites.ts, utils/signIn.ts, components/transfers/useVideoWork.ts).
 *
 * The TS copy is imported and compared with the Kotlin source text: every plain string must
 * appear word for word on both sides, and every template's static pieces (around its
 * interpolations) must match in both directions. It also checks the screen's section order, the
 * accessibility contract, that the screen has no kv read or engine call of its own, that every
 * host call is the Kotlin function the bridge calls, and that the prefs are fed from the one hub
 * payload field by field.
 *
 * Compose artifacts are not installed here, so this is a source-level contract: it never renders
 * Compose. The pure decisions run under JUnit in scripts/test-compose-choose-videos-jvm.js.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/choosevideos';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const KT = 'modules/maglev-engine/android/src/main/java/com/maglev/engine';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const at = (p) => path.join(ROOT, p);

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

/** The named parameters of `data class Name(...)`, in order. */
function dataClassFields(src, name) {
  const start = src.indexOf(`data class ${name}(`);
  if (start < 0) return [];
  const open = src.indexOf('(', start);
  let depth = 0;
  let end = open;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  const body = src.slice(open + 1, end);
  return [...body.matchAll(/^\s*(?:val\s+)?(\w+)\s*:/gm)].map((m) => m[1]);
}

// --- string extraction ------------------------------------------------------------------------

/** Unescapes the common escapes so a TS and a Kotlin literal compare as the words a person reads. */
function unescape(raw) {
  return raw.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, e) => {
    if (e[0] === 'u') return String.fromCharCode(parseInt(e.slice(1), 16));
    return { n: '\n', t: '\t', r: '\r', 0: '\0' }[e] ?? e;
  });
}

/**
 * Every string a TS source shows, as the pieces between template interpolations: plain
 * literals whole, template literals split around ${...} (the code inside is scanned too, so its
 * own literals are kept).
 */
function tsChunks(src) {
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      i = src.indexOf('*/', i + 2);
      if (i < 0) break;
      i++;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      out.push(unescape(src.slice(i + 1, j)));
      i = j;
      continue;
    }
    if (c === '`') {
      let j = i + 1;
      let chunk = '';
      while (j < src.length && src[j] !== '`') {
        if (src[j] === '\\') {
          chunk += unescape(src.slice(j, j + 2));
          j += 2;
          continue;
        }
        if (src[j] === '$' && src[j + 1] === '{') {
          out.push(unescape(chunk));
          chunk = '';
          let depth = 0;
          let k = j + 1;
          for (; k < src.length; k++) {
            if (src[k] === '{') depth++;
            else if (src[k] === '}') {
              depth--;
              if (depth === 0) break;
            }
          }
          out.push(...tsChunks(src.slice(j + 2, k)));
          j = k + 1;
          continue;
        }
        chunk += src[j];
        j++;
      }
      out.push(unescape(chunk));
      i = j;
      continue;
    }
  }
  return out.filter((s) => s.length > 0);
}

/**
 * Every string a Kotlin source shows, as the pieces between its interpolations (`$name` or
 * `${...}`): the expression inside ${...} is scanned for its own literals too.
 */
function ktChunks(src) {
  const out = [];
  for (let i = 0; i < src.length; i++) {
    if (src[i] === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (src[i] !== '"') continue;
    let j = i + 1;
    let chunk = '';
    while (j < src.length && src[j] !== '"') {
      if (src[j] === '\\') {
        chunk += unescape(src.slice(j, j + 2));
        j += 2;
        continue;
      }
      if (src[j] === '$' && src[j + 1] === '{') {
        out.push(chunk);
        chunk = '';
        let depth = 0;
        let k = j + 1;
        for (; k < src.length; k++) {
          if (src[k] === '{') depth++;
          else if (src[k] === '}') {
            depth--;
            if (depth === 0) break;
          }
        }
        out.push(...ktChunks(src.slice(j + 2, k)));
        j = k + 1;
        continue;
      }
      if (src[j] === '$' && /[A-Za-z_]/.test(src[j + 1] ?? '')) {
        out.push(chunk);
        chunk = '';
        j++;
        while (j < src.length && /[\w.]/.test(src[j])) j++;
        continue;
      }
      chunk += src[j];
      j++;
    }
    out.push(chunk);
    i = j;
  }
  return out.filter((s) => s.trim().length > 0);
}

// --- main -------------------------------------------------------------------------------------

(async () => {
  const copy = await import(pathToFileURL(at('constants/copy.ts')).href);
  const sites = await import(pathToFileURL(at('utils/videoSites.ts')).href);
  const playlistHelpers = await import(pathToFileURL(at('utils/videoPlaylist.ts')).href);

  const ktFiles = {
    Models: read(`${SCREEN}/ChooseVideosModels.kt`),
    Copy: read(`${SCREEN}/ChooseVideosCopy.kt`),
    Logic: read(`${SCREEN}/ChooseVideosLogic.kt`),
    Host: read(`${SCREEN}/ChooseVideosHost.kt`),
    EngineHost: read(`${SCREEN}/EngineChooseVideosHost.kt`),
    Screen: read(`${SCREEN}/ChooseVideosScreen.kt`),
    Picker: read(`${SCREEN}/PickerView.kt`),
    Queue: read(`${SCREEN}/QueueView.kt`),
    Parts: read(`${SCREEN}/ChooseVideosParts.kt`),
  };
  const allKt = Object.values(ktFiles).join('\n');
  const rnScreen = read('app/choose-videos.tsx');
  const rnWork = read('components/transfers/useVideoWork.ts');
  const rnSignIn = read('utils/signIn.ts');
  const rnPlaylist = read('utils/videoPlaylist.ts');
  const rnSites = read('utils/videoSites.ts');
  const rnCopy = read('constants/copy.ts');
  const moduleKt = read(`${KT}/MaglevEngineModule.kt`);

  // --- shape -------------------------------------------------------------------------------------
  console.log('Shape: every Kotlin file is whole');
  for (const [name, src] of Object.entries(ktFiles)) check(`${name}.kt has balanced brackets`, balanced(src));
  check('no TODO left in the port', !/TODO\(\)/.test(allKt));
  check('the screen files name no hex colour', !Object.entries(ktFiles).some(([n, s]) => n !== 'Models' && /#[0-9a-fA-F]{3,8}\b/.test(s)));

  // --- copy: the same words ----------------------------------------------------------------------
  console.log('Copy: the same words as the RN source');
  const block = (src, from, to) => src.slice(src.indexOf(from), to ? src.indexOf(to) : undefined);
  // From a marker to the next export, for the objects whose neighbour is not fixed.
  const nextExport = (src, from) => {
    const i = src.indexOf(from);
    const j = src.indexOf('\nexport ', i + from.length);
    return src.slice(i, j < 0 ? undefined : j);
  };
  const playlistTs = block(rnCopy, 'export const PLAYLIST_COPY', 'export function playlistCopy');
  const signInTs = block(rnCopy, 'export const signInCopy', 'export function videoReadErrorTitle');
  const batchTs = nextExport(rnCopy, 'export const linkBatchCopy');
  const snapchatTs = block(rnCopy, 'export const snapchatCopy', '// endregion snapchat');
  const readTitleTs = block(rnCopy, 'export function videoReadErrorTitle', 'export const RELINK');
  const messagesTs = block(rnSites, 'export const VIDEO_SITE_MESSAGES', 'export function offersReaderUpdate');
  const ktPlaylist = block(ktFiles.Copy, 'private val PLAYLIST_COPY', 'internal data class LinkBatchCopy');
  const ktMessages = block(ktFiles.Copy, 'internal val VIDEO_SITE_MESSAGES');

  /**
   * The words one source shows: trimmed, without empty pieces, pure punctuation, a locale tag
   * ("en-US") or an ALL_CAPS code (a Kotlin map key where TS had a bare object key).
   */
  const words = (list) =>
    new Set(
      list
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && /[A-Za-z]/.test(s) && !/^[^A-Za-z]*$/.test(s) && !/^[a-z]{2}-[A-Z]{2}$/.test(s) && !/^[A-Z][A-Z_0-9]+$/.test(s)),
    );

  // The full objects the port carries whole: compared in both directions.
  const fullTs = words([...tsChunks(playlistTs), ...tsChunks(messagesTs), ...tsChunks(snapchatTs)]);
  const fullKt = words([...ktChunks(ktPlaylist), ...ktChunks(ktMessages)]);
  const extra = [...fullKt].filter((s) => !fullTs.has(s));
  check('the Kotlin playlist and message copy adds no words of its own', extra.length === 0, extra.slice(0, 8).join(' | '));

  // Every field the port declares exists in the RN object, and its own words are all there.
  const ktPlaylistFields = dataClassFields(ktFiles.Copy, 'PlaylistCopy');
  const unknownFields = ktPlaylistFields.filter((f) => !(f in copy.PLAYLIST_COPY));
  check(`every PlaylistCopy field is a RN one (${ktPlaylistFields.length})`, unknownFields.length === 0, unknownFields.join(', '));
  const fieldWords = (v) => {
    if (typeof v === 'string') return [v];
    if (typeof v === 'function') return tsChunks(v.toString());
    if (v && typeof v === 'object') return Object.values(v).flatMap(fieldWords);
    return [];
  };
  const wanted = words(ktPlaylistFields.flatMap((f) => fieldWords(copy.PLAYLIST_COPY[f])));
  const ktWords = words(ktChunks(ktPlaylist));
  const missing = [...wanted].filter((w) => !ktWords.has(w));
  check(`every word of the fields the port carries is in the Kotlin (${wanted.size})`, wanted.size > 10 && missing.length === 0, missing.slice(0, 8).join(' | '));

  // The parts the screen uses of the bigger objects: every Kotlin literal must be a real RN one.
  const usedTs = words([...tsChunks(signInTs), ...tsChunks(batchTs), ...tsChunks(readTitleTs)]);
  const usedKt = words([...ktChunks(block(ktFiles.Copy, 'internal data class LinkBatchCopy', 'internal data class SignInCopy')), ...ktChunks(block(ktFiles.Copy, 'internal data class SignInCopy', 'internal val VIDEO_SITE_MESSAGES'))]);
  // Bare object keys in TS are quoted in the Kotlin map ("added" to "Added"): they are names, not words.
  const mapKeys = new Set([
    ...Object.keys(copy.linkBatchCopy.results),
    ...Object.keys(copy.linkBatchCopy.failures),
    ...Object.keys(copy.linkBatchCopy.failedByKind),
    'no_space',
  ]);
  const invented = [...usedKt].filter((s) => !usedTs.has(s) && !mapKeys.has(s));
  check('the link-batch and sign-in words are all RN words', invented.length === 0, invented.slice(0, 8).join(' | '));

  // The copy models have the RN object's own fields.
  
  check('PlaylistQualities carries every quality label', Object.values(copy.PLAYLIST_COPY.qualities).every((v) => ktFiles.Copy.includes(`"${v}"`)) && dataClassFields(ktFiles.Copy, 'PlaylistQualities').length === 4);
  check('PlaylistResults carries every result label', Object.values(copy.PLAYLIST_COPY.results).every((v) => ktFiles.Copy.includes(`"${v}"`)) && dataClassFields(ktFiles.Copy, 'PlaylistResults').length === Object.keys(copy.PLAYLIST_COPY.results).length);
  check('PlaylistSummary has the summary\'s fields', JSON.stringify(dataClassFields(ktFiles.Copy, 'PlaylistSummary')) === JSON.stringify(Object.keys(copy.PLAYLIST_COPY.summary)));

  // The message table is the RN one, code by code.
  const ktMessagesMap = new Map([...ktMessages.matchAll(/"([A-Z_0-9]+)" to\s*\n?\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => [m[1], unescape(m[2])]));
  const badMessages = Object.entries(sites.VIDEO_SITE_MESSAGES).filter(([code, text]) => ktMessagesMap.get(code) !== text);
  check(`VIDEO_SITE_MESSAGES matches the RN table (${Object.keys(sites.VIDEO_SITE_MESSAGES).length})`, badMessages.length === 0, badMessages.slice(0, 4).map(([c]) => c).join(', '));
  check('the Snapchat titles are the RN ones', ktFiles.Copy.includes(`SNAPCHAT_DOWN_TITLE = "${copy.snapchatCopy.downTitle}"`) && ktFiles.Copy.includes(`SNAPCHAT_STORY_TITLE = "${copy.snapchatCopy.storyTitle}"`));

  // A music site's list is songs: exactly the fields the RN overrides differ.
  const songFields = Object.keys(copy.PLAYLIST_COPY).filter((k) => copy.PLAYLIST_COPY[k] !== copy.playlistCopy(true)[k]);
  check('the RN song copy overrides six fields', JSON.stringify([...songFields].sort()) === JSON.stringify(['capNote', 'download', 'pickAtLeastOne', 'readFailedTitle', 'reading', 'title']));
  const ktSongFields = [...block(ktFiles.Copy, 'PLAYLIST_COPY.copy(', ')\n    }').matchAll(/^\s*(\w+) =/gm)].map((m) => m[1]);
  check('the Kotlin song copy overrides the same fields', JSON.stringify([...ktSongFields].sort()) === JSON.stringify([...songFields].sort()), ktSongFields.join(', '));

  // The error title and the error steps handle the same codes.
  const codes = (src) => new Set([...src.matchAll(/["']([A-Z][A-Z_0-9]+)["']/g)].map((m) => m[1]));
  const sameCodes = (name, tsSrc, ktSrc) => {
    const a = codes(tsSrc);
    const b = codes(ktSrc);
    const lost = [...a].filter((c) => !b.has(c));
    const added = [...b].filter((c) => !a.has(c) && c !== 'OUTDATED');
    check(`${name} handles the same codes`, lost.length === 0 && added.length === 0, `lost ${lost.join(', ')}; added ${added.join(', ')}`);
  };
  sameCodes('videoReadErrorTitle', readTitleTs, block(ktFiles.Logic, 'internal fun videoReadErrorTitle', 'internal fun isSignInCode'));
  sameCodes('videoSiteErrorAction', nextExport(rnSites, 'export function videoSiteErrorAction'), block(ktFiles.Logic, 'internal fun videoSiteErrorAction', 'videoSiteErrorMessage'));
  sameCodes('isSignInCode', block(rnSignIn, 'export function isSignInCode', 'export function startFailureText'), block(ktFiles.Logic, 'internal fun isSignInCode', '// The sign-in error block'));

  // --- the same decisions ------------------------------------------------------------------------
  console.log('Logic: the RN helpers exist and keep their names');
  for (const name of [
    'defaultPlaylistQuality', 'formatPlaylistDuration', 'playlistNumber', 'rangeIndexes', 'retryableEntries',
    'notAddedCount', 'blocksRetry', 'needAccountCount', 'canTryWithAccount', 'addedCount', 'alreadyCount',
    'entryResultLabel', 'buildVideoPlaylistInfo',
  ]) {
    check(`${name} is ported`, ktFiles.Logic.replace(/_/g, '').toLowerCase().includes(name.replace(/_/g, '').toLowerCase()));
  }
  check('the quality list keeps the RN order', /PLAYLIST_QUALITIES: List<PlaylistQuality> =\s*listOf\(PlaylistQuality.Best, PlaylistQuality.P720, PlaylistQuality.P480, PlaylistQuality.Audio\)/.test(ktFiles.Models) && JSON.stringify([...playlistHelpers.PLAYLIST_QUALITIES]) === JSON.stringify(['best', '720p', '480p', 'audio']));
  check('the add limit is the RN 500', /addLimit = 500/.test(ktFiles.Copy) && copy.PLAYLIST_COPY.addLimit === 500);
  check('the playlist page is 100', /PLAYLIST_PAGE = 100/.test(allKt) && rnScreen.includes('const PAGE = 100'));
  check('cleanTitle keeps VideoSiteInfo\'s chain', (() => {
    const info = read(`${KT}/videosites/VideoSiteInfo.kt`);
    const body = info.slice(info.indexOf('fun cleanTitle(title: String): String = title'), info.indexOf('/**', info.indexOf('fun cleanTitle')));
    const lines = body.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('.replace'));
    return lines.length > 0 && lines.every((l) => ktFiles.Logic.includes(l));
  })());

  // --- the screen's order and wiring --------------------------------------------------------------
  console.log('Screen: the same sections, in the same order');
  const order = (src, markers) => {
    let at = -1;
    return markers.every((m) => {
      const i = src.indexOf(m, at + 1);
      if (i < 0) return false;
      at = i;
      return true;
    });
  };
  check(
    'the picker states follow reading, sign-in error, plain error, list',
    order(ktFiles.Picker, ['// --- reading', '// --- a sign-in error', '// --- a plain error', '// --- the list']),
  );
  check(
    'the list header keeps title, showing, count, actions, quality',
    order(ktFiles.Picker, ['KitText(\n                        title,', 'shown != null', 'pickedLine(count', 'Button(label = copy.selectAll', 'ChooseVideosChipGroup(']),
  );
  check(
    'the bottom bar keeps account rows, cap note, start error, the button',
    order(ktFiles.Picker, ['if (accountSite != null)', 'capNote(count, copy)', 'startError.isNotEmpty()', 'MorphButton(']),
  );
  check(
    'the queue header keeps headline, stopped line, need account, refused, stop account, stop',
    order(ktFiles.Queue, ['queueHeadline(q, copy)', 'stoppedLine != null', 'queueNeedAccount(needAccount)', 'if (refused)', 'q.running && q.usesAccount', 'if (q.running)']),
  );
  check(
    'the queue bottom keeps try with account, retry, done',
    order(ktFiles.Queue, ['canTryWithAccount(q)', 'retryable > 0 && retryLabel != null', 'label = copy.done']),
  );
  check('the picker closes back or home', ktFiles.Screen.includes('if (navigation.canGoBack())') && ktFiles.Screen.includes('navigation.dismissTo(Href.Path("/"))'));
  check('a queue id opens the queue and a link the picker', ktFiles.Screen.includes('if (queueId.isNotEmpty())') && ktFiles.Screen.includes('QueueView(queueId'));

  console.log('Accessibility: roles, labels and live regions');
  check('the checkbox is labelled with the row number and title', ktFiles.Picker.includes('accessibilityLabel = "${index + 1}. ${e.title}"'));
  check('a row is one checkbox, the rest hidden', ktFiles.Picker.includes('.a11yHidden()') && /role = Role.Checkbox/.test(ktFiles.Parts));
  check('the checkbox reports its checked state and disabled state', ktFiles.Parts.includes('toggleableState = ToggleableState(checked)') && ktFiles.Parts.includes('if (disabled) disabled()'));
  check('reading is a polite live region', ktFiles.Picker.includes('copy.reading') && ktFiles.Picker.includes('liveRegion = LiveRegionMode.Polite'));
  check('the picked count is a polite live region', ktFiles.Picker.includes('pickedLine(count, entries.size, copy)') && ktFiles.Picker.includes('liveRegion = LiveRegionMode.Polite'));
  check('the start error is an alert', ktFiles.Picker.includes('startError') && ktFiles.Picker.includes('liveRegion = LiveRegionMode.Assertive'));
  check('the queue headline is a polite live region', ktFiles.Queue.includes('queueHeadline(q, copy)') && ktFiles.Queue.includes('liveRegion = LiveRegionMode.Polite'));
  check('the header title is a heading', ktFiles.Picker.includes('Modifier.semantics { heading() }'));
  check('the sign-in block is one reading', ktFiles.Picker.includes('contentDescription = model.a11yLabel') && ktFiles.Picker.includes('mergeDescendants = true'));
  check('the range fields are labelled From and To', ktFiles.Picker.includes('label = copy.from') && ktFiles.Picker.includes('label = copy.to'));
  check('the range error sits on the To field', ktFiles.Picker.includes('error = rangeBad'));
  check('every target is at least 44 dp', ktFiles.Parts.includes('size(MaglevTouch.min)') && ktFiles.Picker.includes('heightIn(min = MaglevTouch.min)'));

  console.log('Wiring: one source of truth');
  check('the screen opens no kv and calls no bridge', !/KvStore|maglevEngine\b|@ReactMethod/.test([ktFiles.Screen, ktFiles.Picker, ktFiles.Queue, ktFiles.Parts, ktFiles.Logic].join('\n')));
  check('the host interface has no Android or engine import', !/^import (android\.|com\.maglev\.engine\.(videosites|browser|service|debrid))/m.test(ktFiles.Host));
  // Each host call is the Kotlin function the bridge calls for that method (the module's @ReactMethod).
  const hostCalls = [
    ['isMusic', 'VideoHosts.isMusic', null],
    ['resolvePlaylist', 'VideoSites.readPlaylist', 'videoSitesResolvePlaylist'],
    ['cancelRead', 'VideoSites.cancel', 'videoSitesCancel'],
    ['signInStatus', 'SignInSources.snapshot', 'signInStatus'],
    ['addSite', 'SignInStore.addSite', 'signInAddSite'],
    ['startQueue', 'PlaylistQueue.start', 'videoQueueStart'],
    ['workList', 'VideoWork.list', 'videoWorkList'],
    ['linkQueueGet', 'PlaylistQueue.get', 'linkQueueGet'],
    ['retryWithAccount', 'PlaylistQueue.retryWithAccount', 'videoQueueRetryWithAccount'],
    ['stopAccount', 'VideoWork.stopAccount', 'videoQueueStopAccount'],
    ['stopQueue', 'PlaylistQueue.stop', 'videoQueueStop'],
    ['dismiss', 'VideoWork.dismiss', 'videoWorkDismiss'],
    ['retryFailed', 'PlaylistQueue.retryFailed', 'videoQueueRetryFailed'],
    ['privateProfiles', 'PrivateProfiles.supported', null],
  ];
  for (const [method, call, bridge] of hostCalls) {
    const declared = new RegExp(`(suspend )?fun ${method}\\(`).test(ktFiles.Host);
    const reused = ktFiles.EngineHost.includes(call);
    const bridged = bridge === null || moduleKt.includes(`fun ${bridge}(`);
    check(`${method} reuses ${call}${bridge ? ` (${bridge})` : ''}`, declared && reused && bridged, [declared ? '' : 'not declared', reused ? '' : 'not called', bridged ? '' : 'bridge missing'].filter(Boolean).join(', '));
  }
  check('the prefs come from the one hub payload, field by field', (() => {
    const fields = dataClassFields(ktFiles.Models, 'VideoPrefs');
    const wiring = read(`${KT}/platform/navigation/ComposeScreens.kt`);
    const fn = wiring.slice(wiring.indexOf('private fun videoPrefsOf'));
    return fields.every((f) => new RegExp(`\\b${f}\\b`).test(read(`${DATA}/HubValues.kt`)) && new RegExp(`${f}\\s*=\\s*data\\.${f}\\b`).test(fn));
  })());
  check('the screen is registered in the Compose host', read(`${KT}/platform/navigation/ComposeScreens.kt`).includes('"/choose-videos" to ComposeScreen'));

  console.log(failed === 0 ? '\ncompose choose videos: parity ok' : `\ncompose choose videos: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})();
