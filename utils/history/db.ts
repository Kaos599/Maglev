/** Native SQLite binding for the history store (Kotlin on Android, expo-sqlite where there is no module). */
import { openDatabaseAsync } from '../../modules/maglev-engine/src/platform/sqlite.ts';
import type { HistoryDb } from './store.ts';

/** Same name and folder the native wipe uses (modules/.../browser/HistoryWipe.kt). */
const HISTORY_DB_NAME = 'maglev-history.db';

export async function openHistoryDb(): Promise<HistoryDb> {
  const db = await openDatabaseAsync(HISTORY_DB_NAME);
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params = []) => {
      const r = await db.runAsync(sql, params);
      return { changes: r.changes };
    },
    all: <T,>(sql: string, params: (string | number)[] = []) => db.getAllAsync<T>(sql, params) as Promise<T[]>,
  };
}
