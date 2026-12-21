import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { appPath } from '../../../../utils/browserUrl.ts';
import { matchRoute } from './nav.ts';
import {
  hrefsForScreen,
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

/** The query values of a link, so a launch into `?source=` keeps them as the screen's params. */
function queryParams(path: string): Record<string, string> {
  const query = path.split('#')[0].split('?')[1];
  if (!query) return {};
  const params: Record<string, string> = {};
  for (const part of query.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawKey = eq < 0 ? part : part.slice(0, eq);
    const rawValue = eq < 0 ? '' : part.slice(eq + 1);
    try {
      const key = decodeURIComponent(rawKey);
      if (key) params[key] = decodeURIComponent(rawValue.replace(/\+/g, ' '));
    } catch {
      // A malformed pair is dropped, as expo-router's URL parsing did.
    }
  }
  return params;
}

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
 * The navigation state a launch path starts from. A tab is the whole root screen (the tabs
 * layout holds it), any other screen is pushed over the anchor so Back lands on the tab shell.
 * Every destination is a registry id, never a bare name.
 */
function stateForLink(path: string): NavigationState {
  const match = matchRoute(path);
  const params = match ? { ...match.params, ...queryParams(path) } : {};
  // A tab is the whole root screen: the tabs layout holds it, so no anchor is read for it.
  if (match && TAB_IDS.has(match.destination.id)) {
    return { mode: 'main', stack: [{ destination: match.destination.id, params }], tab: match.destination.id };
  }
  const anchor = anchorHref();
  const tab = TAB_IDS.has(anchor) ? anchor : '/';
  if (!match) return { mode: 'main', stack: [{ destination: anchor, params: {} }], tab };
  return {
    mode: 'main',
    stack: [{ destination: anchor, params: {} }, { destination: match.destination.id, params }],
    tab,
  };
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
        if (alive) setInitial(stateForLink(path));
      })
      .catch(() => {
        if (alive) setInitial(stateForLink('/'));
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
