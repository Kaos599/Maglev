import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChipGroup } from '../components/settings/SettingsParts';
import { AutoPartsDialog } from '../components/add/AutoPartsDialog';
import { PartsRow } from '../components/add/PartsRow';
import { DownloadParts, partsDecidedByFile, segmentCount, useLinkDownloadPrefs } from '../utils/prefs/linkDownloads';
import { Image, StyleSheet, Text, useWindowDimensions, View, type ScrollViewInstance } from 'react-native';
import { useRouter } from 'expo-router';
import { useLinkParams } from '../utils/useLinkParams';
import { useLeaveScreen } from '../utils/useLeaveScreen';
import * as Clipboard from 'expo-clipboard';
import { consumeTrustedShare, getLinkHeaders, maglevEngine, infoHashToMagnet, isDownloadLink, isShareOpen, isTorrentSource, nameFromUrl, normalizeIncoming, sanitizeFileName, type SignInMode, type SignInUse, type UrlProbe } from 'maglev-engine';
import { useTheme } from '../context/ThemeContext';
import { useEngineActions, useEngineFact, useEngineState, type EngineTelemetryValue } from '../context/EngineContext';
import { ThemeColors, radius, spacing, type } from '../constants/theme';
import { formatBytes } from '../constants/format';
import { haptic } from '../constants/haptics';
import { noteStarted, visitOf } from '../components/browser/foundButtonMarks';
import { StreamSheet } from '../components/browser/StreamSheet';
import { streamKindOfLink } from '../components/browser/streamChoice';
import type { DownloadOptions, FoundItem, VideoSitePeek } from 'maglev-engine';
import { Banner, Button, ButtonPair, EmptyBlock, FooterExtras, MorphButton, PressableScale, ProgressBar, RadioCard, Screen, TextField, useMorphSettle } from '../components/ui';
import { useMotion } from '../components/ui/useMotion';
import { openBugReport } from '../utils/update/reportBug';
import { useDownloadAdmission } from '../utils/useDownloadAdmission';
import { startFailedNotice } from '../utils/startFailedNotice';
import { queuedNotice } from '../utils/queueNotice';
import { DuplicateChoices, ExistingAfterError, LookupRecovery, StoppedProbe, useDownloadConflict } from '../components/add/DuplicateChoices';
import { SavedSignIn, type SignInLink } from '../components/passwords/SavedSignIn';
import { passwordsApi } from '../utils/passwords/bridge';
import { signInLine } from '../utils/passwords/errors';
import { SaveToCard } from '../components/add/SaveToCard';
import { useSaveTo } from '../components/add/useSaveTo';
import { saveOptions } from '../utils/saveChoice';
import { NoSpaceBanner } from '../components/add/NoSpaceBanner';
import { ALLOW_DEVICE_QUESTION, CARD_TOO_BIG_TITLE, probeErrorView } from '../utils/downloadCopy';
import { inLanguageOf } from '../utils/i18n/defineCopy';
import { MOBILE_DATA_TITLE, addFlowCopy, banners, empty, mobileDataLine, notices, queueCopy, recognisedCopy, sessionCopy, signInCopy, videoReadErrorTitle } from '../constants/copy';
import { isCloudShareLink, recognisedLink } from '../utils/linkRecognised';
import { useSettings } from '../context/SettingsContext';
import { START_ENGINE_LABEL, engineStoppedBody, isEngineStopped } from '../utils/addErrorNotice';
import { findFinishedDownload, findFinishedSpotlight, spotlightPage } from '../utils/alreadyDownloaded';
import { extractYouTubePlaylistUrl, isPlaylistUrl } from '../utils/videoPlaylist';
import { openBrowser } from '../utils/browser/openBrowser';
import { selectStream } from '../components/browser/foundFilter';
import { NextTimeQuestion, SignInErrorBlock, useNextTimeQuestion } from '../components/videoSites/SignInBlock';
import { VideoReadFailed } from '../components/videoSites/VideoReadFailed';
import { BROWSER_ACTION_ACCESSIBILITY_LABEL, isSignInCode, noteAccountPress, privateReadMode, startFailureText } from '../utils/signIn';
import { fileKind } from '../utils/fileKind';
import { SubtitlesAutoRow, useSubtitlesAuto } from '../components/search/SubtitlesAutoRow';
import { askSubtitles, markNotThisOne } from '../utils/subtitles/requests';
import { buildAsk } from '../utils/addedTray';
import { takeVideoPick } from '../utils/browser/earlyRead';
import { afterCheck, mayBeReaderPage } from '../utils/readerSites';
import { readerStartHelp, videoSitesCopy } from '../constants/selfUpdateCopy';
import {
  applySoundQuality, baseNameProblem, buildVideoSiteInfo, defaultSoundQuality, defaultVideoOption, engineHeaders, errorEndsHere, errorOffersBrowser, offersOtherApps,
  isMusicLink, isNoVideoError, videoSiteErrorAction, isPostLink, isVideoLink, offersReaderUpdate, linkKind, audioLanguageOption, partsOption, readingLine, suggestedBaseName, videoSiteErrorMessage,
  type SoundQuality, type VideoSiteErrorDetails, type VideoSiteInfo,
} from '../utils/videoSites';
import { startVideoSiteStream } from '../utils/videoSiteStream';
import { loadPlaybackSupport } from '../utils/playbackSupport';
import { OPTIONS_COPY } from '../utils/downloadOptions';
import { useBrowserPrefs } from '../utils/prefs/browser';
import { audioFormatOf, statsOption, videoFormat } from '../utils/stats/tag';
import { useDebugControls } from '../utils/debug/debugControls';
import { addCopy } from '../constants/addCopy.ts';

/** Add a download from a web link: probe the link, show what it is, then start. */
type Phase = 'input' | 'probing' | 'updating' | 'reading' | 'ready' | 'adding' | 'error';

/** Splits "movie.final.mp4" into "movie.final" and ".mp4". A leading dot or a long tail is not an extension. */
function splitName(name: string): { base: string; ext: string } {
  const i = name.lastIndexOf('.');
  if (i <= 0 || name.length - i > 9 || /\s/.test(name.slice(i))) return { base: name, ext: '' };
  return { base: name.slice(0, i), ext: name.slice(i) };
}

/** How long a guess on a page that isn't a known video site may take before it gives up and ends as a page link does. */
const PAGE_READ_MS = 20_000;

/** How long the "is it a file" check has a link to itself. A site the reader knows is then read beside it, so a slow answer doesn't add its whole wait to the read's. */
const CHECK_ALONE_MS = 5_000;

/** Stop waiting on this screen without interrupting a native install or its rollback. */
async function readerWait<T>(work: () => Promise<T>, ms: number): Promise<T | null> {
  if (ms <= 0) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<null>(resolve => {
      timer = setTimeout(() => resolve(null), ms);
    });
    return await Promise.race([work(), deadline]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Keep specific video errors and reader recovery guidance after a quiet page read. */
const PAGE_READ_KEEPS: ReadonlySet<string> = new Set([
  'SITE_NEEDS_LOGIN', 'SITE_PROTECTED', 'VIDEO_SITES_OUTDATED', 'SITE_STREAM_ONLY', 'STREAM_LIVE', 'SITE_UPCOMING',
  'SITE_BLOCKS_READER', 'SITE_READER_FAILED', 'SITE_RESTORE_PENDING', 'SITE_PHOTOS_REFUSED',
]);

/** Matches the compact font-scale threshold in components/transfers/speedHold.ts (Android reports 1.3 as 1.2999999). */
const STACK_EXT_FONT_SCALE = 1.295;

/** The browser's page a link was handed over from. Nothing once another link was typed over it. */
const foundOnParam = (handed: { url: string; page: string }, link: string): { foundOn?: string } =>
  handed.page && [handed.url, normalizeIncoming(handed.url)].includes(link) ? { foundOn: handed.page } : {};

/**
 * How a page read ended: true when it took the screen over (or no longer counts), false when the page holds nothing. A quiet
 * read that found no video but has something to say hands back the function that shows it, because what the "is it a file"
 * check said may come first.
 */
type ReadEnd = boolean | (() => void);

const INVALID_TEXT = addCopy.invalidDownloadLink;

export default function AddDownloadScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { fontScale } = useWindowDimensions();
  const stackExt = Number.isFinite(fontScale) && fontScale >= STACK_EXT_FONT_SCALE;
  const router = useRouter();
  const params = useLinkParams<{ url?: string; source?: string; from?: string; private?: string; foundOn?: string; file?: string; ended?: string; endedSite?: string; endedSource?: string }>();
  const { probeUrl, probeStream, startDownload, showNotice, restartEngine } = useEngineActions();
  const { onMeteredNetwork } = useEngineState();
  const { settings } = useSettings();
  // The browser adds `private=1` when it hands a video over from private browsing: Stats then stores no site for it.
  const privateOpen = params.private === '1';
  const [detectedPrivate, setDetectedPrivate] = useState(false);
  const privateLinkRef = useRef(false);
  const privatePage = privateOpen || detectedPrivate;
  // The quality list came from a private read with your account, which you pressed for.
  const privateAccountRef = useRef(false);
  // Still the link a share opened this screen with (not one typed or pasted over it): Stats files it under "Shared to Maglev".
  const shareHere = () => isShareOpen({ url: params.url, from: params.from }) && [(params.url ?? '').trim(), normalizeIncoming((params.url ?? '').trim())].includes(urlRef.current);

  // The Found button on the page in front follows what is started here. The engine still gets the video's own page.
  // `file`: Download options read this link's page and found no video, and the server named a file, or still might. It is
  // asked here, once; `ended` is how that read ended, for when it names none.
  const handed = useRef<{ url: string; page: string; file: boolean; ended?: string; details: VideoSiteErrorDetails | null }>({ url: '', page: '', file: false, details: null });
  handed.current = {
    url: (params.url ?? '').trim(), page: params.foundOn ?? '', file: params.from === 'share' && params.file === '1',
    ended: params.ended, details: params.endedSite ? { site: params.endedSite, source: params.endedSource === 'file' ? 'file' : 'browser' } : null,
  };
  const visit = useMemo(() => visitOf(privatePage), [privatePage]);
  const noteAdded = (id: string) => noteStarted(id, foundOnParam(handed.current, urlRef.current).foundOn, visit);

  const [text, setText] = useState('');
  // After a failed read the old link is selected, so typing replaces it. One tap in the field still places the cursor to fix a typo.
  const [selectAllOnFocus, setSelectAllOnFocus] = useState(false);
  const [phase, setPhase] = useState<Phase>('input');
  const [message, setMessage] = useState<string | null>(null);
  const [errorView, setErrorView] = useState<ReturnType<typeof probeErrorView> | null>(null);
  /** The link of `view`, whose site wants a sign-in that a saved password may answer. */
  const [signInLink, setSignInLink] = useState<{ view: ReturnType<typeof probeErrorView>; link: SignInLink } | null>(null);
  const [nameOffered, setNameOffered] = useState(false);
  // A saved name on the page does it with one tap, so nothing there sends you off to sign in elsewhere and bring a new link.
  const signsInHere = !!signInLink && signInLink.view === errorView && nameOffered;
  const [stoppedProbe, setStoppedProbe] = useState<unknown>(null);
  const [probe, setProbe] = useState<UrlProbe | null>(null);
  const [notAFile, setNotAFile] = useState(false);
  // The page has no video: the error shows its message with Back only.
  const [noVideo, setNoVideo] = useState(false);
  // The read failed on the video support that came with the app: the error offers Update now.
  const [readerOld, setReaderOld] = useState(false);
  // The read is a guess on a link that isn't on the video-site list (the check called it a page): it says so while it
  // works and gives up after PAGE_READ_MS.
  const [pageRead, setPageRead] = useState(false);
  // The video-site read's error code, for the second action of its error screen (Browser).
  const [siteCode, setSiteCode] = useState<string | null>(null);
  // The site (and where an account would have come from) the read's error names, for the sign-in block.
  const [siteDetails, setSiteDetails] = useState<VideoSiteErrorDetails | null>(null);
  // What the last read said about your account: the next-time question asks only after a read that used it.
  const [signInUse, setSignInUse] = useState<SignInUse | null>(null);
  const nextTime = useNextTimeQuestion(signInUse);
  const [addError, setAddError] = useState<string | null>(null);
  const [addStopped, setAddStopped] = useState(false);
  // The message for a failed add ends the page, under the qualities, while Start stays pinned: without this it can be
  // out of view. The next frame has the message laid out. Both starts clear the error first, so the same one scrolls again.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const reduceMotion = useMotion().disabled;
  useEffect(() => {
    if (!addError) return;
    const frame = requestAnimationFrame(() => scrollRef.current?.scrollToEnd({ animated: !reduceMotion }));
    return () => cancelAnimationFrame(frame);
  }, [addError, reduceMotion]);
  /** The last add was Add to queue: that button shows the wait, and "Start the engine" tries the same add again. */
  const [queuedAdd, setQueuedAdd] = useState(false);
  const [previewFolder, setPreviewFolder] = useState<string | null>(null);
  const [streamItem, setStreamItem] = useState<FoundItem | null>(null);
  const [baseName, setBaseName] = useState('');
  // A link to a video page: the qualities found on it, and the one picked.
  const [site, setSite] = useState<VideoSiteInfo | null>(null);
  // A YouTube video's title, channel and picture from its oEmbed page, shown while the read runs. Never its qualities.
  const [peek, setPeek] = useState<VideoSitePeek | null>(null);
  const [failedThumb, setFailedThumb] = useState<string | null>(null);
  const [optionId, setOptionId] = useState<string | null>(null);
  // The Video quality setting, read through a ref because the page read below is a stable callback.
  const [videoPrefs] = useBrowserPrefs();
  const streamQualityRef = useRef(videoPrefs.streamQuality);
  streamQualityRef.current = videoPrefs.streamQuality;
  const [soundOverride, setSoundOverride] = useState<SoundQuality | null>(null);
  // Parts default to the Settings > Downloads pref; the chips below override it for this download only.
  const [linkPrefs] = useLinkDownloadPrefs();
  const [partsOverride, setPartsOverride] = useState<DownloadParts | null>(null);
  const parts = segmentCount(partsOverride ?? linkPrefs.downloadParts);
  const token = useRef(0);
  const urlRef = useRef('');
  // A video link gets the Subtitles row.
  const fullName = probe ? baseName.trim() + splitName(probe.name).ext : '';
  const subs = useSubtitlesAuto(!!probe && fileKind(fullName || probe.name) === 'video');
  const allowLanRef = useRef(false);
  // Mirrors the ref for render: the stream sheet needs it as a prop, and the ref changes without a render.
  const [streamAllowLan, setStreamAllowLan] = useState(false);
  // The browser's sign-in the probe went out with; the download sends the same so both see the same file.
  const linkHeadersRef = useRef<Pick<DownloadOptions, 'headers' | 'privateTab'>>({});
  const startingRef = useRef(false);
  const settleMorph = useMorphSettle();
  // The id of the video-site read in flight, so Cancel, a new link or leaving kills its read process.
  const readIdRef = useRef<string | null>(null);

  const cancelRead = useCallback(() => {
    const id = readIdRef.current;
    readIdRef.current = null;
    if (id) void maglevEngine.videoSitesCancel(id);
  }, []);

  // Set once the person leaves, so a finished button settle does not send them to Transfers afterwards.
  const leftRef = useRef(false);
  useEffect(() => {
    leftRef.current = false;
    return () => {
      leftRef.current = true;
      token.current++;
      cancelRead();
    };
  }, [cancelRead]);

  const { leave, inFront } = useLeaveScreen();
  const close = useCallback(() => {
    leftRef.current = true;
    token.current++;
    cancelRead();
    leave(() => {
      if (router.canGoBack()) router.back();
      else router.dismissTo('/');
    }, () => { leftRef.current = false; });
  }, [router, cancelRead, leave]);

  // Back to a blank slate for a new link, so nothing from the last one (an error, a quality list, a picked name) shows through.
  const resetState = useCallback(() => {
    token.current++;
    cancelRead();
    setSiteCode(null);
    setSiteDetails(null);
    setSignInUse(null);
    startingRef.current = false;
    setMessage(null);
    setErrorView(null);
    setStoppedProbe(null);
    setProbe(null);
    setSite(null);
    setPeek(null);
    setOptionId(null);
    setSoundOverride(null);
    setBaseName('');
    setNotAFile(false);
    setNoVideo(false);
    setReaderOld(false);
    setPageRead(false);
    setAddError(null);
    setAddStopped(false);
    setStreamItem(null);
    setPartsOverride(null);
    setPhase('input');
  }, [cancelRead]);

  // What a failed read of `input` says, with the ways on its code has.
  const showReadError = useCallback((input: string, code: string | undefined, details?: VideoSiteErrorDetails | null) => {
    setSiteCode(code ?? null);
    setSiteDetails(details ?? null);
    // A no-video post still offers Maglev's browser, so it takes the generic error view with that button.
    setNoVideo((isNoVideoError(code) || errorEndsHere(code)) && !errorOffersBrowser(code));
    setNotAFile(errorOffersBrowser(code));
    setReaderOld(offersReaderUpdate(code));
    // A site that blocks the reader says so in the title too: "Can't use this link" would blame the link. So does a
    // failed read of a page Maglev doesn't know.
    const page = linkKind(input) === 'page';
    const title = code === 'SITE_BLOCKS_READER' || (page && code === 'SITE_FAILED') ? videoReadErrorTitle(code, false, false, page) : undefined;
    setErrorView({ body: videoSiteErrorMessage(code, details, isPostLink(input), isMusicLink(input), page), primary: 'retry', ...(title ? { title } : {}) });
    setPhase('error');
  }, []);

  // Reads a video page. Returns true when it took over (the quality list or an error is showing).
  // `quiet` keeps the page's own "not a file" answer when the page isn't a video site, instead of an error of ours, and
  // only a video or sound takes over by itself: pictures and errors are handed back (`ReadEnd`).
  // `fresh` skips the 10-minute read cache: Try again must really read again.
  const readSite = useCallback(async (input: string, mine: number, quiet: boolean, fresh = false, asked?: SignInMode, readPrivate = privateOpen): Promise<ReadEnd> => {
    const signIn = privateReadMode(asked, readPrivate);
    if (!quiet && !readPrivate) void maglevEngine.noteNewsUse('video');
    setPageRead(quiet);
    setPhase('reading');
    // The reader keeps nothing on disk for a private id, also when private browsing closes meanwhile.
    const readId = `add-${readPrivate ? 'private-' : ''}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    readIdRef.current = readId;
    // The title and channel land in about a second on YouTube; the native side answers null at once for other links.
    // Only while this read is the one on screen: a late answer after the read, a new link or Cancel shows nothing.
    setPeek(null);
    void loadPlaybackSupport();
    if (!readPrivate) void maglevEngine.videoSitesPeek(input).then((p) => {
      if (p && mine === token.current && readIdRef.current === readId) setPeek(p);
    });
    // A guess on an unlisted page gets a short time: past it this screen stops waiting and the page's own ending shows.
    // The cancel only lets go of this screen's hold on the read. When another caller (a background job) is reading
    // the same link the read joins that one and keeps running for it, so the wait must end here, not on the answer.
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const deadline = quiet
      ? new Promise<null>((resolve) => {
          timer = setTimeout(() => {
            timedOut = true;
            if (readIdRef.current === readId) void maglevEngine.videoSitesCancel(readId);
            resolve(null);
          }, PAGE_READ_MS);
        })
      : null;
    const answer = maglevEngine.videoSitesResolve(input, readId, fresh, signIn);
    const res = deadline ? await Promise.race([answer, deadline]) : await answer;
    if (timer) clearTimeout(timer);
    if (readIdRef.current === readId) readIdRef.current = null;
    if (mine !== token.current) return true;
    if (!res || (quiet && timedOut)) return false;
    if (res.ok) {
      // Asked when the read began, so the answer is already here.
      const support = await loadPlaybackSupport();
      if (mine !== token.current) return true;
      let raw: { formats?: unknown } | null = null;
      let info: VideoSiteInfo | null = null;
      try {
        raw = JSON.parse(res.json);
        info = buildVideoSiteInfo(raw, {}, support);
      } catch {
        info = null;
      }
      // A post with photos (Instagram, X, Pinterest, Flickr...) is chosen on Download options: this screen only lists a
      // video's qualities, so it would end such a post on "no video". The read is cached, so that screen doesn't read again.
      // The person may have left while the read ran (a background job reading the same link still answers this call),
      // so a finished read must not open a screen over where they are now.
      if (quiet && !readPrivate && info && (info.photos.length || info.options.length)) void maglevEngine.noteNewsUse('video');
      if (info && info.photos.length > 0) {
        const openPost = () => {
          if (leftRef.current) return;
          // This screen stays under the next one, and its read is over: Back finds the link field, not a bar that never ends.
          setPageRead(false);
          setPeek(null);
          setPhase('input');
          // `from=add-link` vouches for the link (the user already tapped Get info), `account` keeps a sign-in choice this
          // read succeeded with, and `private` keeps the host out of Stats. In private the choice goes in memory only.
          if (readPrivate && signIn === 'on') noteAccountPress(input);
          router.push({
            pathname: '/download-options',
            params: { url: input, from: 'add-link', ...(readPrivate ? { account: 'off' } : signIn === 'on' || signIn === 'off' ? { account: signIn } : {}), ...(readPrivate ? { private: '1' } : {}), ...foundOnParam(handed.current, input) },
          });
        };
        if (quiet && info.options.length === 0) return openPost;
        openPost();
        return true;
      }
      if (info && info.options.length > 0) {
        // A private read never asks about using the site's account next time.
        setSignInUse(readPrivate ? null : res.signIn ?? null);
        privateAccountRef.current = readPrivate && res.signIn?.used === true;
        setSite(info);
        // Start on the tallest row at or below the Video quality setting, not on the tallest row there is.
        const start = defaultVideoOption(info.options, streamQualityRef.current) ?? info.options[0];
        setOptionId(start.id);
        setSoundOverride(null);
        setBaseName(suggestedBaseName(info, start));
        setPhase('ready');
        return true;
      }
      // A page that lists no format at all has no video. One that lists formats Maglev can't save may still play in the browser.
      const none = !Array.isArray(raw?.formats) || raw.formats.length === 0;
      // On a page that isn't a known video site, no formats is just a page: it ends as a page link always did.
      if (quiet && none) return false;
      const showNone = () => {
        setSiteCode(none ? 'SITE_NO_VIDEO' : 'SITE_NO_FORMAT');
        // Both answers offer Maglev's browser, so both take the generic error view with that button.
        setNoVideo(false);
        setNotAFile(true);
        setErrorView({ body: videoSiteErrorMessage(none ? 'SITE_NO_VIDEO' : 'SITE_NO_FORMAT', null, isPostLink(input)), primary: 'retry' });
        setPhase('error');
      };
      if (quiet) return showNone;
      showNone();
      return true;
    }
    // A quiet read keeps a known video or reader failure. Other failures use the original file probe's message.
    if (quiet && !PAGE_READ_KEEPS.has(res.code ?? '') && !isSignInCode(res.code)) return false;
    const showError = () => showReadError(input, res.code, res.details);
    if (quiet) return showError;
    showError();
    return true;
  }, [router, privateOpen, showReadError]);

  const submit = useCallback(
    async (raw: string, allowLan = false, fresh = false, signIn?: SignInMode) => {
      const input = normalizeIncoming(raw);
      // A magnet or a .torrent link is a torrent: hand it to Add torrent instead of refusing it.
      if (isTorrentSource(input)) {
        router.replace({ pathname: '/add-torrent', params: { source: input } });
        return;
      }
      // A bare info hash (40 hex or 32 base32) is a torrent too.
      const hashMagnet = infoHashToMagnet(input);
      if (hashMagnet) {
        router.replace({ pathname: '/add-torrent', params: { source: hashMagnet } });
        return;
      }
      if (!isDownloadLink(input)) {
        setMessage(INVALID_TEXT);
        setPhase('input');
        return;
      }
      // Keep the profile for this link across retries, even if private browsing closes during the read.
      const heldPrivate = privateOpen || (urlRef.current === input && privateLinkRef.current);
      resetState();
      let mine = ++token.current;
      urlRef.current = input;
      linkHeadersRef.current = {};
      allowLanRef.current = allowLan;
      setStreamAllowLan(allowLan);
      setPhase('probing');
      const { private: held, ...linkHeaders } = heldPrivate ? { private: true } : await getLinkHeaders(input);
      if (mine !== token.current) return;
      const privateLink = heldPrivate || held === true;
      privateLinkRef.current = privateLink;
      setDetectedPrivate(privateLink);
      // A private link never carries the normal browser's headers into a later request.
      linkHeadersRef.current = privateLink ? { privateTab: true } :
        (Object.keys(linkHeaders).length ? { headers: linkHeaders } : {});
      // A Drive, MediaFire or OneDrive share link is a file link: it goes to the probe, never to a video read.
      const cloudShare = isCloudShareLink(input);
      // A playlist link opens the picker instead of being read as one video.
      if (!cloudShare && isPlaylistUrl(input)) {
        router.replace({ pathname: '/choose-videos', params: { url: input, ...(privateLink ? { private: '1' } : {}) } });
        return;
      }
      // A song on a music site (YouTube Music, SoundCloud, Bandcamp, Audiomack, JioSaavn) is chosen on Download options, which opens on Audio like
      // the share card. This screen's quality list is for video: it would open on 1080p with no audio row. An album or
      // set went to Choose videos above. The read is cached by the engine, and `from=add-link` vouches for the link.
      // Only a page of one song goes: an artist page or a file on a music host keeps the paths below. Every choice the
      // person made here travels along (the account pick either way, Try again as a fresh read), as the photo hand-off
      // does. `allowLan` is left out: a music host is a known public site, so no private-address check applies.
      if (!cloudShare && isMusicLink(input) && isVideoLink(input)) {
        setPhase('input');
        if (privateLink && signIn === 'on') noteAccountPress(input);
        router.push({
          pathname: '/download-options',
          params: {
            url: input,
            from: 'add-link',
            ...(privateLink ? { account: 'off' } : signIn === 'on' || signIn === 'off' ? { account: signIn } : {}),
            ...(fresh ? { fresh: '1' } : {}),
            ...(privateLink ? { private: '1' } : {}),
            ...foundOnParam(handed.current, input),
          },
        });
        return;
      }
      // A video page (YouTube, X, Instagram...) or an account retry has no file to probe: read the page for its videos.
      if (!cloudShare && (isVideoLink(input) || signIn === 'on')) {
        await readSite(input, mine, false, fresh, signIn, privateLink);
        return;
      }
      // An .m3u8 or .mpd link is a stream: offer the same quality sheet the browser uses.
      // Extensionless endpoints may serve an ordinary file or DASH. Let probeUrl inspect their content first.
      const streamKind = streamKindOfLink(input);
      if (streamKind && /\.(?:m3u8|mpd)$/i.test(input.split(/[?#]/, 1)[0])) {
        const sp = await probeStream(input, { listStreamQualities: true, passiveProbe: true, ...(allowLan ? { allowLan: true } : {}), ...linkHeadersRef.current });
        if (mine !== token.current) return;
        if (!sp.ok && isEngineStopped(sp)) { setStoppedProbe(sp); setPhase('error'); return; }
        if (sp.ok || (sp.code ?? '').toUpperCase().startsWith('STREAM_')) {
          setStreamItem(selectStream({
            id: input, url: input, kind: 'video', mime: null, ext: streamKind === 'hls' ? 'm3u8' : 'mpd',
            name: '', size: null, width: null, height: null, source: 'page', stream: streamKind, pageUrl: '', pageTitle: '',
            private: privateLink,
          }, '', null));
          setPhase('input');
          return;
        }
      }
      const asking = probeUrl(input, { passiveProbe: true, ...(allowLan ? { allowLan: true } : {}), ...linkHeadersRef.current });
      // A page of a site the reader knows can answer the check with an error, with nothing, or with JSON or a script. It is
      // then read once. Only a video or sound found there replaces a file, and nothing the reader says is shown before the
      // check has answered: a file may still come. A page that Download options has read already isn't read again, until
      // you tap Try again.
      const readBefore = !fresh && handed.current.file && input === normalizeIncoming(handed.current.url);
      const mayBePage = !readBefore && mayBeReaderPage(input);
      let read: ReadEnd | null = null;
      let res: Awaited<typeof asking>;
      let aloneTimer: ReturnType<typeof setTimeout> | undefined;
      const early = mayBePage
        ? await Promise.race([asking, new Promise<null>((resolve) => { aloneTimer = setTimeout(() => resolve(null), CHECK_ALONE_MS); })])
        : await asking;
      clearTimeout(aloneTimer);
      if (mine !== token.current) return;
      if (early) {
        res = early;
      } else {
        const reading = readSite(input, mine, true, fresh, signIn, privateLink);
        const answer = await Promise.race([asking, reading.then(() => null)]);
        if (mine !== token.current) return;
        if (answer && ((!answer.ok && isEngineStopped(answer)) || afterCheck(answer, mayBePage) !== 'page')) {
          // A file, or an answer no read can help (a busy server, a sign-in): it is shown now and the read is let go.
          mine = ++token.current;
          cancelRead();
          setPageRead(false);
          setPeek(null);
          read = false;
        } else {
          read = await reading;
          if (read === true || mine !== token.current) return;
        }
        res = answer ?? await asking;
        if (mine !== token.current) return;
      }
      if (!res.ok && isEngineStopped(res)) { setStoppedProbe(res); setPhase('error'); return; }
      const then = afterCheck(res, mayBePage);
      if (res.ok) {
        if (!readBefore && then === 'page') read ??= await readSite(input, mine, true, fresh, signIn, privateLink);
        if (read === true || mine !== token.current) return;
        setPageRead(false);
        setPeek(null);
        setProbe(res);
        setBaseName(splitName(res.name).base);
        setPhase('ready');
        return;
      }
      setProbe(null);
      // IS_STREAM identifies a playlist, but does not tell live DASH from live HLS.
      if ((res.code ?? '').toUpperCase() === 'IS_STREAM') {
        setStreamItem(selectStream({
          id: input, url: input, kind: 'video', mime: null, ext: null,
          name: '', size: null, width: null, height: null, source: 'page', stream: null, pageUrl: '', pageTitle: '',
          private: privateLink,
        }, '', null));
        setPhase('input');
        return;
      }
      // Download options left it to this check whether the link is a file. It isn't, so how its read ended is what counts.
      const { ended, details } = handed.current;
      if (readBefore && ended && afterCheck(res, true) === 'page') {
        if (ended === 'PLAYLIST') router.replace({ pathname: '/choose-videos', params: { url: input, ...(privateLink ? { private: '1' } : {}) } });
        else if (ended === 'PHOTOS') router.replace({ pathname: '/download-options', params: { url: input, from: 'add-link', ...(privateLink ? { private: '1' } : {}), ...foundOnParam(handed.current, input) } });
        else showReadError(input, ended, details);
        return;
      }
      // A web page that isn't a known video site may still hold a video: try it before giving up. A 403 is the same
      // guess (many pages refuse a plain request) and so is a page, or a check in front of one; a paywall, a missing page or
      // a busy server (402, 404, 429) is left alone.
      // The engine reports a 403 as LINK_REFUSED (a 403 on a link with a login is AUTH_REQUIRED, which is not guessed).
      // A link that has expired is no page either, so nothing is looked for behind it. `afterCheck` holds these rules.
      const code = (res.code ?? '').toUpperCase();
      const view = probeErrorView(res.code, res.debugMessage, res.httpStatus, 'add', input);
      const pageGuess = !cloudShare && !view.expired && !readBefore && then === 'page';
      if (pageGuess) {
        read ??= await readSite(input, mine, true, fresh, signIn, privateLink);
        if (read === true || mine !== token.current) return;
        if (read) {
          read();
          return;
        }
      }
      setNotAFile((res.code ?? '').toUpperCase() === 'NOT_A_FILE');
      setErrorView(view);
      if (code === 'AUTH_REQUIRED' && res.httpStatus === 401) {
        setSignInLink({ view, link: { url: input, options: { ...(allowLan ? { allowLan: true } : {}), ...linkHeadersRef.current } } });
      }
      setPhase('error');
    },
    [probeUrl, probeStream, router, readSite, showReadError, cancelRead, resetState, privateOpen],
  );

  // Update now: the person asked, so this may use mobile data even with "Update on mobile data" off. Then the same
  // link is read again with the new copy.
  const updateReaderAndRetry = useCallback(async () => {
    const mine = ++token.current;
    setPhase('updating');
    const res = await readerWait(() => maglevEngine.videoSitesUpdate(), 240_000);
    if (mine !== token.current) return;
    if (res?.ok && res.status !== 'failed') {
      setPhase('reading');
      void submit(urlRef.current);
      return;
    }
    const startHelp = res?.ok ? readerStartHelp(res.failure) : null;
    setErrorView({ body: startHelp ?? videoSitesCopy.add.updateFailed, primary: 'retry' });
    setPhase('error');
  }, [submit]);

  // The `url` or `source` param (a share, a maglev:// link, or another screen) fills the field.
  // A public Files tap has a one-use ticket. Otherwise only a share (`from=share`, set by app/+native-intent.tsx and stripped from every outside link)
  // or the Add torrent hand-off (`from=add-torrent`) checks the link at once. Anything else waits for a tap, so a web page or app cannot make the
  // phone fetch a link by opening maglev://add-download.
  const lastIncoming = useRef<string | null>(null);
  useEffect(() => {
    const raw = params.url || params.source;
    const incoming = typeof raw === 'string' ? raw.trim() : '';
    if (!incoming) {
      lastIncoming.current = null;
      return;
    }
    if (incoming === lastIncoming.current) return;
    lastIncoming.current = incoming;
    // A new link while this screen is open (an error, the quality list or anything else showing) starts over. The
    // screen may have been about to close for the last one: it stays for this one.
    leftRef.current = false;
    resetState();
    const shared = isShareOpen({ url: params.url, from: params.from });
    const clean = normalizeIncoming(incoming);
    // Add torrent hands a plain web link over with `from=add-torrent` (also stripped from outside links):
    // the user already tapped Get info there, so run it once here instead of asking again.
    const handoff = params.from === 'add-torrent' && isDownloadLink(clean);
    if (takeVideoPick(params.from, params.url) && params.url === clean && !privateOpen && !params.source) {
      setText(clean);
      void submit(clean, false, false, 'off');
      return;
    }
    if (shared || handoff) {
      setText(clean);
      void submit(clean);
      return;
    }
    if (isTorrentSource(clean)) {
      router.replace({ pathname: '/add-torrent', params: { source: clean } });
      return;
    }
    setText(clean);
    // The share card records the link it opens this screen with. If Android confirms it, this was a real share
    // whose `from` marker did not survive, so read it now. An outside maglev:// link has no record and waits.
    if (typeof params.url === 'string') {
      void consumeTrustedShare(incoming).then((trusted) => {
        if (trusted && lastIncoming.current === incoming) void submit(clean);
      });
    }
  }, [params.url, params.source, params.from, privateOpen, submit, router, resetState]);

  // Free space refreshes when the preview opens.
  const displayedOptions = useMemo(
    () => (site ? (soundOverride ? applySoundQuality(site, soundOverride) : site.options) : []),
    [site, soundOverride],
  );
  const picked = displayedOptions.find((o) => o.id === optionId) ?? null;
  const activeSoundTier: SoundQuality = soundOverride ?? defaultSoundQuality(picked, site?.audioOptions ?? []);
  // A size from the server is exact; a site's format size is a guess (an absurd one is treated as unknown).
  const sortEnabled = settings.storage.sortByType.enabled;
  const sortFolders = settings.storage.sortByType.folders;
  const previewInputName =
    site && picked
      ? `${sanitizeFileName(baseName.trim()) || 'video'}.${picked.extractAudio ? (picked.ext === 'mp3' ? 'mp3' : 'm4a') : picked.ext}`
      : probe
        ? (baseName.trim() ? baseName.trim() + splitName(probe.name).ext : '') || probe.name
        : null;

  useEffect(() => {
    if ((phase !== 'ready' && phase !== 'adding') || !sortEnabled || !previewInputName) {
      setPreviewFolder(null);
      return;
    }
    let alive = true;
    maglevEngine
      .sortPreview({ name: previewInputName })
      .then((r) => {
        if (alive) setPreviewFolder(r.known ? r.folder : null);
      })
      .catch(() => {
        if (alive) setPreviewFolder(null);
      });
    return () => {
      alive = false;
    };
  }, [phase, sortEnabled, sortFolders, previewInputName]);

  // Where this download goes. The card shows it and the add sends exactly that (`save.target`).
  const save = useSaveTo({ detectedFolder: previewFolder });
  const space = useDownloadAdmission(probe?.size ?? picked?.estBytes ?? null, phase === 'ready', { estimate: probe?.size == null, folder: save.target.folder });
  const nameProblem = baseNameProblem(baseName);
  const nameInvalid = nameProblem !== null;
  const nameError = nameProblem === 'empty' ? addCopy.nameRequired : nameProblem === 'slash' ? addCopy.nameNoSlash : null;
  const blockedProbe = phase === 'error' && errorView?.primary === 'blocked';
  const duplicate = useDownloadConflict(
    blockedProbe || (phase === 'ready' && probe && !site && !nameInvalid) ? urlRef.current : '',
    blockedProbe ? nameFromUrl(urlRef.current) : fullName, saveOptions(save.target), probe?.contentType,
  );
  const { doesntFit } = space;
  // Why Start is grey, said beside it: the full banner is further down the page.
  const noRoom = doesntFit ? (space.tooBigForCard ? CARD_TOO_BIG_TITLE : banners.addDownload.notEnoughSpace.title) : null;
  // A pick is for one link: the next one typed here starts from the settings again.
  const resetSave = save.select;
  useEffect(() => {
    if (phase === 'input') resetSave(null);
  }, [phase, resetSave]);

  const onChangeText = (next: string) => {
    token.current++;
    setText(next);
    setMessage(null);
    setProbe(null);
    setSite(null);
    setSoundOverride(null);
    setPhase('input');
  };

  const backToInput = () => {
    setSelectAllOnFocus(true);
    setPhase('input');
  };

  const handlePaste = async () => {
    haptic('tap');
    let clip = '';
    try {
      clip = (await Clipboard.getStringAsync()).trim();
    } catch {
      clip = '';
    }
    if (!clip) {
      setMessage(notices.inline.clipboardEmpty);
      setPhase('input');
      return;
    }
    const link = normalizeIncoming(clip);
    setText(link);
    void submit(link);
  };

  const spotlight = spotlightPage(urlRef.current, site);
  // The same link was downloaded before: say so, and still allow another copy. The name of that copy, as text.
  const askedUrl = urlRef.current;
  const soundOnly = !!picked?.audioOnly;
  const already = useEngineFact(
    useCallback(
      ({ downloads }: EngineTelemetryValue) => {
        const copy = !site
          ? null
          : spotlight
            ? (privatePage ? null : findFinishedSpotlight(askedUrl, spotlight, downloads, soundOnly))
            : findFinishedDownload(askedUrl, downloads);
        return copy ? JSON.stringify(copy.name) : '';
      },
      [askedUrl, site, spotlight, privatePage, soundOnly],
    ),
  );

  // `queued` adds the link paused ("Add to queue"): nothing downloads until it is started from Transfers.
  // `savedEntry` is a saved password for a link whose site wants a sign-in. Only a download can take one, so the link is
  // added first, and its own page shows what came of it.
  const start = async (fromError = false, queued = false, decision: DownloadOptions = {}, savedEntry: string | null = null) => {
    if (startingRef.current) return;
    const mine = token.current;
    // Another link can take this screen while the add runs, or the person leaves. What is on it then isn't this add's to change.
    const own = () => mine === token.current && !leftRef.current;
    let added = false;
    startingRef.current = true;
    try {
      setQueuedAdd(queued);
      if (!savedEntry) setPhase('adding');
      setAddError(null);
      setAddStopped(false);
      const renamed = !fromError && probe && !nameInvalid ? fullName : null;
      const res = await startDownload(urlRef.current, {
        ...statsOption({ via: shareHere() ? 'share' : 'link', ...(privateOpen || linkHeadersRef.current.privateTab ? { noSite: true } : {}) }),
        ...(allowLanRef.current ? { allowLan: true } : {}),
        ...(privateOpen ? { privateTab: true } : {}),
        ...linkHeadersRef.current,
        duplicateAction: 'check', duplicatePlan: duplicate.plan, duplicateMime: probe?.contentType,
        // A queued link isn't asked again until it starts, so its page shows the size from this check until then. After a
        // failed check the probe can be an earlier link's.
        ...(!fromError && probe?.size ? { seenSize: probe.size } : {}),
        name: renamed ?? nameFromUrl(urlRef.current),
        ...decision,
        ...saveOptions(save.target),
        segments: parts,
        ...(queued ? { paused: true, queued: true } : {}),
      });
      if (res.ok) noteAdded(res.id);
      if (res.ok) {
        added = true;
        save.remember();
        if (savedEntry) {
          const line = signInLine(await passwordsApi.passwordSignInDownload(res.id, savedEntry));
          if (line) showNotice({ message: line }, 6000);
          if (!own()) return;
          leave(() => router.replace({ pathname: '/download/[id]', params: { id: res.id } }));
          return;
        }
        // A queued link asks for subtitles when it is started, not now.
        if (probe && subs.show && !queued) {
          const ask = buildAsk({ infoHash: '', key: `d:${res.id}`, name: renamed ?? probe.name, sizeBytes: probe.size ?? undefined });
          if (subs.on) askSubtitles([ask], { auto: true });
          // Settings auto is on and this screen's switch is off: "not this one".
          else if (subs.settingsOn) markNotThisOne([ask]);
        }
        if (queued) showNotice(queuedNotice());
        if (!own()) return;
        haptic('commit');
        if (!queued) await settleMorph();
        if (own()) leave(() => router.dismissTo('/'));
        return;
      }
      const say = () => showNotice(startFailedNotice(res));
      if (!own() || !inFront(say)) say();
      if (!own()) return;
      if (res.code === 'DUPLICATE') {
        duplicate.recheck();
        setPhase(fromError ? 'error' : 'ready');
        setAddError(addCopy.transfersChanged);
        return;
      }
      haptic('fail');
      save.noteAddFailure(res.code);
      const stopped = isEngineStopped(res);
      const reason = stopped ? engineStoppedBody(res) : startFailureText(res);
      if (fromError) {
        setErrorView({ body: reason, primary: 'retry' });
        setPhase('error');
        return;
      }
      setAddStopped(stopped);
      setAddError(reason || notices.inline.startDownloadFailed);
      setPhase('ready');
    } finally {
      // Once it is added the button stays off until the screen is gone.
      if (!added && mine === token.current) startingRef.current = false;
    }
  };

  // A video page: add the picked quality. Two files (video and audio) are fetched and joined by the engine.
  const startSite = async (queued = false) => {
    if (!site || !picked || startingRef.current) return;
    const mine = token.current;
    let added = false;
    startingRef.current = true;
    try {
      setQueuedAdd(queued);
      setPhase('adding');
      setAddError(null);
      setAddStopped(false);
      const joined = partsOption(picked);
      // An Audio only row that ends as an M4A Maglev writes (a video's sound, a playlist, a plain M4A) carries the title,
      // artist, album and thumbnail as tags. The native worker handles slow thumbnails.
      const tagM4a = picked.audioOnly && !joined && !!(picked.extractAudio || picked.stream || picked.ext.toLowerCase() === 'm4a');
      const artist = site.artist ?? site.uploader;
      const tags: DownloadOptions = tagM4a
        ? {
            audioFormat: 'm4a',
            audioTitle: site.title,
            ...(artist ? { audioArtist: artist } : {}),
            ...(site.album ? { audioAlbum: site.album } : {}),
            ...(site.trackNumber ? { audioTrack: site.trackNumber } : {}),
            ...(!privatePage && site.thumbnail ? { audioCoverUrl: site.thumbnail } : {}),
          }
        : {};
      const base = {
        ...audioLanguageOption(picked),
        headers: engineHeaders(picked.video),
        pageUrl: spotlight ?? urlRef.current,
        ...(spotlight && picked.audioOnly ? { sound: true } : {}),
        fromRead: true,
        ...(privatePage ? { privateTab: true } : {}),
        ...statsOption({
          via: 'video',
          format: picked.audioOnly ? audioFormatOf(null, !picked.extractAudio, picked.ext) : videoFormat(picked.height),
          durationSec: site.durationSec ?? undefined,
          ...(privatePage ? { noSite: true, ...(privateAccountRef.current ? { account: true } : {}) } : {}),
        }),
        name: `${sanitizeFileName(baseName.trim()) || 'Video'}.${picked.ext}`,
        ...saveOptions(save.target),
        ...(queued ? { paused: true, queued: true } : {}),
      };
      // A site that only streams: the row is a playlist, saved by the same stream path the browser's stream sheet uses.
      const res = picked.stream
        ? await startVideoSiteStream({ probeStream: (url, options) => probeStream(url, { ...options, ...(privatePage ? { privateTab: true } : {}) }), startDownload }, picked, { ...base, ...tags })
        : await startDownload(picked.video.url, {
            ...base,
            ...(joined ? { parts: joined } : picked.extractAudio ? { extractAudio: true, segments: parts } : { segments: parts }),
            ...tags,
          });
      if (res.ok) {
        noteAdded(res.id);
        added = true;
        haptic('commit');
        save.remember();
        if (queued) showNotice(queuedNotice());
        else await settleMorph();
        // Another link on this screen has a failure or a close of its own to keep.
        if (leftRef.current || mine !== token.current) return;
        leave(() => router.dismissTo('/'));
        return;
      }
      const own = mine === token.current && !leftRef.current;
      const say = () => showNotice(startFailedNotice(res));
      if (res.code === 'DUPLICATE' || !own || !inFront(say)) say();
      // Another link has taken this screen: what is on it now is not this video's to change.
      if (!own) return;
      if (res.code === 'DUPLICATE') {
        added = true;
        leave(() => router.dismissTo('/'));
        return;
      }
      haptic('fail');
      save.noteAddFailure(res.code);
      const stopped = isEngineStopped(res);
      setAddStopped(stopped);
      setAddError(stopped ? engineStoppedBody(res) : startFailureText(res));
      setPhase('ready');
    } finally {
      // Once it is added the button stays off until the screen is gone.
      if (!added && mine === token.current) startingRef.current = false;
    }
  };

  // The debug actions (pull request builds only) drive this screen through its own setters and its own Start.
  useDebugControls('add-download', {
    phase,
    failure: addError ?? (phase === 'error' ? errorView?.body ?? message : null),
    isSite: !!site,
    options: displayedOptions.map((o) => ({ id: o.id, height: o.height, audioOnly: o.audioOnly })),
    submit: (link: string) => {
      const clean = normalizeIncoming(link);
      setText(clean);
      void submit(clean);
    },
    setParts: (n: DownloadParts) => setPartsOverride(n),
    // Same as a tap on the row: the name follows the row, so an audio pick never keeps the video's height.
    pickOption: (id: string) => {
      setOptionId(id);
      const row = displayedOptions.find((o) => o.id === id);
      if (row && site) setBaseName(suggestedBaseName(site, row));
    },
    setFolder: (path: string) => save.select({ kind: 'folder', path }),
    start: () => void (site ? startSite() : start()),
  });

  // ---------- Reading a video page ----------
  if (phase === 'updating' || phase === 'reading') {
    return (
      <Screen title={addCopy.addLink} onBack={close}>
        <View style={styles.centered}>
          {peek ? (
            <View style={styles.peek}>
              {peek.thumbnail && !privatePage && failedThumb !== peek.thumbnail ? (
                <Image source={{ uri: peek.thumbnail }} style={styles.peekThumb} resizeMode="cover" onError={() => setFailedThumb(peek.thumbnail)} accessibilityIgnoresInvertColors />
              ) : null}
              <Text style={styles.peekTitle} numberOfLines={2}>{peek.title}</Text>
              {peek.channel ? <Text style={styles.peekChannel} numberOfLines={1}>{peek.channel}</Text> : null}
            </View>
          ) : null}
          <Text style={peek ? styles.caption : styles.heading} accessibilityLiveRegion="polite">{phase === 'updating' ? videoSitesCopy.add.updating : readingLine(urlRef.current, pageRead)}</Text>
          <View style={styles.loadingBar}>
            <ProgressBar indeterminate decorative />
          </View>
          <Button label={addCopy.cancel} variant="ghost" onPress={() => { token.current++; cancelRead(); setPhase('input'); }} />
        </View>
      </Screen>
    );
  }

  // ---------- Probing ----------
  if (phase === 'probing') {
    return (
      <Screen title={addCopy.addLink} onBack={close}>
        <View style={styles.centered}>
          <Text style={styles.heading} accessibilityLiveRegion="polite">{addCopy.checkingLink}</Text>
          <View style={styles.loadingBar}>
            <ProgressBar indeterminate decorative />
          </View>
          <Button label={addCopy.cancel} variant="ghost" onPress={() => { token.current++; setPhase('input'); }} />
        </View>
      </Screen>
    );
  }

  // ---------- Error ----------
  if (phase === 'error' && stoppedProbe) {
    return (
      <Screen title={addCopy.addLink} onBack={close} scroll contentStyle={styles.content}>
        <StoppedProbe error={stoppedProbe} retry={() => void submit(urlRef.current, allowLanRef.current, true)} />
        <Button label={addCopy.back} variant="ghost" onPress={backToInput} />
      </Screen>
    );
  }
  if (phase === 'error' && errorView?.primary === 'blocked') {
    return (
      <Screen title={addCopy.addLink} onBack={close} scroll contentStyle={styles.content}>
        {duplicate.recovery ? (
          <LookupRecovery recovery={duplicate.recovery} checking={duplicate.checking} slow={duplicate.slow} onCancel={close} />
        ) : duplicate.hit ? (
          <DuplicateChoices key={duplicate.hit.ticket} hit={{ ...duplicate.hit, resumable: false, replaceable: false }}
            request={duplicate.request} plan={duplicate.plan} blocked={save.blocked} checking={duplicate.checking} slow={duplicate.slow} onRecheck={duplicate.recheck} unverified
            headers={async () => ({})} onStart={decision => void start(true, false, decision)} onCancel={close}
            onView={id => router.replace({ pathname: '/download/[id]', params: { id } })} />
        ) : duplicate.checking ? (
          <Text style={styles.meta} accessibilityLiveRegion="polite">{addCopy.checkingTransfers}</Text>
        ) : (
        <EmptyBlock
          icon="warning"
          error
          // BLOCKED comes from Wi-Fi only or from the VPN rule; only the first is "waiting for Wi-Fi".
          title={settings.network.wifiOnly ? empty.addDownload.waitingForNetwork.title : addCopy.blockedByNetwork}
          body={errorView.body}
          primary={{ label: addCopy.openSettings, onPress: () => router.push('/settings/network') }}
          secondary={{ label: addCopy.addAnyway, onPress: () => void start(true) }}
        />
        )}
        {(duplicate.checking || duplicate.recovery || duplicate.hit) ? (
          <Button label={addCopy.openSettings} variant="secondary" onPress={() => router.push('/settings/network')} />
        ) : null}
      </Screen>
    );
  }
  if (phase === 'error' && errorView?.primary === 'allowDevice') {
    return (
      <Screen title={addCopy.addLink} onBack={close}>
        <EmptyBlock
          icon="warning"
          error
          title={inLanguageOf(ALLOW_DEVICE_QUESTION, empty.addDownload.deviceOnNetwork).title}
          body={errorView.body}
          primary={{ label: addCopy.allowDevice, onPress: () => void submit(urlRef.current, true) }}
          secondary={{ label: inLanguageOf(ALLOW_DEVICE_QUESTION, addCopy).back, onPress: backToInput }}
        />
      </Screen>
    );
  }
  // A private link's page opens only in a private tab: the browser's tabs are private while private browsing is on.
  const opensPage = !privatePage || videoPrefs.privateBrowsing;
  if (phase === 'error' && siteCode && isSignInCode(siteCode)) {
    return (
      <Screen title={addCopy.addLink} onBack={close} scroll>
        <SignInErrorBlock
          code={siteCode}
          details={siteDetails}
          pageUrl={urlRef.current}
          privateLink={privatePage}
          onTryWithAccount={() => void submit(urlRef.current, false, true, 'on')}
          onRetry={() => void submit(urlRef.current, false, true, 'auto')}
          onClose={backToInput}
          below={<Button label={addCopy.pasteAnother} variant="ghost" fullWidth onPress={() => { setText(''); void handlePaste(); }} />}
        />
      </Screen>
    );
  }
  if (phase === 'error' && readerOld) {
    return (
      <Screen title={addCopy.addLink} onBack={close} scroll>
        <EmptyBlock
          icon="warning"
          error
          pairedActions
          title={empty.addDownload.badLink.title}
          body={errorView?.body}
          primary={{ label: videoSitesCopy.add.updateNow, onPress: () => void updateReaderAndRetry() }}
          secondary={{ label: addCopy.back, onPress: backToInput }}
        />
      </Screen>
    );
  }
  if (phase === 'error' && noVideo) {
    return (
      <Screen title={addCopy.addLink} onBack={close} scroll>
        <EmptyBlock
          icon="warning"
          error
          pairedActions
          title={errorView?.title ?? empty.addDownload.badLink.title}
          body={errorView?.body}
          primary={{ label: addCopy.back, onPress: backToInput }}
          secondary={
            opensPage && videoSiteErrorAction(siteCode ?? undefined).secondary === 'browser'
              ? { label: signInCopy.openInBrowser, accessibilityLabel: BROWSER_ACTION_ACCESSIBILITY_LABEL, onPress: () => openBrowser(router, { url: urlRef.current }, 'replace') }
              : undefined
          }
        />
      </Screen>
    );
  }
  if (phase === 'error' && siteCode && offersOtherApps(siteCode) && !privatePage) {
    return (
      <Screen title={addCopy.addLink} onBack={close}>
        <VideoReadFailed
          title={errorView?.title ?? empty.addDownload.badLink.title}
          body={errorView?.body}
          url={urlRef.current}
          onTryAgain={() => void submit(urlRef.current, false, true)}
          onBrowser={() => openBrowser(router, { url: urlRef.current }, 'replace')}
        />
      </Screen>
    );
  }
  if (phase === 'error') {
    return (
      <Screen title={addCopy.addLink} onBack={close} scroll contentStyle={styles.content}>
        {!siteCode && !notAFile && isDownloadLink(urlRef.current) ? (
          <ExistingAfterError url={urlRef.current} name={nameFromUrl(urlRef.current)} target={saveOptions(save.target)}
            onView={id => router.replace({ pathname: '/download/[id]', params: { id } })} />
        ) : null}
        <EmptyBlock
          icon="warning"
          error
          title={errorView?.title ?? empty.addDownload.badLink.title}
          pairedActions={!!siteCode}
          body={signsInHere ? undefined : errorView?.body}
          primary={
            notAFile && opensPage
              ? { label: addCopy.openBrowser, onPress: () => openBrowser(router, { url: urlRef.current }, 'replace') }
              : errorView?.primary === 'pasteAnother'
                ? { label: addCopy.pasteAnother, onPress: () => { setText(''); void handlePaste(); } }
                // Only you can do the site's check, on its page; the file is then tapped there.
                : errorView?.primary === 'openPage' && opensPage
                  ? { label: sessionCopy.openPage, onPress: () => openBrowser(router, { url: urlRef.current }, 'replace') }
                : { label: addCopy.tryAgain, onPress: () => void submit(urlRef.current, allowLanRef.current, true) }
          }
          secondary={
            notAFile
              ? { label: addCopy.pasteAnother, onPress: () => { setText(''); void handlePaste(); } }
              // A private link isn't offered to other apps, so the browser stands here instead of on VideoReadFailed.
              : siteCode && offersOtherApps(siteCode) && opensPage
                ? { label: signInCopy.openInBrowser, accessibilityLabel: BROWSER_ACTION_ACCESSIBILITY_LABEL, onPress: () => openBrowser(router, { url: urlRef.current }, 'replace') }
                : { label: addCopy.back, onPress: backToInput }
          }
        >
          {signInLink && signInLink.view === errorView ? (
            <SavedSignIn from={signInLink.link} onNames={setNameOffered} onPick={async (entryId) => { await start(true, false, {}, entryId); return null; }} />
          ) : null}
        </EmptyBlock>
      </Screen>
    );
  }

  // ---------- Ready: a video page ----------
  if ((phase === 'ready' || phase === 'adding') && site && picked) {
    const adding = phase === 'adding';
    // A video shared from a playlist (`watch?v=…&list=…`): offer the whole list, from Choose videos.
    const fullPlaylistUrl = extractYouTubePlaylistUrl(urlRef.current);
    const mobileNote = mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, picked.estBytes, picked.sizeExact);
    const siteExt = picked.ext ? `.${picked.ext}` : '';
    const footer = (
      <>
        <FooterExtras>
          <Text style={styles.picked} accessibilityLiveRegion="polite">{noRoom ? `${picked.label} · ${noRoom}` : picked.label}</Text>
          <Button label={queueCopy.addToQueue} variant="secondary" size="lg" fullWidth loading={adding && queuedAdd} disabled={(adding && !queuedAdd) || nameInvalid || save.blocked} onPress={() => void startSite(true)} />
        </FooterExtras>
        <ButtonPair>
          <MorphButton label={addCopy.start} morphed={adding && !queuedAdd} disabled={doesntFit || nameInvalid || save.blocked || (adding && queuedAdd)} onPress={() => void startSite()} />
          <Button label={addCopy.cancel} variant="secondary" size="lg" fullWidth disabled={adding} onPress={close} />
        </ButtonPair>
      </>
    );
    return (
      <Screen title={addCopy.addLink} onBack={close} scroll scrollRef={scrollRef} contentStyle={styles.content} footer={footer}>
        {already ? <Banner tone="info" title={notices.addDownload.alreadyDownloaded} body={JSON.parse(already)} /> : null}
        <View style={styles.nameField}>
          <TextField
            value={baseName}
            onChangeText={setBaseName}
            editable={!adding}
            mono
            multiline
            minLines={1}
            size="lg"
            trailing={!stackExt && siteExt ? <Text style={styles.ext}>{siteExt}</Text> : null}
            error={nameError ?? undefined}
            accessibilityLabel={addCopy.fileName}
          />
          {stackExt && siteExt ? <Text style={styles.extBelow}>{addCopy.extension({ ext: siteExt })}</Text> : null}
        </View>
        {fullPlaylistUrl ? (
          <View style={styles.actions}>
            <Button
              label={addCopy.openPlaylist}
              variant="secondary"
              disabled={adding}
              onPress={() => router.replace({ pathname: '/choose-videos', params: { url: fullPlaylistUrl, ...(privatePage ? { private: '1' } : {}) } })}
            />
          </View>
        ) : null}
        {nextTime.site ? <NextTimeQuestion site={nextTime.site} onAnswer={nextTime.answer} /> : null}
        <View style={styles.labelRow}>
          <Text style={styles.meta}>{addCopy.quality}</Text>
        </View>
        <View style={styles.cards} accessibilityRole="radiogroup" accessibilityLabel={addCopy.quality}>
          {displayedOptions.map((o) => (
            <RadioCard
              key={o.id}
              title={o.label}
              description={o.wontPlay ? OPTIONS_COPY.wontPlay : ''}
              icon={o.audioOnly ? 'file-audio' : 'file-video'}
              selected={o.id === optionId}
              onPress={() => {
                haptic('select');
                setOptionId(o.id);
                setBaseName(suggestedBaseName(site, o));
              }}
            />
          ))}
        </View>
        {site.audioOptions.length > 1 && !!picked && (picked.audio !== null || picked.audioOnly) ? (
          <ChipGroup
            label={addCopy.sound}
            options={site.audioOptions.map((a) => ({ value: a.tier, label: a.label }))}
            value={activeSoundTier}
            onChange={(tier) => {
              haptic('select');
              setSoundOverride(tier);
            }}
          />
        ) : null}
        <View style={styles.captionRow}>
          <Text style={styles.caption}>{addCopy.failureLead}</Text>
          <PressableScale
            onPress={openBugReport}
            hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
            accessibilityRole="link"
            accessibilityLabel={addCopy.reportBug}
          >
            <Text style={styles.captionLink}>{addCopy.failureTail}</Text>
          </PressableScale>
        </View>
        <SaveToCard save={save} disabled={adding} />
        {mobileNote ? <Banner tone="info" title={MOBILE_DATA_TITLE} body={mobileNote} /> : null}
        <NoSpaceBanner admission={space} />
        {addError ? (
          addStopped ? (
            <Banner
              tone="danger"
              title={empty.engineStopped.title}
              body={addError}
              actionLabel={START_ENGINE_LABEL}
              onAction={() => void restartEngine().then((ok) => { if (ok) void startSite(queuedAdd); })}
              actionBeside
            />
          ) : (
            <Banner tone="danger" title={addFlowCopy.downloadFailed} body={addError} />
          )
        ) : null}
      </Screen>
    );
  }

  // ---------- Ready ----------
  if ((phase === 'ready' || phase === 'adding') && probe) {
    const adding = phase === 'adding';
    const size = probe.size;
    const mobileNote = mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, size);
    const probeExt = splitName(probe.name).ext;
    // A stopped downloader or a file that is already there has its own answers in the page, in place of Start.
    const asking = addStopped || !!duplicate.recovery || !!duplicate.hit;
    const footer = asking ? null : (
      <>
        <FooterExtras>
          {noRoom ? <Text style={styles.picked}>{noRoom}</Text> : null}
          <Button label={queueCopy.addToQueue} variant="secondary" size="lg" fullWidth loading={adding && queuedAdd} disabled={(adding && !queuedAdd) || nameInvalid || save.blocked || duplicate.slow} held={duplicate.checking} onPress={() => void start(false, true)} />
        </FooterExtras>
        <ButtonPair>
          <MorphButton label={addCopy.start} morphed={adding && !queuedAdd} disabled={doesntFit || nameInvalid || save.blocked || (adding && queuedAdd) || duplicate.slow} held={duplicate.checking} onPress={() => void start()} />
          <Button label={addCopy.cancel} variant="secondary" size="lg" fullWidth disabled={adding} onPress={close} />
        </ButtonPair>
      </>
    );
    return (
      <Screen title={addCopy.addLink} onBack={close} scroll scrollRef={scrollRef} contentStyle={styles.content} footer={footer}>
        <View style={styles.nameField}>
          <TextField
            value={baseName}
            onChangeText={setBaseName}
            editable={!adding}
            mono
            multiline
            minLines={1}
            size="lg"
            trailing={!stackExt && probeExt ? <Text style={styles.ext}>{probeExt}</Text> : null}
            error={nameError ?? undefined}
            accessibilityLabel={addCopy.fileName}
          />
          {stackExt && probeExt ? <Text style={styles.extBelow}>{addCopy.extension({ ext: probeExt })}</Text> : null}
        </View>
        <Text style={styles.meta} accessibilityLiveRegion={duplicate.slow ? 'polite' : 'none'}>{duplicate.slow ? addCopy.checkingTransfers : size != null ? formatBytes(size) : addCopy.sizeUnknown}</Text>
        <Text style={styles.meta} numberOfLines={2}>{probe.urlDisplay}</Text>
        <Text style={styles.meta}>
          {probe.resumable ? addCopy.pauseResume : addCopy.noResume}
        </Text>
        <SaveToCard save={save} disabled={adding} />
        {subs.show ? <SubtitlesAutoRow on={subs.on} onChange={subs.setOn} disabled={adding} /> : null}
        {subs.node}
        {!adding && !asking && !duplicate.checking && !privatePage && !linkHeadersRef.current.privateTab &&
          space.free !== null && !doesntFit && !nameInvalid && !save.blocked && !addError && partsOverride === null &&
          partsDecidedByFile(probe) === null ? <AutoPartsDialog parts={linkPrefs.downloadParts} /> : null}
        <PartsRow defaultParts={linkPrefs.downloadParts} picked={partsOverride} onPick={setPartsOverride} decided={partsDecidedByFile(probe)} disabled={adding} />
        {mobileNote ?<Banner tone="info" title={MOBILE_DATA_TITLE} body={mobileNote} /> : null}
        <NoSpaceBanner admission={space} />
        {addError && !addStopped ? <Banner tone="danger" title={addFlowCopy.downloadFailed} body={addError} /> : null}
        {addStopped ? (
          <StoppedProbe error={{ engineStopped: true }} reason={addError ?? undefined} retry={() => {
            // Transfers may have changed while the downloader was off, so the file is checked again and Start is the user's.
            setAddStopped(false);
            setAddError(null);
            duplicate.recheck();
          }} onCancel={close} />
        ) : duplicate.recovery ? (
          <LookupRecovery recovery={duplicate.recovery} checking={duplicate.checking} slow={duplicate.slow} onCancel={close} />
        ) : duplicate.hit ? (
          <DuplicateChoices key={duplicate.hit.ticket} hit={duplicate.hit} request={duplicate.request} plan={duplicate.plan}
            blocked={doesntFit || save.blocked || nameInvalid} checking={duplicate.checking} slow={duplicate.slow} onRecheck={duplicate.recheck}
            headers={async () => ({ ...linkHeadersRef.current, allowLan: allowLanRef.current })}
            onStart={decision => void start(false, false, decision)} onCancel={close}
            onView={id => router.replace({ pathname: '/download/[id]', params: { id } })} />
        ) : null}
      </Screen>
    );
  }

  // ---------- Input ----------
  const canSubmit = text.trim().length > 0;
  const recognised = recognisedLink(text);
  return (
    <Screen title={addCopy.addLink} onBack={close} scroll contentStyle={styles.content}>
      <TextField
        label={addCopy.link}
        value={text}
        onChangeText={onChangeText}
        placeholder={addCopy.pasteLink}
        mono
        multiline
        minLines={3}
        autoFocus={selectAllOnFocus}
        selectTextOnFocus={selectAllOnFocus}
        onFocus={() => setSelectAllOnFocus(false)}
        returnKeyType="go"
        onSubmitEditing={() => canSubmit && void submit(text)}
        error={message ?? undefined}
        help={recognised ? recognisedCopy.line(recognised) : undefined}
        accessibilityLabel={addCopy.link}
      />
      <View style={styles.actions}>
        <Button label={addCopy.paste} icon="clipboard" variant="secondary" onPress={() => void handlePaste()} />
      </View>
      <View style={styles.gap}>
        <Button label={addCopy.getInfo} size="lg" fullWidth disabled={!canSubmit} onPress={() => void submit(text)} />
      </View>
      <StreamSheet item={streamItem} allowLivePlayback={!privatePage && !videoPrefs.privateBrowsing} allowLan={streamAllowLan} onAdded={noteAdded} onClose={() => setStreamItem(null)} onStarted={() => { setStreamItem(null); close(); }} onCopyLink={(u) => Clipboard.setStringAsync(u).then(() => true, () => false)} />
    </Screen>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    content: { padding: spacing.lg, gap: spacing.md },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    gap: { marginTop: spacing.sm },
    cards: { gap: spacing.sm },
    labelRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    nameField: { gap: spacing.xs },
    captionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.xs },
    caption: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    captionLink: { ...type.bodyStrong, fontSize: type.size.sm, color: c.accentText },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xxxl },
    heading: { ...type.bodyStrong, fontSize: type.size.xl, color: c.text, textAlign: 'center' },
    loadingBar: { width: '70%' },
    peek: { alignSelf: 'stretch', alignItems: 'center', gap: spacing.sm },
    peekThumb: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    peekTitle: { ...type.bodyStrong, fontSize: type.size.lg, color: c.text, textAlign: 'center' },
    peekChannel: { ...type.body, fontSize: type.size.sm, color: c.textMuted, textAlign: 'center' },
    ext: { ...type.mono, fontSize: type.size.lg, lineHeight: Math.round(type.size.lg * 1.4), color: c.textMuted },
    extBelow: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    picked: { ...type.mono, fontSize: type.size.sm, color: c.textMuted, textAlign: 'center' },
  });
