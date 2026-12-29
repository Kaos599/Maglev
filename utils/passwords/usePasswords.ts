import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { finishPendingPasswordClear, onPasswordEvent, passwordsApi as api } from './bridge';
import { chargeLine } from './logic';
import type { Charge, PasswordFailure, PasswordRow, PasswordsStatus } from './types';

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

let said = false;

/**
 * The line that says which app is in charge, for as long as `on` holds, and null when there is nothing to say. It is said
 * once: in the browser or in a small box, whichever comes first, and never again.
 */
export function useChargeLine(status: PasswordsStatus | null, who: Charge | undefined, on: boolean): string | null {
  const [mine, setMine] = useState(false);
  const text = status && chargeLine(status, who ?? status.inCharge);
  const starts = on && !!text && !!status?.firstLine && !said;
  useEffect(() => {
    if (!starts) return;
    said = true;
    setMine(true);
    void api.passwordsLineShown();
  }, [starts]);
  useEffect(() => {
    if (!on) setMine(false);
  }, [on]);
  return on && (mine || starts) ? text : null;
}

let moving: Promise<void> | null = null;

/**
 * Old sign-ins stay where they are. Only finish cleanup for a Clear the person already requested.
 */
export function moveOldSignIns(): Promise<void> {
  if (moving) return moving;
  const work = finishPendingPasswordClear();
  moving = work;
  void work.then(() => { if (moving === work) moving = null; }, () => { if (moving === work) moving = null; });
  return work;
}
