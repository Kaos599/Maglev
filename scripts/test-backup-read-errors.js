#!/usr/bin/env node
// Exercises the real export path with synthetic engine, storage, stats and folder adapters.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const ts = require('typescript');
const format = require('../utils/backup/format.ts');
const exporter = require('../utils/backup/export.ts');
const { DEFAULT_SETTINGS } = require('../modules/maglev-engine/src/MaglevSettings.types.ts');

const source = ts.transpileModule(fs.readFileSync('utils/backup/io.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture() {
  const marker = 'maglev.backup.lastAt.v1';
  const prefs = new Map([[marker, '123'], [format.PREF_KEYS.browser, JSON.stringify({ desktopMode: true })]]);
  const calls = { files: [], reads: [], lists: 0, details: 0, stats: 0, history: 0, settings: 0 };
  const transfer = { id: 'a'.repeat(40), name: 'Synthetic', metadataKnown: true, privateDiscovery: false, addedAt: 1, backupInstanceId: 'e'.repeat(32) };
  const state = { list: 'ok', detail: 'ok', stats: 'ok', failedPref: null };
  const storage = {
    getItemSync(key) {
      calls.reads.push(key);
      if (key === state.failedPref) throw Error('synthetic read failure');
      return prefs.get(key) ?? null;
    },
    setItemSync(key, value) { prefs.set(key, value); },
  };
  const engine = {
    async listTorrents() {
      calls.lists++;
      if (state.list === 'throw') throw Error('synthetic list failure');
      if (state.list === 'failed') return { ok: false, code: 'ENGINE_UNAVAILABLE' };
      return { ok: true, torrents: [transfer], downloads: [] };
    },
    async getDetail() {
      calls.details++;
      if (state.detail === 'throw') throw Error('synthetic detail failure');
      if (state.detail === 'failed') return { ok: false, code: 'ENGINE_UNAVAILABLE' };
      return { ok: true, snapshot: transfer, files: [], trackers: [] };
    },
  };
  const directory = {
    uri: 'content://synthetic', list: () => [],
    createFile(name) {
      const file = { name, size: 0, uri: 'content://synthetic/backup', async write(text) { this.written = text; }, text() { return this.written; } };
      calls.files.push(file);
      return file;
    },
  };
  const mocks = {
    'expo-constants': { default: { expoConfig: { version: 'test' } } },
    'expo-file-system': {
      Directory: { pickDirectoryAsync: async () => directory },
      File: class { constructor(dir, name) { return dir.localFile(name); } },
    },
    'expo-sqlite/kv-store': { default: storage },
    'maglev-engine': { maglevEngine: engine, settingsStore: { getSettings() { calls.settings++; return DEFAULT_SETTINGS; } } },
    '../prefs/kv': { kvGet: key => prefs.get(key) ?? null, kvSet: (key, value) => prefs.set(key, value) },
    '../stats': { getStatsStore: async () => {
      calls.stats++;
      if (state.stats === 'open') throw Error('synthetic stats open failure');
      return { exportSection: async () => {
        if (state.stats === 'read') throw Error('synthetic stats read failure');
        return { v: 2, records: [], daily: [], monthly: [], parts: [], best: [], milestones: [], meta: {} };
      } };
    } },
    '../stats/backup': require('../utils/stats/backup.ts'),
    '../history/db': { openHistoryDb: async () => { calls.history++; throw Error('excluded history'); } },
    './format': format, './export': exporter,
  };
  const io = {};
  new Function('require', 'exports', source)(id => mocks[id] ?? {}, io);
  return { io, state, calls, prefs, marker, directory };
}

for (const mode of ['failed', 'throw']) {
  test(`selected transfer list ${mode} cannot produce a successful or partial backup`, async () => {
    const f = fixture(); f.state.list = mode;
    const result = await f.io.exportBackup({ parts: ['browser', 'torrents', 'downloads'] });
    assert.deepEqual(result, { ok: false, folder: false, reason: 'transfers' });
    assert.equal(f.calls.lists, 1);
    assert.equal(f.calls.files.length, 0);
    assert.equal(f.prefs.get(f.marker), '123');
  });
  test(`selected transfer detail ${mode} cannot produce a successful or partial backup`, async () => {
    const f = fixture(); f.state.detail = mode;
    const result = await f.io.exportBackup({ parts: ['browser', 'torrents'] });
    assert.deepEqual(result, { ok: false, folder: false, reason: 'transfers' });
    assert.equal(f.calls.details, 1);
    assert.equal(f.calls.files.length, 0);
    assert.equal(f.prefs.get(f.marker), '123');
  });
}

for (const mode of ['open', 'read']) {
  test(`requested stats ${mode} failure does not save or advance Last backup`, async () => {
    const f = fixture(); f.state.stats = mode;
    const result = await f.io.exportBackup({ parts: ['browser'], includeStats: true });
    assert.deepEqual(result, { ok: false, folder: false });
    assert.equal(f.calls.stats, 1);
    assert.equal(f.calls.files.length, 0);
    assert.equal(f.prefs.get(f.marker), '123');
  });
}

test('a selected preference read error fails rather than saving an incomplete backup', async () => {
  const f = fixture(); f.state.failedPref = format.PREF_KEYS.browser;
  assert.deepEqual(await f.io.exportBackup({ parts: ['browser'] }), { ok: false, folder: false });
  assert.equal(f.calls.files.length, 0);
  assert.equal(f.prefs.get(f.marker), '123');
});

test('deliberately excluded transfer, stats, history and settings reads do not prevent an export', async () => {
  const f = fixture(); f.state.list = 'throw'; f.state.stats = 'open';
  const result = await f.io.exportBackup({ parts: ['browser'], includeStats: false });
  assert.equal(result.ok, true);
  assert.deepEqual([f.calls.lists, f.calls.details, f.calls.stats, f.calls.history, f.calls.settings], [0, 0, 0, 0, 0]);
  assert.deepEqual(f.calls.reads, [format.PREF_KEYS.browser]);
  assert.equal(f.calls.files.length, 1);
  const saved = JSON.parse(f.calls.files[0].written);
  assert.deepEqual(saved.parts, ['browser']);
  assert.equal(saved.prefs[format.PREF_KEYS.browser].desktopMode, true);
  assert.ok(Number(f.prefs.get(f.marker)) > 123);
});

test('R3.10 remove only a newly created partial document after a write fails', async () => {
  const f = fixture();
  const files = new Map([['content://synthetic/old','original']]);
  f.directory.list = () => [...files.keys()].map(uri=>({uri}));
  f.directory.createFile = name => {
    const uri = 'content://synthetic/' + name;
    files.set(uri,'');
    return {uri, name, size:0, write(text) { files.set(uri,text.slice(0,-14)); throw Error('full'); },
      delete() { files.delete(uri); }};
  };
  assert.deepEqual(await f.io.exportBackup({parts:['browser']}),{ok:false,folder:true});
  assert.deepEqual([...files],[['content://synthetic/old','original']]);
  assert.equal(f.prefs.get(f.marker),'123');
});
for (const mode of ['existing','sameName','nonempty','createThrows']) {
  test('R3.10 no write or delete when destination ownership is uncertain: '+mode, async () => {
    const f=fixture();
    let writes=0, deletes=0;
    const old={uri:'content://synthetic/old',name:'old',size:0,write(){writes++},delete(){deletes++}};
    f.directory.list=()=>[old];
    f.directory.createFile=name=>{
      if(mode==='createThrows') throw Error('exists');
      if(mode==='existing') return old;
      return {...old,uri:'content://synthetic/other',name:mode==='sameName'?'old':name,size:mode==='nonempty'?20:0};
    };
    assert.deepEqual(await f.io.exportBackup({parts:['browser']}),{ok:false,folder:true});
    assert.deepEqual([writes,deletes],[0,0]);
    assert.equal(f.prefs.get(f.marker),'123');
  });
}

test('R3.10 a tree alias of a pre-existing document cannot be overwritten or deleted', async () => {
  const f=fixture();
  let writes=0, deletes=0;
  f.directory.list=()=>[{uri:'content://synthetic/document/a%3Ab',name:'before'}];
  f.directory.createFile=name=>({uri:'content://synthetic/tree/a/document/a%3Ab',name,size:0,
    write(){writes++},delete(){deletes++}});
  assert.deepEqual(await f.io.exportBackup({parts:['browser']}),{ok:false,folder:true});
  assert.deepEqual([writes,deletes],[0,0]);
});

test('R3.10 report a partial file if the provider cannot remove it', async ()=>{
  const f=fixture();
  let deletes=0;
  f.directory.createFile=name=>({name,uri:'content://synthetic/new',size:0,
    write(){throw Error('full')},delete(){deletes++;throw Error('gone')}});
  const result = await f.io.exportBackup({parts:['browser']});
  assert.equal(result.ok, false);
  assert.equal(result.folder, true);
  assert.equal(result.partialFile, true);
  assert.match(result.partialFileName, /^maglev-.*\.maglev-backup\.json$/);
  assert.equal(deletes,1);
  assert.equal(f.prefs.get(f.marker),'123');
});

test('R3.10 local file cleanup begins only after exclusive creation succeeds', async () => {
  for (const collision of [true, false]) {
    const f=fixture();
    f.directory.uri='file:///synthetic';
    const calls=[];
    f.directory.localFile=name=>({
      uri:f.directory.uri+'/'+name,
      create(options){ calls.push(['create',options]); if (collision) throw Error('already exists'); },
      write(){ calls.push('write'); throw Error('full'); },
      delete(){ calls.push('delete'); },
    });
    assert.deepEqual(await f.io.exportBackup({parts:['browser']}),{ok:false,folder:true});
    assert.deepEqual(calls,[['create',{overwrite:false}],...(collision?[]:['write','delete'])]);
    assert.equal(f.prefs.get(f.marker),'123');
  }
});

test('resolved short writes must not update Last backup', async () => {
  const f = fixture();
  let saved = '', deleted = false;
  f.directory.createFile = name => ({
    name, uri: 'content://synthetic/new', size: 0,
    write(text) { saved = text.slice(0, 20); },
    text() { return saved; },
    delete() { deleted = true; },
  });
  assert.deepEqual(await f.io.exportBackup({parts: ['browser']}), {ok: false, folder: true});
  assert.equal(f.prefs.get(f.marker), '123');
  assert.equal(deleted, true);
});

test('unreadable watch rows cannot silently disappear from a selected export', async () => {
  for (const value of [[null], [{id: 'valid', query: 'A show'}, null]]) {
    const f = fixture();
    f.prefs.set(format.PREF_KEYS.watch, JSON.stringify(value));
    assert.equal((await f.io.exportBackup({parts: ['browser', 'feeds']})).ok, false);
    assert.equal(f.calls.files.length, 0);
    assert.equal(f.prefs.get(f.marker), '123');
  }
});

test('verified readback reports the provider-created name', async () => {
  const f = fixture();
  let written;
  f.directory.createFile = () => ({
    name: 'Provider renamed file.json', uri: 'content://synthetic/new', size: 0,
    write(text) { written = text; },
    text() { return written; },
  });
  const result = await f.io.exportBackup({parts: ['browser']});
  assert.equal(result.ok, true);
  assert.equal(result.fileName, 'Provider renamed file.json');
  assert.ok(Number(f.prefs.get(f.marker)) > 123);
});

test('failed file verification warns if the owned partial document cannot be cleaned up', async () => {
  const f = fixture();
  f.directory.createFile = () => ({
    name: 'Unreadable file.json', uri: 'content://synthetic/new', size: 0,
    write() {},
    text() { throw new Error('provider could not read back'); },
    delete() { throw new Error('provider could not remove'); },
  });
  assert.deepEqual(await f.io.exportBackup({parts: ['browser']}), {
    ok: false, folder: true, partialFile: true, partialFileName: 'Unreadable file.json',
  });
  assert.equal(f.prefs.get(f.marker), '123');
});
