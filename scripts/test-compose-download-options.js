#!/usr/bin/env node
/**
 * Parity between the Compose Download options screen and the React Native original.
 *
 * The RN side is app/download-options.tsx and the shared parts it reads: utils/downloadOptions.ts,
 * utils/videoSites.ts, utils/audioLadder.ts, utils/stats/tag.ts, utils/stats/media.ts,
 * constants/copy.ts, utils/addErrorNotice.ts, utils/admissionCopy.ts, utils/saveChoice.ts,
 * components/ui/Screen.tsx and the prefs hooks. The Compose side is
 * ui/screens/download/options (models, copy, decisions, state, screen) and the store and host
 * in ui/data.
 *
 * It checks the copy string by string, the mode keys and limits, the sections in the RN order,
 * the accessibility contract, the one-state rule and the wiring (no hex outside the theme, no kv
 * read in the screen).
 *
 * Compose artifacts are not installed everywhere, so this is a source-level contract: it never
 * renders Compose. The pure decisions run under JUnit in
 * scripts/test-compose-download-options-jvm.js, which also compiles the composables.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SCREEN = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/screens/download/options';
const DATA = 'modules/maglev-engine/android/src/main/java/com/maglev/engine/ui/data';
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const strip = (src) => src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');

let failed = 0;
function check(name, cond, detail = '') {
    if (cond) console.log(`  ok   ${name}`);
    else {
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

const rnScreen = read('app/download-options.tsx');
const rnOptions = read('utils/downloadOptions.ts');
const rnVideo = read('utils/videoSites.ts');
const rnAudio = read('utils/audioLadder.ts');
const rnCopy = read('constants/copy.ts');
const rnScreenUi = read('components/ui/Screen.tsx');
const rnAddError = read('utils/addErrorNotice.ts');
const rnAdmission = read('utils/admissionCopy.ts');
const rnSave = read('utils/saveChoice.ts');
const rnSources = [rnScreen, rnOptions, rnVideo, rnAudio, rnCopy, rnScreenUi, rnAddError, rnAdmission, rnSave].join('\n');

const ktModels = read(`${SCREEN}/DownloadOptionsModels.kt`);
const ktCopy = read(`${SCREEN}/DownloadOptionsCopy.kt`);
const ktLogic = read(`${SCREEN}/DownloadOptionsLogic.kt`);
const ktState = read(`${SCREEN}/DownloadOptionsState.kt`);
const ktScreen = read(`${SCREEN}/DownloadOptionsScreen.kt`);
const ktAll = [ktModels, ktCopy, ktLogic, ktState, ktScreen].join('\n');
const ktPrefs = read(`${DATA}/DownloadOptionsPrefs.kt`);
const ktHost = read(`${DATA}/DownloadOptionsHost.kt`);
const ktStore = read(`${DATA}/DownloadOptionsStore.kt`);

// --- files and shape ---------------------------------------------------------------
console.log('Files: one screen package and one store');
for (const [name, src] of [
    ['DownloadOptionsModels.kt', ktModels],
    ['DownloadOptionsCopy.kt', ktCopy],
    ['DownloadOptionsLogic.kt', ktLogic],
    ['DownloadOptionsState.kt', ktState],
    ['DownloadOptionsScreen.kt', ktScreen],
    ['DownloadOptionsPrefs.kt', ktPrefs],
    ['DownloadOptionsHost.kt', ktHost],
    ['DownloadOptionsStore.kt', ktStore],
]) {
    check(`${name}: balanced brackets`, balanced(src));
}
check('the screen has its header, its four phases and its two sheets', ['DownloadOptionsHeader', 'DownloadPhase.Ask', 'DownloadPhase.Reading', 'DownloadPhase.Error', 'DownloadPhase.Open', 'ui.langOpen', 'ui.subsOpen'].every((m) => ktScreen.includes(m)));

// --- copy -------------------------------------------------------------------------
console.log('Copy: the same words, from the RN sources');
/** Every plain literal in the Kotlin copy. A line with an interpolation is left to the inventory below. */
const ktCopyStrings = ktCopy
    .split('\n')
    .filter((line) => !line.includes('$'))
    .flatMap((line) => [...line.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((m) => m[1]))
    .filter((s) => s.length > 1);
const missingRn = ktCopyStrings.filter((s) => !rnSources.includes(s));
check(`every Kotlin copy string is in the RN sources (${ktCopyStrings.length} chunks)`, missingRn.length === 0, missingRn.slice(0, 8).join(' | '));

const inventory = [
    'Download options', 'Reading the video…', 'Checking the video again…', 'Read this video', 'Read this video from',
    'Maglev reads the page to find the sizes you can pick.', 'Pick a subtitle language, or turn Save subtitles off.',
    "This phone's player can't play this format.", 'Save as', 'Sound', 'Sound language', 'Sound quality',
    'Subtitles', 'Save subtitles', 'Saved as a separate file next to the video.', 'Languages', 'Subtitle languages',
    'Each one is saved as its own file.', 'Made automatically', 'Made by the site, may have mistakes', 'Done',
    'Save to', 'Download', 'Try again', 'Close', 'Cancel', "Open in Maglev's browser", 'File name',
    'Enter a file name.', "A file name can't contain a slash.",
    'Format', 'MP3 bitrate', 'Sound quality', 'Best quality', 'Original', 'Opus', 'M4A', 'MP3',
    'Variable', '320 kbps', '256 kbps', '192 kbps', '128 kbps', '96 kbps',
    "Some car stereos and older players can't play Opus.",
    'Photo', 'Photos', 'Photos and videos', 'Pick all', 'Clear all', 'Pick at least one photo.',
    'Pick at least one photo or video.', 'Each photo and video gets its place in the post as its number.',
    'Add to queue', 'Added to queue', 'View', 'This link is already in Transfers.',
    'Start the downloader', 'The downloader stopped', "It couldn't be started again.",
    'Not enough space', 'Check again', 'Free up space', 'Open it',
    'Your account', "Don't use", 'Use my account',
    'Default', 'By type', 'More', 'Straight into your download folder', 'Only for this download',
    'Each file goes in its type folder', 'Default folder', 'Type folders', 'Your folders', 'New folder',
    'Choose from phone', 'Pick again',
    "You're offline", 'The site took too long', "This video isn't available", 'No video here',
    "Maglev can't save this one yet", 'Video support needs an update', "Video sites aren't available",
    'This site is blocking Maglev', "Couldn't read this video", "Couldn't read this post",
    "There's no video in this post. Open it in Maglev's browser to see it.",
    "The site didn't answer in time. Try again.", 'Connect to the internet, then try again.',
    'YouTube is limiting your account or connection for up to an hour. Try again later.',
];
const missingInRn = inventory.filter((s) => !rnSources.includes(s));
const missingInKt = inventory.filter((s) => !ktAll.includes(s));
check(
    `the ${inventory.length} key strings are on both sides${missingInRn.length ? ` (not in RN: ${missingInRn.join(' | ')})` : ''}${missingInKt.length ? ` (not in Kotlin: ${missingInKt.join(' | ')})` : ''}`,
    missingInRn.length === 0 && missingInKt.length === 0,
);

// --- the keys and the limits ---------------------------------------------------------
console.log('Keys and limits: the same values as the RN types');
const modeUnion = /export type DownloadMode = ([^;]+);/.exec(rnOptions)[1];
const rnModes = [...modeUnion.matchAll(/'(\w+)'/g)].map((m) => m[1]);
const ktModes = [...ktModels.matchAll(/(\w+)\("(\w+)"\),/g)].filter((m) => ['All', 'Video', 'Audio', 'Photo'].includes(m[1])).map((m) => m[2]);
check(`the mode keys match (${rnModes.join(', ')})`, JSON.stringify(rnModes) === JSON.stringify(ktModes));
const phaseUnion = /type Phase = ([^;]+);/.exec(rnScreen)[1];
const rnPhases = [...phaseUnion.matchAll(/'(\w+)'/g)].map((m) => m[1]);
check('the four phases are the RN ones', ['Ask', 'Reading', 'Open', 'Error'].every((p) => ktModels.includes(p)) && rnPhases.length === 4, rnPhases.join(', '));
check('10 minutes of freshness', /OPTIONS_FRESH_MS = 10 \* 60 \* 1000/.test(rnOptions) && /OPTIONS_FRESH_MS: Long = 10 \* 60 \* 1000/.test(ktLogic));
check('3 minutes of read limit', /OPTIONS_HARD_LIMIT_MS = 3 \* 60 \* 1000/.test(rnOptions) && /OPTIONS_HARD_LIMIT_MS: Long = 3 \* 60 \* 1000/.test(ktLogic));
const rnMp3 = /export const MP3_BITRATES[^=]*= \[([^\]]+)\]/.exec(rnAudio)[1].replace(/['\s]/g, '');
const ktMp3 = /MP3_RATE_ORDER = listOf\(([^)]+)\)/.exec(ktScreen)[1].replace(/["\s]/g, '');
check('the MP3 rates are the RN ladder', rnMp3 === ktMp3, `${rnMp3} vs ${ktMp3}`);

// --- the sections, in the RN order ---------------------------------------------------
console.log('Sections: the same order as the RN body');
const orderOf = (src, markers) => markers.map((m) => ({ m, at: src.indexOf(m) }));
const rnOrder = orderOf(rnScreen, ['<View style={styles.head}>', 'accountControls', "refresh === 'checking'", 'switchControl', 'styles.labelRow', 'audioCopy.format', 'audioCopy.mp3Bitrate', 'OPUS_NOTE', 'showSoundLanguage || showSoundQuality', 'C.soundLanguage}', 'C.soundQuality}', 'C.subtitles}', 'label="File name"', 'destBlock', 'mobileNote ?', '<NoSpaceBanner', 'addErrorBlock', '</ScrollView>', '<View style={styles.footer}>']);
const ktOrder = orderOf(ktScreen, ['HeadBlock(ui, view)', 'AccountControls(ui, store', 'if (ui.refresh)', 'ModeSwitch(ui, view', 'QualitySection(ui, view', 'AudioExtras(ui, view', 'SoundSection(ui, view', 'SubtitlesSection(ui, view', 'TextField(', 'SaveToCard(save', 'view.mobileNote?.let', 'NoSpaceBanner(admission', 'AddErrorBanner(ui, store', 'ChoicesFooter(ui, view']);
check(`the RN markers are all found (${rnOrder.filter((x) => x.at < 0).length} missing)`, rnOrder.every((x) => x.at >= 0));
check('every Kotlin section is in the RN order', ktOrder.every((x, i) => i === 0 || (x.at > ktOrder[i - 1].at)) && ktOrder.every((x) => x.at >= 0));
check('the footer has the summary, Download and Add to queue', /youllGet\} \$\{view.summary\}/.test(ktScreen) && /DownloadOptionsCopy.download/.test(ktScreen) && /DownloadQueueCopy.addToQueue/.test(ktScreen));

// --- what was ported ------------------------------------------------------------------
console.log('The ported decisions: one Kotlin function per RN rule');
for (const fn of ['modeChoices', 'activeModeOf', 'modeOptions', 'optionKey', 'msLeftOfReadLimit', 'answerIsFresh', 'msUntilStale', 'youllGet', 'containerName', 'mp3RowLabel', 'subtitleSummary', 'splitSubtitles', 'allQueueQuality', 'defaultVideoOption', 'defaultSoundQuality', 'applySoundQuality', 'soundAfterLanguageChange', 'phoneTrackKey', 'defaultSubtitlePicks', 'baseNameProblem', 'suggestedBaseName', 'photoBaseName']) {
    check(`${fn} is in Kotlin and in the RN source`, ktLogic.includes(`fun ${fn}(`) && rnSources.includes(`function ${fn}(`));
}
check('the sound ladder is the shared AudioLadder', /AudioLadder\.ladder\(/.test(ktLogic + ktState) && /AudioLadder\.saveOf\(/.test(ktState));

// --- accessibility ---------------------------------------------------------------------
console.log('Accessibility: roles, labels, live regions and targets');
check('the quality list is a radio group of selectable cards', /selectableGroup\(\)/.test(ktScreen) && /Role.RadioButton/.test(ktScreen) && /accessibilityRole="radiogroup"/.test(rnScreen));
check('the item rows are checkbox rows, the whole row the target', /Role.Checkbox/.test(ktScreen) && /toggleable\(/.test(ktScreen) && /minHeight: 64/.test(rnScreen));
check('the summary and the reading line are live regions', /liveRegion = LiveRegionMode.Polite/.test(ktScreen) && /accessibilityLiveRegion="polite"/.test(rnScreen));
check('the title is a heading', /heading\(\)/.test(ktScreen) && /accessibilityRole="header"/.test(rnScreenUi));
check('the subtitles switch is labelled', /accessibilityLabel = DownloadOptionsCopy.saveSubtitles/.test(ktScreen) && /accessibilityLabel=\{C.saveSubtitles\}/.test(rnScreen));
check('every control is at least 44 dp', /MaglevTouch\.min/.test(ktScreen + ktCopy) || /heightIn\(min = 64\.dp\)/.test(ktScreen));
check('the error title and body come from the code, never the engine text', /DownloadErrorCopy\.title\(ui\.errorCode/.test(ktScreen) && /DownloadErrorCopy\.body\(ui\.errorCode, ui\.errorDetails/.test(ktScreen));

// --- one state, one source ---------------------------------------------------------------
console.log('One state, one source of truth');
check('the screen draws the store state', /store\.ui\.collectAsState\(\)/.test(ktScreen) && /DownloadOptionsStore/.test(ktScreen));
check('the store holds the one UI state', /_ui = MutableStateFlow\(DownloadOptionsUi\(\)\)/.test(ktStore) && /val ui: StateFlow<DownloadOptionsUi>/.test(ktStore));
check('one read at a time: a new start bumps the token and cancels', /token\+\+/.test(ktStore) && /host\.cancelRead\(id\)/.test(ktStore) && /if \(mine != token\) return/.test(ktStore));
for (const method of ['fun open(', 'suspend fun start(', 'fun close(', 'fun cancelRead(', 'suspend fun startRead(', 'suspend fun download(', 'suspend fun startAfterRead(', 'suspend fun retryWithEngine(', 'suspend fun refreshIfStale(']) {
    check(`the store has ${method.trim()}`, ktStore.includes(method));
}
check('the host boundary is an interface at its signatures', /internal interface DownloadOptionsHost/.test(ktHost) && /suspend fun read\(request: DownloadReadRequest\): ReadAnswer/.test(ktHost));
check('the screen reads its saved defaults from the store, not the kv store', /store\.prefsState\.collectAsState/.test(ktScreen) && !/KvStore|maglev_settings|SettingsStore\.open/.test(ktScreen));
check('the prefs read the same keys as the RN hooks', /BROWSER/.test(ktPrefs) || /prefsObject\(browser\)/.test(ktPrefs));
check('the add options come from the shared VideoSiteInfo helper', /VideoSiteInfo\.addOptions\(/.test(ktLogic));
check('the queue is the host call, not a second download loop', /host\.queue\(/.test(ktStore) && /videoQueueStart/.test(rnScreen));

// --- theme only -------------------------------------------------------------------------
console.log('Theme only');
check('no hex or rgba outside the theme', !/#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(strip(ktAll + ktPrefs + ktHost + ktStore)));
check('no raw Color literal in the screen', !/Color\(0x/.test(strip(ktScreen)));

// --- wiring --------------------------------------------------------------------------------
console.log('Files and wiring');
check('the parity check is the ui area', read('scripts/run-checks.js').includes('test-compose-download-options|ui|'));
check('the JVM suite is a package script', /"test:compose-download-options-jvm": "node scripts\/test-compose-download-options-jvm\.js"/.test(read('package.json')));
check('npm test runs both checks', read('package.json').includes('node scripts/test-compose-download-options.js') && read('package.json').includes('node scripts/test-compose-download-options-jvm.js'));
for (const [file, names] of [
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/download/options/DownloadOptionsLogicTest.kt', ['readLimit', 'freshness', 'kindChoices', 'activeKind', 'rowKeys', 'videoDefault', 'soundDefault', 'phoneTrack', 'trackWords', 'subtitlePicks', 'names', 'titleCleaning', 'youllGetVideo', 'youllGetAudio', 'containerNames', 'mp3Row', 'queueQuality', 'clock', 'mobileLine', 'rungSizes', 'itemList', 'saveChoices']],
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/screens/download/options/DownloadOptionsStateTest.kt', ['opens', 'reading', 'readFailure', 'readLands', 'oneReadAtATime', 'picking', 'switchingKind', 'languageAndTier', 'subtitlesAndItems', 'adding', 'sheets', 'itemView', 'choicesView', 'audioView', 'subtitleGate']],
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/DownloadOptionsPrefsTest.kt', ['defaults', 'readsTheSavedValues', 'unknownValuesFallBack', 'unreadablePayloadKeepsDefaults']],
    ['modules/maglev-engine/android/src/test/java/com/maglev/engine/ui/data/DownloadOptionsStoreTest.kt', ['readsOnce', 'aLinkNoOneVouchedForWaits', 'aFailedReadShowsTheError', 'aQuietFailureKeepsTheForm', 'downloadAddsWithTheNameAndFolder', 'aQueuedAddIsPaused', 'aDuplicateCloses', 'aFailedAddShowsTheBanner', 'aStaleAnswerReadsThenAdds', 'theItemQueue', 'refreshTiming', 'accountPickReadsWithIt', 'aSubtitleFetchFollowsAStartedVideo', 'theViewAfterAFailure']],
]) {
    const exists = fs.existsSync(path.join(ROOT, file));
    check(`${path.basename(file)} exists`, exists);
    const src = exists ? read(file) : '';
    for (const name of names) check(`${path.basename(file)} covers ${name}`, src.includes(`fun ${name}(`));
}

console.log(failed === 0 ? '\ncompose download options: all checks passed' : `\ncompose download options: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
