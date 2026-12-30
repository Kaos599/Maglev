import React from 'react';
import { useWindowDimensions } from 'react-native';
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
const partLabels = DOWNLOAD_PART_CHOICES.map((value, index) =>
  index % 3 === 0 ? (value === 'auto' ? 'Auto' : String(value)) : '',
);

/** Parts per download: links, video sites, the browser and playlists, and the video stream parts fetched at once that go with it. Rendered on Settings > Downloads. */
export function PartsSection() {
  const { fontScale } = useWindowDimensions();
  const [prefs, update] = useLinkDownloadPrefs();
  return (
    <Card>
      <SliderSetting
        label="Parts per download"
        stops={partStops}
        stopLabels={fontScale > 1.25 ? undefined : partLabels}
        value={DOWNLOAD_PART_CHOICES.indexOf(prefs.downloadParts)}
        format={(index) => index === 0 ? 'Auto (experimental)' : String(DOWNLOAD_PART_CHOICES[index])}
        onChange={(index) => update({ downloadParts: DOWNLOAD_PART_CHOICES[index] })}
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
