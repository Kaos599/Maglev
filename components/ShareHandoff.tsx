import { useEffect } from 'react';
import { AppState, Linking } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { redirectSystemPath } from '../app/+native-intent';
import { useEngineStatus } from '../context/EngineContext';
import { appPath } from '../utils/browserUrl';
import { onShareWaiting } from '../modules/maglev-engine/src/MaglevQuickShare';
import { dropPendingShare, isRepickHandoff, keepPendingShare, takeHeldLink, takeSharedLink } from '../utils/shareHandoff';

/** Where a waiting link goes. Null: nowhere now. */
function routeFor(link: string): string | null {
  return isRepickHandoff(link) ? link : redirectSystemPath({ path: link, initial: false });
}

/**
 * The page of the next thing that waited for the access to all files, or null. They open one at a time, each when
 * Transfers is back in front, so no page takes the place of the one before it. What only shows Transfers is passed by.
 */
export function nextHeldRoute(): Href | null {
  for (;;) {
    const link = takeHeldLink();
    if (!link) return null;
    const route = routeFor(link);
    // Null: the access went away just now. The link was handed back (`redirectSystemPath`), so it doesn't count as shown.
    if (!route) return null;
    if (route !== '/') return appPath(route) as Href;
  }
}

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
      const route = routeFor(link);
      // Null: the access to all files went away just now, and the link waits again.
      if (isRepickHandoff(link)) router.push(appPath(link) as Href);
      else if (route) router.navigate(appPath(route) as Href);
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
