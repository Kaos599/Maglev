import React from 'react';
import { settingsACopy } from '../../constants/settingsACopy';
import { formatGroupedNumber } from '../../utils/i18n/locale.ts';
import { Stack } from 'expo-router';
import { ListRow, Toggle } from '../../components/ui';
import { View } from 'react-native';
import { Card, Caption, SettingsPage } from '../../components/settings/SettingsParts';
import { spacing } from '../../constants/theme';
import { ExperimentalTag } from '../../components/ui';
import { assistantPrefs, useAssistantPrefs } from '../../utils/prefs/assistantApp';
import { ProviderSection } from '../../components/assistant/provider/ProviderSection';
import { SectionHeader } from '../../components/ui';

const fmt = (n: number) => formatGroupedNumber(n);

export default function AssistantSettings() {
  const p = useAssistantPrefs();
  const used = p.tokensUsed.input + p.tokensUsed.output;
  return (
    <SettingsPage title={settingsACopy.assistant.assistant}>
      <Stack.Screen options={{ headerShown: false }} />
      <Card>
        <ListRow
          title={settingsACopy.assistant.assistant}
          subtitle={settingsACopy.assistant.enableHint}
          accessory={
            <Toggle
              value={p.enabled}
              onValueChange={(v) => assistantPrefs.update({ enabled: v })}
              accessibilityLabel={settingsACopy.assistant.assistant}
            />
          }
        />
        {used > 0 ? (
          <ListRow
            title={settingsACopy.assistant.tokensUsed}
            value={fmt(used)}
            subtitle={settingsACopy.assistant.tokenSplit({ sent: fmt(p.tokensUsed.input), received: fmt(p.tokensUsed.output) })}
          />
        ) : null}
        {p.warningAcceptedAt ? (
          <ListRow
            title={settingsACopy.assistant.showTheUsageNoticeAgain}
            subtitle={settingsACopy.assistant.usageNoticeHint}
            onPress={() => assistantPrefs.update({ warningAcceptedAt: null })}
          />
        ) : null}
      </Card>
      <View style={{ gap: spacing.sm }}>
        <ExperimentalTag />
        <Caption>{settingsACopy.assistant.experimentalHint}</Caption>
      </View>
      <SectionHeader title={settingsACopy.assistant.provider} />
      <ProviderSection />
    </SettingsPage>
  );
}
