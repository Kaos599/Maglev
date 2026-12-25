import { useCallback, useEffect, useRef } from 'react';

/**
 * Runs `run` of the last render, for a button that outlives the render it was made in: Try again in a notice stands for
 * seconds while the person types on. Once the page is closed it does nothing.
 */
export function useNewest(run: () => void): () => void {
  const newest = useRef<(() => void) | null>(null);
  useEffect(() => {
    newest.current = run;
    return () => {
      newest.current = null;
    };
  });
  return useCallback(() => newest.current?.(), []);
}
