import type { ListCheckPart } from './check.ts';
import { CHECK_INTERVAL_MS, type ListsEvent } from './machine.ts';
import type { RetryRow, RetrySnapshot, RetryTimes } from './retry.ts';

/** One due foreground visit can share the work of manual checks that finish while it waits. */
export function createForegroundLists(d: {
  eligible: () => boolean;
  legacyCurrent?: () => boolean;
  sourcesCurrent?: () => boolean;
  active: () => boolean;
  busy: () => boolean;
  networkAllowed: () => Promise<boolean>;
  run: (part: ListCheckPart, current: () => boolean, signal: AbortSignal) => Promise<unknown>;
  covered: () => void;
  retryStore?: { read(): RetrySnapshot | null; write(row: RetryRow, times: RetryTimes): boolean };
}) {
  let pending: object | null = null;
  let sourceAt: number | null = null;
  let adAt: number | null = null;
  // A failed automatic attempt delays that row only. It cannot earn the daily timestamp.
  const failures: Record<'sources' | 'ad', number | null> = { sources: null, ad: null };
  const unsaved = new Set<RetryRow>();
  let loaded = !d.retryStore;
  function load(): boolean {
    if (loaded) return true;
    const saved = d.retryStore?.read();
    if (!saved) return false;
    if (!unsaved.has('sources')) {
      sourceAt = saved.sources.success;
      failures.sources = saved.sources.failed;
    }
    if (!unsaved.has('ad')) {
      adAt = saved.ad.success;
      failures.ad = saved.ad.failed;
    }
    loaded = true;
    return true;
  }
  function save(row: RetryRow) {
    const saved = !d.retryStore || d.retryStore.write(row, { success: row === 'sources' ? sourceAt : adAt, failed: failures[row] });
    if (saved) unsaved.delete(row);
    else unsaved.add(row);
    return saved;
  }
  function flush() {
    for (const row of unsaved) save(row);
  }
  const fresh = (at: number | null) => at !== null && at <= Date.now() && Date.now() - at < CHECK_INTERVAL_MS;
  const cooling = () => unsaved.size > 0 || fresh(failures.sources) || fresh(failures.ad);
  let controller: AbortController | undefined;
  let running = false;
  let runningGeneration = 0;
  let queued = false;
  let generation = 0;

  /** Preflight may race a tap. Keep the same visit and its completed rows until both buttons settle. */
  async function attempt() {
    queued = false;
    if (!pending || running) return;
    if (!d.active() || !d.eligible()) { pending = null; return; }
    // Without a readable retry history, automatic work waits; a manual check is still available.
    if (!load()) { pending = null; return; }
    // Upgrades can have a recent combined check but no per-row history yet.
    const noHistory = sourceAt === null && adAt === null && failures.sources === null && failures.ad === null;
    if (noHistory && d.legacyCurrent?.()) { pending = null; return; }
    if (d.busy()) return;
    const visit = pending;
    const needsSources = () => !fresh(sourceAt) && !fresh(failures.sources) && !d.sourcesCurrent?.();
    const needsAd = () => !fresh(adAt) && !fresh(failures.ad);
    const token = generation;
    let plannedSources = true, plannedAd = true, started = false, replan = false;
    let sourceBefore = sourceAt, adBefore = adAt;
    const current = () => {
      if (token !== generation || !d.active()) return false;
      if (started && ((!plannedSources && needsSources()) || (!plannedAd && needsAd()) ||
          (plannedSources && sourceAt !== sourceBefore && sourceAt !== null && !fresh(sourceAt)) ||
          (plannedAd && adAt !== adBefore && adAt !== null && !fresh(adAt)))) {
        replan = true;
        return false;
      }
      return true;
    };
    running = true;
    runningGeneration = token;
    try {
      const allowed = (!needsSources() && !needsAd()) || await d.networkAllowed();
      if (current() && d.eligible() && !d.busy() && !needsSources() && !needsAd()) {
        if (pending === visit) pending = null;
        if (!cooling()) d.covered();
        return;
      }
      if (!current() || !d.eligible() || !allowed) {
        if (pending === visit) pending = null;
        return;
      }
      // A busy row will call changed again on completion. Do not poll it.
      if (d.busy()) return;
      pending = null;
      plannedSources = needsSources();
      plannedAd = needsAd();
      // Probe each due row with its unchanged record. An unwritable row cannot
      // safely start automatic work or earn daily credit through its sibling.
      const sources = plannedSources && save('sources');
      const ad = plannedAd && save('ad');
      if (!sources && !ad) return;
      sourceBefore = sourceAt;
      adBefore = adAt;
      started = true;
      controller = new AbortController();
      await d.run(!sources ? 'ad' : !ad ? 'sources' : 'both', current, controller.signal);
      // A failed row does not call markChecked. Its sibling can still have become due
      // while we waited for the result. Never requeue the failed attempt itself.
      current();
      if (replan && token === generation && d.active() && d.eligible()) pending ??= {};
    } catch {
      // A failed preflight or check waits for another foreground event.
      if (pending === visit) pending = null;
    } finally {
      controller = undefined;
      running = false;
      if (pending && !d.busy()) changed();
    }
  }

  /** A successful manual retry clears its own delay, including between foreground visits. */
  function changed(event?: ListsEvent) {
    if (event) load();
    if (event?.type === 'sourcesResult' && (event.result.kind === 'applied' || event.result.kind === 'unchanged')) {
      sourceAt = Date.now();
      failures.sources = null;
      save('sources');
    }
    if (event?.type === 'adResult' && (event.result.kind === 'updated' || event.result.kind === 'notModified')) {
      adAt = Date.now();
      failures.ad = null;
      save('ad');
    }
    if (!pending) return;
    if (queued || running) return;
    queued = true;
    // Listeners can synchronously start another manual check during a result notification.
    void Promise.resolve().then(attempt);
  }

  return {
    active() {
      // A repeated active event queues another visit. Keep a skipped row
      // outstanding until the running sibling has finished its daily check.
      if (!running || runningGeneration !== generation) flush();
      if (!d.active() || (!d.eligible() && (!running || runningGeneration === generation))) return;
      pending ??= {};
      changed();
    },
    changed,
    backoff(row: RetryRow) { failures[row] = Date.now(); save(row); },
    cooling,
    stop() {
      generation++;
      pending = null;
      controller?.abort();
      flush();
    },
  };
}
