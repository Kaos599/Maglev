import React, { useRef, useState } from 'react';
import { Stack } from 'expo-router';
import { historyCopy } from '../../constants/copy';
import { haptic } from '../../constants/haptics';
import { browserSettingsCopy } from '../../constants/browserSettingsCopy';
import { modeChange, PrivateModeDialog } from '../../components/browser/PrivateModeDialog';
import { ListRow, Toggle } from '../../components/ui';
import { Card, Section, SettingsPage } from '../../components/settings/SettingsParts';
import { ClearHistorySheet, type ClearMode } from '../../components/browser/ClearHistorySheet';
import { useBrowserPrefs } from '../../utils/prefs/browser';

export default function BrowserPrivacySettings() {
  const [prefs, setPrefs] = useBrowserPrefs();
  const [clearMode, setClearMode] = useState<ClearMode | null>(null);
  // The sheet keeps its last mode while it slides out.
  const lastMode = useRef<ClearMode>('browsing-data');
  if (clearMode) lastMode.current = clearMode;

  return (
    <SettingsPage title={browserSettingsCopy.sections.privacy}>
      <Stack.Screen options={{ headerShown: false }} />

      <Section title={browserSettingsCopy.headers.history}>
        <Card>
          <ListRow
            title={historyCopy.settings.private}
            subtitle={historyCopy.settings.privateSubtitle}
            accessory={<Toggle value={prefs.privateBrowsing} onValueChange={modeChange.ask} accessibilityLabel={historyCopy.settings.private} />}
          />
          <ListRow
            title={historyCopy.settings.keepSiteChoices}
            subtitle={historyCopy.settings.keepSiteChoicesSubtitle}
            // Only private tabs read it, so it is greyed out (still visible) while Private browsing is off.
            disabled={!prefs.privateBrowsing}
            accessory={
              <Toggle
                value={prefs.keepPrivateSiteChoices}
                onValueChange={(keepPrivateSiteChoices) => setPrefs({ keepPrivateSiteChoices })}
                accessibilityLabel={historyCopy.settings.keepSiteChoices}
                disabled={!prefs.privateBrowsing}
              />
            }
          />
          <ListRow
            title={historyCopy.settings.save}
            subtitle={prefs.privateBrowsing ? historyCopy.settings.savePrivateNote : historyCopy.settings.saveSubtitle}
            // The history store writes nothing while Private browsing is on, so show it off and locked.
            disabled={prefs.privateBrowsing}
            accessory={<Toggle value={prefs.saveHistory && !prefs.privateBrowsing} onValueChange={(saveHistory) => setPrefs({ saveHistory })} accessibilityLabel={historyCopy.settings.save} disabled={prefs.privateBrowsing} />}
          />
          <ListRow
            title={historyCopy.settings.suggest}
            subtitle={prefs.privateBrowsing ? historyCopy.settings.suggestPrivateNote : historyCopy.settings.suggestSubtitle}
            disabled={prefs.privateBrowsing}
            accessory={<Toggle value={prefs.suggestFromHistory && !prefs.privateBrowsing} onValueChange={(suggestFromHistory) => setPrefs({ suggestFromHistory })} accessibilityLabel={historyCopy.settings.suggest} disabled={prefs.privateBrowsing} />}
          />
          <ListRow
            title={historyCopy.settings.clearOnClose}
            accessory={<Toggle value={prefs.clearHistoryOnClose} onValueChange={(clearHistoryOnClose) => setPrefs({ clearHistoryOnClose })} accessibilityLabel={historyCopy.settings.clearOnClose} />}
          />
          <ListRow
            icon="trash"
            title={historyCopy.settings.clear}
            destructive
            onPress={() => {
              haptic('warn');
              setClearMode('range');
            }}
          />
        </Card>
      </Section>

      <Section title={browserSettingsCopy.headers.cookies}>
        <Card>
          <ListRow
            title={browserSettingsCopy.privacy.blockCookies}
            subtitle={browserSettingsCopy.privacy.blockCookiesSubtitle}
            accessory={<Toggle value={prefs.blockThirdPartyCookies} onValueChange={(blockThirdPartyCookies) => setPrefs({ blockThirdPartyCookies })} accessibilityLabel={browserSettingsCopy.privacy.blockCookies} />}
          />
          <ListRow
            title={browserSettingsCopy.privacy.gpc}
            subtitle={browserSettingsCopy.privacy.gpcSubtitle}
            accessory={<Toggle value={prefs.globalPrivacyControl} onValueChange={(globalPrivacyControl) => setPrefs({ globalPrivacyControl })} accessibilityLabel={browserSettingsCopy.privacy.gpc} />}
          />
          <ListRow
            icon="trash"
            title={historyCopy.sheet.dataTitle}
            destructive
            onPress={() => {
              haptic('warn');
              setClearMode('browsing-data');
            }}
          />
        </Card>
      </Section>

      <PrivateModeDialog />

      <ClearHistorySheet visible={clearMode != null} mode={lastMode.current} onClose={() => setClearMode(null)} />
    </SettingsPage>
  );
}
