export type ProxyResult = 'ready' | 'failed' | 'timeout';

// Android's override applies to the whole process. A timeout cannot cancel a pending route change.
let changes = Promise.resolve(true);

/** A slow override can still succeed. Only the mounted request may expose its result. */
export function watchBrowserProxy(
  apply: () => Promise<boolean>,
  report: (state: ProxyResult) => void,
  timeoutMs = 15000,
) {
  let current = true;
  changes = changes.then(() => current ? apply() : false).catch(() => false);
  const timer = setTimeout(() => {
    if (current) report('timeout');
  }, timeoutMs);
  void changes.then(ok => {
    clearTimeout(timer);
    if (current) report(ok ? 'ready' : 'failed');
  });
  return () => {
    current = false;
    clearTimeout(timer);
  };
}
