/** expo-sqlite binding for the history store. */
import * as SQLite from 'expo-sqlite';
import type { HistoryDb } from './store.ts';

/** Same name and folder the native wipe uses (modules/.../browser/HistoryWipe.kt). */
const HISTORY_DB_NAME = 'maglev-history.db';

type Queryable = Pick<SQLite.SQLiteDatabase, 'execAsync' | 'runAsync' | 'getAllAsync'>;

function adapt(db: Queryable, tx: NonNullable<HistoryDb['tx']>): HistoryDb {
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params = []) => {
      const r = await db.runAsync(sql, params);
      return { changes: r.changes };
    },
    all: <T,>(sql: string, params: (string | number)[] = []) => db.getAllAsync<T>(sql, params) as Promise<T[]>,
    tx,
  };
}

export async function openHistoryDb(): Promise<HistoryDb> {
  const db = await SQLite.openDatabaseAsync(HISTORY_DB_NAME);
  // WAL lets the main connection keep reading while a transaction commits; the timeout covers the rest.
  await db.execAsync('PRAGMA journal_mode = WAL');
  await db.execAsync('PRAGMA busy_timeout = 3000');
  return adapt(db, async <T,>(fn: (d: HistoryDb) => Promise<T>): Promise<T> => {
    let out: T;
    let done = false;
    // The task runs on its own connection, so nothing else can join it. Its type returns void, so the result waits in a variable.
    await db.withExclusiveTransactionAsync(async (txn) => {
      const inner: HistoryDb = adapt(txn, (f) => f(inner));
      out = await fn(inner);
      done = true;
    });
    if (!done) throw new Error('history transaction did not run');
    return out!;
  });
}
