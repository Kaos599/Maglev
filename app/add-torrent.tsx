import React, { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { engineText } from '../utils/engineText';
import { privateFileHash, privateMagnet } from '../utils/search/magnet';
import { noteMagnetSource } from '../utils/search/addedFrom';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useIsFocused, useNavigation, useRoute, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File as FsFile } from 'expo-file-system';
import { getCookies, getDownloadCookies, maglevEngine, isDownloadLink, infoHashToMagnet, parseSource, type DebridService, type FilePriority, type Metadata, type MetadataFile } from 'maglev-engine';
import { useTheme } from '../context/ThemeContext';
import { newestEngineRows, useEngineActions, useEngineFact, useEngineState, type EngineTelemetryValue } from '../context/EngineContext';
import { ThemeColors, spacing, type } from '../constants/theme';
import { formatBytes } from '../constants/format';
import { haptic } from '../constants/haptics';
import { Banner, Button, ButtonPair, EDGES_NO_BOTTOM, EmptyBlock, MorphButton, Screen, TextField, useBottomBarPadding, useMorphSettle, type TextFieldRef } from '../components/ui';
import { ResolveProgress } from '../components/add/ResolveProgress';
import { AddFileRow } from '../components/add/AddFileRow';
import { FolderRow, folderLine, folderSpoken } from '../components/files/FolderRow';
import { UpRow } from '../components/files/UpRow';
import { useFileBrowser } from '../components/files/useFileBrowser';
import { dirName, tickState, tickTotals, toggleFiles, type DirNode, type FileRow, type TickState } from '../utils/fileTree';
import { SaveToCard } from '../components/add/SaveToCard';
import { useSaveTo } from '../components/add/useSaveTo';
import { saveOptions } from '../utils/saveChoice';
import { SelectionCard } from '../components/add/SelectionCard';
import { DebridChoice, type DebridStatus } from '../components/add/DebridChoice';
import { Card } from '../components/settings/SettingsParts';
import { PrioritySheet } from '../components/detail/PrioritySheet';
import { admissionSpace, admit, cardOwedOf, pendingNeedOf, pendingOnDrive, tooBigForCard, type AdmissionOutcome } from '../utils/admission';
import { useFreeSpace, useSpaceRecheck } from '../utils/useDownloadAdmission';
import { fitsWithoutFile, roomBytes, untickBiggestUntilFits } from '../utils/addSpace';
import { takePrefetchedMetadata, waitForPrefetchCancellation } from '../components/search/metadataCache';
import { buildDownloadHeaders } from '../components/browser/downloadHeaders';
import { pageUrlOption } from '../components/browser/pageUrlOption';
import { cachedTorrentSource, removeCachedTorrent } from '../components/browser/torrentFile';
import { MOBILE_DATA_TITLE, quickShareCopy, queueCopy, torrentLinkCopy, addMenu, addTorrentFilterCopy, banners, folderViewCopy, linkBatchCopy, empty, mobileDataLine, notices, recognisedCopy, watchCopy } from '../constants/copy';
import { recognisedLink } from '../utils/linkRecognised';
import { providerMap } from '../components/search/meta';
import { getSearchPrefs } from '../utils/prefs/search';
import { statsOption } from '../utils/stats/tag';
import { riskyNotice } from '../utils/watch/logic';
import { largestSelectedFileName } from '../utils/sortDestination';
import { sortByTypeCopy } from '../constants/copy';
import { queuedNotice } from '../utils/queueNotice';
import { useSettings } from '../context/SettingsContext';
import { settingsStore } from '../modules/maglev-engine/src/MaglevSettingsStore';
import { fileKind } from '../utils/fileKind';
import { MAX_TEXT_BYTES, extractLinks } from '../utils/linkBatch';
import { useLinkParams } from '../utils/useLinkParams';
import { useLeaveScreen } from '../utils/useLeaveScreen';
import { joinLinks } from '../modules/maglev-engine/src/linkText';
import { putLinkBatch } from '../utils/linkBatchHandoff';
import { SubtitlesAutoRow, useSubtitlesAuto } from '../components/search/SubtitlesAutoRow';
import { askSubtitles, markNotThisOne } from '../utils/subtitles/requests';
import { buildAsk } from '../utils/addedTray';
import { useKeyboardInset } from '../components/assistant/useKeyboardInset';
import { START_ENGINE_LABEL, addErrorNotice, addErrorSnackbar, engineStoppedBody, isEngineStopped } from '../utils/addErrorNotice';
import { debridAddCopy as debridCopy } from '../constants/debridAddCopy';
import { DEBRID_NAMES, debridErrorCopy, isDebridCode } from '../utils/debridCopy';
import { accountCheckProblem, DEBRID_SERVICES, isFreeTorBox, sheetSubtitle, useDebridAccounts, usableServices } from '../utils/debridAccounts';
import { checkOutcome, debridOn as debridSwitchOn, effectiveDefault, magnetName, magnetWaitsOn, metadataFromCheck, onlyFilesFor, startingChoice, unusableDefault, type DownloadChoice } from '../utils/debridAdd';
import { addCopy } from '../constants/addCopy.ts';
import { joinList } from '../constants/joinedListCopy.ts';

const fileFilterCopy = addTorrentFilterCopy;
const NO_FILES: readonly MetadataFile[] = [];

/** The add flow states. */
type Phase = 'input' | 'validating' | 'invalid' | 'resolving' | 'timeout' | 'error' | 'duplicate' | 'preview' | 'adding' | 'added' | 'debrid';

/** What a debrid service said about the magnet on this screen. `ready` with a file list shows the usual preview. */
interface DebridView {
  service: DebridService;
  /** `blocked`: the saved default service can't be used now, and the source waits for the user's pick. */
  state: 'checking' | 'ready' | 'notThere' | 'failed' | 'willCheck' | 'fileOnly' | 'filePreview' | 'blocked';
}

/** Asked when it matters, of the rows at that moment: the torrent can land in Transfers while its files are being read. */
const inTransfers = (infoHash: string | null) => newestEngineRows().telemetry.torrents.some((t) => t.id === infoHash);

const RESOLVE_TIMEOUT_MS = 60_000;
const INVALID_TEXT = addCopy.invalidTorrentLink;
/** Android hands VIEW intents over as file:// or content:// URIs; Kotlin reads both. */
const LOCAL_SOURCE = /^(file|content):\/\//i;
/** The same file with its scheme stripped on the way in: an absolute path ending in .torrent. */
const BARE_TORRENT_PATH = /^\/[^?#]*\.torrent$/i;
// Only the hash and an optional name. A supplied tracker, file or privacy marker rules out this advice.
const HASH_ONLY_MAGNET = /^magnet:\?xt=urn:btih:[a-z0-9]+(?:&dn=[^&]*)?$/i;

type AddTorrentParams = { source?: string; uri?: string; magnet?: string; risky?: string; multiple?: string; from?: string; repick?: string };

export default function AddTorrentScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const router = useRouter();
  const barPadding = useBottomBarPadding();
  // Edge-to-edge Android does not resize for the keyboard, so lift the action bar by what the keyboard covers.
  const { ref: kbRef, inset: kbInset } = useKeyboardInset();
  const listRef = useRef<FlatList>(null);
  const revealBar = useCallback((y: number) => listRef.current?.scrollToOffset({ offset: y, animated: false }), []);
  const params = useLinkParams<AddTorrentParams>();
  const route = useRoute();
  const focused = useIsFocused();
  const processedRouteParams = useRef(route.params);
  const repickQueue = params.repick === 'queue';
  const { startDownload, addTorrent, showNotice, restartEngine } = useEngineActions();
  const { onMeteredNetwork } = useEngineState();
  const { settings } = useSettings();
  const risky = useMemo(() => (params.risky ? riskyNotice(params.risky, providerMap(getSearchPrefs())) : null), [params.risky]);

  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>('input');
  const [message, setMessage] = useState<string | null>(null);
  const [meta, setMeta] = useState<Metadata | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [dupId, setDupId] = useState<string | null>(null);
  /** The duplicate is a job already on a service, not a torrent in Maglev. */
  const [dupIsJob, setDupIsJob] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  /** The add failed because the engine is stopped: the banner offers "Start engine" and retries `lastAdd`. */
  const [addStopped, setAddStopped] = useState(false);
  /** The last add was Add to queue, so that button shows the wait and not Start download. */
  const [queuedAdd, setQueuedAdd] = useState(false);
  // The engine could not open the file another app handed over (FILE_UNREADABLE), so Retry would fail the same way.
  const [fileUnreadable, setFileUnreadable] = useState(false);
  const lastAdd = useRef<(() => void) | null>(null);
  /** The newest doAdd and startNow, so a retry sends the folder and files on screen, not the ones of the failed try. */
  const latestAdd = useRef<{ doAdd: (onlyAll: boolean, queued?: boolean, repairHash?: string) => Promise<void>; startNow: () => Promise<void> }>({ doAdd: async () => {}, startNow: async () => {} });
  const [previewFolder, setPreviewFolder] = useState<string | null>(null);
  /** Files marked "Download first". Skip is an unchecked file. */
  const [firsts, setFirsts] = useState<Set<number>>(new Set());
  const [prioIndex, setPrioIndex] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  /** Start now: `asked` while the read is being stopped, `sent` from the moment the add is out. */
  const startingRef = useRef<false | 'asked' | 'sent'>(false);
  const startAttempt = useRef(0);
  // Folders, search, Show chip and sort of the file list. It looks at the torrent's files once they are in.
  const browser = useFileBrowser(meta?.files ?? NO_FILES);
  const { reset: resetBrowser } = browser;
  // The Subtitles row, for a torrent with a video among the chosen files.
  const videoFiles = useMemo(
    () => (meta ? meta.files.filter((f) => selected.has(f.index) && fileKind(f.path) === 'video') : []),
    [meta, selected],
  );
  const subs = useSubtitlesAuto(videoFiles.length > 0);

  // "Download with": the services that can be chosen, what was chosen, and what the service said about this magnet.
  const { accounts, loaded: accountsLoaded, failed: accountsFailed, reload: reloadAccounts } = useDebridAccounts();
  // With "Use debrid" off nothing is offered and the default reads as direct, so this screen is the one it always was.
  const debridEnabled = debridSwitchOn(settings.debrid);
  const defaultWith = effectiveDefault(settings.debrid);
  const usable = useMemo(() => (debridEnabled ? usableServices(accounts) : []), [accounts, debridEnabled]);
  const sheetSubs = useMemo(() => {
    const out: Partial<Record<DebridService, string>> = {};
    for (const a of accounts) out[a.service] = sheetSubtitle(a);
    return out;
  }, [accounts]);
  /**
   * The saved default names a service that can't be used now (signed out, or the accounts could not be read). A magnet is
   * then never read from peers on the user's behalf: the screen says why and waits for "Sign in" or "Download directly".
   */
  const blocked = accountsLoaded ? unusableDefault(defaultWith, accounts, accountsFailed, DEBRID_SERVICES) : null;
  /** The user picked where this downloads (a chip, or "Download directly"): from then on their pick stands. */
  const pickedRef = useRef(false);
  /** A submit made before the accounts were known, run once they are. */
  const pendingRef = useRef<{ raw: string; fromFile: boolean } | null>(null);
  const [choice, setChoice] = useState<DownloadChoice>('maglev');
  /** The setting is applied once, when the accounts are known; after that only the user changes the choice. */
  const [choiceReady, setChoiceReady] = useState(false);
  const [debridView, setDebridView] = useState<DebridView | null>(null);
  const debridOn = debridView?.state === 'ready' || debridView?.state === 'filePreview';
  /** True while the file list is the service's: its sizes may be missing. */
  const [sizesKnown, setSizesKnown] = useState(true);
  const [sending, setSending] = useState(false);
  const largestFile = useMemo(
    () => (meta ? largestSelectedFileName(meta.files, selected, (i) => meta.files[i].index) : null),
    [meta, selected],
  );
  // Where this torrent goes. The card shows it and the add sends exactly that (`save.target`). A torrent sent to a debrid
  // service takes a folder and nothing else, so the card then offers only the folders and what the settings give.
  const save = useSaveTo({
    detectedFolder: previewFolder,
    torrentSubfolder: meta && meta.files.length > 1 ? meta.name : null,
    largestFileName: largestFile,
    followSettings: debridOn,
  });
  // The callbacks below outlive a render (a retry after "Start engine"), so they read the newest choice through this.
  const saveRef = useRef(save);
  saveRef.current = save;
  // A pick is for one torrent: the next one entered here starts from the settings again.
  const resetSave = save.select;
  useEffect(() => {
    if (phase === 'input') resetSave(null);
  }, [phase, resetSave]);
  const settleMorph = useMorphSettle();
  // autoFocus runs while the screen is still sliding in, and Android then focuses the field without raising the
  // keyboard. Focus by ref once the transition ends; the timer covers a transition that reports no end.
  const linkRef = useRef<TextFieldRef>(null);
  const navigation = useNavigation();
  const focusOnArrival = !!params.multiple;
  useEffect(() => {
    if (!focusOnArrival) return;
    const focus = () => linkRef.current?.focus();
    const off = navigation.addListener('transitionEnd' as never, focus);
    const timer = setTimeout(focus, 450);
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [navigation, focusOnArrival]);
  // Set once the person leaves, so a finished button settle does not navigate afterwards.
  const leftRef = useRef(false);
  useLayoutEffect(() => {
    leftRef.current = false;
    return () => {
      leftRef.current = true;
    };
  }, []);
  // A choice that is no longer possible (signed out, disconnected) reads as Maglev.
  const effChoice: DownloadChoice = choice !== 'maglev' && !usable.includes(choice) ? 'maglev' : choice;
  const chosenService: DebridService | null = effChoice && effChoice !== 'maglev' ? effChoice : null;
  // Read again whenever the screen is in front: coming back from signing in must see the new state.
  useFocusEffect(
    useCallback(() => {
      void reloadAccounts();
    }, [reloadAccounts]),
  );
  useEffect(() => {
    if (!accountsLoaded || choiceReady) return;
    setChoice(startingChoice(defaultWith, usable));
    setChoiceReady(true);
  }, [accountsLoaded, choiceReady, defaultWith, usable]);

  /** The string handed to the engine: a magnet, a URL, or a cached .torrent path. */
  const sourceRef = useRef<string>('');
  const fromFileRef = useRef(false);
  const token = useRef(0);

  // A .torrent the browser read into the cache is only there for this screen: removed when it closes, added or not.
  // Only files the browser itself made are kept here (removeCachedTorrent refuses any other path), so a link from
  // outside the app cannot get a file deleted.
  const tempTorrents = useRef<Set<string>>(new Set());
  const rawSource = params.source ? cachedTorrentSource(params.source) : undefined;
  if (params.source && rawSource) tempTorrents.current.add(params.source);
  // Opened by Android's share or open-with and still on the link that came in: Stats files it under "Shared to Maglev".
  const shareStats = () =>
    params.from === 'share' && sourceRef.current === (params.source || params.uri || params.magnet || '').trim() ? statsOption({ via: 'share' }) : {};
  useEffect(
    () => () => {
      tempTorrents.current.forEach((p) => removeCachedTorrent(p));
    },
    [],
  );
  const [savingRaw, setSavingRaw] = useState(false);
  const canSaveRaw = !!rawSource;
  /** Keeps the .torrent itself: the browser's link goes to Transfers as a plain download. */
  const saveRawTorrent = async () => {
    if (!rawSource || savingRaw) return;
    haptic('tap');
    setSavingRaw(true);
    try {
      const headers = await buildDownloadHeaders(
        rawSource,
        getCookies,
        { jarFor: getDownloadCookies },
      );
      const res = await startDownload(rawSource.url, { headers, ...(rawSource.isPrivate ? { privateTab: true } : pageUrlOption(rawSource.pageUrl)) });
      if (res.ok) {
        haptic('commit');
        showNotice({ message: torrentLinkCopy.saved }, 4000);
      } else if (res.code === 'DUPLICATE') {
        showNotice({ message: torrentLinkCopy.alreadySaved }, 4000);
      } else {
        haptic('fail');
        showNotice({ message: torrentLinkCopy.saveFailed }, 4000);
      }
    } catch {
      showNotice({ message: torrentLinkCopy.saveFailed }, 4000);
    } finally {
      setSavingRaw(false);
    }
  };

  // Invalidate pending Start now work on blur or a new source, even if focus returns immediately. An add that is out
  // can't be taken back: on blur its button stays off, and its answer closes the screen.
  const invalidateStart = useCallback(() => {
    startAttempt.current++;
    if (startingRef.current) {
      startingRef.current = false;
      setStarting(false);
    }
  }, []);

  useLayoutEffect(() => {
    if (startingRef.current !== 'sent' && (!focused || startingRef.current)) invalidateStart();
    return () => {
      // Expo can hide the Activity and tear down its effects without rendering an unfocused screen.
      startAttempt.current++;
    };
  }, [focused, invalidateStart]);

  // The stack can commit a different route or source before our source effect runs.
  const ownsAddRoute = useCallback(() => {
    if (leftRef.current || !navigation.isFocused()) return false;
    const state = navigation.getState();
    const active = state?.routes[state.index];
    if (active?.key !== route.key) return false;
    const live = active.params as AddTorrentParams | undefined;
    const processed = processedRouteParams.current as AddTorrentParams | undefined;
    return (live?.source || live?.uri || live?.magnet) === (processed?.source || processed?.uri || processed?.magnet) &&
      live?.repick === processed?.repick && live?.from === processed?.from;
  }, [navigation, route.key]);

  const { leave: leaveScreen, inFront } = useLeaveScreen();
  /** The way out. A link may be on its way to this screen; when it stays for that one it is not left after all. */
  const goAway = useCallback((go: () => void) => leaveScreen(go, () => { leftRef.current = false; }), [leaveScreen]);
  /** Ends what this screen was doing. Going away is `goAway`'s to do. */
  const leave = useCallback(() => {
    if (leftRef.current) return false;
    leftRef.current = true;
    token.current++;
    lastAdd.current = null;
    return true;
  }, []);

  /** Says that an add failed when this screen can't: another link has taken it, or the person has left it. */
  const sayAddFailed = useCallback((e: unknown) => showNotice(...addErrorSnackbar(addErrorNotice(e).notice)), [showNotice]);

  const close = useCallback(() => {
    if (!leave()) return;
    goAway(() => {
      if (router.canGoBack()) router.back();
      else router.replace('/');
    });
  }, [leave, goAway, router]);

  const finishAdded = useCallback(
    (id: string) => {
      if (!leave()) return;
      setPhase('added');
      haptic('commit');
      goAway(() => router.replace({ pathname: '/torrent/[id]', params: { id } }));
    },
    [leave, goAway, router],
  );

  const showDuplicate = useCallback((id: string | null, isJob = false) => {
    setDupId(id);
    setDupIsJob(isJob);
    setPhase('duplicate');
  }, []);

  /** Sends the source to the service and closes. A refusal stays on screen with a way out. */
  const sendDebrid = useCallback(
    async (source: string, service: DebridService, approved: boolean, onlyFiles?: string[], expectedTorrentFileDigest?: string) => {
      if (privateMagnet(source)) return;
      if (leftRef.current) return;
      lastAdd.current = () => void sendDebrid(source, service, approved, onlyFiles, expectedTorrentFileDigest);
      setAddError(null);
      setAddStopped(false);
      setSending(true);
      // The card as it was at the tap: a link that comes in meanwhile puts its own folder in it.
      const keep = saveRef.current;
      const mine = token.current;
      const own = () => !leftRef.current && mine === token.current;
      let res;
      try {
        res = await maglevEngine.addDebridTorrent(source, {
          service,
          approved,
          ...(onlyFiles ? { onlyFiles } : {}),
          ...(expectedTorrentFileDigest ? { expectedTorrentFileDigest } : {}),
          ...(keep.choice.kind === 'folder' ? { folder: keep.choice.path } : {}),
        });
      } catch {
        const failed = debridCopy.sendFailed(DEBRID_NAMES[service]);
        const say = () => showNotice({ message: failed, error: true });
        if (!own() || !inFront(say)) say();
        if (!own()) return;
        setSending(false);
        setAddError(failed);
        return;
      }
      if (res.ok) {
        keep.remember();
        if (!own()) return;
        haptic('commit');
        // The button has become the bar: let it finish before the screen goes.
        await settleMorph();
        if (!own() || !leave()) return;
        showNotice({ message: debridCopy.sent(DEBRID_NAMES[service]) }, 6000);
        goAway(() => router.replace('/'));
        return;
      }
      const say = () =>
        res.code === 'DUPLICATE' ? sayAddFailed(res) : showNotice({ message: debridCopy.sendFailed(DEBRID_NAMES[service]), error: true });
      if (!own() || !inFront(say)) say();
      if (!own()) return;
      setSending(false);
      if (res.code === 'DUPLICATE') {
        // The engine names a torrent by its hash and a job by its own id.
        const hash = parseSource(source)?.infoHash.toLowerCase();
        showDuplicate(res.id ?? null, !!res.id && res.id.toLowerCase() !== hash);
        return;
      }
      haptic('fail');
      saveRef.current.noteAddFailure(res.code);
      if (isDebridCode(res.code)) {
        if (res.code === 'DEBRID_SIGN_IN') void reloadAccounts();
        const c = debridErrorCopy(res.code, service);
        setAddError(`${c.title}. ${c.body}`);
        return;
      }
      setAddError(failAdd(res) || debridCopy.sendFailed(DEBRID_NAMES[service]));
    },
    // `failAdd` and `showDuplicate` are stable enough for a screen that closes when this works.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [save.choice, router, showNotice, showDuplicate, reloadAccounts, settleMorph, leave, goAway, inFront, sayAddFailed],
  );

  const resolve = useCallback(
    async (source: string, fileService?: DebridService) => {
      invalidateStart();
      const mine = ++token.current;
      sourceRef.current = source;
      setMessage(null);
      setAddStopped(false);
      setFileUnreadable(false);
      setAddError(null);
      setPhase('resolving');
      let res;
      const began = Date.now();
      try {
        const early = takePrefetchedMetadata(source);
        if (!early) {
          const cancellation = waitForPrefetchCancellation(source);
          if (cancellation) await cancellation;
          if (mine !== token.current) return;
        }
        res = early ? await early : await maglevEngine.resolveMetadata(source, RESOLVE_TIMEOUT_MS);
        // The background read gives up sooner than this screen; keep looking for the rest of the wait.
        if (early && !res.ok && res.code === 'METADATA_TIMEOUT' && mine === token.current) {
          res = await maglevEngine.resolveMetadata(source, Math.max(1_000, RESOLVE_TIMEOUT_MS - (Date.now() - began)));
        }
      } catch (e) {
        if (mine !== token.current) return;
        setMessage(e instanceof Error ? e.message : notices.addTorrent.addFailed);
        setPhase('error');
        return;
      }
      if (mine !== token.current) return;
      if (res.ok) {
        const fileHash = privateFileHash(source);
        if (fileHash && res.infoHash.toLowerCase() !== fileHash) {
          setMessage(notices.addTorrent.otherTorrent);
          setPhase('error');
          return;
        }
        if (!res.canRepair && inTransfers(res.infoHash)) {
          showDuplicate(res.infoHash);
          return;
        }
        setMeta(res);
        if (fileService) {
          setSizesKnown(true);
          setDebridView({ service: fileService, state: 'filePreview' });
        }
        setSelected(new Set(res.files.map((f) => f.index)));
        setFirsts(new Set());
        resetBrowser();
        setPhase('preview');
        return;
      }
      switch (res.code) {
        case 'CANCELLED':
          // The user chose Start now or Cancel; the screen already moved on.
          break;
        case 'DUPLICATE':
          showDuplicate(res.id ?? null);
          break;
        case 'LAN_ADDRESS':
        case 'INVALID_SOURCE':
          setMessage(res.code === 'LAN_ADDRESS' ? notices.addError.localAddress : INVALID_TEXT);
          setPhase('invalid');
          break;
        case 'METADATA_TIMEOUT':
          setPhase('timeout');
          break;
        case 'FILE_UNREADABLE':
          setFileUnreadable(true);
          setPhase('error');
          break;
        case 'PERMISSION':
          // A file Maglev may not read (a file:// path under scoped storage, an expired grant) can't be fixed by Retry
          // either: picking the file again is what gives access, so it gets the same answer as an unreadable one.
          if (/^(file|content):\/\//i.test(source)) {
            setFileUnreadable(true);
            setPhase('error');
            break;
          }
          setMessage(engineText(res, notices.addTorrent.addFailed));
          setPhase('error');
          break;
        default:
          if (res.code === 'NETWORK' && !isEngineStopped(res) && HASH_ONLY_MAGNET.test(source)) {
            const network = settingsStore.getSettings().network;
            if (!network.dhtEnabled && !network.lsdEnabled) {
              setMessage(empty.addTorrent.noTracker);
              setPhase('error');
              break;
            }
          }
          setAddStopped(isEngineStopped(res));
          setMessage(isEngineStopped(res) ? engineStoppedBody(res) : engineText(res, notices.addTorrent.addFailed));
          setPhase('error');
      }
    },
    [showDuplicate, invalidateStart],
  );

  /** Asks the service about a magnet before anything else: peers are never contacted on this path. */
  const runDebrid = useCallback(
    async (source: string, service: DebridService) => {
      if (privateMagnet(source)) return;
      invalidateStart();
      const mine = ++token.current;
      sourceRef.current = source;
      fromFileRef.current = false;
      setMessage(null);
      setAddError(null);
      setAddStopped(false);
      setMeta(null);
      setDebridView({ service, state: 'checking' });
      setPhase('debrid');
      let res;
      try {
        res = await maglevEngine.debridCheck(service, source);
      } catch {
        res = { ok: false as const };
      }
      if (mine !== token.current) return;
      if (!res.ok && 'code' in res && res.code === 'DEBRID_SIGN_IN') void reloadAccounts();
      const out = checkOutcome(service, res);
      if (out.kind === 'ready') {
        const hash = parseSource(source)?.infoHash ?? '';
        if (out.files && out.files.length > 0) {
          const built = metadataFromCheck(hash, magnetName(source), out.files);
          setMeta(built.meta);
          setSizesKnown(built.sizesKnown);
          setSelected(new Set(built.meta.files.map((f) => f.index)));
          setFirsts(new Set());
          resetBrowser();
          setDebridView({ service, state: 'ready' });
          setPhase('preview');
        } else {
          setDebridView({ service, state: 'ready' });
        }
        return;
      }
      if (out.kind === 'notThere') {
        const how = settings.debrid.notCached;
        if (how === 'fetch') {
          setDebridView({ service, state: 'notThere' });
          void sendDebrid(source, service, true);
          return;
        }
        if (how === 'maglev') {
          showNotice({ message: debridCopy.useMaglev(DEBRID_NAMES[service]) }, 6000);
          setChoice('maglev');
          setDebridView(null);
          void resolve(source);
          return;
        }
        setDebridView({ service, state: 'notThere' });
        return;
      }
      setDebridView({ service, state: out.kind === 'willCheck' ? 'willCheck' : 'failed' });
    },
    [settings.debrid.notCached, showNotice, reloadAccounts, sendDebrid, resolve, invalidateStart],
  );

  const submit = useCallback(
    (raw: string, fromFile = false, as: DownloadChoice = choice) => {
      invalidateStart();
      lastAdd.current = null;
      token.current++;
      // A picked file is a path; anything else may be a link with raw spaces in it.
      const input = fromFile ? raw.trim() : joinLinks(raw).trim();
      const restricted = privateMagnet(input);
      // A pasted magnet may name its .torrent (xs): remembered so a stuck add can offer it.
      if (/^magnet:/i.test(input) || restricted) noteMagnetSource(input);
      // Only a service that can take it now. One that can't is not turned into Direct: the magnet asks first (below).
      const service = as && as !== 'maglev' && usable.includes(as) ? as : null;
      // Until the accounts are known the screen can't tell whether this magnet may go to peers: hold it.
      if (!choiceReady && defaultWith !== 'maglev' && !(fromFile && repickQueue && as === 'maglev')) {
        pendingRef.current = { raw, fromFile };
        return;
      }
      setDebridView(null);
      setSending(false);
      setPhase('validating');
      // Keep the service selected when it cannot accept the file, so sending requires a new choice.
      const fileOnly = (source: string) => {
        if (!service) return false;
        sourceRef.current = source;
        fromFileRef.current = true;
        setMessage(null);
        setDebridView({ service, state: 'fileOnly' });
        setPhase('debrid');
        return true;
      };
      const ask = magnetWaitsOn(as, usable, debridEnabled, pickedRef.current, blocked);
      if (fromFile || LOCAL_SOURCE.test(input) || BARE_TORRENT_PATH.test(input)) {
        const local = !fromFile && BARE_TORRENT_PATH.test(input) ? `file://${input}` : input;
        fromFileRef.current = true;
        if (ask === 'debridlink') {
          sourceRef.current = local;
          setMessage(null);
          setDebridView({ service: ask, state: 'blocked' });
          setPhase('debrid');
          return;
        }
        if (service === 'debridlink') {
          void resolve(local, service);
          return;
        }
        if (!fileOnly(local)) void resolve(local);
        return;
      }
      fromFileRef.current = false;
      // A private search result's own .torrent link, whatever its address looks like. Maglev reads it, never a service.
      const fileHash = privateFileHash(input);
      if (fileHash) {
        if (inTransfers(fileHash)) showDuplicate(fileHash);
        else void resolve(input);
        return;
      }
      // A plain web link (not a .torrent) is a download from a link: hand it to that flow. The marker lets that
      // screen run Get info at once, so the user doesn't tap it twice (an outside maglev:// link can't send it).
      if (isDownloadLink(input)) {
        router.replace({ pathname: '/add-download', params: { url: input, from: 'add-torrent' } });
        return;
      }
      const parsed = parseSource(input);
      if (!parsed) {
        setMessage(INVALID_TEXT);
        setPhase('invalid');
        return;
      }
      if (parsed.kind === 'magnet' && inTransfers(parsed.infoHash)) {
        showDuplicate(parsed.infoHash);
        return;
      }
      if (parsed.kind !== 'magnet' && fileOnly(input)) return;
      // A bare info hash goes to the engine as the magnet it means.
      const source = infoHashToMagnet(input) ?? input;
      if (!restricted && service && parsed.kind === 'magnet') {
        void runDebrid(source, service);
        return;
      }
      if (!restricted && parsed.kind === 'magnet' && ask) {
        sourceRef.current = source;
        setMessage(null);
        setDebridView({ service: ask, state: 'blocked' });
        setPhase('debrid');
        return;
      }
      void resolve(source);
    },
    [choice, usable, debridEnabled, resolve, runDebrid, router, showDuplicate, choiceReady, defaultWith, blocked, repickQueue, invalidateStart],
  );

  // A submit held while the accounts loaded runs now.
  useEffect(() => {
    if (!choiceReady || !pendingRef.current) return;
    const p = pendingRef.current;
    pendingRef.current = null;
    submit(p.raw, p.fromFile);
  }, [choiceReady, submit]);

  // Send the source to the chosen service once its account is usable again.
  useEffect(() => {
    if (debridView?.state !== 'blocked') return;
    const service = debridView.service;
    if (!usable.includes(service)) return;
    setChoice(service);
    submit(sourceRef.current, fromFileRef.current, service);
  }, [debridView, usable, submit]);

  // The `source` param prefills the input and resolves. A new value (a second intent while this
  // screen is open) discards the old state and starts over.
  const lastIncoming = useRef<string | null>(null);
  useEffect(() => {
    if (params.repick !== 'queue' && params.repick !== 'download') return;
    leftRef.current = false;
    setSending(false);
    invalidateStart();
    token.current++;
    setMessage(null);
    setAddStopped(false);
    setFileUnreadable(true);
    setPhase('error');
  }, [params.repick, invalidateStart]);
  useEffect(() => {
    processedRouteParams.current = route.params;
    const raw = params.source || params.uri || params.magnet;
    const incoming = typeof raw === 'string' ? raw.trim() : '';
    // Wait until the accounts are known: with a service chosen the magnet must never be read from peers first.
    if (!choiceReady || !incoming || incoming === lastIncoming.current) return;
    lastIncoming.current = incoming;
    // The screen may have been about to close for the last link: it stays for this one.
    leftRef.current = false;
    setSending(false);
    invalidateStart();
    token.current++;
    // A pick of Direct was for the magnet before. The new one gets the saved default's question again; a service
    // picked here stays chosen, and asks if its account can't be used.
    pickedRef.current = false;
    setMeta(null);
    setDebridView(null);
    setSelected(new Set());
    setFirsts(new Set());
    resetBrowser();
    setDupId(null);
    setAddError(null);
    setMessage(null);
    setText(incoming);
    submit(incoming);
  }, [route.params, params.source, params.uri, params.magnet, submit, choiceReady, invalidateStart]);

  // Free space is read when the preview opens, whenever the folder changes, on coming back to the app or the screen,
  // and every few seconds while the pick doesn't fit (below), so space freed elsewhere turns the add back on.
  const previewHash = meta?.infoHash;
  const { free: freeSpace, sample, recheck: recheckSpace } = useFreeSpace(!!previewHash, save.choice.kind === 'folder' ? save.choice.path : undefined);

  const onChangeText = (next: string) => {
    invalidateStart();
    lastAdd.current = null;
    token.current++;
    fromFileRef.current = false;
    setText(next);
    setMessage(null);
    setMeta(null);
    setDebridView(null);
    resetBrowser();
    setPhase('input');
  };

  /** The one-line choice. Picking again on a screen that already has an answer starts over for the new choice. */
  const pickChoice = (next: DownloadChoice) => {
    if (phase !== 'input' && privateMagnet(sourceRef.current) && next !== 'maglev') return;
    haptic('select');
    pickedRef.current = true;
    setChoice(next);
    setAddError(null);
    const again = phase === 'preview' || phase === 'debrid' || phase === 'timeout' || phase === 'error';
    if (again && sourceRef.current && !sending) {
      submit(sourceRef.current, fromFileRef.current, next);
    }
  };

  // Two or more different links in the field turn Get info into Review. One link keeps today's flow.
  const deferredText = useDeferredValue(text);
  const [fileNote, setFileNote] = useState<string | null>(null);
  const found = useMemo(() => (deferredText.length > MAX_TEXT_BYTES ? [] : extractLinks(deferredText)), [deferredText]);
  const manyLinks = found.length >= 2;
  const review = (links = found) => {
    haptic('tap');
    // The service chosen here (or the saved one) goes with the list: magnets never fall back to peers behind it.
    const via = pickedRef.current || effChoice !== 'maglev' ? effChoice : undefined;
    router.push({ pathname: '/add-links', params: via ? { batch: putLinkBatch(links), via } : { batch: putLinkBatch(links) } });
  };

  const handleImportTxt = async () => {
    haptic('tap');
    setFileNote(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['text/plain'], copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      if ((asset.size ?? 0) > MAX_TEXT_BYTES) {
        setFileNote(linkBatchCopy.fileTooBig);
        return;
      }
      const body = await new FsFile(asset.uri).text();
      if (body.length > MAX_TEXT_BYTES) {
        setFileNote(linkBatchCopy.fileTooBig);
        return;
      }
      const links = extractLinks(body);
      if (!links.length) {
        setFileNote(linkBatchCopy.noneFound);
        return;
      }
      setFileNote(linkBatchCopy.foundInFile(asset.name, links.length));
      review(links);
    } catch {
      setFileNote(linkBatchCopy.fileUnreadable);
    }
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
      setPhase('invalid');
      return;
    }
    setText(clip);
    // Several links wait for Review; only one goes straight on, as before.
    if (extractLinks(clip).length >= 2) {
      setPhase('input');
      return;
    }
    submit(clip);
  };

  const handlePickFile = async () => {
    haptic('tap');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/x-bittorrent', 'application/octet-stream', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      setText(asset.name);
      if (!/\.torrent$/i.test(asset.name)) {
        setMessage(INVALID_TEXT);
        setPhase('invalid');
        return;
      }
      // The engine reads an absolute path; the picker already copied the file into the cache.
      submit(decodeURI(asset.uri.replace(/^file:\/\//, '')), true, repickQueue ? 'maglev' : choice);
    } catch {
      setMessage(notices.inline.openFileFailed);
      setPhase('invalid');
    }
  };

  /** Message for a failed add result. Marks a stopped engine so the banner can offer "Start engine". */
  const failAdd = (res: { code?: string; debugMessage?: string }): string | undefined => {
    const stopped = isEngineStopped(res);
    setAddStopped(stopped);
    return stopped ? engineStoppedBody(res) : engineText(res, '') || undefined;
  };

  const startEngineAndRetry = async () => {
    const retry = lastAdd.current;
    if (!retry || !ownsAddRoute()) return;
    const generation = token.current;
    const attempt = startAttempt.current;
    if (await restartEngine() && ownsAddRoute() &&
        generation === token.current && attempt === startAttempt.current && retry === lastAdd.current) {
      setAddError(null);
      setAddStopped(false);
      retry();
    }
  };

  // `queued` adds the torrent paused ("Add to queue"): nothing downloads until it is started from Transfers.
  const doAdd = async (onlyAll: boolean, queued = false, repairHash?: string) => {
    // A stale queue or download callback must never act as Restore.
    if (!ownsAddRoute()) return;
    if (meta?.canRepair ? queued || !repairHash || repairHash !== meta.infoHash : repairHash !== undefined) return;
    lastAdd.current = () => void latestAdd.current.doAdd(onlyAll, queued, repairHash);
    setAddError(null);
    setAddStopped(false);
    setQueuedAdd(queued);
    setPhase('adding');
    // Another link can take this screen while the add runs. What is on it then is not this torrent's to change or close.
    const mine = token.current;
    const own = () => !leftRef.current && mine === token.current;
    const onlyFiles = !onlyAll && meta && selected.size < meta.files.length ? [...selected].sort((a, b) => a - b) : null;
    const filePriorities =
      !onlyAll && meta && [...firsts].some((i) => selected.has(i))
        ? meta.files.map((f) => ({
            index: f.index,
            priority: (!selected.has(f.index) ? 'skip' : firsts.has(f.index) ? 'first' : 'normal') as FilePriority,
          }))
        : null;
    let res;
    const { folder: outputFolder, ...place } = saveOptions(save.target);
    try {
      res = repairHash !== undefined ? await addTorrent(sourceRef.current, { repairInfoHash: repairHash }) : await addTorrent(sourceRef.current, {
        onlyFiles,
        filePriorities,
        paused: queued,
        queued,
        outputFolder: outputFolder ?? null /* null: the default folder; a picked folder is this download only */,
        // The engine only sees the file, so the restriction on a private result's .torrent link goes with the add.
        trackerOnlyHash: privateFileHash(sourceRef.current),
        ...place,
        ...shareStats(),
      });
    } catch (e) {
      if (!own() || !inFront(() => sayAddFailed(e))) sayAddFailed(e);
      if (!own()) return;
      setAddError(e instanceof Error ? e.message : notices.addTorrent.addFailed);
      setPhase(meta ? 'preview' : 'timeout');
      return;
    }
    if (res.ok) {
      // What the add leaves behind comes first: it is this torrent's, whatever this screen shows by now.
      if (res.repaired) {
        showNotice({ message: notices.addTorrent.repaired });
        if (!own() || !leave()) return;
        setPhase('added');
        haptic('commit');
        goAway(() => router.replace('/'));
        return;
      }
      save.remember();
      // A queued torrent asks for subtitles when it is started, not now.
      if (meta && subs.show && videoFiles.length > 0 && !queued) {
        const ask = buildAsk({ infoHash: meta.infoHash, name: meta.name, sizeBytes: meta.totalBytes, videoCount: videoFiles.length });
        // Settings auto is on and this screen's switch is off: "not this one", so automatic mode leaves it alone.
        if (subs.on) askSubtitles([ask], { auto: true });
        else if (subs.settingsOn) markNotThisOne([ask]);
      }
      if (queued) showNotice(queuedNotice());
      if (!own()) return;
      if (!queued) await settleMorph();
      if (!own()) return;
      if (queued) {
        if (!leave()) return;
        setPhase('added');
        haptic('commit');
        goAway(() => router.replace('/'));
        return;
      }
      finishAdded(res.id);
      return;
    }
    if (!own() || !inFront(() => sayAddFailed(res))) sayAddFailed(res);
    if (!own()) return;
    if (res.code === 'DUPLICATE') {
      showDuplicate(res.id ?? null);
      return;
    }
    setAddError(failAdd(res) || notices.addTorrent.addFailed);
    haptic('fail');
    if (repairHash === undefined) save.noteAddFailure(res.code);
    setPhase(meta ? 'preview' : 'timeout');
  };

  /** Stop the wait, add the magnet with every file, and let Transfers show it. */
  const startGeneration = token.current;
  const startNow = async (generation = startGeneration): Promise<void> => {
    if (!ownsAddRoute() || startingRef.current || generation !== token.current) return;
    const source = sourceRef.current;
    const hash = parseSource(source)?.infoHash;
    if (!hash) return;
    const attempt = ++startAttempt.current;
    const current = () => ownsAddRoute() && attempt === startAttempt.current && generation === token.current;
    startingRef.current = 'asked';
    setStarting(true);
    try {
      await maglevEngine.cancelResolve(hash);
    } catch {
      // The resolve may already have ended; adding still works.
    }
    if (!current()) return;
    generation = ++token.current; // Ignore the pending metadata result.
    lastAdd.current = () => void startNow(generation);
    startingRef.current = 'sent';
    // From here on the torrent is on its way to Transfers, so another screen on top no longer calls this off.
    const own = () => !leftRef.current && generation === token.current;
    let res;
    const { folder: outputFolder, ...place } = saveOptions(save.target);
    try {
      res = await addTorrent(source, {
        onlyFiles: null,
        filePriorities: null,
        outputFolder: outputFolder ?? null,
        ...place,
        ...shareStats(),
      });
    } catch (e) {
      if (!own() || !inFront(() => sayAddFailed(e))) sayAddFailed(e);
      if (!own()) return;
      startingRef.current = false;
      setStarting(false);
      setAddError(e instanceof Error ? e.message : notices.addTorrent.addFailed);
      setPhase('timeout');
      return;
    }
    if (res.ok) {
      save.remember();
      if (!own() || !leave()) return;
      haptic('commit');
      showNotice({ message: notices.addTorrent.addedWaiting }, 6000);
      goAway(() => router.replace('/'));
      return;
    }
    if (!own() || !inFront(() => sayAddFailed(res))) sayAddFailed(res);
    if (!own()) return;
    startingRef.current = false;
    setStarting(false);
    if (res.code === 'DUPLICATE') {
      showDuplicate(res.id ?? null);
      return;
    }
    setAddError(failAdd(res) || notices.addTorrent.addFailed);
    haptic('fail');
    save.noteAddFailure(res.code);
    setPhase('timeout');
  };
  latestAdd.current = { doAdd, startNow };

  const toggleFile = useCallback((index: number, next: boolean) => {
    haptic('select');
    setSelected((prev) => {
      const s = new Set(prev);
      if (next) s.add(index);
      else s.delete(index);
      return s;
    });
  }, []);

  const applyPriority = (index: number, p: FilePriority) => {
    haptic('select');
    setSelected((prev) => {
      const next = new Set(prev);
      if (p === 'skip') next.delete(index);
      else next.add(index);
      return next;
    });
    setFirsts((prev) => {
      const next = new Set(prev);
      if (p === 'first') next.add(index);
      else next.delete(index);
      return next;
    });
    setPrioIndex(null);
  };

  const isMagnetSource = !fromFileRef.current && /^magnet:/i.test(sourceRef.current);
  const discoveryHint = isMagnetSource && settings.network.dhtEnabled === false && HASH_ONLY_MAGNET.test(sourceRef.current)
    ? empty.addTorrent.noTracker : undefined;
  // A watch's Download for a copy only risky sources list carries `risky=<source ids>` in its route, so the warning
  // Search shows reaches this screen too. It stays with that link only: a different link typed here has no banner.
  const riskyHere = risky && sourceRef.current === (params.source ?? '').trim() ? risky : null;
  const riskyBanner = riskyHere ? (
    <Banner tone="warning" title={watchCopy.riskyBanner(joinList(riskyHere.names))} body={riskyHere.reason} />
  ) : null;
  const sortEnabled = settings.storage.sortByType.enabled;
  const sortFolders = settings.storage.sortByType.folders;

  useEffect(() => {
    if ((phase !== 'preview' && phase !== 'adding') || !meta || meta.canRepair || !sortEnabled || debridOn) {
      setPreviewFolder(null);
      return;
    }
    const chosen = meta.files
      .filter((f) => selected.has(f.index))
      .map((f) => ({ path: f.path, length: f.length }));
    if (chosen.length === 0) {
      setPreviewFolder(null);
      return;
    }
    let alive = true;
    maglevEngine
      .sortPreview({ files: chosen })
      .then((r) => {
        if (alive) setPreviewFolder(r.known ? r.folder : null);
      })
      .catch(() => {
        if (alive) setPreviewFolder(null);
      });
    return () => {
      alive = false;
    };
  }, [phase, meta, selected, sortEnabled, sortFolders, debridOn]);

  const selectedBytes = useMemo(
    () => (meta ? meta.files.reduce((n, f) => (selected.has(f.index) ? n + f.length : n), 0) : 0),
    [meta, selected],
  );
  // The file list has just arrived: its first rows slide in one after another. Rows that mount later (scrolling) do not.
  const arrivedAt = useRef<number | null>(null);
  if (meta && (phase === 'preview' || phase === 'adding')) arrivedAt.current ??= Date.now();
  else arrivedAt.current = null;
  // Asked as each row is drawn: the list can stay as it is long after the files arrived.
  const arriving = useCallback(() => arrivedAt.current !== null && Date.now() - arrivedAt.current < 1000, []);
  const handleFileLongPress = useCallback((i: number) => {
    haptic('tap');
    setPrioIndex(i);
  }, []);
  const toggleVisible = useCallback(() => {
    haptic('select');
    setSelected((prev) => toggleFiles(prev, browser.view.visible));
  }, [browser.view.visible]);
  const toggleFolder = useCallback((files: readonly { index: number }[]) => {
    haptic('select');
    setSelected((prev) => toggleFiles(prev, files));
  }, []);

  // The one-line choice and the line under it, for every screen that shows them.
  const debridStatus: DebridStatus = debridView
    ? { checking: 'checking', ready: 'ready', failed: 'checkFailed', willCheck: 'willCheck', notThere: null, fileOnly: 'fileOnly', filePreview: null, blocked: null }[debridView.state] as DebridStatus
    : null;
  const choiceNode =
    usable.length > 0 && (phase === 'input' || !privateMagnet(sourceRef.current)) ? (
      <DebridChoice
        services={usable}
        value={effChoice}
        onChange={pickChoice}
        subtitles={sheetSubs}
        status={debridStatus}
        service={debridView?.service ?? chosenService}
      />
    ) : null;
  const debridName = debridView ? DEBRID_NAMES[debridView.service] : '';
  const sendError = addError && debridView ? (
    <Banner tone="danger" title={banners.addTorrent.addFailed.title} body={addError} />
  ) : null;
  const sendFallback = addError && debridView ? (
    <Button label={debridCopy.downloadDirectly} variant="secondary" onPress={() => pickChoice('maglev')} />
  ) : null;

  // Writes land in the free-space path; in staging mode the SAF target must fit it too. Less the storage reserve.
  // Staged to an SD card, the card is judged on its own: what is still to be copied there (cardOwedOf).
  // Worked out with every list the engine sends, as text, so this screen draws when the room changes and not each second.
  const measured = useEngineFact(
    useCallback(
      ({ telemetry, downloads }: EngineTelemetryValue) => {
        if (!freeSpace) return '';
        const pending = pendingOnDrive(freeSpace.path, telemetry.torrents, downloads, freeSpace);
        return JSON.stringify(admissionSpace(freeSpace, pendingNeedOf(pending.torrents, pending.downloads, freeSpace.path, sample), cardOwedOf(freeSpace, telemetry.torrents, downloads, sample)));
      },
      [freeSpace, sample],
    ),
  );
  const space = measured ? (JSON.parse(measured) as ReturnType<typeof admissionSpace>) : null;
  const freeBytes = space?.freeBytes ?? null;
  const pendingNeed = space?.pendingNeed ?? 0;
  const stagingFactor = space?.stagingFactor ?? 1;
  const admission: AdmissionOutcome | null =
    // A TorBox file list without sizes has nothing to measure against free space.
    meta && !meta.canRepair && freeBytes !== null && selectedBytes > 0 && !(debridOn && !sizesKnown)
      ? admit({
          freeBytes,
          pendingNeed,
          stagingFactor,
          selectionBytes: selectedBytes,
        })
      : null;
  // A FAT32 card can never hold a file over 4 GB: a selection with one is refused here, not after 4 GB were written.
  const largestSelected = meta ? meta.files.reduce((m, f) => (selected.has(f.index) && f.length > m ? f.length : m), 0) : 0;
  const cardTooBig = !(debridOn && !sizesKnown) && tooBigForCard(freeSpace, largestSelected);
  const doesntFit = admission?.result === 'DoesntFit' || cardTooBig;
  useSpaceRecheck((phase === 'preview' || phase === 'adding') && doesntFit, recheckSpace);
  const room = admission ? roomBytes(admission, stagingFactor) : 0;

  const { goUp, enter, show } = browser;
  const renderRow = useCallback(
    ({ item: row, index }: { item: FileRow<MetadataFile>; index: number }) => {
      if (row.kind === 'up') return <UpRow parentName={dirName(row.parent)} onPress={goUp} />;
      const fresh = arriving();
      if (row.kind === 'folder') {
        const node = row.node;
        const ticked = tickTotals(node.all, selected);
        const noun = show ? folderViewCopy.kindNouns[show] : undefined;
        return (
          <AddFolderRow
            node={node}
            line={folderLine(node.bytes, ticked, node.all.length, !(debridOn && !sizesKnown), noun).line}
            state={tickState(node.all, selected)}
            spoken={folderSpoken(node.name, node.all.length, ticked.count, undefined, noun)}
            onToggle={toggleFolder}
            onEnter={enter}
            arrivalIndex={fresh ? index : undefined}
          />
        );
      }
      const item = row.file;
      return (
        <AddFileRow
          file={item}
          label={row.label}
          arrivalIndex={fresh ? index : undefined}
          checked={selected.has(item.index)}
          first={firsts.has(item.index)}
          fitsIfUnticked={doesntFit && selected.has(item.index) && fitsWithoutFile(selectedBytes, item.length, room, selected.size)}
          onToggle={toggleFile}
          onLongPress={debridOn ? noop : handleFileLongPress}
        />
      );
    },
    [selected, firsts, selectedBytes, doesntFit, room, debridOn, sizesKnown, show, goUp, enter, toggleFile, toggleFolder, handleFileLongPress, arriving],
  );

  // ---------- Preview ----------
  if ((phase === 'preview' || phase === 'adding') && meta) {
    const adding = phase === 'adding' || sending;
    const addFailureBanner = addError ? (
      addStopped ? (
        <Banner tone="danger" title={empty.engineStopped.title} body={addError} actionLabel={START_ENGINE_LABEL} onAction={() => void startEngineAndRetry()} actionBeside />
      ) : (
        <Banner tone="danger" title={banners.addTorrent.addFailed.title} body={addError} />
      )
    ) : null;
    if (meta.canRepair) {
      return (
        <Screen title={quickShareCopy.repair} onBack={close} scroll contentStyle={styles.inputContent}>
          {riskyBanner}
          <EmptyBlock
            icon="file"
            title={meta.name}
            body={repickQueue ? addCopy.restoreBody : quickShareCopy.repairNote}
          />
          {addFailureBanner}
          <Button
            label={repickQueue ? addCopy.restoreResume : quickShareCopy.repair}
            loading={adding}
            disabled={adding}
            onPress={() => doAdd(true, false, meta.infoHash)}
          />
        </Screen>
      );
    }
    const boxState = tickState(browser.view.visible, selected);
    const biggestFirst = () => {
      haptic('select');
      setSelected((prev) => untickBiggestUntilFits(meta.files, prev, room));
    };
    const mobileNote = mobileDataLine(onMeteredNetwork, settings.network.wifiOnly, selectedBytes);
    const prioFile = prioIndex === null ? null : meta.files.find((f) => f.index === prioIndex) ?? null;

    const header = (
      <View style={styles.previewHeader}>
        {choiceNode}
        <Text style={styles.name} numberOfLines={3}>{meta.name}</Text>
        <Text style={styles.meta}>
          {formatBytes(meta.totalBytes)} · {addCopy.fileCount(meta.files.length)}
        </Text>
        {riskyBanner}
        <SelectionCard
          selectedCount={selected.size}
          fileCount={meta.files.length}
          selectedBytes={selectedBytes}
          totalBytes={meta.totalBytes}
          admission={admission}
          tooBigForCard={cardTooBig}
          pendingNeed={pendingNeed}
          stagingFactor={stagingFactor}
          free={freeSpace}
          browser={browser}
          boxState={boxState}
          onBox={toggleVisible}
          sizesKnown={!(debridOn && !sizesKnown)}
          onBiggestFirst={biggestFirst}
          onCheckAgain={recheckSpace}
          onReveal={revealBar}
        />
        {debridOn && repickQueue ? <Text style={styles.meta} accessibilityLiveRegion="polite">{debridCopy.queueNeedsDirect}</Text> : null}
        {debridOn && !sizesKnown ? <Text style={styles.meta}>{debridCopy.sizeUnknown(debridName)}</Text> : null}
      </View>
    );

    const footer = (
      <View style={styles.footer}>
        <SaveToCard save={save} disabled={adding} />
        {canSaveRaw ? <Button label={torrentLinkCopy.saveFile} icon="download" variant="secondary" fullWidth loading={savingRaw} disabled={adding} onPress={() => void saveRawTorrent()} /> : null}
        {subs.show && !debridOn ? <SubtitlesAutoRow on={subs.on} onChange={subs.setOn} disabled={adding} /> : null}
        {debridOn ? null : subs.node}
        {mobileNote ? <Banner tone="info" title={MOBILE_DATA_TITLE} body={mobileNote} /> : null}
        {sendError}
        {addError && debridView?.state === 'filePreview' ? (
          <Button label={addCopy.openTorrent} variant="secondary" onPress={() => void handlePickFile()} />
        ) : null}
        {sendFallback}
        {!debridView && addFailureBanner}
      </View>
    );

    return (
      <Screen title={addCopy.torrent} onBack={close} edges={EDGES_NO_BOTTOM}>
        <View ref={kbRef} style={{ flex: 1, paddingBottom: kbInset }}>
        <FlatList
          ref={listRef}
          data={browser.view.rows}
          keyExtractor={(row) => row.key}
          renderItem={renderRow}
          ListHeaderComponent={header}
          ListFooterComponent={footer}
          ListEmptyComponent={
            debridOn ? undefined : browser.filtering ? (
              <EmptyBlock
                icon="search"
                title={empty.addTorrent.noMatchingFiles.title}
                body={empty.addTorrent.noMatchingFiles.body}
                secondary={{ label: fileFilterCopy.clearButton, onPress: browser.clearFilter }}
              />
            ) : (
              <EmptyBlock icon="file" title={empty.addTorrent.noFiles.title} body={empty.addTorrent.noFiles.body} />
            )
          }
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          initialNumToRender={14}
          windowSize={7}
        />
        <View style={[styles.bar, { paddingBottom: kbInset > 0 ? spacing.md : barPadding }]}>
          {kbInset > 0 && selected.size > 0 ? null : (
            <Text style={styles.picked} accessibilityLiveRegion="polite">
              {selected.size === 0 ? addCopy.selectFile : [addCopy.fileCount(selected.size), sizesKnown ? formatBytes(selectedBytes) : null].filter(Boolean).join(' · ')}
            </Text>
          )}
          {/* Not for a debrid send. It downloads nothing, so it stays allowed when the files do not fit. */}
          {debridOn || repickQueue || kbInset > 0 ? null : (
            <Button label={queueCopy.addToQueue} variant="secondary" size="lg" fullWidth loading={queuedAdd && phase === 'adding'} disabled={(adding && !(queuedAdd && phase === 'adding')) || selected.size === 0 || save.blocked} onPress={() => doAdd(false, true)} />
          )}
          <ButtonPair>
            <MorphButton
              morphed={adding && (repickQueue ? queuedAdd && phase === 'adding' : !(queuedAdd && phase === 'adding'))}
              label={debridView?.state === 'filePreview' ? debridCopy.sendTo(debridName) : debridOn ? debridCopy.download : repickQueue ? queueCopy.addToQueue : addCopy.start}
              disabled={selected.size === 0 || (doesntFit && !debridOn && !repickQueue) || save.blocked || (queuedAdd && phase === 'adding' && !repickQueue) || (repickQueue && debridOn)}
              onPress={() => {
                if (repickQueue) {
                  if (!debridOn) void doAdd(false, true);
                  return;
                }
                if (debridOn && debridView) {
                  void sendDebrid(sourceRef.current, debridView.service, false, onlyFilesFor(meta, selected), meta.torrentFileDigest);
                } else {
                  void doAdd(false);
                }
              }}
            />
            <Button label={addCopy.cancel} variant="secondary" size="lg" fullWidth disabled={adding} onPress={close} />
          </ButtonPair>
        </View>
        </View>
        <PrioritySheet
          visible={!!prioFile}
          onClose={() => setPrioIndex(null)}
          title={addCopy.filePriority}
          subtitle={prioFile?.path.split('/').pop()}
          current={prioFile ? (!selected.has(prioFile.index) ? 'skip' : firsts.has(prioFile.index) ? 'first' : 'normal') : null}
          skipBytes={prioFile?.length}
          onSelect={(p) => prioFile && applyPriority(prioFile.index, p)}
        />
      </Screen>
    );
  }

  // ---------- Asking a service (no peers) ----------
  if (phase === 'debrid' && debridView) {
    const view = debridView;
    const name = DEBRID_NAMES[view.service];
    // Signing in again does not help a plan the service refuses to apps: say that instead.
    const waitingAccount = accounts.find((a) => a.service === view.service);
    const freePlan = view.state === 'blocked' && waitingAccount && isFreeTorBox(waitingAccount) ? debridErrorCopy('DEBRID_PLAN_NO_APPS', view.service) : null;
    const checkProblem = !accountsFailed && !freePlan ? accountCheckProblem(waitingAccount, settings.network.vpnOnly) : null;
    const checkingAccount = !accountsFailed && !freePlan && !checkProblem && waitingAccount?.state === 'checking';
    const blockedPrimary = checkProblem ? (
      <Button label={debridCopy.openAccount(name)} size="lg" fullWidth onPress={() => router.push('/settings/debrid')} />
    ) : checkingAccount ? null : <Button label={debridCopy.signIn} size="lg" fullWidth onPress={() => router.push('/settings/debrid')} />;
    const sendAction = (
      <MorphButton
        label={view.state === 'ready' ? debridCopy.download : debridCopy.sendTo(name)}
        morphed={sending}
        onPress={() =>
          void sendDebrid(sourceRef.current, view.service, view.state === 'failed' ? settings.debrid.notCached === 'fetch' : false)
        }
      />
    );
    const debridFooter =
      view.state === 'fileOnly' ? (
        <ButtonPair>
          <Button label={debridCopy.sendTo(name)} size="lg" fullWidth disabled />
          <Button label={debridCopy.downloadDirectly} variant="secondary" size="lg" fullWidth onPress={() => pickChoice('maglev')} />
        </ButtonPair>
      ) : view.state === 'blocked' ? (
        blockedPrimary ? (
          <ButtonPair>
            {blockedPrimary}
            <Button label={debridCopy.downloadDirectly} variant="secondary" size="lg" fullWidth onPress={() => pickChoice('maglev')} />
          </ButtonPair>
        ) : (
          <Button label={debridCopy.downloadDirectly} variant="secondary" size="lg" fullWidth onPress={() => pickChoice('maglev')} />
        )
      ) : view.state === 'notThere' ? (
        <ButtonPair>
          <Button
            label={debridCopy.fetchIt(name)}
            size="lg"
            fullWidth
            loading={sending}
            disabled={sending}
            onPress={() => void sendDebrid(sourceRef.current, view.service, true)}
          />
          <Button label={debridCopy.downloadDirectly} variant="secondary" size="lg" fullWidth disabled={sending} onPress={() => pickChoice('maglev')} />
        </ButtonPair>
      ) : view.state === 'failed' || view.state === 'willCheck' || view.state === 'ready' ? (
        addError ? (
          <ButtonPair>
            {sendAction}
            <Button label={debridCopy.downloadDirectly} variant="secondary" size="lg" fullWidth disabled={sending} onPress={() => pickChoice('maglev')} />
          </ButtonPair>
        ) : (
          sendAction
        )
      ) : null;
    return (
      <Screen title={addCopy.torrent} onBack={close} scroll contentStyle={styles.inputContent} footer={debridFooter}>
        {riskyBanner}
        <Text style={styles.name} numberOfLines={3}>
          {fromFileRef.current ? text || addCopy.torrentFile : magnetName(sourceRef.current)}
        </Text>
        {choiceNode}
        {view.state === 'blocked' ? (
          <Card>
            <View style={styles.askCard}>
              <Text style={styles.askTitle}>
                {accountsFailed ? debridCopy.unreadableTitle(name) : freePlan ? freePlan.title : checkProblem ? checkProblem.title : checkingAccount ? debridCopy.checkingAccountTitle(name) : debridCopy.signInAgainTitle(name)}
              </Text>
              <Text style={styles.meta}>{freePlan ? freePlan.body : checkProblem ? checkProblem.body : checkingAccount ? debridCopy.checkingAccountBody(name) : debridCopy.blockedBody(name)}</Text>
            </View>
          </Card>
        ) : null}
        {view.state === 'notThere' ? (
          <Card>
            <View style={styles.askCard}>
              <Text style={styles.askTitle}>{debridCopy.notThereTitle(name)}</Text>
              <Text style={styles.meta}>{debridCopy.notThereBody(name)}</Text>
            </View>
          </Card>
        ) : null}
        {sendError}
      </Screen>
    );
  }

  // ---------- Resolving ----------
  if (phase === 'resolving' || phase === 'validating') {
    return (
      <Screen title={addCopy.torrent} onBack={close}>
        {riskyBanner ? <View style={styles.riskTop}>{riskyBanner}</View> : null}
        <ResolveProgress
          infoHash={isMagnetSource ? parseSource(sourceRef.current)?.infoHash ?? null : null}
          discoveryHint={discoveryHint}
          starting={starting}
          onStartNow={() => void startNow(startGeneration)}
          sortNote={save.choice.kind === 'auto' ? sortByTypeCopy.preview.pickedWhenItStarts : null}
          onCancel={() => {
            invalidateStart();
            token.current++;
            setPhase('input');
          }}
        />
      </Screen>
    );
  }

  // ---------- Terminal states with their own block ----------
  if (phase === 'duplicate') {
    return (
      <Screen title={addCopy.torrent} onBack={close}>
        <EmptyBlock
          icon="check"
          title={empty.addTorrent.duplicate.title}
          body={empty.addTorrent.duplicate.body}
          primary={{
            label: addCopy.openIt,
            // A copy already sent to a service is not a torrent here: its row is in Transfers.
            onPress: () =>
              dupId && !dupIsJob
                ? router.replace({ pathname: '/torrent/[id]', params: { id: dupId } })
                : router.replace('/'),
          }}
          secondary={{ label: addCopy.back, onPress: () => setPhase('input') }}
        />
      </Screen>
    );
  }

  const retryMetadata = () => {
    if (fromFileRef.current && choice === 'debridlink') {
      submit(sourceRef.current, true, choice);
      return;
    }
    void resolve(sourceRef.current);
  };

  if (phase === 'timeout') {
    return (
      <Screen title={addCopy.torrent} onBack={close}>
        {riskyBanner ? <View style={styles.riskTop}>{riskyBanner}</View> : null}
        <EmptyBlock
          icon="clock"
          title={addStopped ? empty.engineStopped.title : empty.addTorrent.timedOut.title}
          body={
            addError ??
            (isMagnetSource
              ? discoveryHint ?? empty.addTorrent.timedOutMagnet
              : empty.addTorrent.timedOutFile)
          }
          primary={
            addStopped
              ? { label: START_ENGINE_LABEL, onPress: () => void startEngineAndRetry() }
              : { label: addCopy.retry, onPress: retryMetadata }
          }
          secondary={isMagnetSource ? { label: addCopy.addAnyway, onPress: () => doAdd(true) } : { label: addCopy.back, onPress: () => setPhase('input') }}
        />
      </Screen>
    );
  }

  if (phase === 'error') {
    // Only a failed read of the file earns this: a file that read fine but is not a torrent keeps its normal error.
    const handedFile = !addStopped && fileUnreadable;
    return (
      <Screen title={addCopy.torrent} onBack={close}>
        <EmptyBlock
          icon="warning"
          error
          title={addStopped ? empty.engineStopped.title : handedFile ? empty.addTorrent.fileUnreadable.title : empty.addTorrent.readFailed.title}
          body={handedFile ? empty.addTorrent.fileUnreadable.body : (message ?? undefined)}
          primary={
            addStopped
              ? { label: START_ENGINE_LABEL, onPress: async () => { if (await restartEngine()) { setAddStopped(false); retryMetadata(); } } }
              : handedFile
                ? { label: addCopy.pickFile, onPress: () => void handlePickFile() }
                : { label: addCopy.retry, onPress: retryMetadata }
          }
          secondary={{ label: addCopy.back, onPress: () => setPhase('input') }}
        />
      </Screen>
    );
  }

  // ---------- Input (and Invalid, Added) ----------
  const canSubmit = text.trim().length > 0 && phase !== 'added';
  const recognised = recognisedLink(text);
  return (
    <Screen title={params.multiple ? addMenu.multipleTitle : addCopy.addLink} onBack={close} scroll contentStyle={styles.inputContent}>
      <TextField
        ref={linkRef}
        label={addCopy.link}
        value={text}
        onChangeText={onChangeText}
        placeholder={addCopy.pasteLink}
        mono
        multiline
        minLines={3}
        returnKeyType="go"
        onSubmitEditing={() => canSubmit && !manyLinks && submit(text)}
        help={params.multiple ? addCopy.multipleLinksHelp : recognised ? recognisedCopy.line(recognised) : addCopy.torrentLinkHelp}
        error={phase === 'invalid' && message ? message : undefined}
        accessibilityLabel={addCopy.link}
      />

      <View style={styles.actions}>
        <Button label={addCopy.paste} icon="clipboard" variant="secondary" onPress={handlePaste} />
        <Button label={addCopy.openTorrent} icon="file" variant="secondary" onPress={handlePickFile} />
        <Button label={linkBatchCopy.importTxt} icon="file" variant="secondary" onPress={() => void handleImportTxt()} />
      </View>
      {manyLinks || fileNote ? (
        <Text style={styles.found} accessibilityLiveRegion="polite">
          {fileNote ?? linkBatchCopy.found(found.length)}
        </Text>
      ) : null}

      {choiceNode}

      <View style={styles.gap}>
        {manyLinks ? (
          <Button label={linkBatchCopy.review(found.length)} size="lg" fullWidth onPress={() => review()} />
        ) : (
          <Button label={addCopy.getInfo} size="lg" fullWidth disabled={!canSubmit} onPress={() => submit(text)} />
        )}
      </View>
    </Screen>
  );
}

const noop = () => {};

/** A folder in the list. Its taps are made here, so a tick in another row leaves it as it is. */
const AddFolderRow = memo(function AddFolderRow({ node, line, state, spoken, onToggle, onEnter, arrivalIndex }: {
  node: DirNode<MetadataFile>;
  line: string;
  state: TickState;
  spoken: string;
  onToggle: (files: readonly MetadataFile[]) => void;
  onEnter: (path: string) => void;
  arrivalIndex?: number;
}) {
  return (
    <FolderRow
      name={node.name}
      line={line}
      state={state}
      showBox
      onToggle={() => onToggle(node.all)}
      onPress={() => onEnter(node.path)}
      accessibilityLabel={spoken}
      boxLabel={folderViewCopy.tickFolder(node.name)}
      arrivalIndex={arrivalIndex}
    />
  );
});

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    inputContent: { padding: spacing.lg, gap: spacing.md },
    riskTop: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    found: { ...type.body, fontSize: type.size.md, color: c.textMuted },
    askCard: { padding: spacing.md, gap: spacing.sm },
    askTitle: { ...type.bodyStrong, fontSize: type.size.lg, color: c.text },
    gap: { marginTop: spacing.sm },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xxxl },
    heading: { ...type.bodyStrong, fontSize: type.size.xl, color: c.text, textAlign: 'center' },
    loadingBar: { width: '70%' },
    metaCenter: { ...type.body, fontSize: type.size.md, color: c.textMuted, textAlign: 'center' },
    listContent: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
    previewHeader: { marginBottom: spacing.md, gap: spacing.sm },
    name: { ...type.mono, fontSize: type.size.lg, color: c.text },
    meta: { ...type.mono, fontSize: type.size.sm, color: c.textMuted },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    footer: { marginTop: spacing.sm, gap: spacing.md },
    picked: { ...type.mono, fontSize: type.size.sm, color: c.textMuted, textAlign: 'center' },
    bar: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      gap: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.bg,
    },
  });
