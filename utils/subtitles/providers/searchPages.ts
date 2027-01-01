import { ProviderError } from '../../search/http.ts';
import { resultsCopy } from '../../../constants/resultsCopy.ts';

/** Fetch independent pages in pairs. Results keep the input order and a hard error stops any later pair. */
export async function searchPages<T, R>(items: readonly T[], signal: AbortSignal, search: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += 2) {
    const results = await Promise.allSettled(items.slice(i, i + 2).map(async (item) => {
      if (signal.aborted) throw new ProviderError('cancelled', resultsCopy.providers.canceled);
      return search(item);
    }));
    for (const result of results) {
      if (result.status === 'rejected') throw result.reason;
      out.push(result.value);
    }
  }
  return out;
}
