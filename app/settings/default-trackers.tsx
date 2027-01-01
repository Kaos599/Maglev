import React, { useEffect, useState } from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { formatDateTime } from '../../utils/i18n/locale.ts';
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
    <SettingsPage title={settingsACopy.defaultTrackers.defaultTrackers}>
      <Stack.Screen options={{ headerShown: false }} />
      <Caption>{settingsACopy.defaultTrackers.publicTorrentsHint}</Caption>
      <SectionHeader title={trackerListCopy.sources} />
      <Card>
        <ListRow title={settingsACopy.defaultTrackers.useBuiltInTrackers}
          accessory={<Toggle silent accessibilityLabel={settingsACopy.defaultTrackers.useBuiltInTrackers} value={defaults.builtIn} onValueChange={builtIn => saveDefaults({ builtIn })} />} />
        <ListRow title={settingsACopy.defaultTrackers.customTrackers} subtitle={settingsACopy.defaultTrackers.customTrackersHint}
          onPress={() => setField('manual')} />
        <ListRow title={settingsACopy.defaultTrackers.importFromURL} subtitle={defaults.source ? settingsACopy.defaultTrackers.editSourceHint : settingsACopy.defaultTrackers.oneTrackerPerLine}
          disabled={refreshing} onPress={() => setField('source')} />
        <ListRow title={settingsACopy.defaultTrackers.refreshEvery24Hours}
          accessory={<Toggle silent accessibilityLabel={settingsACopy.defaultTrackers.refreshEvery24Hours} value={defaults.auto} onValueChange={auto => saveDefaults({ auto })} />} />
        <ListRow title={settingsACopy.defaultTrackers.refreshNow} disabled={refreshing || !defaults.source}
          onPress={() => refresh(defaults.source)} value={refreshing ? settingsACopy.defaultTrackers.updating : undefined} />
      </Card>
      <Caption>{trackerListCopy.count(trackerUrls(defaults).length)} · {defaults.updated ? settingsACopy.defaultTrackers.updatedAt({ date: formatDateTime(new Date(defaults.updated)) }) : settingsACopy.defaultTrackers.noListImportedYet}</Caption>
      {failedSave ? (
        <Banner tone="danger" title={trackerListCopy.saveFailed} actionLabel={trackerListCopy.retry}
          onAction={() => saveDefaults(failedSave)} />
      ) : defaults.scheduleFailed ? (
        <Banner tone="danger" title={settingsACopy.defaultTrackers.refreshScheduleFailed} actionLabel={trackerListCopy.retry}
          onAction={() => saveDefaults({})} />
      ) : null}
      {!refreshing && (failedImport || defaults.failed) ? (
        <Banner tone="danger" title={editAddress ? settingsACopy.defaultTrackers.importFailed : settingsACopy.defaultTrackers.refreshFailed}
          actionLabel={editAddress ? trackerListCopy.edit : trackerListCopy.retry}
          onAction={() => editAddress ? setField('retry') : refresh(retryUrl)} />
      ) : null}
      <InputSheet inputKind="host" visible={field === 'manual'} title={settingsACopy.defaultTrackers.customTrackers} initial={defaults.manual}
        validate={text => {
          const checked = checkTrackerText(text);
          return !text.trim() || checked.ok ? null : checked.message;
        }}
        onClose={() => setField(null)} onSubmit={text => {
          const checked = checkTrackerText(text);
          saveDefaults({ manual: checked.ok ? checked.urls.join(' ') : '' });
          setField(null);
        }} />
      <InputSheet inputKind="url" visible={field === 'source' || field === 'retry'} title={settingsACopy.defaultTrackers.importFromURL} initial={field === 'retry' ? retryUrl : defaults.source}
        validate={text => (!text && field !== 'retry') || /^https:\/\/[^\s/@]+(?:\/\S*)?$/.test(text) ? null : settingsACopy.defaultTrackers.invalidSource}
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
