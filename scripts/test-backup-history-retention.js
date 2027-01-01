const assert = require('node:assert/strict');
const { test } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const { insertHistory } = require('../utils/backup/history.ts');
const { createHistoryStore } = require('../utils/history/store.ts');

const NOW = Date.UTC(2026, 11, 26);
const DAY = 86_400_000;

test('restore counts only retained visits and preserves local history through restart', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const db = {
    exec: async (sql) => sqlite.exec(sql),
    run: async (sql, params = []) => ({
      changes: Number(sqlite.prepare(sql).run(...params).changes),
    }),
    all: async (sql, params = []) => sqlite.prepare(sql).all(...params),
  };
  const writer = {
    tx: async (write) => {
      await db.exec('BEGIN');
      try {
        const receipt = await write(db);
        await db.exec('COMMIT');
        return receipt;
      } catch (error) {
        await db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const open = () => createHistoryStore(db, () => ({ saveHistory: true }));
  const local = open();
  await local.recordVisit({ url: 'https://example.com/local', title: 'Local title' }, NOW);
  const row = (path, lastVisited, firstVisited = lastVisited) => ({
    url: 'https://example.com/' + path,
    host: 'example.com',
    title: '',
    visits: 2,
    firstVisited,
    lastVisited,
  });
  const cutoff = NOW - 90 * DAY;
  const incoming = [
    row('expired', cutoff - 1),
    row('cutoff', cutoff, cutoff - DAY),
    row('current', NOW),
    row('future', NOW + 1),
    row('inverted', NOW - 1, NOW),
    row('local', NOW),
  ];
  assert.deepEqual(await insertHistory(writer, incoming, NOW), { added: 2, skipped: 3 });
  assert.deepEqual(await insertHistory(writer, incoming, NOW), { added: 0, skipped: 3 });
  assert.deepEqual(await insertHistory(writer, [row('future', NOW + 1)], NOW), { added: 0, skipped: 1 });

  const restarted = open();
  await restarted.init(NOW);
  const paths = (rows) => rows.map(({ url }) => new URL(url).pathname).sort();
  assert.deepEqual(paths(await restarted.list()), ['/current', '/cutoff', '/local']);
  const preserved = (await restarted.list()).find(({ url }) => url.endsWith('/local'));
  assert.equal(preserved.title, 'Local title');
  assert.equal(preserved.visits, 1);

  const muchLater = open();
  await muchLater.init(NOW + 91 * DAY);
  assert.deepEqual(await muchLater.list(), []);
});

test('restore batches visits within Android bind limits and rolls back missing rows across batches', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec('CREATE TABLE pages(url TEXT PRIMARY KEY, title TEXT NOT NULL, host TEXT, first_visited INTEGER, last_visited INTEGER, visits INTEGER)');
  let calls = 0;
  const db = {
    tx: async (fn) => {
      sqlite.exec('BEGIN');
      try {
        const result = await fn({ run: async (sql, args) => {
          calls++;
          assert.ok(args.length <= 999);
          return sqlite.prepare(sql).run(...args);
        } });
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const rows = Array.from({ length: 10000 }, (_, i) => ({
    url: 'https://example.org/' + i, title: '', host: 'example.org', firstVisited: NOW, lastVisited: NOW, visits: 1,
  }));
  await assert.rejects(insertHistory(db, [...rows.slice(0, 180), { ...rows[180], title: null }], NOW));
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM pages').get().n, 0);
  calls = 0;
  assert.equal((await insertHistory(db, rows, NOW)).added, rows.length);
  assert.ok(calls <= 105, 'fresh restore used ' + calls + ' statements');
  calls = 0;
  assert.equal((await insertHistory(db, rows, NOW)).added, 0);
  assert.ok(calls <= 205, 'overlap restore used ' + calls + ' statements');
  await assert.rejects(insertHistory(db, [{ ...rows[0], url: 'https://example.org/extra' }], NOW));
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM pages').get().n, rows.length);
});
