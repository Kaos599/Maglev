import type { DownloadFolder, PickFolderResult, StorageStatus } from 'maglev-engine';
import { addCopy } from '../constants/addCopy.ts';

/** Access can change how a tree is written after it was picked. Ignore delayed updates for a previous tree. */
export function activeDownloadFolder(folder: DownloadFolder | null, status: StorageStatus | null): DownloadFolder | null {
  if (!folder || status?.uri !== folder.uri) return folder;
  const mode = status.mode;
  if ((mode !== 'direct' && mode !== 'staging') || mode === folder.mode) return folder;
  return { ...folder, mode };
}

/** Distinguish a refused staging grant from closing the picker without a choice. */
export function defaultFolderAccessFailed(pick: PickFolderResult): boolean {
  return 'cancelled' in pick ? pick.permissionPersisted === false :
    pick.mode === 'staging' && pick.permissionPersisted !== true;
}

/** What the folder picker gave back for a single download. */
export type FolderPick =
  | { kind: 'cancelled' }
  /** A folder Maglev can write to directly. `path` goes to the download, `label` is what the screen shows. */
  | { kind: 'ok'; path: string; label: string }
  | { kind: 'staging'; path: string; label: string }
  /** Neither a writable path nor a durable staging destination. */
  | { kind: 'unsupported'; label: string };

/**
 * Folder for THIS download only. Uses `pickFolder`, which never becomes the default folder
 * (`pickDownloadFolder` does, and is for Settings, Storage and onboarding). The native add calls take a plain
 * path (`folder` for links, `outputFolder` for torrents), including a private path bound to the picked tree.
 */
export async function pickFolderForThisDownload(pick: () => Promise<PickFolderResult>): Promise<FolderPick> {
  const res = await pick();
  if ('cancelled' in res) return { kind: 'cancelled' };
  const path = res.path;
  if (typeof path === 'string' && path.length > 0) return { kind: 'ok', path, label: res.displayName || path };
  if (res.mode === 'staging' && res.permissionPersisted && res.stagingPath) {
    return { kind: 'staging', path: res.stagingPath, label: res.displayName || addCopy.selectedFolder };
  }
  return { kind: 'unsupported', label: res.displayName };
}
