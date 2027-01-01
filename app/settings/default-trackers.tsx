import React, { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { haptic } from '../../constants/haptics';
import { Banner, ListRow, SectionHeader, Toggle } from '../../components/ui';
import { Caption, Card, InputSheet, SettingsPage } from '../../components/settings/SettingsParts';
import { trackerListCopy } from '../../constants/copy';
import { trackerSettings, trackerUrls, changeTrackers, refreshTrackers, subscribeTrackers, type Defaults } from '../../utils/trackers';
import { checkTrackerText } from '../../modules/maglev-engine/src/trackerUrl';

export default function DefaultTrackersSettings() {
  const [field, setField] = useState<'manual' | 'source' | 'retry' | null>(null);
  const [defaults, setDefaults] = useState(trackerSettings);
  useEffect(() => subscribeTrackers(setDefaults), []);
  const [refreshing, setRefreshing] = useState(false);
  const [failedSave, setFailedSave] = useState<Partial<Defaults> | null>(null);
  const [failedImport, setFailedImport] = useState('');
  const saveDefaults = (patch: Partial<Defaults>) => {
    setFailedSave(null);
    void changeTrackers(patch).then(result => {
      haptic(result.scheduleFailed ? 'fail' : 'select');
    }).catch(() => {
      setFailedSave(patch);
      haptic('fail');
    });
  };
  const refresh = (url: string) => {
    setFailedSave(null);
    setFailedImport('');
    setRefreshing(true);
    void refreshTrackers(url).then(result => {
      haptic(result.scheduleFailed ? 'fail' : 'done');
    }).catch(() => {
      setFailedImport(url);
      haptic('fail');
    }).finally(() => setRefreshing(false));
  };
  const retryUrl = failedImport || defaults.source;
  const editAddress = !retryUrl || retryUrl !== defaults.source;

  return (
    <SettingsPage title="Default trackers">
      <Stack.Screen options={{ headerShown: false }} />
      <Caption>These trackers apply only to new public torrents.</Caption>
      <SectionHeader title={trackerListCopy.sources} />
      <Card>
        <ListRow title="Use built-in trackers"
          accessory={<Toggle silent accessibilityLabel="Use built-in trackers" value={defaults.builtIn} onValueChange={builtIn => saveDefaults({ builtIn })} />} />
        <ListRow title="Custom trackers" subtitle="Paste addresses separated by spaces. Clear to remove."
          onPress={() => setField('manual')} />
        <ListRow title="Import from URL" subtitle={defaults.source ? 'Edit or clear the list address.' : 'One tracker per line.'}
          disabled={refreshing} onPress={() => setField('source')} />
        <ListRow title="Refresh every 24 hours"
          accessory={<Toggle silent accessibilityLabel="Refresh every 24 hours" value={defaults.auto} onValueChange={auto => saveDefaults({ auto })} />} />
        <ListRow title="Refresh now" disabled={refreshing || !defaults.source}
          onPress={() => refresh(defaults.source)} value={refreshing ? 'Updating…' : undefined} />
      </Card>
      <Caption>{trackerListCopy.count(trackerUrls(defaults).length)} · {defaults.updated ? 'Updated ' + new Date(defaults.updated).toLocaleString() : 'No list imported yet'}</Caption>
      {failedSave ? (
        <Banner tone="danger" title={trackerListCopy.saveFailed} actionLabel={trackerListCopy.retry}
          onAction={() => saveDefaults(failedSave)} />
      ) : defaults.scheduleFailed ? (
        <Banner tone="danger" title={trackerListCopy.scheduleFailed} actionLabel={trackerListCopy.retry}
          onAction={() => saveDefaults({})} />
      ) : null}
      {!refreshing && (failedImport || defaults.failed) ? (
        <Banner tone="danger" title={editAddress ? trackerListCopy.importFailed : trackerListCopy.refreshFailed}
          actionLabel={editAddress ? trackerListCopy.edit : trackerListCopy.retry}
          onAction={() => editAddress ? setField('retry') : refresh(retryUrl)} />
      ) : null}
      <InputSheet inputKind="host" visible={field === 'manual'} title="Custom trackers" initial={defaults.manual}
        validate={text => {
          const checked = checkTrackerText(text);
          return !text.trim() || checked.ok ? null : checked.message;
        }}
        onClose={() => setField(null)} onSubmit={text => {
          const checked = checkTrackerText(text);
          saveDefaults({ manual: checked.ok ? checked.urls.join(' ') : '' });
          setField(null);
        }} />
      <InputSheet inputKind="url" visible={field === 'source' || field === 'retry'} title="Import from URL" initial={field === 'retry' ? retryUrl : defaults.source}
        validate={text => (!text && field !== 'retry') || /^https:\/\/[^\s/@]+(?:\/\S*)?$/.test(text) ? null : trackerListCopy.invalidSource}
        onClose={() => setField(null)} onSubmit={text => {
          if (text) refresh(text);
          else {
            setFailedImport('');
            saveDefaults({ source: '', imported: [], updated: 0, failed: false });
          }
          setField(null);
        }} />
    </SettingsPage>
  );
}
