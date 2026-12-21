/**
 * The expo-router API, implemented over the navigation state (navigation.tsx) and the
 * generated layout chains (routeChains.generated.ts).
 *
 * A destination's chain is [root layout, ...nested layouts, screen]. The host renders index 0;
 * a layout's <Stack> or <Tabs> renders the next element through <Outlet>. So the tab shell
 * renders inside the root stack, exactly in file order.
 *
 * Screens are kept, not thrown away on every move: the screens below the top one stay mounted
 * (hidden) and a visited tab stays mounted when another tab is open. React's Activity keeps a
 * hidden screen's state while stopping its effects, which is what the expo-router navigators
 * did, so a typed query, a scroll position or a running turn survives.
 */
import { Activity, Children, createContext, isValidElement, useContext, useEffect, useMemo, useRef } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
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

const TAB_IDS = new Set(tabDestinations(ROUTE_DESTINATIONS).map((tab) => tab.id));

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

/** One mounted screen of a Stack, kept across renders. */
interface KeptScreen {
  key: number;
  component: ComponentType;
  chain: Array<() => unknown>;
  index: number;
}

/**
 * The stack layout. The screen declarations are config: the guards say which routes may show,
 * and the host already knows the screen. A path outside the open guard is sent to its first route.
 * `screenOptions` is accepted for compatibility; the host has no header to configure.
 *
 * The top screen is shown and the screens below it stay mounted, hidden, so going back returns
 * to the same state. Showing a screen that is already in the branch drops the screens above it
 * (they were popped), and the tab shell is the anchor: it resets the branch and stays under
 * every screen opened from it.
 */
export function Stack({ children, screenOptions: _screenOptions }: { children?: ReactNode; screenOptions?: any }) {
  const pathname = usePathname();
  const current = useRouter();
  const context = useContext(ChainContext);
  const declared = useMemo(() => declaredHrefs(children), [children]);
  const currentId = matchRoute(pathname)?.destination.id ?? '/';
  const allowed = declared.length === 0 || declared.includes(currentId);
  const first = declared[0];
  useEffect(() => {
    if (!allowed && first) current.dismissTo(first);
  }, [allowed, first, current]);

  const kept = useRef<KeptScreen[]>([]);
  const nextKey = useRef(1);
  const index = (context?.index ?? 0) + 1;
  const chain = context?.chain ?? [];
  const Child = chain[index] as ComponentType | undefined;
  const isTab = TAB_IDS.has(currentId);

  if (!allowed) {
    // The guard sends this path elsewhere: nothing below it may keep running.
    kept.current = [];
    return null;
  }
  if (Child) {
    const position = kept.current.findIndex((keptEntry) => keptEntry.component === Child);
    if (position >= 0) {
      const entry = kept.current[position];
      entry.chain = chain;
      entry.index = index;
      // Everything above the screen just shown was popped or replaced.
      kept.current = kept.current.slice(0, position + 1);
    } else {
      kept.current.push({ key: nextKey.current++, component: Child, chain, index });
    }
    // The tab shell is the root of the main branch: on it, nothing from another branch stays.
    if (isTab) kept.current = kept.current.filter((keptEntry) => keptEntry.component === Child);
  }

  return (
    <>
      {kept.current.map((entry) => {
        const active = entry.component === Child;
        return (
          // The View is what hides on every renderer: Activity's own hiding is applied when its
          // children are placed, not on every update. Activity keeps the state and stops effects.
          <View key={entry.key} style={active ? styles.fill : styles.hidden}>
            <Activity mode={active ? 'visible' : 'hidden'}>
              <ChainNode chain={entry.chain} index={entry.index} />
            </Activity>
          </View>
        );
      })}
    </>
  );
}

Stack.Screen = function StackScreen(_props: { name?: string; options?: any; [key: string]: any }) {
  return null;
};

Stack.Protected = function StackProtected({ guard, children }: { guard: boolean; children?: ReactNode }) {
  return guard ? <>{children}</> : null;
};

/** One Tabs.Screen declaration: the route name, its destination and its options. */
interface TabDeclaration {
  name: string;
  id: string;
  /** Freeze this tab while another one is open (React Activity). */
  activityEnabled: boolean;
  options: any;
  listeners: any;
}

/** `index` is the tabs folder itself; every other name is a tab file under it. */
function tabIdForName(name: string): string {
  const clean = name.replace(/^\/+|\/+$/g, '');
  return clean === '' || clean === 'index' ? '/' : `/${clean}`;
}

function tabDeclarations(children: ReactNode): TabDeclaration[] {
  const out: TabDeclaration[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement(child) || child.type !== Tabs.Screen) return;
    const props = child.props as { name?: string; activityEnabled?: boolean; options?: any; listeners?: any };
    if (typeof props.name !== 'string') return;
    out.push({
      name: props.name,
      id: tabIdForName(props.name),
      activityEnabled: props.activityEnabled === true,
      options: props.options,
      listeners: props.listeners,
    });
  });
  return out;
}

function tabLabel(id: string): string {
  if (id === '/') return 'Transfers';
  const name = id.slice(1);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

interface TabEvent {
  type: string;
  target: string;
  canPreventDefault: boolean;
  defaultPrevented: boolean;
  preventDefault(): void;
}

/** The event shape React Navigation handed tab listeners. */
function tabEvent(type: string, target: string): TabEvent {
  const event: TabEvent = {
    type,
    target,
    canPreventDefault: type === 'tabPress',
    defaultPrevented: false,
    preventDefault() {
      event.defaultPrevented = true;
    },
  };
  return event;
}

/**
 * The tab shell. The bar follows the declared children: their order, their titles, `href: null`
 * to hide one, and a custom `tabBarButton` (the app's own animated button with its badges).
 * A tab screen mounts on its first visit and stays mounted after it, so switching tabs keeps
 * what the screen had; `activityEnabled` tabs are frozen while hidden, the others keep running
 * (the Assistant's turn must keep streaming while another tab is open).
 *
 * A press moves within the tab navigator, never pushes the tab onto the stack: the tab already
 * open goes back to its root, and any other tab becomes the one shown.
 */
export function Tabs({
  children,
  screenOptions,
  screenListeners,
}: {
  children?: ReactNode;
  screenOptions?: any;
  screenListeners?: any;
}) {
  const context = useContext(ChainContext);
  const pathname = usePathname();
  const current = useRouter();
  const declarations = useMemo(() => tabDeclarations(children), [children]);
  const currentId = matchRoute(pathname)?.destination.id ?? '/';
  // A destination inside the tab shell (or any tab route, even one hidden from the bar) is the
  // shown tab. Anything else means the shell is kept under a stack screen: it stays on its last tab.
  const known = declarations.some((declaration) => declaration.id === currentId) || TAB_IDS.has(currentId);
  const lastShown = useRef<string | null>(null);
  if (known) lastShown.current = currentId;
  const shownId = (known ? currentId : lastShown.current) ?? declarations[0]?.id ?? '/';
  const visited = useRef(new Set<string>());
  visited.current.add(shownId);
  const byId = useMemo(() => new Map(declarations.map((declaration) => [declaration.id, declaration])), [declarations]);
  // Options are read many times per render (screens, bar, buttons); resolve each screen once.
  const optionCache = new Map<string, Record<string, any>>();

  const navigationFor = (declaration: TabDeclaration) => ({
    navigate: (href: any) => {
      const id = typeof href === 'string' ? tabIdForName(href) : matchRoute(href?.pathname ?? '')?.destination.id;
      if (id && TAB_IDS.has(id)) current.dismissTo(id);
      else current.navigate(href);
    },
    push: (href: any) => current.push(href),
    replace: (href: any) => current.replace(href),
    goBack: () => current.back(),
    isFocused: () => declaration.id === shownId,
    setOptions: (_options: unknown) => {},
    addListener: (_type: string, _callback: unknown) => () => {},
    dispatch: (_action: unknown) => {},
  });

  const listenersFor = (declaration: TabDeclaration) => {
    const route = { key: declaration.id, name: declaration.name, params: {} };
    const navigation = navigationFor(declaration);
    const global = typeof screenListeners === 'function' ? screenListeners({ route, navigation }) : screenListeners;
    const own = typeof declaration.listeners === 'function' ? declaration.listeners({ route, navigation }) : declaration.listeners;
    return { ...(global ?? {}), ...(own ?? {}) } as Record<string, ((event: TabEvent) => void) | undefined>;
  };

  const optionsFor = (declaration: TabDeclaration) => {
    const cached = optionCache.get(declaration.id);
    if (cached !== undefined) return cached;
    const route = { key: declaration.id, name: declaration.name, params: {} };
    const navigation = navigationFor(declaration);
    const base = typeof screenOptions === 'function' ? screenOptions({ route, navigation }) : screenOptions;
    const own = typeof declaration.options === 'function' ? declaration.options({ route, navigation }) : declaration.options;
    const options = { ...(base ?? {}), ...(own ?? {}) } as Record<string, any>;
    optionCache.set(declaration.id, options);
    return options;
  };

  // The listeners close over the current render; the focus effect only re-runs when the tab does.
  const listenersRef = useRef(listenersFor);
  listenersRef.current = listenersFor;
  useEffect(() => {
    const declaration = byId.get(shownId) ?? {
      name: shownId === '/' ? 'index' : shownId.replace(/^\//, ''),
      id: shownId,
      activityEnabled: false,
      options: undefined,
      listeners: undefined,
    };
    const listeners = listenersRef.current(declaration);
    listeners.focus?.(tabEvent('focus', shownId));
    return () => {
      listeners.blur?.(tabEvent('blur', shownId));
    };
    // byId is read through the closure on purpose: only a change of the shown tab is a focus change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownId]);

  const press = (declaration: TabDeclaration) => {
    const event = tabEvent('tabPress', declaration.id);
    listenersFor(declaration).tabPress?.(event);
    if (event.defaultPrevented) return;
    // In the tab navigator a press jumps to the tab; it never pushes it on the stack. The tab
    // already open returns to its root (dismissTo is a no-op when it already is the root).
    current.dismissTo(declaration.id);
  };

  const longPress = (declaration: TabDeclaration) => {
    listenersFor(declaration).longPress?.(tabEvent('longPress', declaration.id));
  };

  const renderButton = (declaration: TabDeclaration) => {
    const options = optionsFor(declaration);
    const selected = declaration.id === shownId;
    const title = typeof options.title === 'string' ? options.title : tabLabel(declaration.id);
    const label = typeof options.tabBarAccessibilityLabel === 'string' ? options.tabBarAccessibilityLabel : title;
    const props: BottomTabBarButtonProps = {
      'aria-selected': selected,
      'aria-label': label,
      accessibilityLabel: label,
      accessibilityRole: 'tab',
      accessibilityState: { selected },
      onPress: () => press(declaration),
      onLongPress: () => longPress(declaration),
      style: [{ flex: 1 }, options.tabBarItemStyle],
      children: null,
    };
    // The ref is part of the shape the app's button receives, but it is never a prop to pass on.
    const { ref: _ref, ...buttonProps } = props;
    const Button = options.tabBarButton as ComponentType<any> | undefined;
    if (Button) return <Button key={declaration.id} {...buttonProps} />;
    return (
      <Pressable
        key={declaration.id}
        {...buttonProps}
        style={[{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }, props.style]}
      >
        <Text>{title}</Text>
      </Pressable>
    );
  };

  if (declarations.length === 0) return null;

  const depth = context ? context.index + 1 : (ROUTE_CHAINS[shownId]?.length ?? 1) - 1;
  const screens = declarations.map((declaration) => {
    const options = optionsFor(declaration);
    const active = declaration.id === shownId;
    if (!active && options.lazy !== false && !visited.current.has(declaration.id)) return null;
    const routeChain = ROUTE_CHAINS[declaration.id];
    if (!routeChain) return null;
    const screen = <ChainNode chain={routeChain} index={depth} />;
    return (
      // Hidden tabs stay in the tree (state, queries, scroll) behind a display:none View.
      // activityEnabled tabs also freeze: Activity stops their effects while hidden.
      <View key={declaration.id} style={active ? styles.fill : styles.hidden}>
        {declaration.activityEnabled ? <Activity mode={active ? 'visible' : 'hidden'}>{screen}</Activity> : screen}
      </View>
    );
  });
  const bar = declarations.filter((declaration) => optionsFor(declaration).href !== null);
  // A tab route with no Tabs.Screen still shows when opened (expo appends a placeholder route).
  if (!byId.has(shownId) && TAB_IDS.has(shownId)) {
    screens.push(
      <View key={shownId} style={styles.fill}>
        <ChainNode chain={ROUTE_CHAINS[shownId] ?? []} index={depth} />
      </View>,
    );
  }
  const barOptions = bar.length ? optionsFor(bar[0]) : {};

  return (
    <View style={styles.shell}>
      <View style={styles.fill}>{screens}</View>
      <View style={[styles.bar, barOptions.tabBarStyle]}>{bar.map(renderButton)}</View>
    </View>
  );
}

Tabs.Screen = function TabsScreen(_props: { name?: string; options?: any; [key: string]: any }) {
  return null;
};

const styles = StyleSheet.create({
  shell: { flex: 1 },
  fill: { flex: 1 },
  hidden: { display: 'none' },
  bar: { flexDirection: 'row' },
});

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
 * The navigation handle expo-router returned to a screen. Only the top screen is focused here,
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
