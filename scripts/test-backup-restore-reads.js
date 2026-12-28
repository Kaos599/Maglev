#!/usr/bin/env node
// Exercises the actual restore stores and backup result with an in-memory faulting device store.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const F = require('../utils/backup/format.ts');
const I = require('../utils/backup/import.ts');
const logic = require('../utils/watch/logic.ts');
const core = require('../utils/watch/storeCore.ts');

function load(path, imports) {
  const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true,
  } }).outputText;
  const exports = {};
  new Function('require', 'exports', js)((id) => {
    if (!(id in imports)) throw new Error(`Unexpected import: ${id}`);
    return imports[id];
  }, exports);
  return exports;
}

function fixture() {
  const B = F.PREF_KEYS.bookmarks, D = F.PREF_KEYS.bookmarkFolders, W = F.PREF_KEYS.watch;
  const values = new Map([
    [B, JSON.stringify([{ id: 'local', url: 'https://local.invalid/', title: 'Local', host: 'local.invalid', addedAt: 1 }])],
    [D, JSON.stringify(['Local folder'])],
    [W, JSON.stringify([{ id: 'local', query: 'Local title' }])],
  ]);
  let fail = null, failWrite = null, writes = 0;
  const storage = {
    getItemSync(key) {
      if (fail && key === fail.key && --fail.occurrence === 0) { fail = null; throw new Error('read failed'); }
      return values.get(key) ?? null;
    },
    setItemSync(key, value) {
      if (typeof value === 'function') {
        const before = [...values], beforeWrites = writes;
        try { this.setItemSync(key, value(this.getItemSync(key))); }
        catch (error) { values.clear(); for (const [k, v] of before) values.set(k, v); writes = beforeWrites; throw error; }
        return;
      }
      if (key === failWrite) { failWrite = null; throw new Error('write failed'); }
      writes++; values.set(key, value);
    },
  };
  const kv = {
    kvGet(key) { try { return storage.getItemSync(key); } catch { return null; } },
    kvSet(key, value) { try { storage.setItemSync(key, value); } catch {} },
  };
  const bookmarks = load('utils/browser/bookmarks.ts', {
    react: {}, '../prefs/kv.ts': kv, 'expo-sqlite/kv-store': { default: storage },
  });
  const watches = load('utils/watch/store.ts', {
    react: {}, 'maglev-engine': { maglevEngine: { noteNewsUse: async () => {} } },
    'expo-sqlite/kv-store': { __esModule: true, default: storage }, './storeCore': core, './native': {}, './logic': logic,
  });
  const incoming = {
    [B]: [{ id: 'incoming', url: 'https://incoming.invalid/', title: 'Incoming', host: 'incoming.invalid', addedAt: 2 }],
    [D]: ['Incoming folder'], [W]: [{ id: 'incoming', query: 'Incoming title' }],
  };
  const io = load('utils/backup/io.ts', new Proxy({
    '../browser/bookmarks': bookmarks, '../watch/store': watches, './format': F,
    'expo-sqlite/kv-store': { __esModule: true, default: storage },
  }, { has: () => true, get: (target, key) => target[key] ?? {} }));
  const apply = io.applyPref;
  const restore = async (part, key) => I.restoreBackup({
    settings: null, prefs: { [key]: incoming[key] }, torrents: [], downloads: [],
  }, new Set([part]), {
    engine: {}, folderExists: () => false, existingHashes: new Set(), existingUrls: [],
    currentSettings: null, applySettings() {}, applyPref: apply,
  });
  const restoreCategory = async () => I.restoreBackup({
    settings: null, prefs: { [B]: incoming[B], [D]: incoming[D] }, torrents: [], downloads: [],
  }, new Set(['bookmarks']), {
    engine: {}, folderExists: () => false, existingHashes: new Set(), existingUrls: [],
    currentSettings: null, applySettings() {}, applyPref: apply,
  });
  return { storage, watches, B, D, W, values, bookmarks, incoming, restore, restoreCategory, fail: (key, occurrence = 1) => { fail = { key, occurrence }; },
    failWrite: (key) => { failWrite = key; }, writes: () => writes };
}

(async () => {
  for (const category of [false, true]) {
    const f = fixture();
    const local = JSON.parse(f.values.get(f.B));
    local[0].futureMetadata = { retained: ['local', 7] };
    f.values.set(f.B, JSON.stringify(local));
    f.incoming[f.B][0].futureMetadata = { untrusted: true };
    const result = category ? await f.restoreCategory() : await f.restore('bookmarks', f.B);
    assert(result.prefsApplied.includes(f.B), 'bookmark restore is credited after preserving local fields');
    assert.deepEqual(JSON.parse(f.values.get(f.B))[0], local[0], 'local row survives byte-for-field');
    assert.equal(JSON.parse(f.values.get(f.B)).length, 2, 'incoming row is still added');
    assert.equal(JSON.parse(f.values.get(f.B))[1].futureMetadata, undefined, 'unknown backup fields are not imported');
    f.bookmarks.renameBookmark('local', 'Edited later');
    assert.deepEqual(JSON.parse(f.values.get(f.B))[0].futureMetadata, local[0].futureMetadata, 'later edits retain unknown fields');
    const reopened = load('utils/browser/bookmarks.ts', {
      react: {}, '../prefs/kv.ts': { kvGet: key => f.storage.getItemSync(key), kvSet: (key, value) => f.storage.setItemSync(key, value) },
      'expo-sqlite/kv-store': { default: f.storage },
    });
    reopened.renameBookmark('local', 'Edited after restart');
    assert.deepEqual(JSON.parse(f.values.get(f.B))[0].futureMetadata, local[0].futureMetadata, 'restart and a later edit retain unknown fields');
  }
  for (const [badKey, occurrence] of [['B', 1], ['D', 1], ['B', 2], ['D', 2], ['B', 3], ['D', 3]]) {
    const f = fixture();
    const before = [...f.values];
    f.fail(f[badKey], occurrence);
    const failed = await f.restoreCategory();
    assert(!failed.prefsApplied.includes(f.B) && !failed.prefsApplied.includes(f.D), `${badKey}: category failure must be reported`);
    assert.equal(f.writes(), 0, `${badKey}: category failure must not write either list`);
    assert.deepEqual([...f.values], before, `${badKey}: failure must preserve both lists`);
    const retried = await f.restoreCategory();
    assert(retried.prefsApplied.includes(f.B) && retried.prefsApplied.includes(f.D), `${badKey}: category retry succeeds`);
    assert.deepEqual(JSON.parse(f.values.get(f.B)).map((row) => row.id), ['local', 'incoming']);
    assert.deepEqual(JSON.parse(f.values.get(f.D)), ['Local folder', 'Incoming folder']);
  }
  for (const badKey of ['B', 'D']) {
    const f = fixture();
    const before = [...f.values];
    f.failWrite(f[badKey]);
    const failed = await f.restoreCategory();
    assert(!failed.prefsApplied.includes(f.B) && !failed.prefsApplied.includes(f.D), `${badKey}: transaction failure must be reported`);
    assert.equal(f.writes(), 0, `${badKey}: transaction failure rolls back both writes`);
    assert.deepEqual([...f.values], before);
    const retried = await f.restoreCategory();
    assert(retried.prefsApplied.includes(f.B) && retried.prefsApplied.includes(f.D));
    assert.deepEqual(JSON.parse(f.values.get(f.B)).map((row) => row.id), ['local', 'incoming']);
    assert.deepEqual(JSON.parse(f.values.get(f.D)), ['Local folder', 'Incoming folder']);
  }
  for (const badKey of ['B', 'D']) {
    const f = fixture();
    const original = f.values.get(f[badKey]);
    f.values.set(f[badKey], '{bad json');
    const failed = await f.restoreCategory();
    assert(!failed.prefsApplied.includes(f.B) && !failed.prefsApplied.includes(f.D));
    assert.equal(f.writes(), 0, `${badKey}: unreadable category must not write`);
    f.values.set(f[badKey], original);
    const retried = await f.restoreCategory();
    assert(retried.prefsApplied.includes(f.B) && retried.prefsApplied.includes(f.D));
    assert.deepEqual(JSON.parse(f.values.get(f.B)).map((row) => row.id), ['local', 'incoming']);
    assert.deepEqual(JSON.parse(f.values.get(f.D)), ['Local folder', 'Incoming folder']);
    const written = f.writes();
    const repeated = await f.restoreCategory();
    assert(repeated.prefsApplied.includes(f.B) && repeated.prefsApplied.includes(f.D));
    assert.equal(f.writes(), written, 'repeat restore of the same category is a no-op');
  }
  for (const [method, badKey] of [['bookmark', 'B'], ['bookmark', 'D'], ['folder', 'B'], ['folder', 'D'], ['watch', 'W']]) {
    const f = fixture();
    const key = method === 'bookmark' ? f.B : method === 'folder' ? f.D : f.W;
    const part = method === 'watch' ? 'feeds' : 'bookmarks';
    const before = new Map(f.values);
    f.fail(f[badKey]);
    const failed = await f.restore(part, key);
    assert(!failed.prefsApplied.includes(key), `${method}: read failure must be reported`);
    assert.equal(f.writes(), 0, `${method}: failure must not write`);
    assert.deepEqual([...f.values], [...before], `${method}: failure must leave durable data intact`);
    const retried = await f.restore(part, key);
    assert(retried.prefsApplied.includes(key), `${method}: retry should succeed`);
    const after = JSON.parse(f.values.get(key));
    if (method === 'folder') assert.deepEqual(after, ['Local folder', 'Incoming folder']);
    else assert.deepEqual(after.map((row) => row.id), ['local', 'incoming'], `${method}: retry preserves local entries`);
  }
  for (const [part, keyName] of [['bookmarks', 'B'], ['bookmarks', 'D'], ['feeds', 'W']]) {
    const f = fixture();
    const key = f[keyName];
    const before = f.values.get(key);
    f.failWrite(key);
    const failed = await f.restore(part, key);
    assert(!failed.prefsApplied.includes(key), `${keyName}: write failure must be reported`);
    assert.equal(f.values.get(key), before, `${keyName}: write failure keeps durable data`);
    const retried = await f.restore(part, key);
    assert(retried.prefsApplied.includes(key), `${keyName}: retry after a write error succeeds`);
    const after = JSON.parse(f.values.get(key));
    assert.equal(after.length, 2, `${keyName}: retry preserves the old entry`);
  }
  for (const [part, keyName] of [['bookmarks', 'B'], ['bookmarks', 'D'], ['feeds', 'W']]) {
    const f = fixture();
    const key = f[keyName];
    f.values.set(key, '{bad json');
    const failed = await f.restore(part, key);
    assert(!failed.prefsApplied.includes(key), `${keyName}: corrupt local data must be reported`);
    assert.equal(f.writes(), 0, `${keyName}: corrupt local data must not be replaced`);
    assert.equal(f.values.get(key), '{bad json');
  }
  for (const full of ['folders', 'pages']) {
    for (const bundled of [true, false]) {
      const f = fixture();
      const folders = Array.from({ length: f.bookmarks.FOLDER_CAP }, (_, i) => 'Folder ' + i);
      const pages = Array.from({ length: f.bookmarks.BOOKMARK_CAP }, (_, i) =>
        ({ id: 'old-' + i, url: 'https://local.invalid/' + i, title: 'Local', host: 'local.invalid', addedAt: 1 }));
      if (full === 'folders') f.values.set(f.D, JSON.stringify(folders));
      else f.values.set(f.B, JSON.stringify(pages));
      if (bundled) f.incoming[f.B][0].folder = f.incoming[f.D][0];
      const before = [...f.values];
      const restore = () => bundled ? f.restoreCategory() : f.restore('bookmarks', full === 'folders' ? f.D : f.B);
      const failed = await restore();
      assert.deepEqual(failed.prefsApplied, [], full + ' overflow must not be credited');
      assert.deepEqual([...f.values], before, 'neither list changes when one overflows');
      assert.equal(f.writes(), 0);
      if (full === 'folders') f.incoming[f.D][0] = 'folder 1';
      else f.incoming[f.B][0] = { ...pages[0], title: 'Do not replace' };
      if (bundled && full === 'folders') f.incoming[f.B][0].folder = 'FOLDER 1';
      const replay = await restore();
      assert.equal(replay.prefsApplied.length, bundled ? 2 : 1, 'a duplicate fits even at capacity');
      if (full === 'pages') assert.equal(JSON.parse(f.values.get(f.B))[0].title, 'Local');
      else if (bundled) assert.equal(f.bookmarks.folderOf(f.bookmarks.listBookmarks().at(-1), f.bookmarks.listFolders()), 'Folder 1');
    }
  }
  for (const over of [false, true]) {
    const f = fixture();
    const count = f.bookmarks.FOLDER_CAP - 1 + Number(over);
    f.incoming[f.D] = ['local FOLDER', ...Array.from({ length: count }, (_, i) => 'New ' + i)];
    f.incoming[f.B][0].folder = 'New ' + (count - 1);
    const result = await f.restoreCategory();
    assert.equal(result.prefsApplied.length, over ? 0 : 2, 'check every incoming folder before truncation');
    if (over) assert.equal(f.writes(), 0);
    else assert.equal(f.bookmarks.folderOf(f.bookmarks.listBookmarks().at(-1), f.bookmarks.listFolders()), 'New ' + (count - 1));
  }
  {
    const f = fixture();
    f.incoming[f.B][0].folder = 'Unlisted';
    assert.deepEqual((await f.restoreCategory()).prefsApplied, [], 'a missing folder must not move a new page to the top level');
    assert.equal(f.writes(), 0);
  }
  console.log('backup restore reads: all checks passed');
})().catch((error) => { console.error(error); process.exitCode = 1; });

const { test } = require('node:test');
test('R3.4 watch restore grants neither background search nor mobile access', async () => {
  const f = fixture();
  f.values.set(f.W, '[]');
  f.incoming[f.W][0].mobileData = true;
  f.incoming[f.W][0].paused = false;
  const jobs = [];
  f.watches.onWatchesChanged(list => jobs.push(logic.hasActive(list)));
  assert.deepEqual((await f.restore('feeds',f.W)).prefsApplied,[f.W]);
  const [watch] = JSON.parse(f.values.get(f.W));
  assert.equal(watch.paused,true);
  assert.equal(watch.mobileData,false);
  assert.deepEqual(jobs,[false]);
  const requests = [];
  await require('../utils/watch/cycle.ts').runWatchCycle({
    now: Date.now, list:()=>[watch], save() {}, notify:async()=>false,
    network:async()=>({connected:true,unmetered:true,globalWifiOnly:false}),
    search:async q=>{requests.push(q);return []},
  });
  assert.deepEqual(requests,[]);
});
test('R3.8 a background update between read and commit wins', async () => {
  const f = fixture();
  const write=f.storage.setItemSync.bind(f.storage);
  const changed=[{id:'local',query:'Local title',seen:['new'],lastCheckedAt:123}];
  let hook=true;
  f.storage.setItemSync=(k,v)=>{
    if (hook && k===f.W) { hook=false; write(k,JSON.stringify(changed)); }
    write(k,v);
  };
  assert.deepEqual((await f.restore('feeds',f.W)).prefsApplied,[]);
  assert.deepEqual(JSON.parse(f.values.get(f.W)),changed);
  assert.deepEqual((await f.restore('feeds',f.W)).prefsApplied,[f.W]);
  const after = JSON.parse(f.values.get(f.W));
  assert.deepEqual(after[0],changed[0]);
  assert.equal(after[1].id,'incoming');
});
for (const mode of ['full','identity','malformed','overlong']) {
  test('R3.9 no false watch credit: '+mode, async () => {
    const f=fixture();
    const rows=Array.from({length:logic.MAX_WATCHES},(_,i)=>({id:String(i),query:'local '+i}));
    if (mode==='full') f.values.set(f.W,JSON.stringify(rows));
    if (mode==='identity') f.incoming[f.W][0].id='local';
    if (mode==='malformed') f.incoming[f.W].push({});
    if (mode==='overlong') f.incoming[f.W].push(...rows);
    const before=f.values.get(f.W);
    assert.deepEqual((await f.restore('feeds',f.W)).prefsApplied,[]);
    assert.equal(f.values.get(f.W),before);
    assert.equal(f.writes(),0);
  });
}
test('R3.9 distinct Unicode titles survive and replay without rewriting local watches', async () => {
  const f=fixture();
  f.values.set(f.W,JSON.stringify([{id:'one',query:'桜'}]));
  f.incoming[f.W]=[{id:'two',query:'海'}];
  for(let i=0;i<2;i++) assert.deepEqual((await f.restore('feeds',f.W)).prefsApplied,[f.W]);
  assert.deepEqual(JSON.parse(f.values.get(f.W)).map(w=>w.query),['桜','海']);
  assert.equal(f.writes(),1);
});
test('R3.8 a late background save cannot remove a newly restored watch', async () => {
  const f=fixture(), worker=core.createWatchStore(f.storage);
  const previous=worker.list();
  const restored=await f.restore('feeds',f.W);
  assert.deepEqual(restored.prefsApplied,[f.W]);
  worker.save(previous.map(w=>({...w,lastCheckedAt:345,seen:['result']})));
  const next=JSON.parse(f.values.get(f.W));
  assert.deepEqual(next.map(w=>w.id),['local','incoming']);
  assert.deepEqual(next[0].seen,['result']);
  assert.equal(next[1].paused,true);
});
