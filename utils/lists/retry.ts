import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

export type RetryRow = 'sources' | 'ad';
export type RetryTimes = { success: number | null; failed: number | null };
export type RetrySnapshot = Record<RetryRow, RetryTimes>;

type RetryJournal = Pick<typeof import('expo-sqlite/kv-store').Storage, 'getItemSync' | 'setItemSync' | 'removeItemSync'>;
const key = (row: RetryRow) => 'maglev.list-retry.' + row;
const valid = (value: unknown): value is number | null =>
  value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0);

/** Device-local check outcomes. They are not part of the settings or backup file. */
export function createListRetryStore(journal?: RetryJournal) {
  let db: SQLiteDatabase | undefined;
  const database = (): SQLiteDatabase => {
    if (db) return db;
    const opened = openDatabaseSync('maglev-list-retries.db');
    try {
      opened.execSync('CREATE TABLE IF NOT EXISTS list_retry (row TEXT PRIMARY KEY NOT NULL, success INTEGER, failed INTEGER)');
      db = opened;
      return opened;
    } catch (error) {
      try { opened.closeSync(); } catch { /* Opening can fail before the database is ready. */ }
      throw error;
    }
  };
  function persist(row: RetryRow, value: RetryTimes): boolean {
    try {
      database().runSync('INSERT OR REPLACE INTO list_retry (row, success, failed) VALUES (?, ?, ?)', row, value.success, value.failed);
      return true;
    } catch {
      return false;
    }
  }
  function retire(row: RetryRow) {
    try { journal?.removeItemSync(key(row)); } catch { /* Both copies agree. Retry cleanup on reopen. */ }
  }
  return {
    read(): RetrySnapshot | null {
      try {
        const rows = database().getAllSync<{ row: string; success: number | null; failed: number | null }>('SELECT row, success, failed FROM list_retry');
        const snapshot: RetrySnapshot = { sources: { success: null, failed: null }, ad: { success: null, failed: null } };
        for (const row of rows) {
          if ((row.row !== 'sources' && row.row !== 'ad') || !valid(row.success) || !valid(row.failed)) return null;
          snapshot[row.row] = { success: row.success, failed: row.failed };
        }
        for (const row of ['sources', 'ad'] as const) {
          const entry = journal?.getItemSync(key(row));
          if (entry == null) continue;
          const times = JSON.parse(entry);
          if (!valid(times?.success) || !valid(times?.failed)) return null;
          snapshot[row] = { success: times.success, failed: times.failed };
          if (persist(row, snapshot[row])) retire(row);
        }
        return snapshot;
      } catch {
        return null;
      }
    },
    write(row: RetryRow, value: RetryTimes): boolean {
      try {
        // A pending journal entry wins on restart. Update it first so a crash or
        // failed cleanup cannot resurrect an older delay after a manual success.
        if (!journal) return persist(row, value);
        const pending = journal.getItemSync(key(row)) != null;
        if (pending) journal.setItemSync(key(row), JSON.stringify(value));
        if (persist(row, value)) {
          if (pending) retire(row);
        } else if (!pending) {
          journal.setItemSync(key(row), JSON.stringify(value));
        }
        return true;
      } catch {
        return false;
      }
    },
  };
}
