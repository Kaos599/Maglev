import React from 'react';
import { settingsBCopy } from '../../constants/settingsBCopy.ts';
import { Stack } from 'expo-router';
import { useSettings } from '../../context/SettingsContext';
import { ListRow, Toggle } from '../../components/ui';
import { Card, SettingsPage, parseIntIn } from '../../components/settings/SettingsParts';
import { SliderSetting } from '../../components/settings/SliderSetting';

// Every 5%; a typed value can be any whole percent and the thumb rests on the nearest stop.
const CUTOFF_STOPS = Array.from({ length: 21 }, (_, i) => i * 5);

export default function PowerSettings() {
  const { settings, updateSettings } = useSettings();
  const p = settings.power;
  const set = (patch: Partial<typeof p>) => updateSettings((prev) => ({ power: { ...prev.power, ...patch } }));
  return (
    <SettingsPage title={settingsBCopy.power.title}>
      <Stack.Screen options={{ headerShown: false }} />
      <Card>
        <ListRow
          title={settingsBCopy.power.chargingOnly}
          subtitle={settingsBCopy.power.chargingOnlyCaption}
          accessory={<Toggle value={p.downloadOnlyWhileCharging} onValueChange={(v) => set({ downloadOnlyWhileCharging: v })} accessibilityLabel={settingsBCopy.power.chargingOnly} />}
        />
      </Card>
      <Card>
        <SliderSetting
          label={settingsBCopy.power.batteryCutoff}
          caption={settingsBCopy.power.batteryCutoffCaption}
          stops={CUTOFF_STOPS}
          value={p.batteryCutoffThreshold}
          format={(v) => (v === 0 ? settingsBCopy.states.off : settingsBCopy.power.batteryCutoffValue({ percent: v }))}
          onChange={(v) => set({ batteryCutoffThreshold: v })}
          typing={{
            title: settingsBCopy.power.batteryCutoff,
            subtitle: settingsBCopy.power.batteryCutoffInput,
            unit: '%',
            toText: String,
            parse: (raw) => parseIntIn(raw, 0, 100),
            error: settingsBCopy.power.batteryCutoffError,
          }}
        />
      </Card>
    </SettingsPage>
  );
}
