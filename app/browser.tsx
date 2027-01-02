import { ProxyGate } from '../components/browser/ProxyGate';
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Platform, AppState, BackHandler, Keyboard, Share, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Pressable as GesturePressable } from 'react-native-gesture-handler';
import { withDebugPress } from '../components/ui/DebugPressable';
import { useFocusRing } from '../components/ui/useFocusRing';
import { useMotion } from '../components/ui/useMotion';
import { PRESS_SINK } from '../components/motion';
import { notePressed, returnFocusTo } from '../utils/lastPressed';
import * as Clipboard from 'expo-clipboard';
import {
  clearCookies,
  clearPrivateCookies,
  cookiesLeft,
  getCookies,
  getDownloadCookies,
  nameFromUrl,
  sanitizeFileName,
  retainTabStates,
  type BrowserDownloadRequestEvent,
  type BrowserLongPressEvent,
  type BrowserNoteEvent,
  type BrowserPageEvent,
  type BrowserRefusalReason,
  type FoundItem,
  type StreamKind,
  maglevEngine,
  type MaglevBrowserRef,
  useWebViewAvailable,
  type DownloadOptions,
} from 'maglev-engine';
import { useTheme } from '../context/ThemeContext';
import { useEngineActions } from '../context/EngineContext';
import { ThemeColors, radius, spacing, touch, type } from '../constants/theme';
import { haptic } from '../constants/haptics';
import { decisionCopy } from '../constants/decisionCopy.ts';
import { bookmarkCopy } from '../constants/bookmarkCopy';
import { addressCopy, banners, browserTabs, empty, findCopy, foundTray, historyCopy, notices, pageMenuCopy, RELINK, siteSheetCopy, torrentLinkCopy } from '../constants/copy';
import { PixelIcon } from '../components/PixelIcon';
import { Banner, Button, ButtonPair, Dialog, EmptyBlock, IconActionRow, IconButton, ListRow, PressableScale, ProgressBar, Sheet, TextField, type TextFieldRef, Toggle } from '../components/ui';
import { FoundWatcher } from '../components/browser/FoundWatcher';
import { forgetStartedPages, visitOf } from '../components/browser/foundButtonMarks';
import { FoundTray, type FoundUndo } from '../components/browser/FoundTray';
import { FilesButton, announceFound, useFoundButtonHeight } from '../components/browser/FilesButton';
import { PageSlot, TabWebView, type PageSlotName, type TabHandlers } from '../components/browser/TabWebView';
import { TabPlaceholder } from '../components/browser/TabPlaceholder';
import { NoWebView } from '../components/browser/NoWebView';
import { modeChange, PrivateModeDialog, useModePhase } from '../components/browser/PrivateModeDialog';
import { TabSwitcher } from '../components/browser/TabSwitcher';
import { GroupStrip } from '../components/browser/GroupStrip';
import { useGroupActions } from '../components/browser/useGroupActions';
import { AddressSwipe } from '../components/browser/AddressSwipe';
import { IdleAddress } from '../components/browser/IdleAddress';
import { FindBar, type FindResult } from '../components/browser/FindBar';
import { SiteSettingsSheet } from '../components/browser/SiteSettingsSheet';
import { BlockedPage } from '../components/browser/BlockedPage';
import { LoadErrorPage } from '../components/browser/LoadErrorPage';
import { LinkMenu } from '../components/browser/LinkMenu';
import { PopupCard } from '../components/browser/PopupCard';
import { isMainSignInTab, isOpenedUp, sessionDownloadOf, signInForTab, useTabs } from '../components/browser/useTabs';
import { useSessionHandOff } from '../components/browser/useSessionHandOff';
import { opensUp } from '../utils/browser/sessionHandOff';
import { SessionStrip, SessionTray } from '../components/browser/SessionBar';
import { SignInBar } from '../components/browser/SignInBar';
import { PasswordDock } from '../components/passwords/PasswordDock';
import { afterSheetCloses } from '../components/browser/FloatingSheet';
import { HistorySuggestions } from '../components/browser/HistorySuggestions';
import { StartPage } from '../components/browser/StartPage';
import { MediaMenu } from '../components/browser/MediaMenu';
import { addWithNotice } from '../components/browser/bookmarkActions';
import { BookmarkSheet } from '../components/browser/BookmarkSheet';
import { findBookmark, useBookmarks } from '../utils/browser/bookmarks';
import { savePageNotice, savePageRow } from '../utils/browser/savePage';
import { usePageIcons, useSiteIconSync } from '../utils/browser/siteIcons';
import { randomUUID } from 'expo-crypto';
import { earlyCandidate, scheduleEarlyRead, videoPick } from '../utils/browser/earlyRead';
import { StreamSheet } from '../components/browser/StreamSheet';
import { isSameUrl, playlistKind } from '../components/browser/defaultName';
import { isTorrentDownload } from '../components/browser/torrentLink';
import { fetchTorrentToCache, removeCachedTorrent } from '../components/browser/torrentFile';
import { FoundDownloadSheet, downloadHeaders, type DownloadTarget } from '../components/browser/FoundDownload';
import { RelinkDownloadsWatcher, useRelinkHandOff } from '../components/browser/useRelinkHandOff';
import { BatchSheet } from '../components/browser/BatchSheet';
import { ALLOW_DEVICE_LABEL, ALLOW_DEVICE_QUESTION, allowDeviceText, probeErrorView } from '../utils/downloadCopy';
import { namesToSend, needsBatchSheet, noteRefused, runAllowingDevice, savedBatchName } from '../components/browser/foundBatch';
import { startBatchFile, type BatchPlan } from '../components/browser/startBatch';
import { useTrayNotes, type TrayNote } from '../components/browser/useTrayNotes';
import { useSaveTo } from '../components/add/useSaveTo';
import { batchJournal } from '../utils/browser/batchStore';
import { saveOptions } from '../utils/saveChoice';
import { noteBlockedTotal } from '../utils/stats/blocker';
import { browserTag, statsOption } from '../utils/stats/tag';
import { fillPageTitle, foundPlaylist, isInstaller, followStreamPage, isNewDocument, mergeFound, navigationAddress, pruneToPage, selectStream, withPlayerTitle, type SelectedStream } from '../components/browser/foundFilter';
import { clearFoundSizes, forgetUnknownSizes, useListedCount } from '../components/browser/useFoundSize';
import { undoWindowMs } from '../utils/undoWindow';
import { afterBatch, newFilesView } from '../components/browser/foundList';
import { dismissAllVisible, dismissIds, restoreIds, visibleFound } from '../components/browser/foundDismiss';
import { withAsked } from '../components/browser/foundStreams';
import { playingIds } from '../components/browser/nowPlaying';
import { getBrowserPrefs, updateBrowserPrefs, useBrowserPrefs } from '../utils/prefs/browser';
import { tabStore } from '../utils/browser/tabStore';
import { beforeSiteChoice, endPrivateSiteChoices, keepHosts } from '../utils/browser/privateSession';
import { clearNormalSite, clearPrivateSite } from '../utils/browser/privateHosts';
import { buildMediaMenu, hasMenu, parseMediaHit, type MediaHit } from '../utils/browser/mediaHit';
import { flushTabs, recordVisit } from '../utils/history';
import { isEmbeddedVideoPage, isPlayerPage, isPostLink, isReadableSiteUrl, isVideoPageUrl, videoSiteName } from '../utils/videoSites';
import { activeGroup, activeTab, backTarget, getGroup, getTab, isBlank, liveTabs, startPageOnly, swipeStrip, switcherEntries, type Tab } from '../utils/browser/tabs';
import * as popupsApi from '../utils/browser/popups';
import { cookieSiteCovers, redirectSiteKey, setRedirectBlock, siteBlocking } from '../utils/browser/siteRules';
import { clearSignedInBack, noteSignedInBack } from '../utils/signIn';
import { appendBlockedRedirect, type BlockedRedirect } from '../utils/browser/blockedRedirects';
import { redirectPair } from '../utils/browser/redirects';
import { referrerFor } from '../utils/browser/referrer';
import {
  getPopups,
  getTabData,
  getViewOwner,
  initialUrls,
  initialReferrers,
  notifyTabData,
  releaseViewOwner,
  setPopupsState,
  setViewOwner,
  subscribeTabData,
  tabData,
  tabDataVersion,
  previewDocument,
  updateFilesView,
  type TabData,
} from '../utils/browser/tabData';
import { DOWNLOAD_HELD_ACTION, DOWNLOAD_HELD_LISTED, DOWNLOAD_HELD_NOTICE, FOUND_HINT_MS, foundHintDue, foundHintText, foundNote, opensSaveSheet } from '../utils/browser/hardening';
import { hostAllowed, type PopupRequest, type PopupsState } from '../utils/browser/popups';
import { crossSiteHosts, forgetPrivateTabs, toggleCookieSite, toggleInPrivateTab } from '../utils/browser/crossSiteCookies';
import { hostOf, isAllowedHost, noticeAllowed, siteKey, toBrowserUrl, toggleAllowedHost } from '../utils/browserUrl';
import { useLinkParams } from '../utils/useLinkParams';
import { recordPopupBlockStored } from '../utils/browser/popupLog';
import { browserSettingsCopy } from '../constants/browserSettingsCopy';
import { passwordCopy } from '../constants/passwordCopy';
import { browserCopy as bc } from '../constants/browserCopy';
import { commonCopy } from '../constants/commonCopy.ts';
/**
 * A gesture-handler press that a screen reader can make too: its double tap sends no touch, and inside the bar's own
 * gestures the press then never fires. The activate action runs the same onPress.
 */
function BarPressable({
  buttonRef,
  onPress,
  disabled,
  style,
  onFocus,
  onBlur,
  ...rest
}: Omit<React.ComponentProps<typeof GesturePressable>, 'onPress' | 'style'> & { buttonRef?: React.RefObject<React.ComponentRef<typeof View> | null>; onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const reduce = useMotion().disabled;
  const defaultRef = useRef<React.ComponentRef<typeof View>>(null);
  const ownRef = buttonRef ?? defaultRef;
  // Inside the button: the address field is as tall as its buttons and would cut the top and bottom of an outer ring off.
  const ring = useFocusRing({ disabled, onFocus: onFocus ?? undefined, onBlur: onBlur ?? undefined, offset: -2 });
  // The sheet this press opens hands screen reader focus back here when it closes.
  const press = () => {
    notePressed(ownRef);
    onPress();
  };
  return (
    <GesturePressable
      {...rest}
      ref={ownRef}
      disabled={disabled}
      onFocus={ring.onFocus}
      onBlur={ring.onBlur}
      style={({ pressed }) => [style, ring.focusStyle, pressed && !reduce && { transform: [{ translateY: PRESS_SINK }] }]}
      onPress={press}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'activate' && !disabled) press();
      }}
    />
  );
}

/** Hides a layer from screen readers while something drawn over it covers it. Spread on a view that is not collapsable. */
const hiddenWhen = (covered: boolean) => (covered ? ({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const) : null);

/** The top bar's bare pressables report to the debug actions in pull request builds; elsewhere this is the plain BarPressable. */
const Pressable = withDebugPress(BarPressable);


/** The site's pop-up choice in the ⋮ menu: Ask (neither list), Allow (allow list), Block (block list). */
type PopupSiteMode = 'ask' | 'allow' | 'block';

/** A quiet notice for these, at most one every 5 seconds. A missing site is explained by the load-error page. */
const QUIET_NOTICE: Partial<Record<BrowserRefusalReason, string>> = {
  popup: notices.browser.popup,
  scheme: notices.browser.scheme,
  permission: notices.browser.permission,
};

/** A blob address says nothing about whether a playlist will appear in Found. */
const PAGE_NOTE: Record<Exclude<BrowserNoteEvent['note'], 'interruptedDownload'>, string | null> = {
  drm: notices.browser.drm,
  blob: null,
  fileBusy: notices.browser.fileBusy,
  fileFailed: notices.browser.fileFailed,
  fileTooBig: notices.browser.fileTooBig,
  fileNoSpace: notices.browser.fileNoSpace,
  archiveStopped: notices.browser.retryExpired,
};

/** How long the Undo row stays after Remove, Clear or closing tabs. */
const UNDO_MS = 5000;

/**
 * The group a new tab opened from tab `openerId` joins: the opener's group while "Open links in this group" is on,
 * else none. A sign-in tab is never in a group, so its windows never join one.
 */
function linkGroup(openerId: string): string | null {
  if (!getBrowserPrefs().openLinksInGroup) return null;
  const s = tabStore.getState();
  return (s && getTab(s, openerId)?.group) || null;
}

/** Browser screens currently mounted (the Browse tab and the /browser route can both be). */
let mountedScreens = 0;

/** A bare lower-case site name such as `vimeo.com`, or null. The route can carry anything, so nothing else gets a sign-in tab. */
/** The Add screen tags a video as private (no site stored) when this goes along. `marked`: it was found in a private tab. */
function privateParam(marked?: boolean): { private?: string } {
  return marked === true || getBrowserPrefs().privateBrowsing ? { private: '1' } : {};
}

/** Whether what tab `id` asks for comes from private browsing: the view says so, or the setting is on. Your normal session then never goes along. */
function tabIsPrivate(id: string, marked = getTabData(id).page?.private): boolean {
  return marked === true || (getBrowserPrefs().privateBrowsing && !signInForTab(id));
}

function normalSite(raw: string): string | null {
  const site = raw.trim().toLowerCase();
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site) ? site : null;
}

/**
 * The browser route. A phone with no working WebView gets a plain screen instead: the native view can't be made there,
 * and mounting it would close Maglev.
 */
export default function BrowserRoute({ inTab = false }: { inTab?: boolean }) {
  const hasWebView = useWebViewAvailable();
  if (!hasWebView) return <NoWebView inTab={inTab} />;
  return <ProxyGate inTab={inTab}><BrowserScreen inTab={inTab} /></ProxyGate>;
}

const NO_DEVICES: readonly string[] = [];

/** inTab: shown inside the tab bar, which already pads for the system navigation area, so the bottom inset is skipped. */
function BrowserScreen({ inTab = false }: { inTab?: boolean }) {
  const { colors, dark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const params = useLinkParams<{ url?: string; open?: string; newTab?: string; source?: string; signInFor?: string; signInRead?: string; relink?: string; relinkResume?: string; session?: string; why?: string }>();
  const { showNotice, probeUrl, startDownload, resumeDownload, refreshDownloadUrl } = useEngineActions();
  const foundButtonHeight = useFoundButtonHeight();
  const [prefs] = useBrowserPrefs();
  const modePhase = useModePhase();
  const tabs = useTabs();
  const tabsState = tabs.state;
  const ready = tabsState != null;
  const acceptHandoff = modePhase === 'open';

  // The Browse tab and the /browser stack route can both exist and share one tab set. Only the focused
  // instance mounts native views (it takes the owner token on focus), and a blurred or backgrounded browser pauses them.
  const instanceId = useId();
  const focused = useIsFocused();
  const [appForeground, setAppForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => setAppForeground(st === 'active'));
    return () => sub.remove();
  }, []);
  const isOwner = useSyncExternalStore(subscribeTabData, () => getViewOwner() === instanceId, () => false);
  useEffect(() => () => releaseViewOwner(instanceId), [instanceId]);
  // Shared per-tab data and pop-up prompts changed (any instance): render again.
  useSyncExternalStore(subscribeTabData, tabDataVersion, tabDataVersion);

  const inputRef = useRef<TextFieldRef>(null);
  // One view ref per live tab.
  const viewRefs = useRef(new Map<string, React.RefObject<MaglevBrowserRef | null>>());
  const registerView = useCallback((id: string, r: React.RefObject<MaglevBrowserRef | null> | null) => {
    if (r) viewRefs.current.set(id, r);
    else viewRefs.current.delete(id);
  }, []);
  // Per-tab state is shared by every instance (utils/browser/tabData.ts); `patch` changes it and asks every screen to render.
  const getData = getTabData;
  const patch = useCallback((id: string, fn: (d: TabData) => void) => {
    fn(getTabData(id));
    notifyTabData();
  }, []);

  useEffect(() => {
    let changed = false;
    for (const data of tabData.values()) {
      if (!data.blockedRedirects?.length) continue;
      const remaining = data.blockedRedirects.filter((attempt) =>
        prefs.redirectBlockHosts.includes(redirectSiteKey(attempt.sourceUrl)));
      if (remaining.length === data.blockedRedirects.length) continue;
      data.blockedRedirects = remaining;
      changed = true;
    }
    if (changed) notifyTabData();
  }, [prefs.redirectBlockHosts]);

  const tab = tabsState ? activeTab(tabsState) : null;
  const activeId = tab?.id ?? '';
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  // One offset moves the header bar and the pages together. `pageWidth` is the width
  // the pages actually occupy (the body), measured on layout.
  const swipeX = useSharedValue(0);
  const pageWidth = useSharedValue(0);
  // The offset goes back to 0 in the same commit that makes the new tab active (the pages change slot in
  // their own layout effects in this commit too), so the new page is already in place and nothing flashes.
  useLayoutEffect(() => {
    swipeX.value = 0;
  }, [activeId, swipeX]);
  // Inside a group, swipes move among its tabs only; outside, among the tabs in no group (specs/tab-groups).
  const strip = useMemo(() => (tabsState ? swipeStrip(tabsState) : []), [tabsState]);
  // The bottom strip is worked out from the tab on screen on every render, never set by one handler and cleared by
  // another, so it can't outlive the group (StripMatchesTab).
  const group = tabsState ? activeGroup(tabsState) : null;
  const stripIndex = strip.findIndex((t) => t.id === activeId);
  const prevTab = stripIndex > 0 ? strip[stripIndex - 1] : null;
  const nextTab = stripIndex >= 0 && stripIndex + 1 < strip.length ? strip[stripIndex + 1] : null;
  // Pages show only while this screen is focused and the app is in front, as before; the neighbours sit beside the active
  // page and appear only mid-swipe.
  const showPages = focused && appForeground;
  const slotOf = (id: string): PageSlotName =>
    !showPages ? 'hidden' : id === activeId ? 'active' : id === prevTab?.id ? 'prev' : id === nextTab?.id ? 'next' : 'hidden';
  const data = getData(activeId);
  const page = data.page;
  const hasPage = !!tab && !isBlank(tab);
  const view = useCallback((id?: string) => viewRefs.current.get(id ?? activeIdRef.current)?.current ?? null, []);
  // Consent is local to this browser screen. Basic file discovery never depends on it.
  const [earlySites, setEarlySites] = useState<ReadonlySet<string>>(() => new Set());
  const activeSignInSite = signInForTab(activeId);
  const earlyVisit = useMemo(() => ({
    documentId: page?.documentId,
    url: page?.url ?? '',
    visible: showPages && isOwner && hasPage && page?.committed === true && !page.loadFailed &&
      !data.blockedPage && !data.crashed && !data.loadError && !data.refused,
    privateTab: tab?.private !== false,
    privateMode: prefs.privateBrowsing,
    signingIn: !!activeSignInSite,
  }), [showPages, isOwner, hasPage, page?.documentId, page?.url, page?.committed, page?.loadFailed,
    data.blockedPage, data.crashed, data.loadError, data.refused, tab?.private, prefs.privateBrowsing, activeSignInSite]);
  const earlyProvider = earlyCandidate(earlyVisit);
  const earlyAllowed = !!earlyProvider && earlySites.has(earlyProvider);
  useEffect(() => scheduleEarlyRead(
    { ...earlyVisit, allowed: earlyAllowed && earlyVisit.documentId ? earlyProvider : null },
    () => {
      if (getViewOwner() !== instanceId || activeIdRef.current !== activeId ||
          AppState.currentState !== 'active' || getBrowserPrefs().privateBrowsing || signInForTab(activeId)) return false;
      // A same-address reload can reach the tab store before the effect cleans up.
      const current = getTabData(activeId).page;
      return current?.committed === true && !current.loadFailed &&
        current.documentId === earlyVisit.documentId && current.url === earlyVisit.url;
    },
    (url, id, fresh, mode) => maglevEngine.videoSitesResolve(url, id, fresh, mode),
    id => maglevEngine.videoSitesCancel(id),
  ), [activeId, instanceId, earlyAllowed, earlyProvider, earlyVisit]);
  // "Blocking on this site" and "Allow cookies from other sites" take effect with one reload when Site settings closes,
  // so several switches can be changed in one visit to the sheet. By then the new list has reached the view, so the
  // reload runs with the new switch. It also ends a "Reload without blocking" visit: the switch now says what you want.
  const reloadAfterSiteSwitch = useRef<{ id: string; host: string; exempt: boolean; wasAllowed: boolean; cookies: boolean } | null>(null);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>(undefined);
  // What the clipboard held when the bar opened. Read once per open, only on that tap, and never stored or logged.
  const [copied, setCopied] = useState('');
  const clipSeq = useRef(0);
  const fullUrlRef = useRef('');
  fullUrlRef.current = page?.url || tab?.url || '';
  // The address TextInput is mounted only while editing, so Android can never hand it focus on its own.
  const startEditing = useCallback((url?: string) => {
    const full = url ?? fullUrlRef.current;
    setDraft(full);
    setSelection({ start: 0, end: full.length });
    setEditing(true);
    setTimeout(() => setSelection(undefined), 100);
    // Only an empty field or the page's own address offers the copied text; a caller that seeds other text does not.
    setCopied('');
    const mine = ++clipSeq.current;
    if (full.trim() !== '' && full !== fullUrlRef.current) return;
    void (async () => {
      try {
        if (!(await Clipboard.hasStringAsync())) return;
        const clip = (await Clipboard.getStringAsync()).trim();
        if (mine === clipSeq.current && clip && clip.length <= 2000 && clip !== fullUrlRef.current.trim()) setCopied(clip);
      } catch {
        // No clipboard access: show nothing.
      }
    })();
  }, []);
  // Editing ends only on Back, the Back arrow, submit, picking a row or a tab switch. Blur alone does not end it.
  const leaveEditing = useCallback(() => {
    setEditing(false);
    Keyboard.dismiss();
  }, []);
  // Puts an address in the field without opening it (the fill arrow, Edit): caret at the end, keyboard up.
  const fillAddress = useCallback((url: string) => {
    setDraft(url);
    setSelection({ start: url.length, end: url.length });
    inputRef.current?.focus();
    setTimeout(() => setSelection(undefined), 100);
  }, []);
  // A tab switch ends editing cleanly; a new tab (newTab) opens already editing and keeps it.
  const editTabRef = useRef(activeId);
  const keepEditingOnSwitch = useRef(false);
  useEffect(() => {
    if (editTabRef.current === activeId) return;
    editTabRef.current = activeId;
    if (keepEditingOnSwitch.current) keepEditingOnSwitch.current = false;
    else setEditing(false);
  }, [activeId]);
  // Tabs whose current load came from a deep link or the card (not typed). Read when the tab's view mounts (TabWebView urlSource).
  const linkTabs = useRef(new Set<string>());
  const [desktop, setDesktop] = useState(prefs.desktopMode);
  useEffect(() => {
    setDesktop(prefs.desktopMode);
  }, [prefs.desktopMode]);
  const blocked = data.blocked;
  const foundAll = data.found;
  const dismissed = data.dismissed;
  const [undo, renderUndo] = useState<{ message: string; ids: string[]; tab: string } | null>(null);
  // A queued press can arrive after a replacement, before React commits its button.
  const liveUndo = useRef<typeof undo>(null);
  const setUndo = useCallback((update: React.SetStateAction<typeof undo>) => {
    const next = typeof update === 'function' ? update(liveUndo.current) : update;
    liveUndo.current = next;
    renderUndo(next);
  }, []);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Android can ask for longer (accessibility timeout). The answer is async, so it is read ahead, each time the app comes back.
  const undoTimeout = useRef<number | null>(null);
  useEffect(() => {
    if (Platform.OS !== 'android' || !appForeground) return;
    AccessibilityInfo.getRecommendedTimeoutMillis(UNDO_MS)
      .then((ms) => void (undoTimeout.current = ms))
      .catch(() => {});
  }, [appForeground]);
  // On one video's page of a video site (a Reel, an X post, a YouTube watch page) the site often plays the video as a
  // stream the page scan can't see, so the list would hold only images. The page itself is the video: offer it first.
  // Picking it opens the add sheet with the page link (pickFile), which reads the qualities through Video sites.
  const scanUrl = page?.url ?? '';
  const scanTitle = page?.title ?? '';
  const allImages = data.allImages === true;
  const found = useMemo(() => {
    // A video site's own embedded player is found as its /embed/ address, named by the bare video id. On that site's video
    // page it is the page's video, so it takes the page's address and title, like the row built below.
    // Mapped before the list is built, so two players of one video become one row and a removed one stays removed.
    const onVideoPage = isVideoPageUrl(scanUrl);
    // What only "Show all images" lists stays out while it is off; the view keeps it, so turning it on again is instant.
    const mapped = foundAll.map((f) =>
      onVideoPage && f.kind === 'video' && !f.stream && !isVideoPageUrl(f.url) && videoSiteName(f.url) !== null && videoSiteName(f.url) === videoSiteName(scanUrl)
        ? { ...f, url: scanUrl, name: scanTitle || f.name, pageUrl: scanUrl, pageTitle: scanTitle || f.pageTitle }
        : f,
    );
    const list = visibleFound(mapped, dismissed).filter((f) => allImages || f.source !== 'page-more');
    if (!onVideoPage || list.some((f) => f.kind === 'video')) return list;
    const id = `page-video:${scanUrl}`;
    if (dismissed.has(id)) return list;
    const own: FoundItem = { id, url: scanUrl, kind: 'video', mime: null, ext: null, name: scanTitle || (isPostLink(scanUrl) ? bc.page.mediaInPost : bc.page.videoOnPage), size: null, width: null, height: null, source: 'page', stream: null, pageUrl: scanUrl, pageTitle: scanTitle };
    return [own, ...list];
  }, [foundAll, allImages, dismissed, scanUrl, scanTitle]);
  // The one count of found files: what the Found list shows by default (Hide small files applied with what the rows
  // looked up). The button, the found note and the list's title all give this number.
  const foundCount = useListedCount(found, prefs.hideSmallFiles);
  const [trayOpen, setTrayOpen] = useState(false);
  const { note: trayNote, say, end: endNote, dismiss: dismissNote, act: actNote, noteSeen } = useTrayNotes(trayOpen);
  // A report made for the page before this one marks nothing.
  const nowPlaying = trayOpen && data.playing?.documentId === page?.documentId ? data.playing : null;
  const playing = useMemo(() => playingIds(foundAll, found, nowPlaying), [foundAll, found, nowPlaying]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuSection, setMenuSection] = useState<'root' | 'tools' | 'site' | 'library'>('root');
  const bookmarks = useBookmarks();
  const [bookmarkEditOpen, setBookmarkEditOpen] = useState(false);
  /** The page just saved, while its folder is being chosen (the tab may have moved on). */
  const [folderFor, setFolderFor] = useState<{ url: string; title: string } | null>(null);
  // Saving or removing a bookmark says at once which icons to keep.
  useSiteIconSync(prefs.showSiteIcons);
  const switcherBack = useRef<(() => void) | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const stripHosts = useMemo(() => {
    if (!prefs.showSiteIcons || !group || group.private || prefs.privateBrowsing || !showPages || !isOwner || switcherOpen) return [];
    return strip.filter((t) => !t.private && !isBlank(t) && !signInForTab(t.id)).map((t) => hostOf(t.url));
  }, [prefs.showSiteIcons, group, prefs.privateBrowsing, showPages, isOwner, switcherOpen, strip]);
  const stripIcons = usePageIcons(stripHosts);
  /** The group page to open the switcher on (the strip's group button), or null for the Tabs list. */
  const [switcherGroup, setSwitcherGroup] = useState<string | null>(null);
  useEffect(() => {
    if (!switcherOpen) setSwitcherGroup(null);
  }, [switcherOpen]);
  // Find in page acts on one tab's view: findTab is the tab it was opened on.
  const [findOpen, setFindOpen] = useState(false);
  const [findResult, setFindResult] = useState<FindResult | null>(null);
  const findTab = useRef<string | null>(null);
  const [siteOpen, setSiteOpen] = useState(false);
  const [linkTarget, setLinkTarget] = useState<BrowserLongPressEvent | null>(null);
  const [mediaHit, setMediaHit] = useState<MediaHit | null>(null);
  const [clearSiteOpen, setClearSiteOpen] = useState(false);
  const [target, setTarget] = useState<DownloadTarget | null>(null);
  const [batchItems, setBatchItems] = useState<FoundItem[] | null>(null);
  // The names of a batch whose sheet opens again to choose another folder.
  const [retryNames, setRetryNames] = useState<Record<string, string>>();
  // And the devices on the network already allowed for it.
  const [retryAllowed, setRetryAllowed] = useState<readonly string[]>(NO_DEVICES);
  const screenUp = useRef(true);
  useEffect(() => {
    screenUp.current = true;
    return () => {
      screenUp.current = false;
    };
  }, []);
  const downloadHandoff = useRef(0);
  const screenFocused = useRef(focused);
  screenFocused.current = focused;
  const focusEpoch = useRef(0);
  const downloadVisit = useCallback(() => {
    const epoch = focusEpoch.current;
    const id = activeIdRef.current;
    const { documentId, url, session } = getTabData(id).page ?? {};
    const privateTab = tabIsPrivate(id);
    return () => {
      const state = tabs.ref.current;
      if (!screenUp.current || !screenFocused.current || focusEpoch.current !== epoch || getViewOwner() !== instanceId ||
        !state || activeTab(state)?.id !== id || activeIdRef.current !== id || tabIsPrivate(id) !== privateTab) return false;
      const next = getTabData(id).page;
      return next?.documentId === documentId && next?.url === url && next?.session === session;
    };
  }, [instanceId, tabs.ref]);
  const afterDownloadSheet = useCallback((go: (current: () => boolean) => void) => {
    const sameVisit = downloadVisit();
    const request = ++downloadHandoff.current;
    const current = () => downloadHandoff.current === request && sameVisit();
    afterSheetCloses(() => {
      if (current()) go(current);
    });
  }, [downloadVisit]);
  const targetVisit = useRef<(() => boolean) | null>(null);
  const batchVisit = useRef<(() => boolean) | null>(null);
  const closeDownloadSheet = (close: () => void) => {
    // The Modal can still receive Back during its closing animation.
    downloadHandoff.current++;
    close();
  };
  const [streamItem, setStreamItem] = useState<SelectedStream | null>(null);
  const blockedPage = data.blockedPage;
  const loadError = blockedPage ? null : data.loadError;
  const pageCovered = !!data.crashed || (hasPage && (!!blockedPage || !!loadError));
  // A one-line "Maglev found N files" note, once per page, until the tray opens or a few seconds pass. With the
  // Found button on screen, which shows the count, screen readers hear the sentence and nothing is drawn.
  const note = pageCovered ? null : foundNote({ ...prefs, showFilesButton: prefs.showFilesButton || prefs.toolbarShortcut === 'found' });
  const [hintTab, setHintTab] = useState<string | null>(null);
  const hintShown = note === 'shown' && hintTab === activeId && data.hint === 'shown' && foundCount > 0 && !trayOpen;
  const pageLoading = page?.loading === true;
  useEffect(() => {
    if (!note || !hasPage || !foundHintDue(foundCount, data.hint, trayOpen, pageLoading)) return;
    if (note === 'spoken') {
      if (!showPages) return;
      announceFound(foundCount);
      patch(activeId, (d) => void (d.hint = 'done'));
      return;
    }
    patch(activeId, (d) => void (d.hint = 'shown'));
    setHintTab(activeId);
  }, [note, showPages, hasPage, foundCount, data.hint, trayOpen, pageLoading, activeId, patch]);
  useEffect(() => {
    if (trayOpen && data.hint !== 'done') patch(activeId, (d) => void (d.hint = 'done'));
  }, [trayOpen, data.hint, activeId, patch]);
  useEffect(() => {
    if (!hintShown) return;
    const t = setTimeout(() => patch(activeId, (d) => void (d.hint = 'done')), FOUND_HINT_MS);
    return () => clearTimeout(t);
  }, [hintShown, activeId, patch]);
  const popups = getPopups();
  const setPopups = useCallback((fn: (p: PopupsState) => PopupsState) => setPopupsState(fn(getPopups())), []);
  const lastNoticeAt = useRef(0);
  // A refused page and a crash page are never recorded. Both clear when the next page starts loading (kept per tab in `crashed` and `refused`).

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  // Sign-in tabs: the tabs whose first finished page still needs a cookie note, and the note's token per site.
  const pendingBegin = useRef(new Set<string>());
  const signInTokens = useRef(new Map<string, string>());
  // The link of the Download options screen that opened each sign-in tab (only that screen reads again on return).
  const signInReads = useRef(new Map<string, string>());
  const [signInBusy, setSignInBusy] = useState(false);

  // The cookie note for a sign-in tab: Kotlin keeps which cookies the site has now, so the tap can tell a sign-in from a visit.
  const beginSignInNote = useCallback((id: string) => {
    const site = signInForTab(id);
    if (!site || !isMainSignInTab(id)) return;
    maglevEngine
      .signInBeginTab(site)
      .then((r) => {
        if (r.ok) signInTokens.current.set(site, r.tabToken);
        else signInTokens.current.delete(site);
      })
      .catch(() => signInTokens.current.delete(site));
  }, []);

  // "Signed in? Back to the video": Kotlin records the sign-in only when a new cookie appeared. The tabs close and the
  // screen that opened this one reads again either way, so a failed call here just leaves it on the sign-in block.
  const finishSignIn = useCallback(
    async (site: string) => {
      if (signInBusy) return;
      setSignInBusy(true);
      const token = signInTokens.current.get(site) ?? null;
      signInTokens.current.delete(site);
      const readLink = signInReads.current.get(site) ?? null;
      signInReads.current.delete(site);
      // Words from an earlier tab for this site no longer apply, whatever this tap records.
      clearSignedInBack(site);
      try {
        const r = await maglevEngine.signInRecordTab(site, token);
        if (r.ok && r.recorded && readLink) noteSignedInBack(site, readLink);
      } catch {
        // Nothing is recorded; the opener still reads again.
      }
      tabs.closeSignIn(site);
      setSignInBusy(false);
      leave();
    },
    [signInBusy, tabs, leave],
  );

  // Leaving the screen any other way (swipe back, a link) must not leave a sign-in tab behind in the shared tab set.
  // closeSignIn never changes, so this runs on unmount only.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => () => tabs.closeSignIn(null), []);

  // A tab that sleeps or closes loses its page state and any waiting pop-up (a waiting card counts as Blocked).
  useEffect(() => {
    if (!tabsState) return;
    const live = new Set(liveTabs(tabsState).map((t) => t.id));
    for (const id of [...tabData.keys()]) if (id && !live.has(id)) tabData.delete(id);
    for (const id of [...initialUrls.keys()]) if (!live.has(id)) initialUrls.delete(id);
    // A background tab that has not mounted yet still needs its Referer, so this one goes only when the tab is gone.
    const all = new Set(tabsState.tabs.map((t) => t.id));
    for (const id of [...initialReferrers.keys()]) if (!all.has(id)) initialReferrers.delete(id);
    forgetPrivateTabs((id) => all.has(id));
    const ids = new Set([...Object.keys(getPopups().prompts), ...Object.keys(getPopups().blocked)]);
    for (const id of ids) if (!live.has(id)) setPopups((p) => popupsApi.drop(p, id, 'closed').state);
  }, [tabsState, setPopups]);

  // A slept tab's saved page state (kept in native memory) lives as long as the tab; a closed tab's is dropped.
  const tabIdsKey = tabsState ? tabsState.tabs.map((t) => t.id).join(' ') : null;
  useEffect(() => {
    if (tabIdsKey === null) return;
    void retainTabStates(tabIdsKey === '' ? [] : tabIdsKey.split(' '));
  }, [tabIdsKey]);

  // Switching tabs dismisses the long-press menu and the found list's Undo (they belong to the tab you left).
  useEffect(() => {
    setMediaHit(null);
    setClearSiteOpen(false);
    setLinkTarget(null);
    setUndo(null);
  }, [activeId]);

  // Removes the highlights and brings the address bar back. VIEW_GONE (the view is already gone) is ignored.
  const closeFind = useCallback(() => {
    const id = findTab.current;
    findTab.current = null;
    setFindOpen(false);
    setFindResult(null);
    if (id) view(id)?.clearFind().catch(() => {});
  }, [view]);

  // Switching tabs closes find on the tab you left.
  useEffect(() => {
    if (findTab.current && findTab.current !== activeId) closeFind();
  }, [activeId, closeFind]);

  const openFind = useCallback(() => {
    setMenuOpen(false);
    afterSheetCloses(() => {
      findTab.current = activeIdRef.current;
      setFindResult(null);
      setFindOpen(true);
    });
  }, []);

  // Most of these pictures are under the size "Small files" hides, so turning it on shows those too.
  const showAllImages = useCallback((on: boolean) => {
    haptic('select');
    const id = activeIdRef.current;
    patch(id, (d) => void (d.allImages = on));
    updateFilesView(id, { showSmall: on });
  }, [patch]);

  const savePage = () => {
    haptic('select');
    setMenuOpen(false);
    afterSheetCloses(async () => {
      const message = savePageNotice((await view()?.savePage()) ?? 'failed');
      if (message) showNotice({ message }, 4000);
    });
  };

  // A tab opened from a page sends that page as its Referer on the first load. An opener's address is read when the tab
  // opens, because the opener moves on afterwards. A pop-up request already carries the address of the page that asked
  // ([sourceUrl]), which is the right one even when the opener has moved on since the card appeared.
  const rememberReferrer = useCallback(
    (id: string | null, opener: string | null | undefined, url: string | undefined, sourceUrl?: string) => {
      const cur = tabs.ref.current;
      const from = sourceUrl || (opener && cur ? getTab(cur, opener)?.url : undefined);
      const ref = id && opener ? referrerFor(from, url) : null;
      if (id && ref) initialReferrers.set(id, ref);
    },
    [tabs],
  );

  const openTabChecked = useCallback(
    (opts: { url?: string; opener?: string | null; background?: boolean; group?: string | null; sourceUrl?: string }) => {
      const r = tabs.open(opts);
      if (r.result === 'cap') say({ message: browserTabs.capNotice }, 4000);
      else rememberReferrer(r.id, opts.opener, opts.url, opts.sourceUrl);
      return r;
    },
    [tabs, say, rememberReferrer],
  );

  // Loads an address in the active tab. A blank tab has no view yet, so it gets the address and mounts one.
  // `fromLink` (a deep link or the card) only applies to a blank tab, which mounts its view with that source;
  // an address in a tab that already has a view is always typed (view.loadUrl).
  const open = useCallback(
    (url: string, fromLink = false) => {
      const id = activeIdRef.current;
      const cur = tabs.ref.current ? getTab(tabs.ref.current, id) : undefined;
      if (!cur) return;
      patch(id, (d) => {
        d.crashed = false;
        d.refused = null;
        d.blockedRedirects = undefined;
      });
      if (isBlank(cur)) {
        if (fromLink) linkTabs.current.add(id);
        else linkTabs.current.delete(id);
        tabs.update(id, { url });
      } else {
        linkTabs.current.delete(id);
        view(id)?.loadUrl(url);
      }
    },
    [tabs, patch, view],
  );

  const openTransfers = useCallback(() => router.push('/'), [router]);
  const openTransfer = useCallback(
    (id: string) => {
      setTrayOpen(false);
      // "go to the download" opens its page.
      router.push({ pathname: '/download/[id]', params: { id } });
    },
    [router],
  );

  // The download's page is under this screen when it opened it; the Browse tab has nothing under it.
  const backToDownload = useCallback(
    (id: string) => (inTab ? openTransfer(id) : router.dismissTo({ pathname: '/download/[id]', params: { id } })),
    [inTab, openTransfer, router],
  );

  const toAddTorrent = useCallback(
    (uri: string) => router.push({ pathname: '/add-torrent', params: { source: uri } }),
    [router],
  );

  // A .torrent link goes to Add torrent (same screen as a magnet) instead of being saved. The file is read into the app's
  // cache with the page's cookie and referer; if that gives no torrent, the normal save sheet opens as before.
  const pendingTorrent = useRef<AbortController | null>(null);
  const openTarget = useCallback(
    (raw: Omit<DownloadTarget, 'isPrivate'> & { isPrivate?: boolean }, current?: () => boolean) => {
      // A file can come from a tab that is not on screen any more: only one that doesn't say so is asked about the tab on screen.
      targetVisit.current = downloadVisit();
      const known = raw.isPrivate !== undefined;
      const t: DownloadTarget = {
        ...raw,
        isPrivate: known ? raw.isPrivate === true : tabIsPrivate(activeIdRef.current),
        session: known ? raw.session : getTabData(activeIdRef.current).page?.session,
      };
      // A newer link replaces an older torrent read still loading, whatever kind it is: otherwise the old read could finish
      // later and open Add torrent over (or in place of) this link's save sheet.
      pendingTorrent.current?.abort();
      pendingTorrent.current = null;
      if (!isTorrentDownload(t)) {
        setTarget(t);
        return;
      }
      const ctl = new AbortController();
      pendingTorrent.current = ctl;
      showNotice({ message: torrentLinkCopy.opening }, 2500);
      void fetchTorrentToCache(t, getCookies, ctl.signal, getDownloadCookies).then((path) => {
        if (pendingTorrent.current === ctl) pendingTorrent.current = null;
        // The user left the browser (or tapped another link) while this was loading: do not pull them back, and
        // do not leave the file behind.
        if (ctl.signal.aborted || current?.() === false) {
          removeCachedTorrent(path);
          return;
        }
        if (!path) {
          setTarget(t);
          return;
        }
        router.push({ pathname: '/add-torrent', params: { source: path } });
      });
    },
    [downloadVisit, router, showNotice],
  );

  const go = useCallback(
    (text: string) => {
      const t = toBrowserUrl(text, prefs.searchEngine, prefs.customEngines, prefs.httpsFirst);
      if (t.kind === 'empty') return;
      if (t.kind === 'magnet') return toAddTorrent(t.uri);
      open(t.url);
    },
    [prefs.searchEngine, prefs.customEngines, prefs.httpsFirst, open, toAddTorrent],
  );

  // "Open page" and "Sign in" on a download the site stopped: the download asks its own link again with the session its
  // page gives you here. Only a screen of Maglev's own opens one, never a link from outside. Before the effect below, so
  // an earlier one has closed its tab when the new page opens.
  const sessionId = params.session === '1' && params.source !== 'link' && !params.signInFor && typeof params.relink === 'string' && params.relink ? params.relink : null;
  // The sheets' own words for a check that never reached the site.
  const tapFailed = useCallback(
    (code: string | undefined, message: string | undefined) =>
      showNotice({ message: code === 'BLOCKED' ? notices.browser.listError.BLOCKED : probeErrorView(code, message, null, 'sheet').body }, 4000),
    [showNotice],
  );
  const session = useSessionHandOff({
    open: acceptHandoff ? params.open : undefined,
    download: sessionId,
    why: params.why,
    tabIds: tabsState ? tabsState.tabs.map((t) => t.id) : [],
    focused: focused && (acceptHandoff || modePhase === 'ask'),
    closePage: tabs.closeSession,
    refreshDownloadUrl,
    onTapFailed: tapFailed,
  });
  const endSession = session.end;
  const sessionPage = session.page && sessionDownloadOf(activeId) === session.page.id ? session.page : null;

  // `url` opens in a new active tab (the active one when it is blank). It comes from a deep link or the card
  // (`source=link`, never typed: the view applies the link-tap refusals) or from this app (Add download, bookmarks,
  // history, which keep the typed rules). Each deep link and each in-app open carries a fresh `open` nonce, so the
  // same address handed over twice loads twice.
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !acceptHandoff) return;
    if (typeof params.url !== 'string' || !params.url.trim()) return;
    const key = `${params.url}|${params.open ?? ''}|${params.signInRead ?? ''}`;
    if (key === handled.current) return;
    handled.current = key;
    const t = toBrowserUrl(params.url, prefs.searchEngine, prefs.customEngines, prefs.httpsFirst);
    if (t.kind === 'magnet') return toAddTorrent(t.uri);
    if (t.kind === 'empty') return;
    if (sessionId && t.kind === 'url') {
      const r = tabs.openSession(sessionId, hostOf(t.url), t.url, opensUp(params.why));
      if (r.result === 'cap') showNotice({ message: browserTabs.capNotice }, 4000);
      if (!r.id) endSession();
      else if (r.reused) view(r.id)?.loadUrl(t.url);
      return;
    }
    // The sign-in tab: its own tab for the site (never the blank one, never private), at the page the caller chose.
    const signInSite = typeof params.signInFor === 'string' ? normalSite(params.signInFor) : null;
    if (signInSite && t.kind === 'url') {
      const r = tabs.openSignIn(signInSite, t.url);
      if (r.result === 'cap') showNotice({ message: browserTabs.capNotice }, 4000);
      if (!r.id) return;
      // The note is taken after this page has loaded, so the cookies the page itself sets on a first visit don't count.
      signInTokens.current.delete(signInSite);
      if (typeof params.signInRead === 'string' && params.signInRead) signInReads.current.set(signInSite, params.signInRead);
      else signInReads.current.delete(signInSite);
      pendingBegin.current.add(r.id);
      if (r.reused) view(r.id)?.loadUrl(t.url);
      return;
    }
    const fromLink = params.source === 'link';
    const cur = tabs.ref.current ? activeTab(tabs.ref.current) : null;
    if (cur && isBlank(cur) && params.newTab !== '1') {
      open(t.url, fromLink);
    } else {
      const r = openTabChecked({ url: t.url });
      if (fromLink && r.id) linkTabs.current.add(r.id);
    }
  }, [ready, acceptHandoff, params.url, params.open, params.source, params.newTab, params.signInFor, params.signInRead, params.why, sessionId, endSession, prefs.searchEngine, prefs.customEngines, prefs.httpsFirst, open, openTabChecked, toAddTorrent, tabs.ref, showNotice, view]);

  // "Get a new link from the page": the download waiting for a link from this page, in memory only.
  const relink = useRelinkHandOff({
    open: acceptHandoff ? params.open : undefined,
    relinkId: params.relink,
    relinkResume: params.relinkResume,
    tabIds: tabsState ? tabsState.tabs.map((t) => t.id) : [],
    focused: focused && (acceptHandoff || modePhase === 'ask'),
    resumeDownload,
  });

  // ---- tabs ----
  const closeWithUndo = useCallback(
    (ids: string[] | 'all' | 'groups', onUndo?: () => void) => {
      const u = ids === 'all' ? tabs.closeAll() : ids === 'groups' ? tabs.closeAllGroups() : tabs.close(ids[0]);
      if (!u) return;
      showNotice(
        { message: ids === 'all' ? browserTabs.closedAll : ids === 'groups' ? browserTabs.closedGroups : browserTabs.closedTab, actionLabel: browserTabs.undo, onAction: () => { if (tabs.undo(u)) onUndo?.(); } },
        UNDO_MS,
      );
    },
    [tabs, showNotice],
  );

  const groupActions = useGroupActions(tabs, showNotice, UNDO_MS);
  /** A blank tab with the address field ready, in `groupId` when given ("+" on a group page or the strip). */
  const newTabIn = useCallback((groupId: string | null, replacement?: Tab) => {
    const current = tabs.ref.current;
    const reuse = !groupId && replacement && current?.tabs.length === 1 && current.tabs[0] === replacement;
    // Claim the blank before editing so Close all's Undo cannot remove it as untouched.
    if (reuse) tabs.select(replacement.id);
    else if (openTabChecked({ group: groupId }).result !== 'ok') return;
    setSwitcherOpen(false);
    haptic('select');
    keepEditingOnSwitch.current = !reuse;
    startEditing('');
  }, [openTabChecked, startEditing, tabs.ref, tabs.select]);
  const newTab = useCallback(() => newTabIn(null, startPageOnly(tabs.ref.current)), [newTabIn, tabs.ref]);

  const closeSwitcher = useCallback(() => setSwitcherOpen(false), []);
  /** The page is still on the screen here, so its picture is taken before the list covers it. */
  const openSwitcher = () => {
    if (!prefs.hideTabPreviews) void view()?.picturePage();
    setSwitcherOpen(true);
  };
  const selectTab = useCallback(
    (id: string) => {
      setSwitcherOpen(false);
      tabs.select(id);
    },
    [tabs],
  );
  // A swipe that lands on a tab that has gone meanwhile changes nothing, so the reset on activeId never runs: put the
  // pages back here instead.
  const selectFromSwipe = useCallback(
    (id: string) => {
      const cur = tabs.ref.current;
      if (!cur || id === activeIdRef.current || !getTab(cur, id)) swipeX.value = 0;
      selectTab(id);
    },
    [tabs, selectTab, swipeX],
  );

  // ---- pop-up card ----
  const prompt = popupsApi.promptFor(popups, activeId);
  const runRequest = useCallback(
    (id: string, req: PopupRequest) => {
      if (req.kind === 'window') {
        openTabChecked({ url: req.url, opener: id, group: linkGroup(id), sourceUrl: req.sourceUrl });
      } else if (req.kind === 'redirect') {
        view(id)?.followRedirect(req.url).catch(() => {});
      } else {
        view(id)
          ?.openApp(req.url)
          .then((r) => {
            if (r.opened || r.fallbackBlocked) return;
            if (r.fallbackUrl) view(id)?.followRedirect(r.fallbackUrl).catch(() => {});
            else showNotice({ message: browserTabs.popup.noApp }, 4000);
          });
      }
    },
    [openTabChecked, view, showNotice],
  );
  const popupOpen = useCallback(() => {
    const id = activeIdRef.current;
    const r = popupsApi.open(getPopups(), id);
    setPopups(() => r.state);
    if (r.request) runRequest(id, r.request);
  }, [setPopups, runRequest]);
  // Scrim and Back: block this once, remember nothing.
  const popupDismiss = useCallback(() => setPopups((p) => popupsApi.dismiss(p, activeIdRef.current)), [setPopups]);
  // Block: this request and the site's later ones are refused, and the site joins the block list.
  const popupBlock = useCallback(() => {
    const id = activeIdRef.current;
    const cur = popupsApi.promptFor(getPopups(), id);
    const bp = getBrowserPrefs();
    const r = popupsApi.blockForSite(getPopups(), id, bp.popupBlockHosts);
    setPopups(() => r.state);
    if (cur) {
      recordPopupBlockStored(
        { sourceUrl: cur.first.sourceUrl, url: cur.first.url, kind: cur.first.kind, at: Date.now() },
        bp.privateBrowsing,
      );
    }
    const host = r.host;
    if (!host) return;
    beforeSiteChoice(host, bp.privateBrowsing);
    updateBrowserPrefs((p) => ({ popupBlockHosts: popupsApi.addSiteHost(p.popupBlockHosts, host) }));
    showNotice(
      {
        message: browserSettingsCopy.popupCard.blockedOn(host),
        actionLabel: browserSettingsCopy.popupCard.undo,
        onAction: () => updateBrowserPrefs((p) => ({ popupBlockHosts: popupsApi.undoBlockForSite(p.popupBlockHosts, host) })),
      },
      5000,
    );
  }, [setPopups, showNotice]);
  const popupAlways = useCallback(() => {
    const id = activeIdRef.current;
    const r = popupsApi.allowForSite(getPopups(), id, prefs.popupAllowHosts);
    setPopups(() => r.state);
    if (r.host) {
      const host = r.host;
      // In a private tab the site's lists are recorded first, so leaving private browsing can put them back.
      beforeSiteChoice(host, prefs.privateBrowsing);
      // Never in both lists: allowing a site takes it off the block list.
      updateBrowserPrefs((p) => ({ popupAllowHosts: r.allowHosts, popupBlockHosts: popupsApi.removeSiteHost(p.popupBlockHosts, host) }));
    }
    if (r.request) runRequest(id, r.request);
  }, [setPopups, runRequest, prefs.popupAllowHosts, prefs.privateBrowsing]);

  // ---- back ----
  // Android back: leave a fullscreen video (the view reports canGoBack while one is up), then close the address bar,
  // find in page, the switcher, the long-press menu or the pop-up card, then go back in the page, then close a tab that has an opener, then leave.
  const handleBack = useCallback((): boolean => {
    downloadHandoff.current++;
    if (editing) {
      // The keyboard takes the first Back by itself; this runs when it is already down (or hidden by a scroll).
      leaveEditing();
      return true;
    }
    if (findOpen) {
      closeFind();
      return true;
    }
    if (switcherOpen) {
      if (switcherBack.current) switcherBack.current();
      else setSwitcherOpen(false);
      return true;
    }
    if (linkTarget) {
      setLinkTarget(null);
      return true;
    }
    if (mediaHit) {
      setMediaHit(null);
      return true;
    }
    if (prompt) {
      popupDismiss();
      return true;
    }
    const cur = tabs.ref.current;
    if (!cur) return false;
    const next = backTarget(cur, activeId, !!page?.canGoBack);
    if (next === 'goBack') {
      patch(activeId, (d) => { d.blockedRedirects = undefined; });
      view()?.goBack();
      return true;
    }
    if (next === 'leave') {
      // Leaving from a sign-in tab closes it without recording a sign-in.
      const site = signInForTab(activeId);
      const stopped = sessionDownloadOf(activeId);
      if (stopped) tabs.closeSession(stopped);
      else if (site) tabs.closeSignIn(site);
      return false;
    }
    tabs.close(activeId, { offerUndo: false });
    return true;
  }, [editing, leaveEditing, findOpen, closeFind, switcherOpen, linkTarget, mediaHit, prompt, popupDismiss, tabs, activeId, page?.canGoBack, view, patch]);
  useFocusEffect(
    useCallback(() => {
      setViewOwner(instanceId);
      const sub = BackHandler.addEventListener('hardwareBackPress', handleBack);
      return () => {
        sub.remove();
        void flushTabs();
      };
    }, [handleBack, instanceId]),
  );
  // Leaving the browser (or closing it) drops a .torrent that is still loading.
  useFocusEffect(
    useCallback(
      () => () => {
        focusEpoch.current++;
        pendingTorrent.current?.abort();
        pendingTorrent.current = null;
      },
      [],
    ),
  );

  // Forget private screen state even while the Browse tab stays mounted.
  const prevPrivateRef = useRef(prefs.privateBrowsing);
  useEffect(() => {
    if (prevPrivateRef.current !== prefs.privateBrowsing) {
      setSwitcherGroup(null);
      setEditing(false);
      setDraft('');
      setTrayOpen(false);
      setMenuOpen(false);
      setBookmarkEditOpen(false);
      setFolderFor(null);
    }
    if (prevPrivateRef.current && !prefs.privateBrowsing) {
      endPrivateSiteChoices();
      clearFoundSizes();
      forgetStartedPages();
    }
    prevPrivateRef.current = prefs.privateBrowsing;
  }, [prefs.privateBrowsing]);

  // Private browsing: restore temporary preferences after leaving the browser. Moving between the Browse tab and
  // other tabs is not leaving (the tab screen stays mounted and its private tabs stay open), so this runs on unmount
  // only, and only when no other browser screen is still mounted after a short wait (the Browse tab and the /browser
  // route share one tab set). A session that is never left this way is wiped at the next app start (_layout.tsx).
  useEffect(() => {
    mountedScreens += 1;
    return () => {
      mountedScreens -= 1;
      setTimeout(() => {
        if (mountedScreens === 0) {
          endPrivateSiteChoices();
          clearFoundSizes();
          forgetStartedPages();
        }
      }, 300);
    };
  }, []);

  // ---- found list (per active tab) ----
  useEffect(() => () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
  }, []);

  const offerUndo = useCallback((message: string, ids: string[]) => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    if (ids.length === 0) return setUndo(null);
    const next = { message, ids, tab: activeIdRef.current };
    setUndo(next);
    undoTimer.current = setTimeout(() => setUndo((current) => current === next ? null : current), undoWindowMs(undoTimeout.current, UNDO_MS));
  }, []);

  const removeOne = useCallback(
    (item: FoundItem) => {
      const r = dismissIds(dismissed, found, [item.id]);
      patch(activeIdRef.current, (d) => {
        d.dismissed = r.next;
      });
      offerUndo(foundTray.removed(item.name), r.added);
    },
    [dismissed, found, offerUndo, patch],
  );

  const clearAll = useCallback(() => {
    const r = dismissAllVisible(dismissed, found);
    patch(activeIdRef.current, (d) => {
      d.dismissed = r.next;
    });
    offerUndo(foundTray.cleared(r.added.length), r.added);
  }, [dismissed, found, offerUndo, patch]);

  const undoDismiss = useCallback(() => {
    if (!undo || liveUndo.current !== undo || undo.tab !== activeIdRef.current) return;
    setUndo(null);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    patch(undo.tab, (d) => {
      d.dismissed = restoreIds(d.dismissed, undo.ids);
    });
  }, [undo, patch]);

  const hideUndo = useCallback((expected: FoundUndo) => {
    setUndo((current) => current === expected ? null : current);
  }, []);

  const removeMany = useCallback((items: readonly FoundItem[]) => {
    const r = dismissIds(dismissed, found, items.map((i) => i.id));
    patch(activeIdRef.current, (d) => {
      d.dismissed = r.next;
    });
    offerUndo(items.length === 1 ? foundTray.removed(items[0].name) : foundTray.removedMany(r.added.length), r.added);
  }, [dismissed, found, offerUndo, patch]);

  // Asks the view to look at the page once more. Everything listed stays, with its place and its tick, and what the
  // person removed stays away, unless nothing is left: then Scan again brings it all back.
  // VIEW_GONE means the view is already gone (the screen is closing), so a rejection is ignored.
  const scanAgain = useCallback(() => {
    const [listed] = found;
    if (!listed) {
      patch(activeIdRef.current, (d) => {
        d.dismissed = new Set();
      });
      setUndo(null);
    }
    // Sizes nobody would tell are asked for again, and count afresh against the page's limit of lookups.
    getData(activeIdRef.current).files.asked.clear();
    forgetUnknownSizes();
    haptic('select');
    view()?.resetFound().catch(() => {});
  }, [found, patch, view]);

  // ---- events from each tab's view (the id is the tab that raised it) ----
  const impl: TabHandlers = {
    onPage: (id, e) => {
      let skipRecord = false;
      let newDocument = false;
      let pageReplaced = false;
      patch(id, (d) => {
        const previousId = d.page?.documentId;
        const replaced = !!previousId && !!e.documentId && previousId !== e.documentId;
        // Turning off blocking emits the old committed page before the replacement starts.
        const committedNow = e.committed && (replaced || d.page?.committed === false);
        const wasLoading = d.page?.loading === true;
        d.page = e;
        pageReplaced = replaced;
        if (e.loading) {
          d.crashed = false;
          // A reload is a new document: let the once-per-tab player notes show again.
          if (!wasLoading) d.notes.clear();
          // A certificate refusal belongs to the load that failed, not to every later progress event, so it follows
          // the view's own flag below instead of clearing here.
          if (d.refused !== 'ssl') d.refused = null;
        }
        if (e.sslRefused) d.refused = 'ssl';
        else if (e.sslRefused === false && d.refused === 'ssl') d.refused = null;
        // The load-error page stays until the next load starts (the view clears loadFailed then). After Try again it
        // stays until the new load shows a page, so WebView's raw error page never shows in between.
        if (e.loadFailed === false && (!d.loadRetrying || e.committed === true || !e.loading)) {
          d.loadError = null;
          d.loadRetrying = false;
        }
        // The first load has used the Referer up; a later wake or remount must not send it again.
        if (!e.loading && e.url && e.url !== 'about:blank') initialReferrers.delete(id);
        // The blocked page stays over the empty page it replaced, and goes once the tab is somewhere else.
        if (d.blockedPage && e.url && ((e.visitExempt && committedNow) ||
            navigationAddress(e.url) !== navigationAddress(d.blockedPage.url))) d.blockedPage = null;
        // A blocked page is the empty page Maglev put in its place: what you were kept from doesn't belong in History.
        skipRecord = d.crashed || d.refused != null || d.blockedPage != null || d.loadError != null || e.loadFailed === true;
        if (replaced || e.url !== d.lastUrl) {
          const movedDocument = replaced || isNewDocument(d.lastUrl, e.url);
          if (d.lastUrl && e.url.split('#', 1)[0] !== d.lastUrl.split('#', 1)[0]) {
            d.blockedRedirects = undefined;
          }
          newDocument = true;
          d.lastUrl = e.url;
          d.notes.clear();
          d.passwordFill = undefined;
          d.passwordCharge = undefined;
          d.hint = 'idle';
          // A reload can replace every item without changing the address.
          d.found = pruneToPage(d.found, e.url, previousId, e.documentId);
          // Only a real move forgets what was cleared. A #fragment change (a player that rewrites it) is the same page.
          if (movedDocument) d.dismissed = new Set();
          if (movedDocument) d.refusedDevices = undefined;
          if (movedDocument) d.files = newFilesView(d.allImages && d.files.showSmall);
        }
        // A title that arrives after a file was found names that file's page, never another one.
        if (e.loading === false && e.title) d.found = fillPageTitle(d.found, e.url, e.title);
      });
      // An open quality sheet stays: the stream was picked on purpose, and the page may have been replaced by an advert.
      setStreamItem(selected => followStreamPage(selected, id, e, pageReplaced));
      // A new document drops the highlights with it, so the find bar closes.
      if (newDocument && id === findTab.current) closeFind();
      if (newDocument && id === activeIdRef.current) setUndo(null);
      if (e.loading === false && e.url && pendingBegin.current.delete(id)) beginSignInNote(id);
      if (e.loading === false && e.url && !e.loadFailed) session.looked(id, e.documentId);
      // A sign-in tab's pages (a login form, a consent screen) are not browsing history.
      if (signInForTab(id)) skipRecord = true;
      // Only a finished load is recorded. The store skips non-web addresses, repeats and the off setting.
      if (e.loading === false && !skipRecord) {
        recordVisit({ url: e.url, title: e.title ?? '' }).catch(() => {});
        if (!getBrowserPrefs().privateBrowsing && /^https?:\/\//i.test(e.url)) void maglevEngine.noteNewsUse('browser');
      }
      const cur = tabs.ref.current ? getTab(tabs.ref.current, id) : undefined;
      if (cur && e.url && (cur.url !== e.url || cur.title !== (e.title ?? ''))) {
        tabs.update(id, { url: e.url, title: e.title ?? '' });
        if (cur.url !== e.url) {
          setPopups((p) => popupsApi.drop(p, id, 'navigated').state);
        }
      }
    },
    onFound: (id, e) => {
      patch(id, (d) => void (d.found = withAsked(mergeFound(d.found, e.items, e.removedIds, d.lastUrl, d.page?.documentId, e.documentId), e.items, d.page?.documentId, e.documentId)));
      const data = getData(id);
      if (e.documentId && e.documentId === data.page?.documentId && (e.removedIds?.length || e.items.some(item => item.playerTitle))) {
        const items = data.found;
        setStreamItem(selected => withPlayerTitle(selected, id, e.documentId, items, e.removedIds));
      }
    },
    onPlayingMedia: (id, e) => {
      patch(id, (d) => {
        if (e.documentId && e.documentId === d.page?.documentId) d.playing = e;
      });
    },
    onBlockedCount: (id, e) => {
      // Private browsing is checked on the pref, not per tab: a block made while it was on is never counted later.
      noteBlockedTotal(id, e.view, e.total, getBrowserPrefs().privateBrowsing);
      patch(id, (d) => void (d.blocked = e.page));
    },
    onBlockedPage: (id, e) => patch(id, (d) => void (d.blockedPage = e)),
    onLoadError: (id, e) =>
      patch(id, (d) => {
        d.loadError = e;
        d.loadRetrying = false;
        // The page that failed has no files, and the view forgot the last page's when this load started: neither the
        // Found button nor the found note may keep counting them over the error page.
        d.found = [];
        d.playing = null;
        d.dismissed = new Set();
        d.files = newFilesView(d.allImages && d.files.showSmall);
        d.hint = 'idle';
      }),
    onPasswordFill: (id, e) => patch(id, (d) => void (d.passwordFill = e.fillId ? e : undefined)),
    onPasswordCharge: (id, e) => patch(id, (d) => void (d.passwordCharge = e)),
    onReloadState: (id, e) => {
      if (e.state === 'start' && getData(id).blockedRedirects?.length) {
        patch(id, (d) => { d.blockedRedirects = undefined; });
      }
      // A retry that ends with neither a page nor a new error must not leave Try again disabled for good.
      if (e.state === 'end' && getData(id).loadRetrying) patch(id, (d) => void (d.loadRetrying = false));
    },
    onDownloadRequest: (id, e) => {
      session.looked(id);
      const d = getData(id);
      // The navigation became a download: the page is not loading any more.
      patch(id, (x) => void (x.page = x.page && x.page.loading ? { ...x.page, loading: false } : x.page));
      // A download the page started without a tap only joins the Found list (the view already added it).
      if (!opensSaveSheet(e.tapped)) {
        // A held download is never silent; the notice opens the Found list where it was listed.
        if (id === activeIdRef.current) {
          const held: TrayNote = { message: DOWNLOAD_HELD_NOTICE, actionLabel: DOWNLOAD_HELD_ACTION, onAction: () => setTrayOpen(true) };
          say(trayOpen ? { message: DOWNLOAD_HELD_LISTED, closed: held } : held, 6000);
        }
        return;
      }
      // A playlist is a video, not a text file: it goes to the stream sheet.
      const name = e.name || nameFromUrl(e.url);
      const generic = !e.mime || /^(?:(?:application|binary)\/octet-stream|text\/plain)(?:;|$)/i.test(e.mime);
      const streamKind = e.handed ? null : playlistKind(e.mime, e.url) ?? (
        generic && !e.noReferer && d.page && !!e.private === !!d.page.private &&
        (e.session ?? null) === (d.page.session ?? null) && !isInstaller({ ext: null, name })
          ? foundPlaylist(d.found, d.page, e.url)?.stream : null
      );
      if (streamKind) {
        openStreamFor(e.url, streamKind, { pageUrl: e.referer || d.page?.url || '', pageTitle: d.page?.title ?? '', referer: e.referer, noReferer: e.noReferer, userAgent: e.userAgent || d.page?.userAgent || '', isPrivate: tabIsPrivate(id, e.private), session: e.session }, id);
        return;
      }
      openTarget({
        url: e.url,
        name,
        size: e.size,
        mime: e.mime,
        pageUrl: e.referer || d.page?.url || '',
        foundOn: d.page?.url,
        ...(e.noReferer ? { noReferer: true } : {}),
        // The page's title names the file only when the page is the file itself, not a page that links to it.
        // With "Name found files after the page" on, a file that page's own request started may be named after it; with
        // no referer we cannot tell which tab started it, so the server's name stays.
        pageTitle: isSameUrl(e.url, d.page?.url) || (getBrowserPrefs().nameFilesAfterPage && !!e.referer && isSameUrl(e.referer, d.page?.url)) ? d.page?.title ?? '' : '',
        userAgent: e.userAgent || d.page?.userAgent || '',
        installer: e.handed ? e.installer === true : isInstaller({ ext: null, name }),
        isPrivate: tabIsPrivate(id, e.private),
        session: e.session,
        ...(e.handed ? { fromPage: true } : {}),
      });
    },
    onMagnet: (_id, e) => toAddTorrent(e.uri),
    onRefused: (id, e) => {
      if (e.reason === 'privateCleanup') {
        modeChange.refused();
        return;
      }
      if (e.reason === 'ssl' || e.reason === 'local') {
        patch(id, (d) => void (d.refused = e.reason as 'ssl' | 'local'));
        return;
      }
      const message = QUIET_NOTICE[e.reason];
      const now = Date.now();
      if (id !== activeIdRef.current || !message || !noticeAllowed(lastNoticeAt.current, now)) return;
      lastNoticeAt.current = now;
      say({ message }, 3000);
    },
    onCrashed: (id) => patch(id, (d) => {
      d.crashed = true;
      d.playing = null;
    }),
    onPageNote: (id, e) => {
      if (e.note === 'interruptedDownload') {
        const remaining = e.expiresAt - Date.now();
        if (id !== activeIdRef.current || !e.ticket || !Number.isFinite(e.expiresAt) || remaining < 1000) return;
        say({
          message: notices.browser.interruptedDownload,
          // Closing the Found list before it was seen hands it to the ordinary notice.
          ...(trayOpen ? { keep: true } : {}),
          actionLabel: browserTabs.retryDownload,
          expiresAt: e.expiresAt,
          onAction: async () => {
            if (id !== activeIdRef.current) return;
            const started = await view(id)?.retryInterruptedDownload(e.ticket).catch(() => false);
            if (!started && id === activeIdRef.current) {
              say({ message: notices.browser.retryExpired }, 4000);
            }
          },
        }, Math.min(8000, remaining));
        return;
      }
      const message = PAGE_NOTE[e.note];
      if (!message || id !== activeIdRef.current) return;
      if (e.note === 'drm') {
        const { notes } = getData(id);
        if (notes.has(e.note)) return;
        notes.add(e.note);
      }
      say({ message }, 5000);
    },
    onNewWindow: (id, e) => {
      // A window a sign-in tab opened on a tap ("Continue with Google") keeps the sign-in bar. Without a tap it is an
      // ordinary tab, as before.
      if (e.gesture && isOpenedUp(id)) {
        const r = tabs.openFromTab(id, e.url);
        rememberReferrer(r.id, id, e.url);
        if (r.result === 'cap') say({ message: browserTabs.capNotice }, 4000);
        return;
      }
      void openTabChecked({ url: e.url, opener: id, group: linkGroup(id) });
    },
    onPopupRequest: (id, e) => {
      // A tapped pop-up from a sign-in tab opens as a child tab with the bar, with no prompt, whatever the pop-up policy.
      if (e.kind === 'window' && e.gesture && isOpenedUp(id)) {
        const r = tabs.openFromTab(id, e.url);
        rememberReferrer(r.id, id, e.url, e.sourceUrl);
        if (r.result === 'cap') say({ message: browserTabs.capNotice }, 4000);
        return;
      }
      if (e.blocked) {
        implRef.current.onPopupBlocked(id, { url: e.url, kind: e.kind, sourceUrl: e.sourceUrl });
        return;
      }
      setPopups((p) => popupsApi.request(p, id, { url: e.url, kind: e.kind, sourceUrl: e.sourceUrl }));
    },
    onPopupBlocked: (id, e) => {
      setPopups((p) => popupsApi.noteBlocked(p, id));
      // The link and its source site go to the blocked pop-ups log (never in Private browsing). A pop-up refused
      // past the capture cap has no address yet: it is counted, but a row with no link would be useless.
      if (e.url) {
        if (e.siteRedirect) {
          const { url, sourceUrl, siteRedirect } = e;
          if (getBrowserPrefs().redirectBlockHosts.includes(redirectSiteKey(sourceUrl))) {
            const previous = getData(id).blockedRedirects;
            const attempts = appendBlockedRedirect(previous ?? [], { url, sourceUrl, canOpenOnce: siteRedirect.canOpenOnce });
            if (attempts !== previous) patch(id, (d) => { d.blockedRedirects = attempts; });
          }
        }
        recordPopupBlockStored({ sourceUrl: e.sourceUrl, url: e.url, kind: e.kind, at: Date.now() }, getBrowserPrefs().privateBrowsing);
      }
    },
    onLongPress: (id, e) => {
      if (id === activeIdRef.current) setLinkTarget(e);
    },
    onFindResult: (id, e) => {
      if (id === findTab.current) setFindResult(e);
    },
    // Audio and video share the media menu. Images stay on the link menu.
    onMediaHit: (id, e) => {
      if (id !== activeIdRef.current) return;
      const hit = parseMediaHit(e.json);
      if (hit && hit.kind !== 'image' && hasMenu(buildMediaMenu(hit))) setMediaHit(hit);
    },
  };
  const implRef = useRef(impl);
  implRef.current = impl;
  // The views get one stable object that always calls the latest handlers.
  const handlers = useMemo<TabHandlers>(() => {
    const keys = Object.keys(impl) as (keyof TabHandlers)[];
    return Object.fromEntries(keys.map((k) => [k, (...a: unknown[]) => (implRef.current[k] as (...x: unknown[]) => void)(...a)])) as unknown as TabHandlers;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- link menu actions ----
  const openLinkInTab = useCallback(
    (url: string, background: boolean) => {
      const r = openTabChecked({ url, opener: activeIdRef.current, background, group: linkGroup(activeIdRef.current) });
      const id = r.id;
      if (background && id) {
        afterSheetCloses(() => showNotice({ message: browserTabs.openedInNewTab, actionLabel: browserTabs.switchTo, onAction: () => tabs.select(id) }, 5000));
      }
    },
    [openTabChecked, showNotice, tabs],
  );
  /** "Open in new tab in group": a background tab in this tab's group, then "Opened in <name>." with Switch. */
  const openLinkInGroup = useCallback(
    (url: string) => {
      const r = tabs.openInGroup(activeIdRef.current, url);
      if (r.result === 'cap') {
        showNotice({ message: browserTabs.capNotice }, 4000);
        return;
      }
      const id = r.id;
      if (!id) return;
      rememberReferrer(id, activeIdRef.current, url);
      const cur = tabs.ref.current;
      const name = (cur && getGroup(cur, r.groupId)?.name) || '';
      afterSheetCloses(() => showNotice({ message: browserTabs.groups.openedInGroup(name), actionLabel: browserTabs.switchTo, onAction: () => tabs.select(id) }, 5000));
    },
    [showNotice, tabs, rememberReferrer],
  );
  const downloadLink = useCallback(
    (url: string, current?: () => boolean) => {
      const d = getData(activeIdRef.current);
      const playlist = foundPlaylist(d.found, d.page, url);
      if (playlist) {
        setStreamItem(selectStream(playlist, activeIdRef.current, d.page));
        return;
      }
      openTarget({
        url,
        name: nameFromUrl(url),
        size: null,
        pageUrl: d.page?.url ?? '',
        // The tab's title is read now, from this tab's view only, and kept nowhere (private tabs too).
        ...(getBrowserPrefs().nameFilesAfterPage ? { pageTitle: d.page?.title ?? '' } : {}),
        userAgent: d.page?.userAgent ?? '',
      }, current);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openTarget],
  );
  const notify = useCallback((message: string) => showNotice({ message }, 2500), [showNotice]);
  // A video manifest from the media menu goes through the same stream sheet as a found one.
  // The request's referer (an iframe player) and user agent go with it: the host may check them, as the first probe did.
  const openStreamFor = useCallback((url: string, kind: StreamKind | null, from: { pageUrl: string; pageTitle: string; referer?: string | null; noReferer?: boolean; userAgent?: string; allowLan?: boolean; isPrivate?: boolean; session?: string | null }, tab = activeIdRef.current) => {
    setStreamItem({ ...selectStream({
      id: `media:${url}`, url, kind: 'video', mime: null, ext: kind === 'hls' ? 'm3u8' : kind === 'dash' ? 'mpd' : null, name: nameFromUrl(url), size: null,
      width: null, height: null, source: 'page', stream: kind, pageUrl: from.pageUrl, pageTitle: from.pageTitle,
      ...(from.referer ? { referer: from.referer } : {}), ...(from.noReferer ? { noReferer: true } : {}), ...(from.userAgent ? { userAgent: from.userAgent } : {}), private: from.isPrivate, session: from.session,
    }, tab, getData(tab).page), allowLan: from.allowLan });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const streamFromHit = useCallback((hit: MediaHit, url: string, kind: StreamKind) => {
    const d = getData(activeIdRef.current);
    setStreamItem(selectStream({
      id: `media:${url}`,
      url,
      kind: 'video',
      mime: null,
      ext: null,
      name: nameFromUrl(url),
      size: null,
      width: null,
      height: null,
      source: 'page',
      stream: kind,
      pageUrl: hit.pageUrl || d.page?.url || '',
      pageTitle: d.page?.title ?? '',
    }, activeIdRef.current, d.page));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Clear this site's data". Cookies of the host, the page's path and its parent domains (Search's hosts are left alone), then
  // local and session storage in the page, then a reload. In a private tab only that private session is cleared
  // (specs/private-download-cookies, ClearSite).
  const clearSiteData = useCallback(async () => {
    setClearSiteOpen(false);
    const id = activeIdRef.current;
    const url = getData(id).page?.url ?? '';
    let done: Awaited<ReturnType<typeof clearPrivateSite>>;
    if (tabIsPrivate(id)) {
      const session = getData(id).page?.session;
      done = await clearPrivateSite(url, session, { clearCookies: clearPrivateCookies, keepHosts, cookiesLeft });
      // Private browsing can close meanwhile, and the tab then shows a page of your normal session.
      const stillThere = getBrowserPrefs().privateBrowsing && getData(id).page?.session === session;
      if (done === 'closed' || done === 'failed' || !stillThere) {
        showNotice({ message: done !== 'failed' ? browserTabs.thisPage.clearSiteEnded : browserTabs.thisPage.clearSiteFailed }, 3000);
        return;
      }
    } else {
      done = await clearNormalSite(url, { clearCookies, keepHosts, cookiesLeft });
    }
    // Also when a cookie stayed: what can go goes, and the page shows how the site sees you now.
    try {
      await view(id)?.clearSiteStorage();
    } catch {
      // VIEW_GONE: the page is already closed.
    }
    view(id)?.reload();
    if (done !== 'cleared') {
      showNotice({ message: browserTabs.thisPage.clearSiteFailed }, 3000);
      return;
    }
    haptic('done');
    showNotice({ message: browserTabs.thisPage.clearSiteDone }, 3000);
  }, [view, showNotice]);

  // Each file goes through the single-download path, a few at a time. One failure never stops the rest; Retry runs the
  // failed ones. It goes on when the page or the browser is left, and what a closed app still had to add is written down.
  const runBatchFor = useCallback(
    async (items: FoundItem[], queued: boolean, names: Record<string, string>, to: Pick<DownloadOptions, 'sort' | 'category' | 'folder'>, allowed: readonly string[] = [], accepted?: () => void) => {
      const sameVisit = downloadVisit();
      const isPrivate = getBrowserPrefs().privateBrowsing || batchJournal.wasPrivate(items);
      // `names` is what the sheet showed. A file it had no full name for is named after its page like a single one.
      // Files of one page share the title, and the engine numbers a name that is already taken, so they stay apart.
      const plan: BatchPlan = {
        queued, names, to,
        page: { url: page?.url, title: page?.title, userAgent: page?.userAgent ?? '' },
        nameFilesAfterPage: getBrowserPrefs().nameFilesAfterPage,
        ...statsOption(browserTag(isPrivate)),
        ...(isPrivate ? { private: true, visit: visitOf(true) } : {}),
      };
      const deps = { headersFor: downloadHeaders, probeUrl, startDownload };
      // The ticks were kept while the batch sheet was open; Start ends them.
      const filesNow = tabData.get(activeId)?.files;
      if (filesNow) updateFilesView(activeId, afterBatch(filesNow, items, null));
      const journal = batchJournal.begin(items, plan, isPrivate);
      const adding: TrayNote = { message: foundTray.addingToQueue(items.length), busy: true };
      if (queued) say(adding, 0);
      const result = await runAllowingDevice(items, allowed, async (item, allowLan) => {
        const res = await startBatchFile(deps, plan, item, allowLan, sanitizeFileName);
        if (res.ok || res.code === 'DUPLICATE') journal.added(item, !res.ok);
        return res;
      });
      endNote(adding);
      if (result.added > 0 && !result.folderRefused) accepted?.();
      haptic(result.failed.length === 0 ? 'commit' : 'fail');
      const done = notices.browser.batchDone(result.added, result.duplicate, result.failed.length, queued, result.deviceToAllow ? ALLOW_DEVICE_QUESTION : undefined);
      // The notice goes away by itself: the Found list keeps saying why these files were not added.
      if (tabData.has(activeId)) patch(activeId, (d) => {
        // Not once the tab shows another page: these files belong to the one that was left.
        if (d.files.asked !== filesNow?.asked) return;
        d.refusedDevices = noteRefused(d.refusedDevices, items, result.refused);
        d.files = afterBatch(d.files, items, result.failed);
      });
      // Devices on the network are asked about one at a time, as for a single file. A tap allows that one for the rest
      // of this batch and tries every failed file again.
      const ask = result.deviceToAllow;
      const retry = () => {
        // A refused folder would refuse again: the sheet opens to choose another.
        if (result.folderRefused) {
          if (!sameVisit()) return;
          setTrayOpen(false);
          batchVisit.current = sameVisit;
          setRetryNames(names);
          setRetryAllowed(allowed);
          setBatchItems(result.failed);
        } else void runBatchFor(result.failed, queued, names, to, allowed, accepted);
      };
      const question = ask ? [done, allowDeviceText(ask.name)].join(' ') : done;
      // One message for the whole batch. In the Found list's own line while that is open.
      say(
        ask
          ? {
              message: question,
              keep: true,
              actionLabel: ALLOW_DEVICE_LABEL,
              onAction: () => void runBatchFor(result.failed, queued, names, to, [...allowed, ask.address], accepted),
            }
          : {
              message: done,
              ...(result.failed.length > 0 ? { keep: true, actionLabel: commonCopy.actions.retry, onAction: retry } : result.added > 0 ? { actionLabel: foundTray.view, onAction: () => { setTrayOpen(false); openTransfers(); } } : {}),
            },
        ask ? 12000 : result.failed.length > 0 ? 8000 : 5000,
      );
      journal.end();
    },
    [activeId, patch, page?.url, page?.title, page?.userAgent, probeUrl, startDownload, say, endNote, openTransfers, downloadVisit],
  );

  // Straight from the ticked rows to the queue, into the folder the settings give. An app's warning, a file of unknown
  // type and a folder that can't be written need the person, so those open the batch sheet.
  const queueSave = useSaveTo({ batch: true });
  const openBatch = (items: FoundItem[]) => {
    setTrayOpen(false);
    afterDownloadSheet(() => {
      batchVisit.current = downloadVisit();
      setRetryNames(undefined);
      setRetryAllowed(NO_DEVICES);
      setBatchItems(items);
    });
  };
  const queueSelected = (items: FoundItem[], nameOf: (item: FoundItem) => string) => {
    if (queueSave.blocked || needsBatchSheet(items, nameOf)) return openBatch(items);
    const shown = (item: FoundItem) => savedBatchName(item, null, undefined, page, prefs.nameFilesAfterPage, sanitizeFileName);
    void runBatchFor(items, true, namesToSend(items, {}, shown), saveOptions(queueSave.target), [], queueSave.remember);
  };

  // Only a deliberate tray selection can enable probe diagnostics. A delayed handoff has no tab consent.
  const canExplainMedia = earlyVisit.visible && !earlyVisit.privateTab && !earlyVisit.privateMode && !earlyVisit.signingIn &&
    !!page?.documentId && !page.private && !page.session;
  const canPlayLive = canExplainMedia && streamItem?.selectedTab === activeId && streamItem?.selectedDocument === page?.documentId;
  const openTrayStream = (item: FoundItem) => {
    setStreamItem(selectStream(item, activeId, page, canExplainMedia ? activeId : undefined));
  };
  const pickTrayStream = (item: FoundItem) => {
    setTrayOpen(false);
    afterDownloadSheet(() => openTrayStream(item));
  };

  const openFoundFile = (item: FoundItem, current: () => boolean) => {
    // A found stream (HLS or DASH) always opens the stream sheet, whatever site the page is on. Sending it back to a read
    // of the page would loop: a site that only streams answers that read with "Save this one from Maglev's browser".
    if (item.stream) {
      openTrayStream(item);
      return;
    }
    // A video found on a video site (YouTube, X, Instagram): its address is the page or a stream the site guards, not
    // a file. The add sheet reads the page through Video sites and lists qualities, like long-press does (mediaHit.ts).
    const foundAt = item.pageUrl || page?.url || '';
    // The files a player names on its own page are whole videos. They download as they do when the player sits in another page.
    const playerFile = item.source === 'page' && /^(?:mp4|m4v|webm)$/.test(item.ext ?? '') && isPlayerPage(foundAt);
    const sitePage = isReadableSiteUrl(item.url) || isEmbeddedVideoPage(item.url) ? item.url : !playerFile && isReadableSiteUrl(foundAt) ? foundAt : '';
    if (item.kind === 'video' && sitePage) {
      const privacy = privateParam(item.private);
      const pick = privacy.private ? {} : videoPick({ ...earlyVisit, url: sitePage }, randomUUID);
      // The video can belong to another site's page (a player in a blog): `foundOn` lets this page's button follow it.
      router.push({ pathname: '/add-download', params: { url: sitePage, foundOn: page?.url ?? '', ...privacy, ...pick } });
      return;
    }
    openTarget({
      url: item.url,
      name: item.name,
      size: item.size,
      pageUrl: item.pageUrl || page?.url || '',
      // A video belongs to the page it plays on; any other file only when the page is the file itself.
      pageTitle: item.kind === 'video' || isSameUrl(item.url, item.pageUrl || page?.url) || getBrowserPrefs().nameFilesAfterPage ? item.pageTitle || (item.pageUrl && isSameUrl(item.pageUrl, page?.url) ? page?.title ?? '' : '') : '',
      mime: item.mime,
      ...(item.kind === 'video' ? { video: true } : {}),
      referer: item.referer,
      ...(item.noReferer ? { noReferer: true } : {}),
      userAgent: item.userAgent || page?.userAgent || '',
      installer: isInstaller(item),
      isPrivate: item.private,
      session: item.session,
    }, current);
  };

  const pickFile = (item: FoundItem) => {
    setTrayOpen(false);
    afterDownloadSheet((current) => openFoundFile(item, current));
  };

  const copy = async (text: string) => {
    try {
      await Clipboard.setStringAsync(text);
      haptic('done');
      showNotice({ message: notices.browser.linkCopied }, 2500);
    } catch {
      haptic('fail');
      showNotice({ message: notices.browser.linkCopyFailed });
    }
  };

  // The address bar's copy button shows its own check, so no toast.
  const copyQuiet = async (text: string): Promise<boolean> => {
    try {
      await Clipboard.setStringAsync(text);
      haptic('done');
      return true;
    } catch {
      haptic('fail');
      showNotice({ message: notices.browser.linkCopyFailed });
      return false;
    }
  };

  const pageHost = page ? hostOf(page.url) : tab?.url ? hostOf(tab.url) : '';
  // The page moved to another site while Site settings is open: that load follows the flipped switches, and so does the
  // next one of the site it left, so the note about the page before says nothing any more.
  useEffect(() => {
    const noted = reloadAfterSiteSwitch.current;
    if (noted?.id === activeId && noted.host !== pageHost) reloadAfterSiteSwitch.current = null;
  }, [activeId, pageHost]);
  const idleText = page?.url || tab?.url ? pageHost : '';
  const allowedHere = isAllowedHost(prefs.allowAdsHosts, pageHost);
  const cookieSites = (id: string) => crossSiteHosts(id, getBrowserPrefs().privateBrowsing && !signInForTab(id), getBrowserPrefs().crossSiteAllowHosts);
  // The entry that covers this page, so a page under it names the site the switch belongs to.
  const cookieSiteIn = (id: string) => cookieSites(id).find((site) => cookieSiteCovers(site, pageHost));
  const cookiesAllowedIn = (id: string) => cookieSiteIn(id) !== undefined;
  const cookieSite = cookieSiteIn(activeId);
  const redirectHost = redirectSiteKey(pageHost);
  const redirectsBlockedHere = prefs.redirectBlockHosts.includes(redirectHost);
  const currentRedirects = data.crashed || data.refused ? [] : (data.blockedRedirects ?? []).filter((attempt) =>
    prefs.redirectBlockHosts.includes(redirectSiteKey(attempt.sourceUrl)));
  const hasBlockedRedirect = currentRedirects.length > 0;
  const openRedirect = (attempt: BlockedRedirect, save = false) => {
    const current = getData(activeId);
    if (activeIdRef.current !== activeId || current.crashed || current.refused ||
        !attempt.canOpenOnce || !hostOf(attempt.url) || !current.blockedRedirects?.includes(attempt) ||
        !getBrowserPrefs().redirectBlockHosts.includes(redirectSiteKey(attempt.sourceUrl))) return;
    const nativeView = view(activeId);
    if (!nativeView) return;
    if (save) {
      const pair = redirectPair(attempt.sourceUrl, attempt.url);
      if (!pair || getBrowserPrefs().privateBrowsing) return;
      updateBrowserPrefs((p) => ({ redirectAllowPairs: [...p.redirectAllowPairs, pair] }));
    }
    patch(activeId, (d) => { d.blockedRedirects = undefined; });
    closeSiteSettings(false);
    void nativeView.followRedirect(attempt.url).catch(() => {});
  };
  const popupsAllowedHere = hostAllowed(pageHost, prefs.popupAllowHosts);
  const popupsBlockedAtSite = hostAllowed(pageHost, prefs.popupBlockHosts);
  const popupsBlockedHere = popupsApi.blockedOnPage(popups, activeId);
  const loading = !!page?.loading;
  const tabButtonRef = useRef<React.ComponentRef<typeof View>>(null);
  const stripButtonRef = useRef<React.ComponentRef<typeof View>>(null);
  const tabCount = startPageOnly(tabsState) ? 0 : tabsState?.tabs.length ?? 1;

  // The page menu's Reload row, which shows Stop while the page loads.
  const reloadOrStop = () => {
    haptic('tap');
    if (loading) {
      view()?.stop();
      patch(activeId, (d) => void (d.page = d.page ? { ...d.page, loading: false } : d.page));
    } else view()?.reload();
  };

  // "Reload without blocking" for this visit only; the view ends it when the tab goes to another site.
  const visitExempt = !!page?.visitExempt;
  const blockingHere = siteBlocking(allowedHere, visitExempt);
  const setVisitExempt = (on: boolean) => {
    haptic('select');
    setMenuOpen(false);
    view()?.setVisitExempt(on);
  };

  // Nothing to go back to: the tab becomes the start page. Its view unmounts, and a kept page, address or referrer would
  // come back with the next page typed.
  const blankTab = (id: string) => {
    view(id)?.forgetPage();
    initialUrls.delete(id);
    initialReferrers.delete(id);
    // What the screen knew about the failed page goes too: the bar reads its address, lock and bookmark from there.
    tabData.delete(id);
    tabs.update(id, { url: '', title: '' });
    notifyTabData();
  };

  // The blocked page's ways out. Go back returns to the page before, or to the start page when there is none.
  const leaveBlockedPage = () => {
    haptic('tap');
    const id = activeIdRef.current;
    patch(id, (d) => void (d.blockedPage = null));
    if (page?.canGoBack) view()?.goBack();
    else blankTab(id);
  };
  const openBlockedAnyway = async () => {
    if (!blockedPage) return;
    haptic('tap');
    const id = activeIdRef.current;
    const accepted = await view(id)?.openAnyway(blockedPage.url).catch(() => false);
    if (accepted) patch(id, (d) => {
      if (d.blockedPage === blockedPage) d.blockedPage = null;
    });
  };
  const retryBlockedPage = () => {
    haptic('tap');
    patch(activeIdRef.current, (d) => void (d.blockedPage = null));
    view()?.reload();
  };

  // A page that never loaded: Try again loads it once more, Go back leaves like the blocked page does.
  const leaveLoadError = () => {
    haptic('tap');
    const id = activeIdRef.current;
    patch(id, (d) => void ((d.loadError = null), (d.loadRetrying = false)));
    if (page?.canGoBack) view()?.goBack();
    else blankTab(id);
  };
  const retryLoadError = () => {
    haptic('tap');
    patch(activeIdRef.current, (d) => void (d.loadRetrying = true));
    view()?.reload();
  };

  const noteSiteSwitch = () => {
    // The page can move to another site by itself while Site settings is open: that site's switches start a new note.
    const noted = reloadAfterSiteSwitch.current;
    if (noted?.id === activeId && noted.host === pageHost) return;
    reloadAfterSiteSwitch.current = { id: activeId, host: pageHost, exempt: visitExempt, wasAllowed: allowedHere, cookies: cookiesAllowedIn(activeId) };
  };

  // "Allow cookies from other sites" for the page's site.
  const privateTab = prefs.privateBrowsing && !signInForTab(activeId);
  const toggleSiteCookies = () => {
    noteSiteSwitch();
    if (privateTab) {
      toggleInPrivateTab(activeId, pageHost);
      notifyTabData();
    } else updateBrowserPrefs((p) => ({ crossSiteAllowHosts: toggleCookieSite(p.crossSiteAllowHosts, pageHost) }));
    haptic('select');
  };
  const toggleSiteCookiesFromMenu = () => {
    setMenuOpen(false);
    toggleSiteCookies();
    closeSiteSettings();
  };

  const toggleAds = () => {
    const key = siteKey(pageHost);
    const nowAllowed = !allowedHere;
    // Keep the state from before the first flip, so flipping back needs no reload.
    noteSiteSwitch();
    beforeSiteChoice(pageHost, prefs.privateBrowsing);
    updateBrowserPrefs((p) => ({ allowAdsHosts: toggleAllowedHost(p.allowAdsHosts, pageHost) }));
    haptic('select');
    setMenuOpen(false);
    showNotice({ message: nowAllowed ? notices.browser.adsAllowed(key) : notices.browser.adsBlocked(key) }, 3000);
  };

  // The menu's Block ads: flip the site's switch, then reload once as closing Site settings does.
  const toggleAdsFromMenu = () => {
    if (blockingHere.tap === 'visit') return setVisitExempt(false);
    toggleAds();
    closeSiteSettings();
  };

  // Closing Site settings applies a changed ads or cookies switch with a single reload. Leaving the page another way
  // (following a blocked redirect, clearing site data) drops it, as that already loads the page again.
  const closeSiteSettings = (applyReload = true) => {
    setSiteOpen(false);
    const r = reloadAfterSiteSwitch.current;
    reloadAfterSiteSwitch.current = null;
    if (!r || !applyReload) return;
    afterSheetCloses(() => {
      // Wait two frames so the new lists cross the React Native bridge before the reload reaches the view.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const adsChanged = isAllowedHost(getBrowserPrefs().allowAdsHosts, r.host) !== r.wasAllowed;
          // A page of another site by now was loaded after the switch, so it already follows the new list.
          const cookiesChanged = pageHost === r.host && cookiesAllowedIn(r.id) !== r.cookies;
          if (!adsChanged && !cookiesChanged) return;
          if (adsChanged && r.exempt) view(r.id)?.setVisitExempt(false);
          else view(r.id)?.reload();
        });
      });
    });
  };

  const setRedirectsBlocked = (blocked: boolean) => {
    if (!redirectHost) return;
    // Like the pop-up and ad switches: a private tab's choice is put back when the private session ends.
    beforeSiteChoice(redirectHost, prefs.privateBrowsing);
    updateBrowserPrefs((p) => ({
      redirectBlockHosts: setRedirectBlock(p.redirectBlockHosts, redirectHost, blocked),
    }));
  };

  // The site's pop-up choice. A site is in at most one of the two lists.
  const popupSiteMode: PopupSiteMode = popupsBlockedAtSite ? 'block' : popupsAllowedHere ? 'allow' : 'ask';
  const effectivePopupMode = popupSiteMode === 'ask' ? prefs.popupPolicy : popupSiteMode;
  const pageUrl = page?.url ?? tab?.url ?? '';
  const pageTitle = page?.title ?? tab?.title ?? '';
  const isWebPage = /^https?:\/\//i.test(page?.url ?? '');
  // Hidden where it would do nothing: with every site's cookies allowed, and on a page opened for a check or a sign-in,
  // which has them on. Hidden on every page of a download while private browsing is on: its tab is a normal one, so the
  // choice would go to the saved list and stay after private browsing ends.
  const cookieSwitch = pageHost !== '' && isWebPage && prefs.blockThirdPartyCookies && !isOpenedUp(activeId) && (privateTab || !prefs.privateBrowsing);
  const savedHere = pageUrl ? findBookmark(bookmarks, pageUrl) : undefined;
  // The Site settings row's live summary: "Ads blocked · Pop-ups: Ask · 3 blocked here".
  const blockedHereTotal = blocked + popupsBlockedHere;
  const siteSummary = [
    prefs.adBlock ? (allowedHere || visitExempt ? pageMenuCopy.adsAllowed : pageMenuCopy.adsBlocked) : null,
    pageMenuCopy.popupsSummary(bc.page.popupMode[effectivePopupMode]),
    blockedHereTotal > 0 ? pageMenuCopy.blockedHere(blockedHereTotal) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const setPopupSite = (mode: PopupSiteMode) => {
    if (mode === popupSiteMode || !pageHost) return;
    // Drop every entry that covers this page (a parent site too), then add this site to the chosen list.
    const elsewhere = (list: string[]) => list.filter((e) => !popupsApi.hostAllowed(pageHost, [e]));
    beforeSiteChoice(pageHost, prefs.privateBrowsing);
    updateBrowserPrefs((p) => ({
      popupAllowHosts: mode === 'allow' ? popupsApi.addSiteHost(elsewhere(p.popupAllowHosts), pageHost) : elsewhere(p.popupAllowHosts),
      popupBlockHosts: mode === 'block' ? popupsApi.addSiteHost(elsewhere(p.popupBlockHosts), pageHost) : elsewhere(p.popupBlockHosts),
    }));
    haptic('select');
  };

  // The tab list is drawn over the browser, not in a modal, so a screen reader would still reach the address bar and
  // the pages behind it. Hiding them while it is open keeps focus inside the list.
  const behindSwitcher = hiddenWhen(switcherOpen);
  const previewDocuments = new Map<Tab, string>();
  // Also while the list is closed: a tab is drawn as you leave it, because a hidden page can't be.
  if (isOwner && tabsState && !prefs.hideTabPreviews && (prefs.privateBrowsing || prefs.saveHistory)) {
    for (const item of liveTabs(tabsState)) {
      if (item.private !== prefs.privateBrowsing) continue;
      const document = previewDocument(item, getData(item.id), !signInForTab(item.id));
      if (document) previewDocuments.set(item, document);
    }
  }

  const toolbar = (
    <>
      {/* Not collapsable: the props that hide it come and go, and the header must not be re-parented by that mid-swipe. */}
      <View collapsable={false} {...behindSwitcher}>
      {findOpen ? (
        <FindBar
          result={findResult}
          onSearch={(q) => {
            setFindResult(null);
            const id = findTab.current;
            if (id) view(id)?.findInPage(q).catch(() => {});
          }}
          onStep={(forward) => {
            const id = findTab.current;
            if (id) view(id)?.findNext(forward).catch(() => {});
          }}
          onClose={closeFind}
        />
      ) : editing ? (
      <View style={styles.editBar}>
        <IconButton icon="back" size={24} color={colors.text} accessibilityLabel={addressCopy.back} onPress={leaveEditing} />
        <View style={[styles.address, styles.addressEditing]}>
          {prefs.privateBrowsing ? (
            <PixelIcon name="shield" size={16} color={colors.text} accessibilityLabel={historyCopy.settings.privateIndicator} />
          ) : null}
          <View style={styles.addressInput}>
            <TextField
              bare
              mono
              autoFocus
              ref={inputRef}
              value={draft}
              onChangeText={(t) => {
                setSelection(undefined);
                setDraft(t);
              }}
              onSubmitEditing={() => {
                haptic('tap');
                leaveEditing();
                go(draft);
              }}
              selection={selection}
              selectTextOnFocus
              returnKeyType="go"
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              placeholder={bc.address.search}
              style={styles.input}
              numberOfLines={1}
              accessibilityLabel={bc.address.label}
            />
          </View>
          {draft !== '' ? (
            <Pressable
              onPress={() => {
                setDraft('');
                inputRef.current?.focus();
              }}
              accessibilityRole="button"
              accessibilityLabel={addressCopy.clear}
              hitSlop={{ top: 0, bottom: 0, left: 8, right: 8 }}
              style={styles.clearButton}
            >
              <PixelIcon name="close" size={20} color={colors.textMuted} />
            </Pressable>
          ) : null}
        </View>
      </View>
      ) : (
      <AddressSwipe
        strip={strip}
        activeId={activeId}
        enabled={ready}
        canFocusAddress={ready}
        onFocusAddress={() => startEditing()}
        onSelect={selectFromSwipe}
        offset={swipeX}
        pageWidth={pageWidth}
        onOpenSwitcher={openSwitcher}
        leading={
          <Pressable
            onPress={() => {
              switch (prefs.toolbarShortcut) {
                case 'back': view()?.goBack(); break;
                case 'forward': view()?.goForward(); break;
                case 'home': blankTab(activeId); break;
                case 'newTab': newTab(); break;
                case 'found': setTrayOpen(true); break;
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={prefs.toolbarShortcut === 'found' ? bc.toolbar.found({ count: foundCount }) : bc.toolbar[prefs.toolbarShortcut]}
            accessibilityState={{ disabled: !ready || (prefs.toolbarShortcut === 'back' && !page?.canGoBack) || (prefs.toolbarShortcut === 'forward' && !page?.canGoForward) }}
            disabled={!ready || (prefs.toolbarShortcut === 'back' && !page?.canGoBack) || (prefs.toolbarShortcut === 'forward' && !page?.canGoForward)}
            style={styles.tabButton}
          >
            <PixelIcon name={prefs.toolbarShortcut === 'newTab' ? 'plus' : prefs.toolbarShortcut === 'found' ? 'download' : prefs.toolbarShortcut === 'home' ? 'browser' : prefs.toolbarShortcut} size={20} color={colors.text} />
            {prefs.toolbarShortcut === 'found' && foundCount > 0 ? (
              <Text style={styles.shortcutCount} accessibilityElementsHidden importantForAccessibility="no">{foundCount > 99 ? '99+' : foundCount}</Text>
            ) : null}
          </Pressable>
        }
        trailing={
          <>
            <Pressable
              onPress={() => {
                haptic('select');
                openSwitcher();
              }}
              buttonRef={tabButtonRef}
              onLongPress={newTab}
              accessibilityRole="button"
              accessibilityLabel={prefs.privateBrowsing ? bc.toolbar.privateTabs({ label: browserTabs.tabButtonLabel(tabCount) }) : browserTabs.tabButtonLabel(tabCount)}
              disabled={!ready}
              style={styles.tabButton}
            >
              <View style={styles.tabBox}>
                {prefs.privateBrowsing ? <View style={styles.privateTabMark}><PixelIcon name="shield" size={16} color={colors.text} /></View> : null}
                <Text style={styles.tabCount} numberOfLines={1}>
                  {tabCount > 99 ? browserTabs.tabButtonMany : tabCount}
                </Text>
              </View>
            </Pressable>
            <Pressable
              onPress={() => { setMenuSection('root'); setMenuOpen(true); }}
              accessibilityRole="button"
              accessibilityLabel={bc.address.more}
              disabled={!ready}
              style={styles.tabButton}
            >
              <PixelIcon name="more" size={20} color={colors.text} />
            </Pressable>
          </>
        }>
        <View style={styles.address}>
          {page?.url && findBookmark(bookmarks, page.url) ? (
            <PressableScale
              onPress={() => {
                haptic('select');
                setBookmarkEditOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={bookmarkCopy.savedIndicator}
              hitSlop={14}
              style={styles.savedIcon}
            >
              <PixelIcon name="bookmark" size={16} color={colors.accentText} />
            </PressableScale>
          ) : null}
          {/* A still tap opens Site settings. Like the tab count and ⋮, it is a gesture-handler press, so a swipe that starts here still switches tabs. */}
          {page?.url || hasBlockedRedirect ? (
            <Pressable
              onPress={() => {
                haptic('select');
                setSiteOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={[
                siteSheetCopy.padlockLabel,
                page?.url ? (page.secure ? siteSheetCopy.secure : siteSheetCopy.notSecure) : null,
                hasBlockedRedirect ? siteSheetCopy.redirectBlocked : null,
              ].filter(Boolean).join(', ')}
              hitSlop={{ top: 0, bottom: 0, left: 10, right: 10 }}
              style={[styles.padlock, hasBlockedRedirect && styles.redirectControl]}
            >
              <PixelIcon
                name={page?.url ? (page.secure ? 'lock' : 'warning') : 'shield'}
                size={16}
                color={page?.url && !page.secure ? colors.warning : colors.textMuted}
              />
              {hasBlockedRedirect ? <Text style={styles.redirectLabel}>{siteSheetCopy.redirectBlocked}</Text> : null}
            </Pressable>
          ) : null}
          <IdleAddress text={idleText} ready={ready} onEdit={startEditing} />
        </View>
        </AddressSwipe>
      )}
      </View>
    </>
  );

  // Keep the dialog window mounted while Android detaches the old session's WebViews.
  const showSession = acceptHandoff || modePhase === 'ask';

  return (
    <SafeAreaView style={styles.root} edges={inTab ? ['top', 'left', 'right'] : ['top', 'left', 'right', 'bottom']}>
      {showSession && <>
      {prefs.toolbarPosition === 'top' || editing || findOpen ? toolbar : null}
      <View style={styles.progress} {...behindSwitcher}>{loading ? <ProgressBar progress={(page?.progress ?? 0) / 100} indeterminate={!page || page.progress <= 0} resetKey={activeId} /> : null}</View>

      {relink.handOff ? <RelinkDownloadsWatcher key={relink.handOff.open} id={relink.handOff.id} downloadRef={relink.downloadRef} onDownload={relink.onDownload} /> : null}
      {/* "Get a new link from the page": says what to tap, and Cancel puts the download back as it was. It sits above the
          page in the column, not over it: a page's own heading would draw on top of an overlay. */}
      {session.page ? <RelinkDownloadsWatcher key={`session-${session.page.open}`} id={session.page.id} downloadRef={session.downloadRef} onDownload={session.onDownload} /> : null}
      {sessionPage && (sessionPage.name || sessionPage.phase === 'waiting') ? (
        <View {...behindSwitcher}>
          <SessionStrip page={sessionPage} privateOn={prefs.privateBrowsing} onTryAgain={session.tap} />
        </View>
      ) : null}
      {relink.target && !session.page ? (
        <View style={styles.relinkBanner} {...behindSwitcher}>
          <Banner
            tone="info"
            title={RELINK.waitingTitle}
            body={RELINK.waitingBody(relink.target.download.name)}
            actionLabel={bc.address.cancel}
            onAction={() => relink.end(false)}
            actionBeside
            testID="relink-banner"
          />
        </View>
      ) : null}
      <View style={styles.body} {...behindSwitcher} onLayout={(e: LayoutChangeEvent) => (pageWidth.value = e.nativeEvent.layout.width)}>
        {/* Everything the address suggestions cover, then the pages alone, which a notice can cover. */}
        <View style={styles.layer} pointerEvents="box-none" collapsable={false} {...hiddenWhen(editing)}>
        <View style={styles.layer} pointerEvents="box-none" collapsable={false} {...hiddenWhen(pageCovered)}>
        {tabsState && isOwner
          ? liveTabs(tabsState)
              .filter((t) => !isBlank(t))
              .map((t) => {
                if (!initialUrls.has(t.id)) initialUrls.set(t.id, t.url);
                return (
                  <TabWebView
                    key={t.id}
                    id={t.id}
                    url={initialUrls.get(t.id) ?? t.url}
                    urlSource={linkTabs.current.has(t.id) ? 'link' : 'typed'}
                    referrer={initialReferrers.get(t.id)}
                    active={focused && appForeground && t.id === activeId}
                    slot={slotOf(t.id)}
                    offset={swipeX}
                    pageWidth={pageWidth}
                    // A sign-in tab keeps third-party cookies on and ad block off: a site's checkpoint or captcha runs in
                    // cross-site frames, and a blocked frame would send the page round the sign-in loop again.
                    adBlock={prefs.adBlock && !isOpenedUp(t.id)}
                    allowAdsHosts={prefs.allowAdsHosts}
                    desktopMode={desktop}
                    allImages={getData(t.id).allImages === true}
                    textZoom={prefs.browserTextZoom}
                    privateMode={prefs.privateBrowsing && !signInForTab(t.id)}
                    showSiteIcons={prefs.showSiteIcons}
                    previewDocument={previewDocuments.get(t) ?? ''}
                    mediaInspection={!prefs.privateBrowsing && !signInForTab(t.id)}
                    popupPolicy={prefs.popupPolicy}
                    popupAllowHosts={prefs.popupAllowHosts}
                    popupBlockHosts={prefs.popupBlockHosts}
                    redirectBlockHosts={prefs.redirectBlockHosts}
                    redirectAllowPairs={prefs.redirectAllowPairs}
                    blockThirdPartyCookies={prefs.blockThirdPartyCookies && !isOpenedUp(t.id)}
                    crossSiteAllowHosts={crossSiteHosts(t.id, prefs.privateBrowsing && !signInForTab(t.id), prefs.crossSiteAllowHosts)}
                    httpsFirst={prefs.httpsFirst}
                    globalPrivacyControl={prefs.globalPrivacyControl}
                    pullToRefresh
                    refreshColor={colors.accent}
                    refreshBackground={dark ? colors.surfaceRaised : colors.surface}
                    appDark={dark}
                    darkPages={prefs.darkPages && dark}
                    handlers={handlers}
                    register={registerView}
                  />
                );
              })
          : null}
        {/* A neighbour that is asleep or blank has no page to show mid-swipe, so a placeholder stands in. */}
        {isOwner
          ? [prevTab, nextTab].map((t) =>
              t && (t.state !== 'live' || isBlank(t)) ? (
                <TabPlaceholder key={`placeholder-${t.id}`} tab={t} slot={slotOf(t.id)} offset={swipeX} pageWidth={pageWidth} />
              ) : null,
            )
          : null}
        {/* A blank tab's page is the start page; it moves with the swipe like any other page. The slot stays mounted so
            it changes in the same commit as the tab views; without a start page it is hidden and takes no touches. */}
        <PageSlot slot={hasPage ? 'hidden' : 'active'} offset={swipeX} pageWidth={pageWidth} pointerEvents={hasPage ? 'none' : 'auto'}>
          {!hasPage ? (
            <StartPage
              privateMode={prefs.privateBrowsing}
              onOpen={(url, o) => {
                haptic('tap');
                if (o?.newTab) openTabChecked({ url });
                else go(url);
              }}
            />
          ) : null}
        </PageSlot>
        </View>
        {blockedPage && hasPage ? (
          <BlockedPage
            url={blockedPage.url}
            reason={blockedPage.reason}
            list={blockedPage.list}
            onGoBack={leaveBlockedPage}
            onOpenAnyway={openBlockedAnyway}
            onTryAgain={retryBlockedPage}
          />
        ) : null}
        {loadError && hasPage ? (
          <LoadErrorPage url={loadError.url} kind={loadError.kind} busy={data.loadRetrying} onTryAgain={retryLoadError} onGoBack={leaveLoadError} />
        ) : null}
        {visitExempt && hasPage && !blockedPage ? (
          <View style={[styles.visitNote, { bottom: spacing.md + foundButtonHeight + spacing.sm }]}>
            <Banner tone="neutral" title={pageMenuCopy.visitOff} actionLabel={pageMenuCopy.visitOn} onAction={() => setVisitExempt(false)} />
          </View>
        ) : null}
        {data.crashed ? (
          <View style={styles.crashed}>
            <EmptyBlock
              icon="warning"
              error
              title={empty.browser.crashed.title}
              primary={{
                label: pageMenuCopy.reload,
                onPress: () => {
                  haptic('tap');
                  patch(activeId, (d) => void (d.crashed = false));
                  view()?.reload();
                },
              }}
            />
          </View>
        ) : null}
        {hasPage && !pageCovered ? (
          <View style={styles.overlay} pointerEvents="box-none">
            <FilesButton
              found={foundCount}
              pageUrl={page?.url ?? ''}
              showButton={prefs.showFilesButton && prefs.toolbarShortcut !== 'found'}
              spot={prefs.filesButtonSpot}
              onMove={(filesButtonSpot) => updateBrowserPrefs({ filesButtonSpot })}
              onOpen={() => setTrayOpen(true)}
              hint={hintShown ? foundHintText(foundCount) : null}
            />
          </View>
        ) : null}
        {/* After the Found button, which can sit in the same corner, so Dismiss is always on top. */}
        {data.refused && !pageCovered ? (
          <View style={styles.floating}>
            <Banner
              tone="warning"
              title={data.refused === 'ssl' ? banners.browser.sslRefused.title : banners.browser.localRefused.title}
              body={data.refused === 'ssl' ? banners.browser.sslRefused.body : banners.browser.localRefused.body}
              onDismiss={() => patch(activeId, (d) => void (d.refused = null))}
              floating
            />
          </View>
        ) : null}
        </View>
        {editing ? (
          <HistorySuggestions
            text={draft}
            skip={page?.url || tab?.url || ''}
            pageTitle={page?.title}
            pageUrl={hasPage ? page?.url || tab?.url || '' : ''}
            copied={copied}
            onPick={(u) => {
              haptic('tap');
              leaveEditing();
              go(u);
            }}
            onFill={fillAddress}
            onCopy={copyQuiet}
            onShare={(u) => {
              Share.share({ message: u }).catch(() => {});
            }}
            onEdit={() => fillAddress(fullUrlRef.current)}
          />
        ) : null}
      </View>

      <View collapsable={false} {...behindSwitcher}>
      {isOwner ? <PasswordDock fill={pageCovered || !hasPage ? undefined : data.passwordFill} charge={pageCovered || !hasPage ? undefined : data.passwordCharge} onLeft={() => patch(activeId, (d) => void (d.passwordCharge = undefined))} focused={focused} visible={focused && !editing && !switcherOpen} /> : null}
      {isOwner && group && tabsState ? (
        <GroupStrip
          group={group}
          seamless={prefs.toolbarPosition === 'bottom'}
          tabs={strip}
          showIcons={prefs.showSiteIcons}
          icons={stripIcons}
          activeButtonRef={stripButtonRef}
          onClose={(id) => {
            const current = tabs.ref.current;
            if (!current || current.activeId !== id || activeGroup(current)?.id !== group.id) return;
            closeWithUndo([id]);
            returnFocusTo({ get current() { return stripButtonRef.current ?? tabButtonRef.current; } });
          }}
          activeId={activeId}
          onSelect={(id) => {
            if (!prefs.hideTabPreviews) void view()?.picturePage();
            selectTab(id);
          }}
          onOpenGroup={() => {
            setSwitcherGroup(group.id);
            openSwitcher();
          }}
          onNewTab={() => newTabIn(group.id)}
        />
      ) : null}
      {prefs.toolbarPosition === 'bottom' && !editing && !findOpen ? toolbar : null}
      {isOwner && sessionPage?.phase === 'taken' ? <SessionTray id={sessionPage.id} onBack={() => backToDownload(sessionPage.id)} /> : null}
      {isOwner && activeSignInSite && !sessionDownloadOf(activeId) ? <SignInBar privateOn={prefs.privateBrowsing} busy={signInBusy} onDone={() => void finishSignIn(activeSignInSite)} /> : null}
      </View>

      <FoundWatcher pageUrl={page?.url} listOpen={trayOpen} />
      <FoundTray key={page?.documentId ?? activeId} tab={activeId} mediaDiagnostics={canExplainMedia} visible={trayOpen} items={found} playingIds={playing} refused={data.refusedDevices} userAgent={page?.userAgent ?? ''} onRemove={removeOne} onClear={clearAll} onOpenTransfer={(id) => { setTrayOpen(false); afterDownloadSheet(() => openTransfer(id)); }} onScanAgain={scanAgain} allImages={allImages} onAllImages={showAllImages} onRemoveMany={removeMany} onDownloadSelected={openBatch} onQueueSelected={queueSelected} note={trayNote} onNoteEnd={endNote} onNoteAction={actNote} onNoteDismiss={dismissNote} onNoteSeen={noteSeen} undo={undo} onUndo={undoDismiss} onUndoDismiss={hideUndo} onClose={() => closeDownloadSheet(() => setTrayOpen(false))} onPick={pickFile} onPickStream={pickTrayStream} />
      <BatchSheet items={batchItems} page={page ? { url: page.url, title: page.title, userAgent: page.userAgent } : null} onClose={() => closeDownloadSheet(() => setBatchItems(null))} names={retryNames} onStart={(items, queued, names, to, accepted) => {
        if (batchVisit.current?.()) afterDownloadSheet(() => void runBatchFor(items, queued, names, to, retryAllowed, accepted));
      }} />
      <FoundDownloadSheet target={target} onClose={() => closeDownloadSheet(() => setTarget(null))} onStream={(t, kind, allowLan) => {
        if (targetVisit.current?.() !== true) {
          setTarget(null);
          return;
        }
        setTarget(null);
        afterDownloadSheet(() => openStreamFor(t.url, kind, { pageUrl: t.pageUrl, pageTitle: t.pageTitle ?? '', referer: t.referer, noReferer: t.noReferer, userAgent: t.userAgent, isPrivate: t.isPrivate, session: t.session, allowLan }));
      }} onView={openTransfer} relink={relink.target} onRelinkDone={relink.end} />

      <StreamSheet
        mediaDiagnostics={streamItem?.diagnosticTab === activeId && canExplainMedia}
        allowLivePlayback={canPlayLive}
        item={streamItem}
        pageTitle={streamItem?.page?.title}
        pageUrl={streamItem?.page?.url}
        userAgent={streamItem?.page?.userAgent}
        pageLeft={streamItem?.pageLeft}
        allowLan={streamItem?.allowLan}
        relink={relink.target}
        onRelinkDone={relink.end}
        onView={openTransfer}
        onClose={() => setStreamItem(null)}
        onCopyLink={copyQuiet}
      />

      <LinkMenu
        target={linkTarget}
        onClose={() => closeDownloadSheet(() => setLinkTarget(null))}
        openInTab={openLinkInTab}
        // Hidden on a sign-in tab, and on a normal tab while private browsing is on: its tabs could never share a group.
        openInGroup={tab && !signInForTab(tab.id) && (tab.private === true) === prefs.privateBrowsing ? openLinkInGroup : undefined}
        download={(url) => afterDownloadSheet((current) => downloadLink(url, current))}
        addTorrent={(uri) => afterDownloadSheet(() => toAddTorrent(uri))}
        notify={notify}
      />
      <MediaMenu
        hit={mediaHit}
        onClose={() => closeDownloadSheet(() => setMediaHit(null))}
        onSave={(_h, u) => afterDownloadSheet((current) => downloadLink(u, current))}
        onStream={(hit, url, kind) => afterDownloadSheet(() => streamFromHit(hit, url, kind))}
        onOpenNewTab={(u) => openLinkInTab(u, false)}
        onCopy={(u) => afterSheetCloses(() => void copy(u))}
        onShare={(u) => {
          Share.share({ message: u }).catch(() => {});
        }}
        onShowFound={() => afterDownloadSheet(() => setTrayOpen(true))}
        onDownloadPage={(u) => afterDownloadSheet(() => router.push({ pathname: '/add-download', params: { url: u, foundOn: page?.url ?? '', ...privateParam(page?.private) } }))}
        onLinkOptions={(href) => afterDownloadSheet(() => setLinkTarget({ kind: 'link', url: href, imageUrl: null, text: null }))}
      />
      <PopupCard prompt={prompt} onAllowOnce={popupOpen} onBlock={popupBlock} onAlwaysAllow={popupAlways} onDismiss={popupDismiss} />

      <Sheet visible={menuOpen} onClose={() => setMenuOpen(false)} title={menuSection === 'root' ? (hasPage ? historyCopy.menuTitlePage : historyCopy.menuTitleBlank) : bc.menu[menuSection]} hideTitle={menuSection === 'root'} onBack={() => {
        if (menuSection === 'root') return false;
        setMenuSection('root');
        return true;
      }}>
        {menuSection !== 'root' ? <ListRow icon="back" title={bc.address.back} onPress={() => setMenuSection('root')} /> : null}
        {menuSection === 'root' ? (<>
        <IconActionRow
          actions={[
            {
              key: 'bookmark',
              icon: 'bookmark',
              label: pageMenuCopy.bookmark,
              active: !!savedHere,
              disabled: !isWebPage,
              // Unsaved: save it. Saved: open the edit sheet (rename, move, remove). A long press does the same.
              onPress: () => {
                haptic('select');
                setMenuOpen(false);
                if (savedHere) afterSheetCloses(() => setBookmarkEditOpen(true));
                else addWithNotice(pageUrl, pageTitle, showNotice, { onChooseFolder: () => setFolderFor({ url: pageUrl, title: pageTitle }) });
              },
              onLongPress: () => {
                if (!savedHere) return;
                haptic('select');
                setMenuOpen(false);
                afterSheetCloses(() => setBookmarkEditOpen(true));
              },
            },
            {
              key: 'reload',
              icon: loading ? 'stop' : 'retry',
              label: loading ? pageMenuCopy.stop : pageMenuCopy.reload,
              disabled: !hasPage,
              onPress: () => {
                setMenuOpen(false);
                reloadOrStop();
              },
            },
            {
              key: 'share',
              icon: 'share',
              label: pageMenuCopy.share,
              disabled: !isWebPage,
              onPress: () => {
                setMenuOpen(false);
                Share.share({ message: pageUrl, title: pageTitle }).catch(() => {});
              },
            },
            // The same switch as "Blocking on this site" in Site settings: lit while ads are blocked here.
            {
              key: 'ads',
              icon: 'shield',
              label: pageMenuCopy.blockAds,
              active: prefs.adBlock && blockingHere.on,
              disabled: !(pageHost && isWebPage && prefs.adBlock),
              onPress: toggleAdsFromMenu,
            },
            {
              key: 'files',
              icon: 'download',
              label: pageMenuCopy.files(foundCount),
              disabled: !hasPage,
              onPress: () => {
                haptic('select');
                setMenuOpen(false);
                afterSheetCloses(() => setTrayOpen(true));
              },
            },
          ]}
        />
        {hasPage ? (
          <>
            {/* Forward is rarely needed, so it is a row, and only when there is a page to go forward to. */}
            {page?.canGoForward ? (
              <ListRow
                icon="forward"
                title={pageMenuCopy.forward}
                onPress={() => {
                  setMenuOpen(false);
                  patch(activeId, (d) => { d.blockedRedirects = undefined; });
                  view()?.goForward();
                }}
              />
            ) : null}
            <ListRow icon="search" title={findCopy.menuRow} onPress={openFind} />
            <ListRow
              icon="interface"
              title={pageMenuCopy.desktopSite}
              accessory={<Toggle value={desktop} onValueChange={setDesktop} accessibilityLabel={pageMenuCopy.desktopSite} />}
            />
          </>
        ) : null}
        {page?.canGoBack ? <ListRow icon="back" title={bc.address.back} onPress={() => {
          setMenuOpen(false);
          patch(activeId, (d) => { d.blockedRedirects = undefined; });
          view()?.goBack();
        }} /> : null}
        <ListRow icon="browser" title={bc.toolbar.home} onPress={() => { setMenuOpen(false); blankTab(activeId); }} />
        <ListRow icon="plus" title={bc.toolbar.newTab} onPress={() => { setMenuOpen(false); newTab(); }} />
        {hasPage ? <ListRow icon="file-doc" title={bc.menu.tools} onPress={() => setMenuSection('tools')} /> : null}
        {hasPage ? <ListRow icon="shield" title={bc.menu.site} onPress={() => setMenuSection('site')} /> : null}
        <ListRow icon="bookmark" title={bc.menu.library} onPress={() => setMenuSection('library')} />
        </>) : null}
        {menuSection === 'tools' && hasPage ? (<>
            <ListRow
              icon="file-doc"
              title={pageMenuCopy.savePdf}
              {...savePageRow({ webPage: isWebPage, loading, failed: !!data.blockedPage || !!data.loadError })}
              onPress={savePage}
            />
            {earlyProvider ? (
              <ListRow
                icon="file-video"
                title={earlyAllowed ? bc.earlyQuality.stop : bc.earlyQuality.start}
                subtitle={bc.earlyQuality.detail({ provider: earlyProvider })}
                onPress={() => {
                  setEarlySites(previous => {
                    const next = new Set(previous);
                    if (earlyAllowed) next.delete(earlyProvider);
                    else next.add(earlyProvider);
                    return next;
                  });
                  setMenuOpen(false);
                }}
              />
            ) : null}
          </>) : null}
        {menuSection === 'site' && hasPage ? (<>
            {cookieSwitch ? (
              <ListRow
                icon="browser"
                title={pageMenuCopy.siteCookies}
                subtitle={cookieSite ? pageMenuCopy.siteCookiesOn(cookieSite) : pageMenuCopy.siteCookiesOff}
                accessory={<Toggle value={!!cookieSite} onValueChange={toggleSiteCookiesFromMenu} accessibilityLabel={pageMenuCopy.siteCookies} />}
              />
            ) : null}
            {pageHost && isWebPage && prefs.adBlock && !allowedHere ? (
              <ListRow
                icon="shield"
                title={visitExempt ? pageMenuCopy.reloadWith : pageMenuCopy.reloadWithout}
                subtitle={visitExempt ? pageMenuCopy.reloadWithLine : pageMenuCopy.reloadWithoutLine}
                onPress={() => setVisitExempt(!visitExempt)}
              />
            ) : null}
            {pageHost ? (
              <ListRow
                icon="lock"
                title={pageMenuCopy.siteSettings}
                subtitle={siteSummary}
                onPress={() => {
                  setMenuOpen(false);
                  afterSheetCloses(() => setSiteOpen(true));
                }}
              />
            ) : null}
          </>
        ) : null}
        {menuSection === 'library' ? (<>
        <ListRow
          icon="bookmark"
          title={bookmarkCopy.menuRow}
          onPress={() => {
            setMenuOpen(false);
            router.push('/browser-bookmarks');
          }}
        />
        <ListRow
          icon="clock"
          title={historyCopy.menuRow}
          onPress={() => {
            setMenuOpen(false);
            router.push('/browser-history');
          }}
        />
        <ListRow
          icon="lock"
          title={passwordCopy.menuRow}
          onPress={() => {
            setMenuOpen(false);
            router.push('/settings/passwords' as never);
          }}
        />
        <ListRow
          icon="settings"
          title={pageMenuCopy.browserSettings}
          onPress={() => {
            setMenuOpen(false);
            router.push('/settings/browser');
          }}
        />
        {/* Opened on top of the tabs, the browser has no tab bar to leave by; in the Browser tab another tab does it. */}
        {inTab ? null : (
          <ListRow
            icon="close"
            title={pageMenuCopy.closeBrowser}
            onPress={() => {
              setMenuOpen(false);
              leave();
            }}
          />
        )}
        </>) : null}
      </Sheet>

      <SiteSettingsSheet
        visible={siteOpen}
        onClose={() => closeSiteSettings()}
        host={pageHost || hostOf(currentRedirects[0]?.sourceUrl ?? '')}
        secure={page?.url ? !!page.secure : undefined}
        tabId={activeId}
        blockedRedirects={currentRedirects}
        onOpenRedirect={openRedirect}
        onAllowRedirect={prefs.privateBrowsing ? undefined : (attempt) => openRedirect(attempt, true)}
        adBlockOn={prefs.adBlock}
        adsAllowed={allowedHere}
        visitExempt={visitExempt}
        adsBlockedCount={blocked}
        onToggleAds={toggleAds}
        onEndVisitExempt={() => {
          reloadAfterSiteSwitch.current = null;
          setSiteOpen(false);
          afterSheetCloses(() => setVisitExempt(false));
        }}
        cookieSite={cookieSite}
        onToggleCookies={cookieSwitch ? toggleSiteCookies : undefined}
        popupMode={popupSiteMode}
        onPopupMode={setPopupSite}
        popupsBlockedCount={popupsBlockedHere}
        redirectsBlocked={redirectsBlockedHere}
        onToggleRedirects={redirectHost ? setRedirectsBlocked : undefined}
        onClear={
          isWebPage
            ? () => {
                haptic('warn');
                closeSiteSettings(false);
                afterSheetCloses(() => setClearSiteOpen(true));
              }
            : undefined
        }
      />

      <Dialog
        visible={clearSiteOpen}
        onClose={() => setClearSiteOpen(false)}
        title={browserTabs.thisPage.clearSiteTitle}
        actions={
          <ButtonPair>
            <Button label={browserTabs.thisPage.clearSiteAction} variant="dangerFilled" fullWidth onPress={() => void clearSiteData()} />
            <Button label={decisionCopy.cancel.clearSite} variant="secondary" fullWidth onPress={() => setClearSiteOpen(false)} />
          </ButtonPair>
        }
      >
        <Text style={styles.dialogBody}>
          {browserTabs.thisPage.clearSiteBody(pageHost)}
          {browserTabs.thisPage.clearSiteLive}
          {(!prefs.privateBrowsing || activeSignInSite) && page?.url.startsWith('https://') ? browserTabs.thisPage.clearSiteSignIns : null}
        </Text>
      </Dialog>

      {switcherOpen && tabsState ? (
        <TabSwitcher
          key={prefs.privateBrowsing ? 'private' : 'regular'}
          onPrivateChange={modeChange.ask}
          state={tabsState}
          entries={switcherEntries(tabsState)}
          previewDocuments={previewDocuments}
          activeId={activeId}
          onSelect={selectTab}
          onClose={(id) => {
            const current = tabs.ref.current;
            if (current && getTab(current, id) === getTab(tabsState, id)) closeWithUndo([id]);
          }}
          onNewTab={(groupId, replacement) => newTabIn(groupId ?? null, replacement)}
          backRef={switcherBack}
          onCloseAll={(section, onUndo) => {
            if (tabs.ref.current !== tabsState) return;
            return closeWithUndo(section === 'groups' ? 'groups' : 'all', onUndo);
          }}
          onDismiss={closeSwitcher}
          initialGroup={switcherGroup}
          groups={groupActions}
          canGroup={(id) => !signInForTab(id)}
        />
      ) : null}
      <BookmarkSheet visible={bookmarkEditOpen} onClose={() => setBookmarkEditOpen(false)} url={page?.url ?? ''} title={page?.title ?? ''} />
      <BookmarkSheet visible={folderFor != null} onClose={() => setFolderFor(null)} url={folderFor?.url ?? ''} title={folderFor?.title ?? ''} />
      </>}
      {focused && <PrivateModeDialog />}
    </SafeAreaView>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: c.bg },
    // The header bar itself lives in AddressSwipe. This is the text field's wrapper, which takes touches only while editing.
    addressInput: { flex: 1, minWidth: 0, flexDirection: 'row' },
    address: {
      flex: 1,
      minWidth: touch.min,
      height: touch.min,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.borderStrong,
      borderRadius: radius.md,
    },
    // A fixed 16×16 box centred in the bar, so the tappable icon lines up with the shield and lock beside it.
    padlock: { width: 24, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    redirectControl: { width: 'auto', flexDirection: 'row', gap: spacing.xs, paddingHorizontal: spacing.xs },
    redirectLabel: { ...type.body, fontSize: type.size.xs, color: c.warning },
    savedIcon: { width: 16, height: 16, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
    addressEditing: { borderColor: c.focus },
    // While editing the bar is Back arrow, field, Clear: no tab count, no menu.
    editBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.xs, paddingRight: spacing.md, minHeight: 56 },
    clearButton: { width: touch.min, height: touch.min, marginRight: -spacing.md, alignItems: 'center', justifyContent: 'center' },
    input: { fontSize: type.size.md, paddingVertical: 0 },
    tabButton: { width: touch.min, height: touch.min, alignItems: 'center', justifyContent: 'center' },
    tabBox: {
      paddingHorizontal: 6, // design-exception: count pill inside the 44 px tab glyph
      paddingVertical: 2,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      borderWidth: 2,
      borderColor: c.textMuted,
    },
    shortcutCount: { position: 'absolute', right: 0, top: 0, ...type.monoBold, fontSize: type.size.xs, color: c.text, backgroundColor: c.bg },
    privateTabMark: { position: 'absolute', right: -8, top: -8, backgroundColor: c.bg },
    tabCount: { ...type.monoBold, fontSize: type.size.xs, lineHeight: 16, color: c.text },
    progress: { height: 3, overflow: 'hidden' },
    dialogBody: { ...type.body, color: c.textMuted },
    body: { flex: 1 },
    web: { flex: 1 },
    layer: { ...StyleSheet.absoluteFill },
    floating: { position: 'absolute', left: spacing.md, right: spacing.md, top: spacing.md },
    // "Blocking is off for this visit": above the Found button, which sits at the bottom right.
    visitNote: { position: 'absolute', left: spacing.md, right: spacing.md },
    crashed: { ...StyleSheet.absoluteFill, backgroundColor: c.bg, justifyContent: 'center' },
    // The page area the Found button can be dragged around. The body already ends below the address bar, at the tab bar
    // and above the keyboard, so the button can never cover them.
    overlay: { ...StyleSheet.absoluteFill },
    relinkBanner: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  });
