import React from 'react';
import { Card } from './SettingsParts';
import { SliderSetting } from './SliderSetting';
import {
  DOWNLOAD_PART_CHOICES,
  normalizeDownloadParts,
  segmentCount,
  STREAM_CHUNK_CHOICES,
  StreamChunks,
  useLinkDownloadPrefs,
} from '../../utils/prefs/linkDownloads';

const partStops = DOWNLOAD_PART_CHOICES.map(segmentCount);
const partLabels = DOWNLOAD_PART_CHOICES.map(n => n === 'auto' ? 'Auto' : String(n));

/** Parts per download: links, video sites, the browser and playlists, and the video stream parts fetched at once that go with it. Rendered on Settings > Downloads. */
export function PartsSection() {
  const [prefs, update] = useLinkDownloadPrefs();
  return (
    <Card>
      <SliderSetting
        label="Parts per download"
        stops={partStops}
        stopLabels={partLabels}
        value={segmentCount(prefs.downloadParts)}
        format={v => v === 0 ? 'Auto (experimental)' : String(v)}
        onChange={(v) => update({ downloadParts: v === 0 ? 'auto' : normalizeDownloadParts(v) })}
      />
      <SliderSetting
        label="Video stream parts at once"
        stops={STREAM_CHUNK_CHOICES}
        value={prefs.streamChunks}
        format={String}
        onChange={(v) => update({ streamChunks: v as StreamChunks })}
      />
    </Card>
  );
}
