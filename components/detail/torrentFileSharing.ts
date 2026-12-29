import type { DetailFile, ShareTorrentFile } from 'maglev-engine';
import { transfersCopy } from '../../constants/transfersCopy.ts';

type ShareSelection = { files: ShareTorrentFile[]; reason?: never } | { files?: never; reason: string };

/** Capture every chosen file by identity for Android to verify against the current torrent. */
export function prepareTorrentFileShare(
  selection: ReadonlySet<number> | null,
  filesByIndex: ReadonlyMap<number, DetailFile>,
  missing: ReadonlySet<number>,
  moving: boolean,
): ShareSelection | null {
  if (!selection?.size) return null;
  if (moving) return { reason: transfersCopy.sharing.moving };

  const files: ShareTorrentFile[] = [];
  for (const index of selection) {
    const file = filesByIndex.get(index);
    if (!file || missing.has(index)) return { reason: transfersCopy.sharing.missing };
    if (!file.included || file.priority === 'skip') return { reason: transfersCopy.sharing.skipped };
    if (file.length <= 0 || file.progressBytes < file.length) {
      return { reason: transfersCopy.sharing.unfinished };
    }
    files.push({ index, path: file.path, length: file.length });
  }
  return { files };
}
