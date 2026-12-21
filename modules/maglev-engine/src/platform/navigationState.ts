/**
 * The navigation host's state, mirroring specs/expo-port/Navigation.tla and the Kotlin
 * NavigationState. Pure: no React, no native call, so it is tested under node.
 */
import { matchRoute, routeFor } from './nav.ts';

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

/**
 * Pops back to [destination] when it is already in the stack (the nearest one to the top),
 * otherwise replaces only the current screen with it, as expo-router's dismissTo does.
 */
export function dismissTo(
  state: NavigationState,
  rules: NavRules,
  destination: string,
  params: Record<string, string> = {},
): NavigationState | null {
  if (!allows(rules, state.mode, destination)) return null;
  const index = state.stack.map((entry) => entry.destination).lastIndexOf(destination);
  if (index >= 0) return { ...state, stack: state.stack.slice(0, index + 1) };
  return { ...state, stack: [...state.stack.slice(0, -1), { destination, params }] };
}

export function switchTab(state: NavigationState, tab: string): NavigationState {
  return { ...state, tab };
}

/** The guard resolved: the stack restarts at that mode's root. */
export function setMode(state: NavigationState, mode: NavMode): NavigationState {
  return { ...state, mode, stack: [{ destination: rootFor(mode), params: {} }] };
}

/** The href of the top screen, with [name] slots filled. This is what usePathname returns. */
export function pathname(state: NavigationState): string {
  const entry = top(state);
  // expo-router's pathname is always rooted, whatever form the destination was stored in,
  // and never carries the search or hash.
  let path = entry.destination.startsWith('/') ? entry.destination : `/${entry.destination}`;
  path = path.split('#')[0].split('?')[0];
  for (const [key, value] of Object.entries(entry.params)) path = path.replace(`[${key}]`, value);
  return path;
}

/**
 * The pathname split the way expo-router's useSegments returns it: the file-route pattern with
 * its group directories, not the values. '/torrent/abc' -> ['torrent', '[id]'],
 * '/settings' -> ['(tabs)', 'settings'], and the tab index -> ['(tabs)'].
 */
export function segments(state: NavigationState): string[] {
  const path = pathname(state);
  const destination = matchRoute(path)?.destination ?? routeFor(top(state).destination);
  if (!destination) return path.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const parts = destination.file.replace(/^app\//, '').replace(/\.(tsx|ts|jsx|js)$/, '').split('/');
  if (parts[parts.length - 1] === 'index') parts.pop();
  return parts;
}

/** The path's [name] values, ignoring a slot the destination left as its own placeholder. */
function capturedParams(path: string): Record<string, string> {
  const match = matchRoute(path);
  if (!match) return {};
  const captured: Record<string, string> = {};
  for (const [name, value] of Object.entries(match.params)) {
    if (value !== `[${name}]` && value !== `[...${name}]`) captured[name] = value;
  }
  return captured;
}

/**
 * The top screen's params: dynamic route values and query values together, as
 * useLocalSearchParams returns them. Stored params win: pathname already resolved the
 * [name] slots with them, and they are the explicit ones (query or setParams).
 */
export function localParams(state: NavigationState): Record<string, string> {
  return { ...capturedParams(pathname(state)), ...top(state).params };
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
