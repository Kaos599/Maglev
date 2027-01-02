#!/usr/bin/env node
// Search size range: pure stops and labels, the max filter, and the slider's accessibility contract. Needs Node 22.18+.
process.removeAllListeners('warning');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log(`  ok   ${name}`);
  else { failed++; console.error(`  FAIL ${name}${extra ? ` (${extra})` : ''}`); }
}

const r = require(path.join(root, 'components/search/sizeRange.ts'));
const s = require(path.join(root, 'components/search/sharing.ts'));
const MB = 1024 ** 2;
const GB = 1024 ** 3;
const last = r.SIZE_STOPS.length - 1;

check('13 stops', r.SIZE_STOPS.length === 13);
check('first stop 0, last Infinity', r.SIZE_STOPS[0] === 0 && r.SIZE_STOPS[last] === Infinity);
check('stops strictly increase', r.SIZE_STOPS.every((v, i) => i === 0 || v > r.SIZE_STOPS[i - 1]));
check('stops are binary', r.SIZE_STOPS[1] === 50 * MB && r.SIZE_STOPS[3] === 250 * MB && r.SIZE_STOPS[5] === GB && r.SIZE_STOPS[11] === 64 * GB);

const both = (a, b) => r.sizeLabel({ minBytes: a, maxBytes: b });
check('sizeLabel both open', r.sizeLabel({}) === 'Any size');
check('sizeLabel min only', r.sizeLabel({ minBytes: GB }) === 'Over 1 GB');
check('sizeLabel max only', r.sizeLabel({ maxBytes: 8 * GB }) === 'Under 8 GB');
check('sizeLabel both in one unit', both(1.5 * GB, 4 * GB) === '1.5–4 GB', both(1.5 * GB, 4 * GB));
check('sizeLabel both in two units', both(700 * MB, 1.5 * 1024 * GB) === '700 MB–1.5 TB', both(700 * MB, 1.5 * 1024 * GB));
check('close limits stay distinct on screen', both(1024 * MB, 1025 * MB) === '1024–1025 MB');
check('one-byte differences remain distinct', both(1024, 1025) === '1–1.001 KB');
check('sizeLabel MB', r.sizeLabel({ minBytes: 50 * MB }) === 'Over 50 MB');
const labels = (low, high) => r.sizeThumbLabels(r.toFilter(low, high));
check('open ends are Any', labels(0, last).low === 'Any' && labels(0, last).high === 'Any');
check('preset sizes', labels(1, 5).low === '50 MB' && labels(1, 5).high === '1 GB' && labels(5, 11).high === '64 GB');

const c = r.clampRange;
check('clampRange keeps a valid range', JSON.stringify(c(2, 5)) === JSON.stringify({ low: 2, high: 5 }) || (c(2, 5).low === 2 && c(2, 5).high === 5));
check('clampRange never equal or crossed', [[3, 3], [6, 2], [last, last], [0, 0]].every(([a, b]) => { const x = c(a, b); return x.low < x.high; }));
check('clampRange stays in bounds', (() => { const x = c(-4, 99); return x.low === 0 && x.high === last; })());

const f = r.toFilter(5, 8);
check('toFilter both', f.minBytes === GB && f.maxBytes === 8 * GB);
const fo = r.toFilter(0, last);
check('toFilter open has no limits', fo.minBytes === undefined && fo.maxBytes === undefined);

const base = { hideDead: false, minBytes: 0 };
check('over max is dropped', s.passesResultFilter({ sizeBytes: 9 }, { ...base, maxBytes: 8 }) === false);
check('exactly at max passes', s.passesResultFilter({ sizeBytes: 8 }, { ...base, maxBytes: 8 }) === true);
check('unknown size passes with max', s.passesResultFilter({}, { ...base, maxBytes: 8 }) === true);
check('unknown size passes with min and max', s.passesResultFilter({}, { hideDead: false, minBytes: 5, maxBytes: 8 }) === true);
check('no max keeps big files', s.passesResultFilter({ sizeBytes: 1e15 }, base) === true);
check('min unchanged', s.passesResultFilter({ sizeBytes: 4 }, { hideDead: false, minBytes: 5 }) === false);

const sheet = read('components/search/SortFilterSheet.tsx');
const found = read('components/browser/FoundFilterSheet.tsx');
const tray = read('components/browser/FoundTray.tsx');
const rows = read('components/browser/FoundRows.tsx');
const { filesReturnTarget } = require(path.join(root, 'components/browser/foundList.ts'));
const order = {};
const anchor = { id: 'file-50', order, alignTop: true };
check('Files filters replace the tray in one sheet', /tray=\{tray\}/.test(tray) && /if \(!visible\) return tray;/.test(found));
check('Files restores the first visible row only when order is unchanged',
  filesReturnTarget(anchor, order)?.id === 'file-50' && filesReturnTarget(anchor, {}) === null);
check('Files records and restores the first visible row at the top',
  rows.includes('firstVisible.current = viewableItems[0]?.key') &&
  tray.includes('filesReturnTarget(filterAnchor, list.settled)') && rows.includes('viewPosition: goTo?.alignTop ? 0 : 0.5'));
check('Show focus does not override the filter return position',
  /const openFilters = \(\) => \{[\s\S]*?setNewRow\(null\);[\s\S]*?setFilterOpen\(true\)/.test(tray) &&
  /const showNew = \(\) => \{[\s\S]*?setFilterAnchor\(null\);[\s\S]*?setNewRow\(/.test(tray));
const slider = read('components/ui/RangeSlider.tsx');
check('sheet has no size chips', !sheet.includes('Over 100 MB') && !sheet.includes('MIN_SIZES'));
check('sheet uses RangeSlider', /<RangeSlider\b/.test(sheet));
const { discoveryCopy } = require('../constants/discoveryCopy.ts');
check('sheet unknown-size caption', discoveryCopy.search.unknownSizeAlwaysShows === 'Files of unknown size always show.' &&
  sheet.includes('<Text style={styles.caption}>{discoveryCopy.search.unknownSizeAlwaysShows}</Text>'));
check('slider is adjustable', slider.includes('accessibilityRole="adjustable"'));
check('slider has increment and decrement', slider.includes("'increment'") && slider.includes("'decrement'"));
check('slider thumb hit area uses touch.min', /touch\.min/.test(slider));
check('slider haptic is select', /haptic\('select'\)/.test(slider));
check('slider haptic not in an effect', !/useEffect[\s\S]{0,200}haptic\(/.test(slider));
check('slider uses gesture-handler hooks', /usePanGesture/.test(slider) && slider.includes('activeOffsetX') && slider.includes('failOffsetY'));
check('slider no hex colours', !/#[0-9a-fA-F]{6}\b/.test(slider));
check('exported from ui index', read('components/ui/index.ts').includes('RangeSlider'));

async function spokenBounds() {
  const app = require('./lib/render-screen').createApp({ realUi: true, stubs: {
    'components/ui/Sheet': { Sheet: ({ children }) => children },
  } });
  const { SortFilterSheet } = app.use('components/search/SortFilterSheet');
  const { FoundFilterSheet } = app.use('components/browser/FoundFilterSheet');
  const { NO_FILTERS } = app.use('components/browser/foundList');
  try {
    await app.mount(null);
    for (const name of ['Search', 'Found']) {
      for (const [size, low, high] of [
        [{ minBytes: 7000 * MB, maxBytes: 500 * GB }, '6.84 GB', '500 GB'],
        [{ minBytes: 1024 * MB, maxBytes: 1025 * MB }, '1024 MB', '1025 MB'],
        [{ minBytes: GB, maxBytes: 1.01 * GB }, '1 GB', '1.01 GB'],
        [{ minBytes: 1024 }, '1 KB', 'Any'],
        [{ maxBytes: 1.5 * 1024 * GB }, 'Any', '1.5 TB'],
        [{}, 'Any', 'Any'],
      ]) {
        await app.show(name === 'Search'
          ? app.React.createElement(SortFilterSheet, { visible: true, sources: [], sourceFilter: null, sizeFilter: size, kind: 'all', sort: 'best' })
          : app.React.createElement(FoundFilterSheet, { visible: true, filters: { ...NO_FILTERS, size }, formats: [], sort: 'largest' }));
        const spoken = label => app.find('View', p => p.accessibilityRole === 'adjustable' && p.accessibilityLabel === label)?.accessibilityValue?.text;
        const min = spoken('Smallest size');
        const max = spoken('Largest size');
        check(`${name} thumbs announce ${low} and ${high}`, min === low && max === high && app.text.includes(r.sizeLabel(size)), `${min}, ${max}`);
      }
    }
  } finally {
    await app.unmount();
  }
}

spokenBounds().then(() => {
  if (failed) { console.error(`\n${failed} check(s) failed`); process.exitCode = 1; }
  else console.log('\nall size-range checks passed');
}).catch(error => { console.error(error); process.exitCode = 1; });
