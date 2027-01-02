import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Platform, StyleSheet, Text, View } from 'react-native';
import { maglevEngine } from 'maglev-engine';
import { Banner, Button, ButtonPair, ListRow, Screen, Toggle } from '../components/ui';
import { PixelIcon } from '../components/PixelIcon';
import { AllFilesPage } from '../components/onboarding/AllFilesPage';
import { BrandMark } from '../components/onboarding/BrandMark';
import { IconTile } from '../components/onboarding/IconTile';
import { ProgressSquares } from '../components/onboarding/ProgressSquares';
import { StepLayout } from '../components/onboarding/StepLayout';
import { StepSlide } from '../components/onboarding/StepSlide';
import { useEngineActions, useEngineState } from '../context/EngineContext';
import { useSettings } from '../context/SettingsContext';
import { useTheme } from '../context/ThemeContext';
import { ThemeColors, radius, spacing, type } from '../constants/theme';
import { remindersCopy, notices, onboarding as copy } from '../constants/copy';
import { haptic } from '../constants/haptics';
import Constants from 'expo-constants';
import { markFreshPartsInstall } from '../utils/prefs/autoPartsUpgrade';
import { setLastSeenVersion } from '../utils/prefs/highlights';
import { commonCopy } from '../constants/commonCopy.ts';
import { activeDownloadFolder, defaultFolderAccessFailed } from '../utils/downloadFolder';
import { useAllFilesAccess } from '../utils/allFilesAccess';
import type { AllFilesState } from '../modules/maglev-engine/src/MaglevAllFiles';

/** The reminder store gets this long to answer. After that the save counts as failed, so no step stays locked. */
const REMINDER_SAVE_MS = 3000;

function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('The reminder choice was not saved in time')), REMINDER_SAVE_MS);
  });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

type StepId = 'welcome' | 'notifications' | 'allFiles' | 'folder' | 'background' | 'mobileData' | 'news';
type ReminderError = 'locked' | 'unavailable' | 'failed';

const API_LEVEL = typeof Platform.Version === 'number' ? Platform.Version : parseInt(String(Platform.Version), 10) || 0;
const NEEDS_NOTIFICATION_STEP = Platform.OS !== 'android' || API_LEVEL >= 33;
const NEEDS_LEGACY_STORAGE = Platform.OS === 'android' && API_LEVEL <= 29;
const DEFAULT_FOLDER_LABEL = 'Download/Maglev';

const STEPS: StepId[] = NEEDS_NOTIFICATION_STEP
  ? ['welcome', 'notifications', 'allFiles', 'folder', 'background', 'mobileData']
  : ['welcome', 'allFiles', 'folder', 'background', 'mobileData'];
if (Platform.OS === 'android') STEPS.push('news');

/** The steps of this setup. The access to all files is asked for once, and only where it can be given and is not there. */
function stepsFor(access: AllFilesState): StepId[] {
  return access === 'off' ? STEPS : STEPS.filter((s) => s !== 'allFiles');
}

export default function OnboardingScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { settings, updateSettings } = useSettings();
  const { storageStatus, permissionStatus } = useEngineState();
  const { refreshPermissions } = useEngineActions();
  const access = useAllFilesAccess();
  const [index, setIndex] = useState(0);
  // Fixed for this setup, so the row of squares does not change once the access is given.
  const steps = useRef(stepsFor(access)).current;
  // Which way the last move went, so the next step slides in from the right side.
  const [direction, setDirection] = useState<1 | -1>(1);
  const [busy, setBusy] = useState(false);
  const writingNews = useRef(false);
  const [newsError, setNewsError] = useState<ReminderError | null>(null);
  const [folderNote, setFolderNote] = useState<string | null>(null);
  // Wi-Fi only starts off, like the setting. It changes only when the user taps Continue.
  const [wifiOnly, setWifiOnly] = useState(false);
  const [remind, setRemind] = useState(true);
  const [loadingReminders, setLoadingReminders] = useState(true);
  const step = steps[index];

  // An interrupted setup may already have saved a choice or a permanent lock.
  useEffect(() => {
    if (step !== 'news') return;
    let active = true;
    setLoadingReminders(true);
    inTime(maglevEngine.newsState()).then((state) => {
      if (!active) return;
      setRemind(state.enabled && !state.locked);
      setNewsError(state.locked ? 'locked' : null);
    }).catch(() => {
      if (active) setNewsError('unavailable');
    }).finally(() => {
      if (active) setLoadingReminders(false);
    });
    return () => { active = false; };
  }, [step]);

  // A first install never sees the new-feature sheet: remember the installed version.
  const markHighlightsSeen = useCallback(() => {
    markFreshPartsInstall();
    const v = Constants.expoConfig?.version;
    if (v) setLastSeenVersion(v);
  }, []);

  const finish = useCallback(() => {
    markHighlightsSeen();
    updateSettings({ onboarded: true });
  }, [updateSettings, markHighlightsSeen]);

  const saveNetwork = useCallback(() => {
    haptic('commit');
    markHighlightsSeen();
    updateSettings((prev) => ({ network: { ...prev.network, wifiOnly }, onboarded: true }));
  }, [updateSettings, wifiOnly, markHighlightsSeen]);

  const next = useCallback(() => {
    setFolderNote(null);
    if (index >= steps.length - 1) finish();
    else {
      setDirection(1);
      setIndex(index + 1);
    }
  }, [index, finish, steps]);

  // No tap is needed after Android's page: setup goes on as soon as the access is there.
  useEffect(() => {
    if (step === 'allFiles' && access !== 'off') next();
  }, [step, access, next]);

  // Back goes to the previous step. On step 1 the system default (leave the app) applies.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (writingNews.current) return true;
      if (index > 0) {
        setFolderNote(null);
        setDirection(-1);
        // The step for the access has nothing to show once it is there.
        setIndex(steps[index - 1] === 'allFiles' && access !== 'off' ? index - 2 : index - 1);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [index, steps, access]);

  const allowNotifications = useCallback(async () => {
    setBusy(true);
    try {
      const res = await maglevEngine.requestNotifications();
      await refreshPermissions();
      if (res.ok) haptic('done');
    } finally {
      setBusy(false);
    }
    next();
  }, [next, refreshPermissions]);

  const chooseFolder = useCallback(async () => {
    setBusy(true);
    try {
      const res = await maglevEngine.pickDownloadFolder();
      if (defaultFolderAccessFailed(res)) {
        haptic('fail');
        setFolderNote(notices.inline.folderNotDirect);
        return;
      }
      if ('cancelled' in res) return;
      updateSettings({ downloadFolder: { uri: res.uri, displayName: res.displayName, mode: res.mode } });
      setFolderNote(null);
    } catch {
      haptic('fail');
      setFolderNote(notices.inline.folderPickerFailed);
    } finally {
      setBusy(false);
    }
  }, [updateSettings]);

  const useFolder = useCallback(async () => {
    haptic('tap');
    if (NEEDS_LEGACY_STORAGE && permissionStatus?.legacyStorage !== 'granted') {
      setBusy(true);
      try {
        const res = await maglevEngine.requestLegacyStorage();
        const status = await refreshPermissions();
        if (!res.ok || status.legacyStorage === 'denied') {
          setFolderNote(notices.inline.storageRefused);
          return;
        }
      } finally {
        setBusy(false);
      }
    }
    next();
  }, [next, permissionStatus, refreshPermissions]);

  const allowBackground = useCallback(async () => {
    setBusy(true);
    try {
      await maglevEngine.openBatterySettings();
      await refreshPermissions();
    } finally {
      setBusy(false);
    }
    next();
  }, [next, refreshPermissions]);

  const folder = activeDownloadFolder(settings.downloadFolder, storageStatus);
  // On Android 10 and older the public folder only works once storage access is allowed, which "Use this folder" asks
  // for next. Until then the status reads app storage, but the folder this step is about to use is Download/Maglev.
  const legacyAccessPending = NEEDS_LEGACY_STORAGE && permissionStatus?.legacyStorage !== 'granted';
  const folderLabel = folder
    ? folder.displayName
    : storageStatus?.fallback && !legacyAccessPending
      ? commonCopy.onboarding.appStorage
      : DEFAULT_FOLDER_LABEL;

  // A failed opt-out leaves reminders enabled. Offer a retry and an explicit way to leave setup.
  const saveReminders = async (enabled: boolean) => {
    if (busy || writingNews.current) return;
    writingNews.current = true;
    setNewsError(null);
    setBusy(true);
    try {
      const saved = await inTime(maglevEngine.setNewsEnabled(enabled));
      if (enabled !== (saved.enabled && !saved.locked)) {
        // A locked choice can't be turned on again, so the switch goes back off and Finish setup can leave.
        if (saved.locked) setRemind(false);
        return setNewsError(saved.locked ? 'locked' : 'failed');
      }
    } catch {
      return setNewsError('failed');
    } finally {
      writingNews.current = false;
      setBusy(false);
    }
    saveNetwork();
  };

  const reminderError = newsError ? <Text accessibilityLiveRegion="polite" style={styles.caption}>{remindersCopy[newsError]}</Text> : undefined;
  let content: React.ReactNode;
  if (step === 'welcome') {
    content = (
      <StepLayout
        hero={<BrandMark height={96} />}
        title={copy.welcome.title}
        body={copy.welcome.body}
        detail={copy.welcome.detail}
        extra={reminderError}
        actions={
          <ButtonPair>
            <Button label={commonCopy.onboarding.getStarted} size="lg" fullWidth disabled={busy} onPress={next} />
            <Button label={commonCopy.onboarding.skipSetup} variant="secondary" size="lg" fullWidth loading={busy} onPress={finish} />
          </ButtonPair>
        }
      />
    );
  } else if (step === 'notifications') {
    content = (
      <StepLayout
        hero={<IconTile name="bell" />}
        title={copy.notifications.title}
        body={copy.notifications.body}
        actions={
          <ButtonPair>
            <Button label={commonCopy.onboarding.allow} size="lg" fullWidth loading={busy} onPress={allowNotifications} />
            <Button label={commonCopy.onboarding.notNow} variant="secondary" size="lg" fullWidth disabled={busy} onPress={next} />
          </ButtonPair>
        }
      />
    );
  } else if (step === 'allFiles') {
    content = <AllFilesPage />;
  } else if (step === 'folder') {
    content = (
      <StepLayout
        hero={<IconTile name="folder" />}
        title={copy.folder.title}
        body={copy.folder.body}
        extra={
          <View style={styles.folderWrap}>
            <View style={styles.folderRow} accessible accessibilityLabel={commonCopy.onboarding.currentFolder({ folder: folderLabel })}>
              <PixelIcon name="folder" size={20} color={colors.textMuted} />
              <Text style={styles.folderText} numberOfLines={1} ellipsizeMode="middle">
                {folderLabel}
              </Text>
            </View>
            {folder?.mode === 'staging' ? (
              <Text style={styles.caption}>{commonCopy.onboarding.finishedFilesCopied}</Text>
            ) : null}
            {folderNote ? <Banner tone="warning" title={folderNote} /> : null}
          </View>
        }
        actions={
          <>
            <Button label={commonCopy.onboarding.chooseAnother} variant="secondary" fullWidth disabled={busy} onPress={chooseFolder} />
            <ButtonPair>
              <Button label={commonCopy.onboarding.useThisFolder} size="lg" fullWidth loading={busy} onPress={useFolder} />
              <Button label={commonCopy.onboarding.skip} variant="secondary" size="lg" fullWidth disabled={busy} onPress={next} />
            </ButtonPair>
          </>
        }
      />
    );
  } else if (step === 'background') {
    content = (
      <StepLayout
        hero={<IconTile name="power" />}
        title={copy.background.title}
        body={copy.background.body}
        actions={
          <ButtonPair>
            <Button label={commonCopy.onboarding.openBatterySettings} size="lg" fullWidth loading={busy} onPress={allowBackground} />
            <Button label={commonCopy.onboarding.skip} variant="secondary" size="lg" fullWidth disabled={busy} onPress={next} />
          </ButtonPair>
        }
      />
    );
  } else if (step === 'mobileData') {
    content = (
      <StepLayout
        hero={<IconTile name="wifi" />}
        title={copy.mobileData.title}
        body={copy.mobileData.body}
        extra={
          <View style={styles.optionWrap}>
            <ListRow
              title={commonCopy.onboarding.wifiOnly}
              subtitle={commonCopy.onboarding.waitForWifi}
              selected={wifiOnly}
              onPress={() => {
                if (!wifiOnly) haptic('select');
                setWifiOnly(true);
              }}
            />
            <ListRow
              title={commonCopy.onboarding.wifiMobile}
              subtitle={commonCopy.onboarding.mobileDataSubtitle}
              selected={!wifiOnly}
              onPress={() => {
                if (wifiOnly) haptic('select');
                setWifiOnly(false);
              }}
            />
          </View>
        }
        actions={<Button label={commonCopy.onboarding.continue} size="lg" fullWidth onPress={Platform.OS === 'android' ? next : saveNetwork} />}
      />
    );
  } else if (step === 'news') {
    content = (
      <StepLayout
        hero={<IconTile name="bell" />}
        title={remindersCopy.title}
        body={remindersCopy.body}
        detail={remindersCopy.stop}
        extra={
          <View style={styles.optionWrap}>
            <ListRow
              title={remindersCopy.choose}
              accessory={
                <Toggle value={remind} disabled={busy || loadingReminders || newsError === 'locked' || newsError === 'unavailable'} onValueChange={setRemind} accessibilityLabel={remindersCopy.choose} />
              }
            />
            {reminderError}
          </View>
        }
        actions={newsError === 'failed' ? (
          <ButtonPair>
            <Button label={commonCopy.onboarding.retry} size="lg" fullWidth disabled={busy} onPress={() => saveReminders(remind)} />
            <Button label={commonCopy.onboarding.continueWithoutSaving} variant="secondary" size="lg" fullWidth disabled={busy} onPress={saveNetwork} />
          </ButtonPair>
        ) : (
          <Button label={commonCopy.onboarding.finishSetup} size="lg" fullWidth disabled={busy || loadingReminders}
            onPress={() => newsError ? saveNetwork() : saveReminders(remind)} />
        )}
      />
    );
  }

  return (
    <Screen edges={['top', 'bottom', 'left', 'right']} testID="onboarding">
      <View style={styles.progress}>
        <ProgressSquares index={index} total={steps.length} />
      </View>
      <StepSlide key={step} direction={direction}>
        {content}
      </StepSlide>
    </Screen>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    progress: { alignItems: 'center', paddingTop: spacing.xl, paddingBottom: spacing.sm },
    optionWrap: { alignSelf: 'stretch', marginTop: spacing.xl, gap: spacing.sm },
    folderWrap: { alignSelf: 'stretch', marginTop: spacing.xl, gap: spacing.sm },
    folderRow: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
    },
    folderText: { ...type.mono, fontSize: type.size.md, color: c.text, flexShrink: 1 },
    caption: { ...type.body, fontSize: type.size.sm, lineHeight: 17, color: c.textMuted, textAlign: 'center' },
  });
