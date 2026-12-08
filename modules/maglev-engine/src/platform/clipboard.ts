import { callNative } from './native';

/**
 * The clipboard, in the shape expo-clipboard exposed, so call sites only change their import.
 * On Android the text lives in ClipboardManager (platform/clipboard/Clipboard in Kotlin); on web
 * it falls back to the browser's async clipboard API.
 */

export async function setStringAsync(text: string): Promise<boolean> {
  const native = callNative<boolean>('clipboardSet', text);
  if (native) return native.catch(() => false);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function getStringAsync(): Promise<string> {
  const native = callNative<string | null>('clipboardGet');
  if (native) return (await native.catch(() => null)) ?? '';
  try {
    return (await navigator.clipboard.readText()) ?? '';
  } catch {
    return '';
  }
}

export async function hasStringAsync(): Promise<boolean> {
  const native = callNative<boolean>('clipboardHas');
  if (native) return native.catch(() => false);
  try {
    return (await navigator.clipboard.readText()).length > 0;
  } catch {
    return false;
  }
}
