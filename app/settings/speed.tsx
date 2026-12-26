import React from 'react';
import { Stack } from 'expo-router';
import { SectionHeader } from '../../components/ui';
import { SettingsPage } from '../../components/settings/SettingsParts';
import { NetworkRestartBanner, useNetworkStatus } from '../../components/settings/NetworkRestartBanner';
import { SpeedSection } from '../../components/settings/SpeedSection';
import { QueueSection } from '../../components/settings/QueueSection';
import { BoostCard } from '../../components/settings/BoostCard';
import { networkCopy } from '../../constants/copy';

/** Asks the downloader on its own, so its answer draws the banner and not the whole page. */
function Restart() {
  const { restartPending, busy, restart } = useNetworkStatus();
  return <NetworkRestartBanner restartPending={restartPending} busy={busy} onRestart={() => void restart()} />;
}

export default function SpeedSettings() {
  return (
    <SettingsPage title="Speed and sharing">
      <Stack.Screen options={{ headerShown: false }} />
      <Restart />
      <SectionHeader title="Speed" />
      <SpeedSection />
      <SectionHeader title={networkCopy.boost.header} />
      <BoostCard />
      <SectionHeader title="Queue" />
      <QueueSection />
    </SettingsPage>
  );
}
