/**
 * The hooks expo-router exported, over the navigation state (navigationState.ts).
 * The Activity host owns the stack; these only read it and ask for changes, so a screen
 * migrates by changing its import, not its code.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { BackHandler, Pressable, Text, View } from 'react-native';
import * as nav from './navigationState.ts';
import { resolveHref, ROUTE_DESTINATIONS, type Href } from './nav.ts';
import { SCREEN_LOADERS } from './screenRegistry.generated.ts';

/**
 * A navigation change: the next state, nothing (the guard refused), or a function of the
 * latest state. The function form is what makes two calls in one handler both land.
 */
export type NavUpdate =
  | nav.NavigationState
  | null
  | ((current: nav.NavigationState) => nav.NavigationState | null);

/** Runs [update] against [current]; a refused change keeps the stack as it is. */
export function resolveUpdate(current: nav.NavigationState, update: NavUpdate): nav.NavigationState {
  const next = typeof update === 'function' ? update(current) : update;
  return next ?? current;
}

interface NavigationContextValue {
  state: nav.NavigationState;
  rules: nav.NavRules;
  apply(update: NavUpdate): void;
  /** The latest state, including a change queued but not rendered yet. */
  current(): nav.NavigationState;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

export function NavigationProvider({
  rules,
  initial,
  children,
}: {
  rules: nav.NavRules;
  initial?: nav.NavigationState;
  children: ReactNode;
}) {
  const [state, setState] = useState<nav.NavigationState>(() => initial ?? nav.initNavigation());
  // Every change goes through apply, which moves this on before React renders it, so a
  // second call in the same handler sees the first one's result, not the render it started from.
  const latest = useRef(state);
  const current = useCallback(() => latest.current, []);
  const apply = useCallback((update: NavUpdate) => {
    // The tab follows the top screen again after every change, so the pathname, the tab and
    // the stack never disagree (a tab press moves the stack, not the tab field).
    const next = nav.syncTab(resolveUpdate(latest.current, update), TAB_IDS);
    if (next === latest.current) return;
    latest.current = next;
    setState(next);
  }, []);
  const value = useMemo(() => ({ state, rules, apply, current }), [state, rules, apply, current]);
  return (
    <NavigationContext.Provider value={value}>
      <BackGuard />
      <RouterBinding />
      {children}
    </NavigationContext.Provider>
  );
}

/**
 * The host's hardware-back consumer, rendered before the screens so it registers first.
 * React Native calls BackHandler listeners last-registered-first, and a screen always
 * mounts after the host, so every screen's handler (Settings pages, the browser, the
 * Transfers selection, onboarding) is called before this one; a screen that returns true
 * stops the press there, so the host never handles it twice.
 *
 * This is the fallback for a pushed screen with no handler of its own (Settings -> About):
 * pop the stack, else go back to Transfers (Issue #77), else let Android leave the app.
 */
function BackGuard() {
  const { rules, apply, current } = useNavigation();
  // The listener is registered once, so it reads the latest rules by ref: re-registering
  // would move it to the end of the line and put it ahead of the mounted screens.
  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const state = current();
      if (state.stack.length > 1) {
        apply((s) => nav.back(s));
        return true;
      }
      if (state.mode === 'main' && nav.top(state).destination !== nav.MAIN_ROOT) {
        // Issue #77: on any tab but Transfers, Back goes to Transfers instead of leaving
        // the app. The stack root becomes Transfers too, so the tab and pathname agree.
        const next = nav.dismissTo(nav.switchTab(state, nav.MAIN_ROOT), rulesRef.current, nav.MAIN_ROOT);
        if (next) {
          apply(next);
          return true;
        }
      }
      return false;
    });
    return () => sub.remove();
  }, [apply, current]);
  return null;
}

function useNavigation(): NavigationContextValue {
  const value = useContext(NavigationContext);
  if (!value) throw new Error('NavigationProvider is missing');
  return value;
}

export interface Router {
  push(href: Href): void;
  replace(href: Href): void;
  navigate(href: Href): void;
  back(): void;
  dismissTo(href: Href): void;
  dismissAll(): void;
  setParams(params: Record<string, string | undefined>): void;
  canGoBack(): boolean;
  canDismiss(): boolean;
}

/** The tab destinations: navigating to one switches the tab instead of stacking its root. */
const TAB_IDS: ReadonlySet<string> = new Set(nav.tabDestinations(ROUTE_DESTINATIONS).map((tab) => tab.id));

/**
 * expo-router's navigate, which is not a push: the page already on top is updated in place,
 * a tab destination jumps to that tab instead of opening a second copy of its root, and a
 * screen already deeper in the stack is returned to (the stack unwinds to it) rather than
 * opened twice.
 */
export function navigateState(state: nav.NavigationState, rules: nav.NavRules, href: Href): nav.NavigationState | null {
  const { id, params } = resolveHref(href);
  if (nav.destinationId(state) === id) return nav.replace(state, rules, id, params);
  if (TAB_IDS.has(id)) return nav.dismissTo(nav.switchTab(state, id), rules, id);
  if (state.stack.some((entry) => entry.destination === id)) return nav.dismissTo(state, rules, id, params);
  return nav.push(state, rules, id, params);
}

export function useRouter(): Router {
  const { rules, apply, current } = useNavigation();
  const go = useCallback(
    (href: Href, kind: 'push' | 'replace' | 'dismissTo') => {
      const { id, params } = resolveHref(href);
      apply((state) =>
        kind === 'push'
          ? nav.push(state, rules, id, params)
          : kind === 'replace'
            ? nav.replace(state, rules, id, params)
            : nav.dismissTo(state, rules, id, params),
      );
    },
    [rules, apply],
  );
  return useMemo(
    () => ({
      push: (href) => go(href, 'push'),
      replace: (href) => go(href, 'replace'),
      navigate: (href) => apply((state) => navigateState(state, rules, href)),
      dismissTo: (href) => go(href, 'dismissTo'),
      back: () => apply((state) => nav.back(state)),
      dismissAll: () => apply((state) => nav.dismissAll(state)),
      setParams: (params) => apply((state) => nav.setParams(state, params)),
      canGoBack: () => current().stack.length > 1,
      canDismiss: () => current().stack.length > 1,
    }),
    [go, apply, rules, current],
  );
}

/** The imperative `router` object expo-router exported, for code outside a component. */
let activeRouter: Router | null = null;
export const router: Router = {
  push: (href) => activeRouter?.push(href),
  replace: (href) => activeRouter?.replace(href),
  navigate: (href) => activeRouter?.navigate(href),
  back: () => activeRouter?.back(),
  dismissTo: (href) => activeRouter?.dismissTo(href),
  dismissAll: () => activeRouter?.dismissAll(),
  setParams: (params) => activeRouter?.setParams(params),
  canGoBack: () => activeRouter?.canGoBack() ?? false,
  canDismiss: () => activeRouter?.canDismiss() ?? false,
};

/** Binds the module-level router to the provider's. Called by NavigationProvider's host. */
export function useBindRouter(): void {
  const value = useRouter();
  useEffect(() => {
    activeRouter = value;
    return () => {
      if (activeRouter === value) activeRouter = null;
    };
  }, [value]);
}

/**
 * The provider's own child, so the imperative `router` is bound for as long as the host is
 * mounted: a screen or a notice action outside a component can then use it.
 */
function RouterBinding() {
  useBindRouter();
  return null;
}

/**
 * The stack slot this subtree belongs to, set by the Stack or Tabs that renders it. A child
 * mounting inside a retained (hidden) screen inherits that screen's slot instead of taking the
 * current top, which may belong to a screen it is not part of.
 */
const ScreenSlotContext = createContext<nav.ScreenSlot | null>(null);

/**
 * Whether the layout around this subtree is on the shown route. A layout (the tab shell) is not
 * a stack entry of its own: it stays focused while any of its descendants is shown, and blurs
 * only when a screen outside it is on top.
 */
const LayoutFocusContext = createContext<boolean | null>(null);

/** Wires a retained screen to its stack slot. Used by the router layouts, not by screens. */
export function ScreenSlotScope({ slot, children }: { slot: nav.ScreenSlot; children: ReactNode }) {
  return <ScreenSlotContext.Provider value={slot}>{children}</ScreenSlotContext.Provider>;
}

/** Wires a layout to whether it is on the shown route. Used by the router layouts, not by screens. */
export function LayoutFocusScope({ focused, children }: { focused: boolean; children: ReactNode }) {
  return <LayoutFocusContext.Provider value={focused}>{children}</LayoutFocusContext.Provider>;
}

/** The whole navigation state, for a layout that renders the stack it holds. */
export function useNavigationState(): nav.NavigationState {
  return useNavigation().state;
}

/**
 * The entry this screen was mounted for. The host keeps a screen mounted below the top
 * (and a visited tab mounted while another is shown), so the global top is not always this
 * screen's route: the inherited slot is the screen's own, and one is fixed at mount when the
 * component sits outside any Stack or Tabs.
 */
function useScreenEntry(): nav.NavEntry {
  const { state } = useNavigation();
  const inherited = useContext(ScreenSlotContext);
  const slot = useRef<nav.ScreenSlot | null>(null);
  if (inherited) return nav.slotEntry(state, inherited);
  if (slot.current === null) slot.current = nav.mountSlot(state);
  return nav.slotEntry(state, slot.current);
}

export function useLocalSearchParams<T extends Record<string, string> = Record<string, string>>(): T {
  return nav.entryParams(useScreenEntry()) as T;
}

/** The focused route's params, wherever the component sits: the top screen's. */
export function useGlobalSearchParams<T extends Record<string, string> = Record<string, string>>(): T {
  return nav.localParams(useNavigation().state) as T;
}

// usePathname and useSegments stay global, as expo-router defines them (they read the focused
// route's info): the Stack and Tabs layouts themselves call them to decide what to render, so a
// per-screen value would freeze the host on the route it mounted with.
export function usePathname(): string {
  return nav.pathname(useNavigation().state);
}

export function useSegments<T extends string[] = string[]>(): T {
  return nav.segments(useNavigation().state) as T;
}

/**
 * Whether this screen is the shown one: the top of the stack, or the active tab among the
 * visited ones. A retained screen below the top reads false until it is shown again. A layout
 * reads the layout scope instead: it stays focused while any of its descendants is shown.
 */
export function useIsFocused(): boolean {
  const { state } = useNavigation();
  const slot = useContext(ScreenSlotContext);
  const layoutFocused = useContext(LayoutFocusContext);
  const own = useRef<nav.ScreenSlot | null>(null);
  if (slot) return nav.slotFocused(state, slot, TAB_IDS);
  if (layoutFocused !== null) return layoutFocused;
  if (own.current === null) own.current = nav.mountSlot(state);
  return nav.slotFocused(state, own.current, TAB_IDS);
}

/**
 * Runs [effect] while the screen is focused, with its cleanup when it blurs, before a re-run
 * and on unmount. Like expo-router, a new callback identity re-runs it: wrap the effect in
 * useCallback.
 */
export function useFocusEffect(effect: () => void | (() => void)): void {
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    const cleanup = effect();
    return typeof cleanup === 'function' ? cleanup : undefined;
  }, [effect, focused]);
}

/**
 * Renders the screen on top of the stack. The loader map is lazy, so only the shown screen is
 * loaded and a screen that imports this facade does not close an import cycle.
 */
export function RouteHost() {
  const { state } = useNavigation();
  const Screen = nav.screenFor(state, SCREEN_LOADERS) as React.ComponentType | undefined;
  if (!Screen) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Text>This screen is missing: {nav.destinationId(state)}</Text>
      </View>
    );
  }
  return <Screen />;
}

/** The stack shell: the host shows the screen on top. */
export function Stack() {
  return <RouteHost />;
}

/** The tab shell: the active tab's screen above a bar that opens each tab's root. */
export function Tabs() {
  const { state, rules, apply } = useNavigation();
  return (
    <View style={{ flex: 1 }}>
      <RouteHost />
      <View style={{ flexDirection: 'row' }}>
        {nav.tabDestinations(ROUTE_DESTINATIONS).map((tab) => (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: state.tab === tab.id }}
            onPress={() => apply((current) => nav.dismissTo(nav.switchTab(current, tab.id), rules, tab.id))}
            style={{ minHeight: 44, minWidth: 44, flex: 1, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text>{tabLabel(tab.id)}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function tabLabel(id: string): string {
  if (id === '/') return 'Transfers';
  const name = id.slice(1);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Replaces the current screen with [href] on mount, as expo-router's Redirect did. */
export function Redirect({ href }: { href: Href }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(href);
    // Only the first mount redirects; a later href change must not move the person again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
