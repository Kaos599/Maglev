import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getCookies, getDownloadCookies, maglevEngine, sanitizeFileName, type DownloadOptions, type DownloadSnapshot, type StreamKind, type SortPreviewRequest, type UrlProbe } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { engineText } from '../../utils/engineText';
import { isEngineStopped } from '../../utils/addErrorNotice';
import { useEngineActions, useEngineState } from '../../context/EngineContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { formatBytes } from '../../constants/format';
import { haptic } from '../../constants/haptics';
import { banners, foundTray, mobileDataLine, notices, queueCopy } from '../../constants/copy';
import { ALLOW_DEVICE_QUESTION, probeErrorView } from '../../utils/downloadCopy';
import { inLanguageOf } from '../../utils/i18n/defineCopy';
import { useDownloadAdmission } from '../../utils/useDownloadAdmission';
import { DuplicateChoices, ExistingAfterError, LookupRecovery, StoppedProbe, useDownloadConflict } from '../add/DuplicateChoices';
import { NoSpaceBanner } from '../add/NoSpaceBanner';
import { hostOf } from '../../utils/browserUrl';
import { buildDownloadHeaders } from './downloadHeaders';
import { privateRefusal } from './privateRefusal';
import { Banner, Button, ButtonPair, LoadingDots, TextField } from '../ui';
import { FloatingSheet, afterSheetCloses, NoteRow } from './FloatingSheet';
import { useSettings } from '../../context/SettingsContext';
import { SaveToCard } from '../add/SaveToCard';
import { useSaveTo } from '../add/useSaveTo';
import { saveOptions } from '../../utils/saveChoice';
import { pageUrlOption } from './pageUrlOption';
import { noteStarted, visitOf } from './foundButtonMarks';
import { getBrowserPrefs } from '../../utils/prefs/browser';
import { browserTag, statsOption } from '../../utils/stats/tag';
import { foundMediaType, playlistKind, preferredFoundFileName } from './defaultName';
import { warnsInstaller } from './foundFilter';
import { RELINK, looksLikeSameFile, relinkOutcome } from '../transfers/relink';
import { RelinkChoice } from '../transfers/RelinkChoice';
import { partsSegments } from '../../utils/prefs/linkDownloads';
import { browserCopy as bc } from '../../constants/browserCopy';

/** A file the browser found, or one a page offered as a download. */
export interface DownloadTarget {
  url: string;
  name: string;
  size: number | null;
  /** The page it came from. */
  pageUrl: string;
  /** The page in front, when `pageUrl` can be another one (a player's frame). The Found button follows the download there. */
  foundOn?: string;
  /** The title of the page, set only when the file is that page's own resource. Names the file when its own name is a placeholder. */
  pageTitle?: string;
  /** The type the page reported for the file, used to give a title an extension. */
  mime?: string | null;
  /** The file is a video found playing on the page, so a number-only name gives way to the page's title. */
  video?: boolean;
  /** Referer header from the intercepted request (e.g. an iframe player), when different from pageUrl. */
  referer?: string | null;
  /** The file was opened by its address with no Referer (typed): send none, even though a page was showing. */
  noReferer?: boolean;
  /** The user agent the page used. Sent as the User-Agent. */
  userAgent: string;
  installer?: boolean;
  /** Found or asked for in a private tab: only the cookies of its own `session` go with it (see `HeaderTarget`). */
  isPrivate: boolean;
  session?: string | null;
  /** The page built the file itself; `url` is a one-off address for the copy Maglev holds, so the sheet names the page instead. */
  fromPage?: boolean;
}

type Phase = 'probing' | 'ready' | 'error' | 'adding';

/** Plain words for a refused private file whose sign-in could not go along, or null when the usual words fit. */
export async function privateRefusalText(t: Pick<DownloadTarget, 'isPrivate' | 'session'>, res: { code?: string; httpStatus?: number | null }): Promise<string | null> {
  if (!t.isPrivate) return null;
  const jar: { closed?: boolean; unreadable?: boolean } = t.session ? await getDownloadCookies([], undefined, t.session) : { unreadable: true };
  const why = privateRefusal(res, jar.closed ? 'closed' : jar.unreadable ? 'none' : 'open');
  return why ? notices.browser.privateRefusal[why] : null;
}

/** Headers for a direct file or media link: cookies, referer and user agent, never `Origin` (see `buildDownloadHeaders`). */
export function downloadHeaders(t: Pick<DownloadTarget, 'url' | 'pageUrl' | 'userAgent' | 'referer' | 'noReferer' | 'isPrivate' | 'session'>): Promise<NonNullable<DownloadOptions['headers']>> {
  return buildDownloadHeaders(t, getCookies, { jarFor: getDownloadCookies });
}

type StreamHeaderTarget = Pick<DownloadTarget, 'url' | 'pageUrl' | 'userAgent' | 'referer' | 'noReferer' | 'isPrivate' | 'session'>;
type StreamHeaders = NonNullable<DownloadOptions['headers']>;

/** Streams carry Origin. A cancelled probe discards its headers before reading another host’s cookies. */
export function streamHeaders(t: StreamHeaderTarget): Promise<StreamHeaders>;
export function streamHeaders(t: StreamHeaderTarget, isStale: () => boolean): Promise<StreamHeaders | null>;
export function streamHeaders(t: StreamHeaderTarget, isStale?: () => boolean): Promise<StreamHeaders | null> {
  return buildDownloadHeaders(t, getCookies, { stream: true, isStale, jarFor: getDownloadCookies });
}

/** A download waiting for a new link from this page ("Get a new link from the page"), and whether to run it after. */
export interface RelinkTarget {
  download: DownloadSnapshot;
  resume: boolean;
}

/**
 * Name, size and folder for one file, then Start. Same checks as Add download (probe, free space, admission).
 * With `relink`, a file that looks like that download offers "Use this link for …" first (`specs/link-downloads`).
 */
export function FoundDownloadSheet({
  target,
  onClose,
  onView,
  relink = null,
  onRelinkDone,
  onStream,
}: {
  target: DownloadTarget | null;
  onClose: () => void;
  /** The link turned out to be a video playlist: the caller opens the stream sheet for it. `allowLan`: the user allowed its device here. */
  onStream?: (target: DownloadTarget, kind: StreamKind | null, allowLan: boolean) => void;
  /** Opens the new download in Transfers (the View action on the notice). */
  onView?: (id: string) => void;
  relink?: RelinkTarget | null;
  /** The hand-off is over: `used` when the download took the link; otherwise the old one was kept or the offer cancelled. */
  onRelinkDone?: (used: boolean) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { onMeteredNetwork } = useEngineState();
  const { probeUrl, startDownload, showNotice, refreshDownloadUrl, resumeDownload } = useEngineActions();
  const { settings } = useSettings();
  const last = useRef<DownloadTarget | null>(target);
  if (target) last.current = target;
  const t = target ?? last.current;

  // Set before the first await, so a second tap in the same frame is ignored; a failed start clears it so Retry works.
  const startedRef = useRef(false);
  const [phase, setPhase] = useState<Phase>('probing');
  /** The add in flight is Add to queue, so that button shows the wait and not Start. */
  const [queuedAdd, setQueuedAdd] = useState(false);
  const [name, setName] = useState('');
  const [stoppedProbe, setStoppedProbe] = useState<unknown>(null);
  const [probe, setProbe] = useState<UrlProbe | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** The address is a device on the user's network: the error's button allows it instead of trying again. */
  const [needsAllow, setNeedsAllow] = useState(false);
  const [tries, setTries] = useState(0);
  const [preview, setPreview] = useState<{ request: SortPreviewRequest; folder: string | null } | null>(null);
  // The engine refused the link for the paused download: Keep the old link or Start over.
  const [choice, setChoice] = useState<string | null>(null);
  const [relinking, setRelinking] = useState(false);
  const token = useRef(0);
  const editedRef = useRef(false);
  /** The address the user allowed with "Allow this device". Another file, or closing the sheet, asks again. */
  const allowedUrl = useRef<string | null>(null);
  /** From a private tab: marked, so its link is never asked with the normal session. */
  const privateOption = () => (target?.isPrivate ? { privateTab: true } : {});
  const lanOption = (u: string) => (allowedUrl.current === u ? { allowLan: true } : {});

  const url = target?.url ?? null;
  useEffect(() => {
    // Closing the sheet counts as a new probe too, so an answer that lands after it can't open the stream sheet.
    const mine = ++token.current;
    if (!url || !target) {
      // Closed: nothing is ready any more, so the space check stops reading until a file is tapped again.
      allowedUrl.current = null;
      setPhase('probing');
      return;
    }
    if (allowedUrl.current !== url) allowedUrl.current = null;
    editedRef.current = false;
    startedRef.current = false;
    setPhase('probing');
    setProbe(null);
    setStoppedProbe(null);
    setMessage(null);
    setNeedsAllow(false);
    setName(preferredFoundFileName({ pageTitle: target.pageTitle, itemName: target.name, pageUrl: target.pageUrl, mime: target.mime, video: target.video, titleFirst: getBrowserPrefs().nameFilesAfterPage }));
    resetSave.current();
    setChoice(null);
    void (async () => {
      const headers = await downloadHeaders(target);
      if (mine !== token.current) return;
      const res = await probeUrl(url, { headers, ...lanOption(url), passiveProbe: true });
      if (mine !== token.current) return;
      if (res.ok) {
        setProbe(res);
        if (!editedRef.current) {
          const nextName = preferredFoundFileName({
            pageTitle: target.pageTitle,
            probeName: res.name,
            itemName: target.name,
            pageUrl: target.pageUrl,
            mime: foundMediaType(res.contentType, target.mime),
            video: target.video,
            titleFirst: getBrowserPrefs().nameFilesAfterPage,
          });
          if (nextName) setName(nextName);
        }
        setPhase('ready');
        return;
      }
      if (isEngineStopped(res)) {
        setStoppedProbe(res);
        setPhase('error');
        return;
      }
      if ((res.code ?? '').toUpperCase() === 'IS_STREAM' && onStream) {
        onStream(target, playlistKind(target.mime, url), allowedUrl.current === url);
        return;
      }
      const secret = await privateRefusalText(target, res);
      if (mine !== token.current) return;
      const view = probeErrorView(res.code, res.debugMessage, res.httpStatus, 'file');
      setMessage(secret ?? view.body);
      setNeedsAllow(view.primary === 'allowDevice');
      setPhase('error');
    })();
    // The target object changes with every render of the parent; the link and a retry decide a new probe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, tries, probeUrl]);

  const size = probe?.size ?? t?.size ?? null;
  const effectiveName = (name.trim() || probe?.name || t?.name || '').trim();
  const cleanName = sanitizeFileName(effectiveName);
  const contentType = probe?.contentType;
  const previewName = effectiveName ? cleanName : null;
  // The check can learn the real name later than the browser did.
  const installer = warnsInstaller(t?.installer, [probe?.name, effectiveName]);
  const sortEnabled = settings.storage.sortByType.enabled;
  const sortFolders = settings.storage.sortByType.folders;
  const sortRequest = useMemo<SortPreviewRequest | null>(
    () => url && sortEnabled ? { name: previewName, contentType } : null,
    [url, tries, sortEnabled, sortFolders, previewName, contentType],
  );
  // Until these inputs are classified, let the checked add sort by the current name and MIME.
  const previewFolder = preview && preview.request === sortRequest ? preview.folder : null;

  // Where this file goes. The card shows it and Start sends exactly that (`save.target`). Every hook runs before the
  // early return below, and the choice starts again for each file tapped.
  const save = useSaveTo({ detectedFolder: previewFolder });
  const space = useDownloadAdmission(size, target != null && phase === 'ready', { folder: save.target.folder });
  const { doesntFit } = space;
  const resetSave = useRef(() => {});
  resetSave.current = () => save.select(null);

  useEffect(() => {
    if (!sortRequest) return;
    let alive = true;
    maglevEngine.sortPreview(sortRequest).then((result) => {
      if (alive) setPreview({ request: sortRequest, folder: result.known ? result.folder : null });
    }).catch(() => {});
    return () => {
      alive = false;
    };
  }, [sortRequest]);

  const duplicate = useDownloadConflict(
    phase === 'ready' && probe ? url ?? '' : '', cleanName,
    saveOptions(save.target), contentType, target != null,
  );

  // Every hook runs before the early return: the sheet renders with no target first, and a hook that only ran once a
  // file was tapped changed the hook count between renders, which React treats as a crash.
  if (!t) return null;
  const offerRelink = relink != null && !relink.download.stream && phase === 'ready' && looksLikeSameFile(relink.download, { name: probe?.name ?? t.name, size });

  const applyFoundLink = async (restart: boolean) => {
    if (!relink || relink.download.stream) return;
    const d = relink.download;
    setRelinking(true);
    setMessage(null);
    const headers = await downloadHeaders(t);
    const res = await refreshDownloadUrl(d.id, t.url, { headers, ...lanOption(t.url), ...privateOption(), ...(t.isPrivate ? {} : pageUrlOption(t.pageUrl)), ...(restart ? { restart: true } : {}) });
    setRelinking(false);
    const out = relinkOutcome(res, d.state);
    if (out.kind === 'updated') {
      haptic('commit');
      // Start over runs it already; the same file goes back to what it was doing before Change link paused it.
      if (!restart && relink.resume && d.state === 'paused') void resumeDownload(d.id);
      onClose();
      onRelinkDone?.(true);
      afterSheetCloses(() => showNotice({ message: RELINK.updated, actionLabel: foundTray.view, onAction: () => onView?.(d.id), brief: true }));
      return;
    }
    haptic('fail');
    if (out.kind === 'choose') setChoice(out.message);
    else setMessage(out.message);
  };

  // Keep the old link, or cancel while this download is offered: the hand-off ends without a link, and the
  // browser screen puts back what Change link paused.
  const keepOld = () => {
    setChoice(null);
    onClose();
    onRelinkDone?.(false);
  };
  const dismiss = () => {
    if (relink && (offerRelink || choice != null)) keepOld();
    else onClose();
  };

  const mobileNote = phase === 'ready' ? mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, size) : null;
  const adding = phase === 'adding';

  // `queued` adds the file paused ("Add to queue"): it waits on Transfers under Not started.
  const start = async (queued = false, decision: DownloadOptions = {}) => {
    if (startedRef.current) return;
    startedRef.current = true;
    // A closed or re-probed sheet bumps the token and resets the ref itself, so a stale start must leave both alone.
    const mine = token.current;
    const visit = visitOf(t.isPrivate || getBrowserPrefs().privateBrowsing);
    setQueuedAdd(queued);
    setPhase('adding');
    setMessage(null);
    try {
      const headers = await downloadHeaders(t);
      if (mine !== token.current) return;
      const res = await startDownload(t.url, {
        headers,
        ...lanOption(t.url),
        ...privateOption(),
        ...partsSegments(),
        ...(t.isPrivate ? {} : pageUrlOption(t.pageUrl)),
        ...statsOption(browserTag(t.isPrivate || getBrowserPrefs().privateBrowsing)),
        name: cleanName, duplicateAction: 'check', duplicatePlan: duplicate.plan, duplicateMime: contentType, seenSize: probe?.size, ...decision,
        ...saveOptions(save.target),
        ...(queued ? { paused: true, queued: true } : {}),
      });
      if (res.ok) noteStarted(res.id, t.foundOn || t.pageUrl, visit);
      if (mine !== token.current) return;
      if (res.ok) {
        haptic('commit');
        save.remember();
        // Close first: the sheet is a Modal (its own window), so a notice raised while it is still up is hidden under it.
        onClose();
        if (queued) afterSheetCloses(() => showNotice({ message: queueCopy.added, actionLabel: foundTray.view, onAction: () => onView?.(res.id), brief: true, added: true }));
        else afterSheetCloses(() => showNotice({ message: notices.browser.addedToTransfers, actionLabel: foundTray.view, onAction: () => onView?.(res.id), brief: true, added: true }));
        return;
      }
      if (res.code === 'DUPLICATE') {
        startedRef.current = false;
        duplicate.recheck();
        setMessage(bc.download.transfersChanged);
        setPhase('ready');
        return;
      }
      haptic('fail');
      save.noteAddFailure(res.code);
      setMessage(engineText(res, notices.inline.startDownloadFailed));
      startedRef.current = false;
      setPhase('ready');
    } catch {
      // Any throw must leave Start usable again, unless the sheet moved on while it ran.
      if (mine !== token.current) return;
      haptic('fail');
      setMessage(notices.inline.startDownloadFailed);
      startedRef.current = false;
      setPhase('ready');
    }
  };

  // A file that matches the download waiting for a link: the file's name, host and size, and one button. No Start, no
  // name field, no folder chooser, because nothing new is being added.
  if (relink && (offerRelink || choice != null)) {
    return (
      <FloatingSheet visible={target != null} onClose={dismiss} returnFocusRef={null} title={probe?.name || t.name} subtitle={`${hostOf(t.url)}${size != null ? ` · ${formatBytes(size)}` : ''}`}>
        <View style={styles.body}>
          {message ? <Banner tone="danger" title={message} /> : null}
          {choice != null ? (
            <RelinkChoice message={choice} link={t.url} busy={relinking} onKeep={keepOld} onStartOver={() => void applyFoundLink(true)} />
          ) : (
            <ButtonPair>
              <Button label={RELINK.useForThis} accessibilityLabel={RELINK.useForThisLabel} icon="link" fullWidth loading={relinking} onPress={() => void applyFoundLink(false)} />
              <Button label={bc.download.cancel} variant="secondary" fullWidth disabled={relinking} onPress={dismiss} />
            </ButtonPair>
          )}
        </View>
      </FloatingSheet>
    );
  }

  return (
    <FloatingSheet visible={target != null} onClose={dismiss} returnFocusRef={null} title={bc.download.title} subtitle={hostOf(t.fromPage ? t.pageUrl || t.url : t.url)}>
      <View style={styles.body}>
        <TextField
          onSurface
          label={bc.download.name}
          value={name}
          onChangeText={(text) => {
            editedRef.current = true;
            setName(text);
          }}
          mono
          multiline
          minLines={1}
          size="lg"
          editable={phase === 'ready'}
          accessibilityLabel={bc.download.fileName}
        />
        <View style={styles.metaRow} accessibilityLiveRegion={duplicate.slow ? 'polite' : 'none'}>
          {phase === 'probing' || duplicate.slow ? <LoadingDots color={colors.textMuted} /> : null}
          <Text style={styles.meta}>{phase === 'probing' ? bc.download.checkingFile : duplicate.slow ? bc.download.checkingTransfers : size != null ? formatBytes(size) : bc.download.sizeUnknown}</Text>
        </View>
        <SaveToCard save={save} disabled={adding} />
        {mobileNote ? <NoteRow text={mobileNote} /> : null}
        {installer ? <Banner tone="warning" title={banners.browser.installer.title} body={banners.browser.installer.body} /> : null}
        <NoSpaceBanner admission={space} leave={(go) => { dismiss(); afterSheetCloses(go); }} stay={relink != null} />
        {message ? <Banner tone="danger" title={message} /> : null}
        {phase === 'error' && !stoppedProbe ? (
          <ExistingAfterError url={t.url} name={cleanName} target={saveOptions(save.target)}
            onView={id => { dismiss(); afterSheetCloses(() => onView?.(id)); }} />
        ) : null}
        {phase === 'error' && stoppedProbe ? (
          <View style={styles.actions}>
            <StoppedProbe key={url} error={stoppedProbe} retry={() => setTries(n => n + 1)} />
            <Button label={bc.download.cancel} variant="ghost" onPress={dismiss} />
          </View>
        ) : duplicate.recovery ? (
          <LookupRecovery recovery={duplicate.recovery} checking={duplicate.checking} slow={duplicate.slow} onCancel={dismiss} />
        ) : duplicate.hit ? (
          <DuplicateChoices key={duplicate.hit.ticket} hit={duplicate.hit} request={duplicate.request} plan={duplicate.plan}
            blocked={doesntFit || save.blocked} checking={duplicate.checking} slow={duplicate.slow} onRecheck={duplicate.recheck}
            headers={async () => ({ headers: await downloadHeaders(t), ...lanOption(t.url), ...privateOption(), ...(t.isPrivate ? {} : pageUrlOption(t.pageUrl)) })}
            onStart={decision => void start(false, decision)} onCancel={dismiss}
            onView={id => { dismiss(); afterSheetCloses(() => onView?.(id)); }} />
        ) : (
        <View style={styles.actions}>
          {/* Its own row: three buttons side by side would not fit at large text sizes. It sits above Start so Start is the lowest button. Not for a file that replaces a waiting download's link (that sheet is the one above). It downloads nothing, so a full phone still allows it. */}
          {phase === 'error' ? null : (
            <Button
              label={queueCopy.addToQueue}
              variant="secondary"
              fullWidth
              loading={adding && queuedAdd}
              disabled={(phase !== 'ready' && !(adding && queuedAdd)) || save.blocked || relinking || duplicate.slow} held={duplicate.checking}
              onPress={() => void start(true)}
            />
          )}
          <ButtonPair>
            {phase === 'error' && needsAllow ? (
              <Button label={bc.download.allowDevice} fullWidth onPress={() => { allowedUrl.current = t.url; setTries((n) => n + 1); }} />
            ) : phase === 'error' ? (
              <Button label={bc.download.tryAgain} fullWidth onPress={() => setTries((n) => n + 1)} />
            ) : (
              <Button
                label={bc.download.start}
                fullWidth
                loading={adding && !queuedAdd}
                disabled={(phase !== 'ready' && !(adding && !queuedAdd)) || doesntFit || save.blocked || relinking || duplicate.slow} held={duplicate.checking}
                onPress={() => void start()}
              />
            )}
            <Button label={(needsAllow ? inLanguageOf(ALLOW_DEVICE_QUESTION, bc.download) : bc.download).cancel} variant="secondary" fullWidth onPress={dismiss} disabled={adding || relinking} />
          </ButtonPair>
        </View>
        )}
      </View>
    </FloatingSheet>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    body: { gap: spacing.sm },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    actions: { marginTop: spacing.md, gap: spacing.sm },
  });
