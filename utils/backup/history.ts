import { historyCutoff, type HistoryDb } from '../history/store.ts';
import type { BackupHistoryEntry } from './format.ts';

// Same limit as the history store. A larger union would evict local pages on its next prune.
const MAX_PAGES = 10_000;

export type HistoryRestoreReceipt = {
  added: number;
  /** Incoming pages with expired, future or inconsistent visit times. */
  skipped: number;
};

type HistoryWriter = {
  tx(fn: (t: Pick<HistoryDb, 'run'>) => Promise<HistoryRestoreReceipt>): Promise<HistoryRestoreReceipt>;
};

// Never write a visit into a backup that would reject it at the same instant.
export function retainedHistory(rows: readonly BackupHistoryEntry[], now: number): BackupHistoryEntry[] {
  const cutoff = historyCutoff(now);
  return rows.filter(({ firstVisited, lastVisited }) =>
    lastVisited >= cutoff && lastVisited <= now && firstVisited <= lastVisited);
}

/** Insert retained pages together without replacing any visit already on this phone. */
export async function insertHistory(
  db: HistoryWriter,
  rows: readonly BackupHistoryEntry[],
  now: number = Date.now(),
): Promise<HistoryRestoreReceipt> {
  const retained = retainedHistory(rows, now);
  const skipped = rows.length - retained.length;
  if (retained.length === 0) return { added: 0, skipped };
  return db.tx(async (t) => {
    let added = 0;
    await t.run(`CREATE TEMP TABLE backup_capacity (n INTEGER CHECK (n <= ${MAX_PAGES}))`, []);
    for (const r of retained) {
      const result = await t.run('INSERT OR IGNORE INTO pages (url, title, host, first_visited, last_visited, visits) VALUES (?, ?, ?, ?, ?, ?)',
        [r.url, r.title, r.host, r.firstVisited, r.lastVisited, r.visits]);
      if (result.changes === 0) {
        // SQLite may ignore an insert for reasons other than an existing URL.
        // A missing URL fails this guard and rolls back any earlier inserts.
        await t.run(`INSERT INTO temp.backup_capacity SELECT ${MAX_PAGES + 1}
          WHERE NOT EXISTS (SELECT 1 FROM pages WHERE url = ?)`, [r.url]);
      }
      added += result.changes;
    }
    if (added) {
      // This transaction exposes only run(). Check the actual union once, after SQLite
      // has resolved duplicates. A failed constraint rolls back the inserts and the temp table.
      await t.run('INSERT INTO temp.backup_capacity SELECT count(*) FROM pages', []);
    }
    await t.run('DROP TABLE temp.backup_capacity', []);
    return { added, skipped };
  });
}
