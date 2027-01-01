import React, { useRef, useState } from 'react';
import { View } from 'react-native';
import { Stack } from 'expo-router';
import { browserSettingsCopy } from '../../constants/browserSettingsCopy';
import { Button, ButtonPair, ListRow, Sheet, TextField, Toggle } from '../../components/ui';
import type { TextFieldRef } from '../../components/ui/TextField';
import { spacing } from '../../constants/theme';
import { hostOf, normalizeHomepage } from '../../utils/browserUrl';
import { Card, Section, SettingsPage } from '../../components/settings/SettingsParts';
import { useBrowserPrefs } from '../../utils/prefs/browser';

/** What a blank tab shows: the frequent sites and the bookmark tiles. Recent pages follow history settings. */
export default function BrowserStartSettings() {
  const [prefs, setPrefs] = useBrowserPrefs();
  const c = browserSettingsCopy.startPage;
  const [draft, setDraft] = useState<string | null>(null);
  const field = useRef<TextFieldRef>(null);
  const address = normalizeHomepage(draft);
  const close = () => setDraft(null);
  const save = () => {
    if (!address) return;
    setPrefs({ homepage: address });
    close();
  };

  return (
    <SettingsPage title={browserSettingsCopy.sections.startPage}>
      <Stack.Screen options={{ headerShown: false }} />

      <Card>
        <ListRow
          icon="browser"
          title={c.homepageLabel}
          subtitle={hostOf(prefs.homepage) || c.defaultPage}
          onPress={() => setDraft(prefs.homepage)}
        />
      </Card>
      <Section title={browserSettingsCopy.headers.blankTab} caption={c.caption}>
        <Card>
          <ListRow
            title={c.showFrequent}
            subtitle={c.showFrequentSubtitle}
            accessory={<Toggle value={prefs.showFrequentSites} onValueChange={(showFrequentSites) => setPrefs({ showFrequentSites })} accessibilityLabel={c.showFrequent} />}
          />
          <ListRow
            title={c.showBookmarks}
            subtitle={c.showBookmarksSubtitle}
            accessory={<Toggle value={prefs.showBookmarksOnStart} onValueChange={(showBookmarksOnStart) => setPrefs({ showBookmarksOnStart })} accessibilityLabel={c.showBookmarks} />}
          />
        </Card>
      </Section>
      <Sheet visible={draft !== null} onClose={close} title={c.homepageLabel} onOpened={() => field.current?.focus()}>
        <View style={{ gap: spacing.md, paddingBottom: spacing.lg }}>
          <TextField
            ref={field}
            label={c.address}
            value={draft ?? ''}
            placeholder="https://example.com"
            help={c.homepageHelp}
            error={draft && !address ? c.invalidAddress : undefined}
            onChangeText={setDraft}
            onSubmitEditing={save}
            mono
            onSurface
            keyboardType="url"
            returnKeyType="done"
          />
          <ButtonPair>
            <Button label={browserSettingsCopy.general.save} fullWidth disabled={!address} onPress={save} />
            {prefs.homepage ? (
              <Button label={c.reset} variant="secondary" fullWidth onPress={() => { setPrefs({ homepage: '' }); close(); }} />
            ) : (
              <Button label="Cancel" variant="secondary" fullWidth onPress={close} />
            )}
          </ButtonPair>
        </View>
      </Sheet>
    </SettingsPage>
  );
}
