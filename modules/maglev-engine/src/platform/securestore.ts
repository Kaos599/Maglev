/**
 * The expo-secure-store calls the app uses. The native backend is installed at app start
 * (securestore-install.ts); node tests and web keep an in-memory default, so a pure module
 * that reads a saved key still loads without native code.
 */

export interface SecureBackend {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

const memory = new Map<string, string>();
let backend: SecureBackend = {
  get: async (name) => memory.get(name) ?? null,
  set: async (name, value) => {
    memory.set(name, value);
  },
  remove: async (name) => {
    memory.delete(name);
  },
};

/** Swaps in the Keystore-backed store. Called once from securestore-install.ts at app start. */
export function installSecureBackend(next: SecureBackend): void {
  backend = next;
}

export async function getItemAsync(name: string): Promise<string | null> {
  return backend.get(name).catch(() => null);
}

export async function setItemAsync(name: string, value: string): Promise<void> {
  await backend.set(name, value).catch(() => {});
}

export async function deleteItemAsync(name: string): Promise<void> {
  await backend.remove(name).catch(() => {});
}
