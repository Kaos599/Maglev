import { Platform, requireOptionalNativeModule } from 'expo-modules-core';

// Android's access to all files, read from Android itself each time: Maglev does not go ahead while it is off.

/** `unavailable`: nobody can give it here (Android 10 and older, a build without the permission, no settings page for it). */
export type AllFilesState = 'unavailable' | 'off' | 'on';

let Native: any = null;
try {
  Native = Platform.OS === 'android' ? requireOptionalNativeModule('MaglevEngine') : null;
} catch {
  Native = null;
}

/** The state now. Anything that can't be read counts as unavailable, so a fault never locks anyone out. */
export function allFilesState(): AllFilesState {
  try {
    const state = Native?.allFilesState?.();
    return state === 'off' || state === 'on' ? state : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/**
 * Opens Android's page with the switch for Maglev. A phone that has no such page reads `unavailable` from then on.
 * False when no page opened.
 */
export async function openAllFilesSettings(): Promise<boolean> {
  try {
    return (await Native?.openAllFilesSettings?.())?.ok !== false;
  } catch {
    // The page stays up with its button.
    return false;
  }
}
