import { SETTINGS_INDEX } from '../../utils/settingsIndex.ts';

/** Limit the candidate set before global ranking and truncation. Passwords lives under Browser. */
export const BROWSER_SETTINGS_INDEX = SETTINGS_INDEX.filter(({ page }) =>
  page === 'browser' || page.startsWith('browser-') || page === 'passwords',
);
