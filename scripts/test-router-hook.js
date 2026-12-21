#!/usr/bin/env node
// The global `router` exported by expo-router throws "The imperative router is unavailable before the first render
// has finished" while its bridge is unbound. This crashed once on a cold-start tap in Settings.
// Screens and components must use the useRouter() hook, which is bound to the mounted navigator.
//
// It also checks the host's own router parity: the provider binds the imperative router, useFocusEffect
// re-runs when the caller's callback identity changes, navigate updates/jumps instead of pushing, and two
// calls in one handler both land. Retained screens (kept below the top, or a visited tab behind another)
// keep their own route context and blur while hidden, and a tab press moves the state's tab with the stack.
// Hardware Back is the host's fallback: after any screen handler (the host registers first, so it runs
// last), it pops, returns to Transfers, then lets Android leave the app.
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
    jsx: (type, props, key) => (key === undefined ? { type, props } : { type, props, key }),
    jsxs: (type, props, key) => (key === undefined ? { type, props } : { type, props, key }),
  };
  const react = {
    effects,
    contexts,
    instance,
    Activity: 'Activity',
    Fragment: jsxRuntime.Fragment,
    Children: {
      forEach(children, fn) {
        const visit = (node) => {
          if (Array.isArray(node)) node.forEach(visit);
          else if (node !== null && node !== undefined && node !== false) fn(node);
        };
        visit(children);
      },
    },
    isValidElement(value) {
      return Boolean(value) && typeof value === 'object' && 'type' in value && 'props' in value;
    },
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

// React Native's BackHandler: listeners are called last-registered-first, and the
// first one that returns true stops the press. The host registers before the screens.
const backListeners = [];
const BackHandler = {
  addEventListener(_event, handler) {
    backListeners.push(handler);
    return {
      remove() {
        const index = backListeners.indexOf(handler);
        if (index >= 0) backListeners.splice(index, 1);
      },
    };
  },
  dispatchBack() {
    for (let i = backListeners.length - 1; i >= 0; i--) if (backListeners[i]()) return true;
    return false;
  },
};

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
  if (id === 'react-native') return { BackHandler, Pressable: 'Pressable', Text: 'Text', View: 'View' };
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
const deep = { mode: 'main', stack: [{ destination: '/', params: {} }, { destination: '/settings', params: {} }, { destination: '/settings/about', params: {} }], tab: '/settings' };
const unwound = host.navigateState(deep, rules, '/settings');
check(
  'navigate unwinds to a screen already in the stack',
  unwound.stack.length === 2 && unwound.stack[1].destination === '/settings',
  JSON.stringify(unwound.stack.map((entry) => entry.destination)),
);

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

// ---- hardware Back: the host's fallback -------------------------------------
// The host renders its back guard before the screens (first child), and React Native
// calls listeners last-registered-first: a screen that registers later wins, and its
// true stops the press before the host sees it.
const childrenNow = Array.isArray(tree.props.children) ? tree.props.children : [tree.props.children];
const backGuard = childrenNow.find((child) => child && typeof child.type === 'function' && child.type.name === 'BackGuard');
check('NavigationProvider renders the back guard first, before the screens', childrenNow.indexOf(backGuard) === 0);
const backInstance = react.instance();
backInstance.begin();
context.provided = tree.props.value;
backGuard.type();
const backRun = react.effects.at(-1);
const backCleanup = backRun.fn();
check('the host registers one hardware back listener', backListeners.length === 1);

// Popping the stack comes first.
provider.apply({ mode: 'main', stack: [{ destination: '/', params: {} }, { destination: '/settings/about', params: {} }], tab: '/' });
check(
  'back pops a pushed screen',
  BackHandler.dispatchBack() === true && provider.current().stack.length === 1 && nav.top(provider.current()).destination === '/',
  JSON.stringify(provider.current()),
);
// At a tab root other than Transfers, Back returns to Transfers (Issue #77).
provider.apply({ mode: 'main', stack: [{ destination: '/search', params: {} }], tab: '/search' });
check(
  'back on another tab goes to Transfers',
  BackHandler.dispatchBack() === true && nav.top(provider.current()).destination === '/' && provider.current().tab === '/',
  JSON.stringify(provider.current()),
);
// On the Transfers root, and on the onboarding root, the host declines and Android decides.
provider.apply({ mode: 'main', stack: [{ destination: '/', params: {} }], tab: '/' });
check('back on Transfers falls through to Android', BackHandler.dispatchBack() === false && provider.current().stack.length === 1);
provider.apply({ mode: 'onboarding', stack: [{ destination: '/onboarding', params: {} }], tab: '/' });
check('back on the onboarding root falls through to its screen and Android', BackHandler.dispatchBack() === false);

// A screen's handler registered later runs first; when it returns true the host does not also pop.
provider.apply({ mode: 'main', stack: [{ destination: '/', params: {} }, { destination: '/settings/about', params: {} }], tab: '/' });
let screenRuns = 0;
const screenSub = BackHandler.addEventListener('hardwareBackPress', () => {
  screenRuns++;
  return true;
});
check(
  'a screen that registers later wins and the host does not also pop',
  BackHandler.dispatchBack() === true && screenRuns === 1 && provider.current().stack.length === 2,
  JSON.stringify(provider.current()),
);
screenSub.remove();
const passSub = BackHandler.addEventListener('hardwareBackPress', () => false);
check('the host handles the press when the screen passes', BackHandler.dispatchBack() === true && provider.current().stack.length === 1);
passSub.remove();
backCleanup();
check('the host removes its listener on unmount', backListeners.length === 0);

// ---- retained screens: own route context, real focus, tab state -------------
// The host keeps a screen mounted below the top and a visited tab mounted behind
// another, so hooks must read the entry their screen was mounted for, not the global top.
const stateAt = (entries, tab = '/') => ({
  mode: 'main',
  stack: entries.map(([destination, params, key]) => ({ destination, params: params ?? {}, ...(key === undefined ? {} : { key }) })),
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

// ---- the Stack and Tabs layouts ---------------------------------------------
// router.tsx needs JSX too. Its chains and the navigation hooks it imports are stubbed, so the
// test sees the layout tree itself: which entries stay mounted, in what order, with which slot,
// and whether a layout is focused. The pure state rules are tested for real above.
const routerFile = path.join(root, 'modules/maglev-engine/src/platform/router.tsx');
const FakeRoot = () => null;
const FakeTabs = () => null;
const FakeTransfers = () => null;
const FakeSearch = () => null;
const FakeDownload = () => null;
const FakeTorrent = () => null;
const FakeAbout = () => null;
const FAKE_CHAINS = {
  '/': [() => FakeRoot, () => FakeTabs, () => FakeTransfers],
  '/search': [() => FakeRoot, () => FakeTabs, () => FakeSearch],
  '/download/[id]': [() => FakeRoot, () => FakeDownload],
  '/torrent/[id]': [() => FakeRoot, () => FakeTorrent],
  '/settings/about': [() => FakeRoot, () => FakeAbout],
};
const routerNow = { state: nav.initNavigation(), pathname: '/' };
const routerCalls = [];
const routerStub = {
  push: (href) => routerCalls.push(['push', href]),
  replace: (href) => routerCalls.push(['replace', href]),
  navigate: (href) => routerCalls.push(['navigate', href]),
  back: () => routerCalls.push(['back']),
  dismissTo: (href) => routerCalls.push(['dismissTo', href]),
  dismissAll: () => routerCalls.push(['dismissAll']),
  setParams: (params) => routerCalls.push(['setParams', params]),
  canGoBack: () => routerNow.state.stack.length > 1,
  canDismiss: () => routerNow.state.stack.length > 1,
};
const navigationStub = {
  NavigationProvider: ({ children }) => children,
  router: routerStub,
  useFocusEffect: () => {},
  useGlobalSearchParams: () => ({}),
  useIsFocused: () => true,
  useLocalSearchParams: () => ({}),
  usePathname: () => routerNow.pathname,
  useRouter: () => routerStub,
  useSegments: () => [],
  useNavigationState: () => routerNow.state,
  ScreenSlotScope: ({ slot, children }) => ({ type: 'ScreenSlotScope', props: { slot, children } }),
  LayoutFocusScope: ({ focused, children }) => ({ type: 'LayoutFocusScope', props: { focused, children } }),
};
const contextMark = react.contexts.length;
const requireForRouter = (id) => {
  if (id === 'react') return react;
  if (id === 'react/jsx-runtime') return jsxRuntime;
  if (id === 'react-native') return { Pressable: 'Pressable', Text: 'Text', View: 'View', StyleSheet: { create: (styles) => styles } };
  if (id === './routeChains.generated.ts') return { ROUTE_CHAINS: FAKE_CHAINS };
  if (id === './navigation.tsx') return navigationStub;
  if (id.startsWith('.')) return realRequire(path.resolve(path.dirname(routerFile), id));
  return realRequire(id);
};
const routerSource = fs.readFileSync(routerFile, 'utf8');
const routerJs = ts.transpileModule(routerSource, {
  fileName: routerFile,
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    jsx: ts.JsxEmit.ReactJSX,
    esModuleInterop: true,
  },
}).outputText;
const routerLoaded = { exports: {} };
new Function('require', 'module', 'exports', routerJs)(requireForRouter, routerLoaded, routerLoaded.exports);
const layout = routerLoaded.exports;
// router.tsx creates one context at load: the chain context a layout renders into.
const chainContext = react.contexts[contextMark];
const renderStack = (state, children = []) => {
  routerNow.state = state;
  routerNow.pathname = nav.pathname(state);
  chainContext.provided = { chain: [], index: 0 };
  return layout.Stack({ children });
};
const stackViews = (tree) => {
  const children = tree.props.children;
  return (Array.isArray(children) ? children : [children]).filter(Boolean);
};
const scopeOf = (view) => view.props.children;
const stateOf = (...entries) => stateAt(entries);

// Same route, two entries: two instances with their own slots, in stack order.
let views = stackViews(renderStack(stateOf(['/download/[id]', { id: 'a' }], ['/download/[id]', { id: 'b' }])));
check(
  'two entries of one route are two retained screens',
  views.length === 2 &&
    views[0].props.style.display === 'none' &&
    views[1].props.style.flex === 1 &&
    scopeOf(views[0]).props.slot.entry.params.id === 'a' &&
    scopeOf(views[1]).props.slot.entry.params.id === 'b',
  views.length,
);
check(
  'a retained stack screen is hidden but not frozen',
  views.every((view) => view.props.children.type !== 'Activity'),
);
const firstKey = views[0].key;
const secondKey = views[1].key;
check('a retained screen is keyed by its route entry, not its component', firstKey !== secondKey, `${firstKey} / ${secondKey}`);
views = stackViews(renderStack(stateOf(['/download/[id]', { id: 'a' }])));
check('back returns to the entry that was mounted', views.length === 1 && views[0].key === firstKey);
views = stackViews(renderStack(stateOf(['/download/[id]', { id: 'a' }], ['/torrent/[id]', { id: 't' }])));
check('replace drops the replaced entry and mounts the new one', views.length === 2 && views[1].key !== secondKey);

// Identity is the entry key: setParams keeps it, so the screen stays; a replace renews it,
// so the screen remounts even when the pathname is unchanged.
views = stackViews(renderStack(stateOf(['/download/[id]', { id: 'a' }, 7])));
const paramKey = views[0].key;
views = stackViews(renderStack(stateOf(['/download/[id]', { id: 'b' }, 7])));
check('a param change keeps the retained screen', views.length === 1 && views[0].key === paramKey, `${paramKey} / ${views[0]?.key}`);
views = stackViews(renderStack(stateOf(['/download/[id]', { id: 'a' }, 8])));
check('a replace remounts the screen even on the same pathname', views.length === 1 && views[0].key !== paramKey, `${paramKey} / ${views[0]?.key}`);

// Stack order: a deeper screen keeps the tab shell below it, mounted from the first frame.
views = stackViews(renderStack(stateOf(['/'], ['/download/[id]', { id: 'a' }])));
check(
  'a deep-linked screen keeps the tab shell under it',
  views.length === 2 && scopeOf(views[0]).type === navigationStub.LayoutFocusScope && scopeOf(views[0]).props.focused === false && scopeOf(views[1]).props.slot.index === 1,
  views.length,
);
// One tab shell for every tab entry, at the newest slot, focused while it is on top.
views = stackViews(renderStack(stateOf(['/'], ['/search'])));
check(
  'every tab entry shares one tab shell, focused on top',
  views.length === 1 && scopeOf(views[0]).type === navigationStub.LayoutFocusScope && scopeOf(views[0]).props.focused === true && scopeOf(views[0]).props.children.props.chain === FAKE_CHAINS['/search'],
  views.length,
);
views = stackViews(renderStack(stateOf(['/'], ['/search'], ['/download/[id]', { id: 'a' }])));
check(
  'the tab shell blurs when a screen outside it is on top',
  views.length === 2 && scopeOf(views[0]).props.focused === false && scopeOf(views[1]).props.slot.index === 2,
);
const tabRuns = layout.retainedScreens(
  [{ destination: '/', params: {} }, { destination: '/download/[id]', params: { id: 'a' } }, { destination: '/search', params: {} }],
  1,
);
check(
  'a tab pushed over a screen is a second shell with its own key',
  tabRuns.length === 3 && tabRuns[0].key !== tabRuns[2].key,
  tabRuns.map((run) => run.key).join(', '),
);
const unknown = layout.retainedScreens([{ destination: '/no-such-route', params: {} }], 1);
check('an unknown destination keeps the root fallback', unknown.length === 1 && unknown[0].layout === true);

// Tabs: a hidden tab keeps its own slot, and only activityEnabled tabs are frozen.
const tabsInstance = react.instance();
const renderTabs = (state, children) => {
  routerNow.state = state;
  routerNow.pathname = nav.pathname(state);
  chainContext.provided = { chain: [], index: 1 };
  tabsInstance.begin();
  return layout.Tabs({ children });
};
const tabsChildren = [
  { type: layout.Tabs.Screen, props: { name: 'index' } },
  { type: layout.Tabs.Screen, props: { name: 'search', activityEnabled: true } },
];
const tabScreens = (tree) => tree.props.children[0].props.children.filter(Boolean);
const slotOf = (view) => {
  const node = view.props.children.type === 'Activity' ? view.props.children.props.children : view.props.children;
  return node.props.slot;
};
const effectsMark = react.effects.length;
let tabsTree = renderTabs(stateOf(['/search']), tabsChildren);
let tabViews = tabScreens(tabsTree);
check('only the shown tab renders before it is visited', tabViews.length === 1 && slotOf(tabViews[0]).index === 0);
// Commit the first visit, as React would after the render.
react.effects.slice(effectsMark).forEach((effect) => effect.fn());
tabsTree = renderTabs(stateOf(['/']), tabsChildren);
tabViews = tabScreens(tabsTree);
const searchView = tabViews.find((view) => view.key === '/search');
const transfersView = tabViews.find((view) => view.key === '/');
check(
  'a visited tab stays mounted and an activityEnabled one is frozen while hidden',
  tabViews.length === 2 && searchView.props.children.type === 'Activity' && searchView.props.children.props.mode === 'hidden' && transfersView.props.children.type === navigationStub.ScreenSlotScope,
);
// A tab keeps its entry: pressing it again restores the params it was left with.
let effectsFrom = react.effects.length;
renderTabs(stateAt([['/search', { q: 'x' }]]), tabsChildren);
react.effects.slice(effectsFrom).forEach((effect) => effect.fn());
routerCalls.length = 0;
tabsTree = renderTabs(stateOf(['/']), tabsChildren);
const bar = tabsTree.props.children[1].props.children;
bar.find((button) => button.props['aria-label'] === 'Search').props.onPress();
check(
  'a tab press restores the tab it left',
  routerCalls.some(([kind, href]) => kind === 'dismissTo' && href.pathname === '/search' && href.params.q === 'x'),
  JSON.stringify(routerCalls),
);

if (failed) {
  console.error(`\n${failed} router hook check(s) failed`);
  process.exit(1);
}
console.log('\nall router hook checks passed');
