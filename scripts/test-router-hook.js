#!/usr/bin/env node
// The global `router` exported by expo-router throws "The imperative router is unavailable before the first render
// has finished" while its bridge is unbound. This crashed once on a cold-start tap in Settings.
// Screens and components must use the useRouter() hook, which is bound to the mounted navigator.
//
// It also checks the host's own router parity: the provider binds the imperative router, useFocusEffect
// re-runs when the caller's callback identity changes, navigate updates/jumps instead of pushing, and two
// calls in one handler both land. Retained screens (kept below the top, or a visited tab behind another)
// keep their own route context and blur while hidden, and a tab press moves the state's tab with the stack.
// navigation.tsx needs JSX and hooks, so it is transpiled with TypeScript and run against a small hook
// harness here; the pure decisions run for real.
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []);

let failed = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` (${detail})` : ''}`);
  }
}

// ---- every screen uses useRouter(), never the global --------------------------
const bad = ['app', 'components'].flatMap(walk).filter((f) =>
  /import\s*\{[^}]*\brouter\b[^}]*\}\s*from\s*['"]expo-router['"]/.test(fs.readFileSync(path.join(root, f), 'utf8')));
check('no screen imports the global expo-router router', bad.length === 0, bad.join(', '));

// ---- the host's router hooks, against a hook harness -------------------------
const navFile = path.join(root, 'modules/maglev-engine/src/platform/navigation.tsx');

/**
 * A minimal hook runtime. useRef is the only hook with per-instance memory, so each
 * simulated component instance is a dispatcher with its own slots; begin() starts one of
 * that instance's renders, the way React reuses a component's hook state on every render.
 */
function reactHarness() {
  const effects = [];
  const contexts = [];
  let hooks = null;
  const instance = () => {
    const refs = [];
    let slot = 0;
    const dispatcher = {
      begin() {
        slot = 0;
        hooks = dispatcher;
      },
      useRef(value) {
        const index = slot++;
        if (!(index in refs)) refs[index] = { current: value };
        return refs[index];
      },
    };
    return dispatcher;
  };
  const jsxRuntime = {
    Fragment: Symbol('Fragment'),
    jsx: (type, props) => ({ type, props }),
    jsxs: (type, props) => ({ type, props }),
  };
  const react = {
    effects,
    contexts,
    instance,
    createContext(defaultValue) {
      const context = { defaultValue, provided: undefined };
      contexts.push(context);
      return context;
    },
    useContext(context) {
      return context.provided === undefined ? context.defaultValue : context.provided;
    },
    useCallback(fn) {
      return fn;
    },
    useMemo(fn) {
      return fn();
    },
    useRef(value) {
      return hooks ? hooks.useRef(value) : { current: value };
    },
    useState(value) {
      return [typeof value === 'function' ? value() : value, () => {}];
    },
    useEffect(fn, deps) {
      effects.push({ fn, deps });
    },
  };
  return { react, jsxRuntime };
}

const realRequire = require;
const { react, jsxRuntime } = reactHarness();
const source = fs.readFileSync(navFile, 'utf8');
const { outputText } = ts.transpileModule(source, {
  fileName: navFile,
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.ReactJSX,
    esModuleInterop: true,
  },
});
const loaded = { exports: {} };
const requireFromHost = (id) => {
  if (id === 'react') return react;
  if (id === 'react/jsx-runtime') return jsxRuntime;
  if (id === 'react-native') return { Pressable: 'Pressable', Text: 'Text', View: 'View' };
  if (id.startsWith('.')) return realRequire(path.resolve(path.dirname(navFile), id));
  return realRequire(id);
};
new Function('require', 'module', 'exports', outputText)(requireFromHost, loaded, loaded.exports);
const host = loaded.exports;
const nav = realRequire(path.join(root, 'modules/maglev-engine/src/platform/navigationState.ts'));
const rules = { mainOnly: new Set(), onboardingOnly: new Set(['/onboarding']) };
const tabs = new Set(['/', '/search', '/settings']);
const start = nav.initNavigation();
const twoDeep = { ...start, stack: [...start.stack, { destination: '/settings/about', params: {} }], tab: '/settings' };

// The provider owns the host lifecycle, so it must render the binding itself.
const tree = host.NavigationProvider({ rules, initial: twoDeep, children: null });
const children = Array.isArray(tree.props.children) ? tree.props.children : [tree.props.children];
const binding = children.find((child) => child && typeof child.type === 'function' && child.type.name === 'RouterBinding');
check('NavigationProvider renders the router binding', Boolean(binding));

// A tab press (dismissTo of the tab) moves the state's tab with the stack, so pathname, tab and stack agree.
const provider = tree.props.value;
provider.apply((state) => nav.dismissTo(state, rules, '/settings'));
check(
  'a tab press moves the tab state with the stack',
  nav.top(provider.current()).destination === '/settings' && provider.current().tab === '/settings',
  JSON.stringify(provider.current()),
);
provider.apply((state) => nav.dismissTo(state, rules, '/settings/about'));
check(
  'a plain screen leaves the tab state alone',
  nav.top(provider.current()).destination === '/settings/about' && provider.current().tab === '/settings',
  JSON.stringify(provider.current()),
);

// navigate is not a push.
const onSettings = { mode: 'main', stack: [{ destination: '/settings', params: {} }], tab: '/settings' };
const samePage = host.navigateState(onSettings, rules, '/settings');
check('navigate to the current page updates it in place', samePage.stack.length === 1 && samePage.stack[0].destination === '/settings');
const withParam = host.navigateState(onSettings, rules, { pathname: '/settings', params: { section: 'browser' } });
check('navigate to the current page keeps the new params', withParam.stack.length === 1 && withParam.stack[0].params.section === 'browser');
const onRoot = { mode: 'main', stack: [{ destination: '/', params: {} }], tab: '/' };
const toTab = host.navigateState(onRoot, rules, '/search');
check('navigate to a tab switches the tab instead of stacking it', toTab.tab === '/search' && toTab.stack.length === 1 && toTab.stack[0].destination === '/search');
const toScreen = host.navigateState(onRoot, rules, '/torrent/abc');
check('navigate to a plain screen still pushes', toScreen.stack.length === 2 && toScreen.stack[1].destination === '/torrent/[id]' && toScreen.stack[1].params.id === 'abc');
const guarded = { mainOnly: new Set(), onboardingOnly: new Set(['/settings']) };
check('navigate keeps the guard', host.navigateState(onRoot, guarded, '/settings') === null);

// Two calls in one handler both land: apply is a queue over the latest state, not an overwrite.
let cell = twoDeep;
const context = react.contexts[0];
context.provided = {
  state: cell,
  rules,
  apply(update) {
    cell = host.resolveUpdate(cell, update);
  },
  current() {
    return cell;
  },
};
const router = host.useRouter();
check('canDismiss reads the current stack', router.canDismiss() === true);
if (router.canDismiss()) router.dismissAll();
router.navigate('/feeds');
check('dismissAll then navigate both land', cell.stack.length === 1 && cell.stack[0].destination === '/feeds' && cell.tab === '/feeds', JSON.stringify(cell));
cell = twoDeep;
router.dismissAll();
router.navigate('/torrent/abc');
check('dismissAll then a push both land', cell.stack.length === 2 && cell.stack[0].destination === '/' && cell.stack[1].destination === '/torrent/[id]' && cell.stack[1].params.id === 'abc', JSON.stringify(cell));
cell = twoDeep;
router.dismissAll();
check('canDismiss sees the queued dismiss, not the old render', router.canDismiss() === false);
cell = twoDeep;
router.navigate('/settings/about');
check('navigate through the router updates the current page', cell.stack.length === 2, JSON.stringify(cell));

// The exported router works only while the binding is mounted.
cell = twoDeep;
check('the imperative router is unbound before the host renders', host.router.canGoBack() === false);
host.useBindRouter();
const bindRun = react.effects.at(-1);
const unbind = bindRun.fn();
check('the imperative router is bound while the host is mounted', host.router.canGoBack() === true);
unbind();
check('the imperative router unbinds with the host', host.router.canGoBack() === false);

// ---- retained screens: own route context, real focus, tab state -------------
// The host keeps a screen mounted below the top and a visited tab mounted behind
// another, so hooks must read the entry their screen was mounted for, not the global top.
const stateAt = (entries, tab = '/') => ({
  mode: 'main',
  stack: entries.map(([destination, params]) => ({ destination, params: params ?? {} })),
  tab,
});
// Each screen reads the same live provider state, exactly like the retained tree does.
const show = (state) => {
  context.provided = { state, rules, apply() {}, current: () => state };
  return state;
};
show(stateAt([['/download/[id]', { id: 'a' }]]));

// One simulated instance per mounted screen: its useRef slots survive its own renders.
const screenA = react.instance();
const readA = () => {
  screenA.begin();
  return {
    focused: host.useIsFocused(),
    pathname: host.usePathname(),
    segments: host.useSegments().join(),
    local: host.useLocalSearchParams().id,
    global: host.useGlobalSearchParams().id,
  };
};
let a = readA();
check('a mounted screen is focused and reads its route', a.focused === true && a.pathname === '/download/a' && a.segments === 'download,[id]' && a.local === 'a' && a.global === 'a', JSON.stringify(a));
show(stateAt([['/download/[id]', { id: 'a' }], ['/download/[id]', { id: 'b' }]]));
a = readA();
check('a retained screen under the top is not focused', a.focused === false);
check('a retained screen keeps its own local params', a.local === 'a', JSON.stringify(a));
check('the pathname stays global, as expo-router defines it', a.pathname === '/download/b');
check('global params follow the top route', a.global === 'b');
const screenB = react.instance();
screenB.begin();
const bLocal = host.useLocalSearchParams().id;
check('the screen on top reads its own params', bLocal === 'b');
show(stateAt([['/download/[id]', { id: 'a' }]]));
a = readA();
check('the screen is focused again after back', a.focused === true && a.local === 'a');

// A tab stays mounted while another is shown: it blurs and returns by destination.
const tabScreen = react.instance();
const readTab = () => {
  tabScreen.begin();
  return host.useIsFocused();
};
show(stateAt([['/search']], '/search'));
check('a tab is focused when it is shown', readTab() === true);
show(stateAt([['/settings']], '/settings'));
check('a hidden tab is not focused', readTab() === false);
show(stateAt([['/search'], ['/settings/about']], '/search'));
check('a tab under a stack screen is not focused', readTab() === false);
show(stateAt([['/search']], '/search'));
check('a returning tab is focused again', readTab() === true);

// useFocusEffect runs while focused, cleans up on blur, and re-runs on return.
const focusHook = react.instance();
let runs = 0;
let cleanups = 0;
const focusEffect = () => {
  runs++;
  return () => {
    cleanups++;
  };
};
const renderFocus = (state) => {
  context.provided = { state, rules, apply() {}, current: () => state };
  react.effects.length = 0;
  focusHook.begin();
  host.useFocusEffect(focusEffect);
  return react.effects.at(-1);
};
let focusRun = renderFocus(stateAt([['/settings']]));
check('useFocusEffect depends on the callback and the focus', focusRun.deps.length === 2 && focusRun.deps[0] === focusEffect && focusRun.deps[1] === true);
const focusCleanup = focusRun.fn();
check('a focused screen runs its focus effect', runs === 1);
focusRun = renderFocus(stateAt([['/settings'], ['/settings/about']]));
check('a screen below the top renders its effect blurred', focusRun.deps[1] === false);
focusCleanup();
check('the blur cleanup is the one React runs', cleanups === 1);
check('a blurred screen does not run its focus effect', focusRun.fn() === undefined && runs === 1);
focusRun = renderFocus(stateAt([['/settings']]));
focusRun.fn();
check('returning to the screen re-runs the focus effect', runs === 2);

// A layout is not a stack entry: it stays focused while any descendant is shown.
// Contexts are created in source order: Navigation, ScreenSlot, LayoutFocus.
const screenSlotContext = react.contexts[1];
const layoutFocusContext = react.contexts[2];
const layoutProbe = react.instance();
layoutFocusContext.provided = true;
show(stateAt([['/search']], '/search'));
layoutProbe.begin();
check('a layout stays focused while a descendant is shown', host.useIsFocused() === true);
layoutFocusContext.provided = false;
layoutProbe.begin();
check('a layout blurs when it is not on the shown route', host.useIsFocused() === false);
layoutFocusContext.provided = undefined;

// A child mounting inside a hidden retained screen inherits that screen's slot, not the top.
screenSlotContext.provided = { index: 0, destination: '/download/[id]', entry: { destination: '/download/[id]', params: { id: 'a' } } };
show(stateAt([['/download/[id]', { id: 'a' }], ['/download/[id]', { id: 'b' }]]));
const childProbe = react.instance();
childProbe.begin();
check('a child in a hidden retained screen is not focused', host.useIsFocused() === false);
childProbe.begin();
check('a child in a hidden retained screen reads its own params', host.useLocalSearchParams().id === 'a');
screenSlotContext.provided = undefined;

if (failed) {
  console.error(`\n${failed} router hook check(s) failed`);
  process.exit(1);
}
console.log('\nall router hook checks passed');
