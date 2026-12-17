/**
 * Runs `fn` once the frame being rendered now has been handed to the screen: the next animation
 * frame, then a macrotask so the work lands after that frame's commit, not inside it.
 * (InteractionManager is removed in React Native 0.88.)
 */
export function afterFirstFrame(fn: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const raf = requestAnimationFrame(() => {
    timer = setTimeout(fn, 0);
  });
  return () => {
    cancelAnimationFrame(raf);
    if (timer) clearTimeout(timer);
  };
}
