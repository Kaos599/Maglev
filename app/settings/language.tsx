import React from 'react';
import { Stack } from 'expo-router';
import { Card, ChipGroup, SettingsPage } from '../../components/settings/SettingsParts';
import { languageCopy } from '../../constants/languageCopy';
import { useSettings } from '../../context/SettingsContext';

export default function LanguageSettings() {
  const { settings, updateSettings } = useSettings();
  const current = settings.appearance.appLanguage;
  return (
    <SettingsPage title={languageCopy.label}>
      <Stack.Screen options={{ headerShown: false }} />
      <Card>
        <ChipGroup
          label={languageCopy.label}
          hideLabel
          options={languageCopy.options}
          value={current}
          onChange={(appLanguage) => {
            updateSettings((prev) => ({ appearance: { ...prev.appearance, appLanguage } }));
          }}
          caption={languageCopy.caption}
        />
      </Card>
    </SettingsPage>
  );
}
