import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { onPasswordEvent, passwordsApi as api } from './bridge';
import type { PasswordFailure, PasswordRow, PasswordsStatus } from './types';

type Loaded<T> = { data: T | null; error: PasswordFailure | null; reload(): Promise<void> };

/** Reads once, again after every change of the store, and again when Maglev comes back: the phone's app may be another one. */
function useLoaded<T>(read: () => Promise<({ ok: true } & T) | PasswordFailure>): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: PasswordFailure | null }>({ data: null, error: null });
  const turn = useRef(0);
  const readRef = useRef(read);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    const reply = await readRef.current();
    // A slower, older answer must not replace a newer one, nor one after the screen closed.
    if (mine !== turn.current) return;
    setState(reply.ok ? { data: reply, error: null } : { data: null, error: reply });
  }, []);
  useEffect(() => {
    void reload();
    const off = onPasswordEvent('onPasswordsChanged', () => void reload());
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void reload();
    });
    return () => {
      turn.current++;
      off();
      sub.remove();
    };
  }, [reload]);
  return { ...state, reload };
}

export const usePasswordsStatus = () => useLoaded<PasswordsStatus>(api.passwordsStatus);
export const usePasswordsList = () => useLoaded<{ entries: PasswordRow[]; never: string[] }>(api.passwordsList);

let moving: Promise<void> | null = null;

/**
 * Test builds before this kept HTTP sign-ins in SecureStore. The text goes to the store unread, once, and is deleted
 * only after the store has it. A phone with no screen lock can't take it yet, so the next start tries again.
 */
export function moveOldSignIns(): Promise<void> {
  moving ??= (async () => {
    try {
      const raw = await SecureStore.getItemAsync('browser.httpAuth');
      if (raw !== null && (await api.passwordsMoveOld(raw)).ok) await SecureStore.deleteItemAsync('browser.httpAuth');
    } catch {
      // Unreadable: it stays where it is.
    }
  })();
  return moving;
}
