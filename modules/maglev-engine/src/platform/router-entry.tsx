import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { appPath } from '../../../../utils/browserUrl.ts';
import {
  hrefsForScreen,
  stateForLink,
  tabDestinations,
  type NavigationState,
  type NavRules,
} from './navigationState.ts';
import { ROUTE_DESTINATIONS } from './routeRegistry.generated.ts';
import { NavigationProvider } from './navigation.tsx';
import { RouterHost } from './router.tsx';

/**
 * The app root that replaces expo-router's entry.
 *
 * Before the first route renders, the launch link goes through `+native-intent` (the same
 * redirectSystemPath the router called), and the result seeds the navigation state. The root
 * layout's Stack enforces the guards, so the navigation state itself stays permissive: a path
 * the guard blocks is redirected by the stack before it can render.
 */
const RULES: NavRules = { mainOnly: new Set(), onboardingOnly: new Set() };

const TAB_IDS = new Set(tabDestinations(ROUTE_DESTINATIONS).map((tab) => tab.id));

/**
 * The root the layout below a deep link keeps: `unstable_settings.anchor`, read from the root
 * layout itself so the two can never drift. `(tabs)` is a group, so its first destination is
 * its root screen.
 */
function anchorHref(): string {
  try {
    const layout = require('../../../../app/_layout.tsx') as { unstable_settings?: { anchor?: string } };
    const anchor = layout.unstable_settings?.anchor;
    if (anchor) {
      const first = hrefsForScreen(anchor, ROUTE_DESTINATIONS)[0];
      if (first) return first;
    }
  } catch {
    // No anchor readable: the root screen is the anchor.
  }
  return '/';
}

/**
 * The launch link after the native-intent rewrite. A link left in the share store is read here
 * too, because redirectSystemPath reads it at start-up (initial: true) before anything else.
 * Resolved once per runtime: redirectSystemPath clears that store as it reads it.
 */
let launch: Promise<string> | null = null;
function launchPath(): Promise<string> {
  launch ??= resolveLaunchPath();
  return launch;
}

async function resolveLaunchPath(): Promise<string> {
  let url: string | null = null;
  try {
    url = (await Linking.getInitialURL()) ?? null;
  } catch {
    // No launch URL: the store may still hold a shared link.
  }
  try {
    const intent = require('../../../../app/+native-intent.tsx') as {
      redirectSystemPath?: (args: { path: string; initial: boolean }) => string | null;
    };
    if (intent.redirectSystemPath) return appPath(intent.redirectSystemPath({ path: url ?? '', initial: true }) ?? '/');
  } catch {
    // The rewrite is best effort; the raw link is still a path.
  }
  return appPath(url ?? '');
}

export function App() {
  // The launch link seeds the first route, so a cold share or deep link never paints Transfers first.
  const [initial, setInitial] = useState<NavigationState | null>(null);
  useEffect(() => {
    let alive = true;
    launchPath()
      .then((path) => {
        if (alive) setInitial(stateForLink(path, anchorHref(), TAB_IDS));
      })
      .catch(() => {
        if (alive) setInitial(stateForLink('/', anchorHref(), TAB_IDS));
      });
    return () => {
      alive = false;
    };
  }, []);
  if (!initial) return null;
  return (
    <NavigationProvider rules={RULES} initial={initial}>
      <RouterHost />
    </NavigationProvider>
  );
}
