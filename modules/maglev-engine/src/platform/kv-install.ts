import { callNativeSync, hasNativeModule } from './bridge.ts';
import { installKvBackend } from './kv.ts';

/**
 * Installs the Kotlin key-value store. Imported from the app entry before any screen reads a saved
 * setting. On a platform without the native module (web) the in-memory default stays.
 */
if (hasNativeModule()) {
  installKvBackend({
    get: (key) => callNativeSync<string | null>('kvGet', key),
    set: (key, value) => {
      callNativeSync('kvSet', key, value);
    },
    remove: (key) => {
      callNativeSync('kvRemove', key);
    },
  });
}
