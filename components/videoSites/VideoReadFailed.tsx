import React, { useMemo, useRef, type ComponentRef } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { openLinkElsewhere } from 'maglev-engine';
import { useTheme } from '../../context/ThemeContext';
import { useEngineActions } from '../../context/EngineContext';
import { ThemeColors, spacing } from '../../constants/theme';
import { haptic } from '../../constants/haptics';
import { OPTIONS_COPY as C } from '../../utils/downloadOptions';
import { Button, EmptyBlock } from '../ui';
import { noticeObstaclesChanged, useNoticeObstacle } from '../ui/noticeObstacles';

export interface VideoReadFailedProps {
  title: string;
  body?: string;
  url: string;
  onTryAgain: () => void;
  onBrowser: () => void;
}

/**
 * A video link Maglev couldn't read, for no reason it knows (`offersOtherApps`). Try again is the main button; above it
 * are the two other ways on: another app on the phone, which gets the link and nothing else, and Maglev's browser.
 */
export function VideoReadFailed({ title, body, url, onTryAgain, onBrowser }: VideoReadFailedProps) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { showNotice } = useEngineActions();
  const footer = useRef<ComponentRef<typeof View>>(null);
  useNoticeObstacle(footer, (y, h) => ({ top: y, bottom: y + h }), '');
  const openElsewhere = () => {
    const answer = openLinkElsewhere(url);
    if (answer === 'opened') {
      haptic('tap');
      return;
    }
    haptic('fail');
    showNotice({ message: answer === 'noApp' ? C.noOtherApp : C.openElsewhereFailed });
  };
  return (
    <View style={styles.fill}>
      <ScrollView style={styles.fill} contentContainerStyle={styles.message}>
        <EmptyBlock icon="warning" error title={title} body={body} />
      </ScrollView>
      <View ref={footer} collapsable={false} onLayout={noticeObstaclesChanged} style={styles.footer}>
        <Button label={C.openElsewhere} variant="secondary" size="lg" fullWidth onPress={openElsewhere} />
        <Button label={"Open in Maglev's browser"} variant="secondary" size="lg" fullWidth onPress={onBrowser} />
        <Button label={C.tryAgain} size="lg" fullWidth onPress={onTryAgain} />
      </View>
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    fill: { flex: 1 },
    message: { flexGrow: 1, justifyContent: 'center' },
    footer: { padding: spacing.lg, gap: spacing.sm, borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.bg },
  });
