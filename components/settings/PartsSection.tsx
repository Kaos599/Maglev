import React from 'react';
import { touch } from '../../constants/theme';
import { Card, ChipGroup } from './SettingsParts';
import { SliderSetting } from './SliderSetting';
import {
  DOWNLOAD_PART_CHOICES,
  STREAM_CHUNK_CHOICES,
  StreamChunks,
  useLinkDownloadPrefs,
} from '../../utils/prefs/linkDownloads';

// Ten stops crowd the slider on small screens. Each option gets its own full-size target.
const partOptions = DOWNLOAD_PART_CHOICES.map(value => ({
  value,
  label: value === 'auto' ? 'Auto (experimental)' : String(value),
}));

/** Parts per download: links, video sites, the browser and playlists, and the video stream parts fetched at once that go with it. Rendered on Settings > Downloads. */
export function PartsSection() {
  const [prefs, update] = useLinkDownloadPrefs();
  return (
    <Card>
      <ChipGroup
        label="Parts per download"
        options={partOptions}
        minChipWidth={touch.min}
        value={prefs.downloadParts}
        onChange={(downloadParts) => update({ downloadParts })}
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
