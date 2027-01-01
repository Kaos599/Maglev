import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useNavigation } from 'expo-router';
import { getCookies, getDownloadCookies, previewStream, sanitizeFileName, type FoundItem, type StreamProbe, type StreamSelection } from 'maglev-engine';
import { explainStreamFailure, isPlaylistRefusal, mediaHelp } from '../../constants/mediaDiagnostics';
import { MediaDetails } from './MediaDetails';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions, useEngineState } from '../../context/EngineContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { streamBitrate } from '../../constants/format';
import { haptic } from '../../constants/haptics';
import { banners, copiedCopy, foundTray, mobileDataLine, notices, queueCopy, streamSheet } from '../../constants/copy';
import { useCopied } from '../motion';
import { probeErrorView } from '../../utils/downloadCopy';
import { useDownloadAdmission } from '../../utils/useDownloadAdmission';
import { duplicateNotice } from '../../utils/duplicateNotice';
import { queuedNotice, toTransfers } from '../../utils/queueNotice';
import { startFailedNotice } from '../../utils/startFailedNotice';
import { useUnreadFailure } from '../../utils/useUnreadFailure';
import { NoSpaceBanner } from '../add/NoSpaceBanner';
import { isOwnNetworkHost } from '../../utils/ownNetwork';
import { debugActionsOn } from '../../utils/debug/uiTrace';
import { hostOf } from '../../utils/browserUrl';
import { Banner, Button, ButtonPair, LoadingDots, MorphButton, RadioCard, TextField, useMorphSettle } from '../ui';
import { FloatingSheet, afterSheetCloses, NoteRow } from './FloatingSheet';
import { useSettings } from '../../context/SettingsContext';
import { privateRefusalText, streamHeaders, type RelinkTarget } from './FoundDownload';
import type { RelinkCompletion } from './useRelinkHandOff';
import { RELINK, looksLikeSameStream, relinkOutcome, takesStream } from '../transfers/relink';
import { probeStreamWithAgents, userAgentCandidates } from './streamProbe';
import { SaveToCard } from '../add/SaveToCard';
import { useSaveTo } from '../add/useSaveTo';
import { saveOptions } from '../../utils/saveChoice';
import { pageUrlOption } from './pageUrlOption';
import { noteStarted, visitOf } from './foundButtonMarks';
import { audioLabel, audioTracksFor, buildSelection, displayedAudio, isAudioOnly, needsAudioPicker, pickStreamVariant, qualityLabel, selectionBytes } from './streamChoice';
import { preferredStreamName } from './defaultName';
import { getBrowserPrefs } from '../../utils/prefs/browser';
import { browserTag, statsOption } from '../../utils/stats/tag';

/** Keep the original signed URL intact. Android also checks the resolved addresses of each media request. */
function previewSource(url: string, allowLan: boolean): boolean {
  try {
    const source = new URL(url);
    if (source.username || source.password) return false;
    if (source.protocol === 'http:' && source.hostname === '127.0.0.1') return !!source.port && debugActionsOn();
    return !allowLan && source.protocol === 'https:' && !isOwnNetworkHost(source.hostname);
  } catch {
    return false;
  }
}

type Phase = 'probing' | 'live' | 'ready' | 'error' | 'adding';

const STREAM_BANNERS = {
  STREAM_PROTECTED: banners.browser.streamProtected.title,
  STREAM_LIVE: banners.browser.streamLive.title,
  STREAM_UNSUPPORTED: banners.browser.streamUnsupported.title,
} as const;

interface Props {
  item: FoundItem | null;
  /** The title of the page the stream was found on. Prefills the name. */
  pageTitle?: string;
  /** The user agent the page used. Sent as the User-Agent. */
  userAgent?: string;
  /** The page address. Sent as the Referer when the item has none. */
  pageUrl?: string;
  /** The user approved this local-network address in Add a link. The probe and the download both need it. */
  allowLan?: boolean;
  /** A public link or current public browser selection can play live without opting into diagnostics. */
  allowLivePlayback?: boolean;
  mediaDiagnostics?: boolean;
  /** Another page replaced the one the stream came from. The sheet stays, but nothing more is tried on its own. */
  pageLeft?: boolean;
  onClose: () => void;
  /** Called instead of onClose after a download started (or was a duplicate). Defaults to onClose. */
  onStarted?: () => void;
  /** Called with the new download's id by a screen that knows the page in front itself. Else `pageUrl` is that page. */
  onAdded?: (id: string) => void;
  /** Resolves true once the link is on the clipboard: the check shows only then. */
  onCopyLink: (url: string) => Promise<boolean>;
  /** A download waiting for a new link from this page. A stream of its kind offers "Use this link" for it. */
  relink?: RelinkTarget | null;
  onRelinkDone?: RelinkCompletion;
  /** Opens a download's page (the View action on the notice). */
  onView?: (id: string) => void;
}

/** Pick a quality (and audio language) of an HLS or DASH stream, then Start. */
export function StreamSheet({ item, pageTitle, userAgent = '', pageUrl = '', allowLan = false, allowLivePlayback = false, mediaDiagnostics: diagnosticsAllowed = false, pageLeft = false, onClose, onStarted, onAdded, onCopyLink, relink = null, onRelinkDone, onView }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { onMeteredNetwork } = useEngineState();
  const { probeStream, resolveFreshStreamLink, startDownload, showNotice, refreshDownloadUrl } = useEngineActions();
  const { settings } = useSettings();
  const navigation = useNavigation();
  const last = useRef<FoundItem | null>(item);
  if (item) last.current = item;
  const it = item ?? last.current;

  const [copiedNow, flashCopied] = useCopied();
  // Starts again for each stream tapped (set below, where the choice lives).
  const resetSave = useRef(() => {});
  const [phase, setPhase] = useState<Phase>('probing');
  /** The add in flight is Add to queue, so that button shows the wait and not Start. */
  const [queuedAdd, setQueuedAdd] = useState(false);
  const [probe, setProbe] = useState<StreamProbe | null>(null);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [audioId, setAudioId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const pendingPreview = useRef<(() => void) | null>(null);
  const [opening, setOpening] = useState(false);
  const [previewFailure, setPreviewFailure] = useState<number | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [tries, setTries] = useState(0);
  const token = useRef(0);
  const editedRef = useRef(false);
  const nameOwner = useRef<object | null>(null);
  // The link and User-Agent the probe was answered with. The download must use the same pair.
  const [relinking, setRelinking] = useState(false);
  const accepted = useRef<{ url: string; userAgent: string; referer?: string | null } | null>(null);
  const explicitPick = useRef<{ token: number; id: string; done: RelinkCompletion; choice: StreamSelection | null } | null>(null);
  const actionAttempt = useRef<{ isStale: () => boolean } | null>(null);
  const pausedHls = relink?.download.state === 'paused' && relink.download.stream?.kind === 'hls' && !item?.private;
  const relinkNow = useRef({ id: relink?.download.id, done: onRelinkDone });
  relinkNow.current = { id: relink?.download.id, done: onRelinkDone };
  const selected = item as (FoundItem & { selectedTab?: string; selectedDocument?: string; selectionOccurrence?: object }) | null;
  // Losing document evidence retires title updates; it must not start another automatic request.
  const ownerDocument = useRef<string | undefined>(undefined);
  if (!item) ownerDocument.current = undefined;
  else if (selected?.selectedDocument) ownerDocument.current = selected.selectedDocument;
  // A new page or session owns its own picker; title updates and retries keep this token.
  const selectionOwner = useMemo(() => ({}), [item?.id, item?.url, item?.pageUrl, selected?.selectedTab, ownerDocument.current, selected?.selectionOccurrence, item?.private, item?.session]);

  // Read when each request goes out. A change to either must not start another read or clear the quality that was picked.
  const [detail, setDetail] = useState<{ text: string; refused: boolean } | null>(null);
  const ordinary = !!item && !item.private && !item.session && !pageLeft;
  const permitted = diagnosticsAllowed && ordinary;
  const scope = useMemo(() => permitted ? {} : null, [permitted, selectionOwner]);
  const canPlay = ordinary && (phase === 'live' ? allowLivePlayback : diagnosticsAllowed) && !settings.network.proxy.enabled && !relink;
  const playbackScope = useMemo(() => canPlay ? {} : null, [canPlay, selectionOwner]);
  const playbackNow = useRef(playbackScope);
  playbackNow.current = playbackScope;
  const diagnosticsNow = useRef(scope);
  diagnosticsNow.current = scope;
  const pageLeftNow = useRef(pageLeft);
  pageLeftNow.current = pageLeft;

  const url = item?.url ?? null;
  const referer = item?.referer ?? null;
  const keepUnread = useUnreadFailure(url);
  useLayoutEffect(() => {
    if (!url || !item) {
      // Closed: nothing is ready any more, so the space check stops reading until a stream is tapped again. A probe
      // still answering is dropped too.
      token.current++;
      nameOwner.current = null;
      setRelinking(false);
      setPhase('probing');
      return;
    }
    const mine = ++token.current;
    // The stream before this one can have been on its way to a waiting download: its answer no longer counts here.
    setRelinking(false);
    const owner = selectionOwner;
    const newSelection = nameOwner.current !== owner;
    if (newSelection) {
      nameOwner.current = owner;
      editedRef.current = false;
    }
    setPhase('probing');
    setProbe(null);
    setMessage(null);
    setVariantId(null);
    setAudioId(null);
    resetSave.current();
    const initial = preferredStreamName({
      pageTitle,
      playerTitle: item.playerTitle,
      itemPageTitle: item.pageTitle,
      itemName: item.name,
      pageUrl,
      itemPageUrl: item.pageUrl,
    });
    if (newSelection || !editedRef.current) setName(initial ? sanitizeFileName(initial) : '');
    accepted.current = null;
    // Try again after the page has gone is a request of its own, so it gets a full round.
    const alreadyLeft = pageLeftNow.current;
    const requested = diagnosticsNow.current;
    void (async () => {
      const outcome = await probeStreamWithAgents(
        {
          headersFor: streamHeaders,
          probeStream: (link, options) => {
            const mediaDiagnostics = !!requested && diagnosticsNow.current === requested;
            return probeStream(link, { ...options, mediaDiagnostics, listStreamQualities: true });
          },
          resolveFreshStreamLink,
          cookieFor: (page, session) => (session ? getDownloadCookies([page], undefined, session).then((jar) => jar.cookie) : getCookies(page)),
        },
        { url, pageUrl: item.pageUrl || pageUrl, referer, noReferer: item.noReferer, isPrivate: item.private === true, session: item.session, userAgents: userAgentCandidates(item, userAgent), settingsUa: userAgent, allowLan },
        () => mine !== token.current,
        () => pageLeftNow.current && !alreadyLeft,
      );
      if (mine !== token.current) return;
      if (!outcome) {
        setMessage(mediaHelp.unreadable);
        setCanRetry(true);
        setPhase('error');
        return;
      }
      const res = outcome.res;
      if (res.ok) {
        accepted.current = { url: outcome.url, userAgent: outcome.userAgent, referer: outcome.referer };
        setProbe(res);
        const initial = pickStreamVariant(res.variants, getBrowserPrefs().streamQuality);
        setVariantId(initial?.id ?? null);
        setAudioId(null);
        if (!editedRef.current) {
          const next = preferredStreamName({
            pageTitle,
            playerTitle: item.playerTitle,
            itemPageTitle: item.pageTitle,
            probeTitle: res.title,
            itemName: item.name,
            pageUrl,
            itemPageUrl: item.pageUrl,
          });
          setName(next ? sanitizeFileName(next) : '');
        }
        setPhase('ready');
        return;
      }
      if (res.code === 'STREAM_LIVE' && (res.liveHls ?? (item.stream === 'hls'))) {
        accepted.current = { url: outcome.url, userAgent: outcome.userAgent, referer: outcome.referer };
        setPhase('live');
        return;
      }
      const secret = await privateRefusalText({ isPrivate: item.private === true, session: item.session }, res);
      if (mine !== token.current) return;
      if (requested && diagnosticsNow.current === requested) {
        setDetail({ text: explainStreamFailure(res), refused: isPlaylistRefusal(res) });
      }
      const known = STREAM_BANNERS[res.code as keyof typeof STREAM_BANNERS];
      if (typeof known === 'string') {
        setMessage(known);
        setCanRetry(false);
      } else {
        setMessage(secret ?? probeErrorView(res.code, mediaHelp.unreadable, res.httpStatus, 'sheet').body);
        setCanRetry(true);
      }
      setPhase('error');
    })();
    // Leaving the screen can unmount the sheet without first clearing its item.
    return () => {
      token.current++;
    };
    // The item object changes on every render. Its identity, link, referer and an explicit retry decide a new probe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, referer, tries, item?.id, item?.pageUrl, selectionOwner, probeStream, resolveFreshStreamLink]);

  useLayoutEffect(() => {
    const retire = () => pendingPreview.current?.();
    const unsubscribe = navigation.addListener('blur', retire);
    return () => {
      unsubscribe();
      retire();
    };
  }, [navigation, playbackScope, referer, tries, allowLan, relink?.download.id]);
  useLayoutEffect(() => { setDetail(null); }, [scope, tries, referer]);

  // A replacement hand-off must remain usable while an earlier refresh settles.
  useLayoutEffect(() => {
    setRelinking(false);
  }, [onRelinkDone, relink?.download.id]);

  // The download can arrive after the probe. A paused replacement always needs a deliberate choice.
  useLayoutEffect(() => {
    if (pausedHls && probe?.kind === 'hls') {
      explicitPick.current = null;
      setVariantId(null);
      setAudioId(null);
    }
  }, [onRelinkDone, relink?.download.id, pausedHls, probe]);

  useEffect(() => {
    if (!item || editedRef.current) return;
    const next = preferredStreamName({
      pageTitle,
      playerTitle: item.playerTitle,
      itemPageTitle: item.pageTitle,
      probeTitle: probe?.title,
      itemName: item.name,
      pageUrl,
      itemPageUrl: item.pageUrl,
    });
    if (next) setName(sanitizeFileName(next));
  }, [pageTitle, item?.pageTitle, probe?.title, item?.name, item?.pageUrl, pageUrl, item]);

  const variant = probe?.variants.find((v) => v.id === variantId) ?? null;
  const caption = probe?.subtitleTracks?.find((t) => t.id === variantId);
  const sortEnabled = settings.storage.sortByType.enabled;
  const sortFolders = settings.storage.sortByType.folders;
  const previewFolder = sortEnabled ? caption ? sortFolders.documents : (variant && isAudioOnly(variant) ? sortFolders.music : sortFolders.videos) : null;

  // Where this stream goes. The card shows it and Start sends exactly that (`save.target`).
  const save = useSaveTo({ detectedFolder: previewFolder });
  const estimate = selectionBytes(variant, probe, audioId);
  const space = useDownloadAdmission(estimate, item != null && phase === 'ready', { estimate: true, folder: save.target.folder });
  const { doesntFit } = space;
  resetSave.current = () => save.select(null);

  // Declared before the early return: the sheet mounts with no item and gets one later, so a hook below it would change the hook count.
  const settleMorph = useMorphSettle();
  const closeSheet = () => {
    pendingPreview.current?.();
    token.current++;
    onClose();
  };
  if (!it) return null;
  const adding = phase === 'adding';
  const failure = phase === 'error' && scope ? detail : null;
  const explanation = failure ? <MediaDetails label={mediaHelp.failed} detail={failure.text} /> : null;
  const mobileNote = phase === 'ready' ? mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, estimate, false) : null;
  const tracks = probe ? audioTracksFor(variant, probe.audioTracks) : [];
  const shownAudio = displayedAudio(variant, tracks, audioId);
  const selection: StreamSelection | null = probe && caption
    ? { kind: probe.kind, variantId: caption.id }
    : probe && variant ? buildSelection(probe.kind, probe, variant, audioId) : null;
  const askAudio = probe ? needsAudioPicker(variant, probe.audioTracks) : false;

  // The pair the probe was answered with, so the link is fetched the way the probe was.
  const headerTarget = () =>
    ({ url: accepted.current?.url ?? it.url, pageUrl: it.pageUrl || pageUrl, referer: accepted.current?.referer ?? it.referer, noReferer: it.noReferer, isPrivate: it.private === true, session: it.session, userAgent: accepted.current?.userAgent ?? (it.userAgent || userAgent) });
  // From a private tab: marked, so its link is never asked with the normal session.
  const privateOption = it.private ? { privateTab: true } : {};

  // A download waiting for a link from this page. The engine reads the stream again for the quality it saves.
  const waiting = relink && probe && phase === 'ready' && takesStream(relink.download, probe.kind)
    && !(relink.download.state === 'paused' && it.private) ? relink.download : null;
  // A matching name cannot recover an old positional HLS choice. Keep its picker reachable.
  const sameStream = waiting != null && looksLikeSameStream(waiting, name)
    && !(probe?.kind === 'hls' && (waiting.downloaded > 0 || (waiting.stream?.segmentsDone ?? 0) > 0));
  const actionToken = token.current;
  const selectionChanged = () => actionToken !== token.current;
  // Both buttons can be pressed before the sheet renders its loading state.
  const claimAction = (isStale: () => boolean) => {
    const active = actionAttempt.current;
    if (isStale() || (active && !active.isStale())) return null;
    const attempt = { isStale };
    actionAttempt.current = attempt;
    return () => {
      if (actionAttempt.current === attempt) actionAttempt.current = null;
    };
  };
  // A probe default is only a suggestion. A fresh owner or probe cannot inherit a radio press.
  const rememberChoice = (choice: StreamSelection | null) => {
    if (selectionChanged() || relinking || (actionAttempt.current && !actionAttempt.current.isStale())) return false;
    if (waiting && probe?.kind === 'hls' && onRelinkDone) {
      if (waiting.id !== relinkNow.current.id || onRelinkDone !== relinkNow.current.done || !onRelinkDone.isCurrent()) return false;
      explicitPick.current = { token: actionToken, id: waiting.id, done: onRelinkDone, choice };
    }
    return true;
  };
  const giveLink = async () => {
    if (!waiting || relinking || !onRelinkDone) return;
    const pick = explicitPick.current;
    const manual = pick?.token === actionToken && pick.id === waiting.id && pick.done === onRelinkDone;
    const confirmedStream = manual ? pick.choice : null;
    if (manual && !confirmedStream) return;
    const paused = waiting.state === 'paused';
    if (paused && (!confirmedStream || confirmedStream.kind !== 'hls')) return;
    const isStale = () => selectionChanged() || pick !== explicitPick.current || waiting.id !== relinkNow.current.id
      || onRelinkDone !== relinkNow.current.done || !onRelinkDone.isCurrent();
    const release = claimAction(isStale);
    if (!release) return;
    setRelinking(true);
    setMessage(null);
    try {
      const target = headerTarget();
      const headers = await streamHeaders(target, isStale).catch(() => null);
      if (isStale()) return;
      const res = headers
        ? await refreshDownloadUrl(waiting.id, target.url, { headers, ...(paused ? { paused: true } : {}), ...(confirmedStream ? { confirmedStream } : {}), ...(allowLan ? { allowLan: true } : {}), ...privateOption, ...(it.private ? {} : pageUrlOption(it.pageUrl || pageUrl)) })
        : { ok: false as const };
      const out = relinkOutcome(res, waiting.state);
      if (out.kind === 'updated') {
        if (selectionChanged() || actionAttempt.current?.isStale !== isStale || !onRelinkDone(true)) return;
        haptic('commit');
        closeSheet();
        afterSheetCloses(() => showNotice({ message: RELINK.updated, actionLabel: foundTray.view, onAction: () => onView?.(waiting.id), brief: true }));
        return;
      }
      if (isStale()) return;
      haptic('fail');
      setMessage(out.message);
    } finally {
      release();
      if (!isStale()) setRelinking(false);
    }
  };

  // `queued` adds the stream paused ("Add to queue"): it waits on Transfers under Not started.
  const start = async (queued = false) => {
    if (phase !== 'ready' || !probe || (!variant && !caption)) return;
    if (!selection) return;
    const release = claimAction(selectionChanged);
    if (!release) return;
    keepUnread(null);
    const visit = visitOf(it.private === true || getBrowserPrefs().privateBrowsing);
    const noteAdded = onAdded ?? ((id: string) => noteStarted(id, pageUrl || it.pageUrl, visit));
    setQueuedAdd(queued);
    setPhase('adding');
    setMessage(null);
    try {
      const clean = sanitizeFileName(name.trim());
      const target = headerTarget();
      const headers = await streamHeaders(target, selectionChanged);
      if (!headers || selectionChanged()) {
        release();
        return;
      }
      const res = await startDownload(target.url, {
        headers,
        ...(it.private ? {} : pageUrlOption(it.pageUrl || pageUrl)),
        ...(allowLan ? { allowLan: true } : {}),
        ...privateOption,
        ...statsOption(browserTag(it.private === true || getBrowserPrefs().privateBrowsing)),
        ...(clean ? { name: clean } : {}),
        ...saveOptions(save.target),
        stream: selection,
        ...(queued ? { paused: true, queued: true } : {}),
      });
      if (res.ok) noteAdded(res.id);
      if (selectionChanged()) {
        release();
        // The sheet is closed or shows another stream: only the app's notice can still say how this one went.
        if (res.ok) save.remember();
        if (!res.ok) showNotice(startFailedNotice(res));
        else if (queued) showNotice(queuedNotice());
        return;
      }
      if (res.ok) {
        haptic('commit');
        save.remember();
        // Start has become the bar: let it finish before the sheet closes. Add to queue has no bar to wait for.
        if (!queued) await settleMorph();
        if (selectionChanged()) return;
        (onStarted ?? onClose)();
        if (queued) afterSheetCloses(() => showNotice(queuedNotice()));
        else afterSheetCloses(() => showNotice({ message: notices.browser.addedToTransfers, ...toTransfers }));
        return;
      }
      if (res.code === 'DUPLICATE') {
        (onStarted ?? onClose)();
        afterSheetCloses(() => showNotice(duplicateNotice(res.id)));
        return;
      }
      haptic('fail');
      save.noteAddFailure(res.code);
      // A screen a shared link opened covers this one and may take it along when it closes.
      const say = () => showNotice(startFailedNotice(res));
      if (navigation.isFocused()) keepUnread(say);
      else say();
      setMessage(res.debugMessage || notices.inline.startDownloadFailed);
      release();
      setPhase('ready');
    } catch {
      release();
      // Any throw must leave Start usable again, unless the sheet moved on while it ran.
      if (selectionChanged()) {
        showNotice(startFailedNotice({}));
        return;
      }
      haptic('fail');
      setMessage(notices.inline.startDownloadFailed);
      setPhase('ready');
    }
  };

  // The stream the download waits for: its name, its host and one button, as for a file (FoundDownload).
  if (sameStream) {
    return (
      <FloatingSheet visible={item != null} onClose={closeSheet} title={name} subtitle={hostOf(it.url)}>
        <View style={styles.body}>
          {message ? <Banner tone="danger" title={message} /> : null}
          {explanation}
          <ButtonPair>
            <Button label={RELINK.useForThis} accessibilityLabel={RELINK.useForThisLabel} icon="link" fullWidth loading={relinking} onPress={() => void giveLink()} />
            <Button label="Cancel" variant="secondary" fullWidth disabled={relinking} onPress={closeSheet} />
          </ButtonPair>
        </View>
      </FloatingSheet>
    );
  }

  const live = phase === 'live';
  const playbackKind = live ? 'hls' : phase === 'ready' && probe?.variants.length ? probe.kind : null;
  const previewUrl = playbackScope && previewStream && playbackKind && accepted.current &&
    previewSource(accepted.current.url, allowLan) ? accepted.current.url : null;
  const play = async () => {
    if (!previewUrl || !previewStream || !playbackKind || playbackNow.current !== playbackScope || getBrowserPrefs().privateBrowsing ||
        AppState.currentState !== 'active' || !navigation.isFocused()) return;
    const release = claimAction(selectionChanged);
    if (!release) return;
    setOpening(true);
    setPreviewFailure(null);
    const finish = (result: 'opened' | 'failed' | 'cancelled' | 'timeout') => {
      if (pendingPreview.current !== retire) return;
      pendingPreview.current = null;
      clearTimeout(deadline);
      release();
      setOpening(false);
      if ((result === 'failed' || result === 'timeout') && !selectionChanged() && playbackNow.current === playbackScope) setPreviewFailure(actionToken);
      // Expo may still have the launch queued. Revoke it synchronously before closing the sheet.
      if (result === 'cancelled' || result === 'timeout') previewStream?.nextToken();
    };
    const retire = () => finish('cancelled');
    pendingPreview.current = retire;
    const deadline = setTimeout(() => finish('timeout'), 8000);
    try {
      await previewStream.open(previewUrl, playbackKind, previewStream.nextToken());
      finish('opened');
    } catch {
      finish('failed');
    }
  };

  return (
    <FloatingSheet visible={item != null} onClose={closeSheet} title={streamSheet.title} subtitle={hostOf(it.url)}>
      <View style={styles.body}>
        {phase === 'probing' ? (
          <View style={styles.reading} accessibilityLiveRegion="polite">
            <LoadingDots color={colors.accentText} />
            <Text style={styles.meta}>{streamSheet.reading}</Text>
          </View>
        ) : null}

        {live ? <NoteRow text={previewUrl ? streamSheet.liveNote : banners.browser.streamLive.title} /> : null}
        {previewUrl ? (
          <>
            {!live ? <Button label={streamSheet.preview} icon="play" variant="secondary" fullWidth loading={opening} onPress={() => void play()} /> : null}
            {onMeteredNetwork ? <NoteRow text={live ? streamSheet.liveData : streamSheet.previewData} /> : null}
            {previewFailure === actionToken ? <Banner tone="danger" title={live ? streamSheet.liveFailed : streamSheet.previewFailed} /> : null}
          </>
        ) : null}
        {probe && phase !== 'probing' && phase !== 'error' ? (
          <>
            {waiting?.state === 'paused' ? <NoteRow text="Choose the original quality and audio, then use this link. The download will stay paused." /> : null}
            <Text style={styles.label}>{streamSheet.quality}</Text>
            <View style={styles.cards} accessibilityRole="radiogroup">
              {probe.variants.map((v) => (
                <RadioCard
                  disabled={adding || relinking || opening}
                  key={v.id}
                  title={qualityLabel(v, probe.variants, selectionBytes(v, probe, audioId))}
                  description={v.audio === 'none' ? 'No sound' : streamBitrate(v.bandwidth)}
                  icon="file"
                  selected={v.id === variantId}
                  onPress={() => {
                    const nextAudio = audioTracksFor(v, probe.audioTracks).find((t) => t.id === audioId)?.id ?? null;
                    if (!rememberChoice(buildSelection(probe.kind, probe, v, nextAudio))) return;
                    haptic('select');
                    setVariantId(v.id);
                    setAudioId(nextAudio);
                  }}
                />
              ))}
            </View>
            {askAudio ? (
              <>
                <Text style={styles.label}>{streamSheet.audio}</Text>
                <View style={styles.cards} accessibilityRole="radiogroup">
                  {tracks.map((t) => (
                    <RadioCard
                      disabled={adding || relinking || opening}
                      key={t.id}
                      title={audioLabel(t, probe.audioTracks.indexOf(t))}
                      icon="play"
                      selected={t.id === shownAudio}
                      onPress={() => {
                        if (!variant || !rememberChoice(buildSelection(probe.kind, probe, variant, t.id))) return;
                        haptic('select');
                        setAudioId(t.id);
                      }}
                    />
                  ))}
                </View>
              </>
            ) : variant?.audio === 'separate' && variant.audioTrackIds && tracks.length === 1 && probe.audioTracks.length > 1 ? (
              <NoteRow text={`${streamSheet.audio} · ${audioLabel(tracks[0], probe.audioTracks.indexOf(tracks[0]))}`} />
            ) : null}
            {!waiting && !!probe.subtitleTracks?.length ? (
              <>
                <Text style={styles.label}>{streamSheet.captions}</Text>
                <View style={styles.cards} accessibilityRole="radiogroup">
                  {probe.subtitleTracks.map((t) => (
                    <RadioCard
                      key={t.id}
                      icon="subtitles"
                      title={t.name}
                      description={[t.lang, t.format.toUpperCase()].filter(Boolean).join(' · ')}
                      disabled={adding || relinking || opening}
                      selected={variantId === t.id}
                      onPress={() => {
                        if (!rememberChoice(null)) return;
                        haptic('select');
                        setVariantId(t.id);
                        setAudioId(null);
                      }}
                    />
                  ))}
                </View>
              </>
            ) : null}
            <TextField
              onSurface
              label={streamSheet.name}
              value={name}
              onChangeText={(text) => {
                editedRef.current = true;
                setName(text);
              }}
              mono
              multiline
              minLines={1}
              size="lg"
              editable={!adding}
              accessibilityLabel="File name"
            />
            <SaveToCard save={save} disabled={adding || opening} />
          </>
        ) : null}

        {mobileNote ? <NoteRow text={mobileNote} /> : null}
        <NoSpaceBanner admission={space} leave={(go) => { closeSheet(); afterSheetCloses(go); }} />
        {message ? <Banner tone="danger" title={failure?.refused ? mediaHelp.refused : message} /> : null}
        {explanation}

        <View style={styles.footer}>
          {/* The quieter actions sit above the pair, so Start stays the lowest button. */}
          <Button
            label="Copy link"
            icon={copiedNow ? 'check' : 'copy'}
            variant="secondary"
            fullWidth
            onPress={() => {
              void onCopyLink(headerTarget().url).then((ok) => ok && flashCopied(copiedCopy.link));
            }}
            disabled={adding}
          />
          {/* A full phone allows this one too: it downloads nothing by itself. */}
          {waiting ? <Button label={RELINK.useFor(waiting.name)} icon="link" variant="secondary" size="lg" fullWidth loading={relinking} disabled={relinking || (waiting.state === 'paused' && !variant) || (probe?.kind === 'hls' && variant != null && !selection)} onPress={() => void giveLink()} /> : null}
          {/* Add to queue downloads nothing, so a full phone still allows it. */}
          {live || phase === 'error' ? null : (
            <Button
              label={queueCopy.addToQueue}
              variant="secondary"
              size="lg"
              fullWidth
              loading={adding && queuedAdd}
              disabled={opening || (phase !== 'ready' && !(adding && queuedAdd)) || (!variant && !caption) || !selection || save.blocked || relinking}
              onPress={() => void start(true)}
            />
          )}
          {live && previewUrl ? (
            <ButtonPair>
              <Button label={streamSheet.playLive} icon="play" fullWidth loading={opening} onPress={() => void play()} />
              <Button label="Close" variant="secondary" fullWidth onPress={closeSheet} />
            </ButtonPair>
          ) : live || (phase === 'error' && !canRetry) ? (
            <Button label="Close" fullWidth onPress={closeSheet} />
          ) : (
            <ButtonPair>
              {phase === 'error' ? (
                <Button label="Try again" fullWidth onPress={() => setTries((n) => n + 1)} />
              ) : (
                <MorphButton label="Start" morphed={adding && !queuedAdd} disabled={opening || phase !== 'ready' || (!variant && !caption) || !selection || doesntFit || save.blocked || relinking} onPress={() => void start()} />
              )}
              {failure?.refused ? (
                <Button label={mediaHelp.back} variant="secondary" size="lg" fullWidth disabled={relinking} onPress={closeSheet} />
              ) : (
                <Button label="Cancel" variant="secondary" size="lg" fullWidth disabled={adding || relinking} onPress={closeSheet} />
              )}
            </ButtonPair>
          )}
        </View>
      </View>
    </FloatingSheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.sm },
    reading: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
    cards: { gap: spacing.sm },
    label: { ...type.bodyStrong, fontSize: type.size.md, color: c.textMuted },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    footer: { marginTop: spacing.md, gap: spacing.sm },  });
