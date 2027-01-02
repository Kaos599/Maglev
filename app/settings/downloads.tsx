import React from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { Stack, useRouter } from 'expo-router';
import { useSettings } from '../../context/SettingsContext';
import { ListRow, SectionHeader, Toggle } from '../../components/ui';
import { Card, SettingsPage } from '../../components/settings/SettingsParts';
import { ClipboardSetting } from '../../components/settings/ClipboardSetting';
import { PartsSection } from '../../components/settings/PartsSection';
import { RetrySection } from '../../components/settings/RetrySection';
import { quickShareCopy } from '../../constants/copy';

export default function DownloadsSettings() {
  const router = useRouter();
  const { settings, updateSettings } = useSettings();
  const p = settings.power;
  const set = (patch: Partial<typeof p>) => updateSettings((prev) => ({ power: { ...prev.power, ...patch } }));
  return (
    <SettingsPage title={settingsACopy.downloads.addingAndFinishing}>
      <Stack.Screen options={{ headerShown: false }} />
      <SectionHeader title={settingsACopy.downloads.addingDownloads} />
      <Card>
        <ListRow
          title={quickShareCopy.setting.title}
          subtitle={quickShareCopy.setting.subtitle}
          accessory={
            <Toggle
              value={settings.storage.addWithoutAsking}
              onValueChange={(v) => updateSettings((prev) => ({ storage: { ...prev.storage, addWithoutAsking: v } }))}
              accessibilityLabel={quickShareCopy.setting.title}
            />
          }
        />
        <ClipboardSetting />
      </Card>
      <SectionHeader title={settingsACopy.downloads.linkDownloads} />
      <PartsSection />
      <RetrySection />
      <SectionHeader title={settingsACopy.downloads.whenDownloadsFinish} />
      <Card>
        <ListRow
          title={settingsACopy.downloads.closeWhenDone}
          subtitle={settingsACopy.downloads.closeWhenDoneHint}
          accessory={<Toggle value={p.autoExitOnComplete} onValueChange={(v) => set({ autoExitOnComplete: v })} accessibilityLabel={settingsACopy.downloads.closeWhenDone} />}
        />
        <ListRow
          title={settingsACopy.downloads.resumeAfterRestart}
          subtitle={settingsACopy.downloads.resumeAfterRestartHint}
          accessory={<Toggle value={p.resumeAfterRestart} onValueChange={(v) => set({ resumeAfterRestart: v })} accessibilityLabel={settingsACopy.downloads.resumeAfterRestart} />}
        />
      </Card>
      <SectionHeader title={settingsACopy.downloads.torrents} />
      <Card>
        <ListRow
          title={settingsACopy.defaultTrackers.defaultTrackers}
          subtitle={settingsACopy.downloads.defaultTrackersHint}
          onPress={() => router.push('/settings/default-trackers' as never)}
        />
      </Card>
    </SettingsPage>
  );
}
