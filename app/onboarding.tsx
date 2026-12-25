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
import { setLastSeenVersion } from '../utils/prefs/highlights';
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
  const [newsError, setNewsError] = useState<string | null>(null);
  const [folderNote, setFolderNote] = useState<string | null>(null);
  // Wi-Fi only starts off, like the setting. It changes only when the user taps Continue.
  const [wifiOnly, setWifiOnly] = useState(false);
  // Reminders start off too: a habit tap on Continue turns nothing on.
  const [remind, setRemind] = useState(false);
  const step = steps[index];

  // A first install never sees the new-feature sheet: remember the installed version.
  const markHighlightsSeen = useCallback(() => {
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
      if ('cancelled' in res) return;
      updateSettings({ downloadFolder: { uri: res.uri, displayName: res.displayName, mode: res.mode } });
      setFolderNote(null);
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

  const folder = settings.downloadFolder;
  // On Android 10 and older the public folder only works once storage access is allowed, which "Use this folder" asks
  // for next. Until then the status reads app storage, but the folder this step is about to use is Download/Maglev.
  const legacyAccessPending = NEEDS_LEGACY_STORAGE && permissionStatus?.legacyStorage !== 'granted';
  const folderLabel = folder
    ? folder.displayName
    : storageStatus?.fallback && !legacyAccessPending
      ? 'App storage'
      : DEFAULT_FOLDER_LABEL;

  // A previous opt-in may have reached Android before setup was interrupted, so leaving it off saves off.
  // Setup ends even when that can't be saved: a full or damaged store must never lock someone out of the app, and
  // Settings has the same switch. Only turning reminders on needs the save, so only that one can fail here.
  const saveReminders = async (enabled: boolean) => {
    if (busy || writingNews.current) return;
    writingNews.current = true;
    setNewsError(null);
    setBusy(true);
    try {
      const saved = await inTime(maglevEngine.setNewsEnabled(enabled));
      if (enabled && (saved.locked || !saved.enabled)) {
        // A locked choice can't be turned on again, so the switch goes back off and Continue can leave.
        if (saved.locked) setRemind(false);
        return setNewsError(saved.locked ? remindersCopy.locked : remindersCopy.failed);
      }
    } catch {
      if (enabled) return setNewsError(remindersCopy.failed);
    } finally {
      writingNews.current = false;
      setBusy(false);
    }
    if (step === 'welcome') finish();
    else saveNetwork();
  };

  const reminderError = newsError ? <Text accessibilityLiveRegion="polite" style={styles.caption}>{newsError}</Text> : undefined;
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
            <Button label="Get started" size="lg" fullWidth disabled={busy} onPress={next} />
            <Button label="Skip setup" variant="secondary" size="lg" fullWidth loading={busy} onPress={Platform.OS === 'android' ? () => saveReminders(false) : finish} />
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
            <Button label="Allow" size="lg" fullWidth loading={busy} onPress={allowNotifications} />
            <Button label="Not now" variant="secondary" size="lg" fullWidth disabled={busy} onPress={next} />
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
            <View style={styles.folderRow} accessible accessibilityLabel={`Current folder ${folderLabel}`}>
              <PixelIcon name="folder" size={20} color={colors.textMuted} />
              <Text style={styles.folderText} numberOfLines={1} ellipsizeMode="middle">
                {folderLabel}
              </Text>
            </View>
            {folder?.mode === 'staging' ? (
              <Text style={styles.caption}>Files are copied there when they finish.</Text>
            ) : null}
            {folderNote ? <Banner tone="warning" title={folderNote} /> : null}
          </View>
        }
        actions={
          <>
            <Button label="Choose another…" variant="secondary" fullWidth disabled={busy} onPress={chooseFolder} />
            <ButtonPair>
              <Button label="Use this folder" size="lg" fullWidth loading={busy} onPress={useFolder} />
              <Button label="Skip" variant="secondary" size="lg" fullWidth disabled={busy} onPress={next} />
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
            <Button label="Allow" size="lg" fullWidth loading={busy} onPress={allowBackground} />
            <Button label="Skip" variant="secondary" size="lg" fullWidth disabled={busy} onPress={next} />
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
              title="Wi-Fi only"
              subtitle="Downloads wait until you are on Wi-Fi"
              selected={wifiOnly}
              onPress={() => {
                if (!wifiOnly) haptic('select');
                setWifiOnly(true);
              }}
            />
            <ListRow
              title="Wi-Fi and mobile data"
              subtitle="Downloads also run on mobile data"
              selected={!wifiOnly}
              onPress={() => {
                if (wifiOnly) haptic('select');
                setWifiOnly(false);
              }}
            />
          </View>
        }
        actions={<Button label="Continue" size="lg" fullWidth onPress={Platform.OS === 'android' ? next : saveNetwork} />}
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
                <Toggle value={remind} disabled={busy || newsError === remindersCopy.locked} onValueChange={setRemind} accessibilityLabel={remindersCopy.choose} />
              }
            />
            {reminderError}
          </View>
        }
        actions={<Button label="Continue" size="lg" fullWidth disabled={busy} onPress={() => saveReminders(remind)} />}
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
