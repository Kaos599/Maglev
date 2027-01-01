import { File, FileMode } from 'expo-file-system';
import { discoveryCopy } from '../../constants/discoveryCopy.ts';

const LIMIT = 32 * 1024;

/** Bound the read itself, even when the picker did not supply a length. */
export async function readWebFile(uri: string): Promise<string> {
  const unreadable = new Error(discoveryCopy.webSources.fileUnreadable);
  if (!uri.startsWith('content://')) throw unreadable;
  let bytes: Uint8Array;
  try {
    const handle = new File(uri).open(FileMode.ReadOnly);
    try {
      bytes = await handle.readBytes(LIMIT + 1);
      if (bytes.length <= LIMIT && bytes.length !== handle.size) throw unreadable;
    } finally {
      handle.close();
    }
  } catch {
    throw unreadable;
  }
  if (bytes.length > LIMIT) throw new Error(discoveryCopy.webSources.fileTooLarge);
  return new TextDecoder().decode(bytes);
}
