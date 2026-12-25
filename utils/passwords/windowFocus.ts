import { AppState, Platform } from 'react-native';
import { onPasswordBoxFocus } from 'maglev-engine';

/**
 * Calls back when a window with a password on it gets or loses the focus. React Native speaks for the main window only,
 * and a dialog is a window of its own that takes the focus from it: there the PasswordBox inside tells. Gives the way to stop.
 * On the web (development only) there is neither, and its app state throws on an event it doesn't know.
 */
export function onWindowFocus(fn: (focused: boolean) => void): () => void {
  const subs = Platform.OS === 'web' ? [] : [AppState.addEventListener('blur', () => fn(false)), AppState.addEventListener('focus', () => fn(true))];
  const stop = onPasswordBoxFocus(fn);
  return () => {
    stop();
    subs.forEach((sub) => sub.remove());
  };
}
