import React, { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AppState, FlatList, Image, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useFocusEffect, useIsFocused, useRouter } from 'expo-router';
import { useLinkParams } from '../utils/useLinkParams';
import { useLeaveScreen } from '../utils/useLeaveScreen';
import { consumeTrustedShare, maglevEngine, sanitizeFileName, type SignInMode, type SignInUse } from 'maglev-engine';
import { useTheme } from '../context/ThemeContext';
import { findFinishedSpotlight, spotlightPage } from '../utils/alreadyDownloaded';
import { useEngineActions, useEngineFact, useEngineState, type EngineTelemetryValue } from '../context/EngineContext';
import { useSettings } from '../context/SettingsContext';
import { ThemeColors, alpha, radius, spacing, type } from '../constants/theme';
import { haptic } from '../constants/haptics';
import { perTheme } from '../constants/perTheme';
import { audioCopy, downloadOptionsNotice, empty, mobileDataLine, notices, photoCopy, queueCopy, videoReadErrorTitle } from '../constants/copy';
import { hostOf } from '../utils/browserUrl';
import { ArrivalSlide, useArrivalClock } from '../components/ui/ArrivalSlide';
import { Banner, Button, ButtonPair, EmptyBlock, ListRow, MorphButton, PressableScale, ProgressBar, RadioCard, Screen, SegmentedControl, SelectionRow, Sheet, TextField, Toggle, useMorphSettle, useNarrowText } from '../components/ui';
import { PixelIcon } from '../components/PixelIcon';
import { MIN_PINNED_HEIGHT } from '../components/ui/Screen';
import { useKeyboardInset } from '../components/assistant/useKeyboardInset';
import { noteStarted, visitOf } from '../components/browser/foundButtonMarks';
import { ChipGroup } from '../components/settings/SettingsParts';
import { saveOptions } from '../utils/saveChoice';
import { useDownloadAdmission } from '../utils/useDownloadAdmission';
import { SaveToCard } from '../components/add/SaveToCard';
import { useSaveTo } from '../components/add/useSaveTo';
import { NoSpaceBanner } from '../components/add/NoSpaceBanner';
import { START_ENGINE_LABEL, engineStoppedBody, isEngineStopped } from '../utils/addErrorNotice';
import { effectiveLanguages } from '../utils/subtitles/prefs';
import { isPlaylistUrl } from '../utils/videoPlaylist';
import { openBrowser } from '../utils/browser/openBrowser';
import { useBrowserPrefs } from '../utils/prefs/browser';
import { audioFormatOf, statsOption, videoFormat } from '../utils/stats/tag';
import { photoFormatOf } from '../utils/stats/media';
import { NextTimeQuestion, SignInErrorBlock, useNextTimeQuestion } from '../components/videoSites/SignInBlock';
import { VideoReadFailed } from '../components/videoSites/VideoReadFailed';
import { BROWSER_ACTION_ACCESSIBILITY_LABEL, isSignInCode, openSignInTab, privateReadMode, startFailureText, takeAccountPress, takeSignedInBack } from '../utils/signIn';
import { signInCopy } from '../constants/copy';
import { readerStartHelp, videoSitesCopy } from '../constants/selfUpdateCopy';
import { startFailedNotice } from '../utils/startFailedNotice';
import { queuedNotice } from '../utils/queueNotice';
import {
  OPTIONS_COPY as C, activeModeOf, allQueueQuality, answerIsFresh, clockText, containerName, fullPhotoLinks, modeChoices, modeOptions, msLeftOfReadLimit, msUntilStale, mp3RowLabel, optionKey, bulkOff, postEntries, postId, postItemTiles, postChangedSince, postPickKey, postVideoOrigin, reconcilePostOff, splitSubtitles,
  subtitleSummary, tilePicture, youllGet, type DownloadMode, type PostItemTile,
} from '../utils/downloadOptions';
import {
  MP3_BITRATES, OPUS_NOTE, audioLadder, audioOptionFor, audioSaveOf, effectiveFormat, fallbackNote, formatsOffered, mp3AboveSource, mp3Kbps,
  pickRung, resolvedFormat, rungEstimate, rungLabel, sourceFor, type AudioFormatPref, type AudioRung, type AudioSave, type Mp3BitratePref,
} from '../utils/audioLadder';
import {
  READ_WITH_ACCOUNT, applySoundQuality, baseNameProblem, buildVideoSiteInfo, defaultSoundQuality, defaultVideoOption, defaultSubtitlePicks, engineHeaders, errorEndsHere,
  languageName, optionSoundIdentity, audioLanguageOption, partsOption, phoneTrackKey, soundAfterLanguageChange, soundChoice, soundLanguageLabel, soundLanguageName, soundLanguageTag, suggestedBaseName,
  linkKind, offersOtherApps, videoSiteErrorAction, videoSiteErrorMessage, isMusicLink, isPostLink, siteDisplayName, photoBaseName, photoPage, postLink, videoTagsOf, type SoundQuality, type VideoSiteErrorDetails,
  type VideoSiteOption, type VideoSitePhoto,
} from '../utils/videoSites';
import { startVideoSiteStream } from '../utils/videoSiteStream';
import { loadPlaybackSupport, usePlaybackSupport } from '../utils/playbackSupport';
import { partsSegments } from '../utils/prefs/linkDownloads';
import { addCopy } from '../constants/addCopy.ts';

/** `ask`: a link nothing vouched for waits for a tap. `reading`: a read is running. `open`: the choices. `error`: the read failed. */
type Phase = 'ask' | 'updating' | 'reading' | 'open' | 'error';

/** The switch's words for each kind. */
const MODE_LABEL: Record<DownloadMode, string> = { all: photoCopy.allLabel, video: C.video, audio: C.audio, photo: photoCopy.label };

/** The extension of a file name with its dot, or "". */
const dotExt = (ext: string) => (ext ? `.${ext}` : '');

/**
 * Download options: every choice for one video link (picture quality, sound language and quality, subtitles, file
 * name, folder). Opened by the Quick card's More options (`?url=&holder=`, which takes over the card's running read) or
 * from a link. The read is killed when the screen is left, and it never waits more than 3 minutes. Choices apply to
 * this download only. With `file=1` the server had already named a file to the card: a read without a video ends on that file.
 * `private=1`: private browsing was open at the tap, so the link is read and saved as one from a private tab.
 */
export default function DownloadOptionsScreen() {
  const params = useLinkParams<{ url?: string; holder?: string; since?: string; signInTicket?: string; from?: string; account?: string; fresh?: string; private?: string; foundOn?: string; file?: string }>();
  const router = useRouter();
  const url = typeof params.url === 'string' ? params.url.trim() : '';
  const ticket = params.private !== '1' && typeof params.signInTicket === 'string' ? params.signInTicket.trim() : '';
  // The Quick card's Sign in to {site} arrives with a one-shot ticket. The ticket leaves the route first, so a remount,
  // a rotation or the read after Back to the video never fires it again; then the engine says which site it was for.
  const ticketTaken = useRef(false);
  // Clearing the ticket param is part of the handoff. A change of URL or privacy ends it.
  const ticketUrl = useRef<string | null>(null);
  useLayoutEffect(() => {
    ticketUrl.current = params.private === '1' ? null : url;
    return () => { ticketUrl.current = null; };
  }, [url, params.private]);
  // The site the ticket named: the screen under the sign-in tab is idle (not on a block), so it needs the site to take the word back.
  const ticketSite = useRef<string | null>(null);
  useEffect(() => {
    if (!ticket || ticketTaken.current) return;
    ticketTaken.current = true;
    router.setParams({ signInTicket: undefined });
    void maglevEngine.signInTakeTicket(ticket).then((res) => {
      if (ticketUrl.current === url && res.ok && res.site) {
        ticketSite.current = res.site;
        openSignInTab(router, res.site, url, url);
      }
    });
  }, [ticket, router, url]);
  const holder = typeof params.holder === 'string' && params.holder ? params.holder : null;
  const since = typeof params.since === 'string' && /^\d{1,15}$/.test(params.since) ? Number(params.since) : null;
  // A second link opened while this screen is on top may only change the params: the key starts the screen over, so
  // one video's answer is never used for another link.
  // Add a link hands a post with photos over with `from=add-link`. The app's own links never carry `from` from outside
  // (the native intent strips it), so it vouches for the link like the Quick card does: the read starts without a second tap.
  // `account` is the account choice (on or off) the person made there, `fresh=1` is Try again (read the page again, not the engine's cached answer),
  // and `private=1` overrides the account choice and keeps the host out of Stats.
  const handoff = params.from === 'add-link';
  return (
    <DownloadOptions
      key={`${url}|${holder ?? ''}|${params.private === '1'}`}
      url={url}
      holder={holder}
      since={since}
      file={params.file === '1'}
      handoff={handoff}
      ticketSite={ticketSite}
      account={handoff && (params.account === 'on' || params.account === 'off') ? params.account : null}
      fresh={handoff && params.fresh === '1'}
      privateOpen={params.private === '1'}
      foundOn={handoff ? params.foundOn : undefined}
    />
  );
}

/** The copy of a public Spotlight clip already on the phone. Draws when there is one, not on every tick. */
function SpotlightNotice({ url, page, sound }: { url: string; page: string; sound: boolean }) {
  const saved = useEngineFact(
    useCallback(
      ({ downloads }: EngineTelemetryValue) => {
        const copy = findFinishedSpotlight(url, page, downloads, sound);
        return copy ? JSON.stringify(copy.name) : '';
      },
      [url, page, sound],
    ),
  );
  return saved ? <Banner tone="info" title={notices.addDownload.alreadyDownloaded} body={JSON.parse(saved)} /> : null;
}

function DownloadOptions({ url, holder, since, file, handoff, ticketSite, account, fresh, privateOpen, foundOn }: { url: string; holder: string | null; since: number | null; file: boolean; handoff: boolean; ticketSite: { current: string | null }; account: SignInMode | null; fresh: boolean; privateOpen: boolean; foundOn?: string }) {
  const { colors } = useTheme();
  // Edge-to-edge Android does not resize for the keyboard, so lift the list and the Download button by what it covers.
  const { ref: kbRef, inset: kbInset } = useKeyboardInset();
  const { height, fontScale } = useWindowDimensions();
  const narrow = useNarrowText();
  const pinActions = !narrow && height - kbInset >= MIN_PINNED_HEIGHT;
  const stackExt = fontScale >= 1.295;

  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const { onMeteredNetwork, networkOnline } = useEngineState();
  const { probeStream, startDownload, showNotice, restartEngine } = useEngineActions();
  const { settings } = useSettings();
  // The Video sites defaults are where this screen starts; every change below is for this download only.
  const [videoPrefs] = useBrowserPrefs();

  // The browser's page the link came from: the Found button there follows what is started here.
  const [visit] = useState(() => visitOf(privateOpen));
  const noteAdded = (id: string) => noteStarted(id, foundOn, visit);

  const [phase, setPhase] = useState<Phase>(url ? 'ask' : 'error');
  const [errorCode, setErrorCode] = useState<string | null>(url ? null : 'SITE_FAILED');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<VideoSiteErrorDetails | null>(null);
  // The trimmed read and when it was read. The info is rebuilt from it when the sound language changes.
  const [raw, setRaw] = useState<unknown>(null);
  const [readAt, setReadAt] = useState(0);
  const [trackKey, setTrackKey] = useState<string | null>(null);
  const [tier, setTier] = useState<SoundQuality | null>(null);
  const [pickKey, setPickKey] = useState<string | null>(null);
  // A music site's song opens on Audio, also where it has a picture (YouTube Music), as on the share card.
  const [mode, setMode] = useState<DownloadMode>(isMusicLink(url) ? 'audio' : videoPrefs.videoType);
  // Audio only: the format, the rung and the MP3 bitrate the person picked on this screen. Null means "still the setting",
  // so a format the video can't make falls back with a note instead of being treated as a pick.
  const [formatPick, setFormatPick] = useState<AudioFormatPref | null>(null);
  const [rungPick, setRungPick] = useState<{ kbps: number | null; lossless: boolean } | null>(null);
  const [mp3Pick, setMp3Pick] = useState<Mp3BitratePref | null>(null);
  // Photo and All: the places in the post you unticked (every photo and video starts ticked).
  const previousTiles = useRef<PostItemTile[] | null>(null);
  const requestedPost = useRef('');
  const quietChoice = useRef<ReturnType<typeof optionSoundIdentity>>(null);
  const requestedTrack = useRef<ReturnType<typeof optionSoundIdentity>>(null);
  const [preview, setPreview] = useState<PictureRequest | null>(null);
  const [reviewSingle, setReviewSingle] = useState(false);
  const [itemOff, setItemOff] = useState<number[]>([]);
  const togglePostTile = useCallback((position: number, next: boolean) => {
    setItemOff((off) => (next ? off.filter((x) => x !== position) : [...off, position]));
  }, []);

  // The switch was tapped on this screen: until then a post with photos and videos stays on All, whatever Save as says.
  const [modeTouched, setModeTouched] = useState(false);
  const modeRef = useRef({ mode, touched: modeTouched, pickKey, visible: null as ReturnType<typeof optionSoundIdentity> });
  // A thumbnail that failed to load is left out, so the head never shows an empty box beside the title.
  const [failedThumb, setFailedThumb] = useState<string | null>(null);
  const [baseName, setBaseName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [subsOn, setSubsOn] = useState(false);
  const [subLangs, setSubLangs] = useState<string[]>([]);
  const [langOpen, setLangOpen] = useState(false);
  const [subsOpen, setSubsOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addStopped, setAddStopped] = useState(false);
  /** The last tap was Add to queue: that button shows the wait, and "Start the engine" tries the same add again. */
  const [queuedAdd, setQueuedAdd] = useState(false);
  // A read again behind the open form: `checking` while it runs, `updated` when Download asked for it and it landed.
  const [refresh, setRefresh] = useState<'checking' | null>(null);
  // Your account: what the last read said, whether the Your account row shows, and the person's pick for this screen.
  const [signInUse, setSignInUse] = useState<SignInUse | null>(null);
  const [postGeneration, setPostGeneration] = useState<string | undefined>(undefined);
  const [accountSite, setAccountSite] = useState<string | null>(null);
  const [accountOn, setAccountOn] = useState(false);
  // The account mode later reads keep (the stale-answer read must not undo a pick); null until the person picks one, or
  // off for a post from a private tab.
  const accountModeRef = useRef<SignInMode | null>(privateReadMode(null, privateOpen) ?? null);
  // Private browsing: the answer on the form was read with your account. Only a choice on this screen may read with it again.
  const accountAnswerRef = useRef(false);
  const [accountExpired, setAccountExpired] = useState(false);
  const nextTime = useNextTimeQuestion(signInUse);

  // One read at a time: a new start kills the old read and makes its late answer count for nothing.
  const token = useRef(0);
  const readIdRef = useRef<string | null>(null);
  const limitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const addingRef = useRef(false);
  const settleMorph = useMorphSettle();
  const refreshingRef = useRef(false);
  // Download was tapped while the answer was being checked again: it starts by itself when the new answer is in, so a
  // tap is never lost and never runs on links the check is about to replace.
  const startAfterReadRef = useRef(false);
  // Whether the tap that waited for a fresh read was Add to queue, so the download that follows it is queued too.
  const queuedAfterReadRef = useRef(false);
  const [startAfterRead, setStartAfterRead] = useState(false);
  const [startTick, setStartTick] = useState(0);
  // Read when an answer lands: a re-read must not undo what you typed or ignore your subtitle languages, and the
  // callbacks below are created once.
  const nameTouchedRef = useRef(nameTouched);
  nameTouchedRef.current = nameTouched;

  const subtitleSettingsRef = useRef(settings.subtitles);
  subtitleSettingsRef.current = settings.subtitles;

  const dropLimit = () => {
    if (limitTimer.current) clearTimeout(limitTimer.current);
    limitTimer.current = null;
  };

  /** Kills the read this screen holds (`YouLeaveOptions`, and the start of a newer read). */
  const cancelRead = useCallback(() => {
    // An answer already on its way must not count after this (a playlist would still open its picker).
    token.current++;
    dropLimit();
    const id = readIdRef.current;
    readIdRef.current = null;
    if (id) void maglevEngine.videoSitesCancel(id);
  }, []);

  useEffect(() => cancelRead, [cancelRead]);

  const support = usePlaybackSupport();
  const info = useMemo(() => (raw ? buildVideoSiteInfo(raw, { track: trackKey }, support) : null), [raw, trackKey, support]);
  const spotlight = spotlightPage(url, info);
  const selectedTier = info?.audioOptions.find((a) => soundChoice(a) === tier)?.tier ?? null;
  const displayed = useMemo(() => (info ? (selectedTier ? applySoundQuality(info, selectedTier) : info.options) : []), [info, selectedTier]);
  const photos: VideoSitePhoto[] = info?.photos ?? [];
  const videoItems = info?.videoItems ?? [];
  const choices = modeChoices(displayed, photos.length, videoItems.length, info?.audioSources.length);
  // A separate audio source can be saved even when it cannot be joined to a picture.
  const activeMode: DownloadMode = activeModeOf(mode, choices, modeTouched);
  // Photo and All save items of the post (through the queue when there are several), not one row of the list below.
  const itemMode = activeMode === 'photo' || activeMode === 'all';
  // Two tiles a row, or one when large text leaves too little room for two.
  // The tiles slide in as the list arrives, like the files of a torrent.
  const itemsArriving = useArrivalClock(itemMode);
  // The preview grid's tiles, kept while nothing they show changes: typing a file name does not rebuild them.
  const itemTiles = useMemo(() => postItemTiles(photos, activeMode === 'all' ? videoItems : [], itemOff), [photos, videoItems, itemOff, activeMode]);
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => setForeground(state === 'active'));
    setForeground(AppState.currentState === 'active');
    return () => sub.remove();
  }, []);
  const active = focused && foreground && networkOnline;
  // The engine initially reports unknown networks as unmetered. Require a positive
  // check before loading original photos under Wi-Fi only.
  const checkWifi = active && settings.network.wifiOnly && !onMeteredNetwork && info?.site === 'Instagram' && photos.length > 0;
  const [unmetered, setUnmetered] = useState(false);
  useEffect(() => {
    let current = true;
    setUnmetered(false);
    if (checkWifi) {
      void maglevEngine.getNetworkState().then(state => {
        if (current) setUnmetered(state.ok && state.connected && !state.metered);
      }).catch(() => {});
    }
    return () => { current = false; };
  }, [checkWifi]);
  const fullLinks = useMemo(() => fullPhotoLinks(raw, photos, {
    active, wifiOnly: settings.network.wifiOnly, unmetered: checkWifi && unmetered,
    privateOpen, account: accountOn || !!signInUse?.used || accountExpired, proxy: settings.network.proxy.enabled, vpnOnly: settings.network.vpnOnly,
  }), [raw, photos, active, privateOpen, accountOn, signInUse, accountExpired, settings.network.proxy.enabled, settings.network.vpnOnly, settings.network.wifiOnly, checkWifi, unmetered]);
  const revoked = !!preview?.full && fullLinks.get(preview.position) !== preview.preview;
  useEffect(() => {
    if (revoked) setPreview(null);
  }, [revoked]);
  // Explicitly switching to Photo picks the sole image unless a refreshed set needs review.
  const photoPicks = !reviewSingle && photos.length === 1 && activeMode === 'photo' ? photos : photos.filter((p) => !itemOff.includes(p.position));
  const videoPicks = itemTiles.filter(t => t.kind === 'video' && t.checked);
  const itemCount = photoPicks.length + videoPicks.length;
  // Where this download goes. A single file sends sort, type and folder; several photos or videos go through a queue,
  // which can only name a folder (`save.queue()`).
  const queueActive = itemMode && !(activeMode === 'photo' && photos.length === 1);
  const typeFolderNames = settings.storage.sortByType.folders;
  const save = useSaveTo({
    detectedFolder: settings.storage.sortByType.enabled ? (activeMode === 'audio' ? typeFolderNames.music : activeMode === 'photo' ? typeFolderNames.images : typeFolderNames.videos) : null,
    folderOnly: queueActive,
  });
  const audioRow = displayed.find((o) => o.audioOnly) ?? null;
  const videoRows = displayed.filter((o) => !o.audioOnly);
  // Audio: every sound-only file the site offers becomes a ladder of rungs; a site with none (the sound is taken out of
  // a video) keeps the single Audio only row with M4A and MP3.
  const sources = info?.audioSources ?? [];
  const ladderMode = sources.length > 0;
  const formats: AudioFormatPref[] = ladderMode ? formatsOffered(sources) : ['m4a', 'mp3'];
  const audioFormat = effectiveFormat(formatPick ?? videoPrefs.audioFormat, sources);
  const formatFallback = ladderMode && formatPick === null ? fallbackNote(videoPrefs.audioFormat, audioFormat) : null;
  const mp3Rate: Mp3BitratePref = mp3Pick ?? videoPrefs.mp3Bitrate;
  const ladder = useMemo(() => audioLadder(info?.audioSources ?? [], audioFormat), [info, audioFormat]);
  const rung: AudioRung | null =
    (rungPick ? ladder.find((r) => r.kbps === rungPick.kbps && r.lossless === rungPick.lossless) : null) ?? pickRung(ladder, videoPrefs.audioQuality);
  const durationSec = info?.durationSec ?? null;
  const audioSource = rung ? sourceFor(rung) : null;
  const audioSave: AudioSave | null = audioSource ? audioSaveOf(audioSource, audioFormat, mp3Rate) : null;
  const audioEst = rung ? rungEstimate(rung, audioFormat, mp3Rate, durationSec) : null;
  // The picked row carries the estimate of what is saved (an MP3 is not the source's size), so the footer, the
  // mobile-data note and the free-space check all read one number.
  const audioPicked: VideoSiteOption | null =
    info && rung && audioSource && audioSave && audioEst
      ? { ...audioOptionFor(info, audioSource, audioSave, rungLabel(rung, audioFormat, mp3Rate, durationSec)), estBytes: audioEst.bytes, sizeExact: audioEst.exact }
      : null;
  const picked: VideoSiteOption | null =
    activeMode === 'audio' ? (ladderMode ? audioPicked : audioRow) : (videoRows.find((o) => optionKey(o) === pickKey) ?? defaultVideoOption(displayed, videoPrefs.streamQuality) ?? displayed[0] ?? null);
  const qualityPick = activeMode === 'audio' && rung ? `${audioFormat}:${rung.kbps}:${rung.lossless}` : picked ? optionKey(picked) : '';

  const activeTier: SoundQuality = selectedTier ?? defaultSoundQuality(picked, info?.audioOptions ?? []);
  const track = info?.audioTracks.find((t) => t.key === info.trackKey) ?? null;
  // A photo's size is not known before it downloads, so Photo has no space check here (the engine still has its own).
  const space = useDownloadAdmission(itemMode ? null : (picked?.estBytes ?? null), phase === 'open', { estimate: true, folder: save.target.folder });
  const { doesntFit } = space;

  const visible = activeMode === 'video' ? optionSoundIdentity(picked, qualityPick) : null;
  modeRef.current = { mode, touched: modeTouched, pickKey, visible };

  /**
   * Starts the read (`YouTapMoreOptions` with a [takeOver] holder, `OptionsReadsAgain` when the answer went stale,
   * `YouRetryOptions` after an error). Only one runs: a newer start kills the older one. A 3-minute timer kills a read
   * that never answers (`OptionsHardLimit`). A [quiet] read goes on behind the open form (the typing, sheets and
   * choices stay); it only shows an error when [fromDownload], because the person tapped Download for it.
   */
  const startRead = useCallback(
    async (fresh: boolean, takeOver: string | null, quiet = false, fromDownload = false, mode?: SignInMode) => {
      // A check never starts under a Download that is already adding: it would replace the links that add is using.
      if (quiet && addingRef.current) return;
      // The form stays, but nothing starts from it: a read without the account could show another version of the page, and
      // the download would then be that one.
      const accountRanOut = () => {
        startAfterReadRef.current = false;
        setStartAfterRead(false);
        setRefresh(null);
        setAddError(null);
        setAccountExpired(true);
        setPhase('open');
      };
      if (privateOpen && quiet && !mode && accountAnswerRef.current && accountModeRef.current !== 'on') {
        accountRanOut();
        return;
      }
      cancelRead();
      const mine = ++token.current;
      const readId = `options-${privateOpen ? 'private-' : ''}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      readIdRef.current = readId;
      let timedOut = false;
      refreshingRef.current = quiet;
      if (quiet) setRefresh('checking');
      else {
        setRefresh(null);
        setPhase('reading');
      }
      setAddError(null);
      setAccountExpired(false);
      // A read handed over by the card has used part of its 3 minutes already.
      const limit = takeOver ? msLeftOfReadLimit(since, Date.now()) : msLeftOfReadLimit(null, Date.now());
      limitTimer.current = setTimeout(() => {
        if (mine !== token.current) return;
        timedOut = true;
        const id = readIdRef.current;
        readIdRef.current = null;
        if (id) void maglevEngine.videoSitesCancel(id);
      }, limit);
      // A route parameter cannot turn on a private account. A verified card handoff supplies one answer;
      // only an explicit account choice in Options can authorize another read.
      if (privateOpen) {
        if (mode === 'off' || accountModeRef.current !== 'on') accountModeRef.current = 'off';
      } else if (mode) accountModeRef.current = mode;
      if (!quiet && !privateOpen) void maglevEngine.noteNewsUse('video');
      const res = await maglevEngine.videoSitesOptions(url, readId, takeOver, fresh, takeOver ? since : null, accountModeRef.current ?? undefined);
      if (mine !== token.current) return;
      dropLimit();
      if (readIdRef.current === readId) readIdRef.current = null;
      refreshingRef.current = false;
      // Add a link asks the server for the file and shows it. `file=1` there means the page was read already, and `ended` how
      // that read ended: it is shown when the server names no file after all.
      const endOnFile = (ended: string, details?: VideoSiteErrorDetails | null) => {
        if (!file || quiet) return false;
        router.replace({
          pathname: '/add-download',
          params: {
            url, from: 'share', file: '1', ended,
            ...(details?.site ? { endedSite: details.site } : {}), ...(details?.source ? { endedSource: details.source } : {}),
            ...(privateOpen ? { private: '1' } : {}),
          },
        });
        return true;
      };
      const fail = (code: string, details?: VideoSiteErrorDetails | null) => {
        if (startAfterReadRef.current) {
          startAfterReadRef.current = false;
          setStartAfterRead(false);
        }
        if (quiet && !fromDownload && !mode) {
          // The form stays as it is; the next Download tries again.
          setRefresh(null);
          return;
        }
        setRefresh(null);
        setErrorCode(code);
        setErrorText(videoSiteErrorMessage(code, details, isPostLink(url), isMusicLink(url), linkKind(url) === 'page'));
        setErrorDetails(details ?? null);
        setPhase('error');
      };
      if (timedOut) {
        if (!endOnFile('READ_TIMEOUT')) fail('READ_TIMEOUT');
        return;
      }
      if (!res.ok) {
        // The engine ends a read at the limit itself (CANCELLED): nothing else cancels a read this screen still waits for.
        const limitHit = res.code === 'CANCELLED';
        const code = limitHit ? 'READ_TIMEOUT' : (res.code ?? 'SITE_FAILED');
        const details = limitHit ? null : res.details;
        if (!endOnFile(code, details)) fail(code, details);
        return;
      }
      let parsed: { _type?: string; formats?: unknown; [READ_WITH_ACCOUNT]?: boolean } | null = null;
      try {
        parsed = JSON.parse(res.json);
      } catch {
        parsed = null;
      }
      // An automatic retry also reports used. Only native code can mark a handoff as explicitly requested.
      const consent = privateOpen && !!takeOver && res.signIn?.used === true && res.signIn.explicit === true;
      if (privateOpen && !consent && accountModeRef.current !== 'on' && (res.signIn?.used || parsed?.[READ_WITH_ACCOUNT])) {
        if (!endOnFile('SITE_FAILED')) fail('SITE_FAILED');
        return;
      }
      if (privateOpen && accountAnswerRef.current && mode !== 'off' && !res.signIn?.used) {
        accountRanOut();
        return;
      }
      // A playlist goes to Choose videos: its picker has its own quality row.
      if (parsed?._type === 'playlist') {
        if (endOnFile('PLAYLIST')) return;
        router.replace({ pathname: '/choose-videos', params: { url, ...(privateOpen ? { private: '1' } : {}) } });
        return;
      }
      // The probe started when the screen opened, so this wait is over long before a read is.
      const support = await loadPlaybackSupport();
      if (mine !== token.current) return;
      const built = parsed ? buildVideoSiteInfo(parsed, {}, support) : null;
      const none = !Array.isArray(parsed?.formats) || parsed.formats.length === 0;
      const nothing = none ? 'SITE_NO_VIDEO' : 'SITE_NO_FORMAT';
      // Pictures are no video, so they don't replace a file.
      if (!built?.options.length && !built?.audioSources.length && endOnFile(built?.photos.length ? 'PHOTOS' : nothing)) return;
      if (!parsed || !built || (built.options.length === 0 && built.photos.length === 0 && built.audioSources.length === 0)) {
        fail(nothing);
        return;
      }
      const previous = previousTiles.current;
      const next = postItemTiles(built.photos, built.videoItems);
      const postChanged = previous !== null && postChangedSince(previous, next);
      if (previous && (previous.length || next.length)) {
        setItemOff(off => reconcilePostOff(previous, next, off));
        setPreview(null);
        if (postChanged) {
          startAfterReadRef.current = false;
          setStartAfterRead(false);
          setReviewSingle(true);
          setAddStopped(false);
          setAddError(photoCopy.changed);
        }
      }
      previousTiles.current = next;
      if (quiet && !startAfterReadRef.current && modeRef.current.visible) quietChoice.current ??= modeRef.current.visible;
      setRaw(parsed);
      setReadAt(res.readAt);
      // A read again after the answer went stale keeps what you chose, where the new read still offers it.
      // The first read starts from the Sound language setting: the phone's language track when the video has one.
      const phoneKey = videoPrefs.soundLanguage === 'phone' ? phoneTrackKey(built) : null;
      setTrackKey((key) => {
        if (!key) return phoneKey;
        if (built.audioTracks.some((t) => t.key === key)) return key;
        // A language can lose its plain AAC files and still have a playable playlist.
        return buildVideoSiteInfo(parsed, { track: key }, support).options.length ? key : phoneKey;
      });
      const start = defaultVideoOption(built.options, videoPrefs.streamQuality) ?? built.options[0] ?? null;
      setPickKey((k) => (k && built.options.some((o) => !o.audioOnly && optionKey(o) === k) ? k : start ? optionKey(start) : null));
      // The name follows what the screen shows: a post's name on Photo and All (no height in it), the sound's on Audio (no
      // height either), else the quality you picked when this read still has it. A read again must not name a 288p file 1080p.
      const shown = activeModeOf(modeRef.current.mode, modeChoices(built.options, built.photos.length, built.videoItems.length, built.audioSources.length), modeRef.current.touched);
      const keptRow = built.options.find((o) => !o.audioOnly && optionKey(o) === modeRef.current.pickKey) ?? start;
      const nameRow = shown === 'photo' || shown === 'all' ? null : shown === 'audio' ? built.options.find((o) => o.audioOnly) ?? { audioOnly: true, height: null } : keptRow;
      setBaseName((n) => (n && nameTouchedRef.current ? n : nameRow ? suggestedBaseName(built, nameRow) : photoBaseName(built)));
      setSubLangs((l) => (l.length > 0 ? l.filter((x) => built.subtitles.some((s) => s.language === x)) : defaultSubtitlePicks(built, effectiveLanguages(subtitleSettingsRef.current))));
      // The person already tapped Download for this check, so it starts now instead of asking for a second tap.
      const startNow = startAfterReadRef.current || (quiet && fromDownload && !mode);
      setRefresh(null);
      if (startNow && !postChanged) {
        startAfterReadRef.current = true;
        setStartAfterRead(true);
        setStartTick((n) => n + 1);
      }
      const privateAccount = privateOpen && (consent || (accountModeRef.current === 'on' && !!res.signIn?.used));
      if (privateOpen) {
        accountAnswerRef.current = privateAccount;
        setPostGeneration(privateAccount ? res.signIn?.postGeneration : undefined);
        if (privateAccount && res.signIn?.site) setAccountSite(res.signIn.site);
      }
      // A per-video choice never asks about saving the site or looks up the browser's account status.
      const use = privateOpen ? null : res.signIn ?? null;
      setSignInUse(use);
      setAccountOn(privateAccount || accountModeRef.current === 'on' || (accountModeRef.current !== 'off' && !!use?.used));
      // The Your account row shows when the read used your account, the site is listed, or Maglev knows you're signed
      // in. Once shown it stays, so choosing Don't use doesn't take the row away.
      if (use?.site) {
        void maglevEngine.signInStatus(use.site).then((st) => {
          if (mine === token.current && (use.used || (st.ok && (st.listed || st.known)))) setAccountSite(use.site);
        });
      }
      setPhase('open');
    },
    // Refs carry what changes between renders (the typed name, the subtitle settings); a changed value must not restart a read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [url, since, file, router, cancelRead, privateOpen],
  );

  // Update now: the person asked, so this may use mobile data even with "Update on mobile data" off. Then the same
  // link is read again with the new copy.
  const updateReader = useCallback(async () => {
    cancelRead();
    const mine = token.current;
    setPhase('updating');
    const late = new Promise<null>((resolve) => {
      limitTimer.current = setTimeout(() => resolve(null), 240_000);
    });
    const res = await Promise.race([maglevEngine.videoSitesUpdate(), late]);
    if (mine !== token.current) return;
    dropLimit();
    if (res?.ok && res.status !== 'failed') {
      setPhase('reading');
      void startRead(true, null);
      return;
    }
    setErrorText((res?.ok ? readerStartHelp(res.failure) : null) ?? videoSitesCopy.add.updateFailed);
    setPhase('error');
  }, [cancelRead, startRead]);

  // Back from the sign-in tab with a sign-in Maglev just recorded: read once more with your account, so the person lands
  // on the video instead of on the sign-in block again. A tap on Back that recorded nothing leaves the block as it is.
  // From the Quick card's ticket the screen is idle ('ask') under the tab, so the ticket's site takes the word too; takeSignedInBack is once-only.
  const blockedSite = phase === 'error' && errorCode && isSignInCode(errorCode) ? errorDetails?.site?.trim() || null : null;
  const backSite = privateOpen ? null : blockedSite ?? (phase === 'ask' ? ticketSite.current : null);
  useFocusEffect(
    useCallback(() => {
      if (backSite && url && takeSignedInBack(backSite, url)) void startRead(true, null, false, false, 'on');
    }, [backSite, startRead, url]),
  );

  // Opening: a playlist link goes to its picker; a link the Quick card vouched for reads at once, taking over the
  // card's read; any other link waits for a tap, so a web page can't make the phone fetch a link by opening this route.
  useEffect(() => {
    if (!url) return;
    previousTiles.current = null;
    setReviewSingle(false);
    setItemOff([]);
    setPreview(null);
    if (isPlaylistUrl(url)) {
      router.replace({ pathname: '/choose-videos', params: { url, ...(privateOpen ? { private: '1' } : {}) } });
      return;
    }
    let alive = true;
    if (handoff) {
      // A route can't turn on the account in private; a press on Add a link for this link can.
      const pressed = privateOpen && takeAccountPress(url);
      if (pressed) accountModeRef.current = 'on';
      void startRead(fresh, holder, false, false, pressed ? 'on' : account ?? undefined);
      return;
    }
    void consumeTrustedShare(url).then((trusted) => {
      if (alive && trusted) void startRead(false, holder);
    });
    return () => {
      alive = false;
    };
    // Opens once per link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  // An answer 10 minutes old is no longer used for a download: read again before Download is on (`HandoffGoesStale`).
  // It reads behind the form and waits while a name is being saved or a sheet is open, so nothing you are doing is lost.
  useEffect(() => {
    if (phase !== 'open' || !readAt || adding || langOpen || subsOpen || preview) return;
    const t = setTimeout(() => {
      if (!refreshingRef.current && !addingRef.current) void startRead(true, null, true);
    }, msUntilStale(readAt, Date.now()));
    return () => clearTimeout(t);
  }, [phase, readAt, adding, langOpen, subsOpen, preview, startRead]);

  // Set once the person leaves, so a finished button settle does not send them to Transfers afterwards.
  const leftRef = useRef(false);
  useEffect(() => {
    leftRef.current = false;
    return () => {
      leftRef.current = true;
    };
  }, []);

  const { leave, inFront } = useLeaveScreen();
  const close = useCallback(() => {
    leftRef.current = true;
    cancelRead();
    leave(() => {
      if (router.canGoBack()) router.back();
      else router.dismissTo('/');
    });
  }, [router, cancelRead, leave]);

  const pickOption = (o: VideoSiteOption) => {
    haptic('select');
    quietChoice.current = null;
    setPickKey(optionKey(o));
    if (info && !nameTouched) setBaseName(suggestedBaseName(info, o));
  };

  /** The Video | Audio switch: this download only, the setting stays. The file name follows the row it lands on. */
  const switchMode = (next: DownloadMode) => {
    setMode(next);
    setModeTouched(true);
    if (next === 'photo' || next === 'all') {
      if (info && !nameTouched) setBaseName(photoBaseName(info));
      return;
    }
    const row = next === 'audio' ? (audioPicked ?? audioRow) : (videoRows.find((o) => optionKey(o) === pickKey) ?? defaultVideoOption(displayed, videoPrefs.streamQuality));
    if (info && row && !nameTouched) setBaseName(suggestedBaseName(info, row));
  };

  const pickLanguage = (key: string) => {
    haptic('select');
    const next = info?.audioTracks.find((t) => t.key === key) ?? null;
    setTrackKey(key);
    if (tier) setTier(soundAfterLanguageChange(next, tier));
    setLangOpen(false);
  };

  const toggleSubtitle = (language: string, on: boolean) =>
    setSubLangs((l) => (on ? (l.includes(language) ? l : [...l, language]) : l.filter((x) => x !== language)));

  const nameProblem = baseNameProblem(baseName);
  // Save subtitles is on but no language is picked: nothing would be saved, so Download waits and says why.
  const needsLanguage = activeMode === 'video' && subsOn && (info?.subtitles.length ?? 0) > 0 && subLangs.length === 0;
  const nameError = nameProblem === 'empty' ? addCopy.nameRequired : nameProblem === 'slash' ? addCopy.nameNoSlash : null;

  /** Another link has taken the screen, or the person has left it: only the app's notice can still say the add failed. */
  const sayIfUnseen = (res: Parameters<typeof startFailedNotice>[0]) => {
    const say = () => showNotice(startFailedNotice(res));
    if (leftRef.current || !inFront(say)) say();
  };

  /**
   * Photo's and All's Download. One photo is a plain file; anything more goes to the playlist queue, one item per entry,
   * each entry the post link with the item's place (`img_index`): a photo reads the post once (the read cache answers
   * the rest), a video reads its own place, and a later fresh link is found by place. On All the queue's quality is
   * the videos' and each photo entry says it is a photo. Called with the answer still fresh and `adding` already set.
   * True when the screen is on its way out.
   */
  const downloadItems = async (): Promise<boolean> => {
    if (!info || itemCount === 0) return false;
    const typedName = sanitizeFileName(baseName.trim());
    const base = typedName || 'Photo'; // i18n-ok: a file name, the same in every language
    const all = activeMode === 'all';
    if (!all && photos.length === 1) {
      const p = photoPicks[0];
      const res = await startDownload(p.url, { pageUrl: photoPage(url, p.position, photos.length), fromRead: true, origin: postId(itemTiles[0]), name: `${base}.${p.ext}`, ...saveOptions(save.target), ...statsOption({ via: 'video', format: photoFormatOf(`x.${p.ext}`) ?? undefined, ...(privateOpen ? { noSite: true, ...(accountOn ? { account: true } : {}) } : {}) }) });
      if (res.ok) {
        noteAdded(res.id);
        haptic('commit');
        save.remember();
        leave(() => router.dismissTo('/'));
        return true;
      }
      if (res.code === 'DUPLICATE') {
        showNotice(startFailedNotice(res));
        leave(() => router.dismissTo('/'));
        return true;
      }
      sayIfUnseen(res);
      haptic('fail');
      save.noteAddFailure(res.code);
      const stopped = isEngineStopped(res);
      setAddStopped(stopped);
      setAddError(stopped ? engineStoppedBody(res) : startFailureText(res));
      return false;
    }
    // A private card's explicit retry can grant the queue access while page reads stay off.
    const privateQueueGrant = privateOpen && accountOn && accountSite && postGeneration;
    const res = await maglevEngine.videoQueueStart({
      title: info.title || typedName || photoCopy.label,
      pageUrl: postLink(url),
      quality: all ? allQueueQuality(videoPrefs.streamQuality) : 'photo',
      // A queue can only say a folder, so the card offers only choices that can be said as one.
      ...(save.queue().folder ? { folder: save.queue().folder as string } : {}),
      signIn: accountModeRef.current === 'off' && !privateQueueGrant ? 'off' : 'auto',
      // The queue reads the post again for each item, so the account this read used travels as the queue's grant.
      ...(accountSite && accountOn ? { usedSite: accountSite, useAccount: true } : {}),
      ...(privateOpen && postGeneration ? { postGeneration } : {}),
      // Private browsing: the queue's adds (photos and videos) ask Stats to store no host.
      ...(privateOpen ? { noSite: true } : {}),
      entries: postEntries(itemTiles, url, base, all),
    });
    if (res.ok) {
      haptic('commit');
      save.remember();
      leave(() => router.dismissTo('/'));
      return true;
    }
    sayIfUnseen(res);
    haptic('fail');
    save.noteAddFailure(res.code);
    setAddError(startFailureText(res));
    return false;
  };

  /** `YouDownloadFromOptions`: only from an answer less than 10 minutes old; an older one is read again first. */
  const download = async (queued = false) => {
    if (!info || (!picked && !itemMode) || addingRef.current || needsLanguage) return;
    if (itemMode && itemCount === 0) return;
    requestedPost.current = postPickKey(activeMode, itemTiles);
    setQueuedAdd(queued);
    const prior = quietChoice.current;
    quietChoice.current = null;
    if (prior && activeMode === 'video' && picked && (
      prior.quality !== optionSoundIdentity(picked, qualityPick)?.quality ||
      (prior.bytes && picked.estBytes && picked.estBytes > prior.bytes * 1.2)
    )) {
      setAddError(C.qualityChangedConfirm);
      return;
    }
    if (!answerIsFresh(readAt, Date.now()) || refreshingRef.current) {
      // Keep the track the person saw at the tap, even if the refresh already started behind the form.
      requestedTrack.current = itemMode ? null : optionSoundIdentity(picked, qualityPick, activeMode === 'video' && selectedTier ? tier : null);
      queuedAfterReadRef.current = queued;
      startAfterReadRef.current = true;
      setStartAfterRead(true);
      if (!refreshingRef.current) void startRead(true, null, true, true);
      return;
    }
    startAfterReadRef.current = false;
    setStartAfterRead(false);
    // A quiet read can finish before the tap, leaving the automatic rate in place of the one picked.
    if (activeMode === 'video' && tier && !selectedTier) {
      setTier(null);
      setAddStopped(false);
      setAddError(C.qualityChangedConfirm);
      return;
    }
    addingRef.current = true;
    let closing = false;
    try {
      setRefresh(null);
      setAdding(true);
      setAddError(null);
      setAddStopped(false);
      if (itemMode || !picked) {
        closing = await downloadItems();
        return;
      }
      const joined = partsOption(picked);
      // The file the engine writes: what the ladder's save says, or MP3 / the site's own extension when there is no ladder.
      const outExt = audioSave && activeMode === 'audio' ? audioSave.ext : activeMode === 'audio' && audioFormat === 'mp3' ? 'mp3' : picked.ext;
      // Audio tags include the title, artist and album. Kotlin fetches the thumbnail alongside the transfer.
      // Best quality converts too when the best file is Opus (the rewrap), so it is the save that says so, not the chip.
      // With no ladder, an Audio only row taken out of a video or a playlist ends as an M4A Maglev writes, so it is tagged.
      const rowM4a = !!(picked.extractAudio || picked.stream || picked.ext.toLowerCase() === 'm4a');
      const savedConversion = audioSave ? audioSave.audioFormat : audioFormat === 'mp3' ? 'mp3' : rowM4a ? 'm4a' : null;
      const convertTo = activeMode === 'audio' && !joined ? savedConversion : null;
      const base = {
        ...audioLanguageOption(picked),
        headers: engineHeaders(picked.video),
        pageUrl: spotlight ?? url,
        ...(spotlight && activeMode === 'audio' ? { sound: true } : {}),
        fromRead: true,
        // Saving the whole post later finds this video by its mark. Its file link changes on every read.
        ...(activeMode === 'video' ? { origin: postVideoOrigin(info, url) } : {}),
        // Sound saves say how they were saved; a picture save says its height. Kept for the Stats screen.
        ...statsOption({
          via: 'video',
          format: activeMode === 'audio' ? audioFormatOf(convertTo, !(audioFormat === 'm4a' || audioSave?.extractAudio || picked.extractAudio), outExt) : videoFormat(picked.height),
          durationSec: durationSec ?? undefined,
          ...(privateOpen ? { noSite: true, ...(accountOn ? { account: true } : {}) } : {}),
        }),
        name: `${sanitizeFileName(baseName.trim()) || 'Video'}.${outExt}`,
        ...saveOptions(save.target),
        ...(queued ? { paused: true, queued: true } : {}),
        // A video Maglev joins (or rewraps from a stream) carries its title, channel, date, description, chapters and
        // thumbnail inside the file, with the subtitles asked for below, when the Video sites setting says so.
        // VideoEmbed fetches the thumbnail separately, so leave its address out on a private save.
        ...(activeMode === 'video' && (joined || picked.stream) && videoPrefs.embedInVideo ? { videoTags: videoTagsOf(privateOpen ? { ...info, thumbnail: null } : info) } : {}),
      };
      // A site that only streams: the row is a playlist, saved by the stream path. Its MP3 and tag options go along,
      // since the sound is converted or tagged after the stream is saved, just as for a plain file.
      const artist = info.artist ?? info.uploader;
      const withMp3 = convertTo
        ? {
            audioFormat: convertTo,
            ...(convertTo === 'mp3' ? { mp3Bitrate: audioSave?.mp3Bitrate ?? mp3Kbps(mp3Rate) } : {}),
            audioTitle: info.title,
            ...(artist ? { audioArtist: artist } : {}),
            ...(info.album ? { audioAlbum: info.album } : {}),
            ...(info.trackNumber ? { audioTrack: info.trackNumber } : {}),
            ...(!privateOpen && info.thumbnail ? { audioCoverUrl: info.thumbnail } : {}),
            ...(info.lyricsCaptions ? { lyricsCaptions: info.lyricsCaptions } : {}),
            ...(info.lyricsTrack ? { lyricsTrack: info.lyricsTrack } : {}),
            ...(info.artist ? { lyricsArtist: info.artist } : {}),
            ...(info.lyricsLead ? { lyricsLead: info.lyricsLead } : {}),
            ...(privateOpen || info.lyricsPrivate ? { lyricsPrivate: true } : {}),
          }
        : {};
      const res = picked.stream
        ? await startVideoSiteStream({ probeStream, startDownload }, picked, { ...base, ...withMp3 })
        : await startDownload(picked.video.url, {
            ...base,
            // A joined pair is fetched in ranged chunks by the stream code, which takes no parts; a single file takes the setting.
            // An M4A taken out of a video still says so: the engine keeps a plain sound file as it is when the tags
            // can't be written, but must copy a video's sound out.
            ...(joined ? { parts: joined } : picked.extractAudio && (!convertTo || convertTo === 'm4a') ? { extractAudio: true, ...partsSegments() } : partsSegments()),
            ...withMp3,
          });
      if (res.ok) {
        noteAdded(res.id);
        closing = true;
        haptic('commit');
        save.remember();
        // The subtitles are fetched in the background and saved next to the video when it finishes.
        if (activeMode === 'video' && subsOn && subLangs.length > 0) void maglevEngine.videoSitesSubtitles(url, subLangs, res.id, privateOpen || accountModeRef.current === 'off' ? 'off' : 'auto');
        if (queued) showNotice(queuedNotice());
        else await settleMorph();
        if (leftRef.current) return;
        leave(() => router.dismissTo('/'));
        return;
      }
      if (res.code === 'DUPLICATE') {
        closing = true;
        showNotice(startFailedNotice(res));
        leave(() => router.dismissTo('/'));
        return;
      }
      sayIfUnseen(res);
      haptic('fail');
      save.noteAddFailure(res.code);
      const stopped = isEngineStopped(res);
      setAddStopped(stopped);
      setAddError(stopped ? engineStoppedBody(res) : startFailureText(res));
    } finally {
      // Once it is added the button stays off until the screen is gone. A new link starts the screen over.
      if (!closing) {
        addingRef.current = false;
        setAdding(false);
      }
    }
  };

  // The check a tap waited for is in: start the download it asked for, on the new answer.
  useEffect(() => {
    if (startTick === 0 || !startAfterReadRef.current || refreshingRef.current || addingRef.current || !info) return;
    // A sound with a name must keep it. One the site never named goes on while the same kind and quality are picked; a name
    // that came or went is a change the person hasn't seen.
    const asked = requestedTrack.current;
    const sound = itemMode ? null : optionSoundIdentity(picked, qualityPick, activeMode === 'video' && selectedTier ? tier : null);
    const rateChanged = asked?.key === sound?.key && asked?.rate !== sound?.rate;
    const qualityChanged = asked && sound && (asked.quality !== sound.quality ||
      (asked.bytes && sound.bytes && sound.bytes > asked.bytes * 1.2));
    if (!itemMode && (!sound || asked?.key !== sound.key || rateChanged || qualityChanged)) {
      startAfterReadRef.current = false;
      setStartAfterRead(false);
      setAddStopped(false);
      if (asked?.rate && !sound?.rate) setTier(null);
      setAddError(rateChanged || (qualityChanged && asked?.key === sound?.key) || (sound && asked && !sound.label && !asked.label)
        ? C.qualityChangedConfirm
        : sound?.label ? downloadOptionsNotice.soundChanged(sound.label) : downloadOptionsNotice.soundMissing);
      return;
    }
    if (!picked && !itemMode) return;
    if (requestedPost.current !== postPickKey(activeMode, itemTiles) || (itemMode && itemTiles.some(t => t.checked && !t.identity))) {
      startAfterReadRef.current = false;
      setStartAfterRead(false);
      setAddStopped(false);
      setAddError(photoCopy.changed);
      return;
    }
    void download(queuedAfterReadRef.current);
    // Runs once per finished check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startTick, info]);

  // ---------- Waiting for a tap ----------
  if (phase === 'ask') {
    const prompt = C.readPrompt(url, hostOf(url) || url);
    return (
      <Screen title={C.title} onBack={close} scroll contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        <EmptyBlock icon={prompt.icon} title={prompt.title} body={C.readThisBody} primary={{ label: prompt.label, onPress: () => void startRead(false, null) }} />
      </Screen>
    );
  }

  // ---------- Reading ----------
  if (phase === 'updating' || phase === 'reading') {
    return (
      <Screen title={C.title} onBack={close}>
        <View style={styles.centered}>
          {phase === 'updating' ? (
            <Text style={styles.heading} accessibilityLiveRegion="polite">{videoSitesCopy.add.updating}</Text>
          ) : (
            <Text style={styles.heading} accessibilityLiveRegion="polite">{C.readingFor(url, fresh || !!errorCode || !!raw)}</Text>
          )}
          <View style={styles.loadingBar}>
            <ProgressBar indeterminate decorative />
          </View>
          <Button label={addCopy.cancel} variant="ghost" onPress={close} />
        </View>
      </Screen>
    );
  }

  // ---------- Error ----------
  // Your account for this link, by your press. In private only such a press turns it on.
  const readWithAccount = (behindForm: boolean) => {
    accountModeRef.current = 'on';
    void startRead(true, null, behindForm, behindForm, 'on');
  };
  if (phase === 'error' && errorCode && isSignInCode(errorCode)) {
    return (
      <Screen title={C.title} onBack={close} scroll>
        <SignInErrorBlock
          code={errorCode}
          details={errorDetails}
          pageUrl={url}
          privateLink={privateOpen}
          rereadsOnReturn
          onTryWithAccount={() => readWithAccount(false)}
          onRetry={() => void startRead(true, null, false, false, 'auto')}
          onClose={close}
        />
      </Screen>
    );
  }
  if (phase === 'error' || !info || (!picked && !itemMode)) {
    if (url && offersOtherApps(errorCode ?? undefined) && !privateOpen) {
      return (
        <Screen title={C.title} onBack={close}>
          <VideoReadFailed
            title={videoReadErrorTitle(errorCode, isPostLink(url), isMusicLink(url), linkKind(url) === 'page')}
            body={errorText ?? videoSiteErrorMessage(errorCode ?? undefined, null, isPostLink(url), isMusicLink(url), linkKind(url) === 'page')}
            url={url}
            onTryAgain={() => void startRead(true, null)}
            onBrowser={() => openBrowser(router, { url }, 'replace')}
          />
        </Screen>
      );
    }
    const action = videoSiteErrorAction(errorCode ?? undefined);
    const canRetry = action.primary === 'retry' || action.secondary === 'retry';
    // A private link's page opens only in a private tab: the browser's tabs are private while private browsing is on.
    const toBrowser = (action.primary === 'browser' || action.secondary === 'browser') && (!privateOpen || (!!url && videoPrefs.privateBrowsing));
    const browserButton = { label: signInCopy.openInBrowser, accessibilityLabel: BROWSER_ACTION_ACCESSIBILITY_LABEL, onPress: () => openBrowser(router, { url }, 'replace') };
    return (
      <Screen title={C.title} onBack={close} scroll contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        <EmptyBlock
          icon="warning"
          error
          title={url ? videoReadErrorTitle(errorCode, isPostLink(url), isMusicLink(url), linkKind(url) === 'page') : empty.addDownload.badLink.title}
          body={errorText ?? videoSiteErrorMessage(errorCode ?? undefined, null, isPostLink(url), isMusicLink(url), linkKind(url) === 'page')}
          primary={
            action.primary === 'update'
              ? { label: videoSitesCopy.add.updateNow, onPress: () => void updateReader() }
              : canRetry
                ? { label: C.tryAgain, onPress: () => void startRead(true, null) }
                : toBrowser
                  ? browserButton
                  : { label: C.close, onPress: close }
          }
          // A private link isn't offered to other apps, so Try again and the browser are both here.
          secondary={privateOpen && canRetry && toBrowser ? browserButton : undefined}
        />
      </Screen>
    );
  }

  const switchKinds = modeOptions(choices);
  // One kind is not a choice: a read with only one leaves the switch out.
  const switchControl =
    switchKinds.length > 1 ? (
      <SegmentedControl<DownloadMode>
        options={switchKinds.map((m) => ({ value: m, label: MODE_LABEL[m] }))}
        value={activeMode}
        onChange={switchMode}
        accessibilityLabel={C.saves}
      />
    ) : null;
  const siteName = siteDisplayName(url, info);
  // Android's picture loader always uses the normal session, so a private page's pictures are left out.
  const thumbUri = privateOpen ? null : photos.length ? (itemTiles.length === 1 ? itemTiles[0].preview : null) : info.thumbnail && /^https:\/\//i.test(info.thumbnail) ? info.thumbnail : null;
  const headImage =
    thumbUri && failedThumb !== thumbUri ? (
      <Image source={{ uri: thumbUri }} style={narrow ? styles.thumbStacked : styles.thumb} resizeMode="cover" onError={() => setFailedThumb(thumbUri)} accessibilityIgnoresInvertColors />
    ) : null;
  const destBlock = (
    <>
      <SaveToCard save={save} disabled={adding} textFont="body" />
    </>
  );
  const addErrorBlock = accountExpired ? (
    <Banner
      tone="warning"
      title={signInCopy.optionsExpired}
      body={signInCopy.optionsExpiredBody}
      actionLabel={signInCopy.optionsUse}
      onAction={() => readWithAccount(true)}
    />
  ) : addError ? (
    addStopped ? (
      <Banner
        tone="danger"
        title={empty.engineStopped.title}
        body={addError}
        actionLabel={START_ENGINE_LABEL}
        onAction={() => void restartEngine().then((ok) => { if (ok) void download(queuedAdd); })}
        actionBeside
      />
    ) : (
      <Banner tone="danger" title={downloadOptionsNotice.title} body={addError} />
    )
  ) : null;

  const accountControls = (
    <>
      {nextTime.site ? <NextTimeQuestion site={nextTime.site} onAnswer={nextTime.answer} /> : null}
      {accountSite ? (
        <ChipGroup
          label={signInCopy.optionsRow}
          options={[{ value: 'off', label: signInCopy.optionsDontUse }, { value: 'on', label: signInCopy.optionsUse }] as const}
          value={accountOn ? 'on' : 'off'}
          onChange={(next) => {
            haptic('select');
            if ((next === 'on') !== accountOn && !adding && refresh !== 'checking') {
              if (privateOpen) accountModeRef.current = next;
              setAccountOn(next === 'on');
              void startRead(true, null, true, true, next);
            }
          }}
        />
      ) : null}
    </>
  );

  // A post with photos (and maybe videos) has its own screen: a preview grid you tick, not qualities to pick.
  if (itemMode) {
    const all = activeMode === 'all';
    const single = !all && photos.length === 1 && itemCount === 1;
    const firstExt = (photoPicks[0] ?? photos[0])?.ext ?? 'jpg';
    // The tiles: every photo, and on All every video too, in their order in the post. Each one names its place
    // among its kind and carries its tick state in its screen-reader label.
    const tiles = itemTiles;
    const available = tiles.filter(t => t.selectable).length;
    const allOn = itemCount === available;
    const summary = single
      ? photoCopy.youllGetOne(photos[0].width, photos[0].height)
      : all ? photoCopy.youllGetItems(photoPicks.length, videoPicks.length) : photoCopy.youllGetSome(photoPicks.length);
    const photoCount = addCopy.photoCount(photos.length);
    const counted = videoItems.length > 0
      ? addCopy.photoAndVideoCounts({ photos: photoCount, videos: addCopy.videoCount(videoItems.length) })
      : photoCount;
    const meta = [siteName, single ? null : counted].filter(Boolean).join(' · ');
    // Two tiles a row, one when large text leaves no room for two. A change of columns needs a new list.
    const columns = narrow ? 1 : 2;
    const listHeader = (
      <View style={styles.headerBlock}>
        <View style={[styles.head, narrow && styles.headStacked]}>
          {headImage}
          <View style={narrow ? styles.headTextStacked : styles.headText}>
            <Text style={styles.title} numberOfLines={narrow ? undefined : 3}>{info.title || photoCopy.label}</Text>
            {meta ? <Text style={styles.meta}>{meta}</Text> : null}
          </View>
        </View>
        {switchControl}
        {accountControls}
        <View style={styles.labelRow}>
          <Text style={styles.label}>{single ? photoCopy.label : all ? photoCopy.itemsLabel : photoCopy.listLabel}</Text>
        </View>
        {single ? (
          <View style={styles.cards} accessibilityRole="radiogroup" accessibilityLabel={photoCopy.label}>
            <RadioCard title={photoCopy.one(photos[0].width, photos[0].height)} icon="file-image" selected onPress={() => haptic('select')} />
          </View>
        ) : (
          <View style={styles.countRow}>
            <Text style={styles.meta} accessibilityLiveRegion="polite">{photoCopy.picked(itemCount, available)}</Text>
            <Button
              label={allOn ? photoCopy.clearAll : photoCopy.pickAll}
              variant="ghost"
              disabled={adding}
              onPress={() => {
                haptic('select');
                setItemOff((off) => bulkOff(off, tiles, allOn));
              }}
            />
          </View>
        )}
      </View>
    );
    const listFooter = (
      <View style={styles.footerBlock}>
        {single || itemCount > 0 ? null : <Text style={styles.meta} accessibilityLiveRegion="polite">{all ? photoCopy.pickOneItem : photoCopy.pickOne}</Text>}
        <TextField
          label={addCopy.fileName}
          value={baseName}
          onChangeText={(t) => {
            setNameTouched(true);
            setBaseName(t);
          }}
          editable={!adding}
          mono
          multiline
          minLines={1}
          // Only the extension: the numbered names are explained under the field, and a longer suffix got cut off beside a wrapped name.
          trailing={stackExt ? undefined : <Text style={styles.ext}>{dotExt(firstExt)}</Text>}
          error={nameError ?? undefined}
          accessibilityLabel={addCopy.fileName}
        />
        {stackExt ? <Text style={styles.meta}>{addCopy.extension({ ext: dotExt(firstExt) })}</Text> : null}
        {single ? null : <Text style={styles.meta}>{all ? photoCopy.itemNamesHint : photoCopy.namesHint(firstExt)}</Text>}
        {all ? <Text style={styles.meta}>{photoCopy.allOneByOne(allQueueQuality(videoPrefs.streamQuality))}</Text> : null}
        {destBlock}
        {addErrorBlock}
      </View>
    );
    const actions = (
      <View style={[styles.footer, !pinActions && styles.footerInline]}>
        <Text style={styles.footerSize} accessibilityLiveRegion="polite">{summary}</Text>
        <ButtonPair>
          <Button
            label={C.download}
            size="lg"
            fullWidth
            loading={adding || startAfterRead}
            disabled={adding || nameProblem !== null || itemCount === 0 || save.blocked}
            onPress={() => void download()}
          />
          <Button label={addCopy.cancel} variant="secondary" size="lg" fullWidth disabled={adding} onPress={close} />
        </ButtonPair>
      </View>
    );
    return (
      <Screen title={C.title} onBack={close} edges={['top', 'left', 'right', 'bottom']}>
        <View ref={kbRef} style={[styles.fill, { paddingBottom: kbInset }]}>
          <PostGrid
            key={columns}
            columns={columns}
            fullLinks={fullLinks}
            tiles={single ? EMPTY_POST_TILES : tiles}
            header={listHeader}
            footer={pinActions ? listFooter : <>{listFooter}{actions}</>}
            disabled={adding}
            privateOpen={privateOpen}
            arriving={itemsArriving}
            onPreview={setPreview}
            onToggle={togglePostTile}
          />

          <Sheet visible={!!preview && !revoked} title={preview?.name ?? ''} onClose={() => setPreview(null)}>
            {preview?.preview && !privateOpen ? (!revoked && <EnlargedPhoto uri={preview.preview} />) : null}
          </Sheet>
          {pinActions ? actions : null}
        </View>
      </Screen>
    );
  }
  if (!picked) return null;

  // ---------- The choices ----------
  const { own, auto } = splitSubtitles(info.subtitles);
  const showSoundLanguage = info.audioTracks.length > 1;
  const audioMode = activeMode === 'audio';
  // Only AAC can be joined to the video. Audio-only downloads have their own format picker.
  const activeAudio = info.audioOptions.find((a) => a.tier === activeTier);
  const showSoundQuality = !audioMode && info.audioOptions.length > 0 && picked.audio !== null;
  const mp3Mode = audioMode && audioFormat === 'mp3';
  const outExtShown = audioMode ? (audioSave ? audioSave.ext : mp3Mode ? 'mp3' : picked.ext) : picked.ext;
  const opusNote = audioMode && ladderMode && (audioFormat === 'opus' || ((audioFormat === 'original' || audioFormat === 'best') && audioSource?.codec === 'opus'));
  const aboveKbps = mp3Mode && rung ? mp3AboveSource(rung, mp3Rate) : null;
  // The same line the Add screen shows: a picked folder is used as is, otherwise the type folder the file will land in.
  // No ladder (the sound is taken out of a video): the MP3's size is an estimate from the length, "—" when unknown.
  const mp3Est = mp3Mode && !ladderMode ? rungEstimate({ kbps: null, lossless: false, sources: [], best: true, smallest: true }, 'mp3', mp3Rate, durationSec).bytes : null;
  const shownPicked = mp3Mode && !ladderMode ? { ...picked, estBytes: mp3Est, sizeExact: false } : picked;
  const mobileNote = mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, shownPicked.estBytes, shownPicked.sizeExact);
  // Best quality is shown as the file it turns out to be ("Opus audio", "M4A audio", "Original audio (FLAC)").
  const shownFormat: AudioFormatPref = audioSource ? resolvedFormat(audioSource, audioFormat) : audioFormat;
  const audioRate = mp3Mode
    ? mp3Rate === 'variable' ? addCopy.mp3Variable : addCopy.bitrate({ rate: mp3Rate })
    : rung?.lossless ? addCopy.lossless : audioSource?.kbps ? addCopy.bitrate({ rate: audioSource.kbps }) : null;
  const summary = youllGet({
    mode: activeMode,
    picked: shownPicked,
    soundLanguage: showSoundLanguage && track ? soundLanguageName(track) : null,
    videoAudioKbps: showSoundQuality ? activeAudio?.abrKbps : null,
    audio: audioMode ? { format: shownFormat, rate: audioRate, container: shownFormat === 'original' ? containerName(outExtShown) : null } : undefined,
    subtitleCount: subsOn && info.subtitles.length > 0 ? subLangs.length : 0,
  });
  const meta = [siteName, info.durationSec ? clockText(info.durationSec) : null].filter(Boolean).join(' · ');
  const blocked = adding || doesntFit || nameProblem !== null || needsLanguage || save.blocked;
  const actions = (
      <View style={[styles.footer, !pinActions && styles.footerInline]}>
        <Text style={styles.footerSize} accessibilityLiveRegion="polite">{!audioMode && picked.audio ? summary : `${C.youllGet} ${summary}`}</Text>
        {/* A batch of photos or a whole post goes through the playlist queue, which has its own list. A full phone still
            allows this: it downloads nothing. */}
        {itemMode || kbInset > 0 ? null : (
          <Button label={queueCopy.addToQueue} variant="secondary" size="lg" fullWidth loading={(adding || startAfterRead) && queuedAdd} disabled={((adding || startAfterRead) && !queuedAdd) || nameProblem !== null || needsLanguage || save.blocked} onPress={() => void download(true)} />
        )}
        <ButtonPair>
          <MorphButton label={C.download} morphed={(adding || startAfterRead) && !queuedAdd} disabled={blocked || ((adding || startAfterRead) && queuedAdd)} onPress={() => void download()} />
          <Button label={addCopy.cancel} variant="secondary" size="lg" fullWidth disabled={adding} onPress={close} />
        </ButtonPair>
      </View>
  );
  return (
    <Screen title={C.title} onBack={close} edges={['top', 'left', 'right', 'bottom']}>
      <View ref={kbRef} style={[styles.fill, { paddingBottom: kbInset }]}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={[styles.head, narrow && styles.headStacked]}>
          {headImage}
          <View style={narrow ? styles.headTextStacked : styles.headText}>
            <Text style={styles.title} numberOfLines={narrow ? undefined : 3}>{info.title || picked.label}</Text>
            {meta ? <Text style={styles.meta}>{meta}</Text> : null}
          </View>
        </View>

        {spotlight && !privateOpen ? <SpotlightNotice url={url} page={spotlight} sound={audioMode} /> : null}
        {accountControls}
        {refresh === 'checking' ? <Banner tone="info" title={C.readingFor(url, true)} /> : null}

        {switchControl}

        {audioMode ? (
          <>
            <ChipGroup
              label={audioCopy.format}
              caption={formatFallback ?? undefined}
              options={formats.map((value) => ({ value, label: audioCopy.formats[value] }))}
              value={audioFormat}
              onChange={(next) => {
                haptic('select');
                setFormatPick(next);
              }}
            />
            {mp3Mode ? (
              <ChipGroup
                label={audioCopy.mp3Bitrate}
                caption={aboveKbps !== null ? audioCopy.mp3Above(aboveKbps) : undefined}
                options={MP3_BITRATES.map((value) => ({ value, label: audioCopy.mp3Rates[value] }))}
                value={mp3Rate}
                onChange={(next) => {
                  haptic('select');
                  setMp3Pick(next);
                }}
              />
            ) : null}
            {opusNote ? <Text style={styles.meta}>{OPUS_NOTE}</Text> : null}
          </>
        ) : null}

        <View style={styles.labelRow}>
          <Text style={styles.label}>{audioMode ? (ladderMode ? audioCopy.sourceQuality : C.audio) : C.video}</Text>
        </View>
        <View style={styles.cards} accessibilityRole="radiogroup" accessibilityLabel={audioMode ? (ladderMode ? audioCopy.sourceQuality : C.audio) : C.video}>
          {audioMode && ladderMode
            ? ladder.map((r) => (
                <RadioCard
                  key={`${r.lossless ? 'lossless' : 'kbps'}-${r.kbps ?? 'none'}`}
                  title={rungLabel(r, audioFormat, mp3Rate, durationSec)}
                  icon="file-audio"
                  selected={r === rung}
                  onPress={() => {
                    haptic('select');
                    setRungPick({ kbps: r.kbps, lossless: r.lossless });
                  }}
                />
              ))
            : (audioMode ? [picked] : videoRows).map((o) => (
                <RadioCard
                  key={optionKey(o)}
                  title={mp3Mode ? mp3RowLabel(mp3Est) : o.label}
                  description={!audioMode && o.wontPlay ? C.wontPlay : ''}
                  icon={o.audioOnly ? 'file-audio' : 'file-video'}
                  selected={optionKey(o) === optionKey(picked)}
                  onPress={() => pickOption(o)}
                />
              ))}
        </View>

        {showSoundLanguage || showSoundQuality ? <Text style={styles.label}>{C.sound}</Text> : null}
        {showSoundLanguage && track ? (
          <ListRow title={C.soundLanguage} value={soundLanguageLabel(track)} onPress={() => setLangOpen(true)} />
        ) : null}
        {showSoundQuality ? (
          <ChipGroup
            label={C.soundQuality}
            caption={C.audioChoices(formats.includes('opus'))}
            options={info.audioOptions.map((a) => ({ value: soundChoice(a), label: a.label }))}
            value={activeAudio ? soundChoice(activeAudio) : null}
            onChange={(next) => {
              haptic('select');
              setTier(next);
            }}
          />
        ) : null}

        {info.subtitles.length > 0 && !audioMode ? (
          <>
            <Text style={styles.label}>{C.subtitles}</Text>
            <ListRow
              title={C.saveSubtitles}
              subtitle={C.saveSubtitlesBody}
              accessory={<Toggle value={subsOn} onValueChange={setSubsOn} accessibilityLabel={C.saveSubtitles} disabled={adding} />}
            />
            {subsOn ? <ListRow title={C.languages} value={subtitleSummary(subLangs)} onPress={() => setSubsOpen(true)} /> : null}
            {needsLanguage ? <Text style={styles.meta} accessibilityLiveRegion="polite">{C.pickLanguage}</Text> : null}
          </>
        ) : null}

        <TextField
          label={addCopy.fileName}
          value={baseName}
          onChangeText={(t) => {
            setNameTouched(true);
            setBaseName(t);
          }}
          editable={!adding}
          mono
          multiline
          minLines={1}
          trailing={stackExt ? undefined : <Text style={styles.ext}>{dotExt(outExtShown)}</Text>}
          error={nameError ?? undefined}
          accessibilityLabel={addCopy.fileName}
        />
        {stackExt ? <Text style={styles.meta}>{addCopy.extension({ ext: dotExt(outExtShown) })}</Text> : null}
        {destBlock}

        {mobileNote ? <Banner tone="info" title={mobileNote} /> : null}
        <NoSpaceBanner admission={space} />
        {addErrorBlock}
        {pinActions ? null : actions}
      </ScrollView>

      {pinActions ? actions : null}
      </View>

      <Sheet visible={langOpen} onClose={() => setLangOpen(false)} title={C.soundLanguage}>
        {info.audioTracks.map((t) => (
          <ListRow
            key={t.key}
            title={soundLanguageName(t)}
            subtitle={soundLanguageTag(t) ?? undefined}
            selected={t.key === info.trackKey}
            onPress={() => pickLanguage(t.key)}
          />
        ))}
      </Sheet>

      <Sheet visible={subsOpen} onClose={() => setSubsOpen(false)} title={C.subtitleLanguages} subtitle={C.subtitleLanguagesBody}>
        {own.map((s) => (
          <SubtitleRow key={s.language} language={s.language} checked={subLangs.includes(s.language)} onChange={toggleSubtitle} styles={styles} />
        ))}
        {auto.length > 0 ? <Text style={styles.label}>{C.madeAutomatically}</Text> : null}
        {auto.map((s) => (
          <SubtitleRow key={s.language} language={s.language} note={C.madeAutomaticallyBody} checked={subLangs.includes(s.language)} onChange={toggleSubtitle} styles={styles} />
        ))}
        <Button label={C.done} size="lg" fullWidth onPress={() => setSubsOpen(false)} />
      </Sheet>
    </Screen>
  );
}

const POST_VIEWABILITY = { itemVisiblePercentThreshold: 1 };
type PictureRequest = PostItemTile & { full?: true };

/** A failed load stays visible until dismissal. A new press mounts a fresh request. */
function EnlargedPhoto({ uri }: { uri: string }) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const [phase, setPhase] = useState<'loading' | 'shown' | 'failed'>('loading');
  return (
    <View style={styles.enlarged}>
      {phase !== 'failed' ? (
        <Image
          source={{ uri }}
          style={styles.tileImage}
          resizeMode="contain"
          resizeMethod="resize"
          onLoad={() => setPhase('shown')}
          onError={() => setPhase('failed')}
          accessible={false}
        />
      ) : null}
      {phase !== 'shown' ? (
        <Text accessibilityLiveRegion="polite" style={styles.pictureStatus}>
          {phase === 'loading' ? photoCopy.loadingPhoto : photoCopy.loadFailed}
        </Text>
      ) : null}
    </View>
  );
}

const EMPTY_POST_TILES: PostItemTile[] = [];
const postTileKey = (tile: PostItemTile) => `${tile.kind}-${tile.position}`;

/** Viewport changes belong to the grid, so scrolling leaves the rest of Download options alone. */
function PostGrid({ columns, fullLinks, tiles, header, footer, disabled, privateOpen, arriving, onPreview, onToggle }: {
  columns: number;
  fullLinks: ReadonlyMap<number, string>;
  tiles: PostItemTile[];
  header: React.ReactElement;
  footer: React.ReactElement;
  disabled: boolean;
  privateOpen: boolean;
  arriving: () => boolean;
  onPreview: (tile: PictureRequest) => void;
  onToggle: (position: number, next: boolean) => void;
}) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const [visibleItems, setVisibleItems] = useState<Set<number>>(() => new Set());
  const showItems = useCallback(({ viewableItems }: { viewableItems: { item: PostItemTile }[] }) => {
    const next = new Set(viewableItems.map(({ item }) => item.position));
    setVisibleItems((previous) => next.size === previous.size && [...next].every((position) => previous.has(position)) ? previous : next);
  }, []);
  const renderTile = useCallback(({ item, index }: { item: PostItemTile; index: number }) => (
    <View style={[styles.tileCell, columns > 1 && styles.tileCellHalf]}>
      <ArrivalSlide index={arriving() ? index : undefined}>
        <PostTile
          tile={item}
          fullUrl={fullLinks.get(item.position)}
          visible={visibleItems.has(item.position)}
          privateOpen={privateOpen}
          disabled={disabled}
          onPreview={onPreview}
          onToggle={onToggle}
        />
      </ArrivalSlide>
    </View>
  ), [arriving, columns, disabled, fullLinks, onPreview, onToggle, privateOpen, styles, visibleItems]);
  return (
    <FlatList
      data={tiles}
      keyExtractor={postTileKey}
      numColumns={columns}
      columnWrapperStyle={columns > 1 ? styles.gridRow : undefined}
      contentContainerStyle={styles.gridContent}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      keyboardShouldPersistTaps="handled"
      // FlatList prepares rows ahead of the viewport. Only visible rows request images.
      onViewableItemsChanged={showItems}
      viewabilityConfig={POST_VIEWABILITY}
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={5}
      renderItem={renderTile}
    />
  );
}

/** Keep inspection separate from the checkbox so opening a picture never changes the queue. */
const PostTile = memo(function PostTile({ tile, fullUrl, visible, privateOpen, disabled, onToggle, onPreview }: {
  visible: boolean;
  fullUrl?: string;
  tile: PostItemTile;
  privateOpen: boolean;
  disabled: boolean;
  onToggle: (position: number, next: boolean) => void;
  onPreview: (tile: PictureRequest) => void;
}) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [failed, setFailed] = useState<string | null>(null);
  const uri = privateOpen || tile.preview === failed ? null : tile.preview;
  const [failedOriginal, setFailedOriginal] = useState<string | null>(null);
  useEffect(() => {
    if (!fullUrl) setFailedOriginal(null);
  }, [fullUrl]);
  const original = !uri && tile.kind === 'photo' && !privateOpen ? fullUrl : undefined;
  const picture = tilePicture(visible, uri, original, failedOriginal);
  return (
    <View style={[styles.tile, tile.checked && styles.tileOn]}>
      <PressableScale
        key={picture ?? undefined}
        style={styles.tilePicture}
        disabled={disabled || !picture}
        accessibilityRole="button"
        accessibilityLabel={picture ? photoCopy.enlarge(tile.name) : photoCopy.noPreview}
        onPress={() => onPreview(original ? { ...tile, preview: original, full: true } : tile)}
      >
        {picture ? (
          <Image
            source={{ uri: picture }}
            style={styles.tileImage}
            resizeMode="cover"
            resizeMethod="resize"
            onError={() => uri ? setFailed(uri) : setFailedOriginal(picture)}
            accessibilityIgnoresInvertColors
            accessible={false}
          />
        ) : null}
        {visible && !picture && tile.kind === 'photo' ? <Text style={styles.tileDetail}>{photoCopy.noPreview}</Text> : null}
        {tile.kind === 'video' ? (
          <View style={styles.tilePlay} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={styles.tilePlayBadge}>
              <PixelIcon name="play" size={24} color={colors.onAccent} />
            </View>
          </View>
        ) : null}
      </PressableScale>
      <PressableScale
        onPress={() => onToggle(tile.position, !tile.checked)}
        disabled={disabled || !tile.selectable}
        haptic="select"
        accessibilityRole="checkbox"
        accessibilityLabel={tile.label}
        accessibilityState={{ checked: tile.checked, disabled: disabled || !tile.selectable }}
        style={styles.tileText}
      >
        <View style={[styles.tileTick, tile.checked ? styles.tileTickOn : styles.tileTickOff]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {tile.checked ? <PixelIcon name="check" size={16} color={colors.onAccent} /> : null}
        </View>
        <Text style={styles.tileName}>{tile.name}</Text>
        <Text style={styles.tileDetail}>{tile.detail}</Text>
      </PressableScale>
    </View>
  );
});

function SubtitleRow({ language, note, checked, onChange, styles }: {
  language: string;
  note?: string;
  checked: boolean;
  onChange: (language: string, on: boolean) => void;
  styles: ReturnType<typeof makeStyles>;
}) {
  const name = languageName(language) || language;
  return (
    <SelectionRow
      checked={checked}
      onChange={(on) => onChange(language, on)}
      accessibilityLabel={note ? `${name}, ${note}` : name}
      title={name}
      subtitle={note}
      style={styles.subRow}
      contentStyle={styles.subRowContent}
    />
  );
}

const makeStyles = perTheme((c: ThemeColors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    content: { padding: spacing.lg, gap: spacing.md },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xxxl },
    heading: { ...type.bodyStrong, fontSize: type.size.xl, color: c.text, textAlign: 'center' },
    loadingBar: { width: '70%' },
    head: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    headStacked: { flexDirection: 'column', alignItems: 'flex-start' },
    thumb: { width: 96, height: 54, borderRadius: radius.sm, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    thumbStacked: { width: '100%', aspectRatio: 16 / 9, borderRadius: radius.md, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    headText: { flex: 1, gap: spacing.xs },
    headTextStacked: { alignSelf: 'stretch', gap: spacing.xs },
    title: { ...type.bodyStrong, fontSize: type.size.md, color: c.text },
    meta: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: spacing.sm },
    label: { ...type.bodyStrong, fontSize: type.size.sm, color: c.textMuted, marginTop: spacing.sm },
    cards: { gap: spacing.sm },
    ext: { ...type.mono, fontSize: type.size.lg, color: c.textMuted },
    footer: { padding: spacing.lg, gap: spacing.sm, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.bg },
    footerInline: { paddingHorizontal: 0, paddingBottom: 0, borderTopWidth: 0 },
    footerSize: { ...type.body, fontSize: type.size.sm, color: c.textMuted, textAlign: 'center' },
    subRow: { borderRadius: radius.md, overflow: 'hidden' },
    subRowContent: { paddingHorizontal: spacing.md },
    // The post's preview grid.
    gridContent: { padding: spacing.lg },
    gridRow: { gap: spacing.md },
    headerBlock: { gap: spacing.md, marginBottom: spacing.md },
    footerBlock: { gap: spacing.md, marginTop: spacing.md },
    tileCell: { flex: 1, marginBottom: spacing.md },
    tileCellHalf: { maxWidth: '50%' },
    tile: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.lg,
      overflow: 'hidden',
    },
    tileOn: { borderColor: c.accent, backgroundColor: alpha(c.accent, 0.08) },
    tilePicture: { alignItems: 'center', justifyContent: 'center', width: '100%', aspectRatio: 4 / 3, backgroundColor: c.bg },
    tileImage: { width: '100%', height: '100%' },
    enlarged: { width: '100%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
    pictureStatus: { ...type.body, position: 'absolute', textAlign: 'center', color: c.text },
    tileTick: { width: 24, height: 24, borderRadius: radius.sm, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    tileTickOn: { backgroundColor: c.accent, borderColor: c.accent },
    tileTickOff: { backgroundColor: c.overlay, borderColor: c.borderStrong },
    tilePlay: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
    tilePlayBadge: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' },
    tileText: { padding: spacing.md, gap: spacing.xs },
    tileName: { ...type.bodyStrong, fontSize: type.size.md, color: c.text },
    tileDetail: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
  }));
