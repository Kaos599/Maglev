import type { DetailFile, ShareTorrentFile } from 'maglev-engine';

type ShareSelection = { files: ShareTorrentFile[]; reason?: never } | { files?: never; reason: string };

/** Capture every chosen file by identity for Android to verify against the current torrent. */
export function prepareTorrentFileShare(
  selection: ReadonlySet<number> | null,
  filesByIndex: ReadonlyMap<number, DetailFile>,
  missing: ReadonlySet<number>,
  moving: boolean,
): ShareSelection | null {
  if (!selection?.size) return null;
  if (moving) return { reason: 'Wait for the files to finish moving.' };

  const files: ShareTorrentFile[] = [];
  for (const index of selection) {
    const file = filesByIndex.get(index);
    if (!file || missing.has(index)) return { reason: 'Deselect missing files to share the rest.' };
    if (!file.included || file.priority === 'skip') return { reason: 'Deselect skipped files to share the rest.' };
    if (file.length <= 0 || file.progressBytes < file.length) {
      return { reason: 'Deselect unfinished files to share the rest.' };
    }
    files.push({ index, path: file.path, length: file.length });
  }
  return { files };
}
