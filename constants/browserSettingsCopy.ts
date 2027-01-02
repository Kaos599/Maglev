/**
 * Copy for Settings › Browser: the hub, its section screens and the site lists.
 * Kept apart from copy.ts so the browser settings land in one place. Titles are the visible labels the settings
 * search index matches (utils/settingsIndex.ts).
 */
import type { BrowserPrefs, PopupPolicy } from '../utils/prefs/browser';
import type { CustomEngine, SearchEngine } from '../utils/browserUrl';
import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg, plural } from '../utils/i18n/messages.ts';

export type HubSection = 'general' | 'startPage' | 'privacy' | 'blocking' | 'more';

const browserSettingsMessages = defineCopy('browserSettings', {
  searchEngineNames: { duckduckgo: 'DuckDuckGo', google: 'Google', bing: 'Bing', brave: 'Brave' },
  popupShort: { ask: 'Ask', block: 'Block', allow: 'Allow' },

  browserSettings: {
  hubTitle: 'Browser',
  sections: {
    general: 'General',
    startPage: 'Start page',
    privacy: 'Privacy and site data',
    blocking: 'Ads and pop-ups',
    blocklists: 'Filter lists',
    extras: 'Found files and security',
  },
  /** Hub group headers, then the section headers on each screen. */
  groups: { browsing: 'Browsing', privacySafety: 'Privacy and safety', pages: 'Your pages', more: 'More' },
  headers: {
    toolbar: 'Toolbar',
    searchEngine: 'Search engine',
    textSize: 'Text size',
    pages: 'Pages',
    ads: 'Ads',
    popups: 'Pop-ups and redirects',
    history: 'History',
    cookies: 'Cookies and site data',
    blankTab: 'On a blank tab',
    foundFiles: 'Found files',
    security: 'Security',
    blockList: 'Block list',
    listAddresses: 'List addresses',
    otherApps: 'Links from other apps',
  },
  /** One line under each pop-up choice. */
  popupLines: {
    ask: 'A card asks before a pop-up opens.',
    block: 'Pop-ups never open.',
    allow: 'Pop-ups open in a new tab.',
  },
  textPreview: 'The quick brown fox jumps over the lazy dog.',
  privacy: {
    blockCookies: 'Block cookies from other sites',
    blockCookiesSubtitle: 'Stops other sites from following you across pages.',
    gpc: 'Ask sites not to sell or share my data',
    gpcSubtitle: 'Tells every site you visit. Some only see it on pages you open yourself.',
  },
  advanced: {
    httpsFirst: 'Use https when possible',
    httpsFirstSubtitle: 'Opens the secure version of a site first, and falls back to http if it fails.',
  },
  general: {
    toolbarPosition: 'Address bar position',
    toolbarShortcut: 'Toolbar shortcut',
    toolbarTop: 'Top',
    toolbarBottom: 'Bottom',
    shortcuts: { back: 'Back', forward: 'Forward', home: 'Home', newTab: 'New tab', found: 'Found' },
    desktopSite: 'Desktop site by default',
    desktopSiteSubtitle: 'Ask sites for their desktop version by default.',
    engineCaption: 'Used when you type words instead of an address.',
    openLinks: 'Open links from other apps',
    openLinksSubtitle: 'Shows Maglev when you tap Open with on a link.',
    openLinksCaption: "Web pages open in Maglev's browser. File and video links open a download card.",
    openLinksDefaultNote: 'Maglev is your default browser.',
    openLinksOffNotice: 'Maglev is no longer your default browser.',
    openLinksFailed: "Couldn't change this. Try again.",
    addEngine: 'Add search engine',
    addEngineSubtitle: 'Use a site such as SearXNG or Kagi.',
    editEngine: 'Edit search engine',
    nameField: 'Name',
    namePlaceholder: 'SearXNG',
    addressField: 'Search address',
    addressHelper: 'Use %s where the search words go, like https://example.com/search?q=%s',
    save: 'Save',
    full: msg<{ max: number }>('You can add up to {{max}} search engines. Remove one to add another.'),
    editLabel: msg<{ name: string }>('Edit {{name}}'),
    deleteLabel: msg<{ name: string }>('Delete {{name}}'),
    deleted: msg<{ name: string }>('Removed {{name}}.'),
    deletedFallback: msg<{ name: string }>('Removed {{name}}. Searching with DuckDuckGo now.'),
    undo: 'Undo',
  },
  startPage: {
    showFrequent: 'Show often visited sites',
    showFrequentSubtitle: 'Sites you open most, from your history.',
    showBookmarks: 'Show bookmarks',
    showBookmarksSubtitle: 'Your saved pages, shown as tiles.',
    caption: 'Recent pages still show below the start page when history is saved.',
    allHidden: { title: 'Start page is empty', body: 'Turn a section back on under Start page in Browser settings.' },
  },
  blocking: {
    adBlock: 'Ad blocking',
    adBlockSubtitle: 'Blocks ads and trackers on the pages you open.',
    blocklists: 'Filter lists',
    blocklistsSubtitle: 'The lists of ads and trackers Maglev blocks.',
    /** "7 lists on, updated 3 h ago". */
    listsSummaryNow: plural({ one: '{{count}} list on', other: '{{count}} lists on' }),
    listsSummaryUpdated: plural({ one: '{{count}} list on, updated {{when}}', other: '{{count}} lists on, updated {{when}}' }),
    offSummary: 'Off while Ad blocking is off',
    adSites: 'Allowed sites',
    adSitesCaption: 'Sites with blocking off. Remove one to block it again.',
    sitesNone: 'None',
    sitesCount: plural({ one: '{{count}} site', other: '{{count}} sites' }),
    hint: "Turn blocking off for one site from the page's ⋮ menu.",
    offHint: 'Pages load with ads and trackers.',
    siteRules: 'Sites with their own setting',
  },
  siteRules: {
    add: 'Add site',
    addHint: 'Enter a website address to set its pop-up, redirect and cookie options.',
    invalidSite: 'Enter a website address.',
    empty: { title: 'No sites added', body: 'Sites with their own pop-up, redirect or cookie settings appear here.' },
    popups: 'Pop-ups',
    useDefault: 'Use browser default',
    useDefaultHint: 'Uses the pop-up choice in Browser settings.',
    popupAllowed: 'Pop-ups allowed',
    popupBlocked: 'Pop-ups blocked',
    redirectsBlocked: 'Redirects blocked',
    cookiesAllowed: 'Cookies from other sites allowed',
    reset: 'Reset site settings',
    allowRedirect: 'Always allow',
    redirectScope: msg<{ from: string; to: string }>('From {{from}} to {{to}}'),
    destinations: 'Allowed redirect destinations',
    addDestination: 'Add destination',
    addDestinationHint: msg<{ host: string }>('Let {{host}} send you to this address.'),
    addSubmit: 'Add',
    remove: 'Remove',
    destinationPlaceholder: 'example.com',
    from: msg<{ host: string }>('From {{host}}'),
    removeDestination: msg<{ from: string; to: string }>('Remove redirect from {{from}} to {{to}}'),
    sameDestination: 'Enter an address on a different site.',
    duplicateDestination: 'This redirect is already allowed.',
  },
  blocklists: {
    unavailable: "Filter lists aren't available in this build.",
  },
  media: {
    hideSmall: 'Hide small files in Found',
    hideSmallSubtitle: 'Video and audio under 1 MB, images under 50 KB.',
    namePage: 'Name found files after the page',
    namePageSubtitle: "When a file's own name means nothing.",
    sayFound: 'Say when files are found',
    sayFoundSubtitle: 'A short note over the page, only while the Found button is off.',
    filesButton: 'Show Found button',
    filesButtonPlace: 'Found button place',
    filesButtonPlaceCaption: 'The note about found files shows there too, even with the button off.',
    filesButtonPlaces: {
      'top-left': 'Top left',
      'top-right': 'Top right',
      'middle-left': 'Middle left',
      'middle-right': 'Middle right',
      'bottom-left': 'Bottom left',
      'bottom-right': 'Bottom right',
    },
    filesButtonSubtitle: "Floats over web pages. Hold and drag to move it, or choose a place below. Found is always in the page's ⋮ menu too.",
  },
  sites: {
    search: 'Search sites',
    noMatch: 'No sites match',
    noMatchBody: 'Try another part of the address.',
    popupEmpty: { title: 'No sites allowed', body: 'Sites you let open pop-ups show up here.' },
    blockInstead: 'Block instead',
  },
  popupCard: {
    block: 'Block',
    allowOnce: 'Allow once',
    alwaysAllowShort: 'Always allow',
    alwaysAllow: msg<{ host: string }>('Always allow on {{host}}'),
    /** The 5 s notice after Block. */
    blockedOn: msg<{ host: string }>('Pop-ups blocked on {{host}}'),
    undo: 'Undo',
  },
  /** The site's pop-up choice in the ⋮ page menu. */
  popupSite: {
    ask: 'Ask',
    allow: 'Allow',
    block: 'Block',
    hint: { ask: 'Asks each time', allow: 'Always allowed here', block: 'Always blocked here' },
  },
  blockedPopups: {
    title: 'Blocked pop-ups',
    row: 'Blocked pop-ups',
    none: 'None',
    empty: { title: 'Nothing blocked yet', body: 'Pop-ups you block show up here, with the sites they came from.' },
    countLineLast: msg<{ count: number; last: string }>('{{count}} blocked · last {{last}}'),
    countLine: plural({ one: '{{count}} blocked', other: '{{count}} blocked' }),
    alwaysBlocked: 'Always blocked',
    /** What a blocked link was: a new window, a redirect, or another app. */
    kinds: { window: 'Pop-up', redirect: 'Redirect', app: 'Opens another app' } as Record<string, string>,
    siteTitle: 'Blocked links',
    siteEmpty: { title: 'No blocked links', body: 'This site has no blocked pop-ups saved.' },
    copyHint: 'Tap or press and hold a link to copy it.',
    copied: 'Link copied.',
    unblock: 'Unblock',
    unblockBody: 'This site is no longer always blocked. Its pop-ups will ask you again.',
    allowInstead: 'Allow instead',
    allowInsteadBody: 'Pop-ups from this site will be allowed to open.',
    clearLog: 'Clear log',
    clearLogBody: 'Removes the blocked links saved for this site. The block itself stays.',
  },
  },
  hubSummary: {
    general: msg<{ engine: string; zoom: number; dark: string }>('{{engine}} · Text {{zoom}}% · {{dark}}'),
    startPage: msg<{ sites: string; bookmarks: string }>('{{sites}} · {{bookmarks}}'),
    nothingShown: 'Nothing shown',
    privacy: msg<{ browsing: string; history: string }>('{{browsing}} · {{history}}'),
    blocking: msg<{ ads: string; popup: string }>('{{ads}} · Pop-ups: {{popup}}'),
    more: msg<{ small: string; https: string }>('{{small}} · {{https}}'),
    darkOn: 'Dark pages on', darkOff: 'Dark pages off',
    privateOn: 'Private browsing on', privateOff: 'Private browsing off',
    historyNotSaved: 'History not saved', historySaved: 'History saved',
    adsBlocked: 'Ads blocked', adsAllowed: 'Ads allowed',
    hideSmall: 'Hide small files', showSmall: 'Show small files',
    httpsWhenPossible: 'Https when possible', addressesAsTyped: 'Addresses as typed',
    oftenVisited: 'Often visited sites', bookmarks: 'Bookmarks',
  },
} as const, ['searchEngineNames.duckduckgo', 'searchEngineNames.google', 'searchEngineNames.bing', 'searchEngineNames.brave']);

export const searchEngineNames: Record<SearchEngine, string> = browserSettingsMessages.searchEngineNames;

/** The name shown for the selected engine: a preset's, or the saved name of a custom one. */
export function engineName(id: string, customs: readonly CustomEngine[]): string {
  // No runtime import of utils/browserUrl here: the settings checks load this file on its own.
  const custom = customs.find((c) => ['custom', c.id].join(':') === id);
  if (custom) return custom.name;
  return searchEngineNames[id as SearchEngine] ?? searchEngineNames.duckduckgo;
}

const popupShort: Record<PopupPolicy, string> = browserSettingsMessages.popupShort;

export const browserSettingsCopy = {
  ...browserSettingsMessages.browserSettings,
  general: {
    ...browserSettingsMessages.browserSettings.general,
    full: (max: number) => browserSettingsMessages.browserSettings.general.full({ max }),
    editLabel: (name: string) => browserSettingsMessages.browserSettings.general.editLabel({ name }),
    deleteLabel: (name: string) => browserSettingsMessages.browserSettings.general.deleteLabel({ name }),
    deleted: (name: string) => browserSettingsMessages.browserSettings.general.deleted({ name }),
    deletedFallback: (name: string) => browserSettingsMessages.browserSettings.general.deletedFallback({ name }),
  },
  blocking: {
    ...browserSettingsMessages.browserSettings.blocking,
    listsSummary: (n: number, when: string | null) => when
      ? browserSettingsMessages.browserSettings.blocking.listsSummaryUpdated(n, { when })
      : browserSettingsMessages.browserSettings.blocking.listsSummaryNow(n),
    sitesCount: (n: number) => n === 0 ? browserSettingsMessages.browserSettings.blocking.sitesNone : browserSettingsMessages.browserSettings.blocking.sitesCount(n),
  },
  siteRules: {
    ...browserSettingsMessages.browserSettings.siteRules,
    redirectScope: (from: string, to: string) => browserSettingsMessages.browserSettings.siteRules.redirectScope({ from, to }),
    addDestinationHint: (host: string) => browserSettingsMessages.browserSettings.siteRules.addDestinationHint({ host }),
    from: (host: string) => browserSettingsMessages.browserSettings.siteRules.from({ host }),
    removeDestination: (from: string, to: string) => browserSettingsMessages.browserSettings.siteRules.removeDestination({ from, to }),
  },
  popupCard: {
    ...browserSettingsMessages.browserSettings.popupCard,
    alwaysAllow: (host: string) => browserSettingsMessages.browserSettings.popupCard.alwaysAllow({ host }),
    blockedOn: (host: string) => browserSettingsMessages.browserSettings.popupCard.blockedOn({ host }),
  },
  blockedPopups: {
    ...browserSettingsMessages.browserSettings.blockedPopups,
    countLine: (n: number, last: string) => last
      ? browserSettingsMessages.browserSettings.blockedPopups.countLineLast({ count: n, last })
      : browserSettingsMessages.browserSettings.blockedPopups.countLine(n),
  },
};

/** The live one-line summaries the hub shows under each section. */
export function hubSummaries(p: BrowserPrefs): Record<HubSection, string> {
  const summary = browserSettingsMessages.hubSummary;
  const startPage = p.showFrequentSites && p.showBookmarksOnStart
    ? summary.startPage({ sites: summary.oftenVisited, bookmarks: summary.bookmarks })
    : p.showFrequentSites ? summary.oftenVisited : p.showBookmarksOnStart ? summary.bookmarks : summary.nothingShown;
  return {
    general: summary.general({
      engine: engineName(p.searchEngine, p.customEngines),
      zoom: p.browserTextZoom,
      dark: p.darkPages ? summary.darkOn : summary.darkOff,
    }),
    startPage,
    privacy: summary.privacy({
      browsing: p.privateBrowsing ? summary.privateOn : summary.privateOff,
      history: p.privateBrowsing || !p.saveHistory ? summary.historyNotSaved : summary.historySaved,
    }),
    blocking: summary.blocking({ ads: p.adBlock ? summary.adsBlocked : summary.adsAllowed, popup: popupShort[p.popupPolicy] }),
    more: summary.more({
      small: p.hideSmallFiles ? summary.hideSmall : summary.showSmall,
      https: p.httpsFirst ? summary.httpsWhenPossible : summary.addressesAsTyped,
    }),
  };
}
