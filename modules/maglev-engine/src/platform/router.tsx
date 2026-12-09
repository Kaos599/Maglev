/**
 * The expo-router API, implemented over the navigation state (navigation.tsx) and the
 * generated layout chains (routeChains.generated.ts).
 *
 * A destination's chain is [root layout, ...nested layouts, screen]. The host renders index 0;
 * a layout's <Stack> or <Tabs> renders the next element through <Outlet>. So the tab shell
 * renders inside the root stack, exactly in file order.
 */
import { createContext, useContext, useEffect } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ROUTE_CHAINS } from './routeChains.generated.ts';
import { ROUTE_DESTINATIONS } from './routeRegistry.generated.ts';
import { matchRoute, type Href } from './nav.ts';
import { tabDestinations } from './navigationState.ts';
import {
  NavigationProvider,
  router,
  useFocusEffect,
  useGlobalSearchParams,
  useIsFocused,
  useLocalSearchParams,
  usePathname,
  useRouter,
  useSegments,
} from './navigation.tsx';

export type { Href };
export {
  NavigationProvider,
  router,
  useFocusEffect,
  useGlobalSearchParams,
  useIsFocused,
  useLocalSearchParams,
  usePathname,
  useRouter,
  useSegments,
};

interface ChainValue {
  chain: Array<() => unknown>;
  index: number;
}

const ChainContext = createContext<ChainValue | null>(null);

function ChainNode({ chain, index }: ChainValue) {
  if (index >= chain.length) return null;
  const Component = chain[index]() as ComponentType;
  return (
    <ChainContext.Provider value={{ chain, index }}>
      <Component />
    </ChainContext.Provider>
  );
}

/** Renders the chain of the current destination, starting at the root layout. */
export function RouterHost() {
  const pathname = usePathname();
  const key = matchRoute(pathname)?.destination.id ?? '/';
  const chain = ROUTE_CHAINS[key] ?? ROUTE_CHAINS['/'] ?? [];
  return <ChainNode chain={chain} index={0} />;
}

/** The next element in the chain: the nested layout or the screen. */
export function Outlet() {
  const value = useContext(ChainContext);
  if (!value) return null;
  return <ChainNode chain={value.chain} index={value.index + 1} />;
}

/** The stack layout. Screen declarations are config; the host already picked the screen. */
export function Stack({ children }: { children?: ReactNode }) {
  return (
    <>
      {children}
      <Outlet />
    </>
  );
}

Stack.Screen = function StackScreen(_props: { name: string; options?: unknown }) {
  return null;
};

Stack.Protected = function StackProtected({ guard, children }: { guard: boolean; children?: ReactNode }) {
  return guard ? <>{children}</> : null;
};

/** The tab shell: the active tab's screen above a bar that opens each tab's root. */
export function Tabs({ children }: { children?: ReactNode }) {
  const current = useRouter();
  return (
    <View style={{ flex: 1 }}>
      {children}
      <Outlet />
      <View style={{ flexDirection: 'row' }}>
        {tabDestinations(ROUTE_DESTINATIONS).map((tab) => (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            onPress={() => current.push(tab.id)}
            style={{ minHeight: 44, minWidth: 44, flex: 1, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text>{tabLabel(tab.id)}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

Tabs.Screen = function TabsScreen(_props: { name: string; options?: unknown }) {
  return null;
};

function tabLabel(id: string): string {
  if (id === '/') return 'Transfers';
  const name = id.slice(1);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Replaces the current screen with [href] on mount, as expo-router's Redirect did. */
export function Redirect({ href }: { href: Href }) {
  const current = useRouter();
  useEffect(() => {
    current.replace(href);
    // Only the first mount redirects; a later href change must not move the person again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/**
 * The splash screen handle expo-router re-exported. The window background already covers the
 * first frame; hiding is a no-op until the native splash part is wired.
 */
export const SplashScreen = {
  preventAutoHideAsync: async (): Promise<boolean> => true,
  hideAsync: async (): Promise<boolean> => true,
};

/** The root navigator's state, for the one screen that waits on it before redirecting. */
export function useRootNavigationState() {
  const pathname = usePathname();
  return { key: 'root', index: 0, routes: [{ key: pathname, name: pathname }] };
}
