import { useEffect } from 'react';
import { AppState, Linking } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { redirectSystemPath } from '../app/+native-intent';
import { useEngineStatus } from '../context/EngineContext';
import { appPath } from '../utils/browserUrl';
import { onShareWaiting } from '../modules/maglev-engine/src/MaglevQuickShare';
import { dropPendingShare, isRepickHandoff, keepPendingShare, takeSharedLink } from '../utils/shareHandoff';

/**
 * Opens a link the share card left while the app was already running. At start the same link is read by the start-up
 * routing (app/+native-intent.tsx), so this only catches a link that arrives later: it looks on mount, every time
 * the app comes back to the front, and whenever the card says it left one (the app can stay resumed in split-screen, so
 * an app-state change is not enough). While the downloader starts it only marks the link as seen, so a start longer than
 * the store's one-minute limit can't lose it. Renders nothing.
 */
export function ShareHandoff() {
  const router = useRouter();
  const { engineStatus } = useEngineStatus();
  const ready = engineStatus.kind === 'ready';

  useEffect(() => {
    // A direct URL takes precedence even while the downloader is starting and we haven't taken the stored link.
    const url = Linking.addEventListener('url', dropPendingShare);
    return () => url.remove();
  }, []);

  useEffect(() => {
    const open = () => {
      if (!ready) {
        keepPendingShare();
        return;
      }
      const link = takeSharedLink();
      if (!link) return;
      // The same routing a shared link always had, so every kind of link lands on the same screen as before.
      if (isRepickHandoff(link)) router.push(appPath(link) as Href);
      else {
        const route = redirectSystemPath({ path: link, initial: false });
        // Null: the access to all files went away just now, and the link is back in the store.
        if (route) router.navigate(appPath(route) as Href);
      }
    };
    open();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') open();
    });
    const waiting = onShareWaiting(open);
    return () => {
      sub.remove();
      waiting();
    };
  }, [ready, router]);
  return null;
}
