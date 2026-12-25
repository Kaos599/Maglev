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
/** Written again after this many files. One added since the last write is found in the engine's list by its mark. */
const EVERY = 10;

/** What the engine keeps with a file of a batch and gives back as `origin`, so the file is known again after a restart. */
export const batchMark = (mark: string, item: Pick<FoundItem, 'id'>): string => `${mark}:${item.id}`;

/**
 * The notes without the files the engine has. `marks` are the `origin`s of its downloads. The engine itself refuses a
 * second copy of a link only until the first one is finished, so a finished file would come in again.
 */
export function notInEngine(batches: readonly SavedBatch[], marks: ReadonlySet<string>): SavedBatch[] {
  return batches.flatMap((b) => {
    const mark = b.plan?.mark;
    if (!mark || !b.items) return [b];
    const items = b.items.filter((i) => !marks.has(batchMark(mark, i)));
    return items.length ? [{ ...b, left: items.length, items }] : [];
  });
}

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
  // Files a private tab started. A Retry of them stays private, also once private browsing was turned off.
  const secret = new WeakSet<FoundItem>();
  const wasPrivate = (items: readonly FoundItem[]): boolean => items.some((i) => i.private === true || secret.has(i));
  return {
    /** Whether a private tab started any of these, so a Retry is started the same way. */
    wasPrivate,
    /**
     * Before the first file of a batch is added. `added`: this one is in the engine, `already` when it was there before,
     * so its mark is not the one of this batch and only the note can tell. `end`: the person was told the result.
     * `plan` gets the mark its files carry in the engine. `resumes` is the id of the earlier batch these files are left
     * from: the new note takes the place of the old one in one write, so no file is ever written down twice.
     */
    begin(items: readonly FoundItem[], plan: BatchPlan, isPrivate: boolean, resumes?: string): { added: (item: FoundItem, already?: boolean) => void; end: () => void } {
      const rest = earlier().filter((b) => b.id !== resumes);
      const id = `${Date.now()}-${next++}`;
      const hidden = isPrivate || wasPrivate(items);
      if (hidden) items.forEach((i) => secret.add(i));
      else plan.mark ??= `files:${id}`;
      const left = new Map(items.map((i) => [i.id, i]));
      const note = () => {
        open.set(id, { id, left: left.size, ...(hidden ? {} : { plan, items: [...left.values()] }) });
        write();
      };
      before = rest;
      note();
      let since = 0;
      return {
        added(item, already = false) {
          // A private tab's number can't be checked against the engine later, so it is always right.
          if (left.delete(item.id) && ++since >= (hidden || already ? 1 : EVERY) && open.has(id)) {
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
    /** The person was told about them, or the engine has them: only `but` is still to be settled. */
    forgetEarlier(but: readonly SavedBatch[] = []) {
      earlier();
      before = [...but];
      write();
    },
  };
}
