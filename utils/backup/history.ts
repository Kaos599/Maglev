import { historyCutoff, type HistoryDb } from '../history/store.ts';
import type { BackupHistoryEntry } from './format.ts';

// Same limit as the history store. A larger union would evict local pages on its next prune.
const MAX_PAGES = 10_000;
// Six parameters per page. Keep each statement below the oldest supported Android SQLite limit of 999.
const BATCH_SIZE = 100;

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
    for (let i = 0; i < retained.length; i += BATCH_SIZE) {
      const batch = retained.slice(i, i + BATCH_SIZE);
      const values = batch.map(() => '(?, ?, ?, ?, ?, ?)').join(',');
      const result = await t.run(
        `INSERT OR IGNORE INTO pages (url, title, host, first_visited, last_visited, visits) VALUES ${values}`,
        batch.flatMap((r) => [r.url, r.title, r.host, r.firstVisited, r.lastVisited, r.visits]),
      );
      if (result.changes < batch.length) {
        // Duplicates are fine. Any other ignored page must still fail the entire restore.
        const urls = batch.map(() => '(?)').join(',');
        await t.run(`INSERT INTO temp.backup_capacity SELECT ${MAX_PAGES + 1}
          FROM (VALUES ${urls}) AS incoming
          WHERE NOT EXISTS (SELECT 1 FROM pages WHERE url = incoming.column1) LIMIT 1`, batch.map((r) => r.url));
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
