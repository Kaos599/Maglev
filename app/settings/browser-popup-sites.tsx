import React from 'react';
import { Redirect } from '../../modules/maglev-engine/src/platform/router.tsx';

export default function BrowserPopupSites() {
  return <Redirect href="/settings/browser-site-list" />;
}
