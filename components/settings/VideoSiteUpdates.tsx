import React, { useCallback, useEffect, useRef, useState } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { maglevEngine } from 'maglev-engine';
import { useEngineActions } from '../../context/EngineContext';
import { Button, ListRow, SectionHeader, Toggle } from '../ui';
import { Caption, Card } from './SettingsParts';
import { listsCopy } from '../../constants/copy';
import { videoSitesCopy } from '../../constants/selfUpdateCopy';
import { useUpdatePrefs } from '../../utils/prefs/update';
import { getVideoSitesReport, type VideoSitesReport } from '../../utils/videoSitesStatus';
import { relativeTime } from '../../utils/feeds';

/** The library's version name already reads "yt-dlp 2026.11.23"; keep only the number, since Settings never names the library. */
const bareVersion = (v: string | null | undefined): string | null => (v ? v.replace(/^yt-dlp\s+/i, '') : null);

/** Notice text for the video site reader's Check now button. Only this worker's answer can explain this tap. */
function readerNotice(status: string, rawVersion: string | null, failure?: string | null): string {
  const version = bareVersion(rawVersion);
  const n = videoSitesCopy.notices;
  if (status === 'updated') return n.updated(version);
  if (status === 'current') return n.current(version);
  if (failure === 'error') return n.unavailable;
  if (failure === 'timeout') return videoSitesCopy.results.slowStart;
  // A saved rollback can predate this worker. Only the history row describes it.
  if (failure === 'blocked') return n.blocked;
  return n.failed;
}

/** The line under the reader row: why the last check didn't update, or that the built-in copy still runs. */
function readerResult(report: VideoSitesReport | null): string | null {
  if (!report) return null;
  const r = videoSitesCopy.results;
  // The run's own words (Python errors) stay in the debug log; Settings only says which kind of failure it was.
  if (report.result === 'rolledBack') {
    if (report.errorKind === 'timeout') return `${r.rolledBack}\n${r.rolledBackTimeout}`;
    return report.error ? `${r.rolledBack}\n${r.rolledBackError}` : r.rolledBack;
  }
  if (report.result === 'blocked') return r.blocked;
  if (report.result === 'failed') {
    if (report.errorKind === 'error') return r.unavailable;
    if (report.errorKind === 'timeout') return r.slowStart;
    return r.failed(report.error);
  }
  return report.builtIn ? videoSitesCopy.builtIn : null;
}

/** The updater's own report; where it isn't there (an older native build), the version and check time alone. */
async function readReport(): Promise<VideoSitesReport> {
  const full = await getVideoSitesReport();
  if (full) return full;
  const r = await maglevEngine.videoSitesStatus();
  return { version: r.version, lastCheckAt: r.lastCheckAt, result: null, error: null, errorKind: null, builtIn: false };
}

const VIDEO_SITES_CAPTION = settingsBCopy.videoUpdates.intro;

/** "Video support": the reader behind video page links changes often, so the app keeps it current. */
export function VideoSiteUpdates() {
  const { showNotice } = useEngineActions();
  const [prefs, setPrefs] = useUpdatePrefs();
  const [status, setStatus] = useState<VideoSitesReport | null>(null);
  const [checking, setChecking] = useState(false);
  const [waitMessage, setWaitMessage] = useState<string | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    const mine = ++generation.current;
    void readReport().then((r) => {
      if (mine === generation.current) setStatus(r);
    }).catch(() => {});
    return () => {
      generation.current++;
    };
  }, []);
  const check = useCallback(async () => {
    const mine = ++generation.current;
    setChecking(true);
    setWaitMessage(null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Bound the whole interaction, including bridge dispatch and fetching the final report.
      const deadline = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 240_000);
      });
      const result = await Promise.race([deadline, (async () => {
        const res = await maglevEngine.videoSitesUpdate();
        return { res, next: res.ok ? await readReport() : null };
      })()]);
      if (mine !== generation.current) return;
      if (!result) {
        setWaitMessage(videoSitesCopy.results.waiting);
        return;
      }
      const { res, next } = result;
      if (!res.ok) {
        showNotice({ message: videoSitesCopy.notices.failed }, 3000);
        return;
      }
      setStatus(next);
      showNotice({ message: readerNotice(res.status, res.version, res.failure) }, 3000);
    } catch {
      if (mine === generation.current) setWaitMessage(videoSitesCopy.notices.failed);
    } finally {
      clearTimeout(timer);
      if (mine === generation.current) setChecking(false);
    }
  }, [showNotice]);
  const subtitle = status
    ? [videoSitesCopy.readerLine(bareVersion(status.version), status.lastCheckAt ? relativeTime(status.lastCheckAt) : null), readerResult(status)]
        .filter(Boolean)
        .join('\n')
    : ' ';
  return (
    <>
      <SectionHeader title={settingsBCopy.videoUpdates.title} />
      <Caption>{VIDEO_SITES_CAPTION}</Caption>
      <Card>
        <ListRow
          title={settingsBCopy.videoUpdates.autoUpdate}
          subtitle={prefs.videoSitesMobile ? settingsBCopy.videoUpdates.daily : settingsBCopy.videoUpdates.dailyOnWifi}
          accessory={
            <Toggle
              value={prefs.videoSitesAuto}
              onValueChange={(videoSitesAuto) => setPrefs({ videoSitesAuto })}
              accessibilityLabel={settingsBCopy.videoUpdates.autoUpdateAccessibility}
            />
          }
        />
        <ListRow
          title={settingsBCopy.videoUpdates.mobileData}
          accessory={
            <Toggle
              value={prefs.videoSitesMobile}
              onValueChange={(videoSitesMobile) => setPrefs({ videoSitesMobile })}
              accessibilityLabel={settingsBCopy.videoUpdates.mobileData}
            />
          }
        />
        <ListRow
          title={settingsBCopy.videoUpdates.reader}
          subtitle={waitMessage ?? subtitle}
          accessory={
            <Button
              label={listsCopy.checkNow}
              variant="secondary"
              loading={checking}
              onPress={() => void check()}
              accessibilityLabel={settingsBCopy.videoUpdates.checkReaderAccessibility}
            />
          }
        />
      </Card>
    </>
  );
}

