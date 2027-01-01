import { useSyncExternalStore } from 'react';
import { readsWebFiles, validWebAddress, type WebSource } from '../search/web.ts';
import { kvGetDurable, kvSetDurable } from './kv.ts';

const KEY = 'maglev.search.web.v1';
const MAX_SOURCES = 12;
const listeners = new Set<() => void>();
let snapshot: WebSource[] | undefined;
let unavailable = false;

function validSource(row: WebSource): boolean {
  return !!row && (row.kind === 'directory' || row.kind === 'search' || row.kind === 'website') &&
    typeof row.id === 'string' && /^web:[a-z0-9-]{1,64}$/.test(row.id) && typeof row.enabled === 'boolean' &&
    typeof row.name === 'string' && row.name.trim().length > 0 && row.name.length <= 60 &&
    !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(row.name) &&
    typeof row.url === 'string' && !/[\u200b-\u200f\u2028\u2029\ufffd]/.test(row.name + row.url) &&
    validWebAddress(row.kind, row.url) && validHost(new URL(row.url).hostname);
}

function validHost(hostname: string): boolean {
  return hostname.length <= 253 && hostname.split('.').every(label =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

/** Keep consent local to this installation. Neither backups nor source lists can enable a site. */
export function getWebSources(): WebSource[] {
  if (snapshot) return snapshot;
  try {
    const rows = JSON.parse(kvGetDurable(KEY) ?? '[]');
    if (!Array.isArray(rows)) throw new Error();
    const unique: WebSource[] = [];
    const addresses = new Set<string>();
    for (const row of rows) {
      if (!validSource(row) || unique.some(s => s.id === row.id)) continue;
      const address = new URL(row.url).href;
      if (addresses.has(address)) continue;
      addresses.add(address);
      unique.push(row);
      if (unique.length === MAX_SOURCES) break;
    }
    unavailable = false;
    snapshot = unique;
  } catch {
    unavailable = true;
    snapshot = [];
  }
  return snapshot;
}

/** Distinguish a failed read from an empty, writable list. */
export function webSourcesUnavailable(): boolean {
  return unavailable;
}

/** Retry a failed read without overwriting previously saved consent. */
export function retryWebSources(): void {
  if (!unavailable) return;
  snapshot = undefined;
  getWebSources();
  listeners.forEach(listener => listener());
}

function save(rows: WebSource[]): void {
  try {
    if (unavailable) throw new Error();
    kvSetDurable(KEY, JSON.stringify(rows));
  } catch {
    throw new Error('Could not save web sources. Reopen Maglev and try again.');
  }
  snapshot = rows;
  listeners.forEach(listener => listener());
}

/** Adding a site and allowing queries are separate decisions. */
export function addWebSource({ kind, name, url }: Pick<WebSource, 'kind' | 'name' | 'url'>): void {
  const rows = getWebSources();
  if (rows.length >= MAX_SOURCES) throw new Error('Remove a web source before adding another.');
  const next = { kind, name: name.trim(), url: url.trim(), id: 'web:' + Date.now().toString(36), enabled: false };
  if (!validSource(next)) throw new Error('Check the name and web address.');
  const address = new URL(next.url).href;
  if (rows.some(s => new URL(s.url).href === address || s.id === next.id)) throw new Error('This web source is already saved.');
  save([next, ...rows]);
}

export type WebDefinition = Pick<WebSource, 'kind' | 'name' | 'url'>;

function checkedDefinitions(input: unknown): WebDefinition[] {
  const existing = getWebSources();
  if (unavailable) throw new Error('Reopen Web sources and try again.');
  if (!Array.isArray(input) || !input.length || input.length > MAX_SOURCES) {
    throw new Error('Choose a file with 1 to 12 web sources.');
  }
  if (input.length + existing.length > MAX_SOURCES) {
    throw new Error('You can save up to 12 web sources. Remove a source or choose a smaller list.');
  }
  const addresses = new Set(existing.map(row => new URL(row.url).href));
  return input.map((row, i) => {
    const { name, url, kind } = row ?? {};
    if (!row || Object.keys(row).length !== 3 ||
        !validSource({ name, url, kind, id: 'web:preview', enabled: false })) {
      throw new Error(`Check source ${i + 1}. Use only a name, a kind and a public HTTPS address.`);
    }
    const address = new URL(url).href;
    if (addresses.has(address)) throw new Error(`Source ${i + 1} is already in the list or saved.`);
    addresses.add(address);
    return { kind, name: name.trim(), url };
  });
}

/** Decode a local list without saving anything or contacting any listed site. */
export function previewWebSources(text: string): WebDefinition[] {
  let list;
  try {
    list = JSON.parse(text);
  } catch {
    throw new Error('Choose a Maglev web sources JSON file.');
  }
  if (list?.version !== 1 || Object.keys(list).length !== 2) {
    throw new Error('Choose a version 1 Maglev web sources file.');
  }
  return checkedDefinitions(list.sources);
}

/** Recheck capacity and duplicates against current storage at confirmation. */
export function importWebSources(definitions: WebDefinition[]): void {
  const rows = checkedDefinitions(definitions);
  const existing = getWebSources();
  const prefix = 'web:' + Date.now().toString(36) + '-';
  const added = rows.map((row, i) => ({ ...row, id: prefix + i, enabled: false }));
  if (added.some(row => existing.some(source => source.id === row.id))) {
    throw new Error('Could not add these sources. Try again.');
  }
  save([...added, ...existing]);
}

/** Change consent for this address only. */
export function toggleWebSource(id: string, enabled: boolean): void {
  save(getWebSources().map(s => s.id === id ? { ...s, enabled } : s));
}

/** Forget the address and its consent together. */
export function removeWebSource(id: string): void {
  save(getWebSources().filter(s => s.id !== id));
}

/** Only the interactive Search screen includes these IDs in its provider selection. */
export function enabledWebIds(rows: readonly WebSource[]): string[] {
  return rows.filter(s => s.enabled && readsWebFiles(s)).map(s => s.id);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Stable until a durable write succeeds. */
export function useWebSources(): WebSource[] {
  return useSyncExternalStore(subscribe, getWebSources, getWebSources);
}
