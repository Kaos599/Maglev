import React, { useState } from 'react';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { browserSettingsCopy } from '../../constants/browserSettingsCopy';
import { pageMenuCopy, siteSheetCopy } from '../../constants/copy';
import { Card, ChipGroup, InputSheet, Section, SettingsPage } from '../../components/settings/SettingsParts';
import { FocusAnchor, rowKey } from '../../components/settings/settingsFocus';
import { Button, ListRow, Toggle } from '../../components/ui';
import { cookieSitesOf, hostFromAddress, popupOverride, popupOverridePatch, redirectSiteKey, setRedirectBlock, type PopupOverride } from '../../utils/browser/siteRules';
import { asciiAddress, redirectPair, sameRedirectPair } from '../../utils/browser/redirects';
import { setCookieSite } from '../../utils/browser/crossSiteCookies';
import { useBrowserPrefs } from '../../utils/prefs/browser';

const copy = browserSettingsCopy.siteRules;
const popupChoices: { value: PopupOverride; label: string }[] = [
  { value: 'default', label: copy.useDefault },
  { value: 'allow', label: siteSheetCopy.allow },
  { value: 'block', label: siteSheetCopy.block },
];

export default function BrowserSiteRules() {
  const { site } = useLocalSearchParams<{ site?: string }>();
  const router = useRouter();
  const [prefs, setPrefs] = useBrowserPrefs();
  const [addOpen, setAddOpen] = useState(false);
  const host = hostFromAddress(typeof site === 'string' ? site : '');
  const key = redirectSiteKey(host);
  const mode = popupOverride(prefs, host);
  const redirectsBlocked = prefs.redirectBlockHosts.includes(key);
  // An entry under this site (m.example.com on example.com's page) or above it (example.com on forum.example.com's page)
  // has its own row. With none, the row is for the site.
  const cookieSites = cookieSitesOf(prefs.crossSiteAllowHosts, host);
  const destinations = prefs.redirectAllowPairs.filter(([from]) => redirectSiteKey(from) === key);

  return (
    <SettingsPage title={host || browserSettingsCopy.blocking.siteRules}>
      <Stack.Screen options={{ headerShown: false }} />
      {host ? (
        <>
          <Card>
            <ChipGroup label={browserSettingsCopy.siteRules.popups} options={popupChoices} value={mode}
              onChange={(value) => setPrefs((p) => popupOverridePatch(p, host, value))} />
          </Card>
          <Card>
            <ListRow title={siteSheetCopy.redirectToggle} subtitle={siteSheetCopy.redirectHint}
              accessory={<Toggle value={redirectsBlocked} accessibilityLabel={siteSheetCopy.redirectToggle}
                onValueChange={(blocked) => setPrefs((p) => ({ redirectBlockHosts: setRedirectBlock(p.redirectBlockHosts, key, blocked) }))} />} />
          </Card>
          {prefs.blockThirdPartyCookies || cookieSites.length > 0 ? (
            <Card>
              {(cookieSites.length > 0 ? cookieSites : [host]).map((site) => (
                <ListRow key={site} title={pageMenuCopy.siteCookies}
                  subtitle={cookieSites.length > 0 ? pageMenuCopy.siteCookiesOn(site) : pageMenuCopy.siteCookiesOff}
                  accessory={<Toggle value={cookieSites.length > 0} accessibilityLabel={pageMenuCopy.siteCookies}
                    onValueChange={(on) => setPrefs((p) => ({ crossSiteAllowHosts: setCookieSite(p.crossSiteAllowHosts, site, on) }))} />} />
              ))}
            </Card>
          ) : null}
          {redirectsBlocked ? (
            <Section title={copy.destinations}>
              <Card>
                {destinations.map(([from, to]) => (
                  <ListRow key={`${from}/${to}`} title={to} subtitle={copy.from(from)}
                    accessory={<Button label={copy.remove} variant="ghost" accessibilityLabel={copy.removeDestination(from, to)}
                      onPress={() => setPrefs((p) => ({
                        redirectAllowPairs: p.redirectAllowPairs.filter(([s, d]) => s !== from || d !== to),
                      }))} />} />
                ))}
                <FocusAnchor anchorKey={rowKey(copy.addDestination)}>
                  <ListRow title={copy.addDestination} icon="plus" onPress={() => setAddOpen(true)} />
                </FocusAnchor>
              </Card>
            </Section>
          ) : null}
          {mode !== 'default' || redirectsBlocked || cookieSites.length > 0 ? (
            <Button label={copy.reset} variant="secondary" onPress={() => {
              setPrefs((p) => ({ ...popupOverridePatch(p, host, 'default'), redirectBlockHosts: setRedirectBlock(p.redirectBlockHosts, key, false),
                crossSiteAllowHosts: p.crossSiteAllowHosts.filter((site) => !cookieSites.includes(site)) }));
              router.back();
            }} />
          ) : null}
        </>
      ) : null}
      <InputSheet visible={addOpen && redirectsBlocked} title={copy.addDestination} subtitle={copy.addDestinationHint(host)}
        initial="" placeholder={copy.destinationPlaceholder} submitLabel={copy.addSubmit}
        validate={(raw) => {
          const target = hostFromAddress(asciiAddress(raw), true);
          if (!target) return copy.invalidSite;
          const pair = redirectPair(host, target);
          if (!pair) return copy.sameDestination;
          return destinations.some((saved) => sameRedirectPair(saved, pair)) ? copy.duplicateDestination : null;
        }}
        onClose={() => setAddOpen(false)}
        onSubmit={(raw) => {
          const pair = redirectPair(host, hostFromAddress(asciiAddress(raw), true));
          if (pair) setPrefs((p) => ({ redirectAllowPairs: [...p.redirectAllowPairs, pair] }));
          setAddOpen(false);
        }} />
    </SettingsPage>
  );
}
