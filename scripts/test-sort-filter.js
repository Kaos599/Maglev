#!/usr/bin/env node
// Search > Sort and filter sheet: sections, captions, toggle, footer, and that picking a sort keeps the sheet open.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const { discoveryCopy: { search: copy } } = require('../constants/discoveryCopy.ts');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let failed = 0;
function check(name, cond) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}`); }
}

const comp = read('components/search/SortFilterSheet.tsx');
const search = read('app/(tabs)/search.tsx');

for (const [key, title, caption] of [
  ['seeders', 'Most shared', 'Most people sharing first. Usually the fastest.'],
  ['newest', 'Newest', 'Most recently added first.'],
  ['size', 'Largest', 'Biggest files first.'],
  ['name', 'Name', 'A to Z.'],
]) {
  check(`sort title "${title}"`, comp.includes(`${key}: discoveryCopy.search.sortOptions.${key}.label`) && copy.sortOptions[key].label === title);
  check(`sort caption "${caption}"`, comp.includes(`${key}: discoveryCopy.search.sortOptions.${key}.caption`) && copy.sortOptions[key].caption === caption);
}
for (const [key, title] of [['sortBy', 'Sort by'], ['source', 'Source'], ['size', 'Size']]) {
  check(`section label "${title}"`, comp.includes(`<SectionHeader title={discoveryCopy.search.${key}}`) && copy[key] === title);
}
check('source caption', comp.includes('{discoveryCopy.search.oneSourceResults}') && copy.oneSourceResults === 'Show results from one source.');
check('size caption', comp.includes('{discoveryCopy.search.unknownSizeAlwaysShows}') && copy.unknownSizeAlwaysShows === 'Files of unknown size always show.');
check('size section uses the range slider', /<RangeSlider\b/.test(comp) && comp.includes('sizeLabel('));
check('size chips are gone', !comp.includes('Over 100 MB') && !comp.includes('MIN_SIZES'));
check('dirty covers the size filter and a changed no-one-sharing switch', /hasSizeFilter\(sizeFilter\)/.test(comp) && /!hideNoShare/.test(comp) && !/\|\| hideNoShare;/.test(comp));
check('toggle title', comp.includes('title={discoveryCopy.search.hideUnshared}') && copy.hideUnshared === 'Hide torrents no one is sharing');
check('toggle subtitle', comp.includes('subtitle={discoveryCopy.search.rarelyFinish}') && copy.rarelyFinish === 'They rarely finish.');
check('Toggle used', /<Toggle\b/.test(comp));
check('footer count line', comp.includes('discoveryCopy.search.showingResults({ shown: shownCount, total: totalCount })') && copy.showingResults({ shown: 2, total: 8 }) === 'Showing 2 of 8 results');
check('Apply and Cancel are the only exits in the button pair', comp.includes('label={discoveryCopy.search.apply} onPress={onApply}') && comp.includes('label={discoveryCopy.search.cancel} variant="secondary" onPress={onClose}') && copy.apply === 'Apply' && copy.cancel === 'Cancel');
const panel = search.slice(search.indexOf('<SortFilterSheet'), search.indexOf('<ResultPreviewSheet'));
check('the sheet never mutates committed search values', !/updatePrefs|setSizeFilter|setSourceFilter|setActiveList/.test(panel));
for (const key of ['sort','source','size','hideDead','category','list','kind']) {
  check('sheet stages ' + key, panel.includes('draft.' + key));
}
check('sort shortcut opens the staged sheet at Sort', search.includes('openFilters(true)') && comp.includes('sortFirst'));
check('the draft and committed lists both honor result type', search.includes('typeCounts?.[draft.kind]') && search.includes('matchesKind(r, resultKind)'));
check('Reset stages defaults', panel.includes('onReset={() => setDraft(DEFAULT_FILTERS)}'));
check('new watch and assistant queries discard an open draft', /qParam.trim\(\)\) return;\s+setSortOpen\(false\)/.test(search));
const watch = search.split('if (fromWatch) {')[1]?.split('router.setParams')[0];
check('a watch clears size and source even when it opens the same query', watch?.includes('setSizeFilter({})') && watch.includes('setSourceFilter(null)'));
check('Reset button', comp.includes('label={discoveryCopy.search.reset}') && comp.includes('ghost') && copy.reset === 'Reset');
check('Reset only when not default', /showReset|isDirty|dirty/.test(comp));
check('search.tsx resets the size filter to none', /setSizeFilter\(\{\}\)/.test(search));
check('radiogroup roles', (comp.match(/accessibilityRole="radiogroup"/g) || []).length >= 2);
const sortBlock = (comp.match(/SORT_ORDER\.map[\s\S]*?\n\s+\)\)\}/) || [''])[0];
check('sort block found', sortBlock.length > 20);
check('selecting a sort does not close', !/onClose/.test(sortBlock));
check('sheet passes returnFocusRef', comp.includes('returnFocusRef'));
check('content scrolls', comp.includes('ScrollView'));
check('no hex colours', !/#[0-9a-fA-F]{6}\b/.test(comp));

check('search.tsx renders SortFilterSheet', /<SortFilterSheet\b/.test(search));
check('search.tsx no old inline hide chip', !search.includes('Hide no one sharing') && !/<Chip[^>]*label=\{discoveryCopy\.search\.hideUnshared\}/.test(search));
check('search.tsx no inline "Sort and filter" Sheet', !/<Sheet[^>]*title=(?:"Sort and filter"|\{discoveryCopy\.search\.sortAndFilter\})/.test(search));
// The sheet's hide toggle and Settings > Search sources > Hide dead torrents are one saved setting.
check('sheet hide toggle reads the saved hideDead pref', /const hideNoShare = prefs\.hideDead;/.test(search));
check('Apply persists the hide toggle with the chosen sort and category', search.includes('updatePrefs({ lastCategory: draft.category, sort: draft.sort, hideDead: draft.hideDead })'));
check('no separate session-only hide state', !/\[hideNoShare, setHideNoShare\] = useState/.test(search));

if (failed) { console.error(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall sort-filter checks passed');
