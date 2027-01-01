import * as React from 'react';
import { Platform, requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import { AppState, StyleSheet, Text, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import type { StreamKind } from './MaglevEngine.types';
import type { PasswordCharge, PasswordChargeEvent, PasswordFillEvent, PasswordReply } from './MaglevPasswords.ts';

/**
 * Binding for the native browser view `MaglevBrowserView` and the block list calls of the `MaglevEngine` module.
 * Native side: modules/maglev-engine/android/.../browser/.
 *
 * Where the native view does not exist (web, or a build without it) the component shows a plain message. It never
 * shows made-up pages or files (AGENTS.md, reality rules).
 */

export type FoundKind = 'video' | 'audio' | 'image' | 'document' | 'other';

export type FoundItem = {
  /** Stable hash of the normalized URL. */
  id: string;
  url: string;
  kind: FoundKind;
  mime: string | null;
  ext: string | null;
  name: string;
  /** The page suggested this filename on a download link. */
  declaredName?: boolean;
  /** This page explicitly marks the full request address as a download. */
  explicitDownload?: boolean;
  installer?: boolean;
  size: number | null;
  width: number | null;
  height: number | null;
  /** `stream-sniff`: a playlist the page fetched, found by the type the server sent rather than by its address. */
  source: 'network' | 'page' | 'page-more' | 'download' | 'stream-sniff';
  stream: null | StreamKind;
  /** An idle child player declared this playlist. Wait for selection or independent confirmation before probing. */
  provisional?: boolean;
  pageUrl: string;
  pageTitle: string;
  /** Title of the player declaring this media address, independent of the document title. */
  playerTitle?: string | null;
  /** Referer header of the intercepted network request (e.g. an embedded player iframe), when captured. */
  referer?: string | null;
  /** A typed file address: a download of it sends no Referer, even though another page was showing. */
  noReferer?: boolean;
  /** User-Agent header of the intercepted network request (or the WebView's active UA), when captured. */
  userAgent?: string | null;
  /**
   * Every User-Agent worth trying for this item, best first, at most 3: the page's own, then the ones its requests
   * carried, then the WebView setting. `userAgent` is the first. Some hosts accept a stream link only with the UA
   * their player page was served to.
   */
  userAgents?: string[];
  /** Its place among the page's requests, smaller is earlier. Null: the page only names it. Older native views omit it. */
  asked?: number | null;
  /** The `id` of the main playlist that names this one as a quality, sound or subtitles. Null: none is known to. */
  partOf?: string | null;
  /** Found on a page of a private tab. It stays set when private browsing ends. */
  private?: boolean;
  /** The private session that page belongs to, open or closed by now (`getDownloadCookies`). In memory only, never saved. */
  session?: string | null;
};

export type BrowserClearOptions = { cookies: boolean; cache: boolean };

export type BrowserRefusalReason = 'popup' | 'scheme' | 'ssl' | 'permission' | 'local' | 'notFound' | 'redirectNotFound' | 'privateCleanup';

export type BrowserPageEvent = {
  /** Changes even on a same-address reload. Older native views omit it. */
  documentId?: string;
  url: string;
  title: string;
  /** True while a video is fullscreen too, so Back leaves fullscreen first. */
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  /** 0 to 100. */
  progress: number;
  secure: boolean;
  /** The user agent the page sees. Send it with a download of a found file. */
  userAgent: string;
  /** "Reload without blocking" is on for this visit. Absent from builds before 1.4. */
  visitExempt?: boolean;
  /** The last main-frame load was refused for its certificate (the page shown is the one before it). */
  sslRefused?: boolean;
  /** The last main-frame load failed and no page came; stays true until the next load starts. */
  loadFailed?: boolean;
  /** The current load has a page on screen. False from the start of a load, and for a failed one. */
  committed?: boolean;
  /** The page was loaded in private browsing. True until a new page replaces it, also once the setting is off. */
  private?: boolean;
  /** The private session that page belongs to, open or closed by now (`getDownloadCookies`). In memory only, never saved. */
  session?: string | null;
};

/**
 * A main-frame load the view didn't show. `list`: a filter list blocks the address as a page (`list` names it, or is
 * null when Maglev can't tell which). `couldntStart`: the first filter engine didn't come within two compile budgets.
 */
export type BrowserBlockedPageEvent = { url: string; reason: 'list' | 'couldntStart'; list: string | null };

/**
 * A main-frame load failed. `notFound`: the name doesn't exist; `redirectNotFound`: a site sent you to a name that doesn't;
 * `offline`: no connection; `timeout`: the site took too long; `refused`: the site didn't accept the connection; `other`.
 */
export type BrowserLoadErrorKind = 'notFound' | 'redirectNotFound' | 'offline' | 'timeout' | 'refused' | 'other';
export type BrowserLoadErrorEvent = { url: string; kind: BrowserLoadErrorKind };

export type BrowserFoundEvent = { documentId?: string; items: FoundItem[]; removedIds?: string[] };
/** What plays on the page: files players opened by address, and the HLS playlists behind media-source players. */
export type BrowserPlayingMediaEvent = { documentId?: string; ids: string[]; streamIds: string[] };
/** `page` is the count for this page load; `total` is the count since the browser opened. */
export type BrowserBlockedCountEvent = { page: number; total: number; view: string };
/** `tapped`: the user typed or tapped to get this file. A download the page starts on its own has `tapped: false` and only joins the Files list. */
export type BrowserDownloadRequestEvent = {
  tapped: boolean;
  url: string;
  mime: string | null;
  size: number | null;
  name: string | null;
  userAgent: string;
  referer: string | null;
  /** The address was typed or opened by Maglev with no Referer: the tab's previous page asked for nothing, so no Referer goes with the file. */
  noReferer?: boolean;
  /** The page built this file itself (a blob or data link): `url` is a one-off address on this phone for the finished copy. */
  handed?: boolean;
  /** The file is an installer or script, so the save sheet warns. Set for page-built files only. */
  installer?: boolean;
  /** Asked for by a page of a private tab (see `FoundItem.private`). */
  private?: boolean;
  /** The private session that page belongs to, open or closed by now (`getDownloadCookies`). In memory only, never saved. */
  session?: string | null;
};
export type BrowserMagnetEvent = { uri: string };
export type BrowserRefusedEvent = { url: string; reason: BrowserRefusalReason };
/**
 * `drm`: the page uses protected video. `blob`: the player uses a local address. A playlist can still appear later.
 * `fileBusy`, `fileFailed`, `fileTooBig`, `fileNoSpace`: copying a file the page built itself (it is working, couldn't, is over the size limit, doesn't fit).
 */
export type BrowserNoteEvent =
  | { note: 'interruptedDownload'; ticket: string; expiresAt: number }
  | { note: 'drm' | 'blob' | 'fileBusy' | 'fileFailed' | 'fileTooBig' | 'fileNoSpace' | 'archiveStopped' };

export type PopupKind = 'window' | 'redirect' | 'app';
/** Open `url` in a new foreground tab with this tab as its opener. `gesture` is true for a tapped link or `window.open`. */
export type BrowserNewWindowEvent = { url: string; gesture: boolean };
/**
 * The policy is `ask` and something the user didn't tap for wants to run. Nothing has happened yet.
 * A window also carries `gesture` (the page's own tap flag). `blocked` is true when the policy refused a tapped window:
 * the screen opens it anyway for a sign-in tab and otherwise counts it as blocked, so nothing is asked.
 */
export type BrowserPopupRequestEvent = { url: string; kind: PopupKind; sourceUrl: string; gesture?: boolean; blocked?: boolean };
/**
 * Refused under `block`, by the block list, or by the always-refuse rules. Count it and log it; never show a notice here.
 * `sourceUrl` is the page that tried to open `url`. `url` is '' when the view could not learn it.
 */
export type BrowserPopupBlockedEvent = {
  url: string;
  kind: PopupKind;
  sourceUrl: string;
  /** Present when an opted-in site rule blocked the current-tab redirect. */
  siteRedirect?: { canOpenOnce: boolean };
};
/** A long press on a link or an image. `url` is an absolute http(s) address or `magnet:`; `imageUrl` an absolute http(s) address. */
export type BrowserLongPressEvent = {
  kind: 'link' | 'image' | 'imageLink';
  url: string | null;
  imageUrl: string | null;
  text: string | null;
};
/** A long press over a video the page script found. `json` is the payload; parse it with `parseMediaHit` (utils/browser/mediaHit.ts). */
export type BrowserMediaHitEvent = { json: string };
/** A reload started (pull, menu or command) or ended. One end per start. */
export type BrowserReloadStateEvent = { state: 'start' | 'end' };
/** `active` is 0-based. `total` is 0 when nothing matches. `done` is false while the page is still being counted. */
export type BrowserFindResultEvent = { active: number; total: number; done: boolean };
/** What Save as PDF did: `opened` is Android's print screen; the others say why it didn't open. */
export type SavePageAnswer = 'opened' | 'noPage' | 'loading' | 'busy' | 'noPrint' | 'failed';
export type OpenAppResult = { opened: boolean; fallbackUrl: string | null; fallbackBlocked?: boolean };

export type BrowserHttpAuthEvent =
  | { id: number; cancelled: true }
  | {
      id: number;
      cancelled?: false;
      origin: string;
      realm: string;
      privateMode: boolean;
      reuse: boolean;
      /** Who fills in and saves this sign-in. While it is the phone's password app, Maglev offers and saves nothing. */
      inCharge: PasswordCharge;
    };

export type MaglevBrowserProps = {
  onPasswordFill?: (e: PasswordFillEvent) => void;
  onPasswordCharge?: (e: PasswordChargeEvent) => void;
  onHttpAuth?: (e: BrowserHttpAuthEvent) => void;
  url?: string;
  /**
   * Where `url` came from. 'typed': the address bar, loaded as typed (blocked and LAN hosts allowed).
   * 'link': a deep link or card, loaded through the link-tap refusals (LAN and blocked hosts refused, onRefused).
   */
  urlSource?: 'typed' | 'link';
  /**
   * The Referer for the first load of `url`: the page that opened this tab. Sent only with that address (also when a
   * reload or the https try loads it again), and never on a move from https to http. Absent for a typed address.
   */
  referrer?: string;
  /**
   * The tab this view shows. When the view is destroyed it keeps the page's back/forward list and scroll
   * position in memory under this id; a later view with the same id restores it instead of loading `url`.
   */
  tabId?: string;
  /** False for a tab in the background: the view pauses its page and media. Default true. */
  active?: boolean;
  popupPolicy?: 'ask' | 'block' | 'allow';
  /** Sites allowed to open pop-ups and redirects, matched on the page host by suffix. */
  popupAllowHosts?: string[];
  /** Sites whose untapped pop-ups, redirects and app hand-offs are always refused. A tapped window still opens. */
  popupBlockHosts?: string[];
  /** Sites blocked from sending automatic redirects to other sites. */
  redirectBlockHosts?: string[];
  redirectAllowPairs?: [string, string][];
  adBlock?: boolean;
  allowAdsHosts?: string[];
  desktopMode?: boolean;
  /** Report small pictures and CSS backgrounds too, as `source: 'page-more'`. Default false. */
  allImages?: boolean;
  /** Page text size in percent, 50 to 200. Default 100. Pinch zoom is separate. */
  textZoom?: number;
  /** Private browsing: the page cache is bypassed while true. */
  privateMode?: boolean;
  mediaInspection?: boolean;
  previewDocument?: string;
  showSiteIcons?: boolean;
  /** Pull down at the top of a page to reload it. Default true. */
  pullToRefresh?: boolean;
  /** Refuse third-party cookies ("Block cookies from other sites"). Default true. */
  blockThirdPartyCookies?: boolean;
  /** Sites whose pages may use third-party cookies all the same, matched on the page host by suffix. */
  crossSiteAllowHosts?: string[];
  /** Try the https:// twin of an http:// address first ("Try https first"). Default true. */
  httpsFirst?: boolean;
  /** Send Global Privacy Control (the Sec-GPC header and navigator.globalPrivacyControl). Default true. */
  globalPrivacyControl?: boolean;
  /** Spinner colours for pull to reload (hex). */
  refreshColor?: string;
  refreshBackground?: string;
  /** Maglev's resolved look (light, dark, OLED, or the phone's when on System). The page view takes its light or dark from this, not from the phone. */
  appDark?: boolean;
  /** Allow algorithmic darkening of light-only pages. The app passes true when Maglev is dark and "Dark pages" is on. */
  darkPages?: boolean;
  /** The script that finds media under a long press (`mediaHitScript()` in utils/browser/mediaHitScript.ts). */
  mediaHitScript?: string;
  style?: StyleProp<ViewStyle>;
  onPage?: (e: BrowserPageEvent) => void;
  onFound?: (e: BrowserFoundEvent) => void;
  onPlayingMedia?: (e: BrowserPlayingMediaEvent) => void;
  onBlockedCount?: (e: BrowserBlockedCountEvent) => void;
  onDownloadRequest?: (e: BrowserDownloadRequestEvent) => void;
  onMagnet?: (e: BrowserMagnetEvent) => void;
  onRefused?: (e: BrowserRefusedEvent) => void;
  onCrashed?: () => void;
  onPageNote?: (e: BrowserNoteEvent) => void;
  onNewWindow?: (e: BrowserNewWindowEvent) => void;
  onPopupRequest?: (e: BrowserPopupRequestEvent) => void;
  onPopupBlocked?: (e: BrowserPopupBlockedEvent) => void;
  onLongPress?: (e: BrowserLongPressEvent) => void;
  onFindResult?: (e: BrowserFindResultEvent) => void;
  onMediaHit?: (e: BrowserMediaHitEvent) => void;
  onReloadState?: (e: BrowserReloadStateEvent) => void;
  onBlockedPage?: (e: BrowserBlockedPageEvent) => void;
  onLoadError?: (e: BrowserLoadErrorEvent) => void;
};

/** saveCode: the site let the person in, but the sign-in could not be saved. */
export type BrowserBoxAnswer = { accepted: boolean; saved?: 'saved' | 'updated' | 'same' | null; saveCode?: string };

export type MaglevBrowserRef = {
  /**
   * What the person typed, or a null username to close the box. The site's answer, or a failure when nothing was sent (the
   * unlock was closed): then the box is still open.
   */
  answerHttpAuth(id: number, username: string | null, password: string, save: boolean): Promise<PasswordReply<BrowserBoxAnswer>>;
  /** Kotlin answers with a saved sign-in after the unlock. Its password never comes here. */
  answerHttpAuthSaved(id: number, entryId: string): Promise<PasswordReply<BrowserBoxAnswer>>;
  goBack(): void;
  goForward(): void;
  reload(): void;
  stop(): void;
  /** For a URL the user typed. Blocked hosts and local addresses may open when typed. */
  loadUrl(url: string): void;
  scan(): void;
  /** Scan this page again and report every file once more. Nothing found is forgotten. Rejects with VIEW_GONE once the view is destroyed. */
  resetFound(): Promise<void>;
  /** Cookies and web storage (`cookies`), cache and form data (`cache`). History is not part of it. */
  clearData(options: BrowserClearOptions): void;
  /** Forget this screen's back/forward list. */
  clearHistoryList(): void;
  /** Loads a held redirect. Unlike `loadUrl` it doesn't count as typed, so the refusals still apply. */
  followRedirect(url: string): Promise<void>;
  /** Retry an interrupted link only while its original document still owns the ticket. */
  retryInterruptedDownload(ticket: string): Promise<boolean>;
  /** Opens an intent:, market:, tel:, mailto: or custom-scheme address in another app. Call only after the user said yes. Never rejects. */
  openApp(url: string): Promise<OpenAppResult>;
  /** Highlights matches of `query` and reports them through onFindResult. Rejects with VIEW_GONE once the view is destroyed. */
  findInPage(query: string): Promise<void>;
  /** Moves to the next (`true`) or previous match. Rejects with VIEW_GONE once the view is destroyed. */
  findNext(forward: boolean): Promise<void>;
  /** Removes the highlights. Rejects with VIEW_GONE once the view is destroyed. */
  clearFind(): Promise<void>;
  /** Save as PDF: opens Android's print screen for this page. Never rejects. */
  savePage(): Promise<SavePageAnswer>;
  /** Takes the tab's picture from the screen. Call it just before the tab list or another tab covers the page. Never rejects. */
  picturePage(): Promise<void>;
  /** Clears this page's localStorage and sessionStorage (main frame only). Reload afterwards. Rejects with VIEW_GONE once the view is destroyed. */
  clearSiteStorage(): Promise<void>;
  /** "Reload without blocking" (true) or "Reload with blocking" (false) for this tab's visit, then reloads. */
  setVisitExempt(on: boolean): void;
  /** The blocked page's Open anyway: loads `url` once without the page check. */
  openAnyway(url: string): Promise<boolean>;
  /** The tab turns into the start page: this view's page is not saved for when the tab loads again. */
  forgetPage(): void;
};

type NativeEvent<T> = { nativeEvent: T };
type NativeProps = {
  httpAuthEnabled?: boolean;
  onPasswordFill?: (e: NativeEvent<PasswordFillEvent>) => void;
  onPasswordCharge?: (e: NativeEvent<PasswordChargeEvent>) => void;
  onHttpAuth?: (e: NativeEvent<BrowserHttpAuthEvent>) => void;
  url?: string;
  urlSource?: 'typed' | 'link';
  referrer?: string;
  tabId?: string;
  active?: boolean;
  popupPolicy?: 'ask' | 'block' | 'allow';
  popupAllowHosts?: string[];
  popupBlockHosts?: string[];
  redirectBlockHosts?: string[];
  redirectAllowPairs?: [string, string][];
  adBlock?: boolean;
  allowAdsHosts?: string[];
  desktopMode?: boolean;
  /** Report small pictures and CSS backgrounds too, as `source: 'page-more'`. Default false. */
  allImages?: boolean;
  textZoom?: number;
  privateMode?: boolean;
  mediaInspection?: boolean;
  previewDocument?: string;
  showSiteIcons?: boolean;
  pullToRefresh?: boolean;
  blockThirdPartyCookies?: boolean;
  crossSiteAllowHosts?: string[];
  httpsFirst?: boolean;
  /** Send Global Privacy Control (the Sec-GPC header and navigator.globalPrivacyControl). Default true. */
  globalPrivacyControl?: boolean;
  refreshColor?: string;
  refreshBackground?: string;
  appDark?: boolean;
  darkPages?: boolean;
  mediaHitScript?: string;
  style?: StyleProp<ViewStyle>;
  onPage?: (e: NativeEvent<BrowserPageEvent>) => void;
  onFound?: (e: NativeEvent<BrowserFoundEvent>) => void;
  onPlayingMedia?: (e: NativeEvent<BrowserPlayingMediaEvent>) => void;
  onBlockedCount?: (e: NativeEvent<BrowserBlockedCountEvent>) => void;
  onDownloadRequest?: (e: NativeEvent<BrowserDownloadRequestEvent>) => void;
  onMagnet?: (e: NativeEvent<BrowserMagnetEvent>) => void;
  onRefused?: (e: NativeEvent<BrowserRefusedEvent>) => void;
  onCrashed?: (e: NativeEvent<object>) => void;
  onPageNote?: (e: NativeEvent<BrowserNoteEvent>) => void;
  onNewWindow?: (e: NativeEvent<BrowserNewWindowEvent>) => void;
  onPopupRequest?: (e: NativeEvent<BrowserPopupRequestEvent>) => void;
  onPopupBlocked?: (e: NativeEvent<BrowserPopupBlockedEvent>) => void;
  onLongPress?: (e: NativeEvent<BrowserLongPressEvent>) => void;
  onFindResult?: (e: NativeEvent<BrowserFindResultEvent>) => void;
  onMediaHit?: (e: NativeEvent<BrowserMediaHitEvent>) => void;
  onReloadState?: (e: NativeEvent<BrowserReloadStateEvent>) => void;
  onBlockedPage?: (e: NativeEvent<BrowserBlockedPageEvent>) => void;
  onLoadError?: (e: NativeEvent<BrowserLoadErrorEvent>) => void;
  onNoWebView?: (e: NativeEvent<object>) => void;
};

let Native: any = null;
try {
  Native = Platform.OS === 'android' ? requireOptionalNativeModule('MaglevEngine') : null;
} catch {
  Native = null;
}

/** True when the native browser view can render (Android with the engine module). */
const browserAvailable: boolean = Native != null;

const NativeBrowser: React.ComponentType<NativeProps & React.RefAttributes<MaglevBrowserRef>> | null =
  browserAvailable ? requireNativeViewManager<NativeProps>('MaglevEngine', 'MaglevBrowserView') : null;

type ThumbnailProps = { tabId: string; privateMode: boolean; documentId?: string; address?: string; style?: StyleProp<ViewStyle> };
const NativeThumbnail = browserAvailable ? requireNativeViewManager<ThumbnailProps>('MaglevEngine', 'TabThumbnailView') : null;

/**
 * A tab's picture, drawn natively. It is transparent until there is one. A loaded tab names its document. A sleeping
 * tab gives its address, and shows the picture only if it was drawn there.
 */
export function TabThumbnail({ tabId, privateMode, documentId, address }: Omit<ThumbnailProps, 'style'>) {
  return NativeThumbnail && (documentId || address)
    ? <NativeThumbnail tabId={tabId} privateMode={privateMode} documentId={documentId} address={address} style={StyleSheet.absoluteFill} /> : null;
}

const NOT_AVAILABLE = "The browser isn't available in this build.";
/** The screens show their own copy first (constants/copy.ts `noWebView`); this is the last guard. */
const NO_WEBVIEW = "Maglev's browser needs Android System WebView or Chrome.";

/**
 * False when this phone has no working WebView: Chrome and Android System WebView are both turned off or broken (seen on
 * Android 7 to 9, where Chrome provides it). Then the native view can't be made, so nothing that needs a WebView may
 * mount: the browser, its sign-in tab and the Cloudflare check. Downloads, torrents and video links don't need one.
 * True where there is no such answer (web, the dev simulator, an older build). Sync and cheap: Kotlin keeps the answer.
 */
export function webViewAvailable(): boolean {
  if (viewFailed) return false;
  try {
    if (typeof Native?.webViewAvailable !== 'function') return true;
    return Native.webViewAvailable() !== false;
  } catch {
    return true;
  }
}

/**
 * True on a phone with little memory (a low-RAM device, or one sold as 2 GB): it should not build screens before they
 * are opened. False where there is no such answer (web, the dev simulator).
 */
export function lowMemory(): boolean {
  try {
    return typeof Native?.lowMemory === 'function' && Native.lowMemory() === true;
  } catch {
    return false;
  }
}

/**
 * Asks Kotlin to probe the WebView again on the main thread, even after a load failure was kept, and clears the kept
 * answer on both sides when it now works. Resolves the fresh answer; never throws.
 */
export async function recheckWebView(): Promise<boolean> {
  try {
    if (typeof Native?.recheckWebView !== 'function') return webViewAvailable();
    const ok = (await Native.recheckWebView()) === true;
    if (ok) viewFailed = false;
    return ok;
  } catch {
    return webViewAvailable();
  }
}

/** A browser view reported that its WebView couldn't be made in this run (native keeps the same answer). */
let viewFailed = false;
const webViewListeners = new Set<() => void>();

function markNoWebView() {
  if (viewFailed) return;
  viewFailed = true;
  for (const l of webViewListeners) {
    try {
      l();
    } catch {
      // A screen that went away.
    }
  }
}

// The first WebView check runs a moment after start (`onWebViewChanged`); screens that mounted before it read an open
// answer, so an unavailable result is pushed to them here.
try {
  Native?.addListener?.('onWebViewChanged', (p: { available?: boolean }) => {
    if (p?.available === false) markNoWebView();
  });
} catch {
  // No events without the native module.
}

/**
 * `webViewAvailable()` as React state. Read again when Maglev comes back to the front (the person may have turned
 * Chrome or Android System WebView on in Settings) and when a browser view reports that it couldn't make its WebView.
 */
export function useWebViewAvailable(): boolean {
  const [ok, setOk] = React.useState(webViewAvailable);
  React.useEffect(() => {
    let alive = true;
    const recheck = () => setOk(webViewAvailable());
    // A kept failure is asked again on the main thread when Maglev returns to the front.
    const reprobe = () => {
      if (webViewAvailable()) return;
      void recheckWebView().then((v) => {
        if (alive && v) setOk(true);
      });
    };
    webViewListeners.add(recheck);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        recheck();
        reprobe();
      }
    });
    recheck();
    return () => {
      alive = false;
      webViewListeners.delete(recheck);
      sub.remove();
    };
  }, []);
  return ok;
}

/**
 * Whether only a new process can bring the browser back: `none` (no), `ready` (yes, and Maglev can restart now) or
 * `busy` (yes, but downloads, seeding or a video job are running, so Maglev won't restart itself). A WebView class that
 * broke while no WebView was turned on stays broken until the process ends. `none` where there is no answer.
 */
export type WebViewRestartState = 'none' | 'ready' | 'busy';

export function webViewRestartState(): WebViewRestartState {
  try {
    if (typeof Native?.webViewRestartState !== 'function') return 'none';
    const s = Native.webViewRestartState();
    return s === 'ready' || s === 'busy' ? s : 'none';
  } catch {
    return 'none';
  }
}

/**
 * Ends Maglev's process and opens it again, only while nothing is running. Resolves only on refusal: `BUSY` when
 * downloads started meanwhile, `FAILED` when the restart couldn't start. Never throws.
 */
export async function restartMaglev(): Promise<{ ok: boolean; code?: 'BUSY' | 'FAILED' }> {
  try {
    if (typeof Native?.restartMaglev !== 'function') return { ok: false, code: 'FAILED' };
    const r = await Native.restartMaglev();
    return r?.code === 'BUSY' ? { ok: false, code: 'BUSY' } : { ok: false, code: 'FAILED' };
  } catch {
    return { ok: false, code: 'FAILED' };
  }
}

/**
 * Ends Maglev's process and opens it again because the downloader never answered its start. For a tap while the app still
 * waits: nothing else gets past a start that hangs. Resolves only when the restart couldn't begin (false). Never throws.
 */
export async function restartStalledStart(): Promise<boolean> {
  try {
    return (await Native?.restartStalledStart?.()) === true;
  } catch {
    return false;
  }
}

/** Opens the system page of Chrome or Android System WebView (whichever is installed), else the list of apps. */
export async function openWebViewSettings(): Promise<boolean> {
  try {
    if (typeof Native?.openWebViewSettings !== 'function') return false;
    return (await Native.openWebViewSettings()) === true;
  } catch {
    return false;
  }
}

const NOT_ANSWERED: PasswordReply<BrowserBoxAnswer> = { ok: true, accepted: false };
/** Never rejects. A view that is gone sent nothing, and the text of a native error could quote what was typed. */
const answered = (reply: Promise<PasswordReply<BrowserBoxAnswer>> | undefined) => (reply ? reply.catch(() => NOT_ANSWERED) : Promise.resolve(NOT_ANSWERED));

export const MaglevBrowser = React.forwardRef<MaglevBrowserRef, MaglevBrowserProps>(function MaglevBrowser(
  { onHttpAuth, onPasswordFill, onPasswordCharge, onPage, onFound, onPlayingMedia, onBlockedCount, onDownloadRequest, onMagnet, onRefused, onCrashed, onPageNote, onNewWindow, onPopupRequest, onPopupBlocked, onLongPress, onFindResult, onMediaHit, onReloadState, onBlockedPage, onLoadError, ...rest },
  ref,
) {
  const nativeRef = React.useRef<MaglevBrowserRef | null>(null);
  React.useImperativeHandle(
    ref,
    () => ({
      answerHttpAuth: (id, username, password, save) => answered(nativeRef.current?.answerHttpAuth(id, username, password, save)),
      answerHttpAuthSaved: (id, entryId) => answered(nativeRef.current?.answerHttpAuthSaved(id, entryId)),
      goBack: () => nativeRef.current?.goBack(),
      goForward: () => nativeRef.current?.goForward(),
      reload: () => nativeRef.current?.reload(),
      stop: () => nativeRef.current?.stop(),
      loadUrl: (url: string) => nativeRef.current?.loadUrl(url),
      scan: () => nativeRef.current?.scan(),
      resetFound: () => nativeRef.current?.resetFound() ?? Promise.resolve(),
      clearData: (options: BrowserClearOptions) => nativeRef.current?.clearData(options),
      clearHistoryList: () => nativeRef.current?.clearHistoryList(),
      retryInterruptedDownload: (ticket: string) => nativeRef.current?.retryInterruptedDownload(ticket) ?? Promise.resolve(false),
      followRedirect: (url: string) => nativeRef.current?.followRedirect(url) ?? Promise.resolve(),
      findInPage: (query: string) => nativeRef.current?.findInPage(query) ?? Promise.resolve(),
      findNext: (forward: boolean) => nativeRef.current?.findNext(forward) ?? Promise.resolve(),
      clearFind: () => nativeRef.current?.clearFind() ?? Promise.resolve(),
      savePage: async (): Promise<SavePageAnswer> => {
        try {
          return (await nativeRef.current?.savePage()) ?? 'failed';
        } catch {
          return 'failed';
        }
      },
      // Without it the page is drawn as its tab is left, so a failure costs nothing.
      picturePage: async () => {
        try {
          await nativeRef.current?.picturePage();
        } catch {
          // The page went away meanwhile.
        }
      },
      clearSiteStorage: () => nativeRef.current?.clearSiteStorage() ?? Promise.resolve(),
      setVisitExempt: (on: boolean) => nativeRef.current?.setVisitExempt(on),
      openAnyway: (url: string) => nativeRef.current?.openAnyway(url) ?? Promise.resolve(false),
      forgetPage: () => nativeRef.current?.forgetPage(),
      openApp: async (url: string): Promise<OpenAppResult> => {
        try {
          return (await nativeRef.current?.openApp(url)) ?? { opened: false, fallbackUrl: null };
        } catch {
          return { opened: false, fallbackUrl: null };
        }
      },
    }),
    [],
  );

  // The answer can turn false once the WebView's first load failed, and then the view must not mount again.
  const hasWebView = useWebViewAvailable();
  const noWebView = NativeBrowser != null && !hasWebView;
  if (!NativeBrowser || noWebView) {
    return (
      <View style={[styles.fallback, rest.style]}>
        <Text style={styles.fallbackText}>{noWebView ? NO_WEBVIEW : NOT_AVAILABLE}</Text>
      </View>
    );
  }
  return (
    <NativeBrowser
      {...rest}
      ref={nativeRef}
      httpAuthEnabled={!!onHttpAuth}
      onHttpAuth={onHttpAuth ? (e) => onHttpAuth(e.nativeEvent) : undefined}
      onPasswordFill={onPasswordFill ? (e) => onPasswordFill(e.nativeEvent) : undefined}
      onPasswordCharge={onPasswordCharge ? (e) => onPasswordCharge(e.nativeEvent) : undefined}
      onPage={onPage ? (e) => onPage(e.nativeEvent) : undefined}
      onFound={onFound ? (e) => onFound(e.nativeEvent) : undefined}
      onPlayingMedia={onPlayingMedia ? (e) => onPlayingMedia(e.nativeEvent) : undefined}
      onBlockedCount={onBlockedCount ? (e) => onBlockedCount(e.nativeEvent) : undefined}
      onDownloadRequest={onDownloadRequest ? (e) => onDownloadRequest(e.nativeEvent) : undefined}
      onMagnet={onMagnet ? (e) => onMagnet(e.nativeEvent) : undefined}
      onRefused={onRefused ? (e) => onRefused(e.nativeEvent) : undefined}
      onCrashed={onCrashed ? () => onCrashed() : undefined}
      onPageNote={onPageNote ? (e) => onPageNote(e.nativeEvent) : undefined}
      onNewWindow={onNewWindow ? (e) => onNewWindow(e.nativeEvent) : undefined}
      onPopupRequest={onPopupRequest ? (e) => onPopupRequest(e.nativeEvent) : undefined}
      onPopupBlocked={onPopupBlocked ? (e) => onPopupBlocked(e.nativeEvent) : undefined}
      onLongPress={onLongPress ? (e) => onLongPress(e.nativeEvent) : undefined}
      onFindResult={onFindResult ? (e) => onFindResult(e.nativeEvent) : undefined}
      onMediaHit={onMediaHit ? (e) => onMediaHit(e.nativeEvent) : undefined}
      onReloadState={onReloadState ? (e) => onReloadState(e.nativeEvent) : undefined}
      onBlockedPage={onBlockedPage ? (e) => onBlockedPage(e.nativeEvent) : undefined}
      onLoadError={onLoadError ? (e) => onLoadError(e.nativeEvent) : undefined}
      onNoWebView={markNoWebView}
    />
  );
});

const styles = StyleSheet.create({
  fallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  fallbackText: { textAlign: 'center' },
});

// ---- filter list calls (MaglevEngine module; handbook/engine-boundary.md, "Browser filter lists") ----

export type FilterErrorCode =
  | 'NETWORK'
  | 'HTTP_STATUS'
  | 'LIST_TOO_LARGE'
  | 'LIST_INVALID'
  | 'LIST_CHANGED_TOO_MUCH'
  | 'BLOCKED'
  | 'INVALID_STATE'
  | 'INVALID_ARGUMENT'
  | 'ENGINE_UNAVAILABLE'
  | 'NO_WEBVIEW'
  | 'WAITS_FOR_BROWSER'
  | 'INTERNAL';

export type FilterResult<T> = ({ ok: true } & T) | { ok: false; code: FilterErrorCode; message: string };

export type FilterListState = {
  id: string;
  /** The address it updates from. */
  url: string | null;
  /** An address added before 1.4 (a hosts file), not one of Maglev's own lists. */
  custom: boolean;
  on: boolean;
  /** Its text is on the phone (the APK's lists always are; StevenBlack and added addresses once downloaded). */
  onPhone: boolean;
  /** Epoch ms of the text in use; moves only when an engine built from a new text goes live. */
  updatedAt: number | null;
  /** How many rules the text in use holds, or null before it is on the phone. */
  rules: number | null;
  /** Switched on and being fetched for the first time. */
  downloading: boolean;
  /**
   * `waiting`: switched on, held back by Wi-Fi only, VPN only or "Update lists automatically"; fetched later.
   * `load`: downloaded, but the engine refused to compile with it (never a timeout or a file error, which are tried
   * again later), so the switch went back. Kept across restarts until the list is switched on again or goes live.
   */
  failed: 'download' | 'refused' | 'update' | 'waiting' | 'load' | null;
};

/**
 * `upToDate`: every list answered 304. `waiting`: so they did, but `lists` are on and not in use yet. `stopped`: a
 * switch gave the run up.
 */
export type FilterUpdateResult = { kind: 'upToDate' | 'updated' | 'failed' | 'refused' | 'waiting' | 'stopped'; lists: string[]; hosts: string[] };

export type FilterStatus = {
  state: 'starting' | 'ready' | 'applying' | 'updating';
  lists: FilterListState[];
  /** A rebuild failed or ran out of time: these switches went back. `revertCount` tells one revert from the next. */
  reverted: string[] | null;
  revertCount: number;
  lastUpdate: FilterUpdateResult | null;
  /** No engine was started: this phone (no working WebView, or 2 GB) loads it when the browser first opens. */
  loadsWithBrowser?: boolean;
};

export type FilterConfig = {
  enabled: string[];
  custom: { id: string; url: string }[];
  /** The address and format of each switched-on list from uBlock Origin's catalog (`ubo:` ids). */
  catalog: { id: string; url: string; format: 'standard' | 'hosts' }[];
  /** Catalog lists Maglev switched on itself this session: a failed first download is retried, not switched back off. */
  quiet: string[];
};

const unavailable = (): { ok: false; code: FilterErrorCode; message: string } => ({
  ok: false,
  code: 'ENGINE_UNAVAILABLE',
  message: NOT_AVAILABLE,
});

async function call<T>(name: string, ...args: unknown[]): Promise<FilterResult<T>> {
  try {
    if (typeof Native?.[name] !== 'function') return unavailable();
    return (await Native[name](...args)) as FilterResult<T>;
  } catch (e: any) {
    return { ok: false, code: 'INTERNAL', message: String(e?.message ?? e) };
  }
}

/** The lists switched on and the addresses added before 1.4. Native applies them 500 ms after the last call. */
export const filtersConfigure = (config: FilterConfig) => call<FilterStatus>('filtersConfigure', config);
export const filtersStatus = () => call<FilterStatus>('filtersStatus');
/**
 * Update now: every list that is on, the checks, one compile and the canaries. Resolves when it ends. `background` is
 * true only for the automatic daily check, so a low-memory phone doesn't load the engine for a run nobody asked for.
 */
export const filtersUpdateNow = (background = false) => call<{ result: FilterUpdateResult }>('filtersUpdateNow', background);

/** Every change of the filter engine's status. Returns the unsubscribe; a no-op without the native module. */
export function addFilterStatusListener(listener: (s: FilterStatus) => void): () => void {
  try {
    if (typeof Native?.addListener !== 'function') return () => {};
    const sub = Native.addListener('onFilterStatus', (p: FilterStatus) => listener(p));
    return () => sub?.remove?.();
  } catch {
    return () => {};
  }
}

/**
 * Clears the browser's cookies and web storage (`cookies`) and cache and form data (`cache`). History is cleared by
 * `clearHistoryRange('all')` in utils/history. Works without the browser screen open.
 */
export const clearBrowserData = (options: BrowserClearOptions = { cookies: true, cache: true }) => call<object>('clearBrowserData', options);

/**
 * Says which hosts may keep a site icon (bookmarked ones, and those on the start page; `null` means the start page
 * list is unchanged) and resolves the icon files there are, keyed by host. `{}` without the native module.
 */
export async function syncSiteIcons(bookmarkHosts: string[], frequentHosts: string[] | null): Promise<Record<string, string>> {
  try {
    if (typeof Native?.syncSiteIcons !== 'function') return {};
    return (await Native.syncSiteIcons(bookmarkHosts, frequentHosts)) ?? {};
  } catch {
    return {};
  }
}

/** While icons are off, forget obsolete saved hosts without loading or saving any images. */
export async function pruneSiteIcons(bookmarkHosts: string[], frequentHosts: string[] | null): Promise<void> {
  try {
    await Native?.pruneSiteIcons?.(bookmarkHosts, frequentHosts);
  } catch {
    // Cleanup is best effort, as when clearing saved icons.
  }
}

/** Reads only the requested icons without changing which hosts can keep a file. */
export async function getPageIcons(hosts: string[]): Promise<Record<string, string>> {
  try {
    return (await Native?.getPageIcons?.(hosts)) ?? {};
  } catch {
    return {};
  }
}

/** Refresh visible icons on arrival, or forget them when browsing data is cleared. */
export function addSiteIconsListener(listener: (cleared: boolean) => void): () => void {
  try {
    const sub = Native?.addListener?.('onSiteIconsChanged', (p: { cleared: boolean }) => listener(p.cleared));
    return () => sub?.remove?.();
  } catch {
    return () => {};
  }
}

/** Deletes every saved site icon. Never rejects. */
export async function clearSiteIcons(): Promise<void> {
  try {
    if (typeof Native?.clearSiteIcons === 'function') await Native.clearSiteIcons();
  } catch {
    // Nothing saved to delete.
  }
}

/**
 * Keeps the saved page states of these tabs only (every tab that still exists) and forgets the rest, so a
 * closed tab's state goes. Resolves quietly where there is no native module.
 */
export async function retainTabStates(ids: string[]): Promise<void> {
  try {
    if (typeof Native?.retainTabStates === 'function') await Native.retainTabStates(ids);
  } catch {
    // Nothing saved to drop.
  }
}

/** Forgets every saved page state (for example after the history is cleared). */
export async function clearTabStates(): Promise<void> {
  try {
    if (typeof Native?.clearTabStates === 'function') await Native.clearTabStates();
  } catch {
    // Nothing saved to drop.
  }
}

/** Tells native whether to empty the history when Maglev closes. Resolves quietly where there is no native module. */
export async function setHistoryWipeOnClose(enabled: boolean): Promise<void> {
  try {
    if (typeof Native?.setHistoryWipeOnClose === 'function') await Native.setHistoryWipeOnClose(enabled);
  } catch {
    // The JS cold-start wipe still runs.
  }
}

/**
 * How many times native emptied the history because Maglev closed. JS compares it with the last
 * count it saw to know the in-memory tabs are stale. 0 where there is no native module (the mock).
 */
export async function getHistoryWipeCount(): Promise<number> {
  try {
    if (typeof Native?.getHistoryWipeCount === 'function') {
      const n = Number(await Native.getHistoryWipeCount());
      return Number.isFinite(n) ? n : 0;
    }
  } catch {
    // Treated as no wipe.
  }
  return 0;
}
