import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { backInFront, onLeave, watchFocus } from './front';
import { onWindowFocus } from './windowFocus';

/**
 * One password a person asked to see, in this component's state and nowhere else. It goes when the component closes,
 * when another screen covers this one and when Maglev is left. An answer that arrives after that is dropped.
 * `key` is what the password belongs to: a new one starts with nothing shown.
 */
export function useSecret(key: string, onDrop?: () => void) {
  const [secret, setSecret] = useState<string | null>(null);
  const turn = useRef(0);
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;
  const drop = useCallback(() => {
    turn.current++;
    setSecret(null);
    dropRef.current?.();
  }, []);
  /** Asks for it. The unlock takes the focus, and on older phones it covers Maglev, so a leave counts once the answer is there. */
  const ask = useCallback(async (read: () => Promise<string | null>) => {
    const mine = ++turn.current;
    const watch = watchFocus(onWindowFocus);
    try {
      const value = await read();
      if (value !== null && !(await backInFront(AppState, Date.now, watch))) return;
      if (mine === turn.current) setSecret(value);
    } finally {
      watch.stop();
    }
  }, []);
  const asking = useRef(false);
  const guarded = useCallback(async (read: () => Promise<string | null>) => {
    if (asking.current) return;
    asking.current = true;
    try {
      await ask(read);
    } finally {
      asking.current = false;
    }
  }, [ask]);
  useEffect(() => {
    const stop = onLeave(AppState, () => {
      if (!asking.current) drop();
    }, onWindowFocus);
    return () => {
      turn.current++;
      stop();
    };
  }, [drop]);
  useEffect(() => drop, [key, drop]);
  useFocusEffect(useCallback(() => drop, [drop]));
  return { secret, ask: guarded, hide: drop };
}
