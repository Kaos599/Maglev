import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, Image, ScrollView, StyleSheet, Text, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { useIsFocused, useRouter } from 'expo-router';
import { useLinkParams } from '../utils/useLinkParams';
import { useLeaveScreen } from '../utils/useLeaveScreen';
import { maglevEngine, type SignInMode, type SignInUse, type VideoQueue } from 'maglev-engine';
import { useTheme } from '../context/ThemeContext';
import { useEngineActions } from '../context/EngineContext';
import { ThemeColors, radius, spacing, touch, type } from '../constants/theme';
import { haptic } from '../constants/haptics';
import { PLAYLIST_COPY as C, playlistCopy, linkBatchCopy as BC, notices, signInCopy, videoReadErrorTitle, workRowCopy } from '../constants/copy';
import { readerStartHelp, videoSitesCopy } from '../constants/selfUpdateCopy';
import { ArrivalSlide, useArrival } from '../components/ui/ArrivalSlide';
import { Banner, Button, ButtonPair, EmptyBlock, ListRow, MorphButton, PressableScale, ProgressBar, Screen, Sheet, TextField, Toggle, useMorphSettle, useNarrowText } from '../components/ui';
import { MIN_PINNED_HEIGHT } from '../components/ui/Screen';
import { SignInErrorBlock } from '../components/videoSites/SignInBlock';
import { BROWSER_ACTION_ACCESSIBILITY_LABEL, isSignInCode, privateReadMode } from '../utils/signIn';
import { ChipGroup } from '../components/settings/SettingsParts';
import { Checkbox } from '../components/detail/Checkbox';
import { getBrowserPrefs, useBrowserPrefs } from '../utils/prefs/browser';
import { isMusicLink, isPostLink, isVideoSiteErrorCode, videoSiteErrorAction, videoSiteErrorMessage, type VideoSiteErrorDetails, type VideoSiteErrorStep } from '../utils/videoSites';
import { openBrowser } from '../utils/browser/openBrowser';
import {
  PLAYLIST_QUALITIES, addedCount, alreadyCount, buildVideoPlaylistInfo, bulkRetryCount, safeBulkRetryCount, canTryWithAccount, defaultPlaylistQuality, needAccountCount, entryResultLabel, formatPlaylistDuration,
  blocksRetry, notAddedCount, keepsWaiting, reselectPost, playlistNumber, rangeIndexes, retryableEntries, unreachedCount, type PlaylistQuality, type VideoPlaylistEntry,
} from '../utils/videoPlaylist';
import { batchDone, listStoppedLine, queuePaused } from '../components/transfers/useVideoWork';
import { noRoomLeft } from '../components/transfers/freeSpace';
import { addCopy } from '../constants/addCopy.ts';

/** The playlist's own page size: Kotlin reads 100 entries from `start`. */
const PAGE = 100;
const POLL_MS = 1000;
/** A failed queue read is asked again this often, this many times, before the screen says the list is gone. */
const READ_RETRY_MS = 1000;
const READ_RETRIES = 15;

const QUALITY_OPTIONS = PLAYLIST_QUALITIES.map((q) => ({ value: q, label: C.qualities[q] }));

/**
 * Choose videos. `?url=<playlist link>` reads the playlist and lets the person tick videos; Download hands the picked
 * ones to the queue in Kotlin and moves to `?queue=<id>`, which shows the queue's progress and, once it ends, its results.
 */
export default function ChooseVideosScreen() {
  const params = useLinkParams<{ url?: string; queue?: string; private?: string; playlistRead?: string }>();
  const router = useRouter();
  const { leave, inFront } = useLeaveScreen();
  const close = useCallback(() => {
    leave(() => {
      if (router.canGoBack()) router.back();
      else router.dismissTo('/');
    });
  }, [router, leave]);
  const queueId = typeof params.queue === 'string' ? params.queue : '';
  const url = typeof params.url === 'string' ? params.url.trim() : '';
  if (queueId) return <QueueView key={queueId} id={queueId} onClose={close} />;
  // One way to leave for the whole screen, so Back and a playlist that has started can't both close it.
  const ticket = params.playlistRead;
  const playlistRead = typeof ticket === 'string' && /^playlist-share-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ticket)
    ? ticket : undefined;
  return <PickerView key={url} playlistRead={playlistRead} privateOpen={params.private === '1'} url={url} onClose={close} leave={leave} inFront={inFront} />;
}

// ---------- Picker ----------

// A row's picture. A link that fails is remembered here, in the row, so one bad picture never re-renders the list; the
// plain block stays while it loads, when there is no link, and after an error.
const RowThumb = React.memo(function RowThumb({ uri, style }: { uri: string | null; style: object }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!uri || failed === uri) return <View style={style} importantForAccessibility="no" accessibilityElementsHidden />;
  return (
    <Image
      source={{ uri }}
      style={style}
      resizeMode="cover"
      // Android decodes at full size by default; resize keeps a big source from filling memory across many rows.
      resizeMethod="resize"
      onError={() => setFailed(uri)}
      accessibilityIgnoresInvertColors
      importantForAccessibility="no"
      accessibilityElementsHidden
    />
  );
});

function PickerView({ url, playlistRead, privateOpen, onClose, leave, inFront }: { url: string; playlistRead?: string; privateOpen: boolean; onClose: () => void } & ReturnType<typeof useLeaveScreen>) {
  // A music site's album or set is songs: the words say so there, and stay "videos" on video sites.
  const C = playlistCopy(isMusicLink(url));
  const { height: windowHeight } = useWindowDimensions();
  const pinned = windowHeight >= MIN_PINNED_HEIGHT;
  const { colors } = useTheme();
  const narrow = useNarrowText();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { showNotice } = useEngineActions();
  const [prefs] = useBrowserPrefs();
  const [phase, setPhase] = useState<'updating' | 'reading' | 'ready' | 'error'>('reading');
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<VideoSiteErrorDetails | null>(null);
  // The site your account was used for when reading the list, while it isn't on the list of sites: Download then offers
  // the two switches. Null when the read didn't need your account, or the site is already listed.
  const [accountSite, setAccountSite] = useState<string | null>(null);
  // A listed site has no prompt, but private entries still need the explicit choice from this read.
  const [privateSite, setPrivateSite] = useState<SignInUse | null>(null);
  const [useAccount, setUseAccount] = useState(true);
  const [alsoNextTime, setAlsoNextTime] = useState(false);
  const [title, setTitle] = useState('');
  const [entries, setEntries] = useState<VideoPlaylistEntry[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [noLink, setNoLink] = useState(0);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [quality, setQuality] = useState<PlaylistQuality | null>(null);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const nextStart = useRef(1);
  const token = useRef(0);
  // The account mode the first page was read with: later pages must use it too, or a playlist opened with
  // "Try again with my account" falls back to `auto` and its remaining pages are refused.
  const modeRef = useRef<SignInMode | undefined>(undefined);
  // The native read this screen is waiting on, so leaving the screen or starting another read can stop it.
  const readIdRef = useRef<string | null>(null);
  const startingRef = useRef(false);
  const footerScroll = useRef<ScrollViewInstance>(null);
  const footerPositioned = useRef(false);

  useEffect(() => {
    if (!pinned || phase !== 'ready') footerPositioned.current = false;
  }, [pinned, phase]);

  useEffect(() => {
    if (pinned && startError) footerScroll.current?.scrollTo({ y: 0, animated: false });
  }, [pinned, startError]);

  const chosen: PlaylistQuality = quality ?? defaultPlaylistQuality(prefs.streamQuality, prefs.videoType, url);

  const stopRead = useCallback(() => {
    const id = readIdRef.current;
    readIdRef.current = null;
    if (id) void maglevEngine.videoSitesCancel(id);
  }, []);

  const newReadId = (privateList = false) =>
    `playlist-${privateList ? 'private-' : ''}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  const usedHandoff = useRef<string | undefined>(undefined);
  const privateUrl = useRef<string | undefined>(undefined);
  const [privatePageUrl, setPrivatePageUrl] = useState<string>();
  const privatePage = privateOpen || privatePageUrl === url;
  const rememberPrivatePage = useCallback(() => {
    privateUrl.current = url;
    setPrivatePageUrl(url);
    if (modeRef.current !== 'on') modeRef.current = 'off';
  }, [url]);
  const read = useCallback(async (asked?: SignInMode) => {
    const privateList = privateOpen || privateUrl.current === url;
    const mode = privateReadMode(asked, privateList);
    if (!url) {
      setErrorCode('PLAYLIST_EMPTY');
      setErrorDetails(null);
      setError(videoSiteErrorMessage('PLAYLIST_EMPTY'));
      setPhase('error');
      return;
    }
    stopRead();
    const mine = ++token.current;
    modeRef.current = mode;
    // The list before this one may have been started: that is not this one's to wait for.
    startingRef.current = false;
    setStarting(false);
    setStartError('');
    setPhase('reading');
    nextStart.current = 1;
    setAccountSite(null);
    setPrivateSite(null);
    const handoff = !asked && !privateList && playlistRead !== usedHandoff.current ? playlistRead : undefined;
    if (handoff) usedHandoff.current = handoff;
    const readId = handoff ?? newReadId(privateList);
    readIdRef.current = readId;
    const res = await maglevEngine.videoSitesResolvePlaylist(url, 1, readId, mode);
    if (readIdRef.current === readId) readIdRef.current = null;
    if (mine !== token.current) return;
    if (!res.ok) {
      if (res.details?.private_read === true) rememberPrivatePage();
      setErrorCode(res.code ?? null);
      setErrorDetails(res.details ?? null);
      setError(videoSiteErrorMessage(res.code, res.details, isPostLink(url), isMusicLink(url)));
      setPhase('error');
      return;
    }
    let info;
    try {
      const raw = JSON.parse(res.json);
      if (raw.private_read === true) rememberPrivatePage();
      info = buildVideoPlaylistInfo(raw);
    } catch {
      info = null;
    }
    if (!info || info.entries.length === 0) {
      setErrorCode('PLAYLIST_EMPTY');
      setErrorDetails(null);
      setError(videoSiteErrorMessage('PLAYLIST_EMPTY'));
      setPhase('error');
      return;
    }
    // Native may have switched to private mode while the picker was opening.
    if (!privateOpen && privateUrl.current !== url) void maglevEngine.noteNewsUse('video');
    nextStart.current = info.next ?? 1 + PAGE;
    setTitle(info.title);
    setEntries(info.entries);
    setTotal(info.total);
    setNoLink(info.noLink);
    setMore(info.truncated);
    setMoreFailed(false);
    setPicked(new Set(info.entries.filter((e) => !e.unavailable).map((e) => e.url)));
    setUseAccount(true);
    setAlsoNextTime(false);
    // The switches only make sense for a site that isn't on the list yet (a listed site already uses your account).
    // The list shows only once that is known: a Download tapped before it would leave out the account choice.
    const used = res.signIn?.used ? res.signIn.site : null;
    setPrivateSite((privateOpen || privateUrl.current === url) && mode === 'on' && used ? res.signIn : null);
    if (used) {
      try {
        const st = await maglevEngine.signInStatus(used);
        if (mine !== token.current) return;
        if (st.ok && !st.listed) setAccountSite(used);
      } catch {
        if (mine !== token.current) return;
      }
    }
    setPhase('ready');
  }, [url, stopRead, privateOpen, playlistRead, rememberPrivatePage]);

  useEffect(() => {
    void read();
    return () => {
      token.current++;
      stopRead();
    };
  }, [read, stopRead]);

  // Update now: the person asked, so this may use mobile data even with "Update on mobile data" off. Then the same
  // playlist is read again with the new copy, and with the account choice of the read that failed.
  const updateReader = useCallback(async () => {
    stopRead();
    const mine = ++token.current;
    setPhase('updating');
    let limit: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((resolve) => {
      limit = setTimeout(() => resolve(null), 240_000);
    });
    const res = await Promise.race([maglevEngine.videoSitesUpdate(), late]);
    clearTimeout(limit);
    if (mine !== token.current) return;
    if (res?.ok && res.status !== 'failed') {
      setPhase('reading');
      void read(modeRef.current);
      return;
    }
    setError((res?.ok ? readerStartHelp(res.failure) : null) ?? videoSitesCopy.add.updateFailed);
    setPhase('error');
  }, [read, stopRead]);

  const loadMore = async () => {
    if (loadingMore) return;
    const mine = token.current;
    setLoadingMore(true);
    setMoreFailed(false);
    const readId = newReadId(privateOpen || privateUrl.current === url);
    readIdRef.current = readId;
    const res = await maglevEngine.videoSitesResolvePlaylist(url, nextStart.current, readId, modeRef.current);
    if (readIdRef.current === readId) readIdRef.current = null;
    if (mine !== token.current) return;
    setLoadingMore(false);
    if (!res.ok && res.details?.private_read === true) rememberPrivatePage();
    let info;
    try {
      const raw = res.ok ? JSON.parse(res.json) : null;
      if (raw?.private_read === true) rememberPrivatePage();
      info = raw ? buildVideoPlaylistInfo(raw) : null;
    } catch {
      info = null;
    }
    if (!info) {
      setMoreFailed(true);
      return;
    }
    nextStart.current = info.next ?? nextStart.current + PAGE;
    const seen = new Set(entries.map((e) => e.url));
    const fresh = info.entries.filter((e) => !seen.has(e.url));
    setEntries((list) => [...list, ...fresh]);
    setPicked((set) => {
      const next = new Set(set);
      for (const e of fresh) if (!e.unavailable) next.add(e.url);
      return next;
    });
    setNoLink((n) => n + info.noLink);
    setMore(info.truncated);
  };

  const toggle = (e: VideoPlaylistEntry, on: boolean) => {
    if (e.unavailable) return;
    haptic('select');
    setPicked((set) => {
      const next = new Set(set);
      if (on) next.add(e.url);
      else next.delete(e.url);
      return next;
    });
  };

  const selectAll = () => {
    haptic('tap');
    setPicked(new Set(entries.filter((e) => !e.unavailable).map((e) => e.url)));
  };
  const clearAll = () => {
    haptic('tap');
    setPicked(new Set());
  };

  const rangeIdx = rangeIndexes(from, to, entries.length);
  const rangeBad = (from.trim() !== '' || to.trim() !== '') && !rangeIdx;
  const applyRange = () => {
    if (!rangeIdx) return;
    haptic('commit');
    setPicked((set) => {
      const next = new Set(set);
      for (const i of rangeIdx) if (!entries[i].unavailable) next.add(entries[i].url);
      return next;
    });
    setRangeOpen(false);
  };

  const count = picked.size;
  // The rows slide in as the playlist arrives, like the files of a torrent.
  const arriving = useArrival(entries.length > 0);
  const settleMorph = useMorphSettle();
  const start = async () => {
    if (startingRef.current || count === 0) return;
    // Another playlist can take this screen while this one is sent, or the person leaves.
    const mine = token.current;
    startingRef.current = true;
    setStarting(true);
    setStartError('');
    // One add takes at most `addLimit` videos; the screen says so before the tap (`capNote`).
    // A file's number is its place in the whole list, not among the picked ones, so a later add of the rest carries on from it.
    const width = Math.max(total ?? 0, entries.length);
    // The same place is a song's track number in its tags, numbering setting or not. The list's size goes with it only when
    // it is known: the site said it, or every page is loaded.
    const size = total != null ? width : more ? null : entries.length;
    const list = entries
      .map((e, i) => ({ e, position: i + 1 }))
      .filter(({ e }) => picked.has(e.url))
      .slice(0, C.addLimit)
      .map(({ e, position }) => ({
        id: e.id, title: e.title, url: e.url, ...(prefs.playlistNumbering ? { number: playlistNumber(position, width) } : {}),
        trackNumber: position, ...(size ? { totalTracks: size } : {}),
      }));
    const privateQueue = privateOpen || privateUrl.current === url;
    const signIn = privateReadMode(modeRef.current, privateQueue);
    const queueSite = privateQueue ? privateSite?.site : accountSite;
    const res = await maglevEngine.videoQueueStart({
      title,
      pageUrl: url,
      quality: chosen,
      ...(privateQueue ? { noSite: true } : {}),
      // Each video is read again by the queue: without your account too, unless you asked for it here.
      ...(privateQueue && signIn === 'off' ? { signIn } : {}),
      ...(prefs.playlistFolders && title.trim() ? { subfolder: title.trim() } : {}),
      // The audio settings are snapshotted now, so a change in Settings mid-queue doesn't change later videos.
      ...(chosen === 'audio' ? { audio: { audioFormat: prefs.audioFormat, audioQuality: prefs.audioQuality, mp3Bitrate: prefs.mp3Bitrate } } : {}),
      entries: list,
      // `useAccount` only ever travels with the site it is for.
      ...(queueSite ? { usedSite: queueSite, useAccount } : {}),
      ...(privateSite?.postGeneration && useAccount ? { postGeneration: privateSite.postGeneration } : {}),
    });
    if (!res.ok) {
      const why = isVideoSiteErrorCode(res.code) ? videoSiteErrorMessage(res.code, res.details, isPostLink(url), isMusicLink(url)) : C.startFailed;
      haptic('fail');
      const say = () => showNotice({ message: why, error: true });
      if (mine !== token.current || !inFront(say)) say();
      if (mine !== token.current) return;
      startingRef.current = false;
      setStarting(false);
      setStartError(why);
      return;
    }
    // Also use it next time: the site joins the list. The queue is already running, so a refusal here costs nothing.
    if (accountSite && alsoNextTime) await maglevEngine.signInAddSite(accountSite);
    haptic('commit');
    // The button has become the bar: let it finish before the screen changes. It stays the bar until then.
    await settleMorph();
    if (mine !== token.current) return;
    leave(() => router.replace({ pathname: '/choose-videos', params: { queue: res.id } }));
  };

  if (phase === 'updating' || phase === 'reading') {
    return (
      <Screen title={C.title} onBack={onClose}>
        <View style={styles.centered}>
          <Text style={styles.heading} accessibilityLiveRegion="polite">{phase === 'updating' ? videoSitesCopy.add.updating : C.reading}</Text>
          <View style={styles.loadingBar}>
            <ProgressBar indeterminate decorative />
          </View>
          <Button label={addCopy.cancel} variant="ghost" onPress={onClose} />
        </View>
      </Screen>
    );
  }
  if (phase === 'error' && errorCode && isSignInCode(errorCode)) {
    return (
      <Screen title={C.title} onBack={onClose} scroll>
        <SignInErrorBlock
          code={errorCode}
          details={errorDetails}
          pageUrl={url}
          privateLink={privatePage}
          onTryWithAccount={() => void read('on')}
          onRetry={() => void read('auto')}
          onClose={onClose}
        />
      </Screen>
    );
  }
  if (phase === 'error') {
    // The buttons are the code's own steps, as on Add a link: a site that blocks the reader or a page Maglev can't read
    // offers Maglev's browser, Try again only shows where a second read can work, and Update now where the message names it.
    const steps = videoSiteErrorAction(errorCode ?? undefined);
    const button = (step: VideoSiteErrorStep) => {
      if (step === 'close' || (step === 'browser' && privatePage && !prefs.privateBrowsing)) {
        return { label: C.back, onPress: onClose };
      }
      if (step === 'browser') {
        return {
          label: signInCopy.openInBrowser,
          accessibilityLabel: BROWSER_ACTION_ACCESSIBILITY_LABEL,
          onPress: () => {
            if (!privatePage || getBrowserPrefs().privateBrowsing) openBrowser(router, { url }, 'replace');
          },
        };
      }
      return step === 'update'
        ? { label: videoSitesCopy.add.updateNow, onPress: () => void updateReader() }
        : { label: C.tryAgain, onPress: () => void read() };
    };
    // A code with its own title says it; the rest keep the playlist's.
    const hideBrowser = steps.primary === 'browser' && privatePage && !prefs.privateBrowsing;
    const ownTitle = errorCode ? videoReadErrorTitle(errorCode, isPostLink(url), isMusicLink(url)) : null;
    return (
      <Screen title={C.title} onBack={onClose} scroll>
        <EmptyBlock
          icon="warning"
          error
          pairedActions
          title={ownTitle && ownTitle !== videoReadErrorTitle(null, isPostLink(url), isMusicLink(url)) ? ownTitle : C.readFailedTitle}
          body={error}
          primary={button(steps.primary)}
          secondary={hideBrowser ? undefined : steps.secondary ? button(steps.secondary) : steps.primary === 'close' ? undefined : { label: C.back, onPress: onClose }}
        />
      </Screen>
    );
  }

  const header = (
    <View style={styles.header}>
      <Text style={styles.listTitle} numberOfLines={2} accessibilityRole="header">{title}</Text>
      {more && total ? <Text style={styles.meta}>{C.showingFirst(entries.length, total)}</Text> : null}
      {noLink > 0 ? <Text style={styles.meta}>{C.noLink(noLink)}</Text> : null}
      <Text style={styles.count} accessibilityLiveRegion="polite">{C.picked(count, entries.length)}</Text>
      <View style={styles.actions}>
        <Button label={C.selectAll} variant="secondary" onPress={selectAll} />
        <Button label={C.clear} variant="secondary" onPress={clearAll} />
        <Button label={C.pickRange} variant="secondary" onPress={() => { setFrom(''); setTo(''); setRangeOpen(true); }} />
      </View>
      <ChipGroup label={C.qualityLabel} options={QUALITY_OPTIONS} value={chosen} onChange={(q) => { haptic('select'); setQuality(q); }} />
      <View style={styles.pickerExtras}>
        {accountSite ? (
          <>
            <ListRow
              title={signInCopy.queueUseAccount(count)}
              accessory={<Toggle value={useAccount} onValueChange={setUseAccount} accessibilityLabel={signInCopy.queueUseAccount(count)} disabled={starting} />}
            />
            <ListRow
              title={signInCopy.queueNextTime(accountSite)}
              accessory={<Toggle value={alsoNextTime} onValueChange={setAlsoNextTime} accessibilityLabel={signInCopy.queueNextTime(accountSite)} disabled={starting} />}
            />
            {accountSite === 'youtube.com' ? <Text style={styles.meta}>{signInCopy.ytRisk}</Text> : null}
          </>
        ) : null}
        {count > C.addLimit ? <Text style={styles.meta}>{C.capNote(C.addLimit, count)}</Text> : null}
      </View>
    </View>
  );

  const pickerFooter = (
    <View style={styles.bottom}>
      {startError ? <Banner tone="danger" title={startError} /> : null}
      <Text style={styles.picked}>{count === 0 ? C.pickAtLeastOne : C.toDownload(Math.min(count, C.addLimit))}</Text>
      <ButtonPair>
        <MorphButton label={C.download} morphed={starting} disabled={count === 0} onPress={() => void start()} />
        <Button label={addCopy.cancel} variant="secondary" size="lg" fullWidth disabled={starting} onPress={onClose} />
      </ButtonPair>
    </View>
  );

  const moreFooter = more ? (
    <View style={styles.moreWrap}>
      {moreFailed ? <Banner tone="danger" title={videoSiteErrorMessage('SITE_FAILED', null, isPostLink(url), isMusicLink(url))} /> : null}
      <Button label={loadingMore ? C.loadingMore : C.loadMore} variant="secondary" disabled={loadingMore} fullWidth onPress={() => void loadMore()} />
    </View>
  ) : null;

  const footer = pinned
    ? moreFooter ?? undefined
    : (
      <>
        {moreFooter}
        {pickerFooter}
      </>
    );

  return (
    <Screen title={C.title} onBack={onClose}>
      <FlatList
        data={entries}
        keyExtractor={(e) => e.url}
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        extraData={picked}
        renderItem={({ item, index }) => {
          const on = picked.has(item.url);
          const dur = formatPlaylistDuration(item.durationSec);
          return (
            <ArrivalSlide index={arriving ? index : undefined}>
            <View style={styles.row}>
              <Checkbox checked={on} disabled={item.unavailable} onChange={(next) => toggle(item, next)} accessibilityLabel={[`${index + 1}. ${item.title}`, item.unavailable ? C.unavailable : dur].filter(Boolean).join(', ')} />
              <PressableScale
                style={styles.rowPress}
                onPress={() => toggle(item, !on)}
                disabled={item.unavailable}
                importantForAccessibility="no"
                accessibilityElementsHidden
              >
                <RowThumb uri={privatePage ? null : item.thumbnail} style={narrow ? styles.thumbCompact : styles.thumb} />
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, item.unavailable && styles.rowMuted]} numberOfLines={narrow ? undefined : 2}>{`${index + 1}. ${item.title}`}</Text>
                  {item.unavailable ? <Text style={styles.rowMeta}>{C.unavailable}</Text> : dur ? <Text style={styles.rowMeta}>{dur}</Text> : null}
                </View>
              </PressableScale>
            </View>
            </ArrivalSlide>
          );
        }}
      />
      {pinned ? (
        <ScrollView
          ref={footerScroll}
          style={[styles.bottomScroll, { maxHeight: windowHeight * 0.45 }]}
          onContentSizeChange={() => {
            if (!footerPositioned.current) {
              footerPositioned.current = true;
              footerScroll.current?.scrollToEnd({ animated: false });
            }
          }}
        >
          {pickerFooter}
        </ScrollView>
      ) : null}
      <Sheet visible={rangeOpen} onClose={() => setRangeOpen(false)} title={C.rangeTitle} subtitle={C.rangeHelper}>
        <View style={styles.sheetBody}>
          <TextField label={C.from} value={from} onChangeText={setFrom} placeholder="1" keyboardType="number-pad" mono onSurface maxLength={5} />
          <TextField
            label={C.to}
            value={to}
            onChangeText={setTo}
            placeholder={String(entries.length)}
            keyboardType="number-pad"
            mono
            onSurface
            maxLength={5}
            error={rangeBad ? C.rangeError(entries.length) : undefined}
          />
          <ButtonPair>
            <Button label={C.pickThese} fullWidth disabled={!rangeIdx} onPress={applyRange} />
            <Button label={addCopy.cancel} variant="secondary" fullWidth onPress={() => setRangeOpen(false)} />
          </ButtonPair>
        </View>
      </Sheet>
    </Screen>
  );
}

// ---------- Queue ----------

function QueueView({ id, onClose }: { id: string; onClose: () => void }) {
  const { height: windowHeight } = useWindowDimensions();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { showNotice } = useEngineActions();
  const router = useRouter();
  const [prefs] = useBrowserPrefs();
  const focused = useIsFocused();
  const lastSnapshot = useRef<string | null>(null);
  const [queue, setQueue] = useState<VideoQueue | null>(null);
  const [gone, setGone] = useState(false);
  const [stopping, setStopping] = useState(false);
  const stopInFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  const [stopFailed, setStopFailed] = useState(false);
  const [accountStopFailed, setAccountStopFailed] = useState(false);
  const [noRoom, setNoRoom] = useState(false);
  const [undoRefused, setUndoRefused] = useState(false);
  const retriedPostUndo = useRef(false);
  const reload = useRef<() => void>(() => {});
  const footerScroll = useRef<ScrollViewInstance>(null);
  const footerPositioned = useRef(false);
  const narrow = useNarrowText();

  // A batch is also live while it waits for Wi-Fi and while it removes what Undo took back.
  const running = queue?.state === 'running' || queue?.state === 'waitingNetwork' || queue?.state === 'undoing';
  const settled = queue !== null && !running;
  const isBatch = !!queue?.batch;

  useEffect(() => { if (!settled) footerPositioned.current = false; }, [settled]);

  useEffect(() => {
    if (!focused) return;
    let alive = true;
    let active = AppState.currentState === 'active';
    let generation = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failedReads = 0;
    const tick = async () => {
      if (!active) return;
      const mine = ++generation;
      const res = await maglevEngine.videoWorkList().catch(() => null);
      if (!alive || mine !== generation) return;
      if (!res?.ok) {
        // A read that failed (the engine is still starting after a launch from the notification) says nothing about the
        // queue, so it is asked again before the screen claims the list is gone.
        failedReads += 1;
        if (failedReads >= READ_RETRIES) setGone(true);
        else timer = setTimeout(() => void tick(), READ_RETRY_MS);
        return;
      }
      failedReads = 0;
      const found = res.queues.find((q) => q.id === id) ?? null;
      if (!found) {
        if (retriedPostUndo.current) {
          retriedPostUndo.current = false;
          onClose();
          return;
        }
        lastSnapshot.current = null;
        setQueue(null);
        setGone(true);
        return;
      }
      // The list carries a batch's counts only; its entries come from the one-queue call.
      let shown = found;
      if (found.batch) {
        const full = await maglevEngine.linkQueueGet(id).catch(() => null);
        if (!alive || mine !== generation) return;
        if (full?.ok) shown = { ...found, entries: full.queue.entries };
      }
      setGone(false);
      const snapshot = JSON.stringify(shown);
      if (snapshot !== lastSnapshot.current) {
        lastSnapshot.current = snapshot;
        setQueue(shown);
      }
      // A completed cleanup can still change an ended queue.
      if (found.state === 'running' || found.state === 'waitingNetwork' || found.state === 'undoing' || found.cleanupPending) timer = setTimeout(() => void tick(), POLL_MS);
    };
    reload.current = () => {
      if (timer) clearTimeout(timer);
      void tick();
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (active === (state === 'active')) return;
      active = state === 'active';
      generation++;
      if (timer) clearTimeout(timer);
      if (active) void tick();
    });
    if (active) void tick();
    return () => {
      subscription.remove();
      reload.current = () => {};
      alive = false;
      generation++;
      if (timer) clearTimeout(timer);
    };
  }, [focused, id, onClose]);

  const tryWithAccount = async () => {
    if (busy || stopInFlight.current) return;
    stopInFlight.current = true;
    setBusy(true);
    try {
      haptic('tap');
      const res = await maglevEngine.videoQueueRetryWithAccount(id);
      setRefused(!res.ok);
      if (res.ok) reload.current();
    } catch {
      setRefused(true);
    } finally {
      stopInFlight.current = false;
      setBusy(false);
    }
  };

  const stopAccount = async () => {
    if (busy || stopInFlight.current) return;
    stopInFlight.current = true;
    setBusy(true);
    try {
      const result = await maglevEngine.videoQueueStopAccount(id);
      setAccountStopFailed(!result.ok);
    } catch {
      setAccountStopFailed(true);
    } finally {
      stopInFlight.current = false;
      setBusy(false);
      reload.current();
    }
  };

  const stop = async () => {
    if (busy || stopInFlight.current) return;
    stopInFlight.current = true;
    setStopping(true);
    setStopFailed(false);
    try {
      haptic('tap');
      const res = await maglevEngine.videoQueueStop(id);
      setStopFailed(!res.ok);
    } catch {
      setStopFailed(true);
    } finally {
      stopInFlight.current = false;
      setStopping(false);
      reload.current();
    }
  };

  const done = async () => {
    if (busy || stopInFlight.current) return;
    if (queue && (queuePaused(queue) || queue.cleanupPending || queue.undoRetryable)) { onClose(); return; }
    setBusy(true);
    // Entries that wait, for their site or for space, are only in this list, so Done just closes it. Remove forgets it.
    if (queue && keepsWaiting(queue)) await maglevEngine.videoWorkSeen(id);
    else await maglevEngine.videoWorkDismiss(id);
    onClose();
  };

  const retryUndo = async () => {
    if (busy || stopInFlight.current || queue?.state !== 'undoIncomplete' || !queue.undoRetryable) return;
    stopInFlight.current = true;
    setBusy(true);
    try {
      haptic('tap');
      const result = await (queue.batch ? maglevEngine.linkQueueUndo(id) : maglevEngine.videoWorkCancel(id));
      retriedPostUndo.current = !queue.batch && result.ok;
      setUndoRefused(!result.ok);
    } catch {
      setUndoRefused(true);
    } finally {
      stopInFlight.current = false;
      setBusy(false);
      reload.current();
    }
  };

  const remove = async () => {
    if (busy) return;
    setBusy(true);
    const res = await maglevEngine.videoWorkDismiss(id);
    if (res.ok) return onClose();
    // Refused because the list runs again since this screen read it: show it as it is.
    setBusy(false);
    reload.current();
  };

  // A finished list runs its failed videos again where it is, so the ones that went in keep their place in the list.
  const retryFailedHere = async (entryId?: string) => {
    if (busy || stopInFlight.current) return;
    stopInFlight.current = true;
    setBusy(true);
    try {
      haptic('tap');
      const res = await maglevEngine.videoQueueRetryFailed(id, entryId ?? null);
      if (!res.ok) {
        haptic('fail');
        setRefused(true);
        return;
      }
      setRefused(false);
      setStopping(false);
      reload.current();
    } catch {
      haptic('fail');
      setRefused(true);
    } finally {
      stopInFlight.current = false;
      setBusy(false);
    }
  };

  const retry = async () => {
    if (!queue || busy || stopInFlight.current) return;
    if (queue.state === 'done') {
      await retryFailedHere();
      return;
    }
    const again = retryableEntries(queue.entries, queue.state, queue.cleanupPending).map((e) => ({ id: e.id, title: e.title, url: e.url, ...(e.kind === 'photo' || e.kind === 'video' ? { kind: e.kind } : {}), ...(e.number ? { number: e.number } : {}), ...(e.trackNumber ? { trackNumber: e.trackNumber } : {}), ...(e.totalTracks ? { totalTracks: e.totalTracks } : {}) }));
    if (again.length === 0) return;
    stopInFlight.current = true;
    setBusy(true);
    try {
      setNoRoom(false);
      // With no room left the new list would end at once the same way. A failed read of the free space decides nothing.
      if (queue.state === 'full') {
        const space = await maglevEngine.getFreeSpace(queue.folder ?? null).catch(() => null);
        if (space?.ok && noRoomLeft(space)) {
          haptic('fail');
          setNoRoom(true);
          return;
        }
        const res = await maglevEngine.videoQueueRetryFailed(id);
        if (!res.ok) {
          haptic('fail');
          setRefused(true);
          return;
        }
        setRefused(false);
        setStopping(false);
        haptic('commit');
        reload.current();
        return;
      }
      // The queue hands back what it started with; the Video quality setting only covers a queue that predates that.
      const res = await maglevEngine.videoQueueStart({
        title: queue.title,
        pageUrl: queue.pageUrl,
        quality: queue.quality ?? defaultPlaylistQuality(prefs.streamQuality, prefs.videoType, queue.pageUrl),
        ...(queue.audio ? { audio: queue.audio } : {}),
        ...(queue.folder ? { folder: queue.folder } : {}),
        ...(queue.subfolder ? { subfolder: queue.subfolder } : {}),
        signIn: queue.signIn ?? 'auto',
        usedSite: queue.usedSite ?? null,
        ...(queue.noSite ? { noSite: true } : {}),
        entries: again,
      });
      if (!res.ok) {
        haptic('fail');
        return;
      }
      // The new list has started. A refusal to retire the old one must not invite a second start.
      const dismissed = await maglevEngine.videoWorkDismiss(id).catch(() => null);
      if (!dismissed?.ok) showNotice({ message: notices.engine.removeFailed(queue.title || C.title), error: true });
      haptic('commit');
      router.replace({ pathname: '/choose-videos', params: { queue: res.id } });
    } catch {
      haptic('fail');
      setRefused(true);
    } finally {
      stopInFlight.current = false;
      setBusy(false);
    }
  };

  if (gone && !queue) {
    return (
      <Screen title={C.title} onBack={onClose}>
        <EmptyBlock icon="warning" title={C.gone} primary={{ label: C.done, onPress: onClose }} />
      </Screen>
    );
  }
  if (!queue) {
    return (
      <Screen title={C.title} onBack={onClose}>
        <View style={styles.centered}>
          <Text style={styles.heading} accessibilityLiveRegion="polite">{C.reading}</Text>
          <View style={styles.loadingBar}>
            <ProgressBar indeterminate decorative />
          </View>
        </View>
      </Screen>
    );
  }

  const cleanupPending = !!queue.cleanupPending;
  const canStopAdding = queue.state === 'running' || queue.state === 'waitingNetwork';
  const canRetryStop = settled && (cleanupPending || stopFailed);
  const accountAction = accountStopFailed || (canStopAdding && queue.usesAccount) ? (
    <Button label={signInCopy.queueStopAccount} variant="secondary" fullWidth disabled={busy || stopping} onPress={() => void stopAccount()} />
  ) : null;
  const stopAction = canStopAdding || canRetryStop ? (
    <Button label={stopping ? C.stopping : canStopAdding ? C.stopAdding : C.tryAgain}
      accessibilityLabel={canRetryStop && !stopping ? C.cleanupFailed : undefined}
      variant="secondary" fullWidth disabled={busy || stopping} onPress={() => void stop()} />
  ) : null;

  const added = isBatch ? queue.counts?.added ?? addedCount(queue.entries) : addedCount(queue.entries);
  // Already in Maglev is said apart from what this list added (a batch's summary counts it its own way).
  const already = isBatch ? 0 : alreadyCount(queue.entries);
  const needAccount = isBatch ? 0 : needAccountCount(queue);
  const sites = Object.keys(queue.stoppedSites ?? {});
  const stoppedLine = isBatch ? (sites.length ? sites.map((site) => BC.siteStopped(site)).join(' ') : null) : listStoppedLine(queue);
  // A batch of links offers Try again only after it filled the storage; its failed links are added again by hand.
  const undoIncomplete = queue.state === 'undoIncomplete';
  const reopen = settled && !undoIncomplete ? reselectPost(queue) : null;
  // What a finished list's site stopped before its turn has not failed: one tap on Resume goes on with all of it.
  const unreached = reopen ? 0 : unreachedCount(queue);
  const retryable = (isBatch && queue.state !== 'full') || reopen || undoIncomplete ? 0 : queue.state === 'done' ? bulkRetryCount(queue) ?? safeBulkRetryCount(queue) : retryableEntries(queue.entries, queue.state, queue.cleanupPending).length;
  const batchFailed = (queue.counts?.failed ?? 0) + (queue.counts?.timeout ?? 0);
  const requested = queue.total + (queue.omittedVideos ?? 0);
  const headline = queuePaused(queue) ? workRowCopy.paused : undoIncomplete
    ? BC.summaryUndoIncomplete
    : queue.state === 'undone'
      ? BC.summaryUndone
      : queue.state === 'undoing'
        ? BC.line.removing
        : isBatch
          ? running ? BC.line.adding(batchDone(queue), queue.total) : BC.summary(added, queue.total, batchFailed)
          : running
            ? C.adding(Math.min(queue.done + 1, queue.total), queue.total)
            : queue.state === 'full'
              ? C.summary.full(added, requested, already)
              : queue.state === 'stopped'
                ? C.summary.stopped(added, requested, already)
                : C.summary.done(added, requested, notAddedCount(queue.entries), already);

  return (
    <Screen title={isBatch ? BC.detailsTitle : queue.title || C.title} onBack={onClose}>
      <FlatList
        data={queue.entries}
        keyExtractor={(e, i) => `${e.id}-${i}`}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text style={styles.count} accessibilityLiveRegion="polite">{headline}</Text>
            {reopen ? <Text style={styles.meta}>{C.oldSelection}</Text> : null}
            {queue.omittedVideos ? <Text style={styles.meta}>{C.omittedVideos(queue.omittedVideos)}</Text> : null}
            {stoppedLine ? <Text style={styles.meta}>{stoppedLine}</Text> : null}
            {needAccount > 0 && !running ? <Text style={styles.meta}>{signInCopy.queueNeedAccount(needAccount)}</Text> : null}
            {refused ? <Banner tone="danger" title={signInCopy.queueRetryFailed} /> : null}
            {undoRefused ? <Banner tone="danger" title={BC.undoRetryFailed} /> : null}
            {stopFailed ? <Banner tone="danger" title={C.stopFailed} /> : null}
            {cleanupPending && !stopFailed ? <Banner tone="danger" title={C.cleanupFailed} /> : null}
            {accountStopFailed ? <Banner tone="danger" title={C.accountStopFailed} /> : null}
            {accountAction || stopAction ? (
              <View style={styles.headerActions}>
                {accountAction && stopAction ? <ButtonPair keepOrder>{accountAction}{stopAction}</ButtonPair> : accountAction ?? stopAction}
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item, index }) => {
          const failed = item.result === 'failed';
          // One failed video can run again by itself once the list has ended.
          const canRetryOne = !reopen && !isBatch && settled && queue.state === 'done' && (failed || item.result === 'timeout') && !blocksRetry(item.code);
          return (
            <View style={[styles.resultRow, canRetryOne && !narrow && styles.resultRowInline]}>
              <View style={narrow ? undefined : styles.resultText}>
              <Text style={styles.rowTitle} numberOfLines={2}>{`${index + 1}. ${item.title}`}</Text>
              <Text style={[styles.rowMeta, failed && styles.failed]}>{item.undoUnconfirmed ? BC.removalUnconfirmed : reopen && item.result === 'listStopped' ? signInCopy.queueListStopped : isBatch && failed ? batchFailureLabel(item.code) ?? entryResultLabel(item, BC.results, BC.failedByKind) : entryResultLabel(item, isBatch ? BC.results : C.results)}</Text>
              </View>
              {canRetryOne ? <Button label={C.tryAgain} variant="secondary" disabled={busy} onPress={() => void retryFailedHere(item.id)} /> : null}
            </View>
          );
        }}
      />
      {settled ? (
        <ScrollView ref={footerScroll} style={[styles.bottomScroll, { maxHeight: windowHeight * 0.55 }]}
          onContentSizeChange={() => {
            if (!footerPositioned.current) {
              footerPositioned.current = true;
              footerScroll.current?.scrollToEnd({ animated: false });
            }
          }}>
        <View style={styles.bottom}>
          {reopen ? <Button label={C.chooseAgain} variant="secondary" size="lg" fullWidth disabled={busy} onPress={() => router.push({ pathname: '/download-options', params: reopen })} /> : null}
          {!undoIncomplete && !reopen && canTryWithAccount(queue) ? <Button label={signInCopy.queueTryWithAccount} variant="secondary" size="lg" fullWidth disabled={busy || stopping} onPress={() => void tryWithAccount()} /> : null}
          {undoIncomplete && queue.undoRetryable ? <Button label={cleanupPending ? BC.undo : C.tryAgain} variant="secondary" size="lg" fullWidth disabled={busy || stopping} onPress={() => void retryUndo()} /> : null}
          {noRoom ? <Banner tone="danger" title={notices.engine.retryNoSpace} /> : null}
          <QueueActions
            canRetry={retryable > 0}
            canRemove={keepsWaiting(queue) && !queuePaused(queue) && !queue.cleanupPending && !queue.undoRetryable}
            retryLabel={queue.state !== 'done' ? C.tryAgain : unreached > 0 ? workRowCopy.resume : bulkRetryCount(queue) === null ? C.tryAgain : C.tryAgainFailed(retryable)}
            busy={busy || stopping}
            onRetry={() => void retry()}
            onRemove={() => void remove()}
            onDone={() => void done()}
          />
        </View>
        </ScrollView>
      ) : null}
    </Screen>
  );
}

/** What a failed link in Add multiple links says: its check's own reason, or null to fall back to the one-link message. */
function batchFailureLabel(code?: string | null): string | null {
  if (code === 'NOT_A_FILE_NO_VIDEO') return BC.notAFile;
  return code ? (BC.failures as Record<string, string>)[code] ?? null : null;
}

/** Keeps Done below Remove so a repeated tap on Done cannot remove the waiting list. */
function QueueActions({ canRetry, canRemove, retryLabel, busy, onRetry, onRemove, onDone }: {
  canRetry: boolean;
  canRemove: boolean;
  retryLabel: string;
  busy: boolean;
  onRetry: () => void;
  onRemove: () => void;
  onDone: () => void;
}) {
  const retryButton = <Button label={retryLabel} variant="secondary" size="lg" fullWidth disabled={busy} onPress={onRetry} />;
  const removeButton = <Button label={workRowCopy.remove} variant="secondary" size="lg" fullWidth disabled={busy} onPress={onRemove} />;
  const doneButton = <Button label={C.done} size="lg" fullWidth disabled={busy} onPress={onDone} />;
  if (canRemove && canRetry) {
    return <><ButtonPair keepOrder>{removeButton}{retryButton}</ButtonPair>{doneButton}</>;
  }
  if (canRemove) return <ButtonPair>{doneButton}{removeButton}</ButtonPair>;
  return canRetry ? <ButtonPair>{doneButton}{retryButton}</ButtonPair> : doneButton;
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xxxl },
    heading: { ...type.bodyStrong, fontSize: type.size.xl, color: c.text, textAlign: 'center' },
    loadingBar: { width: '70%' },
    header: { padding: spacing.lg, gap: spacing.md, alignItems: 'flex-start' },
    headerActions: { alignSelf: 'stretch' },
    listTitle: { ...type.heading, fontSize: type.size.xl, color: c.text },
    meta: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    picked: { ...type.body, fontSize: type.size.sm, color: c.textMuted, textAlign: 'center' },
    count: { ...type.bodyStrong, fontSize: type.size.lg, color: c.text },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.sm, minHeight: touch.min },
    rowPress: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, paddingRight: spacing.lg, minHeight: touch.min },
    rowText: { flex: 1, justifyContent: 'center' },
    thumb: { width: 96, height: 54, borderRadius: radius.sm, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    thumbCompact: { width: 48, height: 27, borderRadius: radius.sm, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    pickerExtras: { alignSelf: 'stretch', gap: spacing.sm },
    rowTitle: { ...type.mono, fontSize: type.size.md, color: c.text },
    rowMuted: { color: c.textMuted },
    rowMeta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted, marginTop: spacing.xs },
    failed: { color: c.danger },
    resultRow: {
      marginHorizontal: spacing.lg,
      marginBottom: spacing.sm,
      padding: spacing.md,
      gap: spacing.md,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.md,
    },
    // A failed video's Try again sits beside its title and result; under them with large text on a narrow phone.
    resultRowInline: { flexDirection: 'row', alignItems: 'center' },
    resultText: { flex: 1 },
    moreWrap: { padding: spacing.lg, gap: spacing.sm },
    bottomScroll: { flexGrow: 0, flexShrink: 1 },
    bottom: { padding: spacing.lg, gap: spacing.sm, borderTopWidth: 1, borderTopColor: c.border },
    sheetBody: { gap: spacing.md, paddingBottom: spacing.lg },
  });
