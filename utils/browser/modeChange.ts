type Phase = 'open' | 'ask' | 'reset' | 'failed' | 'ready';

interface ModeDeps {
  current(): boolean;
  ready(retry: boolean): Promise<boolean>;
  checkWipe(): Promise<void>;
  cleanup(): Promise<void>;
  apply(value: boolean): void;
  delay(): Promise<void>;
}

/** One transition for all mounted browsers, including the one behind Settings. */
export function createModeChange(deps: ModeDeps) {
  let phase: Phase = 'open';
  let target = false;
  const listeners = new Set<() => void>();
  function publish(next: Phase) {
    phase = next;
    listeners.forEach(fn => fn());
  }
  return {
    snapshot: () => phase,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    ask(next: boolean) {
      if (phase !== 'open' || next === deps.current()) return;
      target = next;
      publish('ask');
    },
    cancel() {
      if (phase === 'ask') publish('open');
    },
    async confirm() {
      if (phase !== 'ask' && phase !== 'failed') return;
      const retry = phase === 'failed';
      publish('reset');
      try {
        if (!target) {
          // Native detach starts cookie cleanup. A timeout must never unlock regular pages.
          let ready = false;
          for (let attempt = 0; attempt < 40 && !ready; attempt++) {
            await deps.delay();
            ready = await deps.ready(retry && attempt === 0);
          }
          if (!ready) return publish('failed');
          await deps.cleanup();
        }
        await deps.checkWipe();
        publish('ready');
        deps.apply(target);
        publish('open');
      } catch {
        publish('failed');
      }
    },
  };
}
