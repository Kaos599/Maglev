/** Native SQLite binding for the stats store (Kotlin on Android, expo-sqlite where there is no module). */
import { openDatabaseAsync, type SQLiteAdapter } from '../../modules/maglev-engine/src/platform/sqlite.ts';
import { kvGet, kvSet } from '../prefs/kv.ts';
import { STATS_DB_NAME, migrate, moveBaseline, type StatsDb } from './schema.ts';

const OLD_BASELINE_KEY = 'maglev.stats.baseline.v1';

type Queryable = Pick<SQLiteAdapter, 'execAsync' | 'runAsync' | 'getAllAsync'>;

function adapt(db: Queryable, tx: StatsDb['tx']): StatsDb {
  return {
    exec: (sql) => db.execAsync(sql),
    run: async (sql, params = []) => {
      const r = await db.runAsync(sql, params);
      return { changes: r.changes };
    },
    all: <T,>(sql: string, params: (string | number | null)[] = []) => db.getAllAsync<T>(sql, params) as Promise<T[]>,
    tx,
  };
}

export async function openStatsDb(): Promise<StatsDb> {
  const db = await openDatabaseAsync(STATS_DB_NAME);
  // WAL lets the main connection keep reading while a transaction commits; the timeout covers the rest.
  await db.execAsync('PRAGMA journal_mode = WAL');
  await db.execAsync('PRAGMA busy_timeout = 3000');
  // The transaction body is a JS function, so it runs here in JS: the facade sends BEGIN EXCLUSIVE,
  // the body, then COMMIT (or ROLLBACK), and returns what the body returned.
  const adapter: StatsDb = adapt(db, <T,>(fn: (d: StatsDb) => Promise<T>): Promise<T> =>
    db.withExclusiveTransactionAsync((txn) => {
      const inner: StatsDb = adapt(txn, (f) => f(inner));
      return fn(inner);
    }),
  );
  await migrate(adapter);
  await moveBaseline(adapter, { get: () => kvGet(OLD_BASELINE_KEY), clear: () => kvSet(OLD_BASELINE_KEY, '') });
  return adapter;
}
