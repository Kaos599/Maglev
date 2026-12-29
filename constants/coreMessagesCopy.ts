import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg, plural } from '../utils/i18n/messages.ts';

export const engineActionMessages = defineCopy('engineActions', {
  download: {
    pause: "Couldn't pause. Try again.",
    resume: "Couldn't resume. Try again.",
    retry: "Couldn't retry. Try again.",
    setLimits: "Couldn't set the speed limit. Try again.",
  },
  torrent: {
    pauseUnnamed: "Couldn't pause torrent. Try again.",
    resumeUnnamed: "Couldn't resume torrent. Try again.",
  },
  bulk: {
    pause: {
      partial: msg<{ done: number; failed: number }>("Paused {{done}}. Couldn't finish {{failed}}."),
      none: msg<{ failed: number }>("Couldn't pause {{failed}}."),
    },
    resume: {
      partial: msg<{ done: number; failed: number }>("Resumed {{done}}. Couldn't finish {{failed}}."),
      none: msg<{ failed: number }>("Couldn't resume {{failed}}."),
    },
    delete: {
      partial: msg<{ done: number; failed: number }>("Deleted {{done}}. Couldn't finish {{failed}}."),
      none: msg<{ failed: number }>("Couldn't delete {{failed}}."),
    },
    remove: {
      partial: msg<{ done: number; failed: number }>("Removed {{done}}. Couldn't finish {{failed}}."),
      none: msg<{ failed: number }>("Couldn't remove {{failed}}."),
    },
  },
} as const);

export const noticesMessages = defineCopy('noticesMessages', {
  engine: {
    removed: msg<{ name: string | number }>('Removed {{name}}.'),
    removedMany: msg<{ count: string | number }>('Removed {{count}} transfers.'),
    removeFailed: msg<{ name: string | number }>("Couldn't remove {{name}}. Try again."),
    removeFailedMany: msg<{ count: string | number }>("Couldn't remove {{count}} transfers. Try again."),
    pauseFailed: msg<{ label: string | number }>("Couldn't pause {{label}}. Try again."),
    resumeFailed: msg<{ label: string | number }>("Couldn't resume {{label}}. Try again."),
    downloadActionFailed: msg<{ verb: string | number }>("Couldn't {{verb}}. Try again."),
  },
  bulk: {
    removed: msg<{ count: string | number }>('Removed {{count}}.'),
    unconfirmedFiles: msg<{ count: string | number }>("Couldn't confirm file cleanup for {{count}}."),
    unconfirmedRemoval: {
      singular: "Couldn't confirm removal. Check Transfers before trying again.",
      multiple: msg<{ count: number }>("Couldn't confirm {{count}} removals. Check Transfers before trying again."),
    },
    someFailed: msg<{ verb: string | number; done: string | number; failed: string | number }>("{{verb}} {{done}}. Couldn't finish {{failed}}."),
    allFailed: msg<{ verb: string | number; failed: string | number }>("Couldn't {{verb}} {{failed}}."),
  },
  search: {
    following: msg<{ title: string | number }>('Following {{title}}.'),
    alreadyFollowing: msg<{ title: string | number }>('Already following {{title}}.'),
    pageCheck: msg<{ source: string | number }>('{{source}} asks for a check. Open the result in the browser.'),
  },
  browser: {
    batchUnfinished: plural({ one: '{{count}} file was not added before Maglev closed.', other: '{{count}} files were not added before Maglev closed.' }),
    batchDone: {
      noneAdded: plural({ one: "Couldn't add {{count}} file.", other: "Couldn't add {{count}} files." }),
      queued: plural({ one: '{{count}} file added to the queue.', other: '{{count}} files added to the queue.' }),
      added: msg<{ added: number }>('Added {{added}}.'),
      duplicates: msg<{ duplicate: number }>('{{duplicate}} already in Transfers.'),
      failed: msg<{ failed: number }>('{{failed}} failed.'),
    },
    adsAllowed: msg<{ site: string | number }>('Blocking off on {{site}}.'),
    adsBlocked: msg<{ site: string | number }>('Blocking on for {{site}}.'),
    historyHostRemoved: {
      singular: msg<{ count: string | number; host: string | number }>('Removed {{count}} page from {{host}}.'),
      multiple: msg<{ count: string | number; host: string | number }>('Removed {{count}} pages from {{host}}.'),
    },
  },
  detail: {
    skippedSome: {
      singular: msg<{ n: string | number }>("Skipped {{n}} file. Finished files can't be skipped. Use Remove."),
      multiple: msg<{ n: string | number }>("Skipped {{n}} files. Finished files can't be skipped. Use Remove."),
    },
    retryIn: msg<{ seconds: string | number }>('Try again in {{seconds}} s.'),
  },
  storage: {
    filesStayed: {
      singular: msg<{ folder: string }>('1 file stayed in {{folder}}. Delete it in a file manager.'),
      multiple: msg<{ n: string | number; folder: string }>('{{n}} files stayed in {{folder}}. Delete them in a file manager.'),
    },
  },
} as const);

export const bannersMessages = defineCopy('bannersMessages', {
  feeds: {
    loadFailed: {
      title: msg<{ name: string | number }>("Couldn't load {{name}}"),
    },
  },
} as const);

export const refusedSourceMessages = defineCopy('refusedSourceMessages', {
  line: msg<{ source: string | number }>('{{source}} still refuses Maglev after the check. You can search it in the browser.'),
  open: msg<{ source: string | number }>('Open {{source}}'),
  dismiss: msg<{ source: string | number }>('Hide this line about {{source}}'),
} as const);

export const sourceCheckMessages = defineCopy('sourceCheckMessages', {
  answered: msg<{ source: string | number }>('{{source}} answered'),
  noCheck: msg<{ source: string | number }>('No check on this page? Try again, or search {{source}} in the browser.'),
  clear: {
    noPassedChecks: "Forget which sources refused Maglev. You'll be asked again.",
    passedChecks: plural({ one: "Forget the checks you passed on {{count}} site. You'll be asked again.", other: "Forget the checks you passed on {{count}} sites. You'll be asked again." }),
  },
  offSources: plural({ one: '{{count}} more source is off.', other: '{{count}} more sources are off.' }),
} as const);

export const emptyMessages = defineCopy('emptyMessages', {
  settingsSourcesNoneCover: {
    title: 'Nothing covers this',
    body: msg<{ category: string }>("No source that's on covers {{category}}."),
  },
  transfers: {
    noneInFilter: {
      title: msg<{ filter: string }>('No {{filter}} transfers'),
      body: 'Pick another filter to see more.',
    },
  },
  search: {
    idle: {
      title: {
        singular: msg<{ sources: string | number }>('Search {{sources}} source'),
        multiple: msg<{ sources: string | number }>('Search {{sources}} sources'),
      },
      body: {
        hasRecents: 'Tap the search bar for recent searches.',
      },
    },
    noResults: {
      title: 'No results',
      body: {
        sourcesOff: msg<{ query: string | number; offSources: string }>('Nothing matches "{{query}}". Try fewer words or another category. {{offSources}}'),
        allSourcesOn: msg<{ query: string | number }>('Nothing matches "{{query}}". Try fewer words or another category.'),
      },
    },
  },
  detail: {
    peersUnavailable: {
      title: "Peer details aren't available yet",
      body: msg<{ connected: string | number }>('{{connected}} connected. The list fills in shortly.'),
    },
  },
} as const);

export const trackerListMessages = defineCopy('trackerListMessages', {
  count: plural({ one: '{{count}} tracker', other: '{{count}} trackers' }),
} as const);

export const addTorrentSpaceMessages = defineCopy('addTorrentSpaceMessages', {
  selected: msg<{ n: number; of: number }>('{{n}} of {{of}} selected'),
  fits: {
    afterOtherDownloads: msg<{ leaves: string }>('Fits. Leaves {{leaves}} free after your other downloads finish.'),
    availableNow: msg<{ leaves: string }>('Fits. Leaves {{leaves}} free.'),
  },
  tight: {
    afterOtherDownloads: msg<{ leaves: string }>('Tight fit. Leaves {{leaves}} free after your other downloads finish.'),
    availableNow: msg<{ leaves: string }>('Tight fit. Leaves {{leaves}} free.'),
  },
  over: {
    otherDownloads: msg<{ over: string }>('{{over}} over the line. Untick files to fit. Your other downloads are using the rest.'),
    noOtherDownloads: msg<{ over: string }>('{{over}} over the line. Untick files to fit.'),
  },
  picked: msg<{ size: string }>('{{size}} picked'),
  roomFor: msg<{ size: string }>('Room for {{size}}'),
  stagingFree: msg<{ size: string }>('{{size}} free'),
  barLabel: {
    overLimit: msg<{ picked: string; room: string }>('{{picked}} picked. Room for {{room}}. Over the room.'),
    withinLimit: msg<{ picked: string; room: string }>('{{picked}} picked. Room for {{room}}.'),
  },
} as const);

export const spaceCheckMessages = defineCopy('spaceCheckMessages', {
  holder: {
    multipleDownloads: plural({ one: '{{name}} needs {{more}} more, and {{count}} other download needs {{othersMore}}.', other: '{{name}} needs {{more}} more, and {{count}} other downloads need {{othersMore}}.' }),
    oneDownload: msg<{ name: string; more: string }>('{{name}} needs {{more}} more.'),
  },
} as const);

export const addressMessages = defineCopy('addressMessages', {
  searchFor: msg<{ engine: string; text: string }>('Search {{engine}} for “{{text}}”'),
  goTo: msg<{ address: string }>('Go to {{address}}'),
  fill: msg<{ title: string }>('Put {{title}} in the address bar'),
} as const);

export const historyMessages = defineCopy('historyMessages', {
  todayDate: msg<{ date: string }>('Today · {{date}}'),
  yesterdayDate: msg<{ date: string }>('Yesterday · {{date}}'),
  pageCount: {
    atLeast: msg<{ count: number }>('{{count}}+ pages'),
    exact: plural({ one: '{{count}} page', other: '{{count}} pages' }),
  },
  rowMenuLabel: msg<{ title: string | number }>('Options for {{title}}'),
  removeHost: msg<{ host: string | number }>('Remove all from {{host}}'),
} as const);

export const browserTabsMessages = defineCopy('browserTabsMessages', {
  tabButtonLabel: msg<{ count: string | number }>('Tabs, {{count}} open'),
  switcher: {
    openCount: msg<{ n: number }>('Open ({{n}})'),
    groupCount: msg<{ n: number }>('Groups ({{n}})'),
    optionsFor: msg<{ title: string }>('Options for {{title}}'),
    selected: msg<{ count: number }>('{{count}} selected'),
    selectTab: msg<{ name: string }>('Select {{name}}'),
    confirmAll: {
      singular: 'Close this tab?',
      multiple: msg<{ n: number }>('Close all {{n}} tabs?'),
    },
    confirmGroups: {
      singular: 'Close this group?',
      multiple: msg<{ n: number }>('Close all {{n}} groups?'),
    },
    closeTabLabel: msg<{ title: string | number }>('Close {{title}}'),
  },
  popup: {
    alwaysAllow: msg<{ host: string | number }>('Always allow on {{host}}'),
    moreBlocked: msg<{ n: string | number }>('and {{n}} more blocked'),
  },
  thisPage: {
    blockedOnPage: msg<{ n: string | number }>('{{n}} blocked on this page'),
    clearSiteBody: msg<{ host: string }>("You'll be signed out of {{host}}."),
  },
  groups: {
    count: plural({ one: '{{count}} tab', other: '{{count}} tabs' }),
    confirmDelete: {
      named: msg<{ name: string }>('Delete {{name}}?'),
      unnamed: 'Delete this group?',
    },
    reopenLabel: plural({ one: 'Reopen {{name}}, {{count}} tab', other: 'Reopen {{name}}, {{count}} tabs' }),
    closedSelected: {
      singular: 'Tab closed.',
      multiple: msg<{ n: number }>('{{n}} tabs closed.'),
    },
    tabMenuLabel: msg<{ title: string; at: number; of: number }>('Options for {{title}}, {{at}} of {{of}}'),
    deleted: {
      named: msg<{ name: string }>('Deleted {{name}}.'),
      unnamed: 'Group deleted.',
    },
    closed: {
      named: msg<{ name: string }>('Closed {{name}}.'),
      unnamed: 'Group closed.',
    },
    added: {
      named: msg<{ name: string }>('Added to {{name}}.'),
      unnamed: 'Added to group.',
    },
    openedInGroup: {
      named: msg<{ name: string }>('Opened in {{name}}.'),
      unnamed: 'Opened in group.',
    },
    cardLabel: {
      named: plural({ one: '{{name}}, group, {{count}} tab, {{color}}', other: '{{name}}, group, {{count}} tabs, {{color}}' }),
      unnamed: plural({ one: 'Group, {{count}} tab, {{color}}', other: 'Group, {{count}} tabs, {{color}}' }),
    },
    deleteGroupLabel: {
      named: msg<{ name: string }>('Close group {{name}}'),
      unnamed: 'Close group',
    },
    colourDotLabel: msg<{ color: string }>('Color: {{color}}. Change color'),
    titleLabel: msg<{ title: string }>('{{title}}. Rename group'),
    newTabInLabel: {
      named: msg<{ name: string }>('New tab in {{name}}'),
      unnamed: 'New tab in group',
    },
    stripGroupLabel: {
      named: plural({ one: '{{name}} group, {{count}} tab. Show group', other: '{{name}} group, {{count}} tabs. Show group' }),
      unnamed: plural({ one: 'Group, {{count}} tab. Show group', other: 'Group, {{count}} tabs. Show group' }),
    },
  },
} as const);

export const foundTrayMessages = defineCopy('foundTrayMessages', {
  buttonLabel: {
    found: 'Found',
    noFiles: 'no files',
    files: plural({ one: '{{count}} file', other: '{{count}} files' }),
    failed: msg<{ failed: number }>('{{failed}} failed'),
    downloading: msg<{ downloading: number }>('{{downloading}} downloading'),
    waiting: msg<{ waiting: number }>('{{waiting}} paused or waiting'),
    finished: msg<{ finished: number }>('{{finished}} finished'),
  },
  buttonMovedVertical: msg<{ dir: string }>('Found button moved {{dir}}'),
  buttonMoved: msg<{ side: string }>('Found button moved to the {{side}}'),
  count: msg<{ n: string | number }>('{{n}} found on this page'),
  countFull: msg<{ n: string | number; most: number }>('{{n}} found · the list is full at {{most}}'),
  countWithSmall: msg<{ n: string | number; small: string | number }>('{{n}} found on this page · {{small}} small shown'),
  countOf: msg<{ k: number; n: number }>('{{k}} of {{n}} files'),
  checkingSizes: msg<{ k: number; n: number }>('{{k}} of {{n}} files, checking sizes'),
  clearAllLabel: msg<{ n: number }>('Clear all {{n}} files from the list'),
  remove: msg<{ name: string | number }>('Remove {{name}} from the list'),
  showSmall: msg<{ n: number }>('Show {{n}} small'),
  hideShownSmall: msg<{ n: number }>('Hide {{n}} small'),
  onlySmall: {
    singular: 'The one file here is small, so it is hidden.',
    multiple: msg<{ n: number }>('The {{n}} files here are small, so they are hidden.'),
  },
  typeSpoken: plural({ one: '{{label}}, {{count}} file', other: '{{label}}, {{count}} files' }),
  filtersOn: {
    none: 'Sort and filter',
    some: plural({ one: 'Sort and filter, {{count}} filter on', other: 'Sort and filter, {{count}} filters on' }),
  },
  showing: msg<{ k: number; n: number }>('Showing {{k}} of {{n}} files'),
  noName: msg<{ q: string }>('Nothing here is called "{{q}}".'),
  hiddenName: plural({ one: '{{count}} file with "{{q}}" in its name is hidden.', other: '{{count}} files with "{{q}}" in their names are hidden.' }),
  showHidden: {
    singular: 'Show it',
    multiple: 'Show them',
  },
  noneOf: {
    files: 'files',
    byKind: msg<{ kind: string }>('No {{kind}}'),
    withSize: msg<{ kind: string; size: string }>('No {{kind}} {{size}}'),
    withFormats: msg<{ kind: string; formats: string }>('No {{kind}} in {{formats}}'),
    withSizeAndFormats: msg<{ kind: string; size: string; formats: string }>('No {{kind}} {{size}} in {{formats}}'),
  },
  showNew: msg<{ n: number }>('Show {{n}} new'),
  newFiles: plural({ one: '{{count}} new file', other: '{{count}} new files' }),
  foundNew: plural({ one: '{{count}} new file found.', other: '{{count}} new files found.' }),
  shownCleared: {
    singular: 'Filters cleared to show the new file.',
    multiple: 'Filters cleared to show the new files.',
  },
  needsOk: msg<{ device: string }>("Needs your OK. It's on {{device}}, a device on your network."),
  downloadN: msg<{ n: string | number }>('Download ({{n}})'),
  copyLinksSpoken: msg<{ n: number }>('Copy {{n}} links'),
  linksCopied: {
    singular: 'Link copied',
    multiple: msg<{ n: number }>('{{n}} links copied'),
  },
  removeTickedSpoken: plural({ one: 'Remove {{count}} file from the list', other: 'Remove {{count}} files from the list' }),
  leftOut: msg<{ n: number }>('{{n}} left out. Why?'),
  leftOutOpen: msg<{ n: number }>('{{n}} left out. Hide'),
  leftWhy: {
    stream: plural({ one: '{{count}} stream. Download it on its own.', other: '{{count}} streams. Download each one on its own.' }),
    app: plural({ one: '{{count}} app. Tick it yourself if you trust the site.', other: '{{count}} apps. Tick them yourself if you trust the site.' }),
    transfers: msg<{ n: number }>('{{n}} already in Transfers.'),
    unknown: msg<{ n: number }>('{{n}} of unknown size, and a size limit is on.'),
    outside: msg<{ n: number }>('{{n}} outside your size.'),
    small: plural({ one: '{{count}} small file.', other: '{{count}} small files.' }),
  },
  addMissing: {
    singular: 'Add it',
    multiple: 'Add them',
  },
  addingToQueue: plural({ one: 'Adding {{count}} file to the queue.', other: 'Adding {{count}} files to the queue.' }),
  selectedLabel: msg<{ n: string | number }>('{{n}} selected'),
  selectedHidden: msg<{ n: number }>('{{n}} not shown'),
  overSize: msg<{ size: string }>('over {{size}}'),
  batchTitle: msg<{ n: string | number }>('Download {{n}} files'),
  batchKnown: msg<{ size: string }>('{{size}} in total'),
  unknownSizes: {
    singular: '1 file has no known size, so it is not counted.',
    multiple: msg<{ n: string | number }>('{{n}} files have no known size, so they are not counted.'),
  },
  nameField: msg<{ name: string | number }>('File name for {{name}}'),
  renameFile: msg<{ name: string | number }>('Rename {{name}}'),
  unchecked: {
    singular: "Couldn't check 1 file. It may be an app.",
    multiple: msg<{ n: string | number }>("Couldn't check {{n}} files. They may be apps."),
  },
  removed: msg<{ name: string | number }>('Removed {{name}}.'),
  removedMany: plural({ one: 'Removed {{count}} file.', other: 'Removed {{count}} files.' }),
  cleared: msg<{ n: string | number }>('Cleared {{n}} files.'),
} as const);

export const partsRowMessages = defineCopy('partsRowMessages', {
  chipDefault: msg<{ n: string | number }>('{{n}} default'),
  readDefault: msg<{ n: string | number }>('Parts, {{n}}, your default'),
  readPicked: msg<{ n: string | number }>('Parts, {{n}}, this download only'),
  readDecided: msg<{ n: number; why: string }>('Parts, {{n}}, {{why}}'),
} as const);

export const saveToCardMessages = defineCopy('saveToCardMessages', {
  newFolderHint: msg<{ root: string }>('Made inside {{root}}'),
  missingTitle: msg<{ name: string }>("Maglev can't save to {{name}}"),
} as const);

export const savedFoldersMessages = defineCopy('savedFoldersMessages', {
  remove: msg<{ name: string }>('Remove {{name}}'),
  removed: msg<{ name: string }>('Removed {{name}}.'),
  cleared: plural({ one: 'Cleared {{count}} saved folder.', other: 'Cleared {{count}} saved folders.' }),
} as const);

export const linkBatchMessages = defineCopy('linkBatchMessages', {
  found: plural({ one: 'Found {{count}} link', other: 'Found {{count}} links' }),
  foundInFile: plural({ one: '{{file}}: found {{count}} link', other: '{{file}}: found {{count}} links' }),
  review: plural({ one: 'Review {{count}} link', other: 'Review {{count}} links' }),
  counts: {
    found: msg<{ n: number }>('{{n}} found'),
    ticked: msg<{ n: number }>('{{n}} selected'),
    inTransfers: msg<{ n: number }>('{{n}} already in Transfers'),
    cantAdd: msg<{ n: number }>("{{n}} can't be added"),
  },
  add: plural({ one: 'Add {{count}} link', other: 'Add {{count}} links' }),
  capNote: msg<{ n: number }>('Select up to {{n}} links'),
  lines: {
    torrentFile: msg<{ host: string }>('Torrent file · {{host}}'),
    video: msg<{ host: string }>('Video page · {{host}}'),
    post: msg<{ host: string }>('Post · {{host}}'),
    stream: msg<{ host: string }>('Stream · {{host}}'),
    file: msg<{ host: string }>('File · {{host}}'),
    link: msg<{ host: string }>('Link · {{host}}'),
  },
  notices: {
    added: msg<{ ok: number; total: number }>('Added {{ok}} of {{total}} links.'),
    someFailed: msg<{ n: number }>("{{n}} couldn't be added."),
  },
  options: {
    row: {
      options: 'Options',
      paused: 'Add paused',
      startNow: 'Start now',
    },
    videoNote: msg<{ q: string }>('Each video gets the tallest picture up to {{q}}. Sound follows your Audio settings.'),
  },
  line: {
    adding: msg<{ at: number; total: number }>('Adding links: {{at}} of {{total}}'),
    videos: plural({ one: '{{count}} page is read one at a time.', other: '{{count}} pages are read one at a time.' }),
  },
  summary: {
    withFailures: msg<{ added: number; total: number; failed: number }>("Added {{added}} of {{total}}. {{failed}} couldn't be added."),
    allAdded: msg<{ added: number; total: number }>('Added {{added}} of {{total}}.'),
  },
  siteStopped: msg<{ site: string }>('{{site}} stopped these. The rest carried on.'),
} as const);

export const mobileDataMessages = defineCopy('mobileDataMessages', {
  wifiOnly: 'This waits for Wi-Fi.',
  size: msg<{ size: string }>("You're on mobile data. This is {{size}}."),
  links: plural({ one: "You're on mobile data. {{count}} link. Each size is known once it's checked.", other: "You're on mobile data. {{count}} links. Each size is known once it's checked." }),
} as const);

export const tabsMessages = defineCopy('tabsMessages', {
  reorder: {
    position: msg<{ n: number; total: number }>('Position {{n}} of {{total}}'),
    moveUp: msg<{ name: string }>('Move {{name}} up'),
    moveDown: msg<{ name: string }>('Move {{name}} down'),
  },
} as const);

export const appIconMessages = defineCopy('appIconMessages', {
  a11y: {
    selected: msg<{ name: string }>('{{name}} app icon, selected'),
    withoutSelected: msg<{ name: string }>('{{name}} app icon'),
  },
} as const);

export const playMessages = defineCopy('playMessages', {
  a11y: msg<{ name: string }>('Play {{name}}'),
} as const);

export const storageMessages = defineCopy('storageMessages', {
  removeSelected: msg<{ n: number }>('Review removal ({{n}})'),
  confirmBody: plural({ one: 'This removes {{count}} item and deletes up to {{size}} from your phone. There is no undo.', other: 'This removes {{count}} items and deletes up to {{size}} from your phone. There is no undo.' }),
  removed: plural({ one: 'Removed {{count}} item.', other: 'Removed {{count}} items.' }),
} as const);

export const sortByTypeMessages = defineCopy('sortByTypeMessages', {
  unwritableBanner: {
    title: msg<{ folderName: string }>("{{folderName}} folder can't be used"),
    body: msg<{ rootName: string }>('New downloads for this type go straight into {{rootName}} instead. Rename the folder or check it in Files.'),
  },
  renameSheet: {
    title: msg<{ folderName: string }>('Rename the {{folderName}} folder'),
    useDefault: msg<{ def: string }>('Use "{{def}}"'),
    takenError: msg<{ otherName: string }>('{{otherName}} already uses this name.'),
  },
  preview: {
    torrentLargestDecides: msg<{ fileName: string }>('Sorted by type. The largest file you ticked decides: {{fileName}}.'),
    unwritableFallback: msg<{ folderName: string; rootName: string }>("The {{folderName}} folder can't be used, so this goes to {{rootName}}."),
  },
  transferRow: {
    savedToRoot: msg<{ rootName: string }>('Done · Saved to the {{rootName}} folder'),
  },
  detailBanner: {
    title: msg<{ rootName: string }>('Saved to the {{rootName}} folder'),
    body: msg<{ folderName: string }>("Maglev couldn't write to {{folderName}}, so it saved here."),
  },
} as const);

export const backupMessages = defineCopy('backupMessages', {
  exportAction: msg<{ n: number }>('Export backup ({{n}})'),
  last: msg<{ when: string }>('Last backup {{when}}'),
  exportOmittedDownloads: plural({ one: '{{count}} download link was left out of this backup.', other: '{{count}} download links were left out of this backup.' }),
  added: msg<{ n: number }>('{{n}} added'),
  skipped: msg<{ n: number }>('{{n}} already here, skipped'),
  failed: msg<{ n: number }>("{{n}} couldn't be added"),
  queued: plural({ one: '{{count}} download is being read and will show in Downloads when it is ready', other: '{{count}} downloads are being read and will show in Downloads when they are ready' }),
  expired: plural({ one: "{{count}} download couldn't be restored because its link expired", other: "{{count}} downloads couldn't be restored because their links expired" }),
  signInAgain: msg<{ name: string }>('Sign in again to {{name}}'),
  defaultFolder: msg<{ n: number }>("{{n}} set to use this phone's default folder"),
  sortFoldersReset: {
    singular: msg<{ folder: string }>("Restored. One folder name wasn't valid, so {{folder}} went back to its default."),
    multiple: msg<{ folders: string }>("Restored. Some folder names weren't valid, so {{folders}} went back to their defaults."),
  },
  started: msg<{ n: number }>('Started {{n}}'),
  restoredTorrentsNotStarted: plural({ one: "Couldn't start {{count}} restored torrent. Check Transfers.", other: "Couldn't start {{count}} restored torrents. Check Transfers." }),
} as const);

export const statsMessages = defineCopy('statsMessages', {
  emptyRange: {
    title: msg<{ period: string }>('Nothing downloaded {{period}}'),
  },
  hero: {
    month: msg<{ m: string }>('downloaded in {{m}}'),
    monthOpen: msg<{ m: string }>('downloaded in {{m}} so far'),
    year: msg<{ y: string }>('downloaded in {{y}}'),
    yearOpen: msg<{ y: string }>('downloaded in {{y}} so far'),
    vs: {
      more: {
        currentYear: msg<{ size: string; what: string }>('{{size}} more than {{what}} so far'),
        pastYear: msg<{ size: string; what: string }>('{{size}} more than {{what}}'),
      },
      less: {
        currentYear: msg<{ size: string; what: string }>('{{size}} less than {{what}} so far'),
        pastYear: msg<{ size: string; what: string }>('{{size}} less than {{what}}'),
      },
    },
    same: msg<{ what: string }>('Same as {{what}}'),
    since: msg<{ d: string }>('Since {{d}}'),
  },
  tiles: {
    failed: msg<{ n: string }>('{{n}} failed'),
    ofBytes: msg<{ p: number }>('{{p}}% of finished bytes'),
  },
  cargo: {
    items: plural({ one: '{{count}} item', other: '{{count}} items' }),
  },
  saved: {
    albums: plural({ one: 'in {{count}} album or playlist', other: 'in {{count}} albums or playlists' }),
  },
  quality: {
    mostly: msg<{ q: string }>('Mostly {{q}}.'),
    picked4k: plural({ one: ' You picked 4K {{count}} time.', other: ' You picked 4K {{count}} times.' }),
    videos: plural({ one: '{{count}} video', other: '{{count}} videos' }),
    tracks: plural({ one: '{{count}} track', other: '{{count}} tracks' }),
    photosUnit: plural({ one: '{{count}} photo', other: '{{count}} photos' }),
  },
  speed: {
    debridFaster: msg<{ x: string }>('Debrid ran {{x}}× faster than your torrents.'),
    boostFaster: msg<{ x: string }>('Boosted downloads ran {{x}}× faster than your others from the same site.'),
    boosted: plural({ one: '{{count}} download boosted', other: '{{count}} downloads boosted' }),
    usually: msg<{ h: string }>('Downloads usually finish around {{h}}'),
    heatRead: {
      busiest: msg<{ d: string; from: string; to: string; n: string }>('{{d}} {{from}}–{{to}} · {{n}} finished · busiest'),
      regular: msg<{ d: string; from: string; to: string; n: string }>('{{d}} {{from}}–{{to}} · {{n}} finished'),
    },
    histMost: msg<{ a: string; b: string }>('Most ran at {{a}} to {{b}} MB/s. Tap a bar to read it.'),
    histTop: msg<{ a: string }>('Most ran at {{a}} MB/s or more. Tap a bar to read it.'),
    histRead: plural({ one: '{{k}} MB/s · {{count}} download', other: '{{k}} MB/s · {{count}} downloads' }),
  },
  blocker: {
    since: msg<{ d: string }>('Counting since {{d}}'),
  },
  streak: {
    longest: msg<{ n: string; span: string }>('Longest: {{n}}, {{span}}'),
    milestones: {
      tb1: msg<{ gb: string }>('{{gb}} of 1,024 GB'),
      dl5000: msg<{ n: string }>('{{n}} of 5,000'),
    },
  },
  year: {
    teaser: msg<{ y: string }>('Your {{y}} card arrives on 1 December'),
    here: msg<{ y: string }>('Your {{y}} card is here until 31 January. Pick what it shows, then share it.'),
    sheetTitle: msg<{ y: string }>('Your {{y}} card'),
    downloadsUnit: plural({ one: '{{count}} download', other: '{{count}} downloads' }),
    kicker: msg<{ y: string }>('My {{y}} on Maglev'),
    story: {
      withCount: {
        afterDark: plural({ one: '{{count}} download, mostly after dark.', other: '{{count}} downloads, mostly after dark.' }),
        anyTime: plural({ one: '{{count}} download.', other: '{{count}} downloads.' }),
      },
      withoutCount: {
        afterDark: 'Mostly after dark.',
      },
    },
  },
  prev: msg<{ k: string }>('Previous {{k}}'),
  next: msg<{ k: string }>('Next {{k}}'),
} as const);

export const photoMessages = defineCopy('photoMessages', {
  row: msg<{ position: number }>('Photo {{position}}'),
  size: {
    withDimensions: msg<{ width: number; height: number }>('{{width}} × {{height}}'),
    fullSize: 'Full size',
  },
  one: {
    withDimensions: msg<{ width: number; height: number }>('Photo · {{width}} × {{height}}'),
    fullSize: 'Photo',
  },
  youllGetOne: {
    withDimensions: msg<{ width: number; height: number }>("You'll get the photo · {{width}} × {{height}}"),
    fullSize: "You'll get the photo",
  },
  youllGetSome: plural({ one: "You'll get {{count}} photo", other: "You'll get {{count}} photos" }),
  picked: msg<{ k: number; n: number }>('{{k}} of {{n}} picked'),
  tileName: {
    photo: msg<{ place: number; count: number }>('Photo {{place}} of {{count}}'),
    video: msg<{ place: number; count: number }>('Video {{place}} of {{count}}'),
  },
  enlarge: msg<{ name: string }>('Enlarge {{name}}'),
  namesHint: msg<{ ext: string }>('Each photo gets its number: 2.{{ext}}, 3.{{ext}}…'),
  videoRow: msg<{ position: number }>('Video {{position}}'),
  youllGetItems: {
    videosOnly: plural({ one: "You'll get {{count}} video", other: "You'll get {{count}} videos" }),
    photosOnly: plural({ one: "You'll get {{count}} photo", other: "You'll get {{count}} photos" }),
    onePhoto: plural({ one: "You'll get 1 photo and {{count}} video", other: "You'll get 1 photo and {{count}} videos" }),
    severalPhotos: plural({ one: "You'll get {{photos}} photos and {{count}} video", other: "You'll get {{photos}} photos and {{count}} videos" }),
  },
  allOneByOne: {
    best: 'Photos full size, videos at their best, saved one after another.',
    limitedQuality: msg<{ quality: string }>('Photos full size, videos up to {{quality}}, saved one after another.'),
  },
} as const);

export const quickShareMessages = defineCopy('quickShareMessages', {
  sendingTo: msg<{ service: string }>('Sending to {{service}}'),
  notEnoughSpace: {
    otherDownloads: msg<{ shortfall: string }>('Not enough space. Free up {{shortfall}} to download this. Your other downloads are using the rest.'),
    noOtherDownloads: msg<{ shortfall: string }>('Not enough space. Free up {{shortfall}} to download this.'),
  },
  someKept: msg<{ kept: number; total: number }>("Added {{kept}} of {{total}} files. The rest couldn't be read."),
  video: {
    upTo: msg<{ quality: string }>('Up to {{quality}}'),
    videosAndPhotos: msg<{ quality: string }>('Videos up to {{quality}}, photos full size'),
    postVideos: msg<{ n: number }>('This post has {{n}} videos. Maglev saves the first.'),
    tooLong: msg<{ host: string }>('{{host}} took too long to answer'),
    freeUp: msg<{ size: string }>('Free up {{size}} to download it.'),
  },
} as const);

export const watchMessages = defineCopy('watchMessages', {
  rowValue: {
    none: 'None',
    some: plural({ one: '{{count}} title', other: '{{count}} titles' }),
  },
  watching: msg<{ q: string }>('Watching "{{q}}"'),
  lastNew: msg<{ name: string }>('Last new: {{name}}'),
  riskyBanner: msg<{ names: string }>('Risky source: {{names}}'),
} as const);

export const updateMessages = defineCopy('updateMessages', {
  check: {
    busy: {
      withTime: msg<{ time: string }>('GitHub is busy right now. Try again after {{time}}.'),
      later: 'GitHub is busy right now. Try again later.',
    },
  },
  newerAndroid: msg<{ version: string; needs: string; stays: string; here: string }>('Maglev {{version}} needs Android {{needs}}. This phone stays on {{stays}}, the last version for Android {{here}}.'),
  available: msg<{ version: string }>('Maglev {{version}} is available'),
  managedBy: {
    accrescent: 'Updates come from Accrescent.',
    store: 'Updates come from the app store you installed Maglev from.',
    fdroid: 'Updates come from F-Droid.',
    obtainium: 'Updates come from Obtainium.',
    play: 'Updates come from Google Play.',
  },
  card: {
    title: msg<{ version: string }>('Maglev {{version}}'),
    ready: msg<{ version: string }>('Maglev {{version}} is ready'),
  },
  notices: {
    checkFirstAt: msg<{ time: string }>("Couldn't check the update again. Try again after {{time}}."),
  },
} as const);

export const listsMessages = defineCopy('listsMessages', {
  adList: {
    updated: msg<{ when: string }>('Updated {{when}}'),
  },
  sources: {
    updated: msg<{ when: string }>('Updated {{when}}'),
    checked: msg<{ when: string }>('Checked {{when}}'),
  },
  values: {
    updatedSources: msg<{ n: string | number }>('Updated. {{n}} sources changed'),
  },
  providers: {
    turnedOffWithNote: msg<{ note: string }>('Turned off by Maglev. {{note}}'),
  },
} as const);

export const findMessages = defineCopy('findMessages', {
  count: msg<{ n: string | number; total: string | number }>('{{n}}/{{total}}'),
  matchLabel: msg<{ n: string | number; total: string | number }>('Match {{n}} of {{total}}'),
} as const);

export const textSizeMessages = defineCopy('textSizeMessages', {
  value: msg<{ percent: string | number }>('{{percent}}%'),
} as const);

export const subtitleSettingsMessages = defineCopy('subtitleSettingsMessages', {
  languages: {
    noMatch: msg<{ query: string }>('No language matches "{{query}}".'),
    moveUp: msg<{ name: string }>('Move {{name}} up'),
    moveDown: msg<{ name: string }>('Move {{name}} down'),
    remove: msg<{ name: string }>('Remove {{name}}'),
  },
  sources: {
    on: msg<{ n: number }>('On · {{n}}'),
    listLine: msg<{ when: string }>('Source list: {{when}}'),
    toggle: msg<{ name: string }>('Use {{name}} for subtitles'),
  },
  opensubtitles: {
    banners: {
      exhaustedBody: msg<{ time: string }>('More at {{time}}. Search still works without downloading.'),
    },
    sheet: {
      quotaUsedUp: msg<{ time: string }>('Out of OpenSubtitles downloads until {{time}}'),
      quotaLeft: msg<{ remaining: number; limit: number }>('OpenSubtitles · {{remaining}} of {{limit}} left today'),
    },
  },
} as const);

export const networkAdvancedMessages = defineCopy('networkAdvancedMessages', {
  rules: plural({ one: '{{count}} rule', other: '{{count}} rules' }),
} as const);

export const networkMessages = defineCopy('networkMessages', {
  boost: {
    limitUnitLabel: msg<{ unit: string }>('Unit: {{unit}}. Tap to change.'),
    stripLimitDay: msg<{ size: string }>("You've used today's {{size}}. Wi-Fi carries on."),
    stripLimitMonth: msg<{ size: string }>("You've used this month's {{size}}. Wi-Fi carries on."),
    stripHot: {
      unknownTemperature: 'Your phone is hot. Boost mode comes back when it cools.',
      withTemperature: msg<{ tempC: number }>('Your phone is hot ({{tempC}}°C). Boost mode comes back when it cools.'),
    },
    connectionsOnMobile: msg<{ n: number }>('{{n}} on mobile data'),
  },
} as const);

export const pageMenuMessages = defineCopy('pageMenuMessages', {
  files: {
    found: msg<{ n: number }>('Found · {{n}}'),
    empty: 'Found',
  },
  siteCookiesOn: msg<{ site: string }>('On for {{site}} only.'),
  popupsSummary: msg<{ mode: string }>('Pop-ups: {{mode}}'),
  blockedHere: msg<{ n: string | number }>('{{n}} blocked here'),
} as const);

export const siteSheetMessages = defineCopy('siteSheetMessages', {
  blockedOnPage: msg<{ n: string | number }>('{{n}} blocked on this page'),
  redirectFrom: msg<{ host: string }>('From {{host}}'),
} as const);

export const blockedPageMessages = defineCopy('blockedPageMessages', {
  trackerBody: msg<{ host: string; list: string }>('This link goes through {{host}}, which is on {{list}}, a list of sites that track you.'),
  scamBody: msg<{ host: string; list: string }>('{{host}} is on {{list}}, a list of sites known for scams and malware.'),
  adBody: msg<{ host: string; list: string }>('{{host}} is on {{list}}, a list of ad and tracker addresses.'),
  unknownBody: msg<{ host: string }>('{{host}} is on one of your filter lists.'),
} as const);

export const playlistMessages = defineCopy('playlistMessages', {
  omittedVideos: plural({ one: 'Maglev skipped {{count}} unavailable video.', other: 'Maglev skipped {{count}} unavailable videos.' }),
  tryAgainFailed: msg<{ n: number }>('Try again for {{n}} failed'),
  picked: msg<{ n: number; total: number }>('{{n}} of {{total}} picked'),
  showingFirst: msg<{ shown: number; total: number }>('Showing the first {{shown}} of {{total}}'),
  noLink: plural({ one: '{{count}} video left out. The site gave no link to it.', other: '{{count}} videos left out. The site gave no links to them.' }),
  rangeError: msg<{ total: number }>('Use numbers from 1 to {{total}}, with From first.'),
  toDownload: plural({ one: '{{count}} video to download', other: '{{count}} videos to download' }),
  capNote: msg<{ limit: string; picked: string }>('Only the first {{limit}} of {{picked}} videos are added at once. Pick the rest again afterwards.'),
  adding: msg<{ at: number; total: number }>('Adding {{at}} of {{total}}…'),
  summary: {
    done: {
      withDuplicates: {
        withFailures: msg<{ added: number; total: number; already: number; notAdded: number }>("Added {{added}} of {{total}}. {{already}} already in Maglev. {{notAdded}} couldn't be downloaded."),
        noFailures: msg<{ added: number; total: number; already: number }>('Added {{added}} of {{total}}. {{already}} already in Maglev.'),
      },
      withoutDuplicates: {
        withFailures: msg<{ added: number; total: number; notAdded: number }>("Added {{added}} of {{total}}. {{notAdded}} couldn't be downloaded."),
        noFailures: msg<{ added: number; total: number }>('Added {{added}} of {{total}}.'),
      },
    },
    full: {
      withDuplicates: msg<{ added: number; total: number; already: number }>('Storage full. Added {{added}} of {{total}}. {{already}} already in Maglev.'),
      withoutDuplicates: msg<{ added: number; total: number }>('Storage full. Added {{added}} of {{total}}.'),
    },
    stopped: {
      withDuplicates: msg<{ added: number; total: number; already: number }>('Stopped. Added {{added}} of {{total}}. {{already}} already in Maglev.'),
      withoutDuplicates: msg<{ added: number; total: number }>('Stopped. Added {{added}} of {{total}}.'),
    },
  },
} as const);

export const playlistSongsMessages = defineCopy('playlistSongsMessages', {
  noLink: plural({ one: '{{count}} song left out. The site gave no link to it.', other: '{{count}} songs left out. The site gave no links to them.' }),
  toDownload: plural({ one: '{{count}} song to download', other: '{{count}} songs to download' }),
  capNote: msg<{ limit: string; picked: string }>('Only the first {{limit}} of {{picked}} songs are added at once. Pick the rest again afterwards.'),
} as const);

export const signInMessages = defineCopy('signInMessages', {
  needsBody: msg<{ site: string }>('{{site}} only shows this video to people who are signed in.'),
  signInTo: msg<{ site: string }>('Sign in to {{site}}'),
  signedInTo: msg<{ site: string }>('Signed in to {{site}}'),
  askNextTime: msg<{ site: string }>('Use your account on {{site}} automatically next time?'),
  queueUseAccount: msg<{ n: number }>('Use my account for these {{n}} videos'),
  queueNextTime: msg<{ site: string }>('Also use it on {{site}} next time'),
  queueListStoppedLine: msg<{ reason: string }>('The list stopped. {{reason}}'),
  queueNeedAccount: msg<{ n: number }>('{{n}} need your account'),
  listStoppedRateLimited: {
    site: msg<{ site: string }>('{{site}} is limiting your account or connection for now.'),
    withoutSite: 'YouTube is limiting your account for up to an hour.',
  },
  listStoppedNotSignedIn: msg<{ site: string }>("Maglev isn't signed in to {{site}}."),
  settingsRowMore: msg<{ site: string; n: number }>('{{site}} and {{n}} more'),
  removeTitle: msg<{ site: string }>('Stop using your account on {{site}}?'),
  removeSignOutCaption: msg<{ site: string }>("Also signs you out of {{site}} in Maglev's browser."),
  fileCovers: msg<{ list: string; date: string }>('Covers {{list}}. Imported {{date}}.'),
  imported: plural({ one: 'Imported cookies for {{count}} site.', other: 'Imported cookies for {{count}} sites.' }),
} as const);

export const videoReadErrorMessages = defineCopy('videoReadErrorMessages', {
  videoReadErrorTitle: {
    network: "You're offline",
    readTimeout: 'The site took too long',
    siteUnavailable: {
      post: "This post isn't available",
      video: "This video isn't available",
    },
    siteSignInRefused: {
      post: "Your account can't see this",
    },
    siteProtected: "Maglev can't save this video",
    streamLive: "This video isn't ready yet",
    siteNoVideo: {
      post: "Couldn't read this post",
      video: 'No media here',
    },
    siteNotSupported: "Maglev can't save this one yet",
    outdated: 'Video support needs an update',
    videoSitesUnavailable: "Video sites aren't available",
    siteReaderFailed: "Video reader couldn't start",
    siteJsEngineFailed: "Can't read YouTube on this phone",
    siteBlocksReader: 'This site is blocking Maglev',
    song: "Couldn't read this song",
    page: "Couldn't read this link",
    post: "Couldn't read this post",
    video: "Couldn't read this video",
  },
} as const);

export const relinkMessages = defineCopy('relinkMessages', {
  waitingBody: msg<{ name: string }>('Maglev will use its link for {{name}}.'),
  useFor: msg<{ name: string }>('Use this link for {{name}}'),
} as const);

export const sessionMessages = defineCopy('sessionMessages', {
  stripWait: {
    minutes: plural({
      one: "The site can't answer yet. Try again in {{count}} minute.",
      other: "The site can't answer yet. Try again in {{count}} minutes.",
    }),
    seconds: plural({
      one: "The site can't answer yet. Try again in {{count}} second.",
      other: "The site can't answer yet. Try again in {{count}} seconds.",
    }),
  },
  taken: msg<{ name: string }>('{{name}} is downloading again.'),
  takenPaused: msg<{ name: string }>('The link works again. {{name}} is still paused.'),
} as const);

export const existingFilesMessages = defineCopy('existingFilesMessages', {
  readyLead: msg<{ ready: number; toGo: number }>('{{ready}} ready · {{toGo}} to go'),
  filesHere: {
    title: plural({ one: '{{count}} file already here', other: '{{count}} files already here' }),
    pickFolder: msg<{ name: string }>('Pick {{name}}.'),
  },
  differ: {
    title: plural({ one: '{{count}} file is different', other: '{{count}} files are different' }),
    more: msg<{ n: number }>('and {{n}} more'),
    keptAside: msg<{ names: string }>("Maglev's copy is saved as {{names}}"),
  },
  cantUse: {
    space: msg<{ more: string }>('Not enough space · {{more}} more'),
  },
  checking: {
    bar: msg<{ done: string; total: string }>('{{done}} of {{total}} checked'),
    notHere: plural({ one: '{{count}} file', other: '{{count}} files' }),
  },
} as const);

export const audioMessages = defineCopy('audioMessages', {
  mp3Above: msg<{ kbps: number }>('Higher than the source ({{kbps}} kbps): bigger, not better'),
} as const);

export const queueMessages = defineCopy('queueMessages', {
  groupTitle: msg<{ n: number }>('Not started · {{n}}'),
  startAllPartly: {
    started: msg<{ started: number }>('Started {{started}}.'),
    held: plural({ one: '{{count}} waits for free space.', other: '{{count}} wait for free space.' }),
    failed: msg<{ failed: number }>("Couldn't start {{failed}}."),
  },
} as const);

export const transfersMenuMessages = defineCopy('transfersMenuMessages', {
  finishedCount: msg<{ n: number }>('{{n}} finished'),
  showHidden: msg<{ n: number }>('Show hidden messages ({{n}})'),
} as const);

export const filesMissingMessages = defineCopy('filesMissingMessages', {
  lead: {
    singular: '1 file missing',
    multiple: {
      multiple: msg<{ n: number }>('{{n}} files missing'),
      unknown: 'Files missing',
    },
  },
} as const);

export const copiedMessages = defineCopy('copiedMessages', {
  code: msg<{ word: string }>('{{word}} copied'),
} as const);

export const recognisedMessages = defineCopy('recognisedMessages', {
  line: msg<{ what: string }>('Recognized: {{what}}'),
  video: msg<{ site: string }>('{{site}} video'),
  post: msg<{ site: string }>('{{site}} post'),
  song: msg<{ site: string }>('{{site}} song'),
  share: {
    folder: msg<{ site: string }>('{{site}} folder'),
    file: msg<{ site: string }>('{{site}} file'),
  },
  songs: msg<{ site: string }>('{{site}} album or playlist'),
  artist: msg<{ site: string }>('{{site}} artist'),
  featured: msg<{ site: string }>('{{site}} playlist'),
  other: msg<{ host: string }>('Link to {{host}}'),
} as const);

export const existingFileMessages = defineCopy('existingFileMessages', {
  part: {
    parts: plural({ one: '{{done}} of {{count}} part', other: '{{done}} of {{count}} parts' }),
  },
  percent: msg<{ n: number }>('{{n}}%'),
  height: msg<{ h: number }>('{{h}}p'),
} as const);

export const messageBarMessages = defineCopy('messageBarMessages', {
  counted: {
    link: {
      added: plural({ one: 'Added {{count}} link.', other: 'Added all {{count}} links.' }),
      addingOne: 'Adding 1 link',
      addingMany: msg<{ done: number; total: number }>('Adding {{done}} of {{total}} links'),
      addingAnnounce: plural({ one: 'Adding {{count}} link', other: 'Adding {{count}} links' }),
      arrived: plural({ one: '{{count}} link added', other: 'All {{count}} links added' }),
    },
    photo: {
      added: plural({ one: 'Added {{count}} photo.', other: 'Added all {{count}} photos.' }),
      addingOne: 'Adding 1 photo',
      addingMany: msg<{ done: number; total: number }>('Adding {{done}} of {{total}} photos'),
      addingAnnounce: plural({ one: 'Adding {{count}} photo', other: 'Adding {{count}} photos' }),
      arrived: plural({ one: '{{count}} photo added', other: 'All {{count}} photos added' }),
    },
    video: {
      added: plural({ one: 'Added {{count}} video.', other: 'Added all {{count}} videos.' }),
      addingOne: 'Adding 1 video',
      addingMany: msg<{ done: number; total: number }>('Adding {{done}} of {{total}} videos'),
      addingAnnounce: plural({ one: 'Adding {{count}} video', other: 'Adding {{count}} videos' }),
      arrived: plural({ one: '{{count}} video added', other: 'All {{count}} videos added' }),
    },
    song: {
      added: plural({ one: 'Added {{count}} song.', other: 'Added all {{count}} songs.' }),
      addingOne: 'Adding 1 song',
      addingMany: msg<{ done: number; total: number }>('Adding {{done}} of {{total}} songs'),
      addingAnnounce: plural({ one: 'Adding {{count}} song', other: 'Adding {{count}} songs' }),
      arrived: plural({ one: '{{count}} song added', other: 'All {{count}} songs added' }),
    },
    item: {
      added: plural({ one: 'Added {{count}} item.', other: 'Added all {{count}} items.' }),
      addingOne: 'Adding 1 item',
      addingMany: msg<{ done: number; total: number }>('Adding {{done}} of {{total}} items'),
      addingAnnounce: plural({ one: 'Adding {{count}} item', other: 'Adding {{count}} items' }),
      arrived: plural({ one: '{{count}} item added', other: 'All {{count}} items added' }),
    },
  },
  more: msg<{ n: number }>('+{{n}}'),
  arrived: {
    duplicates: {
      allDuplicates: msg<{ n: number }>('{{n}} already in Maglev'),
      someDuplicates: msg<{ added: number; already: number }>('{{added}} added, {{already}} already in Maglev'),
    },
  },
  label: plural({ one: 'Message bar, {{count}} item. {{line}}', other: 'Message bar, {{count}} items. {{line}}' }),
  hideArrival: msg<{ line: string }>('Hide "{{line}}"'),
} as const);

export const folderViewMessages = defineCopy('folderViewMessages', {
  files: plural({ one: '{{count}} file', other: '{{count}} files' }),
  filesOf: msg<{ k: number; n: number }>('{{k}} of {{n}} files'),
  backTo: msg<{ name: string }>('Back to {{name}}'),
  upLabel: msg<{ to: string }>('Up one folder, back to {{to}}'),
  ticked: {
    some: msg<{ k: number; n: number }>('{{k}} of {{n}} ticked'),
  },
  wanted: {
    some: msg<{ k: number; n: number }>('{{k}} of {{n}} wanted'),
  },
  selection: {
    some: msg<{ k: number; n: number }>('{{k}} of {{n}} selected'),
  },
  missing: msg<{ n: number }>('{{n}} missing'),
  selectAllIn: msg<{ name: string }>('Select all files in {{name}}'),
  deselectAllIn: msg<{ name: string }>('Deselect all files in {{name}}'),
  tickFolder: msg<{ name: string }>('Include all files in {{name}}'),
  selectFolder: msg<{ name: string }>('Select all files in {{name}}'),
  matches: plural({ one: '{{count}} match', other: '{{count}} matches' }),
  only: msg<{ kind: string }>('{{kind}} only'),
  selectedOf: msg<{ a: string; b: string }>('{{a}} of {{b}} selected'),
  doneOf: msg<{ a: string; b: string }>('{{a}} of {{b}} done'),
  doneLine: {
    skipped: msg<{ files: number; skipped: number }>('{{files}} files · {{skipped}} skipped'),
    withoutSkipped: msg<{ files: number }>('{{files}} files'),
  },
  doneFilesOf: {
    skipped: msg<{ k: number; n: number; skipped: number }>('{{k}} of {{n}} files · {{skipped}} skipped'),
    withoutSkipped: msg<{ k: number; n: number }>('{{k}} of {{n}} files'),
  },
} as const);

export const connectionTestMessages = defineCopy('connectionTestMessages', {
  action: msg<{ name: string }>("Test this download's connection: {{name}}"),
  host: msg<{ host: string }>('Host: {{host}}'),
  phone: {
    withProxy: msg<{ api: number }>('Android API {{api}} · proxy on'),
    direct: msg<{ api: number }>('Android API {{api}} · no proxy'),
  },
  yes: 'yes',
  no: 'no',
  sent: msg<{ cookie: string; referer: string; origin: string; userAgent: string }>(
    'Sent: cookie {{cookie}}, referer {{referer}}, origin {{origin}}, user agent {{userAgent}}',
  ),
  redirect: msg<{ host: string }>('redirects to {{host}}'),
  unsent: msg<{ names: string }>('not sent: {{names}}'),
  skipped: msg<{ why: string }>('Skipped: {{why}}'),
  noAnswer: {
    withReason: msg<{ why: string }>('No answer: {{why}}'),
    noReason: 'No answer',
  },
  failed: msg<{ why: string }>("The test didn't run: {{why}}"),
} as const);
