import React from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { Caption, Card, SettingsPage } from '../../components/settings/SettingsParts';
import { FocusAnchor, rowKey } from '../../components/settings/settingsFocus';
import { ListRow } from '../../components/ui';
import { commonCopy } from '../../constants/commonCopy';
import { experimentalLanguages, languageCopy } from '../../constants/languageCopy';
import { useSettings } from '../../context/SettingsContext';
import { chooseLanguage } from '../../utils/i18n/switchLanguage';

export default function LanguageSettings() {
  const { settings, updateSettings } = useSettings();
  const current = settings.appearance.appLanguage;
  return (
    <SettingsPage title={languageCopy.label}>
      <Stack.Screen options={{ headerShown: false }} />
      <FocusAnchor anchorKey={rowKey(languageCopy.label)}>
        <Card>
          <View accessibilityRole="radiogroup" accessibilityLabel={languageCopy.label}>
            {languageCopy.options.map(({ value, label }) => (
              <ListRow
                key={value}
                title={label}
                titleNumberOfLines={0}
                subtitle={experimentalLanguages[value] ? commonCopy.experimental : undefined}
                selected={current === value}
                onPress={() => chooseLanguage(value, (appLanguage) => updateSettings((prev) => ({ appearance: { ...prev.appearance, appLanguage } })))}
              />
            ))}
          </View>
        </Card>
      </FocusAnchor>
      {languageCopy.options.some(({ value }) => experimentalLanguages[value]) ? <Caption>{languageCopy.experimentalNote}</Caption> : null}
      <Caption>{languageCopy.reloadNote}</Caption>
    </SettingsPage>
  );
}
