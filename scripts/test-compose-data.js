#!/usr/bin/env node
/**
 * Parity between the Compose data layer (ui/data) and the React Native sources it ports:
 *
 * - transfers: snapshotMapping.ts (snapshotToTelemetry, aggregateSnapshots) and the row types
 *   of MaglevEngine.types.ts (TorrentTelemetry, DownloadSnapshot, DebridJob);
 * - appearance: ThemeContext.tsx's rules over DEFAULT_SETTINGS.appearance from
 *   MaglevSettings.types.ts, constants/theme.ts and constants/fontStyles.ts;
 * - engine status: the EngineStatus union of MaglevEngine.types.ts;
 * - the one payload: the kv key the React Native settings store writes;
 * - the wiring: MaglevEngineModule feeds ComposeData from the same engine events JavaScript gets.
 *
 * Compose artifacts are not installed in this environment, so this is a source-level contract:
 * it never renders Compose and never executes Kotlin. The pure mapping is executed by the JUnit
 * tests under TransfersStateTest, SettingsStateTest and EngineStatusTest, which this does not
 * replace.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.join(__dirname, '..');
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const DATA_TEST = 'modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
const source = (p) => strip(read(p));

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

/** The text of `export interface <name> ... { ... }`, or '' when there is no such interface. */
function tsInterface(src, name) {
  const m = new RegExp(`export interface ${name}(?:<[^>]*>)?(?:\\s+extends\\s+[^{]+)?\\s*\\{`).exec(src);
  if (!m) return '';
  let depth = 1;
  let i = m.index + m[0].length;
  const start = i;
  while (i < src.length && depth > 0) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
    i++;
  }
  return src.slice(start, i - 1);
}

/** Prop names of a TS interface body, ignoring properties of nested object types. */
function tsProps(body) {
  const names = [];
  let depth = 0;
  for (const line of body.split('\n')) {
    const trimmed = line.trim();
    const m = depth === 0 && /^([A-Za-z_$][\w$]*)\??\s*:/.exec(trimmed);
    if (m) names.push(m[1]);
    depth += (line.match(/[{[(]/g) || []).length - (line.match(/[}\])]/g) || []).length;
  }
  return names;
}

/** Parameter names of a Kotlin class, interface or function, by name. */
function kotlinParams(src, name) {
  const m = new RegExp(`(?:fun|class|interface|object)\\s+(?:<[^>]*>\\s+)?${name}(?:<[^>]*>)?\\s*\\(`).exec(src);
  if (!m) return null;
  let depth = 1;
  let i = m.index + m[0].length;
  const start = i;
  while (i < src.length && depth > 0) {
    if (src[i] === '(') depth++;
    else if (src[i] === ')') depth--;
    i++;
  }
  // Split the parameter list on top-level commas. Comments and strings are skipped: a comma or a
  // bracket in a doc comment is prose, not a parameter.
  const body = src.slice(start, i - 1);
  const chunks = [];
  let chunk = '';
  let nested = 0;
  for (let j = 0; j < body.length; j++) {
    const c = body[j];
    if (c === '/' && body[j + 1] === '/') {
      const end = body.indexOf('\n', j);
      j = end < 0 ? body.length : end;
      chunk += ' ';
      continue;
    }
    if (c === '/' && body[j + 1] === '*') {
      const end = body.indexOf('*/', j + 2);
      j = end < 0 ? body.length : end + 1;
      chunk += ' ';
      continue;
    }
    if (c === '"' || c === "'") {
      const quote = c;
      chunk += c;
      for (j++; j < body.length && body[j] !== quote; j++) {
        if (body[j] === '\\') { chunk += body[j]; j++; }
        if (j < body.length) chunk += body[j];
      }
      if (j < body.length) chunk += body[j];
      continue;
    }
    if (c === ',' && nested === 0) {
      chunks.push(chunk);
      chunk = '';
      continue;
    }
    if ('({['.includes(c)) nested++;
    if ('})]'.includes(c)) nested--;
    chunk += c;
  }
  chunks.push(chunk);
  const names = [];
  for (const each of chunks) {
    const p = /^(?:override\s+)?(?:val |var )?([A-Za-z_]\w*)\s*:/.exec(each.replace(/\s+/g, ' ').trim());
    if (p) names.push(p[1]);
  }
  return names;
}

/** The value of `const val NAME = "..."`, or of `val NAME: Type = listOf/setOf(...)` as a list. */
function kotlinConst(src, name) {
  const s = new RegExp(`const val ${name} = "([^"]*)"`).exec(src);
  if (s) return s[1];
  const l = new RegExp(`val ${name}: (?:List<String>|Set<String>) = (?:listOf|setOf)\\(([^)]*)\\)`).exec(src);
  if (l) return [...l[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]);
  return null;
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

(async () => {
  const types = await import(pathToFileURL(path.join(ROOT, 'modules/maglev-engine/src/MaglevEngine.types.ts')).href);
  const settingsTypes = await import(pathToFileURL(path.join(ROOT, 'modules/maglev-engine/src/MaglevSettings.types.ts')).href);
  const theme = await import(pathToFileURL(path.join(ROOT, 'constants/theme.ts')).href);
  const fonts = await import(pathToFileURL(path.join(ROOT, 'constants/fontStyles.ts')).href);

  const transfers = read(`${DATA}/TransfersState.kt`);
  const appearance = read(`${DATA}/SettingsState.kt`);
  const settingsStore = read(`${DATA}/SettingsStore.kt`);
  const engineStatus = read(`${DATA}/EngineStatus.kt`);
  const composeData = read(`${DATA}/ComposeData.kt`);
  const host = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/MaglevEngineModule.kt');
  const bridge = read('modules/maglev-engine/src/MaglevNativeBridge.ts');
  const tsSettingsStore = read('modules/maglev-engine/src/MaglevSettingsStore.ts');
  const engineTypes = read('modules/maglev-engine/src/MaglevEngine.types.ts');
  const snapshotMapping = read('modules/maglev-engine/src/snapshotMapping.ts');

  // --- appearance -----------------------------------------------------------------------------
  console.log('Appearance: one schema, one fallback rule');
  check('SETTINGS_KEY is the key the React Native store writes',
    kotlinConst(appearance, 'SETTINGS_KEY') === (/private storageKey = '([^']+)'/.exec(tsSettingsStore) || [])[1]);
  check('backup uses the same key', read('utils/backup/format.ts').includes(`SETTINGS_STORE_KEY = '${kotlinConst(appearance, 'SETTINGS_KEY')}'`));
  check(`SETTINGS_SCHEMA_VERSION = ${settingsTypes.SETTINGS_SCHEMA_VERSION}`,
    new RegExp(`const val SETTINGS_SCHEMA_VERSION = ${settingsTypes.SETTINGS_SCHEMA_VERSION}\\b`).test(appearance));
  const saved = settingsTypes.DEFAULT_SETTINGS.appearance;
  check(`DEFAULT_MODE = ${theme.DEFAULT_MODE} (the saved default is ${saved.mode})`,
    kotlinConst(appearance, 'DEFAULT_MODE') === theme.DEFAULT_MODE && saved.mode === theme.DEFAULT_MODE);
  check(`DEFAULT_ACCENT = ${theme.DEFAULT_ACCENT} (the saved default is ${saved.accent})`,
    kotlinConst(appearance, 'DEFAULT_ACCENT') === theme.DEFAULT_ACCENT && saved.accent === theme.DEFAULT_ACCENT);
  check(`DEFAULT_FONT_STYLE = ${fonts.DEFAULT_FONT_STYLE} (the saved default is ${saved.fontStyle})`,
    kotlinConst(appearance, 'DEFAULT_FONT_STYLE') === fonts.DEFAULT_FONT_STYLE && saved.fontStyle === fonts.DEFAULT_FONT_STYLE);
  const modes = kotlinConst(appearance, 'APPEARANCE_MODES');
  check(`APPEARANCE_MODES has the ${Object.keys(theme.palettes).length} palettes`,
    modes.length === Object.keys(theme.palettes).length && Object.keys(theme.palettes).every((m) => modes.includes(m)));
  const modeType = /export type AppearanceMode = ([^;]+);/.exec(read('modules/maglev-engine/src/MaglevSettings.types.ts'))[1];
  const modeChoices = [...modeType.matchAll(/'(\w+)'/g)].map((m) => m[1]);
  const choices = kotlinConst(appearance, 'APPEARANCE_MODE_CHOICES');
  check(`APPEARANCE_MODE_CHOICES is the ${modeChoices.length} AppearanceMode values, in order`,
    choices.length === modeChoices.length && choices.every((m, i) => m === modeChoices[i]));
  const accents = kotlinConst(appearance, 'ACCENT_NAMES');
  check(`ACCENT_NAMES has the ${Object.keys(theme.accents).length} accents, in order`,
    accents.length === Object.keys(theme.accents).length && accents.every((a, i) => a === Object.keys(theme.accents)[i]));
  const styles = kotlinConst(appearance, 'FONT_STYLES');
  check(`FONT_STYLES has the ${fonts.FONT_STYLES.length} styles`,
    styles.length === fonts.FONT_STYLES.length && fonts.FONT_STYLES.every((s) => styles.includes(s)));

  const themeContext = source('context/ThemeContext.tsx');
  const rules = [
    ['a saved system mode follows the phone', /rawMode === 'system'/, /savedMode == "system" -> if \(systemLight\) "light" else DEFAULT_MODE/],
    ['light only when the phone is light', /system === 'light'/, /if \(systemLight\) "light"/],
    ['an unknown mode is the default', /rawMode in \{ oled: 1, dim: 1, light: 1 \}/, /savedMode in APPEARANCE_MODES -> savedMode/],
    ['an unknown accent is the default', /hasOwnProperty\.call\(accents, rawAccent\)/, /takeIf \{ it in ACCENT_NAMES \} \?: DEFAULT_ACCENT/],
    ['an unknown font style is resolved', /resolveFontStyle\(appearance\.fontStyle\)/, /takeIf \{ it in FONT_STYLES \} \?: DEFAULT_FONT_STYLE/],
  ];
  for (const [name, ts, kt] of rules) check(`appearance: ${name}`, ts.test(themeContext) && kt.test(appearance));
  check('appearance: vibration is off only when saved false',
    /merged\.appearance\.vibration !== false/.test(source('modules/maglev-engine/src/MaglevSettingsStore.ts')) && /appearance\["vibration"\] != false/.test(appearance));
  const pressable = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/Pressable.kt');
  const toggle = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/kit/Toggle.kt');
  const composeHost = read('modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/ComposeHost.kt');
  check('the Compose kit gates haptics on the Vibration setting',
    /LocalMaglevHapticsEnabled = staticCompositionLocalOf \{ true \}/.test(pressable) &&
    /if \(haptic != null && hapticsOn\)/.test(pressable) &&
    /if \(!silent && hapticsOn\)/.test(toggle));
  check('the Compose host provides the gate from the saved appearance',
    /LocalMaglevHapticsEnabled provides saved\.vibration/.test(composeHost) &&
    /\(appearance \?: unsaved\)\.collectAsState\(\)/.test(composeHost) &&
    /appearance: StateFlow<UiAppearance>\? = ComposeData\.settings\?\.appearance/.test(composeHost) &&
    /fun detach\(\)/.test(composeData) && /unregisterComponentCallbacks/.test(composeData) &&
    /ComposeData\.detach\(\)/.test(host));

  // The legacy pure-black branch of ThemeContext is dead: the store migrates first, and
  // mergeWithDefaults fills `mode`, so `!rawMode` is never true. Prove it by running
  // migrateSettings, and check the Kotlin side does not read the raw legacy field at all.
  const settingsModule = await import(pathToFileURL(path.join(ROOT, 'modules/maglev-engine/src/MaglevSettingsStore.ts')).href);
  const migratedLegacy = settingsModule.migrateSettings({ appearance: { theme: 'PURE_OLED' } });
  check('migrateSettings fills mode, so the legacy pure-black branch is dead',
    migratedLegacy.appearance.mode === settingsTypes.DEFAULT_SETTINGS.appearance.mode && /!rawMode && legacyTheme === 'PURE_OLED'/.test(themeContext));
  check('appearance reads no legacy theme', !/legacyTheme|PURE_OLED/.test(strip(appearance)));
  check('a write saves the mode choice, never the resolved mode',
    /appearanceMap\["mode"\] = appearance\.savedMode/.test(appearance) && !/appearanceMap\["mode"\] = appearance\.mode/.test(appearance));
  check('migrateSettings keeps a saved vibration off and turns a missing one on',
    settingsModule.migrateSettings({ appearance: { vibration: false } }).appearance.vibration === false &&
    settingsModule.migrateSettings({ appearance: {} }).appearance.vibration === true);


  // --- transfers ------------------------------------------------------------------------------
  console.log('Transfers: every engine field is mapped or documented');
  const telemetryTs = tsProps(tsInterface(engineTypes, 'TorrentTelemetry'));
  const torrentKt = kotlinParams(transfers, 'TorrentRow') || [];
  // snapshotToTelemetry() does not carry `sequential` either: no screen ever saw it on the RN side.
  // It is a documented miss on both sides, and it is added to both together when a screen needs it.
  const TORRENT_UNMAPPED = { sequential: 'snapshotToTelemetry drops it too' };
  const torrentMissing = telemetryTs.filter((f) => !torrentKt.includes(f) && !TORRENT_UNMAPPED[f]);
  const torrentExtra = torrentKt.filter((f) => !telemetryTs.includes(f));
  check(`TorrentRow: ${telemetryTs.length} TS fields, all mapped or documented${torrentMissing.length ? ' (missing: ' + torrentMissing.join(', ') + ')' : ''}`, torrentMissing.length === 0);
  check('TorrentRow: a documented miss is still real', Object.keys(TORRENT_UNMAPPED).every((f) => telemetryTs.includes(f) && !torrentKt.includes(f)));
  check(`TorrentRow: no field TS does not have${torrentExtra.length ? ' (' + torrentExtra.join(', ') + ')' : ''}`, torrentExtra.length === 0);
  check('TransferError is SnapshotError', (kotlinParams(transfers, 'TransferError') || []).join() === tsProps(tsInterface(engineTypes, 'SnapshotError')).join());
  check('StatsTag is StatsTag', (kotlinParams(transfers, 'StatsTag') || []).join() === tsProps(tsInterface(engineTypes, 'StatsTag')).join());
  check('ReadyFiles is ready/of', (kotlinParams(transfers, 'ReadyFiles') || []).join() === 'ready,of' && /readyFiles\?: \{ ready: number; of: number \}/.test(engineTypes));

  const downloadTs = tsProps(tsInterface(engineTypes, 'DownloadSnapshot'));
  const downloadKt = kotlinParams(transfers, 'DownloadRow') || [];
  // A Kotlin field named after a TS field it reads through a nested object, and the TS field
  // each of those comes from.
  const DOWNLOAD_RENAMES = {
    etaSeconds: 'eta',
    errorCode: 'error',
    errorMessage: 'error',
    errorHttpStatus: 'error',
  };
  const DOWNLOAD_TS_ALIASES = {
    eta: ['etaSeconds'],
    error: ['errorCode', 'errorMessage', 'errorHttpStatus'],
  };
  // What the transfers list does not read; another screen or layer owns it. A row only grows
  // when a ported screen needs the field.
  const DOWNLOAD_UNMAPPED = {
    origin: 'the batch queue owns it',
    sound: 'the add and download options screens own it',
    extractAudio: 'the download options screen owns it',
    remuxToMp4: 'no screen reads it yet',
    boostMobileBytes: 'the Stats recorder owns it',
    stats: 'the Stats recorder owns it',
    fileKey: 'the torrent and subtitle screens own it',
  };
  // `(x || []).every()` is true for a field with no alias, which would hide every miss: an alias
  // only counts when it exists and all of its Kotlin fields do.
  const mappedFromTs = (kt, aliases, field) =>
    kt.includes(field) || (aliases[field] !== undefined && aliases[field].every((k) => kt.includes(k)));
  // The body of `fun name(...)` up to the next blank line, for the field-by-field read check.
  const kotlinFunction = (src, name) => {
    const m = new RegExp(`fun\\s+${name}\\s*\\(`).exec(src);
    if (!m) return '';
    const end = src.indexOf('\n\n', m.index);
    return src.slice(m.index, end < 0 ? src.length : end);
  };
  // A field is fed from `source` when its assignment reads raw.<reader>("source") or raw["source"].
  const fedFrom = (body, field, source) =>
    new RegExp(`\\b${field} = [^\\n]*raw(?:\\.\\w+\\("${source}"\\)|\\["${source}"\\])`).test(body);

  // What the transfers and download screens actually read from a download: DownloadCard renders
  // one as `d` and compares two as `x`/`y`, downloadCopy and the download page use `d`. Comments
  // are stripped, so a mention in prose is not a read.
  const DOWNLOAD_SCREEN_FILES = [
    'components/transfers/DownloadCard.tsx',
    'components/transfers/DownloadStats.tsx',
    'utils/downloadCopy.ts',
    'app/(tabs)/index.tsx',
    'app/download/[id].tsx',
  ];
  const downloadScreenSrc = DOWNLOAD_SCREEN_FILES.map(source).join('\n');
  const downloadScreenReads = new Set(
    [...downloadScreenSrc.matchAll(/\b(?:d|x|y|download|snap)\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]),
  );
  const notAField = [...downloadScreenReads].filter((f) => !downloadTs.includes(f));
  check(`a transfers screen only reads DownloadSnapshot fields${notAField.length ? ' (' + notAField.join(', ') + ')' : ''}`, notAField.length === 0);

  const downloadMissing = downloadTs.filter((f) => !mappedFromTs(downloadKt, DOWNLOAD_TS_ALIASES, f) && !DOWNLOAD_UNMAPPED[f]);
  check(`DownloadRow: ${downloadTs.length} DownloadSnapshot fields, all mapped or documented${downloadMissing.length ? ' (missing: ' + downloadMissing.join(', ') + ')' : ''}`, downloadMissing.length === 0);
  const downloadReadButUnmapped = [...downloadScreenReads].filter((f) => downloadTs.includes(f) && !mappedFromTs(downloadKt, DOWNLOAD_TS_ALIASES, f));
  check(`DownloadRow: every field a transfers screen reads is mapped${downloadReadButUnmapped.length ? ' (' + downloadReadButUnmapped.join(', ') + ')' : ''}`, downloadReadButUnmapped.length === 0);
  const downloadUnreadUnmapped = downloadTs.filter((f) => !downloadScreenReads.has(f) && !mappedFromTs(downloadKt, DOWNLOAD_TS_ALIASES, f));
  check('DownloadRow: the documented misses are exactly the fields no screen reads',
    Object.keys(DOWNLOAD_UNMAPPED).every((f) => downloadTs.includes(f) && !downloadScreenReads.has(f) && !downloadKt.includes(f)) &&
    downloadUnreadUnmapped.every((f) => DOWNLOAD_UNMAPPED[f]));
  const downloadRenameOrphans = Object.values(DOWNLOAD_RENAMES).filter((src) => !downloadTs.includes(src));
  check(`DownloadRow: every rename reads a field TS still has${downloadRenameOrphans.length ? ' (' + downloadRenameOrphans.join(', ') + ')' : ''}`, downloadRenameOrphans.length === 0);
  const downloadExtra = downloadKt.filter((f) => !downloadTs.includes(f) && !DOWNLOAD_RENAMES[f]);
  check(`DownloadRow: no field TS does not have${downloadExtra.length ? ' (' + downloadExtra.join(', ') + ')' : ''}`, downloadExtra.length === 0);
  check('DownloadRow maps eta to etaSeconds and keeps -1', /etaSeconds = raw\.long\("eta"\)/.test(transfers));
  check('DownloadStream is kind/segmentsDone/segmentsTotal',
    (kotlinParams(transfers, 'DownloadStream') || []).join() === tsProps(tsInterface(engineTypes, 'DownloadStream')).join());
  // The mapping itself, not the declaration: each field's assignment must read its own key, so
  // swapping two same-typed reads (downBps for upBps) fails.
  const downloadBody = kotlinFunction(transfers, 'downloadRow');
  const downloadMisread = downloadKt.filter((f) => !fedFrom(downloadBody, f, DOWNLOAD_RENAMES[f] || f));
  check(`DownloadRow: every field reads its own payload key${downloadMisread.length ? ' (' + downloadMisread.join(', ') + ')' : ''}`, downloadMisread.length === 0);

  const debridTs = tsProps(tsInterface(engineTypes, 'DebridJob'));
  const debridKt = kotlinParams(transfers, 'DebridRow') || [];
  const DEBRID_RENAMES = { errorCode: 'error', errorMessage: 'error' };
  const DEBRID_TS_ALIASES = { error: ['errorCode', 'errorMessage'] };
  const DEBRID_UNMAPPED = { files: 'the detail screen owns them' };
  const debridMissing = debridTs.filter((f) => !mappedFromTs(debridKt, DEBRID_TS_ALIASES, f) && !DEBRID_UNMAPPED[f]);
  check(`DebridRow: ${debridTs.length} DebridJob fields, all mapped or documented${debridMissing.length ? ' (missing: ' + debridMissing.join(', ') + ')' : ''}`, debridMissing.length === 0);
  check('DebridRow: a documented miss is still real', Object.keys(DEBRID_UNMAPPED).every((f) => debridTs.includes(f) && !debridKt.includes(f)));
  const debridRenameOrphans = Object.values(DEBRID_RENAMES).filter((src) => !debridTs.includes(src));
  check(`DebridRow: every rename reads a field TS still has${debridRenameOrphans.length ? ' (' + debridRenameOrphans.join(', ') + ')' : ''}`, debridRenameOrphans.length === 0);
  const debridExtra = debridKt.filter((f) => !debridTs.includes(f) && !DEBRID_RENAMES[f]);
  check(`DebridRow: no field TS does not have${debridExtra.length ? ' (' + debridExtra.join(', ') + ')' : ''}`, debridExtra.length === 0);
  const debridBody = kotlinFunction(transfers, 'debridRow');
  const debridMisread = debridKt.filter((f) => !fedFrom(debridBody, f, DEBRID_RENAMES[f] || f));
  check(`DebridRow: every field reads its own payload key${debridMisread.length ? ' (' + debridMisread.join(', ') + ')' : ''}`, debridMisread.length === 0);
  check('DebridRow keeps addedByMaglev unknown when the engine is older', /val addedByMaglev: Boolean\?/.test(transfers) && /booleanOrNull\("addedByMaglev"\)/.test(transfers));

  console.log('Transfers: the same defaults, the same totals');
  check('progress is min(100, done/total*100), 0 without a total',
    /totalBytes > 0 \? Math\.min\(100, \(s\.progressBytes \/ s\.totalBytes\) \* 100\) : 0/.test(snapshotMapping) &&
    /if \(total > 0\) minOf\(100\.0, downloaded\.toDouble\(\) \/ total \* 100\.0\) else 0\.0/.test(transfers));
  check('a negative time left reads 0', /s\.etaSecs < 0 \? 0 : s\.etaSecs/.test(snapshotMapping) && /if \(eta < 0\) 0 else eta/.test(transfers));
  check('peersMobile is 0 when absent', /peersMobile: s\.peersMobile \?\? 0/.test(snapshotMapping) && /val peersMobile: Int/.test(transfers) && /int\("peersMobile"\)/.test(transfers));
  check('peersTotal stays null when nothing measured it', /peersTotal: s\.peersSeen/.test(snapshotMapping) && /peersTotal = raw\.intOrNull\("peersSeen"\)/.test(transfers));
  check('notStarted is true only when true', /notStarted: s\.notStarted === true/.test(snapshotMapping) && /flag\("notStarted"\)/.test(transfers) && /this\[key\] == true/.test(transfers));
  check('move progress only while MOVING', /s\.state === 'MOVING' \? \(s\.moveProgress \?\? 0\) : null/.test(snapshotMapping) && /if \(state == "MOVING"\) raw\.doubleOrNull\("moveProgress"\) \?: 0\.0 else null/.test(transfers));
  check('held bytes fall back to the downloaded bytes', /s\.heldBytes \?\? s\.progressBytes/.test(snapshotMapping) && /longOrNull\("heldBytes"\) \?: downloaded/.test(transfers));
  const mapping = strip(snapshotMapping);
  check('totals are the sum of the rows, active counts by state',
    /down \+= s\.downBps/.test(mapping) && /up \+= s\.upBps/.test(mapping) && /state === 'DOWNLOADING'/.test(mapping) && /state === 'SEEDING'/.test(mapping) &&
    /sumOf \{ it\.downloadSpeedBytes \}/.test(transfers) && /sumOf \{ it\.uploadSpeedBytes \}/.test(transfers) && /count \{ it\.state == "DOWNLOADING" \}/.test(transfers) && /count \{ it\.state == "SEEDING" \}/.test(transfers));
  check('the event body is already camelCase', /Json\.camelize\(withFileMissing\(res\)\)/.test(read('modules/maglev-engine/android/src/main/java/com/maglev/engine/EngineHost.kt')));

  // --- engine status --------------------------------------------------------------------------
  console.log('Engine status: the same three kinds');
  const kinds = [...new Set([...engineTypes.matchAll(/kind: '(starting|ready|unavailable)'/g)].map((m) => m[1]))];
  check(`TS has starting, ready, unavailable (${kinds.join(', ')})`, ['starting', 'ready', 'unavailable'].every((k) => kinds.includes(k)));
  for (const kind of ['Starting', 'Ready', 'Unavailable']) check(`Kotlin has EngineStatus.${kind}`, new RegExp(`data class ${kind}\\(`).test(engineStatus));
  check('a successful start is ready', /result\["ok"\] == true -> EngineStatus\.Ready\(\)/.test(engineStatus));
  check('a failure keeps its code and message', /result\["message"\] as\? String/.test(engineStatus) && /code = result\["code"\] as\? String/.test(engineStatus));
  check('simulated is documented as absent (no simulator in the host)', /simulated/.test(engineStatus) && !/simulated: Boolean/.test(engineStatus));

  // --- the one payload ------------------------------------------------------------------------
  console.log('One source: a read of the saved payload, not a second store');
  check('settings are read through the same kv store', /KvStore\.get\(app, SETTINGS_KEY\)/.test(settingsStore) && /KvStore\.set\(app, SETTINGS_KEY, value\)/.test(settingsStore));
  check('the schema is never reinvented on a write', !/SETTINGS_SCHEMA_VERSION\b/.test(settingsStore) && /out\.putAll\(parsed\)/.test(appearance));
  check('a legacy body keeps its shape', /out\.putAll\(body\)/.test(appearance));
  check('an unreadable payload is every default, not a crash', /parsed\["ok"\] == false\) return emptyMap\(\)/.test(appearance));

  // --- holders --------------------------------------------------------------------------------
  console.log('Holders: StateFlow, host-owned, no Compose type');
  for (const [file, name] of [['TransfersStore', transfers], ['SettingsStore', settingsStore], ['EngineStatusStore', engineStatus]]) {
    check(`${file}: a MutableStateFlow behind a read-only StateFlow`, /MutableStateFlow/.test(name) && /StateFlow/.test(name) && /asStateFlow\(\)/.test(name));
  }
  const dataSources = [transfers, appearance, settingsStore, engineStatus, composeData];
  check('no data file imports Compose', !dataSources.some((s) => /import androidx\.compose/.test(s)));
  check('no hex or rgba outside the theme', !dataSources.some((s) => /#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(s))));
  for (const [name, src] of [['TransfersState.kt', transfers], ['SettingsState.kt', appearance], ['SettingsStore.kt', settingsStore], ['EngineStatus.kt', engineStatus], ['ComposeData.kt', composeData]]) {
    check(`${name}: balanced brackets`, balanced(src));
  }

  // --- wiring ---------------------------------------------------------------------------------
  console.log('Wiring: the same events JavaScript gets');
  check('the module fans the engine events out to ComposeData', /reactApplicationContext\.emitJsEvent\(name, body\)[\s\S]{0,200}ComposeData\.onEngineEvent\(name, body\)/.test(host));
  check('the event is the one the bridge listens to', /"onTelemetry" -> transfers\.onTelemetry\(body\)/.test(composeData) && /sub\('onTelemetry'/.test(bridge));
  check('settings attach at start and reload on foreground', /context\?\.let \{ ComposeData\.attach\(it\) \}/.test(host) && /ComposeData\.onForeground\(\)/.test(host));
  check('init and restart report the engine status', (host.match(/ComposeData\.onInitResult\(it\)/g) || []).length === 2);

  // --- tests ----------------------------------------------------------------------------------
  console.log('The pure contract is a JUnit test');
  for (const file of ['TransfersStateTest.kt', 'SettingsStateTest.kt', 'EngineStatusTest.kt']) {
    check(`${file} exists`, fs.existsSync(path.join(ROOT, DATA_TEST, file)));
  }
  const transferTest = read(`${DATA_TEST}/TransfersStateTest.kt`);
  for (const name of ['totals count torrents like aggregateSnapshots', 'progress is a percentage', 'an unknown time left is 0', 'peers seen stays null', 'flags are true only when true', 'move progress exists only while moving', 'held bytes fall back', 'a waiting download keeps the fields', 'a file already in the folder', 'an audio conversion', 'the store publishes']) {
    check(`the transfers test covers ${name}`, transferTest.includes(name));
  }
  const settingsTest = read(`${DATA_TEST}/SettingsStateTest.kt`);
  for (const name of ['an empty body reads every default', 'system follows the phone', 'the store re-resolves system', 'the configuration night bit', 'an unknown accent or font falls back', 'vibration is on unless saved off', 'the legacy pure black rule is not read', 'a write keeps every other field', 'a write overlays only the fields that changed', 'a system choice round-trips', 'a write keeps a change another store made', 'the store reloads and writes', 'an unreadable kv']) {
    check(`the settings test covers ${name}`, settingsTest.includes(name));
  }
  check('the data check runs in npm test', /node scripts\/test-compose-data\.js/.test(read('package.json')));

  console.log(failed === 0 ? '\ncompose data: all checks passed' : `\ncompose data: ${failed} check(s) failed`);
  process.exit(failed === 0 ? 0 : 1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
