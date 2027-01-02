import { haptic } from '../../constants/haptics';
import React, { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Dimensions, ScrollView, StyleSheet, Text, View, findNodeHandle, useWindowDimensions, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEngineActions, useEngineFact, useTorrentIds } from '../../context/EngineContext';
import { useSettings } from '../../context/SettingsContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, radius, spacing, touch, type } from '../../constants/theme';
import { PixelIcon } from '../../components/PixelIcon';
import { Button, ButtonPair, Chip, EmptyBlock, IconButton, PressableScale, Screen, EDGES_NO_BOTTOM, SectionHeader, Sheet, TextField, type TextFieldRef } from '../../components/ui';
import { useListsVersion } from '../../utils/lists/hooks';
import { getListsVersion } from '../../utils/lists/store';
import { afterListEdit, subscribeListEdits } from '../../components/search/listEdits';
import { readLists } from '../../utils/prefs/sourceLists';
import { canWatchSources, listSources, searchCategories, sourceKey, type SourceList } from '../../utils/search/sourceLists';
import { enabledWebIds, getWebSources, useWebSources } from '../../utils/prefs/webSources';
import { NamedChoices } from '../../components/search/NamedChoices';
import { fileLabel, kindCounts, matchesKind, RESULT_LABEL, type ResultKind } from '../../components/search/resultKinds';
import { WebsiteSearch } from '../../components/search/WebsiteSearch';
import { ResultRow } from '../../components/search/ResultRow';
import { SKELETON_FIRST_COUNT, SKELETON_MORE_COUNT, SkeletonRows } from '../../components/search/SkeletonRows';
import { seenRowCount, stableOrder } from '../../components/search/stableOrder';
import { prefetchAllowed } from '../../components/search/prefetch';
import { magnetHash, metadataPrefetch } from '../../components/search/metadataCache';
import { infoHashFromMagnet } from '../../utils/search/magnet';
import { noteAddedFrom } from '../../utils/search/addedFrom';
import { DEBRID_SERVICES, useDebridAccounts, usableServices } from '../../utils/debridAccounts';
import { debridOn, effectiveDefault, peerReadAllowed, unusableDefault } from '../../utils/debridAdd';
import { useTabPrefs } from '../../components/tabs/tabPrefsStore';
import { UntilOpened } from '../../components/tabs/UntilOpened';
import { useOpenFeeds } from '../../components/tabs/useOpenFeeds';
import { SORT_LABEL, SortFilterSheet, type SortKey } from '../../components/search/SortFilterSheet';
import { FollowSheet } from '../../components/search/FollowSheet';
import { followRuleFromResult, type FollowTarget } from '../../utils/follow';
import { addErrorNotice, addErrorSnackbar, noticeLine } from '../../utils/addErrorNotice';
import { buildExtraProviders, loadExtraProviders } from '../../components/search/extra';
import { CATEGORY_LABEL, formatAge, providerMap } from '../../components/search/meta';
import { riskySources } from '../../utils/search/safety';
import { addRecentSearch, clearRecentSearches, getSearchPrefs, removeRecentSearch, useSearchPrefs } from '../../utils/prefs/search';
import { PROVIDERS, applySearchRetries, availableCategories, canPrefetchSearch, canShareSearchResult, directAddRoute, eligibleProviders, rerunProvider, resolveResult, resolveSearchShareResult, searchAll, searchPrefetchSource, selectResolvedResult, selectSearchShareLink, sortResults, type RunOutcome } from '../../utils/search/aggregate';
import { CloudflareSolverSheet } from '../../components/search/CloudflareSolverSheet';
import { asRefused, isRefusal, nextNeedsCheck, resultsSummary, shouldShowFixHint, sourcesLine, tallySources, unansweredSources } from '../../utils/search/answered';
import { checkPage, nextToFix, notePassed, refusalKey, refusesAfterCheck, searchAddress, stillRefused } from '../../utils/search/siteCheck';
import { useRefusalsVersion } from '../../components/search/useRefusals';
import { formatAgeLong } from '../../utils/search/age';
import { CATEGORY_ORDER, type Category, type MergedResult, type SearchUpdate, type SourceStatus } from '../../utils/search/types';
import { ResultPreviewSheet } from '../../components/search/ResultPreviewSheet';
import { UnansweredSheet } from '../../components/search/UnansweredSheet';
import { passesResultFilter } from '../../components/search/sharing';
import { hasSizeFilter, type SizeFilter } from '../../components/search/sizeRange';
import { SizeFilterChip } from '../../components/search/SizeFilterChip';
import { SEARCH_ADD_SOURCES, SEARCH_TURN_ON_MORE, empty, notices, refusedSourceCopy, watchCopy } from '../../constants/copy';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';
import { countOffSources } from '../../utils/search/offSources';
import { addWatchToStore } from '../../utils/watch/store';
import { Reveal } from '../../components/motion';
import { openBrowser } from '../../utils/browser/openBrowser';
import { noteOrigin } from '../../utils/stats/sourceStore';
import { decisionCopy } from '../../constants/decisionCopy';

interface SearchFilters {
  kind: ResultKind;
  list: SourceList | null;
  category: Category;
  source: string | null;
  sort: SortKey;
  size: SizeFilter;
  hideDead: boolean;
}

const DEFAULT_FILTERS: SearchFilters = { kind: 'all', list: null, category: 'all', source: null, sort: 'best', size: {}, hideDead: true };
const DEBOUNCE_MS = 400;
const MIN_QUERY = 2;
/** The top row must hold its place this long, while sources still answer, before its file list is read. */
const PREFETCH_STABLE_MS = 1500;
/** After every source answered, a short pause so the read never competes with the last render. */
const PREFETCH_SETTLED_MS = 300;

const keyOfResult = (r: MergedResult) => r.infoHash;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const announce = (text: string) => AccessibilityInfo.announceForAccessibility(text);
/** Moves screen reader focus to a view after a beat, once the view it replaces has gone. */
function focusView(node: unknown, delay = 100) {
  setTimeout(() => {
    const tag = node ? findNodeHandle(node as never) : null;
    if (tag) AccessibilityInfo.setAccessibilityFocus(tag);
  }, delay);
}

/** The one item in the list that is not a result: "N sources need a quick check", and the sources that still refuse. */
interface FixHintItem {
  fixHint: true;
}
type ListItem = MergedResult | FixHintItem;
const FIX_AFTER = 3;

/** Built before it is opened (PrepareTabs), so it waits for that; from then on a search goes on while another tab is open. */
export default function SearchTab() {
  return (
    <UntilOpened>
      <SearchScreen />
    </UntilOpened>
  );
}

// Settings and signed lists can change before React runs the previous effect's cleanup.
function sourcesChanged(key: string): boolean {
  return sourceKey(getSearchPrefs(), getWebSources(), getListsVersion()) !== key;
}

function SearchScreen() {
  const { colors } = useTheme();
  const { fontScale, width } = useWindowDimensions();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { settings } = useSettings();
  const [prefs, updatePrefs] = useSearchPrefs();

  const [sortOpen, setSortOpen] = useState(false);
  const [activeList, setActiveList] = useState<SourceList | null>(null);
  const savedWeb = useWebSources();
  const listsVersion = useListsVersion();
  const providerKey = useMemo(() => sourceKey(prefs, savedWeb, listsVersion), [prefs, savedWeb, listsVersion]);
  const [input, setInput] = useState({ text: '', authorized: providerKey, fromWatch: false });
  const query = input.text;
  const setQuery = (text: string) => setInput({ text, authorized: providerKey, fromWatch: false });
  const needsSubmit = query.trim().length >= MIN_QUERY && input.authorized !== providerKey;
  const webSources = useMemo(() => input.fromWatch ? [] : savedWeb, [input.fromWatch, savedWeb]);
  // An optional `q` route param (from assistant links) prefills the query once, then is cleared.
  // The search effect below runs on the trimmed query, so setting it starts the search.
  // `c` (a category) comes with it from a Watch notification.
  const { q: qParam, c: cParam } = useLocalSearchParams<{ q?: string; c?: string }>();
  useEffect(() => {
    if (typeof qParam !== 'string' || !qParam.trim()) return;
    setSortOpen(false);
    setResultKind('all');
    if (cParam === 'adult' && !prefs.adult) {
      setQuery('');
      router.setParams({ q: undefined, c: undefined });
      return;
    }
    const fromWatch = typeof cParam === 'string' && (CATEGORY_ORDER as string[]).includes(cParam);
    setInput({ text: qParam, authorized: providerKey, fromWatch });
    if (fromWatch) {
      setActiveList(null);
      setSizeFilter({});
      setSourceFilter(null);
      updatePrefs({ lastCategory: cParam as Category });
    }
    router.setParams({ q: undefined, c: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qParam, router]);
  const [searching, setSearching] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [update, setUpdate] = useState<SearchUpdate | null>(null);
  const latestUpdate = useRef<SearchUpdate | null>(null);
  const originalUpdate = useRef<SearchUpdate | null>(null);
  const retryOutcomes = useRef(new Map<string, RunOutcome>());
  const prefetchOwner = useRef<{ lookupHash: string; resultHash: string } | null>(null);
  const publishUpdate = useCallback((next: SearchUpdate | null) => {
    latestUpdate.current = next;
    const owner = prefetchOwner.current;
    if (next && !canPrefetchSearch(next)) {
      metadataPrefetch.retireSearchReads();
    } else if (owner && metadataPrefetch.runningHash === owner.lookupHash) {
      const winner = next?.results.find((row) => row.infoHash === owner.resultHash);
      metadataPrefetch.cancelIfSourceChanged(
        owner.lookupHash, searchPrefetchSource(next, winner) ?? undefined,
      );
    }
    setUpdate(next);
  }, []);
  const currentResult = useCallback((infoHash: string) =>
    latestUpdate.current?.results.find((row) => row.infoHash === infoHash), []);
  const [failed, setFailed] = useState(false);
  const [resultKind, setResultKind] = useState<ResultKind>('all');
  const [sortFirst, setSortFirst] = useState(false);
  const [sourceFilter, setSourceFilter] = useState<string | null>(null);
  const category = prefs.lastCategory === 'adult' && !prefs.adult ? 'all' : prefs.lastCategory;
  const hideNoShare = prefs.hideDead;
  const [sizeFilter, setSizeFilter] = useState<SizeFilter>({});
  const [draft, setDraft] = useState(DEFAULT_FILTERS);
  const scopeChanged = draft.list?.name !== activeList?.name || draft.category !== category;
  const [savedLists, setSavedLists] = useState<SourceList[] | null>([]);
  const openFilters = (fromSort = false) => {
    setSortFirst(fromSort);
    inputRef.current?.blur();
    setSavedLists(readLists());
    setDraft({ kind: resultKind, list: activeList, category, sort: prefs.sort, size: sizeFilter, source: sourceFilter, hideDead: hideNoShare });
    setSortOpen(true);
  };
  const applyFilters = () => {
    setResultKind(draft.kind);
    setActiveList(draft.list);
    setSizeFilter(draft.size);
    setSourceFilter(scopeChanged ? null : draft.source);
    updatePrefs({ lastCategory: draft.category, sort: draft.sort, hideDead: draft.hideDead });
    setRankTick(n => n + 1);
    setSortOpen(false);
  };
  const listEdited = useEffectEvent((previous: string, next: SourceList | null) => {
    const change = afterListEdit(activeList, previous, next, input);
    if (!change) return;
    setInput(change.input);
    setActiveList(change.list);
    setSortOpen(false);
  });
  useEffect(() => subscribeListEdits(listEdited), []);
  const [previewHash, setPreviewHash] = useState<string | null>(null);
  const previewIntent = useRef<{ hash: string } | null>(null);
  const openPreview = useCallback((hash: string | null) => {
    previewIntent.current = hash === null ? null : { hash };
    setPreviewHash(hash);
  }, []);
  // Closing keeps the last key: a new one would take the sheet away before it can slide out.
  const previewKey = useRef(previewHash);
  if (previewHash) previewKey.current = previewHash;
  const preview = previewHash ? update?.results.find((row) => row.infoHash === previewHash) ?? null : null;
  const [recents, setRecents] = useState<string[]>(() => prefs.recents);
  // Adds in flight: each row with its add under way shows a spinner, however many are running.
  const [busyHashes, setBusyHashes] = useState<Set<string>>(() => new Set());
  const setBusy = useCallback((hash: string, on: boolean) => {
    setBusyHashes((prev) => {
      if (prev.has(hash) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(hash);
      else next.delete(hash);
      return next;
    });
  }, []);
  const [retryTick, setRetryTick] = useState(0);
  const [confirm, setConfirm] = useState<{ result: MergedResult; reason: string } | null>(null);
  // The source whose check is open, and the page it opens on: kept from the tap, so a late answer never reloads it.
  const [solving, setSolving] = useState<{ id: string; page: string } | null>(null);
  // The sources one tap on Fix has opened, while the user works through them: after one check, the next opens, each once.
  const fixRun = useRef<Set<string> | null>(null);
  // Lines about a source that still refuses, closed by the user, by source and address. They stay away as long as the
  // refusal is remembered.
  const [hiddenRefusals, setHiddenRefusals] = useState<ReadonlySet<string>>(() => new Set());
  const refusalsVersion = useRefusalsVersion();
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<TextFieldRef>(null);
  const filterBtnRef = useRef<any>(null);
  const resultSortRef = useRef<any>(null);
  const sortBtnRef = useMemo(() => ({
    get current() { return (sortFirst && resultSortRef.current) || filterBtnRef.current; },
  }), [sortFirst]);
  const fixBtnRef = useRef<any>(null);
  const recentRows = useRef(new Map<string, any>());
  // Per search (request id): which spoken updates have been made, so each is said once.
  const spoken = useRef({ start: 0, end: 0, fix: 0 });
  // The Fix banner animates in only the first time it shows in a search, not each time a list row is recycled.
  const fixSeen = useRef(0);
  const tabs = useTabPrefs();
  const browserTabShown = !tabs.hidden.includes('browse');
  const [following, setFollowing] = useState<FollowTarget | null>(null);
  const followCache = useRef(new Map<string, FollowTarget | null>());
  const { showNotice } = useEngineActions();
  const tabFocused = useIsFocused();
  const tabFocusedRef = useRef(tabFocused);
  tabFocusedRef.current = tabFocused;
  const reqId = useRef(0);
  const controller = useRef<AbortController | null>(null);
  // Stable order while sources answer (components/search/stableOrder.ts): the keys last shown, and
  // how far down the user has seen (bottom edge of the screen, in px of list content).
  const shownKeys = useRef<string[]>([]);
  const viewportH = useRef(0);
  // Before the list is measured, the window height stands in (more rows pinned, never fewer).
  const highWater = useRef(Dimensions.get('window').height);
  // Bumped when the user picks a sort (even the same one): rank every row again from the top.
  const [rankTick, setRankTick] = useState(0);

  const trimmed = query.trim();
  const providers = useMemo(() => providerMap(prefs, savedWeb), [prefs, savedWeb, listsVersion]);

  const extra = useMemo(() => buildExtraProviders(prefs.torznab, webSources), [prefs.torznab, webSources]);
  const enabled = useMemo(() => [...prefs.enabled, ...enabledWebIds(webSources)], [prefs.enabled, webSources]);
  const engPrefs = useMemo(() => ({ ...prefs, enabled, extraProviders: extra }), [prefs, enabled, extra]);

  // Discard proposals based on old source permissions.
  useEffect(() => setSortOpen(false), [providerKey]);
  const categories = useMemo(() => searchCategories(availableCategories(engPrefs), category), [engPrefs, category, listsVersion]);

  // Keep the category when switching lists. A disjoint choice must not silently search All.
  const eligible = useMemo(() => eligibleProviders(category, {
    ...engPrefs, enabled: listSources(enabled, activeList),
  }), [category, engPrefs, enabled, activeList, listsVersion]);
  const scopeKey = useMemo(() => JSON.stringify([activeList, providerKey, input.fromWatch]), [activeList, providerKey, input.fromWatch]);
  const background = useMemo(() => eligibleProviders(category, {
    ...prefs, adult: false, extraProviders: buildExtraProviders(prefs.torznab),
  }), [prefs, category, listsVersion]);
  const watchable = resultKind === 'all' && !needsSubmit && canWatchSources(activeList, eligible, category, background);

  // Hiding unseeded torrents may re-fetch the same search. Keep the selected result source on that refresh.
  useEffect(() => setSourceFilter(null), [trimmed, category, scopeKey]);

  // Anything that changes what a search asks for restarts it. Sort and recents do not.
  const searchKey = useMemo(() => JSON.stringify([prefs.enabled, prefs.useFor, prefs.mirrorOverride, prefs.adult, prefs.adultInAll, prefs.waitSeconds, prefs.limit, prefs.hideDead, prefs.trustedUploadersOnly, prefs.torznab]), [prefs]);

  useEffect(() => {
    reqId.current += 1;
    const mine = reqId.current;
    shownKeys.current = [];
    highWater.current = viewportH.current || Dimensions.get('window').height;
    originalUpdate.current = null;
    retryOutcomes.current.clear();
    publishUpdate(null);
    setFailed(false);
    setStopped(false);
    if (needsSubmit || trimmed.length < MIN_QUERY) {
      // Reverting settings must not reactivate a query the user has not resubmitted.
      if (needsSubmit) setInput(prev => prev.authorized ? { ...prev, authorized: '' } : prev);
      setSearching(false);
      return;
    }
    setSearching(true);
    const ctl = new AbortController();
    controller.current = ctl;
    const debounce = setTimeout(() => {
      if (ctl.signal.aborted || sourcesChanged(providerKey)) return;
      if (spoken.current.start !== mine) {
        spoken.current.start = mine;
        announce(discoveryCopy.search.searchingCount(eligible.length));
      }
      const current = prefs;
      loadExtraProviders(current.torznab, undefined, webSources).then((extraProviders) =>
        ctl.signal.aborted || sourcesChanged(providerKey) ? undefined : searchAll(trimmed, category, {
          ...current,
          enabled: listSources([...current.enabled, ...enabledWebIds(webSources)], activeList),
          extraProviders,
          signal: ctl.signal,
          onUpdate: (u: SearchUpdate) => {
            if (reqId.current !== mine || sourcesChanged(providerKey)) return;
            originalUpdate.current = u;
            publishUpdate(applySearchRetries(u, retryOutcomes.current, enabled, current.hideDead));
            if (u.done) setSearching(false);
          },
        }),
      ).then(
        () => {
          if (reqId.current === mine) setSearching(false);
        },
        () => {
          if (reqId.current !== mine || ctl.signal.aborted) return;
          setFailed(true);
          setSearching(false);
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(debounce);
      ctl.abort();
    };
    // searchKey stands in for the prefs fields a search depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, category, retryTick, searchKey, scopeKey, needsSubmit, publishUpdate]);

  // Remember which sources sat behind a check, so Settings and the header dot can say so after the search is gone.
  useEffect(() => {
    if (!update?.done) return;
    const prev = getSearchPrefs().needsCheck;
    const next = nextNeedsCheck(prev, update.sources);
    if (next.length !== prev.length || next.some((id, i) => id !== prev[i])) updatePrefs({ needsCheck: next });
  }, [update, updatePrefs]);

  const stop = useCallback(() => {
    reqId.current += 1;
    controller.current?.abort();
    setSearching(false);
    setStopped(true);
  }, []);

  const remember = useCallback((q: string) => {
    if (q.trim().length >= MIN_QUERY) setRecents(addRecentSearch(q));
  }, []);

  const inList = useTorrentIds();
  // Magnets fetched for Add from a detail page, by info hash.
  const resolvedMagnets = useRef(new Map<string, string>());
  // A row shows as added only once the torrent is in Transfers, never while its Add torrent screen is still open.
  const isAdded = useCallback((infoHash: string) => {
    if (inList.has(infoHash.toLowerCase())) return true;
    // A result whose magnet sits on its detail page carries a stand-in key: its real hash is in the magnet read for it.
    const magnet = resolvedMagnets.current.get(infoHash);
    const real = magnet ? infoHashFromMagnet(magnet) : null;
    return real ? inList.has(real.toLowerCase()) : false;
  }, [inList]);
  const getShareLink = useCallback(async (signal: AbortSignal): Promise<() => string | null> => {
    const intent = previewIntent.current;
    const request = reqId.current;
    const r = previewHash ? currentResult(previewHash) : undefined;
    if (signal.aborted || !tabFocusedRef.current || intent?.hash !== previewHash ||
        !canShareSearchResult(latestUpdate.current, r)) return () => null;
    const ready = r.magnet || r.directUrl ? r : await resolveSearchShareResult(r, signal);
    if (!ready) return () => null;
    return () => {
      if (signal.aborted || !tabFocusedRef.current || previewIntent.current !== intent || reqId.current !== request) return null;
      return selectSearchShareLink(ready, currentResult(r.infoHash), r, latestUpdate.current);
    };
  }, [currentResult, previewHash]);

  // Adds still reading their link, by row, and when an add screen was last opened: a second tap while it slides in must
  // not open another. Coming back to this tab lets adds through at once, and so does a second passing if no screen came.
  const opening = useRef(new Set<string>());
  const leftAt = useRef(0);
  const leaving = () => Date.now() - leftAt.current < 1000;
  useEffect(() => {
    if (tabFocused) leftAt.current = 0;
  }, [tabFocused]);
  // Every torrent from Search goes through Add torrent: files, folder and options are chosen there, and it holds the
  // free-space, mobile-data, subtitle, already-in-Transfers and stopped-engine checks. Back from it lands on this tab as it was.
  const handleAdd = useCallback(
    async (row: MergedResult) => {
      const r = currentResult(row.infoHash);
      if (!r || leaving()) return;
      const direct = directAddRoute(r);
      if (direct) {
        leftAt.current = Date.now();
        // A plain file: the link flow probes, names and starts it.
        remember(trimmed);
        router.push(direct);
        return;
      }
      const restricted = r.trackerPolicy === 'private' || r.trackerPolicy === 'unknown';
      if (r.directUrl && !r.magnet) {
        showNotice({ message: restricted ? notices.search.noTracker : notices.search.insecureLink, error: true });
        return;
      }
      const busyKey = r.infoHash;
      if (opening.current.has(busyKey)) return;
      opening.current.add(busyKey);
      setBusy(busyKey, true);
      remember(trimmed);
      const asked = latestUpdate.current;
      const wait = new AbortController();
      const timer = setTimeout(() => wait.abort(), 15000);
      try {
        // Some sources only show the magnet on a detail page: read it now.
        const cached = r.magnet || restricted ? undefined : resolvedMagnets.current.get(r.infoHash);
        const ready = cached ? { ...r, magnet: cached } : await resolveResult(r, wait.signal, undefined, getSearchPrefs().mirrorOverride);
        // Reading the link can take seconds: someone who has moved on doesn't get a screen over the one they are on.
        if (!tabFocusedRef.current || leaving()) return;
        const selected = selectResolvedResult(ready, currentResult(busyKey), r, asked, latestUpdate.current);
        const source = selected.magnet;
        if (!source) throw new Error(discoveryCopy.search.resultChanged);
        if (selected === ready && !r.magnet && !cached) resolvedMagnets.current.set(r.infoHash, source);
        // Stats: remember which source this came from for when it finishes.
        // A cached magnet comes with the stand-in key again, so the real hash is read from the magnet itself.
        noteAddedFrom(infoHashFromMagnet(source) ?? selected.infoHash, { pageUrl: selected.detailUrl, torrentUrl: selected.torrentUrl });
        noteOrigin(source, { source: selected.sources?.[0] ?? selected.providerId, category: (selected.category ?? category) === 'all' ? null : (selected.category ?? category) });
        leftAt.current = Date.now();
        router.push({ pathname: '/add-torrent', params: { source } });
      } catch (e) {
        const { detailUrl, providerId } = r;
        showNotice(...addErrorSnackbar(addErrorNotice(e, undefined, detailUrl ? { source: providers.get(providerId)?.name ?? providerId, open: () => openBrowser(router, { url: detailUrl }) } : undefined).notice));
      } finally {
        clearTimeout(timer);
        setBusy(busyKey, false);
        opening.current.delete(busyKey);
      }
    },
    [remember, showNotice, category, setBusy, trimmed, router, currentResult, providers],
  );

  // Tapping Add on a warned row asks first; with the warning off it goes straight to Add torrent.
  const requestAdd = useCallback(
    (row: MergedResult) => {
      const r = currentResult(row.infoHash);
      if (!r) return;
      const risky = riskySources(r, providers, prefs.warnUnsafe);
      if (!risky) {
        void handleAdd(r);
        return;
      }
      const reason = r.sources.map((id) => providers.get(id)?.unsafeReason).find((x): x is string => !!x) ?? '';
      haptic('warn');
      setConfirm({ result: r, reason });
    },
    [handleAdd, providers, prefs.warnUnsafe, currentResult],
  );

  const followTargetOf = useCallback(
    (r: MergedResult): FollowTarget | null => {
      const cat = r.category ?? category;
      const key = `${cat}|${trimmed}|${r.name}`;
      const cache = followCache.current;
      if (!cache.has(key)) {
        if (cache.size > 400) cache.clear();
        cache.set(key, followRuleFromResult(r.name, trimmed, cat));
      }
      return cache.get(key) ?? null;
    },
    [category, trimmed],
  );

  const { open: openFeeds, dialog: openFeedsDialog } = useOpenFeeds();
  const onFollowed = useCallback(
    (target: FollowTarget, status: 'followed' | 'already') => {
      setFollowing(null);
      showNotice({
        message: status === 'already' ? notices.search.alreadyFollowing(target.title) : notices.search.following(target.title),
        actionLabel: discoveryCopy.search.openFeeds,
        onAction: openFeeds,
      });
    },
    [openFeeds, showNotice],
  );

  const nameOf = useCallback((id: string) => providers.get(id)?.name ?? id, [providers]);

  // After Stop, sources that never answered are left out of the scoreboard.
  const answers = useMemo(() => (update?.sources ?? []).filter((s) => !(stopped && s.state === 'searching')), [update, stopped]);
  // Sources that refused the search right after the user passed their check. Fix can't help them, the browser can.
  const refusing = useMemo(
    () => answers.filter((s) => {
      const p = providers.get(s.providerId);
      return isRefusal(s) && !!p && refusesAfterCheck(s.providerId, searchAddress(p, prefs.mirrorOverride[s.providerId]));
    }),
    // refusalsVersion stands in for what refusesAfterCheck reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [answers, providers, prefs.mirrorOverride, refusalsVersion],
  );
  const sources = useMemo(() => answers.map((s) => (refusing.includes(s) ? asRefused(s) : s)), [answers, refusing]);
  // A source behind a Cloudflare check, or one that failed, has not answered.
  const tally = useMemo(() => tallySources(sources), [sources]);
  const srcLine = sourcesLine(tally);
  const answered = tally.answered;
  const [unansweredOpen, setUnansweredOpen] = useState(false);
  const noteBtnRef = useRef<any>(null);
  // Where focus goes when the check closes, read at that moment: the Fix button, gone once every source passed (the end
  // of a Fix run), then the line saying which sources answered, then the search field.
  const fixReturnRef = useMemo(
    () => ({
      get current() {
        return fixBtnRef.current ?? noteBtnRef.current ?? inputRef.current;
      },
    }),
    [],
  );
  const missed = useMemo(() => unansweredSources(sources, nameOf), [sources, nameOf]);
  const total = update?.sources.length ?? 0;

  // Rows the user has had on screen keep their slots while later sources answer; new rows are ranked
  // below them. A new sort, source filter or search ranks everything again (and the list starts at the top).
  const rankKey = `${resultKind}|${prefs.sort}|${sourceFilter ?? ''}|${rankTick}|${hideNoShare}|${sizeFilter.minBytes ?? ''}-${sizeFilter.maxBytes ?? ''}`;
  // A different scope or newly visible unseeded torrents require fresh answers before we can show a count.
  const typeCounts = useMemo(() => {
    if (!sortOpen || scopeChanged || !update || (hideNoShare && !draft.hideDead)) return null;
    return kindCounts(update.results.filter(row =>
      (!draft.source || row.sources.includes(draft.source)) && passesResultFilter(row, { hideDead: draft.hideDead, ...draft.size }),
    ));
  }, [sortOpen, scopeChanged, update, hideNoShare, draft]);
  const lastRankKey = useRef(rankKey);
  const shown = useMemo(() => {
    const base = update?.results ?? [];
    const bySource = sourceFilter ? base.filter((r) => r.sources.includes(sourceFilter)) : base;
    const filtered = bySource.filter((r) => matchesKind(r, resultKind) && passesResultFilter(r, { hideDead: hideNoShare, ...sizeFilter }));
    const ranked = sortResults(filtered, prefs.sort, trimmed);
    if (lastRankKey.current !== rankKey) return ranked;
    return stableOrder(shownKeys.current, ranked, seenRowCount(highWater.current), keyOfResult);
  }, [update, resultKind, sourceFilter, prefs.sort, trimmed, rankKey, hideNoShare, sizeFilter]);
  useEffect(() => {
    if (lastRankKey.current !== rankKey) {
      lastRankKey.current = rankKey;
      highWater.current = viewportH.current || Dimensions.get('window').height;
    }
    shownKeys.current = shown.map(keyOfResult);
  }, [shown, rankKey]);

  const onListLayout = useCallback((e: LayoutChangeEvent) => {
    viewportH.current = e.nativeEvent.layout.height;
    if (highWater.current < viewportH.current) highWater.current = viewportH.current;
  }, []);
  const onListScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, layoutMeasurement } = e.nativeEvent;
    const edge = contentOffset.y + layoutMeasurement.height;
    if (edge > highWater.current) highWater.current = edge;
  }, []);

  // Look inside before the tap: read the top result's file list in the background, once it has held
  // its place (or every source answered), so Add -> choose files opens at once. One read at a time,
  // magnets only, never a download (components/search/prefetch.ts), and only when the network rule allows.
  // While a debrid service is connected and the choice is not Direct, peers hear nothing about a magnet before the
  // user picks where it downloads, so no background read starts. Accounts are re-read whenever this tab is in front.
  // Nothing is read before the accounts are known, and nothing while the default service is signed out or unreadable.
  const { accounts: debridAccounts, loaded: debridLoaded, failed: debridFailed, reload: reloadDebrid } = useDebridAccounts();
  useEffect(() => {
    if (tabFocused) void reloadDebrid();
  }, [tabFocused, reloadDebrid]);
  // With "Use debrid" off Search acts as direct and does not wait for the accounts.
  const debridEnabled = debridOn(settings.debrid);
  const debridDefault = effectiveDefault(settings.debrid);
  const peersFirst = peerReadAllowed(
    debridDefault,
    debridEnabled ? usableServices(debridAccounts) : [],
    unusableDefault(debridDefault, debridAccounts, debridFailed, DEBRID_SERVICES),
    debridEnabled ? debridLoaded : true,
  );
  const wifiOnly = settings.network.wifiOnly;
  const networkOk = useEngineFact(
    useCallback((rows) => prefetchAllowed({ wifiOnly, torrents: rows.telemetry.torrents, downloads: rows.downloads }), [wifiOnly]),
  );
  const netOk = peersFirst && networkOk;
  const top = shown[0];
  const topHash = top?.infoHash;
  const topMagnet = top && !isAdded(top.infoHash) ? searchPrefetchSource(update, top) : null;
  const topKey = topMagnet ? magnetHash(topMagnet) : null;
  useEffect(() => {
    if (!topKey || !topMagnet || !netOk || !tabFocused || !topHash) return;
    const timer = setTimeout(() => {
      const latest = currentResult(topHash);
      if (searchPrefetchSource(latestUpdate.current, latest) === topMagnet &&
          AppState.currentState === 'active' && metadataPrefetch.start(topKey, topMagnet)) {
        prefetchOwner.current = { lookupHash: topKey, resultHash: topHash };
      }
    }, searching ? PREFETCH_STABLE_MS : PREFETCH_SETTLED_MS);
    return () => clearTimeout(timer);
  }, [topKey, topMagnet, netOk, searching, tabFocused, topHash, currentResult]);
  // A replacement source, closing network rule, or new search stops the old read unless Add took it.
  useEffect(() => {
    if (!topKey || !topMagnet || !netOk) return;
    return () => metadataPrefetch.cancelIf(topKey, topMagnet);
  }, [topKey, topMagnet, netOk]);

  // Sources that returned results, most first: the choices for "show only one source".
  const sourceCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of update?.results ?? []) for (const id of r.sources) counts.set(id, (counts.get(id) ?? 0) + 1);
    if (sourceFilter && !counts.has(sourceFilter)) counts.set(sourceFilter, 0);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [update, sourceFilter]);

  const challenged = useMemo(() => sources.filter((s) => s.state === 'challenge' && providers.get(s.providerId)?.cloudflare), [sources, providers]);
  const showFix = shouldShowFixHint(Date.now(), prefs.fixHintDismissedAt, challenged.length);
  /** Opens the next check of this tap on Fix, or ends it. A source that was opened is never opened again by the same tap. */
  const openNextCheck = useCallback(() => {
    const id = fixRun.current ? nextToFix(challenged.map((s) => s.providerId), fixRun.current) : null;
    const next = id ? providers.get(id) : undefined;
    if (!id || !next) {
      fixRun.current = null;
      setSolving(null);
      return;
    }
    const page = challenged.find((s) => s.providerId === id)?.checkPage;
    setSolving({ id, page: page ?? checkPage(next, prefs.mirrorOverride[id]) });
  }, [challenged, providers, prefs.mirrorOverride]);
  const startFix = useCallback(() => {
    fixRun.current = new Set();
    openNextCheck();
  }, [openNextCheck]);
  const closeCheck = useCallback(() => {
    fixRun.current = null;
    setSolving(null);
  }, []);
  // A source that refused Maglev after its check has nothing left to pass, so it doesn't light the dot.
  const needsCheckOn = useMemo(
    () => prefs.needsCheck.some((id) => {
      const p = providers.get(id);
      return prefs.enabled.includes(id) && !(p && refusesAfterCheck(id, searchAddress(p, prefs.mirrorOverride[id])));
    }),
    // refusalsVersion stands in for what refusesAfterCheck reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefs.needsCheck, prefs.enabled, prefs.mirrorOverride, providers, refusalsVersion],
  );

  // After the user passes a Cloudflare check: one re-run of that source only.
  const solvingProvider = solving ? providers.get(solving.id) : undefined;
  const handleSolved = useCallback(() => {
    if (!solving || !providers.has(solving.id)) {
      setSolving(null);
      return;
    }
    const { id, page } = solving;
    // The mark in Settings stays until the source answers: a passed check alone doesn't say the search gets through.
    notePassed(id, page);
    openNextCheck();
    const mine = reqId.current;
    const status = latestUpdate.current?.sources.find((source) => source.providerId === id);
    const original = originalUpdate.current;
    if (status && original) {
      retryOutcomes.current.set(id, {
        status: { ...status, state: 'searching' },
        results: retryOutcomes.current.get(id)?.results ?? [],
        publicSource: false,
      });
      const current = getSearchPrefs();
      publishUpdate(applySearchRetries(original, retryOutcomes.current, enabled, current.hideDead));
    }
    loadExtraProviders(prefs.torznab, undefined, webSources)
      .then((extraProviders) => {
        if (reqId.current !== mine || !status || needsSubmit || sourcesChanged(providerKey)) return null;
        const current = getSearchPrefs();
        const opts = { ...current, enabled: listSources([...current.enabled, ...enabledWebIds(webSources)], activeList), extraProviders };
        if (!eligibleProviders(category, opts).some(p => p.id === id)) return null;
        return rerunProvider(id, trimmed, category, opts);
      })
      .then((out) => {
        if (!out || reqId.current !== mine || sourcesChanged(providerKey)) return;
        const original = originalUpdate.current;
        if (!original) return;
        retryOutcomes.current.set(id, out);
        const current = getSearchPrefs();
        publishUpdate(applySearchRetries(original, retryOutcomes.current, enabled, current.hideDead));
      })
      .catch(() => {});
  }, [solving, trimmed, category, providers, openNextCheck, publishUpdate, enabled, activeList, webSources, needsSubmit, providerKey, prefs.torznab]);

  const fixLine = discoveryCopy.search.fixLine(challenged.length);
  const fixTitleText = discoveryCopy.search.fixTitle(challenged.length);
  const dismissFix = useCallback(() => {
    updatePrefs({ fixHintDismissedAt: Date.now() });
    announce(discoveryCopy.search.hiddenForDay);
    focusView(inputRef.current);
  }, [updatePrefs]);
  // Said once per search, the first time the line shows.
  useEffect(() => {
    if (!showFix || challenged.length === 0 || spoken.current.fix === reqId.current) return;
    spoken.current.fix = reqId.current;
    announce(fixLine);
  }, [showFix, challenged.length, fixLine]);
  // The sources that refuse Maglev after their check, each with a way into the browser.
  const keyOfRefusal = useCallback((id: string) => {
    const p = providers.get(id);
    return p ? refusalKey(p, prefs.mirrorOverride[id]) : id;
  }, [providers, prefs.mirrorOverride]);
  const refusedShown = useMemo(() => refusing.filter((s) => !hiddenRefusals.has(keyOfRefusal(s.providerId))), [refusing, hiddenRefusals, keyOfRefusal]);
  // Said once per source and address: the line stays through later searches, but it is news only the first time.
  const refusalSaid = useRef(new Set<string>());
  // A refusal that is gone takes its closed line with it, so one that comes back is shown and said again.
  useEffect(() => {
    for (const key of refusalSaid.current) if (!stillRefused(key)) refusalSaid.current.delete(key);
    setHiddenRefusals((prev) => {
      const kept = [...prev].filter(stillRefused);
      return kept.length === prev.size ? prev : new Set(kept);
    });
  }, [refusalsVersion]);
  useEffect(() => {
    for (const s of refusedShown) {
      const key = keyOfRefusal(s.providerId);
      if (refusalSaid.current.has(key)) continue;
      refusalSaid.current.add(key);
      announce(refusedSourceCopy.line(nameOf(s.providerId)));
    }
  }, [refusedShown, nameOf, keyOfRefusal]);
  const openSource = useCallback((s: SourceStatus) => {
    const p = providers.get(s.providerId);
    const url = s.checkPage ?? (p ? checkPage(p, prefs.mirrorOverride[s.providerId]) : '');
    if (url) openBrowser(router, { url });
  }, [providers, prefs.mirrorOverride, router]);
  const hideRefusal = useCallback((id: string) => {
    setHiddenRefusals((prev) => new Set(prev).add(keyOfRefusal(id)));
    announce(discoveryCopy.search.hidden);
    focusView(noteBtnRef.current ?? inputRef.current);
  }, [keyOfRefusal]);
  const showHint = showFix || refusedShown.length > 0;
  const animateFix = fixSeen.current !== reqId.current;
  useEffect(() => {
    if (showHint) fixSeen.current = reqId.current;
  }, [showHint, update]);

  const fixBanner = useMemo(
    () => (
      <Reveal visible animate={animateFix}>
        {showFix ? (
        <View style={styles.fix}>
          <View style={styles.fixMark} importantForAccessibility="no-hide-descendants">
            <Text style={styles.fixMarkText}>?</Text>
          </View>
          <View style={styles.fixText} accessible accessibilityLabel={fixLine}>
            <Text style={styles.fixTitle}>{fixTitleText}</Text>
            <Text style={styles.fixBody}>{discoveryCopy.search.addMoreResults}</Text>
          </View>
          <Button label={discoveryCopy.search.fix} variant="ghost" buttonRef={fixBtnRef} onPress={startFix} accessibilityLabel={discoveryCopy.search.fixSources} />
          <IconButton icon="close" size={16} onPress={dismissFix} accessibilityLabel={discoveryCopy.search.dismiss} />
        </View>
        ) : null}
        {refusedShown.map((s) => {
          const name = nameOf(s.providerId);
          return (
            <View key={s.providerId} style={styles.refused}>
              <View style={styles.refusedHead}>
                <Text style={styles.refusedText}>{refusedSourceCopy.line(name)}</Text>
                <IconButton icon="close" size={16} onPress={() => hideRefusal(s.providerId)} accessibilityLabel={refusedSourceCopy.dismiss(name)} />
              </View>
              <Button label={refusedSourceCopy.open(name)} icon="network" variant="secondary" onPress={() => openSource(s)} />
            </View>
          );
        })}
      </Reveal>
    ),
    [styles, showFix, fixLine, fixTitleText, startFix, dismissFix, animateFix, refusedShown, nameOf, hideRefusal, openSource],
  );

  const listData = useMemo<readonly ListItem[]>(() => {
    if (!showHint || shown.length === 0) return shown;
    return [...shown.slice(0, FIX_AFTER), { fixHint: true }, ...shown.slice(FIX_AFTER)];
  }, [shown, showHint]);

  const renderItem = useCallback(
    ({ item }: { item: ListItem }) =>
      'fixHint' in item ? (
        fixBanner
      ) : (
      <ResultRow
        name={item.name}
        fileType={fileLabel(item)}
        hasPage={matchesKind(item, 'page')}
        category={item.category}
        sizeBytes={item.sizeBytes}
        seeders={item.seeders}
        leechers={item.leechers}
        age={formatAgeLong(item.publishedAt)}
        via={item.sources.map(nameOf).join(' · ')}
        risky={riskySources(item, providers, prefs.warnUnsafe)}
        added={isAdded(item.infoHash)}
        busy={busyHashes.has(item.infoHash)}
        onAdd={() => requestAdd(item)}
        onOpen={() => openPreview(item.infoHash)}
        onFollow={followTargetOf(item) ? () => setFollowing(followTargetOf(item)) : undefined}
      />
      ),
    [fixBanner, followTargetOf, busyHashes, requestAdd, openPreview, isAdded, nameOf, providers, prefs.warnUnsafe],
  );

  const watchThisSearch = useCallback(() => {
    if (!watchable) return;
    const r = addWatchToStore({ query: trimmed, category });
    if (r.ok) showNotice({ message: noticeLine(watchCopy.watching(r.watch.query), watchCopy.watchingBody) });
    else showNotice({ message: noticeLine(r.error) });
  }, [trimmed, category, showNotice, watchable]);

  const openProviders = useCallback(() => router.push('/settings/search-providers' as never), [router]);

  const idle = trimmed.length < MIN_QUERY;
  // The result line is not a live region (it ticks too often); say the outcome once per search.
  useEffect(() => {
    if (searching || trimmed.length < MIN_QUERY || failed || (!update && !stopped)) return;
    if (spoken.current.end === reqId.current) return;
    spoken.current.end = reqId.current;
    announce(shown.length === 0 ? discoveryCopy.search.noResults : discoveryCopy.search.results(shown.length));
  }, [searching, trimmed, failed, update, stopped, shown.length]);
  const showRecents = focused && idle && recents.length > 0;
  useEffect(() => {
    if (showRecents) announce(discoveryCopy.search.recentCount(recents.length));
    // Said when the list opens, not on each change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRecents]);
  const removeRecent = useCallback(
    (text: string) => {
      const at = recents.indexOf(text);
      const next = removeRecentSearch(text);
      setRecents(next);
      announce(discoveryCopy.search.recentRemoved({ query: text }));
      const nextText = next[at] ?? next[at - 1];
      focusView(nextText !== undefined ? recentRows.current.get(nextText) : inputRef.current);
    },
    [recents],
  );
  const clearRecents = useCallback(() => {
    setRecents(clearRecentSearches());
    announce(discoveryCopy.search.recentSearchesCleared);
    focusView(inputRef.current);
  }, []);
  const filterSummary = [
    activeList?.name,
    category !== 'all' && CATEGORY_LABEL[category],
    sourceFilter && nameOf(sourceFilter),
    resultKind !== 'all' && RESULT_LABEL[resultKind],
  ].filter(Boolean).join(' · ');
  const compactHeader = width / fontScale < (browserTabShown ? 320 : 400);

  const enabledCount = activeList ? eligible.length : enabled.length;
  const offCount = useMemo(() => activeList ? 0 : countOffSources([...providers.values()], enabled, prefs.adult), [activeList, providers, enabled, prefs.adult]);
  let body: React.ReactNode;
  if (activeList && eligible.length === 0) {
    body = (
      <EmptyBlock
        icon="search"
        title={empty.search.listEmpty.title}
        body={empty.search.listEmpty.body}
        primary={{ label: discoveryCopy.search.changeFilters, onPress: () => openFilters() }}
      />
    );
  } else if (needsSubmit && eligible.length > 0) {
    body = (
      <EmptyBlock
        icon="search"
        title={empty.search.sourcesChanged.title}
        body={empty.search.sourcesChanged.body}
        primary={{ label: discoveryCopy.search.searchAgain, onPress: () => setQuery(query) }}
      />
    );
  } else if (idle) {
    const prompt = empty.search.idle(enabledCount, recents.length > 0);
    body =
      enabledCount === 0 ? (
        <EmptyBlock
          icon="search"
          title={(enabledCount === 0 ? empty.search.noneOn : empty.search.noSource).title}
          body={(enabledCount === 0 ? empty.search.noneOn : empty.search.noSource).body}
          primary={{ label: discoveryCopy.search.changeSources, onPress: openProviders }}
        />
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.idle}>
          <EmptyBlock
            icon="search"
            title={prompt.title}
            body={prompt.body}
            primary={offCount > 0 ? { label: SEARCH_ADD_SOURCES, onPress: openProviders } : undefined}
          />
          <View style={styles.disclaimerRow}>
            <PixelIcon name="shield" size={16} color={colors.textMuted} />
            <Text style={styles.disclaimer}>{discoveryCopy.search.disclaimer}</Text>
          </View>
        </ScrollView>
      );
  } else if (failed) {
    body = (
      <EmptyBlock
        icon="warning"
        error
        title={empty.search.unavailable.title}
        body={empty.search.unavailable.body}
        primary={{ label: discoveryCopy.search.retry, icon: 'retry', onPress: () => setRetryTick((n) => n + 1) }}
      />
    );
  } else if (eligible.length === 0) {
    body = (
      <EmptyBlock
        icon="search"
        title={(enabledCount === 0 ? empty.search.noneOn : empty.search.noSource).title}
        body={(enabledCount === 0 ? empty.search.noneOn : empty.search.noSource).body}
        primary={{ label: discoveryCopy.search.changeSources, onPress: openProviders }}
      />
    );
  } else {
    const emptyResults =
      update?.results.length ? (
        <EmptyBlock
          icon="filter"
          title={empty.search.filtered.title}
          body={empty.search.filtered.body}
          primary={{ label: discoveryCopy.search.changeFilters, onPress: () => openFilters() }}
        />
      ) : update && answered === 0 ? (
        <EmptyBlock
          icon="warning"
          error
          title={empty.search.noAnswer.title}
          body={empty.search.noAnswer.body}
          primary={{ label: discoveryCopy.search.retry, icon: 'retry', onPress: () => setRetryTick((n) => n + 1) }}
        />
      ) : (
        <EmptyBlock
          icon="search"
          title={empty.search.noResults(trimmed, offCount).title}
          body={empty.search.noResults(trimmed, offCount).body}
          primary={offCount > 0 ? { label: SEARCH_TURN_ON_MORE, onPress: openProviders } : undefined}
        />
      );
    const list = (
      <View style={styles.listWrap} onLayout={onListLayout}>
        <FlashList
          key={rankKey}
          data={listData}
          keyExtractor={(item: ListItem) => ('fixHint' in item ? 'fix-hint' : keyOfResult(item))}
          getItemType={(item: ListItem) => ('fixHint' in item ? 'fix' : 'result')}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          onScroll={onListScroll}
          ListFooterComponent={searching && shown.length > 0 ? <SkeletonRows count={SKELETON_MORE_COUNT} /> : null}
          ListEmptyComponent={
            searching ? (
              <SkeletonRows count={SKELETON_FIRST_COUNT} />
            ) : (
              showHint ? (
                <>
                  {fixBanner}
                  {emptyResults}
                </>
              ) : (
                emptyResults
              )
            )
          }
        />
      </View>
    );
    body = (
      <>
        <View style={styles.sources}>
          {searching ? (
            <>
              <View style={styles.summaryRow}>
                <Text style={styles.summary}>{discoveryCopy.search.searching({ answered, total: total || eligible.length })}</Text>
                <Button label={discoveryCopy.search.stop} variant="ghost" onPress={stop} accessibilityLabel={discoveryCopy.search.stopSearching} />
              </View>
              <View style={styles.track} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <View style={[styles.trackFill, { width: `${Math.min(100, Math.round((answered / Math.max(1, total || eligible.length)) * 100))}%` }]} />
              </View>
            </>
          ) : (
            <View style={styles.summaryRow}>
              {/* At large text the counts ask for a real width, so Watch moves to its own row and the counts stay whole. */}
              <View style={[styles.summaryText, fontScale > 1.15 && { flexBasis: 110 * fontScale }]}>
                <Text style={styles.count} numberOfLines={1}>{stopped ? discoveryCopy.search.stoppedResults(shown.length) : discoveryCopy.search.results(shown.length)}</Text>
                {srcLine ? (
                  <View style={styles.noteRow}>
                    <PressableScale
                      pressableRef={noteBtnRef}
                      onPress={() => setUnansweredOpen(true)}
                      style={styles.noteBtn}
                      hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={discoveryCopy.search.showUnanswered({ summary: resultsSummary(shown.length, tally, stopped) })}
                    >
                      <Text style={[styles.note, srcLine.bad && styles.noteBad]} numberOfLines={1}>
                        {srcLine.text}
                      </Text>
                      <PixelIcon name="chevron-right" size={16} color={srcLine.bad ? colors.danger : colors.textMuted} />
                    </PressableScale>
                  </View>
                ) : null}
              </View>
              <View style={styles.resultTools}>
                {watchable ? (
                  <Button
                    label={watchCopy.watchButton}
                    icon="alarm"
                    variant="ghost"
                    onPress={watchThisSearch}
                    accessibilityLabel={watchCopy.watchHint}
                  />
                ) : null}
                {update?.results.length ? (
                  <Button
                    label={SORT_LABEL[prefs.sort]}
                    icon="sort"
                    variant="ghost"
                    buttonRef={resultSortRef}
                    onPress={() => openFilters(true)}
                    accessibilityLabel={discoveryCopy.search.sortLabel({ sort: SORT_LABEL[prefs.sort] })}
                  />
                ) : null}
              </View>
            </View>
          )}
          {hasSizeFilter(sizeFilter) ? (
            <View style={styles.chipRow}>
              <SizeFilterChip filter={sizeFilter} onRemove={() => setSizeFilter({})} />
            </View>
          ) : null}
        </View>
        {list}
      </>
    );
  }

  return (
    <Screen
      title={discoveryCopy.search.screenTitle}
      edges={EDGES_NO_BOTTOM}
      actions={
        <>
          {/* Labelled, not icon-only: people could not tell the globe opened the browser. Hidden when the Browser tab is on. */}
          {!browserTabShown ? (
            <PressableScale
              onPress={() => openBrowser(router)}
              style={styles.browserBtn}
              accessibilityRole="button"
              accessibilityLabel={discoveryCopy.search.openBrowser}
            >
              <PixelIcon name="network" size={16} color={colors.text} />
              <Text style={styles.browserText}>{discoveryCopy.search.browser}</Text>
            </PressableScale>
          ) : null}
          {compactHeader || needsCheckOn ? (
            <IconButton
              icon="grid"
              dot={needsCheckOn}
              onPress={openProviders}
              accessibilityLabel={needsCheckOn
                ? discoveryCopy.search.sourcesWithChecksLabel({ count: enabled.length })
                : discoveryCopy.search.sourcesLabel({ count: enabled.length })}
            />
          ) : (
            <PressableScale onPress={openProviders} style={styles.browserBtn} accessibilityRole="button" accessibilityLabel={discoveryCopy.search.sourcesLabel({ count: enabled.length })}>
              <PixelIcon name="grid" size={16} color={colors.text} />
              <Text style={styles.browserText}>{discoveryCopy.search.sources}</Text>
            </PressableScale>
          )}
          <IconButton
            icon="filter"
            selected={!!filterSummary || hasSizeFilter(sizeFilter) || !hideNoShare}
            pressableRef={filterBtnRef}
            onPress={() => openFilters()}
            accessibilityLabel={filterSummary ? discoveryCopy.search.filtersWith({ summary: filterSummary }) : discoveryCopy.search.filters}
          />
        </>
      }
    >
      <View style={styles.pad}>
        <TextField
          leadingIcon="search"
          clearable
          clearLabel={discoveryCopy.search.clearSearch}
          size="lg"
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => {
            setQuery(query);
            remember(query);
            setRetryTick((n) => n + 1);
          }}
          placeholder={discoveryCopy.search.placeholder}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel={discoveryCopy.search.searchTorrents}
          ref={inputRef}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        <Reveal visible={showRecents}>
          {/* A scroll view with handled taps: a tap on a row registers before the field loses focus. */}
          <ScrollView keyboardShouldPersistTaps="handled" scrollEnabled={false} style={styles.recentsWrap}>
            <View style={styles.recentsCard} accessibilityLabel={discoveryCopy.search.recentSearches}>
              <View style={styles.recentsHead}>
                <Text style={styles.sectionLabel} accessibilityRole="header">
                  {discoveryCopy.search.recent}
                </Text>
                <Button label={discoveryCopy.search.clear} variant="ghost" onPress={clearRecents} accessibilityLabel={discoveryCopy.search.clearRecentSearches} />
              </View>
              {recents.map((r) => (
                <View key={r} style={styles.recentRow}>
                  <PressableScale
                    pressableRef={(n) => {
                      if (n) recentRows.current.set(r, n);
                      else recentRows.current.delete(r);
                    }}
                    containerStyle={styles.recentMain}
                    style={styles.recentMainInner}
                    onPress={() => {
                      setQuery(r);
                      remember(r);
                      inputRef.current?.blur();
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={discoveryCopy.search.searchQuery({ query: r })}
                  >
                    <PixelIcon name="clock" size={16} color={colors.textMuted} />
                    <Text style={styles.recentText} numberOfLines={1}>
                      {r}
                    </Text>
                  </PressableScale>
                  <IconButton icon="close" size={16} onPress={() => removeRecent(r)} accessibilityLabel={discoveryCopy.search.removeRecent({ query: r })} />
                </View>
              ))}
            </View>
          </ScrollView>
        </Reveal>
      </View>
      {trimmed.length >= MIN_QUERY && !input.fromWatch ? (
        <View style={styles.pad}><WebsiteSearch query={trimmed} sources={savedWeb} router={router} /></View>
      ) : null}
      {filterSummary ? (
        <Text style={styles.filterSummary} numberOfLines={1}>{filterSummary}</Text>
      ) : null}
      <View style={styles.body}>{body}</View>
      {solving && solvingProvider?.cloudflare ? (
        <CloudflareSolverSheet
          visible
          providerName={solvingProvider.name}
          solverUrl={solving.page}
          onClose={closeCheck}
          onSolved={handleSolved}
          onOpenSite={() => {
            closeCheck();
            openBrowser(router, { url: solving.page });
          }}
          returnFocusRef={fixReturnRef}
        />
      ) : null}
      <UnansweredSheet sources={unansweredOpen ? missed : null} onClose={() => setUnansweredOpen(false)} returnFocusRef={noteBtnRef} />
      <FollowSheet target={following} onClose={() => setFollowing(null)} onDone={onFollowed} />
      <SortFilterSheet
        visible={sortOpen}
        onClose={() => setSortOpen(false)}
        returnFocusRef={sortBtnRef}
        sortFirst={sortFirst}
        kind={draft.kind}
        counts={typeCounts}
        onKindChange={kind => setDraft({ ...draft, kind })}
        onApply={applyFilters}
        scopeChanged={scopeChanged}
        scopeActive={!!draft.list || draft.category !== 'all'}
        scope={
          <>
            <SectionHeader title={discoveryCopy.search.sourceList} />
            {savedLists?.length ? (
              <NamedChoices items={savedLists} placeholder={discoveryCopy.search.findList} selected={draft.list?.name}>
                {rows => (
                  <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={discoveryCopy.search.sourceList}>
                    <Chip role="radio" label={discoveryCopy.search.allSourceLists} selected={!draft.list} onPress={() => setDraft({ ...draft, list: null })} />
                    {rows.map(list => (
                      <Chip key={list.name} role="radio" label={list.name} selected={list.name === draft.list?.name} onPress={() => setDraft({ ...draft, list })} />
                    ))}
                  </View>
                )}
              </NamedChoices>
            ) : (
              <Text style={styles.scopeHint}>{savedLists ? discoveryCopy.search.groupSourcesHint : discoveryCopy.search.listsReadFailed}</Text>
            )}
            <SectionHeader title={discoveryCopy.search.category} />
            <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={discoveryCopy.search.category}>
              {categories.map((c) => (
                <Chip key={c} role="radio" label={CATEGORY_LABEL[c]} selected={c === draft.category} onPress={() => setDraft({ ...draft, category: c })} />
              ))}
            </View>
          </>
        }
        sort={draft.sort}
        onSortChange={sort => setDraft({ ...draft, sort })}
        sources={sourceCounts.map(([id, count]) => ({ id, name: nameOf(id), count }))}
        sourceFilter={draft.source}
        onSourceChange={source => setDraft({ ...draft, source })}
        sizeFilter={draft.size}
        onSizeFilterChange={size => setDraft({ ...draft, size })}
        hideNoShare={draft.hideDead}
        onHideNoShareChange={hideDead => setDraft({ ...draft, hideDead })}
        shownCount={typeCounts?.[draft.kind] ?? null}
        totalCount={update?.results.length ?? 0}
        onReset={() => setDraft(DEFAULT_FILTERS)}
      />
      <ResultPreviewSheet
        key={previewKey.current}
        result={
          preview
            ? {
                name: preview.name,
                fileType: fileLabel(preview),
                sizeBytes: preview.sizeBytes,
                seeders: preview.seeders,
                leechers: preview.leechers,
                age: formatAge(preview.publishedAt),
                via: preview.sources.map(nameOf).join(' · '),
                detailUrl: preview.detailUrl,
                added: isAdded(preview.infoHash),
              }
            : null
        }
        onClose={() => openPreview(null)}
        linkKind={preview && canShareSearchResult(update, preview) ? (preview.directUrl && !preview.magnet ? 'file' : preview.magnet || PROVIDERS.find((p) => p.id === preview.providerId)?.resolveMagnet ? 'magnet' : null) : null}
        getLink={getShareLink}
        onAdd={() => {
          const r = preview;
          openPreview(null);
          if (r) requestAdd(r);
        }}
        onOpenInBrowser={() => {
          const url = preview?.detailUrl;
          openPreview(null);
          if (url) openBrowser(router, { url });
        }}
      />
      <Sheet visible={!!confirm} onClose={() => setConfirm(null)} title={discoveryCopy.search.riskyTitle} subtitle={confirm?.reason}>
        <View style={styles.confirmActions}>
          <ButtonPair>
            <Button
              label={discoveryCopy.search.addAnyway}
              fullWidth
              onPress={() => {
                const r = confirm?.result;
                setConfirm(null);
                if (r) void handleAdd(r);
              }}
            />
            <Button label={decisionCopy.cancel.addAnyway} variant="secondary" fullWidth onPress={() => setConfirm(null)} />
          </ButtonPair>
        </View>
      </Sheet>
      {openFeedsDialog}
    </Screen>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    pad: { paddingHorizontal: spacing.lg },
    confirmActions: { gap: spacing.sm },
    filterSummary: { ...type.bodyStrong, fontSize: type.size.md, color: c.accentText, marginTop: spacing.sm, paddingHorizontal: spacing.lg },
    scopeHint: { ...type.body, fontSize: type.size.md, color: c.textMuted, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
    choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
    idle: { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xxxl, gap: spacing.xxl },
    recentsWrap: { flexGrow: 0, marginTop: spacing.sm },
    recentsCard: { borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, paddingBottom: spacing.xs },
    recentsHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: spacing.lg, paddingRight: spacing.xs },
    recentRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: spacing.lg, paddingRight: spacing.xs },
    recentMain: { flex: 1, minHeight: touch.min },
    recentMainInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: touch.min },
    recentText: { ...type.body, flex: 1, fontSize: type.size.base, color: c.text },
    sourceChips: { marginTop: spacing.sm },
    sectionLabel: { ...type.bodyStrong, fontSize: type.size.sm, color: c.textMuted },
    wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    disclaimerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingTop: spacing.lg, borderTopWidth: 1, borderTopColor: c.border },
    disclaimer: { ...type.body, flex: 1, fontSize: type.size.xs, lineHeight: 16, color: c.textMuted, textAlign: 'left' },
    browserBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: touch.min, paddingHorizontal: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: c.borderStrong, backgroundColor: c.surface },
    browserText: { ...type.bodyStrong, fontSize: type.size.md, color: c.text },
    track: { height: 2, backgroundColor: c.border },
    trackFill: { height: 2, backgroundColor: c.accent },
    fix: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 64, paddingVertical: spacing.sm, paddingLeft: spacing.md, paddingRight: spacing.xs, marginBottom: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface },
    fixMark: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm, borderWidth: 1, borderColor: c.accent },
    fixMarkText: { ...type.monoBold, fontSize: type.size.base, color: c.accentText },
    fixText: { flex: 1, gap: spacing.xs },
    fixTitle: { ...type.bodyStrong, fontVariant: ['tabular-nums'], fontSize: type.size.md, color: c.text },
    fixBody: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    refused: { gap: spacing.sm, paddingVertical: spacing.sm, paddingLeft: spacing.md, paddingRight: spacing.xs, marginBottom: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, alignItems: 'flex-start' },
    refusedHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    refusedText: { ...type.body, flex: 1, fontSize: type.size.md, lineHeight: 20, color: c.text },
    sources: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.sm },
    summaryRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    resultTools: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', maxWidth: '100%' },
    summaryText: { flex: 1, minWidth: 0, justifyContent: 'center', minHeight: touch.min },
    count: { ...type.bodyStrong, fontVariant: ['tabular-nums'], fontSize: type.size.md, lineHeight: 18, color: c.text },
    noteRow: { flexDirection: 'row' },
    chipRow: { flexDirection: 'row' },
    noteBtn: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start' },
    note: { ...type.body, fontSize: type.size.sm, lineHeight: 17, color: c.textMuted },
    noteBad: { color: c.danger },
    summary: { ...type.body, fontVariant: ['tabular-nums'], flex: 1, fontSize: type.size.sm, lineHeight: 17, color: c.textMuted },
    body: { flex: 1, marginTop: spacing.sm },
    listWrap: { flex: 1 },
    list: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl },
  });

export { ErrorBoundary } from '../../components/ErrorScreen';
