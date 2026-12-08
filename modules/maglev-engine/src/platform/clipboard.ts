import { callNative } from './bridge.ts';

/**
 * The clipboard, in the shape expo-clipboard exposed, so call sites only change their import.
 * On Android the text lives in ClipboardManager (platform/clipboard/Clipboard in Kotlin); on web
 * it falls back to the browser's async clipboard API.
 */

export async function setStringAsync(text: string): Promise<boolean> {
  const pending = callNative<boolean>('clipboardSet', text);
  if (pending) return pending.catch(() => false);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export async function getStringAsync(): Promise<string> {
  const pending = callNative<string | null>('clipboardGet');
  if (pending) return (await pending.catch(() => null)) ?? '';
  try {
    return (await navigator.clipboard.readText()) ?? '';
  } catch {
    return '';
  }
}

export async function hasStringAsync(): Promise<boolean> {
  const pending = callNative<boolean>('clipboardHas');
  if (pending) return pending.catch(() => false);
  try {
    return (await navigator.clipboard.readText()).length > 0;
  } catch {
    return false;
  }
}
