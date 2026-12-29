import { isEngineStopped, START_ENGINE_LABEL } from './addErrorNotice.ts';
import type { DownloadConflict } from 'maglev-engine';
import { addCopy } from '../constants/addCopy.ts';

export type DuplicateChoice = 'transfer' | 'open' | 'keep' | 'replace' | 'update' | 'cancel';

/** Only an engine-verified owner can offer a destructive or progress-preserving decision. */
export function choices(hit: DownloadConflict): DuplicateChoice[] {
  if (hit.state === 'finished' || hit.state === 'file') return ['open', 'keep', 'cancel'];
  if (hit.state === 'staging') return ['keep', 'cancel'];
  const actions: DuplicateChoice[] = [];
  if (hit.resumable) actions.push('update');
  actions.push('transfer', 'keep');
  if (hit.replaceable) actions.push('replace');
  actions.push('cancel');
  return actions;
}

/** The last row holds Cancel and the main choice. The others sit above it, in the same order. */
export function choiceRows(hit: DownloadConflict): { above: DuplicateChoice[]; main: DuplicateChoice } {
  const [main, ...rest] = choices(hit);
  return { above: rest.filter((c) => c !== 'cancel'), main };
}

/** Disk-only matches have no transfer that can be waiting for Undo. */
export function pendingConflict(hit: DownloadConflict | null | undefined, removing: readonly string[]): boolean {
  return !!hit?.id && removing.includes(hit.id);
}

/** Only the explicit restart button can start the engine. A fresh poll never submits an add. */
export function lookupRecovery(error: unknown, restart: () => Promise<boolean>, recheck: () => void) {
  if (!isEngineStopped(error)) return { stopped: false as const, label: addCopy.checkTransfersAgain, onPress: recheck };
  let pending = false;
  return {
    stopped: true as const,
    label: START_ENGINE_LABEL,
    onPress: async () => {
      if (pending) return;
      pending = true;
      try {
        if (!await restart()) return false;
        recheck();
        return true;
      } catch {
        return false;
      } finally {
        pending = false;
      }
    },
  };
}
