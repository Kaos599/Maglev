// Remove files. Pure: no React, no IO. The component runs the effects.
// Anything not in the transition table is a no-op.
import { formatBytes } from '../../constants/format.ts';
import { transfersCopy } from '../../constants/transfersCopy.ts';
import type { FileRemovalEntry, FileRemovalSelection } from '../../modules/maglev-engine/src/MaglevEngine.types.ts';

interface FileSelectionSource {
  id: string;
  transferInstance?: string;
}

export interface FileRemovalTarget extends FileRemovalSelection {
  id: string;
}

export type RemoveFilesKind = 'idle' | 'confirming' | 'removing' | 'done' | 'failed';

export interface RemoveFilesState {
  kind: RemoveFilesKind;
  target: FileRemovalTarget | null;
  bytes: number;
  error?: string;
  freed?: number;
}

export type RemoveFilesEvent =
  | {
      type: 'REQUEST';
      /** Exact row and files shown in this confirmation. */
      target: FileRemovalTarget | null;
      bytes: number;
      /** How many files the user picked, before the empty skipped ones were dropped. */
      requested?: number;
    }
  | { type: 'CONFIRM'; target: FileRemovalTarget | null }
  | { type: 'CANCEL' }
  | { type: 'RESULT_OK'; freedBytes: number }
  | { type: 'RESULT_ERR'; code: string; message: string }
  | { type: 'NOTICE_SHOWN' };

export type RemoveFilesEffect =
  | { type: 'openSheet' }
  | { type: 'closeSheet' }
  | { type: 'clearSelection' }
  | { type: 'notice'; text: string; tone: 'info' | 'danger' }
  | { type: 'haptic'; style: 'success' | 'warning' | 'warn' }
  | { type: 'call'; fn: 'removeFiles'; target: FileRemovalTarget };

export interface RemoveFilesStep {
  state: RemoveFilesState;
  effects: RemoveFilesEffect[];
}

export const REMOVE_FILES_INITIAL: RemoveFilesState = { kind: 'idle', target: null, bytes: 0 };

const IDLE: RemoveFilesState = REMOVE_FILES_INITIAL;

export const NOTHING_TO_REMOVE = transfersCopy.fileErrors.notOnPhone;

export const STALE_FILE_SELECTION = transfersCopy.fileErrors.selectionChanged;

export interface RemovableFile extends FileRemovalEntry {
  progressBytes: number;
  /** Size on disk of a skipped file (preallocated or partial data). */
  onDiskBytes?: number;
  priority: 'first' | 'normal' | 'skip';
}

/**
 * Builds the REQUEST for the files the user picked. A skipped file is removable when it still holds bytes
 * on disk (preallocated or partial); a skipped file with nothing on disk is dropped, and when that leaves
 * nothing the machine shows a short notice.
 */
export function buildRemoveRequest(
  source: FileSelectionSource | null,
  files: readonly RemovableFile[],
  picked: number[],
): Extract<RemoveFilesEvent, { type: 'REQUEST' }> {
  const target = captureFileSelection(source, files, picked);
  if (!target) return { type: 'REQUEST', target: null, bytes: 0, requested: picked.length };
  const byIndex = new Map(files.map((file) => [file.index, file]));
  let bytes = 0;
  const selected = target.files.filter(({ index }) => {
    const file = byIndex.get(index)!;
    const held = Math.max(file.progressBytes, file.onDiskBytes ?? 0);
    if (file.priority === 'skip' && held <= 0) return false;
    bytes += held;
    return true;
  });
  return { type: 'REQUEST', target: { ...target, files: selected }, bytes, requested: picked.length };
}

/** Read the exact file paths from the displayed row and refuse incomplete selections. */
export function captureFileSelection(
  source: FileSelectionSource | null,
  files: readonly FileRemovalEntry[],
  indices: readonly number[],
): FileRemovalTarget | null {
  if (!source?.id || !source.transferInstance) return null;
  const byIndex = new Map(files.map(({ index, path }) => [index, path]));
  const selected = [];
  for (const index of indices) {
    const path = byIndex.get(index);
    if (!path) return null;
    selected.push({ index, path });
  }
  return { id: source.id, transferInstance: source.transferInstance, files: selected };
}

/** A message of the question, for the words shown inside it (`inLanguageOf`). */
export const REMOVE_FILES_QUESTION = 'transfers.detail.fileRemoval.remove';

/** Copy for a failed removal. Known codes get fixed text; anything else shows the native message. */
export function removeErrorCopy(code: string, message: string): string {
  switch (code) {
    case 'INVALID_STATE':
      return transfersCopy.fileErrors.waiting;
    case 'IO_ERROR':
      return transfersCopy.fileErrors.deleteFailed;
    case 'STALE_TRANSFER':
      return STALE_FILE_SELECTION;
    case 'NOT_FOUND':
      return transfersCopy.fileErrors.torrentGone;
    default:
      return message || transfersCopy.fileErrors.removeFailed;
  }
}

/**
 * What to say when a whole torrent couldn't be removed because Maglev has no access to its files, or null for the usual
 * text. The engine's words say whether some files are gone already.
 */
export function refusedRemoval(res: { ok: boolean; code?: string; message?: string }): string | null {
  return !res.ok && res.code === 'ALL_FILES_ACCESS_OFF' && res.message ? res.message : null;
}

/** One step of the remove-files machine. Returns the next state and the effects to run. */
export function removeFilesStep(state: RemoveFilesState, event: RemoveFilesEvent): RemoveFilesStep {
  const same: RemoveFilesStep = { state, effects: [] };
  switch (state.kind) {
    case 'idle': {
      if (event.type !== 'REQUEST') return same;
      if (!event.target && (event.requested ?? 0) > 0) {
        return { state, effects: [{ type: 'notice', text: STALE_FILE_SELECTION, tone: 'danger' }] };
      }
      if (!event.target || event.target.files.length === 0) {
        // Everything picked was skipped and has nothing on disk: say so instead of doing nothing.
        if ((event.requested ?? 0) > 0) {
          return { state, effects: [{ type: 'notice', text: NOTHING_TO_REMOVE, tone: 'info' }] };
        }
        return same;
      }
      // Removing every included file is allowed: the torrent stays in Transfers with every file skipped, and a
      // file can be ticked again later.
      return {
        state: { kind: 'confirming', target: event.target, bytes: event.bytes },
        effects: [{ type: 'openSheet' }, { type: 'haptic', style: 'warn' }],
      };
    }
    case 'confirming': {
      if (event.type === 'CANCEL') return { state: IDLE, effects: [{ type: 'closeSheet' }] };
      if (event.type === 'CONFIRM' && state.target && event.target === state.target) {
        return {
          state: { ...state, kind: 'removing', error: undefined },
          effects: [{ type: 'call', fn: 'removeFiles', target: state.target }],
        };
      }
      return same;
    }
    case 'removing': {
      if (event.type === 'RESULT_OK') {
        return {
          state: { kind: 'done', target: null, bytes: 0, freed: event.freedBytes },
          effects: [
            { type: 'closeSheet' },
            { type: 'clearSelection' },
            { type: 'notice', text: transfersCopy.fileErrors.freed({ size: formatBytes(event.freedBytes) }), tone: 'info' },
            { type: 'haptic', style: 'success' },
          ],
        };
      }
      if (event.type === 'RESULT_ERR') {
        return {
          state: { ...state, kind: 'failed', error: removeErrorCopy(event.code, event.message) },
          effects: [{ type: 'haptic', style: 'warning' }],
        };
      }
      return same;
    }
    case 'failed': {
      if (event.type === 'CONFIRM' && state.target && event.target === state.target) {
        return {
          state: { ...state, kind: 'removing', error: undefined },
          effects: [{ type: 'call', fn: 'removeFiles', target: state.target }],
        };
      }
      if (event.type === 'CANCEL') return { state: IDLE, effects: [{ type: 'closeSheet' }] };
      return same;
    }
    case 'done': {
      if (event.type === 'NOTICE_SHOWN') return { state: IDLE, effects: [] };
      return same;
    }
  }
}
