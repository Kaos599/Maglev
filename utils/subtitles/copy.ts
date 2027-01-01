/**
 * Plain-English subtitle copy, in one place. Each error has one sentence and
 * one action. Pure.
 */
import { languageName } from './languages.ts';
import { defineCopy, inLanguageOf } from '../i18n/defineCopy.ts';
import { msg, plural } from '../i18n/messages.ts';
import { joinList } from '../../constants/joinedListCopy.ts';
import type { SubtitleErrorCode } from './payload.ts';

export interface ErrorCopy {
  message: string;
  action: string;
}

const subtitleCopy = defineCopy('subtitles', {
  settingsTitle: 'Subtitles',
  settingsSwitch: 'Show Find subtitles on videos',
  hearingOptions: { both: 'Show both', prefer: 'Prefer', avoid: 'Avoid' },
  privacyLine: "Looking up subtitles sends the video's file name and a short code that identifies the exact file to the source you use. The source can see what you're watching. Nothing is sent until you tap Find subtitles.",
  turnedOffByMaglev: 'Turned off by Maglev',
  findSubtitles: 'Find subtitles…',
  fileNotStarted: 'When this file starts',
  sheetTitle: 'Subtitles',
  noticeTitle: 'Subtitles',
  download: msg<{ language: string }>('Download {{language}} subtitle'),
  downloadWait: 'Download',
  downloadPick: 'Pick a subtitle',
  searchingFor: 'Searching for',
  changeName: 'Change the name to search for',
  searchFor: 'Search for',
  useFileName: 'Use the file name instead',
  typeTitle: 'Type a title',
  search: 'Search',
  cancel: 'Cancel',
  clearName: 'Clear the name',
  matchedByName: 'Matched by name. Exact matching works once the file finishes.',
  matchedByTyped: 'Matched by the name you typed.',
  fits: 'Fits this file',
  probablyFits: 'Probably fits',
  notThisRelease: 'None of these are for this exact release.',
  timingMayBeOff: 'Timing may be off.',
  otherLanguage: 'Other…',
  hearingImpaired: 'Hearing impaired',
  nameTaken: 'A subtitle with this name already exists.',
  replace: 'Replace',
  keepBoth: 'Keep both',
  keepBothNote: 'Players may not load the second one automatically.',
  copiesFull: 'There are already 9 copies. Replace one or cancel.',
  noOtherRows: 'No other subtitles to try for this language.',
  safUnavailable: 'Not available yet for folders picked with the file picker',
  continue: 'Continue',
  notNow: 'Not now',
  searchingSources: plural({
    one: 'Searching… {{asked}} of {{count}} source',
    other: 'Searching… {{asked}} of {{count}} sources',
  }),
  subtitleCount: plural({ one: '{{count}} subtitle', other: '{{count}} subtitles' }),
  noAnswerTail: msg<{ n: number }>(' · {{n}} didn\'t answer'),
  searchEndLine: plural({
    one: '{{count}} source · {{found}} found{{tail}}',
    other: '{{count}} sources · {{found}} found{{tail}}',
  }),
  noSubtitlesNamed: msg<{ language: string }>('No {{language}} subtitles found'),
  noResults: plural({
    one: 'for "{{name}}" · {{count}} source{{tail}}',
    other: 'for "{{name}}" · {{count}} sources{{tail}}',
  }),
  moreSources: plural({ one: 'Turn on {{count}} more source', other: 'Turn on {{count}} more sources' }),
  alreadyHas: msg<{ language: string }>('This video already has {{language}} subtitles.'),
  privacyNotice: msg<{ names: string }>('Finding subtitles sends this video\'s file name and a short code that identifies the exact file to the sources you have on ({{names}}). They can see what you\'re watching.'),
  foundOnly: msg<{ language: string }>('Found in {{language}} only'),
  getFor: msg<{ k: number }>('Get subtitles for {{k}}'),
  nonVideoOne: msg<{ name: string }>('{{name}} is music, so it gets no subtitles.'),
  nonVideoMany: plural({ one: '{{count}} other add is not a video, so it gets no subtitles.', other: '{{count}} other adds are not videos, so they get no subtitles.' }),
  rowSaved: msg<{ language: string }>('{{language}} · saved'),
  alreadyHasLanguage: msg<{ language: string }>('Already has {{language}} subtitles'),
  rowPack: msg<{ saved: number; total: number }>('{{saved}} of {{total}} saved'),
  rowPackNeedYou: plural({ one: '{{base}} · {{count}} needs you', other: '{{base}} · {{count}} need you' }),
  rowLabel: msg<{ line: string; button: string }>('Subtitles, {{line}}, button {{button}}'),
  rowLabelNoButton: msg<{ line: string }>('Subtitles, {{line}}'),
  sourcesOff: plural({ one: '{{count}} source off', other: '{{count}} sources off' }),
  offSources: plural({
    one: '{{count}} more subtitle source is off',
    other: '{{count}} more subtitle sources are off',
  }),
  offSourcesWithName: plural({
    one: '{{count}} more subtitle source is off ({{anime}})',
    other: '{{count}} more subtitle sources are off, including {{anime}}',
  }),
  rowNoneWithOffSources: plural({
    one: 'No match yet · {{count}} source off',
    other: 'No match yet · {{count}} sources off',
  }),
  savedLanguage: msg<{ language: string }>('Saved · {{language}}'),
  useBestMatch: msg<{ k: number }>('Use the best match for {{k}}'),
  bulkProgress: msg<{ i: number; k: number }>('Saving {{i}} of {{k}}…'),
  bulkResult: msg<{ saved: number }>('Saved {{saved}}.'),
  bulkStillNeeds: plural({ one: '{{head}} {{count}} still needs you.', other: '{{head}} {{count}} still need you.' }),
  errorOffline: 'You\'re offline.',
  retry: 'Retry',
  tryAgain: 'Try again',
  sourceNotResponding: msg<{ source: string }>("{{source}} isn't responding."),
  sourceNotRespondingUnnamed: "This source isn't responding.",
  sourceLimit: msg<{ source: string }>("{{source}} says you've reached today's limit."),
  sourceLimitUnnamed: "This source says you've reached today's limit.",
  unreadableText: "Maglev can't read this subtitle's text.",
  ambiguousPack: "This file has subtitles for several episodes and Maglev can't tell which one is yours.",
  unsupportedFile: "This subtitle's file type isn't supported.",
  noSubtitlesFoundPeriod: msg<{ language: string }>('No {{language}} subtitles found.'),
  noSubtitles: 'No subtitles found.',
  otherLanguageAction: 'Other language',
  videoGone: 'The video isn\'t there any more.',
  close: 'Close',
  cannotWrite: 'Maglev can\'t write to this folder.',
  openFolder: 'Open folder',
  notEnoughSpace: 'Not enough space.',
  didNotSave: 'The subtitle didn\'t save correctly.',
  pickAnother: 'Pick another',
  wrongApp: 'That file belongs to another app. Save a second copy instead?',
  useAnotherSource: 'Use another source',
  autoSubtitle: 'In your languages, while Maglev is open',
  autoTitle: 'Get subtitles for new videos?',
  autoBody: 'While Maglev is open, it sends the names of new videos you add to your subtitle sources, and saves a subtitle when one fits. Close matches wait for you.',
  autoTurnOn: 'Turn on',
  gettingSubtitles: 'Getting subtitles',
  subtitlesSaved: 'Subtitles saved',
  subtitlesPick: 'Subtitles: pick one',
  noSubtitlesFoundLabel: 'No subtitles found',
  usesLanguages: 'Uses your subtitle languages',
  change: 'Change',
  skip: 'Skip',
  phaseQueued: 'Waiting for the file',
  phaseSearching: 'Getting…',
  phaseSaved: 'Saved',
  phasePick: 'Close match · pick',
  phaseNone: 'None found · edit name',
  phaseAlready: 'Already has subtitles',
  phaseOffline: 'You\'re offline',
  phaseLimited: 'Source limit reached',
  phaseSkipped: 'Skipped',
  phaseFailed: 'Sources didn\'t answer',
  phaseUnavailable: 'Can\'t save here',
  rowNotAsked: 'Not asked yet',
  rowQueuedNoList: 'Starts when the file list arrives',
  rowSearching: 'Getting subtitles…',
  rowCloseMatch: 'Close match found',
  rowNone: 'No match yet',
  rowOffline: 'Waiting for internet',
  rowLimited: 'A source is busy · retrying soon',
  rowFailed: 'Sources didn\'t answer',
  rowUnavailable: 'Can\'t save subtitles in this folder',
  rowNeedsOk: 'Needs your OK',
  find: 'Find',
  pickOne: 'Pick one',
  pickNow: 'Pick now',
  editName: 'Edit name',
  findMore: 'Find more',
  seeAll: 'See all',
  review: 'Review',
  getSubtitles: 'Get subtitles',
  turnOnMoreSources: 'Turn on more sources',
  moreSourcesLabel: 'More sources',
  useBestMatchLabel: 'Use best match',
  rowLabelPrefix: 'Subtitles',
  rowSavedNoLanguage: 'Saved',
  alreadyHasGeneric: 'Already has subtitles',
  multiVideoTitle: plural({ one: 'Subtitles for {{count}} video', other: 'Subtitles for {{count}} videos' }),
  multiEpisodeTitle: plural({ one: 'Subtitles for {{count}} episode', other: 'Subtitles for {{count}} episodes' }),
  ordinal: {
    first: msg<{ position: number }>(' · {{position}}st'),
    second: msg<{ position: number }>(' · {{position}}nd'),
    third: msg<{ position: number }>(' · {{position}}rd'),
    other: msg<{ position: number }>(' · {{position}}th'),
  },
  statusSaved: msg<{ count: number }>('{{count}} saved'),
  statusNeedsYou: plural({ one: '{{count}} needs you', other: '{{count}} need you' }),
  statusGetting: msg<{ count: number }>('{{count}} getting'),
  episodeTitle: msg<{ code: string; title: string }>('{{code}} · {{title}}'),
});

export const SETTINGS_TITLE = subtitleCopy.settingsTitle;
export const SETTINGS_SWITCH_SUBTITLE = subtitleCopy.settingsSwitch;
export const HEARING_OPTIONS = subtitleCopy.hearingOptions;
export const PRIVACY_LINE = subtitleCopy.privacyLine;
export const TURNED_OFF_BY_MAGLEV = subtitleCopy.turnedOffByMaglev;

export const FIND_SUBTITLES = subtitleCopy.findSubtitles;
// Shown while a video has no bytes on disk yet. Find subtitles turns on once any of the file is saved.
export const FILE_NOT_STARTED = subtitleCopy.fileNotStarted;
export const SHEET_TITLE = subtitleCopy.sheetTitle;
/** The same title over the question about a name that is taken, in the language of that question. */
export const NAME_TAKEN_SHEET_TITLE = inLanguageOf('subtitles.replace', subtitleCopy).sheetTitle;
// The Download bar. It names the language of the tab once a row is chosen.
export const downloadButton = (language: string): string => subtitleCopy.download({ language });
/** The Download bar's label while sources are still being asked and nothing is chosen. */
export const DOWNLOAD_WAIT = subtitleCopy.downloadWait;
/** The Download bar's label once every source has answered and nothing is chosen. */
export const DOWNLOAD_PICK = subtitleCopy.downloadPick;
// The "Searching for" row: the name the search uses. The pencil turns on the edit mode.
export const SEARCHING_FOR_LABEL = subtitleCopy.searchingFor;
export const CHANGE_NAME_LABEL = subtitleCopy.changeName;
// The edit mode.
export const SEARCH_FOR_LABEL = subtitleCopy.searchFor;
export const USE_FILE_NAME = subtitleCopy.useFileName;
export const TYPE_A_TITLE = subtitleCopy.typeTitle;
export const SEARCH_BUTTON = subtitleCopy.search;
export const CANCEL_EDIT_BUTTON = subtitleCopy.cancel;
export const CLEAR_NAME_LABEL = subtitleCopy.clearName;
/** The one status line under the chips while sources are still being asked. */
export const searchingSources = (asked: number, total: number): string => subtitleCopy.searchingSources(total, { asked });
const noAnswerTail = (n: number): string => (n > 0 ? subtitleCopy.noAnswerTail({ n }) : '');
/** The one line under the rows once every source has answered. The last part is left out when every source answered. */
export const searchEndLine = (total: number, found: number, noAnswer: number): string => subtitleCopy.searchEndLine(total, { found, tail: noAnswerTail(noAnswer) });
// Notes under the results. An unfinished file has no fingerprint, so it is matched by name only.
export const NOTE_MATCHED_BY_NAME = subtitleCopy.matchedByName;
export const NOTE_MATCHED_BY_TYPED = subtitleCopy.matchedByTyped;
/** Row tags: a fingerprint match, and a release-name match without one (shown quieter, in the normal row colour). */
export const FITS_THIS_FILE = subtitleCopy.fits;
export const PROBABLY_FITS = subtitleCopy.probablyFits;
/** The line above the rows when none of them is for this exact release. The second sentence is the warning. */
export const NOT_THIS_RELEASE = subtitleCopy.notThisRelease;
export const TIMING_MAY_BE_OFF = subtitleCopy.timingMayBeOff;
/** The heading when a tab has nothing. */
export const noSubtitlesFound = (language: string): string => subtitleCopy.noSubtitlesNamed({ language: languageName(language) });
/** The detail line under it: what was searched and how many sources were asked. */
export const noResultsDetail = (name: string, total: number, noAnswer: number): string => subtitleCopy.noResults(total, { name, tail: noAnswerTail(noAnswer) });
/** The action that opens the sources screen, when some sources are off. */
export const turnOnMoreSources = (k: number): string => subtitleCopy.moreSources(k);
export const OTHER_LANGUAGE_TAB = subtitleCopy.otherLanguage;
export const HEARING_IMPAIRED_TAG = subtitleCopy.hearingImpaired;

export const NAME_TAKEN_TITLE = subtitleCopy.nameTaken;
export const NAME_TAKEN_ACTIONS = { replace: subtitleCopy.replace, keepBoth: subtitleCopy.keepBoth, cancel: subtitleCopy.cancel } as const;
export const KEEP_BOTH_NOTE = subtitleCopy.keepBothNote;

/** Copies .2 to .9 all exist. */
export const COPIES_FULL_TITLE = subtitleCopy.copiesFull;
/** Every row of this language already failed. */
export const NO_OTHER_ROWS = subtitleCopy.noOtherRows;
/** SAF (file picker) folders. Shown on the menu row and in Settings > Subtitles. */
export const SAF_UNAVAILABLE = subtitleCopy.safUnavailable;

// The notice is one question, so it has its own title and stays in one language. See SENSITIVE_FLOWS.
export const NOTICE_TITLE = subtitleCopy.noticeTitle;
export const NOTICE_CONTINUE = subtitleCopy.continue;
export const NOTICE_NOT_NOW = subtitleCopy.notNow;

/** Shown instead of "No English subtitles found." when a subtitle in that language already sits next to the video. */
export function alreadyHasCopy(language: string): string {
  return subtitleCopy.alreadyHas({ language: languageName(language) });
}

/** One-time notice before the first lookup. `names` are the sources that are on. */
export function privacyNotice(names: readonly string[]): string {
  return subtitleCopy.privacyNotice({ names: joinList(names) });
}

// Kept for existing imports whose caller supplies both forms.
const pluralWord = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);
export { pluralWord as plural };

export function groupFoundLine(count: number): string {
  return subtitleCopy.subtitleCount(count);
}

export interface CopyArgs {
  /** The source's display name. */
  source?: string;
  /** A language code; shown by its English name. */
  language?: string;
}

/** The sentence and the action for an error code. */
export function errorCopy(code: SubtitleErrorCode, a: CopyArgs = {}): ErrorCopy {
  const source = a.source;
  switch (code) {
    case 'offline':
      return { message: subtitleCopy.errorOffline, action: subtitleCopy.retry };
    case 'timeout':
    case 'error':
    case 'challenge':
      return {
        message: source == null ? subtitleCopy.sourceNotRespondingUnnamed : subtitleCopy.sourceNotResponding({ source }),
        action: subtitleCopy.tryAgain,
      };
    case 'limit':
      return {
        message: source == null ? subtitleCopy.sourceLimitUnnamed : subtitleCopy.sourceLimit({ source }),
        action: subtitleCopy.useAnotherSource,
      };
    case 'nothing':
      return { message: a.language ? subtitleCopy.noSubtitlesFoundPeriod({ language: languageName(a.language) }) : subtitleCopy.noSubtitles, action: subtitleCopy.otherLanguageAction };
    case 'missing':
      return { message: subtitleCopy.videoGone, action: subtitleCopy.close };
    case 'CANT_WRITE':
      return { message: subtitleCopy.cannotWrite, action: subtitleCopy.openFolder };
    case 'NO_SPACE':
      return { message: subtitleCopy.notEnoughSpace, action: subtitleCopy.close };
    case 'VERIFY_FAILED':
      return { message: subtitleCopy.didNotSave, action: subtitleCopy.tryAgain };
    case 'unreadable_text':
      return { message: subtitleCopy.unreadableText, action: subtitleCopy.pickAnother };
    case 'ambiguous_pack':
      return { message: subtitleCopy.ambiguousPack, action: subtitleCopy.pickAnother };
    case 'REPLACE_DENIED':
      // Replace failed because another app (or an earlier install) owns the file. Never say "can't write to this folder" here.
      return { message: subtitleCopy.wrongApp, action: NAME_TAKEN_ACTIONS.keepBoth };
    case 'NAME_TAKEN':
      return { message: NAME_TAKEN_TITLE, action: NAME_TAKEN_ACTIONS.replace };
    case 'unsupported_archive':
    default:
      return { message: subtitleCopy.unsupportedFile, action: subtitleCopy.pickAnother };
  }
}

// ---------------------------------------------------------------- the "Added" message and requests

/** The switch's line in Settings > Subtitles. */
export const AUTO_NEW_VIDEOS_SUBTITLE = subtitleCopy.autoSubtitle;

/** The confirm sheet for the Settings switch. It always shows, because names go out in the background. */
export const AUTO_CONFIRM_TITLE = subtitleCopy.autoTitle;
export const AUTO_CONFIRM_BODY = subtitleCopy.autoBody;
export const AUTO_CONFIRM_TURN_ON = subtitleCopy.autoTurnOn;
export const AUTO_CONFIRM_NOT_NOW = NOTICE_NOT_NOW;

/** The sheet's text. When the one-time notice was never accepted, it comes first and Turn on accepts both. */
export function autoConfirmBody(needsNotice: boolean, names: readonly string[]): string {
  return needsNotice ? `${privacyNotice(names)}\n\n${AUTO_CONFIRM_BODY}` : AUTO_CONFIRM_BODY;
}

/** Results only in languages the user didn't pick. */
export const foundInOtherOnly = (language: string): string => subtitleCopy.foundOnly({ language: languageName(language) });

/** What TalkBack says for the card icon, by state. */
export const CARD_ICON_WORDS = {
  getting: subtitleCopy.gettingSubtitles,
  saved: subtitleCopy.subtitlesSaved,
  'needs-look': subtitleCopy.subtitlesPick,
  none: subtitleCopy.noSubtitlesFoundLabel,
} as const;

// The multi-video sheet.
/** "Subtitles for 1 video", "Subtitles for 23 episodes". The singular is used for 1. */
export const multiTitle = (n: number, episodes = false): string =>
  (episodes ? subtitleCopy.multiEpisodeTitle : subtitleCopy.multiVideoTitle)(n);
export const USES_YOUR_LANGUAGES = subtitleCopy.usesLanguages;
const MULTI_BUTTON_NONE = subtitleCopy.getSubtitles;
export const multiButton = (k: number): string => (k <= 0 ? MULTI_BUTTON_NONE : subtitleCopy.getFor({ k }));
export const SKIP_LABEL = subtitleCopy.skip;
/** Appended to a row whose title and detail match an earlier row's: " · 2nd", " · 3rd", " · 4th", " · 11th", " · 21st". */
export function ordinalSuffix(n: number): string {
  const tens = n % 100;
  const ordinal = subtitleCopy.ordinal;
  const endings: Readonly<Record<number, typeof ordinal.other>> = { 1: ordinal.first, 2: ordinal.second, 3: ordinal.third };
  const format = tens >= 11 && tens <= 13 ? ordinal.other : endings[n % 10] ?? ordinal.other;
  return format({ position: n });
}
export const nonVideoOne = (name: string): string => subtitleCopy.nonVideoOne({ name });
export const nonVideoMany = (k: number): string => subtitleCopy.nonVideoMany(k);

/** A phase in words. */
export const PHASE_WORDS = {
  queued: subtitleCopy.phaseQueued,
  searching: subtitleCopy.phaseSearching,
  saved: subtitleCopy.phaseSaved,
  'needs-pick': subtitleCopy.phasePick,
  none: subtitleCopy.phaseNone,
  'has-already': subtitleCopy.phaseAlready,
  offline: subtitleCopy.phaseOffline,
  limited: subtitleCopy.phaseLimited,
  skipped: subtitleCopy.phaseSkipped,
  failed: subtitleCopy.phaseFailed,
  unavailable: subtitleCopy.phaseUnavailable,
} as const;

/** Summary line of status mode, e.g. "2 saved \u00B7 1 needs you". Empty when nothing to say. */
export function statusSummary(c: { saved: number; needsYou: number; waiting: number }): string {
  const parts: string[] = [];
  if (c.saved > 0) parts.push(subtitleCopy.statusSaved({ count: c.saved }));
  if (c.needsYou > 0) parts.push(subtitleCopy.statusNeedsYou(c.needsYou));
  if (c.waiting > 0) parts.push(subtitleCopy.statusGetting({ count: c.waiting }));
  return parts.join(' \u00B7 ');
}

// The Subtitles row on the download page.
export const ROW_LABEL = subtitleCopy.rowLabelPrefix;
export const ROW_NOT_STARTED = FILE_NOT_STARTED;
export const ROW_NOT_ASKED = subtitleCopy.rowNotAsked;
export const ROW_QUEUED_NO_LIST = subtitleCopy.rowQueuedNoList;
export const ROW_QUEUED = subtitleCopy.phaseQueued;
export const ROW_SEARCHING = subtitleCopy.rowSearching;
export const ROW_CLOSE_MATCH = subtitleCopy.rowCloseMatch;
export const ROW_NONE = subtitleCopy.rowNone;
export const ROW_OFFLINE = subtitleCopy.rowOffline;
export const ROW_LIMITED = subtitleCopy.rowLimited;
export const ROW_SKIPPED = subtitleCopy.phaseSkipped;
// Row states for a run that failed, cannot save, or needs the user.
export const ROW_FAILED = subtitleCopy.rowFailed;
export const ROW_UNAVAILABLE = subtitleCopy.rowUnavailable;
export const ROW_NEEDS_OK = subtitleCopy.rowNeedsOk;
export const ROW_BUTTONS = {
  find: subtitleCopy.find,
  cancel: subtitleCopy.cancel,
  change: subtitleCopy.change,
  pick: subtitleCopy.pickOne,
  // While the automatic search is still going: open the sheet and choose from what has come in.
  pickNow: subtitleCopy.pickNow,
  editName: subtitleCopy.editName,
  findMore: subtitleCopy.findMore,
  seeAll: subtitleCopy.seeAll,
  tryAgain: subtitleCopy.tryAgain,
  review: subtitleCopy.review,
  getSubtitles: subtitleCopy.getSubtitles,
} as const;
export const rowSaved = (language: string): string => subtitleCopy.rowSaved({ language: languageName(language) });
export const rowSavedNoLanguage = subtitleCopy.rowSavedNoLanguage;
export const rowHasAlready = (language: string | null): string => (language ? subtitleCopy.alreadyHasLanguage({ language: languageName(language) }) : subtitleCopy.alreadyHasGeneric);
/** Season pack: "8 of 10 saved · 2 need you". */
export function rowPackLine(c: { saved: number; total: number; needYou: number }): string {
  const base = subtitleCopy.rowPack({ saved: c.saved, total: c.total });
  return c.needYou > 0 ? subtitleCopy.rowPackNeedYou(c.needYou, { base }) : base;
}
/** What TalkBack reads: "Subtitles, {line}, button {label}". */
export const rowLabel = (line: string, button: string | null): string => (button ? subtitleCopy.rowLabel({ line, button }) : subtitleCopy.rowLabelNoButton({ line }));

// ---------------------------------------------------------------- sources that are off

export const TURN_ON_MORE_SOURCES = subtitleCopy.turnOnMoreSources;
export const MORE_SOURCES = subtitleCopy.moreSourcesLabel;

/** The sheet's line. When the video is anime and an anime source is off, it names that source. */
export function offSourcesLine(k: number, animeName: string | null = null): string {
  return animeName ? subtitleCopy.offSourcesWithName(k, { anime: animeName }) : subtitleCopy.offSources(k);
}

/** The multi-video sheet's summary tail, joined to the status summary. */
export const offSourcesTail = (k: number): string => subtitleCopy.sourcesOff(k);

/** The page row's line: "No match yet · 2 sources off". */
export const rowNoneOff = (k: number): string => subtitleCopy.rowNoneWithOffSources(k);

// ---------------------------------------------------------------- a season

/** The main line of an episode row. */
export const episodeMain = (code: string, title: string): string => (title ? subtitleCopy.episodeTitle({ code, title }) : code);
/** "Saved · English". */
export const episodeSaved = (language: string | null): string => (language ? subtitleCopy.savedLanguage({ language: languageName(language) }) : subtitleCopy.rowSavedNoLanguage);
/** The button in the status sheet. */
export const useBestMatchFor = (k: number): string => subtitleCopy.useBestMatch({ k });
/** The page row's button. */
export const USE_BEST_MATCH = subtitleCopy.useBestMatchLabel;
/** While it runs. */
export const bulkProgress = (i: number, k: number): string => subtitleCopy.bulkProgress({ i, k });
/** The line after it finished. The second part is left out when nothing is left. */
export function bulkResult(saved: number, stillNeed: number): string {
  const head = subtitleCopy.bulkResult({ saved });
  return stillNeed > 0 ? subtitleCopy.bulkStillNeeds(stillNeed, { head }) : head;
}
