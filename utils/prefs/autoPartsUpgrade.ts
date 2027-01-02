import { kvGet, kvSet, kvSetDurable } from './kv.ts';

const KEY = 'maglev.downloadParts.upgrade.v1';

/** Called before onboarding records a version. The preview and the previous release can share a version. */
export function markFreshPartsInstall(): void {
  if (!existingPartsInstall() && kvGet(KEY) === null) kvSet(KEY, 'fresh');
}

/** A previous manual default stays manual even after the offer has been dismissed. */
export function existingPartsInstall(): boolean {
  const marker = kvGet(KEY);
  if (marker !== null) return marker !== 'fresh';
  if (kvGet('highlights.lastSeenVersion')?.trim()) return true;
  try {
    const stored = JSON.parse(kvGet('maglev_settings') ?? 'null');
    // MaglevSettingsStore also accepts legacy settings that predate the versioned wrapper.
    const wrapped = stored?.settings;
    const body = wrapped && typeof wrapped === 'object' && !Array.isArray(wrapped) ? wrapped : stored;
    return body?.onboarded === true;
  } catch {
    return false;
  }
}

/** Selecting Auto in Settings retires the offer even if the user later switches back. */
export function markAutoPartsChosen(): void {
  if (kvGet(KEY) === null && existingPartsInstall()) kvSet(KEY, 'done');
}

/** Claim before drawing so competing screens, Back and a process restart cannot show a second prompt. */
export function claimAutoPartsRecommendation(parts: number | 'auto'): boolean {
  if (kvGet(KEY) !== null || !existingPartsInstall()) return false;
  try {
    kvSetDurable(KEY, 'done');
    return parts !== 'auto';
  } catch {
    // Never interrupt a download for an offer that cannot be recorded.
    return false;
  }
}
