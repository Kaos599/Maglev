import React, { useRef, useState } from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { Stack } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import { blocklistName, storeBlocklist } from '../../utils/ipBlocklist';
import * as DocumentPicker from 'expo-document-picker';
import { settingsStore, type EncryptionMode } from 'maglev-engine';
import { useSettings } from '../../context/SettingsContext';
import { Banner, Button, ListRow, RadioCard, SectionHeader, Sheet, Toggle } from '../../components/ui';
import type { PixelIconName } from '../../components/PixelIcon';
import { Caption, Card, InputSheet, SettingsPage, parseIntIn } from '../../components/settings/SettingsParts';
import { NetworkRestartBanner, useNetworkStatus } from '../../components/settings/NetworkRestartBanner';
import { networkAdvancedCopy as copy, notices } from '../../constants/copy';
import { validProxyHost } from '../../modules/maglev-engine/src/toNativeConfig';
import { blocklistSubtitle } from '../../utils/networkStatus';

type Field = 'port' | 'proxyHost' | 'proxyPort' | 'proxyUser' | 'proxyPass';

// The three encryption choices in the order the sheet shows them, each with its own line.
const ENCRYPTION_CHOICES: { value: EncryptionMode; title: string; detail: string; icon: PixelIconName }[] = [
  { value: 'PREFERRED', title: copy.encryptionPrefer, detail: copy.encryptionPreferDetail, icon: 'shield' },
  { value: 'REQUIRED', title: copy.encryptionRequire, detail: copy.encryptionRequireDetail, icon: 'lock' },
  { value: 'DISABLED', title: copy.encryptionOff, detail: copy.encryptionOffDetail, icon: 'power-off' },
];

/** Torrent internals: port, peer finding, proxy and the IP block list. The everyday network rules stay on Network. */
export default function NetworkAdvancedSettings() {
  const { settings, updateSettings } = useSettings();
  const { restartPending, blocklist, busy, restart } = useNetworkStatus();
  const n = settings.network;
  const [field, setField] = useState<Field | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [encryptionOpen, setEncryptionOpen] = useState(false);
  const encryptionRowRef = useRef(null);

  const set = (patch: Partial<typeof n>) => updateSettings((prev) => ({ network: { ...prev.network, ...patch } }));
  const setProxy = (patch: Partial<typeof n.proxy>) =>
    updateSettings((prev) => ({ network: { ...prev.network, proxy: { ...prev.network.proxy, ...patch } } }));
  const sw = (label: string, value: boolean, onValueChange: (v: boolean) => void) => (
    <Toggle value={value} onValueChange={onValueChange} accessibilityLabel={label} />
  );

  const picking = useRef(false);
  const pickBlocklist = async () => {
    if (picking.current) return;
    picking.current = true;
    setFileError(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
      if (res.canceled || !res.assets?.[0]) return;
      const file = res.assets[0];
      await storeBlocklist(FileSystem, file.uri, file.name, (path) => settingsStore.installBlocklist(path));
    } catch {
      setFileError(notices.inline.readFileFailed);
    } finally {
      picking.current = false;
    }
  };

  const proxyHostValue = n.proxy.host || '—';
  const blocklistLine = blocklistSubtitle(blocklistName(n.ipFilterPath ?? ''), n.ipFilterEnabled && n.ipFilterPath ? blocklist : null);
  const encryption = ENCRYPTION_CHOICES.find((o) => o.value === n.encryption) ?? ENCRYPTION_CHOICES[0];

  return (
    <SettingsPage title={copy.pageTitle}>
      <Stack.Screen options={{ headerShown: false }} />
      <NetworkRestartBanner restartPending={restartPending} busy={busy} onRestart={() => void restart()} />

      <SectionHeader title={settingsACopy.networkAdvanced.connection} />
      <Card>
        <ListRow title={settingsACopy.networkAdvanced.incomingPort} value={String(n.listeningPort)} onPress={() => setField('port')} />
        <ListRow title={settingsACopy.networkAdvanced.upnp} subtitle={settingsACopy.networkAdvanced.upnpHint} accessory={sw(settingsACopy.networkAdvanced.upnp, n.upnpEnabled, (v) => set({ upnpEnabled: v }))} />
        <ListRow title={settingsACopy.networkAdvanced.dht} subtitle={settingsACopy.networkAdvanced.dhtHint} accessory={sw(settingsACopy.networkAdvanced.dht, n.dhtEnabled, (v) => set({ dhtEnabled: v }))} />
        <ListRow title={settingsACopy.networkAdvanced.localPeerDiscovery} subtitle={settingsACopy.networkAdvanced.localPeerDiscoveryHint} accessory={sw(settingsACopy.networkAdvanced.localPeerDiscovery, n.lsdEnabled, (v) => set({ lsdEnabled: v }))} />
      </Card>

      <SectionHeader title={settingsACopy.networkAdvanced.proxy} />
      <Card>
        <ListRow title={settingsACopy.networkAdvanced.socks5Proxy} accessory={sw(settingsACopy.networkAdvanced.socks5Proxy, n.proxy.enabled, (v) => setProxy({ enabled: v, type: 'SOCKS5' }))} />
        {n.proxy.enabled ? (
          <>
            <ListRow title={settingsACopy.networkAdvanced.host} value={proxyHostValue} onPress={() => setField('proxyHost')} />
            <ListRow title={settingsACopy.networkAdvanced.port} value={String(n.proxy.port)} onPress={() => setField('proxyPort')} />
            <ListRow title={settingsACopy.networkAdvanced.username} value={n.proxy.username || settingsACopy.networkAdvanced.none} onPress={() => setField('proxyUser')} />
            <ListRow title={settingsACopy.networkAdvanced.password} value={n.proxy.password ? '••••••' : settingsACopy.networkAdvanced.none} onPress={() => setField('proxyPass')} />
          </>
        ) : null}
      </Card>
      <Caption>{settingsACopy.networkAdvanced.proxyHint}</Caption>

      <SectionHeader title={settingsACopy.networkAdvanced.encryption} />
      <Card>
        <ListRow title={copy.encryptionTitle} subtitle={encryption.title} pressableRef={encryptionRowRef} onPress={() => setEncryptionOpen(true)} />
      </Card>
      <Caption>{copy.encryptionCaption}</Caption>

      <SectionHeader title={settingsACopy.networkAdvanced.ipBlocklist} />
      <Card>
        <ListRow
          title={settingsACopy.networkAdvanced.blockBadAddresses}
          subtitle={blocklistLine.text}
          subtitleTone={blocklistLine.danger ? 'danger' : undefined}
          accessory={sw(settingsACopy.networkAdvanced.blockBadAddresses, n.ipFilterEnabled && !!n.ipFilterPath, (v) => set({ ipFilterEnabled: v && !!n.ipFilterPath }))}
        />
      </Card>
      {fileError ? <Banner tone="danger" title={fileError} actionLabel={settingsACopy.networkAdvanced.retry} onAction={pickBlocklist} /> : null}
      <Button label={n.ipFilterPath ? settingsACopy.networkAdvanced.chooseAnotherFile : settingsACopy.networkAdvanced.chooseBlocklistFile} variant="secondary" onPress={pickBlocklist} />

      <Sheet visible={encryptionOpen} onClose={() => setEncryptionOpen(false)} title={copy.encryptionTitle} returnFocusRef={encryptionRowRef} testID="encryption-sheet">
        {ENCRYPTION_CHOICES.map((o) => (
          <RadioCard
            key={o.value}
            title={o.title}
            description={o.detail}
            icon={o.icon}
            selected={encryption.value === o.value}
            accessibilityLabel={settingsACopy.networkAdvanced.encryptionChoiceAnnouncement({ title: o.title, detail: o.detail })}
            onPress={() => {
              if (encryption.value !== o.value) set({ encryption: o.value });
              setEncryptionOpen(false);
            }}
            testID={`encryption-${o.value}`}
          />
        ))}
        <Caption>{copy.encryptionNote}</Caption>
      </Sheet>
      <InputSheet
        visible={field === 'port'}
        title={settingsACopy.networkAdvanced.incomingPort}
        subtitle={settingsACopy.networkAdvanced.incomingPortHint}
        initial={String(n.listeningPort)}
        numeric
        validate={(r) => (parseIntIn(r, 1024, 65535) === null ? settingsACopy.networkAdvanced.invalidIncomingPort : null)}
        onClose={() => setField(null)}
        onSubmit={(r) => {
          const v = parseIntIn(r, 1024, 65535);
          if (v !== null) set({ listeningPort: v });
          setField(null);
        }}
      />
      <InputSheet
        visible={field === 'proxyHost'}
        title={settingsACopy.networkAdvanced.proxyHost}
        inputKind="host"
        initial={n.proxy.host}
        placeholder="127.0.0.1"
        validate={(r) => (validProxyHost(r) ? null : settingsACopy.networkAdvanced.invalidProxyHost)}
        onClose={() => setField(null)}
        onSubmit={(r) => {
          setProxy({ host: r });
          setField(null);
        }}
      />
      <InputSheet
        visible={field === 'proxyPort'}
        title={settingsACopy.networkAdvanced.proxyPort}
        subtitle={settingsACopy.networkAdvanced.proxyPortHint}
        initial={String(n.proxy.port)}
        numeric
        validate={(r) => (parseIntIn(r, 1, 65535) === null ? settingsACopy.networkAdvanced.invalidProxyPort : null)}
        onClose={() => setField(null)}
        onSubmit={(r) => {
          const v = parseIntIn(r, 1, 65535);
          if (v !== null) setProxy({ port: v });
          setField(null);
        }}
      />
      <InputSheet
        visible={field === 'proxyUser'}
        title={settingsACopy.networkAdvanced.proxyUsername}
        subtitle={settingsACopy.networkAdvanced.proxyLoginHint}
        initial={n.proxy.username ?? ''}
        validate={() => null}
        onClose={() => setField(null)}
        onSubmit={(r) => {
          setProxy({ username: r || undefined });
          setField(null);
        }}
      />
      <InputSheet
        visible={field === 'proxyPass'}
        title={settingsACopy.networkAdvanced.proxyPassword}
        subtitle={settingsACopy.networkAdvanced.proxyLoginHint}
        initial={n.proxy.password ?? ''}
        secure
        validate={() => null}
        onClose={() => setField(null)}
        onSubmit={(r) => {
          setProxy({ password: r || undefined });
          setField(null);
        }}
      />
    </SettingsPage>
  );
}
