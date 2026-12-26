import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from 'expo-router';
import { getCookies, getDownloadCookies, sanitizeFileName, type FoundItem, type StreamProbe } from 'maglev-engine';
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
import { hostOf } from '../../utils/browserUrl';
import { Banner, Button, ButtonPair, LoadingDots, MorphButton, RadioCard, TextField, useMorphSettle } from '../ui';
import { FloatingSheet, afterSheetCloses, NoteRow } from './FloatingSheet';
import { useSettings } from '../../context/SettingsContext';
import { privateRefusalText, streamHeaders, type RelinkTarget } from './FoundDownload';
import { RELINK, looksLikeSameStream, relinkOutcome, takesStream } from '../transfers/relink';
import { probeStreamWithAgents, userAgentCandidates } from './streamProbe';
import { SaveToCard } from '../add/SaveToCard';
import { useSaveTo } from '../add/useSaveTo';
import { saveOptions } from '../../utils/saveChoice';
import { pageUrlOption } from './pageUrlOption';
import { noteStarted, visitOf } from './foundButtonMarks';
import { audioLabel, audioTracksFor, buildSelection, defaultAudio, isAudioOnly, needsAudioPicker, pickStreamVariant, qualityLabel } from './streamChoice';
import { preferredStreamName } from './defaultName';
import { getBrowserPrefs } from '../../utils/prefs/browser';
import { browserTag, statsOption } from '../../utils/stats/tag';

type Phase = 'probing' | 'ready' | 'error' | 'adding';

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
  onRelinkDone?: (used: boolean) => void;
  /** Opens a download's page (the View action on the notice). */
  onView?: (id: string) => void;
}

/** Pick a quality (and audio language) of an HLS or DASH stream, then Start. */
export function StreamSheet({ item, pageTitle, userAgent = '', pageUrl = '', allowLan = false, mediaDiagnostics: diagnosticsAllowed = false, pageLeft = false, onClose, onStarted, onAdded, onCopyLink, relink = null, onRelinkDone, onView }: Props) {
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
  // Set before the first await, so a second tap in the same frame is ignored; a failed start clears it so Retry works.
  const startedRef = useRef(false);
  const [phase, setPhase] = useState<Phase>('probing');
  /** The add in flight is Add to queue, so that button shows the wait and not Start. */
  const [queuedAdd, setQueuedAdd] = useState(false);
  const [probe, setProbe] = useState<StreamProbe | null>(null);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [audioId, setAudioId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [canRetry, setCanRetry] = useState(false);
  const [tries, setTries] = useState(0);
  const token = useRef(0);
  const editedRef = useRef(false);
  const nameOwner = useRef<string | null>(null);
  // The link and User-Agent the probe was answered with. The download must use the same pair.
  const [relinking, setRelinking] = useState(false);
  const accepted = useRef<{ url: string; userAgent: string } | null>(null);

  // Read when each request goes out. A change to either must not start another read or clear the quality that was picked.
  const diagnosticsNow = useRef(diagnosticsAllowed);
  diagnosticsNow.current = diagnosticsAllowed;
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
    const owner = JSON.stringify([item.id, item.url, item.pageUrl]);
    const newSelection = nameOwner.current !== owner;
    if (newSelection) {
      nameOwner.current = owner;
      editedRef.current = false;
    }
    startedRef.current = false;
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
    void (async () => {
      const outcome = await probeStreamWithAgents(
        {
          headersFor: streamHeaders,
          probeStream: (link, options) => {
            const mediaDiagnostics = diagnosticsNow.current;
            return probeStream(link, { ...options, mediaDiagnostics, listStreamQualities: true });
          },
          resolveFreshStreamLink,
          cookieFor: (page, session) => (session ? getDownloadCookies([page], undefined, session).then((jar) => jar.cookie) : getCookies(page)),
        },
        { url, pageUrl: item.pageUrl || pageUrl, referer, noReferer: item.noReferer, isPrivate: item.private === true, session: item.session, userAgents: userAgentCandidates(item, userAgent), settingsUa: userAgent, allowLan },
        () => mine !== token.current,
        () => pageLeftNow.current && !alreadyLeft,
      );
      if (!outcome || mine !== token.current) return;
      const res = outcome.res;
      if (res.ok) {
        accepted.current = { url: outcome.url, userAgent: outcome.userAgent };
        setProbe(res);
        const initial = pickStreamVariant(res.variants, getBrowserPrefs().streamQuality);
        setVariantId(initial?.id ?? null);
        setAudioId(defaultAudio(audioTracksFor(initial, res.audioTracks)));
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
      const secret = await privateRefusalText({ isPrivate: item.private === true, session: item.session }, res);
      if (mine !== token.current) return;
      const known = STREAM_BANNERS[res.code as keyof typeof STREAM_BANNERS];
      if (known) {
        setMessage(res.debugMessage || known);
        setCanRetry(false);
      } else {
        // The engine's refusal words send people to "Maglev's browser", which is where they already are.
        const refused = (res.code ?? '').toUpperCase() === 'LINK_REFUSED';
        setMessage(secret ?? ((!refused && res.debugMessage) || probeErrorView(res.code, res.debugMessage, res.httpStatus, 'sheet').body));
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
  }, [url, referer, tries, item?.id, item?.pageUrl, probeStream, resolveFreshStreamLink]);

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
  const sortEnabled = settings.storage.sortByType.enabled;
  const sortFolders = settings.storage.sortByType.folders;
  const previewFolder = sortEnabled ? (variant && isAudioOnly(variant) ? sortFolders.music : sortFolders.videos) : null;

  // Where this stream goes. The card shows it and Start sends exactly that (`save.target`).
  const save = useSaveTo({ detectedFolder: previewFolder });
  const space = useDownloadAdmission(variant?.estBytes ?? null, item != null && phase === 'ready', { estimate: true, folder: save.target.folder });
  const { doesntFit } = space;
  resetSave.current = () => save.select(null);

  // Declared before the early return: the sheet mounts with no item and gets one later, so a hook below it would change the hook count.
  const settleMorph = useMorphSettle();
  const closeSheet = () => {
    token.current++;
    onClose();
  };
  if (!it) return null;
  const adding = phase === 'adding';
  const mobileNote = phase === 'ready' ? mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, variant?.estBytes ?? null, false) : null;
  const tracks = probe ? audioTracksFor(variant, probe.audioTracks) : [];
  const selection = probe && variant ? buildSelection(probe.kind, probe, variant, audioId) : null;
  const askAudio = probe ? needsAudioPicker(variant, probe.audioTracks) : false;

  // The pair the probe was answered with, so the link is fetched the way the probe was.
  const headerTarget = () =>
    ({ url: accepted.current?.url ?? it.url, pageUrl: it.pageUrl || pageUrl, referer: it.referer, noReferer: it.noReferer, isPrivate: it.private === true, session: it.session, userAgent: accepted.current?.userAgent ?? (it.userAgent || userAgent) });
  // From a private tab: marked, so its link is never asked with the normal session.
  const privateOption = it.private ? { privateTab: true } : {};

  // A download waiting for a link from this page. The engine reads the stream again for the quality it saves.
  const waiting = relink && it.stream && phase === 'ready' && takesStream(relink.download, it.stream) ? relink.download : null;
  const sameStream = waiting != null && looksLikeSameStream(waiting, name);
  const giveLink = async () => {
    if (!waiting || relinking) return;
    const mine = token.current;
    setRelinking(true);
    setMessage(null);
    const headers = await streamHeaders(headerTarget(), () => mine !== token.current).catch(() => null);
    if (mine !== token.current) return;
    const res = headers
      ? await refreshDownloadUrl(waiting.id, accepted.current?.url ?? it.url, { headers, ...(allowLan ? { allowLan: true } : {}), ...privateOption, ...(it.private ? {} : pageUrlOption(it.pageUrl || pageUrl)) })
      : { ok: false as const };
    const out = relinkOutcome(res, waiting.state);
    if (out.kind === 'updated') {
      haptic('commit');
      if (mine === token.current) closeSheet();
      onRelinkDone?.(true);
      afterSheetCloses(() => showNotice({ message: RELINK.updated, actionLabel: foundTray.view, onAction: () => onView?.(waiting.id), brief: true }));
      return;
    }
    if (mine !== token.current) return;
    setRelinking(false);
    haptic('fail');
    setMessage(out.message);
  };

  // `queued` adds the stream paused ("Add to queue"): it waits on Transfers under Not started.
  const start = async (queued = false) => {
    if (phase !== 'ready' || !probe || !variant) return;
    if (!selection) return;
    if (startedRef.current) return;
    startedRef.current = true;
    keepUnread(null);
    // A closed or re-probed sheet bumps the token and resets the ref itself, so a stale start must leave both alone.
    const mine = token.current;
    const visit = visitOf(it.private === true || getBrowserPrefs().privateBrowsing);
    const noteAdded = onAdded ?? ((id: string) => noteStarted(id, pageUrl || it.pageUrl, visit));
    setQueuedAdd(queued);
    setPhase('adding');
    setMessage(null);
    try {
      const clean = sanitizeFileName(name.trim());
      // The pair the probe was answered with, so the download is fetched the way the probe was.
      const ok = accepted.current;
      const startUrl = ok?.url ?? it.url;
      const headers = await streamHeaders(headerTarget(), () => mine !== token.current);
      if (!headers || mine !== token.current) return;
      const res = await startDownload(startUrl, {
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
      if (mine !== token.current) {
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
        if (mine !== token.current) return;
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
      startedRef.current = false;
      setPhase('ready');
    } catch {
      // Any throw must leave Start usable again, unless the sheet moved on while it ran.
      if (mine !== token.current) {
        showNotice(startFailedNotice({}));
        return;
      }
      haptic('fail');
      setMessage(notices.inline.startDownloadFailed);
      startedRef.current = false;
      setPhase('ready');
    }
  };

  // The stream the download waits for: its name, its host and one button, as for a file (FoundDownload).
  if (sameStream) {
    return (
      <FloatingSheet visible={item != null} onClose={closeSheet} title={name} subtitle={hostOf(it.url)}>
        <View style={styles.body}>
          {message ? <Banner tone="danger" title={message} /> : null}
          <ButtonPair>
            <Button label={RELINK.useForThis} accessibilityLabel={RELINK.useForThisLabel} icon="link" fullWidth loading={relinking} onPress={() => void giveLink()} />
            <Button label="Cancel" variant="secondary" fullWidth disabled={relinking} onPress={closeSheet} />
          </ButtonPair>
        </View>
      </FloatingSheet>
    );
  }

  return (
    <FloatingSheet visible={item != null} onClose={closeSheet} title={streamSheet.title} subtitle={hostOf(it.url)}>
      <View style={styles.body}>
        {phase === 'probing' ? (
          <View style={styles.reading} accessibilityLiveRegion="polite">
            <LoadingDots color={colors.accentText} />
            <Text style={styles.meta}>{streamSheet.reading}</Text>
          </View>
        ) : null}

        {probe && phase !== 'probing' && phase !== 'error' ? (
          <>
            <Text style={styles.label}>{streamSheet.quality}</Text>
            <View style={styles.cards} accessibilityRole="radiogroup">
              {probe.variants.map((v) => (
                <RadioCard
                  disabled={adding}
                  key={v.id}
                  title={qualityLabel(v, probe.variants)}
                  description={v.audio === 'none' ? 'No sound' : streamBitrate(v.bandwidth)}
                  icon="file"
                  selected={v.id === variantId}
                  onPress={() => {
                    haptic('select');
                    setVariantId(v.id);
                    setAudioId((current) => defaultAudio(audioTracksFor(v, probe.audioTracks), current));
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
                      disabled={adding}
                      key={t.id}
                      title={audioLabel(t, probe.audioTracks.indexOf(t))}
                      icon="play"
                      selected={t.id === audioId}
                      onPress={() => {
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
            <SaveToCard save={save} disabled={adding} />
          </>
        ) : null}

        {mobileNote ? <NoteRow text={mobileNote} /> : null}
        <NoSpaceBanner admission={space} leave={(go) => { closeSheet(); afterSheetCloses(go); }} />
        {message ? <Banner tone="danger" title={message} /> : null}

        <View style={styles.footer}>
          {/* The quieter actions sit above the pair, so Start stays the lowest button. */}
          <Button
            label="Copy link"
            icon={copiedNow ? 'check' : 'copy'}
            variant="secondary"
            fullWidth
            onPress={() => {
              void onCopyLink(it.url).then((ok) => ok && flashCopied(copiedCopy.link));
            }}
            disabled={adding}
          />
          {/* A full phone allows this one too: it downloads nothing by itself. */}
          {waiting ? <Button label={RELINK.useFor(waiting.name)} icon="link" variant="secondary" size="lg" fullWidth loading={relinking} disabled={relinking} onPress={() => void giveLink()} /> : null}
          {/* Add to queue downloads nothing, so a full phone still allows it. */}
          {phase === 'error' ? null : (
            <Button
              label={queueCopy.addToQueue}
              variant="secondary"
              size="lg"
              fullWidth
              loading={adding && queuedAdd}
              disabled={(phase !== 'ready' && !(adding && queuedAdd)) || !variant || !selection || save.blocked || relinking}
              onPress={() => void start(true)}
            />
          )}
          {phase === 'error' && !canRetry ? (
            <Button label="Close" fullWidth onPress={closeSheet} />
          ) : (
            <ButtonPair>
              {phase === 'error' ? (
                <Button label="Try again" fullWidth onPress={() => setTries((n) => n + 1)} />
              ) : (
                <MorphButton label="Start" morphed={adding && !queuedAdd} disabled={phase !== 'ready' || !variant || !selection || doesntFit || save.blocked || relinking} onPress={() => void start()} />
              )}
              <Button label="Cancel" variant="secondary" size="lg" fullWidth disabled={adding} onPress={closeSheet} />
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
