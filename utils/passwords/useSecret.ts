import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

/**
 * One password a person asked to see, in this component's state and nowhere else. It goes when the component closes,
 * when another screen covers this one and when Maglev leaves the front. An answer that arrives after that is dropped.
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
  /** Asks for it. The unlock screen of older phones covers Maglev for a moment, so only a leave after the answer counts. */
  const ask = useCallback(async (read: () => Promise<string | null>) => {
    const mine = ++turn.current;
    const value = await read();
    if (mine === turn.current) setSecret(value);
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
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' && !asking.current) drop();
    });
    return () => {
      turn.current++;
      sub.remove();
    };
  }, [drop]);
  useEffect(() => drop, [key, drop]);
  useFocusEffect(useCallback(() => drop, [drop]));
  return { secret, ask: guarded, hide: drop };
}
