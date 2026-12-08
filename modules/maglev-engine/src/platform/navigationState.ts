/**
 * The navigation host's state, mirroring specs/expo-port/Navigation.tla and the Kotlin
 * NavigationState. Pure: no React, no native call, so it is tested under node.
 */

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
