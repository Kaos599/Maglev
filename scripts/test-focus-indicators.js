#!/usr/bin/env node
// Focus indicators: WCAG 2.2 2.4.7 / 1.4.11 / 2.4.13 token contrast and UI primitive wiring checks.
// Plain node (Node 22.18+ type stripping for constants/theme.ts). Run: node scripts/test-focus-indicators.js

process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

const MODES = ['oled', 'dim', 'light'];
const ACCENTS = ['lime', 'cyan', 'pink', 'orange', 'violet', 'blue', 'amber', 'mint'];
const MIN_CONTRAST = 3.0;

(async () => {
  const { buildColors, contrast } = await import('../constants/theme.ts');

  console.log('colors.focus contrast (>= 3:1 against bg, surface, surfaceRaised)');
  for (const mode of MODES) {
    for (const pureBlack of mode === 'oled' ? [false, true] : [false]) {
      for (const accent of ACCENTS) {
        const c = buildColors(mode, accent, pureBlack);
        const tag = `${mode}${pureBlack ? ' pure' : ''} ${accent}`;
        for (const [surfaceName, bgHex] of [
          ['bg', c.bg],
          ['surface', c.surface],
          ['surfaceRaised', c.surfaceRaised],
        ]) {
          const ratio = contrast(c.focus, bgHex);
          check(`${tag}: focus (${c.focus}) on ${surfaceName} (${bgHex}) >= 3:1`, ratio >= MIN_CONTRAST, `${ratio.toFixed(2)}:1`);
        }
      }
    }
  }

  console.log('useFocusRing hook contract');
  const hook = strip(read('components/ui/useFocusRing.ts'));
  const uiIndex = strip(read('components/ui/index.ts'));
  check('useFocusRing reads colors.focus from useTheme()', /useTheme\(\)/.test(hook) && /outlineColor:\s*colors\.focus/.test(hook));
  check('useFocusRing tracks focused state with useState(false)', /useState\(false\)/.test(hook));
  check('useFocusRing draws 2 dp solid outline with default 2 dp offset', /FOCUS_RING_WIDTH\s*=\s*2/.test(hook) && /DEFAULT_FOCUS_RING_OFFSET\s*=\s*2/.test(hook) && /outlineWidth:\s*FOCUS_RING_WIDTH/.test(hook) && /outlineStyle:\s*'solid'/.test(hook) && /outlineOffset:\s*offset/.test(hook));
  check('useFocusRing clears focused state when disabled becomes true', /useEffect\(\(\)\s*=>\s*\{\s*if\s*\(disabled\)\s*setFocused\(false\)/.test(hook) && /focused\s*&&\s*!disabled/.test(hook));
  check('useFocusRing chains caller onFocus and onBlur callbacks', /callerOnFocus\?\.\(e\)/.test(hook) && /callerOnBlur\?\.\(e\)/.test(hook));
  check('useFocusRing uses no hex/rgba literals, shadows, elevation, or borderWidth', !/['"`]#|rgba?\(|shadowColor|elevation|borderWidth/.test(hook));
  check('components/ui/index.ts exports useFocusRing', /export\s*\{\s*useFocusRing\s*\}\s*from\s*'\.\/useFocusRing'/.test(uiIndex));

  console.log('UI primitive wiring');
  const press = strip(read('components/ui/PressableScale.tsx'));
  const toggle = strip(read('components/ui/Toggle.tsx'));
  const header = strip(read('components/ui/SectionHeader.tsx'));
  const seg = strip(read('components/ui/SegmentedControl.tsx'));

  check(
    'PressableScale wires useFocusRing, focusable, borderRadius derivation, and focusRingOffset',
    /useFocusRing\(/.test(press) &&
      /focusRingOffset\?:\s*number/.test(press) &&
      /inner\.borderRadius/.test(press) &&
      /focusable=\{focusable\s*\?\?\s*!disabled\}/.test(press) &&
      /onFocus=\{handleFocus\}/.test(press) &&
      /onBlur=\{handleBlur\}/.test(press) &&
      /style=\{\[outer,\s*containerStyle,\s*focusStyle\]\}/.test(press),
  );

  check(
    'Toggle wires useFocusRing with borderRadius 6 and focusable={!disabled}',
    /useFocusRing\(\{\s*disabled,\s*borderRadius:\s*6\s*\}\)/.test(toggle) &&
      /focusable=\{!disabled\}/.test(toggle) &&
      /onFocus=\{onFocus\}/.test(toggle) &&
      /onBlur=\{onBlur\}/.test(toggle) &&
      /focusStyle\]/.test(toggle),
  );

  check(
    'SectionHeader wires useFocusRing with borderRadius radius.sm and focusable={true}',
    /useFocusRing\(\{\s*borderRadius:\s*radius\.sm\s*\}\)/.test(header) &&
      /focusable=\{true\}/.test(header) &&
      /onFocus=\{onFocus\}/.test(header) &&
      /onBlur=\{onBlur\}/.test(header) &&
      /focusStyle\]/.test(header),
  );

  check(
    'SegmentedControl sets focusRingOffset on main and trailing PressableScale controls',
    (seg.match(/focusRingOffset=/g) || []).length >= 2,
  );

  console.log('PressableScale consumers');
  for (const name of ['Button', 'IconButton', 'Chip', 'ListRow', 'RadioCard', 'SegmentedControl', 'MorphButton', 'IconActionRow']) {
    const src = strip(read(`components/ui/${name}.tsx`));
    check(`${name} is backed by PressableScale`, /<PressableScale\b/.test(src));
  }

  if (failed) {
    console.error(`\nfocus-indicators: ${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nfocus-indicators: all checks passed');
})();
