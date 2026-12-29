import React, { useEffect, useState } from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { formatDateTime } from '../../utils/i18n/locale.ts';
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
    <SettingsPage title={settingsACopy.defaultTrackers.defaultTrackers}>
      <Stack.Screen options={{ headerShown: false }} />
      <Caption>{settingsACopy.defaultTrackers.publicTorrentsHint}</Caption>
      <Card>
        <ListRow title={settingsACopy.defaultTrackers.useBuiltInTrackers}
          accessory={<Toggle accessibilityLabel={settingsACopy.defaultTrackers.useBuiltInTrackers} value={defaults.builtIn} onValueChange={builtIn => saveDefaults({ builtIn })} />} />
        <ListRow title={settingsACopy.defaultTrackers.customTrackers} subtitle={settingsACopy.defaultTrackers.customTrackersHint}
          onPress={() => setField('manual')} />
        <ListRow title={settingsACopy.defaultTrackers.importFromURL} subtitle={defaults.source ? settingsACopy.defaultTrackers.editSourceHint : settingsACopy.defaultTrackers.oneTrackerPerLine}
          disabled={refreshing} onPress={() => setField('source')} />
        <ListRow title={settingsACopy.defaultTrackers.refreshEvery24Hours}
          accessory={<Toggle accessibilityLabel={settingsACopy.defaultTrackers.refreshEvery24Hours} value={defaults.auto} onValueChange={auto => saveDefaults({ auto })} />} />
        <ListRow title={settingsACopy.defaultTrackers.refreshNow} disabled={refreshing || !defaults.source}
          onPress={() => refresh(defaults.source)} value={refreshing ? settingsACopy.defaultTrackers.updating : undefined} />
      </Card>
      <Caption>{trackerListCopy.count(trackerUrls(defaults).length)} · {defaults.updated ? settingsACopy.defaultTrackers.updatedAt({ date: formatDateTime(new Date(defaults.updated)) }) : settingsACopy.defaultTrackers.noListImportedYet}</Caption>
      {defaults.scheduleFailed ? <Caption>{settingsACopy.defaultTrackers.refreshScheduleFailed}</Caption> : null}
      {trackerError ? <Caption>{settingsACopy.defaultTrackers.permissionsHint}</Caption> : null}
      {defaults.failed ? <Caption>{defaults.source
        ? settingsACopy.defaultTrackers.refreshFailed
        : settingsACopy.defaultTrackers.importFailed}</Caption> : null}
      <InputSheet visible={field === 'manual'} title={settingsACopy.defaultTrackers.customTrackers} initial={defaults.manual}
        validate={text => {
          const checked = checkTrackerText(text);
          return !text.trim() || checked.ok ? null : checked.message;
        }}
        onClose={() => setField(null)} onSubmit={text => {
          const checked = checkTrackerText(text);
          saveDefaults({ manual: checked.ok ? checked.urls.join(' ') : '' });
          setField(null);
        }} />
      <InputSheet visible={field === 'source'} title={settingsACopy.defaultTrackers.importFromURL} initial={defaults.source}
        validate={text => !text || /^https:\/\/[^\s/@]+(?:\/\S*)?$/.test(text) ? null : settingsACopy.defaultTrackers.invalidSource}
        onClose={() => setField(null)} onSubmit={text => {
          if (text) refresh(text);
          else saveDefaults({ source: '', imported: [], updated: 0, failed: false });
          setField(null);
        }} />
    </SettingsPage>
  );
}
