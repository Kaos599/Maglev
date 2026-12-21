#!/usr/bin/env node
// The global `router` exported by expo-router throws "The imperative router is unavailable before the first render
// has finished" while its bridge is unbound. This crashed once on a cold-start tap in Settings.
// Screens and components must use the useRouter() hook, which is bound to the mounted navigator.
//
// It also checks the host's own router parity: the provider binds the imperative router, useFocusEffect
// re-runs when the caller's callback identity changes, navigate updates/jumps instead of pushing, and two
// calls in one handler both land. navigation.tsx needs JSX and hooks, so it is transpiled with TypeScript
// and run against a small hook harness here; the pure decisions run for real.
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

function reactHarness() {
  const effects = [];
  const contexts = [];
  const jsxRuntime = {
    Fragment: Symbol('Fragment'),
    jsx: (type, props) => ({ type, props }),
    jsxs: (type, props) => ({ type, props }),
  };
  const react = {
    effects,
    contexts,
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
      return { current: value };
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
const start = nav.initNavigation();
const twoDeep = { ...start, stack: [...start.stack, { destination: '/settings/about', params: {} }], tab: '/settings' };

// The provider owns the host lifecycle, so it must render the binding itself.
const tree = host.NavigationProvider({ rules, initial: twoDeep, children: null });
const children = Array.isArray(tree.props.children) ? tree.props.children : [tree.props.children];
const binding = children.find((child) => child && typeof child.type === 'function' && child.type.name === 'RouterBinding');
check('NavigationProvider renders the router binding', Boolean(binding));

// useFocusEffect follows the caller's callback identity, like expo-router.
const runs = [];
const firstEffect = () => {
  runs.push('first');
  return () => runs.push('first cleanup');
};
host.useFocusEffect(firstEffect);
const firstRun = react.effects.at(-1);
check('useFocusEffect depends on the callback, not []', firstRun.deps.length === 1 && firstRun.deps[0] === firstEffect);
const firstCleanup = firstRun.fn();
const secondEffect = () => runs.push('second');
host.useFocusEffect(secondEffect);
check('a new callback identity re-runs useFocusEffect', react.effects.at(-1).deps[0] === secondEffect);
firstCleanup();
check('the old run cleans up before the new one', runs.join() === 'first,first cleanup');

// navigate is not a push.
const onSettings = { mode: 'main', stack: [{ destination: '/settings', params: {} }], tab: '/settings' };
const samePage = host.navigateState(onSettings, rules, '/settings');
check('navigate to the current page updates it in place', samePage.stack.length === 1 && samePage.stack[0].destination === '/settings');
const withParam = host.navigateState(onSettings, rules, { pathname: '/settings', params: { section: 'browser' } });
check('navigate to the current page keeps the new params', withParam.stack.length === 1 && withParam.stack[0].params.section === 'browser');
const onRoot = { mode: 'main', stack: [{ destination: 'transfers', params: {} }], tab: 'transfers' };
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
check('dismissAll then a push both land', cell.stack.length === 2 && cell.stack[0].destination === 'transfers' && cell.stack[1].destination === '/torrent/[id]' && cell.stack[1].params.id === 'abc', JSON.stringify(cell));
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

if (failed) {
  console.error(`\n${failed} router hook check(s) failed`);
  process.exit(1);
}
console.log('\nall router hook checks passed');
