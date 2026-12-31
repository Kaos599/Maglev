import React from 'react';
import { Stack } from 'expo-router';
import { empty, siteSheetCopy } from '../../constants/copy';
import { browserSettingsCopy } from '../../constants/browserSettingsCopy';
import { Caption, SettingsPage } from '../../components/settings/SettingsParts';
import { FocusAnchor, rowKey } from '../../components/settings/settingsFocus';
import { HostList } from '../../components/browser/HostList';
import { useBrowserPrefs } from '../../utils/prefs/browser';

/**
 * Allowed sites: where "Blocking on this site" is off (it was "Sites allowed to show ads" before 1.4, the same list).
 * Remove puts blocking back for that site. Search filters by host.
 */
export default function BrowserAdSites() {
  const [prefs, setPrefs] = useBrowserPrefs();

  return (
    <SettingsPage title={browserSettingsCopy.blocking.adSites}>
      <Stack.Screen options={{ headerShown: false }} />
      <FocusAnchor anchorKey={rowKey(siteSheetCopy.adsToggle)}>
        <Caption>{browserSettingsCopy.blocking.adSitesCaption} {browserSettingsCopy.blocking.hint}</Caption>
      </FocusAnchor>
      <HostList
        hosts={prefs.allowAdsHosts}
        empty={{ icon: 'shield', title: empty.browser.noAllowedSites.title, body: empty.browser.noAllowedSites.body }}
        removeLabel={(h) => `Turn blocking back on for ${h}`}
        onRemove={(h) => setPrefs({ allowAdsHosts: prefs.allowAdsHosts.filter((x) => x !== h) })}
      />
    </SettingsPage>
  );
}
