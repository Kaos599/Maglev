// Startup timing marks, read in adb logcat as "[maglev-perf] <name> +<ms>" (ms since the first JS module ran).
// Only console.log, no behaviour. Remove this file and its call sites together once the startup gap is found.
// Hermes' nativePerformanceNow is a monotonic clock; Date.now() is the fallback (web, tests).
const clock = (): number => (globalThis as { nativePerformanceNow?: () => number }).nativePerformanceNow?.() ?? Date.now();

// Imported first by index.ts, so this is the earliest point JS code can observe.
const T0 = clock();
const seen = new Set<string>();
const starts = new Map<string, number>();

const since = (t: number): string => (t - T0).toFixed(1);

/** Logs "name +ms since JS start". */
export function perfMark(name: string): void {
  console.log(`[maglev-perf] ${name} +${since(clock())}`);
}

/** Like perfMark, but only the first call logs: safe to put in a render body. */
export function perfFirst(name: string): void {
  if (seen.has(name)) return;
  seen.add(name);
  perfMark(name);
}

/** Put after a module's imports: with perfModEnd at its bottom, logs how long its own body took. */
export function perfModStart(name: string): void {
  starts.set(name, clock());
}

/** Logs "mod name <body ms> +<ms since JS start>". */
export function perfModEnd(name: string): void {
  const now = clock();
  const began = starts.get(name) ?? now;
  console.log(`[maglev-perf] mod ${name} ${(now - began).toFixed(1)} +${since(now)}`);
}

/** Runs a synchronous read and logs its duration: "sync <label> <ms> +<ms since JS start>". */
export function perfSync<T>(label: string, read: () => T): T {
  const began = clock();
  try {
    return read();
  } finally {
    const now = clock();
    console.log(`[maglev-perf] sync ${label} ${(now - began).toFixed(1)} +${since(now)}`);
  }
}
