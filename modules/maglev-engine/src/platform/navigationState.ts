/**
 * The navigation host's state, mirroring specs/expo-port/Navigation.tla and the Kotlin
 * NavigationState. Pure: no React, no native call, so it is tested under node.
 */
import { matchRoute, ROUTE_DESTINATIONS } from './nav.ts';

export type NavMode = 'main' | 'onboarding' | 'unavailable';

export interface NavEntry {
  destination: string;
  params: Record<string, string>;
}

export interface NavRules {
  mainOnly: ReadonlySet<string>;
  onboardingOnly: ReadonlySet<string>;
}

export interface NavigationState {
  mode: NavMode;
  stack: NavEntry[];
  tab: string;
}

export const MAIN_ROOT = 'transfers';
export const ONBOARDING_ROOT = 'onboarding';
export const ERROR_ROOT = 'engine-error';

export function rootFor(mode: NavMode): string {
  return mode === 'onboarding' ? ONBOARDING_ROOT : mode === 'unavailable' ? ERROR_ROOT : MAIN_ROOT;
}

export function initNavigation(): NavigationState {
  return { mode: 'main', stack: [{ destination: MAIN_ROOT, params: {} }], tab: 'transfers' };
}

/** The model's Allowed: the guard is a filter on navigation, not only a description. */
export function allows(rules: NavRules, mode: NavMode, destination: string): boolean {
  return mode === 'main' ? !rules.onboardingOnly.has(destination) : !rules.mainOnly.has(destination);
}

export function top(state: NavigationState): NavEntry {
  return state.stack[state.stack.length - 1];
}

export function push(
  state: NavigationState,
  rules: NavRules,
  destination: string,
  params: Record<string, string> = {},
): NavigationState | null {
  if (!allows(rules, state.mode, destination)) return null;
  return { ...state, stack: [...state.stack, { destination, params }] };
}

export function replace(
  state: NavigationState,
  rules: NavRules,
  destination: string,
  params: Record<string, string> = {},
): NavigationState | null {
  if (!allows(rules, state.mode, destination)) return null;
  return { ...state, stack: [...state.stack.slice(0, -1), { destination, params }] };
}

/** The back button: null at the root, where the host hands the press to Android. */
export function back(state: NavigationState): NavigationState | null {
  if (state.stack.length <= 1) return null;
  return { ...state, stack: state.stack.slice(0, -1) };
}

/** Dismiss every screen above the stack root. */
export function dismissAll(state: NavigationState): NavigationState | null {
  if (state.stack.length <= 1) return null;
  return { ...state, stack: state.stack.slice(0, 1) };
}

export function dismissTo(
  state: NavigationState,
  rules: NavRules,
  destination: string,
  params: Record<string, string> = {},
): NavigationState | null {
  if (!allows(rules, state.mode, destination)) return null;
  return { ...state, stack: [{ destination, params }] };
}

export function switchTab(state: NavigationState, tab: string): NavigationState {
  return { ...state, tab };
}

/** The guard resolved: the stack restarts at that mode's root. */
export function setMode(state: NavigationState, mode: NavMode): NavigationState {
  return { ...state, mode, stack: [{ destination: rootFor(mode), params: {} }] };
}

/**
 * The query values of [path], decoded the way expo-linking decoded them: '+' is a space,
 * a malformed escape stays as it was. A repeated key keeps its last value.
 */
export function queryOf(path: string): Record<string, string> {
  const start = path.indexOf('?');
  if (start < 0) return {};
  const query = path.slice(start + 1).split('#')[0];
  const out: Record<string, string> = {};
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const key = decode(eq < 0 ? pair : pair.slice(0, eq), true);
    if (!key) continue;
    out[key] = decode(eq < 0 ? '' : pair.slice(eq + 1), true);
  }
  return out;
}

function decode(value: string, plusIsSpace: boolean): string {
  try {
    return decodeURIComponent(plusIsSpace ? value.replace(/\+/g, ' ') : value);
  } catch {
    return value;
  }
}

/**
 * A link from outside the app, in the same rules as the Kotlin host (ComposeNavigator.openDeepLink):
 * a link to a tab selects that tab (cold or warm), a launch link keeps the mode root underneath it
 * so Back lands on the shell, and any other link pushes. Null when the link names no screen or the
 * guard refuses it. [link] is already the router path (+native-intent rewrote the intent).
 */
export function openDeepLink(state: NavigationState, rules: NavRules, link: string, initial = false): NavigationState | null {
  const match = matchRoute(link);
  if (!match) return null;
  const id = match.destination.id;
  if (!allows(rules, state.mode, id)) return null;
  const params = { ...match.params, ...queryOf(link) };
  const isTab = tabDestinations(ROUTE_DESTINATIONS).some((tab) => tab.id === id);
  if (isTab) {
    const selected = dismissTo(state, rules, id, params);
    return selected ? switchTab(selected, id) : null;
  }
  if (initial) return push(setMode(state, state.mode), rules, id, params);
  return push(state, rules, id, params);
}

/** The href of the top screen, with [name] slots filled. This is what usePathname returns. */
export function pathname(state: NavigationState): string {
  const entry = top(state);
  // expo-router's pathname is always rooted, whatever form the destination was stored in.
  let path = entry.destination.startsWith('/') ? entry.destination : `/${entry.destination}`;
  for (const [key, value] of Object.entries(entry.params)) path = path.replace(`[${key}]`, value);
  return path;
}

/** The pathname split on '/', as expo-router's useSegments returned it. */
export function segments(state: NavigationState): string[] {
  const path = pathname(state).replace(/^\/+|\/+$/g, '');
  return path ? path.split('/') : [];
}

/** The top screen's params: dynamic route values and query values together, as useLocalSearchParams returns them. */
export function localParams(state: NavigationState): Record<string, string> {
  return { ...top(state).params };
}

/** Sets params on the top screen without moving the stack. An undefined value clears the key. */
export function setParams(state: NavigationState, params: Record<string, string | undefined>): NavigationState {
  const entry = top(state);
  const merged: Record<string, string> = { ...entry.params };
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  return { ...state, stack: [...state.stack.slice(0, -1), { ...entry, params: merged }] };
}

/** The destination id of the screen on top. */
export function destinationId(state: NavigationState): string {
  return top(state).destination;
}

/** The component for the top screen, from a loader map such as SCREEN_LOADERS. Undefined when unmapped. */
export function screenFor<T>(state: NavigationState, loaders: Record<string, () => T>): T | undefined {
  const loader = loaders[destinationId(state)];
  return loader ? loader() : undefined;
}

/**
 * The tab destinations: the screens declared under app/(tabs)/, read from the registry's
 * source file so a new tab file shows up without a second list to keep in step.
 */
export function tabDestinations(
  routes: readonly { id: string; file: string; kind: string }[],
): { id: string }[] {
  return routes.filter((r) => r.kind === 'screen' && r.file.startsWith('app/(tabs)/')).map((r) => ({ id: r.id }));
}

/**
 * The destination ids a declared screen name covers. `(tabs)` covers every tab file, and a
 * plain name covers itself and everything under it. This is what the stack's guard allows.
 */
export function hrefsForScreen(
  name: string,
  routes: readonly { id: string; file: string; kind: string }[],
): string[] {
  if (name === '(tabs)') return routes.filter((r) => r.file.startsWith('app/(tabs)/')).map((r) => r.id);
  const id = name.startsWith('/') ? name : `/${name}`;
  return routes.filter((r) => r.id === id || r.id.startsWith(`${id}/`)).map((r) => r.id);
}
