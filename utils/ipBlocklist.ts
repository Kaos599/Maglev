import type * as FileSystem from 'expo-file-system/legacy';

type Storage = Pick<typeof FileSystem, 'documentDirectory' | 'cacheDirectory' | 'makeDirectoryAsync' | 'copyAsync' | 'getInfoAsync' | 'deleteAsync'>;
const folder = 'peer-blocklists/';
const generated = /^\d+-[a-z0-9]+--/;

function localPath(uri: string): string {
  if (!uri.startsWith('file:///')) throw new Error('Expected a local file');
  return decodeURIComponent(uri.slice('file://'.length));
}

export function blocklistName(path: string): string {
  const name = path.split('/').pop() ?? '';
  if (path.includes('/' + folder)) return name.replace(generated, '');
  try { return decodeURIComponent(name); } catch { return name; }
}

// Only clean up our own copies. A previous setting can refer to an unrelated user file.
async function removeOld(fs: Storage, path: string) {
  if (!fs.documentDirectory) return;
  const root = fs.documentDirectory + folder;
  const name = path.split('/').pop() ?? '';
  if (generated.test(name) && path === localPath(root) + name) {
    await fs.deleteAsync(root + encodeURIComponent(name), { idempotent: true });
  }
}

/** Publish a new path for each replacement so the engine can detect that it needs a restart. */
export async function storeBlocklist(fs: Storage, uri: string, name: string,
  publish: (path: string) => string | false): Promise<void> {
  if (!fs.documentDirectory) throw new Error('No document directory');
  const root = fs.documentDirectory + folder;
  const label = Array.from(name.replace(/[\\/\x00-\x1f]/g, '_')).slice(0, 55).join('') || 'blocklist';
  const target = root + Date.now() + '-' + Math.random().toString(36).slice(2) + '--' + encodeURIComponent(label);
  await fs.makeDirectoryAsync(root, { intermediates: true });
  let previous: string | false = false;
  try {
    await fs.copyAsync({ from: uri, to: target });
    const file = await fs.getInfoAsync(target);
    if (!file.exists || file.isDirectory || file.size < 2) throw new Error('Empty blocklist');
    previous = publish(localPath(target));
  } finally {
    if (previous === false) await fs.deleteAsync(target, { idempotent: true }).catch(() => {});
  }
  if (previous) await removeOld(fs, previous).catch(() => {});
  // The picker made this temporary copy. Never remove the user's original document.
  const cache = fs.cacheDirectory;
  if (previous !== false && cache && uri.startsWith(cache + 'DocumentPicker/')) {
    const leaf = uri.slice((cache + 'DocumentPicker/').length);
    if (/^[a-f0-9-]{36}(?:\.[a-z0-9]+)?$/i.test(leaf)) {
      await fs.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
  }
}

export async function migrateBlocklist(fs: Storage, path: string, publish: (path: string) => string | false) {
  if (!fs.cacheDirectory) return;
  const picker = fs.cacheDirectory + 'DocumentPicker/';
  const name = path.slice(localPath(picker).length);
  if (!path.startsWith(localPath(picker)) || !name || /[\\/]/.test(name) || name === '.' || name === '..') return;
  await storeBlocklist(fs, picker + encodeURIComponent(name), 'blocklist', publish);
}
