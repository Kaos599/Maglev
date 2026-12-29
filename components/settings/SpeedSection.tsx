import React, { useState } from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { SPEED_PRESET_MAP } from 'maglev-engine';
import { useSettings } from '../../context/SettingsContext';
import { ListRow } from '../ui';
import { Card, InputSheet, parseIntIn } from './SettingsParts';
import { SliderSetting } from './SliderSetting';
import { BYTES_PER_MB, SPEED_STOPS, formatMb, parseMb } from '../../utils/speedLimits';

/** Download and upload limits and connections per torrent. Rendered on Settings > Speed and sharing. */
export function SpeedSection() {
  const { settings, updateSettings, setSpeedPreset } = useSettings();
  const b = settings.bandwidth;
  const [conns, setConns] = useState(false);

  // A preset keeps its number in SPEED_PRESET_MAP; only Custom stores the bytes itself. Both keys keep their types,
  // so a saved value and a backup read the same as before.
  const toMb = (preset: keyof typeof SPEED_PRESET_MAP, customBps: number) => {
    const bps = preset === 'CUSTOM' ? customBps : SPEED_PRESET_MAP[preset];
    return bps > 0 ? bps / BYTES_PER_MB : Infinity;
  };
  const save = (dir: 'download' | 'upload') => (mb: number) =>
    mb === Infinity ? setSpeedPreset(dir, 'UNLIMITED') : setSpeedPreset(dir, 'CUSTOM', Math.round(mb * BYTES_PER_MB));
  const typing = (title: string) => ({
    title,
    subtitle: settingsBCopy.speed.limitInput,
    unit: 'MB/s',
    decimal: true,
    toText: (mb: number) => (mb === Infinity ? '' : String(parseFloat(mb.toFixed(2)))),
    parse: parseMb,
    error: settingsBCopy.speed.limitError,
  });

  return (
    <>
      <Card>
        <SliderSetting
          label={settingsBCopy.speed.downloadLimit}
          stops={SPEED_STOPS}
          value={toMb(b.downloadPreset, b.downloadLimitBytesPerSec)}
          format={formatMb}
          exactPosition
          onChange={save('download')}
          typing={typing(settingsBCopy.speed.downloadLimit)}
        />
        <SliderSetting
          label={settingsBCopy.speed.uploadLimit}
          stops={SPEED_STOPS}
          value={toMb(b.uploadPreset, b.uploadLimitBytesPerSec)}
          format={formatMb}
          exactPosition
          onChange={save('upload')}
          typing={typing(settingsBCopy.speed.uploadLimit)}
        />
      </Card>
      <Card>
        <ListRow title={settingsBCopy.speed.connectionsPerTorrent} value={String(b.maxConnectionsPerTorrent)} onPress={() => setConns(true)} />
      </Card>

      <InputSheet
        visible={conns}
        title={settingsBCopy.speed.connectionsPerTorrent}
        subtitle={settingsBCopy.speed.connectionsInput}
        initial={String(b.maxConnectionsPerTorrent)}
        numeric
        validate={(raw) => (parseIntIn(raw, 10, 500) === null ? settingsBCopy.speed.connectionsError : null)}
        onClose={() => setConns(false)}
        onSubmit={(raw) => {
          const n = parseIntIn(raw, 10, 500);
          if (n !== null) updateSettings((prev) => ({ bandwidth: { ...prev.bandwidth, maxConnectionsPerTorrent: n } }));
          setConns(false);
        }}
      />
    </>
  );
}
