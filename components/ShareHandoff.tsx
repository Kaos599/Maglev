import { useEffect } from 'react';
import { AppState, Linking } from 'react-native';
import { useDeepLink } from '../modules/maglev-engine/src/platform/navigation.tsx';
import { redirectSystemPath } from '../app/+native-intent';
import { appPath } from '../utils/browserUrl';
import { onShareWaiting } from '../modules/maglev-engine/src/MaglevQuickShare';
import { dropPendingShare, takeSharedLink } from '../utils/shareHandoff';

/**
 * Opens a link the app was handed, from the share card or as the intent's URL (a share, a
 * notification, a maglev:// link). The URL goes through the same native-intent rewrite
 * expo-router applied, then into the ported stack: a tab is selected, anything else is pushed.
 *
 * At start the intent's URL can be the one a restored task was first started with, while the card's
 * store always holds the newest link, so the store wins and the URL is read only when it is empty.
 * While the app runs it looks on mount, every time the app comes back to the front, whenever the
 * card says it left one (the app can stay resumed in split-screen), and on every URL event.
 * Renders nothing.
 */
export function ShareHandoff() {
  const openLink = useDeepLink();
  useEffect(() => {
    const openUrl = (url: string, initial: boolean) => {
      const path = redirectSystemPath({ path: url, initial });
      if (path) openLink(appPath(path), initial);
    };
    const openStored = () => {
      const link = takeSharedLink();
      if (!link) return false;
      // The same routing a shared link always had, so every kind of link lands on the same screen as before.
      openUrl(link, false);
      return true;
    };
    let stopped = false;
    if (!openStored()) {
      void Linking.getInitialURL().then((url) => {
        if (!stopped && url) openUrl(url, true);
      });
    }
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') openStored();
    });
    const waiting = onShareWaiting(openStored);
    // A link that reaches the app another way while it runs is newer than one waiting in the store: drop that one,
    // then open the URL itself.
    const url = Linking.addEventListener('url', (event) => {
      dropPendingShare();
      openUrl(event.url, false);
    });
    return () => {
      stopped = true;
      sub.remove();
      waiting();
      url.remove();
    };
  }, [openLink]);
  return null;
}
