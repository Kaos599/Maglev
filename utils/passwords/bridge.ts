/**
 * The one door from the screens to Maglev's saved passwords (handbook/engine-boundary.md, "Saved passwords"). Every call
 * resolves; without the native store it answers PW_NOT_AVAILABLE. Nothing here keeps, logs or copies a reply.
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as engine from 'maglev-engine';
import type { PasswordEvents, PasswordFailure, PasswordsApi } from './types';

type Source = Partial<PasswordsApi> & {
  addListener?<K extends keyof PasswordEvents>(name: K, fn: (e: PasswordEvents[K]) => void): { remove(): void };
};

let source: Source = engine as unknown as Source;
let events: Source | null = null;
if (__DEV__ && Platform.OS === 'web') {
  // Development only: Metro drops this branch, and the file with it, from a release bundle.
  source = events = (require('./mock.ts') as typeof import('./mock')).mockPasswords;
} else {
  try {
    events = requireOptionalNativeModule('MaglevEngine') as Source | null;
  } catch {
    events = null;
  }
}

const missing: PasswordFailure = { ok: false, code: 'PW_NOT_AVAILABLE' };

export const passwordsApi = new Proxy({} as PasswordsApi, {
  get: (_t, name: keyof PasswordsApi) => async (...args: never[]) => {
    const call = source[name] as ((...a: never[]) => Promise<unknown>) | undefined;
    if (typeof call !== 'function') return missing;
    try {
      return await call(...args);
    } catch {
      // The contract says no call rejects. If one does, its text stays out of the app.
      return { ok: false, code: 'PW_FAILED' };
    }
  },
});

export function onPasswordEvent<K extends keyof PasswordEvents>(name: K, fn: (e: PasswordEvents[K]) => void): () => void {
  try {
    const sub = events?.addListener?.(name, fn);
    return () => sub?.remove();
  } catch {
    return () => {};
  }
}
