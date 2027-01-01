import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { maglevEngine, type DownloadOptions, type DownloadSnapshot, type EngineResult } from 'maglev-engine';
import { useEngineActions, useEngineState, useEngineTelemetry } from '../../context/EngineContext';
import { useSettings } from '../../context/SettingsContext';
import { useUpdatePrefs } from '../../utils/prefs/update';
import { buildVideoSiteInfo, engineHeaders, audioLanguageOption, partsOption, photoPage, postLink, videoSiteName } from '../../utils/videoSites';
import { isVideoSiteUrl } from '../../utils/videoSites';
import { loadPlaybackSupport } from '../../utils/playbackSupport';
import { privateReadMode } from '../../utils/signIn';
import {
  forgetLeftWaits,
  hasPhotoOrigin,
  hasVideoOrigin,
  matchesMarkedVideo,
  isPhotoName,
  noteRefreshFailed,
  noteRefreshWorked,
  optionMatchesDownloadKind,
  pickSameOption,
  pickSamePhoto,
  refreshMarksVersion,
  refreshReadId,
  shouldRefresh,
  subscribeRefreshMarks,
} from '../../utils/videoSiteRefresh';

/**
 * Draws the caller again whenever a read's outcome was noted: a failed read changes no snapshot, but the row of a
 * paused wait then says why it waits instead of Paused (`downloadStatus`, `downloadActions`).
 */
export function useRefreshMarks(): number {
  return useSyncExternalStore(subscribeRefreshMarks, refreshMarksVersion, refreshMarksVersion);
}

type RefreshUrl = (id: string, url: string, options?: import('maglev-engine').DownloadOptions) => Promise<EngineResult>;

/**
 * Gets fresh links for a video-site download whose link was refused or expired: reads the page again and gives the
 * download the same quality's new links. Answers `ok` when the download took them; otherwise `code` is the engine's
 * answer to the new link (`FILE_CHANGED` when it is another file, so Paste new link can say so) or `READ_FAILED` when
 * the read gave no link to try. Never throws.
 *
 * The automatic try never updates yt-dlp first (a refused link must not wait on a download). When that try fails the
 * card says "Video sites need an update"; its Update button passes `updateFirst` and does the update, then this again.
 *
 * `page` is a page link the person pasted on the download's page (Paste new link): it is read instead of the saved
 * page, and it becomes the download's page only when the engine takes the new link as the same file (it keeps the old
 * page on any refusal). Only the automatic tries count towards giving up on an unlisted page.
 *
 * When the read gave a link, `link` is that link and the options it went with, so "Start over with this link" sends
 * the same with `restart` (the pasted page itself is no file the engine could start).
 *
 * `auto` is the screen's own try. Kotlin may answer `BUSY` to it: the service is reading that page, or the next try isn't
 * due yet. Nothing was read then, so it is no failed read.
 */
export async function refreshVideoSiteDownload(d: DownloadSnapshot, refreshDownloadUrl: RefreshUrl, updateFirst = false, page?: string, auto = false): Promise<RefreshAnswer> {
  const res = await readAgain(d, refreshDownloadUrl, updateFirst, page, auto);
  if (res.ok) noteRefreshWorked(d.id);
  else if (!page && res.code !== NOT_YET.code) noteRefreshFailed(d);
  return res;
}

export type RefreshAnswer = { ok: boolean; code?: string; link?: { url: string; options: DownloadOptions } };

/** The read gave no link to try: no page, a failed read, or no row of the download's quality and kind. */
const READ_FAILED: RefreshAnswer = { ok: false, code: 'READ_FAILED' };

/** The page wasn't read: it isn't the screen's turn. */
const NOT_YET: RefreshAnswer = { ok: false, code: 'BUSY' };

/** Gives the engine the read's link and keeps its answer as given: its code says whether the link was another file. */
async function offer(refreshDownloadUrl: RefreshUrl, id: string, url: string, options: DownloadOptions): Promise<RefreshAnswer> {
  const r = await refreshDownloadUrl(id, url, options);
  return r.ok ? { ok: true } : { ok: false, code: r.code ?? 'READ_FAILED', link: { url, options } };
}

/** The video the read is (site and id), so the engine tells another video from this one however its page is spelled. */
function videoOf(info: { site: string; id: string }): Pick<DownloadOptions, 'video'> {
  return info.site && info.id ? { video: { origin: `${info.site}:${info.id}`, key: '' } } : {};
}

/** Mixed-post ids are local to an extractor. Use the saved page even for a pasted replacement. */
function samePostProvider(saved: string | null | undefined, page: string, site: string): boolean {
  const provider = videoSiteName(saved ?? '');
  if (provider !== videoSiteName(page)) return false;
  switch (provider) {
    case 'X': return site === 'Twitter' || site === 'X';
    case 'Instagram': return site === 'Instagram' || site === 'InstagramStory';
    case 'Pinterest': return site === 'Pinterest' || site === 'PinterestCollection';
    default: return false;
  }
}

async function readAgain(d: DownloadSnapshot, refreshDownloadUrl: RefreshUrl, updateFirst: boolean, page: string | undefined, auto: boolean): Promise<RefreshAnswer> {
  const pageUrl = page ?? d.pageUrl;
  if (!pageUrl) return READ_FAILED;
  // The default sign-in mode uses your account only for a site on your sign-in list that asks for it, the same rule
  // the download's first read followed, so a refresh never reaches further than the add did. Sites off the video-host
  // list can be on the sign-in list too (the any-site path asks for an account), so they get the same default.
  const listed = isVideoSiteUrl(pageUrl);
  // A download from a private tab (Stats keeps no site for it) was read without your account, so its fresh links are too,
  // unless you asked for your account when you added it.
  const signIn = privateReadMode(null, d.stats?.noSite === true && d.stats.account !== true);
  try {
    if (updateFirst) await maglevEngine.videoSitesUpdate();
    // Fresh: the download is here because its links expired, so a cached read would hand back the same dead links.
    // A photo is read from its post: the link's place (`img_index`) asks the read for the video at that place, which a mixed
    // post with videos refuses for a photo.
    const photoDownload = !hasVideoOrigin(d.origin) && (hasPhotoOrigin(d.origin) || isPhotoName(d.name)) && !d.stream;
    const readUrl = photoDownload ? postLink(pageUrl) : pageUrl;
    const res = await maglevEngine.videoSitesResolve(readUrl, refreshReadId(d.id, auto), true, signIn);
    if (!res.ok) return res.code === NOT_YET.code ? NOT_YET : READ_FAILED;
    const raw = JSON.parse(res.json);
    // A page off the list that now holds a playlist has no one video to pick, so it takes a pasted link.
    if (!listed && (raw?._type === 'playlist' || Number(raw?.playlist_count) > 1)) return READ_FAILED;
    // The same probe the add used, so the same height gives the same picture (a joined download must keep its format).
    const info = buildVideoSiteInfo(raw, {}, await loadPlaybackSupport());
    if (hasVideoOrigin(d.origin) && !samePostProvider(d.pageUrl, pageUrl, info.site)) return READ_FAILED;
    if (!matchesMarkedVideo(d.origin, info.id)) return READ_FAILED;
    if (photoDownload) {
      const photo = pickSamePhoto(info, pageUrl, d.origin);
      if (!photo) return READ_FAILED;
      // Rust compares page keys for partial files. The original slot remains a stable key:
      // subsequent reads strip it and find the photo by its mark again.
      const key = hasPhotoOrigin(d.origin) && d.downloaded > 0 && d.pageUrl
        ? d.pageUrl : photoPage(pageUrl, photo.position, info.photos.length);
      return offer(refreshDownloadUrl, d.id, photo.url, { pageUrl: key, fromRead: true });
    }
    // The size and the playlist mark pick the same sound file when the site offers several in one codec.
    const option = pickSameOption(info, d.name, d.size, Boolean(d.stream && d.stream.kind !== 'parts'));
    // The row must be the same kind as the download: a playlist row for a playlist stream, a joined video+audio row
    // for a parts download, or a file row for a single file, since the engine reads the new link as the kind it saved.
    if (!option || !optionMatchesDownloadKind(d, option)) return READ_FAILED;
    if (option.stream) {
      // A stream download keeps its quality, sound track and audio choice in the engine; it only needs the new
      // playlist. Same segment count goes on from the next missing segment, otherwise the engine starts it over.
      return offer(refreshDownloadUrl, d.id, option.video.url, { ...audioLanguageOption(option), headers: engineHeaders(option.video), pageUrl, fromRead: true, ...videoOf(info) });
    }
    const parts = partsOption(option);
    // `fromRead`: this link came from a read, so Kotlin adds the cookies that read set (the engine ignores the mark here).
    return offer(refreshDownloadUrl, d.id, option.video.url, {
      ...audioLanguageOption(option),
      headers: engineHeaders(option.video),
      pageUrl,
      fromRead: true,
      ...videoOf(info),
      ...(parts ? { parts } : {}),
      ...(option.extractAudio ? { extractAudio: true } : {}),
    });
  } catch {
    return READ_FAILED;
  }
}

/**
 * Mounted once (root layout). While the app is in the foreground, every video-site download that needs a link because
 * the site refused it is read again here, when Kotlin says its next try is due. In the background the foreground service
 * does it (`LinkRefresh.kt`), except for a private tab's download and an HDR video. On mobile data it waits when "Wi-Fi only" is on.
 */
export function useVideoSiteRefresh(): void {
  const { downloads } = useEngineTelemetry();
  const { onMeteredNetwork } = useEngineState();
  const { refreshDownloadUrl } = useEngineActions();
  const { settings } = useSettings();
  const [updatePrefs] = useUpdatePrefs();
  const asks = useRef(new Map<string, number>());
  const downloadsRef = useRef(downloads);
  downloadsRef.current = downloads;
  const blocked = settings.network.wifiOnly && onMeteredNetwork;

  const run = useCallback(
    (list: DownloadSnapshot[]) => {
      if (AppState.currentState !== 'active' || blocked) return;
      const now = Date.now();
      for (const d of list) {
        if (!shouldRefresh(d, asks.current.get(d.id), now)) continue;
        asks.current.set(d.id, now);
        void refreshVideoSiteDownload(d, refreshDownloadUrl, false, undefined, true);
      }
    },
    [blocked, refreshDownloadUrl],
  );

  useEffect(() => {
    run(downloads);
  }, [downloads, run]);

  // A download that took a link some other way (pasted, Start over) or was removed has no failed read any more.
  useEffect(() => {
    forgetLeftWaits(downloads);
  }, [downloads]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') run(downloadsRef.current);
    });
    return () => sub.remove();
  }, [run]);

  // Video support's "Update automatically" and "Update on mobile data" reach the daily background update (WorkManager) here, at
  // start and on every change. Off cancels it.
  const { videoSitesAuto, videoSitesMobile } = updatePrefs;
  useEffect(() => {
    void maglevEngine.videoSitesConfigure(videoSitesAuto, videoSitesMobile);
  }, [videoSitesAuto, videoSitesMobile]);
}
