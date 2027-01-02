import React from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { PEER_TIMEOUT_OPTIONS, type PeerTimeoutMins, type SeedingDurationLimit, type SeedingRatioLimit } from 'maglev-engine';
import { useSettings } from '../../context/SettingsContext';
import { ListRow, Toggle } from '../ui';
import { Card, ChipGroup, parseIntIn } from './SettingsParts';
import { SliderSetting } from './SliderSetting';

// Slider stops for the two queue sizes. The engine takes any whole number, but nobody runs more than 100 at once.
const COUNT_STOPS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15, 20, 25, 30, 40, 50, 75, 100];
const COUNT_MAX = 100;
const countTyping = (title: string) => ({
  title,
  subtitle: settingsBCopy.queue.numberRange({ maximum: COUNT_MAX }),
  toText: String,
  parse: (raw: string) => parseIntIn(raw, 1, COUNT_MAX),
  error: settingsBCopy.queue.wholeNumberRange({ maximum: COUNT_MAX }),
});

const RATIOS: { value: SeedingRatioLimit; label: string }[] = [
  { value: 0, label: settingsBCopy.settings.summary.unlimited },
  { value: 1.0, label: '×1' },
  { value: 1.5, label: '×1.5' },
  { value: 2.0, label: '×2' },
  { value: 3.0, label: '×3' },
];
const DURATIONS: { value: SeedingDurationLimit; label: string }[] = [
  { value: 0, label: settingsBCopy.settings.summary.unlimited },
  { value: 3600, label: settingsBCopy.queue.timeoutHours(1) },
  { value: 21600, label: settingsBCopy.queue.timeoutHours(6) },
  { value: 86400, label: settingsBCopy.queue.timeoutHours(24) },
];

const stopCopy = {
  title: settingsBCopy.queue.stopWhenDone,
  subtitle: settingsBCopy.queue.stopWhenDoneCaption,
  limitsWhileOn: settingsBCopy.queue.limitsWhileStopped,
} as const;

const TIMEOUT_LABELS: Record<PeerTimeoutMins, string> = {
  5: settingsBCopy.queue.timeoutMinutes({ minutes: 5 }),
  10: settingsBCopy.queue.timeoutMinutes({ minutes: 10 }),
  30: settingsBCopy.queue.timeoutMinutes({ minutes: 30 }),
  60: settingsBCopy.queue.timeoutHours(1),
  180: settingsBCopy.queue.timeoutHours(3),
  360: settingsBCopy.queue.timeoutHours(6),
  720: settingsBCopy.queue.timeoutHours(12),
  0: settingsBCopy.queue.timeoutNever,
};

/** Active downloads, sharing at once and seeding limits. Rendered on Settings > Speed and sharing. */
export function QueueSection() {
  const { settings, updateSettings } = useSettings();
  const b = settings.bandwidth;

  const set = (field: 'maxActiveDownloads' | 'maxActiveUploads') => (n: number) =>
    updateSettings((prev) => ({ bandwidth: { ...prev.bandwidth, [field]: n } }));

  return (
    <>
      <Card>
        <SliderSetting
          label={settingsBCopy.queue.activeDownloads}
          caption={settingsBCopy.queue.activeDownloadsCaption}
          stops={COUNT_STOPS}
          value={b.maxActiveDownloads}
          format={String}
          onChange={set('maxActiveDownloads')}
          typing={countTyping(settingsBCopy.queue.activeDownloads)}
        />
        <SliderSetting
          label={settingsBCopy.queue.activeUploads}
          stops={COUNT_STOPS}
          value={b.maxActiveUploads}
          format={String}
          onChange={set('maxActiveUploads')}
          typing={countTyping(settingsBCopy.queue.activeUploads)}
        />
        <SliderSetting
          label={settingsBCopy.queue.stopStalled}
          caption={settingsBCopy.queue.stopStalledCaption}
          stops={PEER_TIMEOUT_OPTIONS}
          format={(v) => TIMEOUT_LABELS[v as PeerTimeoutMins]}
          value={b.peerTimeoutMins}
          onChange={(v) => updateSettings((prev) => ({ bandwidth: { ...prev.bandwidth, peerTimeoutMins: v as PeerTimeoutMins } }))}
        />
      </Card>
      <Card>
        <ListRow
          title={stopCopy.title}
          subtitle={stopCopy.subtitle}
          accessory={
            <Toggle
              value={b.stopWhenDone}
              onValueChange={(v) => updateSettings((prev) => ({ bandwidth: { ...prev.bandwidth, stopWhenDone: v } }))}
              accessibilityLabel={stopCopy.title}
            />
          }
        />
        {/* Kept, and still changeable, while the switch is on: a torrent set to keep sharing in its own options
            still stops at these limits. The captions say so. */}
        <ChipGroup
          label={settingsBCopy.queue.shareRatio}
          caption={b.stopWhenDone ? stopCopy.limitsWhileOn : settingsBCopy.queue.shareRatioCaption}
          options={RATIOS}
          value={b.seedingRatioLimit}
          onChange={(v) => updateSettings((prev) => ({ bandwidth: { ...prev.bandwidth, seedingRatioLimit: v } }))}
        />
        <ChipGroup
          label={settingsBCopy.queue.shareDuration}
          caption={b.stopWhenDone ? stopCopy.limitsWhileOn : settingsBCopy.queue.shareDurationCaption}
          options={DURATIONS}
          value={b.seedingDurationLimitSeconds}
          onChange={(v) => updateSettings((prev) => ({ bandwidth: { ...prev.bandwidth, seedingDurationLimitSeconds: v } }))}
        />
      </Card>
    </>
  );
}
