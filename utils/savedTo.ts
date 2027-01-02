import { transfersCopy } from '../constants/transfersCopy.ts';

/**
 * The folder to show as "Saved to". A staged download works in Maglev's own folder and is copied to the picked one, and
 * `copyTargetPath` then says where: a path, or null for a cloud folder, which has none. Undefined means it is written
 * straight to `folder`.
 */
export function savedToFolder(folder: string, copyTargetPath: string | null | undefined): string {
  return copyTargetPath === undefined ? folder : copyTargetPath || transfersCopy.pickedFolder;
}
