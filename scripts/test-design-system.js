#!/usr/bin/env node
// Design-system checks. Keeps the code honest to DESIGN.md and DESIGN.md honest to the code.
// Plain node, no dependencies. Run: node scripts/test-design-system.js
// Override the scanned root with MAGLEV_ROOT=<dir> (used to prove the checks fail on a bad copy).

const fs = require('fs');
const path = require('path');

const root = process.env.MAGLEV_ROOT ? path.resolve(process.env.MAGLEV_ROOT) : path.join(__dirname, '..');
let failed = 0;

function check(name, problems) {
  if (problems.length === 0) {
    console.log(`  ok   ${name}`);
    return;
  }
  failed++;
  console.error(`  FAIL ${name}`);
  for (const p of problems.slice(0, 40)) console.error(`       ${p}`);
  if (problems.length > 40) console.error(`       ... and ${problems.length - 40} more`);
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(e.name) && !/\.d\.ts$/.test(e.name)) out.push(full);
  }
  return out;
}

const rel = (f) => path.relative(root, f).split(path.sep).join('/');
const read = (f) => fs.readFileSync(f, 'utf8');
const isGenerated = (r) => /\.generated\.tsx?$/.test(r);
const isCommentLine = (line) => /^\s*(\/\/|\/\*|\*)/.test(line);

function scan(dirs, { skip = () => false, test }) {
  const hits = [];
  for (const d of dirs) {
    for (const f of walk(path.join(root, d))) {
      const r = rel(f);
      if (isGenerated(r) || skip(r)) continue;
      read(f).split('\n').forEach((line, i) => {
        if (isCommentLine(line)) return;
        const msg = test(line, r);
        if (msg) hits.push(`${r}:${i + 1}  ${msg}  ${line.trim().slice(0, 80)}`);
      });
    }
  }
  return hits;
}

const DESIGN_EXCEPTION = /design-exception:/;
const FOREGROUND_ACCENT_STYLE = /\bcolor\s*:\s*(?:[^,}\n]*[?:]\s*)?(?:c|colors)\.accent\b/;
const FOREGROUND_ACCENT_PROP = /\bcolor=\{\s*(?:[^}\n]*[?:]\s*)?(?:c|colors)\.accent\b/;

// Allowlist. Each entry says why it is there.
const ALLOW = {
  // ErrorScreen is the crash fallback. It renders outside the providers, with no custom fonts loaded,
  // so its two fontWeight uses sit on system text, where fontWeight works.
  // TODO: give it the Inter faces if the fallback ever loads fonts.
  fontWeight: new Set(['components/ErrorScreen.tsx']),
  // Station passes colors.accent via a `color` prop into its local fill-only artwork helpers
  // (Pixel, Dust, Cross, Spark -> backgroundColor or SVG Path fill). Its text already uses colors.accentText.
  accentFillProp: new Set(['components/highlight/Station.tsx']),
};

// ---------------------------------------------------------------------------------------------
console.log('Colours come from the theme');
check(
  'no hex or rgb/rgba/hsl literals in app, components, context, utils (constants/ and components/brand/ excluded)',
  scan(['app', 'components', 'context', 'utils'], {
    skip: (r) => r.startsWith('components/brand/'),
    test: (line) => {
      if (/['"`]#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})['"`]/.test(line)) return 'hex colour';
      if (/['"`]\s*(rgba?|hsla?)\(/.test(line)) return 'rgb/hsl colour';
      return null;
    },
  }),
);
check(
  'no foreground c.accent or colors.accent in app/ components/ (use accentText for text and icons, or // design-exception:)',
  scan(['app', 'components'], {
    test: (line, r) => {
      if (DESIGN_EXCEPTION.test(line)) return null;
      if (FOREGROUND_ACCENT_STYLE.test(line)) return 'foreground accent style (use accentText)';
      if (!ALLOW.accentFillProp.has(r) && FOREGROUND_ACCENT_PROP.test(line)) return 'foreground accent prop (use accentText)';
      return null;
    },
  }),
);

console.log('Fonts');
check(
  "no fontFamily: 'monospace' anywhere",
  scan(['app', 'components', 'context', 'utils', 'constants'], {
    test: (line) => (/fontFamily\s*:\s*['"]monospace['"]/.test(line) ? "fontFamily 'monospace'" : null),
  }),
);
check(
  'no fontWeight in app/ components/ (custom faces have no synthetic bold; use the Bold/SemiBold slot)',
  scan(['app', 'components'], {
    skip: (r) => ALLOW.fontWeight.has(r),
    test: (line) => (/\bfontWeight\s*:/.test(line) ? 'fontWeight' : null),
  }),
);

console.log('Flat surfaces');
check(
  'no shadow* or elevation style keys in app/ components/',
  scan(['app', 'components'], {
    test: (line) => (/\b(shadowColor|shadowOffset|shadowOpacity|shadowRadius|elevation)\s*:/.test(line) ? 'shadow/elevation' : null),
  }),
);

console.log('One icon family');
check(
  'no other icon libraries imported in app/ components/ context/',
  scan(['app', 'components', 'context'], {
    test: (line) =>
      /(from\s+|require\()\s*['"](@expo\/vector-icons|react-native-vector-icons|lucide[\w-]*|@tabler\/icons[\w-]*|react-native-heroicons|@fortawesome\/[\w-]+|phosphor-react-native)/.test(line)
        ? 'other icon library'
        : null,
  }),
);

// ---------------------------------------------------------------------------------------------
console.log('DESIGN.md matches the code');
const designPath = path.join(root, 'DESIGN.md');
const design = fs.existsSync(designPath) ? read(designPath) : '';
check('DESIGN.md exists', design ? [] : ['DESIGN.md is missing']);

function parseKeys(src, name) {
  // `export const spacing = { xs: 4, ... }` -> { xs: 4, ... }
  const m = src.match(new RegExp(`export const ${name}\\s*=\\s*\\{([^}]*)\\}`));
  if (!m) return null;
  const out = {};
  for (const part of m[1].split(',')) {
    const kv = part.split(':').map((s) => s.trim());
    if (kv.length === 2 && kv[0]) out[kv[0]] = Number(kv[1]);
  }
  return out;
}

if (design) {
  const theme = read(path.join(root, 'constants/theme.ts'));
  const fontStyles = read(path.join(root, 'constants/fontStyles.ts'));
  const spacing = parseKeys(theme, 'spacing');
  const radius = parseKeys(theme, 'radius');

  // ThemeColors keys
  const ifaceBody = theme.match(/export interface ThemeColors\s*\{([\s\S]*?)\n\}/)[1];
  const colorKeys = new Set([...ifaceBody.matchAll(/^\s*(\w+)\s*:/gm)].map((m) => m[1]));

  const colorProblems = [];
  for (const m of design.matchAll(/\bcolors\.(\w+)/g)) {
    if (!colorKeys.has(m[1])) colorProblems.push(`colors.${m[1]} is not in ThemeColors`);
  }
  check('every colors.<role> in DESIGN.md exists in ThemeColors', [...new Set(colorProblems)]);

  // Every role has a row in the colour table.
  const missingRoles = [...colorKeys].filter((k) => !new RegExp(`\\|\\s*\`${k}\`\\s*\\|`).test(design));
  check('every ThemeColors role has a row in the DESIGN.md colour table', missingRoles.map((k) => `no row for ${k}`));

  // Oled values in the colour table.
  const oledMatch = theme.match(/oled:\s*\{([\s\S]*?)\},\s*\n\s*dim:/);
  const oled = {};
  if (oledMatch) for (const m of oledMatch[1].matchAll(/(\w+):\s*'([^']+)'/g)) oled[m[1]] = m[2];
  // accent-derived roles under the default (lime) accent
  const lime = theme.match(/lime:\s*\{\s*bright:\s*'([^']+)'/);
  if (lime) {
    oled.accent = lime[1];
    oled.accentText = lime[1];
  }
  const valueProblems = [];
  for (const m of design.matchAll(/^\|\s*`(\w+)`\s*\|\s*`(#[0-9A-Fa-f]{6})`/gm)) {
    const want = oled[m[1]];
    if (want && want.toLowerCase() !== m[2].toLowerCase()) valueProblems.push(`${m[1]}: DESIGN.md says ${m[2]}, theme.ts oled is ${want}`);
  }
  check('oled colour values in DESIGN.md equal constants/theme.ts', valueProblems);

  // Spacing and radius: keys exist, printed values match.
  function scaleCheck(label, scale, tableName) {
    const problems = [];
    if (!scale) return [`could not parse ${label} from theme.ts`];
    for (const m of design.matchAll(new RegExp(`\\b${tableName}\\.(\\w+)(?:\\s*\\(\\s*(\\d+)\\s*\\))?`, 'g'))) {
      if (!(m[1] in scale)) problems.push(`${tableName}.${m[1]} is not in theme.ts`);
      else if (m[2] !== undefined && Number(m[2]) !== scale[m[1]]) problems.push(`${tableName}.${m[1]}: DESIGN.md says ${m[2]}, code is ${scale[m[1]]}`);
    }
    // Every key appears in the scale table with its value: | `key` | value |
    for (const [k, v] of Object.entries(scale)) {
      const row = design.match(new RegExp(`^\\|\\s*\`${tableName}\\.${k}\`\\s*\\|\\s*(\\d+)\\s*\\|`, 'm'));
      if (!row) problems.push(`no table row for ${tableName}.${k}`);
      else if (Number(row[1]) !== v) problems.push(`${tableName}.${k}: table says ${row[1]}, code is ${v}`);
    }
    return problems;
  }
  check('spacing keys and values in DESIGN.md equal theme.ts', scaleCheck('spacing', spacing, 'spacing'));
  check('radius keys and values in DESIGN.md equal theme.ts', scaleCheck('radius', radius, 'radius'));

  // Type slots
  const slots = [...fontStyles.matchAll(/export const FONT_SLOTS = \[([^\]]*)\]/g)][0][1].match(/'(\w+)'/g).map((s) => s.slice(1, -1));
  const slotProblems = [];
  for (const m of design.matchAll(/\btype\.(\w+)/g)) {
    const ok = slots.includes(m[1]) || ['size', 'family', 'slotAdvance'].includes(m[1]);
    if (!ok) slotProblems.push(`type.${m[1]} is not a slot in theme.ts`);
  }
  for (const s of slots) if (!new RegExp(`type\\.${s}\\b`).test(design)) slotProblems.push(`type.${s} is not mentioned`);
  check('every type slot in DESIGN.md exists, and every slot is mentioned', [...new Set(slotProblems)]);

  // Components
  const index = read(path.join(root, 'components/ui/index.ts'));
  const exported = [...index.matchAll(/^export \{ ([^}]+) \} from/gm)].flatMap((m) => m[1].split(',').map((s) => s.trim()));
  check(
    'every export of components/ui/index.ts is mentioned in DESIGN.md',
    exported.filter((n) => !new RegExp(`\\b${n}\\b`).test(design)).map((n) => `${n} is not mentioned`),
  );
}

// ---------------------------------------------------------------------------------------------
console.log('Live fonts and one motion set');

// `type.*` reads the current font style at call time. A style built at module level freezes the font style from
// app start, so it ignores a live Clean/Retro/Mono switch. Split a file into top-level statements and flag any
// `const x = ...` that evaluates `type.` at load (a function or arrow before the `type.` runs per call: fine).
function topLevelStatements(source) {
  // Blank out comments (keeping newlines) so a leading doc comment never hides the statement under it.
  const src = source.replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`])\/\/[^\n]*/g, (m, p1) => (p1 === undefined ? '' : p1) + m.slice((p1 || '').length).replace(/[^\n]/g, ' '));
  const out = [];
  let depth = 0;
  let start = 0;
  let i = 0;
  let line = 1;
  let startLine = 1;
  const n = src.length;
  const push = (end) => {
    out.push({ text: src.slice(start, end), line: startLine });
    start = end;
    startLine = line;
  };
  while (i < n) {
    const ch = src[i];
    if (ch === '\n') line++;
    if (ch === '/' && src[i + 1] === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      const end = e < 0 ? n : e + 2;
      line += (src.slice(i, end).match(/\n/g) || []).length;
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      i++;
      while (i < n && src[i] !== ch) {
        if (src[i] === '\\') i++;
        if (src[i] === '\n') line++;
        i++;
      }
      i++;
      continue;
    }
    if ('({['.includes(ch)) depth++;
    else if (')}]'.includes(ch)) {
      depth--;
      if (depth === 0 && ch === '}' && /^\s*(export\s+)?(default\s+)?(async\s+)?(function|class|interface|enum)\b/.test(src.slice(start, i))) push(i + 1);
    } else if (ch === ';' && depth === 0) push(i + 1);
    i++;
  }
  push(n);
  return out;
}

function moduleLevelTypeUse(src) {
  const hits = [];
  for (const s of topLevelStatements(src)) {
    const t = s.text.replace(/^\s+/, '');
    if (!/^(export\s+)?(const|let|var)\s/.test(t)) continue;
    const eq = t.indexOf('=');
    if (eq < 0) continue;
    const body = t.slice(eq + 1);
    const first = body.search(/\btype\./);
    if (first < 0) continue;
    if (/=>|\bfunction\b/.test(body.slice(0, first))) continue;
    const lead = (s.text.slice(0, s.text.length - t.length).match(/\n/g) || []).length;
    hits.push({ line: s.line + lead, head: t.split('\n')[0].trim().slice(0, 70) });
  }
  return hits;
}

{
  const problems = [];
  for (const d of ['app', 'components']) {
    for (const f of walk(path.join(root, d))) {
      const r = rel(f);
      if (isGenerated(r)) continue;
      for (const h of moduleLevelTypeUse(read(f))) problems.push(`${r}:${h.line}  module-level style reads type.*  ${h.head}`);
    }
  }
  check('no module-level StyleSheet.create or object spreads type.* in app/ or components/ (use makeStyles(colors) in useMemo)', problems);
}

// Every animation length is a token from constants/theme.ts (`motion.duration`, `motion.loop`), never a bare number.
// A bare number is allowed only with `// design-exception: <why>` (or the block form) on the same line. Timers that are
// not animation (setTimeout, setInterval, debounce) are not checked.
// Files allowed a bare duration. Empty: every animation reads `motion`. Add an entry only with a reason.
const DURATION_ALLOW = new Set([]);
const numericConsts = (text) => {
  const names = new Set();
  for (const m of text.matchAll(/^\s*(?:export\s+)?const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*[\d_.]+\s*;(.*)$/gm)) {
    if (!DESIGN_EXCEPTION.test(m[2])) names.add(m[1]);
  }
  return names;
};
{
  const problems = [];
  for (const d of ['app', 'components']) {
    for (const f of walk(path.join(root, d))) {
      const r = rel(f);
      if (isGenerated(r) || DURATION_ALLOW.has(r)) continue;
      const text = read(f);
      const consts = numericConsts(text);
      text.split('\n').forEach((line, i) => {
        if (isCommentLine(line) || DESIGN_EXCEPTION.test(line)) return;
        let msg = null;
        if (/\bduration:\s*[^,}\n]*\b\d/.test(line)) msg = 'numeric duration literal';
        else if (/\bAnimated\.delay\(\s*\d|\bwithDelay\(\s*\d/.test(line)) msg = 'numeric delay literal';
        else if (/\bwithTiming\([^,]+,\s*\d/.test(line)) msg = 'numeric withTiming duration';
        else {
          const m = line.match(/\bduration:\s*([A-Za-z_][A-Za-z0-9_]*)\b/);
          if (m && consts.has(m[1])) msg = `duration comes from a local number constant ${m[1]}`;
        }
        if (msg) problems.push(`${r}:${i + 1}  ${msg}  ${line.trim().slice(0, 80)}`);
      });
    }
  }
  check('no bare animation duration in app/ or components/ (use motion.duration.* or motion.loop.*, or // design-exception:)', problems);
}

// Every file that runs an animation also honours reduce motion: it reads useReduceMotion / useMotion, goes through animateTo,
// or takes a `reduce` / `reduceMotion` value from its caller.
const REDUCE_ALLOW = {
  // Add `'path': 'why'` here only when a file legitimately cannot read reduce motion.
};
{
  const problems = [];
  for (const d of ['app', 'components']) {
    for (const f of walk(path.join(root, d))) {
      const r = rel(f);
      if (isGenerated(r) || REDUCE_ALLOW[r]) continue;
      const code = read(f)
        .split('\n')
        .filter((l) => !isCommentLine(l))
        .join('\n');
      if (!/\b(Animated\.timing|Animated\.loop|withTiming|withRepeat)\b/.test(code)) continue;
      if (/\b(useReduceMotion|useMotion|animateTo)\b|\breduce(Motion)?\b/.test(code)) continue;
      problems.push(`${r}  runs an animation but never reads reduce motion`);
    }
  }
  check('every file that animates reads reduce motion (useReduceMotion, useMotion, animateTo or a reduce param)', problems);
}

console.log('Touch targets');
// The minimum touch target is `touch.min`, never a bare 44, so it can't drift from DESIGN.md. A drawing that happens
// to be 44 wide says `// design-exception: <why>` on its line.
check(
  'no hardcoded 44 dp minHeight/minWidth/height/width in app/ or components/ (use touch.min, or // design-exception:)',
  scan(['app', 'components'], {
    test: (line) =>
      /\b(?:minHeight|minWidth|height|width)\s*:\s*44\b/.test(line) && !DESIGN_EXCEPTION.test(line) ? 'hardcoded 44 (use touch.min)' : null,
  }),
);

console.log('One text input, one modal primitive, token font sizes');
check(
  'no raw <TextInput in app/ or components/ outside components/ui/ (use TextField)',
  scan(['app', 'components'], {
    skip: (r) => r.startsWith('components/ui/'),
    test: (line) => (/<TextInput\b/.test(line) ? 'raw <TextInput' : null),
  }),
);
check(
  'no raw <Modal in app/ or components/ outside components/ui/ (use Sheet or Dialog)',
  scan(['app', 'components'], {
    skip: (r) => r.startsWith('components/ui/'),
    test: (line) => (/<Modal\b/.test(line) ? 'raw <Modal' : null),
  }),
);
check(
  'no raw <Pressable in components/ outside components/ui/, components/brand/ or ErrorScreen (use PressableScale, or // design-exception:)',
  scan(['components'], {
    skip: (r) => r.startsWith('components/ui/') || r.startsWith('components/brand/') || r === 'components/ErrorScreen.tsx',
    test: (line) => (/<Pressable\b/.test(line) && !/\/\/\s*design-exception:/.test(line) ? 'raw <Pressable (use PressableScale)' : null),
  }),
);
// Sizes come from `type.size.*` (or a constant built from it). A bare number is allowed only for fixed geometry,
// with `// design-exception: <why>` on the same line.
check(
  'no numeric fontSize: <number> in app/ or components/ without a // design-exception: on the line',
  scan(['app', 'components'], {
    test: (line) => (/\bfontSize:\s*\d/.test(line) && !/\/\/\s*design-exception:/.test(line) ? 'numeric fontSize' : null),
  }),
);

// ---------------------------------------------------------------------------------------------
console.log('Sheet and dialog footers');

// Two short actions at the end of a Sheet or Dialog go in `ButtonPair` (DESIGN.md).
// Pre-existing layouts that cannot use ButtonPair (3-action rows, MorphButton, or non-footer inline controls) are listed here with a reason.
const FOOTER_ROW_ALLOW = new Set([]);
const BUTTON_PAIR_ALLOW = new Set([]);

// 1. Hand-rolled `flexDirection: 'row'` + `justifyContent: 'flex-end'` footer styles in Sheet/Dialog files.
{
  const problems = [];
  for (const d of ['app', 'components']) {
    for (const f of walk(path.join(root, d))) {
      const r = rel(f);
      if (isGenerated(r) || r.startsWith('components/ui/') || FOOTER_ROW_ALLOW.has(r)) continue;
      const text = read(f);
      if (!/<(Sheet|Dialog)\b/.test(text)) continue;
      const lines = text.split('\n');
      for (const m of text.matchAll(/(\w+)\s*:\s*\{([^{}]*)\}/g)) {
        const body = m[2];
        if (!/\bflexDirection\s*:\s*['"]row['"]/.test(body)) continue;
        if (!/\bjustifyContent\s*:\s*['"]flex-end['"]/.test(body)) continue;
        if (/\bposition\s*:\s*['"]absolute['"]/.test(body)) continue;
        const lineNum = text.slice(0, m.index).split('\n').length;
        const prevLine = lineNum > 1 ? lines[lineNum - 2] : '';
        if (DESIGN_EXCEPTION.test(m[0]) || DESIGN_EXCEPTION.test(prevLine)) continue;
        problems.push(`${r}:${lineNum}  hand-rolled right-aligned row style '${m[1]}' in Sheet/Dialog file (use ButtonPair or // design-exception:)`);
      }
    }
  }
  check('no hand-rolled flexDirection row + justifyContent flex-end footer styles in Sheet/Dialog files (use ButtonPair)', problems);
}

// 2. Consecutive two-button `<Button` siblings inside `<Sheet` or `<Dialog` outside `<ButtonPair>`.
function findStackedSheetButtons(text) {
  const lines = text.split('\n');
  const hits = [];
  let inSheetOrDialog = 0;
  let inButtonPair = 0;
  let inMap = false;
  let run = [];

  const flush = () => {
    if (run.length === 2) {
      const firstLine = run[0];
      const lastLine = run[run.length - 1];
      const windowText = lines.slice(Math.max(0, firstLine - 2), lastLine + 1).join('\n');
      if (!DESIGN_EXCEPTION.test(windowText)) {
        hits.push(firstLine + 1);
      }
    }
    run = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (isCommentLine(line) || /^\{\s*\/\*[\s\S]*\*\/\s*\}$/.test(trimmed)) continue;

    if (/<(Sheet|Dialog)\b/.test(line)) {
      flush();
      inSheetOrDialog++;
    }
    if (/<ButtonPair\b/.test(line)) {
      flush();
      inButtonPair++;
    }

    if (inSheetOrDialog > 0 && inButtonPair === 0) {
      if (/\.map\s*\(/.test(line)) {
        flush();
        inMap = true;
      }
      if (inMap && /^\s*\)\}/.test(line)) {
        inMap = false;
        continue;
      }
      if (!inMap) {
        if (/<Button\b/.test(line)) {
          // A ternary branch like `a ? <Button .../> : <Button .../>` on one line renders one button, not two.
          const btnCount = (line.match(/<Button\b/g) || []).length;
          if (btnCount === 1) run.push(i);
          else flush();
        } else if (
          !/<View\b[^>]*\/>\s*$/.test(trimmed) &&
          /<\/?(View|ScrollView|FlatList|Text|TextField|ListRow|Banner|Chip|Toggle|RangeSlider|SectionHeader|Card|PressableScale|MorphButton|Animated\.View)\b|<\/?>|^\s*:\s*\(/.test(
            line,
          )
        ) {
          flush();
        }
      }
    }

    if (/<\/ButtonPair>/.test(line)) {
      flush();
      inButtonPair = Math.max(0, inButtonPair - 1);
    }
    if (/<\/(Sheet|Dialog)>/.test(line)) {
      flush();
      inSheetOrDialog = Math.max(0, inSheetOrDialog - 1);
    }
  }
  flush();
  return hits;
}

{
  const problems = [];
  for (const d of ['app', 'components']) {
    for (const f of walk(path.join(root, d))) {
      const r = rel(f);
      if (isGenerated(r) || r.startsWith('components/ui/') || BUTTON_PAIR_ALLOW.has(r)) continue;
      const text = read(f);
      if (!/<(Sheet|Dialog)\b/.test(text)) continue;
      for (const lineNum of findStackedSheetButtons(text)) {
        problems.push(`${r}:${lineNum}  two consecutive <Button> siblings in Sheet/Dialog outside <ButtonPair> (use ButtonPair or // design-exception:)`);
      }
    }
  }
  check('no unannotated consecutive <Button> pairs inside <Sheet>/<Dialog> outside <ButtonPair>', problems);
}

// 3. The main action is the lowest button and the only filled one. The JSX is parsed (scripts/lib/button-footers.js).
const { findFooterProblems, findPairLooks } = require('./lib/button-footers');

// Files that still break the rule: [buttons below the main one, extra filled buttons, why]. A listed file may only get
// better: one fault more fails, and so does one fewer until its numbers here are lowered or the entry is deleted.
const FOOTER_ORDER_ALLOW = {
  'app/add-torrent.tsx': [4, 0, 'debrid cards in the page: Download directly under their main button'],
  'app/download/[id].tsx': [2, 0, 'in-page action block'],
  // Cards and pages that are not a footer.
  'app/debrid/[id].tsx': [1, 0, 'in-page action block'],
  'app/settings/storage.tsx': [1, 0, 'Use default folder under Change folder'],
  'components/ErrorScreen.tsx': [1, 0, 'crash screen: Copy details under Reload'],
  'components/videoSites/SignInBlock.tsx': [1, 0, 'missing site: preserve retry then Browser order'],
  'components/detail/DoneActions.tsx': [1, 0, 'Share and Open folder under Open'],
  'components/tips/TipCard.tsx': [1, 0, 'end of a topic: the other choice under Next'],
  'components/transfers/TeachingEmptyState.tsx': [1, 0, 'empty state mid-screen'],
};

/** Holds what a file has against what the list expects of it: faults the list does not cover, and entries to shrink. */
function judgeFooterList(allow, found) {
  const fresh = [];
  const stale = [];
  for (const r of new Set([...Object.keys(found), ...Object.keys(allow)])) {
    const faults = found[r] || [];
    const [below, two] = allow[r] || [0, 0];
    const two_ = faults.filter((p) => p.what === 'two filled buttons').length;
    const below_ = faults.length - two_;
    if (below_ > below || two_ > two) {
      const listed = allow[r] ? ` (listed: ${below} below, ${two} filled; now ${below_} and ${two_})` : '';
      fresh.push(...faults.map((p) => `${r}:${p.line}  ${p.what}${listed}`));
    } else if (below_ < below || two_ < two) {
      stale.push(faults.length ? `${r}  now has ${below_} below and ${two_} filled: lower its numbers` : `${r}  no longer breaks the rule`);
    }
  }
  return { fresh, stale };
}

{
  const found = {};
  for (const d of ['app', 'components']) {
    for (const f of walk(path.join(root, d))) {
      const r = rel(f);
      if (isGenerated(r) || !r.endsWith('.tsx') || r.startsWith('components/ui/')) continue;
      const faults = findFooterProblems(read(f), r);
      if (faults.length) found[r] = faults;
    }
  }
  const { fresh, stale } = judgeFooterList(FOOTER_ORDER_ALLOW, found);
  check('sheets, dialogs and footers keep the main action lowest, with one filled button', fresh);
  check('every footer-order exception is still needed, at its listed numbers', stale);

  // A main button alone in a sheet leaves no way out where the thumb is. These close the sheet themselves.
  const LONE_ALLOW = {
    'components/browser/PrivateModeDialog.tsx': 'Retry is the only safe action after private WebViews have detached and cookie cleanup failed',
    'app/add-links.tsx': 'Done closes the options, which apply as they change',
    'app/download-options.tsx': 'Done closes the language list, which applies as it changes',
    'components/assistant/CapabilitiesSheet.tsx': 'Got it closes a text',
    'components/search/CloudflareSolverSheet.tsx': 'Close, while there is no check to solve',
    'components/tips/TipsSheets.tsx': 'Got it closes a tip',
    'components/browser/PopupCard.tsx': 'Block is the safe answer and closes the card',
  };
  const lone = {};
  for (const d of ['app', 'components']) {
    for (const f of walk(path.join(root, d))) {
      const r = rel(f);
      if (isGenerated(r) || !r.endsWith('.tsx') || r.startsWith('components/ui/')) continue;
      const hits = findFooterProblems(read(f), r, { lone: true });
      if (hits.length) lone[r] = hits;
    }
  }
  check('a sheet\'s main button has Cancel or Close beside it, or a reason not to', [
    ...Object.entries(lone).filter(([r]) => !LONE_ALLOW[r]).flatMap(([r, hits]) => hits.map((p) => `${r}:${p.line}  ${p.what}`)),
    ...Object.keys(LONE_ALLOW).filter((r) => !lone[r]).map((r) => `${r}  has a way out now: take it off the list`),
    ...(findFooterProblems('const x = () => <Sheet><Button label="Add" /></Sheet>;', 'x.tsx', { lone: true }).length === 1 ? [] : ['the check misses a lone main button']),
    ...(findFooterProblems('const x = () => <Sheet><ButtonPair><Button label="Add" /><Button label="Cancel" variant="secondary" /></ButtonPair></Sheet>;', 'x.tsx', { lone: true }).length ? ['the check fails a good pair'] : []),
  ]);

  const below = { line: 1, what: 'a button below the main action' };
  const listed = { 'a.tsx': [1, 0, 'why'] };
  const problems = [];
  const expect = (name, faults, fresh_, stale_) => {
    const got = judgeFooterList(listed, { 'a.tsx': faults });
    if (!!got.fresh.length !== fresh_ || !!got.stale.length !== stale_) problems.push(name);
  };
  expect('a listed file at its numbers passes', [below], false, false);
  expect('a new fault in a listed file fails', [below, below], true, false);
  expect('another kind of fault in a listed file fails', [{ line: 2, what: 'two filled buttons' }], true, false);
  expect('a fixed file must leave the list', [], false, true);
  check('the footer list fails on a new fault and on a fixed one', problems);
}

// The footer check must catch broken footers and pass good ones, or a silent parser change would turn it off.
{
  const primary = '<Button label="Start" />';
  const quiet = '<Button label="Cancel" variant="ghost" />';
  const samples = [
    ['a button below the main one in a sheet', `<Sheet>${primary}${quiet}</Sheet>`, 'a button below the main action'],
    ['a button below the main one in a dialog\'s actions', `<Dialog actions={<>${primary}${quiet}</>} />`, 'a button below the main action'],
    ['a button below the pair', `<View style={styles.footer}><ButtonPair>${primary}${quiet}</ButtonPair>${quiet}</View>`, 'a button below the main action'],
    ['a filled button on the Cancel side', `<Sheet><ButtonPair>${quiet}${primary}</ButtonPair></Sheet>`, 'a button below the main action'],
    ['a button below a delete confirm', `<Sheet><Button label="Delete" variant="danger" />${quiet}</Sheet>`, 'a button below the main action'],
    ['two filled buttons', `<Sheet>${primary}<ButtonPair>${primary}${quiet}</ButtonPair></Sheet>`, 'two filled buttons'],
    ['quiet buttons above the pair', `<Sheet>${quiet}<ButtonPair>${primary}${quiet}</ButtonPair></Sheet>`, null],
    ['either of two main buttons', `<Sheet>{a ? ${primary} : <MorphButton label="Start" />}</Sheet>`, null],
    ['one main button per state', `<Sheet>{s === 'a' && ${primary}}{(s === 'b' || s === 'c') && ${primary}}</Sheet>`, null],
    ['a red button on the Cancel side', `<Sheet><ButtonPair>${quiet}<Button label="Remove" variant="danger" /></ButtonPair></Sheet>`, 'a button below the main action'],
    ['keepOrder with the main button first', `<Sheet><ButtonPair keepOrder>${primary}${quiet}</ButtonPair></Sheet>`, 'a button below the main action'],
    ['keepOrder with Cancel then the main button', `<Sheet><ButtonPair keepOrder>${quiet}${primary}</ButtonPair></Sheet>`, null],
    ['a filled variant the check cannot read', `<Sheet>{list.map((b) => <Button variant={b.variant} />)}${quiet}</Sheet>`, 'a button below the main action'],
    ['a variant held "as const"', `<Sheet><Button variant={'primary' as const} />${quiet}</Sheet>`, 'a button below the main action'],
    ['a variant held in a variable', `<Sheet><Button variant={kind} />${quiet}</Sheet>`, 'a button below the main action'],
    ['a button behind ||', `<Sheet>${primary}{busy || ${quiet}}</Sheet>`, 'a button below the main action'],
    ['a FloatingSheet', `<FloatingSheet><Button variant="danger" />${quiet}</FloatingSheet>`, 'a button below the main action'],
    ['a state and its opposite', `<Sheet>{s === 'a' && ${primary}}{s !== 'a' && ${primary}}</Sheet>`, null],
    ['one main button per step number', `<Sheet>{step === 1 && ${primary}}{step === 2 && ${primary}}</Sheet>`, null],
    ['a filled button drawn by .map', `<Sheet>{['A', 'B'].map((l) => <Button label={l} />)}</Sheet>`, 'two filled buttons'],
    ['a filled button drawn by Array.from', `<Sheet>{Array.from(list, (l) => <Button label={l} />)}</Sheet>`, 'two filled buttons'],
    ['a quiet button drawn by .map', `<Sheet>{['A', 'B'].map((l) => <Button label={l} variant="secondary" />)}${primary}</Sheet>`, null],
    ['the main action picked out of a list', `<Sheet>{list.filter((b) => b.variant === 'primary').map((b) => <Button label={b.label} />)}</Sheet>`, null],
    ['a filtered list of filled buttons', `<Sheet>{list.filter((b) => b.on).map((b) => <Button label={b.label} />)}</Sheet>`, 'two filled buttons'],
    ['only the first mapped button filled', `<Sheet>{list.map((l, i) => <Button label={l} variant={i === 0 ? 'primary' : 'secondary'} />)}</Sheet>`, null],
  ];
  const problems = [];
  for (const [name, jsx, want] of samples) {
    const got = findFooterProblems(`const x = () => ${jsx};`).map((p) => p.what);
    if (want ? !got.includes(want) : got.length) problems.push(`${name}: expected ${want || 'no problem'}, got ${got.join(', ') || 'no problem'}`);
  }
  check('the footer check fails on broken samples and passes good ones', problems);
}

// In a pair the main button is always filled, red or not, and the other one has an outline, so the place and the look agree.
{
  const problems = [];
  for (const d of ['app', 'components']) {
    for (const f of walk(path.join(root, d))) {
      const r = rel(f);
      if (isGenerated(r) || !r.endsWith('.tsx')) continue;
      for (const p of findPairLooks(read(f), r)) problems.push(`${r}:${p.line}  ${p.what}`);
    }
  }
  const samples = [
    ['<ButtonPair><Button label="Remove" variant="danger" /><Button label="Cancel" variant="secondary" /></ButtonPair>', 'a red main button without a fill'],
    ['<ButtonPair><Button label="Save" /><Button label="Cancel" variant="ghost" /></ButtonPair>', 'a quiet button without an outline'],
    ['<ButtonPair keepOrder><Button label="Cancel" variant="ghost" /><Button label="Save" /></ButtonPair>', 'a quiet button without an outline'],
    ["<ButtonPair><Button label=\"Go\" variant={bad ? 'danger' : 'primary'} /><Button label=\"Cancel\" variant=\"secondary\" /></ButtonPair>", 'a red main button without a fill'],
    ['<ButtonPair><Button label="Delete" variant="dangerFilled" /><Button label="Cancel" variant="secondary" /></ButtonPair>', null],
  ];
  for (const [jsx, want] of samples) {
    const got = findPairLooks(`const x = () => ${jsx};`).map((p) => p.what).join();
    if (got !== (want || '')) problems.push(`sample ${jsx}: got ${got || 'nothing'}`);
  }
  check('in a ButtonPair the main button is filled and the other one is outlined', problems);
}

// 4. ButtonPair draws Cancel before the main action, so what is seen, read by TalkBack and tabbed through agree:
// Cancel left of or above the main action. `keepOrder` draws the children as written.
{
  const ts = require('typescript');
  const React = require('react');
  const source = read(path.join(root, 'components/ui/ButtonPair.tsx'));
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
  const problems = [];
  const draw = (stacked, keepOrder, { hug, row, fontScale = 1, window = 360 } = {}) => {
    const stubs = {
      react: { ...React, useState: (v) => [v === null ? (stacked ? 1 : null) : row ?? v, () => {}], useRef: (v) => ({ current: v }) },
      'react-native': { View: 'View', StyleSheet: { create: (s) => s }, useWindowDimensions: () => ({ fontScale, width: window }) },
      '../../constants/theme': { spacing: { sm: 8 } },
    };
    const module = { exports: {} };
    new Function('require', 'module', 'exports', js)((n) => stubs[n], module, module.exports);
    const children = [React.createElement('Button', { label: 'main' }), React.createElement('Button', { label: 'cancel' })];
    const drawn = module.exports.ButtonPair({ children, keepOrder, hug });
    const style = Object.assign({}, ...[].concat(drawn.props.style).filter(Boolean));
    if (style.flexDirection !== 'row') problems.push(`flexDirection '${style.flexDirection}' draws the buttons in another order than they are read`);
    const halves = React.Children.toArray(drawn.props.children);
    draw.basis = halves.map((half) => Object.assign({}, ...half.props.style).flexBasis).join();
    return halves.map((half) => half.props.children.props.label).join(', ');
  };
  for (const stacked of [false, true]) {
    for (const [keepOrder, want] of [[false, 'cancel, main'], [true, 'main, cancel']]) {
      const got = draw(stacked, keepOrder);
      if (got !== want) problems.push(`${stacked ? 'stacked' : 'side by side'}${keepOrder ? ', keepOrder' : ''}: drawn ${got}; expected ${want}`);
    }
  }
  // `hug`: when two halves do not fit, each button takes the width of its label, and the row wraps only when the two together are too wide.
  for (const [name, stacked, opts, want] of [
    ['two halves that fit stay halves', false, { hug: true, row: 320 }, '132,132'],
    // The first frame, before the row is measured, already has the final layout: a stack that turns into a row is seen as a flash.
    ['the first frame, 200 percent text at 320 dp', false, { hug: true, window: 320, fontScale: 2 }, 'auto,auto'],
    ['the first frame, 200 percent text on a wide window', false, { hug: true, window: 800, fontScale: 2 }, '264,264'],
    ['200 percent text at 320 dp', false, { hug: true, row: 280, fontScale: 2 }, 'auto,auto'],
    ['a label that needs two lines in its half', true, { hug: true, row: 320 }, 'auto,auto'],
    ['without hug it stacks', true, { row: 320 }, '100%,100%'],
  ]) {
    const got = draw(stacked, false, opts);
    if (got !== 'cancel, main') problems.push(`${name}: drawn ${got}`);
    if (draw.basis !== want) problems.push(`${name}: widths ${draw.basis}; expected ${want}`);
  }
  check('ButtonPair draws and reads Cancel then the main action, in a row and stacked', [...new Set(problems)]);
}

// 5. Deleting files: two red buttons in one place, so the second ignores a finger that comes too soon (specs/delete-guard).
{
  const ts = require('typescript');
  const React = require('react');
  const load = (file, stubs, extra = {}) => {
    const p = path.join(root, file);
    if (!fs.existsSync(p)) return {};
    const js = ts.transpileModule(read(p), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', 'performance', js)((n) => (n in stubs ? stubs[n] : {}), module, module.exports, extra.performance);
    return module.exports;
  };
  const guard = load('components/ui/pressGuard.ts', {});
  const problems = [];
  if (!guard.tooSoon) problems.push('components/ui/pressGuard.ts has no tooSoon()');
  else {
    if (!guard.tooSoon(1000, 1000) || !guard.tooSoon(1000, 1499)) problems.push('a finger in the first half second is not ignored');
    if (guard.tooSoon(1000, 1500)) problems.push('a finger after half a second is ignored');
    if (!guard.fromTouch({ nativeEvent: { touches: [] } })) problems.push('a finger is not seen as a touch');
    if (guard.fromTouch({ nativeEvent: {} }) || guard.fromTouch(undefined)) problems.push('a TalkBack or switch press is taken for a finger');
  }
  check('the press guard ignores a finger for half a second, and never TalkBack or a switch', problems);

  // The real Button, with a clock and hooks that keep their value between renders.
  const wrong = [];
  let now = 0;
  const cells = [];
  let at = 0;
  let effects = [];
  const hooks = {
    ...React,
    useMemo: (f) => f(),
    useEffect: () => {},
    useRef: (v) => (cells[at] ??= { current: v }, cells[at++]),
    useLayoutEffect: (f, deps) => { const i = at++; if (!cells[i] || deps.some((d, n) => d !== cells[i][n])) { cells[i] = deps; effects.push(f); } },
  };
  let reader = false;
  const { Button } = load('components/ui/Button.tsx', {
    react: { ...hooks, default: hooks, __esModule: true },
    'react-native': { Animated: { Value: class {} }, StyleSheet: { create: (s) => s }, Text: 'Text', View: 'View', useWindowDimensions: () => ({ fontScale: 1 }) },
    '../../context/ThemeContext': { useTheme: () => ({ colors: {} }) },
    '../../constants/theme': { motion: { loop: {}, duration: {} }, radius: {}, spacing: {}, type: { size: {} }, touch: {} },
    '../../constants/perTheme': load('constants/perTheme.ts', {}),
    '../PixelIcon': { PixelIcon: 'PixelIcon' },
    './PressableScale': { PressableScale: 'PressableScale' },
    '../motion': { useReduceMotion: () => false },
    '../../utils/debug/debugControls': { useDebugButton: () => {} },
    './useScreenReader': { useScreenReader: () => reader },
    './pressGuard': guard,
  }, { performance: { now: () => now } });
  let pressed = 0;
  const draw = (props) => {
    at = 0;
    effects = [];
    const el = Button({ label: 'Delete', onPress: () => pressed++, ...props });
    effects.forEach((f) => f());
    return el.props;
  };
  const tap = (el, down, up) => { pressed = 0; now = down; el.onPressIn?.({}); now = up; el.onPress({ nativeEvent: { touches: [] } }); return pressed; };
  now = 1000;
  let el = draw({ guardKey: 'ask' });
  if (tap(el, 1100, 1150) !== 0) wrong.push('a tap right after the button appears goes through');
  if (tap(el, 1600, 1650) !== 1) wrong.push('a tap after half a second is lost');
  now = 2000;
  el = draw({ guardKey: 'confirm' });
  if (tap(el, 2100, 2150) !== 0) wrong.push('the second tap of a double tap goes through');
  if (tap(el, 2400, 2700) !== 0) wrong.push('a finger that came down too soon and lifted later goes through');
  now = 2900;
  el = draw({ guardKey: 'confirm', label: 'Delete 3 GB' });
  if (tap(el, 2950, 3000) !== 1) wrong.push('a new size in the label starts the wait again');
  now = 4000;
  el = draw({ guardKey: 'again' });
  pressed = 0;
  now = 4010;
  el.onPress({ nativeEvent: {} });
  if (pressed !== 1) wrong.push('a switch press is held back');
  reader = true;
  el = draw({ guardKey: 'reader' });
  if (tap(el, 4020, 4030) !== 1) wrong.push('a TalkBack press is held back');
  reader = false;
  now = 5000;
  el = draw({});
  if (tap(el, 5001, 5002) !== 1) wrong.push('a button without guardKey waits');
  check('a Button with guardKey drops a tap that began too soon after it appeared or changed', wrong);
}

// The shared delete sheet, drawn with the real component: what each step shows, and what each button does.
{
  const ts = require('typescript');
  const React = require('react');
  const js = ts.transpileModule(read(path.join(root, 'components/transfers/DeleteSheet.tsx')), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText;
  const cells = [];
  let at = 0;
  const hooks = { ...React, useMemo: (f) => f(), useEffect: () => {}, useState: (v) => { const i = at++; if (!(i in cells)) cells[i] = v; return [cells[i], (n) => { cells[i] = n; }]; } };
  const stubs = {
    react: { ...hooks, default: hooks, __esModule: true },
    'react-native': { View: 'View', Text: 'Text', StyleSheet: { create: (s) => s } },
    '../../constants/copy': { storageCopy: { someMayStay: 'Some may stay.' }, banners: { detail: { deleteFailed: { title: 'Failed' } } } },
    '../../constants/theme': { spacing: {}, type: { size: {} } },
    '../../constants/format': { formatBytes: () => '2.9 GB' },
    '../../constants/haptics': { haptic: () => {} },
    '../../context/ThemeContext': { useTheme: () => ({ colors: {} }) },
    '../ui': { Banner: 'Banner', Button: 'Button', ButtonPair: 'ButtonPair', Sheet: 'Sheet' },
  };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', js)((n) => stubs[n], module, module.exports);
  const said = [];
  const open = { visible: true, count: 1, bytes: 3e9, onClose: () => said.push('close'), onConfirm: (f) => said.push(f ? 'delete' : 'keep') };
  const draw = (props) => {
    let tree;
    // The step changes while drawing when the sheet opens, as React allows; draw again until it settles.
    for (let i = 0; i < 3; i++) { at = 0; tree = module.exports.DeleteSheet({ ...open, ...props }); }
    const buttons = [];
    const visit = (n, pair) => React.Children.forEach(n, (c) => {
      if (!c || !c.props) return;
      if (c.type === 'Button') buttons.push({ ...c.props, pair });
      else visit(c.props.children, pair || c.type === 'ButtonPair');
    });
    visit(tree);
    return buttons;
  };
  const problems = [];
  const red = (b) => b.filter((x) => x.variant === 'dangerFilled');
  const labels = (b) => b.map((x) => x.label + (x.pair ? '*' : '')).join(', ');
  const ask = draw();
  if (labels(ask) !== 'Remove transfer, keep files, Delete files*, Cancel*') problems.push(`first step shows ${labels(ask)}`);
  if (red(ask).length !== 1 || !red(ask)[0]?.guardKey) problems.push('the first red button is not filled and guarded');
  red(ask)[0]?.onPress();
  const confirm = draw();
  if (labels(confirm) !== 'Delete files permanently*, Cancel*') problems.push(`second step shows ${labels(confirm)}`);
  if (red(confirm).length !== 1 || !red(confirm)[0]?.guardKey || red(confirm)[0].guardKey === red(ask)[0]?.guardKey) problems.push('the second red button does not start its own wait');
  if (said.length) problems.push('the first tap already did something');
  red(confirm)[0]?.onPress();
  if (said.join() !== 'delete') problems.push('the second tap does not delete');
  // Sliding out: a third quick tap does nothing now, and the next sheet starts at the first question.
  red(draw({ visible: false }))[0]?.onPress();
  if (said.join() !== 'delete') problems.push('a tap on the closing sheet deletes again');
  if (!labels(draw()).startsWith('Remove transfer, keep files')) problems.push('opened again, the sheet does not ask the first question');
  red(draw())[0]?.onPress();
  const restricted = draw({ count: 2, keepOnly: true });
  if (labels(restricted) !== 'Remove transfers, keep files*, Cancel*') problems.push('an inaccessible member must restrict the whole selection');
  restricted[0]?.onPress();
  if (said.join() !== 'delete,keep') problems.push('a restricted confirmation can only keep files');
  const unknown = draw({ bytes: 0 });
  if (labels(unknown) !== 'Delete files permanently*, Cancel*') problems.push('with no known size the second button reads like the first');
  check('the delete sheet asks twice, in one place, with a second button that reads differently', problems);

  const own = [];
  for (const f of ['app/torrent/[id].tsx', 'app/download/[id].tsx', 'app/debrid/[id].tsx', 'app/free-space.tsx', 'app/(tabs)/index.tsx']) {
    if (!/import \{ DeleteSheet \} from '[./]+components\/transfers\/DeleteSheet'/.test(read(path.join(root, f)))) own.push(`${f}  deletes files without the shared DeleteSheet`);
  }
  check('every page that deletes files uses the shared delete sheet', own);
}

// Buttons that arrive under a finger, a footer that must leave room for the page, and a label too long for half a row.
{
  const src = (f) => read(path.join(root, f));
  const button = (text, has) => (text.match(/<Button\b[\s\S]*?\/>/g) || []).find((b) => b.includes(has)) || '';
  const guard = (f, has) => (/\bguardKey=/.test(button(src(f), has)) ? [] : [`${f}  ${has} takes a tap in its first half second`]);
  check('Start over, which takes the place of Use link, ignores a double tap', guard('components/transfers/RelinkChoice.tsx', 'label={RELINK.startOver}'));
  check('Remove on the files sheet ignores the second tap on the Remove that opened it', guard('components/detail/sheets.tsx', 'onPress={onConfirm}'));

  const add = src('app/add-download.tsx');
  const problems = [];
  const footers = add.split(/\n    const footer = /).slice(1).map((s) => s.split('\n    return (')[0]);
  const pages = add.split('footer={footer}>').slice(1).map((s) => s.split('</Screen>')[0]);
  if (footers.length !== 2 || pages.length !== 2) problems.push(`expected 2 pages with a footer, found ${footers.length} and ${pages.length}`);
  footers.forEach((s, i) => { if (/Banner/.test(s)) problems.push(`page ${i + 1} pins a warning above its buttons`); });
  pages.forEach((s, i) => { if (!/<NoSpaceBanner /.test(s)) problems.push(`page ${i + 1} has no warning in the part that scrolls`); });
  check('Add a link keeps its warnings in the page, so the pinned buttons stay on screen above the keyboard', problems);

  // The message for a failed add is at the end of the page, often below the visible part, while Start stays pinned.
  const effect = (add.match(/useEffect\(\(\) => \{(?:(?!\n  \})[\s\S])*?scrollToEnd[\s\S]*?\n  \}, \[[^\]]*\]\);/) || [''])[0];
  const screen = src('components/ui/Screen.tsx');
  check('Add a link scrolls to the message when an add fails, and not when a quality has no room', [
    ...(/if \(!addError\) return/.test(effect) && /\[addError\b/.test(effect) ? [] : ['no effect on addError scrolls to the end']),
    ...(/doesntFit/.test(effect) ? ['picking a quality with no room moves the list'] : []),
    ...(/animated: !/.test(effect) ? [] : ['the scroll ignores Reduce motion']),
    ...((add.match(/<Screen [^>]*scrollRef=\{scrollRef\}[^>]*footer=\{footer\}>/g) || []).length === 2 ? [] : ['a page with a footer has no scrollRef']),
    ...(/<ScrollView ref=\{scrollRef\}/.test(screen) ? [] : ['Screen does not hand scrollRef to its ScrollView']),
  ]);
  check('Add a link says why Start is grey beside it, and the line leaves with the keyboard open', footers.flatMap((s, i) =>
    (/<FooterExtras>[\s\S]*\bnoRoom\b[\s\S]*<\/FooterExtras>/.test(s) ? [] : [`page ${i + 1} greys out Start with no reason in view`]))
    .concat(/const noRoom = doesntFit \?/.test(add) ? [] : ['noRoom does not follow doesntFit']));

  const signIn = button(src('components/settings/SignInSiteSheet.tsx'), 'onPress={signIn}');
  check('the signed-in site sheet says Sign in, short enough to sit beside Close, and TalkBack still hears the site',
    /\slabel=\{signInCopy\.signIn\}/.test(signIn) && /accessibilityLabel=\{signInCopy\.signInTo\(shown\)\}/.test(signIn) && /\n  signIn: 'Sign in',/.test(src('constants/copy.ts').split('export const signInCopy = {')[1] || '') ? [] : ['components/settings/SignInSiteSheet.tsx']);
}

console.log(failed === 0 ? '\ndesign-system: all checks passed' : `\ndesign-system: ${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
