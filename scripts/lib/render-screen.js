// Renders real screens of the app in plain node, with the real React and the real EngineContext, so a check can count
// how often a screen draws and read the words on it. Android, the router and the drawing primitives are stand-ins:
// a primitive draws the words it was given and its children, and remembers its props so a check can press it.
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const root = path.join(__dirname, '..', '..');

// ---- The few DOM calls react-dom makes. Every primitive draws text only, so no real elements are needed.
function makeContainer() {
  const doc = { nodeType: 9, nodeName: '#document', addEventListener() {}, removeEventListener() {}, activeElement: null };
  const listenable = { addEventListener() {}, removeEventListener() {} };
  doc.defaultView = globalThis.window;
  doc.documentElement = { ...listenable, nodeType: 1, namespaceURI: 'http://www.w3.org/1999/xhtml' };
  doc.createTextNode = (text) => ({ nodeType: 3, nodeName: '#text', nodeValue: text, ownerDocument: doc });
  const nodes = [];
  const drop = (n) => { const i = nodes.indexOf(n); if (i >= 0) nodes.splice(i, 1); };
  const container = {
    ...listenable, nodeType: 1, nodeName: 'DIV', tagName: 'DIV', namespaceURI: 'http://www.w3.org/1999/xhtml', ownerDocument: doc,
    get firstChild() { return nodes[0] ?? null; },
    get lastChild() { return nodes[nodes.length - 1] ?? null; },
    get textContent() { return nodes.map((n) => n.nodeValue).join(' '); },
    set textContent(v) { nodes.length = 0; },
    appendChild(n) { drop(n); nodes.push(n); return n; },
    insertBefore(n, before) { drop(n); nodes.splice(nodes.indexOf(before), 0, n); return n; },
    removeChild(n) { drop(n); return n; },
  };
  return container;
}

/**
 * A fresh app: its own module cache, so two checks never share a store. `stubs` replaces modules by path from the root
 * without extension ('components/add/SaveToCard') or by package name. `engine` is laid over the stand-in engine.
 * `sheets` names components drawn as a primitive, so a check can answer them.
 */
function createApp({ stubs = {}, engine = {}, params = {}, sheets = [] } = {}) {
  globalThis.window ??= { HTMLIFrameElement: class {} };
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.__DEV__ = false;
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = React;

  const draws = {};
  const live = new Set();
  const WORDS = ['title', 'label', 'body', 'subtitle', 'value', 'caption', 'message', 'actionLabel'];
  const SLOTS = ['ListHeaderComponent', 'leading', 'trailing', 'accessory', 'extraAction', 'children', 'footer', 'ListFooterComponent'];
  const primitives = new Map();
  /** A stand-in for a drawing primitive: counted by name, found by its props. */
  function primitive(name) {
    if (primitives.has(name)) return primitives.get(name);
    const C = (props) => {
      draws[name] = (draws[name] ?? 0) + 1;
      const entry = React.useRef(null);
      entry.current ??= { name, props };
      entry.current.props = props;
      React.useLayoutEffect(() => { live.add(entry.current); return () => { live.delete(entry.current); }; }, []);
      if (props.visible === false) return null;
      const words = WORDS.map((k) => props[k]).filter((v) => typeof v === 'string');
      const slots = SLOTS.map((k) => (typeof props[k] === 'function' ? null : props[k]));
      return React.createElement(React.Fragment, null, ...words, ...slots);
    };
    C.displayName = name;
    primitives.set(name, C);
    return C;
  }
  // Like the real list: it draws again only when its own props change, and then asks renderItem for every row.
  const FlatList = React.memo((props) => {
    draws.FlatList = (draws.FlatList ?? 0) + 1;
    const entry = React.useRef({ name: 'FlatList', props });
    entry.current.props = props;
    React.useLayoutEffect(() => { live.add(entry.current); return () => { live.delete(entry.current); }; }, []);
    const rows = props.data ?? [];
    return React.createElement(React.Fragment, null, props.ListHeaderComponent,
      rows.length === 0 ? props.ListEmptyComponent : null,
      ...rows.map((item, index) => React.createElement(React.Fragment, { key: props.keyExtractor(item, index) }, props.renderItem({ item, index }))),
      props.ListFooterComponent);
  });

  const noop = () => {};
  const subscription = () => ({ remove: noop });
  const appState = { currentState: 'active', listeners: new Set() };
  const routes = [];
  const router = { push: (to) => routes.push(['push', to]), replace: (to) => routes.push(['replace', to]), navigate: (to) => routes.push(['navigate', to]),
    back: () => routes.push(['back']), canGoBack: () => true, dismissTo: (to) => routes.push(['dismissTo', to]), setParams: noop, prefetch: (to) => routes.push(['prefetch', to]) };
  const route = { key: 'screen', name: 'screen', params };
  const navigation = { addListener: () => noop, isFocused: () => true, getState: () => ({ index: 0, routes: [route] }), setOptions: noop };
  /** Any other name of a stubbed package: a component when it reads like one, else a function that does nothing. */
  const loose = (known) => new Proxy(known, { get: (t, k) => (k in t ? t[k] : typeof k !== 'string' || k === 'then' ? undefined : /^[A-Z]/.test(k) ? primitive(k) : /^use[A-Z]/.test(k) ? () => undefined : noop), has: () => true });

  const Easing = new Proxy({}, { get: () => () => (t) => t });
  const packages = {
    'react-native': loose({
      FlatList, Easing, Platform: { OS: 'android', Version: 34, select: (o) => o.android ?? o.default },
      StyleSheet: { create: (s) => s, flatten: (s) => s, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {} },
      AppState: { get currentState() { return appState.currentState; }, addEventListener: (_e, fn) => { appState.listeners.add(fn); return { remove: () => appState.listeners.delete(fn) }; } },
      AccessibilityInfo: { getRecommendedTimeoutMillis: async (ms) => ms, isScreenReaderEnabled: async () => false, isReduceMotionEnabled: async () => false, addEventListener: subscription, announceForAccessibility: noop },
      BackHandler: { addEventListener: subscription }, Keyboard: { addListener: subscription, dismiss: noop }, Linking: { addEventListener: subscription },
      Dimensions: { get: () => ({ width: 400, height: 800, scale: 2, fontScale: 1 }), addEventListener: subscription },
      useWindowDimensions: () => ({ width: 400, height: 800, scale: 2, fontScale: 1 }), PixelRatio: { getFontScale: () => 1, get: () => 2 },
      NativeModules: {}, InteractionManager: { runAfterInteractions: (fn) => { fn?.(); return { cancel: noop }; } },
    }),
    'expo-router': loose({
      router, useRouter: () => router, useLocalSearchParams: () => params, useGlobalSearchParams: () => params, useRoute: () => route, useNavigation: () => navigation,
      useIsFocused: () => true, useFocusEffect: (fn) => React.useEffect(fn, [fn]), usePathname: () => '/', Stack: Object.assign(primitive('Stack'), { Screen: () => null }),
    }),
    'expo-modules-core': loose({ Platform: { OS: 'android' }, requireOptionalNativeModule: () => null, requireNativeModule: () => ({}), requireNativeViewManager: () => 'View' }),
    'expo-sqlite/kv-store': { __esModule: true, default: kvStore() },
    'react-native-reanimated': loose({ __esModule: true, default: loose({}), Easing, useSharedValue: (value) => ({ value }), useAnimatedStyle: () => ({}), useReducedMotion: () => false }),
    'expo-secure-store': loose({ getItemAsync: async () => null, setItemAsync: async () => {}, deleteItemAsync: async () => {}, getItem: () => null }),
    'expo-clipboard': loose({ getStringAsync: async () => '' }),
  };

  const cache = new Map();
  const ui = new Proxy({}, { get: (_t, k) => (typeof k !== 'string' || k === 'then' ? undefined : k === '__esModule' ? true : k === 'useMorphSettle' ? () => async () => {} : k === 'useNarrowText' ? () => false : k === 'useBottomBarPadding' ? () => 0 : /^use[A-Z]/.test(k) ? () => undefined : /^[A-Z][A-Z_]+$/.test(k) ? [] : primitive(k)) });
  const local = {
    'components/ui/index': ui,
    'components/ui/ArrivalSlide': { ArrivalSlide: (p) => p.children, useArrival: () => false },
    'components/PixelIcon': { PixelIcon: () => null },
    'components/assistant/useKeyboardInset': { useKeyboardInset: () => ({ ref: { current: null }, inset: 0 }) },
    ...stubs,
  };
  const find = (base) => [base, base + '.ts', base + '.tsx', base + '/index.ts', base + '/index.tsx'].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());

  function load(file) {
    const key = path.relative(root, file).replace(/\.tsx?$/, '');
    if (key in local) return local[key];
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    if (file.endsWith('.json')) return (module.exports = JSON.parse(fs.readFileSync(file, 'utf8')));
    const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true }, fileName: file,
    }).outputText;
    const req = (name) => {
      if (name in stubs) return stubs[name];
      const own = sheets.find((s) => name.endsWith(`/${s}`));
      if (own) return { [own]: primitive(own) };
      if (name === 'react' || name === 'react/jsx-runtime') return require(name);
      if (name in packages) return packages[name];
      if (name === 'maglev-engine') return engineModule();
      if (name.startsWith('.')) {
        const at = find(path.resolve(path.dirname(file), name));
        if (!at) throw new Error(`${name} from ${key}: no such file`);
        return load(at);
      }
      return loose({ __esModule: true, default: loose({}) });
    };
    new Function('require', 'module', 'exports', js)(req, module, module.exports);
    return module.exports;
  }

  // ---- The engine: every call answers "not now" unless the check gives an answer, and the check sends the ticks.
  const heard = {};
  const fake = {
    engineStatus: { kind: 'ready' }, defaultStoragePath: '/storage/emulated/0/Download/Maglev', restartRequired: false, configWarning: null, isNativeMode: () => true,
    start: async () => ({ kind: 'ready' }), getPermissionStatus: async () => null, getStorageStatus: async () => null,
    listTorrents: async () => ({ ok: true, torrents: rows.torrents, downloads: rows.downloads, debridJobs: [] }),
    ...engine,
  };
  const rows = { torrents: [], downloads: [] };
  const calls = [];
  const maglevEngine = new Proxy(fake, {
    get(t, k) {
      if (typeof k !== 'string') return t[k];
      if (/^(on|subscribe)[A-Z]/.test(k) && !(k in t)) return (fn) => { (heard[k] ??= new Set()).add(fn); return () => heard[k].delete(fn); };
      if (k in t && typeof t[k] !== 'function') return t[k];
      return (...args) => { calls.push([k, ...args]); return k in t ? t[k](...args) : Promise.resolve({ ok: false, code: 'TEST' }); };
    },
  });
  let engineExports;
  function engineModule() {
    if (engineExports) return engineExports;
    const real = {};
    engineExports = new Proxy(real, { get: (t, k) => (k === 'maglevEngine' ? maglevEngine : k === '__esModule' ? true : loaded()[k]), has: () => true });
    let mod;
    const loaded = () => (mod ??= load(path.join(root, 'modules/maglev-engine/src/index.ts')));
    return engineExports;
  }

  const container = makeContainer();
  const reactRoot = createRoot(container);
  const use = (file) => load(find(path.join(root, file)));
  return {
    React, use, draws, routes, calls, appState, primitive, rows,
    get text() { return container.textContent; },
    /** Draws `element` under the app's own providers and lets the engine's first list in. */
    async mount(element) {
      const { EngineProvider } = use('context/EngineContext');
      const { SettingsProvider } = use('context/SettingsContext');
      const { ThemeProvider } = use('context/ThemeContext');
      await act(async () => reactRoot.render([SettingsProvider, ThemeProvider, EngineProvider].reduceRight((inner, P) => React.createElement(P, null, inner), element)));
      await act(async () => {});
    },
    /** The engine's next list, as it arrives once a second. */
    async tick(next) {
      Object.assign(rows, next);
      await act(async () => {
        heard.onTelemetry?.forEach((fn) => fn({ torrents: rows.torrents, downloads: rows.downloads, debridJobs: [] }));
      });
    },
    run: (fn) => act(async () => { await fn(); }),
    /** The props of the drawn primitives of that name, in the order they came. */
    all: (name) => [...live].filter((e) => e.name === name).map((e) => e.props),
    find: (name, match = () => true) => [...live].filter((e) => e.name === name).map((e) => e.props).find(match),
    unmount: () => act(async () => reactRoot.unmount()),
  };
}

function kvStore() {
  const m = new Map();
  return { getItemSync: (k) => m.get(k) ?? null, setItemSync: (k, v) => void m.set(k, v), removeItemSync: (k) => m.delete(k), getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v), removeItem: async (k) => void m.delete(k), getAllKeysSync: () => [...m.keys()] };
}

module.exports = { createApp };
