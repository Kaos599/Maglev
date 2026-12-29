import { trackerSettings, trackerUrls, changeTrackers, refreshTrackers, type Defaults } from '../../utils/trackers';
import { checkTrackerText } from '../../modules/maglev-engine/src/trackerUrl';
import React, { useRef, useState } from 'react';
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
import { blocklistSubtitle } from '../../utils/networkStatus';

type Field = 'manual' | 'source' | 'port' | 'proxyHost' | 'proxyPort' | 'proxyUser' | 'proxyPass';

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
  const [defaults, setDefaults] = useState(trackerSettings);
  const [refreshing, setRefreshing] = useState(false);
  const [trackerError, setTrackerError] = useState(false);
  const saveDefaults = (patch: Partial<Defaults>) => {
    setTrackerError(false);
    void changeTrackers(patch).then(setDefaults).catch(() => {
      setDefaults(trackerSettings());
      setTrackerError(true);
    });
  };
  const refresh = (url: string) => {
    setTrackerError(false);
    setRefreshing(true);
    void refreshTrackers(url).then(setDefaults).catch(() => {
      const saved = trackerSettings();
      setDefaults(saved);
      setTrackerError(!saved.failed);
    }).finally(() => setRefreshing(false));
  };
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

      <SectionHeader title="Connection" />
      <Card>
        <ListRow title="Incoming port" value={String(n.listeningPort)} onPress={() => setField('port')} />
        <ListRow title="UPnP" subtitle="Open the port on your router." accessory={sw('UPnP', n.upnpEnabled, (v) => set({ upnpEnabled: v }))} />
        <ListRow title="DHT" subtitle="Find peers without a tracker." accessory={sw('DHT', n.dhtEnabled, (v) => set({ dhtEnabled: v }))} />
        <ListRow title="Local peer discovery" subtitle="Find peers on your Wi-Fi." accessory={sw('Local peer discovery', n.lsdEnabled, (v) => set({ lsdEnabled: v }))} />
      </Card>

      <SectionHeader title="Default trackers" />
      <Card>
        <ListRow title="Use built-in trackers" subtitle="For new public torrents only."
          accessory={sw('Use built-in trackers', defaults.builtIn, builtIn => saveDefaults({ builtIn }))} />
        <ListRow title="Custom trackers" subtitle="Paste addresses separated by spaces. Clear to remove."
          onPress={() => setField('manual')} />
        <ListRow title="Import from URL" subtitle={defaults.source ? 'Edit or clear the list address.' : 'One tracker per line.'}
          disabled={refreshing} onPress={() => setField('source')} />
        <ListRow title="Refresh every 24 hours" accessory={sw('Refresh every 24 hours', defaults.auto, auto => saveDefaults({ auto }))} />
        <ListRow title="Refresh now" disabled={refreshing || !defaults.source}
          onPress={() => refresh(defaults.source)} value={refreshing ? 'Updating…' : undefined} />
      </Card>
      <Caption>{trackerUrls(defaults).length} trackers · {defaults.updated ? 'Updated ' + new Date(defaults.updated).toLocaleString() : 'No list imported yet'}</Caption>
      {defaults.scheduleFailed ? <Caption>List saved. Android couldn’t update the refresh schedule. Check background permissions and try again.</Caption> : null}
      {trackerError ? <Caption>Check storage and background permissions, then try again.</Caption> : null}
      {defaults.failed ? <Caption>Couldn’t update. Your previous list is still in use.</Caption> : null}
      <InputSheet visible={field === 'manual'} title="Custom trackers" initial={defaults.manual}
        validate={text => {
          const checked = checkTrackerText(text);
          return !text.trim() || checked.ok ? null : checked.message;
        }}
        onClose={() => setField(null)} onSubmit={text => {
          const checked = checkTrackerText(text);
          saveDefaults({ manual: checked.ok ? checked.urls.join(' ') : '' });
          setField(null);
        }} />
      <InputSheet visible={field === 'source'} title="Import from URL" initial={defaults.source}
        validate={text => !text || /^https:\/\/[^\s/@]+(?:\/\S*)?$/.test(text) ? null : 'Enter an HTTPS address.'}
        onClose={() => setField(null)} onSubmit={text => {
          if (text) refresh(text);
          else saveDefaults({ source: '', imported: [], updated: 0, failed: false });
          setField(null);
        }} />

      <SectionHeader title="Proxy" />
      <Card>
        <ListRow title="SOCKS5 proxy" accessory={sw('SOCKS5 proxy', n.proxy.enabled, (v) => setProxy({ enabled: v, type: 'SOCKS5' }))} />
        {n.proxy.enabled ? (
          <>
            <ListRow title="Host" value={proxyHostValue} onPress={() => setField('proxyHost')} />
            <ListRow title="Port" value={String(n.proxy.port)} onPress={() => setField('proxyPort')} />
            <ListRow title="Username" value={n.proxy.username || 'None'} onPress={() => setField('proxyUser')} />
            <ListRow title="Password" value={n.proxy.password ? '••••••' : 'None'} onPress={() => setField('proxyPass')} />
          </>
        ) : null}
      </Card>
      <Caption>Peer and web traffic only</Caption>

      <SectionHeader title="Encryption" />
      <Card>
        <ListRow title={copy.encryptionTitle} subtitle={encryption.title} pressableRef={encryptionRowRef} onPress={() => setEncryptionOpen(true)} />
      </Card>
      <Caption>{copy.encryptionCaption}</Caption>

      <SectionHeader title="IP blocklist" />
      <Card>
        <ListRow
          title="Block bad addresses"
          subtitle={blocklistLine.text}
          subtitleTone={blocklistLine.danger ? 'danger' : undefined}
          accessory={sw('Block bad addresses', n.ipFilterEnabled && !!n.ipFilterPath, (v) => set({ ipFilterEnabled: v && !!n.ipFilterPath }))}
        />
      </Card>
      {fileError ? <Banner tone="danger" title={fileError} actionLabel="Retry" onAction={pickBlocklist} /> : null}
      <Button label={n.ipFilterPath ? 'Choose another file' : 'Choose blocklist file'} variant="secondary" onPress={pickBlocklist} />

      <Sheet visible={encryptionOpen} onClose={() => setEncryptionOpen(false)} title={copy.encryptionTitle} returnFocusRef={encryptionRowRef} testID="encryption-sheet">
        {ENCRYPTION_CHOICES.map((o) => (
          <RadioCard
            key={o.value}
            title={o.title}
            description={o.detail}
            icon={o.icon}
            selected={encryption.value === o.value}
            accessibilityLabel={`${o.title}. ${o.detail}`}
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
        title="Incoming port"
        subtitle="Enter a port from 1024 to 65535."
        initial={String(n.listeningPort)}
        numeric
        validate={(r) => (parseIntIn(r, 1024, 65535) === null ? 'Enter a whole number from 1024 to 65535.' : null)}
        onClose={() => setField(null)}
        onSubmit={(r) => {
          const v = parseIntIn(r, 1024, 65535);
          if (v !== null) set({ listeningPort: v });
          setField(null);
        }}
      />
      <InputSheet
        visible={field === 'proxyHost'}
        title="Proxy host"
        initial={n.proxy.host}
        placeholder="127.0.0.1"
        validate={(r) => (/^[A-Za-z0-9.\-]+$/.test(r) ? null : 'Enter a host name or IP address.')}
        onClose={() => setField(null)}
        onSubmit={(r) => {
          setProxy({ host: r });
          setField(null);
        }}
      />
      <InputSheet
        visible={field === 'proxyPort'}
        title="Proxy port"
        subtitle="Enter a port from 1 to 65535."
        initial={String(n.proxy.port)}
        numeric
        validate={(r) => (parseIntIn(r, 1, 65535) === null ? 'Enter a whole number from 1 to 65535.' : null)}
        onClose={() => setField(null)}
        onSubmit={(r) => {
          const v = parseIntIn(r, 1, 65535);
          if (v !== null) setProxy({ port: v });
          setField(null);
        }}
      />
      <InputSheet
        visible={field === 'proxyUser'}
        title="Proxy username"
        subtitle="Leave empty for none."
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
        title="Proxy password"
        subtitle="Leave empty for none."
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
