import { Platform, requireOptionalNativeModule } from 'expo-modules-core';

/**
 * The MaglevEngine Kotlin module, or null where there is none (web, Node tests, an older APK).
 * Same guarded lookup as MaglevNativeBridge: a missing module must degrade, never throw.
 */
let nativeModule: any = null;
try {
  nativeModule = Platform.OS === 'android' ? requireOptionalNativeModule('MaglevEngine') : null;
} catch {
  nativeModule = null;
}

/**
 * Calls one of the platform functions the Kotlin module declares (see PlatformModulePart.kt).
 * Returns null when the function is not there, so the caller can fall back to a web API.
 */
export function callNative<T>(method: string, ...args: unknown[]): Promise<T> | null {
  const fn = nativeModule?.[method];
  if (typeof fn !== 'function') return null;
  try {
    return Promise.resolve(fn.apply(nativeModule, args)) as Promise<T>;
  } catch {
    return null;
  }
}

/**
 * Calls a Kotlin `Function` (synchronous on the JS side) and returns its value directly.
 * Used where the caller needs the answer during render, such as the app's version.
 */
export function callNativeSync<T>(method: string, ...args: unknown[]): T | null {
  const fn = nativeModule?.[method];
  if (typeof fn !== 'function') return null;
  try {
    return fn.apply(nativeModule, args) as T;
  } catch {
    return null;
  }
}

/** Whether the Kotlin module is present. Registration code uses it to skip a dead backend. */
export function hasNativeModule(): boolean {
  return nativeModule != null;
}
