import React from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { Stack, useRouter } from 'expo-router';
import { useSettings } from '../../context/SettingsContext';
import { ListRow, Toggle } from '../../components/ui';
import { Card, SettingsPage } from '../../components/settings/SettingsParts';
import { NetworkRestartBanner, useNetworkStatus } from '../../components/settings/NetworkRestartBanner';
import { networkAdvancedCopy as advanced } from '../../constants/copy';

/** Asks the downloader on its own, so its answer draws the banner and not the whole page. */
function Restart() {
  const { restartPending, busy, restart } = useNetworkStatus();
  return <NetworkRestartBanner restartPending={restartPending} busy={busy} onRestart={() => void restart()} />;
}

export default function NetworkSettings() {
  const { settings, updateSettings } = useSettings();
  const router = useRouter();
  const n = settings.network;

  const set = (patch: Partial<typeof n>) => updateSettings((prev) => ({ network: { ...prev.network, ...patch } }));
  const sw = (label: string, value: boolean, onValueChange: (v: boolean) => void) => (
    <Toggle value={value} onValueChange={onValueChange} accessibilityLabel={label} />
  );

  return (
    <SettingsPage title={settingsACopy.network.network}>
      <Stack.Screen options={{ headerShown: false }} />
      <Restart />

      <Card>
        <ListRow
          title={settingsACopy.network.wiFiOnly}
          subtitle={settingsACopy.network.wifiOnlyHint}
          accessory={sw(settingsACopy.network.wiFiOnly, n.wifiOnly, (v) => set({ wifiOnly: v }))}
        />
        <ListRow
          title={settingsACopy.network.shareOnMobileData}
          subtitle={settingsACopy.network.shareOnMobileDataHint}
          accessory={sw(settingsACopy.network.shareOnMobileData, n.seedOnMobileData, (v) => set({ seedOnMobileData: v }))}
        />
        <ListRow
          title={settingsACopy.network.onlyDownloadOverAVPN}
          subtitle={settingsACopy.network.vpnOnlyHint}
          accessory={sw(settingsACopy.network.onlyDownloadOverAVPN, n.vpnOnly, (v) => set({ vpnOnly: v }))}
        />
      </Card>

      <Card>
        <ListRow
          title={advanced.rowTitle}
          subtitle={advanced.rowSubtitle}
          onPress={() => router.push('/settings/network-advanced' as never)}
        />
      </Card>
    </SettingsPage>
  );
}
