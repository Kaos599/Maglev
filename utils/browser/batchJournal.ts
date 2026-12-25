/**
 * Files of a batch that are not in the engine yet. Adding hundreds of files takes a while, and Android can close the
 * app meanwhile, so what is left is written down first and read at the next start. The engine keeps what it has.
 * The store is passed in, so this runs without native modules.
 */
import type { FoundItem } from '../../modules/maglev-engine/src/MaglevBrowser';
import type { BatchPlan } from '../../components/browser/startBatch';

export interface JournalStore {
  getItemSync(key: string): string | null;
  setItemSync(key: string, value: string): void;
  removeItemSync(key: string): void;
}

/** `plan` and `items` are missing for a private tab: no address of it is ever written down, only how many there were. */
export interface SavedBatch {
  id: string;
  left: number;
  plan?: BatchPlan;
  items?: FoundItem[];
}

const KEY = 'browser.batch.v1';
/** Written again after this many files. A file added since the last write is offered twice at worst, and the engine says it has it. */
const EVERY = 10;

export function createBatchJournal(store: JournalStore) {
  const open = new Map<string, SavedBatch>();
  // Batches of an earlier run of the app. Read once: a batch of this run is not unfinished, it is running.
  let before: SavedBatch[] | null = null;
  const write = () => {
    try {
      const all = [...(before ?? []), ...open.values()];
      if (all.length) store.setItemSync(KEY, JSON.stringify(all));
      else store.removeItemSync(KEY);
    } catch {
      // The batch goes on. Only a restart in the middle of it could not say what is missing.
    }
  };
  const earlier = (): SavedBatch[] => {
    if (before) return before;
    try {
      const read: unknown = JSON.parse(store.getItemSync(KEY) ?? '[]');
      before = Array.isArray(read) ? read.filter((b): b is SavedBatch => typeof b?.left === 'number' && b.left > 0) : [];
    } catch {
      before = [];
    }
    return before;
  };
  let next = 0;
  return {
    /** Before the first file of a batch is added. `added`: this one is in the engine. `end`: the person was told the result. */
    begin(items: readonly FoundItem[], plan: BatchPlan, isPrivate: boolean): { added: (item: FoundItem) => void; end: () => void } {
      earlier();
      const id = `${Date.now()}-${next++}`;
      const left = new Map(items.map((i) => [i.id, i]));
      const note = () => {
        open.set(id, { id, left: left.size, ...(isPrivate ? {} : { plan, items: [...left.values()] }) });
        write();
      };
      note();
      let since = 0;
      return {
        added(item) {
          if (left.delete(item.id) && ++since >= EVERY && open.has(id)) {
            since = 0;
            note();
          }
        },
        end() {
          open.delete(id);
          write();
        },
      };
    },
    earlier,
    /** The person was told about them. */
    forgetEarlier() {
      earlier();
      before = [];
      write();
    },
  };
}
