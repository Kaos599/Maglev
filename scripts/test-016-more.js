#!/usr/bin/env node
// 0.16 additions: Search sources category filter, About first in Settings, Browser tab glyph.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let failed = 0;
const check = (name, ok) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) failed++;
};

(async () => {
  const { providerCovers } = await import('../utils/search/providerFilter.ts');
  check('filter all shows everything', providerCovers({ categories: ['anime'] }, 'all'));
  check('filter matches a listed category', providerCovers({ categories: ['movies', 'tv'] }, 'tv'));
  check('filter hides a source without the category', !providerCovers({ categories: ['anime'] }, 'books'));
  check('a general source shows under every filter', providerCovers({ categories: ['all'] }, 'games'));

  const sp = read('app/settings/search-providers.tsx');
  const { settingsBCopy } = await import('../constants/settingsBCopy.ts');
  check('settings: category sheet as a radio group', settingsBCopy.searchProviders.mediaKinds === 'Show sources for'
    && /accessibilityRole="radiogroup" accessibilityLabel=\{settingsBCopy\.searchProviders\.mediaKinds\}/.test(sp) && sp.includes('<ListRow key={c} title={CATEGORY_LABEL[c]} selected={category === c}') && sp.includes('setCategory(c); setFilterOpen(false)'));
  check('settings: On and Off lists are filtered', /shownOn\.map/.test(sp) && /shownOff\.map/.test(sp));
  check('settings: needs-a-check list is not filtered', /checkList\.map/.test(sp) && !/checkList[^\n]*providerCovers/.test(sp));
  check('settings: adult filter only when adult sources are shown', /c !== 'adult' \|\| prefs\.adult/.test(sp));

  const st = read('app/(tabs)/settings.tsx');
  const { settingsACopy } = await import('../constants/settingsACopy.ts');
  check('App group order is About, Updates, Stats (0.26)',
    settingsACopy.about.about === 'About' && settingsBCopy.updates.title === 'Updates'
    && /appRows[^=]*=\s*\[\s*\{[^}]*title: settingsACopy\.about\.about[\s\S]*?title: settingsBCopy\.updates\.title/.test(st)
    && /appRows\.map[\s\S]*?<StatsRow\s*\/>/.test(st));
  check('no persistent scrollbar (0.25: removed on request)', !/persistentScrollbar/.test(st));
  const sheet = read('components/ui/Sheet.tsx');
  const radio = read('components/ui/RadioCard.tsx');
  check('an option with only a name has no empty second line and is a shorter row, still at least 44 dp', /\{description \? <Text style=\{styles\.desc\}>\{description\}<\/Text> : null\}/.test(radio) && /!description && styles\.short/.test(radio) && /short: \{ minHeight: 48, paddingVertical: spacing\.sm \}/.test(radio) && !/description=""/.test(read('components/browser/StreamSheet.tsx') + read('app/download-options.tsx')));
  check('a sheet with more below shows its scroll bar once when it opens, also when the rows arrive after that', /flashScrollIndicators\(\)/.test(sheet) && /slideDone\.current = true;\s*flashBar\(\);/.test(sheet) && /if \(!overflows\) return undefined;[\s\S]{0,200}setTimeout\(flashBar, AFTER_BAR_IS_ON\);\s*return \(\) => clearTimeout\(t\);/.test(sheet) && /barShown\.current = false;/.test(sheet));
  check('the scroll bar of a sheet shows while it scrolls and then fades, and a sheet that fits has none', !/persistentScrollbar/.test(sheet) && /const overflows = contentH > viewH \+ 1;/.test(sheet) && /showsVerticalScrollIndicator=\{overflows\}/.test(sheet));
  check('pill is dismissed by reaching the end, not a nudge', /if \(end && m\.y > 0\) dismissHint\(\)/.test(st) && !/y > 4\) dismissHint/.test(st));

  const layout = read('app/(tabs)/_layout.tsx');
  const { tabsCopy } = await import('../constants/copy.ts');
  check('Browser tab uses its title and animated glyph', tabsCopy.names.browse === 'Browser'
    && /tab\('browse', tabsCopy\.names\.browse, 'tab-browse'/.test(layout));

  console.log(failed ? `\n${failed} failed` : '\n0.16 more: all passed');
  process.exit(failed ? 1 : 0);
})();
