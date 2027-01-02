#!/usr/bin/env node
// "Result name lines" moved from Settings > Appearance to Settings > Search sources (under "Results").
// Checks the old row is gone, the new section sits after "How search behaves", and the options and pref binding are the same.
// Checks both the rendered copy references and their English values.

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

const iface = read('app/settings/interface.tsx');
const sp = read('app/settings/search-providers.tsx');
const { settingsBCopy } = require('../constants/settingsBCopy.ts');
const copy = settingsBCopy.searchProviders;
const sectionTag = (key) => `<SectionHeader title={settingsBCopy.searchProviders.${key}} />`;

// ---- removed from Appearance
check('interface.tsx no longer contains resultNameLines', !iface.includes('resultNameLines'));
check('interface.tsx no longer contains Result name lines', !/result name lines/i.test(iface));
check('interface.tsx no longer defines NAME_LINES', !iface.includes('NAME_LINES'));
check('interface.tsx no longer imports useSearchPrefs', !/useSearchPrefs/.test(iface));

// ---- added to Search sources
check('search-providers.tsx has the Results section', copy.results === 'Results' && sp.includes(sectionTag('results')));
check('search-providers.tsx has the Result name lines label', copy.resultNameLines === 'Result name lines' && sp.includes('label={settingsBCopy.searchProviders.resultNameLines}'));
check('search-providers.tsx binds resultNameLines', sp.includes('resultNameLines'));
check('search-providers.tsx sets resultNameLines through update', sp.includes('update({ resultNameLines })'));
check('search-providers.tsx has the caption', copy.resultNameLinesCaption === 'How many lines a long result name can use in Search.' &&
  sp.includes('<Caption>{settingsBCopy.searchProviders.resultNameLinesCaption}</Caption>'));
check('search-providers.tsx keeps the page title', copy.title === 'Search sources' && sp.includes('<SettingsPage title={settingsBCopy.searchProviders.title}'));

// ---- same options as before
check('options: 1 line', /value: 1, label: '1'/.test(sp));
check('options: 2 lines', /value: 2, label: '2'/.test(sp));
check('options: 3 lines', /value: 3, label: '3'/.test(sp));
check('options: full name is 0', copy.unlimitedNameLines === 'Full name' && /value: 0, label: settingsBCopy\.searchProviders\.unlimitedNameLines/.test(sp));

// ---- placement: Results comes right after How search behaves, and before Show sources for
const howAt = sp.indexOf(sectionTag('behavior'));
const resultsAt = sp.indexOf(sectionTag('results'));
const nextAt = sp.indexOf('<Sheet title={settingsBCopy.searchProviders.mediaKinds}');
check('Results follows How search behaves', copy.behavior === 'How search behaves' && howAt !== -1 && resultsAt > howAt);
check('Results comes before Show sources for', copy.mediaKinds === 'Show sources for' && resultsAt !== -1 && nextAt > resultsAt);

if (failed) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log('\nAll name lines move checks passed.');
