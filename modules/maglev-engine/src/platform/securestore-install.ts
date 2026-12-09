import { callNative, hasNativeModule } from './bridge.ts';
import { installSecureBackend } from './securestore.ts';

/**
 * Installs the Keystore-backed secure store. Imported from the app entry before any saved key
 * is read. On a platform without the native module the in-memory default stays.
 */
if (hasNativeModule()) {
  installSecureBackend({
    get: async (name) => (await callNative<string | null>('secureStoreGet', name)) ?? null,
    set: async (name, value) => {
      await callNative('secureStoreSet', name, value);
    },
    remove: async (name) => {
      await callNative('secureStoreDelete', name);
    },
  });
}
