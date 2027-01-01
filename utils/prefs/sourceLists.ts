import { kvGetDurable, kvSetDurable } from './kv.ts';
import { normalizeLists, type SourceList } from '../search/sourceLists.ts';

const KEY = 'maglev.search.sourceLists.v1';

/** List names stay on this device, separate from portable search preferences. */
export function readLists(): SourceList[] | null {
  try {
    const raw = JSON.parse(kvGetDurable(KEY) ?? '[]');
    const lists = normalizeLists(raw);
    return Array.isArray(raw) && lists.length === raw.length ? lists : null;
  } catch {
    return null;
  }
}

/** Store only the committed names and memberships. */
export function writeLists(lists: SourceList[]): void {
  kvSetDurable(KEY, JSON.stringify(lists));
}
