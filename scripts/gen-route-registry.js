#!/usr/bin/env node
// Builds the route registry the Kotlin navigation host will mirror.
//
// Reads every file route under app/ (expo-router's file-based routes) and writes one
// destination for each, so the TS navigation facade and the native graph can never drift
// from the screens that exist. Run: node scripts/gen-route-registry.js
//
// Rules mirrored from expo-router:
//   - a group segment such as (tabs) is not part of the href;
//   - index.tsx is the route of its folder;
//   - [id] is a dynamic segment and [...rest] a catch-all;
//   - _layout.tsx describes the shell, not a destination;
//   - +native-intent.tsx is not a screen either, but it is listed as 'special'.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'app');
const OUT = path.join(ROOT, 'modules/maglev-engine/src/platform/routeRegistry.generated.ts');
const KOTLIN_OUT = path.join(
  ROOT,
  'modules/maglev-engine/android/src/main/java/com/maglev/engine/platform/navigation/RouteRegistry.kt',
);
const SCREENS_OUT = path.join(ROOT, 'modules/maglev-engine/src/platform/screenRegistry.generated.ts');
const CHAINS_OUT = path.join(ROOT, 'modules/maglev-engine/src/platform/routeChains.generated.ts');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

/** One destination per route file, sorted by href. Exported so the check uses the same rule. */
function collectRoutes(appDir = APP) {
  const routes = [];
  for (const file of walk(appDir)) {
    const name = path.basename(file);
    if (name === '_layout.tsx') continue;
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    let segments = path
      .relative(appDir, file)
      .split(path.sep)
      .slice(0, -1)
      .concat(name.replace(/\.tsx$/, ''))
      .filter((s) => !/^\(.*\)$/.test(s));
    const special = segments.length === 1 && segments[0].startsWith('+');
    if (!special && segments[segments.length - 1] === 'index') segments = segments.slice(0, -1);
    const params = segments
      .filter((s) => /^\[.*\]$/.test(s))
      .map((s) => s.slice(1, -1).replace(/^\.\.\./, ''));
    routes.push({
      id: segments.length ? `/${segments.join('/')}` : '/',
      file: rel,
      params,
      kind: special ? 'special' : 'screen',
    });
  }
  return routes.sort((a, b) => (a.id === b.id ? a.file.localeCompare(b.file) : a.id.localeCompare(b.id)));
}

function render(routes) {
  const rows = routes
    .map((r) => `  { id: ${JSON.stringify(r.id)}, file: ${JSON.stringify(r.file)}, params: ${JSON.stringify(r.params)}, kind: ${JSON.stringify(r.kind)} },`)
    .join('\n');
  return `// generated — run node scripts/gen-route-registry.js
/* eslint-disable */
/** One expo-router file route and the destination the Kotlin navigation graph gives it. */
export interface RouteDestination {
  /** The href, with group segments such as (tabs) removed. Dynamic parts stay as [name]. */
  id: string;
  /** The file that defines it, relative to the repository root. */
  file: string;
  /** Dynamic segment names, in order ([] when the route has none). */
  params: string[];
  /** 'screen' is a page; 'special' is a non-screen entry such as +native-intent. */
  kind: 'screen' | 'special';
}

export const ROUTE_DESTINATIONS: RouteDestination[] = [
${rows}
];
`;
}

function renderKotlin(routes) {
  const rows = routes
    .map((r) => {
      const params = r.params.length ? `listOf(${r.params.map((p) => JSON.stringify(p)).join(', ')})` : 'emptyList()';
      return `        Destination(${JSON.stringify(r.id)}, ${JSON.stringify(r.file)}, ${params}, ${JSON.stringify(r.kind)}),`;
    })
    .join('\n');
  return `// generated — run node scripts/gen-route-registry.js
package com.maglev.engine.platform.navigation

/** One expo-router file route and the destination the navigation host gives it. */
internal data class Destination(
    val id: String,
    val file: String,
    val params: List<String>,
    val kind: String,
)

internal val DESTINATIONS: List<Destination> = listOf(
${rows}
)
`;
}

function renderScreens(routes) {
  const fromDir = 'modules/maglev-engine/src/platform';
  const rows = routes
    .filter((r) => r.kind === 'screen')
    .map((r) => {
      let rel = path.posix.relative(fromDir, r.file);
      if (!rel.startsWith('.')) rel = `./${rel}`;
      return `  ${JSON.stringify(r.id)}: () => require('${rel}').default,`;
    })
    .join('\n');
  return `// generated — run node scripts/gen-route-registry.js
/* eslint-disable */
/**
 * Lazy screen loaders by destination id. A function, not an import: a screen is loaded only
 * when it is shown, and the cycle screen -> navigation facade -> registry never closes.
 */
export type ScreenLoader = () => unknown;

export const SCREEN_LOADERS: Record<string, ScreenLoader> = {
${rows}
};
`;
}

function renderChains(routes) {
  const fromDir = 'modules/maglev-engine/src/platform';
  const requirePath = (file) => {
    let rel = path.posix.relative(fromDir, file);
    if (!rel.startsWith('.')) rel = `./${rel}`;
    return rel;
  };
  const rows = routes
    .map((r) => {
      const parts = r.file.split('/');
      const chain = ['app/_layout.tsx'];
      for (let i = 1; i < parts.length - 1; i++) {
        const layout = parts.slice(0, i + 1).join('/') + '/_layout.tsx';
        if (fs.existsSync(path.join(ROOT, layout))) chain.push(layout);
      }
      chain.push(r.file);
      const loaders = chain.map((file) => `    () => require('${requirePath(file)}').default,`).join('\n');
      return `  ${JSON.stringify(r.id)}: [\n${loaders}\n  ],`;
    })
    .join('\n');
  return `// generated — run node scripts/gen-route-registry.js
/* eslint-disable */
/**
 * The element chain for each destination: every layout from the app root down, then the
 * screen. The host renders index 0; each layout's <Stack>/<Tabs> renders the next through
 * <Outlet>, so nested layouts (the tab shell inside the root stack) come out in order.
 * Each entry is a lazy loader, so nothing loads until it is shown.
 */
export const ROUTE_CHAINS: Record<string, Array<() => unknown>> = {
${rows}
};
`;
}

if (require.main === module) {
  const routes = collectRoutes();
  fs.writeFileSync(OUT, render(routes));
  fs.writeFileSync(KOTLIN_OUT, renderKotlin(routes));
  fs.writeFileSync(SCREENS_OUT, renderScreens(routes));
  fs.writeFileSync(CHAINS_OUT, renderChains(routes));
  console.log(
    `route registry: ${routes.length} destinations written to ${path.relative(ROOT, OUT)}, ${path.relative(ROOT, KOTLIN_OUT)}, ${path.relative(ROOT, SCREENS_OUT)} and ${path.relative(ROOT, CHAINS_OUT)}`,
  );
}

module.exports = { collectRoutes, render, renderKotlin, renderScreens, renderChains, OUT, KOTLIN_OUT, SCREENS_OUT, CHAINS_OUT };
