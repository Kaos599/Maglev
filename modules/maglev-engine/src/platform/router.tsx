/**
 * The expo-router API, implemented over the navigation state (navigation.tsx) and the
 * generated layout chains (routeChains.generated.ts).
 *
 * A destination's chain is [root layout, ...nested layouts, screen]. The host renders index 0;
 * a layout's <Stack> or <Tabs> renders the next element through <Outlet>. So the tab shell
 * renders inside the root stack, exactly in file order.
 */
import { Children, createContext, isValidElement, useContext, useEffect, useMemo } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Pressable, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ROUTE_CHAINS } from './routeChains.generated.ts';
import { ROUTE_DESTINATIONS } from './routeRegistry.generated.ts';
import { matchRoute, type Href } from './nav.ts';
import { hrefsForScreen, tabDestinations } from './navigationState.ts';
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

/** The props a custom tab bar button receives; the facade's Tabs passes the same shape. */
export type BottomTabBarButtonProps = Omit<PressableProps, 'style'> & {
  href?: string;
  pressColor?: string;
  pressOpacity?: number;
  hoverEffect?: unknown;
  style?: StyleProp<ViewStyle>;
  ref?: unknown;
};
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

/** The routes declared under the first guard that is open, in child order. */
function declaredHrefs(children: ReactNode): string[] {
  const hrefs: string[] = [];
  const visit = (node: ReactNode): void => {
    Children.forEach(node, (child) => {
      if (!isValidElement(child)) return;
      const props = child.props as { guard?: boolean; name?: string; children?: ReactNode };
      if (child.type === Stack.Protected) {
        if (props.guard) visit(props.children);
        return;
      }
      if (child.type === Stack.Screen && typeof props.name === 'string') hrefs.push(...hrefsForScreen(props.name, ROUTE_DESTINATIONS));
    });
  };
  visit(children);
  return hrefs;
}

/** The stack layout. The screen declarations are config: the guards say which routes may show,
 * and the host already knows the screen. A path outside the open guard is sent to its first route.
 * `screenOptions` is accepted for compatibility; the host has no header to configure. */
export function Stack({ children, screenOptions: _screenOptions }: { children?: ReactNode; screenOptions?: any }) {
  const pathname = usePathname();
  const current = useRouter();
  const declared = useMemo(() => declaredHrefs(children), [children]);
  const currentId = matchRoute(pathname)?.destination.id ?? '/';
  const allowed = declared.length === 0 || declared.includes(currentId);
  const first = declared[0];
  useEffect(() => {
    if (!allowed && first) current.replace(first);
  }, [allowed, first, current]);
  return (
    <>
      {allowed ? <Outlet /> : null}
    </>
  );
}

Stack.Screen = function StackScreen(_props: { name?: string; options?: any; [key: string]: any }) {
  return null;
};

Stack.Protected = function StackProtected({ guard, children }: { guard: boolean; children?: ReactNode }) {
  return guard ? <>{children}</> : null;
};

/** The tab shell: the active tab's screen above a bar that opens each tab's root. */
export function Tabs({ children: _children, screenOptions: _screenOptions, screenListeners: _screenListeners }: { children?: ReactNode; screenOptions?: any; screenListeners?: any }) {
  const current = useRouter();
  // The bar owns the bottom edge, as the real tab bar did (height 64 + inset): without the inset
  // the row is laid out under the system navigation bar, invisible and untappable on a phone
  // whose bar is tall (API 27 is 48 dp) and clipped labels on gesture navigation.
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1 }}>
      <Outlet />
      <View style={{ flexDirection: 'row', paddingBottom: insets.bottom }}>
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

Tabs.Screen = function TabsScreen(_props: { name?: string; options?: any; [key: string]: any }) {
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

/**
 * The navigation handle expo-router returned to a screen. Only the top screen is mounted here,
 * so there is no transition to wait for: a listener runs once on the next tick and its cleanup
 * cancels it. Screens use this for `transitionEnd` focus replays, not to drive the stack.
 */
const NAVIGATION_HANDLE = {
  addListener(_event: string, callback: () => void) {
    const id = setTimeout(callback, 0);
    return () => clearTimeout(id);
  },
  goBack: () => router.back(),
  isFocused: () => true,
  setOptions: () => {},
};

export function useNavigation() {
  return NAVIGATION_HANDLE;
}
