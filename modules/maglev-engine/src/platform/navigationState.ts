/**
 * The navigation host's state, mirroring specs/expo-port/Navigation.tla and the Kotlin
 * NavigationState. Pure: no React, no native call, so it is tested under node.
 */
import { matchRoute, resolveHref, routeFor } from './nav.ts';

export type NavMode = 'main' | 'onboarding' | 'unavailable';

export interface NavEntry {
  /**
   * The entry's identity. A screen instance belongs to one entry: a push or a replace
   * allocates a new key (a replace is a new screen even on the same pathname), while
   * setParams keeps it (the same screen, new params). 0 or absent is an entry built by
   * hand with no identity, matched by destination.
   */
  key?: number;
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
  /**
   * The next entry key to hand out. A state built by hand may leave it out: allocation
   * then starts above the keys already in the stack.
   */
  nextKey?: number;
}

/**
 * The root destinations, as registry ids (routeRegistry.generated.ts): the main root is the
 * transfers tab, whose expo-router id is '/'. A bare name would never match a guard's id.
 */
export const MAIN_ROOT = '/';
export const ONBOARDING_ROOT = '/onboarding';
export const ERROR_ROOT = '/engine-error';

export function rootFor(mode: NavMode): string {
  return mode === 'onboarding' ? ONBOARDING_ROOT : mode === 'unavailable' ? ERROR_ROOT : MAIN_ROOT;
}

export function initNavigation(): NavigationState {
  return { mode: 'main', stack: [{ key: 1, destination: MAIN_ROOT, params: {} }], tab: MAIN_ROOT, nextKey: 2 };
}

/** A launch stack: entries 1..n, and the counter after them. */
function seeded(
  ...entries: { destination: string; params: Record<string, string> }[]
): Pick<NavigationState, 'stack' | 'nextKey'> {
  return { stack: entries.map((entry, i) => ({ key: i + 1, ...entry })), nextKey: entries.length + 1 };
}

/**
 * The navigation state a launch path starts from. A tab is the whole root screen (the tabs
 * layout holds it); any other screen is pushed over [anchor] so Back lands on the tab shell.
 * The path is parsed like any href, so a path value wins over a same-named query value.
 */
export function stateForLink(path: string, anchor: string, tabIds: ReadonlySet<string>): NavigationState {
  const match = matchRoute(path);
  if (match && tabIds.has(match.destination.id)) {
    const { params } = resolveHref(path);
    return { mode: 'main', tab: match.destination.id, ...seeded({ destination: match.destination.id, params }) };
  }
  const tab = tabIds.has(anchor) ? anchor : MAIN_ROOT;
  if (!match) return { mode: 'main', tab, ...seeded({ destination: anchor, params: {} }) };
  const { id, params } = resolveHref(path);
  return {
    mode: 'main',
    tab,
    ...seeded({ destination: anchor, params: {} }, { destination: id, params }),
  };
}

/** The model's Allowed: the guard is a filter on navigation, not only a description. */
export function allows(rules: NavRules, mode: NavMode, destination: string): boolean {
  return mode === 'main' ? !rules.onboardingOnly.has(destination) : !rules.mainOnly.has(destination);
}

export function top(state: NavigationState): NavEntry {
  return state.stack[state.stack.length - 1];
}

/**
 * A key no live entry has: the stored counter, or above the stack's keys when a state was
 * built by hand without one. A key is never reused, so a screen kept for an older entry
 * can never be mistaken for a newer one after a back and a push.
 */
function allocateKey(state: NavigationState): { key: number; nextKey: number } {
  let highest = 0;
  for (const entry of state.stack) highest = Math.max(highest, entry.key ?? 0);
  const key = Math.max(state.nextKey ?? 0, highest + 1);
  return { key, nextKey: key + 1 };
}

export function push(
  state: NavigationState,
  rules: NavRules,
  destination: string,
  params: Record<string, string> = {},
): NavigationState | null {
  if (!allows(rules, state.mode, destination)) return null;
  const { key, nextKey } = allocateKey(state);
  return { ...state, nextKey, stack: [...state.stack, { key, destination, params }] };
}

/** Swaps the top screen for a new entry: the new screen never reuses the old one's identity. */
export function replace(
  state: NavigationState,
  rules: NavRules,
  destination: string,
  params: Record<string, string> = {},
): NavigationState | null {
  if (!allows(rules, state.mode, destination)) return null;
  const { key, nextKey } = allocateKey(state);
  return { ...state, nextKey, stack: [...state.stack.slice(0, -1), { key, destination, params }] };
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
  const { key, nextKey } = allocateKey(state);
  return { ...state, nextKey, stack: [...state.stack.slice(0, -1), { key, destination, params }] };
}

export function switchTab(state: NavigationState, tab: string): NavigationState {
  return { ...state, tab };
}

/**
 * The tab follows the top screen when it is a tab destination, so the pathname, the tab and
 * the stack agree. The shell reads the shown tab from the pathname, so the state must too.
 */
export function syncTab(state: NavigationState, tabIds: ReadonlySet<string>): NavigationState {
  const id = destinationId(state);
  return tabIds.has(id) && state.tab !== id ? switchTab(state, id) : state;
}

/** The guard resolved: the stack restarts at that mode's root, as a new entry. */
export function setMode(state: NavigationState, mode: NavMode): NavigationState {
  const { key, nextKey } = allocateKey(state);
  return { ...state, mode, nextKey, stack: [{ key, destination: rootFor(mode), params: {} }] };
}

/**
 * The href of one screen, with [name] slots filled. expo-router's pathname is always rooted,
 * whatever form the destination was stored in, and never carries the search or hash.
 */
export function entryPathname(entry: NavEntry): string {
  let path = entry.destination.startsWith('/') ? entry.destination : `/${entry.destination}`;
  path = path.split('#')[0].split('?')[0];
  for (const [key, value] of Object.entries(entry.params)) path = path.replace(`[${key}]`, value);
  return path;
}

/** The href of the top screen. This is what usePathname returns. */
export function pathname(state: NavigationState): string {
  return entryPathname(top(state));
}

/**
 * One screen's pathname split the way expo-router's useSegments returns it: the file-route
 * pattern with its group directories, not the values. '/torrent/abc' -> ['torrent', '[id]'],
 * '/settings' -> ['(tabs)', 'settings'], and the tab index -> ['(tabs)'].
 */
export function entrySegments(entry: NavEntry): string[] {
  const path = entryPathname(entry);
  const destination = matchRoute(path)?.destination ?? routeFor(entry.destination);
  if (!destination) return path.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
  const parts = destination.file.replace(/^app\//, '').replace(/\.(tsx|ts|jsx|js)$/, '').split('/');
  if (parts[parts.length - 1] === 'index') parts.pop();
  return parts;
}

/** The segments of the top screen. This is what useSegments returns. */
export function segments(state: NavigationState): string[] {
  return entrySegments(top(state));
}

/** One path segment, decoded like a query value; a malformed escape stays as written. */
function decodeSegment(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The path's [name] values as written, ignoring a slot the destination left as its own placeholder. */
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
 * One screen's params: dynamic route values and query values together, as expo-router's
 * useLocalSearchParams returns them for that route. The entry's stored params win, as
 * expo-router's route.params do: resolveHref already let the path win over a same-named query
 * when the entry was made, and setParams writes here. A path value only fills a name the entry
 * does not store, and a stored value that is still the raw path segment becomes the decoded
 * one, because expo-router decodes a path segment before storing it. A query or setParams
 * value is already decoded and is kept exactly as stored.
 */
export function entryParams(entry: NavEntry): Record<string, string> {
  const params: Record<string, string> = { ...entry.params };
  for (const [name, value] of Object.entries(capturedParams(entryPathname(entry)))) {
    if (!(name in params) || params[name] === value) params[name] = decodeSegment(value);
  }
  return params;
}

/** The top screen's params. This is what useLocalSearchParams returns outside a screen. */
export function localParams(state: NavigationState): Record<string, string> {
  return entryParams(top(state));
}

/** Sets params on the top screen without moving the stack or changing the screen's identity. An undefined value clears the key. */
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
 * The stack slot a mounted screen belongs to: the entry it was mounted for. A screen mounts
 * when the host shows it, so its slot is the top entry at that moment. Entries only change at
 * the end of the stack, so the index does not move while the screen stays mounted.
 */
export interface ScreenSlot {
  /** The stack index at mount. */
  index: number;
  /** The destination the screen was mounted for. */
  destination: string;
  /** The entry at mount, kept for when the slot is later held by another destination. */
  entry: NavEntry;
}

/** The slot of a screen mounting now: it is the shown one, so the top entry is its own. */
export function mountSlot(state: NavigationState): ScreenSlot {
  const entry = top(state);
  return { index: state.stack.length - 1, destination: entry.destination, entry };
}

/**
 * The entry a slot shows: its own stack entry while that entry still holds the slot (the
 * same key, so setParams stays live and a replace does not), otherwise the entry it mounted
 * with.
 */
export function slotEntry(state: NavigationState, slot: ScreenSlot): NavEntry {
  const entry = state.stack[slot.index];
  return entry && sameEntry(entry, slot.entry) ? entry : slot.entry;
}

/**
 * Whether [entry] is the one a slot mounted for: the same key, or the same destination
 * when either entry has no key (one built by hand).
 */
function sameEntry(entry: NavEntry, mounted: NavEntry): boolean {
  const key = entry.key ?? 0;
  const mountedKey = mounted.key ?? 0;
  if (key !== 0 && mountedKey !== 0) return key === mountedKey;
  return entry.destination === mounted.destination;
}

/**
 * Whether a slot is the shown screen. A stack screen is shown only when it is the top entry
 * itself. A tab is shown by destination: the shell reads the shown tab from the pathname and
 * keeps every visited tab mounted, so the active tab is the one whose destination is on top.
 */
export function slotFocused(state: NavigationState, slot: ScreenSlot, tabIds: ReadonlySet<string>): boolean {
  const shown = slotEntry(state, slot);
  if (shown.destination !== top(state).destination) return false;
  return tabIds.has(slot.destination) || slot.index === state.stack.length - 1;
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
