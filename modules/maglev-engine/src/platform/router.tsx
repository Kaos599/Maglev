/**
 * The expo-router API, implemented over the navigation state (navigation.tsx) and the
 * generated layout chains (routeChains.generated.ts).
 *
 * A destination's chain is [root layout, ...nested layouts, screen]. The host renders index 0;
 * a layout's <Stack> or <Tabs> renders the next element through <Outlet>. So the tab shell
 * renders inside the root stack, exactly in file order.
 *
 * Screens are kept, not thrown away on every move: the screens below the top one stay mounted
 * (hidden) and a visited tab stays mounted when another tab is open, so a typed query, a scroll
 * position or a running turn survives. They are not frozen: expo-router 58 has no freezeOnBlur
 * by default, and the Assistant's turn must keep streaming while another screen is open. A tab
 * that opts in with `activityEnabled` is the one place Activity stops a hidden screen.
 */
import { Activity, Children, createContext, isValidElement, useContext, useEffect, useMemo, useRef } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { ROUTE_CHAINS } from './routeChains.generated.ts';
import { ROUTE_DESTINATIONS } from './routeRegistry.generated.ts';
import { matchRoute, type Href } from './nav.ts';
import { entryPathname, hrefsForScreen, tabDestinations, type NavEntry, type ScreenSlot } from './navigationState.ts';
import {
  LayoutFocusScope,
  NavigationProvider,
  router,
  ScreenSlotScope,
  useFocusEffect,
  useGlobalSearchParams,
  useIsFocused,
  useLocalSearchParams,
  useNavigationState,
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

/** One element a Stack renders: a stack entry, the chain element it shows, and whether it is a layout. */
interface RetainedScreen {
  key: string;
  slot: ScreenSlot;
  chain: Array<() => unknown>;
  index: number;
  layout: boolean;
}

/**
 * The screens a Stack renders for [stack], bottom to top. Every stack entry is its own screen,
 * keyed by its entry key, so /download/a then /download/b are two instances and going back
 * returns to the first one, while setParams keeps the instance and a replace renews it. A
 * layout (the tab shell) is the exception: consecutive entries that
 * render the same layout share one instance, at the newest entry's slot, because the shell holds
 * every tab. Deriving the list from the stack keeps it in stack order and drops what was popped
 * or replaced, with no list to mutate while rendering.
 */
export function retainedScreens(stack: readonly NavEntry[], depth: number): RetainedScreen[] {
  const out: RetainedScreen[] = [];
  for (let i = 0; i < stack.length; i++) {
    const entry = stack[i];
    // An unknown destination keeps the old fallback: the root chain, so something shows.
    const chain = ROUTE_CHAINS[entry.destination] ?? ROUTE_CHAINS['/'];
    if (!chain || depth >= chain.length) continue;
    const layout = depth < chain.length - 1;
    const previous = out[out.length - 1];
    if (layout && previous?.layout && previous.chain[depth]() === chain[depth]()) {
      // The same layout is already mounted below: move it to the newest entry it holds.
      out[out.length - 1] = { ...previous, slot: { index: i, destination: entry.destination, entry }, chain };
      continue;
    }
    out.push({
      // A layout's key follows the run of entries it holds, not the newest entry, so switching
      // tabs keeps the shell mounted; two separate runs (a tab pushed over a screen) differ.
      // A screen's key is its entry's identity: setParams keeps it (same screen, new params),
      // a replace renews it (a new screen, even on the same pathname). An entry built by hand
      // with no key falls back to its slot and pathname.
      key: layout ? `layout:${depth}:${i}` : entry.key ? `screen:${entry.key}` : `screen:${i}:${entryPathname(entry)}`,
      slot: { index: i, destination: entry.destination, entry },
      chain,
      index: depth,
      layout,
    });
  }
  return out;
}

/**
 * The stack layout. The screen declarations are config: the guards say which routes may show,
 * and the host already knows the screen. A path outside the open guard is sent to its first route.
 * `screenOptions` is accepted for compatibility; the host has no header to configure.
 *
 * The stack itself decides what is mounted: each of its entries is a screen, bottom to top.
 * The top one is shown and the ones below stay mounted, hidden, so going back returns to the
 * same state; a screen that was popped or replaced is gone. The tab shell is one layout entry
 * however many tab entries are under it.
 */
export function Stack({ children, screenOptions: _screenOptions }: { children?: ReactNode; screenOptions?: any }) {
  const state = useNavigationState();
  const current = useRouter();
  const context = useContext(ChainContext);
  const declared = useMemo(() => declaredHrefs(children), [children]);
  const currentId = state.stack[state.stack.length - 1].destination;
  const allowed = declared.length === 0 || declared.includes(currentId);
  const first = declared[0];
  useEffect(() => {
    if (!allowed && first) current.dismissTo(first);
  }, [allowed, first, current]);

  const index = (context?.index ?? 0) + 1;
  const screens = allowed ? retainedScreens(state.stack, index) : [];
  const activeKey = screens[screens.length - 1]?.key;

  return (
    <>
      {screens.map((screen) => {
        const active = screen.key === activeKey;
        const node = <ChainNode chain={screen.chain} index={screen.index} />;
        return (
          // Hidden, not frozen: the View hides it and the screen keeps running, as the
          // expo-router navigator did without freezeOnBlur.
          <View key={screen.key} style={active ? styles.fill : styles.hidden}>
            {screen.layout ? (
              <LayoutFocusScope focused={active}>{node}</LayoutFocusScope>
            ) : (
              <ScreenSlotScope slot={screen.slot}>{node}</ScreenSlotScope>
            )}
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
  const state = useNavigationState();
  const current = useRouter();
  const declarations = useMemo(() => tabDeclarations(children), [children]);
  const top = state.stack[state.stack.length - 1];
  const knownIds = useMemo(() => {
    const ids = new Set(TAB_IDS);
    for (const declaration of declarations) ids.add(declaration.id);
    return ids;
  }, [declarations]);
  // The shown tab: the top route when it is a tab, else the last tab under it. A stack screen
  // opened from a tab keeps the shell on that tab, so it can return to where it left.
  let shownId = declarations[0]?.id ?? '/';
  for (let i = state.stack.length - 1; i >= 0; i--) {
    if (knownIds.has(state.stack[i].destination)) {
      shownId = state.stack[i].destination;
      break;
    }
  }
  // Both memories are written in an effect, never while rendering: a tab stays mounted after
  // its first visit, and its slot keeps the entry it had when it was last shown.
  const visited = useRef<Set<string>>(new Set());
  const slots = useRef<Map<string, ScreenSlot>>(new Map());
  useEffect(() => {
    visited.current.add(shownId);
    if (knownIds.has(top.destination)) {
      slots.current.set(top.destination, { index: state.stack.length - 1, destination: top.destination, entry: top });
    }
  }, [shownId, top, state.stack.length, knownIds]);
  const slotFor = (id: string): ScreenSlot => {
    if (id === top.destination) return { index: state.stack.length - 1, destination: top.destination, entry: top };
    return slots.current.get(id) ?? { index: -1, destination: id, entry: { destination: id, params: {} } };
  };
  const byId = useMemo(() => new Map(declarations.map((declaration) => [declaration.id, declaration])), [declarations]);
  // Options are read many times per render (screens, bar, buttons); resolve each screen once.
  const optionCache = new Map<string, Record<string, any>>();

  // A tab keeps its own entry: coming back restores the params it had when it was left.
  const tabHref = (id: string): any => {
    const params = slots.current.get(id)?.entry.params;
    return params && Object.keys(params).length > 0 ? { pathname: id, params } : id;
  };

  const navigationFor = (declaration: TabDeclaration) => ({
    navigate: (href: any) => {
      const id = typeof href === 'string' ? tabIdForName(href) : matchRoute(href?.pathname ?? '')?.destination.id;
      if (id && TAB_IDS.has(id)) current.dismissTo(tabHref(id));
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

  // The listeners close over the current render; the update effect refreshes them after each
  // commit, so the focus effect below re-runs only when the shown tab does.
  const listenersRef = useRef(listenersFor);
  useEffect(() => {
    listenersRef.current = listenersFor;
  });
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
    current.dismissTo(tabHref(declaration.id));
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
    const screen = (
      <ScreenSlotScope slot={slotFor(declaration.id)}>
        <ChainNode chain={routeChain} index={depth} />
      </ScreenSlotScope>
    );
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
      <View key={shownId} style={top.destination === shownId ? styles.fill : styles.hidden}>
        <ScreenSlotScope slot={slotFor(shownId)}>
          <ChainNode chain={ROUTE_CHAINS[shownId] ?? []} index={depth} />
        </ScreenSlotScope>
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
