import React from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { AUTO_RETRY_DELAYS, AUTO_RETRY_MAX_MIN, isAutoRetryDelay } from 'maglev-engine';
import { useSettings } from '../../context/SettingsContext';
import { ListRow, Toggle } from '../ui';
import { Caption, Card, parseIntIn } from './SettingsParts';
import { SliderSetting } from './SliderSetting';

const retryCopy = settingsBCopy.retry;

/** The slider's stops: 0 is Off, the rest are minutes to wait. A typed wait that is not a stop keeps its exact value. */
const STOPS: readonly number[] = [0, ...AUTO_RETRY_DELAYS];

/** "Off", "5 min", "1 h", "90 min": whole hours read as hours, everything else as minutes. */
export const retryWaitText = (min: number): string => {
  if (min === 0) return settingsBCopy.states.off;
  if (min % 60 === 0) return retryCopy.waitHours({ hours: min / 60 });
  return retryCopy.waitMinutes({ minutes: min });
};

/**
 * Wait before a failed link download tries again by itself: Off, a stop on the slider, or any whole number of minutes
 * typed as Custom. Stored as `autoRetry` (off or after) plus `autoRetryDelayMin`; the older four-stop values (1, 5, 15,
 * 60) are stops here, so nothing is converted. Read in Kotlin (WorkManager). Rendered on Settings > Downloads.
 */
export function RetrySection() {
  const { settings, updateSettings } = useSettings();
  const b = settings.bandwidth;
  const value = b.autoRetry === 'off' ? 0 : b.autoRetryDelayMin;

  const pick = (n: number) => {
    if (n === 0) {
      updateSettings((prev) => ({ bandwidth: { ...prev.bandwidth, autoRetry: 'off' } }));
      return;
    }
    if (!isAutoRetryDelay(n)) return;
    updateSettings((prev) => ({ bandwidth: { ...prev.bandwidth, autoRetry: 'after', autoRetryDelayMin: n } }));
  };

  return (
    <>
      <Card>
        <SliderSetting
          label={retryCopy.title}
          stops={STOPS}
          value={value}
          format={retryWaitText}
          onChange={pick}
          customLabel={retryCopy.customDelay}
          exactPosition
          typing={{
            title: retryCopy.title,
            subtitle: retryCopy.inputCaption,
            unit: 'min',
            toText: String,
            parse: (raw) => parseIntIn(raw, 0, AUTO_RETRY_MAX_MIN),
            error: retryCopy.inputError,
          }}
        />
        {b.autoRetry === 'off' ? null : (
          <ListRow
            title={retryCopy.unlimitedTitle}
            subtitle={retryCopy.unlimitedCaption}
            accessory={
              <Toggle
                value={b.autoRetryAlways}
                onValueChange={(v) => updateSettings((prev) => ({ bandwidth: { ...prev.bandwidth, autoRetryAlways: v } }))}
                accessibilityLabel={retryCopy.unlimitedTitle}
              />
            }
          />
        )}
      </Card>
      <Caption>{retryCopy.caption}</Caption>
    </>
  );
}
