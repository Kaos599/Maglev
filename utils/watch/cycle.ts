// One background pass over the watches: pure, with every outside call injected. A watch is checked only when it is due,
// and only on a network its settings allow.
import { evaluateWatch, isDue, networkAllows, notificationFor, notificationId, NO_RISK, type NetworkState, type Watch, type WatchSafety } from './logic.ts';
import type { MergedResult } from '../search/types.ts';

export interface WatchNotification {
  /** The watch id. Native turns it into a stable notification id so a new result replaces the old one. */
  id: string;
  title: string;
  text: string;
  openUrl: string;
  downloadUrl?: string;
}

export interface CycleDeps {
  now(): number;
  list(): Watch[];
  save(list: Watch[]): void;
  network(): Promise<NetworkState>;
  /** Runs the search. Throws when no source answered, so an outage is not taken for "nothing new". */
  search(query: string, category: Watch['category']): Promise<MergedResult[]>;
  /** True when the notification was posted. */
  notify(n: WatchNotification): Promise<boolean>;
  /**
   * Which copies Search would mark "Risky source", and the Watches setting that decides whether one gets Download.
   * Read once per run. The background job always passes it; without it nothing counts as risky.
   */
  safety?(): WatchSafety;
  /** Stop starting new checks after this long (default 8 minutes). */
  budgetMs?: number;
}

export interface CycleSummary {
  checked: number;
  notified: number;
  skipped: number;
  failed: number;
}

export { notificationId };

export async function runWatchCycle(deps: CycleDeps): Promise<CycleSummary> {
  const summary: CycleSummary = { checked: 0, notified: 0, skipped: 0, failed: 0 };
  const started = deps.now();
  const budget = deps.budgetMs ?? 8 * 60_000;
  const due = deps.list().filter((w) => isDue(w, started));
  if (due.length === 0) return summary;
  const net = await deps.network().catch((): NetworkState => ({ connected: false, unmetered: false, globalWifiOnly: false }));
  const safety = deps.safety?.() ?? NO_RISK;
  const isRisky = (r: MergedResult) => safety.riskyOf(r) !== null;

  // Each search already contacts several providers. Limit overlap to two watches and
  // deliver their notifications in watch order, regardless of which source finishes first.
  for (let index = 0; index < due.length; index += 2) {
    if (deps.now() - started > budget) break;
    const current = deps.list();
    const batch = due.slice(index, index + 2).flatMap((original) => {
      const w = current.find((row) => row.id === original.id);
      if (!w || !isDue(w, started) || !networkAllows(w, net)) {
        summary.skipped++;
        return [];
      }
      return [w];
    });
    if (!batch.length) continue;
    const results = await Promise.allSettled(batch.map(async (w) => deps.search(w.query, w.category)));
    const changes = new Map<string, Watch>();
    for (const [i, result] of results.entries()) {
      if (result.status === 'rejected') {
        summary.failed++;
        continue;
      }
      const searched = batch[i];
      const w = deps.list().find((row) => row.id === searched.id);
      if (!w || w.query !== searched.query || w.category !== searched.category ||
          !isDue(w, started) || !networkAllows(w, net) || w.lastCheckedAt !== searched.lastCheckedAt) {
        summary.skipped++;
        continue;
      }
      try {
        const now = deps.now();
        const ev = evaluateWatch(w, result.value, now, isRisky);
        let next: Watch = { ...w, lastCheckedAt: now, seen: ev.nextSeen };
        if (ev.best) {
          const note: WatchNotification = { id: w.id, ...notificationFor(w, ev.best, safety) };
          if (!await deps.notify(note)) {
            summary.failed++;
            continue;
          }
          next = { ...next, lastNewAt: now, lastNewName: ev.best.name };
          summary.notified++;
        }
        changes.set(w.id, next);
      } catch {
        summary.failed++;
      }
    }
    if (!changes.size) continue;
    let applied = 0;
    const next = deps.list().map((w) => {
      const change = changes.get(w.id);
      if (!change || w.paused || change.query !== w.query || change.category !== w.category ||
          w.lastCheckedAt >= change.lastCheckedAt) return w;
      applied++;
      const { lastCheckedAt, seen, lastNewAt, lastNewName } = change;
      return { ...w, lastCheckedAt, seen, lastNewAt, lastNewName };
    });
    summary.skipped += changes.size - applied;
    if (!applied) continue;
    try {
      deps.save(next);
      summary.checked += applied;
    } catch {
      summary.failed += applied;
    }
  }
  return summary;
}
