/**
 * Settings › Tips.
 * `focus` is the settings search id of the row to scroll to and highlight (utils/settingsIndex.ts, the same
 * mechanism a search result uses). A card whose feature is only on the video-sites branch carries `needs`.
 */
import type { PixelIconName } from '../components/PixelIcon';
import { defineCopy } from '../utils/i18n/defineCopy.ts';
import { msg, plural } from '../utils/i18n/messages.ts';

export type TipTopicId = 'yours' | 'links' | 'browser' | 'finding' | 'subtitles' | 'downloads' | 'data' | 'phone';

export interface TipTopic {
  id: TipTopicId;
  name: string;
  icon: PixelIconName;
}

export interface TipAction {
  /** The button text. */
  label: string;
  /** Screen the button opens, or (with `steps`) the screen the steps sheet offers at its end. */
  route?: string;
  /** Settings search id of the row to scroll to on that screen. */
  focus?: string;
  /** Numbered steps shown in a sheet. A card with steps gets the outlined button. */
  steps?: string[];
  /** Label of the sheet's own button when a card has both steps and a route. */
  routeLabel?: string;
}

export interface Tip {
  id: string;
  topic: TipTopicId;
  title: string;
  body: string;
  where: string;
  action: TipAction;
  icon: PixelIconName;
  /** Hidden unless this feature exists in the build. */
  needs?: 'videoSites';
}

const tipMessages = defineCopy('tips', {
  ui: {
    title: 'Tips',
    rowValue: 'How-to guides',
    topicsTitle: 'Topics',
    steps: 'Steps',
    pickTopic: 'Pick another topic',
    prev: 'Previous tip',
    next: 'Next tip',
    done: 'Done',
    whereLabel: 'Where it lives',
    tipCount: plural({ one: '{{count}} tip', other: '{{count}} tips' }),
    position: msg<{ i: number; n: number }>('{{i}} / {{n}}'),
    endTitle: msg<{ topic: string }>("That's all for {{topic}}"),
    endBody: plural({
      one: 'Next up: {{count}} tip on {{topic}}.',
      other: 'Next up: {{count}} tips on {{topic}}.',
    }),
    endNext: msg<{ topic: string }>('Next: {{topic}}'),
    topicLabel: plural({
      one: 'Topic: {{name}}, {{count}} tip. Change topic',
      other: 'Topic: {{name}}, {{count}} tips. Change topic',
    }),
  },
  topics: {
    yours: 'Make it yours',
    links: 'Getting links in',
    browser: 'Browser',
    finding: 'Finding things',
    subtitles: 'Subtitles',
    downloads: 'Downloads',
    data: 'Data and battery',
    phone: 'Around the phone',
  },
  sharedLocations: {
    shareToMaglev: 'Any app › Share › Maglev',
    typeLink: 'Transfers › + › Type a link',
    browserPrivacy: 'Settings › Browser › Privacy and site data',
  },
  cards: {
    font: {
      title: 'Pick a font style',
      body: 'Clean, Retro or Mono. Retro gives Maglev a pixel look.',
      where: 'Settings › Appearance › Font',
    },
    accent: {
      title: 'Choose an accent color',
      body: "Eight colors. Maglev's buttons and highlights take the one you pick.",
      where: 'Settings › Appearance › Accent',
    },
    'app-icon': {
      title: 'Change the app icon',
      body: 'Pick another icon for your home screen. It changes when you leave Maglev.',
      where: 'Settings › Appearance › App icon',
    },
    mode: {
      title: 'Choose light, dark or system',
      body: 'System follows your phone. OLED and Dim keep Maglev dark.',
      where: 'Settings › Appearance › Mode',
    },
    tabs: {
      title: 'Choose your tabs',
      body: 'Show the tabs you use, hide the rest, and drag them into your order.',
      where: 'Settings › Appearance › Tabs',
    },
    density: {
      title: 'Compact or detailed',
      body: 'Compact shows speed and time left. Detailed adds amounts, connections and timing.',
      where: 'Settings › Appearance › Download page look',
    },
    'video-defaults': {
      title: 'Set your video defaults',
      body: 'Choose whether a video link saves as Video or Audio, the quality, and the sound language. The video card uses them.',
      where: 'Settings › Video sites › Save as',
    },
    'audio-defaults': {
      title: 'Set your audio defaults',
      body:
        'Audio quality, Audio format and MP3 bitrate are the starting choices for the video card, Download options and playlists. You can change them for each video.',
      where: 'Settings › Video sites › Audio quality',
    },
    share: {
      title: 'Share a link to Maglev',
      body: 'In any app, tap Share and pick Maglev. A small card opens over the app, so you stay where you were.',
    },
    'text-menu': {
      title: 'Download with Maglev',
      body: 'Select a link anywhere. "Download with Maglev" is in the text menu, sometimes under ⋮.',
      where: 'Any app › select a link › text menu',
    },
    clipboard: {
      title: 'Copy a link, Maglev offers it',
      body: 'Copy a link in any app, then open Maglev. One tap downloads it. Android shows a notice when it reads the link.',
      where: 'Settings › Adding and finishing › Ask about copied links',
    },
    magnets: {
      title: 'Magnets and .torrent files',
      body: 'Tap a magnet link or a .torrent file in another app. Maglev opens Add torrent, where you pick files and tap Add.',
      where: 'Any app › tap a magnet or .torrent link',
    },
    'video-sites': {
      title: 'Download videos from YouTube, X, Instagram and more',
      body: 'Paste a link to a video page, or share it to Maglev. Maglev lists the qualities and you pick one. Some sites may fail.',
    },
    'quick-card': {
      title: 'The video card from Share',
      body: 'Share a video link to Maglev and a card opens over your app. Tap Download to save it at your usual quality, or More options to choose.',
    },
    'any-site': {
      title: 'A site Maglev does not list',
      body:
        "Maglev can look for a video on almost any page. It stops after about 20 seconds. If there is no video, it offers to open the page in Maglev's browser.",
    },
    'multiple-links': {
      title: 'Add multiple links at once',
      body: 'Paste a list of links, or import a .txt file. Maglev finds every link, you tick the ones you want, and one tap adds them.',
      where: 'Transfers › + › Add multiple links',
    },
    playlist: {
      title: 'Pick videos from a playlist',
      body:
        'Share or paste a playlist link. Tick the videos you want and Maglev adds them one at a time in the background. Tap Stop adding when you have enough.',
      where: 'Any app › Share › Maglev › Choose videos',
    },
    'music-links': {
      title: 'Songs and albums from music sites',
      body:
        'Share or paste a song, album or playlist link from YouTube Music, SoundCloud, Bandcamp, Audiomack or JioSaavn. It saves as audio. For an album or playlist, tick the songs you want.',
    },
    spotlight: {
      title: 'Snapchat Spotlight videos',
      body: 'Share a Spotlight link to Maglev and save the video like any other.',
      where: 'Snapchat › Share › Maglev',
    },
    'open-with': {
      title: 'Open web links in Maglev',
      body:
        'Choose Maglev when your phone asks which app should open a web link. Maglev opens the page in its browser and lists the videos and files on it.',
      where: 'Settings › Browser › General › Open links from other apps',
    },
    firefox: {
      title: 'Downloads from Firefox',
      body: 'Firefox and browsers built on it can hand a file to Maglev when they ask which app should manage the download.',
      where: 'Firefox › a file to download › the app list',
    },
    browser: {
      title: 'Maglev has a browser',
      body: 'Open a page and Maglev lists the videos and files on it.',
      where: 'The Browser tab',
    },
    'long-press': {
      title: 'Long-press a video',
      body: 'On any page, long-press a video to download it or its stream.',
      where: 'Browser › any page with a video',
    },
    'header-swipe': {
      title: 'Swipe the header to switch tabs',
      body: 'Swipe left or right on the header to change tabs. Swipe down to see them all.',
      where: 'Browser › swipe the header',
    },
    private: {
      title: 'Private browsing',
      body:
        'Keeps no history or open tabs. Cookies and cached pages from sites you visit are cleared when you leave. Site storage and third-party cookies can stay.',
    },
    bookmarks: {
      title: 'Bookmarks',
      body: 'Choose Add bookmark in the page menu. Bookmarks show on the start page and when you type an address.',
      where: 'Browser › ⋮ page menu › Add bookmark',
    },
    'dark-pages': {
      title: 'Dark pages',
      body: 'Darkens pages that only have a light look, while Maglev is dark.',
      where: 'Settings › Browser › General › Dark pages',
    },
    'ad-blocking': {
      title: 'Ads blocked, your call',
      body: 'Ads and trackers are blocked. Let the sites you want to support show ads.',
      where: 'Settings › Browser › Ads and pop-ups',
    },
    'filter-lists': {
      title: 'Choose your filter lists',
      body: 'Pick which lists of ads and trackers Maglev blocks. A list you turn on downloads at once.',
      where: 'Settings › Browser › Ads and pop-ups › Filter lists',
    },
    'cookie-notices': {
      title: 'Fewer cookie pop-ups',
      body: 'Cookie notices and "open in app" banners are hidden to start with. If a site stops working, turn that list off.',
      where: 'Settings › Browser › Filter lists › Annoyances',
    },
    'site-blocking': {
      title: 'Turn blocking off for one site',
      body: 'A site that does not work with blocking on can be let through. Other sites stay blocked.',
      where: 'Browser › ⋮ page menu › Site settings › Blocking on this site',
    },
    'reload-without': {
      title: 'Page looks broken?',
      body: 'Reload it once without blocking. Blocking comes back on the next page.',
      where: 'Browser › ⋮ page menu › Reload without blocking',
    },
    popups: {
      title: 'Block pop-ups, site by site',
      body: 'Pop-ups from a site ask first. Block a site, or allow it once, from the pop-up card. Undo for five seconds.',
      where: 'Browser › padlock or ⋮ page menu › Site settings',
    },
    'pull-reload': {
      title: 'Pull down to reload',
      body: 'Pull down at the top of a page to reload it.',
      where: 'Browser › top of any page',
    },
    'third-party-cookies': {
      title: 'Block cookies from other sites',
      body: 'Stops other sites from setting cookies while you browse, which limits how much they can track you.',
    },
    'https-first': {
      title: 'Use https when possible',
      body: 'Opens the secure version of a site first, and falls back to http if it fails.',
      where: 'Settings › Browser › More',
    },
    'search-engine': {
      title: 'Add your own search engine',
      body: 'Use a site such as SearXNG or Kagi for the words you type in the address bar.',
      where: 'Settings › Browser › General › Add search engine',
    },
    search: {
      title: 'Search many sources at once',
      body: 'The Search tab asks many torrent sources together and sorts what they find. Adult sources stay hidden until you turn them on.',
      where: 'The Search tab',
    },
    watch: {
      title: 'Watch for a title',
      body: 'Watch a search and Maglev checks in the background. It tells you when a new copy shows up.',
      where: 'Search › Watch. Saved: Settings › Watches',
    },
    feeds: {
      title: 'New episodes on their own',
      body: 'Add a feed and a rule, and new episodes download by themselves.',
      where: 'The Feeds tab. Turn it on in Settings › Appearance › Tabs',
    },
    'share-magnet': {
      title: 'Share without adding',
      body: 'Tap a search result, then Share or Copy to pass on its magnet link.',
      where: 'Search › tap a result',
    },
    jackett: {
      title: 'Bring Jackett or Prowlarr',
      body: 'Already run Jackett or Prowlarr? Connect it and its results join Search.',
      where: 'Settings › Search sources',
    },
    subtitles: {
      title: 'Subtitles in one tap',
      body:
        'Find subtitles from free sources, with a couple turned on to start. No account needed. Turn on Get subtitles for new videos and Maglev looks as each one finishes.',
      where: 'Settings › Subtitles',
    },
    season: {
      title: 'A whole season at once',
      body: 'One row per episode. "Use the best match for N" saves every episode it has a match for, in one tap.',
      where: 'Transfers › open the season › Subtitles',
    },
    'video-subtitles': {
      title: "Save a video's own subtitles",
      body: 'Turn on Save subtitles in Download options and pick languages. Each one is saved as its own file next to the video.',
      where: 'Video card › More options › Subtitles',
    },
    opensubtitles: {
      title: 'Add OpenSubtitles',
      body:
        'Add a free key from opensubtitles.com and Maglev can search its library too. It matches a finished video by its contents, not only its name.',
      where: 'Settings › Subtitles › OpenSubtitles',
    },
    'swipe-row': {
      title: 'Swipe a download',
      body: 'Swipe right to pause or resume, left to remove it from the list. Files are kept.',
      where: 'Settings › Appearance › Swipe to pause or remove',
    },
    'limit-one': {
      title: 'Limit one download',
      body: 'Give one download its own speed limit, from its page.',
      where: 'Transfers › open a download › ⋮ › Speed limit',
    },
    files: {
      title: 'Pick files in a torrent',
      body: 'Download only the files you want, and choose which come first.',
      where: 'Transfers › open a torrent › Files',
    },
    play: {
      title: 'Play while it downloads',
      body: 'Start watching a video before the download finishes. Works for torrents with a video or audio file.',
      where: 'Transfers › open a torrent › Play',
    },
    'filter-files': {
      title: "Filter a torrent's files",
      body:
        'Type part of a name in the Filter files box. All and None then act only on the files that match. It shows when a torrent has more than one file.',
      where: "Add torrent, and a torrent's Files tab › Filter files",
    },
    'select-these': {
      title: 'Change many files at once',
      body: 'On the Files tab, filter by name and tap Select these. First, Normal, Skip or Remove then apply to every match.',
      where: 'Transfers › open a torrent › Files › Filter files › Select these',
    },
    parts: {
      title: 'Faster links in parts',
      body: 'Links download in several parts at once. Choose how many.',
      where: 'Settings › Adding and finishing › Parts per download',
    },
    retry: {
      title: 'Retry on its own',
      body: 'A download that fails on a bad connection or a busy server tries again by itself, with a pause between tries.',
      where: 'Settings › Adding and finishing › Retry failed downloads',
    },
    move: {
      title: 'Move a finished download',
      body: "Move a torrent's files to another folder.",
      where: 'Transfers › open a torrent › ⋮ › Move to…',
    },
    'change-link': {
      title: 'A link stopped working?',
      body: 'Open the download and tap Change beside Link. Paste a new link, or use Find it on the page.',
      where: 'Transfers › open a download › Link › Change',
    },
    debrid: {
      title: 'Download through a debrid service',
      body:
        'Connect TorBox, AllDebrid, Real-Debrid, Offcloud, Premiumize or Debrid-Link, then pick Direct or Debrid when you add a torrent. Torrent downloads may require a paid plan with the service.',
      where: 'Settings › Debrid services',
    },
    'stream-mp4': {
      title: 'Streams save as MP4',
      body: 'A video stream now saves as an MP4 file that plays and shares anywhere. The quality stays the same.',
      where: 'Browser › Found › Download',
    },
    'slow-link': {
      title: 'Slow? Try another link',
      body:
        'A download that is slow or stuck for 30 seconds offers Slow? Try another link. Tap it to paste a new one. If it is the same file, you keep your progress.',
      where: 'Transfers › a slow download › Slow? Try another link.',
    },
    'save-audio': {
      title: 'Save only the sound',
      body: 'Pick Audio in Download options to keep just the sound of a video. It works on sites that give picture and sound together, too.',
      where: 'Video card › More options › Audio',
    },
    'audio-format': {
      title: 'Choose an audio format',
      body: "Best quality is the default. Original keeps the site's file. Opus is the best sound for its size. M4A and MP3 play everywhere.",
      where: 'Download options › Audio › Format',
    },
    mp3: {
      title: 'Make an MP3',
      body:
        'Pick MP3, then Variable or a rate from 96 to 320 kbps. Maglev adds the title, artist and cover. A rate above the source makes a bigger file, not a better one.',
      where: 'Download options › Audio › MP3 bitrate',
    },
    'sort-by-type': {
      title: 'Sort new downloads by type',
      body: 'New downloads go into a folder for their type, like Videos or Music. Files you already have stay where they are.',
      where: 'Settings › Storage › Sort by type',
    },
    'default-folder': {
      title: 'Back to the default folder',
      body: 'Picked another download folder? Use default folder goes back to the one Maglev started with.',
      where: 'Settings › Storage › Use default folder',
    },
    'sign-in': {
      title: 'A video that needs your account',
      body:
        "Maglev tells you when a video needs your account. Sign in to that site in Maglev's browser and try again. It uses your account for that site only. You can stop at any time.",
      where: 'Settings › Video sites › Sites that use your account',
    },
    'cookies-file': {
      title: 'A site that will not let you sign in',
      body: 'Bring your sign-in from a computer as a cookies file. Maglev keeps it encrypted on the phone and never backs it up.',
      where: 'Settings › Video sites › Sites that use your account › Import a cookies file',
    },
    'fresh-link': {
      title: 'Get a fresh link',
      body:
        'When a site refuses a video link, Maglev asks for a newer video reader or a fresh link, then tries again. Experimental: some sites may fail.',
      where: 'Transfers › the download marked "Video sites need an update" or "Link expired"',
    },
    'wifi-only': {
      title: 'Wi-Fi only',
      body: 'Downloads pause on mobile data and continue on Wi-Fi.',
      where: 'Settings › Network › Wi-Fi only',
    },
    boost: {
      title: 'Boost mode: Wi-Fi and mobile data',
      body:
        'Boost mode uses Wi-Fi and mobile data together for faster downloads. It stops at the mobile data limit you set. Turn the limit off if your plan has unlimited data. It uses more battery.',
      where: 'Settings › Speed and sharing › Boost mode',
    },
    night: {
      title: 'Download at night',
      body: 'Set your hours, and downloads pause outside them. A night preset is 01:00 to 07:00.',
      where: 'Settings › Scheduling › Only download at night',
    },
    battery: {
      title: 'Save battery',
      body: 'Download only while plugged in, or pause when the battery runs low.',
      where: 'Settings › Power',
    },
    vpn: {
      title: 'Only over a VPN',
      body: 'Downloads wait until a VPN is connected.',
      where: 'Settings › Network › Only download over a VPN',
    },
    'quick-tile': {
      title: 'Quick settings tile',
      body: "Pause or resume every download from your phone's quick settings.",
      where: "Your phone's quick settings › Maglev tile",
    },
    'status-bar': {
      title: 'Progress in the status bar',
      body: 'See how a download is going without opening Maglev.',
      where: 'Settings › Notifications › Live progress in status bar',
    },
    stats: {
      title: 'Your downloads as a city',
      body: 'Stats draws a pixel city from what you downloaded. Each building is a day in a week or month, or a week in the year view.',
      where: 'Settings › App › Stats',
    },
    backup: {
      title: 'Back up your settings',
      body:
        'Choose what to save. Turn on Browsing history for each backup if you want it. Anyone with the file can read it. Copy downloaded files separately.',
      where: 'Settings › Backup and restore › Export backup',
    },
    assistant: {
      title: 'Ask the Assistant',
      body:
        'It can search for a torrent and suggest one. You tap to add it. Experimental, off until you turn it on. You need your own key from an AI provider, and some providers charge.',
      where: 'Settings › Assistant',
    },
    updates: {
      title: 'Updates inside Maglev',
      body: 'Maglev can check for updates by itself and offers one only when its signed update information checks out. You can also check any time.',
      where: 'Settings › Updates › Check automatically',
    },
    support: {
      title: 'Support Maglev',
      body: 'One row lists the ways to support the app. Maglev is free and has no ads.',
      where: 'Settings › About › Support Maglev',
    },
  },
  actions: {
    changeFont: 'Change font',
    changeAccent: 'Change accent',
    changeAppIcon: 'Change app icon',
    changeMode: 'Change mode',
    changeTabs: 'Change tabs',
    changeDownloadLook: 'Change download page look',
    openVideoSites: 'Open Video sites',
    openAudioQuality: 'Open Audio quality',
    showHow: 'Show me how',
    changeClipboardSetting: 'Change clipboard setting',
    typeLink: 'Type a link',
    openSetting: 'Open the setting',
    openBrowser: 'Open the browser',
    turnOnPrivateBrowsing: 'Turn it on',
    openBookmarks: 'Open bookmarks',
    openDarkPages: 'Open dark pages setting',
    openAdBlocking: 'Open ad blocking',
    openFilterLists: 'Open Filter lists',
    openAnnoyances: 'Open Annoyances',
    openAllowedSites: 'Open Allowed sites',
    openBlocking: 'Open Blocking',
    openPrivacySettings: 'Open privacy settings',
    openBrowserMore: 'Open more browser settings',
    addSearchEngine: 'Add a search engine',
    openSearch: 'Open Search',
    openWatches: 'Open Watches',
    openFeeds: 'Open Feeds',
    connectSearchServer: 'Connect one',
    openSubtitles: 'Open Subtitles',
    openOpenSubtitles: 'Open OpenSubtitles',
    openAppearance: 'Open Appearance',
    openTransfers: 'Open Transfers',
    openAddTorrent: 'Open Add torrent',
    changeParts: 'Change parts',
    changeRetry: 'Change retry',
    openDebridServices: 'Open Debrid services',
    openAudioFormatDefault: 'Open the default',
    openMp3Bitrate: 'Open MP3 bitrate',
    openStorage: 'Open Storage',
    openAccountSites: 'Open Sites that use your account',
    openCookieImport: 'Open import',
    openNetwork: 'Open Network',
    openSpeedAndSharing: 'Open Speed and sharing',
    openScheduling: 'Open Scheduling',
    openPower: 'Open Power',
    openNotifications: 'Open Notifications',
    openStats: 'Open Stats',
    openBackup: 'Open Backup',
    openAssistant: 'Open Assistant',
    openUpdates: 'Open Updates',
    openAbout: 'Open About',
  },
  sharedSteps: {
    openVideoOptions: 'Share a video link and tap More options.',
    download: 'Tap Download.',
  },
  steps: {
    share: {
      openShareSheet: 'In any app, open the link and tap Share.',
      pickMaglev: 'Pick Maglev in the share sheet.',
      downloadInPlace: 'Tap Download. You stay in that app.',
    },
    'text-menu': {
      selectLink: 'Touch and hold a link to select it.',
      chooseMaglevAction: "Tap Download with Maglev. If you don't see it, tap ⋮ first.",
      downloadInSheet: 'Tap Download in the sheet that opens.',
    },
    magnets: {
      openMagnet: 'Tap a magnet link on a web page.',
      chooseMaglev: 'Choose Maglev if your phone asks which app.',
      selectFiles: 'Check the files and tap Add.',
    },
    'quick-card': {
      shareVideo: 'In any app, open the video and tap Share.',
      pickMaglev: 'Pick Maglev. A card opens over the app.',
      downloadOrChooseOptions: 'Tap Download, or tap More options to choose first.',
    },
    'multiple-links': {
      openAddMenu: 'Tap + on Transfers.',
      chooseMultipleLinks: 'Tap Add multiple links.',
      pasteOrImportLinks: 'Paste your links, or tap Import a .txt file.',
      reviewAndAdd: 'Tap Review, tick the ones you want and tap Add.',
    },
    playlist: {
      shareOrPastePlaylist: 'Share a playlist link to Maglev, or paste it.',
      openVideoPicker: 'Tap Choose videos.',
      selectVideos: 'Tick the videos you want and tap Download.',
      stopAdding: 'To stop early, tap Stop adding.',
    },
    firefox: {
      openFileLink: 'In Firefox, tap a link to a file.',
      pickDownloadApp: 'When it asks which app should manage the download, pick Maglev.',
      downloadFromCard: 'Tap Download in the card that opens.',
    },
    'long-press': {
      holdVideo: 'On a page, touch and hold the video.',
      downloadVideo: 'Choose Download video from the menu.',
    },
    'header-swipe': {
      previousTab: 'Swipe the header to the right for the previous tab.',
      nextTab: 'Swipe left for the next one.',
      showAllTabs: 'Swipe down to see all your tabs.',
    },
    'site-blocking': {
      openPageMenu: 'Open the site in the Browser and tap ⋮.',
      openSiteSettings: 'Tap Site settings.',
      disableBlocking: 'Turn off Blocking on this site.',
    },
    'reload-without': {
      openPageMenu: 'Open the page in the Browser and tap ⋮.',
      reloadWithoutBlocking: 'Tap Reload without blocking.',
      restoreBlocking: 'Tap Turn it back on at the bottom of the page when you are done.',
    },
    'pull-reload': {
      openPage: 'Open a page in the Browser.',
      pullDown: 'Pull down from the top of the page.',
      release: 'Let go to reload it.',
    },
    season: {
      openSeason: 'Open the season in Transfers.',
      openSubtitles: 'Tap Subtitles.',
      pickBestMatches: 'Tap Use the best match for N, where N is how many episodes have a match.',
    },
    'video-subtitles': {
      enableSubtitles: 'Turn on Save subtitles.',
      selectLanguages: 'Pick the languages.',
    },
    'swipe-row': {
      pauseOrResume: 'Swipe a download to the right to pause or resume it.',
      removeDownload: 'Swipe to the left to take it off the list.',
    },
    'select-these': {
      openFiles: 'Open a torrent in Transfers and tap Files.',
      filterByName: 'Type part of a name in Filter files.',
      selectMatches: 'Tap Select these.',
      setPriorityOrRemove: 'Choose First, Normal, Skip or Remove.',
    },
    'save-audio': {
      shareVideo: 'Share a video link to Maglev.',
      openMoreOptions: 'Tap More options.',
      chooseAudio: 'Pick Audio at the top.',
    },
    'audio-format': {
      chooseAudio: 'Pick Audio.',
      pickFormat: 'Under Format, pick Best quality, Original, Opus, M4A or MP3.',
    },
    'cookies-file': {
      signInOnComputer: 'On a computer, sign in to the site in Chrome or Firefox.',
      exportCookies: 'Use a browser add-on that saves a "cookies.txt" file.',
      sendAndImport: 'Send the file to your phone and tap Import here.',
    },
    'quick-tile': {
      openQuickSettings: 'Swipe down from the top of the screen to open quick settings.',
      editTiles: 'Open the tile editor (usually a pencil or Edit button).',
      addMaglevTile: 'Drag the Maglev tile into the active tiles.',
    },
  },
} as const);

const { ui, topics, cards, actions, steps, sharedLocations, sharedSteps } = tipMessages;

export const tipsCopy = {
  ...ui,
  tipCount: (n: number) => ui.tipCount(n),
  position: (i: number, n: number) => ui.position({ i, n }),
  endTitle: (topic: string) => ui.endTitle({ topic }),
  endBody: (n: number, topic: string) => ui.endBody(n, { topic }),
  endNext: (topic: string) => ui.endNext({ topic }),
  topicLabel: (name: string, n: number) => ui.topicLabel(n, { name }),
} as const;

export const TIP_TOPICS: readonly TipTopic[] = [
  { id: 'yours', name: topics.yours, icon: 'interface' },
  { id: 'links', name: topics.links, icon: 'link' },
  { id: 'browser', name: topics.browser, icon: 'network' },
  { id: 'finding', name: topics.finding, icon: 'search' },
  { id: 'subtitles', name: topics.subtitles, icon: 'subtitles' },
  { id: 'downloads', name: topics.downloads, icon: 'download' },
  { id: 'data', name: topics.data, icon: 'bandwidth' },
  { id: 'phone', name: topics.phone, icon: 'bell' },
];

export const TIPS: readonly Tip[] = [
  // Make it yours
  { id: 'font', topic: 'yours', icon: 'text-size', ...cards.font,
    action: { label: actions.changeFont, route: '/settings/interface', focus: 'appearance-font' } },
  { id: 'accent', topic: 'yours', icon: 'interface', ...cards.accent,
    action: { label: actions.changeAccent, route: '/settings/interface', focus: 'appearance-accent' } },
  { id: 'app-icon', topic: 'yours', icon: 'file-app', ...cards['app-icon'],
    action: { label: actions.changeAppIcon, route: '/settings/interface', focus: 'appearance-app-icon' } },
  { id: 'mode', topic: 'yours', icon: 'moon', ...cards.mode,
    action: { label: actions.changeMode, route: '/settings/interface', focus: 'appearance-mode' } },
  { id: 'tabs', topic: 'yours', icon: 'grid', ...cards.tabs,
    action: { label: actions.changeTabs, route: '/settings/interface', focus: 'appearance-tabs' } },
  { id: 'density', topic: 'yours', icon: 'card-text', ...cards.density,
    action: { label: actions.changeDownloadLook, route: '/settings/interface', focus: 'appearance-transfer-details' } },
  { id: 'video-defaults', topic: 'yours', icon: 'file-video', needs: 'videoSites', ...cards['video-defaults'],
    action: { label: actions.openVideoSites, route: '/settings/video-sites', focus: 'video-sites-type' } },
  { id: 'audio-defaults', topic: 'yours', icon: 'file-audio', needs: 'videoSites', ...cards['audio-defaults'],
    action: { label: actions.openAudioQuality, route: '/settings/video-sites', focus: 'video-sites-audio-quality' } },

  // Getting links in
  { id: 'share', topic: 'links', icon: 'share', ...cards.share, where: sharedLocations.shareToMaglev,
    action: { label: actions.showHow, steps: Object.values(steps.share) } },
  { id: 'text-menu', topic: 'links', icon: 'copy', ...cards['text-menu'],
    action: { label: actions.showHow, steps: Object.values(steps['text-menu']) } },
  { id: 'clipboard', topic: 'links', icon: 'clipboard', ...cards.clipboard,
    action: { label: actions.changeClipboardSetting, route: '/settings/downloads', focus: 'downloads-offer-links' } },
  { id: 'magnets', topic: 'links', icon: 'magnet', ...cards.magnets,
    action: { label: actions.showHow, steps: Object.values(steps.magnets) } },
  { id: 'video-sites', topic: 'links', icon: 'link', needs: 'videoSites', ...cards['video-sites'], where: sharedLocations.typeLink,
    action: { label: actions.typeLink, route: '/add-torrent' } },
  { id: 'quick-card', topic: 'links', icon: 'share', needs: 'videoSites', ...cards['quick-card'], where: sharedLocations.shareToMaglev,
    action: { label: actions.showHow, steps: Object.values(steps['quick-card']) } },
  { id: 'any-site', topic: 'links', icon: 'search', needs: 'videoSites', ...cards['any-site'], where: sharedLocations.typeLink,
    action: { label: actions.typeLink, route: '/add-torrent' } },
  { id: 'multiple-links', topic: 'links', icon: 'queue', ...cards['multiple-links'],
    action: { label: actions.showHow, steps: Object.values(steps['multiple-links']) } },
  { id: 'playlist', topic: 'links', icon: 'queue', needs: 'videoSites', ...cards.playlist,
    action: { label: actions.showHow, steps: Object.values(steps.playlist) } },
  { id: 'music-links', topic: 'links', icon: 'file-audio', needs: 'videoSites', ...cards['music-links'], where: sharedLocations.shareToMaglev,
    action: { label: actions.typeLink, route: '/add-torrent' } },
  { id: 'spotlight', topic: 'links', icon: 'file-video', needs: 'videoSites', ...cards.spotlight,
    action: { label: actions.typeLink, route: '/add-torrent' } },
  { id: 'open-with', topic: 'links', icon: 'external', ...cards['open-with'],
    action: { label: actions.openSetting, route: '/settings/browser-general', focus: 'browser-open-links' } },
  { id: 'firefox', topic: 'links', icon: 'external', ...cards.firefox,
    action: { label: actions.showHow, steps: Object.values(steps.firefox) } },

  // Browser
  { id: 'browser', topic: 'browser', icon: 'network', ...cards.browser,
    action: { label: actions.openBrowser, route: '/browse' } },
  { id: 'long-press', topic: 'browser', icon: 'file-video', ...cards['long-press'],
    action: { label: actions.showHow, steps: Object.values(steps['long-press']) } },
  { id: 'header-swipe', topic: 'browser', icon: 'forward', ...cards['header-swipe'],
    action: { label: actions.showHow, steps: Object.values(steps['header-swipe']) } },
  { id: 'private', topic: 'browser', icon: 'lock', ...cards.private, where: sharedLocations.browserPrivacy,
    action: { label: actions.turnOnPrivateBrowsing, route: '/settings/browser-privacy', focus: 'browser-private-browsing' } },
  { id: 'bookmarks', topic: 'browser', icon: 'bookmark', ...cards.bookmarks,
    action: { label: actions.openBookmarks, route: '/browser-bookmarks' } },
  { id: 'dark-pages', topic: 'browser', icon: 'sun', ...cards['dark-pages'],
    action: { label: actions.openDarkPages, route: '/settings/browser-general', focus: 'browser-dark-pages' } },
  { id: 'ad-blocking', topic: 'browser', icon: 'shield', ...cards['ad-blocking'],
    action: { label: actions.openAdBlocking, route: '/settings/browser-blocking', focus: 'browser-ad-blocking' } },
  { id: 'filter-lists', topic: 'browser', icon: 'filter', ...cards['filter-lists'],
    action: { label: actions.openFilterLists, route: '/settings/browser-blocking', focus: 'browser-block-lists' } },
  { id: 'cookie-notices', topic: 'browser', icon: 'close', ...cards['cookie-notices'],
    action: { label: actions.openAnnoyances, route: '/settings/browser-blocklists', focus: 'browser-group-annoyances' } },
  { id: 'site-blocking', topic: 'browser', icon: 'shield', ...cards['site-blocking'],
    action: {
      label: actions.showHow,
      steps: Object.values(steps['site-blocking']),
      route: '/settings/browser-blocking',
      focus: 'browser-allowed-ads',
      routeLabel: actions.openAllowedSites,
    },
  },
  { id: 'reload-without', topic: 'browser', icon: 'retry', ...cards['reload-without'],
    action: { label: actions.showHow, steps: Object.values(steps['reload-without']) } },
  { id: 'popups', topic: 'browser', icon: 'warning', ...cards.popups,
    action: { label: actions.openBlocking, route: '/settings/browser-blocking', focus: 'browser-popups-ask' } },
  { id: 'pull-reload', topic: 'browser', icon: 'retry', ...cards['pull-reload'],
    action: { label: actions.showHow, steps: Object.values(steps['pull-reload']) } },
  { id: 'third-party-cookies', topic: 'browser', icon: 'shield', ...cards['third-party-cookies'], where: sharedLocations.browserPrivacy,
    action: { label: actions.openPrivacySettings, route: '/settings/browser-privacy', focus: 'browser-block-cookies' } },
  { id: 'https-first', topic: 'browser', icon: 'lock', ...cards['https-first'],
    action: { label: actions.openBrowserMore, route: '/settings/browser-more', focus: 'browser-https-first' } },
  { id: 'search-engine', topic: 'browser', icon: 'search', ...cards['search-engine'],
    action: { label: actions.addSearchEngine, route: '/settings/browser-general', focus: 'browser-add-search-engine' } },

  // Finding things
  { id: 'search', topic: 'finding', icon: 'search', ...cards.search,
    action: { label: actions.openSearch, route: '/search' } },
  { id: 'watch', topic: 'finding', icon: 'alarm', ...cards.watch,
    action: { label: actions.openWatches, route: '/settings/watch' } },
  { id: 'feeds', topic: 'finding', icon: 'feeds', ...cards.feeds,
    action: { label: actions.openFeeds, route: '/feeds' } },
  { id: 'share-magnet', topic: 'finding', icon: 'share', ...cards['share-magnet'],
    action: { label: actions.openSearch, route: '/search' } },
  { id: 'jackett', topic: 'finding', icon: 'link', ...cards.jackett,
    action: { label: actions.connectSearchServer, route: '/settings/search-providers', focus: 'search-jackett' } },

  // Subtitles
  { id: 'subtitles', topic: 'subtitles', icon: 'subtitles', ...cards.subtitles,
    action: { label: actions.openSubtitles, route: '/settings/subtitles', focus: 'subtitles-sources' } },
  { id: 'season', topic: 'subtitles', icon: 'subtitles', ...cards.season,
    action: { label: actions.showHow, steps: Object.values(steps.season) } },
  { id: 'video-subtitles', topic: 'subtitles', icon: 'subtitles', needs: 'videoSites', ...cards['video-subtitles'],
    action: {
      label: actions.showHow,
      steps: [sharedSteps.openVideoOptions, ...Object.values(steps['video-subtitles']), sharedSteps.download],
    },
  },
  { id: 'opensubtitles', topic: 'subtitles', icon: 'subtitles', ...cards.opensubtitles,
    action: { label: actions.openOpenSubtitles, route: '/settings/opensubtitles', focus: 'opensubtitles-enabled' } },

  // Downloads
  { id: 'swipe-row', topic: 'downloads', icon: 'forward', ...cards['swipe-row'],
    action: {
      label: actions.showHow,
      steps: Object.values(steps['swipe-row']),
      route: '/settings/interface',
      focus: 'appearance-swipe-actions',
      routeLabel: actions.openAppearance,
    },
  },
  { id: 'limit-one', topic: 'downloads', icon: 'speed-limit', ...cards['limit-one'],
    action: { label: actions.openTransfers, route: '/' } },
  { id: 'files', topic: 'downloads', icon: 'file', ...cards.files,
    action: { label: actions.openTransfers, route: '/' } },
  { id: 'play', topic: 'downloads', icon: 'play', ...cards.play,
    action: { label: actions.openTransfers, route: '/' } },
  { id: 'filter-files', topic: 'downloads', icon: 'filter', ...cards['filter-files'],
    action: { label: actions.openAddTorrent, route: '/add-torrent' } },
  { id: 'select-these', topic: 'downloads', icon: 'select', ...cards['select-these'],
    action: { label: actions.showHow, steps: Object.values(steps['select-these']) } },
  { id: 'parts', topic: 'downloads', icon: 'pieces', ...cards.parts,
    action: { label: actions.changeParts, route: '/settings/downloads', focus: 'downloads-parts' } },
  { id: 'retry', topic: 'downloads', icon: 'retry', ...cards.retry,
    action: { label: actions.changeRetry, route: '/settings/downloads', focus: 'downloads-retry' } },
  { id: 'move', topic: 'downloads', icon: 'move', ...cards.move,
    action: { label: actions.openTransfers, route: '/' } },
  { id: 'change-link', topic: 'downloads', icon: 'link', ...cards['change-link'],
    action: { label: actions.openTransfers, route: '/' } },
  { id: 'debrid', topic: 'downloads', icon: 'cloud', ...cards.debrid,
    action: { label: actions.openDebridServices, route: '/settings/debrid', focus: 'debrid-services' } },
  { id: 'stream-mp4', topic: 'downloads', icon: 'file-video', ...cards['stream-mp4'],
    action: { label: actions.openBrowser, route: '/browse' } },
  { id: 'slow-link', topic: 'downloads', icon: 'link', ...cards['slow-link'],
    action: { label: actions.openTransfers, route: '/' } },
  { id: 'save-audio', topic: 'downloads', icon: 'file-audio', needs: 'videoSites', ...cards['save-audio'],
    action: { label: actions.showHow, steps: [...Object.values(steps['save-audio']), sharedSteps.download] } },
  { id: 'audio-format', topic: 'downloads', icon: 'file-audio', needs: 'videoSites', ...cards['audio-format'],
    action: {
      label: actions.showHow,
      steps: [sharedSteps.openVideoOptions, ...Object.values(steps['audio-format'])],
      route: '/settings/video-sites',
      focus: 'video-sites-audio-format',
      routeLabel: actions.openAudioFormatDefault,
    },
  },
  { id: 'mp3', topic: 'downloads', icon: 'file-audio', needs: 'videoSites', ...cards.mp3,
    action: { label: actions.openMp3Bitrate, route: '/settings/video-sites', focus: 'video-sites-mp3-bitrate' } },
  { id: 'sort-by-type', topic: 'downloads', icon: 'sort', ...cards['sort-by-type'],
    action: { label: actions.openStorage, route: '/settings/storage', focus: 'storage-sort-by-type' } },
  { id: 'default-folder', topic: 'downloads', icon: 'folder', ...cards['default-folder'],
    action: { label: actions.openStorage, route: '/settings/storage', focus: 'storage-default' } },
  { id: 'sign-in', topic: 'downloads', icon: 'lock', needs: 'videoSites', ...cards['sign-in'],
    action: { label: actions.openAccountSites, route: '/settings/video-sites', focus: 'video-sites-sign-in' } },
  { id: 'cookies-file', topic: 'downloads', icon: 'file-doc', needs: 'videoSites', ...cards['cookies-file'],
    action: {
      label: actions.showHow,
      steps: Object.values(steps['cookies-file']),
      route: '/settings/video-sites-sign-in',
      focus: 'video-sites-sign-in-other',
      routeLabel: actions.openCookieImport,
    },
  },
  { id: 'fresh-link', topic: 'downloads', icon: 'retry', needs: 'videoSites', ...cards['fresh-link'],
    action: { label: actions.openTransfers, route: '/' } },

  // Data and battery
  { id: 'wifi-only', topic: 'data', icon: 'wifi', ...cards['wifi-only'],
    action: { label: actions.openNetwork, route: '/settings/network', focus: 'network-wifi-only' } },
  { id: 'boost', topic: 'data', icon: 'bandwidth', ...cards.boost,
    action: { label: actions.openSpeedAndSharing, route: '/settings/speed', focus: 'speed-boost' } },
  { id: 'night', topic: 'data', icon: 'schedule', ...cards.night,
    action: { label: actions.openScheduling, route: '/settings/scheduling', focus: 'scheduling-night' } },
  { id: 'battery', topic: 'data', icon: 'power', ...cards.battery,
    action: { label: actions.openPower, route: '/settings/power', focus: 'power-charging-only' } },
  { id: 'vpn', topic: 'data', icon: 'lock', ...cards.vpn,
    action: { label: actions.openNetwork, route: '/settings/network', focus: 'network-vpn-only' } },

  // Around the phone
  { id: 'quick-tile', topic: 'phone', icon: 'settings', ...cards['quick-tile'],
    action: { label: actions.showHow, steps: Object.values(steps['quick-tile']) } },
  { id: 'status-bar', topic: 'phone', icon: 'bell', ...cards['status-bar'],
    action: { label: actions.openNotifications, route: '/settings/notifications', focus: 'notifications-progress' } },
  { id: 'stats', topic: 'phone', icon: 'grid', ...cards.stats,
    action: { label: actions.openStats, route: '/stats' } },
  { id: 'backup', topic: 'phone', icon: 'upload', ...cards.backup,
    action: { label: actions.openBackup, route: '/settings/backup', focus: 'backup-export' } },
  { id: 'assistant', topic: 'phone', icon: 'assistant', ...cards.assistant,
    action: { label: actions.openAssistant, route: '/settings/assistant', focus: 'assistant-enable' } },
  { id: 'updates', topic: 'phone', icon: 'download', ...cards.updates,
    action: { label: actions.openUpdates, route: '/settings/updates', focus: 'updates-auto-check' } },
  { id: 'support', topic: 'phone', icon: 'heart', ...cards.support,
    action: { label: actions.openAbout, route: '/settings/about', focus: 'about-support-maglev' } },
];
