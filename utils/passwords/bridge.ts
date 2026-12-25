/**
 * The one door from the screens to Maglev's saved passwords (handbook/engine-boundary.md, "Saved passwords"). Every call
 * resolves; without the native store it answers PW_NOT_AVAILABLE. Nothing here keeps, logs or copies a reply.
 */
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as engine from 'maglev-engine';
import type { PasswordEvents, PasswordsApi } from './types';

type Events = { addListener<K extends keyof PasswordEvents>(name: K, fn: (e: PasswordEvents[K]) => void): { remove(): void } };

let source: PasswordsApi = engine;
let events: Events | null = null;
if (__DEV__ && Platform.OS === 'web') {
  // Development only: Metro drops this branch, and the file with it, from a release bundle.
  source = events = (require('./mock.ts') as typeof import('./mock')).mockPasswords;
} else {
  try {
    events = requireOptionalNativeModule('MaglevEngine') as Events | null;
  } catch {
    events = null;
  }
}

export const passwordsApi = source;

export function onPasswordEvent<K extends keyof PasswordEvents>(name: K, fn: (e: PasswordEvents[K]) => void): () => void {
  try {
    const sub = events?.addListener(name, fn);
    return () => sub?.remove();
  } catch {
    return () => {};
  }
}
