import React, { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { ListRow, Toggle } from '../../components/ui';
import { Caption, Card, InputSheet, SettingsPage } from '../../components/settings/SettingsParts';
import { trackerListCopy } from '../../constants/copy';
import { trackerSettings, trackerUrls, changeTrackers, refreshTrackers, subscribeTrackers, type Defaults } from '../../utils/trackers';
import { checkTrackerText } from '../../modules/maglev-engine/src/trackerUrl';

export default function DefaultTrackersSettings() {
  const [field, setField] = useState<'manual' | 'source' | null>(null);
  const [defaults, setDefaults] = useState(trackerSettings);
  useEffect(() => subscribeTrackers(setDefaults), []);
  const [refreshing, setRefreshing] = useState(false);
  const [trackerError, setTrackerError] = useState(false);
  const saveDefaults = (patch: Partial<Defaults>) => {
    setTrackerError(false);
    void changeTrackers(patch).catch(() => setTrackerError(true));
  };
  const refresh = (url: string) => {
    setTrackerError(false);
    setRefreshing(true);
    void refreshTrackers(url).catch(() => {
      setTrackerError(!trackerSettings().failed);
    }).finally(() => setRefreshing(false));
  };

  return (
    <SettingsPage title="Default trackers">
      <Stack.Screen options={{ headerShown: false }} />
      <Caption>These trackers apply only to new public torrents.</Caption>
      <Card>
        <ListRow title="Use built-in trackers"
          accessory={<Toggle accessibilityLabel="Use built-in trackers" value={defaults.builtIn} onValueChange={builtIn => saveDefaults({ builtIn })} />} />
        <ListRow title="Custom trackers" subtitle="Paste addresses separated by spaces. Clear to remove."
          onPress={() => setField('manual')} />
        <ListRow title="Import from URL" subtitle={defaults.source ? 'Edit or clear the list address.' : 'One tracker per line.'}
          disabled={refreshing} onPress={() => setField('source')} />
        <ListRow title="Refresh every 24 hours"
          accessory={<Toggle accessibilityLabel="Refresh every 24 hours" value={defaults.auto} onValueChange={auto => saveDefaults({ auto })} />} />
        <ListRow title="Refresh now" disabled={refreshing || !defaults.source}
          onPress={() => refresh(defaults.source)} value={refreshing ? 'Updating…' : undefined} />
      </Card>
      <Caption>{trackerListCopy.count(trackerUrls(defaults).length)} · {defaults.updated ? 'Updated ' + new Date(defaults.updated).toLocaleString() : 'No list imported yet'}</Caption>
      {defaults.scheduleFailed ? <Caption>List saved. Android couldn’t update the refresh schedule. Check background permissions and try again.</Caption> : null}
      {trackerError ? <Caption>Check storage and background permissions, then try again.</Caption> : null}
      {defaults.failed ? <Caption>{defaults.source
        ? 'Couldn’t update. Your previous list is still in use.'
        : 'Couldn’t import the list. Check the address and try again.'}</Caption> : null}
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
    </SettingsPage>
  );
}
