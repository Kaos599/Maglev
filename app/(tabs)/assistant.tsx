import { commonCopy } from '../../constants/commonCopy.ts';
import React, { useCallback, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { ThemeColors, spacing, type } from '../../constants/theme';
import { PixelIcon, PixelIconName } from '../../components/PixelIcon';
import { Button, ButtonPair, EDGES_NO_BOTTOM, Screen } from '../../components/ui';
import { AssistantChatView } from '../../components/assistant/AssistantChatView';
import type { ToolRunner } from '../../utils/assistant/runtime';
import { createAppToolRunner } from '../../utils/assistantApp/appToolRunner';
import { useAssistantChat } from '../../utils/assistantApp/useAssistantChat';
import { assistantPrefs, useAssistantPrefs } from '../../utils/prefs/assistantApp';

const C = commonCopy.assistantUi;

/** The usage notice: shown until accepted (Settings > Assistant can show it again). */
const NOTICE: { icon: PixelIconName; title: string; body: string }[] = [
  { icon: 'external', ...C.notice.sent },
  { icon: 'shield', ...C.notice.key },
  { icon: 'warning', ...C.notice.errors },
  { icon: 'check', ...C.notice.confirm },
  { icon: 'bandwidth', ...C.notice.cost },
];

/** One runner for the app's lifetime: the chat controller is keyed by it, so the chat survives leaving the tab. */
let runner: ToolRunner | null = null;
const appRunner = () => (runner ??= createAppToolRunner());

export default function AssistantTab() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const prefs = useAssistantPrefs();
  const chat = useAssistantChat(appRunner());
  const openSettings = useCallback(() => router.push('/settings/assistant' as never), [router]);
  const chooseFiles = useCallback((source: string) => router.push({ pathname: '/add-torrent', params: { source } }), [router]);

  if (!prefs.warningAcceptedAt) {
    return (
      <Screen title={C.title} edges={EDGES_NO_BOTTOM}>
        <ScrollView contentContainerStyle={styles.notice}>
          <Text style={styles.lead} accessibilityRole="header">{C.notice.title}</Text>
          {NOTICE.map((n) => (
            <View key={n.icon} style={styles.point}>
              <PixelIcon name={n.icon} size={20} color={colors.accentText} />
              <View style={styles.pointText}>
                <Text style={styles.pointTitle}>{n.title}</Text>
                <Text style={styles.pointBody}>{n.body}</Text>
              </View>
            </View>
          ))}
          <Text style={styles.legal}>{C.notice.legal}</Text>
          <View style={styles.actions}>
            <ButtonPair>
              <Button label={C.notice.accept} fullWidth onPress={() => assistantPrefs.update({ warningAcceptedAt: Date.now() })} />
              <Button label={C.notice.notNow} variant="secondary" fullWidth onPress={() => router.navigate('/')} />
            </ButtonPair>
          </View>
        </ScrollView>
      </Screen>
    );
  }

  return <AssistantChatView chat={chat} onOpenSettings={openSettings} onChooseFiles={chooseFiles} />;
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    notice: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xxxl },
    lead: { ...type.heading, fontSize: type.size.xl, color: c.text },
    point: { flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' },
    pointText: { flex: 1, gap: spacing.xs },
    pointTitle: { ...type.bodyStrong, fontSize: type.size.lg, color: c.text },
    pointBody: { ...type.body, fontSize: type.size.md, color: c.textMuted, lineHeight: 19 },
    legal: { ...type.body, fontSize: type.size.sm, color: c.textMuted },
    actions: { gap: spacing.sm, marginTop: spacing.sm },
  });

export { ErrorBoundary } from '../../components/ErrorScreen';
