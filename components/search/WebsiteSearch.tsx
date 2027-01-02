import React, { useMemo, useRef, useState } from 'react';
import { Linking, View } from 'react-native';
import { openBrowser, type BrowserRouter } from '../../utils/browser/openBrowser';
import { getWebSources } from '../../utils/prefs/webSources';
import { websiteSearchAction, websiteSearchTargets } from '../../utils/search/web';
import type { WebSource } from '../../utils/search/web';
import { Caption, Card } from '../settings/SettingsParts';
import { Button, ListRow, Sheet } from '../ui';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';

/** Pick the recipient before sending a query to an external site. */
export function WebsiteSearch({ query, sources, router }: { query: string; sources: WebSource[]; router: BrowserRouter }) {
  const trigger = useRef<View>(null);
  const [submitted, setSubmitted] = useState('');
  const targets = useMemo(() => websiteSearchTargets(sources), [sources]);

  const open = (id: string) => {
    const target = websiteSearchTargets(getWebSources()).find(site => site.id === id);
    if (!target) return;
    const action = websiteSearchAction(target, submitted);
    if (!action) return;
    setSubmitted('');
    const showPage = () => openBrowser(router, { url: action.url, newTab: true });
    if (action.destination === 'youtube') {
      void Linking.openURL(action.url).catch(showPage);
    } else {
      showPage();
    }
  };

  return (
    <>
      <Button label={discoveryCopy.websiteSearch.button} icon="network" variant="ghost" buttonRef={trigger}
        onPress={() => setSubmitted(query)} />
      <Sheet title={discoveryCopy.websiteSearch.button} visible={!!submitted} onClose={() => setSubmitted('')} returnFocusRef={trigger}>
        <Caption>{discoveryCopy.websiteSearch.choose({ query: submitted })}</Caption>
        <Card>
          {targets.map(target => (
            <ListRow key={target.id} icon="network" title={discoveryCopy.websiteSearch.searchOn({ name: target.name })} subtitle={target.host}
              onPress={() => open(target.id)} />
          ))}
        </Card>
      </Sheet>
    </>
  );
}
