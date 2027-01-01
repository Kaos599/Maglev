type Phase = 'restore' | 'recovering' | 'blocked' | 'open' | 'ask' | 'reset' | 'failed' | 'ready';

interface ModeDeps {
  current(): boolean;
  warnBeforeEnd?(): void;
  ready(retry: boolean): Promise<boolean>;
  checkWipe(): Promise<void>;
  cleanup(): Promise<void>;
  apply(value: boolean): void;
  delay(): Promise<void>;
}

// A lost native callback must lead to recovery, not a permanently blank browser.
function bounded<T>(work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Browser cleanup timed out')), 5000);
    work.then(resolve, reject).finally(() => clearTimeout(timeout));
  });
}

/** One transition for all mounted browsers, including the one behind Settings. */
export function createModeChange(deps: ModeDeps) {
  let phase: Phase = 'restore';
  let target = false;
  let pendingLink: ((allowed: boolean) => void) | undefined;
  const listeners = new Set<() => void>();
  function publish(next: Phase) {
    if (pendingLink && (next === 'open' || next === 'failed' || next === 'blocked')) {
      pendingLink(phase === 'ready' && next === 'open' && deps.current());
      pendingLink = undefined;
    }
    phase = next;
    listeners.forEach(fn => fn());
  }
  // Engine startup can begin a legacy jar wipe before the first browser is mounted.
  // Do not expose either kind of tab until that work and site preferences settle.
  async function waitForCleanup(retry: boolean) {
    for (let attempt = 0; attempt < 40; attempt++) {
      if (attempt > 0) await deps.delay();
      if (await bounded(deps.ready(retry && attempt === 0))) {
        await bounded(deps.cleanup());
        return;
      }
    }
    throw new Error('Browser cleanup pending');
  }
  return {
    refused() {
      if ((phase === 'open' || phase === 'ask') && deps.current()) publish('blocked');
    },
    async restore() {
      if (phase !== 'restore' && phase !== 'blocked') return;
      publish('recovering');
      try {
        await waitForCleanup(true);
        publish('open');
      } catch {
        publish('blocked');
      }
    },
    snapshot: () => phase,
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    /** Release a long-pressed link only after its confirmed switch, never on a later retry. */
    askForPrivateLink(): Promise<boolean> {
      if (phase !== 'open') return Promise.resolve(false);
      if (deps.current()) return Promise.resolve(true);
      target = true;
      return new Promise<boolean>(resolve => {
        pendingLink = resolve;
        publish('ask');
      });
    },
    ask(next: boolean) {
      if (phase !== 'open' || next === deps.current()) return;
      if (!next) deps.warnBeforeEnd?.();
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
          await deps.delay();
          await waitForCleanup(retry);
        }
        await bounded(deps.checkWipe());
        publish('ready');
        deps.apply(target);
        publish('open');
      } catch {
        publish('failed');
      }
    },
  };
}
