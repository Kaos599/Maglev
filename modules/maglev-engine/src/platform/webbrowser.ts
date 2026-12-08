import { callNative } from './bridge.ts';

/**
 * Opening a web page in the phone's browser, in the shape expo-web-browser exposed
 * (`openBrowserAsync`), so a call site only changes its import.
 *
 * On Android the page opens through `platform/webbrowser/WebBrowser.kt`; on web it becomes a new
 * tab. The call resolves once the browser has been asked to open the page, not when the person
 * comes back: the browser is another app and gives no answer on return.
 */

/** What happened to the request, the same words expo-web-browser used. */
export type WebBrowserResultType = 'opened' | 'cancel' | 'dismiss';

export interface WebBrowserResult {
  type: WebBrowserResultType;
}

/**
 * Opens `url` outside the app.
 *
 * A link no browser can take resolves as `cancel`, the same as expo's answer, so the caller
 * shows its own message instead of an exception. A rejection means the native call itself
 * failed, which the caller's `catch` handles.
 */
export async function openBrowserAsync(url: string): Promise<WebBrowserResult> {
  const pending = callNative<boolean>('webBrowserOpen', url);
  if (pending) {
    const opened = await pending.catch(() => false);
    return { type: opened ? 'opened' : 'cancel' };
  }
  // Web build, or an APK without the native function: a new tab is the only way to show a page.
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return { type: 'opened' };
  }
  return { type: 'cancel' };
}
