import type { SourceList } from '../../utils/search/sourceLists';

type Listener = (previous: string, next: SourceList | null) => void;
const listeners = new Set<Listener>();

/** The mounted Search tab keeps its own selection while the editor is open in Settings. */
export function subscribeListEdits(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Publish only durable replacements and deletions. New lists never change an existing search. */
export function notifyListEdit(previous: string, next: SourceList | null): void {
  for (const listener of listeners) listener(previous, next);
}

interface SearchInput {
  text: string;
  authorized: string;
  fromWatch: boolean;
}

/** Editing the active list revokes the old query. Deleting it also clears the text before returning to All. */
export function afterListEdit(active: SourceList | null, previous: string, next: SourceList | null, input: SearchInput) {
  if (previous !== active?.name) return null;
  return { list: next, input: { ...input, authorized: '', text: next ? input.text : '' } };
}
