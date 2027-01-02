#!/usr/bin/env node
/**
 * Onboarding motion and copy contract (static checks).
 *
 * The idea: the train carries you forward. Step 1 the train arrives; moving between steps slides the
 * content in a few whole-pixel steps (the way the mark moves); the progress squares step in.
 * Rules: reduce motion is read and honoured, no spring or overshoot, no glow, native driver only,
 * UI durations 100-320 ms, no haptic from an effect, and step 1 no longer sells "Fast, simple torrents."
 */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (f) => fs.existsSync(path.join(root, f));

let failed = 0;
function check(name, ok, extra) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && extra ? ` (${extra})` : ''}`);
  if (!ok) failed++;
}

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const files = [
  'app/onboarding.tsx',
  'components/onboarding/StepLayout.tsx',
  'components/onboarding/ProgressSquares.tsx',
  'components/onboarding/StepSlide.tsx',
  'components/onboarding/BrandMark.tsx',
];
const srcs = Object.fromEntries(files.filter(exists).map((f) => [f, strip(read(f))]));
const code = Object.values(srcs).join('\n');
const of = (f) => srcs[f] || '';

check('StepSlide exists (the step-to-step slide)', exists('components/onboarding/StepSlide.tsx'));
check('reduce motion is read (useReduceMotion)', /useReduceMotion\(/.test(code));
check('slide honours reduce motion (fade only)', /reduce/.test(of('components/onboarding/StepSlide.tsx')));
check('chunk honours reduce motion', /reduce/.test(of('components/onboarding/StepLayout.tsx')));
check('progress honours reduce motion', /reduce/.test(of('components/onboarding/ProgressSquares.tsx')));
check('no spring, bounce, elastic or back easing', !/Animated\.spring|\bspring\(|Easing\.(bounce|elastic|back)|withSpring|overshoot/i.test(code));
check('no glow or shadows', !/shadowColor|shadowRadius|textShadow|elevation|glow/i.test(code));
check('native driver only', /useNativeDriver:\s*true/.test(code) && !/useNativeDriver:\s*false/.test(code));
check('slide uses pixel-stepped easing (steppedRanges)', /steppedRanges/.test(of('components/onboarding/StepSlide.tsx')));
check('the train arrives on step 1 (arrive)', /\barrive\b/.test(of('components/onboarding/BrandMark.tsx')));

// Durations are tokens now: resolve `motion.duration.<name>` against constants/theme.ts, and still read any bare number.
const tokenBlock = (read('constants/theme.ts').match(/duration:\s*\{([\s\S]*?)\n  \},/) || [])[1] || '';
const tokenMs = Object.fromEntries([...tokenBlock.matchAll(/^\s*(\w+):\s*(\d+)/gm)].map((m) => [m[1], Number(m[2])]));
const durations = [...code.matchAll(/duration:\s*([^,\n]+)/g)].flatMap((m) => [
  ...(m[1].match(/\d+/g) || []).map(Number),
  ...[...m[1].matchAll(/motion\.duration\.(\w+)/g)].map((t) => tokenMs[t[1]]).filter((v) => v != null),
]);
check('durations are declared', durations.length >= 3, String(durations));
check('every duration is within 100-320 ms', durations.every((d) => d >= 100 && d <= 320), durations.join(','));

check('haptics come from constants/haptics, never expo-haptics', !/expo-haptics/.test(code));
const verbs = [...code.matchAll(/haptic\('(\w+)'\)/g)].map((m) => m[1]);
check('haptic verbs are in the vocabulary', verbs.length > 0 && verbs.every((v) => ['select', 'tap', 'commit', 'done', 'warn', 'fail'].includes(v)), verbs.join(','));
const effects = [...code.matchAll(/useEffect\(\s*\(\)\s*=>\s*\{([\s\S]*?)\n\s*\},\s*\[/g)].map((m) => m[1]);
check('no haptic inside useEffect', effects.every((b) => !/haptic\(/.test(b)));

check('nothing waits for an animation before the buttons work', !/animating|isAnimating|setTransitioning/i.test(code));

const copy = read('constants/copy.ts');
check('step 1 no longer says "Fast, simple torrents."', !/Fast, simple torrents\./.test(code) && !/Fast, simple torrents\./.test(copy));
const { onboarding } = require('../constants/copy.ts');
const ob = JSON.stringify(onboarding);
check('onboarding copy lives in constants/copy.ts', !!onboarding);
check('promise names links and videos, not only torrents', /link/i.test(ob) && /video/i.test(ob));
check('no hype words or exclamation marks in onboarding copy', !/!|seamless|powerful|blazing|effortless|supercharge|revolution|unleash/i.test(ob));

/**
 * The parts that move, run with just enough of React and Animated to see where the view ends up.
 *
 * On Android a natively driven animation writes to the view itself, and the view keeps every value written that way: a
 * later render that leaves the prop out does not take it back. The reduce-motion setting is read after the first
 * render, so the first frame may already have moved the view when the answer comes. The second render must therefore
 * still drive the same props, and bring them to rest.
 */
function restsAfterReduceMotion(file, pick, props) {
  const ts = require('typescript');
  const code = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  let reduce = false;
  let slots = null;
  let at = 0;
  const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const slot = (make) => (slots[at] ??= make(), slots[at++]);
  const react = {
    useRef: (v) => slot(() => ({ current: v })),
    useMemo: (fn, deps) => {
      const s = slot(() => ({}));
      if (!same(s.deps, deps)) Object.assign(s, { deps, value: fn() });
      return s.value;
    },
    useEffect: (fn, deps) => {
      const s = slot(() => ({}));
      if (same(s.deps, deps)) return;
      s.cleanup?.();
      Object.assign(s, { deps, cleanup: fn() });
    },
  };
  class Value {
    constructor(v) { this.v = v; }
    setValue(v) { this.v = v; }
    now() { return this.v; }
    interpolate({ inputRange: x, outputRange: y }) {
      const now = () => {
        const i = Math.max(1, x.findIndex((edge) => edge >= this.v));
        return y[i - 1] + ((this.v - x[i - 1]) / (x[i] - x[i - 1])) * (y[i] - y[i - 1]);
      };
      return { now };
    }
  }
  const timing = (value, { toValue }) => ({ start: () => { timing.end = () => value.setValue(toValue); }, stop() {} });
  const element = (type, p) => ({ type, props: p });
  const modules = {
    react: { __esModule: true, default: react, ...react },
    'react/jsx-runtime': { jsx: element, jsxs: element, Fragment: 'Fragment' },
    'react-native': { Animated: { Value, timing, View: 'Animated.View' }, Easing: { linear: 0, bezier: () => 0 }, StyleSheet: { create: (s) => s }, ScrollView: 'ScrollView', Text: 'Text', View: 'View', useWindowDimensions: () => ({ height: 800 }) },
    '../ui/Screen': { MIN_PINNED_HEIGHT: 480 },
    '../ui/useNarrowText': { useNarrowText: () => false },
    '../motion/useReduceMotion': { useReduceMotion: () => reduce },
    '../../context/ThemeContext': { useTheme: () => ({ colors: {} }) },
    '../../constants/theme': { motion: { duration: tokenMs }, spacing: {}, type: { size: {} } },
    '../brand/markMotion': require('../components/brand/markMotion.ts'),
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)((name) => modules[name] ?? {}, mod, mod.exports);
  const own = [];
  const draw = (Part, p) => {
    slots = own;
    at = 0;
    return Part(p);
  };
  const { Part, given } = pick(mod.exports, props, (fn) => { slots = []; at = 0; return fn(); });
  // What the running animation writes: only the props its style takes from the clock.
  const view = {};
  const write = (style) => {
    for (const s of [style].flat(3).filter(Boolean)) {
      for (const [key, v] of Object.entries(s)) {
        if (key === 'transform') v.forEach((t) => write(t));
        else if (typeof v?.now === 'function') view[key] = v.now();
      }
    }
  };
  write(draw(Part, given).props.style);
  const first = { ...view };
  reduce = true;
  const second = draw(Part, given).props.style;
  timing.end();
  write(second);
  return { first, last: view };
}
const say = (r) => `first frame ${JSON.stringify(r.first)}, at rest ${JSON.stringify(r.last)}`;
for (const direction of [1, -1]) {
  const r = restsAfterReduceMotion('components/onboarding/StepSlide.tsx', (m, given) => ({ Part: m.StepSlide, given }), { direction, children: null });
  check(`a step ends centred when reduce motion is known only after its first frame (${direction === 1 ? 'forward' : 'back'})`, r.first.translateX === 24 * direction && r.last.translateX === 0 && r.last.opacity === 1, say(r));
}
{
  const chunk = (m, given, alone) => {
    const scroll = alone(() => m.StepLayout(given)).props.children.flat(3)[0];
    const el = scroll.props.children.flat(3)[0].props.children.flat(3)[0];
    return { Part: el.type, given: el.props };
  };
  const r = restsAfterReduceMotion('components/onboarding/StepLayout.tsx', chunk, { hero: null, title: '', body: '', actions: null });
  check('its parts end at their own height too', r.first.translateY === 8 && r.last.translateY === 0 && r.last.opacity === 1, say(r));
}

if (failed) {
  console.error(`\n${failed} onboarding motion check(s) failed`);
  process.exit(1);
}
console.log('\nOnboarding motion: all checks pass');
