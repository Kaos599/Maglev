import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { isDownloadLink, maglevEngine, normalizeIncoming, type DownloadOptions, type DownloadSnapshot } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { removalTarget } from '../../utils/transferRemoval';
import { useEngineActions, useEngineTelemetryWhile } from '../../context/EngineContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { formatSpeed } from '../../constants/format';
import { SpeedChart } from '../../components/SpeedChart';
import { InfoRow, InfoRows } from '../../components/detail/InfoRow';
import { haptic } from '../../constants/haptics';
import { empty, notices, sortByTypeCopy } from '../../constants/copy';
import { transfersCopy } from '../../constants/transfersCopy';
import { friendlySavePath, rootFolderLeaf } from '../../utils/sortDestination';
import {
  CANT_RESUME_HINT,
  LINK_COPIED_TEXT,
  LINK_PRIVATE_TEXT,
  WIFI_ANYWAY_NOTE,
  PASTE_NEW_LINK_LABEL,
  downloadActions,
  downloadCaption,
  downloadProgress,
  downloadProgressLabel,
  downloadStatus,
  isIndeterminate,
  isSizeUnknown,
  linkSituation,
  linkWhy,
  linkProblem,
  needsNewLink,
  removeCopy,
  shownLink,
  sourceHost,
  waitsForSignIn,
} from '../../utils/downloadCopy';
import { friendlyPath, formatLimit } from '../../components/settings/SettingsParts';
import { useFollowToggle } from '../../utils/useFollowToggle';
import { DownloadMoreSheet } from '../../components/detail/DownloadMoreSheet';
import { SpeedLimitSheet } from '../../components/detail/SpeedLimitSheet';
import { Banner, Button, ButtonPair, EmptyBlock, IconButton, LongName, type ProgressTone, Screen } from '../../components/ui';
import { toneColor } from '../../components/transfers/StatusLine';
import { ProgressBadge, ProgressCard } from '../../components/detail/ProgressCard';
import { CompactLine } from '../../components/detail/CompactLine';
import { WhyStuck } from '../../components/detail/WhyStuck';
import { useFlowClock } from '../../components/transfers/useStatusOpts';
import { useSettings } from '../../context/SettingsContext';
import { WhyHeld } from '../../components/transfers/WhyHeld';
import { SavedSignIn } from '../../components/passwords/SavedSignIn';
import { passwordsApi } from '../../utils/passwords/bridge';
import { signInLine } from '../../utils/passwords/errors';
import { backInFront } from '../../utils/passwords/front';
import { TimeRows } from '../../components/detail/TimeRows';
import { DownloadStats, OneConnectionNote } from '../../components/transfers/DownloadStats';
import { useDownloadActions } from '../../components/transfers/useDownloadActions';
import { SubtitleSheet } from '../../components/subtitles/SubtitleSheet';
import { SubtitlesRow } from '../../components/subtitles/SubtitlesRow';
import { downloadRowFacts, type SheetStart } from '../../components/subtitles/rowModel';
import { useSubtitleAvailability } from '../../components/subtitles/useSubtitleEntry';
import { type SubtitleTarget } from '../../components/subtitles/flow';
import { useLiveBlockContext } from '../../utils/blocks/useActiveBlocks';
import { reasonsForItem } from '../../utils/blocks/reasons';
import { afterSheetCloses } from '../../components/browser/FloatingSheet';
import { dismissClip } from '../../utils/prefs/clipboard';
import { openBrowser } from '../../utils/browser/openBrowser';
import { findPage, sessionOpen, sessionOver, sessionPage } from '../../utils/browser/sessionHandOff';
import { RELINK, advanceSlow, canOpenPageForLink, canReplacePausedHls, canUpdateLink, changeHeldReason, relinkOutcome, SLOW_MS } from '../../components/transfers/relink';
import { DeleteSheet } from '../../components/transfers/DeleteSheet';
import { ChangeLinkSheet } from '../../components/transfers/ChangeLinkSheet';
import { ExistingDownloadSheet } from '../../components/detail/ExistingFilesSheet';
import { LinkFields } from '../../components/transfers/LinkFields';
import { useRefreshMarks, refreshVideoSiteDownload, type RefreshAnswer } from '../../components/transfers/useVideoSiteRefresh';
import { pageToRead, pastedLinkUse, pasteNeedsRead } from '../../utils/videoSiteRefresh';
import { debridErrorCopy } from '../../utils/debridCopy';
import { savedToFolder } from '../../utils/savedTo';


/** The bar's colour, the same as the card's. */
function barTone(d: DownloadSnapshot): ProgressTone {
  switch (d.state) {
    case 'finished':
      return d.copyFailed || d.fileMissing ? 'error' : d.copyPending ? 'download' : 'seed';
    case 'paused':
      return 'paused';
    case 'error':
    case 'needs_link':
      return 'error';
    default:
      return 'download';
  }
}

/**
 * The page of one link download (it replaces the sheet a tap on its card used to open).
 * Everything comes from the DownloadSnapshot that EngineContext polls; the handlers are `useDownloadActions`.
 */
export default function DownloadScreen() {
  const { colors } = useTheme();
  const { fontScale } = useWindowDimensions();
  const stackInfo = fontScale >= 1.29;
  const { settings } = useSettings();
  // Compact or Detailed, from Settings > Appearance > Download page look.
  const compact = settings.appearance.telemetryDensity === 'COMPACT';
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const focused = useIsFocused();
  const { showNotice, pauseDownload, resumeDownload } = useEngineActions();
  const actions = useDownloadActions();
  const blockCtx = useLiveBlockContext();
  const subtitleAvail = useSubtitleAvailability();

  const [moreOpen, setMoreOpen] = useState(false);
  // Counts taps on Choose, which brings back the "already here" sheet after Not now.
  const [asked, setAsked] = useState(0);
  const moreRef = useRef<any>(null);
  const [removeRow, setRemoveRow] = useState<DownloadSnapshot | null>(null);
  /** A saved name that can answer the site is on the page. */
  const [nameOffered, setNameOffered] = useState(false);
  const inFront = useRef(true);
  useFocusEffect(
    useCallback(() => {
      inFront.current = true;
      return () => {
        inFront.current = false;
      };
    }, []),
  );
  const [limitOpen, setLimitOpen] = useState(false);
  // The Speed row folds open a chart; each telemetry sample appends one bar (the same rule as the torrent page's).
  const [speedOpen, setSpeedOpen] = useState(false);
  const [subtitleTarget, setSubtitleTarget] = useState<SubtitleTarget | null>(null);
  const [subtitleStart, setSubtitleStart] = useState<SheetStart>('results');
  const [link, setLink] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linksTaken, setLinksTaken] = useState(0);
  // The last link was given while the download didn't wait for its sign-in yet, so that link may be what led there.
  const ledToSignIn = useRef(false);
  const [busy, setBusy] = useState(false);
  // Change link on a paused download (`specs/link-downloads`). All of it is memory only: leaving the page or Android
  // closing Maglev leaves the download as the engine has it, paused with its progress.
  const [linkOpen, setLinkOpen] = useState(false);
  // Change link paused this download, so it runs again once it has a link, or when you keep the old one.
  const [resumeAfter, setResumeAfter] = useState(false);
  const { downloads, debridJobs } = useEngineTelemetryWhile(focused || linkOpen || resumeAfter || busy);
  // The engine refused the link as another file: Keep the old link or Start over with this one.
  // `options`: the read's link goes with the options it was offered with, and Start over sends them again.
  const [choice, setChoice] = useState<{ message: string; url: string; options?: DownloadOptions } | null>(null);
  // Refs for the cleanup below, which runs after the render that changed these.
  const resumeAfterRef = useRef(false);
  resumeAfterRef.current = resumeAfter;
  const downloadsRef = useRef(downloads);
  downloadsRef.current = downloads;
  const busyRef = useRef(false);
  busyRef.current = busy;
  // Since when the download has run slowly (or stalled), for "Slow? Try another link." Memory only.
  const slowSince = useRef<number | null>(null);
  const [slow, setSlow] = useState(false);

  // An id that is not in the list (removed, or a stale link) shows the missing state below.
  const d = useMemo(() => downloads.find((x) => x.id === id) ?? null, [downloads, id]);
  // Show in notifications only makes sense until the download is done or has stopped for good.
  // One per download gives every download its own notification, so the switch has nothing to do there.
  const canFollow =
    settings.notifications.downloads !== 'each' && d != null && d.state !== 'finished' && d.state !== 'error' && d.state !== 'needs_link';
  const [followed, setFollowed] = useFollowToggle(d ? `d:${d.id}` : null, moreOpen && canFollow);

  // One chart sample per telemetry update of this download, and only while it downloads. Counted while drawing: as state it
  // would draw the whole page a second time on every update, the first one while the page is still sliding in.
  const samples = useRef<{ of: DownloadSnapshot | null; count: number }>({ of: null, count: 0 });
  if (d !== samples.current.of) samples.current = { of: d, count: samples.current.count + (d?.state === 'downloading' ? 1 : 0) };

  // A new page for another download starts with a clean field.
  useEffect(() => {
    setSpeedOpen(false);
    setLink('');
    setLinkError(null);
    setBusy(false);
    setLinkOpen(false);
    setResumeAfter(false);
    setChoice(null);
    slowSince.current = null;
    setSlow(false);
  }, [id]);

  // A download that leaves its pause (you resumed it, it finished, it was removed) closes Change link and its choice.
  const state = d?.state;
  const prevState = useRef(state);
  useEffect(() => {
    const was = prevState.current;
    prevState.current = state;
    if (was === 'paused' && state !== 'paused') {
      setLinkOpen(false);
      setResumeAfter(false);
      setChoice(null);
      setLinkError(null);
    }
  }, [state]);

  // Pausing a download that already finished or failed does nothing, so Change link must not stay open on one.
  useEffect(() => {
    if (state === undefined || state === 'paused' || state === 'downloading' || state === 'queued' || state === 'resolving') return;
    setLinkOpen(false);
    setResumeAfter(false);
    setChoice(null);
  }, [state]);

  // Leaving the page (or opening another download) while Change link's pause is still in force runs the download again.
  // A pause you chose yourself is left alone: only a download still paused by 'user' is resumed.
  useEffect(() => {
    return () => {
      if (!resumeAfterRef.current) return;
      const cur = downloadsRef.current.find((x) => x.id === id);
      if (cur && cur.state === 'paused' && cur.pausedBy === 'user') void resumeDownload(id);
    };
    // resumeDownload is stable enough: only the id change or unmount should run this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // "Slow? Try another link." shows once the download has been slow or stalled for SLOW_MS. Each telemetry tick feeds it.
  const downBps = d?.downBps ?? 0;
  const stalled = d?.stalled ?? false;
  useEffect(() => {
    slowSince.current = advanceSlow(slowSince.current, { state: state ?? 'finished', downBps, stalled }, Date.now());
    setSlow(slowSince.current != null && Date.now() - slowSince.current >= SLOW_MS);
  }, [downloads, state, downBps, stalled, id]);

  // Opening the page of a finished download is a check point: Maglev looks at its file, so a file deleted outside
  // Maglev shows as such here rather than offering Open. The answer arrives with the next telemetry.
  const isFinished = d?.state === 'finished';
  useEffect(() => {
    if (isFinished) void maglevEngine.scanFileHealth().catch(() => undefined);
  }, [id, isFinished]);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);

  // The site answered the link with its sign-in, and a saved name is on the page for it: that link did help. "Couldn't use
  // that link" would say the opposite, and the sheet it was pasted in would hide the name. The link can hold a secret, so it
  // doesn't stay in the field either.
  useEffect(() => {
    if (!d || !waitsForSignIn(d) || !nameOffered || !linkError || !ledToSignIn.current) return;
    ledToSignIn.current = false;
    setLink('');
    setLinkError(null);
    setLinkOpen(false);
  }, [d, nameOffered, linkError]);

  // Typing a new link closes an open choice, which belonged to the old one.
  const onLinkText = useCallback((t: string) => {
    setLink(t);
    setLinkError(null);
    setChoice(null);
  }, []);

  /**
   * A tap on a saved name. A check takes the names off the page, and their own line with them, so the page says what came of
   * it. Not over another app: the site can take a minute, and the line is still there when you come back.
   */
  const signInWith = async (entryId: string) => {
    const line = signInLine(await passwordsApi.passwordSignInDownload(id, entryId), d?.linkUnproven === true);
    if (line) {
      void backInFront(AppState).then((here) => {
        if (here && inFront.current) AccessibilityInfo.announceForAccessibility(line);
      });
    }
    return line;
  };

  const applyLink = useCallback(
    async (raw: string) => {
      if (!d || busyRef.current || choice) return;
      ledToSignIn.current = !waitsForSignIn(d);
      const text = normalizeIncoming(raw);
      if (!isDownloadLink(text)) {
        setLinkError(RELINK.notALink);
        return;
      }
      setBusy(true);
      setLinkError(null);
      // A video-site download takes its page, not a file: a pasted video link (what the TikTok app shares) is read the
      // way the first add was, and the download gets that read's link for the same quality. A pasted file link goes
      // to the engine as it is, and is read as a page only when the engine says it is one or the site refuses it.
      // Either way the engine's answer to the link it was given is what the screen shows: `FILE_CHANGED` (another
      // video) says so, as it does for a pasted file link.
      // A refused media link is no page: the download's own page is read instead (`pageToRead`).
      let res: RefreshAnswer;
      // The pasted link was refused and the download's own page gave the link instead: say so, it isn't the one pasted.
      let ownPage = false;
      if (pastedLinkUse(d, text) === 'read') {
        res = await refreshVideoSiteDownload(d, actions.newLink, false, text);
      } else {
        res = await actions.newLink(d.id, text);
        if (!res.ok && pasteNeedsRead(d, res.code)) {
          const page = pageToRead(d, res.code, text);
          ownPage = page !== text;
          res = await refreshVideoSiteDownload(d, actions.newLink, false, page);
        }
      }
      setBusy(false);
      const out = relinkOutcome(res, d.state);
      if (out.kind === 'error') {
        setLinkError(out.message);
        return;
      }
      if (out.kind === 'choose') {
        // A read's link, not the page that was pasted, is what Start over can start from.
        setChoice({ message: out.message, url: res.link?.url ?? text, options: res.link?.options });
        return;
      }
      setLink('');
      setLinksTaken((n) => n + 1);
      if (linkOpen) {
        setLinkOpen(false);
        // The same file: back to what it was doing before Change link.
        if (resumeAfter) void resumeDownload(d.id);
        setResumeAfter(false);
      }
      // A download that waits for its sign-in can take the link and wait on, and then only the field would change.
      if (linkOpen || ownPage || waitsForSignIn(d)) showNotice({ message: ownPage ? RELINK.refusedReadPage : RELINK.updated }, ownPage ? 4000 : 2500);
    },
    [d, choice, actions, linkOpen, resumeAfter, resumeDownload, showNotice],
  );

  // Change link: a downloading download is paused first and runs again afterwards.
  const startChangeLink = useCallback(async () => {
    if (!d) return;
    if (d.state === 'downloading') {
      const ok = await pauseDownload(d.id);
      if (!ok) return;
      setResumeAfter(true);
    }
    setLink('');
    setLinkError(null);
    setChoice(null);
    setLinkOpen(true);
  }, [d, pauseDownload]);

  // Keep the old link, or close Change link: nothing changed, so the download goes back to what it was doing.
  const keepOldLink = useCallback(() => {
    if (!d) return;
    setChoice(null);
    setLinkOpen(false);
    setLink('');
    setLinkError(null);
    if (resumeAfter && d.state === 'paused') void resumeDownload(d.id);
    setResumeAfter(false);
  }, [d, resumeAfter, resumeDownload]);

  const startOver = useCallback(async () => {
    if (!d || !choice) return;
    setBusy(true);
    const res = await actions.newLink(d.id, choice.url, { ...choice.options, restart: true });
    setBusy(false);
    if (!res.ok) {
      setChoice(null);
      const out = relinkOutcome(res, d.state);
      setLinkError(out.kind === 'error' || out.kind === 'choose' ? out.message : RELINK.failed);
      return;
    }
    setChoice(null);
    setLinkOpen(false);
    setResumeAfter(false);
    setLink('');
  }, [d, choice, actions]);

  // Get a new link from the page: the browser opens it in a new tab and offers the found file for this download.
  // After the site's last no it also lets the download try once more with the session you have there now.
  const linkFromPage = useCallback(() => {
    if (!d) return;
    const at = sessionOver(d) ? findPage(d) : null;
    const url = at?.url ?? d.pageUrl;
    if (!url) return;
    openBrowser(router, { url, newTab: true, relink: d.id, relinkResume: resumeAfter, ...(at ? { session: at.why } : {}) });
    // The browser runs it again after, so this page does not.
    setResumeAfter(false);
    setLinkOpen(false);
  }, [d, router, resumeAfter]);

  const pasteLink = useCallback(async () => {
    let clip = '';
    try {
      clip = (await Clipboard.getStringAsync()).trim();
    } catch {
      clip = '';
    }
    if (!clip) {
      setLinkError(RELINK.clipboardEmpty);
      return;
    }
    // Paste fills the field; Use this link checks it. A new link closes an open choice, which belonged to the old one.
    setChoice(null);
    setLinkError(null);
    setLink(clip);
  }, []);

  // Copy link: the address goes to the clipboard and the app's one notice toast says so, as the browser does.
  // `quiet` is the Change link sheet's Copy button, which shows a check instead of the success toast.
  // The private-link and failure notices carry news the check cannot, so they always show. Resolves true when copied.
  const copyLink = useCallback(async (quiet = false): Promise<boolean> => {
    if (!d) return false;
    if (d.secretLink || d.debridJobId) {
      showNotice({ message: LINK_PRIVATE_TEXT }, 2500);
      return false;
    }
    try {
      const shown = shownLink(d);
      dismissClip(shown);
      await Clipboard.setStringAsync(shown);
      haptic('done');
      if (!quiet) showNotice({ message: LINK_COPIED_TEXT }, 2500);
      return true;
    } catch {
      showNotice({ message: notices.browser.linkCopyFailed });
      return false;
    }
  }, [d, showNotice]);

  // The shared flow clock, the same record the card reads.
  const flow = useFlowClock(id ?? '', d?.state === 'downloading', d?.downBps ?? 0);
  // A failed read of the page changes no snapshot, yet the status, the caption and the buttons read it.
  useRefreshMarks();

  // The picked speed limit shows at once and is dropped when the engine reports the same value, or when the last call
  // fails (an older call failing while a newer one is on its way leaves the newer value showing).
  const [limitPending, setLimitPending] = useState<number | null>(null);
  const limitSeq = useRef(0);
  const engineLimit = d?.downLimitBps;
  useEffect(() => {
    if (limitPending !== null && engineLimit === limitPending) setLimitPending(null);
  }, [limitPending, engineLimit]);
  useEffect(() => setLimitPending(null), [id]);
  const setLimit = useCallback(
    async (downId: string, bps: number) => {
      const mine = ++limitSeq.current;
      setLimitPending(bps);
      const ok = await actions.setLimit(downId, bps);
      if (!ok && mine === limitSeq.current) setLimitPending(null);
      return ok;
    },
    [actions],
  );

  if (!id || !d) {
    // The missing state: never a blank page or a crash.
    return (
      <Screen title={transfersCopy.downloadPage.title} onBack={goBack}>
        <EmptyBlock
          icon="warning"
          error
          title={empty.detail.downloadNotFound.title}
          body={empty.detail.downloadNotFound.body}
          primary={{ label: transfersCopy.downloadPage.back, onPress: goBack }}
        />
      </Screen>
    );
  }

  const heldItem = { finished: d.state === 'finished', paused: d.state === 'paused', queued: d.state === 'queued', downloading: d.state === 'downloading', pausedBy: d.pausedBy };
  const showWhy = reasonsForItem(heldItem, blockCtx.blocks ?? [], blockCtx.queueLimit).length > 0;
  const all = downloadActions(d, blockCtx);
  // "Why it's paused" carries each rule's own settings button, so the generic one is not repeated.
  // Remove lives in the menu, except for a file deleted outside Maglev: then Remove from list is one of the two choices.
  const mainActions = all.filter((a) => (a.kind !== 'remove' || d.fileMissing) && a.kind !== 'newLink' && a.kind !== 'openSite' && !(showWhy && a.kind === 'openNetworkSettings' && a.route));
  // The site stopped it for you: one button opens its page, and pasting a link waits in the sheet behind the other.
  const openSite = sessionOpen(d) ? all.find((a) => a.kind === 'openSite') ?? null : null;
  const headerAction = all.find((a) => a.kind === 'pause' || a.kind === 'resume') ?? null;
  // A saved name on the page does it with one tap, so nothing here sends you off to sign in elsewhere and bring a new link.
  const signsInHere = waitsForSignIn(d) && nameOffered;
  const caption = signsInHere ? null : downloadCaption(d, blockCtx);
  const rootLeaf = rootFolderLeaf(settings.downloadFolder?.displayName ?? friendlySavePath(d.folder));
  // A file that belongs to a debrid job takes its service name and, when the job stopped, the job's own words.
  const owner = d.debridJobId ? debridJobs.find((j) => j.id === d.debridJobId) ?? null : null;
  const ownerStop = owner && (owner.phase === 'limit' || owner.phase === 'sign_in' || owner.phase === 'failed') ? debridErrorCopy(owner.error?.code ?? '', owner.service).title : null;
  // Bytes are arriving through a debrid service or Boost: the bar and the speed wear the same flow as the list card.
  const barFlow = d.state === 'downloading' && d.downBps > 0 ? (owner ? 'debrid' : (d.segmentsMobile ?? 0) > 0 ? 'boost' : null) : null;
  const status = downloadStatus(d, undefined, blockCtx, { ...flow, rootName: rootLeaf, signsInHere, debrid: owner ? { service: owner.service, stoppedTitle: ownerStop } : null });
  const situation = linkSituation(d, flow);
  const whyModel =
    situation === 'connecting' || situation === 'waiting'
      ? linkWhy({ situation, host: sourceHost(d.urlDisplay), resumable: d.resumable, quietMs: flow.quietMs, lastDataAgoMs: flow.lastDataAgoMs })
      : null;
  const unknownSize = isSizeUnknown(d);
  const frac = unknownSize ? 0 : downloadProgress(d);
  // Same rule as the card: an unfinished download never reads 100%.
  const rounded = Math.round(frac * 100);
  const percent = unknownSize ? '—' : `${d.state === 'finished' ? rounded : Math.min(99, rounded)}%`;
  const tint = toneColor(status.tone, colors);
  const limit = limitPending ?? d.downLimitBps;
  const limitText = limit > 0 ? formatLimit(limit) : transfersCopy.limits.noLimit;
  const subtitleRow = downloadRowFacts(d, subtitleAvail);
  const finished = d.state === 'finished';
  // Share and the big Open need the file; a file deleted outside Maglev offers Download again and Remove from list instead.
  const fileThere = finished && !d.fileMissing;
  const problem = needsNewLink(d) ? linkProblem(d) : null;
  // The Link row: Change for a plain file that can take a new link, Copy for everything else. A Wi-Fi-only or VPN-only
  // rule holds the engine off the network, so it can't check a link then: Change stays, off, with the reason under it.
  const heldReason = changeHeldReason(d, blockCtx.blocks);
  // A debrid link is a secret the service hands out and renews itself, so there is nothing for the user to paste.
  const privateLink = !!(d.secretLink || d.debridJobId);
  const canChange = !problem && !privateLink && canUpdateLink(d);
  const showSlow = slow && d.state === 'downloading' && canChange;
  const fromPage = canOpenPageForLink(d) || (sessionOver(d) && sessionPage(d) !== null);
  // A download that failed before its first byte has no file or folder contents to open.
  const noFile = (d.state === 'error' || d.state === 'needs_link') && d.downloaded <= 0;
  const host = sourceHost(d.urlDisplay);
  // The Link row names the page the user added for a video-site download, not the stream server behind it.
  const rowHost = sourceHost(shownLink(d));

  const removeNow = async (row: DownloadSnapshot, deleteFiles: boolean) => {
    setRemoveRow(null);
    if (await actions.remove(removalTarget('download', row), deleteFiles)) goBack();
  };

  const headerActions = (
    <>
      {headerAction ? (
        <IconButton
          icon={headerAction.icon}
          accessibilityLabel={headerAction.label}
          onPress={() => actions.run(d, headerAction)}
          testID="download-header-action"
        />
      ) : null}
      <IconButton icon="more" accessibilityLabel={transfersCopy.downloadPage.more} pressableRef={moreRef} onPress={() => setMoreOpen(true)} testID="download-more" />
    </>
  );

  return (
    <Screen
      onBack={goBack}
      actions={headerActions}
      scroll
      contentStyle={styles.content}
      testID="download-page"
    >
      {/* The whole name, under back and the actions. It is the page's heading, and says the state too, as the header did. */}
      <View style={styles.nameRow}>
        <LongName name={d.name} heading accessibilityLabel={transfersCopy.transferLabels.withStatus({ name: d.name, status: status.text })} testID="detail-name" />
      </View>

      {/* Progress card: the state in the card's words and colour, the percent, then the bar. */}
      <ProgressCard
        badge={<ProgressBadge label={status.lead} tint={tint} />}
        percent={percent}
        progress={frac}
        indeterminate={isIndeterminate(d)}
        tone={barTone(d)}
        flow={barFlow}
        barLabel={transfersCopy.transferLabels.downloadProgress}
        accessibilityLabel={`${status.lead}, ${unknownSize ? downloadProgressLabel(d) : percent}`}
      >
        {/* Compact, downloading: "↓ speed · time left" under the bar; no line in any other state. */}
        {compact && d.state === 'downloading' ? <CompactLine down={d.downBps} etaSecs={d.eta >= 0 ? d.eta : undefined} bolt={barFlow != null} /> : null}
        {/* Slow or stalled for a while: one text button that opens Change link. Never shown while the speed is normal. */}
        {showSlow ? <Button label={RELINK.slowHint} variant="ghost" onPress={() => void startChangeLink()} testID="slow-try-another" /> : null}
        {canReplacePausedHls(d) ? <Button label={RELINK.fromPage} variant="ghost" onPress={linkFromPage} testID="paused-hls-relink" /> : null}
      </ProgressCard>

      {/* The one-line hint while a download that can't resume is running. */}
      {/* Only while connecting or waiting; it carries that hint itself when the link can't resume. */}
      {whyModel ? <WhyStuck model={whyModel} /> : null}

      {/* The Subtitles row, right under the why block. */}
      {subtitleRow.show ? (
        <SubtitlesRow
          requestKey={`d:${d.id}`}
          started={subtitleRow.started}
          canOpenSheet={subtitleRow.canOpenSheet}
          onOpenSheet={(start) => {
            const t = actions.findSubtitles(d);
            if (!t) return;
            setSubtitleStart(start);
            setSubtitleTarget(t);
          }}
          onSeeAll={() => undefined}
        />
      ) : null}
      {d.state === 'downloading' && !d.resumable && !whyModel?.note ? <Text style={[styles.hint, styles.hintTight]}>{CANT_RESUME_HINT}</Text> : null}

      {d.sortFallback && d.sortedInto ? (
        <View style={styles.block}>
          <Banner
            tone="info"
            title={sortByTypeCopy.detailBanner.title(rootLeaf)}
            body={sortByTypeCopy.detailBanner.body(d.sortedInto)}
          />
        </View>
      ) : null}
      {d.notice ? (
        <View style={styles.block}>
          <Banner tone="info" title={d.notice} />
        </View>
      ) : null}
      {showWhy ? (
        <View style={styles.block}>
          <WhyHeld item={heldItem} blocks={blockCtx.blocks ?? []} queueLimit={blockCtx.queueLimit} />
        </View>
      ) : null}
      {d.state === 'paused' && d.pausedBy === 'wifi_only' && all.some((a) => a.kind === 'resumeAnyway') ? <Text style={[styles.hint, styles.block]}>{WIFI_ANYWAY_NOTE}</Text> : null}
      {caption ? <Text style={[styles.hint, styles.block]}>{caption}</Text> : null}

      {/* Link problem: "Why it stopped" in WhyHeld's style, then the same paste form the Change link sheet has.
          The link is the whole job here, so the form stays on the page and has no Cancel. */}
      {problem ? (
        <View style={styles.block}>
          <View style={styles.why} testID="why-stopped">
            <Text style={styles.whyHeading} accessibilityRole="header">
              {transfersCopy.downloadPage.whyStopped}
            </Text>
            <View style={styles.whyItem}>
              <Text style={styles.whyTitle}>{problem.title}</Text>
              {signsInHere ? null : <Text style={styles.whyBody}>{problem.body}</Text>}
            </View>
          </View>
          {waitsForSignIn(d) ? (
            <SavedSignIn from={d.id} onNames={setNameOffered} onPick={signInWith} linksTaken={linksTaken} />
          ) : null}
          {openSite ? null : (
            <View style={styles.linkBox}>
              <LinkFields
                value={link}
                error={linkError}
                busy={busy}
                canFromPage={fromPage}
                onChangeText={onLinkText}
                onPaste={() => void pasteLink()}
                onUse={() => void applyLink(link)}
                onFromPage={linkFromPage}
              />
            </View>
          )}
        </View>
      ) : null}

      {/* Main buttons: downloadActions in the sheet's order, first primary; a finished file reads like the torrent's DoneActions. */}
      <View style={[styles.block, styles.stack]}>
        {mainActions.map((a, i) => (
          <Button
            key={a.kind}
            label={a.label}
            icon={a.icon}
            // Under a link problem the paste form is the main way on; Start over, which drops the bytes, stays secondary.
            variant={i === 0 && !openSite && !(problem && a.kind === 'restart') ? 'primary' : 'secondary'}
            size={finished && i === 0 ? 'lg' : undefined}
            fullWidth
            onPress={() => (a.kind === 'remove' ? void removeNow(d, false) : a.kind === 'chooseExisting' ? setAsked((n) => n + 1) : actions.run(d, a))}
          />
        ))}
        {fileThere ? (
          <ButtonPair keepOrder>
            <Button label={transfersCopy.downloadPage.share} icon="share" variant="secondary" fullWidth onPress={() => actions.share(d.id)} />
            <Button label={transfersCopy.downloadPage.openFolder} icon="folder" variant="secondary" fullWidth onPress={() => actions.openFolder(d.id)} />
          </ButtonPair>
        ) : noFile ? null : (
          <Button label={transfersCopy.downloadPage.openFolder} icon="folder" variant="secondary" fullWidth onPress={() => actions.openFolder(d.id)} />
        )}
        {openSite ? (
          <>
            <Button label={PASTE_NEW_LINK_LABEL} icon="link" variant="secondary" fullWidth onPress={() => void startChangeLink()} testID="download-paste-link" />
            <Button label={openSite.label} icon={openSite.icon} variant="primary" size="lg" fullWidth onPress={() => actions.run(d, openSite)} testID="download-open-site" />
          </>
        ) : null}
      </View>

      {/* Stats. Compact leaves the boxes and the Timing row out; Detailed shows them. */}
      {!compact ? (
        <View style={styles.block}>
          <DownloadStats download={d} />
        </View>
      ) : (
        <View style={styles.block}>
          <OneConnectionNote boostOff={d.boostOff} />
        </View>
      )}

      {/* Facts: plain rows on the page, spaced and with no divider. Speed folds open the chart like the torrent page's. */}
      <View style={styles.block}>
        <InfoRows>
          {problem ? (
            <InfoRow label={RELINK.rowTitle} value={rowHost} testID="download-link" />
          ) : (
            <InfoRow
              label={RELINK.rowTitle}
              valueNode={
                <Text style={[styles.linkValue, stackInfo && styles.valueLeft]} numberOfLines={stackInfo ? undefined : 2}>
                  {rowHost}
                  <Text style={{ color: colors.accentText }}>{`  ${canChange ? RELINK.change : RELINK.copy}`}</Text>
                </Text>
              }
              disabled={canChange && heldReason != null}
              onPress={canChange ? () => void startChangeLink() : () => void copyLink()}
              accessibilityLabel={
                canChange
                  ? transfersCopy.downloadPage.linkChange({ host: rowHost })
                  : privateLink
                    ? transfersCopy.downloadPage.linkPrivate({ host: rowHost })
                    : transfersCopy.downloadPage.linkCopies({ host: rowHost })
              }
              testID="download-link"
            />
          )}
          {canChange && heldReason ? <Text style={styles.heldReason}>{heldReason}</Text> : null}
          {d.folder ? (
            <InfoRow
              label={transfersCopy.downloadPage.savedTo}
              value={friendlyPath(savedToFolder(d.folder, d.copyTargetPath))}
              onPress={() => actions.openFolder(d.id)}
              accessibilityLabel={transfersCopy.downloadPage.savedToA11y({ folder: friendlyPath(savedToFolder(d.folder, d.copyTargetPath)) })}
            />
          ) : null}
          <TimeRows addedAt={d.addedAt} finishedAt={d.finishedAt} />
          {d.state === 'downloading' ? (
            <InfoRow
              label={transfersCopy.downloadPage.speed}
              valueNode={
                <Text style={[styles.speedValue, stackInfo && styles.valueLeft]}>
                  <Text style={{ color: colors.download }}>{`↓ ${formatSpeed(d.downBps)}`}</Text>
                </Text>
              }
              expanded={speedOpen}
              onPress={() => setSpeedOpen((v) => !v)}
              accessibilityLabel={transfersCopy.downloadPage.speedDown({ speed: formatSpeed(d.downBps) })}
              accessibilityHint={speedOpen ? transfersCopy.downloadPage.hideChart : transfersCopy.downloadPage.showChart}
            />
          ) : null}
          {/* Kept mounted while folded, and through a pause or reconnect, so the chart keeps its history. */}
          {d.state !== 'finished' && d.state !== 'error' && d.state !== 'needs_link' ? (
            <View style={speedOpen && d.state === 'downloading' ? styles.speedChart : styles.hidden}>
              <SpeedChart key={d.id} downBps={d.downBps} upBps={0} showUp={false} sampleId={samples.current.count} />
            </View>
          ) : null}
          {/* In Compact the Speed limit row moves into the ⋮ menu. Detailed keeps the row. */}
          {!compact ? (
            <InfoRow
              label={transfersCopy.downloadPage.speedLimit}
              value={limitText}
              onPress={() => setLimitOpen(true)}
              accessibilityLabel={transfersCopy.downloadPage.speedLimitA11y({ limit: limitText })}
            />
          ) : null}
        </InfoRows>
      </View>

      {/* A file already in the folder: the answer comes before anything is fetched. */}
      {d.existing ? <ExistingDownloadSheet download={d} asked={asked} /> : null}

      {/* Change link: one sheet for the whole job, so the page never grows. */}
      <ChangeLinkSheet
        visible={linkOpen}
        host={host}
        pausedWhile={resumeAfter}
        value={link}
        error={linkError}
        busy={busy}
        canFromPage={fromPage}
        choice={choice}
        onClose={() => {
          if (!busyRef.current) keepOldLink();
        }}
        onChangeText={onLinkText}
        onPaste={() => void pasteLink()}
        onUse={() => void applyLink(link)}
        onFromPage={linkFromPage}
        onCopy={() => copyLink(true)}
        onStartOver={() => void startOver()}
      />

      {/* Header menu, laid out like the torrent's: quick actions, then Change link… and Speed limit. Share, Open folder and Subtitles live on the page. */}
      <DownloadMoreSheet
        returnFocusRef={moreRef}
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        title={d.name}
        follow={canFollow ? { on: followed, onChange: setFollowed } : undefined}
        onCopyLink={() => {
          setMoreOpen(false);
          afterSheetCloses(() => void copyLink());
        }}
        onDelete={() => {
          setMoreOpen(false);
          haptic('warn');
          afterSheetCloses(() => setRemoveRow(d));
        }}
        onChangeLink={
          canChange && heldReason == null
            ? () => {
                setMoreOpen(false);
                afterSheetCloses(() => void startChangeLink());
              }
            : undefined
        }
        limitText={limitText}
        onSpeedLimit={() => {
          setMoreOpen(false);
          afterSheetCloses(() => setLimitOpen(true));
        }}
      />
      <DeleteSheet
        visible={!!removeRow}
        count={1}
        bytes={removeRow?.downloaded ?? 0}
        about={removeRow ? removeCopy(removeRow).subtitle : undefined}
        noFiles={removeRow ? ((removeRow.state === 'error' || removeRow.state === 'needs_link') && removeRow.downloaded <= 0) || !removeCopy(removeRow).canDelete : false}
        onClose={() => setRemoveRow(null)}
        onConfirm={(deleteFiles) => { if (removeRow) void removeNow(removeRow, deleteFiles); }}
      />
      <SpeedLimitSheet visible={limitOpen} mode="download" onClose={() => setLimitOpen(false)} limits={{ downBps: limit, upBps: 0 }} onChange={(l) => setLimit(d.id, l.downBps)} />
      <SubtitleSheet
        target={subtitleTarget}
        initial={subtitleStart}
        onClose={() => {
          setSubtitleTarget(null);
          setSubtitleStart('results');
        }}
      />
    </Screen>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    content: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxxl },
    block: { marginBottom: spacing.md },
    nameRow: { paddingTop: spacing.xs, marginBottom: spacing.md },
    stack: { gap: spacing.sm },
    hint: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    hintTight: { marginTop: -spacing.xs, marginBottom: spacing.md },
    // Same look as WhyHeld: a heading, then each reason's title and text. No side stripe.
    why: { gap: spacing.md },
    whyHeading: { ...type.heading, fontSize: type.size.xl, color: c.text },
    whyItem: { gap: spacing.xs },
    whyTitle: { ...type.bodyStrong, fontSize: type.size.base, color: c.text },
    whyBody: { ...type.body, fontSize: type.size.md, color: c.textMuted, lineHeight: 18 },
    linkBox: { marginTop: spacing.md },
    heldReason: { ...type.body, fontSize: type.size.md, color: c.text },
    linkValue: { ...type.body, fontSize: type.size.md, color: c.textMuted, textAlign: 'right' },
    speedValue: { ...type.mono, fontSize: type.size.sm, color: c.textMuted, textAlign: 'right' },
    valueLeft: { textAlign: 'left' },
    speedChart: { marginBottom: spacing.xs },
    hidden: { display: 'none' },
  });
