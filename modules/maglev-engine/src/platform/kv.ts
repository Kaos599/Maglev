export interface KvBackend {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

function memoryBackend(): KvBackend {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => {
      values.delete(key);
    },
  };
}

let backend: KvBackend = memoryBackend();

/**
 * Swaps in the Kotlin-backed store. Called once from kv-install.ts at app start; node tests keep
 * the in-memory default, so a pure module that reads a saved value still loads without native code.
 */
export function installKvBackend(next: KvBackend): void {
  backend = next;
}

/** The expo-sqlite/kv-store calls the app uses: synchronous, so the first render has its settings. */
export function getItemSync(key: string): string | null {
  return backend.get(key);
}

export function setItemSync(key: string, value: string): void {
  backend.set(key, value);
}

export function removeItemSync(key: string): void {
  backend.remove(key);
}

const kv = { getItemSync, setItemSync, removeItemSync };
export default kv;
