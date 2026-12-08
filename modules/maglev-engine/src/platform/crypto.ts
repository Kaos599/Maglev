import { callNative } from './bridge.ts';

/**
 * The expo-crypto calls the app uses, backed by SecureRandom and MessageDigest in Kotlin
 * (see platform/PlatformModulePart.kt). Web falls back to the browser's crypto object.
 */

export enum CryptoDigestAlgorithm {
  SHA256 = 'SHA-256',
}

export enum CryptoEncoding {
  BASE64 = 'base64',
}

export async function getRandomBytesAsync(byteCount: number): Promise<Uint8Array> {
  const pending = callNative<number[]>('cryptoRandomBytes', byteCount);
  if (pending) {
    const bytes = await pending.catch(() => []);
    return Uint8Array.from(bytes);
  }
  const out = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(out);
  return out;
}

export async function digestStringAsync(
  algorithm: CryptoDigestAlgorithm,
  data: string,
  options: { encoding?: CryptoEncoding } = {},
): Promise<string> {
  const pending = callNative<string>('cryptoSha256Base64', data);
  if (pending) return pending;
  // Web fallback. Only SHA-256 and base64 are used by the app.
  const bytes = new TextEncoder().encode(data);
  const digest = await globalThis.crypto.subtle.digest(algorithm, bytes);
  let binary = '';
  for (const b of new Uint8Array(digest)) binary += String.fromCharCode(b);
  return options.encoding === CryptoEncoding.BASE64 ? btoa(binary) : binary;
}
