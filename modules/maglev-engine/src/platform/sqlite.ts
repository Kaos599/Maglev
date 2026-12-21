/**
 * The database calls the app uses. On Android the work is SQLite in Kotlin
 * (`platform/sqlite/Sqlite.kt`), declared to JS in `platform/sqlite/SqliteModulePart.kt`; the same
 * database files are opened, so nothing stored is lost. In plain Node (the test scripts) an
 * in-memory node:sqlite database stands in; anywhere else without the native module, opening
 * one is an error.
 *
 * A database handle is an integer: no SQLite object ever crosses the bridge.
 */

/** A value that can be bound to a `?` in a statement. */
export type SqlValue = string | number | boolean | null;

export interface SQLiteAdapter {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: SqlValue[]): Promise<{ changes: number; lastInsertRowId: number }>;
  getAllAsync<T = Record<string, unknown>>(sql: string, params?: SqlValue[]): Promise<T[]>;
  withExclusiveTransactionAsync<T>(fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T>;
  closeAsync(): Promise<void>;
}

type Bridge = typeof import('./bridge.ts');

let bridge: Bridge | null | undefined;

/**
 * Loads the bridge once, on the first database call.
 *
 * It is loaded lazily rather than imported at the top because bridge.ts imports react-native,
 * which is not importable under plain Node. Metro's bundle has `require`; a Node ESM test does not,
 * so there the load is skipped and opening a database fails with a plain error.
 */
function loadBridge(): Bridge | null {
  if (bridge === undefined) {
    try {
      bridge = typeof require === 'function' ? (require('./bridge.ts') as Bridge) : null;
    } catch {
      bridge = null;
    }
  }
  return bridge;
}

function nativeCall<T>(method: string, ...args: unknown[]): Promise<T> | null {
  const loaded = loadBridge();
  return loaded ? loaded.callNative<T>(method, ...args) : null;
}

/**
 * One exclusive transaction over this adapter's own connection.
 *
 * Done in TypeScript on purpose: the body is a JS function, and calling it from inside a Kotlin
 * function would need Expo's JS-function bridging, which is not something to guess at. BEGIN
 * EXCLUSIVE takes the database's write lock, so no other connection can join, and a body that
 * throws rolls back exactly what it wrote.
 */
async function exclusive<T>(db: SQLiteAdapter, fn: (txn: SQLiteAdapter) => Promise<T>): Promise<T> {
  await db.execAsync('BEGIN EXCLUSIVE');
  try {
    const result = await fn(db);
    await db.execAsync('COMMIT');
    return result;
  } catch (error) {
    try {
      await db.execAsync('ROLLBACK');
    } catch {
      // The transaction may already be gone; the error from the body is the one that matters.
    }
    throw error;
  }
}

function nativeAdapter(id: number): SQLiteAdapter {
  const adapter: SQLiteAdapter = {
    execAsync: async (sql) => {
      // sqliteExec returns nothing, so there is no value to check; a closed handle throws in Kotlin.
      await nativeCall('sqliteExec', id, sql);
    },
    runAsync: async (sql, params = []) => {
      const result = await nativeCall<{ changes: number; lastInsertRowId: number }>('sqliteRun', id, sql, params);
      if (!result) throw new Error('The database did not answer.');
      return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowId) };
    },
    getAllAsync: async <T,>(sql: string, params: SqlValue[] = []) => {
      const rows = await nativeCall<Record<string, unknown>[]>('sqliteAll', id, sql, params);
      if (rows == null) throw new Error('The database did not answer.');
      return rows as T[];
    },
    withExclusiveTransactionAsync: (fn) => exclusive(adapter, fn),
    closeAsync: async () => {
      await nativeCall('sqliteClose', id);
    },
  };
  return adapter;
}

type NodeDatabase = {
  exec(sql: string): void;
  prepare(sql: string): { run(...params: unknown[]): { changes: number | bigint }; all(...params: unknown[]): unknown[] };
  close(): void;
};

/**
 * Plain Node (the test scripts): node:sqlite, the engine the tests already use. Every open is a
 * fresh in-memory database, because a test must never write a database file next to the source.
 */
async function nodeAdapter(): Promise<SQLiteAdapter | null> {
  if (typeof process === 'undefined' || !process.versions?.node) return null;
  // A variable specifier keeps the Node-only module out of the Metro bundle and the type check.
  const spec = 'node:sqlite';
  let mod: { DatabaseSync: new (file: string) => NodeDatabase };
  try {
    mod = await import(spec);
  } catch {
    return null;
  }
  const db = new mod.DatabaseSync(':memory:');
  const adapter: SQLiteAdapter = {
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, params = []) => {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: 0 };
    },
    getAllAsync: async <T,>(sql: string, params: SqlValue[] = []) => db.prepare(sql).all(...params) as T[],
    withExclusiveTransactionAsync: (fn) => exclusive(adapter, fn),
    closeAsync: async () => db.close(),
  };
  return adapter;
}

/** Opens (creating it when missing) the database file `name` through the native module. */
export async function openDatabaseAsync(name: string): Promise<SQLiteAdapter> {
  const id = await nativeCall<number>('sqliteOpen', name);
  if (id != null && id >= 0) return nativeAdapter(id);
  const node = await nodeAdapter();
  if (node) return node;
  throw new Error('The database is only available in the app.');
}
