#!/usr/bin/env node
// Eight accent colours: lime, cyan, pink, orange, violet, blue, amber, mint.
// Checks WCAG contrast for every accent in every mode (onAccent on the fill, accent text on the page and
// on cards), that the four places that list accents agree, that no accent hue sits near danger, and
// that unknown saved values fall back to lime.
// Needs Node 22.18+ (runs the TypeScript source directly via type stripping).

process.removeAllListeners('warning');

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`);
  }
}

const NAMES = ['lime', 'cyan', 'pink', 'orange', 'violet', 'blue', 'amber', 'mint'];
const MODES = ['oled', 'dim', 'light'];
const MIN = 4.5;
const MIN_HUE_GAP = 20;

function hue(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
const hueGap = (a, b) => {
  const d = Math.abs(hue(a) - hue(b)) % 360;
  return Math.min(d, 360 - d);
};

(async () => {
  const theme = await import('../constants/theme.ts');
  const { accents, buildColors, contrast, palettes, DEFAULT_ACCENT } = theme;

  console.log('names');
  check('theme has exactly the 8 accents', JSON.stringify(Object.keys(accents).sort()) === JSON.stringify([...NAMES].sort()), Object.keys(accents).join());
  check('default accent is lime', DEFAULT_ACCENT === 'lime');

  // The outline is what says "this can be pressed", so it must be seen (WCAG 1.4.11): `border` is about 1.2:1 and is for
  // cards and lines, `borderStrong` is for controls.
  console.log('control outlines (>= 3)');
  for (const mode of MODES) {
    for (const pureBlack of mode === 'oled' ? [false, true] : [false]) {
      const c = buildColors(mode, 'lime', pureBlack);
      for (const ground of ['bg', 'surface', 'surfaceRaised']) {
        const r = contrast(c.borderStrong, c[ground]);
        check(`${mode}${pureBlack ? ' pure' : ''}: control outline on ${ground}`, r >= 3, r.toFixed(2));
      }
    }
  }
  // Not the slider tracks: a stronger one comes too close to the filled part, and the accent thumb already shows the control.
  const OUTLINES = [
    ['components/ui/Button.tsx', 'secondary', 'borderColor'],
    ['components/ui/Button.tsx', 'secondaryPressed', 'borderColor'],
    ['components/ui/Chip.tsx', 'idle', 'borderColor'],
    ['components/ui/Chip.tsx', 'pressed', 'borderColor'],
    ['components/ui/SegmentedControl.tsx', 'wrap', 'borderColor'],
    ['components/assistant/Questionnaire.tsx', 'idle', 'borderColor'],
    ['components/assistant/Questionnaire.tsx', 'pressed', 'borderColor'],
    ['components/browser/GroupStrip.tsx', 'chip', 'borderColor'],
    ['app/browser.tsx', 'address', 'borderColor'],
  ];
  for (const [file, style, prop] of OUTLINES) {
    const block = new RegExp(`\\n    ${style}: \\{([^}]*)\\}`).exec(read(file))?.[1] ?? '';
    check(`${file}: ${style} uses the control outline`, new RegExp(`${prop}: c\\.borderStrong\\b`).test(block));
  }
  // A chosen chip must be told apart from its neighbours without reading the tint: the accent is often close in brightness
  // to the control outline (lime on paper 1.3:1), so where it is, the border must be thicker. The padding gives the extra
  // width back, so choosing a chip never moves its label or the chips after it.
  console.log('chosen next to not chosen');
  const SPACE = theme.spacing;
  const styleOf = (file, name) => new RegExp(`\\n    ${name}: \\{([^}]*)\\}`).exec(read(file))?.[1] ?? '';
  const num = (block, prop) => {
    const m = new RegExp(`\\b${prop}: (?:spacing\\.(\\w+)|(\\d+))(?: - (\\d+))?`).exec(block);
    return m ? (m[1] ? SPACE[m[1]] : Number(m[2])) - Number(m[3] ?? 0) : NaN;
  };
  const CHOICES = [
    ['components/ui/Chip.tsx', 'chip', 'selected', 'surface'],
    ['components/assistant/Questionnaire.tsx', 'chip', 'chosen', 'surface'],
    ['components/browser/GroupStrip.tsx', 'chip', 'chipActive', 'surface'],
  ];
  for (const [file, base, chosen, ground] of CHOICES) {
    const a = styleOf(file, base);
    const b = styleOf(file, chosen);
    const wider = num(b, 'borderWidth') - num(a, 'borderWidth');
    check(`${file}: chosen is a 15% tint and an accent border, no solid fill`, /backgroundColor: alpha\(c\.accent, 0\.15\)/.test(b) && /borderColor: c\.accent\b/.test(b));
    check(`${file}: choosing moves nothing`, ['paddingHorizontal', 'paddingVertical'].every((k) => (wider ? num(a, k) - num(b, k) === wider : !b.includes(k))));
    for (const name of NAMES) {
      for (const mode of MODES) {
        for (const pureBlack of mode === 'oled' ? [false, true] : [false]) {
          const c = buildColors(mode, name, pureBlack);
          const tag = `${file.split('/').pop()} ${name} ${mode}${pureBlack ? ' pure' : ''}`;
          const apart = contrast(c.accent, c.borderStrong);
          const seen = Math.min(contrast(c.accent, c[ground]), contrast(c.accent, theme.blend(c.accent, c[ground], 0.15)));
          check(`${tag}: chosen border told from the idle one (3:1, or thicker)`, apart >= 3 || wider >= 1, `${apart.toFixed(2)}, ${wider} dp wider`);
          check(`${tag}: chosen border is seen on its tint and around it`, seen >= 3, seen.toFixed(2));
        }
      }
    }
  }
  check('Questionnaire: the chosen label is plain text, like a Chip', !/color: chosen \?/.test(read('components/assistant/Questionnaire.tsx')));
  // A segment has no outline of its own: the chosen one is a solid fill beside segments that are only the track.
  const seg = read('components/ui/SegmentedControl.tsx');
  check('SegmentedControl: chosen is the accent fill, the rest show the track', /active: \{ backgroundColor: c\.accent \}/.test(seg) && /backgroundColor: c\.surface\b/.test(styleOf('components/ui/SegmentedControl.tsx', 'wrap')));
  for (const name of NAMES) {
    for (const mode of MODES) {
      for (const pureBlack of mode === 'oled' ? [false, true] : [false]) {
        const c = buildColors(mode, name, pureBlack);
        const r = contrast(c.accent, c.surface);
        check(`SegmentedControl ${name} ${mode}${pureBlack ? ' pure' : ''}: chosen fill on the track`, r >= 3, r.toFixed(2));
      }
    }
  }
  check('the address being edited still looks different: the accent, like every text field', /addressEditing: \{ borderColor: c\.accent \}/.test(read('app/browser.tsx')));

  console.log('contrast (>= 4.5)');
  const rows = [];
  for (const name of NAMES) {
    if (!accents[name]) continue;
    for (const mode of MODES) {
      for (const pureBlack of mode === 'oled' ? [false, true] : [false]) {
        const c = buildColors(mode, name, pureBlack);
        const p = palettes[mode];
        const tag = `${name} ${mode}${pureBlack ? ' pure' : ''}`;
        const onFill = contrast(c.onAccent, c.accent);
        const onBg = contrast(c.accentText, c.bg);
        const onSurface = contrast(c.accentText, c.surface);
        const onRaised = contrast(c.accentText, p.surfaceRaised);
        check(`${tag}: onAccent on fill`, onFill >= MIN, onFill.toFixed(2));
        check(`${tag}: accent text on bg`, onBg >= MIN, onBg.toFixed(2));
        check(`${tag}: accent text on surface`, onSurface >= MIN, onSurface.toFixed(2));
        check(`${tag}: accent text on raised surface`, onRaised >= MIN, onRaised.toFixed(2));
        // A selected Chip: plain text on its 15% accent tint, and its count in plain text on the raised badge.
        const chipTint = theme.blend(c.accent, c.surface, 0.15);
        const chipLabel = contrast(c.text, chipTint);
        const chipCount = contrast(c.text, c.surfaceRaised);
        check(`${tag}: selected chip label`, chipLabel >= MIN, chipLabel.toFixed(2));
        check(`${tag}: selected chip count`, chipCount >= MIN, chipCount.toFixed(2));
        if (!pureBlack) rows.push(`${name.padEnd(7)} ${mode.padEnd(5)} fill ${c.accent} onAccent ${c.onAccent} ${onFill.toFixed(2)}  text ${c.accentText} on bg ${onBg.toFixed(2)}`);
      }
    }
    // Light fills are also graphics on paper: 3:1 minimum.
    const lc = buildColors('light', name);
    check(`${name} light: fill vs paper >= 3`, contrast(lc.accent, lc.bg) >= 3, contrast(lc.accent, lc.bg).toFixed(2));
  }
  for (const r of rows) console.log('  ' + r);

  console.log('focus ring (>= 3 on page, cards and raised surface)');
  for (const name of NAMES) {
    if (!accents[name]) continue;
    for (const mode of MODES) {
      for (const pureBlack of mode === 'oled' ? [false, true] : [false]) {
        const c = buildColors(mode, name, pureBlack);
        const tag = `${name} ${mode}${pureBlack ? ' pure' : ''}`;
        for (const [where, hex] of [['bg', c.bg], ['surface', c.surface], ['raised surface', c.surfaceRaised]]) {
          const r = contrast(c.focus, hex);
          check(`${tag}: focus ring on ${where}`, r >= 3, r.toFixed(2));
        }
      }
    }
  }

  console.log('hue distance from danger (>= 20 degrees)');
  const dangers = [...new Set(MODES.map((m) => palettes[m].danger).concat('#FF3366'))];
  for (const name of NAMES) {
    if (!accents[name]) continue;
    for (const [k, hex] of Object.entries(accents[name])) {
      for (const d of dangers) check(`${name}.${k} ${hex} vs danger ${d}`, hueGap(hex, d) >= MIN_HUE_GAP, `${hueGap(hex, d).toFixed(0)} deg`);
    }
  }

  console.log('not the downloading cyan');
  for (const name of NAMES) {
    if (name === 'cyan' || !accents[name]) continue;
    check(`${name}.bright hue is 25+ deg from #00E5FF`, hueGap(accents[name].bright, '#00E5FF') >= 25, `${hueGap(accents[name].bright, '#00E5FF').toFixed(0)} deg`);
  }

  console.log('tab group colours (>= 3 on page, cards and raised surface)');
  const GROUP_NAMES = ['blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'cyan', 'grey'];
  const { GROUP_COLORS } = await import('../utils/browser/tabs.ts');
  check('the nine group colours, in the same order as the tab state', JSON.stringify([...GROUP_COLORS]) === JSON.stringify(GROUP_NAMES));
  check('lime is not a group colour', !GROUP_NAMES.includes('lime') && !Object.values(theme.groupColors).some((v) => v.dark === accents.lime.bright));
  for (const mode of MODES) {
    for (const pureBlack of mode === 'oled' ? [false, true] : [false]) {
      const c = buildColors(mode, 'lime', pureBlack);
      for (const g of GROUP_NAMES) {
        const v = c.groups[g];
        for (const [field, bgc] of [['bg', c.bg], ['surface', c.surface], ['raised', c.surfaceRaised]]) {
          check(`group ${g} ${mode}${pureBlack ? ' pure' : ''} on ${field}`, contrast(v, bgc) >= 3, contrast(v, bgc).toFixed(2));
        }
      }
    }
  }
  for (const d of dangers) check(`group red keeps 20 deg from danger ${d}`, hueGap(theme.groupColors.red.dark, d) >= MIN_HUE_GAP && hueGap(theme.groupColors.red.light, d) >= MIN_HUE_GAP);

  console.log('lists agree');
  const types = read('modules/maglev-engine/src/MaglevSettings.types.ts');
  const union = (types.match(/export type AccentName =([^;]+);/) || [])[1] || '';
  const store = read('modules/maglev-engine/src/MaglevSettingsStore.ts');
  const labels = (read('app/(tabs)/settings.tsx').match(/const ACCENT_LABEL[^=]*=\s*\{([^}]+)\}/) || [])[1] || '';
  const iface = read('app/settings/interface.tsx');
  const swatches = (iface.match(/const ACCENTS[^=]*=\s*\[([\s\S]*?)\n\];/) || [])[1] || '';
  for (const n of NAMES) {
    check(`${n}: in AccentName type`, union.includes(`'${n}'`));
    check(`${n}: accepted by the store`, new RegExp(`'${n}'`).test(store));
    check(`${n}: in ACCENT_LABEL`, new RegExp(`\\b${n}:`).test(labels));
    check(`${n}: has a swatch`, swatches.includes(`name: '${n}'`));
  }
  check('swatch row is a radiogroup with radio items', /accessibilityRole="radiogroup"/.test(iface) && /accessibilityRole="radio"/.test(iface));
  check('swatches wrap in rows of 4 (25% items)', /flexWrap:\s*'wrap'/.test(iface) && /width:\s*'25%'/.test(iface));
  check('swatch target is 44px', /width:\s*(44|touch\.min),\s*\n\s*height:\s*(44|touch\.min)/.test(iface));

  console.log('saved values');
  const { migrateSettings } = await import('../modules/maglev-engine/src/MaglevSettingsStore.ts');
  for (const n of NAMES) check(`saved ${n} is kept`, migrateSettings({ appearance: { accent: n } }).appearance.accent === n);
  for (const bad of ['teal', '', 7, null, 'constructor', 'LIME']) {
    check(`saved ${JSON.stringify(bad)} falls back to lime`, migrateSettings({ appearance: { accent: bad } }).appearance.accent === 'lime');
  }

  console.log('selected chip');
  const chipSrc = read('components/ui/Chip.tsx');
  check('selected chip keeps the tinted fill and accent border', /selected:\s*\{\s*backgroundColor:\s*alpha\(c\.accent,\s*0\.15\),\s*borderColor:\s*c\.accent,\s*borderWidth: 2,/.test(chipSrc));
  check('chip label and count use plain text, never accentText on the tint', !/accentText/.test(chipSrc) && !/countSelected/.test(chipSrc));

  if (failed) {
    console.error(`\n${failed} check(s) failed`);
    process.exit(1);
  }
  console.log('\nall accent checks passed');
})();
