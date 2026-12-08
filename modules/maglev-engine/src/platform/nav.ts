/**
 * The navigation facade's data: the route registry (generated from app/) and the Href shape
 * that replaces expo-router's. Screens import Href and the helpers here; the Kotlin
 * navigation host receives the same destination ids.
 *
 * Registry: routeRegistry.generated.ts, rebuilt by scripts/gen-route-registry.js.
 */
import { ROUTE_DESTINATIONS, type RouteDestination } from './routeRegistry.generated.ts';

export type { RouteDestination };
export { ROUTE_DESTINATIONS };

/** Every destination, by id. */
export const ROUTE_BY_ID: ReadonlyMap<string, RouteDestination> = new Map(
  ROUTE_DESTINATIONS.map((route) => [route.id, route]),
);

export function routeFor(id: string): RouteDestination | undefined {
  return ROUTE_BY_ID.get(id);
}

/**
 * What expo-router called an Href: a path, or a path plus params. Kept as the same union so a
 * call site such as router.push({ pathname: '/add-torrent', params: { source } }) still reads
 * the same after the port.
 */
export type Href = string | { pathname: string; params?: Record<string, string | number | undefined> };

/** Splits an Href into the destination id and its params, filling [name] slots from params. */
export function resolveHref(href: Href): { id: string; params: Record<string, string> } {
  if (typeof href === 'string') return { id: href, params: {} };
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(href.params ?? {})) {
    if (value !== undefined) params[key] = String(value);
  }
  let id = href.pathname;
  for (const [key, value] of Object.entries(params)) {
    id = id.replace(`[${key}]`, value).replace(`[...${key}]`, value);
  }
  return { id, params };
}

/**
 * The screen a path lands on, with the values its [name] segments captured. Query and fragment
 * are ignored, and a trailing slash does not matter. Returns null when no screen matches.
 * The Kotlin side (RouteMatcher.kt) follows the same rule.
 */
export function matchRoute(path: string): { destination: RouteDestination; params: Record<string, string> } | null {
  const clean = path.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
  const parts = clean === '/' ? [] : clean.replace(/^\/+|\/+$/g, '').split('/');
  for (const destination of ROUTE_DESTINATIONS) {
    if (destination.kind !== 'screen') continue;
    const pattern = destination.id === '/' ? [] : destination.id.replace(/^\/+|\/+$/g, '').split('/');
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < pattern.length; i++) {
      const segment = pattern[i];
      if (segment.startsWith('[') && segment.endsWith(']')) params[segment.slice(1, -1)] = parts[i];
      else if (segment !== parts[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return { destination, params };
  }
  return null;
}
