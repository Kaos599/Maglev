import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

// Android's access to all files, read from Android itself each time: Maglev does not go ahead while it is off.

/** `unavailable`: nobody can give it here (Android 10 and older, a build without the permission, no settings page for it). */
export type AllFilesState = 'unavailable' | 'off' | 'on';

let Native: any = null;
try {
  Native = Platform.OS === 'android' ? requireOptionalNativeModule('MaglevEngine') : null;
} catch {
  Native = null;
}

/** A missing engine has its own startup error. A failed permission check waits for the next foreground read. */
export function allFilesState(): AllFilesState {
  if (Platform.OS !== 'android' || Platform.Version < 30 || Native == null) return 'unavailable';
  try {
    const state = Native.allFilesState();
    return state === 'unavailable' || state === 'on' ? state : 'off';
  } catch {
    return 'off';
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
