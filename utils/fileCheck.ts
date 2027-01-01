import { useSyncExternalStore } from 'react';
import { maglevEngine, settingsStore, type DownloadSnapshot } from 'maglev-engine';
import { createFileChecks } from './fileCheckQueue';

const checks = createFileChecks(
  id => maglevEngine.checkDownload(id),
  () => settingsStore.getSettings().storage.autoCheckDownloads,
);

export const observeFileChecks = checks.observe;

/** Follow the current transfer even when a check began on the Transfers screen. */
export function useFileCheck(download: DownloadSnapshot) {
  const get = () => checks.get(download);
  const state = useSyncExternalStore(checks.subscribe, get, get);
  return { ...state, check: () => checks.check(download) };
}
