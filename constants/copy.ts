import type { QueueNoun } from '../utils/videoPlaylist.ts';
import { msg, plural } from '../utils/i18n/messages.ts';
import { formatGroupedNumber } from '../utils/i18n/locale.ts';
import { defineCopy, inLanguageOf } from '../utils/i18n/defineCopy.ts';
import { joinList } from './joinedListCopy.ts';
import { sizeLabel } from './format.ts';
import {
  noticesMessages,
  bannersMessages,
  refusedSourceMessages,
  sourceCheckMessages,
  emptyMessages,
  trackerListMessages,
  addTorrentSpaceMessages,
  spaceCheckMessages,
  addressMessages,
  historyMessages,
  browserTabsMessages,
  foundTrayMessages,
  partsRowMessages,
  saveToCardMessages,
  savedFoldersMessages,
  linkBatchMessages,
  mobileDataMessages,
  tabsMessages,
  appIconMessages,
  playMessages,
  storageMessages,
  sortByTypeMessages,
  backupMessages,
  statsMessages,
  photoMessages,
  quickShareMessages,
  watchMessages,
  updateMessages,
  listsMessages,
  findMessages,
  textSizeMessages,
  subtitleSettingsMessages,
  networkAdvancedMessages,
  networkMessages,
  pageMenuMessages,
  siteSheetMessages,
  blockedPageMessages,
  playlistMessages,
  playlistSongsMessages,
  signInMessages,
  videoReadErrorMessages,
  relinkMessages,
  sessionMessages,
  existingFilesMessages,
  audioMessages,
  queueMessages,
  transfersMenuMessages,
  filesMissingMessages,
  copiedMessages,
  recognisedMessages,
  existingFileMessages,
  messageBarMessages,
  folderViewMessages,
  connectionTestMessages,
} from './coreMessagesCopy.ts';


/**
 * One voice for notices, banners and empty states. Every string a notice, banner or empty state
 * shows lives here, grouped by screen, so scripts/test-copy-voice.js can lint them all.
 * (Native error messages, assistant output and the assistant system prompt are out of scope.)
 *
 * Voice
 *   - Plain, calm, second person. Sentence case. No "!", "Successfully", "Oops", "Uh oh",
 *     "Error:", emoji, ALL CAPS words (acronyms such as VPN, URL, RSS are fine) or ellipses.
 *   - Contractions: "Couldn't", "Can't". Never "Could not", "Cannot", "Please", or a sentence that starts "Unable to" or "Failed to".
 *
 * Notices (toasts)
 *   - Say what happened in the past tense, or what is true now. At most 12 words. Ends with a period.
 *   - An error names the cause in plain words. When the user can do something, the notice carries an
 *     action (Undo, Retry, Open settings), matching AGENTS.md rule 8 (errors) and components/detail/errorActions.ts.
 *     Do not repeat that mapping here.
 *
 * Banners
 *   - A title of at most 8 words with no period, then an optional body of at most 16 words that ends
 *     with a period. At most one action.
 *
 * Empty states
 *   - A title saying what is empty: at most 5 words, no period.
 *   - One line saying how to fill it: at most 16 words, ends with a period.
 *   - At most one primary action. The same structure on every screen.
 *   - A body that comes from the engine at run time (an error message) is passed in by the screen.
 *
 * Glossary: the same word for the same thing everywhere.
 *   - transfer: any item in the Transfers list. The tab, filters and bulk actions say "transfers".
 *   - torrent: an item added from a magnet link or a .torrent file ("Add torrent", the torrent screen).
 *   - download: an item added from a web link ("Add download"), and the act of downloading.
 *   - magnet link: never "magnet URL". folder: never "directory" or "path".
 *   - source: a place Search looks in. Never "provider" or "indexer" on screen.
 *   Known outliers left alone because they come from outside this file: native error messages
 *   ("already in your list") and the assistant ("Already in your downloads").
 */

export const glossary = {
  transfer: { use: 'transfer', avoid: [/\byour list\b/i, /\bqueue item\b/i] },
  torrent: { use: 'torrent', avoid: [/\btorrent url\b/i] },
  magnet: { use: 'magnet link', avoid: [/\bmagnet url\b/i] },
  folder: { use: 'folder', avoid: [/\bdirectory\b/i, /\bfile path\b/i] },
  source: { use: 'source', avoid: [/\bprovider\b/i, /\bindexer\b/i] },
} as const;

/** Words that may be written in capitals. */
export const ACRONYMS = ['VPN', 'URL', 'RSS', 'SD', 'DHT', 'IP', 'ID', 'USB', 'UI', 'OK', 'API', 'VLC', 'HTTP', 'HTTPS', 'UPnP'] as const;

/** Capitalised words that may appear mid-sentence. */
export const PROPER_WORDS = ['Maglev', "Maglev's", 'Android', 'Transfers', 'Wi-Fi', 'Atom', 'Settings', 'Search', 'Feeds', 'Undo', 'Retry', 'Install', 'Remove'] as const;

const toName = (s: string | number) => String(s);

// ---------------------------------------------------------------------------------------------
// Notices
// ---------------------------------------------------------------------------------------------
export const addFlowCopy = defineCopy('addNotice', {
  downloadFailed: "Couldn't start the download",
  mobileData: 'Using mobile data',
  duplicate: {
    actionFailed: 'Check the existing download',
    replace: 'Replace the existing download?',
  },
} as const);

export const sourceEditErrors = defineCopy('sourceEditErrors', {
  save: "Couldn't save the list. Check your storage and try again.",
  read: "Couldn't read your lists. Try opening them again.",
  remove: "Couldn't delete the list. Try again.",
  test: "Couldn't test this page. Check the address and try again.",
  picker: "Couldn't open the file picker. Try again.",
  web: "Couldn't read your saved web sources. Maglev will skip them for now.",
} as const);

const downloadOptionsNoticeMessages = defineCopy('downloadOptionsNoticeMessages', {
  soundChanged: msg<{ label: string }>('The sound track is now {{label}}. Tap again to confirm your choice.'),
});

export const downloadOptionsNotice = defineCopy('downloadOptionsNotice', {
  soundChanged: (label: string) => downloadOptionsNoticeMessages.soundChanged({ label }),
  soundMissing: "We couldn't confirm the sound track. Tap again to confirm your choice.",
  title: "Check the download options",
} as const);

export const notices = defineCopy('notices', {
  statsForgotten: 'Stats history forgotten.',
  statsForgetFailed: "Stats history couldn't be forgotten. Try again.",
  statsTicketFailed: "The ticket couldn't be shared. Try again.",
  /** Used by more than one screen. */
  common: {
    retryFailed: "Couldn't try again.",
  },
  /** Inline errors set by a screen and shown in a banner or sheet. */
  inline: {
    notTorrentFile: "That isn't a .torrent file.",
    openFileFailed: "Couldn't open that file.",
    clipboardEmpty: 'Your clipboard is empty.',
    clipboardNoLink: "What you copied isn't a link.",
    startDownloadFailed: "Couldn't start this download.",
    transfersNotChecked: "Couldn't check Transfers.",
    folderPickerFailed: "Couldn't open the folder picker. Try again.",
    defaultFolderFailed: "Couldn't reset the download folder. Try again.",
    folderNotDirect: "Can't keep access to this folder. Pick it again or choose another.",
    storageRefused: 'Storage access was refused. Files are saved in app storage instead.',
    readFileFailed: "Couldn't read that file. Pick another one.",
    removeTorrentFailed: "Couldn't remove this torrent. Try again.",
    shareFailed: "Couldn't share. Try again.",
    resumeFailed: "Couldn't resume the torrent.",
    streamFailed: "Couldn't start the stream.",
    noPlayer: 'No video player found. Install VLC or another player.',
    readInfoFailed: "Couldn't read torrent info.",
    apiKeyFailed: "Couldn't save the API key on this device. Try again.",
  },
  /** context/EngineContext.tsx */
  engine: {
    removed: (name: string | number) => noticesMessages.engine.removed({ name }),
    removedMany: (count: string | number) => noticesMessages.engine.removedMany({ count }),
    removeFailed: (name: string | number) => noticesMessages.engine.removeFailed({ name }),
    removeFailedMany: (count: string | number) => noticesMessages.engine.removeFailedMany({ count }),
    /** A finished file couldn't be moved into the chosen folder (deleted, say). It stays in app storage. */
    copyFailed: "Can't save to your folder.",
    pauseFailed: (label: string | number) => noticesMessages.engine.pauseFailed({ label }),
    resumeFailed: (label: string | number) => noticesMessages.engine.resumeFailed({ label }),
    pauseAllFailed: "Couldn't pause all. Try again.",
    resumeAllFailed: "Couldn't resume all. Try again.",
    /** A resume the engine held as Storage full because the room for what is left isn't there. */
    resumeNoSpace: 'Not enough space to resume. Free up space.',
    /** A Retry the engine held as Storage full the same way. */
    retryNoSpace: 'Not enough space to retry. Free up space.',
    /** Held the same way, but it alone would fit: the downloads already writing on that storage take the room. */
    resumeNoSpaceOthers: 'Other downloads need this space. Pause one or free up space.',
  },
  /** Multi-select actions on Transfers. */
  bulk: {
    removed: (count: string | number) => noticesMessages.bulk.removed({ count }),
    unconfirmedFiles: (count: string | number) => noticesMessages.bulk.unconfirmedFiles({ count }),
    unconfirmedRemoval: (count: number) => (count === 1 ? noticesMessages.bulk.unconfirmedRemoval.singular : noticesMessages.bulk.unconfirmedRemoval.multiple({ count })),
  },
  /** app/(tabs)/search.tsx */
  search: {
    noTracker: "The source didn't supply a tracker.",
    insecureLink: "This link isn't secure, so Maglev won't download it.",
    following: (title: string | number) => noticesMessages.search.following({ title }),
    alreadyFollowing: (title: string | number) => noticesMessages.search.alreadyFollowing({ title }),
    pageCheck: (source: string | number) => noticesMessages.search.pageCheck({ source }),
  },
  /** An add from Search or Feeds that didn't go through (utils/addErrorNotice.ts). */
  addError: {
    duplicate: 'Already in Transfers.',
    badLink: 'That link is not a valid torrent.',
    localAddress: "Local device blocked. Use a trusted IP address or .local name.",
    failed: "Couldn't add the torrent.",
    tryAgain: 'Try again in a moment.',
  },
  browser: {
    popup: 'Blocked a pop-up.',
    scheme: 'Blocked a link that opens another app.',
    permission: 'Blocked a request for your camera, mic or location.',
    drm: "This video is protected. Maglev can't save it.",
    /** Copying a file the page built itself (a Download or Export button). */
    fileBusy: 'Getting the file from the page.',
    interruptedDownload: 'The page interrupted the download.',
    retryExpired: 'Tap the file on the page again.',
    fileFailed: "Couldn't save this file from this page.",
    fileTooBig: 'This file is too big to save from a page.',
    fileNoSpace: "There isn't enough space to save this file.",
    linkCopied: 'Link copied.',
    linkCopyFailed: "Couldn't copy the link.",
    /** A refused file of a private tab, when no sign-in could go with it (components/browser/privateRefusal.ts). */
    privateRefusal: {
      closed: 'That private session has ended. Open the page and sign in again.',
      none: 'This was treated as private, so no sign-in went with it.',
    },
    addedToTransfers: 'Added to Transfers.',
    /** The app was closed while a big batch was still being added. */
    batchUnfinished: (n: number) => noticesMessages.browser.batchUnfinished(n),
    /**
     * The summary after a batch. `duplicate` is files already in Transfers. `queued`: the batch was added with Add to queue.
     * `question`: one that follows in the same notice (`inLanguageOf`).
     */
    batchDone: (added: string | number, duplicate: string | number, failed: string | number, queued = false, question?: string) => {
      const a = Number(added);
      const d = Number(duplicate);
      const f = Number(failed);
      const summary = question ? inLanguageOf(question, noticesMessages.browser.batchDone) : noticesMessages.browser.batchDone;
      if (a === 0 && d === 0) return summary.noneAdded(f);
      return [
        a > 0 && (queued ? summary.queued(a) : summary.added({ added: a })),
        d > 0 && summary.duplicates({ duplicate: d }),
        f > 0 && summary.failed({ failed: f }),
      ].filter(Boolean).join(' ');
    },
    adsAllowed: (site: string | number) => noticesMessages.browser.adsAllowed({ site }),
    adsBlocked: (site: string | number) => noticesMessages.browser.adsBlocked({ site }),
    listAddressAdded: 'List address added.',
    dataCleared: 'Browsing data cleared.',
    dataClearFailed: "Couldn't clear browsing data.",
    historyCleared: 'History cleared.',
    historyClearFailed: "Couldn't clear history.",
    historyRemoved: 'Removed from history.',
    historyHostRemoved: (count: string | number, host: string | number) =>
      (Number(count) === 1 ? noticesMessages.browser.historyHostRemoved.singular({ count, host }) : noticesMessages.browser.historyHostRemoved.multiple({ count, host })),
    historyRemoveFailed: "Couldn't remove that page.",
    historyRestoreFailed: "Couldn't bring it back.",
    /** Filter list update errors, keyed by the native error code. Blocking always keeps the lists in use. */
    listError: {
      BLOCKED: 'Blocked by your network settings.',
      INVALID_STATE: 'Blocking is busy. Try again in a moment.',
      NO_WEBVIEW: "The browser can't open on this phone, so its lists aren't used.",
      OTHER: "Couldn't update the lists. Blocking still uses the copies on your phone.",
    },
  },
  addDownload: {
    duplicate: 'This link is already in Transfers.',
    /** Shown on Add a link above the name of the finished download that has the same link. */
    alreadyDownloaded: 'You already downloaded this.',
  },
  addTorrent: {
    addedWaiting: 'Added. You can choose files once its details arrive.',
    otherTorrent: "The source's file is for a different torrent. Try another result.",
    repaired: 'Torrent details restored.',
    addFailed: 'Something went wrong. Try again.',
  },
  detail: {
    keepOneFile: 'Keep at least one file.',
    skippedSome: (n: number | string) => (Number(n) === 1 ? noticesMessages.detail.skippedSome.singular({ n }) : noticesMessages.detail.skippedSome.multiple({ n })),
    finishedCantSkip: "Finished files can't be skipped. Use Remove to delete them.",
    priorityFailed: "Couldn't change the file priority.",
    lookingForPeers: 'Looking for more peers.',
    retryIn: (seconds: string | number) => noticesMessages.detail.retryIn({ seconds }),
    peersFailed: "Couldn't ask for more peers.",
    magnetCopied: 'Magnet link copied.',
    magnetCopyFailed: "Couldn't copy the magnet link.",
    magnetShareFailed: "Couldn't share the magnet link.",
    torrentSaveFailed: "Couldn't save the .torrent file.",
    limitFailed: "Couldn't change the speed limit.",
    stopWhenDoneFailed: "Couldn't change sharing for this torrent.",
    moving: 'Moving files.',
    checking: 'Checking files.',
    openFolderFailed: "Couldn't open the folder.",
    stateFailed: "Couldn't change the torrent state.",
    resumedToStream: 'Resumed to stream.',
  },
  storage: {
    folderUpdated: 'Download folder updated.',
    defaultFolderRestored: 'Using the default download folder.',
    /** After Delete files, when some couldn't be shown to be Maglev's or couldn't be deleted. */
    filesStayed: (n: number | string, folder: string) =>
      (Number(n) === 1 ? noticesMessages.storage.filesStayed.singular({ folder }) : noticesMessages.storage.filesStayed.multiple({ n, folder })),
  },
} as const);

// ---------------------------------------------------------------------------------------------
// Banners (inline notices with a title, an optional body and at most one action)
// ---------------------------------------------------------------------------------------------
export const banners = defineCopy('banners', {
  settings: {
    notificationsOff: { title: 'Notifications are off', body: 'Downloads may stop in the background.' },
    batteryRestricted: { title: 'Battery limits may stop downloads' },
    legacyStorageDenied: { title: 'Storage access denied', body: 'Files are saved in app storage instead.' },
  },
  storage: {
    folderAccessLost: { title: 'Folder access lost', body: 'Maglev can no longer write to your chosen folder.' },
    appStorageFallback: { title: 'Files are saved in app storage', body: 'Choose a folder to save them where your file manager can see them.' },
  },
  browser: {
    installer: { title: 'This is an app installer', body: 'Only download it if you trust the site.' },
    sslRefused: { title: "Couldn't open this page securely", body: "The site's certificate isn't trusted, so Maglev stopped." },
    localRefused: { title: 'Blocked a device on your network', body: "Pages can't send you there. Type the address yourself if you trust it." },
    streamProtected: { title: 'This video is protected' },
    streamLive: { title: 'This is a live stream' },
    streamUnsupported: { title: "Maglev can't save this kind of stream" },
    streamFailed: { title: "Couldn't read this stream" },
  },
  addDownload: {
    notEnoughSpace: { title: 'Not enough space', body: 'Free up some storage, then try again.' },
  },
  addTorrent: {
    addFailed: { title: "Couldn't add this torrent" },
  },
  feeds: {
    loadFailed: (name: string | number) => ({ title: bannersMessages.feeds.loadFailed.title({ name }) }),
  },
  transfers: {
    magnetInClipboard: { title: 'Add the magnet you copied?' },
    torrentLinkInClipboard: { title: 'Add the torrent link you copied?' },
    linkInClipboard: { title: 'Add the link you copied?' },
  },
  detail: {
    updatesPaused: { title: 'Updates paused' },
    // A magnet that has found no one to ask for its file list after a couple of minutes.
    noMetadata: {
      title: 'No one has sent the file list yet',
      body: "Some listings aren't shared any more. The site's page or .torrent file may still work.",
      openPage: 'Open page',
      tryTorrent: 'Try the .torrent',
    },
    torrentProblem: { title: 'This torrent has a problem' },
    deleteFailed: { title: "Couldn't delete" },
    removeFailed: { title: "Couldn't remove" },
    shareFailed: { title: "Couldn't share" },
    actionFailed: { title: "Couldn't do that" },
    moveFailed: { title: "Couldn't move" },
  },
  sources: {
    unsafe: { title: 'Unsafe source' },
  },
} as const);

// ---------------------------------------------------------------------------------------------
// Empty states: a title (what is empty) and a body (how to fill it)
// ---------------------------------------------------------------------------------------------
/** Prompt shown when switched-off sources could have answered. */
const searchCopy = defineCopy('search', {
  turnOnMore: 'Turn on more sources',
  addSources: 'Add sources',
});
export const SEARCH_TURN_ON_MORE = searchCopy.turnOnMore;
/** The button on the idle Search screen that opens Settings → Search sources. */
export const SEARCH_ADD_SOURCES = searchCopy.addSources;
/** A source that refused a search right after you passed its check, in Search and in Settings → Search sources. */
export const refusedSourceCopy = defineCopy('refusedSource', {
  line: (source: string | number): string => refusedSourceMessages.line({ source }),
  open: (source: string | number): string => refusedSourceMessages.open({ source }),
  dismiss: (source: string | number): string => refusedSourceMessages.dismiss({ source }),
  /** The short reason in the list of sources that did not answer. */
  reason: 'Refused Maglev after the check',
});
/** In Settings → Search sources, after a check was passed. */
export const sourceCheckCopy = defineCopy('sourceCheck', {
  clearTitle: 'Clear robot-check passes?',
  clearNote: "Maglev will try to remove site cookies too. You may need to sign in again.",
  cleared: 'Forgot passes for this session.',
  remaining: 'Forgot passes for this session. Some site cookies may remain.',
  tap: 'Tap ? to open the site once',
  asking: 'Asking the source…',
  answered: (source: string | number): string => sourceCheckMessages.answered({ source }),
  noAnswer: "Passed, but it didn't answer. Tap ? to try again.",
  /** In the check itself, after a minute on a page that shows no check. */
  noCheck: (source: string | number): string => sourceCheckMessages.noCheck({ source }),
  /** Under "Clear robot-check passes". A source that refuses Maglev leaves no pass, only the refusal to forget. */
  clear: (sites: number): string => (sites === 0 ? sourceCheckMessages.clear.noPassedChecks : sourceCheckMessages.clear.passedChecks(sites)),
});
export const offSourcesSentence = (k: number): string => sourceCheckMessages.offSources(k);

/** The button on empty.engineStuck, on the waiting screen and over the saved list. */
export const RESTART_MAGLEV = defineCopy('engine', { restart: 'Restart Maglev' }).restart;

export const empty = defineCopy('empty', {
  settingsFeedRules: { title: 'No rules yet', body: 'A rule picks which new items to download.' },
  settingsFeedRulesNoFeeds: { title: 'No feeds followed', body: 'Follow a feed to create a rule.' },
  settingsScheduleRules: { title: 'No rules yet', body: 'Add one to pause or limit speed at certain times.' },
  settingsSourcesMissing: { title: 'No sources found', body: 'Try another name or category.' },
  settingsRiskyMissing: { title: 'No risky sources found', body: 'Try another name or category.' },
  settingsSourcesNoneOn: { title: 'No sources on', body: 'Choose a source from the ones that are off.' },
  settingsSourcesNoneCover: (category: string) => ({ title: emptyMessages.settingsSourcesNoneCover.title, body: emptyMessages.settingsSourcesNoneCover.body({ category }) }),
  statsCargo: { title: 'No downloads finished this period', body: 'Finished downloads in this range show up here, by where they came from.' },
  statsSites: { title: 'No sites yet', body: 'Downloads from video sites, links and the browser show their site here. Torrents have none.' },
  statsQuality: { title: 'No site downloads yet', body: 'Pick a quality when you download from a video site and it shows up here.' },
  statsSpeed: { title: 'Not enough downloads yet', body: 'After 5 finished downloads, your busiest day and hour show up here.' },
  statsBlocker: { title: 'Nothing blocked yet', body: 'Open a page in the browser and blocked ads and trackers show up here.' },
  statsStreak: { title: 'No streak yet', body: 'Finish a download today to start one.' },
  statsAll: { title: 'Nothing downloaded yet', body: 'Download something and your first building appears here.' },
  transfers: {
    none: { title: 'No downloads yet', body: 'Paste a video, file, magnet or torrent link.' },
    /** Under the finder tiles: the Share route, which the screen's buttons don't cover. */
    shareHint: 'In another app, tap "Share", then Maglev.',
    noMatch: { title: 'No matching transfers', body: 'Try a different search.' },
    noneInFilter: (filter: string | number) => ({
      title: emptyMessages.transfers.noneInFilter.title({ filter: toName(filter).toLowerCase() }),
      body: emptyMessages.transfers.noneInFilter.body,
    }),
  },
  search: {
    unavailable: { title: 'Search unavailable', body: 'Check your connection and try again.' },
    filtered: { title: 'No matches for these filters', body: 'Try a different result type, source or size.' },
    listEmpty: { title: 'No sources for this search', body: 'Choose another list or category, or turn on sources in this list.' },
    sourcesChanged: { title: 'Search sources changed', body: 'Search again to use the current sources.' },
    noSource: { title: 'No source covers this category', body: 'Turn on a source that searches it.' },
    /** Every source is off, so no category (including All) can be searched. */
    noneOn: { title: 'No sources are on', body: 'Turn on a source in Settings → Search sources.' },
    idle: (sources: number | string, hasRecents = false) => {
      const copy = emptyMessages.search.idle;
      return {
        title: Number(sources) === 1 ? copy.title.singular({ sources }) : copy.title.multiple({ sources }),
        body: hasRecents ? copy.body.hasRecents : undefined,
      };
    },
    noAnswer: { title: 'No source answered', body: 'Check your connection or try other sources.' },
    /** `off`: the sources that are switched off and could have answered. */
    noResults: (query: string | number, off = 0) => {
      const copy = emptyMessages.search.noResults;
      return {
        title: copy.title,
        body: off > 0 ? copy.body.sourcesOff({ query, offSources: offSourcesSentence(off) }) : copy.body.allSourcesOn({ query }),
      };
    },
  },
  feeds: {
    none: { title: 'No feeds yet', body: 'Follow a feed to see new releases here.' },
    nothingNew: { title: 'Nothing new yet', body: 'Pull down to check for new releases.' },
  },
  addTorrent: {
    noFiles: { title: 'No files listed', body: 'This torrent has no files to choose from.' },
    noMatchingFiles: { title: 'No files match', body: 'Try a different search or clear the filter.' },
    duplicate: { title: 'Already in Transfers', body: 'This torrent is already added.' },
    timedOut: { title: "Couldn't find torrent info" },
    timedOutMagnet: 'No peers answered in time. Retry, or add it anyway and Maglev keeps looking.',
    noTracker: 'This link has no tracker. Open the original .torrent file or turn on DHT in Settings.',
    timedOutFile: 'No peers answered in time.',
    readFailed: { title: "Couldn't read this torrent" },
    /** A .torrent another app handed over could not be read (Android only shares it for a moment): the picker is the way out. */
    fileUnreadable: { title: "Couldn't read this file", body: 'Pick it again.' },
  },
  addDownload: {
    waitingForNetwork: { title: 'Waiting for Wi-Fi' },
    deviceOnNetwork: { title: 'A device on your network' },
    badLink: { title: "Couldn't use this link" },
  },
  detail: {
    notFound: { title: 'Torrent not found', body: 'It may have been removed.' },
    /** The page of a link download whose id is not in the list (removed, or a stale link). */
    downloadNotFound: { title: 'Download not found', body: 'It may have been removed.' },
    loadFailed: { title: "Couldn't load this torrent" },
    noFiles: { title: 'No files yet', body: 'File info appears once the torrent has its metadata.' },
    noMatchingFiles: { title: 'No files match', body: 'Try a different search or clear the filter.' },
    peersUnavailable: (connected: string | number) => ({ title: emptyMessages.detail.peersUnavailable.title, body: emptyMessages.detail.peersUnavailable.body({ connected }) }),
    noPeers: { title: 'No peers connected', body: 'Peers show up while the torrent is running.' },
    noTrackers: { title: 'No trackers', body: 'Peers can still be found without one. Add a tracker to look for more.' },  },
  browser: {
    start: { title: 'Nothing open yet', body: 'Type an address or search for something above.' },
    crashed: { title: 'Page stopped responding' },
    noFiles: { title: 'No files found yet', body: 'Play a video or open a page with files. Maglev lists what it finds here.' },
    noAllowedSites: { title: 'No allowed sites', body: 'Sites where you turn blocking off show up here.' },
    historyEmpty: { title: 'No history yet', body: 'Pages you open in the browser show up here.' },
    historyOff: { title: 'History is off', body: 'Turn it on in the browser settings to keep pages you open.' },
    historyNoneInRange: { title: 'No pages in this period', body: 'Tap the selected filter to show all history.' },
    historyNoResults: { title: 'No matches', body: 'Try another word or part of an address.' },
    historyFailed: { title: "Couldn't load history" },
  },
  engineError: {
    title: "The downloader didn't start",
  },
  /** app/_layout.tsx, once the start outlasts the splash. A long list can take a while to load, so this is not a warning. */
  engineStarting: {
    title: 'Starting the downloader',
    body: 'Loading your saved downloads.',
  },
  /** app/_layout.tsx and NoticeHost, when the start has gone on so long that it may never end. */
  engineStuck: {
    title: "The downloader hasn't started",
    body: 'Restart Maglev to try again. Your downloads stay in the list.',
    restartFailed: "Maglev couldn't restart. Close it from your recent apps and open it again.",
  },
  /** utils/addErrorNotice.ts, app/add-torrent.tsx, app/engine-error.tsx */
  engineStopped: {
    title: 'The downloader stopped',
    noReason: "It couldn't be started again.",
  },
} as const);

/**
 * The Filter files box on Add torrent and on a torrent's Files tab, and the buttons that act on the files that match.
 * Short labels and button names, not sentences.
 */
/** Torrent page, Trackers tab: the count beside Add tracker, over the list. */
export const trackerListCopy = defineCopy('trackerList', {
  sources: 'Tracker sources',
  retry: 'Retry',
  edit: 'Edit address',
  saveFailed: 'Couldn’t save your trackers. Check available storage and try again.',
  count: (n: number) => trackerListMessages.count(n),
} as const);

export const addTorrentFilterCopy = defineCopy('addTorrentFilter', {
  placeholder: 'Filter files',
  clear: 'Clear file filter',
  label: 'Filter files by name',
  clearButton: 'Clear filter',
  match: 'match',
  matches: 'matches',
  selectAllMatching: 'Select all matching files',
  selectAll: 'Select all files',
  deselectAllMatching: 'Deselect all matching files',
  deselectAll: 'Deselect all files',
  /** Files tab: starts selecting with every matching file ticked, so First, Normal, Skip or Remove act on them. */
  selectThese: 'Select these',
} as const);

/** The selection card on Add torrent: how many files are ticked and whether they fit on the phone. */
export const addTorrentSpaceCopy = defineCopy('addTorrentSpace', {
  selected: (n: number, of: number) => addTorrentSpaceMessages.selected({ n, of }),
  fits: (leaves: string, afterOthers: boolean) => (afterOthers ? addTorrentSpaceMessages.fits.afterOtherDownloads({ leaves }) : addTorrentSpaceMessages.fits.availableNow({ leaves })),
  tight: (leaves: string, afterOthers: boolean) => (afterOthers ? addTorrentSpaceMessages.tight.afterOtherDownloads({ leaves }) : addTorrentSpaceMessages.tight.availableNow({ leaves })),
  over: (over: string, othersUseRest: boolean) =>
    (othersUseRest ? addTorrentSpaceMessages.over.otherDownloads({ over }) : addTorrentSpaceMessages.over.noOtherDownloads({ over })),
  picked: (size: string) => addTorrentSpaceMessages.picked({ size }),
  roomFor: (size: string) => addTorrentSpaceMessages.roomFor({ size }),
  biggestFirst: 'Biggest first',
  biggestFirstHint: 'Untick the largest files until the rest fits',
  skipToFit: 'Untick this and it fits',
  stagingMaglev: 'Maglev storage',
  stagingTarget: 'Target folder',
  stagingFree: (size: string) => addTorrentSpaceMessages.stagingFree({ size }),
  stagingNote: 'Files wait in Maglev storage before they move, so room there counts twice.',
  barLabel: (picked: string, room: string, over: boolean) =>
    (over ? addTorrentSpaceMessages.barLabel.overLimit({ picked, room }) : addTorrentSpaceMessages.barLabel.withinLimit({ picked, room })),
} as const);

/**
 * The "Not enough space" banner on the download sheets. The banner re-checks on its own (coming back to the app, every
 * few seconds while it shows); Check again does it at once.
 */
export const spaceCheckCopy = defineCopy('spaceCheck', {
  checkAgain: 'Check again',
  freeUp: 'Free up space',
  /** Opens the download named in the body. */
  openHolder: 'Open it',
  /** The download holding the most space, and the rest when there are others. */
  holder: (name: string, more: string, others: number, othersMore: string) =>
    (others > 0 ? spaceCheckMessages.holder.multipleDownloads(others, { name, more, othersMore }) : spaceCheckMessages.holder.oneDownload({ name, more })),
  /** Pausing it alone makes room: a link download the user paused holds no space. Shown only when it can be paused. */
  pauseToFit: 'Pause it to download this first.',
} as const);

/** Labels for browser history: the screen, the suggestions, the clear sheet and its settings. */
/** The full-screen address surface while the address bar is being edited. */
export const addressCopy = defineCopy('address', {
  back: 'Back',
  clear: 'Clear',
  thisPage: 'This page',
  copyLink: 'Copy link',
  share: 'Share',
  edit: 'Edit address',
  bookmarks: 'Bookmarks',
  recent: 'Recent',
  surfaceLabel: 'Address suggestions',
  searchFor: (engine: string, text: string) => addressMessages.searchFor({ engine, text }),
  goTo: (address: string) => addressMessages.goTo({ address }),
  addMagnet: 'Add this magnet link',
  copiedLink: 'Link you copied',
  copiedMagnet: 'Magnet link you copied',
  copiedText: 'Search for text you copied',
  fill: (title: string) => addressMessages.fill({ title }),
} as const);

export const historyCopy = defineCopy('history', {
  title: 'History',
  menuRow: 'History',
  searchPlaceholder: 'Search history',
  searchLabel: 'Search history',
  clear: 'Clear history',
  clearLabel: 'Clear history',
  /** Day headers always carry the full date; Today and Yesterday keep their name in front of it. */
  todayDate: (date: string) => historyMessages.todayDate({ date }),
  yesterdayDate: (date: string) => historyMessages.yesterdayDate({ date }),
  /** "12 pages"; with more still to load the last day reads "100+ pages". */
  pageCount: (n: number, atLeast: boolean) => atLeast ? historyMessages.pageCount.atLeast({ count: n }) : historyMessages.pageCount.exact(n),
  expandHint: 'Shows the pages from this day',
  collapseHint: 'Hides the pages from this day',
  rangesLabel: 'Jump to a time range',
  ranges: { today: 'Today', yesterday: 'Yesterday', week: 'Last 7 days', month: 'This month', older: 'Older' },
  rowMenuLabel: (title: string | number) => historyMessages.rowMenuLabel({ title }),
  remove: 'Remove',
  removeHost: (host: string | number) => historyMessages.removeHost({ host }),
  loadMore: 'Loading more',
  retry: 'Retry',
  suggestionsLabel: 'Suggestions from history',
  bookmarkHint: 'Bookmark',
  /** The ⋮ sheet title: with a page open, and on a blank tab. */
  menuTitlePage: 'This page',
  menuTitleBlank: 'Browser',
  /** "Recent" on the new-tab page. */
  recent: { title: 'Recent', label: 'Recent pages', seeAll: 'See all', seeAllLabel: 'See all history' },
  settings: {
    section: 'History',
    private: 'Private browsing',
    privateSubtitle: 'No history or tabs kept. Cookies are cleared when you leave. Site storage and third-party cookies can stay.',
    privateIndicator: 'Private browsing is on',
    keepSiteChoices: 'Keep pop-up and ad choices from private tabs',
    keepSiteChoicesSubtitle:
      'Off: sites you allow or block in a private tab go back to normal when you leave private browsing.',
    save: 'Save history',
    saveSubtitle: 'Keeps the pages you open on this phone.',
    savePrivateNote: 'Nothing is saved while Private browsing is on.',
    suggest: 'Suggest from history',
    suggestSubtitle: 'Shows matching pages while you type an address.',
    suggestPrivateNote: 'Hidden while Private browsing is on.',
    clearOnClose: 'Clear history when Maglev closes',
    open: 'History',
    clear: 'Clear history',
  },
  sheet: {
    rangeTitle: 'Clear history',
    rangeSubtitle: 'Removes pages you opened in the browser.',
    dataTitle: 'Clear browsing data',
    dataSubtitle: 'Signs you out of sites and resets site checks passed in Search. A few sites may stay signed in until you restart Maglev. Saved passwords stay unless you tick them.',
    ranges: { hour: 'Last hour', today: 'Today', week: 'Last 7 days', all: 'All time' },
    history: 'History',
    cookies: 'Cookies and site data',
    cache: 'Cache',
    clear: 'Clear',
    cancel: 'Cancel',
    retry: 'Retry',
    clearing: 'Clearing',
  },
} as const);

export const privateModeCopy = defineCopy('privateMode', {
  blocked: "Couldn't reopen tabs",
  failed: "Couldn't switch tabs",
  switching: 'Switching tabs',
  end: 'End private browsing?',
  start: 'Start private browsing?',
  recovery: 'Your tabs are hidden until cleanup finishes. Retry, or restart Maglev if the browser stops responding.',
  waiting: 'Waiting for the browser to finish.',
  endBody: 'This closes all private tabs and groups. On some phones this signs you out of all sites. Downloaded files stay on this device.',
  startBody: 'New tabs will be private. Regular tabs stay in memory until Maglev restarts or you clear history. Sign-in tabs close. Some phones share site cookies.',
  retry: 'Retry',
  transfers: 'Transfers',
  endAction: 'End session',
  startAction: 'Start',
  cancel: 'Cancel',
} as const);

export const proxyUnavailable = defineCopy('proxyUnavailable', {
  browser: 'Browser',
  checking: 'Checking the browser connection…',
  timedOut: 'Android is still applying your browser settings. If this continues, restart Maglev after your downloads finish.',
  retry: 'Retry',
  title: 'Browser proxy unavailable',
  connection: 'Check that your SOCKS5 proxy is running and the address is correct.',
  login: 'Android WebView needs a SOCKS5 proxy without a login. No page was opened.',
  setup: 'Check the proxy address and update Android System WebView. No page was opened.',
  settings: 'Network settings',
});

/** Labels for browser tabs, the link menu and pop-ups. */
/**
 * A phone with no working WebView (Chrome and Android System WebView both off or broken). Maglev's browser, its sign-in
 * and the Cloudflare check need one; downloads, torrents and video links don't.
 */
export const noWebView = defineCopy('noWebView', {
  title: "The browser can't open",
  body:
    "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings, then come back. If the browser still doesn't open, close Maglev from your recent apps and open it again. Downloads, torrents and video links still work.",
  openSettings: 'Open app settings',
  back: 'Back',
  /** A WebView part broke while no WebView was on: only a new start of Maglev brings the browser back. */
  restartBody:
    "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings, then restart Maglev so the browser can use it. Downloads, torrents and video links still work.",
  /** The same, while downloads run: Maglev restarts itself only when nothing would be cut off. */
  restartBusyBody:
    "Maglev's browser needs Android System WebView or Chrome. Turn one of them on in app settings. Then Maglev has to restart, and it can only do that while nothing is downloading or seeding. Pause your downloads, then come back here.",
  restart: 'Restart Maglev',
  restartFailed: "Maglev couldn't restart. Close it from your recent apps and open it again.",
  solver:
    "This check needs Android System WebView or Chrome. Turn one of them on, then come back. If it still doesn't open, close Maglev from your recent apps and open it again.",
});

export const browserTabs = defineCopy('browserTabs', {
  retryDownload: 'Retry',
  tabButtonLabel: (count: number | string) => browserTabsMessages.tabButtonLabel({ count }),
  /** Shown in the tab button above 99. */
  tabButtonMany: ':D',
  switcher: {
    title: 'Tabs',
    view: 'Tabs, groups and private browsing',
    groups: 'Groups',
    private: 'Private',
    closeSearch: 'Close search',
    openCount: (n: number) => browserTabsMessages.switcher.openCount({ n }),
    groupCount: (n: number) => browserTabsMessages.switcher.groupCount({ n }),
    searchTabs: 'Search open tabs',
    searchGroups: 'Search groups and their tabs',
    clearSearch: 'Clear search',
    noGroups: 'No groups open',
    noTabs: 'No open tabs',
    noResults: 'No matches',
    optionsFor: (title: string) => browserTabsMessages.switcher.optionsFor({ title }),
    selectTabs: 'Select tabs',
    selected: (count: number) => browserTabsMessages.switcher.selected({ count }),
    selectTab: (name: string) => browserTabsMessages.switcher.selectTab({ name }),
    selectAll: 'Select all',
    deselectAll: 'Deselect all',
    cancelSelection: 'Cancel selection',
    group: 'Group',
    close: 'Close',
    groupSelected: 'Group selected tabs',
    ungroupSelected: 'Ungroup selected tabs',
    closeSelected: 'Close selected tabs',
    oneKind: 'Select regular and private tabs separately.',
    selectAgain: 'Tabs changed. Select tabs again.',
    newTab: 'New tab',
    menuLabel: 'Tab options',
    closeAll: 'Close all',
    closeAllGroups: 'Close all groups',
    confirmAll: (n: number) => (n === 1 ? browserTabsMessages.switcher.confirmAll.singular : browserTabsMessages.switcher.confirmAll.multiple({ n })),
    confirmGroups: (n: number) => (n === 1 ? browserTabsMessages.switcher.confirmGroups.singular : browserTabsMessages.switcher.confirmGroups.multiple({ n })),
    groupsOnly: 'Tabs outside groups stay open.',
    includesGroups: 'This includes all tab groups.',
    cancel: 'Cancel',
    closeTabLabel: (title: string | number) => browserTabsMessages.switcher.closeTabLabel({ title }),
    blankTitle: 'New tab',
  },
  closedTab: 'Tab closed.',
  closedAll: 'All tabs closed.',
  closedGroups: 'All groups closed.',
  undo: 'Undo',
  capNotice: 'You have 50 tabs open. Close some to open more.',
  longPress: {
    openNewTab: 'Open in new tab',
    openBackground: 'Open in background tab',
    copyLink: 'Copy link',
    downloadLink: 'Download link',
    shareLink: 'Share link',
    openImageNewTab: 'Open image in new tab',
    downloadImage: 'Download image',
    copyImageLink: 'Copy image link',
    shareImageLink: 'Share image link',
    addTorrent: 'Add torrent',
  },
  openedInNewTab: 'Opened in a new tab.',
  switchTo: 'Switch',
  popup: {
    windowTitle: 'This page wants to open a pop-up',
    redirectTitle: 'This page wants to take you to another site',
    appTitle: 'This link wants to open another app',
    open: 'Open',
    block: 'Block',
    alwaysAllow: (host: string | number) => browserTabsMessages.popup.alwaysAllow({ host }),
    moreBlocked: (n: number | string) => browserTabsMessages.popup.moreBlocked({ n }),
    noApp: 'No app can open this link.',
  },
  thisPage: {
    popupsRow: 'Pop-ups',
    blockedOnPage: (n: number | string) => browserTabsMessages.thisPage.blockedOnPage({ n }),
    clearSiteRow: "Clear this site's data",
    clearSiteTitle: "Clear this site's data?",
    clearSiteBody: (host: string) => browserTabsMessages.thisPage.clearSiteBody({ host }),
    /** On every page: WebView keeps an HTTP sign-in on plain http and in private tabs too. */
    clearSiteLive: ' If this site asked for a sign-in before showing the page, you may stay signed in until you restart Maglev.',
    /** Only where a sign-in can be saved: https, outside private browsing. */
    clearSiteSignIns: ' Saved passwords stay.',
    clearSiteAction: 'Clear',
    clearSiteDone: "Cleared this site's data",
    /** In a private tab whose session closed before its data was cleared. Your normal sign-in was not touched. */
    clearSiteEnded: 'That private session has ended. Nothing else was cleared.',
    clearSiteFailed: "Couldn't clear this site's data.",
  },
  settings: {
    section: 'Pop-ups and redirects',
    ask: 'Ask me',
    block: 'Always block',
    allow: 'Always allow',
    allowedSites: 'Sites allowed to open pop-ups',
    remove: 'Remove',
    darkPages: 'Dark pages',
    darkPagesSubtitle: 'Darken pages that only have a light look, when Maglev is dark.',
  },
  /** Tab groups (handbook/designs/tab-groups.md). */
  groups: {
    newGroup: 'New tab group',
    editGroup: 'Edit group',
    nameLabel: 'Name',
    namePlaceholder: 'Optional',
    colourLabel: 'Color',
    create: 'Create group',
    done: 'Done',
    count: (n: number) => browserTabsMessages.groups.count(n),
    unnamed: 'Unnamed group',
    addToGroup: 'Add tab to group',
    newGroupRow: 'New group',
    removeFromGroup: 'Remove from group',
    closeTab: 'Close tab',
    openInGroup: 'Open in new tab in group',
    newTabInGroup: 'New tab in group',
    rename: 'Rename',
    changeColour: 'Change color',
    ungroup: 'Ungroup',
    closeGroup: 'Close group',
    openTab: 'Open tab',
    deleteGroup: 'Delete group',
    confirmDelete: (name: string) => (name ? browserTabsMessages.groups.confirmDelete.named({ name }) : browserTabsMessages.groups.confirmDelete.unnamed),
    deleteDetail: 'This removes the group and its tabs from the library.',
    recent: 'Recently closed',
    reopen: 'Reopen',
    reopenLabel: (name: string, n: number) => browserTabsMessages.groups.reopenLabel(n, { name }),
    open: 'Open',
    closedSelected: (n: number) => (n === 1 ? browserTabsMessages.groups.closedSelected.singular : browserTabsMessages.groups.closedSelected.multiple({ n })),
    ungrouped: 'Tabs ungrouped.',
    reopenCap: 'Close some tabs to reopen this group.',
    menuLabel: 'Group options',
    tabMenuLabel: (title: string, at: number, of: number) => browserTabsMessages.groups.tabMenuLabel({ title, at, of }),
    moveUp: 'Move up',
    moveDown: 'Move down',
    deleted: (name: string) => (name ? browserTabsMessages.groups.deleted.named({ name }) : browserTabsMessages.groups.deleted.unnamed),
    closed: (name: string) => (name ? browserTabsMessages.groups.closed.named({ name }) : browserTabsMessages.groups.closed.unnamed),
    added: (name: string) => (name ? browserTabsMessages.groups.added.named({ name }) : browserTabsMessages.groups.added.unnamed),
    openedInGroup: (name: string) => (name ? browserTabsMessages.groups.openedInGroup.named({ name }) : browserTabsMessages.groups.openedInGroup.unnamed),
    setting: 'Open links in this group',
    settingSubtitle: 'New tabs opened from a tab in a group join that group.',
    settingsSection: 'Tabs',
    hidePreviews: 'Hide website content in tab previews',
    hidePreviewsSubtitle: 'Show page titles and site names without screenshots. This also applies to private tabs.',
    stripSetting: 'Site icons',
    stripSubtitle: 'Show icons in tabs, bookmarks, history and on the start page. Turn off to see site names in the bottom bar.',
    colours: {
      blue: 'Blue',
      purple: 'Purple',
      pink: 'Pink',
      red: 'Red',
      orange: 'Orange',
      yellow: 'Yellow',
      green: 'Green',
      cyan: 'Cyan',
      brown: 'Brown',
      grey: 'Gray',
    },
    cardLabel: (name: string, n: number, colour: string) =>
      (name ? browserTabsMessages.groups.cardLabel.named(n, { name, color: colour.toLowerCase() }) : browserTabsMessages.groups.cardLabel.unnamed(n, { color: colour.toLowerCase() })),
    deleteGroupLabel: (name: string) => (name ? browserTabsMessages.groups.deleteGroupLabel.named({ name }) : browserTabsMessages.groups.deleteGroupLabel.unnamed),
    colourDotLabel: (colour: string) => browserTabsMessages.groups.colourDotLabel({ color: colour.toLowerCase() }),
    titleLabel: (title: string) => browserTabsMessages.groups.titleLabel({ title }),
    newTabInLabel: (name: string) => (name ? browserTabsMessages.groups.newTabInLabel.named({ name }) : browserTabsMessages.groups.newTabInLabel.unnamed),
    stripGroupLabel: (name: string, n: number) => (name ? browserTabsMessages.groups.stripGroupLabel.named(n, { name }) : browserTabsMessages.groups.stripGroupLabel.unnamed(n)),
  },
} as const, ['tabButtonMany']);

/** Labels on the browser's found-files list. Short field names, not notices. */
export const foundTray = defineCopy('foundTray', {
  title: 'Found',
  /** The floating Found button (components/browser/FilesButton.tsx) shows no words: this is its spoken name, then its hint and actions. */
  buttonLabel: (files: number, n: { failed: number; downloading: number; waiting: number; finished: number }) => {
    const copy = foundTrayMessages.buttonLabel;
    return [
      copy.found,
      files === 0 ? copy.noFiles : copy.files(files),
      n.failed > 0 && copy.failed({ failed: n.failed }),
      n.downloading > 0 && copy.downloading({ downloading: n.downloading }),
      n.waiting > 0 && copy.waiting({ waiting: n.waiting }),
      n.finished > 0 && copy.finished({ finished: n.finished }),
    ].filter(Boolean).join(', ');
  },
  buttonHint: 'Opens the list of files found on this page.',
  buttonOpen: 'Open',
  buttonMoveSide: 'Move to the other side',
  buttonMoveUp: 'Move up',
  buttonMoveDown: 'Move down',
  /** Read out after a move: the side the button now sits on, or the way it went. */
  buttonMoved: {
    left: 'Found button moved to the left',
    right: 'Found button moved to the right',
    up: 'Found button moved up',
    down: 'Found button moved down',
  },
  count: (n: string | number) => foundTrayMessages.count({ n }),
  /** The page has reached the most files one list holds. Older files made room. */
  countFull: (n: string | number, most: number) => foundTrayMessages.countFull({ n, most }),
  hideSmall: 'Hide small files',
  countWithSmall: (n: string | number, small: string | number) => foundTrayMessages.countWithSmall({ n, small }),
  countOf: (k: number, n: number) => foundTrayMessages.countOf({ k, n }),
  checkingSizes: (k: number, n: number) => foundTrayMessages.checkingSizes({ k, n }),
  clearAll: 'Clear all',
  clearAllLabel: (n: number) => foundTrayMessages.clearAllLabel({ n }),
  remove: (name: string | number) => foundTrayMessages.remove({ name }),
  showSmall: (n: number) => foundTrayMessages.showSmall({ n }),
  hideShownSmall: (n: number) => foundTrayMessages.hideShownSmall({ n }),
  onlySmall: (n: number) => (n === 1 ? foundTrayMessages.onlySmall.singular : foundTrayMessages.onlySmall.multiple({ n })),
  smallTag: 'Small file',
  outsideSize: 'Outside your size',
  playing: 'Playing',
  sizeUnknown: 'Size unknown',
  about: (size: string) => foundTrayMessages.about({ size }),
  types: { all: 'All', video: 'Video', audio: 'Audio', image: 'Image', subtitle: 'Subtitle', document: 'Document', archive: 'Archive', app: 'App', other: 'Other' },
  typePlural: { video: 'videos', audio: 'audio files', image: 'images', subtitle: 'subtitles', document: 'documents', archive: 'archives', app: 'apps', other: 'other files' },
  typeSpoken: (label: string, n: number) => foundTrayMessages.typeSpoken(n, { label }),
  sorts: { largest: 'Largest', newest: 'Newest', name: 'Name', found: 'Order found' },
  sortLines: { largest: 'Largest first', newest: 'Newest found', name: 'By name', found: 'In the order found' },
  searchButton: 'Search files',
  closeSearch: 'Close search',
  searchLabel: 'Filter files by name',
  searchPlaceholder: 'Filter by name',
  searchClear: 'Clear filter text',
  close: 'Close',
  sortAndFilter: 'Sort and filter',
  filtersOn: (n: number) => (n === 0 ? foundTrayMessages.filtersOn.none : foundTrayMessages.filtersOn.some(n)),
  sortBy: 'Sort by',
  size: 'Size',
  smallestSize: 'Smallest size',
  largestSize: 'Largest size',
  unknownTitle: 'Show files of unknown size',
  unknownBody: "Some sites don't say how big a file is.",
  format: 'Format',
  hideSection: 'Hide',
  showSection: 'Show',
  allImages: 'All images',
  allImagesBody: 'Small pictures and page backgrounds too, in this tab.',
  allImagesLabel: 'Show all images',
  smallFiles: 'Small files',
  smallFilesBody: 'Kept for every page.',
  transferFiles: 'Files already in Transfers',
  hideTransferFiles: 'Hide files already in Transfers',
  notInTransfers: 'not in Transfers',
  showing: (k: number, n: number) => foundTrayMessages.showing({ k, n }),
  done: 'Done',
  reset: 'Reset',
  resetFilters: 'Reset filters',
  noMatch: 'No files match',
  noName: (q: string) => foundTrayMessages.noName({ q }),
  hiddenName: (n: number, q: string) => foundTrayMessages.hiddenName(n, { q }),
  showHidden: (n: number) => (n === 1 ? foundTrayMessages.showHidden.singular : foundTrayMessages.showHidden.multiple),
  noneOf: (what: string, size: string, formats: string) => {
    const copy = foundTrayMessages.noneOf;
    const kind = what || copy.files;
    if (formats) return size ? copy.withSizeAndFormats({ kind, size, formats }) : copy.withFormats({ kind, formats });
    return size ? copy.withSize({ kind, size }) : copy.byKind({ kind });
  },
  showNew: (n: number) => foundTrayMessages.showNew({ n }),
  newFiles: (n: number) => foundTrayMessages.newFiles(n),
  sortAgain: 'Sort again',
  looking: 'Looking for files',
  /** On a row found since the list was opened, or by the last Scan again. */
  newTag: 'New',
  /** After Scan again, in the line under the chips. */
  foundNew: (n: number) => foundTrayMessages.foundNew(n),
  nothingNew: 'Nothing new found.',
  show: 'Show',
  shownCleared: (n: number) => (n === 1 ? foundTrayMessages.shownCleared.singular : foundTrayMessages.shownCleared.multiple),
  holdHint: 'Long-press to select several files',
  streamAlone: 'Download this one on its own',
  streamAloneSpoken: "can't be selected, download it on its own",
  inTransfers: 'In Transfers',
  /** A file of a batch that sits on a device the person has not allowed. A tap on the row offers to allow it. */
  needsOk: (device: string) => foundTrayMessages.needsOk({ device }),
  view: 'View',
  select: 'Select',
  /** Button on the already-in-Transfers notice. */
  open: 'Open',
  selectLabel: 'Select several files',
  selectTitle: 'Select files',
  selectAll: 'Select all',
  selectNone: 'Select none',
  cancelSelect: 'Cancel',
  downloadN: (n: string | number) => foundTrayMessages.downloadN({ n }),
  copyLink: 'Copy link',
  copyLinks: 'Copy links',
  copyLinksSpoken: (n: number) => foundTrayMessages.copyLinksSpoken({ n }),
  copied: 'Copied',
  linksCopied: (n: number) => (n === 1 ? foundTrayMessages.linksCopied.singular : foundTrayMessages.linksCopied.multiple({ n })),
  copyFailed: "Couldn't copy",
  removeTicked: 'Remove',
  removeTickedSpoken: (n: number) => foundTrayMessages.removeTickedSpoken(n),
  /** Select all left files out. A tap on it opens the reasons. */
  leftOut: (n: number) => foundTrayMessages.leftOut({ n }),
  leftOutOpen: (n: number) => foundTrayMessages.leftOutOpen({ n }),
  leftWhy: {
    stream: (n: number) => foundTrayMessages.leftWhy.stream(n),
    app: (n: number) => foundTrayMessages.leftWhy.app(n),
    transfers: (n: number) => foundTrayMessages.leftWhy.transfers({ n }),
    unknown: (n: number) => foundTrayMessages.leftWhy.unknown({ n }),
    outside: (n: number) => foundTrayMessages.leftWhy.outside({ n }),
    small: (n: number) => foundTrayMessages.leftWhy.small(n),
  },
  /** Button on "38 files were not added before Maglev closed." */
  addMissing: (n: number) => (n === 1 ? foundTrayMessages.addMissing.singular : foundTrayMessages.addMissing.multiple),
  addingToQueue: (n: number) => foundTrayMessages.addingToQueue(n),
  tapToSelect: 'Tap the files you want',
  /** The same with large text or a low window, where it has one line. */
  tapShort: 'Tap files',
  selectedLabel: (n: string | number) => foundTrayMessages.selectedLabel({ n }),
  selectedHidden: (n: number) => foundTrayMessages.selectedHidden({ n }),
  /** The size of the ticked files when some of them have no known size. */
  overSize: (size: string) => foundTrayMessages.overSize({ size }),
  batchTitle: (n: string | number) => foundTrayMessages.batchTitle({ n }),
  batchKnown: (size: string) => foundTrayMessages.batchKnown({ size }),
  /** Under Save to when the batch is big. Active downloads is the setting's name in Speed and sharing. */
  batchPace: 'They start a few at a time, as set in Active downloads.',
  unknownSizes: (n: string | number) => (Number(n) === 1 ? foundTrayMessages.unknownSizes.singular : foundTrayMessages.unknownSizes.multiple({ n })),
  nameField: (name: string | number) => foundTrayMessages.nameField({ name }),
  renameFile: (name: string | number) => foundTrayMessages.renameFile({ name }),
  doneRenaming: 'Done renaming',
  checking: 'Checking the files…',
  startReady: 'Start is ready.',
  unchecked: (n: string | number) => (Number(n) === 1 ? foundTrayMessages.unchecked.singular : foundTrayMessages.unchecked.multiple({ n })),
  scanAgain: 'Scan again',
  scanAgainLabel: 'Scan the page again for more files',
  undo: 'Undo',
  removed: (name: string | number) => foundTrayMessages.removed({ name }),
  removedMany: (n: number) => foundTrayMessages.removedMany(n),
  cleared: (n: string | number) => foundTrayMessages.cleared({ n }),
} as const);

/** The Parts row on Add a link: your Settings value, Change for this file, or the reason the file decides. */
export const partsRow = defineCopy('partsRow', {
  title: 'Parts',
  change: 'Change',
  close: 'Close',
  defaultTag: 'default',
  thisFile: 'this file',
  chipDefault: (n: number | string) => partsRowMessages.chipDefault({ n }),
  decided: {
    sizeUnknown: 'size unknown',
    oneServer: "this server can't be split safely",
    small: 'small file',
  },
  /** Screen reader text: the row reads as one sentence, and Change stays its own button. */
  readDefault: (n: number | string) => partsRowMessages.readDefault({ n }),
  readPicked: (n: number | string) => partsRowMessages.readPicked({ n }),
  readDecided: (n: number, why: string) => partsRowMessages.readDecided({ n, why }),
} as const);

/**
 * The "Save to" card on every add screen and the browser's download card (components/add/SaveToCard.tsx): the chips,
 * the More sheet and the New folder sheet. A pick is for one download and never changes the default folder.
 */
export const saveToCard = defineCopy('saveToCard', {
  title: 'Save to',
  chipDefault: 'Default',
  /** The type chip while Maglev can't tell the type yet, and for a batch, where each file has its own. */
  chipByType: 'By type',
  chipMore: 'More',
  noteDefault: 'Straight into your download folder',
  noteDefaultStaged: 'The full download needs space on your phone before Maglev copies it here.',
  noteStaged: 'Only for this download. The full download needs space on your phone before Maglev copies it here.',
  noteUnverified: 'Couldn’t check this folder. Check that it’s available before you download.',
  noteOnlyThis: 'Only for this download',
  noteBatchByType: 'Each file goes in its type folder',
  sheetSubtitle: 'Only for this download.',
  defaultFolder: 'Default folder',
  typeFolders: 'Type folders',
  yourFolders: 'Your folders',
  newFolder: 'New folder',
  newFolderHint: (root: string) => saveToCardMessages.newFolderHint({ root }),
  choosePhone: 'Choose from phone',
  choosePhoneHint: "Opens Android's folder picker",
  nameTitle: 'New folder',
  nameHint: 'Maglev remembers it under Your folders.',
  nameLabel: 'Folder name',
  useFolder: 'Use folder',
  cancel: 'Cancel',
  missingTitle: (name: string) => saveToCardMessages.missingTitle({ name }),
  missingBody: 'The folder was moved or deleted, or access was removed.',
  /** A folder picked just now that was never saved: it did not stop working, it never worked. */
  neverWorkedBody: 'Pick another one.',
  pickAgain: 'Pick again',
  /** Spoken for the radio group of chips. */
  groupLabel: 'Choose where to save',
} as const);

/** Settings, Storage, Saved folders: the list of folders Maglev remembers from the Save to card. */
export const savedFoldersCopy = defineCopy('savedFolders', {
  title: 'Saved folders',
  subtitle: 'Folders you picked for one download',
  caption: 'Removing a folder only takes it off this list. Your files stay where they are.',
  clearAll: 'Clear all',
  clearTitle: 'Clear all saved folders?',
  clearBody: 'Maglev forgets these folders. Your files stay where they are.',
  keep: 'Keep them',
  remove: (name: string) => savedFoldersMessages.remove({ name }),
  removed: (name: string) => savedFoldersMessages.removed({ name }),
  cleared: (n: number) => savedFoldersMessages.cleared(n),
  undo: 'Undo',
  emptyTitle: 'No saved folders yet',
  emptyBody: 'Pick a folder from More when you add a download. Maglev keeps your last ones here.',
} as const);

/** Labels on the browser's stream sheet. Not linted as notices; they are short field names. */
export const streamSheet = defineCopy('streamSheet', {
  title: 'Video stream',
  preview: 'Preview stream',
  playLive: 'Play live',
  liveNote: 'This stream is live. You can watch it here, but you can’t save it as a video.',
  liveFailed: 'Couldn’t open the live stream. Try again or watch it on the site.',
  liveData: 'Live playback uses mobile data until you leave the player.',
  previewData: 'Preview uses mobile data, even if downloads wait for Wi-Fi.',
  previewFailed: 'Couldn’t open the preview. Try again or start the download.',
  captions: 'Save subtitles only',
  reading: 'Reading the stream',
  quality: 'Quality',
  audio: 'Audio',
  name: 'Name',
} as const);

// ---------------------------------------------------------------------------------------------
// Onboarding: what each step says. Plain, concrete, no hype.
// ---------------------------------------------------------------------------------------------
export const onboarding = defineCopy('onboarding', {
  welcome: {
    title: 'Download almost any link',
    body: 'Share it to Maglev, or paste it here. Torrents work too.',
    detail: 'Search many sources at once, find videos in the browser, and follow feeds for new releases.',
  },
  notifications: {
    title: 'Download notifications',
    body: 'See download progress and get notified when downloads finish.',
  },
  /** Setup, and alone over the app while Android's access to all files is off. */
  allFiles: {
    title: 'Allow access to all files',
    body: 'Maglev requires this access to save downloads directly in your chosen folder. It also lets Maglev read, change and delete shared files outside that folder.',
    open: 'Open settings',
    stillOff: 'Access is still off. Turn it on for Maglev to go on.',
    notOpened: "Android's settings didn't open. Try again.",
  },
  folder: {
    title: 'Download folder',
    body: 'Change this folder anytime in Settings.',
  },
  background: {
    title: 'Background downloads',
    body: 'Android may pause downloads to save battery.',
  },
  mobileData: {
    title: 'Download on mobile data?',
    body: 'Large downloads can use a lot of your data plan.',
  },
});
/** The + button's menu (components/add/AddMenuSheet.tsx). */
export const addMenu = defineCopy('addMenu', {
  title: 'Add',
  magnet: 'Magnet link',
  pasteHint: 'Use the link you copied',
  typeHint: 'Enter any link, including a magnet link',
  fileHint: 'Pick one from your phone',
  searchHint: 'Look in your sources',
  browseHint: 'Find a file or video on a web page',
  multipleTitle: 'Add multiple links',
  multipleHint: 'Paste a list or import a .txt file',
} as const);

/** The refusal shown inside the in-app browser, where "open the page in Maglev's browser" would send people in a circle. */
const browserRefusal = defineCopy('browserRefusal', {
  link: 'The site refused this link. Try a new link from the video page.',
  file: 'The site refused this download. Reload the page, then tap the file again.',
});
export const BROWSER_LINK_REFUSED = browserRefusal.link;
/** The same refusal for a file in the browser sheet, where playing a video does nothing. */
export const BROWSER_FILE_REFUSED = browserRefusal.file;

/** Add multiple links: the Add a link field's count, the review screen, and what Add says. */
export const linkBatchCopy = defineCopy('linkBatch', {
  title: 'Review links',
  fieldLabel: 'Links',
  found: (n: number) => linkBatchMessages.found(n),
  foundInFile: (file: string, n: number) => linkBatchMessages.foundInFile(n, { file }),
  noneFound: 'No links found in this text.',
  review: (n: number) => linkBatchMessages.review(n),
  importTxt: 'Import a .txt file',
  fileTooBig: 'This file is too big to read. Split it and try again.',
  fileUnreadable: "Couldn't read this file.",
  counts: {
    found: (n: number) => linkBatchMessages.counts.found({ n }),
    ticked: (n: number) => linkBatchMessages.counts.ticked({ n }),
    inTransfers: (n: number) => linkBatchMessages.counts.inTransfers({ n }),
    cantAdd: (n: number) => linkBatchMessages.counts.cantAdd({ n }),
  },
  filters: { label: 'Show', all: 'All', ticked: 'Selected', notTicked: 'Unselected', selectAll: 'Select all', clear: 'Clear selection' },
  add: (n: number) => linkBatchMessages.add(n),
  addNone: 'Select a link',
  capNote: (n: number) => linkBatchMessages.capNote({ n }),
  lines: {
    torrent: 'Magnet link',
    hash: 'Info hash. Select it to add it as a torrent.',
    hashName: 'Torrent by info hash',
    serviceOn: 'Your saved service is on. Add this on its own.',
    torrentFile: (host: string) => linkBatchMessages.lines.torrentFile({ host }),
    video: (host: string) => linkBatchMessages.lines.video({ host }),
    post: (host: string) => linkBatchMessages.lines.post({ host }),
    stream: (host: string) => linkBatchMessages.lines.stream({ host }),
    file: (host: string) => linkBatchMessages.lines.file({ host }),
    link: (host: string) => linkBatchMessages.lines.link({ host }),
    playlist: 'Add this playlist separately to choose videos.',
    ownNetwork: 'Local network link. Add separately.',
    unsupported: "Not a web link. Maglev can't add it.",
    inTransfers: 'Already in Transfers',
    overCap: 'Over the limit for one add',
    later: 'Link · checked when added',
  },
  notices: {
    added: (ok: number, total: number) => linkBatchMessages.notices.added({ ok, total }),
    someFailed: (n: number) => linkBatchMessages.notices.someFailed({ n }),
  },
  undo: 'Undo',
  /** The options row above Add: folder, video quality (only when a video page is ticked) and when it starts. */
  options: {
    row: (folder: string, videos: string | null, paused: boolean) =>
      [linkBatchMessages.options.row.options, folder, videos, paused ? linkBatchMessages.options.row.paused : linkBatchMessages.options.row.startNow]
        .filter(Boolean).join(' · '),
    title: 'Options for these links',
    videoPages: 'Video pages',
    videoNote: (q: string) => linkBatchMessages.options.videoNote({ q }),
    audioNote: 'Each video is saved as sound only, in your Audio settings format.',
    whenAdded: 'When added',
    startNow: 'Start now',
    addPaused: 'Add paused',
    network: 'Follows Settings › Network. With Wi-Fi only on, these wait for Wi-Fi.',
    done: 'Done',
  },
  saveFailed: "Couldn't save the list of links. Try again.",
  /** The Transfers line for a batch. */
  line: {
    adding: (at: number, total: number) => linkBatchMessages.line.adding({ at, total }),
    videos: (n: number) => linkBatchMessages.line.videos(n),
    waitingWifi: 'Waiting for Wi-Fi',
    waitingOnline: 'No internet connection',
    waitingTurn: 'Waiting for the list before it',
    removing: 'Removing the links you added',
  },
  /** Words for an entry's result on the details screen. `failed` entries use the one-link messages. */
  results: {
    added: 'Added',
    duplicate: 'Already in Transfers',
    no_space: 'Not added: storage full',
    stopped: 'Not added: you stopped',
    listStopped: 'Not added: the site stopped these',
    timeout: 'Took too long',
    removed: 'Removed',
    waiting: 'Waiting',
    reading: 'Reading…',
    adding: 'Adding…',
  },
  /** `failed` counts only real failures: already in Transfers and stopped by you are not failures. */
  summary: (added: number, total: number, failed: number) =>
    (failed > 0 ? linkBatchMessages.summary.withFailures({ added, total, failed }) : linkBatchMessages.summary.allAdded({ added, total })),
  summaryUndone: 'Removed the links you added.',
  removalUnconfirmed: "Removal unconfirmed",
  undoRetryFailed: "Couldn't finish removing the downloads.",
  summaryUndoIncomplete: "Couldn't confirm everything was removed. Check Transfers.",
  detailsTitle: 'Links',
  notAFile: 'Not a file, and no media on the page.',
  /** A link that isn't a video page and couldn't be added, by its kind, on the details screen. */
  failedByKind: {
    file: "Couldn't download this file. Try again.",
    stream: "Couldn't download this file. Try again.",
    torrent: "Couldn't add this torrent. Try again.",
    link: "Couldn't use this link. Try again.",
  },
  /** Why a file or link entry failed, by the check's own code. Anything not listed reads as the one-link message. */
  failures: {
    NETWORK: "Can't reach this site. Check the address.",
    HTTP_404: "This page doesn't exist (404).",
    HTTP_STATUS: 'The server returned an error.',
    AUTH_REQUIRED: "This link needs a sign-in or has expired. Open its page in Maglev's browser to download it there.",
    LINK_REFUSED: 'The site refused this link. Try a new link from the page.',
    NOT_A_FILE: "This link opened a web page. Open it in Maglev's browser to look for the file.",
    SITE_CHECK: "This site wants to check that you're a person.",
  },
  siteStopped: (site: string) => linkBatchMessages.siteStopped({ site }),
  shareGone: "This shared list isn't here any more.",
} as const);

/** What a Google Drive, MediaFire or OneDrive share link with no file behind it says, for `engineText`. */
export const shareLinkCopy = defineCopy('shareLink', {
  SHARE_PRIVATE: 'This file is private. Ask the owner to share it with anyone who has the link.',
  SHARE_QUOTA: 'Google says too many people downloaded this today. Try later.',
  SHARE_NOT_A_FILE: 'This is a Google Docs, Sheets, Slides or Forms file, not a download.',
  SHARE_FOLDER: 'This link is a folder. Share a link to each file instead.',
  SHARE_GONE: 'This file was deleted, or the link is wrong.',
  SHARE_CHANGED: "Maglev couldn't find the file on this page. Try again later.",
} as const);

/**
 * What a download or an add says for a code whose line in `linkBatchCopy.failures` is about a link in a list, which
 * may be a page with a wrong address. Here it is a file, and the connection is the likely cause.
 */
export const engineFailureCopy = defineCopy('engineFailures', {
  NETWORK: "Couldn't reach the server. Check your connection, then retry.",
  HTTP_404: "The file isn't there (404).",
} as const);

// ---------------------------------------------------------------------------------------------
// Mobile data note on the add screens (one quiet line; the size is formatted at run time)
// ---------------------------------------------------------------------------------------------
/**
 * The one line the add screens show under the size. Null when there is nothing to say: not on mobile data,
 * or on mobile data with Wi-Fi only off and no known size. With Wi-Fi only on the download waits, so the
 * size doesn't matter.
 */
export function mobileDataLine(onMetered: boolean, wifiOnly: boolean, sizeBytes: number | null, exact = true): string | null {
  if (!onMetered) return null;
  if (wifiOnly) return mobileDataMessages.wifiOnly;
  if (sizeBytes == null || !(sizeBytes > 0)) return null;
  return mobileDataMessages.size({ size: sizeLabel(sizeBytes, exact) });
}
/** The count form of `mobileDataLine` for a list: sizes aren't known before Add, so it says how many links and when sizes arrive. */
export function mobileDataCountLine(onMetered: boolean, wifiOnly: boolean, n: number): string | null {
  if (!onMetered) return null;
  if (wifiOnly) return mobileDataMessages.wifiOnly;
  if (!(n > 0)) return null;
  return mobileDataMessages.links(n);
}

/** The title over either line, in the language of that line. */
export const MOBILE_DATA_TITLE = inLanguageOf('mobileDataMessages.wifiOnly', addFlowCopy).mobileData;

/**
 * A link download whose link had only a private key in it (a TorBox direct link with a token): Maglev keeps such links
 * on the phone, encrypted, so a restart resumes them. When it couldn't bring one back (the phone was restored, or Maglev
 * closed before it saved it), the download waits with its bytes for the link again.
 */
export const keptLinkCopy = defineCopy('keptLink', {
  lead: 'Paste the link again to continue',
  title: 'Paste the link again',
  body: "Maglev couldn't bring this link back after it closed. Paste it again, or a fresh one, to carry on from where it stopped.",
} as const);

/** A download that waits for Android's access to all files, on its row and its page. */
export const allFilesAccessCopy = defineCopy('allFilesAccess', {
  held: 'Maglev needs access to all files',
  /** The same line where it stands as a sentence of its own. */
  heldSentence: 'Maglev needs access to all files.',
  open: 'Open settings',
} as const);

/**
 * Settings > Interface > Font. Each description is linted by scripts/test-copy-voice.js like a
 * banner body: at most 16 words, ends with a period. The sample is a made-up file shown in each style.
 */
export const fontStyleCopy = defineCopy('fontStyle', {
  label: 'Font',
  sampleName: 'Big Buck Bunny 1080p',
  sampleSize: '691 MB',
  options: [
    { value: 'clean', title: 'Clean', description: 'Smooth and easy to read.' },
    { value: 'retro', title: 'Retro', description: 'Pixel titles, like an old terminal.' },
    { value: 'mono', title: 'Mono', description: 'Fixed-width titles, names and numbers.' },
  ],
} as const, ['sampleName', 'sampleSize']);

/** Settings > Interface > Tabs. */
export const tabsCopy = defineCopy('tabs', {
  label: 'Tabs',
  hint: 'Choose which tabs show and their order.',
  reorderHint: 'Hold a tab and drag to reorder.',
  reorder: {
    title: 'Reorder tabs',
    position: (n: number, total: number) => tabsMessages.reorder.position({ n, total }),
    moveUp: (name: string) => tabsMessages.reorder.moveUp({ name }),
    moveDown: (name: string) => tabsMessages.reorder.moveDown({ name }),
  },
  showNames: {
    title: 'Show tab names',
    subtitle: 'When off, the bar shows icons only and is lower.',
  },
  alwaysShown: 'Always shown',
  assistantNote: 'Turn the Assistant on in Settings to add its tab here.',
  names: {
    index: 'Transfers',
    search: 'Search',
    feeds: 'Feeds',
    assistant: 'Assistant',
    browse: 'Browser',
    settings: 'Settings',
  },
} as const);

/** Settings > Appearance > App icon. The hint is linted like a banner body: at most 16 words, ends with a period. */
export const appIconCopy = defineCopy('appIcon', {
  label: 'App icon',
  hint: 'Changes when you leave Maglev.',
  /** "Teal app icon, selected" */
  a11y: (name: string, selected: boolean) => (selected ? appIconMessages.a11y.selected({ name }) : appIconMessages.a11y.withoutSelected({ name })),
} as const);

/** The screen shown when a screen crashes, and the crash log row in Settings > About. */
export const errorScreenCopy = defineCopy('errorScreen', {
  title: 'Something went wrong',
  body: 'Maglev hit a problem on this screen. Reload to try again.',
  reload: 'Reload',
  copy: 'Copy crash report',
  copied: 'Report copied',
  copyFailed: 'Couldn\'t copy the report',
  about: {
    title: 'Crash report',
    subtitle: 'Saved on this phone only. Nothing is sent.',
    copySlowStart: 'Copy slow start report',
    clear: 'Clear crash log',
    clearSlowStart: 'Clear slow start notes',
  },
} as const);

// ---------------------------------------------------------------------------------------------
// play (0.19: Play while downloading)
// ---------------------------------------------------------------------------------------------
export const playCopy = defineCopy('play', {
  label: 'Play',
  a11y: (name: string) => playMessages.a11y({ name }),
  needsResume: 'Resume the download first.',
  storageFull: 'Phone storage is full. Free up space to keep downloading.',
  noFile: "There's nothing to play in this torrent yet.",
  failed: "Couldn't start playing.",
  resumedToPlay: 'Resumed so it can play.',
} as const);

// ---------------------------------------------------------------------------------------------
// storage (0.19: low-storage protection and the Free up space screen)
// ---------------------------------------------------------------------------------------------
export const storageCopy = defineCopy('storage', {
  /** Same words as the notification: StorageGuard.PAUSED_TITLE / PAUSED_TEXT. */
  pausedTitle: 'Paused: phone storage is almost full',
  freeUp: 'Free up space',
  screenTitle: 'Free up space',
  freeLabel: 'Free now',
  reserveLabel: 'Kept free for your phone',
  unknown: '—',
  listTitle: 'Finished downloads, largest first',
  emptyTitle: 'No completed downloads',
  emptyBody: 'Completed downloads appear here, largest first.',
  removeAction: 'Remove and delete files',
  removeSelected: (n: number) => storageMessages.removeSelected({ n }),
  confirmTitle: 'Delete files from your phone?',
  confirmBody: (count: number, size: string) =>
    storageMessages.confirmBody(count, { size }),
  /** Where files stayed, when the folder has no name or there is more than one (notices.storage.filesStayed). */
  yourFolder: 'your folder',
  yourFolders: 'your folders',
  /** Under every question that deletes files. A picked folder can hold files saved by an earlier version, or changed since. */
  someMayStay: "Files Maglev can't confirm it saved stay in your folder.",
  removed: (count: number) => storageMessages.removed(count),
  removeFailed: "Couldn't remove everything. Try again.",
  selectNone: 'Select none',
  selectAll: 'Select all',
} as const, ['unknown']);

export const sortByTypeCopy = defineCopy('sortByType', {
  toggle: {
    title: 'Sort by type',
    subtitle: 'New downloads go into a folder for their type, like Videos or Music.',
  },
  section: {
    title: 'Type folders',
    caption: 'Only new downloads. Files you have stay where they are.',
    captionOff: 'Turn on Sort by type to rename these.',
  },
  subtitles: {
    videos: 'Films, episodes, clips and subtitles',
    music: 'Songs, albums, audio-only downloads',
    documents: 'PDFs, books, text and office files',
    archives: 'Zip, RAR, 7z and disc images',
    apps: 'APK files',
    images: 'Photos and pictures',
    other: 'Anything else',
  },
  examples: {
    videos: 'Goes here: mp4, mkv, avi, mov and more.',
    music: 'Goes here: mp3, flac, m4a, opus and more.',
    documents: 'Goes here: pdf, epub, docx, txt and more.',
    archives: 'Goes here: zip, rar, 7z, iso and more.',
    apps: 'Goes here: apk, xapk, apks, aab and more.',
    images: 'Goes here: jpg, png, webp, heic and more.',
    other: 'Goes here: bin, cue and anything else.',
  },
  unwritableBanner: {
    title: (folderName: string) => sortByTypeMessages.unwritableBanner.title({ folderName }),
    body: (rootName: string) =>
      sortByTypeMessages.unwritableBanner.body({ rootName }),
    action: 'Rename',
  },
  renameSheet: {
    title: (folderName: string) => sortByTypeMessages.renameSheet.title({ folderName }),
    label: 'Folder name',
    help: 'Files already in the old folder stay there.',
    rename: 'Rename',
    useDefault: (def: string) => sortByTypeMessages.renameSheet.useDefault({ def }),
    cancel: 'Cancel',
    emptyError: 'Enter a folder name.',
    takenError: (otherName: string) => sortByTypeMessages.renameSheet.takenError({ otherName }),
  },
  preview: {
    sortedByType: 'Sorted by type',
    pickedAsIs: 'A folder you pick is used as it is.',
    sortedCopiedWhenDone: 'Sorted by type. Copied here when the download finishes.',
    torrentLargestDecides: (fileName: string) => sortByTypeMessages.preview.torrentLargestDecides({ fileName }),
    pickedWhenItStarts: 'Folder: picked when it starts',
    unwritableFallback: (folderName: string, rootName: string) =>
      sortByTypeMessages.preview.unwritableFallback({ folderName, rootName }),
  },
  transferRow: {
    savedToRoot: (rootName: string) => sortByTypeMessages.transferRow.savedToRoot({ rootName }),
  },
  detailBanner: {
    title: (rootName: string) => sortByTypeMessages.detailBanner.title({ rootName }),
    body: (folderName: string) => sortByTypeMessages.detailBanner.body({ folderName }),
  },
} as const);

// ---- backup (Settings > Backup and restore) ----
export const backupCopy = defineCopy('backup', {
  title: 'Backup and restore',
  /** The name of the queue a restore hands its video downloads to. */
  restoredQueueTitle: 'Restored downloads',
  export: { title: 'Export backup', subtitle: 'Save your settings, bookmarks and lists to one file.' },
  restore: { title: 'Restore from backup', subtitle: 'Pick a backup file from this phone.' },
  includeStats: {
    title: 'Include stats', restore: 'Stats',
    note: 'Daily and monthly totals include private activity. Statistics for selected public transfers can include names and sites.',
    restoreNote: 'Totals include private activity. Statistics can restore names and sites even when Downloads is off.',
  },
  exportPartsHeader: 'What to back up',
  selectNone: 'Select none',
  selectStandard: 'Select standard',
  exportAction: (n: number) => backupMessages.exportAction({ n }),
  historyNote: 'Includes sites you visited. Anyone with the file can read them.',
  fileAccess: 'This backup is not encrypted. Anyone with the file can read what you include.',
  encryptedFileAccess: 'This backup is encrypted. Only this copy of Maglev can restore it.',
  chooseFolder: 'Choose a folder to save the selection above, excluding browsing history.',
  renewFolder: 'Choose a folder or renew access. Your hourly backup contents stay the same.',
  reviewHourly: 'Review selection',
  confirmHourly: 'Use these choices for hourly backups?',
  applyHourly: 'Use these choices',
  scheduleLoadFailed: { text: 'Couldn’t load automatic backups', body: 'Reopen this screen to try again.' },
  scheduleSaveFailed: { text: 'Couldn’t set up automatic backups', body: 'Check folder access and allow background work, then try again.' },
  last: (when: string) => backupMessages.last({ when }),
  never: 'No backup yet',
  secrets: 'Passwords from the password manager are never saved in a backup. Maglev removes cookies, keys and tokens it recognizes. Links can still contain private information.',
  notIncluded: 'Private browsing history, private torrents, torrents with unknown privacy, downloaded files, chat history and the crash log stay out of backups.',
  exportDone: 'Backup saved',
  /** The file name goes in the body with break points after each dash and dot, so a narrow screen wraps it between words, not inside one. */
  exportDoneName: (name: string) => name.replace(/([-.])/g, '$1\u{200b}'),
  exportOmittedDownloads: (n: number) => backupMessages.exportOmittedDownloads(n),
  exportFailed: "Couldn't save the backup",
  exportFailedFolder: "That folder isn't there any more. Pick another one.",
  exportEmpty: "There's nothing to back up in this selection. Choose another category.",
  exportTransfersFailed: "Couldn't read all the selected transfers. Try again or leave them out.",
  exportFailedOther: 'Try again, or pick another folder.',
  readFailed: "Couldn't read that file",
  restoreFailed: "Couldn't restore the backup",
  previewTitle: 'Restore this backup',
  partsHeader: 'What to restore',
  parts: {
    settings: 'Settings',
    browser: 'Browser preferences',
    bookmarks: 'Bookmarks and folders',
    history: 'Browsing history',
    search: 'Search sources',
    feeds: 'Feeds, rules and watched titles',
    schedule: 'Schedule',
    assistant: 'Assistant settings',
    torrents: 'Torrents',
    downloads: 'Downloads',
  },
  scheduleNote: 'This replaces the schedule on this phone.',
  feedRulesNote: 'New feed rules start off. Turn them on in Feeds.',
  torrentsNote: 'Torrents and downloads are added paused. Files are not in the backup. Maglev checks saved folders first. Missing folders and temporary copies for the default location use this phone’s default folder.',
  settingsConfirm: {
    title: 'Replace your settings?',
    body: 'The settings in this backup replace the ones on this phone.',
    action: 'Replace and restore',
  },
  restoreAction: 'Restore',
  preparing: 'Preparing backup',
  opening: 'Opening backup',
  restoring: 'Restoring',
  doneTitle: 'Restore finished',
  added: (n: number) => backupMessages.added({ n }),
  skipped: (n: number) => backupMessages.skipped({ n }),
  failed: (n: number) => backupMessages.failed({ n }),
  queued: (n: number) => backupMessages.queued(n),
  expired: (n: number) => backupMessages.expired(n),
  signInAgain: (name: string) => backupMessages.signInAgain({ name }),
  openDebrid: 'Open Debrid services',
  /** A key or login that the restore left out, and why. */
  secretRemoved: {
    assistantKey: "The Assistant's saved key was removed, because this backup uses another provider or address. Add a key in Settings › Assistant.",
    proxyLogin: 'The proxy username and password were removed, because this backup uses another proxy address. Add them in Settings › Network › Advanced.',
    proxyLoginNoProxy: "The proxy username and password were removed, because this backup doesn't use a proxy. To use one again, set it up in Settings › Network › Advanced.",
    feedKey: 'Some feed links are missing a private key or other sign-in details. In Feeds, remove each affected feed and add it with its full link.',
  },
  defaultFolder: (n: number) => backupMessages.defaultFolder({ n }),
  folderUnavailable: "Couldn't verify a saved folder. Pick the folder again and retry the restore.",
  sortFoldersReset: (defaults: string[]) =>
    (defaults.length === 1 ? backupMessages.sortFoldersReset.singular({ folder: defaults[0] }) : backupMessages.sortFoldersReset.multiple({ folders: joinList(defaults) })),
  restartNote: 'Some changes show after you restart Maglev.',
  startAll: 'Start all',
  started: (n: number) => backupMessages.started({ n }),
  restoredTorrentsNotStarted: (n: number) => backupMessages.restoredTorrentsNotStarted(n),
  done: 'Done',
} as const);

// ---- stats (Stats screen) ----
export const statsCopy = defineCopy('stats', {
  title: 'Stats',
  ranges: { week: 'Week', month: 'Month', year: 'Year', all: 'All' },
  allTitle: 'All time',
  /** The city readout when the week, month or year on screen has nothing: "Nothing downloaded this week", "… in October". */
  emptyRange: { title: (period: string) => statsMessages.emptyRange.title({ period }), body: 'When a download finishes, its building goes up' },
  sections: { overview: 'Overview', cargo: 'Where from', saved: 'Saved', speed: 'Speed', blocker: 'Blocker', records: 'Records' },
  sectionBarLabel: 'Stats sections',
  hero: {
    week: 'downloaded this week', weekOpen: 'downloaded this week so far',
    month: (m: string) => statsMessages.hero.month({ m }), monthOpen: (m: string) => statsMessages.hero.monthOpen({ m }),
    year: (y: string) => statsMessages.hero.year({ y }), yearOpen: (y: string) => statsMessages.hero.yearOpen({ y }),
    all: 'downloaded with Maglev',
    vs: (size: string, more: boolean, what: string, soFar: boolean) => {
      const copy = more ? statsMessages.hero.vs.more : statsMessages.hero.vs.less;
      return soFar ? copy.currentYear({ size, what }) : copy.pastYear({ size, what });
    },
    same: (what: string) => statsMessages.hero.same({ what }),
    since: (d: string) => statsMessages.hero.since({ d }),
  },
  tiles: {
    finished: 'Finished', failed: (n: string) => statsMessages.tiles.failed({ n }), noneFailed: 'none failed',
    time: 'Time spent', timeSub: 'while downloading',
    topSource: 'Top place', ofBytes: (p: number) => statsMessages.tiles.ofBytes({ p }), notEnough: 'Not enough yet',
    blocked: 'Blocked', blockedSub: 'ads and trackers', countingFromToday: 'Counting from today',
  },
  vias: { torrent: 'Torrents', video: 'Video sites', link: 'File links', browser: 'Browser', debrid: 'Debrid', share: 'Shared to Maglev', unknown: 'Unknown (before the update)' },
  viaShort: { torrent: 'torrent', video: 'video site', link: 'file link', browser: 'browser', debrid: 'debrid', share: 'shared' },
  cargo: {
    title: 'Where it came from', size: 'Size', count: 'Count', measureLabel: 'Measure by',
    biggest: 'Biggest share', selected: 'Selected', ofDownloads: 'of all downloads',
    items: (count: number, shown: string) => statsMessages.cargo.items(count, { count: shown }),
    olderLeftOut: "Some older downloads aren't counted here",
    ofFinishedBytes: 'of finished bytes',
  },
  sites: {
    title: 'Top sites', rankLabel: 'Rank sites by', lead: 'The sites your downloads came from. Torrents have no site and are left out.',
    debridTag: 'debrid service', mainTag: 'top',
  },
  saved: {
    title: 'What you saved',
    video: 'Video', videoSub: 'of watching saved', videoOnly: 'Video sites only',
    songs: 'Songs', albums: (n: string, count: number) => statsMessages.saved.albums(count, { count: n }),
    photos: 'Photos', photosSub: 'pictures and posts',
    files: 'Other files', filesSub: 'apps, archives, documents',
    records: 'Records', noNames: 'No names shown',
    biggest: 'Biggest', longestVideo: 'Longest video', longestWait: 'Longest wait',
  },
  quality: {
    title: 'Quality and format',
    mostly: (q: string) => statsMessages.quality.mostly({ q }),
    picked4k: (count: number, shown: string) => statsMessages.quality.picked4k(count, { count: shown }),
    video: 'Video', audio: 'Audio only', photo: 'Photos',
    videos: (n: number, shown = '') => statsMessages.quality.videos(n, { count: shown }).trim(),
    tracks: (n: number, shown = '') => statsMessages.quality.tracks(n, { count: shown }).trim(),
    photosUnit: (n: number, shown = '') => statsMessages.quality.photosUnit(n, { count: shown }).trim(),
    lowest: '480p or less', original: 'Original',
    favouriteNote: 'Lime squares are your favorite in each group.',
  },
  speed: {
    title: 'Speed corner', scope: 'for the nerds',
    fastest: 'Fastest download', bySource: 'Average speed by where it came from',
    debridFaster: (x: string) => statsMessages.speed.debridFaster({ x }),
    boostFaster: (x: string) => statsMessages.speed.boostFaster({ x }),
    boost: 'Boost mode', boosted: (count: number, shown = '') => statsMessages.speed.boosted(count, { count: shown }).trim(), boostOf: 'Of the bytes in boosted downloads.',
    wifi: 'Wi-Fi', mobile: 'Mobile',
    busiest: 'Busiest day and hour', usually: (h: string) => statsMessages.speed.usually({ h }),
    heatHint: 'Tap or drag across the squares to read them.', heatLabel: 'Downloads finished by weekday and hour',
    heatRead: (d: string, from: string, to: string, n: string, busiest: boolean) => (busiest ? statsMessages.speed.heatRead.busiest({ d, from, to, n }) : statsMessages.speed.heatRead.regular({ d, from, to, n })),
    histTitle: 'How fast your downloads ran, in MB/s',
    histMost: (a: string, b: string) => statsMessages.speed.histMost({ a, b }),
    histTop: (a: string) => statsMessages.speed.histTop({ a }),
    histRead: (k: string, count: number, shown: string) => statsMessages.speed.histRead(count, { k, count: shown }),
  },
  blocker: {
    title: 'Ad blocker', lead: 'Blocked in the browser', sub: 'ads, trackers and cookie notices',
    ads: 'Ads', trackers: 'Trackers', cookies: 'Cookie notices', adsAndTrackers: 'Ads and trackers',
    dataSaved: 'Data not loaded', timeSaved: 'Time not waited', estimate: 'Estimate', about: (value: string) => statsMessages.blocker.about({ value }),
    howTitle: 'How the estimates work',
    how: 'Each blocked request counts as about 24 KB and 0.3 seconds, the average for ad and tracker requests. Hidden cookie notices are not counted. Real numbers vary a lot per site, so these are rounded and always say "about".',
    since: (d: string) => statsMessages.blocker.since({ d }),
  },
  streak: {
    title: 'Streaks and milestones', scope: 'all time',
    inARow: 'Days in a row', longest: (n: string, span: string) => statsMessages.streak.longest({ n, span }),
    stripLabel: 'Last 28 days, a filled square is a day something finished',
    today: 'Today',
    quiet: 'A new ticket is stamped quietly here. No bursts, no pop-ups.',
    notYet: 'Not yet', fresh: 'New', ticketsLabel: 'Milestone tickets',
    milestones: {
      gb100: 'First 100 GB', dl1000: '1,000 downloads', first4k: 'First 4K video', streak: 'Longest streak',
      firstDebrid: 'First debrid download', night50: '50 downloads after midnight',
      tb1: (gb: string) => statsMessages.streak.milestones.tb1({ gb }), dl5000: (n: string) => statsMessages.streak.milestones.dl5000({ n }),
    },
  },
  year: {
    title: 'Year in review',
    teaser: (y: string) => statsMessages.year.teaser({ y }), teaserSub: 'It stays here until 31 January.',
    here: (y: string) => statsMessages.year.here({ y }),
    shareTicket: 'Share card', shareLabel: 'Share year card', nothing: 'Nothing to put on a card yet',
    sheetTitle: (y: string) => statsMessages.year.sheetTitle({ y }),
    sheetLead: 'Made on this phone. Nothing leaves it until you share the image.',
    show: 'Show on the card',
    options: { media: 'Video and music', shared: 'Shared back', run: 'Longest run', speed: 'Top speed', biggest: 'Biggest file', site: 'Top site', ads: 'Ads and trackers blocked', hour: 'Usual departure time' },
    /** The short labels under each figure on the card. */
    labels: { media: 'video & music', shared: 'shared back', run: 'longest run', speed: 'top speed', biggest: 'biggest file', site: 'top site', ads: 'blocked' },
    /** "blocked" counts ads and trackers; the longer words do not fit under a figure in a row of three. */
    loadFailed: "Your card couldn't be loaded.", retry: 'Retry',
    downloadsUnit: (count: number) => statsMessages.year.downloadsUnit(count, { count: '' }).trim(),
    privacyNote: 'Amounts and one site name at most. Never titles, file names, page addresses or search words.',
    shareImage: 'Share image', close: 'Close',
    /** Drawn in capitals on the card (textTransform), so the copy itself stays in sentence case. */
    kicker: (y: string) => statsMessages.year.kicker({ y }),
    /** "1,284 downloads, mostly after dark." The night words only when most finishes were from 21:00 to 04:59. Without the count (it is the big number) only the night words. */
    story: (n: string, count: number, night: boolean, withCount = true) => {
      const copy = statsMessages.year.story;
      if (!withCount) return night ? copy.withoutCount.afterDark : '';
      return night ? copy.withCount.afterDark(count, { count: n }) : copy.withCount.anyTime(count, { count: n });
    },
    /** The hour goes where the bar is, so it can be bold. */
    departs: 'Usually departs at |.',
    tagline: 'downloads almost any link',
  },
  board: {
    title: 'Nerd details', button: 'Departure board', sub: 'Raw numbers for this range',
    head: { platform: 'Platform', number: 'Number' },
    p1: 'Platform 1 · Torrents', p2: 'Platform 2 · Network', p3: 'Platform 3 · Reliability', p4: 'Platform 4 · Time',
    downloaded: 'Downloaded', uploaded: 'Uploaded', ratio: 'Share ratio',
    wifi: 'Over Wi-Fi', mobile: 'Over mobile data', boost: 'Boost mode mobile bytes', debrid: 'Through debrid',
    firstTry: 'Finished first try', retried: 'Retried', failed: 'Failed', cancelled: 'Canceled',
    downloading: 'Downloading', avgWait: 'Average wait to finish', kept: 'Records kept',
  },
  tabsLabel: 'Range',
  prev: { week: 'Previous week', month: 'Previous month', year: 'Previous year' },
  next: { week: 'Next week', month: 'Next month', year: 'Next year' },
  footer: 'Stats stay on this phone.',
  menu: { title: 'Stats options', label: 'More options', shareCard: 'Share year card', keepsLabel: 'What Stats keeps' },
  privacy: {
    title: 'What Stats keeps',
    rows: { title: 'One row per finished download', keep: '1 year', what: 'Size, time, Wi-Fi and mobile bytes, retries, kind, file name, where it came from, site name (host only), format, length.' },
    days: { title: 'Daily totals', keep: 'Until you forget them', what: 'Bytes, finished, failed, time spent, ads and trackers blocked (overall only).' },
    months: { title: 'Monthly totals', keep: 'Until you forget them', what: 'Rows older than 1 year are folded in here.' },
    names: 'File names stay on this phone. They never go on the shared ticket.',
    never: 'Never kept: page addresses, page titles, search words.',
    backup: 'Stats, new data included, go in a backup when you tick them.',
    forget: 'Forget history', close: 'Close',
    keep: 'Keep stats', keepOn: 'New downloads are counted on this phone.', keepOff: "Off: nothing new is counted. What's kept stays until you forget it.",
  },
  forget: {
    title: 'Forget Stats history?',
    body: "This removes every recorded download, day and month. Your downloaded files stay. This can't be undone.",
    confirm: 'Forget history', cancel: 'Cancel',
  },
  off: { title: 'Stats are off', body: "Maglev isn't keeping stats right now.", turnOn: 'Turn on stats', card: 'Turn on stats to see your downloads here. Nothing is recorded while they are off.' },
  failedRead: { title: "Stats couldn't be read", body: 'Try again later.' },
} as const);

// region photos
/**
 * Photo, the third choice beside Video and Audio for a post with photos (Instagram): on Download options, and on the
 * Quick card (share/QuickShareText.kt holds the card's words; scripts/test-video-sites.js keeps them equal).
 */
export const photoCopy = defineCopy('photo', {
  label: 'Photo',
  listLabel: 'Photos',
  row: (position: number) => photoMessages.row({ position }),
  size: (width: number | null, height: number | null) => (width && height ? photoMessages.size.withDimensions({ width, height }) : photoMessages.size.fullSize),
  one: (width: number | null, height: number | null) => (width && height ? photoMessages.one.withDimensions({ width, height }) : photoMessages.one.fullSize),
  youllGetOne: (width: number | null, height: number | null) => (width && height ? photoMessages.youllGetOne.withDimensions({ width, height }) : photoMessages.youllGetOne.fullSize),
  youllGetSome: (n: number) => photoMessages.youllGetSome(n),
  oneByOne: 'Full size, saved one after another.',
  picked: (k: number, n: number) => photoMessages.picked({ k, n }),
  /** A preview tile's name: its place among the post's photos (or videos) and how many there are. */
  tileName: (kind: 'photo' | 'video', place: number, count: number) => (kind === 'photo' ? photoMessages.tileName.photo({ place, count }) : photoMessages.tileName.video({ place, count })),
  /** A tile's state, said after its name - "Photo 3 of 6, ticked". */
  ticked: 'ticked',
  notTicked: 'not ticked',
  pickAll: 'Select all',
  enlarge: (name: string) => photoMessages.enlarge({ name }),
  noPreview: 'No preview',
  loadingPhoto: 'Loading photo…',
  loadFailed: "Couldn't load this photo. Close and tap it again to retry.",
  unknownVideo: "This video is unavailable.",
  changed: 'The selection changed. Check your picks and tap Download again.',
  clearAll: 'Clear all',
  pickOne: 'Pick at least one photo.',
  /** The file names of a carousel: the name you type, then each photo's place in the post. */
  namesHint: (ext: string) => photoMessages.namesHint({ ext }),
  /** All: a post with photos and videos, every item saved, photos as photos and videos as video. Where such a post opens. */
  allLabel: 'All',
  itemsLabel: 'Photos and videos',
  videoRow: (position: number) => photoMessages.videoRow({ position }),
  youllGetItems: (photos: number, videos: number) => {
    const copy = photoMessages.youllGetItems;
    if (photos === 0) return copy.videosOnly(videos);
    if (videos === 0) return copy.photosOnly(photos);
    return photos === 1 ? copy.onePhoto(videos) : copy.severalPhotos(videos, { photos });
  },
  allOneByOne: (quality: string) =>
    (quality === 'best' ? photoMessages.allOneByOne.best : photoMessages.allOneByOne.limitedQuality({ quality })),
  itemNamesHint: 'Each photo and video gets its place in the post as its number.',
  pickOneItem: 'Pick at least one photo or video.',
} as const);
// endregion photos
// region snapchat
/**
 * Snapchat's read errors. Its reader breaks whenever Snapchat changes its pages and catches up when the video reader
 * updates itself, so the message says to come back later rather than to try again or open the browser. Kotlin's
 * `VideoSites` and `QuickShareText` hold the same words; scripts/test-video-sites.js keeps them equal.
 */
export const snapchatCopy = defineCopy('snapchat', {
  downTitle: 'Try Snapchat again later',
  down: "Snapchat isn't working right now. Maglev updates its video reader on its own, so try again later.",
  storyTitle: "Maglev can't save this from Snapchat",
  story: "Snapchat stories and profiles can't be saved.",
} as const);
// endregion snapchat

// region quick share
/** The card that floats over the app you shared from. Mirrored in share/QuickShareText.kt; scripts/test-quick-share.js keeps them equal. */
export const quickShareCopy = defineCopy('quickShare', {
  setting: {
    title: 'Start shared links right away',
    subtitle: 'Magnets, torrent files and file links from other apps start at once, with all their files. With a default debrid service, magnets go there instead. Web pages still ask.',
  },
  gettingDetails: 'Getting details…',
  magnetName: 'Magnet link',
  torrentName: 'Torrent file',
  adding: 'Adding…',
  sizeUnknown: 'Size unknown',
  savesTo: 'Saves to',
  download: 'Download',
  downloadAnyway: 'Add anyway',
  openInMaglev: 'Open in Maglev',
  freeUpSpace: 'Free up space',
  findVideos: 'Find media on this page',
  close: 'Close',
  webPage: 'This is a web page, not a file',
  /** A link whose name doesn't say what it is, while the card asks its server (at most 5 s). */
  checking: 'Checking the link…',
  /** The server answered 429 or 503 when the card asked what the link is. */
  serverBusy: 'The server is busy',
  /** The card got no usable answer (no network, an error, or 5 s passed). It is not a claim that the link is a page. */
  couldNotCheck: "Couldn't check this link",
  tryAgain: 'Try again',
  /** A cloud share link with no file behind it (a folder, a private or deleted file): opens Add a link. */
  pasteAnother: 'Paste another link',
  /** The server refused a signed link whose own date has passed. Add a link shows the same words. */
  linkExpired: 'Link expired',
  linkExpiredBody: 'This link has stopped working. Open the page it came from and copy a new link.',
  noLink: 'No link in what you shared',
  copyDetails: 'Copy details',
  detailsCopied: 'Copied. Paste it into your bug report.',
  alreadyIn: 'Already in Maglev',
  /** Add to queue: the same add, paused. Mirrored in share/QuickShareText.kt. */
  addToQueue: 'Add to queue',
  addedToQueue: 'Added to queue',
  addingToQueue: 'Adding to queue',
  added: 'Added to Maglev',
  repair: 'Restore torrent details',
  repairNote: 'Your folder and file choices stay the same.',
  repaired: 'Torrent details restored.',
  addedServiceLater: 'Added to Maglev. It starts when you open the app.',
  couldNotAdd: "Couldn't add that. Try again.",
  /** A magnet sent to the default debrid service without the card. The service gets it a few seconds later, so this
   * says it is on its way, not that it arrived. Mirrored in share/QuickShareText.kt sendingTo. */
  sendingTo: (service: string) => quickShareMessages.sendingTo({ service }),
  engineFailed: "Maglev couldn't start. Open the app and try again.",
  /** The low-space line. Same wording as freeUpLine in utils/admissionCopy.ts; mirrored in QuickShareText.kt notEnoughSpace. */
  notEnoughSpace: (shortfall: string, othersPending: boolean) =>
    (othersPending ? quickShareMessages.notEnoughSpace.otherDownloads({ shortfall }) : quickShareMessages.notEnoughSpace.noOtherDownloads({ shortfall })),
  /** Mirrored in share/QuickShareText.kt someKept. */
  someKept: (kept: number, total: number) => quickShareMessages.someKept({ kept, total }),
  /**
   * The bar a share shows with Download right away on (share/QuickShareBar.kt): "Adding to Maglev" with Undo and Open,
   * its muted line is the site and what will be saved (`video.upTo`, the audio format), never a claim about the video.
   */
  bar: {
    startsLater: 'It starts when you open the app.',
    already: 'Already adding this link',
    cancelled: 'Canceled',
    undo: 'Undo',
    open: 'Open',
  },
  /** The Quick card for a video link (share/QuickVideoFlow.kt) and its background job's notices (VideoJobs.kt). */
  video: {
    experimental: 'Experimental',
    readingVideo: 'Reading the video…',
    lookingForVideo: 'Looking for a video on this page…',
    /** Before the read of a post or an unknown page, which can hold photos, a video or sound. */
    readingMedia: 'Reading the media…',
    lookingForMedia: 'Looking for media on this page…',
    readingPlaylist: 'Reading the playlist…',
    stillReading: 'Still reading. Some sites take a while.',
    downloadAfterRead: "Download saves it as soon as it's read.",
    gettingReady: 'Getting video support ready…',
    moreOptions: 'More options',
    pickQuality: 'Pick a quality',
    readThisVideo: 'Read this video',
    pageLinkTitle: 'A link to a video page',
    lookForMedia: 'Look for media',
    pageMediaTitle: 'A page that may have media',
    /** The left half of the switch while a post or an unknown page is read. */
    media: 'Media',
    partOfPlaylist: 'Part of a playlist',
    getPlaylist: 'Get the playlist',
    chooseVideos: 'Choose videos',
    openInBrowser: 'Browser',
    updateNow: 'Update now',
    addingToMaglev: 'Adding to Maglev',
    slowTitle: 'This site is taking too long',
    slowBody: "Maglev keeps trying for a little longer. You can also open it in Maglev's browser.",
    playlistTitle: 'This link is a playlist',
    playlistBody: 'Choose which videos to download.',
    tooLongBody: "Try again, or open it in Maglev's browser.",
    noSpaceTitle: 'Not enough space for this download',
    alreadyBody: "It's in Transfers.",
    /** A background job whose add the engine refused because the download folder can't be written. */
    storageTitle: "Maglev can't save to your download folder",
    storageBody: 'Pick the folder again in Storage settings.',
    openStorage: 'Storage settings',
    show: 'Show',
    /** Under the quality chips when Download right away is on and Video quality is Ask each time; Change opens the setting. */
    askHint: 'You chose Ask each time for video quality. To download without this card, pick a quality in Settings › Video sites.',
    change: 'Change',
    /** Under the title when Download right away is on but notifications are off, so the card opened. */
    needsNotifications: 'Download right away needs notifications. Turn them on in Settings.',
    upTo: (quality: string) => quickShareMessages.video.upTo({ quality: quality === '720p' ? '720p' : '1080p' }),
    videosAndPhotos: (quality: string) => quickShareMessages.video.videosAndPhotos({ quality: quality === '720p' ? '720p' : '1080p' }),
    postVideos: (n: number) => quickShareMessages.video.postVideos({ n }),
    tooLong: (host: string) => quickShareMessages.video.tooLong({ host }),
    freeUp: (size: string) => quickShareMessages.video.freeUp({ size }),
    /** Error titles, banner style. The bodies are VIDEO_SITE_MESSAGES' wording. */
    errorTitles: {
      SITE_NOT_SUPPORTED: 'No media Maglev can save here',
      SITE_STREAM_ONLY: "Save this one from Maglev's browser",
      SITE_NO_FORMAT: "Maglev can't save this video",
      SITE_PROTECTED: 'This video is locked',
      SITE_UNAVAILABLE: "This video isn't available",
      SITE_NEEDS_LOGIN: 'Needs your account',
      SITE_SIGN_IN_REFUSED: "Your account can't watch this",
      SITE_BLOCKED_WITH_SIGN_IN: 'YouTube blocked it',
      SITE_RATE_LIMITED: 'Too many downloads for now',
      SITE_MAY_NEED_LOGIN: 'May need your account',
      SIGN_IN_PRIVATE: 'Private browsing is on',
      SIGN_IN_BROWSER_UNSUPPORTED: "Can't use Maglev's browser",
      SIGN_IN_MISSING: 'Needs your account',
      /** `SIGN_IN_MISSING` from your cookies file. */
      SIGN_IN_MISSING_FILE: 'Not in your cookies file',
      SIGN_IN_FILE_UNREADABLE: 'Import your cookies file again',
      SIGN_IN_UNAVAILABLE: "Couldn't use your account",
      SITE_NO_VIDEO: 'No media here',
      SITE_SNAPCHAT_DOWN: snapchatCopy.downTitle,
      SITE_SNAPCHAT_STORY: snapchatCopy.storyTitle,
      STREAM_LIVE: 'This is a live stream',
      SITE_UPCOMING: "This video hasn't started yet",
      NETWORK: "You're offline",
      VIDEO_SITES_OUTDATED: 'Video support needs an update',
      SITE_RESTORE_PENDING: 'Restart Maglev',
      SITE_READER_FAILED: "Video reader couldn't start",
      SITE_JS_ENGINE_FAILED: "Can't read YouTube on this phone",
      SITE_BLOCKS_READER: 'This site is blocking Maglev',
      PLAYLIST_EMPTY: 'Nothing to download in this playlist',
      LAN_ADDRESS: 'This address is on your own network',
      SITE_FAILED: "Couldn't read this video",
    },
  },
} as const);
// endregion quick share

// region watch
/** Watch for a title. Screens: Settings > Watches, the Watch button on Search. */
export const watchCopy = defineCopy('watch', {
  title: 'Watches',
  rowTitle: 'Watches',
  rowValue: (n: number) => (n === 0 ? watchMessages.rowValue.none : watchMessages.rowValue.some(n)),
  intro: 'Get told when a new copy of a title shows up.',
  emptyTitle: 'Not watching anything',
  empty: 'Search for a title and tap Watch.',
  watchButton: 'Watch',
  watchHint: 'Watch this search',
  watching: (q: string) => watchMessages.watching({ q }),
  watchingBody: 'You will get a notification when a new copy shows up. Change it in Settings, Watches.',
  capNotice: 'You can watch up to 20 titles. Delete one first.',
  alreadyNotice: 'You are already watching that.',
  mobileData: 'Use mobile data',
  mobileDataHint: 'Off means Wi-Fi only.',
  pause: 'Pause',
  resume: 'Resume',
  paused: 'Paused',
  delete: 'Delete',
  deleteTitle: 'Delete this watch?',
  deleteBody: 'You will stop getting notifications for it.',
  lastNew: (name: string) => watchMessages.lastNew({ name }),
  noneNew: 'Nothing new yet',
  every: 'Check every',
  backgroundNote: 'Checks can run a little late. Force-stopping Maglev pauses them.',
  riskyRow: 'Download from risky sources',
  riskyHint: 'Off: a copy found only on a risky source opens in Search first, with its warning.',
  riskyHintNoWarnings: 'Turn on "Warn about risky sources" in Settings, Search sources first.',
  /** The Add screen banner for a copy a watch found only on risky sources. Same words as the Search row. */
  riskyBanner: (names: string) => watchMessages.riskyBanner({ names }),
} as const);
// endregion watch

// region updates
/** In-app updates and Report a bug. Screens: Settings > About. */
export const updateCopy = defineCopy('update', {
  versionBadge: 'Update available',
  check: {
    title: 'Check for updates',
    checking: 'Checking…',
    upToDate: "You're up to date",
    failed: "Couldn't check. Try again.",
    /** GitHub's rate limit, and github.com's own address couldn't answer either. `time` is local, like 14:20. */
    busy: (time: string | null) => (time ? updateMessages.check.busy.withTime({ time }) : updateMessages.check.busy.later),
    unverified: "Couldn't verify the update information",
    noKey: "This build can't check for updates",
  },
  /** The newest release needs a newer Android than this phone has. */
  newerAndroid: (version: string, needs: string, stays: string, here: string) =>
    updateMessages.newerAndroid({ version, needs, stays, here }),
  /** Settings > Updates: the manual check that reads GitHub's tags and digests, not the signed update information. */
  unsigned: {
    title: 'Check for updates another way',
    subtitle: 'Use this only if the usual check fails. Maglev will ask first.',
    dialogTitle: 'Check without the signature?',
    dialogBody:
      "Maglev normally offers only releases whose update information is signed. This check reads GitHub's release list instead. Maglev and Android still check that the file is ours and newer before it installs. It won't install on its own, and nothing it finds is remembered.",
    confirm: 'Check GitHub',
    cancel: 'Cancel',
  },
  available: (version: string) => updateMessages.available({ version }),
  managedBy: (by: 'fdroid' | 'obtainium' | 'play' | 'accrescent' | 'store') => updateMessages.managedBy[by] ?? updateMessages.managedBy.play,
  updatesRow: { title: 'Updates', autoCheck: 'Check automatically', autoCheckHint: 'Once a day, Maglev asks GitHub for the latest version.' },
  modes: [
    { value: 'ask', title: 'Tell me', description: 'Get a notification when a new version is out.' },
    { value: 'download', title: 'Download on Wi-Fi, then ask', description: 'The file downloads on Wi-Fi. You choose when to install.' },
    { value: 'auto', title: 'Install automatically', description: 'Downloads on Wi-Fi, then installs when nothing is transferring.' },
  ],
  card: {
    title: (version: string) => updateMessages.card.title({ version }),
    whatsNew: "What's new",
    noNotes: 'No release notes.',
    download: 'Download',
    unsigned: "Found without the update signature. Maglev still checks the file before it installs, and you'll confirm the install.",
    later: 'Later',
    openNetwork: 'Open network settings',
    skip: 'Skip this version',
    checkAgain: 'Check again',
    stillNewest: 'This is still the newest version.',
    checkAgainFailed: "Couldn't check. Try again later.",
    install: 'Install',
    retry: 'Try again',
    allowInstalls: 'Allow installs',
    downloading: 'Downloading',
    waitingForWifi: 'Waiting for Wi-Fi',
    /** A tapped Download while Wi-Fi only is on and the phone is on mobile data. */
    waitingForWifiRule: 'Waiting for Wi-Fi. Wi-Fi only is on in Settings → Network.',
    installing: 'Installing',
    confirmTitle: 'Confirm install',
    confirm: 'Confirm on the screen Android shows.',
    downloadFailedTitle: "Couldn't download update",
    installFailedTitle: "Couldn't install update",
    needsPermissionTitle: 'Install permission needed',
    installStalledTitle: "Install didn't finish",
    ready: (version: string) => updateMessages.card.ready({ version }),
  },
  /** Two-sentence status lines on the card; they name the setting and the way out, so they run past the notice length. */
  blockedBy: {
    wifi: 'Wi-Fi only is on, so this waits for Wi-Fi. Connect to Wi-Fi, or change it in Settings → Network.',
    vpn: 'VPN only is on, so this waits for a VPN. Turn on your VPN, or change it in Settings → Network.',
  },
  /** Why a file failed its checks, one short line under the notice. The keys are the engine's reason strings. */
  refusals: {
    'missing file': 'The download was damaged.',
    'size mismatch': 'The download was damaged.',
    'sha256 mismatch': 'The download was damaged.',
    'unreadable package': 'The download was damaged.',
    'installed app unreadable': "Maglev couldn't read the installed app.",
    'installed signer unreadable': "Maglev couldn't read the installed app.",
    'not a release copy': "This copy of Maglev can't update itself. Install the release from GitHub.",
    'wrong package': "It isn't a Maglev update.",
    'different signer': "It wasn't signed by Maglev.",
    'signer unreadable': "It wasn't signed by Maglev.",
    "versionCode not the manifest's": "It doesn't match the release that was announced.",
    "versionCode not the tag's": "It doesn't match the release that was announced.",
    pulled: 'This release was withdrawn.',
    'not newer': "It isn't newer than this version.",
    'needs a newer Android': 'It needs a newer version of Android.',
    "no code for this phone's ABI": "It isn't built for this phone.",
    'too large': "It's too large.",
    'unexpected address': 'It came from an unexpected address.',
  } as Record<string, string>,
  notices: {
    invalid: "This update didn't pass Maglev's checks, so it wasn't installed.",
    needsPermission: 'To install updates, allow Maglev to install apps.',
    restartWarning: 'Maglev closes to install. Tap the notice to open it again.',    downloadFailed: "Couldn't download the update. Try again.",
    blocked: "Can't download right now. Check your connection, then try again.",
    storageFull: "There isn't enough space for the update.",
    installFailed: "Android didn't install the update. Try again.",
    cantInstallHere: "This update can't install on this phone.",
    notOffered: 'This update is no longer offered. Checking again.',
    androidBlocked: 'Android blocked the update. Tap to try again.',
    checkFirst: "Couldn't check the update again. Try again later.",
    checkFirstAt: (time: string) => updateMessages.notices.checkFirstAt({ time }),
    /** The install never reported back, so the file is still here and Install tries again. */
    installDidntFinish: "The install didn't finish. Tap Install to try again.",
  },
  hints: {
    firstUpdate: 'Android asks you to confirm the first update. After that, updates can install on their own.',
  },
  /** A copy signed with another key than the releases: Android refuses every update over it. */
  foreign: {
    body: "This copy of Maglev was built by someone else, so it can't update itself. Install the version from GitHub once, and updates work from then on.",
    button: 'Open GitHub',
    devBuild: "This is a debug build, so it doesn't update itself.",
  },
  report: {
    title: 'Report a bug',
    subtitle: 'Opens GitHub',
  },
} as const);
// endregion updates

// region self-updating lists
export const listsCopy = defineCopy('lists', {
  autoUpdate: 'Update lists automatically',
  checkNow: 'Check now',
  checking: 'Checking',
  adList: {
    title: 'Filter lists',
    updated: (when: string) => listsMessages.adList.updated({ when }),
  },
  sources: {
    title: 'Search sources and trackers',
    updated: (when: string) => listsMessages.sources.updated({ when }),
    /** After a check that found the list current or applied a new one. */
    checked: (when: string) => listsMessages.sources.checked({ when }),
    builtIn: 'Built in',
  },
  /** Short results shown in the row value. */
  values: {
    upToDate: 'Up to date',
    updated: 'Updated',
    updatedSources: (n: number | string) => listsMessages.values.updatedSources({ n }),
    failed: "Couldn't check. Try again.",
  },
  /** Sentences shown under a row. */
  hints: {
    autoUpdateSubtitle: 'Filter lists, search sources and trackers, once a day.',
    rejected: "The list didn't pass Maglev's checks, so it wasn't used.",
    blocked: 'Your network settings block this download right now.',
    noBrowser: "The browser can't open on this phone, so the ad lists aren't used.",
  },
  providers: {
    turnedOff: 'Turned off by Maglev',
    turnedOffWithNote: (note: string) => listsMessages.providers.turnedOffWithNote({ note }),
  },
  browser: {
    upToDate: 'The block list is already up to date.',
  },
} as const);
// endregion self-updating lists

// region browser find and text size
export const findCopy = defineCopy('find', {
  menuRow: 'Find in page',
  placeholder: 'Find in page',
  noMatches: 'No matches',
  count: (n: number | string, total: number | string) => findMessages.count({ n, total }),
  matchLabel: (n: number | string, total: number | string) => findMessages.matchLabel({ n, total }),
  previous: 'Previous match',
  next: 'Next match',
  close: 'Close find',
} as const);

export const textSizeCopy = defineCopy('textSize', {
  menuRow: 'Text size',
  title: 'Text size',
  settingsLabel: 'Text size',
  value: (percent: number | string) => textSizeMessages.value({ percent }),
  smaller: 'Smaller text',
  larger: 'Larger text',
  reset: 'Reset',
} as const);
// endregion browser find and text size

// region long names: a transfer's whole name on its detail screen and above the selection bar
export const longNameCopy = defineCopy('longName', {
  more: 'Show more',
  less: 'Show less',
} as const);
// endregion long names

export const remindersCopy = defineCopy('reminders', {
  problemTitle: 'Check reminder settings',

  title: 'Want occasional reminders?',
  choose: 'Occasional reminders',
  body: 'Tips, updates and ways to support Maglev. At most once every 14 days. Download alerts stay the same.',
  settingsBody: 'Occasional tips, updates and ways to support Maglev.',
  stop: 'Choose “Not now” twice in a row to stop reminders for good.',
  locked: 'Off · Locked. You chose “Not now” twice. Reminders have stopped for good.',
  blocked: 'Android has blocked these reminders.',
  unavailable: 'Couldn’t check reminders. Try again.',
  failed: 'Couldn’t save your choice. Try again.',
} as const);

// region subtitle settings. Strings shared with the sheet live in utils/subtitles/copy.ts.
export const subtitleSettingsCopy = defineCopy('subtitleSettings', {
  languages: {
    title: 'Languages',
    caption: 'First on the list wins. Empty follows your phone.',
    yours: 'Your languages',
    all: 'All languages',
    search: 'Search languages',
    followsPhone: 'Follows your phone until you pick a language.',
    noMatchTitle: 'No language found',
    noMatch: (query: string) => subtitleSettingsMessages.languages.noMatch({ query }),
    moveUp: (name: string) => subtitleSettingsMessages.languages.moveUp({ name }),
    moveDown: (name: string) => subtitleSettingsMessages.languages.moveDown({ name }),
    remove: (name: string) => subtitleSettingsMessages.languages.remove({ name }),
  },
  hearing: {
    title: 'Hearing impaired',
    caption: 'Subtitles that also describe sounds. Show both lists them next to the others.',
  },
  sources: {
    title: 'Subtitle sources',
    pageTitle: 'Subtitle sources',
    caption: 'Maglev asks the sources you turn on when you tap Find subtitles.',
    empty: 'No sources yet',
    emptyBody: 'Sources arrive with app and list updates.',
    on: (n: number) => subtitleSettingsMessages.sources.on({ n }),
    off: 'Off',
    nothingOnTitle: 'No sources on',
    nothingOn: 'Turn on a source below.',
    footer: "Maglev doesn't host any subtitles. Sources are third-party websites.",
    listLine: (when: string) => subtitleSettingsMessages.sources.listLine({ when }),
    toggle: (name: string) => subtitleSettingsMessages.sources.toggle({ name }),
    matchesBy: 'Finds subtitles',
    spokenLanguages: 'Languages',
    website: 'Website',
  },
  account: {
    title: 'OpenSubtitles account',
    subtitle: 'Sign in to raise your daily limit',
  },
  opensubtitles: {
    addTitle: 'Add OpenSubtitles',
    addSubtitle: 'Needs a free API key',
    title: 'OpenSubtitles',
    pageTitle: 'OpenSubtitles',
    enableTitle: 'Use OpenSubtitles',
    enableSubtitle: 'Searches by file fingerprint and title',
    enableNeedKey: 'Add an API key below first',
    keySection: 'API key',
    keyHelp: 'Create a free key under API Consumers on opensubtitles.com. Kept in secure storage.',
    testAndSave: 'Test & save key',
    recheck: 'Re-check',
    removeKey: 'Remove key',
    testing: 'Testing',
    accountSection: 'Account',
    modeKeyOnly: 'Key only · 5/day',
    modeAccount: 'Free account · 20/day',
    anonNote: 'Without signing in, you get 5 downloads a day.',
    passwordNote: 'Exchanged once for a 24-hour token. Your password is never saved.',
    signIn: 'Sign in',
    signingIn: 'Signing in',
    signOut: 'Sign out',
    quotaSection: "Today's allowance",
    useForAutoTitle: 'Use for automatic subtitles',
    useForAutoSubtitle: 'Downloads exact matches up to your daily limit.',
    privacyCaption:
      'Searching sends file names and a 64 KB fingerprint of finished videos to OpenSubtitles. Typed names never send a fingerprint.',
    banners: {
      rejectedTitle: "OpenSubtitles didn't accept this key",
      rejectedBody: 'Paste it again or make a new consumer key on opensubtitles.com.',
      badCredentialsTitle: "Couldn't sign in",
      badCredentialsBody: 'Check your OpenSubtitles username and password and try again.',
      exhaustedTitle: "You've used today's OpenSubtitles downloads",
      exhaustedBody: (time: string) => subtitleSettingsMessages.opensubtitles.banners.exhaustedBody({ time }),
      offlineTitle: "Couldn't reach OpenSubtitles",
      offlineBody: 'Check your connection, then test again.',
      tokenExpiredTitle: 'OpenSubtitles sign-in expired',
      tokenExpiredBody: 'Sign in again to use your 20 daily downloads.',
      saveFailedTitle: "Couldn't save the key on this phone",
      saveFailedBody: 'Try again.',
    },
    sheet: {
      rejectedTitle: "OpenSubtitles didn't accept this key",
      quotaUsedUp: (time: string) => subtitleSettingsMessages.opensubtitles.sheet.quotaUsedUp({ time }),
      openSettings: 'Open settings',
      quotaLeft: (remaining: number, limit: number) => subtitleSettingsMessages.opensubtitles.sheet.quotaLeft({ remaining, limit }),
    },
  },
} as const, ['opensubtitles.title', 'opensubtitles.pageTitle']);
// endregion subtitle settings

// region new-feature highlight
export const highlightCopy = defineCopy('highlight', {
  notNow: 'Not now',
  allNotes: 'All release notes',
  footer: 'You can turn these off in Settings → Updates',
  settingTitle: 'Show new features after updates',
  settingSubtitle: 'A short card after a big update.',
} as const);
// endregion new-feature highlight

// region network advanced
/** app/settings/network.tsx, app/settings/network-advanced.tsx, components/settings/NetworkRestartBanner.tsx, utils/networkStatus.ts */
export const networkAdvancedCopy = defineCopy('networkAdvanced', {
  rowTitle: 'Advanced',
  rowSubtitle: 'SOCKS5 proxy, port, encryption, peer discovery and blocked addresses.',
  pageTitle: 'Advanced network',
  restartTitle: 'Restart the downloader to apply these changes',
  restartAction: 'Restart',
  restarting: 'Restarting\u2026',
  restarted: 'The downloader restarted.',
  restartFailed: "Couldn't restart the downloader. Try again.",
  noFile: 'No file chosen',
  unreadable: "Couldn't read the block list",
  rules: (count: number) => networkAdvancedMessages.rules(count),
  // Peer connection encryption. Each choice says what it costs; the note is true for all three.
  encryptionTitle: 'Encrypt peer connections',
  encryptionPrefer: 'When possible',
  encryptionPreferDetail: 'Encrypts when the other side can. Unencrypted connections can still be spotted.',
  encryptionRequire: 'Always',
  encryptionRequireDetail: "Skips peers that can't encrypt. Some torrents may find no one.",
  encryptionOff: 'Off',
  encryptionOffDetail: "Never encrypts. Some peers won't connect.",
  encryptionCaption: 'Makes torrent traffic harder for your provider to spot.',
  encryptionNote: "It doesn't hide what you download or your address from peers. Use a VPN for that.",
} as const);
// endregion network advanced

// region boost
/** components/settings/BoostCard.tsx, components/transfers/BoostStrip.tsx, components/transfers/DownloadStats.tsx. The notification's words live in Kotlin. */
export const networkCopy = defineCopy('network', {
  boost: {
    header: 'Boost mode',
    title: 'Boost mode',
    subtitle: 'Use Wi-Fi and mobile data together for faster downloads.',
    caption: 'Uses more battery. Stops at your limit, while roaming and on a VPN.',
    limitLabel: 'Mobile data limit',
    noLimit: 'No limit',
    limitRange: 'Pick between 50 MB and 1 TB.',
    limitAmountLabel: 'Mobile data limit amount',
    limitUnitLabel: (unit: string) => networkMessages.boost.limitUnitLabel({ unit }),
    periodLabel: 'Count data used',
    perDay: 'Per day',
    perMonth: 'Per month',
    monthStartTitle: 'Month starts on',
    monthStartSheetTitle: 'Month starts on',
    monthStartSheetBody: 'The day your plan renews, from 1 to 31.',
    monthStartInvalid: 'Enter a whole number from 1 to 31.',
    chargingTitle: 'Only while charging',
    chargingSubtitle: 'Boost mode pauses when the phone is not charging.',
    usedDay: 'Used today',
    usedMonth: 'Used this month',
    reset: 'Reset count',
    disabledVpnOnly: "Boost mode can't run while Only download over a VPN is on.",
    disabledProxy: "Boost mode can't run while a proxy is set.",
    disabledWifiOnly: "Boost mode can't run while Wi-Fi only is on.",
    sheetTitle: 'Turn on Boost mode?',
    sheetBody: 'Boost mode uses your mobile data and more battery while it runs. It stops at your limit if you set one, while roaming, and while a VPN is on.',
    sheetNote: 'Some sites only work on one connection. Those stay on Wi-Fi.',
    sheetConfirm: 'Turn on',
    sheetCancel: 'Cancel',
    stripOn: 'Boost mode on',
    stripStarting: 'Boost mode is starting',
    stripWaiting: 'Waiting for mobile data',
    stripUnavailable: "Mobile data isn't available",
    stripUnavailableLine: 'Turn on mobile data for Boost mode.',
    stripMobileFailing: "Mobile data isn't reaching the server",
    stripMobileFailingLine: 'Wi-Fi carries on. Boost mode keeps trying.',
    stripPaused: 'Boost mode paused',
    stripLimitDay: (size: string) => networkMessages.boost.stripLimitDay({ size }),
    stripLimitMonth: (size: string) => networkMessages.boost.stripLimitMonth({ size }),
    stripVpn: 'Boost mode is off while a VPN is on',
    stripVpnLine: 'Your VPN keeps your address hidden.',
    stripRoaming: 'Boost mode is off while roaming',
    stripHot: (tempC: number | null) => (tempC === null ? networkMessages.boost.stripHot.unknownTemperature : networkMessages.boost.stripHot.withTemperature({ tempC })),
    stripBatterySaver: 'Battery saver is on.',
    stripCharging: 'Boost mode runs only while charging.',
    stripDataSaver: 'Boost mode is off',
    stripDataSaverLine: 'Data Saver is on for Maglev.',
    stop: 'Stop',
    changeLimit: 'Change limit',
    openSettings: 'Open settings',
    onMobileData: 'on mobile data',
    connectionsOnMobile: (n: number) => networkMessages.boost.connectionsOnMobile({ n }),
    oneConnection: 'This site works on one connection, so it stays on Wi-Fi.',
  },
} as const);
// endregion boost

/** The browser's ⋮ page menu: icon-row labels and the Site settings row. */
export const pageMenuCopy = defineCopy('pageMenu', {
  forward: 'Forward',
  /** The icon row's Found: opens the found-files list, with the count once something is found. */
  files: (n: number) => (n > 0 ? pageMenuMessages.files.found({ n }) : pageMenuMessages.files.empty),
  /** The icon row's switch for "Blocking on this site", lit while it is on. */
  blockAds: 'Block ads',
  reload: 'Reload',
  stop: 'Stop',
  bookmark: 'Bookmark',
  share: 'Share',
  desktopSite: 'Desktop site',
  savePdf: 'Save as PDF',
  /** One site's exception to "Block cookies from other sites". The page menu and Site settings show the same row. */
  siteCookies: 'Allow cookies from other sites',
  siteCookiesOff: "Off. Turn on if a player or sign-in here doesn't work.",
  siteCookiesOn: (site: string) => pageMenuMessages.siteCookiesOn({ site }),
  siteSettings: 'Site settings',
  browserSettings: 'Browser settings',
  closeBrowser: 'Close browser',
  adsBlocked: 'Blocking on',
  adsAllowed: 'Blocking off',
  /** "Reload without blocking": this visit only. */
  reloadWithout: 'Reload without blocking',
  reloadWithoutLine: 'For when this page looks broken.',
  reloadWith: 'Reload with blocking',
  reloadWithLine: 'Blocking is off for this visit.',
  /** The note at the bottom of an exempt page. */
  visitOff: 'Blocking is off for this visit',
  visitOn: 'Turn it back on',
  popupsSummary: (mode: 'Ask' | 'Allow' | 'Block') => pageMenuMessages.popupsSummary({ mode }),
  blockedHere: (n: number | string) => pageMenuMessages.blockedHere({ n }),
} as const);

/** The Site settings sheet: opens from the ⋮ menu and from the padlock in the address bar. */
export const siteSheetCopy = defineCopy('siteSheet', {
  title: 'Site settings',
  secure: 'Secure connection',
  notSecure: 'Not secure',
  adsSection: 'Ads and trackers',
  adsToggle: 'Blocking on this site',
  adsOff: 'Off. Ads and trackers load here.',
  cookiesSection: 'Cookies',
  popupsSection: 'Pop-ups and redirects',
  blockedOnPage: (n: number | string) => siteSheetMessages.blockedOnPage({ n }),
  ask: 'Ask',
  allow: 'Allow',
  block: 'Block',
  askHint: 'A card asks before a pop-up opens.',
  allowHint: 'Pop-ups from this site open in a new tab.',
  blockHint: 'Pop-ups from this site never open.',
  redirectToggle: 'Block automatic redirects',
  redirectHint: 'Stops this site from moving you to another site by itself.',
  redirectBlocked: 'Redirect blocked',
  redirectChoices: 'Blocked redirects',
  redirectUnavailable: 'Opening again is unavailable',
  redirectFrom: (host: string) => siteSheetMessages.redirectFrom({ host }),
  redirectOpenOnce: 'Open once',
  redirectApp: 'Another app',
  clear: 'Clear data for this site',
  padlockLabel: 'Site settings',
} as const);

/**
 * The browser's blocked page: a filter list blocks the whole address (a scam site, a tracking redirect), or the first
 * filter engine never came. What was stopped, why in one plain sentence, and two ways out.
 */
export const blockedPageCopy = defineCopy('blockedPage', {
  siteTitle: 'Maglev stopped this site',
  linkTitle: 'Maglev stopped this link',
  /** Lists of trackers: the page is a tracking link on the way somewhere else. */
  trackerBody: (host: string, list: string) => blockedPageMessages.trackerBody({ host, list }),
  scamBody: (host: string, list: string) => blockedPageMessages.scamBody({ host, list }),
  adBody: (host: string, list: string) => blockedPageMessages.adBody({ host, list }),
  unknownBody: (host: string) => blockedPageMessages.unknownBody({ host }),
  openOnce: "If you know it's safe, you can open it this once.",
  goBack: 'Go back',
  openAnyway: 'Open anyway',
  couldntStartTitle: "Blocking couldn't start",
  couldntStartBody: "Maglev couldn't get ad blocking ready, so it didn't open this page without it.",
  tryAgain: 'Try again',
} as const);

/** The browser's own page for a load that failed. A title that says what happened, one line on what to do, Try again. */
export const loadErrorCopy = defineCopy('loadError', {
  notFound: { title: "Can't find this site", body: 'Check the address for typos, then try again.' },
  redirectNotFound: { title: "Can't find where this link goes", body: 'The site sent you to an address that does not exist.' },
  offline: { title: 'No connection', body: 'Check your Wi-Fi or mobile data, then try again.' },
  timeout: { title: 'This site took too long', body: 'It may be down or slow. Try again in a moment.' },
  refused: { title: "Can't connect to this site", body: "The site didn't accept the connection. It may be down." },
  other: { title: "Couldn't open this page", body: 'Something stopped it from loading. Try again.' },
  tryAgain: 'Try again',
  goBack: 'Go back',
} as const);

/** Detail screens: when a download was added and when it finished. Unknown times hide their row. */
export const timeRowsCopy = defineCopy('timeRows', {
  started: 'Started',
  finished: 'Finished',
} as const);

/** Search: the Custom size sheet under the size slider. */
export const customSizeCopy = defineCopy('customSize', {
  button: 'Custom size',
  title: 'Custom size',
  subtitle: 'Files of unknown size always show.',
  smallest: 'Smallest',
  largest: 'Largest',
  noMinimum: 'No minimum',
  noMaximum: 'No maximum',
  clearSmallest: 'Clear smallest',
  clearLargest: 'Clear largest',
  smallestUnit: 'Smallest unit',
  largestUnit: 'Largest unit',
  apply: 'Apply',
  cancel: 'Cancel',
  removeChip: 'Remove size filter',
  errors: {
    bad: 'Enter a number, like 1.5',
    over: "That's more than 1024 TB",
    zero: 'Largest must be more than 0',
    order: 'Smallest must be less than largest',
  },
} as const);

/** Playlists: the Choose videos screen, its result list and the lines on Transfers. */
export const PLAYLIST_COPY = defineCopy('playlist', {
  stopFailed: "Couldn't stop adding.",
  cleanupFailed: "Couldn't finish stopping. Try again.",
  accountStopFailed: "Couldn't stop using your account.",
  chooseAgain: 'Choose again',
  oldSelection: 'This older list saved only item positions. Open the post and choose what to download again.',
  omittedVideos: (n: number) => playlistMessages.omittedVideos(n),
  title: 'Choose videos',
  reading: 'Reading the playlist…',
  readFailedTitle: "Couldn't read this playlist",
  tryAgain: 'Try again',
  /** On a finished playlist: runs only the videos that failed again, in the same list. */
  tryAgainFailed: (n: number) => playlistMessages.tryAgainFailed({ n }),
  back: 'Back',
  picked: (n: number, total: number) => playlistMessages.picked({ n, total }),
  showingFirst: (shown: number, total: number) => playlistMessages.showingFirst({ shown, total }),
  /** List entries the site gave no address for. The video card says the same (QuickShareText.noLinkLine). */
  noLink: (n: number) => playlistMessages.noLink(n),
  selectAll: 'Select all',
  clear: 'Clear',
  pickRange: 'Pick a range',
  rangeTitle: 'Pick a range',
  from: 'From',
  to: 'To',
  pickThese: 'Pick these',
  rangeHelper: "Adds to what's already picked.",
  rangeError: (total: number) => playlistMessages.rangeError({ total }),
  loadMore: 'Load 100 more',
  loadingMore: 'Loading…',
  qualityLabel: 'Quality for all',
  qualities: { best: 'Best', '720p': '720p', '480p': '480p', audio: 'Audio only' },
  unavailable: "Can't be downloaded",
  pickAtLeastOne: 'Pick at least one video',
  download: 'Download',
  /** Above Download: how many this add takes. */
  toDownload: (n: number) => playlistMessages.toDownload(n),
  /** One add takes this many videos (the engine keeps the same cap), so a long playlist goes in several adds. */
  addLimit: 500,
  /** Shown under the picks when more than `addLimit` are picked: the first ones go in, the rest wait for another add. */
  capNote: (limit: number, picked: number) =>
    playlistMessages.capNote({ limit: formatGroupedNumber(limit), picked: formatGroupedNumber(picked) }),
  starting: 'Starting…',
  startFailed: "Couldn't start the list. Try again.",
  /** A queue that is running: `at` is the video being added. */
  adding: (at: number, total: number) => playlistMessages.adding({ at, total }),
  stopAdding: 'Stop adding',
  stopping: 'Stopping…',
  resultsTitle: 'Results',
  done: 'Done',
  gone: "This list isn't here any more.",
  results: {
    added: 'Added',
    duplicate: 'Already in Maglev',
    timeout: 'Took too long',
    no_space: 'Not added: storage full',
    stopped: 'Not added: you stopped',
    /** An entry that never ran because the list stopped itself: it has not failed, and Resume goes on with it. Why is said once, above the list (`signInCopy.queueListStoppedLine`). */
    listStopped: 'Waiting',
    waiting: 'Waiting',
    reading: 'Reading…',
    adding: 'Adding…',
  },
  /**
   * The line on Transfers and the top of the result list once a queue has ended. `added` is only what this queue added;
   * `already` is what was in Maglev before, said apart so adding the same list again never reads as new downloads.
   */
  summary: {
    done: (added: number, total: number, notAdded: number, already = 0) => {
      const copy = playlistMessages.summary.done;
      if (already > 0) {
        return notAdded > 0
          ? copy.withDuplicates.withFailures({ added, total, already, notAdded })
          : copy.withDuplicates.noFailures({ added, total, already });
      }
      return notAdded > 0
        ? copy.withoutDuplicates.withFailures({ added, total, notAdded })
        : copy.withoutDuplicates.noFailures({ added, total });
    },
    full: (added: number, total: number, already = 0) =>
      (already > 0 ? playlistMessages.summary.full.withDuplicates({ added, total, already }) : playlistMessages.summary.full.withoutDuplicates({ added, total })),
    stopped: (added: number, total: number, already = 0) =>
      (already > 0 ? playlistMessages.summary.stopped.withDuplicates({ added, total, already }) : playlistMessages.summary.stopped.withoutDuplicates({ added, total })),
  },
  showDetails: 'Show details',
  dismiss: 'Dismiss',
  openJob: 'Open',
  jobWaiting: 'Waiting to start…',
  jobAdding: 'Adding to Maglev',
  jobFailedTitle: "Couldn't add this download",
  /** On a job's banner while it waits, reads or adds: stops it. */
  cancelJob: 'Cancel',
} as const, ['qualities.720p', 'qualities.480p']);

/** The same screen on a music site's album or set: songs, not videos. Only the words that name the items differ. */
const songOverrides = defineCopy('playlistSongs', {
  title: 'Choose songs',
  reading: 'Reading the list…',
  readFailedTitle: "Couldn't read this list",
  noLink: (n: number) => playlistSongsMessages.noLink(n),
  pickAtLeastOne: 'Pick at least one song',  toDownload: (n: number) => playlistSongsMessages.toDownload(n),
  capNote: (limit: number, picked: number) =>
    playlistSongsMessages.capNote({ limit: formatGroupedNumber(limit), picked: formatGroupedNumber(picked) }),
} as const);
const PLAYLIST_SONGS_COPY = { ...PLAYLIST_COPY, ...songOverrides } as const;

/** The Choose videos words for a video list, or the song words for a music list. */
export function playlistCopy(music: boolean): typeof PLAYLIST_COPY | typeof PLAYLIST_SONGS_COPY {
  return music ? PLAYLIST_SONGS_COPY : PLAYLIST_COPY;
}

// region sign-in
/**
 * Sign-in for video sites: every word a screen shows about it. Built from codes only (never an engine message or a
 * code string); the card's and the notifications' copy is `share/QuickShareText.kt`, mirrored in
 * `quickShareCopy.video.errorTitles`. `{site}` in the spec is the `site` argument, `{n}` a count.
 */
export const signInCopy = defineCopy('signIn', {
  needsTitle: 'This video needs your account',
  needsTitleShort: 'Needs your account',
  needsBody: (site: string) => signInMessages.needsBody({ site }),
  mayNeedAccountBody: 'This post may need a sign-in, or it may have been removed.',
  signInTo: (site: string) => signInMessages.signInTo({ site }),
  /** Half of a button pair; the sheet's title already names the site. */
  signIn: 'Sign in',
  signInToCaption: "Opens Maglev's browser. Come back here when you're done.",
  tryWithAccount: 'Try again with my account',
  signedInTo: (site: string) => signInMessages.signedInTo({ site }),
  anotherAccount: 'Sign in with another account',
  otherWays: 'Use a cookies file',
  otherWaysCaption: "For sites that won't sign in here",
  askNextTime: (site: string) => signInMessages.askNextTime({ site }),
  yes: 'Yes',
  no: 'No',
  ytRisk: 'Using your account for lots of downloads can get it limited or banned by YouTube.',
  optionsRow: 'Your account',
  optionsDontUse: "Don't use",
  optionsUse: 'Use my account',
  optionsExpired: 'Your account choice has expired',
  optionsExpiredBody: 'This page was read with your account. Use it again to download from it.',
  tabBar: 'Signed in? Back to the video',
  tabNotPrivate: "This tab isn't private, so you stay signed in. Your private tabs stay private.",
  privateSignInTitle: 'Private browsing is on',
  privateSignInBody: 'On this phone, signing in only lasts until you leave the browser.',
  openSettings: 'Open settings',
  close: 'Close',
  tryAgain: 'Try again',
  openCookiesFile: 'Open cookies file',
  queueUseAccount: (n: number) => signInMessages.queueUseAccount({ n }),
  queueNextTime: (site: string) => signInMessages.queueNextTime({ site }),
  queueTryWithAccount: 'Try these with my account',
  queueListStopped: 'The list stopped',
  queueListStoppedLine: (reason: string) => signInMessages.queueListStoppedLine({ reason }),
  queueNeedAccount: (n: number) => signInMessages.queueNeedAccount({ n }),
  queueRetryFailed: "Couldn't run these again.",
  queueStopAccount: 'Stop using my account',
  /** Why a queue stopped itself, by the code that stopped it (`VideoQueue.listStoppedBy`). */
  listStoppedReasons: {
    SITE_RATE_LIMITED: 'YouTube is limiting your account for up to an hour.',
    SIGN_IN_PRIVATE: 'Private browsing is on.',
    SIGN_IN_FILE_UNREADABLE: 'Import your cookies file again.',
    SIGN_IN_BROWSER_UNSUPPORTED: "Maglev's browser can't share its sign-in on this phone.",
  },
  listStoppedRateLimited: (site?: string | null) =>
    (site && site !== 'youtube.com' ? signInMessages.listStoppedRateLimited.site({ site }) : signInMessages.listStoppedRateLimited.withoutSite),
  listStoppedNotSignedIn: (site: string) => signInMessages.listStoppedNotSignedIn({ site }),
  settingsRow: 'Sites that use your account',
  settingsRowNone: 'None yet',
  settingsRowMore: (site: string, n: number) => signInMessages.settingsRowMore({ site, n }),
  pageIntro:
    'By default, Maglev signs in only when needed. Tap a site to change this for playlists. Each sign-in copy is deleted after use.',
  playlistFirst: 'Sign in first for playlists',
  playlistFirstHint: 'Use your account on this site for playlists and their videos, even when public. Turn off to sign in only when needed.',
  /** The status word of a site's row (`SignInStatusWord`). */
  status: {
    signedIn: 'Signed in',
    notSignedIn: 'Not signed in',
    signedInHere: 'Signed in here',
    notSignedInYet: 'Not signed in yet',
    file: 'Uses your cookies file',
    private: 'Turn off private browsing to use it',
  },
  addSite: 'Add a site',
  siteField: 'Site',
  add: 'Add',
  siteBad: "That isn't a site Maglev can use your account on. Try something like youtube.com.",
  stopUsing: 'Stop using my account',
  removeTitle: (site: string) => signInMessages.removeTitle({ site }),
  removeKeep: 'Stay signed in',
  removeSignOut: 'Sign out too',
  /** Screen readers hear what each short button does to the account. */
  removeKeepLabel: 'Stop using your account, stay signed in',
  removeSignOutLabel: 'Stop using your account and sign out',
  cancel: 'Cancel',
  removeSignOutCaption: (site: string) => signInMessages.removeSignOutCaption({ site }),
  removeSignOutCaptionGoogle: "Also signs you out of YouTube and Google (Gmail too) in Maglev's browser.",
  otherIntro:
    "If a site won't let you sign in in Maglev's browser, you can bring your sign-in from a computer as a cookies file.",
  otherStep1: 'On a computer, sign in to the site in Chrome or Firefox.',
  otherStep2: 'Use a browser add-on that saves a "cookies.txt" file.',
  otherStep3: 'Send the file to your phone and tap Import here.',
  importRow: 'Import a cookies file',
  importCaption: 'Maglev keeps it encrypted on this phone and never backs it up.',
  fileRow: 'Cookies file',
  /** `list` is up to three sites joined with commas and "and", then "and {n} more"; `date` is the short date (2 Dec). */
  fileCovers: (list: string, date: string) => signInMessages.fileCovers({ list, date }),
  fileUnreadable: 'Import your cookies file again',
  imported: (n: number) => signInMessages.imported(n),
  /** The inline line under Import, by the code Kotlin answered. */
  importErrors: {
    COOKIES_FILE_UNREADABLE: "Maglev couldn't open that file.",
    COOKIES_FILE_TOO_BIG: 'That file is too big for a cookies file.',
    COOKIES_FILE_JSON: 'This is a JSON cookies file. Export it as cookies.txt (Netscape format) instead.',
    COOKIES_FILE_NOT_NETSCAPE: "This isn't a cookies.txt file. Export it in Netscape format.",
    COOKIES_FILE_EMPTY: 'That file has no cookies Maglev can use. They may have run out.',
    /** The engine could not save a good file just now, or answered a code this screen doesn't know. */
    SAVE_FAILED: "Maglev couldn't save it just now. Try again.",
  },
  replace: 'Replace',
  removeFile: 'Remove',
  removeFileTitle: 'Remove saved cookies?',
  removeFileBody: 'Maglev will stop using these cookies. The original file stays on your device.',
  removeFileError: "Couldn't remove the saved cookies. Try again.",
  ytRotation:
    'For YouTube, export from a private window: sign in, go to youtube.com/robots.txt in the same tab, export, then close the window. Otherwise YouTube signs the copy out.',
  privateOffTitle: 'Turn off private browsing?',
  privateOffBody:
    "This signs you out of every site in Maglev's browser.",
  privateOffYes: 'Turn off',
  privateOffNo: 'Keep on',
  /** A title by code, for the screens (the card's shorter ones are `quickShareCopy.video.errorTitles`). */
  titles: {
    SITE_NEEDS_LOGIN: 'This video needs your account',
    SITE_SIGN_IN_REFUSED: "Your account can't watch this",
    SITE_BLOCKED_WITH_SIGN_IN: 'YouTube blocked it',
    SITE_RATE_LIMITED: 'Too many downloads for now',
    SITE_MAY_NEED_LOGIN: 'May need your account',
    SIGN_IN_PRIVATE: 'Private browsing is on',
    SIGN_IN_BROWSER_UNSUPPORTED: "Can't use Maglev's browser",
    SIGN_IN_MISSING: 'This video needs your account',
    SIGN_IN_FILE_UNREADABLE: 'Import your cookies file again',
    SIGN_IN_UNAVAILABLE: "Couldn't use your account",
  },
  openInBrowser: 'Browser',
  notInCookiesFile: 'Not in your cookies file',
} as const);
// endregion sign-in

/**
 * The title of the error card when reading a video's options fails, by what went wrong: a slow site is not an
 * unusable link, and a missing video is not an outdated reader. Other codes get the general title.
 */
export function videoReadErrorTitle(code: string | null | undefined, post = false, song = false, page = false): string {
  switch (code) {
    case 'NETWORK':
      return videoReadErrorMessages.videoReadErrorTitle.network;
    case 'READ_TIMEOUT':
      return videoReadErrorMessages.videoReadErrorTitle.readTimeout;
    case 'SITE_UNAVAILABLE':
      return (post ? videoReadErrorMessages.videoReadErrorTitle.siteUnavailable.post : videoReadErrorMessages.videoReadErrorTitle.siteUnavailable.video);
    case 'SITE_NEEDS_LOGIN':
      return signInCopy.needsTitle;
    case 'SITE_SIGN_IN_REFUSED':
      return (post ? videoReadErrorMessages.videoReadErrorTitle.siteSignInRefused.post : signInCopy.titles.SITE_SIGN_IN_REFUSED);
    case 'SITE_MAY_NEED_LOGIN':
    case 'SITE_BLOCKED_WITH_SIGN_IN':
    case 'SITE_RATE_LIMITED':
    case 'SIGN_IN_PRIVATE':
    case 'SIGN_IN_BROWSER_UNSUPPORTED':
    case 'SIGN_IN_FILE_UNREADABLE':
    case 'SIGN_IN_UNAVAILABLE':
      return signInCopy.titles[code];
    case 'SIGN_IN_MISSING':
      return signInCopy.needsTitle;
    case 'SITE_PROTECTED':
      return videoReadErrorMessages.videoReadErrorTitle.siteProtected;
    case 'SITE_UPCOMING':
    case 'STREAM_LIVE':
      return videoReadErrorMessages.videoReadErrorTitle.streamLive;
    case 'SITE_NO_VIDEO':
      return (post ? videoReadErrorMessages.videoReadErrorTitle.siteNoVideo.post : videoReadErrorMessages.videoReadErrorTitle.siteNoVideo.video);
    case 'SITE_SNAPCHAT_DOWN':
      return snapchatCopy.downTitle;
    case 'SITE_SNAPCHAT_STORY':
      return snapchatCopy.storyTitle;
    case 'SITE_NO_FORMAT':
    case 'SITE_STREAM_ONLY':
    case 'SITE_NOT_SUPPORTED':
      return videoReadErrorMessages.videoReadErrorTitle.siteNotSupported;
    case 'VIDEO_SITES_OUTDATED':
    case 'OUTDATED':
      return videoReadErrorMessages.videoReadErrorTitle.outdated;
    case 'VIDEO_SITES_UNAVAILABLE':
      return videoReadErrorMessages.videoReadErrorTitle.videoSitesUnavailable;
    case 'SITE_READER_FAILED':
      return videoReadErrorMessages.videoReadErrorTitle.siteReaderFailed;
    case 'SITE_JS_ENGINE_FAILED':
      return videoReadErrorMessages.videoReadErrorTitle.siteJsEngineFailed;
    case 'SITE_BLOCKS_READER':
      return videoReadErrorMessages.videoReadErrorTitle.siteBlocksReader;
    case 'LAN_ADDRESS':
      return empty.addDownload.badLink.title;
    default:
      if (song) return videoReadErrorMessages.videoReadErrorTitle.song;
      if (page) return videoReadErrorMessages.videoReadErrorTitle.page;
      return (post ? videoReadErrorMessages.videoReadErrorTitle.post : videoReadErrorMessages.videoReadErrorTitle.video);
  }
}

/** Giving a link download a new link: the row, the Change link sheet, the choice and the browser's hand-off (`specs/link-downloads`). */
export const RELINK = defineCopy('relink', {
  rowTitle: 'Link',
  change: 'Change',
  copy: 'Copy',
  slowHint: 'Slow? Try another link.',
  sheetTitle: 'Change link',
  pausedWhile: 'Paused while you change the link',
  currentLink: 'Current link',
  copyLink: 'Copy link',
  newLink: 'New link',
  checking: 'Checking the link…',
  use: 'Use link',
  openSettings: 'Open settings',
  fromPage: 'Find it on the page',
  fieldLabel: 'Paste a new link to the same file',
  pasteLabel: 'Paste',
  notALink: "That isn't a link.",
  clipboardEmpty: 'Your clipboard is empty.',
  /** The browser's banner while it waits: a short title beside Cancel, and the download's name in the line under it. */
  waitingTitle: 'Tap the file you want',
  waitingBody: (name: string) => relinkMessages.waitingBody({ name }),
  /** Short enough to sit beside Cancel; screen readers hear the whole sentence (useForThisLabel). */
  useForThis: 'Use this link',
  useForThisLabel: 'Use this link for this download',
  /** On a stream whose name says nothing about the download that waits for a link. */
  useFor: (name: string) => relinkMessages.useFor({ name }),
  heldWifi: 'Waits until Wi-Fi only allows downloads.',
  heldOffline: 'Waits until you are back online.',
  heldVpn: 'Waits until VPN only allows downloads.',
  updated: 'Link updated.',
  /** A pasted link the site refused, after the download's own page gave a fresh one. */
  refusedReadPage: 'That link was refused. Got a fresh link from the page instead.',
  keepOld: 'Keep the old link',
  startOver: 'Start over',
  choiceBody: 'Keep the old link, or start over from 0 with this one. Starting over deletes what this download has so far.',
  differentFile: 'That link is a different file.',
  failed: "Couldn't use that link.",
  /** The site asks for a sign-in, and nothing the download has could tell whether a new link leads to its file, or the site's answer can't be compared with it. */
  addAgain: "Couldn't use that link. Remove this download and add the link again.",
  /** The engine has one code for a card that is out and for storage that fails, the phone's own too, so no card is blamed. */
  storageFailed: "Maglev couldn't save to this folder. Try again. If it's on an SD card, check that the card is in.",
  blocked: "Maglev can't check a link while your Wi-Fi-only or VPN setting blocks downloads. Try again on Wi-Fi, or change it in Settings.",
} as const);

/**
 * A download the site stopped for a check or a sign-in, or by sending a page: you do what it asks on its own page, and
 * the download goes on with the session it gave you (`specs/link-downloads/PassedCheck.tla`).
 */
export const sessionCopy = defineCopy('session', {
  /** The row, then the block on the download's page, by what stopped it. */
  check: { lead: 'Waiting for you', title: "This site wants to check that you're a person", body: 'Open the page and do the check. The download then goes on by itself.' },
  signin: { lead: 'Needs sign-in', title: 'You need to be signed in', body: 'Sign in on the site. The download then goes on by itself.' },
  refused: { lead: 'Site refused', title: 'Site refused', body: 'The site refused this link.' },
  pageInstead: { lead: 'Site refused', title: 'Site refused', body: 'The site sent a web page instead of the file.' },
  /** Any other answer a try got (a server error, no connection). */
  other: { lead: 'Waiting for you', title: "The site didn't send the file", body: 'Open the page and do what the site asks. The download then goes on by itself.' },
  openPage: 'Open page',
  signIn: 'Sign in',
  /** The three tries are used up. */
  over: 'The site still says no. Paste a new link, or find the file on its page again.',
  /** No session can help (a private tab's download): the check is named, and the page still has the file. */
  checkOnly: "This site wants to check that you're a person. Find the file on its page again, or paste a new link.",
  /** The strip over the page, by what it was opened for. */
  strip: {
    check: 'Do the check on this page. Your download then goes on.',
    signin: 'Sign in on this page. Your download then goes on.',
    page: 'Do what the site asks on this page. Your download then goes on.',
    refused: 'Do what the site asks on this page. Your download then goes on.',
  },
  /** The strip's button: a sign-in Maglev can't see starts nothing by itself. */
  tryAgain: 'Try the download again',
  /** After a tap that came too soon: the site was busy, or something in between answered for it. */
  stripWait: (secs: number) => {
    return secs > 90
      ? sessionMessages.stripWait.minutes(Math.ceil(secs / 60))
      : sessionMessages.stripWait.seconds(secs);
  },
  /** The same strip after the last no, after a no to your tap, and on a page opened only to find the file. */
  stripOver: 'The site still says no. Tap the file on this page, or paste a new link.',
  taken: (name: string) => sessionMessages.taken({ name }),
  /** You paused it, or a rule holds it: the link works, and nothing runs by itself. */
  takenPaused: (name: string) => sessionMessages.takenPaused({ name }),
  /** It ended another way: the link is a web page after all, or leads to another file now. */
  stopped: 'The download stopped. Open it to see why.',
  back: 'Back to download',
  /** Before Start, in the browser: the page is right there. */
  beforeStart: "This site wants to check that you're a person. Do the check on the page, then tap the file again.",
  /** Before Start, on Add a link. */
  beforeAdd: "This site wants to check that you're a person. Open the page, do the check, then tap the file there.",
} as const);

/** Settings › Video sites: "When you share a link", the first card on the page. */
export const videoSitesCopy = defineCopy('videoSites', {
  shareAction: {
    label: 'When you share a link',
    card: 'Show the card',
    download: 'Download right away',
    captionCard: 'Pick a quality or tap Download.',
    captionDownload: 'Uses the settings below. Playlists still open the card.',
    captionAsk: 'Video quality is Ask each time, so the card still opens.',
    captionNoNotifications: 'The card still opens until notifications are on.',
    turnOnNotifications: 'Turn on notifications',
  },
  embedInVideo: {
    title: 'Save extras in the video',
    caption: 'Cover, chapters and subtitles.',
  },
  playlist: {
    folders: 'Playlists get their own folder',
    foldersSubtitle: 'Albums too.',
    numbering: 'Number files in playlist order',
    numberingSubtitle: 'Example: 01 - Title',
  },
} as const);

/** Needs your choice when a bigger file with the same name is already in the torrent's folder. Adding it there would cut that file short. */
export const longerFileCopy = defineCopy('longerFile', {
  title: 'A file with the same name is already here and is bigger than this one.',
  body: "Maglev left it alone, so nothing in it is lost. Pick a different folder for this download.",
} as const);

/**
 * The sheets for files that are already in the folder: a torrent's files from another app, files that were there and
 * don't match, files Maglev can't use, and the file-link and video versions. One idea per sheet: a short title, at most
 * one line, short buttons that say what happens, anything more behind Details. No "provider", "hash", "piece" or "SAF".
 */
export const existingFilesCopy = defineCopy('existingFiles', {
  // The card's lead for the first minute after files that were already there were counted.
  readyLead: (ready: number, toGo: number) => existingFilesMessages.readyLead({ ready, toGo }),
  filesHere: {
    title: (n: number) => existingFilesMessages.filesHere.title(n),
    // Both sentences stay true whoever saved the files: nothing differing is ever changed without asking.
    detailsContinue: 'Another app saved them. Android will ask you to open this folder for Maglev. Files that differ are never changed without asking.',
    detailsNoAccess: "Another app saved them, so Maglev can't open them. A new folder keeps them as they are.",
    // The picker gave a folder that doesn't hold the torrent's folder: it opens again, and this says which to pick.
    pickFolder: (name: string) => existingFilesMessages.filesHere.pickFolder({ name }),
    // Continue couldn't start the copy at all.
    failed: "Couldn't start checking these files. Try again.",
  },
  differ: {
    title: (n: number) => existingFilesMessages.differ.title(n),
    more: (n: number) => existingFilesMessages.differ.more({ n }),
    // Another app made the file again while Maglev swapped its copy in, so Maglev's copy was saved under a new name.
    keptAside: (names: string) => existingFilesMessages.differ.keptAside({ names }),
  },
  cantUse: {
    title: "Can't use these files",
    space: (more: string) => existingFilesMessages.cantUse.space({ more }),
    access: 'No access to this folder',
    removed: 'Storage was removed',
  },
  buttons: {
    continue: 'Continue',
    newFolder: 'New folder',
    notNow: 'Not now',
    skip: 'Skip them',
    replace: 'Replace',
    keep: 'Keep file',
    again: 'Download again',
    startOver: 'Start over',
  },
  checking: {
    title: 'Checking files',
    bar: (done: string, total: string) => existingFilesMessages.checking.bar({ done, total }),
    notHere: (n: number) => existingFilesMessages.checking.notHere(n),
    ready: 'Ready',
    different: 'Different',
    checking: 'Checking',
    waiting: 'Waiting',
    toDownload: 'Not here',
    cancel: 'Cancel',
  },
} as const);

/** Audio defaults (Settings › Video sites) and the Audio section of Download options. Codec names stay; nothing else is jargon. */
export const audioCopy = defineCopy('audio', {
  qualityLabel: 'Audio quality',
  qualityCaption: 'Or the closest one below it.',
  qualities: {
    best: 'Best',
    '160': 'Up to 160 kbps',
    '128': 'Up to 128 kbps',
    '96': 'Up to 96 kbps',
    '64': 'Up to 64 kbps',
    smallest: 'Smallest',
  },
  formatLabel: 'Audio format',
  formatCaption: "Original keeps the site's file. M4A and MP3 play everywhere.",
  formats: { best: 'Best quality', original: 'Original', opus: 'Opus', m4a: 'M4A', mp3: 'MP3' },
  mp3Label: 'MP3 bitrate',
  mp3Caption: 'Above the source, a file gets bigger, not better.',
  lyricsLabel: 'Lyrics',
  lyricsCaption: 'Saves lyrics with the song.',
  /** The second line under the Lyrics toggle: exactly what leaves the phone (see LyricsStaging.kt). */
  lyricsSent: 'If the site has none or is slow, looks them up online by title, artist, album and length. Not for private videos.',
  mp3Rates: { variable: 'Variable', '320': '320 kbps', '256': '256 kbps', '192': '192 kbps', '128': '128 kbps', '96': '96 kbps' },
  /** Download options: the section titles above the ladder, the format chips and the MP3 chips. */
  sourceQuality: 'Source audio',
  format: 'Format',
  mp3Bitrate: 'MP3 bitrate',
  /** The lead of a Transfers row while the sound is being converted. */
  makingMp3: 'Making MP3…',
  makingOpus: 'Making the Opus file…',
  /** The MP3 is set above what the site's sound has, so it only gets bigger. */
  mp3Above: (kbps: number) => audioMessages.mp3Above({ kbps }),
} as const, ['formats.opus', 'formats.m4a', 'formats.mp3', 'mp3Rates.320', 'mp3Rates.256', 'mp3Rates.192', 'mp3Rates.128', 'mp3Rates.96']);

/** Download notifications: the menu row that gives one download its own notification, and Stop Maglev (the row in Settings and in the Transfers menu, and its confirmation). */
export const notificationsCopy = defineCopy('notifications', {
  downloadsTitle: 'How downloads look in notifications',
  summaryTitle: 'One summary',
  summaryBody: 'One notification and one bar for everything.',
  eachTitle: 'One per download',
  eachBody: 'Each with its own bar, Pause and Cancel. Up to 5.',
  bigTitle: 'Own notification for big downloads',
  bigBody: 'Downloads over 1 GB get their own notification.',
  followTitle: 'Show in notifications',
  followBody: "Gets its own notification until it's done.",
  stopTitle: 'Stop Maglev',
  stopBody: 'Stops every download and closes Maglev.',
  stopConfirmTitle: 'Stop Maglev?',
  stopConfirmBody: 'Downloads stay stopped until you open Maglev again.',
  stopConfirmAction: 'Stop',
  stopFailureTitle: "Couldn’t stop Maglev",
  stopFailed: "Couldn't stop Maglev. Try again.",
  stopRetry: 'Try again',
} as const);

/**
 * Sample words for the drawn notification previews in Settings → Notifications. They copy the real lines built in
 * modules/maglev-engine/android/src/main/java/com/maglev/engine/service/DownloadNoticeText.kt (severalTitle,
 * everyOwnTitle, oneText, EACH_HAS_OWN, and the PAUSE, CANCEL, PAUSE_ALL and STOP_MAGLEV labels). Names and numbers
 * are made up, never live data. With several downloads the real summary has no text line: its expanded view lists
 * one "name · percent" row per file, so the preview does the same.
 */
export const notificationPreviewCopy = defineCopy('notificationPreview', {
  summaryTitle: '4 on the way · 12.4 MB/s · about 4 min left',
  bigSummaryTitle: '2 on the way · 9.1 MB/s · about 3 min left',
  files: [
    { file: 'Holiday video.mp4', pct: 72, text: '72% · 5.2 MB/s' },
    { file: 'Album.zip', pct: 41, text: '41% · 3.9 MB/s' },
    { file: 'Linux.iso', pct: 18, text: '18% · 3.3 MB/s' },
    { file: 'Podcast.mp3', pct: 9, text: '9% · 1.2 MB/s' },
  ],
  pauseAll: 'Pause all',
  stopMaglev: 'Stop Maglev',
  previewLabel: 'How it looks in your notifications',
  pause: 'Pause',
  cancel: 'Cancel',
  appName: 'Maglev',
  spokenSummary: 'One notification shows everything that is downloading.',
  spokenSummaryBig: 'One notification shows everything that is downloading, and big downloads get their own.',
  spokenEach: 'Each download gets its own notification with its own progress bar.',
} as const, ['files', 'appName']);

/** Asked when an "Open Feeds" button is used while the Feeds tab is turned off. */
export const feedsTabOffCopy = defineCopy('feedsTabOff', {
  title: 'Feeds is turned off',
  body: 'Show the Feeds tab to see your feeds and add new ones.',
  show: 'Show Feeds tab',
  notNow: 'Not now',
} as const);

/**
 * The queue: links added with "Add to queue" wait on Transfers, under "Not started", until Start all or their own
 * Start. "Queued" already means waiting for a free slot, so it is never used for this. The share popup has its own
 * words in `quickShareCopy`.
 */
export const queueCopy = defineCopy('queue', {
  addToQueue: 'Add to queue',
  added: 'Added to queue',
  view: 'View',
  /** The row's own status line, the same words as the group header above it. */
  rowStatus: 'Not started',
  groupTitle: (n: number) => queueMessages.groupTitle({ n }),
  startAll: 'Start all',
  startAllLabel: plural({
    one: 'Start the {{count}} download that has not started',
    other: 'Start all {{count}} downloads that have not started',
  }),
  /** Said when Start all could not start any row. */
  startAllFailed: "Couldn't start those. Try again.",
  /** Said when Start all left some rows: `held` ones wait for free space and start by themselves once there is room. */
  startAllPartly: (started: number, held: number, failed: number) =>
    [
      started > 0 && queueMessages.startAllPartly.started({ started }),
      held > 0 && queueMessages.startAllPartly.held(held),
      failed > 0 && queueMessages.startAllPartly.failed({ failed }),
    ].filter(Boolean).join(' '),
});

/** The header menu on the Transfers tab. */
export const transfersMenuCopy = defineCopy('transfersMenu', {
  title: 'More',
  pauseAll: 'Pause all',
  pauseAllBody: 'Pauses every running download.',
  resumeAll: 'Resume all',
  resumeAllBody: 'Starts every paused download again.',
  select: 'Select…',
  selectBody: 'Pick several downloads to pause, resume or remove.',
  clearFinished: 'Clear finished…',
  clearFinishedBody: 'Removes finished downloads from the list.',
  clearFinishedNone: 'No finished downloads yet.',
  /** Beside Clear finished on the Done filter. */
  finishedCount: (n: number) => transfersMenuMessages.finishedCount({ n }),
  openFolder: 'Open download folder',
  openFolderBody: 'Shows your downloads in the Files app.',
  openFolderFailed: "Couldn't open the download folder. Open your Files app and look in Downloads.",
  /** Shown while a message on the message bar is hidden: puts every hidden one back. */
  showHidden: (n: number) => transfersMenuMessages.showHidden({ n }),
  showHiddenBody: 'Puts the messages you hid back on the bar.',
} as const);

// ---------------------------------------------------------------------------------------------
// small touches (#531): refresh, copied, link recognised
// ---------------------------------------------------------------------------------------------
/** Pull to refresh: the word above the track while pulling, and the one word beside the still train while it works. */
export const refreshCopy = defineCopy('refresh', {
  pull: 'Pull to refresh',
  release: 'Let go to refresh',
  checking: 'Checking',
  accessibilityAction: 'Refresh',
  /** Spoken by the screen reader when a refresh starts and when it has finished. */
  refreshing: 'Refreshing',
  refreshed: 'Refreshed',
  failed: "Couldn't refresh. Try again.",
});

/** A torrent whose downloaded files were deleted outside Maglev: the card says how many are gone, never "Done". */
export const filesMissingCopy = defineCopy('filesMissing', {
  /** The card's status line. A count of 0 means the engine hasn't counted yet. */
  lead: (n: number): string => (n === 1 ? filesMissingMessages.lead.singular : (n > 1 ? filesMissingMessages.lead.multiple.multiple({ n }) : filesMissingMessages.lead.multiple.unknown)),
  /** The card's button: it opens the torrent's page, where the choice (download them again, or pick a folder) is. */
  action: 'Fix files',
  /** Under Fix problems → Recheck files, while files are missing: a recheck downloads them again. */
  recheckHint: 'Missing files are downloaded again',
});

/** Said to screen readers when a copy button turns into a check (nothing is shown as a toast). */
export const copiedCopy = defineCopy('copied', {
  link: 'Link copied',
  code: (word: string) => copiedMessages.code({ word }),
});

/** The line under the Add a link field: what Maglev recognised, before the person taps anything. */
export const recognisedCopy = defineCopy('recognised', {
  line: (what: string) => recognisedMessages.line({ what }),
  /** A video page: "YouTube video". Posts and songs are named by the site's own word. */
  video: (site: string) => recognisedMessages.video({ site }),
  post: (site: string) => recognisedMessages.post({ site }),
  song: (site: string) => recognisedMessages.song({ site }),
  /** A cloud share link Maglev downloads as a file: "Google Drive file", "MediaFire folder". */
  share: (site: string, folder: boolean) => (folder ? recognisedMessages.share.folder({ site }) : recognisedMessages.share.file({ site })),
  songs: (site: string) => recognisedMessages.songs({ site }),
  /** A music site's artist page, which lists the artist's songs. */
  artist: (site: string) => recognisedMessages.artist({ site }),
  /** A music site's featured page, a playlist the site curates. */
  featured: (site: string) => recognisedMessages.featured({ site }),
  /** Any other address. */
  other: (host: string) => recognisedMessages.other({ host }),
});

/** A .torrent link tapped in the browser opens Add torrent; this is the way to still keep the file itself. */
export const torrentLinkCopy = defineCopy('torrentLink', {
  opening: 'Opening the torrent…',
  saveFile: 'Save the .torrent file',
  saved: 'Saved the .torrent file to Transfers.',
  alreadySaved: 'That .torrent file is already in Transfers.',
  saveFailed: "Couldn't save the .torrent file.",
});

/**
 * A file already in the folder when a link or video is added (the sheet on the download's page). One idea per sheet:
 * a short title, one line, buttons that say what happens. No file-system words.
 */
export const existingFile = defineCopy('existingFile', {
  /** The card's status line, and its one button. */
  status: 'Already here · choose',
  choose: 'Choose',
  /** Keep file on a file Maglev can't open adds nothing to Transfers; this says so. */
  keptNotice: 'Kept the file already there.',
  failed: "Couldn't do that. Try again.",
  notNow: 'Not now',
  finished: {
    titleChecked: 'Already downloaded',
    titleUnchecked: 'Same name already here',
    keep: 'Keep file',
    again: 'Download again',
    /** What the check found, in the closed Details row. */
    detailsLink: 'Same size as the link, and samples of it match. Download again saves a copy under a new name.',
    detailsVideo: 'Same length and picture size as this video. Download again saves a copy under a new name.',
    detailsOther: "Another app saved it, so Maglev can't check it. Download again saves a copy under a new name.",
    detailsOwn: "Maglev couldn't check it. Download again saves a copy under a new name.",
  },
  part: {
    title: 'Part already here',
    continue: 'Continue',
    startOver: 'Start over',
    picture: 'Picture',
    sound: 'Sound',
    whole: 'Downloaded',
    /** A stream track counts whole parts, not bytes. */
    parts: (done: number, total: number) => existingFileMessages.part.parts(total, { done }),
    details: 'Maglev saved this part earlier. Start over deletes it and downloads again.',
    // Another downloader's shorter file of the same name: Continue takes it over once the folder is allowed.
    detailsOther: 'Another app saved it. Android will ask you to open this folder for Maglev. Start over saves a copy under a new name.',
  },
  details: 'Details',
  percent: (n: number) => existingFileMessages.percent({ n }),
  height: (h: number) => existingFileMessages.height({ h }),
});

/** The message bar above Transfers: one line for what is not one download (see handbook/designs/message-bar.md). */
export const messageBarCopy = defineCopy('messageBar', {
  notices: {
    /** After a swipe hid one message: its Undo brings back only that one. */
    hidden: 'Message hidden.',
    /** Once, for someone who had blocked the old Problems channel: where those notices went. */
    needsYou: "Videos and links that couldn't be added now send a notification.",
    undoFailed: "Couldn't remove the links you added. Try again.",
    videoCancelFailed: "Couldn't remove the video. Check Transfers.",
    videoCancelPartial: "Removed the video from Transfers. Couldn't confirm file cleanup.",
    /** Undo was tapped after the batch's window ended (or on a list that can't be undone): nothing to try again. */
    undoEnded: 'Undo has ended. The links you added stay.',
    /** A batch or playlist where everything went in: the one toast it gets. */
    added: (n: number, noun: QueueNoun, already = 0) => {
      if (already > 0) return PLAYLIST_COPY.summary.done(n - already, n, 0, already);
      return messageBarMessages.counted[noun].added(n);
    },
  },
  undo: 'Undo',
  tryAgain: 'Try again',
  openSettings: 'Open settings',
  /** A batch's or playlist's line while it is being added (the folded bar's words when it leads). One link has no count. */
  adding: (done: number, total: number, noun: QueueNoun) =>
    total === 1 ? messageBarMessages.counted[noun].addingOne : messageBarMessages.counted[noun].addingMany({ done, total }),
  /**
   * What a screen reader hears when links being added start to lead the bar: the batch's size and not how many are in
   * yet, so it is said once per batch, and a new batch leading says it again.
   */
  addingAnnounce: (total: number, noun: QueueNoun) =>
    messageBarMessages.counted[noun].addingAnnounce(total),
  /** What a screen reader hears when Boost leads the bar, the same for every Boost state: its details are in the open bar. */
  boostAnnounce: 'Boost',
  /** The muted count after the lead's words: how many more items the bar holds. */
  more: (n: number) => messageBarMessages.more({ n }),
  /** The bar's line while the train docks. */
  arrived: (n: number, noun: QueueNoun, already = 0) => {
    if (already > 0) return (already === n ? messageBarMessages.arrived.duplicates.allDuplicates({ n }) : messageBarMessages.arrived.duplicates.someDuplicates({ added: n - already, already }));
    return messageBarMessages.counted[noun].arrived(n);
  },
  lowSpace: 'Low space',
  copiedLink: 'Copied link',
  label: (n: number, line: string) => messageBarMessages.label(n, { line }),
  openHint: 'Shows the details.',
  foldHint: 'Hides the details.',
  /** The screen reader's action on one open message, and the spoken name of its Hide button. */
  hideOne: 'Hide this message',
  /** The button on an open message that hides it without a swipe. */
  hide: 'Hide',
  /** The screen reader's action on the folded bar: it hides the message its line names. */
  hideLead: 'Hide the message on the bar',
  /** The same action while the train plays: it ends the arrival's line ("All 8 links added"). */
  hideArrival: (line: string) => messageBarMessages.hideArrival({ line }),
} as const);

/** Rows in the Transfers list for links and videos that aren't transfers yet. */
export const workRowCopy = defineCopy('workRow', {
  links: 'Links',
  remove: 'Remove',
  paused: 'Paused',
  resume: 'Resume',
  freeSpace: 'Free up space',
  update: 'Update',
  openHint: 'Opens the details.',
} as const);

/** Folders in a torrent's file list: rows, the bar over them and the sort sheet. See handbook/designs/folder-view.md. */
export const folderViewCopy = defineCopy('folderView', {
  files: (n: number) => folderViewMessages.files(n),
  filesOf: (k: number, n: number) => folderViewMessages.filesOf({ k, n }),
  skipped: 'Skipped',
  upTitle: '..',
  backToAll: 'Back to all files',
  backTo: (name: string) => folderViewMessages.backTo({ name }),
  upLabel: (to: string) => folderViewMessages.upLabel({ to }),
  openFolder: 'Opens the folder',
  folderWord: 'folder',
  ticked: { all: 'all ticked', some: (k: number, n: number) => folderViewMessages.ticked.some({ k, n }), none: 'none ticked' },
  /** The torrent page says what is wanted, not what is ticked: a box there only means "selected" in selection mode. */
  wanted: { all: 'all wanted', some: (k: number, n: number) => folderViewMessages.wanted.some({ k, n }), none: 'all skipped' },
  selection: { all: 'selected', some: (k: number, n: number) => folderViewMessages.selection.some({ k, n }), none: 'not selected' },
  missing: (n: number) => folderViewMessages.missing({ n }),
  selectAllIn: (name: string) => folderViewMessages.selectAllIn({ name }),
  deselectAllIn: (name: string) => folderViewMessages.deselectAllIn({ name }),
  tickFolder: (name: string) => folderViewMessages.tickFolder({ name }),
  selectFolder: (name: string) => folderViewMessages.selectFolder({ name }),
  search: 'Search files',
  closeSearch: 'Close search',
  sort: 'Sort files',
  sortTitle: 'Sort by',
  ascending: 'Ascending',
  descending: 'Descending',
  sortKeys: { name: 'Name', size: 'Size', type: 'Type' },
  show: 'Show',
  all: 'All',
  kinds: { video: 'Videos', audio: 'Audio', subtitles: 'Subtitles', image: 'Images', other: 'Other' },
  /** What a folder row counts while one Show kind is on: "9 of 10 videos". */
  kindNouns: { video: 'videos', audio: 'audio files', subtitles: 'subtitle files', image: 'images', other: 'other files' },
  matches: (n: number) => folderViewMessages.matches(n),
  only: (kind: string) => folderViewMessages.only({ kind }),
  clear: 'Clear',
  clearLabel: 'Clear search and filter',
  selectedOf: (a: string, b: string) => folderViewMessages.selectedOf({ a, b }),
  doneOf: (a: string, b: string) => folderViewMessages.doneOf({ a, b }),
  doneLine: (files: number, skipped: number) => (skipped > 0 ? folderViewMessages.doneLine.skipped({ files, skipped }) : folderViewMessages.doneLine.withoutSkipped({ files })),
  doneFilesOf: (k: number, n: number, skipped: number) => (skipped > 0 ? folderViewMessages.doneFilesOf.skipped({ k, n, skipped }) : folderViewMessages.doneFilesOf.withoutSkipped({ k, n })),
  done: 'Done',
} as const, ['upTitle']);

/**
 * "Test this download's connection" on a file the browser found. Pull request builds only: it shows whether a site that
 * refuses Maglev's downloader serves Android's own network stacks.
 */
export const connectionTest = defineCopy('connectionTest', {
  title: "Test this download's connection",
  action: (name: string) => connectionTestMessages.action({ name }),
  running: 'Sending the same request four ways. This can take a minute.',
  host: (host: string) => connectionTestMessages.host({ host }),
  phone: (api: number, proxy: boolean) => (proxy ? connectionTestMessages.phone.withProxy({ api }) : connectionTestMessages.phone.direct({ api })),
  sent: (s: { cookie: boolean; referer: boolean; origin: boolean; userAgent: boolean }) =>
    connectionTestMessages.sent({
      cookie: s.cookie ? connectionTestMessages.yes : connectionTestMessages.no,
      referer: s.referer ? connectionTestMessages.yes : connectionTestMessages.no,
      origin: s.origin ? connectionTestMessages.yes : connectionTestMessages.no,
      userAgent: s.userAgent ? connectionTestMessages.yes : connectionTestMessages.no,
    }),
  clients: {
    maglev_h1: "Maglev's downloader, HTTP/1.1",
    maglev_h2: "Maglev's downloader, HTTP/2",
    okhttp: 'OkHttp, HTTP/1.1',
    platform: "Android's HttpEngine",
  },
  blockPage: 'Cloudflare block page',
  refused: 'refused',
  redirect: (host: string) => connectionTestMessages.redirect({ host }),
  unsent: (names: string) => connectionTestMessages.unsent({ names }),
  skipped: (why: string) => connectionTestMessages.skipped({ why }),
  noAnswer: (why: string) => (why ? connectionTestMessages.noAnswer.withReason({ why }) : connectionTestMessages.noAnswer.noReason),
  failed: (why: string) => connectionTestMessages.failed({ why }),
  unavailable: "This build can't run the test",
  copy: 'Copy',
  copied: 'Copied the results',
  copyFailed: "Couldn't copy the results",
  again: 'Test again',
  back: 'Back to files',
  reportTitle: 'Maglev connection test',
} as const);
