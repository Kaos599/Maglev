import { notices } from '../constants/copy.ts';
import { engineActionMessages } from '../constants/coreMessagesCopy.ts';

export type TransferKind = 'torrent' | 'download';
export interface RemovalTarget {
  kind: TransferKind;
  id: string;
  name: string;
  transferInstance?: string;
}
export type RemovalOutcome = 'removed' | 'partial' | 'unconfirmed' | 'failed';

/** Copy the identity from the displayed row before offering a destructive action. */
export function removalTarget(kind: TransferKind, row: Omit<RemovalTarget, 'kind'>): RemovalTarget {
  const { id, name, transferInstance } = row;
  return { kind, id, name, transferInstance };
}

export function removalKey(row: RemovalTarget): string | null {
  return row.transferInstance ? JSON.stringify([row.kind, row.id, row.transferInstance]) : null;
}

export function visibleTransfers<T extends Omit<RemovalTarget, 'kind'>>(kind: TransferKind, rows: T[], hidden: ReadonlySet<string>): T[] {
  if (!hidden.size) return rows;
  const visible = rows.filter((row) => {
    const key = removalKey(removalTarget(kind, row));
    return key === null || !hidden.has(key);
  });
  return visible.length === rows.length ? rows : visible;
}

export function removalOutcome(result: { ok: boolean; code?: string; details?: { rowRemoved?: boolean } }): RemovalOutcome {
  if (result.ok) return 'removed';
  if (result.details?.rowRemoved) return 'partial';
  // The file can be gone even if saving the shortened list failed.
  return result.code === 'TIMEOUT' || result.code === 'STORAGE_UNAVAILABLE' ? 'unconfirmed' : 'failed';
}

export function removalSummary(results: readonly RemovalOutcome[]): string | null {
  const failed = results.filter((result) => result === 'failed').length;
  const partial = results.filter((result) => result === 'partial').length;
  const unconfirmed = results.filter((result) => result === 'unconfirmed').length;
  const retired = results.length - failed - unconfirmed;
  const copy = engineActionMessages.bulk.remove;
  const outcome = failed
    ? retired ? copy.partial({ done: retired, failed }) : copy.none({ failed })
    : partial || (retired && unconfirmed) ? notices.bulk.removed(retired) : null;
  return [
    outcome,
    partial ? notices.bulk.unconfirmedFiles(partial) : null,
    unconfirmed ? notices.bulk.unconfirmedRemoval(unconfirmed) : null,
  ].filter(Boolean).join(' ') || null;
}
