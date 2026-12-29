import React from 'react';
import { hostOf } from '../../utils/browserUrl';
import type { Tab } from '../../utils/browser/tabs';
import type { SiteIconMap } from '../../utils/browser/siteIcons';
import { SiteIcon } from './SiteIcon';

/** The group strip and both tab lists use the same 32 dp slot, including when no site is loaded. */
export function TabIcon({ tab, icons }: { tab: Tab; icons: SiteIconMap }) {
  const host = hostOf(tab.url);
  return <SiteIcon compact host={host} uri={!tab.private && host ? icons[host] : undefined} fallback="browser" />;
}
