#!/usr/bin/env node
// 0.15 accessibility and polish: source checks for TalkBack focus, announcements, roles, tokens and motion.
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');

let failed = 0;
function check(name, cond) {
  if (cond) console.log(`  ok   ${name}`);
  else {
    failed++;
    console.error(`  FAIL ${name}`);
  }
}

const sheet = strip(read('components/ui/Sheet.tsx'));
const search = strip(read('app/(tabs)/search.tsx'));
const transfers = read('app/(tabs)/index.tsx');
const iconButton = strip(read('components/ui/IconButton.tsx'));
const tabs = strip(read('components/tabs/TabsSection.tsx'));
const detail = strip(read('app/torrent/[id].tsx'));
const ticket = strip(read('components/settings/StarTicket.tsx'));
const shell = strip(read('components/settings/TicketShell.tsx'));
const chip = strip(read('components/ui/Chip.tsx'));
const theme = read('constants/theme.ts');
const press = read('components/ui/PressableScale.tsx');
const row = strip(read('components/search/ResultRow.tsx'));
const icons = strip(read('components/settings/AppIconSection.tsx'));
const settingsParts = strip(read('components/settings/SettingsParts.tsx'));
const foundTray = strip(read('components/browser/FoundTray.tsx'));
const modelField = strip(read('components/assistant/provider/ModelField.tsx'));
const providerPicker = strip(read('components/assistant/provider/ProviderPicker.tsx'));

function walkTsx(dir) {
  let out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out = out.concat(walkTsx(full));
    else if (/\.tsx$/.test(entry.name)) out.push(full);
  }
  return out;
}

// Reads a single JSX opening tag starting at `start`, ignoring `>` inside strings or `{...}` expressions.
function readJsxTag(src, start) {
  let i = start;
  let brace = 0;
  let quote = null;
  while (i < src.length) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
    } else if (ch === '{') {
      brace++;
    } else if (ch === '}') {
      if (brace > 0) brace--;
    } else if (ch === '>' && brace === 0) {
      return { text: src.slice(start, i + 1), end: i + 1 };
    }
    i++;
  }
  return { text: src.slice(start), end: src.length };
}

function findRadiogroupChipsWithoutRadioRole(src) {
  const missing = [];
  const openRe = /<([A-Za-z][A-Za-z0-9_.]*)(?=[\s/>])/g;
  let m;
  while ((m = openRe.exec(src)) !== null) {
    const open = readJsxTag(src, m.index);
    if (!/accessibilityRole=(?:\{[^}]*["']radiogroup["'][^}]*\}|["']radiogroup["'])/.test(open.text)) continue;
    if (open.text.endsWith('/>')) continue;
    const tag = m[1];
    const escapedTag = tag.replace(/\./g, '\\.');
    const tagRe = new RegExp(`<(/?)${escapedTag}(?=[\\s/>])`, 'g');
    tagRe.lastIndex = open.end;
    let depth = 1;
    let endIdx = src.length;
    let tm;
    while ((tm = tagRe.exec(src)) !== null) {
      const t = readJsxTag(src, tm.index);
      if (tm[1] === '/') depth--;
      else if (!t.text.endsWith('/>')) depth++;
      tagRe.lastIndex = t.end;
      if (depth === 0) {
        endIdx = tm.index;
        break;
      }
    }
    const block = src.slice(open.end, endIdx);
    const chipRe = /<Chip(?=[\s/>])/g;
    let cm;
    while ((cm = chipRe.exec(block)) !== null) {
      const chipTag = readJsxTag(block, cm.index).text;
      // Selectable chips inside a radiogroup must declare role="radio"; action-only chips (no `selected`) stay buttons.
      if (/\bselected\b/.test(chipTag) && !/\brole=["']radio["']/.test(chipTag)) {
        missing.push(chipTag.replace(/\s+/g, ' '));
      }
    }
  }
  return missing;
}

console.log('Sheet');
check('Sheet calls setAccessibilityFocus', /setAccessibilityFocus/.test(sheet));
check('Sheet takes returnFocusRef', /returnFocusRef/.test(sheet));
check('Sheet moves focus to its title', /ref=\{titleRef\}/.test(sheet));
check('Sort sheet returns focus to its button', /returnFocusRef=\{sortBtnRef\}/.test(search));
check('IconButton can hand its pressable back for focus return', /pressableRef\?: React\.Ref/.test(iconButton) && /pressableRef=\{pressableRef\}/.test(iconButton));
check('Transfers More sheet returns focus to its button', /returnFocusRef=\{moreRef\}/.test(transfers) && /pressableRef=\{moreRef\}/.test(transfers));

console.log('Search announcements');
check('announces Removed', /`Removed \$\{text\}`/.test(search));
check('announces Recent searches cleared', /Recent searches cleared/.test(search));
check('announces Searching N sources', /Searching \$\{plural\(eligible\.length/.test(search));
check('announces results and No results', /'No results'/.test(search) && /plural\(shown\.length, 'result', 'results'\)/.test(search));
check('announces Hidden for a day', /Hidden for a day/.test(search));
check('recents card is labelled', /accessibilityLabel="Recent searches"/.test(search));
check('fix line is one element', /accessible accessibilityLabel=\{fixLine\}/.test(search));
check('no live region left in search', !/accessibilityLiveRegion/.test(search));
check('category group is a radiogroup', /accessibilityRole="radiogroup" accessibilityLabel="Category"/.test(search));
check('category chips are radios', /role="radio" label=\{CATEGORY_LABEL/.test(search));
check('recents and fix banner use Reveal', /<Reveal visible=\{showRecents\}>/.test(search) && /<Reveal visible animate=/.test(search));

console.log('Tabs, detail, ticket, chip');
check('TabsSection announces "moved to position"', /moved to position/.test(tabs));
check('peer and tracker keys do not use the render index', !/keyExtractor=\{\(item, i\)/.test(detail) && !/\}-\$\{i\}`/.test(detail));
check('StarTicket burst hidden from a11y', /s\.burst\}[^>]*accessibilityElementsHidden[^>]*no-hide-descendants/.test(ticket));
check('StarTicket text is full strength on light', /dark \? 0\.7 : 1/.test(shell) && /dark \? 0\.8 : 1/.test(shell));
check('Chip has a radio role with checked state', /role\?: 'button' \| 'radio'/.test(chip) && /checked: selected/.test(chip));
function findChipTags(src) {
  const tags = [];
  const chipRe = /<Chip(?=[\s/>])/g;
  let cm;
  while ((cm = chipRe.exec(src)) !== null) {
    tags.push(readJsxTag(src, cm.index).text);
  }
  return tags;
}

check(
  'ChipGroup passes role="radio" to its chips',
  /accessibilityRole=\{control \? undefined : "radiogroup"\}/.test(settingsParts) &&
    findChipTags(settingsParts).some((t) => /\brole="radio"/.test(t) && /\blabel=\{o\.label\}/.test(t)),
);
const foundTrayChips = findChipTags(foundTray);
const foundTrayHideSmall = foundTrayChips.find((t) => /foundTray\.hideSmall/.test(t));
check(
  'FoundTray filter chips pass role="radio" while hideSmall stays a button',
  foundTrayChips.some((t) => /\brole="radio"/.test(t) && /\blabel=\{FILTER_LABEL\[f\]\}/.test(t)) &&
    !!foundTrayHideSmall &&
    !/\brole="radio"/.test(foundTrayHideSmall),
);
const modelFieldChips = findChipTags(modelField);
check(
  'ModelField passes role="radio" to preset and Other chips',
  modelFieldChips.some((t) => /\brole="radio"/.test(t) && /assistant-model-\$\{m\.id\}/.test(t)) &&
    modelFieldChips.some((t) => /\brole="radio"/.test(t) && /\blabel="Other…"/.test(t)),
);
check(
  'ProviderPicker passes role="radio" to provider chips',
  /accessibilityRole="radiogroup" accessibilityLabel="Provider"/.test(providerPicker) &&
    findChipTags(providerPicker).some((t) => /\brole="radio"/.test(t) && /\blabel=\{p\.label\}/.test(t)),
);
const missingRadioChips = [];
for (const dir of ['app', 'components']) {
  for (const file of walkTsx(path.join(root, dir))) {
    const src = strip(fs.readFileSync(file, 'utf8'));
    if (!/radiogroup/.test(src)) continue;
    for (const bad of findRadiogroupChipsWithoutRadioRole(src)) {
      missingRadioChips.push(`${path.relative(root, file)}: ${bad}`);
    }
  }
}
check(
  `every selectable Chip inside a radiogroup passes role="radio"${missingRadioChips.length ? ` (${missingRadioChips.join('; ')})` : ''}`,
  missingRadioChips.length === 0,
);

console.log('Tokens and motion');
check('every palette has an outline token', (theme.match(/outline: 'rgba\((255, 255, 255|0, 0, 0), 0\.1\)'/g) || []).length === 3);
check('light outline is black 10%', /border: '#DAD9CF'[^\n]*outline: 'rgba\(0, 0, 0, 0\.1\)'/.test(theme));
check('app icon preview uses the outline token', /borderColor: c\.outline/.test(icons));
const scale = Number((theme.match(/pressScale:\s*([0-9.]+)/) || [])[1]);
check(`press scale ${scale} is within 0.95-0.97`, scale >= 0.95 && scale <= 0.97);
check('PressableScale defaults to the token', /scaleTo = motion\.pressScale/.test(press));
check('progress and count text use tabular-nums', /summary: \{[^}]*tabular-nums/.test(search) && /age: \{[^}]*tabular-nums/.test(row));

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nall passed');
