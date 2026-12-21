#!/usr/bin/env node
// The differential contract between the navigation state machines: one fixed action script is
// run through the TypeScript machine (modules/maglev-engine/src/platform/navigationState.ts)
// and the state after every step is recorded in specs/expo-port/navigation-traces.json. The
// Kotlin port (NavigationState.kt) replays the same file in NavigationTraceTest.kt, so a change
// to one side that the other does not follow fails a step instead of drifting silently.
//
//   node scripts/gen-navigation-traces.js --write   regenerate the committed trace
//   node scripts/gen-navigation-traces.js --check   fail when the committed trace is stale
//
// scripts/test-navigation-state.js calls buildTrace() and compares it, so `npm test` covers it.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TRACE_FILE = path.join(ROOT, 'specs/expo-port/navigation-traces.json');

// The guard's route policy, the same shape the host passes: a small set is enough to reach
// every refusal (a main-only screen while onboarding, an onboarding-only one in main mode).
const RULES = { mainOnly: new Set(['/', '/settings']), onboardingOnly: new Set(['/onboarding']) };

// The action script. Each step runs on the state the step before it left, so the order is the
// scenario: it tours every action, both outcomes (done and refused), string hrefs with query
// and path params, object hrefs, tab presses and guard changes.
const SCRIPT = [
  // Push, replace and back over a tab screen and a nested one.
  { kind: 'push', href: '/settings' },
  { kind: 'push', href: '/settings/about' },
  { kind: 'push', href: '/settings/about?tab=licenses' },
  { kind: 'back' },
  { kind: 'replace', href: '/settings/about#top' },
  // A raw path resolves to its route pattern; query and path values both land in params.
  { kind: 'push', href: '/download/dl_abc' },
  { kind: 'push', href: '/download/dl_abc?tab=files&id=zzz' },
  { kind: 'push', href: '/torrent/a%20b?x=1' },
  { kind: 'push', href: '/download/a%2' },
  // A malformed UTF-8 escape is kept as written by decodeURIComponent; the port must too.
  { kind: 'push', href: '/download/a%FFb' },
  { kind: 'setParams', params: [['tab', 'network'], ['q', '1']] },
  { kind: 'setParams', params: [['tab', null]] },
  { kind: 'push', href: '/add-torrent?source=x%20y&from=share' },
  { kind: 'replace', href: '/torrent/abc123' },
  { kind: 'back' },
  // dismissTo pops to a screen already open, or replaces the top when it is not.
  { kind: 'dismissTo', href: '/settings' },
  { kind: 'dismissTo', href: '/search' },
  // The guard refuses; the refusal leaves the state untouched.
  { kind: 'push', href: '/onboarding' },
  // An object href fills the [name] slot from its params.
  { kind: 'push', destination: '/download/[id]', params: [['id', 'a']] },
  { kind: 'push', destination: '/download/[id]', params: [['id', 'b']] },
  { kind: 'back' },
  { kind: 'replace', destination: '/download/[id]', params: [['id', 'a']] },
  // Tabs: switching, a tab press (switch, then dismiss-to, as the shell does), and sync.
  { kind: 'switchTab', tab: '/search' },
  { kind: 'pressTab', tab: '/settings' },
  { kind: 'syncTab' },
  { kind: 'push', href: '/browser?url=https%3A%2F%2Fexample.com%2Fa%20b' },
  { kind: 'back' },
  // dismissAll and back at the root are refused.
  { kind: 'dismissAll' },
  { kind: 'dismissAll' },
  { kind: 'back' },
  // The guard changes: the stack restarts at that mode's root.
  { kind: 'setMode', mode: 'onboarding' },
  { kind: 'push', href: '/settings' },
  { kind: 'dismissTo', href: '/settings' },
  { kind: 'replace', href: '/settings' },
  { kind: 'push', href: '/onboarding' },
  { kind: 'pressTab', tab: '/search' },
  { kind: 'setMode', mode: 'unavailable' },
  { kind: 'push', href: '/' },
  { kind: 'push', href: '/engine-error' },
  { kind: 'setMode', mode: 'main' },
  // dismissTo takes the nearest occurrence of a screen that appears twice.
  { kind: 'push', href: '/settings' },
  { kind: 'push', href: '/settings/about' },
  { kind: 'push', href: '/search' },
  { kind: 'syncTab' },
  { kind: 'dismissTo', href: '/settings' },
  { kind: 'setParams', params: [['tab', 'network']] },
  { kind: 'setMode', mode: 'main' },
];

/** The object form of a params list: a null value clears the key, as setParams expects. */
function paramsObject(pairs) {
  const out = {};
  for (const [key, value] of pairs) out[key] = value === null ? undefined : value;
  return out;
}

/** One state as the trace records it: scalars, entries with ordered params, and the top selectors. */
function snapshot(nav, state) {
  return {
    mode: state.mode,
    tab: state.tab,
    nextKey: state.nextKey ?? null,
    stack: state.stack.map((entry) => ({
      destination: entry.destination,
      params: Object.entries(entry.params),
      key: entry.key ?? 0,
    })),
    pathname: nav.pathname(state),
    segments: nav.segments(state),
    localParams: Object.entries(nav.localParams(state)),
  };
}

/** Runs the script through the TS machine and returns the trace object (no file access). */
async function buildTrace() {
  const nav = await import(path.join(ROOT, 'modules/maglev-engine/src/platform/navigationState.ts'));
  const { resolveHref } = await import(path.join(ROOT, 'modules/maglev-engine/src/platform/nav.ts'));
  const { ROUTE_DESTINATIONS } = await import(
    path.join(ROOT, 'modules/maglev-engine/src/platform/routeRegistry.generated.ts')
  );
  const tabIds = nav.tabDestinations(ROUTE_DESTINATIONS).map((tab) => tab.id);
  const initial = nav.initNavigation();
  let state = initial;
  const steps = [];
  for (const action of SCRIPT) {
    let next;
    switch (action.kind) {
      case 'push':
      case 'replace':
      case 'dismissTo': {
        const { id, params } =
          action.href !== undefined
            ? resolveHref(action.href)
            : resolveHref({ pathname: action.destination, params: paramsObject(action.params ?? []) });
        next = nav[action.kind](state, RULES, id, params);
        break;
      }
      case 'back':
        next = nav.back(state);
        break;
      case 'dismissAll':
        next = nav.dismissAll(state);
        break;
      case 'setParams':
        next = nav.setParams(state, paramsObject(action.params));
        break;
      case 'switchTab':
        next = nav.switchTab(state, action.tab);
        break;
      case 'pressTab':
        next = nav.dismissTo(nav.switchTab(state, action.tab), RULES, action.tab);
        break;
      case 'syncTab':
        next = nav.syncTab(state, new Set(tabIds));
        break;
      case 'setMode':
        next = nav.setMode(state, action.mode);
        break;
      default:
        throw new Error(`unknown action ${action.kind}`);
    }
    const refused = next === null;
    if (!refused) state = next;
    steps.push({ action, refused, state: snapshot(nav, state) });
  }
  return {
    about: {
      what: 'A deterministic action script run through the TypeScript navigation state machine, with the state after every step. The Kotlin port must replay the same actions from the same initial state and match every field after every step.',
      regenerate: 'node scripts/gen-navigation-traces.js --write',
      checkedBy: 'node scripts/test-navigation-state.js (fails with "regenerate" when this file is stale)',
      replayedBy:
        'modules/maglev-engine/android/src/test/java/com/maglev/engine/platform/navigation/NavigationTraceTest.kt',
      fields:
        'mode and tab are strings; stack entries keep params as [key, value] pairs in insertion order and key is the entry identity; nextKey is the identity counter; pathname, segments and localParams are read off the top entry.',
    },
    rules: { mainOnly: [...RULES.mainOnly], onboardingOnly: [...RULES.onboardingOnly] },
    tabIds,
    initial: snapshot(nav, initial),
    steps,
  };
}

/** The TLA model's rules, read off the trace: the stack is never empty and the top is never blocked. */
function assertInvariants(trace) {
  const rules = {
    mainOnly: new Set(trace.rules.mainOnly),
    onboardingOnly: new Set(trace.rules.onboardingOnly),
  };
  trace.steps.forEach((step, i) => {
    const where = `step ${i} (${step.action.kind})`;
    const { stack, mode } = step.state;
    if (stack.length === 0) throw new Error(`${where}: the stack is empty`);
    const top = stack[stack.length - 1].destination;
    const blocked = mode === 'main' ? rules.onboardingOnly : rules.mainOnly;
    if (blocked.has(top)) throw new Error(`${where}: ${mode} mode shows a blocked screen ${top}`);
  });
}

function renderTrace(trace) {
  return `${JSON.stringify(trace, null, 2)}\n`;
}

async function main() {
  const trace = await buildTrace();
  assertInvariants(trace);
  const text = renderTrace(trace);
  if (process.argv.includes('--write')) {
    fs.writeFileSync(TRACE_FILE, text);
    console.log(`wrote ${path.relative(ROOT, TRACE_FILE)} (${trace.steps.length} steps)`);
    return;
  }
  const committed = fs.existsSync(TRACE_FILE) ? fs.readFileSync(TRACE_FILE, 'utf8') : '';
  if (committed !== text) {
    console.error('navigation trace is stale: regenerate with `node scripts/gen-navigation-traces.js --write`');
    process.exit(1);
  }
  console.log(`navigation trace is current (${trace.steps.length} steps)`);
}

if (require.main === module) {
  main();
}

module.exports = { buildTrace, assertInvariants, renderTrace, TRACE_FILE };
