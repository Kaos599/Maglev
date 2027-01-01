import { File, FileMode } from 'expo-file-system';

const LIMIT = 32 * 1024;

/** Bound the read itself, even when the picker did not supply a length. */
export async function readWebFile(uri: string): Promise<string> {
  const unreadable = new Error('Could not read that file. Choose a JSON file stored on your phone.');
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
  if (bytes.length > LIMIT) throw new Error('Choose a JSON file no larger than 32 KB.');
  return new TextDecoder().decode(bytes);
}
