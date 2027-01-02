import React, { useCallback, useRef, useState } from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { Stack, useFocusEffect } from 'expo-router';
import { maglevEngine, type DownloadNoticeMode, type NewsState } from 'maglev-engine';
import { haptic } from '../../constants/haptics';
import { reminderRow } from '../../utils/news';
import { spacing } from '../../constants/theme';
import { useEngineActions, useEngineState } from '../../context/EngineContext';
import { useSettings } from '../../context/SettingsContext';
import { Banner, Button, ListRow, PressableScale, SegmentedControl, Toggle } from '../../components/ui';
import { Card, ChipGroup, SettingsPage } from '../../components/settings/SettingsParts';
import { NotificationPreview } from '../../components/settings/NotificationPreview';
import { notificationsCopy as copy, remindersCopy } from '../../constants/copy';

/** Live Updates (promoted notifications) exist from Android 16 (API 36). */
const LIVE_UPDATES_API = 36;

const s = StyleSheet.create({ pick: { gap: spacing.md }, reminderActions: { padding: spacing.lg, gap: spacing.md } });

const CHOICES: readonly { value: DownloadNoticeMode; label: string }[] = [
  { value: 'summary', label: copy.summaryTitle },
  { value: 'each', label: copy.eachTitle },
];

function Reminders() {
  const [state, setState] = useState<NewsState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const writing = useRef(false);
  const generation = useRef(0);

  const refresh = useCallback(async () => {
    if (writing.current) return;
    const mine = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const next = await maglevEngine.newsState();
      if (mine === generation.current) setState(next);
    } catch {
      if (mine === generation.current) setState(null);
    } finally {
      if (mine === generation.current) setBusy(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    void refresh();
    const sub = AppState.addEventListener('change', status => {
      if (status === 'active') void refresh();
    });
    return () => {
      generation.current++;
      sub.remove();
    };
  }, [refresh]));

  const row = reminderRow(state);
  const { disabled } = row;
  const toggle = async () => {
    // Keep the focused switch available while a save is pending, but ignore repeat presses.
    if (disabled || busy || writing.current) return;
    writing.current = true;
    generation.current++;
    setBusy(true);
    setError('');
    try {
      const next = await maglevEngine.setNewsEnabled(!row.checked);
      setState(next);
      if (!next.locked && next.enabled === row.checked) {
        haptic('fail');
        setError(remindersCopy.failed);
      } else haptic('done');
    } catch {
      setState(null);
      haptic('fail');
      setError(remindersCopy.failed);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };

  const blocked = !!state?.channelBlocked && !state.locked && Number(Platform.Version) >= 26;
  const explanation = blocked ? settingsACopy.notifications.blockedReminderExplanation({ explanation: row.body, blocked: remindersCopy.blocked }) : row.body;
  const announcement = settingsACopy.notifications.remindersAnnouncement({ explanation });
  return (
    <Card>
      {state ? (
        <PressableScale
          accessibilityRole="switch"
          accessibilityLabel={announcement}
          accessibilityState={{ checked: row.checked, disabled, busy }}
          disabled={disabled}
          focusable={!disabled}
          onPress={toggle}
          focusRingOffset={-2}
        >
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <ListRow
              title={settingsACopy.notifications.reminders}
              subtitle={explanation}
              accessory={<Toggle decorative value={row.checked} disabled={disabled} onValueChange={toggle} accessibilityLabel={announcement} />}
            />
          </View>
        </PressableScale>
      ) : (
        <ListRow title={settingsACopy.notifications.reminders} subtitle={busy ? settingsACopy.notifications.checkingReminders : row.body} />
      )}
      {(!state && !busy) || error || blocked ? (
        <View style={s.reminderActions}>
          {!state && !busy ? <Button label={settingsACopy.notifications.retry} variant="secondary" onPress={refresh} /> : null}
          {error || (!state && !busy) ? (
            <View accessibilityLiveRegion="polite">
              <Banner tone="warning" title={remindersCopy.problemTitle} body={error || remindersCopy.unavailable} />
            </View>
          ) : null}
          {blocked ? (
            <Button label={settingsACopy.notifications.openReminderSettings} variant="secondary" fullWidth onPress={() => {
              void maglevEngine.openNotificationSettings('news').catch(() => setError(settingsACopy.notifications.openReminderSettingsFailed));
            }} />
          ) : null}
        </View>
      ) : null}
    </Card>
  );
}

export default function NotificationSettings() {
  const { permissionStatus } = useEngineState();
  const { openLiveUpdateSettings } = useEngineActions();
  const showLiveUpdates = Platform.OS === 'android' && Number(Platform.Version) >= LIVE_UPDATES_API;
  const liveUpdatesOn = permissionStatus?.liveUpdates === 'granted';
  const { settings, updateSettings } = useSettings();
  const notices = settings.notifications;
  const setNotices = (p: Partial<typeof notices>) => updateSettings((prev) => ({ notifications: { ...prev.notifications, ...p } }));

  return (
    <SettingsPage title={settingsACopy.notifications.notifications}>
      <Stack.Screen options={{ headerShown: false }} />
      {Platform.OS === 'android' ? (
        <>
          <Card>
            <ChipGroup
              label={copy.downloadsTitle}
              caption={notices.downloads === 'each' ? copy.eachBody : copy.summaryBody}
              control={
                <View style={s.pick}>
                  <NotificationPreview kind={notices.downloads === 'each' ? 'each' : 'summary'} bigOwn={notices.downloads !== 'each' && notices.bigOwn} />
                  <SegmentedControl<DownloadNoticeMode>
                    options={CHOICES}
                    value={notices.downloads === 'each' ? 'each' : 'summary'}
                    onChange={(downloads) => setNotices({ downloads })}
                    accessibilityLabel={copy.downloadsTitle}
                    testID="download-notices-choice"
                  />
                </View>
              }
            />
          </Card>
          {notices.downloads !== 'each' ? (
            <Card>
              <ListRow
                title={copy.bigTitle}
                titleNumberOfLines={0}
                subtitle={copy.bigBody}
                accessory={<Toggle value={notices.bigOwn} onValueChange={(bigOwn) => setNotices({ bigOwn })} accessibilityLabel={copy.bigTitle} />}
              />
            </Card>
          ) : null}
        </>
      ) : null}
      {Platform.OS === 'android' ? (
        <Card>
          <ListRow
            title={settingsACopy.notifications.finishedDownloadAlerts}
            subtitle={settingsACopy.notifications.finishedDownloadAlertsHint}
            onPress={() => void maglevEngine.openNotificationSettings('completed')}
            accessibilityHint={settingsACopy.notifications.androidSettingsHint}
          />
        </Card>
      ) : null}
      {showLiveUpdates ? (
        <Card>
          <ListRow
            title={settingsACopy.notifications.liveProgressInStatusBar}
            subtitle={settingsACopy.notifications.liveProgressHint}
            value={liveUpdatesOn ? settingsACopy.notifications.on : settingsACopy.notifications.off}
            onPress={() => void openLiveUpdateSettings()}
            accessibilityHint={settingsACopy.notifications.androidSettingsHint}
          />
        </Card>
      ) : null}
      {Platform.OS === 'android' ? <Reminders /> : null}
    </SettingsPage>
  );
}
