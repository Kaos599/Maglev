import React from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { Card } from './SettingsParts';
import { SliderSetting } from './SliderSetting';
import {
  DOWNLOAD_PART_CHOICES,
  STREAM_CHUNK_CHOICES,
  StreamChunks,
  useLinkDownloadPrefs,
} from '../../utils/prefs/linkDownloads';

// The track uses positions so the Auto stop never becomes a numeric preference.
const partStops = DOWNLOAD_PART_CHOICES.map((_, index) => index);
function partLabel(index: number) {
  const value = DOWNLOAD_PART_CHOICES[index];
  return value === 'auto' ? settingsBCopy.parts.auto : String(value);
}

/** Parts per download: links, video sites, the browser and playlists, and the video stream parts fetched at once that go with it. Rendered on Settings > Downloads. */
export function PartsSection() {
  const [prefs, update] = useLinkDownloadPrefs();
  return (
    <Card>
      <SliderSetting
        label={settingsBCopy.parts.fileParts}
        stops={partStops}
        value={DOWNLOAD_PART_CHOICES.indexOf(prefs.downloadParts)}
        format={partLabel}
        onChange={(index) => update({ downloadParts: DOWNLOAD_PART_CHOICES[index] })}
      />
      <SliderSetting
        label={settingsBCopy.parts.videoParts}
        stops={STREAM_CHUNK_CHOICES}
        value={prefs.streamChunks}
        format={String}
        onChange={(v) => update({ streamChunks: v as StreamChunks })}
      />
    </Card>
  );
}
