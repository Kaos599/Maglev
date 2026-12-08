import { callNative } from './bridge.ts';

/**
 * The expo-secure-store calls the app uses, backed by AndroidKeyStore (see
 * platform/securestore/SecureStore.kt). Values are absent, never thrown, when the
 * native module or the key is unavailable.
 */

export async function getItemAsync(name: string): Promise<string | null> {
  const pending = callNative<string | null>('secureStoreGet', name);
  if (pending) return pending.catch(() => null);
  return null;
}

export async function setItemAsync(name: string, value: string): Promise<void> {
  const pending = callNative<boolean>('secureStoreSet', name, value);
  if (pending) await pending.catch(() => false);
}

export async function deleteItemAsync(name: string): Promise<void> {
  const pending = callNative<boolean>('secureStoreDelete', name);
  if (pending) await pending.catch(() => false);
}
