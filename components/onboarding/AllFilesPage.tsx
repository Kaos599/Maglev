import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, StyleSheet, Text, View } from 'react-native';
import { Button } from '../ui/Button';
import { Screen } from '../ui/Screen';
import { IconTile } from './IconTile';
import { StepLayout } from './StepLayout';
import { useEngineActions } from '../../context/EngineContext';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { onboarding } from '../../constants/copy';
import { openAllFilesSettings } from '../../modules/maglev-engine/src/MaglevAllFiles';
import { onReturnToFront, readAllFilesAccess } from '../../utils/allFilesAccess';

const copy = onboarding.allFiles;

/**
 * Asks for Android's access to all files. The switch is on a page of Android, so there is nothing to press here after it:
 * whoever shows this page reads the access again when Maglev comes back and goes on by itself.
 */
export function AllFilesPage() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const opened = useRef(false);
  const [stillOff, setStillOff] = useState(false);

  useEffect(
    () =>
      onReturnToFront((now) => {
        if (opened.current && now === 'off') setStillOff(true);
      }),
    [],
  );

  const open = useCallback(async () => {
    await openAllFilesSettings();
    // A phone with no page for this access answers differently from here on, and is let through.
    readAllFilesAccess();
    opened.current = true;
  }, []);

  return (
    <View style={styles.fill} testID="all-files">
      <StepLayout
        hero={<IconTile name="storage" />}
        title={copy.title}
        body={copy.body}
        extra={stillOff ? <Text accessibilityLiveRegion="polite" style={styles.note}>{copy.stillOff}</Text> : undefined}
        actions={<Button label={copy.open} size="lg" fullWidth onPress={open} />}
      />
    </View>
  );
}

/** The same page alone over the whole app, while an app that is set up lacks the access. */
export function AllFilesGate() {
  const { refreshPermissions } = useEngineActions();
  useEffect(() => {
    // The pages of the app wait under this one, and a Back that reached the navigator would close them unseen. The last
    // handler added is asked first, and the navigator adds its own after this page's effects, so this one goes in later.
    let sub: { remove(): void } | undefined;
    const later = setTimeout(() => {
      sub = BackHandler.addEventListener('hardwareBackPress', () => {
        BackHandler.exitApp();
        return true;
      });
    }, 0);
    return () => {
      clearTimeout(later);
      sub?.remove();
      // The access is there: the folder in use may now be written directly.
      void refreshPermissions().catch(() => {});
    };
  }, [refreshPermissions]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Screen edges={['top', 'bottom', 'left', 'right']}>
        <AllFilesPage />
      </Screen>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    note: { ...type.body, fontSize: type.size.base, lineHeight: 20, color: c.text, textAlign: 'center', marginTop: spacing.xl },
  });
